import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "Missing Supabase Function secrets" });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "Authentication required" });
  const { data: authData } = await admin.auth.getUser(token);
  if (!authData.user) return json(401, { error: "Invalid session" });
  let input: { action?: string; userId?: number; requestId?: number; uid?: string; password?: string };
  try { input = await request.json(); } catch { return json(400, { error: "Invalid request body" }); }
  if (!input.password || input.password.length < 6) return json(400, { error: "Password must contain at least 6 characters" });
  if (input.action === "change-password") {
    const { data: user } = await admin.from("user_directory").select("id, auth_user_id").eq("uid", input.uid).eq("auth_user_id", authData.user.id).single();
    if (!user) return json(403, { error: "User profile does not match the current session" });
    const { error } = await admin.auth.admin.updateUserById(authData.user.id, { password: input.password });
    if (error) return json(400, { error: error.message });
    await admin.from("user_directory").update({ must_change_password: false }).eq("id", user.id);
    return json(200, { ok: true });
  }
  const { data: caller } = await admin.from("user_directory").select("role").eq("auth_user_id", authData.user.id).maybeSingle();
  if (caller?.role !== "admin") return json(403, { error: "Admin access required" });
  if (input.action === "update-password") {
    const { data: user } = await admin.from("user_directory").select("auth_user_id").eq("id", input.userId).single();
    if (!user?.auth_user_id) return json(404, { error: "Auth account not found" });
    const { error } = await admin.auth.admin.updateUserById(user.auth_user_id, { password: input.password });
    if (error) return json(400, { error: error.message });
    await admin.from("user_directory").update({ must_change_password: true }).eq("id", input.userId);
    return json(200, { ok: true });
  }
  if (input.action === "approve-reset") {
    const { data: reset } = await admin.from("password_reset_requests").select("user_id, status").eq("id", input.requestId).single();
    if (!reset || reset.status !== "pending") return json(400, { error: "คำขอนี้ไม่อยู่ในสถานะรออนุมัติ" });
    const { data: user } = await admin.from("user_directory").select("auth_user_id").eq("id", reset.user_id).single();
    if (!user?.auth_user_id) return json(404, { error: "Auth account not found" });
    const { error } = await admin.auth.admin.updateUserById(user.auth_user_id, { password: input.password });
    if (error) return json(400, { error: error.message });
    await admin.from("user_directory").update({ must_change_password: true }).eq("id", reset.user_id);
    await admin.from("password_reset_requests").update({ status: "approved", temporary_password: input.password, approved_at: new Date().toISOString() }).eq("id", input.requestId);
    return json(200, { ok: true });
  }
  return json(400, { error: "Unknown action" });
});
