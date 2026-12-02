"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { getSupabaseClient, supabaseConfigError } from "@/lib/supabase";

type Experience = {
  id: number | string;
  company: string;
  position: string;
  round: string;
  content: string;
  timeline_status: string;
  created_at: string;
};

const ROUND_OPTIONS = ["一面", "二面", "三面", "HR面", "其他"];
const TIMELINE_OPTIONS = ["流程中", "已OC", "已挂", "其他"];

const CARD =
  "rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-200 hover:shadow-md";
const INPUT =
  "w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-500/10";

function timelineTone(status: string): string {
  if (status.includes("OC") || status.includes("Offer")) {
    return "bg-emerald-100 text-emerald-700";
  }
  if (status.includes("挂")) {
    return "bg-rose-100 text-rose-700";
  }
  return "bg-amber-100 text-amber-700";
}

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

export default function PlazaClient() {
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [round, setRound] = useState(ROUND_OPTIONS[0]);
  const [content, setContent] = useState("");
  const [timelineStatus, setTimelineStatus] = useState(TIMELINE_OPTIONS[0]);

  const loadExperiences = useCallback(async () => {
    setLoading(true);
    try {
      if (supabaseConfigError) {
        throw new Error(supabaseConfigError);
      }

      const client = getSupabaseClient();
      const { data, error } = await client
        .from("experiences")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        console.error("[plaza] Supabase 查询失败:", error);
        toast.error(
          `数据加载失败：${error.message || error.code || "未知错误"}`,
        );
        return;
      }

      setExperiences((data ?? []) as Experience[]);
    } catch (error) {
      console.error("[plaza] 加载面经失败:", error);
      const message =
        error instanceof Error
          ? error.message
          : typeof error === "object" && error !== null
            ? (error as { message?: string }).message ||
              (error as { code?: string }).code
            : "";
      toast.error(`数据加载失败：${message || "未知错误"}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void loadExperiences();
  }, [loadExperiences]);

  async function handlePublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (publishing) return;

    if (!company.trim() || !position.trim() || !content.trim()) {
      toast.error("请填写公司、岗位和面经内容");
      return;
    }

    setPublishing(true);

    try {
      const client = getSupabaseClient();
      const { error } = await client.from("experiences").insert([
        {
          company: company.trim(),
          position: position.trim(),
          round,
          content: content.trim(),
          timeline_status: timelineStatus,
        },
      ]);

      if (error) {
        console.error("[plaza] 发布面经失败:", error);
        toast.error(
          `发布失败：${error.message || error.code || "未知错误"}`,
        );
        return;
      }

      setCompany("");
      setPosition("");
      setRound(ROUND_OPTIONS[0]);
      setContent("");
      setTimelineStatus(TIMELINE_OPTIONS[0]);
      setShowForm(false);
      toast.success("发布成功，感谢分享");
      await loadExperiences();
    } catch (error) {
      console.error("[plaza] 发布面经失败:", error);
      toast.error(
        `发布失败：${error instanceof Error ? error.message : "未知错误"}`,
      );
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pt-8">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              面经广场
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              看看大家都被问了什么
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              真实面试经历共享，发布你的面经帮到下一个人。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((value) => !value)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            {showForm ? "收起表单" : "发布面经"}
          </button>
        </div>

        {showForm && (
          <section className={`mt-6 ${CARD}`}>
            <h2 className="text-sm font-semibold text-slate-900">发布面经</h2>
            <form onSubmit={handlePublish} className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">
                    公司
                  </label>
                  <input
                    value={company}
                    onChange={(event) => setCompany(event.target.value)}
                    placeholder="例如：字节跳动"
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">
                    岗位
                  </label>
                  <input
                    value={position}
                    onChange={(event) => setPosition(event.target.value)}
                    placeholder="例如：前端开发工程师"
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">
                    面试轮次
                  </label>
                  <select
                    value={round}
                    onChange={(event) => setRound(event.target.value)}
                    className={INPUT}
                  >
                    {ROUND_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500">
                    时间线状态
                  </label>
                  <select
                    value={timelineStatus}
                    onChange={(event) =>
                      setTimelineStatus(event.target.value)
                    }
                    className={INPUT}
                  >
                    {TIMELINE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-500">
                  面经内容
                </label>
                <textarea
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  rows={5}
                  placeholder="面试流程、被问到的问题、面试官反馈、你的感受…"
                  className={`${INPUT} resize-y leading-6`}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={publishing}
                  className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-6 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {publishing ? "发布中..." : "确认发布"}
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="mt-8">
          {loading ? (
            <div className="columns-1 gap-4 sm:columns-2 xl:columns-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="mb-4 break-inside-avoid rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="mt-3 h-3 w-32" />
                  <div className="mt-4 space-y-2">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-11/12" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : experiences.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 py-16 text-center">
              <EmptyIllustration />
              <p className="mt-5 text-sm font-semibold text-slate-800">
                还没有面经，来发布第一条吧
              </p>
              <p className="mt-1 text-xs text-slate-400">
                你的分享可能正好帮到一位正在准备面试的人
              </p>
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                发布第一条面经
              </button>
            </div>
          ) : (
            <div className="columns-1 gap-4 sm:columns-2 xl:columns-3">
              {experiences.map((experience) => (
                <article
                  key={experience.id}
                  className={`${CARD} mb-4 break-inside-avoid`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="break-words text-base font-semibold text-slate-900">
                        {experience.company}
                        <span className="ml-2 text-sm font-normal text-slate-500">
                          {experience.position}
                        </span>
                      </h2>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatDate(experience.created_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                        {experience.round}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${timelineTone(
                          experience.timeline_status,
                        )}`}
                      >
                        {experience.timeline_status}
                      </span>
                    </div>
                  </div>
                  <p className="mt-4 whitespace-pre-wrap break-words text-[13px] leading-7 text-slate-600">
                    {experience.content}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function EmptyIllustration() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 200 120"
      fill="none"
      className="mx-auto h-28 w-44 text-slate-300"
    >
      <rect
        x="40"
        y="18"
        width="120"
        height="84"
        rx="12"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M58 38h84M58 54h60M58 70h72M58 86h40"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="146" cy="96" r="14" fill="white" stroke="currentColor" strokeWidth="1.5" />
      <path d="M146 90v12M140 96h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
