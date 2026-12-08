type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; error: string };

/**
 * 读取 SSE 流式响应，持续把累计正文回调给页面。
 * 返回完整的模型输出。
 */
export async function streamChatRequest(
  url: string,
  body: unknown,
  onFullText: (fullText: string) => void,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    const detail =
      error instanceof Error && error.message
        ? error.message
        : "请检查网络连接";
    console.error("[stream] 请求失败:", url, error);
    throw new Error(`网络请求失败：${detail}`);
  }

  const contentType = response.headers.get("content-type") ?? "";

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message = "";
    try {
      const data: unknown = text ? JSON.parse(text) : null;
      if (
        typeof data === "object" &&
        data !== null &&
        typeof (data as { error?: unknown }).error === "string"
      ) {
        message = (data as { error: string }).error;
      }
    } catch {
      // 非 JSON 错误页，保留原始文本
    }
    const detail = (message || text.slice(0, 240)).trim();
    console.error(
      "[stream] HTTP 错误:",
      url,
      response.status,
      detail || "(empty body)",
    );
    throw new Error(
      `接口返回 HTTP ${response.status}${detail ? `：${detail}` : ""}`,
    );
  }

  if (!response.body) {
    throw new Error("当前浏览器不支持流式响应，请更换浏览器后重试。");
  }

  if (contentType && !contentType.includes("text/event-stream")) {
    const text = await response.text().catch(() => "");
    console.error(
      "[stream] 非流式响应:",
      url,
      response.status,
      contentType,
      text.slice(0, 240),
    );
    throw new Error(
      `接口返回了非流式响应（HTTP ${response.status}${
        contentType ? `，${contentType}` : ""
      }）${text ? `：${text.slice(0, 240).trim()}` : ""}`,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  function handleEvent(raw: string) {
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data) continue;

      let event: StreamEvent;
      try {
        event = JSON.parse(data) as StreamEvent;
      } catch {
        continue;
      }

      if (event.type === "delta") {
        fullText += event.text;
        onFullText(fullText);
      } else if (event.type === "error") {
        throw new Error(event.error || "流式输出失败，请稍后重试");
      }
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      events.forEach(handleEvent);
    }

    buffer += decoder.decode();
    if (buffer.trim()) handleEvent(buffer);

    return fullText;
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // 忽略取消失败
    }
    throw error;
  }
}

/** 拆分「自然语言正文 + 分隔符 + JSON」 */
export function splitStreamResult(
  fullText: string,
  delimiter: string,
): { text: string; json: string } {
  const index = fullText.indexOf(delimiter);
  if (index === -1) {
    return { text: fullText.trim(), json: "" };
  }
  return {
    text: fullText.slice(0, index).trim(),
    json: fullText.slice(index + delimiter.length).trim(),
  };
}

/** 从模型输出中提取 JSON 对象（客户端版本） */
export function parseStreamJson(value: string): Record<string, unknown> {
  const match = value.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("AI 返回格式错误，未找到结构化结果");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    throw new Error("AI 返回格式错误，结构化结果解析失败");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("AI 返回的结构化结果格式错误");
  }
  return parsed as Record<string, unknown>;
}
