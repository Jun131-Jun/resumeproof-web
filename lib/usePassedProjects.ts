"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "resumeproof:passed-projects";
const EMPTY_PASSED: string[] = [];
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;
let cachedPassed: string[] = EMPTY_PASSED;

function normalizeProjectKey(name: string): string {
  return name.trim().toLowerCase();
}

function readPassed(): string[] {
  if (typeof window === "undefined") return EMPTY_PASSED;

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      cachedPassed = Array.isArray(parsed)
        ? parsed.filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0,
          )
        : EMPTY_PASSED;
    } catch {
      cachedPassed = EMPTY_PASSED;
    }
  }
  return cachedPassed;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function getServerSnapshot(): string[] {
  return EMPTY_PASSED;
}

export function markProjectPassed(name: string): void {
  if (typeof window === "undefined") return;

  const key = normalizeProjectKey(name);
  if (!key) return;

  const current = readPassed();
  if (current.includes(key)) return;

  const next = [...current, key];
  const raw = JSON.stringify(next);
  window.localStorage.setItem(STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedPassed = next;
  listeners.forEach((listener) => listener());
}

export function usePassedProjects() {
  const passed = useSyncExternalStore(
    subscribe,
    readPassed,
    getServerSnapshot,
  );

  return {
    passed,
    isPassed: (name: string) =>
      passed.includes(normalizeProjectKey(name)),
    markPassed: markProjectPassed,
  };
}
