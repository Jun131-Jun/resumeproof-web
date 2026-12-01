import {
  createLlmClient,
  llmErrorResponse,
  resolveLlmConfig,
} from "@/lib/llm-server";

const MAX_AUDIO_SIZE = 25 * 1024 * 1024;

function isUnsupportedWhisperError(error: unknown): boolean {
  const status =
    typeof error === "object" && error !== null
      ? (error as { status?: unknown }).status
      : undefined;
  const message = error instanceof Error ? error.message : String(error);

  return (
    status === 404 ||
    /whisper|model[_ -]?not[_ -]?found|model.*(does not exist|not exist|not support)|unsupported.*model|invalid.*model|audio.*not.*support/i.test(
      message,
    )
  );
}

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "请求体不是合法的表单数据" }, { status: 400 });
  }

  const audio = formData.get("file");
  if (!(audio instanceof File) || audio.size === 0) {
    return Response.json({ error: "缺少音频文件" }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_SIZE) {
    return Response.json(
      { error: "音频文件过大，请控制在 25MB 以内" },
      { status: 413 },
    );
  }

  const rawConfig = formData.get("llmConfig");
  let configValue: unknown = null;
  if (typeof rawConfig === "string") {
    try {
      configValue = JSON.parse(rawConfig);
    } catch {
      return Response.json(
        { error: "llmConfig 不是合法的 JSON" },
        { status: 400 },
      );
    }
  }

  const resolved = resolveLlmConfig(configValue);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }

  try {
    const client = createLlmClient(resolved.config);
    const transcription = await client.audio.transcriptions.create({
      file: audio,
      model: "whisper-1",
    });

    const text = typeof transcription.text === "string" ? transcription.text.trim() : "";
    if (!text) {
      return Response.json({ error: "没有识别到语音内容" }, { status: 422 });
    }

    return Response.json({ text });
  } catch (error) {
    console.error("[transcribe] 语音识别失败:", error);

    if (isUnsupportedWhisperError(error)) {
      return Response.json(
        {
          error: "当前模型不支持语音识别，请检查 API 配置或使用文字输入",
        },
        { status: 400 },
      );
    }

    return llmErrorResponse(error, "transcribe", "语音识别失败，请稍后重试");
  }
}
