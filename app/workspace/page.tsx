"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/error-message";
import { getLocalUserId } from "@/lib/local-user";
import { ANALYSIS_ID_KEY, JD_KEY, RESULT_KEY } from "@/lib/storage-keys";
import { getSupabaseClient, supabaseConfigError } from "@/lib/supabase";
import type { AnalysisRecord } from "@/lib/types";

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function getJdSummary(record: AnalysisRecord): string {
  const raw = record.jd_text?.trim();
  const fallback =
    record.result_json?.jd_analysis?.core_abilities?.join("、") ?? "";
  const text = raw || fallback || "未保留 JD 文本";
  return text.length > 50 ? `${text.slice(0, 50)}…` : text;
}

export default function WorkspacePage() {
  const router = useRouter();
  const [records, setRecords] = useState<AnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      if (supabaseConfigError) {
        throw new Error(supabaseConfigError);
      }

      const { data, error: queryError } = await getSupabaseClient()
        .from("analyses")
        .select("id, user_id, jd_text, resume_text, result_json, created_at")
        .eq("user_id", getLocalUserId())
        .order("created_at", { ascending: false });

      if (queryError) throw queryError;
      setRecords((data ?? []) as AnalysisRecord[]);
    } catch (err) {
      console.error("[workspace] 读取分析记录失败:", err);
      const rawMessage = getErrorMessage(err, "读取失败，请稍后重试");
      const message = rawMessage.includes("Could not find the table")
        ? "数据表尚未创建，请先在 Supabase SQL Editor 执行建表 SQL。"
        : rawMessage;
      setError(message);
      toast.error(`工作区加载失败：${message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  function openRecord(record: AnalysisRecord) {
    try {
      sessionStorage.setItem(RESULT_KEY, JSON.stringify(record.result_json));
      sessionStorage.setItem(JD_KEY, record.jd_text ?? "");
      sessionStorage.setItem(ANALYSIS_ID_KEY, record.id);
      router.push("/result");
    } catch (err) {
      console.error("[workspace] 打开记录失败:", err);
      toast.error("打开记录失败，请重试");
    }
  }

  async function handleDelete(record: AnalysisRecord) {
    if (deletingId) return;
    if (
      !window.confirm("确定删除这条分析记录吗？关联的事实卡也会一并删除。")
    ) {
      return;
    }

    setDeletingId(record.id);
    try {
      const { error: deleteError } = await getSupabaseClient()
        .from("analyses")
        .delete()
        .eq("id", record.id);

      if (deleteError) throw deleteError;
      setRecords((prev) => prev.filter((item) => item.id !== record.id));
      toast.success("记录已删除");
    } catch (err) {
      console.error("[workspace] 删除记录失败:", err);
      toast.error(`删除失败：${getErrorMessage(err, "请稍后重试")}`);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pt-8">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              我的工作区
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              历史分析记录
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              点开任意一条记录即可直接回到当时的结果页，不会重新请求大模型。
            </p>
          </div>
          {!loading && !error && (
            <p className="text-xs text-slate-400">{records.length} 条记录</p>
          )}
        </div>

        <p className="mt-4 rounded-2xl border border-slate-200 bg-white/70 px-4 py-3 text-[12px] leading-6 text-slate-500">
          记录绑定当前浏览器的本地用户 ID，清除浏览器数据后将无法找回。
        </p>

        {loading && (
          <div className="mt-6 space-y-3">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="rounded-2xl border border-slate-200 bg-white p-5"
              >
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="mt-3 h-3 w-1/2" />
                <div className="mt-4 flex gap-4">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-40" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
            <p className="text-sm font-semibold text-rose-700">
              工作区加载失败
            </p>
            <p className="mt-1 text-[13px] leading-6 text-rose-600">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-4 inline-flex h-9 items-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-slate-700"
            >
              重试
            </button>
          </div>
        )}

        {!loading && !error && records.length === 0 && (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-16 text-center">
            <p className="text-lg font-semibold text-slate-900">
              还没有分析记录
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              回到首页完成一次简历分析后，结果会自动保存在这里。
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex h-10 items-center justify-center rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800"
            >
              去分析简历
            </Link>
          </div>
        )}

        {!loading && !error && records.length > 0 && (
          <div className="mt-6 space-y-3">
            {records.map((record) => {
              const action =
                record.result_json?.overall_recommendation?.action ??
                "暂无推荐动作";

              return (
                <article
                  key={record.id}
                  className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all hover:border-emerald-200 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => openRecord(record)}
                    className="flex w-full items-center gap-3 p-5 pr-16 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-medium leading-6 text-slate-900 group-hover:text-emerald-700">
                        {getJdSummary(record)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                        <span>{formatDate(record.created_at)}</span>
                        <span className="min-w-0 truncate">
                          推荐动作：{action}
                        </span>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-500" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDelete(record)}
                    disabled={deletingId === record.id}
                    aria-label="删除这条记录"
                    className="absolute right-4 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-transparent text-slate-300 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deletingId === record.id ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-rose-500" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
