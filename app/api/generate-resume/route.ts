import type { AtsResumeResult } from "@/lib/types";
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

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const SYSTEM_PROMPT = `
你是一个顶级的资深大厂 HR 和简历定制专家。用户即将投递目标岗位，请根据他经过深度挖掘的【事实卡数据】和【目标 JD】，生成一段极具竞争力的 STAR 法则简历描述。
要求：

绝对禁止造假，所有描述必须有事实卡依据。

采用 STAR 法则（情境、任务、行动、结果），将其转化为极度精炼的 Bullet Points（3-4条）。

句式结构：动作（主导/设计/重构...）+ 方案（使用...技术）+ 结果（提升了...，降低了...，并带上具体量化指标）。

深度融入目标 JD 的核心关键词（如高并发、微服务、性能调优等），提高 ATS 匹配率。

语言风格必须客观、专业、干练。

【输出约束】
必须且只能输出合法的 JSON 对象。不要包含 Markdown 代码块符号。结构如下：
{
"project_name": "项目名称",
"project_bullets": [
"主导设计...架构，引入...技术，解决了...问题，使...指标提升了 X%。",
"重构了...模块，通过...优化，将响应时间从 X 降至 Y。",
"..."
],
"resume_summary": "一段精炼的个人优势总结，直接扣住 JD 需求，突出该项目的核心贡献。"
}
`.trim();

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "请求体不是合法的 JSON" }, { status: 400 });
  }

  const body = asRecord(payload);
  const jdText = typeof body.jdText === "string" ? body.jdText.trim() : "";
  if (jdText.length < 10) {
    return Response.json(
      { error: "缺少目标 JD，请重新分析后再试" },
      { status: 400 },
    );
  }

  if (
    typeof body.factCardData !== "object" ||
    body.factCardData === null ||
    Array.isArray(body.factCardData)
  ) {
    return Response.json(
      { error: "缺少事实卡数据，请先生成事实卡" },
      { status: 400 },
    );
  }

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }

  try {
    const client = createLlmClient(resolved.config);
    const completion = await createJsonCompletion(client, {
      model: resolved.config.model,
      temperature: 0.3,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            "【事实卡数据】",
            JSON.stringify(body.factCardData, null, 2),
            "",
            "【目标 JD】",
            jdText,
          ].join("\n"),
        },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    const parsed = extractJsonObject(content);

    const bullets = Array.isArray(parsed.project_bullets)
      ? parsed.project_bullets
          .filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0,
          )
          .map((item) => item.trim())
          .slice(0, 4)
      : [];

    if (bullets.length === 0) {
      throw new Error("模型未返回有效的项目描述");
    }

    const result: AtsResumeResult = {
      project_name: text(parsed.project_name) || "项目经历",
      project_bullets: bullets,
      resume_summary: text(parsed.resume_summary),
    };

    return Response.json(result);
  } catch (error) {
    console.error("[generate-resume] 大模型调用失败:", error);
    return Response.json(
      { error: "生成失败，请检查模型配置或稍后重试" },
      { status: 502 },
    );
  }
}
