import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "Missing Supabase Function secrets" });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let input: { uid?: string };
  try { input = await request.json(); } catch { return json(400, { error: "Invalid request body" }); }
  const uid = input.uid?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9._-]{2,64}$/.test(uid)) return json(400, { error: "Invalid UID" });
  const { data: user, error: userError } = await admin.from("user_directory").select("id, name, uid").eq("uid", uid).maybeSingle();
  if (userError || !user) return json(404, { error: "ไม่พบผู้ใช้งานจาก UID นี้" });
  const { error } = await admin.from("password_reset_requests").insert({ user_id: user.id, uid: user.uid, user_name: user.name, status: "pending" });
  if (error && error.code !== "23505") return json(400, { error: error.message });
  return json(201, { ok: true });
});
