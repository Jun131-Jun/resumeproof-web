import {
  createLlmClient,
  llmErrorResponse,
  resolveLlmConfig,
  sseResponse,
  streamChatCompletion,
} from "@/lib/llm-server";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

const SYSTEM_PROMPT = `
你是面试复盘专家。请阅读用户提供的面经文本，提取每道题、考察点和用户的掌握情况。
使用 Markdown 输出，结构如下：

## 复盘总结
用 2-4 句话总结这次面试的整体表现，指出最需要补强的 1-2 个方向。

## 题目清单
1. **题目：** 题目原话或准确概括
   - **考察点：** 这道题在考察什么能力
   - **掌握情况：** [评估: 🔴]
2. **题目：** ...
   - **考察点：** ...
   - **掌握情况：** [评估: 🟡]

要求：
- 掌握情况只能是 [评估: 🔴]（被问住）、[评估: 🟡]（磕巴）、[评估: 🟢]（流畅）三种之一。
- 每道题都必须包含独立的 [评估: ...] 标记。
- 如果原文没有明确题目，不要编造，只提取能确认的题目。
- 不要输出 JSON，不要使用代码块。
`.trim();

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  const reviewText =
    typeof body.reviewText === "string" ? body.reviewText.trim() : "";
  if (reviewText.length < 10) {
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
    const stream = streamChatCompletion(client, {
      model: llmConfig.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `【面试复盘原文】\n${reviewText}`,
        },
      ],
    });
    return sseResponse(stream);
  } catch (error) {
    return llmErrorResponse(error, "review");
  }
}
