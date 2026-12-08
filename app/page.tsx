"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import AnalyzingOverlay from "@/components/AnalyzingOverlay";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { fetchJson } from "@/lib/fetch-json";
import { getErrorMessage } from "@/lib/error-message";
import { clearJdDraft, getJdDraft } from "@/lib/jd-draft";
import { getLocalUserId } from "@/lib/local-user";
import { ensureLlmConfig } from "@/lib/llm-config";
import { ANALYSIS_JSON_DELIMITER } from "@/lib/stream-protocol";
import {
  parseStreamJson,
  splitStreamResult,
  streamChatRequest,
} from "@/lib/stream-client";
import {
  ANALYSIS_ID_KEY,
  JD_KEY,
  RESULT_KEY,
} from "@/lib/storage-keys";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_IMAGE_WIDTH = 1200;
const IMAGE_QUALITY = 0.8;
const MAX_REQUEST_BODY_SIZE = 4 * 1024 * 1024;
const ACCEPTED_FILES = ".pdf,.doc,.docx,.png,.jpg,.jpeg";

type Side = "resume" | "jd";

type ImageAttachment = {
  name: string;
  mime: string;
  base64: string;
  previewUrl: string;
  originalSize?: number;
  compressedSize?: number;
};

function isPdfWorkerError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /worker|module|fetch|import|dynamically/i.test(message);
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const version = pdfjs.version;
  const workerUrls =
    process.env.NODE_ENV === "production"
      ? [
          `/_next/static/pdf.worker.min.mjs?v=${version}`,
          `/_next/static/pdf.worker.min.js?v=${version}`,
          `/pdf.worker.min.mjs?v=${version}`,
        ]
      : [`/pdf.worker.min.mjs?v=${version}`];

  const buffer = await file.arrayBuffer();
  let pdf: Awaited<
    ReturnType<typeof pdfjs.getDocument>["promise"]
  > | null = null;
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | null = null;
  let lastError: unknown = null;

  for (const workerSrc of workerUrls) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    try {
      loadingTask = pdfjs.getDocument({
        // 每次重试复制一份数据，避免 worker 传输后 buffer 被 detach
        data: new Uint8Array(buffer.slice(0)),
      });
      pdf = await loadingTask.promise;
      console.info(`[pdf] worker 加载成功: ${workerSrc}`);
      break;
    } catch (error) {
      lastError = error;
      console.warn(`[pdf] worker 加载失败: ${workerSrc}`, error);
      await loadingTask?.destroy().catch(() => {});
      loadingTask = null;
      if (!isPdfWorkerError(error)) {
        throw error;
      }
    }
  }

  if (!pdf || !loadingTask) {
    throw lastError instanceof Error
      ? lastError
      : new Error("PDF 解析失败，请重试。");
  }

  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("");
      pages.push(pageText.trim());
    }
    return pages.filter(Boolean).join("\n\n");
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocxText(file: File): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({
    arrayBuffer: await file.arrayBuffer(),
  });
  return result.value;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        reject(new Error("图片读取失败，请重试。"));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error("图片读取失败，请重试。"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("图片解析失败，请换一张图片重试。"));
    image.src = dataUrl;
  });
}

async function compressImageFile(file: File): Promise<ImageAttachment> {
  const sourceUrl = await readFileAsDataUrl(file);
  const image = await loadImageElement(sourceUrl);
  const scale = Math.min(
    1,
    MAX_IMAGE_WIDTH / Math.max(image.width, 1),
  );
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("图片压缩失败，请重试。");
  }

  // 透明 PNG 转 JPEG 时铺白底，避免出现黑底
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const compressedUrl = canvas.toDataURL("image/jpeg", IMAGE_QUALITY);
  const base64 = compressedUrl.split(",")[1] ?? "";
  if (!base64) {
    throw new Error("图片压缩失败，请重试。");
  }

  return {
    name: file.name,
    mime: "image/jpeg",
    base64,
    previewUrl: compressedUrl,
    originalSize: file.size,
    compressedSize: Math.round((base64.length * 3) / 4),
  };
}

async function readImageFile(file: File): Promise<ImageAttachment> {
  try {
    const compressed = await compressImageFile(file);
    const originalKb = Math.round(file.size / 1024);
    const compressedKb = Math.round((compressed.base64.length * 3) / 4 / 1024);
    console.info(
      `[upload] 图片已压缩：${file.name}，${originalKb} KB → ${compressedKb} KB`,
    );
    return compressed;
  } catch (error) {
    console.warn("[upload] 图片压缩失败，回退原图:", error);
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(",")[1] ?? "";
    if (!base64) {
      throw new Error("图片读取失败，请重试。");
    }
    return {
      name: file.name,
      mime: file.type || "image/jpeg",
      base64,
      previewUrl: dataUrl,
      originalSize: file.size,
      compressedSize: file.size,
    };
  }
}

export default function Home() {
  const router = useRouter();
  const [resume, setResume] = useState("");
  const [jd, setJd] = useState(() => getJdDraft());
  const [resumeImage, setResumeImage] = useState<ImageAttachment | null>(null);
  const [jdImage, setJdImage] = useState<ImageAttachment | null>(null);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [jdBusy, setJdBusy] = useState(false);
  const [resumeFileError, setResumeFileError] = useState<string | null>(null);
  const [jdFileError, setJdFileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");

  useEffect(() => {
    clearJdDraft();
  }, []);

  const hasResume = resume.trim().length > 0 || resumeImage !== null;
  const hasJd = jd.trim().length > 0 || jdImage !== null;
  const canSubmit =
    hasResume && hasJd && !loading && !resumeBusy && !jdBusy;

  async function handleFile(side: Side, file: File) {
    const setFileError = side === "resume" ? setResumeFileError : setJdFileError;
    const setBusy = side === "resume" ? setResumeBusy : setJdBusy;
    setFileError(null);

    if (file.size > MAX_FILE_SIZE) {
      setFileError(`「${file.name}」超过 5MB，请压缩后重试。`);
      return;
    }

    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

    if (["png", "jpg", "jpeg"].includes(extension)) {
      setBusy(true);
      try {
        const image = await readImageFile(file);
        if (side === "resume") {
          setResumeImage(image);
        } else {
          setJdImage(image);
        }
      } catch (err) {
        setFileError(err instanceof Error ? err.message : "图片读取失败，请重试。");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (extension === "doc") {
      setFileError("暂不支持旧版 .doc 格式，请另存为 .docx 后上传。");
      return;
    }

    if (extension !== "pdf" && extension !== "docx") {
      setFileError("仅支持 PDF、Word（.docx）以及 PNG / JPG 图片。");
      return;
    }

    setBusy(true);
    try {
      const text =
        extension === "pdf"
          ? await extractPdfText(file)
          : await extractDocxText(file);

      if (!text.trim()) {
        throw new Error(
          extension === "pdf"
            ? "未能从 PDF 中提取到文字，可能是扫描件，请改用图片上传。"
            : "未能从 Word 文档中提取到文字。",
        );
      }

      if (side === "resume") {
        setResume(text.trim());
        setResumeImage(null);
      } else {
        setJd(text.trim());
        setJdImage(null);
      }
    } catch (err) {
      setFileError(
        err instanceof Error
          ? err.message
          : "文件解析失败，请重试或直接粘贴文本。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function persistAnalysis(result: unknown): Promise<string | null> {
    if (!isSupabaseConfigured) return null;

    try {
      const { data, error } = await getSupabaseClient()
        .from("analyses")
        .insert([
          {
            user_id: getLocalUserId(),
            jd_text: jd.trim(),
            resume_text: resume.trim() || (resumeImage ? "[图片简历]" : ""),
            result_json: result,
          },
        ])
        .select("id")
        .single();

      if (error) throw error;
      return typeof data?.id === "string" ? data.id : null;
    } catch (err) {
      console.error("[analyze] 保存分析记录失败:", err);
      const message = getErrorMessage(err, "保存失败，请稍后重试");
      toast.error(
        message.includes("Could not find the table")
          ? "数据表尚未创建，分析结果未保存到「我的工作区」"
          : "分析已完成，但保存到「我的工作区」失败",
      );
      return null;
    }
  }

  async function handleAnalyze() {
    if (!canSubmit) return;

    const llmConfig = ensureLlmConfig();
    if (!llmConfig) {
      setError("请先配置模型 API");
      return;
    }

    const requestBody = {
      resume,
      jd,
      resumeImage: resumeImage?.base64,
      resumeImageType: resumeImage?.mime,
      jdImage: jdImage?.base64,
      jdImageType: jdImage?.mime,
      llmConfig,
    };

    const payloadSize = new Blob([JSON.stringify(requestBody)]).size;
    console.info(
      `[analyze] 请求体大小：${(payloadSize / 1024 / 1024).toFixed(2)} MB`,
    );
    if (payloadSize > MAX_REQUEST_BODY_SIZE) {
      const message = "上传的文件/图片过大，请压缩后重试";
      setError(message);
      toast.error(message);
      return;
    }

    setLoading(true);
    setError(null);
    setStreamText("");

    let streamError: unknown = null;

    try {
      let fullText = "";
      try {
        fullText = await streamChatRequest(
          "/api/analyze",
          requestBody,
          (text) => {
            setStreamText(
              splitStreamResult(text, ANALYSIS_JSON_DELIMITER).text,
            );
          },
        );
      } catch (error) {
        streamError = error;
        console.warn(
          "[analyze] 流式输出失败，尝试普通请求:",
          error,
        );
      }

      let data: unknown = null;
      const streamed = splitStreamResult(
        fullText,
        ANALYSIS_JSON_DELIMITER,
      );
      if (streamed.json) {
        try {
          data = parseStreamJson(streamed.json);
        } catch (parseError) {
          console.warn(
            "[analyze] 流式 JSON 解析失败，降级为普通请求:",
            parseError,
          );
        }
      }

      if (!data) {
        const streamMessage =
          streamError instanceof Error ? streamError.message : "";
        if (streamMessage.includes("大模型接口调用失败")) {
          throw streamError;
        }
        data = await fetchJson<unknown>("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...requestBody, format: "json" }),
        });
      }

      const analysisId = await persistAnalysis(data);

      sessionStorage.setItem(RESULT_KEY, JSON.stringify(data));
      sessionStorage.setItem(JD_KEY, jd);
      if (analysisId) {
        sessionStorage.setItem(ANALYSIS_ID_KEY, analysisId);
      } else {
        sessionStorage.removeItem(ANALYSIS_ID_KEY);
      }
      router.push("/result");
    } catch (err) {
      console.error("[analyze] 分析失败:", err);
      const rawMessage =
        err instanceof Error
          ? err.message
          : "AI 服务响应超时，请检查网络或模型配置。";
      const message = rawMessage.startsWith("分析")
        ? rawMessage
        : `分析失败：${rawMessage}`;
      setError(message);
      toast.error(message);
      setLoading(false);
    }
  }

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid-slate [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="absolute -top-48 left-1/2 h-[460px] w-[760px] -translate-x-1/2 rounded-full bg-emerald-200/40 blur-3xl" />
        <div className="absolute -bottom-24 -right-24 h-[340px] w-[440px] rounded-full bg-sky-200/40 blur-3xl" />
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 sm:px-6">
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-3xl pt-12 text-center sm:pt-20"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            投递前的一次预演
          </span>
          <h1 className="mt-5 text-3xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl md:text-5xl">
            让简历先过一遍
            <br className="sm:hidden" />{" "}
            <span className="bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent">
              面试官的眼睛
            </span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-7 text-slate-500">
            粘贴简历与目标岗位 JD，或上传 PDF / Word / 图片，ResumeProof
            会给出匹配度评分、命中要点与可执行的修改建议。
          </p>
        </motion.section>

        <section className="mx-auto mt-10 max-w-5xl">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="grid gap-4 lg:grid-cols-2"
          >
            <InputPanel
              uploadId="resume-file"
              icon={<DocumentIcon />}
              label="我的简历"
              hint="教育背景、工作 / 项目经历、技能栈"
              placeholder={
                "把简历全文粘贴到这里，或上传文件自动提取。例如：\n· 2022-2025 某公司 前端工程师\n· 主导重构核心交易页，首屏耗时降低 40%……"
              }
              value={resume}
              onChange={setResume}
              image={resumeImage}
              busy={resumeBusy}
              fileError={resumeFileError}
              onFile={(file) => handleFile("resume", file)}
              onRemoveImage={() => {
                setResumeImage(null);
                setResumeFileError(null);
              }}
            />
            <InputPanel
              uploadId="jd-file"
              icon={<BriefcaseIcon />}
              label="目标岗位 JD"
              hint="职责描述、任职要求、加分项"
              placeholder={
                "把岗位 JD 粘贴到这里，或上传文件自动提取。例如：\n· 负责招聘业务前端开发\n· 熟悉 React / TypeScript，有性能优化经验……"
              }
              value={jd}
              onChange={setJd}
              image={jdImage}
              busy={jdBusy}
              fileError={jdFileError}
              onFile={(file) => handleFile("jd", file)}
              onRemoveImage={() => {
                setJdImage(null);
                setJdFileError(null);
              }}
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="mt-4 rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur"
          >
            <div className="flex flex-col items-center gap-3">
              <motion.div
                whileHover={canSubmit ? { scale: 1.02 } : undefined}
                whileTap={canSubmit ? { scale: 0.98 } : undefined}
                className="w-full sm:w-auto"
              >
                <Button
                  type="button"
                  variant="gradient"
                  size="lg"
                  onClick={handleAnalyze}
                  disabled={!canSubmit}
                  className="w-full px-12 sm:w-auto"
                >
                  {loading ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                      正在分析…
                    </>
                  ) : (
                    <>
                      开始分析
                      <ArrowIcon />
                    </>
                  )}
                </Button>
              </motion.div>
              <p className="text-xs text-slate-400">
                内容仅用于本次分析，不会保存在服务器。
              </p>
            </div>

            {error && (
              <p className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-600">
                {error}
              </p>
            )}
          </motion.div>
        </section>
      </main>

      <footer className="border-t border-slate-200/70 py-6 text-center text-xs text-slate-400">
        ResumeProof · 让每一次投递更有把握
      </footer>

      {loading && <AnalyzingOverlay streamText={streamText} />}
    </div>
  );
}

function InputPanel({
  uploadId,
  icon,
  label,
  hint,
  placeholder,
  value,
  onChange,
  image,
  busy,
  fileError,
  onFile,
  onRemoveImage,
}: {
  uploadId: string;
  icon: React.ReactNode;
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  image: ImageAttachment | null;
  busy: boolean;
  fileError: string | null;
  onFile: (file: File) => void;
  onRemoveImage: () => void;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <Card className="group relative min-w-0 overflow-hidden rounded-2xl border-slate-200/80 bg-white/80 p-0 shadow-sm backdrop-blur transition-all duration-200 hover:shadow-md focus-within:border-emerald-300">
      <div className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/70 to-transparent opacity-0 transition-opacity group-focus-within:opacity-100" />
      <div className="p-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-emerald-600 ring-1 ring-slate-200">
              {icon}
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">{label}</p>
              <p className="text-[11px] text-slate-400">{hint}</p>
            </div>
          </div>
          <span className="text-[11px] tabular-nums text-slate-400">
            {image ? "1 张图 · " : ""}
            {value.length} 字
          </span>
        </div>

        <Tabs defaultValue="text">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="text">粘贴文本</TabsTrigger>
            <TabsTrigger value="file">上传文件</TabsTrigger>
          </TabsList>

          <TabsContent value="text">
            <textarea
              value={value}
              onChange={(event) => onChange(event.target.value)}
              placeholder={placeholder}
              className="min-h-[190px] w-full resize-y rounded-xl border-0 bg-slate-50 p-3.5 text-sm leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
            />
          </TabsContent>

          <TabsContent value="file" className="space-y-3">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (busy) return;
                const file = event.dataTransfer.files?.[0];
                if (file) onFile(file);
              }}
              className={`rounded-xl border border-dashed px-3 py-5 transition ${
                dragging
                  ? "border-emerald-400 bg-emerald-50"
                  : "border-slate-300 bg-white/60"
              }`}
            >
              <input
                id={uploadId}
                type="file"
                accept={ACCEPTED_FILES}
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onFile(file);
                  event.target.value = "";
                }}
              />
              <label
                htmlFor={uploadId}
                className={`flex items-center gap-2.5 ${busy ? "cursor-wait" : "cursor-pointer"}`}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  {busy ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
                  ) : (
                    <PaperclipIcon />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-slate-700">
                    {busy ? "正在解析文件…" : "点击上传，或将文件拖到这里"}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">
                    PDF / Word (.docx) / PNG / JPG，单个文件 ≤ 5MB
                  </span>
                </span>
              </label>
            </div>

            {fileError && (
              <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] leading-5 text-rose-600">
                {fileError}
              </p>
            )}

            {image && (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                <Image
                  src={image.previewUrl}
                  alt={`${label}缩略图`}
                  width={48}
                  height={48}
                  unoptimized
                  className="h-12 w-12 rounded-lg object-cover ring-1 ring-emerald-200"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">
                    {image.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-700">
                    图片已上传，将自动识别
                    {image.originalSize &&
                    image.compressedSize &&
                    image.originalSize > image.compressedSize
                      ? ` · 已压缩至 ${Math.round(image.compressedSize / 1024)} KB`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRemoveImage}
                  className="shrink-0 rounded-full px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-white hover:text-slate-800"
                >
                  移除
                </button>
              </div>
            )}

            {!image && (
              <p className="text-[11px] leading-5 text-slate-400">
                文件解析完成后会自动填入「粘贴文本」，你仍可继续编辑。
              </p>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </Card>
  );
}

function DocumentIcon() {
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
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

function BriefcaseIcon() {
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
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18" />
    </svg>
  );
}

function PaperclipIcon() {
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
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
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
