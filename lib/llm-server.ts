import OpenAI from "openai";
import type { LlmConfig, LlmProtocol } from "@/lib/types";

export const JSON_ONLY_SUFFIX =
  "请务必且只能输出合法的 JSON 对象，不要包含任何多余字符。";

function normalizeProtocol(value: unknown): LlmProtocol {
  return value === "anthropic" ? "anthropic" : "openai";
}

export function parseLlmConfig(value: unknown): LlmConfig | null {
  if (typeof value !== "object" || value === null) return null;

  const raw = value as Record<string, unknown>;
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  const baseUrl =
    typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "";
  const model = typeof raw.model === "string" ? raw.model.trim() : "";
  if (!apiKey || !baseUrl || !model) return null;

  const providerId =
    typeof raw.providerId === "string" ? raw.providerId.trim() : "";
  const displayName =
    typeof raw.displayName === "string" ? raw.displayName.trim() : "";

  return {
    providerId,
    displayName: displayName || providerId || "自定义配置",
    baseUrl: baseUrl.replace(/\/+$/, ""),
    protocol: normalizeProtocol(raw.protocol),
    apiKey,
    model,
  };
}

export type LlmConfigResolution =
  | { config: LlmConfig }
  | { error: string };

export function resolveLlmConfig(value: unknown): LlmConfigResolution {
  const config = parseLlmConfig(value);
  if (!config) {
    return { error: "未配置模型 API Key" };
  }
  if (config.protocol !== "openai") {
    return { error: "当前仅支持 OpenAI Chat Completions 协议" };
  }
  return { config };
}

export function createLlmClient(
  config: LlmConfig,
  options: { timeout?: number; maxRetries?: number } = {},
): OpenAI {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    timeout: options.timeout ?? 60_000,
    maxRetries: options.maxRetries ?? 1,
  });
}

/**
 * 优先使用 response_format 强制 JSON；
 * 若模型不支持，则降级为提示词约束并重试，后续解析统一用正则提取 JSON。
 */
export async function createJsonCompletion(
  client: OpenAI,
  options: {
    model: string;
    temperature: number;
    messages: OpenAI.Chat.ChatCompletionMessageParam[];
  },
): Promise<OpenAI.Chat.ChatCompletion> {
  const { model, temperature, messages } = options;

  try {
    return await client.chat.completions.create({
      model,
      temperature,
      response_format: { type: "json_object" },
      messages,
    });
  } catch (error) {
    console.warn(
      "[llm] response_format 不支持，降级为提示词约束重试:",
      error instanceof Error ? error.message : error,
    );

    const retryMessages = messages.map((message, index) =>
      index === 0 &&
      message.role === "system" &&
      typeof message.content === "string"
        ? {
            ...message,
            content: `${message.content}\n\n${JSON_ONLY_SUFFIX}`,
          }
        : message,
    );

    return await client.chat.completions.create({
      model,
      temperature,
      messages: retryMessages,
    });
  }
}

/** 用正则提取 JSON，兼容模型输出前后夹带解释文字或代码块的情况 */
export function extractJsonObject(content: string): Record<string, unknown> {
  const rawText = typeof content === "string" ? content : "";
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("大模型返回格式错误，未找到 JSON");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    throw new Error("大模型返回格式错误，JSON 解析失败");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("大模型返回的不是 JSON 对象");
  }
  return parsed as Record<string, unknown>;
}

/**
 * 所有大模型 API 的统一兜底：无论发生什么异常，都返回 JSON，
 * 避免平台在 5xx 时替换成 HTML 错误页导致前端解析失败。
 */
export function llmErrorResponse(
  error: unknown,
  scope: string,
  fallback = "服务器处理超时或异常",
): Response {
  console.error(`[${scope}] 大模型调用失败:`, error);

  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const message =
    raw.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***").trim().slice(0, 300) ||
    fallback;

  return Response.json({ error: message }, { status: 500 });
}

export type StreamPayload =
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; error: string };

/**
 * 把 OpenAI 的流式响应转成 SSE：
 * - delta：自然语言正文片段
 * - done：正常结束
 * - error：流式调用失败，前端可据此提示错误
 */
export function streamChatCompletion(
  client: OpenAI,
  options: {
    model: string;
    temperature: number;
    messages: OpenAI.Chat.ChatCompletionMessageParam[];
    errorMessage?: string;
  },
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let abortController: AbortController | null = null;
  let closed = false;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      abortController = new AbortController();
      const send = (payload: StreamPayload) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
          );
        } catch {
          // 客户端已断开，停止后续写入
          closed = true;
        }
      };

      try {
        const stream = await client.chat.completions.create(
          {
            model: options.model,
            temperature: options.temperature,
            messages: options.messages,
            stream: true,
          },
          { signal: abortController.signal },
        );

        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content ?? "";
          if (text) send({ type: "delta", text });
        }
        send({ type: "done" });
      } catch (error) {
        if (!closed) {
          console.error("[llm] 流式调用失败:", error);
          const raw =
            error instanceof Error
              ? error.message
              : "服务器处理超时或异常";
          const message =
            options.errorMessage ??
            (raw
              .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-***")
              .trim()
              .slice(0, 300) ||
              "服务器处理超时或异常");
          send({ type: "error", error: message });
        }
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            // controller 可能已经关闭
          }
        }
      }
    },
    cancel() {
      closed = true;
      abortController?.abort();
    },
  });
}

export function sseResponse(stream: ReadableStream<Uint8Array>): Response {
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
