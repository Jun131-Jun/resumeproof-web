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

export function createLlmClient(config: LlmConfig): OpenAI {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    timeout: 60_000,
    maxRetries: 1,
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
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();

  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("模型未返回 JSON 结构");
  }

  const parsed: unknown = JSON.parse(match[0]);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("模型返回的不是 JSON 对象");
  }
  return parsed as Record<string, unknown>;
}
