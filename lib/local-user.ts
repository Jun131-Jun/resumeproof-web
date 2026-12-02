const USER_ID_KEY = "resumeproof:user-id";

/** 局域网 http 等非安全上下文下 crypto.randomUUID 不可用，提供兜底 */
function createUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    const value = char === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

/** 读取（必要时创建）当前浏览器的本地用户 ID */
export function getLocalUserId(): string {
  if (typeof window === "undefined") return "";
  const existing = window.localStorage.getItem(USER_ID_KEY);
  if (existing) return existing;
  const id = createUuid();
  window.localStorage.setItem(USER_ID_KEY, id);
  return id;
}
