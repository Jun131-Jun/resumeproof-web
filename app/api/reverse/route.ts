import type { ReverseQuestion, ReverseResult } from "@/lib/types";
import {
  createJsonCompletion,
  createLlmClient,
  extractJsonObject,
  resolveLlmConfig,
} from "@/lib/llm-server";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeRole(value: unknown): string {
  const role = text(value);
  if (role.includes("HR") || role.includes("hr")) return "HR";
  if (role.includes("高管")) return "高管";
  if (role.includes("技术")) return "技术Leader";
  return "未知";
}

const SYSTEM_PROMPT = `
你是一个资深的互联网求职顾问。用户即将面试，需要准备最后的“反问环节”。
请根据用户的【目标JD】、【优势项目】以及【面试官身份】，生成 3 个高质量的反问问题。

规则：

必须按面试官身份适配：

HR面：侧重团队文化、晋升机制、绩效评估、岗位真实性。

技术Leader面：侧重技术栈演进、业务挑战、代码质量、新人上手路径。

高管面：侧重业务战略、行业判断、组织架构、资源投入。

严禁生成雷区问题：薪资福利、加班考勤（可用“交付节奏”代替）、能搜到的基础信息、假大空。

必须结合 JD 里的具体名词或用户项目。例如：“我看 JD 里提到高并发履约，目前团队在这条链路上最大的技术债是什么？”

为每个问题配一句“为什么问这个”（展示用户的思考深度）和“追问应对策略”（如果面试官反问你怎么看）。

【输出约束】
必须且只能输出合法的 JSON 对象。结构如下：
{
"interviewer_role": "技术Leader",
"questions": [
{
"question": "反问内容",
"reason": "为什么问这个",
"followup_strategy": "如果面试官反问的应对策略"
}
]
}
`.trim();

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  const jdText = typeof body.jdText === "string" ? body.jdText.trim() : "";
  if (jdText.length < 10) {
    return Response.json(
      { error: "请提供目标 JD（至少 10 个字符）" },
      { status: 400 },
    );
  }

  if (body.projectInfo === undefined || body.projectInfo === null) {
    return Response.json({ error: "缺少优势项目信息" }, { status: 400 });
  }

  const requestedRole = normalizeRole(body.interviewerRole);
  const interviewerRole = requestedRole === "未知" ? "未知" : requestedRole;

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }
  const llmConfig = resolved.config;

  const projectInfoText =
    typeof body.projectInfo === "string"
      ? body.projectInfo
      : JSON.stringify(body.projectInfo, null, 2);

  try {
    const client = createLlmClient(llmConfig);

    const completion = await createJsonCompletion(client, {
      model: llmConfig.model,
      temperature: 0.5,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            "【目标 JD】",
            jdText,
            "",
            "【优势项目】",
            projectInfoText,
            "",
            "【面试官身份】",
            interviewerRole,
          ].join("\n"),
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);

    const questions: ReverseQuestion[] = Array.isArray(parsed.questions)
      ? parsed.questions
          .map(asRecord)
          .map((item) => ({
            question: text(item.question),
            reason: text(item.reason),
            followup_strategy: text(item.followup_strategy),
          }))
          .filter((item) => item.question)
          .slice(0, 3)
      : [];

    const modelRole = normalizeRole(parsed.interviewer_role);
    const result: ReverseResult = {
      interviewer_role: modelRole === "未知" ? interviewerRole : modelRole,
      questions,
    };

    return Response.json(result);
  } catch (error) {
    console.error("[reverse] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
