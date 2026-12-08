/**
 * 统一的前端 JSON 请求封装：
 * - 防止服务端 / 网关返回 HTML 错误页时 JSON.parse 直接崩溃
 * - 网络异常、超时、非 JSON 响应统一转成可展示的中文错误
 * - 服务端返回的 { error } 会原样透出，便于定位模型配置问题
 */
export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    const detail =
      error instanceof Error && error.message
        ? error.message
        : "请检查网络连接";
    throw new Error(`网络请求失败：${detail}`);
  }

  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!response.ok) {
      const detail = text.slice(0, 240).trim() || "响应不是 JSON";
      throw new Error(`接口返回 HTTP ${response.status}：${detail}`);
    }
    throw new Error("AI 服务响应超时，请检查网络或模型配置。");
  }

  if (!response.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "请求失败，请稍后重试";
    throw new Error(`接口返回 HTTP ${response.status}：${message}`);
  }

  return data as T;
}
