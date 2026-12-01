export type DimensionKey =
  | "business"
  | "tech"
  | "difficulty"
  | "quantification"
  | "reflection"
  | "transferability"
  | "depth";

export type ProjectEvaluation = {
  project_name: string;
  scores: Record<DimensionKey, number>;
  reasons: Record<DimensionKey, string>;
  weighted_score: number;
  match_percentage: number;
  status: string;
  triggers: string[];
  status_reason: string;
};

/** 七维模型分析结果（大模型返回结构） */
export type AnalysisReport = {
  jd_analysis: {
    core_abilities: string[];
    tech_stack: string[];
    scenarios: string[];
  };
  projects: ProjectEvaluation[];
  overall_recommendation: {
    best_project: string;
    action: string;
    summary: string;
  };
};

export type LlmProtocol = "openai" | "anthropic";

export type LlmConfig = {
  providerId: string;
  displayName: string;
  baseUrl: string;
  protocol: LlmProtocol;
  apiKey: string;
  model: string;
};

export type DrillScores = {
  structure: number;
  evidence: number;
  logic: number;
  relevance: number;
  depth: number;
};

export type DrillEvaluation = {
  scores: DrillScores;
  total_score: number;
  color: string;
  feedback: string;
};

export type DrillSupplyCard = {
  skeleton: string;
  score_points: string[];
  deduct_points: string[];
};

export type DrillResult = {
  current_level: string;
  question: string;
  evaluation: DrillEvaluation | null;
  supply_card: DrillSupplyCard | null;
  next_action: string;
  is_passed?: boolean;
};

export type DrillChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type FactCardFields = {
  business_background: string;
  role_boundary: string;
  team_size: string;
  tech_stack: string;
  data_scale: string;
  metric_caliber: string;
  difficulties: string;
  reflections: string;
};

export type FactCardConflict = {
  type: string;
  description: string;
  suggestion: string;
};

export type FactCardRisk = {
  point: string;
  trigger: string;
  downgrade_script: string;
};

export type FactCardResult = {
  fact_card: FactCardFields;
  conflicts: FactCardConflict[];
  high_risks: FactCardRisk[];
};

export type CandidateTechLanding = {
  tech: string;
  business_scenario: string;
  necessity: string;
};

export type CandidateTutorial = {
  architecture_overview: string;
  core_tech_points: string[];
  interview_pitfalls: string[];
};

export type CandidateScores = {
  match: number;
  learning_cost: number;
  risk: number;
  differentiation: number;
  need_hands_on: number;
};

export type CandidateProject = {
  project_name: string;
  source: string;
  real_relation_status: string;
  match_percentage: number;
  tech_landing: CandidateTechLanding[];
  collision_detection: string;
  scores: CandidateScores;
  reason: string;
  project_tutorial: CandidateTutorial;
};

export type CandidatesResult = {
  candidates: CandidateProject[];
};

export type JobStatus =
  | "已投递"
  | "笔试"
  | "一面"
  | "二面"
  | "HR面"
  | "Offer"
  | "已拒/已挂"
  | "无回音";

export type JobRecord = {
  id: string;
  company: string;
  position: string;
  status: JobStatus;
  lastUpdated: string;
  jdText?: string;
  history: { status: string; date: string; note?: string }[];
};

export type TimelineDiagnosisItem = {
  company: string;
  position: string;
  days_stale: number;
  advice: string;
  script: string;
};

export type TimelineDiagnosis = {
  summary: string;
  items: TimelineDiagnosisItem[];
};

export type RefluxQuestion = {
  question_text: string;
  focus_point: string;
  mapped_node: string;
  mastery_status: string;
  stuck_reason: string;
};

export type BankQuestion = RefluxQuestion & {
  id: string;
  company: string;
  position: string;
  createdAt: string;
};

export type ReverseQuestion = {
  question: string;
  reason: string;
  followup_strategy: string;
};

export type ReverseResult = {
  interviewer_role: string;
  questions: ReverseQuestion[];
};

export type AtsResumeResult = {
  project_name: string;
  project_bullets: string[];
  resume_summary: string;
};
