import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (status: number, body: unknown, headers: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

const getCorsHeaders = (origin: string | null) => {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (origin && allowedOrigins.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return { headers, originAllowed: !origin || allowedOrigins.includes(origin) };
};

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  const { headers, originAllowed } = getCorsHeaders(origin);
  if (!originAllowed) return json(403, { error: "Origin not allowed" }, headers);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" }, headers);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "Missing Supabase Function secrets" }, headers);

  let input: { uid?: string };
  try {
    input = await request.json();
  } catch {
    return json(400, { error: "Invalid request body" }, headers);
  }
  const uid = input.uid?.trim().toLowerCase() ?? "";
  if (!/^[a-z0-9._-]{2,64}$/.test(uid)) return json(400, { error: "Invalid UID" }, headers);

  const genericResponse = {
    ok: true,
    message: "If the account exists, a password reset request has been submitted.",
  };
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user, error: userError } = await admin.from("user_directory")
    .select("id, uid, name")
    .eq("uid", uid)
    .maybeSingle();
  if (userError) {
    console.error("Could not check password reset account", userError);
    return json(500, { error: "Could not process password reset request" }, headers);
  }
  if (!user) return json(202, genericResponse, headers);

  const recentCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recentRequests, error: rateLimitError } = await admin.from("password_reset_requests")
    .select("id")
    .eq("user_id", user.id)
    .gte("created_at", recentCutoff)
    .limit(1);
  if (rateLimitError) {
    console.error("Could not check password reset request rate", rateLimitError);
    return json(500, { error: "Could not process password reset request" }, headers);
  }
  if (recentRequests?.length) return json(202, genericResponse, headers);

  const { error: insertError } = await admin.from("password_reset_requests")
    .insert({ user_id: user.id, uid: user.uid, user_name: user.name, status: "pending" });
  if (insertError && insertError.code !== "23505") {
    console.error("Could not create password reset request", insertError);
    return json(500, { error: "Could not process password reset request" }, headers);
  }
  return json(202, genericResponse, headers);
});
