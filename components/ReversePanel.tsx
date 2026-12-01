"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ensureLlmConfig } from "@/lib/llm-config";
import type { ReverseQuestion, ReverseResult } from "@/lib/types";

const ROLE_OPTIONS = ["技术Leader", "HR", "高管", "未知"];

const ROLE_HINTS: Record<string, string> = {
  技术Leader: "侧重技术栈演进、业务挑战、代码质量与新人上手路径",
  HR: "侧重团队文化、晋升机制、绩效评估与岗位真实性",
  高管: "侧重业务战略、行业判断、组织架构与资源投入",
  未知: "按通用高质量反问生成，避开薪资、考勤等雷区",
};

export default function ReversePanel({
  jdText: initialJdText,
  projectInfo,
  projectName,
  onClose,
}: {
  jdText: string;
  projectInfo: unknown;
  projectName: string;
  onClose: () => void;
}) {
  const [role, setRole] = useState("技术Leader");
  const [jdText, setJdText] = useState(initialJdText);
  const [result, setResult] = useState<ReverseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    if (jdText.trim().length < 10) {
      setToast("JD 太短，请补充后再试");
      return;
    }

    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      setToast("请先配置模型 API");
      return;
    }

    setLoading(true);
    setResult(null);

    try {
      const response = await fetch("/api/reverse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jdText, projectInfo, interviewerRole: role, llmConfig }),
      });

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        setToast("生成失败，请稍后重试");
        return;
      }

      const payload =
        typeof data === "object" && data !== null
          ? (data as Record<string, unknown>)
          : {};

      if (!response.ok) {
        setToast(
          typeof payload.error === "string"
            ? payload.error
            : "生成失败，请稍后重试",
        );
        return;
      }

      const questions = Array.isArray(payload.questions)
        ? (payload.questions as ReverseQuestion[])
        : [];
      if (questions.length === 0) {
        setToast("生成失败，请稍后重试");
        return;
      }

      setResult(payload as ReverseResult);
    } catch {
      setToast("生成失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy(index: number, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      setTimeout(() => {
        setCopiedIndex((current) => (current === index ? null : current));
      }, 1600);
    } catch {
      setToast("复制失败，请手动选择文本");
    }
  }

  const activeRole = result?.interviewer_role || role;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center">
      <div className="my-8 w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="sticky top-0 flex items-start justify-between gap-3 rounded-t-3xl border-b border-zinc-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">准备反问</h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              优势项目：{projectName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭反问准备"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            ×
          </button>
        </div>

        <div className="p-5">
          {!result ? (
            <form onSubmit={handleGenerate} className="space-y-4">
              <label className="block">
                <span className="text-xs font-medium text-zinc-600">
                  面试官身份
                </span>
                <select
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  disabled={loading}
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none transition focus:border-emerald-400"
                >
                  {ROLE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-[11px] text-zinc-400">
                  {ROLE_HINTS[role]}
                </span>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-zinc-600">
                  目标 JD
                </span>
                <textarea
                  value={jdText}
                  onChange={(event) => setJdText(event.target.value)}
                  rows={6}
                  disabled={loading}
                  placeholder="粘贴目标岗位 JD，反问会结合其中的具体名词生成"
                  className="mt-1.5 w-full resize-y rounded-xl border border-zinc-200 bg-white p-3 text-sm leading-6 outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10 disabled:bg-slate-50"
                />
              </label>

              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] text-zinc-400">优势项目</p>
                <p className="mt-1 text-sm font-medium text-zinc-800">
                  {projectName}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  反问会尽量结合你的项目经历，避免空泛问题
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={loading}
                  className="inline-flex h-10 items-center rounded-full px-4 text-sm font-medium text-zinc-500 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:text-zinc-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={loading || jdText.trim().length < 10}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-300"
                >
                  {loading && (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  )}
                  {loading ? "正在生成反问…" : "生成反问"}
                </button>
              </div>
            </form>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-zinc-600">
                  针对{" "}
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
                    {activeRole}
                  </span>{" "}
                  的 {result.questions.length} 个反问
                </p>
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="text-xs font-medium text-zinc-400 transition hover:text-zinc-700"
                >
                  重新选择
                </button>
              </div>

              <div className="mt-4 space-y-3">
                {result.questions.map((question, index) => (
                  <article
                    key={`${question.question}-${index}`}
                    className="rounded-2xl border border-zinc-200 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold leading-6 text-slate-900">
                        {question.question}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(index, question.question)
                        }
                        className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                          copiedIndex === index
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-zinc-200 bg-white text-zinc-500 hover:border-zinc-300 hover:text-zinc-800"
                        }`}
                      >
                        {copiedIndex === index ? "已复制" : "复制"}
                      </button>
                    </div>

                    <details className="mt-3 group">
                      <summary className="cursor-pointer list-none text-xs font-medium text-zinc-400 transition hover:text-zinc-700">
                        展开为什么问 & 追问应对
                      </summary>
                      <div className="mt-2 space-y-2">
                        <div className="rounded-xl bg-slate-50 p-3">
                          <p className="text-[11px] font-medium text-zinc-400">
                            为什么问这个
                          </p>
                          <p className="mt-1 text-[13px] leading-6 text-zinc-600">
                            {question.reason || "暂无"}
                          </p>
                        </div>
                        <div className="rounded-xl bg-emerald-50/60 p-3">
                          <p className="text-[11px] font-medium text-emerald-700">
                            追问应对策略
                          </p>
                          <p className="mt-1 text-[13px] leading-6 text-zinc-600">
                            {question.followup_strategy || "暂无"}
                          </p>
                        </div>
                      </div>
                    </details>
                  </article>
                ))}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-10 items-center rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-700"
                >
                  完成
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-rose-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
