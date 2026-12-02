"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  FileText,
  Image as ImageIcon,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { ensureLlmConfig } from "@/lib/llm-config";
import { fetchJson } from "@/lib/fetch-json";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/error-message";
import { exportDOMToImage, exportDOMToPDF } from "@/lib/export-dom";
import { saveAtsResume } from "@/lib/ats-storage";
import { ANALYSIS_ID_KEY } from "@/lib/storage-keys";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type {
  AtsResumeResult,
  FactCardFields,
  FactCardResult,
} from "@/lib/types";

const FACT_FIELDS: { key: keyof FactCardFields; label: string }[] = [
  { key: "business_background", label: "业务背景" },
  { key: "role_boundary", label: "角色边界" },
  { key: "team_size", label: "团队规模" },
  { key: "tech_stack", label: "技术栈" },
  { key: "data_scale", label: "数据量级" },
  { key: "metric_caliber", label: "指标口径" },
  { key: "difficulties", label: "关键难点" },
  { key: "reflections", label: "踩坑与反思" },
];

export default function FactCardPanel({
  projectName,
  projectText,
  jdText,
  initialData,
  onSaved,
  onClose,
  onStartDrill,
}: {
  projectName: string;
  projectText: string;
  jdText: string;
  initialData?: FactCardResult | null;
  onSaved?: (result: FactCardResult) => void;
  onClose: () => void;
  onStartDrill: (factCard: FactCardFields) => void;
}) {
  const [data, setData] = useState<FactCardResult | null>(initialData ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<keyof FactCardFields | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [atsLoading, setAtsLoading] = useState(false);
  const [atsResult, setAtsResult] = useState<AtsResumeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<"image" | "pdf" | null>(null);
  const [atsExporting, setAtsExporting] = useState(false);
  const startedRef = useRef(Boolean(initialData));
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const saveToWorkspace = useCallback(
    async (result: FactCardResult) => {
      const analysisId = sessionStorage.getItem(ANALYSIS_ID_KEY);
      if (!analysisId || !isSupabaseConfigured) return;

      try {
        const { error } = await getSupabaseClient()
          .from("fact_cards")
          .insert([
            {
              analysis_id: analysisId,
              project_name: projectName,
              fact_card_json: result,
            },
          ]);
        if (error) throw error;
        onSaved?.(result);
      } catch (err) {
        console.error("[fact-card] 保存事实卡失败:", err);
        const message = getErrorMessage(err, "保存失败，请稍后重试");
        toast.error(
          message.includes("Could not find the table")
            ? "数据表尚未创建，事实卡未保存到工作区"
            : "事实卡已生成，但保存到工作区失败",
        );
      }
    },
    [onSaved, projectName],
  );

  const load = useCallback(async () => {
    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      setData(null);
      setError("请先配置模型 API");
      return;
    }

    setLoading(true);
    setError(null);
    setData(null);

    try {
      const result = await fetchJson<FactCardResult>("/api/fact-card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectText, llmConfig }),
      });
      setData(result);
      void saveToWorkspace(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "AI 服务响应超时，请检查网络或模型配置。";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [projectText, saveToWorkspace]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  const pendingCount = data
    ? FACT_FIELDS.filter((field) =>
        data.fact_card[field.key].includes("待确认"),
      ).length
    : 0;

  function saveField() {
    if (!data || !editingKey) return;
    const value = draft.trim() || "待确认";
    setData({
      ...data,
      fact_card: { ...data.fact_card, [editingKey]: value },
    });
    setEditingKey(null);
    setDraft("");
  }

  async function handleGenerateAts() {
    if (!data || loading || atsLoading) return;

    if (!jdText.trim()) {
      toast.error("缺少目标 JD，请重新分析后再试");
      return;
    }

    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      toast.error("请先配置模型 API");
      return;
    }

    setAtsLoading(true);
    setAtsResult(null);

    try {
      const payload = await fetchJson<Record<string, unknown>>(
        "/api/generate-resume",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            factCardData: { project_name: projectName, ...data },
            jdText,
            llmConfig,
          }),
        },
      );

      const bullets = Array.isArray(payload.project_bullets)
        ? payload.project_bullets.filter(
            (item): item is string => typeof item === "string",
          )
        : [];
      if (bullets.length === 0) {
        toast.error("生成失败，请检查模型配置或稍后重试");
        return;
      }

      const nextAts: AtsResumeResult = {
        project_name:
          typeof payload.project_name === "string"
            ? payload.project_name
            : projectName,
        project_bullets: bullets,
        resume_summary:
          typeof payload.resume_summary === "string"
            ? payload.resume_summary
            : "",
      };
      setAtsResult(nextAts);

      const analysisId = sessionStorage.getItem(ANALYSIS_ID_KEY);
      if (analysisId) {
        saveAtsResume(analysisId, nextAts);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "生成失败，请检查模型配置或稍后重试",
      );
    } finally {
      setAtsLoading(false);
    }
  }

  async function handleCopy(key: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(
        () => setCopiedKey(null),
        2000,
      );
    } catch {
      toast.error("复制失败，请手动选择文本");
    }
  }

  async function handleExport(type: "image" | "pdf") {
    if (!data || exporting) return;
    setExportOpen(false);
    setExporting(type);

    const baseName = `${projectName || "项目"}-事实卡-ResumeProof`;
    try {
      if (type === "image") {
        await exportDOMToImage("fact-card-export", baseName);
        toast.success("图片已开始下载");
      } else {
        await exportDOMToPDF("fact-card-export", baseName);
        toast.success("PDF 已开始下载");
      }
    } catch (err) {
      console.error("[fact-card] 导出失败:", err);
      toast.error(
        err instanceof Error ? err.message : "导出失败，请稍后重试",
      );
    } finally {
      setExporting(null);
    }
  }

  async function handleExportAtsPdf() {
    if (!atsResult || atsExporting) return;
    setAtsExporting(true);
    try {
      await exportDOMToPDF(
        "ats-resume-export",
        `${atsResult.project_name || projectName}-ATS简历-ResumeProof`,
      );
      toast.success("PDF 已开始下载");
    } catch (err) {
      console.error("[ats] 导出 PDF 失败:", err);
      toast.error(
        err instanceof Error ? err.message : "导出失败，请稍后重试",
      );
    } finally {
      setAtsExporting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50">
      <header className="border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭事实卡"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
            >
              <BackIcon />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                项目事实卡
              </p>
              <p className="truncate text-[11px] text-zinc-400">
                {projectName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {initialData && (
              <span className="hidden rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 sm:inline">
                已保存
              </span>
            )}
            {data && pendingCount > 0 && (
              <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200">
                {pendingCount} 项待确认
              </span>
            )}
            {data && !loading && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setExportOpen((open) => !open)}
                  disabled={exporting !== null || editingKey !== null}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
                >
                  {exporting ? "导出中..." : (
                    <>
                      <span>📥</span>
                      <span className="hidden sm:inline">导出/分享</span>
                      <span className="sm:hidden">导出</span>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>

                {exportOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="关闭导出菜单"
                      onClick={() => setExportOpen(false)}
                      className="fixed inset-0 z-10 cursor-default"
                    />
                    <div className="absolute right-0 top-full z-20 mt-2 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                      <button
                        type="button"
                        onClick={() => void handleExport("image")}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        <ImageIcon className="h-4 w-4 text-emerald-600" />
                        导出为图片
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExport("pdf")}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        <FileText className="h-4 w-4 text-rose-500" />
                        导出为 PDF
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="hidden h-9 items-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-slate-900 sm:inline-flex"
            >
              关闭
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6 sm:px-6">
          {loading && (
            <div className="space-y-5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                <p className="text-[13px] leading-6 text-slate-500">
                  正在重建项目事实卡，核对业务背景、角色边界与指标口径…
                </p>
              </div>

              <section>
                <div className="flex items-end justify-between">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-16" />
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {FACT_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="rounded-2xl border border-zinc-200 bg-white p-4"
                    >
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-3 w-16" />
                        <Skeleton className="h-3 w-3 rounded-full" />
                      </div>
                      <div className="mt-3 space-y-2">
                        <Skeleton className="h-3 w-full" />
                        <Skeleton className="h-3 w-4/5" />
                        <Skeleton className="h-3 w-2/3" />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-zinc-200 bg-white p-4">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-6 rounded-full" />
                  <Skeleton className="h-4 w-24" />
                </div>
                <div className="mt-3 space-y-2">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-11/12" />
                </div>
              </section>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
              <p className="text-sm font-semibold text-rose-700">
                事实卡生成失败
              </p>
              <p className="mt-1 text-[13px] leading-6 text-rose-600">
                {error}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-zinc-700"
                >
                  重试
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 items-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-600 transition hover:border-zinc-300"
                >
                  先返回
                </button>
              </div>
            </div>
          )}

          {data && !loading && (
            <div
              id="fact-card-export"
              className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold tracking-[0.2em] text-emerald-600">
                    RESUMEPROOF · FACT CARD
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                    项目事实卡
                  </h1>
                  <p className="mt-1 break-words text-sm text-slate-500">
                    {projectName}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-600">
                  {8 - pendingCount} / 8 已确认
                </span>
              </div>

              <p
                data-html2canvas-ignore="true"
                className="text-[13px] leading-6 text-zinc-500"
              >
                黄色字段表示信息不足，需要你确认或补充；点击字段右上角的铅笔即可直接修正。确认后的内容会作为拷打室的唯一项目依据。
              </p>

              <section>
                <div className="flex items-end justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    事实卡 · 8 个字段
                  </h2>
                  <span className="text-[11px] text-zinc-400">
                    待确认 {pendingCount} / 8
                  </span>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {FACT_FIELDS.map((field) => (
                    <FactField
                      key={field.key}
                      label={field.label}
                      value={data.fact_card[field.key]}
                      editing={editingKey === field.key}
                      draft={draft}
                      onEdit={() => {
                        setEditingKey(field.key);
                        setDraft(data.fact_card[field.key]);
                      }}
                      onChange={setDraft}
                      onSave={saveField}
                      onCancel={() => {
                        setEditingKey(null);
                        setDraft("");
                      }}
                    />
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-500 text-[11px] font-bold text-white">
                    !
                  </span>
                  <h2 className="text-sm font-semibold text-rose-900">
                    自洽性校验
                  </h2>
                  <span className="text-[11px] text-rose-500">
                    {data.conflicts.length} 处冲突
                  </span>
                </div>

                {data.conflicts.length > 0 ? (
                  <ul className="mt-3 space-y-3">
                    {data.conflicts.map((conflict, index) => (
                      <li
                        key={`${conflict.type}-${index}`}
                        className="rounded-xl bg-white/80 p-3"
                      >
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                          {conflict.type}
                        </span>
                        <p className="mt-2 text-[13px] leading-6 text-zinc-700">
                          {conflict.description}
                        </p>
                        {conflict.suggestion && (
                          <p className="mt-2 text-[12px] leading-5 text-emerald-700">
                            <span className="font-medium">修正建议：</span>
                            {conflict.suggestion}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-[13px] leading-6 text-rose-700/80">
                    未发现明显的规模、角色或指标冲突，仍建议逐项确认黄色字段。
                  </p>
                )}
              </section>

              <section>
                <div className="flex items-end justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    高风险区
                  </h2>
                  <span className="text-[11px] text-zinc-400">
                    {data.high_risks.length} 个风险点
                  </span>
                </div>

                <div className="mt-3 space-y-3">
                  {data.high_risks.length > 0 ? (
                    data.high_risks.map((risk, index) => (
                      <div
                        key={`${risk.point}-${index}`}
                        className="rounded-2xl border border-amber-200 bg-white p-4"
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[10px] font-bold text-amber-700">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-slate-900">
                              {risk.point}
                            </p>
                            {risk.trigger && (
                              <p className="mt-1 text-[12px] leading-5 text-zinc-500">
                                <span className="font-medium text-zinc-600">
                                  触发条件：
                                </span>
                                {risk.trigger}
                              </p>
                            )}
                          </div>
                        </div>
                        {risk.downgrade_script && (
                          <div className="mt-3 rounded-xl bg-slate-50 p-3">
                            <p className="text-[11px] font-medium text-emerald-700">
                              诚实降级话术
                            </p>
                            <p className="mt-1 whitespace-pre-wrap text-[13px] leading-6 text-zinc-700">
                              {risk.downgrade_script}
                            </p>
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="rounded-2xl border border-zinc-200 bg-white p-4 text-[13px] text-zinc-500">
                      暂未识别到高风险点。
                    </p>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-[11px] text-zinc-400">
            确认事实卡后，可生成 ATS 简历或带上事实卡去拷打。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleGenerateAts()}
              disabled={!data || loading || atsLoading}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Sparkles className="h-4 w-4" />
              一键生成 ATS 简历
            </button>
            <button
              type="button"
              onClick={() => data && onStartDrill(data.fact_card)}
              disabled={!data || loading}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100"
            >
              带上事实卡去拷打
              <ArrowIcon />
            </button>
          </div>
        </div>
      </footer>

      {atsLoading && (
        <div className="fixed inset-0 z-[66] flex flex-col items-center justify-center gap-3 bg-white/85 px-6 text-center backdrop-blur">
          <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-emerald-200 border-t-emerald-600" />
          <p className="text-sm font-semibold text-slate-900">
            正在为你提炼黄金简历描述...
          </p>
          <p className="text-[11px] text-zinc-400">
            结合事实卡与目标 JD，生成 ATS 友好的项目经历
          </p>
        </div>
      )}

      {atsResult && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/40 p-4"
          onMouseDown={() => setAtsResult(null)}
        >
          <div
            className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  ATS 简历描述
                </h2>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {atsResult.project_name} · 基于事实卡与目标 JD 生成
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAtsResult(null)}
                aria-label="关闭 ATS 简历"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
              >
                ×
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-emerald-700">
                      个人优势总结
                    </p>
                    <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-7 text-zinc-700">
                      {atsResult.resume_summary || "暂无总结"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy("summary", atsResult.resume_summary)
                    }
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                      copiedKey === "summary"
                        ? "border-emerald-200 bg-white text-emerald-700"
                        : "border-emerald-200 bg-white text-emerald-600 hover:border-emerald-300"
                    }`}
                  >
                    {copiedKey === "summary" ? <CheckIcon /> : <CopyIcon />}
                    {copiedKey === "summary" ? "已复制" : "复制总结"}
                  </button>
                </div>
              </div>

              <div>
                <p className="text-[11px] font-medium text-zinc-400">
                  项目经历 Bullet Points
                </p>
                <div className="mt-2 space-y-2">
                  {atsResult.project_bullets.map((bullet, index) => {
                    const key = `bullet-${index}`;
                    return (
                      <div
                        key={`${bullet}-${index}`}
                        className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3"
                      >
                        <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-semibold text-white">
                          {index + 1}
                        </span>
                        <p className="min-w-0 flex-1 text-[13px] leading-7 text-zinc-700">
                          {bullet}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleCopy(key, bullet)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                            copiedKey === key
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800"
                          }`}
                        >
                          {copiedKey === key ? <CheckIcon /> : <CopyIcon />}
                          {copiedKey === key ? "已复制" : "复制本条"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-amber-50 px-3 py-2.5 text-[12px] leading-6 text-amber-700">
                所有描述均基于你的真实掌握度生成，面试时请保持此口径。
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 px-5 py-3">
              <button
                type="button"
                onClick={() => void handleExportAtsPdf()}
                disabled={atsExporting}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300"
              >
                <Download className="h-3.5 w-3.5" />
                {atsExporting ? "导出中..." : "导出简历片段 PDF"}
              </button>
              <button
                type="button"
                onClick={() => setAtsResult(null)}
                className="inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-zinc-700"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {atsResult && (
        <div
          id="ats-resume-export"
          aria-hidden="true"
          className="pointer-events-none fixed left-[-10000px] top-0 w-[794px] bg-white px-12 py-10 text-slate-900"
        >
          <header className="border-b-2 border-slate-900 pb-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-slate-500">
              ResumeProof · ATS Resume
            </p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              {atsResult.project_name}
            </h1>
          </header>

          <section className="mt-6">
            <h2 className="text-[13px] font-bold tracking-wide text-slate-900">
              个人优势总结
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-[13px] leading-7 text-slate-700">
              {atsResult.resume_summary || "暂无总结"}
            </p>
          </section>

          <section className="mt-6">
            <h2 className="text-[13px] font-bold tracking-wide text-slate-900">
              项目经历
            </h2>
            <ul className="mt-3 space-y-2.5">
              {atsResult.project_bullets.map((bullet, index) => (
                <li
                  key={`export-${bullet}-${index}`}
                  className="flex gap-3 text-[13px] leading-7 text-slate-700"
                >
                  <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-900" />
                  <span className="min-w-0 break-words">{bullet}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

function FactField({
  label,
  value,
  editing,
  draft,
  onEdit,
  onChange,
  onSave,
  onCancel,
}: {
  label: string;
  value: string;
  editing: boolean;
  draft: string;
  onEdit: () => void;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const pending = value.includes("待确认");

  return (
    <div
      className={`rounded-2xl border p-4 transition ${
        pending ? "border-amber-200 bg-amber-50/70" : "border-zinc-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-xs font-medium text-zinc-500">{label}</p>
          {pending && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700">
              待确认
            </span>
          )}
        </div>
        {!editing && (
          <button
            type="button"
            data-html2canvas-ignore="true"
            onClick={onEdit}
            aria-label={`编辑${label}`}
            className="text-zinc-300 transition hover:text-zinc-600"
          >
            <PencilIcon />
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-2">
          <textarea
            value={draft}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onCancel();
            }}
            rows={3}
            autoFocus
            className="w-full resize-y rounded-lg border border-amber-300 bg-white p-2.5 text-[13px] leading-6 text-zinc-800 outline-none focus:border-amber-400 focus:ring-4 focus:ring-amber-500/10"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-7 items-center rounded-full px-3 text-[11px] font-medium text-zinc-500 transition hover:bg-zinc-100"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onSave}
              className="inline-flex h-7 items-center rounded-full bg-amber-500 px-3 text-[11px] font-medium text-white transition hover:bg-amber-400"
            >
              保存
            </button>
          </div>
        </div>
      ) : (
        <p
          className={`mt-2 whitespace-pre-wrap text-[13px] leading-6 ${
            pending ? "text-amber-800" : "text-zinc-700"
          }`}
        >
          {value}
        </p>
      )}
    </div>
  );
}

function BackIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <path d="M19 12H5M11 18l-6-6 6-6" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
    >
      <path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
    >
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
