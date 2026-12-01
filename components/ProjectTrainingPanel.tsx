"use client";

import DrillRoom from "@/components/DrillRoom";
import type { CandidateProject } from "@/lib/types";
import { usePassedProjects } from "@/lib/usePassedProjects";

export default function ProjectTrainingPanel({
  candidate,
  onClose,
  onGenerateFactCard,
}: {
  candidate: CandidateProject;
  onClose: () => void;
  onGenerateFactCard: (candidate: CandidateProject) => void;
}) {
  const { isPassed, markPassed } = usePassedProjects();
  const passed = isPassed(candidate.project_name);
  const tutorial = candidate.project_tutorial ?? {
    architecture_overview: "",
    core_tech_points: [],
    interview_pitfalls: [],
  };

  const initialPrompt =
    "我已经读完项目速成讲解，请开始严格拷打。请逐层验证我是否真正掌握这个项目，并覆盖讲解中的所有面试坑点。这是通关模式：我答不出时只给答题思路骨架，不要直接给答案。";

  return (
    <div className="fixed inset-0 z-[55] flex flex-col bg-slate-50">
      <header className="border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭速成特训"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
            >
              <BackIcon />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">
                项目速成特训
              </p>
              <p className="truncate text-[11px] text-zinc-400">
                {candidate.project_name}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {passed && (
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                已通关
              </span>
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
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-6 text-amber-800">
            温馨提示：本模块旨在让你真正掌握项目细节。只有通过本模块的严格拷打，系统才会允许将此项目写入你的简历，防止你在真实面试中翻车。
          </div>

          <section className="space-y-3">
            <div className="flex items-end justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                预习资料
              </h2>
              <span className="text-[11px] text-zinc-400">
                先读再练，效果更好
              </span>
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4">
              <p className="text-[11px] font-medium text-zinc-400">
                架构总览
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-7 text-zinc-700">
                {tutorial.architecture_overview || "暂无讲解"}
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <p className="text-[11px] font-medium text-emerald-700">
                  核心技术点
                </p>
                <ul className="mt-2 space-y-2">
                  {tutorial.core_tech_points.length > 0 ? (
                    tutorial.core_tech_points.map((point, index) => (
                      <li
                        key={`${point}-${index}`}
                        className="text-[13px] leading-6 text-zinc-600 before:mr-1.5 before:text-emerald-500 before:content-['·']"
                      >
                        {point}
                      </li>
                    ))
                  ) : (
                    <li className="text-[13px] text-zinc-400">暂无</li>
                  )}
                </ul>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                <p className="text-[11px] font-medium text-amber-700">
                  面试坑点与标准答法
                </p>
                <ul className="mt-2 space-y-2">
                  {tutorial.interview_pitfalls.length > 0 ? (
                    tutorial.interview_pitfalls.map((pitfall, index) => (
                      <li
                        key={`${pitfall}-${index}`}
                        className="text-[13px] leading-6 text-zinc-700 before:mr-1.5 before:text-amber-500 before:content-['·']"
                      >
                        {pitfall}
                      </li>
                    ))
                  ) : (
                    <li className="text-[13px] text-zinc-400">暂无</li>
                  )}
                </ul>
              </div>
            </div>
          </section>

          <section>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  严格拷打
                </h2>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  完成 L5/L6 且累计 3 次 🟢 后自动通关
                </p>
              </div>
              {!passed && (
                <span className="text-[11px] font-medium text-rose-500">
                  🔒 事实卡未解锁
                </span>
              )}
            </div>

            <div className="mt-3">
              <DrillRoom
                projectInfo={candidate}
                projectName={candidate.project_name}
                initialPrompt={initialPrompt}
                embedded
                trainingMode
                onPassed={() => markPassed(candidate.project_name)}
                onClose={onClose}
              />
            </div>
          </section>
        </div>
      </div>

      {passed && (
        <div className="border-t border-emerald-200 bg-emerald-50">
          <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className="text-sm font-medium text-emerald-800">
              ✅ 已解锁：可写入简历
            </p>
            <button
              type="button"
              onClick={() => onGenerateFactCard(candidate)}
              className="inline-flex h-10 items-center justify-center rounded-full bg-emerald-600 px-5 text-sm font-medium text-white transition hover:bg-emerald-500"
            >
              生成事实卡并写入简历
            </button>
          </div>
        </div>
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
