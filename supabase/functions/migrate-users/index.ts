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
  const { data: caller } = await admin.from("user_directory").select("role").eq("auth_user_id", authData.user.id).maybeSingle();
  if (caller?.role !== "admin") return json(403, { error: "Admin access required" });

  const { data: users, error } = await admin.from("user_directory").select("id, name, uid, role, password, must_change_password, auth_user_id").is("auth_user_id", null);
  if (error) return json(500, { error: error.message });
  const migrated: string[] = [];
  const skipped: string[] = [];
  for (const user of users ?? []) {
    if (!user.password || user.password.length < 6) { skipped.push(user.uid); continue; }
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: `u-${user.uid}@login.carbooking.invalid`, password: user.password, email_confirm: true,
      user_metadata: { uid: user.uid },
    });
    if (createError || !created.user) { skipped.push(user.uid); continue; }
    const { error: linkError } = await admin.from("user_directory").update({ auth_user_id: created.user.id }).eq("id", user.id);
    if (linkError) { await admin.auth.admin.deleteUser(created.user.id); skipped.push(user.uid); } else migrated.push(user.uid);
  }
  return json(200, { migrated, skipped });
});
