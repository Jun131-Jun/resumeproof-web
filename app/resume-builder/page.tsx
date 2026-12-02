"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { getAtsResumes } from "@/lib/ats-storage";
import { getErrorMessage } from "@/lib/error-message";
import { exportDOMToPDF } from "@/lib/export-dom";
import { getLocalUserId } from "@/lib/local-user";
import {
  ANALYSIS_ID_KEY,
  JD_KEY,
  RESULT_KEY,
} from "@/lib/storage-keys";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { FactCardRecord } from "@/lib/types";

const DRAFT_KEY = "resumeproof:resume-builder";

type Status = "loading" | "ready" | "incomplete";

type Profile = {
  name: string;
  phone: string;
  email: string;
  city: string;
  targetRole: string;
};

type LatestAnalysis = {
  id: string;
  jd_text: string;
  resume_text: string;
  result_json: unknown;
  created_at: string;
};

type BuilderProject = {
  key: string;
  projectName: string;
  bullets: string[];
  included: boolean;
  hasAts: boolean;
  manual?: boolean;
};

type BuilderDraft = {
  analysisId: string;
  profile: Profile;
  summary: string;
  projects: {
    key: string;
    projectName: string;
    bullets: string[];
    included: boolean;
    manual?: boolean;
  }[];
};

const EMPTY_PROFILE: Profile = {
  name: "",
  phone: "",
  email: "",
  city: "",
  targetRole: "",
};

const PROFILE_FIELDS: {
  key: keyof Profile;
  label: string;
  placeholder: string;
}[] = [
  { key: "name", label: "姓名", placeholder: "例如：张三" },
  { key: "targetRole", label: "求职意向", placeholder: "例如：前端开发工程师" },
  { key: "phone", label: "电话", placeholder: "例如：138 0000 0000" },
  { key: "email", label: "邮箱", placeholder: "例如：you@example.com" },
  { key: "city", label: "城市", placeholder: "例如：上海" },
];

const INPUT =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10";
const CARD = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";

function createManualProjectKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `manual-${crypto.randomUUID()}`;
  }
  return `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function readDraft(): BuilderDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.analysisId !== "string" ||
      typeof record.summary !== "string" ||
      !Array.isArray(record.projects)
    ) {
      return null;
    }
    const profileRecord =
      typeof record.profile === "object" && record.profile !== null
        ? (record.profile as Record<string, unknown>)
        : {};

    const projects = record.projects
      .filter((item): item is Record<string, unknown> => {
        return typeof item === "object" && item !== null;
      })
      .map((item) => ({
        key: typeof item.key === "string" ? item.key : "",
        projectName:
          typeof item.projectName === "string" ? item.projectName : "",
        bullets: Array.isArray(item.bullets)
          ? item.bullets.filter(
              (bullet): bullet is string => typeof bullet === "string",
            )
          : [],
        included: item.included === true,
        manual: item.manual === true,
      }))
      .filter((item) => item.key);

    return {
      analysisId: record.analysisId,
      profile: {
        name: typeof profileRecord.name === "string" ? profileRecord.name : "",
        phone:
          typeof profileRecord.phone === "string" ? profileRecord.phone : "",
        email:
          typeof profileRecord.email === "string" ? profileRecord.email : "",
        city: typeof profileRecord.city === "string" ? profileRecord.city : "",
        targetRole:
          typeof profileRecord.targetRole === "string"
            ? profileRecord.targetRole
            : "",
      },
      summary: record.summary,
      projects,
    };
  } catch {
    return null;
  }
}

export default function ResumeBuilderPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("loading");
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [latestAnalysis, setLatestAnalysis] =
    useState<LatestAnalysis | null>(null);
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [summary, setSummary] = useState("");
  const [projects, setProjects] = useState<BuilderProject[]>([]);
  const [exporting, setExporting] = useState(false);
  const startedRef = useRef(false);

  const load = useCallback(async () => {
    setStatus("loading");

    let analysis: LatestAnalysis | null = null;
    let factCards: FactCardRecord[] = [];
    let warning: string | null = null;

    if (isSupabaseConfigured) {
      try {
        const client = getSupabaseClient();
        const { data: latest, error: analysisError } = await client
          .from("analyses")
          .select("id, jd_text, resume_text, result_json, created_at")
          .eq("user_id", getLocalUserId())
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (analysisError) throw analysisError;

        if (latest) {
          analysis = latest as LatestAnalysis;
          const { data: cards, error: cardsError } = await client
            .from("fact_cards")
            .select("id, analysis_id, project_name, fact_card_json, created_at")
            .eq("analysis_id", analysis.id)
            .order("created_at", { ascending: true });
          if (cardsError) throw cardsError;
          factCards = (cards ?? []) as FactCardRecord[];
        }
      } catch (err) {
        console.error("[resume-builder] 读取数据库失败:", err);
        warning = getErrorMessage(err, "读取数据库失败，已尝试使用本地缓存");
      }
    }

    if (!analysis) {
      const rawResult = sessionStorage.getItem(RESULT_KEY);
      const fallbackId = sessionStorage.getItem(ANALYSIS_ID_KEY);
      if (rawResult && fallbackId) {
        try {
          const parsed: unknown = JSON.parse(rawResult);
          if (typeof parsed === "object" && parsed !== null) {
            analysis = {
              id: fallbackId,
              jd_text: sessionStorage.getItem(JD_KEY) ?? "",
              resume_text: "",
              result_json: parsed,
              created_at: new Date().toISOString(),
            };
          }
        } catch {
          // 本地缓存损坏时按数据不完整处理
        }
      }
    }

    if (!analysis) {
      setStatus("incomplete");
      if (warning) toast.error(warning);
      return;
    }

    setLatestAnalysis(analysis);
    setAnalysisId(analysis.id);

    const atsList = getAtsResumes(analysis.id);
    if (atsList.length === 0) {
      setStatus("incomplete");
      if (warning) toast.error(warning);
      return;
    }

    const atsMap = new Map(
      atsList.map((item) => [item.project_name, item]),
    );
    const names: string[] = [];
    const pushName = (value: string) => {
      const name = value.trim();
      if (name && !names.includes(name)) names.push(name);
    };
    factCards.forEach((card) => pushName(card.project_name));
    atsList.forEach((item) => pushName(item.project_name));

    const baseProjects: BuilderProject[] = names.map((name) => {
      const ats = atsMap.get(name);
      return {
        key: name,
        projectName: name,
        bullets: ats?.project_bullets ?? [],
        included: Boolean(ats && ats.project_bullets.length > 0),
        hasAts: Boolean(ats),
      };
    });

    const fallbackSummary =
      atsList.find((item) => item.resume_summary.trim())?.resume_summary ?? "";

    let nextProfile = { ...EMPTY_PROFILE };
    let nextSummary = fallbackSummary;
    let nextProjects = baseProjects;

    const draft = readDraft();
    if (draft && draft.analysisId === analysis.id) {
      nextProfile = { ...EMPTY_PROFILE, ...draft.profile };
      nextSummary = draft.summary;
      const draftMap = new Map(draft.projects.map((item) => [item.key, item]));
      nextProjects = baseProjects.map((project) => {
        const saved = draftMap.get(project.key);
        if (!saved) return project;
        return {
          ...project,
          projectName: saved.projectName || project.projectName,
          bullets: saved.bullets,
          included: saved.included,
        };
      });

      const baseKeys = new Set(baseProjects.map((project) => project.key));
      const manualProjects: BuilderProject[] = draft.projects
        .filter((item) => item.manual || item.key.startsWith("manual-"))
        .filter((item) => !baseKeys.has(item.key))
        .map((item) => ({
          key: item.key,
          projectName: item.projectName || "新项目",
          bullets: item.bullets.length > 0 ? item.bullets : [""],
          included: item.included,
          hasAts: true,
          manual: true,
        }));

      nextProjects = [...nextProjects, ...manualProjects];
    }

    setProfile(nextProfile);
    setSummary(nextSummary);
    setProjects(nextProjects);
    setStatus("ready");
    if (warning) toast.error(warning);
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void load();
  }, [load]);

  useEffect(() => {
    if (status !== "ready" || !analysisId) return;
    const draft: BuilderDraft = {
      analysisId,
      profile,
      summary,
      projects: projects.map(
        ({ key, projectName, bullets, included, manual }) => ({
          key,
          projectName,
          bullets,
          included,
          manual,
        }),
      ),
    };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // localStorage 空间不足时忽略，页面编辑仍可继续
    }
  }, [status, analysisId, profile, summary, projects]);

  function openResult() {
    if (!latestAnalysis) return;
    try {
      sessionStorage.setItem(
        RESULT_KEY,
        JSON.stringify(latestAnalysis.result_json),
      );
      sessionStorage.setItem(JD_KEY, latestAnalysis.jd_text ?? "");
      sessionStorage.setItem(ANALYSIS_ID_KEY, latestAnalysis.id);
      router.push("/result");
    } catch {
      toast.error("打开结果页失败，请重试");
    }
  }

  function updateProfile(key: keyof Profile, value: string) {
    setProfile((prev) => ({ ...prev, [key]: value }));
  }

  function updateProject(key: string, patch: Partial<BuilderProject>) {
    setProjects((prev) =>
      prev.map((project) =>
        project.key === key ? { ...project, ...patch } : project,
      ),
    );
  }

  function updateBullet(key: string, index: number, value: string) {
    setProjects((prev) =>
      prev.map((project) => {
        if (project.key !== key) return project;
        return {
          ...project,
          bullets: project.bullets.map((bullet, bulletIndex) =>
            bulletIndex === index ? value : bullet,
          ),
        };
      }),
    );
  }

  function addBullet(key: string) {
    setProjects((prev) =>
      prev.map((project) =>
        project.key === key
          ? { ...project, bullets: [...project.bullets, ""] }
          : project,
      ),
    );
  }

  function addProject() {
    setProjects((prev) => [
      ...prev,
      {
        key: createManualProjectKey(),
        projectName: "新项目",
        bullets: [""],
        included: true,
        hasAts: true,
        manual: true,
      },
    ]);
  }

  function removeBullet(key: string, index: number) {
    setProjects((prev) =>
      prev.map((project) => {
        if (project.key !== key) return project;
        return {
          ...project,
          bullets: project.bullets.filter(
            (_, bulletIndex) => bulletIndex !== index,
          ),
        };
      }),
    );
  }

  const includedProjects = projects.filter(
    (project) =>
      project.included &&
      project.projectName.trim() &&
      project.bullets.some((bullet) => bullet.trim()),
  );
  const contactItems = [profile.phone, profile.email, profile.city]
    .map((item) => item.trim())
    .filter(Boolean);
  const canExport = status === "ready" && includedProjects.length > 0;

  async function handleExport() {
    if (!canExport || exporting) return;
    setExporting(true);
    try {
      await exportDOMToPDF(
        "resume-export",
        `${profile.name.trim() || "我的"}-简历`,
        { watermark: false },
      );
      toast.success("PDF 已开始下载");
    } catch (err) {
      console.error("[resume-builder] 导出 PDF 失败:", err);
      toast.error(
        err instanceof Error ? err.message : "导出失败，请稍后重试",
      );
    } finally {
      setExporting(false);
    }
  }

  if (status === "loading") {
    return (
      <div className="flex-1 bg-slate-50">
        <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="mt-2 h-4 w-80" />
          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="h-[760px] rounded-2xl" />
            <Skeleton className="h-[600px] rounded-2xl" />
          </div>
        </main>
      </div>
    );
  }

  if (status === "incomplete") {
    return (
      <div className="flex-1 bg-slate-50">
        <main className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-12">
            <p className="text-lg font-semibold text-slate-900">
              未找到生成记录，请先去主页生成黄金简历描述
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
              简历拼装器需要至少一份分析结果和一个项目的 ATS 黄金描述，生成后回到这里即可。
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link
                href="/"
                className="inline-flex h-10 items-center rounded-lg bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                去首页分析
              </Link>
              {latestAnalysis && (
                <button
                  type="button"
                  onClick={openResult}
                  className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  去生成 ATS 描述
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-slate-50">
      <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-8 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-widest text-emerald-600">
              简历拼装器
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              把分析结果拼成一份能投的简历
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              左侧是 A4 预览，右侧可以修改个人信息、总结和项目描述；支持组合多个项目。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/workspace"
              className="inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900"
            >
              我的工作区
            </Link>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={!canExport || exporting}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span className="text-base leading-none">📥</span>
              )}
              {exporting ? "导出中..." : "导出 PDF 简历"}
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="min-w-0">
            <div className="overflow-x-auto rounded-2xl bg-slate-200/60 p-4 sm:p-6">
              <div className="mx-auto w-[794px] shadow-xl">
                <div
                  id="resume-export"
                  className="min-h-[1123px] w-[794px] bg-white px-[56px] py-[48px] text-slate-900"
                >
                  <header className="border-b border-slate-300 pb-5 text-center">
                    <h2 className="break-words text-[30px] font-bold tracking-tight text-slate-900">
                      {profile.name.trim() || "你的姓名"}
                    </h2>
                    {profile.targetRole.trim() && (
                      <p className="mt-1 text-sm font-medium text-slate-600">
                        {profile.targetRole}
                      </p>
                    )}
                    {contactItems.length > 0 && (
                      <p className="mt-3 text-[12px] text-slate-500">
                        {contactItems.join("  ·  ")}
                      </p>
                    )}
                  </header>

                  {summary.trim() && (
                    <section className="mt-6 text-center">
                      <h3 className="text-[12px] font-bold uppercase tracking-[0.18em] text-slate-800">
                        个人总结
                      </h3>
                      <p className="mx-auto mt-2 max-w-[620px] whitespace-pre-wrap break-words text-[13px] leading-7 text-slate-700">
                        {summary}
                      </p>
                    </section>
                  )}

                  <section className="mt-6">
                    <h3 className="border-b border-slate-200 pb-1.5 text-[12px] font-bold uppercase tracking-[0.18em] text-slate-800">
                      项目经历
                    </h3>
                    <div className="mt-4 space-y-5">
                      {includedProjects.map((project) => (
                        <article key={project.key}>
                          <h4 className="break-words text-[15px] font-semibold text-slate-900">
                            {project.projectName}
                          </h4>
                          <ul className="mt-2 space-y-1.5">
                            {project.bullets
                              .filter((bullet) => bullet.trim())
                              .map((bullet, index) => (
                                <li
                                  key={`${project.key}-${index}`}
                                  className="flex gap-2 text-[13px] leading-7 text-slate-700"
                                >
                                  <span className="mt-[11px] h-1 w-1 shrink-0 rounded-full bg-slate-500" />
                                  <span className="min-w-0 break-words">
                                    {bullet}
                                  </span>
                                </li>
                              ))}
                          </ul>
                        </article>
                      ))}

                      {includedProjects.length === 0 && (
                        <p className="text-[13px] leading-6 text-slate-400">
                          在右侧勾选至少一个项目后，这里会显示项目经历。
                        </p>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </div>
            <p className="mt-2 text-center text-[11px] text-slate-400">
              预览按 A4 比例排版，窄屏可左右滚动查看；导出时自动按 A4 分页。
            </p>
          </section>

          <aside className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
            <div className="space-y-4">
              <section className={CARD}>
                <h2 className="text-sm font-semibold text-slate-900">
                  个人信息
                </h2>
                <div className="mt-3 space-y-3">
                  {PROFILE_FIELDS.map((field) => (
                    <label key={field.key} className="block">
                      <span className="mb-1 block text-[11px] font-medium text-slate-500">
                        {field.label}
                      </span>
                      <input
                        value={profile[field.key]}
                        onChange={(event) =>
                          updateProfile(field.key, event.target.value)
                        }
                        placeholder={field.placeholder}
                        className={INPUT}
                      />
                    </label>
                  ))}
                </div>
              </section>

              <section className={CARD}>
                <h2 className="text-sm font-semibold text-slate-900">
                  个人总结
                </h2>
                <textarea
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                  rows={5}
                  placeholder="提炼你的核心优势、技术方向和代表性成果…"
                  className={`${INPUT} mt-3 resize-y leading-6`}
                />
              </section>

              <section className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    项目经历
                  </h2>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      已选 {includedProjects.length} / {projects.length}
                    </span>
                    <button
                      type="button"
                      onClick={addProject}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
                    >
                      <Plus className="h-3 w-3" />
                      添加新项目
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-[10px] leading-4 text-slate-400">
                  勾选已有 ATS 项目，或手动添加一个新项目。
                </p>

                <div className="mt-3 space-y-3">
                  {projects.map((project) => (
                    <div
                      key={project.key}
                      className={`rounded-xl border p-3 ${
                        project.included
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={project.included}
                          disabled={!project.hasAts}
                          onChange={(event) =>
                            updateProject(project.key, {
                              included: event.target.checked,
                            })
                          }
                          aria-label={`加入${project.projectName}`}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        <div className="min-w-0 flex-1">
                          <input
                            value={project.projectName}
                            onChange={(event) =>
                              updateProject(project.key, {
                                projectName: event.target.value,
                              })
                            }
                            className={INPUT}
                          />
                          {project.manual && (
                            <p className="mt-1 text-[10px] leading-4 text-sky-600">
                              手动添加的项目
                            </p>
                          )}
                          {!project.hasAts && (
                            <p className="mt-1 text-[10px] leading-4 text-amber-600">
                              未生成 ATS 描述，去结果页生成后即可加入。
                            </p>
                          )}
                        </div>
                      </div>

                      {project.hasAts && (
                        <div className="mt-3 space-y-2">
                          {project.bullets.map((bullet, index) => (
                            <div key={index} className="flex items-start gap-1.5">
                              <textarea
                                value={bullet}
                                onChange={(event) =>
                                  updateBullet(
                                    project.key,
                                    index,
                                    event.target.value,
                                  )
                                }
                                rows={2}
                                className={`${INPUT} min-w-0 flex-1 resize-y leading-5`}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  removeBullet(project.key, index)
                                }
                                aria-label="删除这条描述"
                                className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-300 transition hover:bg-rose-50 hover:text-rose-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => addBullet(project.key)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 text-[11px] font-medium text-slate-500 transition hover:border-slate-400 hover:text-slate-800"
                          >
                            <Plus className="h-3 w-3" />
                            添加一条
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {projects.length === 0 && (
                    <p className="text-[12px] leading-5 text-slate-400">
                      暂无项目数据，请先在结果页生成事实卡和 ATS 描述。
                    </p>
                  )}
                </div>
              </section>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
