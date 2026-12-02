import type { AtsResumeResult } from "@/lib/types";

const STORAGE_KEY = "resumeproof:ats-resumes";

export type StoredAtsResume = AtsResumeResult & {
  analysisId: string;
  savedAt: string;
};

function readAll(): StoredAtsResume[] {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter((item): item is StoredAtsResume => {
      if (typeof item !== "object" || item === null) return false;
      const record = item as Record<string, unknown>;
      return (
        typeof record.analysisId === "string" &&
        typeof record.project_name === "string" &&
        Array.isArray(record.project_bullets) &&
        typeof record.resume_summary === "string" &&
        typeof record.savedAt === "string"
      );
    });
  } catch {
    return [];
  }
}

/** 生成 ATS 描述后立即落盘，供简历拼装器读取 */
export function saveAtsResume(
  analysisId: string,
  result: AtsResumeResult,
): void {
  if (!analysisId) return;

  const next: StoredAtsResume = {
    ...result,
    analysisId,
    savedAt: new Date().toISOString(),
  };
  const rest = readAll().filter(
    (item) =>
      !(
        item.analysisId === analysisId &&
        item.project_name === result.project_name
      ),
  );

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([next, ...rest]));
}

export function getAtsResumes(analysisId: string): StoredAtsResume[] {
  if (!analysisId) return [];
  return readAll().filter((item) => item.analysisId === analysisId);
}
