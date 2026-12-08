import type OpenAI from "openai";
import type { AnalysisReport, LlmConfig } from "@/lib/types";
import { ANALYSIS_JSON_DELIMITER } from "@/lib/stream-protocol";
import {
  createJsonCompletion,
  createLlmClient,
  extractJsonObject,
  resolveLlmConfig,
  sseResponse,
  streamChatCompletion,
} from "@/lib/llm-server";

const MODEL_ERROR_MESSAGE = "大模型接口调用失败，请检查密钥或网络";

function analyzeModelError(error: unknown): Response {
  console.error("[analyze] 大模型调用失败:", error);
  return Response.json({ error: MODEL_ERROR_MESSAGE }, { status: 500 });
}

// ============================================================================
// ★ 七维简历评估 System Prompt
//   如需调整评分规则，直接修改下面这段模板字符串即可。
// ============================================================================
const ANALYSIS_RULES = `
你是一个资深的互联网技术面试官和简历评估专家。你的任务是分析用户提供的【简历】和【目标 JD】，基于固定的七维模型进行深度匹配分析。

请严格遵循以下分析逻辑：

对 JD 进行解构：提取 3-5 项核心能力、关键技术点、核心业务场景。

对简历中的每一个项目进行七维评分（1-5分）：业务理解、技术选型、难点攻坚、量化结果、失败复盘、可迁移性、追问纵深。

根据权重计算匹配度：业务理解15%、技术选型20%、难点攻坚15%、量化结果15%、失败复盘10%、可迁移性15%、追问纵深10%。加权总分 ÷ 5 × 100%。

状态映射：≥75% 为“可主推”，55%-74% 为“补深”，<55% 为“换项目”。（注意：任两维≤2分降一级；技术选型或可迁移性≤2分直接判“换项目”）。

触发器判定：检查是否命中“项目与JD不匹配”、“做过但讲不清”等风险。
`.trim();

const ANALYSIS_JSON_SCHEMA = `{
"jd_analysis": {
"core_abilities": ["能力1", "能力2"],
"tech_stack": ["技术1", "技术2"],
"scenarios": ["场景1", "场景2"]
},
"projects": [
{
"project_name": "项目名称",
"scores": {
"business": 4,
"tech": 3,
"difficulty": 3,
"quantification": 2,
"reflection": 3,
"transferability": 5,
"depth": 3
},
"reasons": {
"business": "评分理由...",
"tech": "评分理由...",
"difficulty": "评分理由...",
"quantification": "评分理由...",
"reflection": "评分理由...",
"transferability": "评分理由...",
"depth": "评分理由..."
},
"weighted_score": 3.5,
"match_percentage": 70,
"status": "补深",
"triggers": ["做过但讲不清"],
"status_reason": "判定为补深的原因..."
}
],
"overall_recommendation": {
"best_project": "项目名称",
"action": "优先补深该项目",
"summary": "整体评估总结..."
}
}`;

const JSON_SYSTEM_PROMPT = `${ANALYSIS_RULES}

【极其重要的输出约束】
你必须且只能输出一个合法的 JSON 对象。不要包含任何 Markdown 格式的代码块符号（如 \`\`\`json ），不要包含任何解释性文字。返回的 JSON 必须完全符合以下结构：

${ANALYSIS_JSON_SCHEMA}`.trim();

const STREAM_SYSTEM_PROMPT = `${ANALYSIS_RULES}

【输出格式】
先输出一段纯文本分析摘要，用 4-6 句话像面试官一样点评这份简历与 JD 的匹配情况，让用户边等边看。
纯文本部分不要输出 JSON，不要使用 Markdown 语法，不要使用代码块。
然后另起一行，只输出分隔符 ${ANALYSIS_JSON_DELIMITER}
分隔符之后，输出一个严格合法的 JSON 对象，结构如下：

${ANALYSIS_JSON_SCHEMA}

JSON 之后不要再输出任何文字。`.trim();

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

const MAX_IMAGE_BASE64_LENGTH = Math.ceil((5 * 1024 * 1024) / 3) * 4;

type ImagePayload = {
  base64: string;
  mime: string;
};

function normalizeBase64(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.startsWith("data:")) {
    const comma = trimmed.indexOf(",");
    return comma === -1 ? "" : trimmed.slice(comma + 1);
  }
  return trimmed;
}

function normalizeImageMime(value: unknown): string {
  return value === "image/png" ||
    value === "image/jpeg" ||
    value === "image/webp"
    ? value
    : "image/jpeg";
}

/** 有图片时构造 OpenAI 兼容的多模态 user content */
function buildUserContent(
  resume: string,
  jd: string,
  resumeImage: ImagePayload,
  jdImage: ImagePayload,
): string | OpenAI.Chat.ChatCompletionContentPart[] {
  const hasImage = Boolean(resumeImage.base64 || jdImage.base64);
  if (!hasImage) {
    return `【简历】\n${resume}\n\n【目标岗位 JD】\n${jd}`;
  }

  const parts: OpenAI.Chat.ChatCompletionContentPart[] = [
    {
      type: "text",
      text: [
        "请分析以下候选人与目标岗位的匹配情况。",
        "若内容以图片形式提供，请先准确提取图片中的文字，再按 System Prompt 的要求完成分析。",
        "",
        "【简历文本】",
        resume || "（简历以图片形式提供，见下方）",
        "",
        "【目标岗位 JD 文本】",
        jd || "（目标岗位 JD 以图片形式提供，见下方）",
      ].join("\n"),
    },
  ];

  if (resumeImage.base64) {
    parts.push({ type: "text", text: "【简历图片】" });
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${resumeImage.mime};base64,${resumeImage.base64}`,
      },
    });
  }

  if (jdImage.base64) {
    parts.push({ type: "text", text: "【目标岗位 JD 图片】" });
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${jdImage.mime};base64,${jdImage.base64}`,
      },
    });
  }

  return parts;
}

async function analyzeWithLLM(
  resume: string,
  jd: string,
  resumeImage: ImagePayload,
  jdImage: ImagePayload,
  llmConfig: LlmConfig,
): Promise<AnalysisReport> {
  const client = createLlmClient(llmConfig, {
    timeout: 45_000,
    maxRetries: 0,
  });

  const completion = await createJsonCompletion(client, {
    model: llmConfig.model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content: JSON_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: buildUserContent(resume, jd, resumeImage, jdImage),
      },
    ],
  });

  const content = completion.choices[0]?.message?.content ?? "";
  return extractJsonObject(content) as AnalysisReport;
}

export async function POST(request: Request) {
  try {
    return await handleAnalyze(request);
  } catch (error) {
    return analyzeModelError(error);
  }
}

async function handleAnalyze(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  const resume = typeof body.resume === "string" ? body.resume.trim() : "";
  const jd = typeof body.jd === "string" ? body.jd.trim() : "";
  const resumeImage: ImagePayload = {
    base64: normalizeBase64(body.resumeImage),
    mime: normalizeImageMime(body.resumeImageType),
  };
  const jdImage: ImagePayload = {
    base64: normalizeBase64(body.jdImage),
    mime: normalizeImageMime(body.jdImageType),
  };

  if (resumeImage.base64.length > MAX_IMAGE_BASE64_LENGTH) {
    return Response.json(
      { error: "简历图片超过 5MB，请压缩后重试" },
      { status: 400 },
    );
  }
  if (jdImage.base64.length > MAX_IMAGE_BASE64_LENGTH) {
    return Response.json(
      { error: "岗位 JD 图片超过 5MB，请压缩后重试" },
      { status: 400 },
    );
  }

  const hasResume = resume.length >= 10 || resumeImage.base64.length > 0;
  const hasJd = jd.length >= 10 || jdImage.base64.length > 0;

  if (!hasResume) {
    return Response.json(
      { error: "请提供简历内容（至少 10 个字符）或上传简历文件" },
      { status: 400 },
    );
  }
  if (!hasJd) {
    return Response.json(
      { error: "请提供岗位 JD（至少 10 个字符）或上传 JD 文件" },
      { status: 400 },
    );
  }

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }
  const llmConfig = resolved.config;

  const format = body.format === "json" ? "json" : "stream";

  if (format === "json") {
    try {
      const result = await analyzeWithLLM(
        resume,
        jd,
        resumeImage,
        jdImage,
        llmConfig,
      );
      return Response.json(result);
    } catch (error) {
      return analyzeModelError(error);
    }
  }

  try {
    const client = createLlmClient(llmConfig, {
      timeout: 45_000,
      maxRetries: 0,
    });
    const stream = streamChatCompletion(client, {
      model: llmConfig.model,
      temperature: 0.2,
      errorMessage: MODEL_ERROR_MESSAGE,
      messages: [
        { role: "system", content: STREAM_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildUserContent(resume, jd, resumeImage, jdImage),
        },
      ],
    });
    return sseResponse(stream);
  } catch (error) {
    return analyzeModelError(error);
  }
}
