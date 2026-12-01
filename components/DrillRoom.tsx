"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ensureLlmConfig } from "@/lib/llm-config";
import { fetchJson } from "@/lib/fetch-json";
import { toast } from "sonner";
import type {
  DrillChatMessage,
  DrillEvaluation,
  DrillResult,
  DrillScores,
  DrillSupplyCard,
} from "@/lib/types";

const LEVELS = ["L1", "L2", "L3", "L4", "L5", "L6", "L7"] as const;

const LEVEL_LABELS = [
  "基础确认",
  "动作拆解",
  "取舍",
  "规模与边界",
  "异常故障",
  "反事实",
  "元认知",
];

const SCORE_LABELS: { key: keyof DrillScores; label: string }[] = [
  { key: "structure", label: "结构完整性" },
  { key: "evidence", label: "证据具体性" },
  { key: "logic", label: "逻辑自洽性" },
  { key: "relevance", label: "岗位相关性" },
  { key: "depth", label: "追问纵深" },
];

type VoiceMeta = { duration: number; rate: number };

type Entry =
  | { id: string; kind: "user"; text: string; voice?: VoiceMeta }
  | { id: string; kind: "assistant"; result: DrillResult };

let entrySeed = 0;

function nextEntryId(): string {
  entrySeed += 1;
  return `drill-entry-${entrySeed}`;
}

function subscribeNoop() {
  return () => {};
}

function hasCloudRecorder(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  [index: number]: { transcript: string };
};

type SpeechRecognitionEventLike = {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null;
}

function getCanRecord(): boolean {
  return hasCloudRecorder() || getSpeechRecognition() !== null;
}

function getCanRecordServer(): boolean {
  return false;
}

export default function DrillRoom({
  projectInfo,
  projectName,
  initialPrompt,
  embedded = false,
  trainingMode = false,
  onPassed,
  onClose,
}: {
  projectInfo: unknown;
  projectName: string;
  initialPrompt?: string;
  embedded?: boolean;
  trainingMode?: boolean;
  onPassed?: () => void;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<DrillChatMessage[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [level, setLevel] = useState("L1");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [passed, setPassed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceMeta, setVoiceMeta] = useState<VoiceMeta | null>(null);
  const [voiceEngine, setVoiceEngine] = useState<"cloud" | "native">("cloud");
  const [nativeListening, setNativeListening] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);
  const canRecord = useSyncExternalStore(
    subscribeNoop,
    getCanRecord,
    getCanRecordServer,
  );
  const canCloudRecord = useSyncExternalStore(
    subscribeNoop,
    hasCloudRecorder,
    getCanRecordServer,
  );
  const effectiveEngine =
    voiceEngine === "native" || !canCloudRecord ? "native" : "cloud";
  const startedRef = useRef(false);
  const passedNotifiedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const handleResize = () => setViewportHeight(viewport.height);
    viewport.addEventListener("resize", handleResize);
    return () => viewport.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      const speech = speechRef.current;
      if (speech) {
        speech.onresult = null;
        speech.onerror = null;
        speech.onend = null;
        speech.abort();
        speechRef.current = null;
      }
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const send = useCallback(
    async (
      history: DrillChatMessage[],
      levelToSend: string,
      visibleUserText?: string,
      voice?: VoiceMeta,
    ) => {
      const llmConfig = ensureLlmConfig();
      if (!llmConfig) {
        setError("请先配置模型 API");
        return;
      }

      if (visibleUserText !== undefined) {
        setEntries((prev) => [
          ...prev,
          { id: nextEntryId(), kind: "user", text: visibleUserText, voice },
        ]);
      }

      setMessages(history);
      setLoading(true);
      setError(null);

      try {
        const result = await fetchJson<DrillResult>("/api/drill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectInfo,
            messages: history,
            currentLevel: levelToSend,
            mode: trainingMode ? "training" : "practice",
            llmConfig,
          }),
        });
        setMessages([
          ...history,
          { role: "assistant", content: JSON.stringify(result) },
        ]);
        setEntries((prev) => [
          ...prev,
          { id: nextEntryId(), kind: "assistant", result },
        ]);

        if (result.next_action === "继续下一层" && result.current_level) {
          setLevel(result.current_level);
        }
        if (result.is_passed) {
          setPassed(true);
          setEnded(true);
          if (!passedNotifiedRef.current) {
            passedNotifiedRef.current = true;
            onPassed?.();
          }
        }
        if (result.next_action === "结束") {
          setEnded(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "请求失败，请稍后重试");
      } finally {
        setLoading(false);
      }
    },
    [projectInfo, trainingMode, onPassed],
  );

  // 首次进入自动发起一条隐式消息，获取第一个问题
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void send(
      [
        {
          role: "user",
          content: initialPrompt ?? "我准备好了，请开始提问",
        },
      ],
      "L1",
    );
  }, [send, initialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [entries, loading]);

  function fallbackToNative(message: string) {
    if (getSpeechRecognition()) {
      setVoiceEngine("native");
      toast.error(
        "云端识别不可用，已切换为浏览器原生识别，请再次点击麦克风",
      );
      return;
    }
    toast.error(message);
  }

  async function transcribeAudio(blob: Blob, duration: number) {
    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      toast.error("请先配置模型 API");
      return;
    }

    setTranscribing(true);

    try {
      const formData = new FormData();
      formData.append(
        "file",
        new File([blob], `answer-${Date.now()}.webm`, {
          type: blob.type || "audio/webm",
        }),
      );
      formData.append("llmConfig", JSON.stringify(llmConfig));

      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });

      let json: unknown = null;
      try {
        json = await response.json();
      } catch {
        json = null;
      }
      const payload =
        typeof json === "object" && json !== null
          ? (json as Record<string, unknown>)
          : {};

      if (!response.ok) {
        fallbackToNative(
          typeof payload.error === "string"
            ? payload.error
            : "语音识别失败，请稍后重试",
        );
        return;
      }

      const text = typeof payload.text === "string" ? payload.text.trim() : "";
      if (!text) {
        toast.error("没有识别到语音内容，请重试");
        return;
      }

      const characters = text.replace(/\s/g, "").length;
      const rate = Math.round((characters / Math.max(duration, 1)) * 60);
      setInput(text);
      setVoiceMeta({ duration, rate });
    } catch {
      fallbackToNative("语音识别失败，请稍后重试");
    } finally {
      setTranscribing(false);
    }
  }

  async function startRecording() {
    if (!canRecord || loading || transcribing || ended) return;

    if (!canCloudRecord) {
      startNativeRecognition();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const duration = Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000),
        );
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        mediaRecorderRef.current = null;
        setRecording(false);
        setRecordingSeconds(0);
        void transcribeAudio(blob, duration);
      };

      startedAtRef.current = Date.now();
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds(
          Math.floor((Date.now() - startedAtRef.current) / 1000),
        );
      }, 1000);
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      mediaRecorderRef.current = null;
      setRecording(false);
      toast.error("无法访问麦克风，请检查浏览器权限");
    }
  }

  function stopRecording() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }

  function startNativeRecognition() {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      toast.error("当前浏览器不支持语音识别，请使用文字输入");
      return;
    }
    if (nativeListening) return;

    try {
      const recognition = new Recognition();
      recognition.lang = "zh-CN";
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        let transcript = "";
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result.isFinal) {
            transcript += result[0]?.transcript ?? "";
          }
        }
        const text = transcript.trim();
        if (!text) return;

        const duration = Math.max(
          1,
          Math.round((Date.now() - startedAtRef.current) / 1000),
        );
        const characters = text.replace(/\s/g, "").length;
        const rate = Math.round((characters / duration) * 60);
        setInput(text);
        setVoiceMeta({ duration, rate });
      };
      recognition.onerror = (event) => {
        if (event.error === "aborted") return;
        setNativeListening(false);
        speechRef.current = null;
        toast.error(
          event.error === "not-allowed"
            ? "无法访问麦克风，请检查浏览器权限"
            : "浏览器原生识别失败，请重试或使用文字输入",
        );
      };
      recognition.onend = () => {
        setNativeListening(false);
        speechRef.current = null;
      };

      speechRef.current = recognition;
      startedAtRef.current = Date.now();
      recognition.start();
      setNativeListening(true);
    } catch {
      speechRef.current = null;
      setNativeListening(false);
      toast.error("浏览器原生识别启动失败，请使用文字输入");
    }
  }

  function stopNativeRecognition() {
    speechRef.current?.stop();
  }

  function handleMicClick() {
    if (effectiveEngine === "native") {
      if (nativeListening) {
        stopNativeRecognition();
      } else {
        startNativeRecognition();
      }
      return;
    }
    if (recording) {
      stopRecording();
    } else {
      void startRecording();
    }
  }

  function handleSubmit() {
    const text = input.trim();
    if (!text || loading || ended || recording || transcribing || nativeListening) {
      return;
    }

    const content = voiceMeta
      ? `${text}\n\n[用户语音输入，时长 ${voiceMeta.duration}s，语速 ${voiceMeta.rate}字/分钟]`
      : text;

    setInput("");
    setVoiceMeta(null);
    void send([...messages, { role: "user", content }], level, text, voiceMeta ?? undefined);
  }

  const activeIndex = LEVELS.findIndex((item) => item === level);

  return (
    <div
      className={
        embedded
          ? "flex h-[70dvh] min-h-[480px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 sm:h-[640px]"
          : "fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-slate-50"
      }
      style={
        !embedded && viewportHeight ? { height: viewportHeight } : undefined
      }
    >
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-3">
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                aria-label="退出拷打室"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <BackIcon />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">技术拷打室</p>
              <p className="truncate text-[11px] text-slate-400">
                {projectName}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-slate-900 px-3 py-1 text-[11px] font-medium text-white">
              当前 {level}
            </span>
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                className="hidden h-9 items-center rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 sm:inline-flex"
              >
                退出
              </button>
            )}
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-4xl items-center gap-1 px-3 pb-2.5 sm:px-6 sm:pb-3">
          {LEVELS.map((item, index) => (
            <div
              key={item}
              className={`flex items-center gap-1 ${index < LEVELS.length - 1 ? "flex-1" : ""}`}
            >
              <span
                className={`flex h-6 min-w-9 items-center justify-center rounded-full px-2 text-[11px] font-medium ${
                  index === activeIndex
                    ? "bg-emerald-600 text-white"
                    : index < activeIndex
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-400"
                }`}
              >
                {item}
              </span>
              {index < LEVELS.length - 1 && (
                <span className="h-px flex-1 bg-slate-200" />
              )}
            </div>
          ))}
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {!embedded && (
          <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-white/60 p-4 lg:flex">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              当前靶点
            </p>
            <p className="mt-1 line-clamp-2 text-sm font-semibold text-slate-900">
              {projectName}
            </p>
            <div className="mt-5 space-y-1">
              {LEVELS.map((item, index) => {
                const active = index === activeIndex;
                const done = index < activeIndex;
                return (
                  <div
                    key={item}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                      active
                        ? "bg-slate-900 text-white"
                        : done
                          ? "text-emerald-700"
                          : "text-slate-400"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold ${
                        active
                          ? "bg-white/15"
                          : done
                            ? "bg-emerald-100"
                            : "bg-slate-100"
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span>{LEVEL_LABELS[index]}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-auto rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-400">
              每次只回答一个问题；答不出会收到补给卡。
            </div>
          </aside>
        )}

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-4xl space-y-4 px-3 py-4 sm:space-y-5 sm:px-6 sm:py-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-[13px] leading-6 text-slate-500">
            <p className="break-words font-medium text-slate-700">
              正在拷打：{projectName}
            </p>
            <p className="mt-1">
              {trainingMode
                ? "通关模式：覆盖速成讲解中的面试坑点，完成 L5/L6 且累计 3 次 🟢 后通关。答不出时补给卡只给答题思路骨架。"
                : "面试官会从基础确认一路追问到复盘与元认知，每次只问一个问题。回答未通过时会收到补给卡，需要重答本层。"}
            </p>
          </div>

          {entries.map((entry) =>
            entry.kind === "user" ? (
              <UserBubble
                key={entry.id}
                text={entry.text}
                voice={entry.voice}
              />
            ) : (
              <AssistantTurn key={entry.id} result={entry.result} />
            ),
          )}

          {loading && <ThinkingBubble />}

          {error && (
            <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-600">
              {error}
            </p>
          )}

          <div ref={bottomRef} />
          </div>
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto w-full max-w-4xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          {ended ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-emerald-800">
                {passed
                  ? "已通关：可以写入简历了。"
                  : "本轮拷打已结束，结合上面的总评再整理一遍答案吧。"}
              </p>
              {!embedded && (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 shrink-0 items-center justify-center rounded-full bg-slate-900 px-4 text-xs font-medium text-white transition hover:bg-slate-800"
                >
                  返回结果页
                </button>
              )}
            </div>
          ) : (
            <>
              {recording && (
                <div className="mb-2 flex items-center gap-2 text-[11px] font-medium text-rose-600">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                  正在录音 {recordingSeconds}s，再次点击麦克风结束
                </div>
              )}
              {nativeListening && (
                <div className="mb-2 flex items-center gap-2 text-[11px] font-medium text-rose-600">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                  正在使用浏览器原生识别，再次点击麦克风结束
                </div>
              )}
              {transcribing && (
                <div className="mb-2 flex items-center gap-2 text-[11px] font-medium text-emerald-600">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  正在识别语音...
                </div>
              )}
              <div className="flex items-end gap-1.5 sm:gap-2">
                {canRecord && (
                  <button
                    type="button"
                    onClick={handleMicClick}
                    disabled={loading || transcribing}
                    title={`当前使用：${
                      effectiveEngine === "native"
                        ? "浏览器原生识别"
                        : "云端 Whisper"
                    }`}
                    aria-label={
                      recording || nativeListening ? "停止录音" : "开始录音"
                    }
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-50 sm:h-[52px] sm:w-[52px] ${
                      recording || nativeListening
                        ? "animate-pulse border-rose-300 bg-rose-600 text-white shadow-lg shadow-rose-500/30"
                        : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {transcribing ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-slate-500" />
                    ) : (
                      <MicIcon />
                    )}
                  </button>
                )}
                <textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      handleSubmit();
                    }
                  }}
                  rows={2}
                  disabled={
                    loading || transcribing || recording || nativeListening
                  }
                  placeholder={
                    transcribing
                      ? "正在识别语音..."
                      : recording
                        ? "正在录音，再次点击麦克风结束…"
                        : nativeListening
                          ? "正在听你说，再次点击麦克风结束…"
                          : "先讲背景、动作和结果，再补充取舍与复盘…"
                  }
                  className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10 disabled:bg-slate-50 sm:min-h-[52px] sm:py-3"
                />
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={
                    !input.trim() ||
                    loading ||
                    transcribing ||
                    recording ||
                    nativeListening
                  }
                  className="flex h-11 shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 sm:h-[52px] sm:px-5"
                >
                  发送
                </button>
              </div>
            </>
          )}
          <p className="mt-1.5 text-[11px] text-slate-400">
            Enter 发送 · Shift + Enter 换行
            {canRecord
              ? ` · 麦克风语音作答（${
                  effectiveEngine === "native"
                    ? "浏览器原生识别"
                    : "云端 Whisper"
                }）`
              : ""}
          </p>
        </div>
      </footer>
    </div>
  );
}

function UserBubble({ text, voice }: { text: string; voice?: VoiceMeta }) {
  return (
    <div className="flex justify-end gap-3">
      <div className="max-w-[85%] break-words rounded-2xl rounded-tr-sm bg-slate-900 px-4 py-3 text-sm leading-7 text-white">
        {text}
        {voice && (
          <p className="mt-1 text-[10px] font-medium text-white/60">
            语音作答 · {voice.duration}s · 语速 {voice.rate} 字/分钟
          </p>
        )}
      </div>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600">
        我
      </div>
    </div>
  );
}

function AssistantTurn({ result }: { result: DrillResult }) {
  return (
    <div className="flex gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
        AI
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {result.evaluation && <EvaluationCard evaluation={result.evaluation} />}
        {result.supply_card && <SupplyCardView card={result.supply_card} />}
        {result.question && (
          <div className="max-w-[85%] break-words rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm leading-7 text-slate-800 shadow-sm sm:max-w-2xl">
            <TypewriterText text={result.question} />
          </div>
        )}
        {result.next_action === "重答本层" && (
          <p className="text-[11px] font-medium text-amber-600">
            本层未通过，请参考补给卡后重新回答。
          </p>
        )}
        {result.is_passed && (
          <div className="max-w-[85%] rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:max-w-2xl">
            <p className="text-sm font-semibold text-emerald-800">
              🎉 通关成功
            </p>
            <p className="mt-1 text-[13px] leading-6 text-emerald-700">
              你已成功掌握该项目，可以写入简历了。
            </p>
          </div>
        )}
        {result.next_action === "结束" && !result.is_passed && (
          <p className="text-[11px] font-medium text-emerald-600">
            七个层级全部完成，本轮拷打结束。
          </p>
        )}
      </div>
    </div>
  );
}

function EvaluationCard({ evaluation }: { evaluation: DrillEvaluation }) {
  const tone = evaluation.color.includes("🟢")
    ? {
        card: "border-emerald-200 bg-emerald-50/70",
        badge: "bg-emerald-100 text-emerald-700",
        text: "text-emerald-600",
        dot: "bg-emerald-500",
        label: "已掌握",
      }
    : evaluation.color.includes("🟡")
      ? {
          card: "border-amber-200 bg-amber-50/70",
          badge: "bg-amber-100 text-amber-700",
          text: "text-amber-600",
          dot: "bg-amber-400",
          label: "半掌握",
        }
      : {
          card: "border-rose-200 bg-rose-50/70",
          badge: "bg-rose-100 text-rose-700",
          text: "text-rose-600",
          dot: "bg-rose-400",
          label: "未掌握",
        };

  return (
    <div className={`max-w-[85%] rounded-xl border p-3.5 sm:max-w-2xl ${tone.card}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-slate-700">本轮评分</p>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${tone.badge}`}
        >
          {evaluation.color} {tone.label}
        </span>
      </div>

      <div className="mt-2 flex items-end gap-1">
        <span className={`text-2xl font-semibold sm:text-3xl ${tone.text}`}>
          {evaluation.total_score}
        </span>
        <span className="pb-1 text-xs text-slate-400">/ 25</span>
      </div>

      <div className="mt-3 space-y-2">
        {SCORE_LABELS.map(({ key, label }) => {
          const score = evaluation.scores?.[key] ?? 0;
          return (
            <div key={key} className="flex items-center gap-1.5 sm:gap-2">
              <span className="w-16 shrink-0 text-[11px] text-slate-500 sm:w-20">
                {label}
              </span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((step) => (
                  <span
                    key={step}
                    className={`h-1.5 w-4 rounded-full sm:w-5 ${
                      step <= score ? tone.dot : "bg-slate-200/80"
                    }`}
                  />
                ))}
              </div>
              <span className="text-[11px] tabular-nums text-slate-500">
                {score}
              </span>
            </div>
          );
        })}
      </div>

      {evaluation.feedback && (
        <p className="mt-3 break-words text-[13px] leading-6 text-slate-600">
          {evaluation.feedback}
        </p>
      )}
    </div>
  );
}

function SupplyCardView({ card }: { card: DrillSupplyCard }) {
  return (
    <div className="max-w-[85%] rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:max-w-2xl">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-[11px] font-bold text-white">
          补
        </span>
        <p className="text-xs font-semibold text-amber-900">
          补给卡 · 补齐后再答一次
        </p>
      </div>

      <div className="mt-3 rounded-xl bg-white/70 p-3">
        <p className="text-[11px] font-medium text-amber-800">答题骨架</p>
        <p className="mt-1 text-[13px] leading-6 text-slate-700">
          {card.skeleton}
        </p>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium text-emerald-700">得分点</p>
          <ul className="mt-1 space-y-1">
            {card.score_points.map((item) => (
              <li
                key={item}
                className="text-[13px] leading-6 text-slate-600 before:mr-1.5 before:text-emerald-500 before:content-['·']"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-medium text-rose-600">扣分点</p>
          <ul className="mt-1 space-y-1">
            {card.deduct_points.map((item) => (
              <li
                key={item}
                className="text-[13px] leading-6 text-slate-600 before:mr-1.5 before:text-rose-400 before:content-['·']"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function TypewriterText({ text }: { text: string }) {
  const [visible, setVisible] = useState(0);

  useEffect(() => {
    let index = 0;
    let timer = 0;

    const tick = () => {
      index = Math.min(text.length, index + 2);
      setVisible(index);
      if (index < text.length) {
        timer = window.setTimeout(tick, 16);
      }
    };

    timer = window.setTimeout(tick, 16);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <span>
      {text.slice(0, visible)}
      {visible < text.length && (
        <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-slate-400 align-middle" />
      )}
    </span>
  );
}

function ThinkingBubble() {  return (
    <div className="flex gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
        AI
      </div>
      <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300 [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-300 [animation-delay:-0.3s]" />
        <span className="ml-2 text-[11px] text-slate-400">
          面试官正在思考…
        </span>
      </div>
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

function MicIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z" />
      <path d="M19 11a7 7 0 0 1-14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}
