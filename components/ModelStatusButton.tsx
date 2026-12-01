"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ModelSettingsModal from "@/components/ModelSettingsModal";
import {
  OPEN_MODEL_SETTINGS_EVENT,
  isConfigured,
  setActiveConfig,
  useLlmConfigs,
} from "@/lib/llm-config";

export default function ModelStatusButton() {
  const { configs, activeConfig } = useLlmConfigs();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const handler = () => setSettingsOpen(true);
    window.addEventListener(OPEN_MODEL_SETTINGS_EVENT, handler);
    return () =>
      window.removeEventListener(OPEN_MODEL_SETTINGS_EVENT, handler);
  }, []);

  const configured = isConfigured(activeConfig);
  const displayName =
    activeConfig?.displayName || activeConfig?.providerId || "";
  const label = !activeConfig
    ? "未连接大模型"
    : configured
      ? `当前使用：${displayName}`
      : `${displayName}（不可用）`;

  function toggleMenu() {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }

    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    setMenuPos({
      top: rect.bottom + 8,
      right: Math.max(12, window.innerWidth - rect.right),
    });
    setMenuOpen(true);
  }

  return (
    <>
      <div className="flex items-center rounded-full border border-slate-200 bg-white">
        <button
          ref={triggerRef}
          type="button"
          onClick={toggleMenu}
          title={
            activeConfig
              ? `${activeConfig.providerId} · ${activeConfig.model}`
              : "选择模型配置"
          }
          className={`inline-flex h-9 items-center gap-2 rounded-l-full pl-3 pr-2 text-xs font-medium transition ${
            configured
              ? "text-slate-600 hover:text-slate-900"
              : "text-rose-600"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              configured ? "bg-emerald-500" : "bg-rose-500"
            }`}
          />
          <span className="hidden max-w-[180px] truncate sm:inline">
            {label}
          </span>
          <ChevronIcon />
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="打开模型配置"
          title="模型配置"
          className="flex h-9 w-8 items-center justify-center rounded-r-full border-l border-slate-200 text-slate-400 transition hover:bg-slate-50 hover:text-slate-800"
        >
          <GearIcon />
        </button>
      </div>

      {menuOpen &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[70]"
              onClick={() => setMenuOpen(false)}
            />
            <div
              className="fixed z-[71] max-h-[70vh] w-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl"
              style={{ top: menuPos.top, right: menuPos.right }}
            >
              <p className="px-2 py-1 text-[11px] font-medium text-slate-400">
                选择当前配置
              </p>

              {configs.length > 0 ? (
                configs.map((config) => {
                  const active =
                    activeConfig?.providerId === config.providerId;
                  const usable = isConfigured(config);

                  return (
                    <button
                      key={config.providerId}
                      type="button"
                      onClick={() => {
                        setActiveConfig(config.providerId);
                        setMenuOpen(false);
                      }}
                      className={`mt-1 flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left transition ${
                        active ? "bg-emerald-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                          usable ? "bg-emerald-500" : "bg-rose-400"
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-slate-800">
                            {config.displayName || config.providerId}
                          </span>
                          {active && <CheckIcon />}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-slate-400">
                          {config.model || "未填写模型"} ·{" "}
                          {config.providerId}
                        </span>
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="px-2 py-3 text-xs text-slate-400">
                  还没有配置，先添加一套吧。
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setSettingsOpen(true);
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-slate-100 px-2 py-2.5 text-left text-xs font-medium text-slate-600 transition hover:bg-slate-50"
              >
                <GearIcon />
                管理模型配置
              </button>
            </div>
          </>,
          document.body,
        )}

      {settingsOpen && (
        <ModelSettingsModal onClose={() => setSettingsOpen(false)} />
      )}
    </>
  );
}

function ChevronIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3 w-3 text-slate-400"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3 w-3 shrink-0 text-emerald-600"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.35.4.65.74.85H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1.15z" />
    </svg>
  );
}
