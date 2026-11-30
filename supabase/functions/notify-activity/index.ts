import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!url || !key || !vapidPublicKey || !vapidPrivateKey) return json(500, { error: "Missing push notification secrets" });
  let activity: { type?: string; requester?: string; requesterUid?: string; model?: string; plate?: string; issueReport?: string; date?: string; startTime?: string; returnTime?: string };
  try { activity = await request.json(); } catch { return json(400, { error: "Invalid request body" }); }
  if (!["issue", "borrow", "return"].includes(String(activity.type)) || !activity.model || !activity.plate || !activity.requester) return json(400, { error: "Invalid vehicle activity notification" });
  let webpush: typeof import("npm:web-push@3.6.7").default;
  try {
    webpush = (await import("npm:web-push@3.6.7")).default;
  } catch (error) {
    return json(500, { error: "Push library failed to load", details: error instanceof Error ? error.message : String(error) });
  }
  const title = activity.type === "return" ? "มีการคืนรถแล้ว" : activity.type === "borrow" ? "มีการยืมรถใหม่" : "พบปัญหาระหว่างใช้งานรถ";
  const name = String(activity.requester || "ผู้ใช้งาน").replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim();
  const body = activity.type === "return"
    ? `${name} คืนรถ ${activity.model} ทะเบียน ${activity.plate} เวลา ${activity.returnTime || "-"} น.`
    : activity.type === "borrow"
      ? `${name} จอง/ยืมรถ ${activity.model} ทะเบียน ${activity.plate} วันที่ ${activity.date || "-"} เวลา ${activity.startTime || "-"} น.`
      : `รุ่นรถ: ${activity.model} | ทะเบียน: ${activity.plate} | ผู้ใช้: ${name} | ปัญหา: ${activity.issueReport || "-"}`;
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const { data: subscriptions, error } = await admin.from("push_subscriptions").select("id, user_uid, endpoint, p256dh, auth").eq("enabled", true);
  if (error) return json(500, { error: error.message });
  const { data: recipients } = await admin.from("user_directory").select("uid, role");
  const recipientUids = new Set((recipients || [])
    .map((recipient) => String(recipient.uid).trim().toLowerCase())
    .filter(Boolean));
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com", vapidPublicKey, vapidPrivateKey);
  // Notify every registered user, including the person who created the activity.
  // The product requirement is that all users see borrow/return activity.
  const targets = (subscriptions || []).filter((item) => recipientUids.has(String(item.user_uid).trim().toLowerCase()));
  const results = await Promise.all(targets.map(async (item) => {
    try {
      await webpush.sendNotification({ endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } }, JSON.stringify({ title, body, url: "/history" }));
      return { ok: true, statusCode: 200, error: "" };
    } catch (sendError) {
      const statusCode = Number((sendError as { statusCode?: number }).statusCode || 0);
      if ([403, 404, 410].includes(statusCode) || (sendError instanceof Error && /\b(403|404|410)\b/.test(sendError.message))) await admin.from("push_subscriptions").delete().eq("id", item.id);
      return { ok: false, statusCode, error: sendError instanceof Error ? sendError.message : String(sendError) };
    }
  }));
  const failed = results.filter((result) => !result.ok);
  if (failed.length) return json(502, { sent: results.length - failed.length, failed: failed.length, errors: failed.map((result) => ({ statusCode: result.statusCode, message: result.error })) });
  return json(200, { sent: targets.length, recipients: recipientUids.size, subscriptions: subscriptions?.length || 0 });
});
