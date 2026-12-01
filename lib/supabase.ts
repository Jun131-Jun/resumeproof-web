import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  "";

export const supabaseConfigError = !supabaseUrl
  ? "缺少环境变量 NEXT_PUBLIC_SUPABASE_URL"
  : !supabaseKey
    ? "缺少环境变量 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"
    : null;

export const isSupabaseConfigured = supabaseConfigError === null;

let client: SupabaseClient | null = null;

/** 显式报错，避免环境变量缺失时静默返回 null */
export function getSupabaseClient(): SupabaseClient {
  if (supabaseConfigError) {
    throw new Error(`Supabase 配置错误：${supabaseConfigError}`);
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseKey);
  }
  return client;
}

/** 兼容可能存在的模块级导入；未配置时为 null */
export const supabase = isSupabaseConfigured ? getSupabaseClient() : null;
