"use client";

import { useSyncExternalStore } from "react";
import type { BankQuestion, RefluxQuestion } from "@/lib/types";

const STORAGE_KEY = "resumeproof:question-bank";
const EMPTY_QUESTIONS: BankQuestion[] = [];
const listeners = new Set<() => void>();

let cachedRaw: string | null | undefined;
let cachedQuestions: BankQuestion[] = EMPTY_QUESTIONS;

function isBankQuestion(value: unknown): value is BankQuestion {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.company === "string" &&
    typeof item.position === "string" &&
    typeof item.question_text === "string" &&
    typeof item.mapped_node === "string" &&
    typeof item.mastery_status === "string" &&
    typeof item.createdAt === "string"
  );
}

function readQuestions(): BankQuestion[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      cachedQuestions = Array.isArray(parsed)
        ? parsed.filter(isBankQuestion)
        : EMPTY_QUESTIONS;
    } catch {
      cachedQuestions = EMPTY_QUESTIONS;
    }
  }
  return cachedQuestions;
}

function writeQuestions(questions: BankQuestion[]) {
  const raw = JSON.stringify(questions);
  cachedQuestions = questions;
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

function getSnapshot(): BankQuestion[] {
  return readQuestions();
}

function getServerSnapshot(): BankQuestion[] {
  return EMPTY_QUESTIONS;
}

function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function addQuestions(
  company: string,
  position: string,
  questions: RefluxQuestion[],
): void {
  const now = new Date().toISOString();
  const items: BankQuestion[] = questions.map((question) => ({
    ...question,
    id: createId(),
    company,
    position,
    createdAt: now,
  }));

  writeQuestions([...items, ...readQuestions()]);
}

export function useQuestionBank() {
  const questions = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  return { questions, addQuestions };
}
