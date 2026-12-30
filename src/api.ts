import { createClient } from "@supabase/supabase-js";
const env = import.meta.env;
export const mail = env.VITE_MAIL === "true";
function connect() {
  try {
    const url = new URL(env.VITE_SUPABASE_URL);
    const key = env.VITE_SUPABASE_ANON_KEY?.trim();
    if (
      !key ||
      !(
        url.protocol === "https:" ||
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    )
      return null;
    if (
      !key.startsWith("sb_publishable_") &&
      JSON.parse(atob(key.split(".")[1])).role !== "anon"
    )
      return null;
    return createClient(url.origin, key);
  } catch {
    return null;
  }
}
export const db = connect();
export const query = new URLSearchParams(location.search);
export const link = (k: string, v: string) =>
  location.origin + location.pathname + "?" + k + "=" + encodeURIComponent(v);
export async function action(op: string, p: unknown = {}) {
  if (!db) throw Error("Supabase 未設定");
  const { data, error } = await db.rpc(
    op === "batch" ? "play_action" : "club_action",
    { op, p },
  );
  if (error?.code === "PGRST202")
    throw Error(
      "設定エラー　Supabase のデータベースに必要な関数がありません。管理者はマイグレーションを確認してください。",
    );
  if (error) throw error;
  return data;
}
