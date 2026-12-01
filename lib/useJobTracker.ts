"use client";

import { useSyncExternalStore } from "react";
import type { JobRecord, JobStatus } from "@/lib/types";

export const JOB_STATUSES: JobStatus[] = [
  "已投递",
  "笔试",
  "一面",
  "二面",
  "HR面",
  "Offer",
  "已拒/已挂",
  "无回音",
];

const STORAGE_KEY = "resumeproof:jobs";
const EMPTY_RECORDS: JobRecord[] = [];
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;
let cachedRecords: JobRecord[] = EMPTY_RECORDS;

function isJobRecord(value: unknown): value is JobRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.company === "string" &&
    typeof record.position === "string" &&
    typeof record.status === "string" &&
    typeof record.lastUpdated === "string" &&
    Array.isArray(record.history)
  );
}

function readRecords(): JobRecord[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      cachedRecords = Array.isArray(parsed)
        ? parsed.filter(isJobRecord)
        : EMPTY_RECORDS;
    } catch {
      cachedRecords = EMPTY_RECORDS;
    }
  }
  return cachedRecords;
}

function writeRecords(records: JobRecord[]) {
  const raw = JSON.stringify(records);
  cachedRecords = records;
  cachedRaw = raw;
  window.localStorage.setItem(STORAGE_KEY, raw);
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

function getSnapshot(): JobRecord[] {
  return readRecords();
}

function getServerSnapshot(): JobRecord[] {
  return EMPTY_RECORDS;
}

export function daysSince(date: string): number {
  const timestamp = new Date(date).getTime();
  if (!Number.isFinite(timestamp)) return 0;
  return Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000));
}

export function addRecord(input: {
  company: string;
  position: string;
  jdText?: string;
}): void {
  const now = new Date().toISOString();
  const record: JobRecord = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    company: input.company.trim(),
    position: input.position.trim(),
    status: "已投递",
    lastUpdated: now,
    jdText: input.jdText?.trim() || undefined,
    history: [{ status: "已投递", date: now }],
  };
  writeRecords([record, ...readRecords()]);
}

export function updateStatus(
  id: string,
  status: JobStatus,
  note?: string,
): void {
  const now = new Date().toISOString();
  writeRecords(
    readRecords().map((record) =>
      record.id === id
        ? {
            ...record,
            status,
            lastUpdated: now,
            history: [...record.history, { status, date: now, note }],
          }
        : record,
    ),
  );
}

export function deleteRecord(id: string): void {
  writeRecords(readRecords().filter((record) => record.id !== id));
}

export function useJobTracker() {
  const records = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  return { records, addRecord, updateStatus, deleteRecord };
}
