"use client";

import Link from "next/link";
import { useState } from "react";
import DrillRoom from "@/components/DrillRoom";
import type { BankQuestion } from "@/lib/types";
import { useQuestionBank } from "@/lib/useQuestionBank";

const NODE_ORDER = [
  "业务背景",
  "角色边界",
  "架构分层",
  "技术选型",
  "核心数据流",
  "难点与坑",
  "指标口径",
];

function masteryTone(status: string) {
  if (status.includes("🔴")) {
    return {
      label: "🔴 被问住",
      badge: "bg-rose-100 text-rose-700",
      border: "border-rose-200",
      red: true,
    };
  }
  if (status.includes("🟢")) {
    return {
      label: "🟢 答得好",
      badge: "bg-emerald-100 text-emerald-700",
      border: "border-slate-200",
      red: false,
    };
  }
  return {
    label: "🟡 答得磕绊",
    badge: "bg-amber-100 text-amber-700",
    border: "border-slate-200",
    red: false,
  };
}

function groupQuestions(questions: BankQuestion[]) {
  const groups = new Map<string, BankQuestion[]>();

  questions.forEach((question) => {
    const node = question.mapped_node || "其他";
    groups.set(node, [...(groups.get(node) ?? []), question]);
  });

  return Array.from(groups.entries())
    .map(([node, items]) => ({ node, items }))
    .sort((a, b) => {
      const aIndex = NODE_ORDER.indexOf(a.node);
      const bIndex = NODE_ORDER.indexOf(b.node);
      const aValue = aIndex === -1 ? NODE_ORDER.length : aIndex;
      const bValue = bIndex === -1 ? NODE_ORDER.length : bIndex;
      if (aValue !== bValue) return aValue - bValue;
      return a.node.localeCompare(b.node, "zh-Hans-CN");
    });
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export default function QuestionBankPage() {
  const { questions } = useQuestionBank();
  const [drillQuestion, setDrillQuestion] = useState<BankQuestion | null>(
    null,
  );

  const groups = groupQuestions(questions);
  const redCount = questions.filter((question) =>
    question.mastery_status.includes("🔴"),
  ).length;
  const yellowCount = questions.filter((question) =>
    question.mastery_status.includes("🟡"),
  ).length;
  const greenCount = questions.filter((question) =>
    question.mastery_status.includes("🟢"),
  ).length;

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-8 sm:px-6">
        <p className="text-xs font-medium tracking-widest text-emerald-600">
          追问题库回流
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          我的真实题库
        </h1>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          按项目节点分组复盘题目，被问住的题可以直接带进拷打室重练。
        </p>

        <section className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="题目总数" value={questions.length} />
          <StatCard label="🔴 被问住" value={redCount} />
          <StatCard label="🟡 答得磕绊" value={yellowCount} />
          <StatCard label="🟢 答得好" value={greenCount} />
        </section>

        {questions.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">
              题库还是空的
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] leading-6 text-slate-500">
              回到求职看板，点击「录入真实面试复盘」，把这次面试被问到的题目收进来。
            </p>
            <Link
              href="/dashboard"
              className="mt-4 inline-flex h-10 items-center justify-center rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-700"
            >
              回到看板
            </Link>
          </div>
        ) : (
          <div className="mt-8 space-y-8">
            {groups.map((group) => (
              <section key={group.node}>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {group.node}
                  </h2>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] tabular-nums text-slate-500">
                    {group.items.length}
                  </span>
                </div>

                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  {group.items.map((question) => {
                    const tone = masteryTone(question.mastery_status);
                    return (
                      <article
                        key={question.id}
                        className={`rounded-xl border bg-white p-4 shadow-sm transition-all duration-200 hover:shadow-md ${tone.border}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="text-sm font-semibold leading-6 text-slate-900">
                            {question.question_text}
                          </p>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${tone.badge}`}
                          >
                            {tone.label}
                          </span>
                        </div>

                        <p className="mt-2 text-[12px] leading-5 text-slate-500">
                          <span className="font-medium text-slate-600">
                            考察点：
                          </span>
                          {question.focus_point || "未识别"}
                        </p>

                        <p className="mt-1 text-[11px] text-slate-400">
                          {question.company} · {question.position} ·{" "}
                          {formatDate(question.createdAt)}
                        </p>

                        {tone.red && (
                          <div className="mt-3 rounded-xl bg-rose-50 p-3">
                            <p className="text-[11px] font-medium text-rose-600">
                              卡壳原因
                            </p>
                            <p className="mt-0.5 text-[13px] leading-6 text-rose-700">
                              {question.stuck_reason ||
                                "未识别到具体卡壳原因"}
                            </p>
                          </div>
                        )}

                        {tone.red && (
                          <div className="mt-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setDrillQuestion(question)}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800"
                            >
                              去拷打室重练
                              <ArrowIcon />
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {drillQuestion && (
        <DrillRoom
          projectInfo={{
            company: drillQuestion.company,
            position: drillQuestion.position,
            interview_question: drillQuestion.question_text,
            focus_point: drillQuestion.focus_point,
            mapped_node: drillQuestion.mapped_node,
            stuck_reason: drillQuestion.stuck_reason,
          }}
          projectName={`重练：${drillQuestion.question_text}`}
          initialPrompt={`请针对这道面试题重新提问，并按照追问阶梯逐层深入：${drillQuestion.question_text}。考察点：${drillQuestion.focus_point}。我上次的卡壳原因：${drillQuestion.stuck_reason}。`}
          onClose={() => setDrillQuestion(null)}
        />
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
        {value}
      </p>
    </div>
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
      className="h-3.5 w-3.5"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
