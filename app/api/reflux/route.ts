import type { RefluxQuestion } from "@/lib/types";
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

function normalizeMastery(value: unknown): string {
  const status = text(value).toLowerCase();
  if (status.includes("🔴") || status.includes("红") || status.includes("red")) {
    return "🔴";
  }
  if (
    status.includes("🟢") ||
    status.includes("绿") ||
    status.includes("green")
  ) {
    return "🟢";
  }
  return "🟡";
}

const SYSTEM_PROMPT = `
你是一个专业的面试复盘分析助手。用户会提供他刚经历的真实面试复盘。
你的任务是提取里面的题目，进行结构化分析。

规则：

提取每道题的原话、考察点。

将题目映射到对应的项目节点类型（业务背景/角色边界/架构分层/技术选型/核心数据流/难点与坑/指标口径）。

根据用户复盘的描述，判定其掌握度：被问住/答不出 → 🔴；答得磕绊 → 🟡；答得好 → 🟢。

如果被问住，提取卡壳原因。

【输出约束】
必须且只能输出合法的 JSON 对象。结构如下：
{
"questions": [
{
"question_text": "题目原话",
"focus_point": "考察点",
"mapped_node": "技术选型",
"mastery_status": "🔴",
"stuck_reason": "没答上Kafka的零拷贝原理"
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
  const interviewNotes =
    typeof body.interviewNotes === "string"
      ? body.interviewNotes.trim()
      : "";
  if (interviewNotes.length < 10) {
    return Response.json(
      { error: "请提供面试复盘内容（至少 10 个字符）" },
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
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `【面试复盘】\n${interviewNotes}`,
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);

    const questions: RefluxQuestion[] = Array.isArray(parsed.questions)
      ? parsed.questions
          .map(asRecord)
          .map((item) => ({
            question_text: text(item.question_text),
            focus_point: text(item.focus_point),
            mapped_node: text(item.mapped_node) || "其他",
            mastery_status: normalizeMastery(item.mastery_status),
            stuck_reason: text(item.stuck_reason),
          }))
          .filter((item) => item.question_text)
      : [];

    return Response.json({ questions });
  } catch (error) {
    console.error("[reflux] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
