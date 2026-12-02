"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore, useState } from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import CandidatesPanel from "@/components/CandidatesPanel";
import DimensionRadar from "@/components/DimensionRadar";
import DrillRoom from "@/components/DrillRoom";
import FactCardPanel from "@/components/FactCardPanel";
import ProjectTrainingPanel from "@/components/ProjectTrainingPanel";
import { Progress } from "@/components/ui/progress";
import ReversePanel from "@/components/ReversePanel";
import { DIMENSIONS } from "@/lib/dimensions";
import { getErrorMessage } from "@/lib/error-message";
import {
  ANALYSIS_ID_KEY,
  JD_KEY,
  RESULT_KEY,
} from "@/lib/storage-keys";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type {
  AnalysisReport,
  CandidateProject,
  FactCardRecord,
  FactCardResult,
  ProjectEvaluation,
} from "@/lib/types";

const CARD =
  "min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-200 hover:border-emerald-200/70 hover:shadow-[0_0_0_1px_rgba(16,185,129,0.12),0_18px_40px_-24px_rgba(15,23,42,0.3)] sm:p-6";

type ReportSnapshot = AnalysisReport | null | undefined;

let cachedRaw: string | null | undefined;
let cachedSnapshot: ReportSnapshot;

function isAnalysisReport(value: unknown): value is AnalysisReport {
  if (typeof value !== "object" || value === null) return false;
  const report = value as Record<string, unknown>;
  return (
    Array.isArray(report.projects) &&
    typeof report.jd_analysis === "object" &&
    report.jd_analysis !== null
  );
}

function getSnapshot(): ReportSnapshot {
  const raw = sessionStorage.getItem(RESULT_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      cachedSnapshot = isAnalysisReport(parsed) ? parsed : null;
    } catch {
      cachedSnapshot = null;
    }
  }
  return cachedSnapshot;
}

function getServerSnapshot(): ReportSnapshot {
  return undefined;
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function matchTone(score: number): string {
  if (score >= 75) return "text-emerald-600";
  if (score >= 55) return "text-amber-500";
  return "text-rose-500";
}

function matchBarTone(score: number): string {
  if (score >= 75) return "bg-emerald-500";
  if (score >= 55) return "bg-amber-400";
  return "bg-rose-500";
}

function statusTone(status: string): string {
  if (status.includes("可主推")) {
    return "bg-emerald-100 text-emerald-700";
  }
  if (status.includes("补深")) {
    return "bg-amber-100 text-amber-700";
  }
  return "bg-rose-100 text-rose-700";
}

function getMatchPercentage(value: unknown): number {
  const parsed =
    typeof value === "number"
      ? value
      : Number.parseFloat(String(value ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function isReplaceProject(project: ProjectEvaluation): boolean {
  const status = typeof project.status === "string" ? project.status : "";
  return (
    status.includes("换项目") ||
    status.includes("更换") ||
    getMatchPercentage(project.match_percentage) < 55
  );
}

function buildProjectText(project: ProjectEvaluation): string {
  return [
    `项目名称：${project.project_name}`,
    `当前匹配状态：${project.status}（${project.match_percentage}%）`,
    `加权得分：${project.weighted_score} / 5`,
    `评估结论：${project.status_reason}`,
    project.triggers.length > 0
      ? `风险触发：${project.triggers.join("；")}`
      : "",
    "七维评分理由：",
    ...DIMENSIONS.map(
      (dimension) =>
        `- ${dimension.label}：${project.reasons[dimension.key]}`,
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

function buildCandidateText(candidate: CandidateProject): string {
  return [
    `项目名称：${candidate.project_name}`,
    `来源：${candidate.source}`,
    `真实关系状态：${candidate.real_relation_status}`,
    `匹配度：${candidate.match_percentage}%`,
    `推荐理由：${candidate.reason}`,
    "技术点业务落点：",
    ...candidate.tech_landing.map(
      (landing) =>
        `- ${landing.tech}｜业务场景：${landing.business_scenario}｜必然性：${landing.necessity}`,
    ),
    `撞车检测：${candidate.collision_detection}`,
    `架构总览：${candidate.project_tutorial?.architecture_overview ?? ""}`,
    "核心技术点：",
    ...(candidate.project_tutorial?.core_tech_points ?? []).map(
      (point) => `- ${point}`,
    ),
    "面试坑点与标准答法：",
    ...(candidate.project_tutorial?.interview_pitfalls ?? []).map(
      (pitfall) => `- ${pitfall}`,
    ),
    `五维评分：匹配 ${candidate.scores.match}/5，学习成本 ${candidate.scores.learning_cost}/5，被追问风险 ${candidate.scores.risk}/5，差异化 ${candidate.scores.differentiation}/5，需真动手 ${candidate.scores.need_hands_on}/5`,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildJdFallback(jdAnalysis: AnalysisReport["jd_analysis"]): string {
  return [
    jdAnalysis.core_abilities.length > 0
      ? `核心能力：${jdAnalysis.core_abilities.join("、")}`
      : "",
    jdAnalysis.tech_stack.length > 0
      ? `技术栈：${jdAnalysis.tech_stack.join("、")}`
      : "",
    jdAnalysis.scenarios.length > 0
      ? `业务场景：${jdAnalysis.scenarios.join("、")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export default function ResultPage() {
  const report = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [factCardTarget, setFactCardTarget] = useState<{
    projectName: string;
    projectText: string;
    jdText: string;
  } | null>(null);
  const [candidateSource, setCandidateSource] = useState<{
    project: ProjectEvaluation;
    jdText: string;
  } | null>(null);
  const [trainingCandidate, setTrainingCandidate] =
    useState<CandidateProject | null>(null);
  const [reverseTarget, setReverseTarget] = useState<{
    jdText: string;
    projectInfo: string;
    projectName: string;
  } | null>(null);
  const [drillTarget, setDrillTarget] = useState<{
    projectInfo: unknown;
    projectName: string;
  } | null>(null);
  const [savedFactCards, setSavedFactCards] = useState<
    Record<string, FactCardResult>
  >({});
  const [viewingFactCard, setViewingFactCard] = useState<{
    projectName: string;
    result: FactCardResult;
  } | null>(null);

  useEffect(() => {
    const analysisId = sessionStorage.getItem(ANALYSIS_ID_KEY);
    if (!analysisId || !isSupabaseConfigured) return;

    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await getSupabaseClient()
          .from("fact_cards")
          .select("id, analysis_id, project_name, fact_card_json, created_at")
          .eq("analysis_id", analysisId)
          .order("created_at", { ascending: false });
        if (error) throw error;
        if (cancelled) return;

        const map: Record<string, FactCardResult> = {};
        for (const row of (data ?? []) as FactCardRecord[]) {
          if (!map[row.project_name]) {
            map[row.project_name] = row.fact_card_json;
          }
        }
        setSavedFactCards(map);
      } catch (err) {
        console.error("[result] 读取已保存事实卡失败:", err);
        const message = getErrorMessage(
          err,
          "读取已保存的事实卡失败",
        );
        if (!cancelled && !message.includes("Could not find the table")) {
          toast.error("读取已保存的事实卡失败，请稍后重试");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (report === undefined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50">
        <p className="text-sm text-slate-400">正在读取分析结果…</p>
      </div>
    );
  }

  if (report === null) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-slate-50 px-6 text-center">
        <p className="text-lg font-semibold text-slate-900">还没有分析结果</p>
        <p className="max-w-sm text-sm leading-6 text-slate-500">
          请回到首页，粘贴简历与目标岗位 JD 后点击「开始分析」。
        </p>
        <Link
          href="/"
          className="inline-flex h-11 items-center justify-center rounded-full bg-slate-900 px-6 text-sm font-medium text-white transition hover:bg-slate-700"
        >
          返回首页
        </Link>
      </div>
    );
  }

  const { jd_analysis, projects, overall_recommendation } = report;

  function getJdText(): string {
    const storedJd = sessionStorage.getItem(JD_KEY) ?? "";
    return storedJd.trim() || buildJdFallback(jd_analysis);
  }

  function handleOpenReverse() {
    const best =
      projects.find(
        (project) =>
          project.project_name === overall_recommendation.best_project,
      ) ?? projects[0];
    if (!best) return;

    setReverseTarget({
      jdText: getJdText(),
      projectInfo: buildProjectText(best),
      projectName: best.project_name,
    });
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pt-8">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              分析完成
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              这份简历的匹配情况
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {projects.length > 0 && (
              <button
                type="button"
                onClick={handleOpenReverse}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 text-xs font-medium text-amber-700 transition hover:bg-amber-100"
              >
                <MicIcon />
                准备反问
              </button>
            )}
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
            >
              <BackIcon />
              重新分析
            </Link>
          </div>
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-3">
          <section className="rounded-xl bg-slate-900 p-6 text-white lg:col-span-2">
            <p className="text-xs font-medium tracking-widest text-emerald-400">
              整体建议
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">
              {overall_recommendation.action}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-7 text-zinc-300">
              {overall_recommendation.summary}
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs text-zinc-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              最值得主推：{overall_recommendation.best_project}
            </div>
          </section>

          <section className={CARD}>
            <h2 className="text-sm font-semibold text-slate-900">JD 解构</h2>
            <div className="mt-4 space-y-3">
              <ChipGroup
                label="核心能力"
                items={jd_analysis.core_abilities}
                tone="emerald"
              />
              <ChipGroup
                label="技术栈"
                items={jd_analysis.tech_stack}
                tone="zinc"
              />
              <ChipGroup
                label="业务场景"
                items={jd_analysis.scenarios}
                tone="sky"
              />
            </div>
          </section>
        </div>

        <section className="mt-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium tracking-widest text-emerald-600">
                项目评估
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                逐项拆解，找到最该被追问的地方
              </h2>
            </div>
            <p className="text-xs text-slate-400">{projects.length} 个项目</p>
          </div>

          {projects.length > 0 ? (
            <div className="mt-5 space-y-5">
              {projects.map((project, index) => (
                <ProjectCard
                  key={`${project.project_name}-${index}`}
                  project={project}
                  savedFactCard={savedFactCards[project.project_name]}
                  onViewFactCard={() => {
                    const saved = savedFactCards[project.project_name];
                    if (saved) {
                      setViewingFactCard({
                        projectName: project.project_name,
                        result: saved,
                      });
                    }
                  }}
                  onFactCard={() =>
                    setFactCardTarget({
                      projectName: project.project_name,
                      projectText: buildProjectText(project),
                      jdText: getJdText(),
                    })
                  }
                  onFindAlternatives={() => {
                    const storedJd = sessionStorage.getItem(JD_KEY) ?? "";
                    setCandidateSource({
                      project,
                      jdText:
                        storedJd.trim() || buildJdFallback(jd_analysis),
                    });
                  }}
                  onDrill={() =>
                    setDrillTarget({
                      projectInfo: project,
                      projectName: project.project_name,
                    })
                  }
                />
              ))}
            </div>
          ) : (
            <div className={`${CARD} mt-5 text-sm text-slate-500`}>
              没有解析到项目经历，请补充项目描述后重新分析。
            </div>
          )}
        </section>

        <div className="mt-10 flex justify-center">
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center rounded-lg bg-slate-900 px-7 text-sm font-medium text-white transition-colors hover:bg-slate-800"
          >
            换一份简历再试试
          </Link>
        </div>
      </main>

      {reverseTarget && (
        <ReversePanel
          jdText={reverseTarget.jdText}
          projectInfo={reverseTarget.projectInfo}
          projectName={reverseTarget.projectName}
          onClose={() => setReverseTarget(null)}
        />
      )}

      {candidateSource && (
        <CandidatesPanel
          projectName={candidateSource.project.project_name}
          projectMatchPercentage={getMatchPercentage(
            candidateSource.project.match_percentage,
          )}
          jdText={candidateSource.jdText}
          missingAbilities={[]}
          rejectedProjects={projects
            .filter((project) => isReplaceProject(project))
            .map((project) => project.project_name)}
          onClose={() => setCandidateSource(null)}
          onSelect={(candidate) => {
            setCandidateSource(null);
            setFactCardTarget({
              projectName: candidate.project_name,
              projectText: buildCandidateText(candidate),
              jdText: candidateSource?.jdText ?? getJdText(),
            });
          }}
          onTrain={(candidate) => setTrainingCandidate(candidate)}
        />
      )}

      {trainingCandidate && (
        <ProjectTrainingPanel
          candidate={trainingCandidate}
          onClose={() => setTrainingCandidate(null)}
          onGenerateFactCard={(candidate) => {
            setTrainingCandidate(null);
            setCandidateSource(null);
            setFactCardTarget({
              projectName: candidate.project_name,
              projectText: buildCandidateText(candidate),
              jdText: candidateSource?.jdText ?? getJdText(),
            });
          }}
        />
      )}

      {factCardTarget && (
        <FactCardPanel
          projectName={factCardTarget.projectName}
          projectText={factCardTarget.projectText}
          jdText={factCardTarget.jdText}
          onSaved={(result) => {
            setSavedFactCards((prev) => ({
              ...prev,
              [factCardTarget.projectName]: result,
            }));
          }}
          onClose={() => setFactCardTarget(null)}
          onStartDrill={(factCard) => {
            const projectName = factCardTarget.projectName;
            setFactCardTarget(null);
            setDrillTarget({ projectInfo: factCard, projectName });
          }}
        />
      )}

      {viewingFactCard && (
        <FactCardPanel
          projectName={viewingFactCard.projectName}
          projectText=""
          jdText={getJdText()}
          initialData={viewingFactCard.result}
          onClose={() => setViewingFactCard(null)}
          onStartDrill={(factCard) => {
            const projectName = viewingFactCard.projectName;
            setViewingFactCard(null);
            setDrillTarget({ projectInfo: factCard, projectName });
          }}
        />
      )}

      {drillTarget && (
        <DrillRoom
          projectInfo={drillTarget.projectInfo}
          projectName={drillTarget.projectName}
          onClose={() => setDrillTarget(null)}
        />
      )}
    </div>
  );
}

function ProjectCard({
  project,
  savedFactCard,
  onViewFactCard,
  onFactCard,
  onFindAlternatives,
  onDrill,
}: {
  project: ProjectEvaluation;
  savedFactCard?: FactCardResult;
  onViewFactCard: () => void;
  onFactCard: () => void;
  onFindAlternatives: () => void;
  onDrill: () => void;
}) {
  const statusText = typeof project.status === "string" ? project.status : "";
  const matchPercentage = getMatchPercentage(project.match_percentage);
  const isReplace = isReplaceProject(project);
  const triggers = Array.isArray(project.triggers) ? project.triggers : [];

  return (
    <motion.section
      className={CARD}
      whileHover={{ y: -2, scale: 1.006 }}
      transition={{ type: "spring", stiffness: 260, damping: 24 }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">
            {project.project_name}
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            加权得分 {project.weighted_score} / 5
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusTone(statusText)}`}
          >
            {statusText || "未知状态"}
          </span>
          <span
            className={`text-xl font-semibold tabular-nums sm:text-2xl ${matchTone(matchPercentage)}`}
          >
            {matchPercentage}%
          </span>
        </div>
      </div>

      <div className="mt-4">
        <Progress
          value={matchPercentage}
          className="h-2"
          indicatorClassName={matchBarTone(matchPercentage)}
        />
      </div>

      <div className="mt-4 grid items-center gap-4 sm:grid-cols-2">
        <DimensionRadar scores={project.scores} />
        <div className="space-y-2.5">
          {DIMENSIONS.map((dimension) => (
            <DimensionBar
              key={dimension.key}
              label={dimension.label}
              score={project.scores[dimension.key]}
            />
          ))}
        </div>
      </div>

      {triggers.length > 0 && (
        <div className="mt-4 rounded-xl bg-rose-50/70 px-3 py-2">
          <p className="text-[11px] font-medium text-rose-600">风险触发</p>
          <p className="mt-0.5 text-[13px] leading-6 text-rose-700">
            {triggers.join(" · ")}
          </p>
        </div>
      )}

      <p className="mt-4 break-words text-[13px] leading-6 text-slate-500">
        {project.status_reason}
      </p>

      {isReplace && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5">
          <p className="text-[12px] font-medium leading-6 text-rose-600">
            该项目与目标 JD 匹配度较低，建议更换。
          </p>
        </div>
      )}

      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium text-slate-400 transition hover:text-slate-700">
          查看七维评分理由
        </summary>
        <ul className="mt-2 space-y-1.5">
          {DIMENSIONS.map((dimension) => (
            <li
              key={dimension.key}
              className="text-[13px] leading-6 text-slate-500"
            >
              <span className="font-medium text-zinc-700">
                {dimension.label}：
              </span>
              {project.reasons[dimension.key]}
            </li>
          ))}
        </ul>
      </details>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p
          className={`text-[11px] ${
            isReplace ? "font-medium text-rose-500" : "text-slate-400"
          }`}
        >
          {isReplace
            ? "建议优先寻找替代项目，避免真实面试中翻车"
            : "先重建事实卡，再进入拷打室更稳"}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {isReplace ? (
            <button
              type="button"
              onClick={onFindAlternatives}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-rose-600 px-5 text-sm font-medium text-white transition-colors hover:bg-rose-500"
            >
              <CompassIcon />
              寻找替代项目
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onFindAlternatives}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-transparent px-4 text-sm font-medium text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-800"
              >
                换一个项目
              </button>
              {savedFactCard ? (
                <button
                  type="button"
                  onClick={onViewFactCard}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
                >
                  <CheckIcon />
                  已生成事实卡
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onFactCard}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <FactCardIcon />
                  生成事实卡
                </button>
              )}
              <button
                type="button"
                onClick={onDrill}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                进入拷打室
                <ArrowIcon />
              </button>
            </>
          )}
        </div>
      </div>
    </motion.section>
  );
}

function DimensionBar({ label, score }: { label: string; score: number }) {
  const tone =
    score >= 4
      ? "bg-emerald-500"
      : score >= 3
        ? "bg-amber-400"
        : "bg-rose-400";

  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-[11px] text-slate-500">{label}</span>
      <Progress
        value={(Math.min(5, Math.max(0, score)) / 5) * 100}
        className="h-1.5 flex-1"
        indicatorClassName={tone}
      />
      <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-slate-500">
        {score}/5
      </span>
    </div>
  );
}

function ChipGroup({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: "emerald" | "zinc" | "sky";
}) {
  const toneClass = {
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200/60",
    zinc: "bg-slate-50 text-zinc-600 ring-zinc-200",
    sky: "bg-sky-50 text-sky-700 ring-sky-200/60",
  }[tone];

  return (
    <div>
      <p className="text-[11px] font-medium text-slate-400">{label}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {items.length > 0 ? (
          items.map((item) => (
            <span
              key={item}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${toneClass}`}
            >
              {item}
            </span>
          ))
        ) : (
          <span className="text-xs text-zinc-300">—</span>
        )}
      </div>
    </div>
  );
}

function MicIcon() {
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
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
    </svg>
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
      className="h-3.5 w-3.5"
    >
      <path d="M19 12H5M11 18l-6-6 6-6" />
    </svg>
  );
}

function FactCardIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="11" r="2" />
      <path d="M13 10h5M13 14h5M6.5 16.5c.4-1.4 1.4-2 2.5-2s2.1.6 2.5 2" />
    </svg>
  );
}

function CompassIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2.2 5-5 2.2 2.2-5z" />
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
      className="h-4 w-4"
    >
      <path d="M20 6 9 17l-5-5" />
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
