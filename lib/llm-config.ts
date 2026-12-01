"use client";

import { useSyncExternalStore } from "react";
import type { LlmConfig, LlmProtocol } from "@/lib/types";

export const LLM_CONFIGS_KEY = "resumeproof:llm-configs";
export const LLM_ACTIVE_KEY = "resumeproof:llm-active-provider";
export const LEGACY_LLM_CONFIG_KEY = "resumeproof:llm-config";
export const OPEN_MODEL_SETTINGS_EVENT = "resumeproof:open-model-settings";

export const PROTOCOL_OPTIONS: { value: LlmProtocol; label: string }[] = [
  { value: "openai", label: "OpenAI Chat Completions" },
  { value: "anthropic", label: "Anthropic Messages（暂未接入）" },
];

export const BLANK_LLM_CONFIG: LlmConfig = {
  providerId: "",
  displayName: "",
  baseUrl: "",
  protocol: "openai",
  apiKey: "",
  model: "",
};

export type LlmConfigState = {
  configs: LlmConfig[];
  activeProviderId: string | null;
  activeConfig: LlmConfig | null;
};

const EMPTY_STATE: LlmConfigState = {
  configs: [],
  activeProviderId: null,
  activeConfig: null,
};

const listeners = new Set<() => void>();
let cachedSignature = "";
let cachedState: LlmConfigState = EMPTY_STATE;

function normalizeProtocol(value: unknown): LlmProtocol {
  return value === "anthropic" ? "anthropic" : "openai";
}

function normalizeConfig(value: unknown): LlmConfig | null {
  if (typeof value !== "object" || value === null) return null;

  const raw = value as Record<string, unknown>;
  const providerId =
    typeof raw.providerId === "string" ? raw.providerId.trim() : "";
  if (!providerId) return null;

  return {
    providerId,
    displayName:
      typeof raw.displayName === "string" && raw.displayName.trim()
        ? raw.displayName.trim()
        : providerId,
    baseUrl: typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "",
    protocol: normalizeProtocol(raw.protocol),
    apiKey: typeof raw.apiKey === "string" ? raw.apiKey : "",
    model: typeof raw.model === "string" ? raw.model.trim() : "",
  };
}

function migrateLegacyConfig(): LlmConfig[] {
  if (typeof window === "undefined") return [];

  const raw = window.localStorage.getItem(LEGACY_LLM_CONFIG_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey : "";
    const baseUrl =
      typeof parsed.baseUrl === "string" ? parsed.baseUrl.trim() : "";
    const model =
      typeof parsed.model === "string" ? parsed.model.trim() : "";

    if (!apiKey && !baseUrl && !model) return [];

    return [
      {
        providerId: "default",
        displayName: "默认配置",
        baseUrl,
        protocol: "openai",
        apiKey,
        model,
      },
    ];
  } catch {
    return [];
  }
}

function ensureMigrated(): void {
  if (typeof window === "undefined") return;
  if (window.localStorage.getItem(LLM_CONFIGS_KEY) !== null) return;

  const migrated = migrateLegacyConfig();
  if (migrated.length > 0) {
    window.localStorage.setItem(LLM_CONFIGS_KEY, JSON.stringify(migrated));
    window.localStorage.setItem(LLM_ACTIVE_KEY, migrated[0].providerId);
  }
  window.localStorage.removeItem(LEGACY_LLM_CONFIG_KEY);
}

function readState(): LlmConfigState {
  if (typeof window === "undefined") return EMPTY_STATE;

  ensureMigrated();

  const rawConfigs = window.localStorage.getItem(LLM_CONFIGS_KEY) ?? "";
  const rawActive = window.localStorage.getItem(LLM_ACTIVE_KEY) ?? "";
  const signature = `${rawConfigs}||${rawActive}`;

  if (signature !== cachedSignature) {
    cachedSignature = signature;

    let configs: LlmConfig[] = [];
    try {
      const parsed: unknown = rawConfigs ? JSON.parse(rawConfigs) : [];
      configs = Array.isArray(parsed)
        ? parsed
            .map(normalizeConfig)
            .filter((config): config is LlmConfig => config !== null)
        : [];
    } catch {
      configs = [];
    }

    const activeProviderId =
      rawActive && configs.some((config) => config.providerId === rawActive)
        ? rawActive
        : configs[0]?.providerId ?? null;

    cachedState = {
      configs,
      activeProviderId,
      activeConfig:
        configs.find((config) => config.providerId === activeProviderId) ??
        null,
    };
  }

  return cachedState;
}

function commit(configs: LlmConfig[], activeProviderId: string | null) {
  if (typeof window === "undefined") return;

  window.localStorage.setItem(LLM_CONFIGS_KEY, JSON.stringify(configs));
  if (activeProviderId) {
    window.localStorage.setItem(LLM_ACTIVE_KEY, activeProviderId);
  } else {
    window.localStorage.removeItem(LLM_ACTIVE_KEY);
  }

  cachedSignature = "";
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function getServerSnapshot(): LlmConfigState {
  return EMPTY_STATE;
}

export function useLlmConfigs(): LlmConfigState {
  return useSyncExternalStore(subscribe, readState, getServerSnapshot);
}

export function getLlmConfigState(): LlmConfigState {
  return readState();
}

export function saveConfig(
  originalProviderId: string | null,
  config: LlmConfig,
): void {
  const state = readState();
  const existingIndex = originalProviderId
    ? state.configs.findIndex(
        (item) => item.providerId === originalProviderId,
      )
    : -1;

  const next = [...state.configs];
  if (existingIndex >= 0) {
    next[existingIndex] = config;
  } else {
    next.push(config);
  }

  let activeProviderId = state.activeProviderId;
  if (!activeProviderId) {
    activeProviderId = config.providerId;
  } else if (
    originalProviderId &&
    activeProviderId === originalProviderId
  ) {
    activeProviderId = config.providerId;
  }
  // 新增配置后直接切换为当前使用
  if (!originalProviderId) {
    activeProviderId = config.providerId;
  }

  commit(next, activeProviderId);
}

export function deleteConfig(providerId: string): void {
  const state = readState();
  const next = state.configs.filter(
    (config) => config.providerId !== providerId,
  );
  const activeProviderId =
    state.activeProviderId === providerId
      ? next[0]?.providerId ?? null
      : state.activeProviderId;

  commit(next, activeProviderId);
}

export function setActiveConfig(providerId: string): void {
  const state = readState();
  if (!state.configs.some((config) => config.providerId === providerId)) {
    return;
  }
  commit(state.configs, providerId);
}

export function isConfigured(config: LlmConfig | null): boolean {
  return Boolean(
    config &&
      config.apiKey.trim() &&
      config.baseUrl.trim() &&
      config.model.trim() &&
      config.protocol === "openai",
  );
}

export function ensureLlmConfig(): LlmConfig | null {
  const config = readState().activeConfig;
  if (!isConfigured(config)) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(OPEN_MODEL_SETTINGS_EVENT));
    }
    return null;
  }
  return config;
}
