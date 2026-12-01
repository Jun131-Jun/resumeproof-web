import type {
  CandidateProject,
  CandidatesResult,
  CandidateScores,
  CandidateTechLanding,
} from "@/lib/types";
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

function score(value: unknown, fallback = 3): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(5, Math.max(1, Math.round(parsed)));
}

function normalizeCandidates(raw: Record<string, unknown>): CandidatesResult {
  const candidates: CandidateProject[] = Array.isArray(raw.candidates)
    ? raw.candidates
        .map(asRecord)
        .map((item) => {
          const techLanding: CandidateTechLanding[] = Array.isArray(
            item.tech_landing,
          )
            ? item.tech_landing
                .map(asRecord)
                .map((landing) => ({
                  tech: text(landing.tech),
                  business_scenario: text(landing.business_scenario),
                  necessity: text(landing.necessity),
                }))
                .filter((landing) => landing.tech)
            : [];

          const rawScores = asRecord(item.scores);
          const tutorial = asRecord(item.project_tutorial);
          const scores: CandidateScores = {
            match: score(rawScores.match),
            learning_cost: score(rawScores.learning_cost),
            risk: score(rawScores.risk),
            differentiation: score(rawScores.differentiation),
            need_hands_on: score(rawScores.need_hands_on),
          };

          const matchPercentage = Number(item.match_percentage);

          return {
            project_name: text(item.project_name) || "未命名候选项目",
            source: text(item.source) || "场景推演",
            real_relation_status:
              text(item.real_relation_status) || "待验证",
            match_percentage: Number.isFinite(matchPercentage)
              ? Math.min(100, Math.max(0, Math.round(matchPercentage)))
              : 60,
            tech_landing: techLanding,
            collision_detection: text(item.collision_detection),
            scores,
            reason: text(item.reason),
            project_tutorial: {
              architecture_overview:
                text(tutorial.architecture_overview) || "待补充",
              core_tech_points: toStringArray(
                tutorial.core_tech_points,
              ),
              interview_pitfalls: toStringArray(
                tutorial.interview_pitfalls,
              ),
            },
          };
        })
    : [];

  return { candidates };
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is string =>
        typeof item === "string" && item.trim().length > 0,
    )
    .map((item) => item.trim());
}

const SYSTEM_PROMPT = `
你是一个资深的互联网技术专家。用户正在评估是否更换简历项目：可能是当前项目与目标 JD 不匹配，也可能是用户主动想换一个项目。你的任务是发散 3 个可快速上手且能诚实讲的替代项目候选。

规则：

从四类来源生成：用户可能没写进简历的真实经历、内部工具/脚本、开源/课程项目、基于 JD 技术点的业务场景推演。

必须标注“真实关系状态”：已做过 / 待验证（推演且没动手）/ 验证通过。

为每个项目做“技术点落点设计”：命中 1-3 个 JD 技术点，并给出必然性论证（业务到什么规模才需要它）。

做“撞车检测”：是否是通用秒杀、通用商城等高频模板？如果是，必须给出差异化建议。

为每个候选项目生成 project_tutorial（项目速成讲解）：
- architecture_overview：用大白话讲清核心架构与业务流，让用户能向面试官讲明白。
- core_tech_points：2-3 个核心技术点，说明为什么用、优缺点。
- interview_pitfalls：2-3 个面试官最爱问的坑点，并给出标准答法要点。

五维评分（1-5分）：匹配度、学习成本、被追问风险、差异化程度、是否需要真动手。

排序规则：真实关系状态（已做过/验证通过 > 待验证），组内按 匹配度 ÷ 被追问风险 降序。

【输出约束】
必须且只能输出合法的 JSON 对象。结构如下：
{
"candidates": [
{
"project_name": "项目名称",
"source": "场景推演",
"real_relation_status": "待验证", // 已做过 / 待验证 / 验证通过
"match_percentage": 80,
"tech_landing": [
{ "tech": "Kafka", "business_scenario": "订单履约异步解耦", "necessity": "大促峰值5万TPS，需削峰..." }
],
"collision_detection": "命中通用秒杀模板，建议改为特定业务约束",
"scores": { "match": 5, "learning_cost": 3, "risk": 2, "differentiation": 4, "need_hands_on": 5 },
"reason": "推荐理由...",
"project_tutorial": {
"architecture_overview": "用大白话讲解核心架构和业务流...",
"core_tech_points": ["技术点1：为什么用它，优缺点...", "技术点2..."],
"interview_pitfalls": ["面试官最爱问的坑点1及标准答法...", "坑点2..."]
}
}
]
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
      { error: "请提供目标 JD（至少 10 个字符）" },
      { status: 400 },
    );
  }

  const missingAbilities = toStringArray(body.missingAbilities);
  const rejectedProjects = toStringArray(body.rejectedProjects);
  const currentProjectName =
    typeof body.currentProjectName === "string"
      ? body.currentProjectName.trim()
      : "";

  const resolved = resolveLlmConfig(body.llmConfig);
  if ("error" in resolved) {
    return Response.json({ error: resolved.error }, { status: 400 });
  }
  const llmConfig = resolved.config;

  const userContent = [
    "【目标 JD】",
    jdText,
    "",
    "【当前项目】",
    currentProjectName || "（未提供）",
    "",
    "【缺失的核心能力】",
    missingAbilities.length > 0
      ? missingAbilities.map((item) => `- ${item}`).join("\n")
      : "（未提供，请结合 JD 自行推断）",
    "",
    "【不要重复推荐的项目】",
    rejectedProjects.length > 0
      ? rejectedProjects.map((item) => `- ${item}`).join("\n")
      : "（无）",
  ].join("\n");

  try {
    const client = createLlmClient(llmConfig);

    const completion = await createJsonCompletion(client, {
      model: llmConfig.model,
      temperature: 0.7,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
    });

    const content = completion.choices[0]?.message?.content ?? "";
    return Response.json(normalizeCandidates(extractJsonObject(content)));
  } catch (error) {
    console.error("[candidates] 大模型调用失败:", error);
    return Response.json(
      {
        error:
          "模型调用失败，请检查 API Key / Base URL / 模型名称配置",
      },
      { status: 502 },
    );
  }
}
