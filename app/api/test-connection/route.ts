import { createLlmClient, parseLlmConfig } from "@/lib/llm-server";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function describeError(error: unknown): string {
  const messages: string[] = [];

  function push(message: string) {
    const trimmed = message.trim();
    if (trimmed && !messages.includes(trimmed)) {
      messages.push(trimmed);
    }
  }

  function walk(value: unknown, depth: number) {
    if (!value || depth > 3) return;

    if (value instanceof Error) {
      push(value.message);

      const nestedErrors = (value as { errors?: unknown }).errors;
      if (Array.isArray(nestedErrors)) {
        nestedErrors.forEach((item) => walk(item, depth + 1));
      }

      const cause = (value as { cause?: unknown }).cause;
      if (cause) walk(cause, depth + 1);
    }
  }

  walk(error, 0);
  return messages.length > 0
    ? messages.join("；").slice(0, 500)
    : "连接失败，请检查配置";
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  const config = parseLlmConfig(body.llmConfig);
  if (!config) {
    return Response.json(
      { error: "请完整填写 API 地址、模型名称和 API 密钥" },
      { status: 400 },
    );
  }

  if (config.protocol !== "openai") {
    return Response.json(
      { error: "当前仅支持 OpenAI Chat Completions 协议" },
      { status: 400 },
    );
  }

  try {
    const client = createLlmClient(config);
    const completion = await client.chat.completions.create({
      model: config.model,
      temperature: 0,
      max_tokens: 16,
      messages: [{ role: "user", content: "请只回复 OK" }],
    });

    const message =
      completion.choices[0]?.message?.content?.trim() || "OK";

    return Response.json({ ok: true, message, model: config.model });
  } catch (error) {
    const detail = describeError(error);
    console.error("[test-connection] 连接失败:", detail);

    return Response.json(
      { ok: false, error: detail },
      { status: 500 },
    );
  }
}
