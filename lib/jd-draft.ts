let draftJd = "";

/** 从看板跳转首页前暂存 JD，首页初始化时读取一次 */
export function setJdDraft(text: string): void {
  draftJd = text;
}

export function getJdDraft(): string {
  return draftJd;
}

export function clearJdDraft(): void {
  draftJd = "";
}
