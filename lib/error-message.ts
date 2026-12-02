/** 兼容 Error、Supabase PostgrestError 等错误对象的统一取文案 */
export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "object" && error !== null) {
    const candidate = error as {
      message?: unknown;
      error_description?: unknown;
    };
    if (typeof candidate.message === "string" && candidate.message) {
      return candidate.message;
    }
    if (
      typeof candidate.error_description === "string" &&
      candidate.error_description
    ) {
      return candidate.error_description;
    }
  }
  return fallback;
}
