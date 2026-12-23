import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type ActivityType = "issue" | "borrow" | "return";
type ActivityRequest = { type?: ActivityType; borrowRecordId?: number };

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
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!url || !anonKey || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return json(500, { error: "Missing push notification secrets" }, headers);
  }

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json(401, { error: "Authentication required" }, headers);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) return json(401, { error: "Invalid session" }, headers);

  let activity: ActivityRequest;
  try {
    activity = await request.json();
  } catch {
    return json(400, { error: "Invalid request body" }, headers);
  }
  const activityType = activity.type;
  const borrowRecordId = activity.borrowRecordId;
  if ((activityType !== "issue" && activityType !== "borrow" && activityType !== "return")
    || typeof borrowRecordId !== "number"
    || !Number.isSafeInteger(borrowRecordId)
    || borrowRecordId < 1) {
    return json(400, { error: "Invalid vehicle activity notification" }, headers);
  }

  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin.from("user_directory")
    .select("uid, name, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (profileError) return json(500, { error: "Could not verify user profile" }, headers);
  if (!profile) return json(403, { error: "No linked user profile" }, headers);

  const { data: record, error: recordError } = await admin.from("borrow_records")
    .select("id, requester, requester_uid, model, plate, date, start_time, status, returned_by, return_date")
    .eq("id", borrowRecordId)
    .maybeSingle();
  if (recordError) return json(500, { error: "Could not load vehicle activity" }, headers);
  if (!record) return json(404, { error: "Vehicle activity not found" }, headers);

  const isOwner = String(record.requester_uid || "").trim().toLowerCase() === String(profile.uid).trim().toLowerCase();
  const isAdmin = String(profile.role).toLowerCase() === "admin";
  if (!isOwner && !isAdmin) return json(403, { error: "Not allowed to notify for this record" }, headers);
  if (activityType === "borrow" && !["reserved", "in-use"].includes(record.status)) {
    return json(409, { error: "Borrow record is no longer active" }, headers);
  }
  if (activityType !== "borrow" && record.status !== "returned") {
    return json(409, { error: "Borrow record has not been returned" }, headers);
  }

  const { error: notificationLogError } = await admin.from("borrow_activity_notifications").insert({
    borrow_record_id: record.id,
    activity_type: activityType,
  });
  if (notificationLogError?.code === "23505") return json(200, { sent: 0, duplicate: true }, headers);
  if (notificationLogError) return json(500, { error: "Could not register activity notification" }, headers);
  const releaseNotificationLog = async () => {
    const { error } = await admin.from("borrow_activity_notifications").delete()
      .eq("borrow_record_id", record.id)
      .eq("activity_type", activityType);
    if (error) console.error("Could not release notification retry lock", error);
    return error;
  };

  let webpush: typeof import("npm:web-push@3.6.7").default;
  try {
    webpush = (await import("npm:web-push@3.6.7")).default;
  } catch (error) {
    const notificationLogCleanupError = await releaseNotificationLog();
    if (notificationLogCleanupError) {
      return json(500, { error: "Push library failed to load and retry could not be enabled" }, headers);
    }
    return json(500, { error: "Push library failed to load", details: error instanceof Error ? error.message : String(error) }, headers);
  }

  let title = "มีการยืมรถใหม่";
  let body = `${String(record.requester || "ผู้ใช้งาน").replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim()} ขอใช้รถ ${record.model} ทะเบียน ${record.plate} วันที่ ${record.date} เวลา ${record.start_time || "-"} น.`;
  if (activityType === "return") {
    title = "มีการคืนรถแล้ว";
    body = `${record.returned_by || "ผู้ใช้งาน"} คืนรถ ${record.model} ทะเบียน ${record.plate} วันที่ ${record.return_date || "-"} เรียบร้อยแล้ว`;
  } else if (activityType === "issue") {
    const { data: reports, error: reportsError } = await admin.from("vehicle_issue_reports")
      .select("issue_description")
      .eq("borrow_record_id", record.id)
      .order("reported_at", { ascending: true });
    if (reportsError) {
      const cleanupError = await releaseNotificationLog();
      return json(500, { error: cleanupError ? "Could not load issue report or release retry lock" : "Could not load issue report" }, headers);
    }
    if (!reports?.length) {
      const cleanupError = await releaseNotificationLog();
      return json(cleanupError ? 500 : 404, { error: cleanupError ? "Issue report not found or retry lock could not be released" : "Issue report not found" }, headers);
    }
    title = "พบปัญหาระหว่างใช้งานรถ";
    body = `รุ่นรถ: ${record.model} | ทะเบียน: ${record.plate} | ผู้แจ้ง: ${profile.name} | ปัญหา: ${reports.map((item) => item.issue_description).join("\n")}`;
  }

  const { data: subscriptions, error: subscriptionsError } = await admin.from("push_subscriptions")
    .select("id, user_uid, endpoint, p256dh, auth")
    .eq("enabled", true);
  if (subscriptionsError) {
    const cleanupError = await releaseNotificationLog();
    return json(500, { error: cleanupError ? "Could not load subscriptions or release retry lock" : "Could not load push subscriptions" }, headers);
  }
  const { data: recipients, error: recipientsError } = await admin.from("user_directory").select("uid");
  if (recipientsError) {
    const cleanupError = await releaseNotificationLog();
    return json(500, { error: cleanupError ? "Could not load recipients or release retry lock" : "Could not load notification recipients" }, headers);
  }

  const recipientUids = new Set((recipients || [])
    .map((recipient) => String(recipient.uid).trim().toLowerCase())
    .filter(Boolean));
  try {
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com", vapidPublicKey, vapidPrivateKey);
  } catch (error) {
    const cleanupError = await releaseNotificationLog();
    return json(500, {
      error: cleanupError ? "Push configuration is invalid and retry could not be enabled" : "Push configuration is invalid",
      details: error instanceof Error ? error.message : String(error),
    }, headers);
  }
  const targets = (subscriptions || []).filter((item) => recipientUids.has(String(item.user_uid).trim().toLowerCase()));
  const results = await Promise.all(targets.map(async (item) => {
    try {
      await webpush.sendNotification(
        { endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } },
        JSON.stringify({ title, body, url: "/history" }),
      );
      return { ok: true, statusCode: 200, error: "" };
    } catch (sendError) {
      const statusCode = Number((sendError as { statusCode?: number }).statusCode || 0);
      if ([403, 404, 410].includes(statusCode) || (sendError instanceof Error && /\b(403|404|410)\b/.test(sendError.message))) {
        const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", item.id);
        if (deleteError) {
          return { ok: false, statusCode, error: `${sendError instanceof Error ? sendError.message : String(sendError)}; could not remove expired subscription: ${deleteError.message}` };
        }
      }
      return { ok: false, statusCode, error: sendError instanceof Error ? sendError.message : String(sendError) };
    }
  }));
  const failed = results.filter((result) => !result.ok);
  if (failed.length) {
    const notificationLogCleanupError = await releaseNotificationLog();
    if (notificationLogCleanupError) {
      return json(500, { error: "Notification delivery failed and retry could not be enabled" }, headers);
    }
    return json(502, {
      sent: results.length - failed.length,
      failed: failed.length,
      errors: failed.map((result) => ({ statusCode: result.statusCode, message: result.error })),
    }, headers);
  }
  return json(200, { sent: targets.length, recipients: recipientUids.size, subscriptions: subscriptions?.length || 0 }, headers);
});
