"use client";

import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  BLANK_LLM_CONFIG,
  PROTOCOL_OPTIONS,
  deleteConfig,
  saveConfig,
  setActiveConfig,
  useLlmConfigs,
} from "@/lib/llm-config";
import type { LlmConfig, LlmProtocol } from "@/lib/types";

type TestResult = { ok: boolean; message: string } | null;

export default function ModelSettingsModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const { configs, activeConfig } = useLlmConfigs();
  const initial = activeConfig ?? configs[0] ?? BLANK_LLM_CONFIG;

  const [editingId, setEditingId] = useState<string | null>(
    initial.providerId || null,
  );
  const [form, setForm] = useState<LlmConfig>({ ...initial });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult>(null);

  if (typeof document === "undefined") return null;

  function update<K extends keyof LlmConfig>(key: K, value: LlmConfig[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
    setNotice(null);
    setTestResult(null);
  }

  function selectConfig(config: LlmConfig) {
    setEditingId(config.providerId);
    setForm({ ...config });
    setError(null);
    setNotice(null);
    setTestResult(null);
  }

  function startNew() {
    setEditingId(null);
    setForm({ ...BLANK_LLM_CONFIG });
    setError(null);
    setNotice(null);
    setTestResult(null);
  }

  function validate(): string | null {
    const providerId = form.providerId.trim();

    if (!/^[a-z][a-z0-9_-]*$/.test(providerId)) {
      return "Provider ID 需以小写字母开头，只能包含小写字母、数字、下划线和短横线";
    }
    if (!form.displayName.trim()) {
      return "请填写显示名称";
    }
    if (!/^https?:\/\/.+/i.test(form.baseUrl.trim())) {
      return "API 地址需以 http:// 或 https:// 开头";
    }
    if (!form.apiKey.trim()) {
      return "请填写 API 密钥";
    }
    if (!form.model.trim()) {
      return "请填写模型名称";
    }
    if (
      configs.some(
        (config) =>
          config.providerId === providerId &&
          config.providerId !== editingId,
      )
    ) {
      return "Provider ID 已存在，请换一个唯一标识";
    }
    return null;
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    const nextConfig: LlmConfig = {
      ...form,
      providerId: form.providerId.trim(),
      displayName: form.displayName.trim(),
      baseUrl: form.baseUrl.trim(),
      apiKey: form.apiKey.trim(),
      model: form.model.trim(),
    };

    saveConfig(editingId, nextConfig);
    setEditingId(nextConfig.providerId);
    setForm(nextConfig);
    setError(null);
    setNotice("配置已保存");
  }

  async function handleTest() {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setTesting(true);
    setTestResult(null);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llmConfig: form }),
      });

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        setTestResult({
          ok: false,
          message: "连接测试失败：服务端返回了无法解析的内容",
        });
        return;
      }

      const payload =
        typeof data === "object" && data !== null
          ? (data as Record<string, unknown>)
          : {};

      if (!response.ok) {
        setTestResult({
          ok: false,
          message:
            typeof payload.error === "string"
              ? payload.error
              : "连接测试失败，请检查配置",
        });
        return;
      }

      setTestResult({
        ok: true,
        message: `连接成功：${
          typeof payload.message === "string" ? payload.message : "OK"
        }`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : "网络异常，无法连接测试接口",
      });
    } finally {
      setTesting(false);
    }
  }

  function handleDelete() {
    if (!editingId) return;
    if (
      !window.confirm(
        `确定删除「${form.displayName || editingId}」这套配置吗？`,
      )
    ) {
      return;
    }

    deleteConfig(editingId);
    const next = configs.find(
      (config) => config.providerId !== editingId,
    );
    if (next) {
      selectConfig(next);
    } else {
      startNew();
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4">
      <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              模型配置
            </h2>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              管理多套 OpenAI 兼容配置，随时切换当前使用的模型
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭模型配置"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
          >
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside className="max-h-56 shrink-0 overflow-y-auto border-b border-zinc-100 bg-slate-50/60 p-4 md:max-h-none md:w-64 md:border-b-0 md:border-r">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-zinc-600">
                已保存配置
              </p>
              <button
                type="button"
                onClick={startNew}
                className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition hover:border-zinc-300 hover:text-slate-900"
              >
                + 新增
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {configs.length === 0 && (
                <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-4 text-center text-[11px] text-zinc-400">
                  还没有配置，点击「+ 新增」开始
                </p>
              )}

              {configs.map((config) => {
                const isEditing = editingId === config.providerId;
                const isActive =
                  activeConfig?.providerId === config.providerId;

                return (
                  <div
                    key={config.providerId}
                    className={`rounded-xl border p-3 transition ${
                      isEditing
                        ? "border-emerald-300 bg-emerald-50/60"
                        : "border-zinc-200 bg-white"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectConfig(config)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-zinc-800">
                          {config.displayName || config.providerId}
                        </p>
                        {isActive && (
                          <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                            使用中
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[10px] text-zinc-400">
                        {config.providerId} · {config.model || "未填写模型"}
                      </p>
                    </button>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] text-zinc-400">
                        {config.protocol === "openai"
                          ? "OpenAI Chat Completions"
                          : "Anthropic Messages"}
                      </span>
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => setActiveConfig(config.providerId)}
                          className="shrink-0 text-[10px] font-medium text-emerald-600 transition hover:text-emerald-700"
                        >
                          设为当前
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          <section className="min-h-0 flex-1 overflow-y-auto p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingId ? "编辑配置" : "新增配置"}
              </h3>
              {editingId && activeConfig?.providerId === editingId && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                  当前使用中
                </span>
              )}
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-zinc-600">
                    Provider ID
                  </span>
                  <input
                    value={form.providerId}
                    onChange={(event) =>
                      update("providerId", event.target.value)
                    }
                    placeholder="aliyun"
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-400">
                    以小写字母开头的标识，唯一区分
                  </span>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-zinc-600">
                    显示名称
                  </span>
                  <input
                    value={form.displayName}
                    onChange={(event) =>
                      update("displayName", event.target.value)
                    }
                    placeholder="我的阿里云中转"
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-400">
                    用于在界面和切换器中展示
                  </span>
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-zinc-600">
                  API 地址 (Base URL)
                </span>
                <input
                  value={form.baseUrl}
                  onChange={(event) =>
                    update("baseUrl", event.target.value)
                  }
                  placeholder="https://gateway.example/v1"
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                />
                <span className="mt-1 block text-[11px] text-zinc-400">
                  如 https://gateway.example/v1
                </span>
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-zinc-600">
                    API 协议
                  </span>
                  <select
                    value={form.protocol}
                    onChange={(event) =>
                      update(
                        "protocol",
                        event.target.value as LlmProtocol,
                      )
                    }
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-700 outline-none transition focus:border-emerald-400"
                  >
                    {PROTOCOL_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[11px] text-zinc-400">
                    当前版本仅支持 OpenAI Chat Completions
                  </span>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-zinc-600">
                    模型名称
                  </span>
                  <input
                    value={form.model}
                    onChange={(event) =>
                      update("model", event.target.value)
                    }
                    placeholder="gpt-4o 或 qwen-max"
                    className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                  />
                  <span className="mt-1 block text-[11px] text-zinc-400">
                    用户手动输入要调用的模型
                  </span>
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-zinc-600">
                  API 密钥
                </span>
                <input
                  type="password"
                  value={form.apiKey}
                  onChange={(event) =>
                    update("apiKey", event.target.value)
                  }
                  placeholder="sk-..."
                  autoComplete="off"
                  className="mt-1.5 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10"
                />
                <span className="mt-1 block text-[11px] text-zinc-400">
                  仅保存在本机浏览器，不会上传到服务器存储
                </span>
              </label>

              {error && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] leading-5 text-rose-600">
                  {error}
                </p>
              )}

              {notice && (
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">
                  {notice}
                </p>
              )}

              {testResult && (
                <p
                  className={`break-words rounded-xl px-3 py-2 text-[12px] leading-5 ${
                    testResult.ok
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-600"
                  }`}
                >
                  {testResult.message}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-4">
                <div>
                  {editingId && (
                    <button
                      type="button"
                      onClick={handleDelete}
                      className="inline-flex h-9 items-center rounded-full px-3 text-xs font-medium text-rose-500 transition hover:bg-rose-50"
                    >
                      删除配置
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTest()}
                    disabled={testing}
                    className="inline-flex h-10 items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-700 transition hover:border-zinc-300 hover:text-slate-900 disabled:cursor-wait disabled:text-zinc-400"
                  >
                    {testing && (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-600" />
                    )}
                    {testing ? "测试中…" : "测试连接"}
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-10 items-center rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-700"
                  >
                    保存
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
