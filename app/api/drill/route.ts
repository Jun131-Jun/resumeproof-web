import type OpenAI from "openai";
import type { DrillChatMessage } from "@/lib/types";
import {
  createLlmClient,
  llmErrorResponse,
  resolveLlmConfig,
  sseResponse,
  streamChatCompletion,
} from "@/lib/llm-server";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function sanitizeMessages(value: unknown): DrillChatMessage[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const record = item as Record<string, unknown>;
    const { role, content } = record;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim().length > 0
    ) {
      return [{ role, content } as DrillChatMessage];
    }
    return [];
  });
}

const TRAINING_RULES = `
【通关模式】
目标：帮助用户彻底掌握这个虚拟项目，达到“如数家珍”的水平。
必须覆盖【项目信息】中 project_tutorial.interview_pitfalls 列出的所有坑点，并在 L4-L6 的追问中逐一验证。

补给机制：如果用户答不出，不要直接给答案；补给内容只给答题思路骨架、引导问题和得分点，不要给完整答案。

通关判定（必须同时满足）：
1. 用户已经流畅回答完 L5（异常排查）和 L6（反事实设计）；
2. 对话历史中五维评分为 🟢 的轮次累计至少 3 次（含本轮）。
满足条件时：
- 单独输出一行：[通关: true]
- 明确祝贺用户：“你已成功掌握该项目，可以写入简历了。”
未满足条件时：
- 不要输出 [通关: true]；
- 继续按阶梯追问。
通关模式下，满足条件即可在 L6 后判定通关，不必等到 L7。
`.trim();

function buildSystemPrompt(
  currentLevel: string,
  projectInfo: unknown,
  mode: "practice" | "training",
): string {
  const base = `
你是一个资深的互联网技术面试官。你正在针对用户的【项目信息】进行深度技术拷打。
当前拷打层级：${currentLevel}。

【项目信息】
${JSON.stringify(projectInfo, null, 2)}

请严格遵守以下规则：

追问阶梯从低到高：L1基础确认 → L2动作拆解 → L3取舍 → L4规模与边界 → L5异常故障 → L6反事实 → L7元认知。每次只问一个问题。

用户回答后，你必须按五维（结构完整性、证据具体性、逻辑自洽性、岗位相关性、可追问纵深，各1-5分）在心里对用户最新一条回答进行打分。

判定颜色：总分 5-12 为 🔴 未掌握；13-18 为 🟡 半掌握；19-25 为 🟢 已掌握。

【语音作答规则】
如果用户最新一条回答包含“[用户语音输入，时长 …s，语速 …字/分钟]”标记，说明用户使用语音作答：
1. 结合语速与文本中的语气词（如“呃”“那个”“然后”）、口头禅和重复表述，在点评末尾增加一项【表达自信度点评】；
2. 语速过快（超过 300 字/分钟）、过慢（低于 80 字/分钟）或语气词过多（约每百字 3 处以上）视为表达问题，应指出表达问题并说明原因；
3. 语音转写文本缺少标点属于正常现象，不要因此直接扣分。

【输出格式】
直接输出面试官的自然语言回复，使用 Markdown 像正常聊天一样表达，不要输出 JSON，不要使用代码块。

- 如果这是第一轮、用户还没回答：直接提出第一个问题，不要输出评估标记。
- 如果用户刚回答完：在回复开头先输出本轮评估标记，只能从下面三种中选择一个：
  [评估: 🟢] 已掌握
  [评估: 🟡] 半掌握
  [评估: 🔴] 未掌握
  然后输出点评，再提出下一层的问题。
- 如果判定为 🔴 或 🟡：先点评，再给出补给内容（答题骨架、得分点、扣分点），并明确告诉用户需要重答本层。
- 如果判定为 🟢：点评后进入下一层，提出下一层的问题。
- 当进行到 L7 且用户回答完毕后，不再提问，给出总体评价。
- 训练模式通关时，额外单独输出一行：[通关: true]
`.trim();

  return mode === "training" ? `${base}\n\n${TRAINING_RULES}` : base;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  if (typeof body.projectInfo !== "object" || body.projectInfo === null) {
    return Response.json({ error: "缺少项目信息" }, { status: 400 });
  }

  const history = sanitizeMessages(body.messages);
  if (history.length === 0) {
    return Response.json({ error: "缺少对话记录" }, { status: 400 });
  }

  const currentLevel =
    typeof body.currentLevel === "string" && /^L[1-7]$/.test(body.currentLevel)
      ? body.currentLevel
      : "L1";
  const mode = body.mode === "training" ? "training" : "practice";

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }
  const llmConfig = resolved.config;

  try {
    const client = createLlmClient(llmConfig);
    const chatMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      {
        role: "system",
        content: buildSystemPrompt(currentLevel, body.projectInfo, mode),
      },
      ...history.map<OpenAI.Chat.ChatCompletionMessageParam>((message) =>
        message.role === "user"
          ? { role: "user", content: message.content }
          : { role: "assistant", content: message.content },
      ),
    ];

    const stream = streamChatCompletion(client, {
      model: llmConfig.model,
      temperature: 0.2,
      messages: chatMessages,
    });
    return sseResponse(stream);
  } catch (error) {
    return llmErrorResponse(error, "drill");
  }
}
