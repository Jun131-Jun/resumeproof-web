import type OpenAI from "openai";
import type { DrillChatMessage } from "@/lib/types";
import {
  createJsonCompletion,
  createLlmClient,
  extractJsonObject,
  resolveLlmConfig,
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

补给机制：如果用户答不出，不要直接给答案；补给卡只给答题思路骨架、引导问题和得分点，不要给完整答案。

通关判定（必须同时满足）：
1. 用户已经流畅回答完 L5（异常排查）和 L6（反事实设计）；
2. 对话历史中五维评分为 🟢 的轮次累计至少 3 次（含本轮）。
满足条件时：
- 将 "is_passed" 设为 true；
- next_action 返回 "结束"；
- question 中明确祝贺：“你已成功掌握该项目，可以写入简历了。”
未满足条件时：
- "is_passed" 必须为 false；
- 继续按阶梯追问。
通关模式下，满足条件即可在 L6 后判定通关，不必等到 L7。

输出 JSON 必须额外包含 "is_passed": true 或 false。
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

用户回答后，你必须按五维（结构完整性、证据具体性、逻辑自洽性、岗位相关性、可追问纵深，各1-5分）对用户最新一条回答进行打分。

判定颜色：总分 5-12 为 🔴 未掌握；13-18 为 🟡 半掌握；19-25 为 🟢 已掌握。

【语音作答规则】
如果用户最新一条回答包含“[用户语音输入，时长 …s，语速 …字/分钟]”标记，说明用户使用语音作答：
1. 结合语速与文本中的语气词（如“呃”“那个”“然后”）、口头禅和重复表述，在 evaluation.feedback 末尾增加一项【表达自信度点评】；
2. 语速过快（超过 300 字/分钟）、过慢（低于 80 字/分钟）或语气词过多（约每百字 3 处以上）视为表达问题，应将“结构完整性”或“逻辑自洽性”评分下调 1 分（最低 1 分），并在点评中说明；
3. 语音转写文本缺少标点属于正常现象，不要因此直接扣分。

如果判定为 🔴 或 🟡，你必须在返回中给出“补给卡”（答题骨架、得分点、扣分点），并在 next_action 返回 "重答本层"。

如果判定为 🟢，则进入下一层，next_action 返回 "继续下一层"，并在 question 中提出下一层的问题。

当进行到 L7 且用户回答完毕后，不再提问，给出总体评价。

【输出约束】
你必须且只能输出合法的 JSON 对象。不要包含 Markdown 代码块符号。结构如下：
{
"current_level": "L1",
"question": "本轮面试官提出的问题",
"evaluation": {
"scores": { "structure": 4, "evidence": 3, "logic": 4, "relevance": 5, "depth": 3 },
"total_score": 19,
"color": "🟢",
"feedback": "针对用户回答的简短点评"
}, // 如果是第一轮刚开始提问，用户还没回答，此项传 null
"supply_card": {
"skeleton": "答题骨架结构",
"score_points": ["得分点1", "得分点2"],
"deduct_points": ["扣分点1"]
}, // 如果颜色是 🟢，或用户还没回答，此项传 null
"next_action": "继续下一层" // 或者 "重答本层" 或 "结束"
}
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
        content: buildSystemPrompt(
          currentLevel,
          body.projectInfo,
          mode,
        ),
      },
      ...history.map<OpenAI.Chat.ChatCompletionMessageParam>((message) =>
        message.role === "user"
          ? { role: "user", content: message.content }
          : { role: "assistant", content: message.content },
      ),
    ];

    const completion = await createJsonCompletion(client, {
      model: llmConfig.model,
      temperature: 0.2,
      messages: chatMessages,
    });

    const content = completion.choices[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);
    if (mode === "training") {
      parsed.is_passed = parsed.is_passed === true;
    }
    return Response.json(parsed);
  } catch (error) {
    console.error("[drill] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
