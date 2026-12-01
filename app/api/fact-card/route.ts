import type {
  FactCardConflict,
  FactCardFields,
  FactCardResult,
  FactCardRisk,
} from "@/lib/types";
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

function normalizeFactCard(raw: Record<string, unknown>): FactCardResult {
  const card = asRecord(raw.fact_card);

  const factCard: FactCardFields = {
    business_background: text(card.business_background) || "待确认",
    role_boundary: text(card.role_boundary) || "待确认",
    team_size: text(card.team_size) || "待确认",
    tech_stack: text(card.tech_stack) || "待确认",
    data_scale: text(card.data_scale) || "待确认",
    metric_caliber: text(card.metric_caliber) || "待确认",
    difficulties: text(card.difficulties) || "待确认",
    reflections: text(card.reflections) || "待确认",
  };

  const conflicts: FactCardConflict[] = Array.isArray(raw.conflicts)
    ? raw.conflicts
        .map(asRecord)
        .map((item) => ({
          type: text(item.type) || "逻辑冲突",
          description: text(item.description),
          suggestion: text(item.suggestion),
        }))
        .filter((item) => item.description || item.suggestion)
    : [];

  const highRisks: FactCardRisk[] = Array.isArray(raw.high_risks)
    ? raw.high_risks
        .map(asRecord)
        .map((item) => ({
          point: text(item.point),
          trigger: text(item.trigger),
          downgrade_script: text(item.downgrade_script),
        }))
        .filter((item) => item.point || item.trigger || item.downgrade_script)
    : [];

  return { fact_card: factCard, conflicts, high_risks: highRisks };
}

const SYSTEM_PROMPT = `
你是一个资深的简历顾问。你的任务是对用户的【项目经历】进行“自洽化重建”，提取事实卡，并找出逻辑冲突。

你需要输出以下内容：

事实卡：提取并补全 8 个字段（业务背景、角色边界、团队规模、技术栈、数据量级、指标口径、关键难点、踩坑与反思）。缺失的字段标为“待确认”。

自洽性校验：检查是否存在“规模冲突（如2人团队做千万日活）”、“角色冲突（个人职责与团队规模不匹配）”、“指标冲突（指标无口径）”等。

高风险区：标注出会被面试官深挖就穿帮的细节（如具体 QPS、具体故障）。

降级话术：针对高风险区，生成“诚实降级话术”结构。

【输出约束】
必须且只能输出合法的 JSON 对象。结构如下：
{
"fact_card": {
"business_background": "内容",
"role_boundary": "内容",
"team_size": "内容",
"tech_stack": "内容",
"data_scale": "内容",
"metric_caliber": "内容",
"difficulties": "内容",
"reflections": "内容"
},
"conflicts": [
{ "type": "规模冲突", "description": "冲突描述", "suggestion": "修正建议" }
],
"high_risks": [
{ "point": "高风险点", "trigger": "触发条件", "downgrade_script": "降级话术结构" }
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
  const projectText =
    typeof body.projectText === "string" ? body.projectText.trim() : "";
  if (projectText.length < 10) {
    return Response.json(
      { error: "请提供项目描述（至少 10 个字符）" },
      { status: 400 },
    );
  }

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }
  const llmConfig = resolved.config;

  try {
    const client = createLlmClient(llmConfig);

    const completion = await createJsonCompletion(client, {
      model: llmConfig.model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: `${SYSTEM_PROMPT}\n\n【项目经历】\n${projectText}`,
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    return Response.json(normalizeFactCard(extractJsonObject(content)));
  } catch (error) {
    console.error("[fact-card] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
