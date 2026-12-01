"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ensureLlmConfig } from "@/lib/llm-config";
import type { CandidateProject, CandidatesResult } from "@/lib/types";
import { usePassedProjects } from "@/lib/usePassedProjects";

function relationTone(status: string) {
  if (status.includes("已做过")) {
    return {
      label: "已做过",
      badge: "bg-emerald-50 text-emerald-700 ring-emerald-200",
      pending: false,
    };
  }
  if (status.includes("验证通过")) {
    return {
      label: "验证通过",
      badge: "bg-sky-50 text-sky-700 ring-sky-200",
      pending: false,
    };
  }
  return {
    label: "待验证",
    badge: "bg-amber-50 text-amber-700 ring-amber-200",
    pending: true,
  };
}

function matchTone(score: number): string {
  if (score >= 75) return "text-emerald-600";
  if (score >= 55) return "text-amber-500";
  return "text-rose-500";
}

export default function CandidatesPanel({
  projectName,
  projectMatchPercentage,
  jdText,
  missingAbilities,
  rejectedProjects,
  onClose,
  onSelect,
  onTrain,
}: {
  projectName: string;
  projectMatchPercentage: number;
  jdText: string;
  missingAbilities: string[];
  rejectedProjects: string[];
  onClose: () => void;
  onSelect: (candidate: CandidateProject) => void;
  onTrain: (candidate: CandidateProject) => void;
}) {
  const { isPassed } = usePassedProjects();
  const [candidates, setCandidates] = useState<CandidateProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);
  const rejectedRef = useRef<string[]>(rejectedProjects);

  const runRequest = useCallback(
    async (rejected: string[]) => {
      const llmConfig = ensureLlmConfig();
      if (!llmConfig) {
        setError("请先配置模型 API");
        return;
      }

      setLoading(true);
      setError(null);
      setCandidates([]);

      const rejectedList = Array.from(
        new Set([projectName, ...rejected]),
      );

      try {
        const response = await fetch("/api/candidates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            currentProjectName: projectName,
            jdText,
            missingAbilities,
            rejectedProjects: rejectedList,
            llmConfig,
          }),
        });
        const json = await response.json();

        if (!response.ok) {
          throw new Error(json?.error ?? "候选项目生成失败，请稍后重试");
        }

        const result = json as CandidatesResult;
        setCandidates(result.candidates);
        rejectedRef.current = rejectedList;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "候选项目生成失败，请稍后重试",
        );
      } finally {
        setLoading(false);
      }
    },
    [jdText, missingAbilities, projectName],
  );

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runRequest(rejectedRef.current);
  }, [runRequest]);

  function refresh() {
    const merged = Array.from(
      new Set([
        ...rejectedRef.current,
        ...candidates.map((candidate) => candidate.project_name),
      ]),
    );
    void runRequest(merged);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50">
      <header className="border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭换项目发散"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
            >
              <BackIcon />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                换项目发散
              </p>
              <p className="truncate text-[11px] text-zinc-400">
                为「{projectName}」寻找替代项目
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200 sm:inline">
              通关后才能写入简历
            </span>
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
        <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 sm:px-6">
          <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-6 text-emerald-800">
            当前项目匹配度为 {projectMatchPercentage}%，你可以选择继续优化原项目，或从中挑选一个新项目。
          </p>
          <p className="text-[13px] leading-6 text-zinc-500">
            候选项目会优先覆盖你已经具备的真实经历。必须通过「速成特训」的严格拷打，才能解锁事实卡并写入简历。
          </p>

          {loading && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center">
              <span className="mx-auto block h-6 w-6 animate-spin rounded-full border-2 border-zinc-200 border-t-emerald-500" />
              <p className="mt-3 text-sm text-zinc-500">
                AI 正在为你搜罗高性价比项目...
              </p>
              <p className="mt-1 text-[11px] text-zinc-400">
                从真实经历、内部工具、开源项目与业务推演四个方向生成
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
              <p className="text-sm font-semibold text-rose-700">
                候选项目生成失败
              </p>
              <p className="mt-1 text-[13px] leading-6 text-rose-600">
                {error}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void runRequest(rejectedRef.current)}
                  className="inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-zinc-700"
                >
                  重试
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 items-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-600 transition hover:border-zinc-300"
                >
                  返回
                </button>
              </div>
            </div>
          )}

          {!loading &&
            !error &&
            candidates.map((candidate, index) => (
              <CandidateCard
                key={`${candidate.project_name}-${index}`}
                candidate={candidate}
                passed={isPassed(candidate.project_name)}
                disabled={loading}
                onRefresh={refresh}
                onTrain={() => onTrain(candidate)}
                onSelect={() => onSelect(candidate)}
              />
            ))}

          {!loading && !error && candidates.length === 0 && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
              暂未生成候选项目，可以点击重新发散再试一次。
            </div>
          )}

          <p className="pt-2 text-center text-[11px] text-zinc-400">
            候选由大模型生成，写入简历前请务必用真实经历核验。
          </p>
        </div>
      </div>
    </div>
  );
}

function CandidateCard({
  candidate,
  passed,
  disabled,
  onRefresh,
  onTrain,
  onSelect,
}: {
  candidate: CandidateProject;
  passed: boolean;
  disabled: boolean;
  onRefresh: () => void;
  onTrain: () => void;
  onSelect: () => void;
}) {
  const relation = relationTone(candidate.real_relation_status);
  const tutorial = candidate.project_tutorial ?? {
    architecture_overview: "",
    core_tech_points: [],
    interview_pitfalls: [],
  };

  return (
    <section className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              {candidate.project_name}
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ${relation.badge}`}
            >
              {relation.label}
            </span>
            {passed ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                已通关
              </span>
            ) : (
              <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-600 ring-1 ring-rose-200">
                未通关
              </span>
            )}
            <span className="rounded-full bg-slate-50 px-2.5 py-0.5 text-[11px] text-zinc-500 ring-1 ring-zinc-200">
              {candidate.source}
            </span>
          </div>
          {candidate.reason && (
            <p className="mt-1.5 text-[13px] leading-6 text-zinc-500">
              {candidate.reason}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p
            className={`text-2xl font-semibold tabular-nums ${matchTone(candidate.match_percentage)}`}
          >
            {candidate.match_percentage}%
          </p>
          <p className="text-[10px] text-zinc-400">匹配度</p>
        </div>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div
          className="h-full rounded-full bg-emerald-500"
          style={{ width: `${candidate.match_percentage}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <ScoreTag label="匹配" value={candidate.scores.match} />
        <ScoreTag label="学习成本" value={candidate.scores.learning_cost} />
        <ScoreTag label="被追问风险" value={candidate.scores.risk} />
        <ScoreTag label="差异化" value={candidate.scores.differentiation} />
        <ScoreTag label="需真动手" value={candidate.scores.need_hands_on} />
      </div>

      <details className="group mt-4 rounded-xl border border-amber-200 bg-amber-50/60">
        <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-medium text-amber-800 transition hover:text-amber-900">
          导师讲解 · 项目速成预习
        </summary>
        <div className="space-y-3 border-t border-amber-200 px-3 py-3">
          <div>
            <p className="text-[11px] font-medium text-amber-700">
              架构总览
            </p>
            <p className="mt-1 text-[12px] leading-6 text-zinc-700">
              {tutorial.architecture_overview || "暂无讲解，可进入速成特训查看完整内容"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-emerald-700">
              核心技术点
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {tutorial.core_tech_points.length > 0 ? (
                tutorial.core_tech_points.map((point, index) => (
                  <li
                    key={`${point}-${index}`}
                    className="text-[12px] leading-6 text-zinc-600 before:mr-1.5 before:text-emerald-500 before:content-['·']"
                  >
                    {point}
                  </li>
                ))
              ) : (
                <li className="text-[12px] text-zinc-400">暂无</li>
              )}
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-medium text-rose-600">
              面试坑点与标准答法
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {tutorial.interview_pitfalls.length > 0 ? (
                tutorial.interview_pitfalls.map((pitfall, index) => (
                  <li
                    key={`${pitfall}-${index}`}
                    className="text-[12px] leading-6 text-zinc-700 before:mr-1.5 before:text-rose-400 before:content-['·']"
                  >
                    {pitfall}
                  </li>
                ))
              ) : (
                <li className="text-[12px] text-zinc-400">暂无</li>
              )}
            </ul>
          </div>
        </div>
      </details>

      <details className="group mt-4 rounded-xl border border-zinc-200 bg-slate-50/60">
        <summary className="cursor-pointer list-none px-3 py-2.5 text-xs font-medium text-zinc-600 transition hover:text-slate-900">
          展开技术落点与撞车检测
        </summary>
        <div className="space-y-3 border-t border-zinc-200 px-3 py-3">
          <div>
            <p className="text-[11px] font-medium text-zinc-400">
              技术点业务落点
            </p>
            <ul className="mt-2 space-y-2">
              {candidate.tech_landing.length > 0 ? (
                candidate.tech_landing.map((landing, index) => (
                  <li
                    key={`${landing.tech}-${index}`}
                    className="rounded-lg bg-white p-2.5 ring-1 ring-zinc-100"
                  >
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                      {landing.tech}
                    </span>
                    <p className="mt-1.5 text-[12px] leading-5 text-zinc-600">
                      <span className="font-medium text-zinc-700">
                        业务场景：
                      </span>
                      {landing.business_scenario}
                    </p>
                    <p className="mt-0.5 text-[12px] leading-5 text-zinc-600">
                      <span className="font-medium text-zinc-700">
                        必然性：
                      </span>
                      {landing.necessity}
                    </p>
                  </li>
                ))
              ) : (
                <li className="text-[12px] text-zinc-400">暂无技术落点</li>
              )}
            </ul>
          </div>
          <div>
            <p className="text-[11px] font-medium text-zinc-400">
              撞车检测
            </p>
            <p className="mt-1 text-[12px] leading-6 text-zinc-600">
              {candidate.collision_detection || "未提供"}
            </p>
          </div>
        </div>
      </details>

      <div className="mt-4 flex flex-col gap-2 border-t border-zinc-100 pt-4">
        <p
          className={`text-[11px] font-medium ${
            passed ? "text-emerald-600" : "text-rose-500"
          }`}
        >
          {passed
            ? "✅ 已解锁：可写入简历"
            : "🔒 需通过特训拷打解锁"}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={disabled}
            className="inline-flex h-10 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 transition hover:border-zinc-300 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-zinc-300"
          >
            重新发散
          </button>
          <button
            type="button"
            onClick={onTrain}
            disabled={disabled}
            className="inline-flex h-10 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 px-4 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-100 disabled:text-zinc-300"
          >
            进入速成特训
          </button>
          <button
            type="button"
            onClick={onSelect}
            disabled={!passed || disabled}
            className="inline-flex h-10 items-center justify-center rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-400"
          >
            生成事实卡并写入简历
          </button>
        </div>
      </div>
    </section>
  );
}

function ScoreTag({ label, value }: { label: string; value: number }) {
  return (
    <span className="rounded-full bg-slate-50 px-2.5 py-1 text-[11px] text-zinc-500 ring-1 ring-zinc-200">
      {label}
      <span className="ml-1 font-semibold text-zinc-800">{value}</span>
    </span>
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
