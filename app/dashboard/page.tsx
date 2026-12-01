"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Trash2 } from "lucide-react";
import { setJdDraft } from "@/lib/jd-draft";
import { ensureLlmConfig } from "@/lib/llm-config";
import type {
  JobRecord,
  JobStatus,
  RefluxQuestion,
  TimelineDiagnosis,
} from "@/lib/types";
import {
  JOB_STATUSES,
  daysSince,
  useJobTracker,
} from "@/lib/useJobTracker";
import { useQuestionBank } from "@/lib/useQuestionBank";

const INTERVIEW_STATUSES: string[] = ["一面", "二面", "HR面", "Offer"];
const PASSED_RESUME_STATUSES: string[] = [
  "笔试",
  "一面",
  "二面",
  "HR面",
  "Offer",
];

export default function DashboardPage() {
  const router = useRouter();
  const { records, addRecord, updateStatus, deleteRecord } = useJobTracker();
  const { questions: bankQuestions, addQuestions } = useQuestionBank();
  const [showAdd, setShowAdd] = useState(false);
  const [showReflux, setShowReflux] = useState(false);
  const [showDiagnosis, setShowDiagnosis] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const total = records.length;
  const interviewed = records.filter(
    (record) =>
      INTERVIEW_STATUSES.includes(record.status) ||
      record.history.some((entry) =>
        INTERVIEW_STATUSES.includes(entry.status),
      ),
  ).length;
  const offers = records.filter((record) => record.status === "Offer").length;
  const passedResume = records.filter((record) =>
    record.history.some((entry) =>
      PASSED_RESUME_STATUSES.includes(entry.status),
    ),
  ).length;
  const passRate = total > 0 ? Math.round((passedResume / total) * 100) : 0;
  const staleRecords = records.filter(
    (record) => daysSince(record.lastUpdated) > 7,
  );
  const redQuestions = bankQuestions.filter((question) =>
    question.mastery_status.includes("🔴"),
  ).length;
  const yellowQuestions = bankQuestions.filter((question) =>
    question.mastery_status.includes("🟡"),
  ).length;
  const greenQuestions = bankQuestions.filter((question) =>
    question.mastery_status.includes("🟢"),
  ).length;

  function handlePrepare(record: JobRecord) {
    setJdDraft(record.jdText ?? "");
    router.push("/");
  }

  function handleDelete(record: JobRecord) {
    if (
      window.confirm(
        `确定删除「${record.company} · ${record.position}」吗？`,
      )
    ) {
      deleteRecord(record.id);
    }
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              求职控制台
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              把每一次投递都盯到结果
            </h1>
            <p className="mt-2 text-[13px] leading-6 text-slate-500">
              按阶段管理岗位，超过 7 天未更新会自动标黄，超过 14 天标红。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReflux(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <NoteIcon />
              录入真实面试复盘
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              <PlusIcon />
              新增岗位
            </button>
          </div>
        </div>

        <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard label="总投递数" value={total} hint="全部岗位记录" />
          <MetricCard
            label="进入面试"
            value={interviewed}
            hint="一面 / 二面 / HR 面 / Offer"
          />
          <MetricCard label="Offer" value={offers} hint="当前状态为 Offer" />
          <MetricCard
            label="简历通过率"
            value={`${passRate}%`}
            hint="进入笔试 / 面试 ÷ 总投递"
          />
        </section>

        <section className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                我的真实题库
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {bankQuestions.length} 道题 · 🔴 {redQuestions} / 🟡{" "}
                {yellowQuestions} / 🟢 {greenQuestions}
              </p>
            </div>
            <Link
              href="/question-bank"
              className="inline-flex h-9 items-center rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition hover:border-zinc-300 hover:text-slate-900"
            >
              进入题库
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  staleRecords.length > 0 ? "bg-amber-500" : "bg-emerald-500"
                }`}
              />
              {staleRecords.length > 0
                ? `${staleRecords.length} 个岗位超过 7 天未更新`
                : "暂无超过 7 天未更新的岗位"}
            </div>
            <button
              type="button"
              onClick={() => setShowDiagnosis(true)}
              disabled={staleRecords.length === 0}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-amber-500 px-4 text-xs font-medium text-white transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-slate-400"
            >
              生成诊断报告
            </button>
          </div>
        </section>

        <section className="mt-6">
          <div className="flex items-end justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">阶段看板</h2>
            <p className="text-[11px] text-slate-400">
              左右滑动查看全部阶段
            </p>
          </div>

          <div className="mt-3 flex gap-4 overflow-x-auto pb-4">
            {JOB_STATUSES.map((status) => (
              <BoardColumn
                key={status}
                status={status}
                records={records.filter(
                  (record) => record.status === status,
                )}
                onDelete={handleDelete}
                onStatusChange={updateStatus}
                onPrepare={handlePrepare}
              />
            ))}
          </div>
        </section>
      </main>

      {showAdd && (
        <AddJobModal
          onClose={() => setShowAdd(false)}
          onSubmit={(input) => {
            addRecord(input);
            setShowAdd(false);
          }}
        />
      )}

      {showReflux && (
        <RefluxModal
          records={records}
          onClose={() => setShowReflux(false)}
          onError={(message) => setToast({ type: "error", message })}
          onSuccess={({ company, position, questions }) => {
            addQuestions(company, position, questions);
            setShowReflux(false);
            setToast({
              type: "success",
              message: `已加入题库，共 ${questions.length} 道题`,
            });
          }}
        />
      )}

      {showDiagnosis && (
        <DiagnosisModal
          records={staleRecords}
          onClose={() => setShowDiagnosis(false)}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-medium text-white shadow-lg ${
            toast.type === "error" ? "bg-rose-600" : "bg-slate-900"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | string;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-200 hover:shadow-md">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
        {value}
      </p>
      <p className="mt-1 text-[10px] text-slate-400">{hint}</p>
    </div>
  );
}

function BoardColumn({
  status,
  records,
  onDelete,
  onStatusChange,
  onPrepare,
}: {
  status: JobStatus;
  records: JobRecord[];
  onDelete: (record: JobRecord) => void;
  onStatusChange: (id: string, status: JobStatus) => void;
  onPrepare: (record: JobRecord) => void;
}) {
  return (
    <div className="w-72 shrink-0 rounded-xl border border-slate-200 bg-white/80 p-3 shadow-sm">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${statusDot(status)}`} />
          <p className="text-xs font-semibold text-slate-700">{status}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] tabular-nums text-slate-500">
          {records.length}
        </span>
      </div>

      <div className="mt-3 space-y-2">
        {records.length > 0 ? (
          records.map((record) => (
            <JobCard
              key={record.id}
              record={record}
              onDelete={onDelete}
              onStatusChange={onStatusChange}
              onPrepare={onPrepare}
            />
          ))
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 px-3 py-6 text-center text-[11px] text-slate-400">
            暂无岗位
          </div>
        )}
      </div>
    </div>
  );
}

function JobCard({
  record,
  onDelete,
  onStatusChange,
  onPrepare,
}: {
  record: JobRecord;
  onDelete: (record: JobRecord) => void;
  onStatusChange: (id: string, status: JobStatus) => void;
  onPrepare: (record: JobRecord) => void;
}) {
  const days = daysSince(record.lastUpdated);
  const stale =
    days > 14
      ? {
          card: "border-rose-300 bg-rose-50/70",
          text: "text-rose-600",
          label: `${days} 天未更新`,
        }
      : days > 7
        ? {
            card: "border-amber-300 bg-amber-50/70",
            text: "text-amber-600",
            label: `${days} 天未更新`,
          }
        : {
            card: "border-slate-200 bg-white",
            text: "text-slate-400",
            label: days === 0 ? "今天更新" : `${days} 天前更新`,
          };

  return (
    <div className={`rounded-xl border p-3.5 shadow-sm ${stale.card}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {record.company}
          </p>
          <p className="truncate text-xs text-slate-500">
            {record.position}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onDelete(record)}
          aria-label={`删除${record.company}`}
          className="shrink-0 text-zinc-300 transition hover:text-rose-500"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
        <span className={`font-medium ${stale.text}`}>{stale.label}</span>
        <span className="text-slate-400">{formatDate(record.lastUpdated)}</span>
      </div>

      <select
        value={record.status}
        onChange={(event) =>
          onStatusChange(record.id, event.target.value as JobStatus)
        }
        className="mt-3 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 outline-none transition focus:border-emerald-400"
      >
        {JOB_STATUSES.map((status) => (
          <option key={status} value={status}>
            {status}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={() => onPrepare(record)}
        className="mt-2 inline-flex h-8 w-full items-center justify-center rounded-lg bg-slate-900 text-xs font-medium text-white transition hover:bg-slate-800"
      >
        开始备战
      </button>
    </div>
  );
}

function AddJobModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (input: {
    company: string;
    position: string;
    jdText?: string;
  }) => void;
}) {
  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [jdText, setJdText] = useState("");
  const canSubmit = company.trim().length > 0 && position.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">新增岗位</h2>
            <p className="mt-1 text-xs text-slate-400">
              记录后会进入「已投递」列
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit) return;
            onSubmit({ company, position, jdText });
          }}
          className="mt-5 space-y-4"
        >
          <label className="block">
            <span className="text-xs font-medium text-slate-600">公司 *</span>
            <input
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              placeholder="例如：字节跳动"
              autoFocus
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">岗位 *</span>
            <input
              value={position}
              onChange={(event) => setPosition(event.target.value)}
              placeholder="例如：高级前端工程师"
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              JD（可选）
            </span>
            <textarea
              value={jdText}
              onChange={(event) => setJdText(event.target.value)}
              rows={5}
              placeholder="粘贴岗位 JD，之后点「开始备战」会自动填入首页"
              className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm leading-6 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
            />
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-full px-4 text-sm font-medium text-slate-500 transition hover:bg-slate-100"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-10 items-center rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              添加岗位
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function RefluxModal({
  records,
  onClose,
  onError,
  onSuccess,
}: {
  records: JobRecord[];
  onClose: () => void;
  onError: (message: string) => void;
  onSuccess: (input: {
    company: string;
    position: string;
    questions: RefluxQuestion[];
  }) => void;
}) {
  const [recordId, setRecordId] = useState(records[0]?.id ?? "manual");
  const [manualCompany, setManualCompany] = useState("");
  const [manualPosition, setManualPosition] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);

  const selectedRecord = records.find((record) => record.id === recordId);
  const company = selectedRecord
    ? selectedRecord.company
    : manualCompany.trim();
  const position = selectedRecord
    ? selectedRecord.position
    : manualPosition.trim();
  const canSubmit =
    notes.trim().length >= 10 &&
    company.length > 0 &&
    position.length > 0 &&
    !loading;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      onError("请先配置模型 API");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/reflux", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interviewNotes: notes, llmConfig }),
      });

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        onError("解析失败，请检查格式");
        return;
      }

      const payload =
        typeof data === "object" && data !== null
          ? (data as Record<string, unknown>)
          : {};

      if (!response.ok) {
        onError(
          typeof payload.error === "string"
            ? payload.error
            : "解析失败，请检查格式",
        );
        return;
      }

      const questions = Array.isArray(payload.questions)
        ? (payload.questions as RefluxQuestion[])
        : [];
      if (questions.length === 0) {
        onError("解析失败，请检查格式");
        return;
      }

      onSuccess({ company, position, questions });
    } catch {
      onError("解析失败，请检查格式");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center"
      onMouseDown={() => {
        if (!loading) onClose();
      }}
    >
      <div
        className="my-8 w-full max-w-2xl rounded-xl bg-white p-6 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              录入真实面试复盘
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              粘贴复盘内容，AI 会提取题目并加入你的真实题库
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="关闭"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:text-zinc-300"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              关联岗位
            </span>
            <select
              value={recordId}
              onChange={(event) => setRecordId(event.target.value)}
              disabled={loading}
              className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-emerald-400"
            >
              {records.map((record) => (
                <option key={record.id} value={record.id}>
                  {record.company} · {record.position}
                </option>
              ))}
              <option value="manual">手动输入</option>
            </select>
          </label>

          {!selectedRecord && (
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                value={manualCompany}
                onChange={(event) => setManualCompany(event.target.value)}
                placeholder="公司名"
                disabled={loading}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
              />
              <input
                value={manualPosition}
                onChange={(event) => setManualPosition(event.target.value)}
                placeholder="岗位名"
                disabled={loading}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
              />
            </div>
          )}

          <label className="block">
            <span className="text-xs font-medium text-slate-600">
              面试复盘 *
            </span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={9}
              disabled={loading}
              placeholder={
                "例如：今天面了字节，被问了 Kafka 顺序写为什么快，我没答上来；又问了项目里 2 人团队怎么扛千万日活，答得有点磕绊……"
              }
              className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm leading-6 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10 disabled:bg-slate-50"
            />
          </label>
          <p className="text-[11px] text-slate-400">
            尽量写清楚：被问了什么、你当时怎么答的、在哪里卡住。
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="inline-flex h-10 items-center rounded-full px-4 text-sm font-medium text-slate-500 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-zinc-300"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              {loading && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              )}
              {loading ? "正在解析复盘…" : "解析并加入题库"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function DiagnosisModal({
  records,
  onClose,
}: {
  records: JobRecord[];
  onClose: () => void;
}) {
  const [report, setReport] = useState<TimelineDiagnosis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      setReport(null);
      setError("请先配置模型 API");
      return;
    }

    setLoading(true);
    setError(null);
    setReport(null);

    try {
      const response = await fetch("/api/timeline-diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          records: records.map((record) => ({
            company: record.company,
            position: record.position,
            status: record.status,
            lastUpdated: record.lastUpdated,
            history: record.history,
          })),
          llmConfig,
        }),
      });
      const json = await response.json();

      if (!response.ok) {
        throw new Error(json?.error ?? "诊断报告生成失败，请稍后重试");
      }

      setReport(json as TimelineDiagnosis);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "诊断报告生成失败，请稍后重试",
      );
    } finally {
      setLoading(false);
    }
  }, [records]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-8">
      <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="sticky top-0 flex items-center justify-between gap-3 rounded-t-3xl border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">卡点诊断</h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              针对超过 7 天未更新的 {records.length} 个岗位
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭诊断报告"
            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>

        <div className="p-5">
          {loading && (
            <div className="py-10 text-center">
              <span className="mx-auto block h-6 w-6 animate-spin rounded-full border-2 border-slate-200 border-t-amber-500" />
              <p className="mt-3 text-sm text-slate-500">
                正在分析卡点，生成 15 分钟行动…
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center">
              <p className="text-sm font-semibold text-rose-700">
                诊断报告生成失败
              </p>
              <p className="mt-1 text-[13px] leading-6 text-rose-600">
                {error}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void load()}
                  className="inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-slate-800"
                >
                  重试
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 items-center rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition hover:border-zinc-300"
                >
                  关闭
                </button>
              </div>
            </div>
          )}

          {report && !loading && (
            <>
              <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-6 text-slate-600">
                {report.summary}
              </p>

              <div className="mt-4 space-y-3">
                {report.items.map((item, index) => (
                  <div
                    key={`${item.company}-${index}`}
                    className="rounded-2xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {item.company} · {item.position}
                      </p>
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200">
                        {item.days_stale} 天未更新
                      </span>
                    </div>
                    <p className="mt-2 text-[13px] leading-6 text-slate-600">
                      <span className="font-medium text-slate-800">
                        15 分钟行动：
                      </span>
                      {item.advice}
                    </p>
                    {item.script && (
                      <div className="mt-3 rounded-xl bg-slate-50 p-3">
                        <p className="text-[11px] font-medium text-emerald-700">
                          可直接使用的话术
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-6 text-slate-700">
                          {item.script}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function statusDot(status: JobStatus): string {
  switch (status) {
    case "笔试":
      return "bg-sky-400";
    case "一面":
      return "bg-indigo-400";
    case "二面":
      return "bg-violet-400";
    case "HR面":
      return "bg-fuchsia-400";
    case "Offer":
      return "bg-emerald-500";
    case "已拒/已挂":
      return "bg-rose-400";
    case "无回音":
      return "bg-amber-400";
    default:
      return "bg-zinc-400";
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function NoteIcon() {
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
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="h-4 w-4"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

