import type { TimelineDiagnosis, TimelineDiagnosisItem } from "@/lib/types";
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

function daysSince(date: string): number {
  const timestamp = new Date(date).getTime();
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000));
}

function normalize(raw: Record<string, unknown>): TimelineDiagnosis {
  const items: TimelineDiagnosisItem[] = Array.isArray(raw.items)
    ? raw.items
        .map(asRecord)
        .map((item) => {
          const days = Number(item.days_stale);
          return {
            company: text(item.company),
            position: text(item.position),
            days_stale: Number.isFinite(days) ? Math.max(0, Math.round(days)) : 0,
            advice: text(item.advice),
            script: text(item.script),
          };
        })
        .filter((item) => item.advice || item.script)
    : [];

  return {
    summary: text(raw.summary) || "已完成卡点诊断。",
    items,
  };
}

const SYSTEM_PROMPT = `
你是一位资深的求职教练，擅长帮助候选人把停滞的求职进度重新推动起来。

用户会提供一组超过 7 天没有更新状态的岗位记录。请针对每个岗位，给出一个 15 分钟内可以完成的、具体可执行的行动建议。

要求：
1. 建议必须是今天就能完成的单步动作，例如：发一封 3 句话的跟进邮件、补充一个作品链接、约内推人聊 10 分钟、准备一个 60 秒的岗位匹配陈述。
2. 不要给出“继续等待”“提升自己”“多投递”这类空泛建议。
3. 如果岗位已明确拒绝或已拿到 Offer，请给出归档、转为长期联系或复盘的行动，不要建议无效跟进。
4. 每个岗位给出一段可直接使用的话术 / 邮件正文（script），控制在 3-5 句话。
5. 使用中文。

【输出约束】
必须且只能输出合法的 JSON 对象，不要包含 Markdown 代码块。结构如下：
{
"summary": "对整体卡点情况的 2-3 句诊断",
"items": [
{
"company": "公司名",
"position": "岗位名",
"days_stale": 10,
"advice": "15 分钟内可完成的动作",
"script": "可直接复制使用的简短话术或邮件正文"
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
  const rawRecords = Array.isArray(body.records) ? body.records : [];

  const records = rawRecords
    .map(asRecord)
    .map((record) => {
      const company = text(record.company);
      const position = text(record.position);
      const status = text(record.status) || "已投递";
      const lastUpdated = text(record.lastUpdated);
      const history = Array.isArray(record.history)
        ? record.history
            .map(asRecord)
            .map((entry) => ({
              status: text(entry.status),
              date: text(entry.date),
              note: text(entry.note) || undefined,
            }))
            .filter((entry) => entry.status)
        : [];

      return {
        company,
        position,
        status,
        lastUpdated,
        days_stale: daysSince(lastUpdated),
        history,
      };
    })
    .filter((record) => record.company && record.position)
    .slice(0, 20);

  if (records.length === 0) {
    return Response.json(
      { error: "没有可诊断的卡点岗位" },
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
      temperature: 0.4,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `【超期岗位记录】\n${JSON.stringify(records, null, 2)}`,
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    return Response.json(normalize(extractJsonObject(content)));
  } catch (error) {
    console.error("[timeline-diagnose] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
