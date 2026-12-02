"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Skeleton } from "@/components/ui/skeleton";

const TIPS = [
  "正在深度解构目标 JD...",
  "正在用七维模型给简历打分...",
  "正在侦测风险区...",
];

const DIMENSIONS = [
  "业务理解",
  "技术选型",
  "难点攻坚",
  "量化结果",
  "失败复盘",
  "可迁移性",
  "追问纵深",
];

export default function AnalyzingOverlay({
  streamText = "",
}: {
  streamText?: string;
}) {
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTipIndex((current) => (current + 1) % TIPS.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      className="fixed inset-0 z-[70] overflow-y-auto bg-slate-50/95 backdrop-blur-sm"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 py-10 sm:px-6 sm:py-14">
        <div className="text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            AI 正在分析
          </span>

          <div className="mt-5 flex h-9 items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.p
                key={TIPS[tipIndex]}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.28 }}
                className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl"
              >
                {TIPS[tipIndex]}
              </motion.p>
            </AnimatePresence>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            通常需要 10-30 秒，请不要关闭页面
          </p>
        </div>

        {streamText && (
          <div className="mx-auto mt-6 w-full max-w-3xl rounded-2xl border border-emerald-200 bg-white p-5 text-left shadow-sm">
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              <p className="text-[11px] font-semibold tracking-widest text-emerald-600">
                AI 实时分析
              </p>
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-7 text-slate-700">
              {streamText}
              <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-emerald-500 align-middle" />
            </p>
          </div>
        )}

        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          <div className="rounded-2xl bg-slate-900 p-5 sm:p-6 lg:col-span-2">
            <Skeleton className="h-3 w-20 bg-white/20" />
            <Skeleton className="mt-4 h-7 w-2/3 bg-white/15" />
            <Skeleton className="mt-3 h-3 w-full bg-white/10" />
            <Skeleton className="mt-2 h-3 w-4/5 bg-white/10" />
            <Skeleton className="mt-5 h-7 w-44 rounded-full bg-white/10" />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <Skeleton className="h-4 w-20" />
            <div className="mt-4 space-y-2">
              <Skeleton className="h-7 w-full rounded-full" />
              <Skeleton className="h-7 w-11/12 rounded-full" />
              <Skeleton className="h-7 w-3/4 rounded-full" />
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-4">
          {[0, 1].map((card) => (
            <div
              key={card}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-6 w-20 rounded-full" />
              </div>

              <Skeleton className="mt-4 h-2 w-full rounded-full" />

              <div className="mt-4 grid items-center gap-4 sm:grid-cols-2">
                <div className="flex h-40 items-center justify-center sm:h-52">
                  <Skeleton className="h-32 w-32 rounded-full sm:h-40 sm:w-40" />
                </div>
                <div className="space-y-2.5">
                  {DIMENSIONS.map((dimension) => (
                    <div key={dimension} className="flex items-center gap-2">
                      <Skeleton className="h-3 w-16" />
                      <Skeleton className="h-1.5 flex-1 rounded-full" />
                      <Skeleton className="h-3 w-8" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
