"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import ChatMarkdown from "@/components/ChatMarkdown";
import { ensureLlmConfig } from "@/lib/llm-config";
import { streamChatRequest } from "@/lib/stream-client";
import { addQuestions } from "@/lib/useQuestionBank";
import type { RefluxQuestion, ReviewQuestion } from "@/lib/types";

const CARD =
  "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const INPUT =
  "w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10";

type ChatEntry =
  | { id: string; role: "user"; content: string }
  | {
      id: string;
      role: "assistant";
      content: string;
      interrupted?: boolean;
    };

function createId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanText(value: string): string {
  return value
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .replace(/^[-*]\s*/, "")
    .trim();
}

function parseQuestions(text: string): ReviewQuestion[] {
  const section = text.split(/##\s*题目清单/)[1] ?? text;
  const numbered = section.split(
    /\n(?=\s*(?:#{1,6}\s*)?\d+[.、]\s)/,
  );
  const blocks =
    numbered.length > 1 ? numbered : section.split(/(?=题目[：:])/);
  const result: ReviewQuestion[] = [];

  for (const block of blocks) {
    const questionMatch = block.match(/题目[：:]\s*(.+)/);
    if (!questionMatch) continue;

    const focusMatch = block.match(/考察点[：:]\s*(.+)/);
    const statusMatch = block.match(/\[评估:\s*(🔴|🟡|🟢)/);
    const fallbackStatus = block.includes("🔴")
      ? "🔴"
      : block.includes("🟢")
        ? "🟢"
        : "🟡";
    const status = (statusMatch?.[1] ??
      fallbackStatus) as ReviewQuestion["status"];

    const question = cleanText(questionMatch[1]);
    const focus = focusMatch
      ? cleanText(focusMatch[1])
      : "未识别考察点";

    if (question) result.push({ question, focus, status });
  }

  return result;
}

function statusMeta(status: string) {
  if (status.includes("🔴")) {
    return {
      label: "🔴 被问住",
      badge: "bg-rose-100 text-rose-700",
      border: "border-rose-200",
    };
  }
  if (status.includes("🟢")) {
    return {
      label: "🟢 流畅",
      badge: "bg-emerald-100 text-emerald-700",
      border: "border-slate-200",
    };
  }
  return {
    label: "🟡 磕巴",
    badge: "bg-amber-100 text-amber-700",
    border: "border-slate-200",
  };
}

export default function ReviewPage() {
  const [reviewText, setReviewText] = useState("");
  const [company, setCompany] = useState("");
  const [position, setPosition] = useState("");
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [questions, setQuestions] = useState<ReviewQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const streamTextRef = useRef("");
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const redCount = questions.filter((item) =>
    item.status.includes("🔴"),
  ).length;
  const yellowCount = questions.filter((item) =>
    item.status.includes("🟡"),
  ).length;
  const greenCount = questions.filter((item) =>
    item.status.includes("🟢"),
  ).length;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: loading ? "auto" : "smooth",
      block: "end",
    });
  }, [messages, loading, streamingText]);

  async function handleSend() {
    if (loading) return;

    const text = reviewText.trim();
    if (text.length < 10) {
      toast.error("请粘贴至少 10 个字的面试复盘内容");
      return;
    }

    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      toast.error("请先配置模型 API");
      return;
    }

    setMessages((prev) => [
      ...prev,
      { id: createId(), role: "user", content: text },
    ]);
    setReviewText("");
    setQuestions([]);
    setSaved(false);
    setError(null);
    setLoading(true);
    setStreamingText("");
    streamTextRef.current = "";

    try {
      const fullText = await streamChatRequest(
        "/api/review",
        { reviewText: text, llmConfig },
        (chunk) => {
          streamTextRef.current = chunk;
          setStreamingText(chunk);
        },
      );

      if (!fullText.trim()) {
        throw new Error("AI 没有返回内容，请重试");
      }

      setMessages((prev) => [
        ...prev,
        { id: createId(), role: "assistant", content: fullText },
      ]);
      setQuestions(parseQuestions(fullText));
      setStreamingText("");
      streamTextRef.current = "";
    } catch (err) {
      const partial = streamTextRef.current.trim();
      if (partial) {
        setMessages((prev) => [
          ...prev,
          {
            id: createId(),
            role: "assistant",
            content: partial,
            interrupted: true,
          },
        ]);
      }
      setStreamingText("");
      streamTextRef.current = "";

      const message =
        err instanceof Error
          ? err.message
          : "AI 服务响应超时，请检查网络或模型配置。";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  function handleSave() {
    if (questions.length === 0 || saved) return;

    const mapped: RefluxQuestion[] = questions.map((item) => ({
      question_text: item.question,
      focus_point: item.focus || "未识别考察点",
      mapped_node: "面试复盘",
      mastery_status: item.status,
      stuck_reason: item.status.includes("🔴")
        ? "复盘时被问住，建议回看原题并补充完整答案"
        : "",
    }));

    addQuestions(
      company.trim() || "面试复盘",
      position.trim() || "未指定",
      mapped,
    );
    setSaved(true);
    toast.success("已加入错题本，下次特训会重点拷打");
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              真实面试复盘
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              把这次面试，变成下一次的分数
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
              粘贴面试中被问到的题目和你的回答情况，AI 会像聊天一样实时分析，并提取薄弱点。
            </p>
          </div>
          <Link
            href="/question-bank"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
          >
            我的题库
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <section className={`mt-6 ${CARD}`}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-500">
                公司（选填）
              </span>
              <input
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                placeholder="例如：字节跳动"
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-500">
                岗位（选填）
              </span>
              <input
                value={position}
                onChange={(event) => setPosition(event.target.value)}
                placeholder="例如：前端开发工程师"
                className={INPUT}
              />
            </label>
          </div>

          <label className="mt-4 block">
            <span className="mb-1.5 block text-xs font-medium text-slate-500">
              面试复盘内容
            </span>
            <textarea
              value={reviewText}
              onChange={(event) => setReviewText(event.target.value)}
              rows={6}
              placeholder="例如：一面主要围绕项目里的缓存设计展开。面试官问 Redis 集群怎么扩容，我没答上来；又追问热点 key 怎么处理，我答得比较磕巴。最后问了项目里最大的难点，这块我讲得比较流畅……"
              className={`${INPUT} resize-y leading-7`}
            />
          </label>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] leading-5 text-slate-400">
              发送后会先显示“正在思考...”，收到第一个字后开始打字机输出。
            </p>
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={loading || reviewText.trim().length < 10}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-slate-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {loading ? "AI 正在分析..." : "AI 提取薄弱点"}
            </button>
          </div>
        </section>

        <section className="mt-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              复盘对话
            </h2>
            {loading && (
              <span className="text-[11px] text-slate-400">
                AI 正在分析...
              </span>
            )}
          </div>

          {messages.length === 0 && !loading ? (
            <div className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                还没有复盘记录
              </p>
              <p className="mt-1 text-[12px] leading-5 text-slate-400">
                粘贴一段面试复盘并发送，AI 会实时输出分析结果。
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-4">
              {messages.map((message) =>
                message.role === "user" ? (
                  <div key={message.id} className="flex justify-end gap-3">
                    <div className="max-h-64 max-w-[85%] overflow-y-auto whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-slate-900 px-4 py-3 text-sm leading-7 text-white">
                      {message.content}
                    </div>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600">
                      我
                    </div>
                  </div>
                ) : (
                  <div key={message.id} className="flex gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
                      AI
                    </div>
                    <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm sm:max-w-3xl">
                      <ChatMarkdown text={message.content} />
                      {message.interrupted && (
                        <p className="mt-2 text-[10px] font-medium text-amber-600">
                          分析中断，可以重新发送复盘再试。
                        </p>
                      )}
                    </div>
                  </div>
                ),
              )}

              {loading && <ReviewStreamingBubble text={streamingText} />}
              <div ref={bottomRef} />
            </div>
          )}

          {error && !loading && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-[13px] leading-6 text-rose-600">
              {error}
            </div>
          )}
        </section>

        {!loading && questions.length > 0 && (
          <section className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-medium tracking-widest text-emerald-600">
                  本次提取结果
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                  {questions.length} 道题，{redCount} 个薄弱点
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full bg-rose-50 px-2.5 py-1 font-medium text-rose-600">
                  🔴 {redCount}
                </span>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-600">
                  🟡 {yellowCount}
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-600">
                  🟢 {greenCount}
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {questions.map((item, index) => {
                const tone = statusMeta(item.status);
                return (
                  <article
                    key={`${item.question}-${index}`}
                    className={`rounded-2xl border bg-white p-4 shadow-sm ${tone.border}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 text-sm font-semibold leading-6 text-slate-900">
                        {item.question}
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
                      {item.focus || "未识别"}
                    </p>
                  </article>
                );
              })}
            </div>

            <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] leading-6 text-emerald-800">
                存入后会进入「我的题库」，🔴 题目可以直接带进拷打室重练。
              </p>
              {saved ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-4 text-sm font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    已存入我的题库
                  </span>
                  <Link
                    href="/question-bank"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800"
                  >
                    去题库看
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSave}
                  className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800"
                >
                  存入我的题库
                </button>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function ReviewStreamingBubble({ text }: { text: string }) {
  if (!text) {
    return (
      <div className="flex gap-3">
        <div className="flex h-8 w-8 shrink-0 animate-pulse items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
          AI
        </div>
        <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300 [animation-delay:-0.15s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300 [animation-delay:-0.3s]" />
          <span className="ml-2 animate-pulse text-[11px] font-medium text-slate-500">
            正在思考...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div className="flex h-8 w-8 shrink-0 animate-pulse items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
        AI
      </div>
      <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm sm:max-w-3xl">
        <ChatMarkdown text={text} streaming />
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
          AI 正在输入...
        </p>
      </div>
    </div>
  );
}
