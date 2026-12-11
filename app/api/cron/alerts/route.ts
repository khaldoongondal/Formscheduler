import type { SupabaseClient } from "@supabase/supabase-js";
import { isCronAuthorized } from "@/lib/api/cron-auth";
import {
  ALERT_WINDOW_MINUTES,
  WHOP_PENDING_GRACE_MINUTES,
  WHOP_QUIET_OUTCOMES,
  buildAlertText,
  totalAlerts,
  type AlertCounts
} from "@/lib/monitoring/alerts";
import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SLACK_TIMEOUT_MS = 8000;

async function count(query: PromiseLike<{ count: number | null; error: { message: string } | null }>, label: string) {
  const { count: total, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return total ?? 0;
}

async function collectCounts(sinceIso: string, pendingBeforeIso: string): Promise<AlertCounts> {
  const supabase = createServiceClient();
  // whop_webhook_events is not in the generated Database type.
  const whop = (supabase as unknown as SupabaseClient).from("whop_webhook_events");
  const head = { count: "exact", head: true } as const;
  const [crmDeliveriesFailed, leadSessionsErrored, bookingErrorEvents, bookingAttemptsErrored, whopAttention, whopStuckPending] =
    await Promise.all([
      count(supabase.from("crm_event_deliveries").select("id", head).eq("status", "failed").gte("updated_at", sinceIso), "crm"),
      count(supabase.from("lead_sessions").select("id", head).eq("status", "error").gte("errored_at", sinceIso), "lead_sessions"),
      count(supabase.from("analytics_events").select("id", head).eq("event_type", "booking_error").gte("occurred_at", sinceIso), "analytics"),
      count(supabase.from("booking_attempts").select("id", head).eq("status", "error").gte("updated_at", sinceIso), "booking_attempts"),
      count(whop.select("event_id", head).gte("created_at", sinceIso).not("outcome", "in", `(${WHOP_QUIET_OUTCOMES.join(",")})`), "whop"),
      count(whop.select("event_id", head).eq("outcome", "pending").lt("created_at", pendingBeforeIso), "whop_pending")
    ]);
  return { crmDeliveriesFailed, leadSessionsErrored, bookingErrorEvents, bookingAttemptsErrored, whopAttention, whopStuckPending };
}

async function postToSlack(url: string, text: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(SLACK_TIMEOUT_MS)
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Hourly: counts the last hour's failures and posts one Slack summary when there are any. */
export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET, process.env.NODE_ENV === "production")) {
    return new Response(null, { status: 401 });
  }
  const now = Date.now();
  let counts: AlertCounts;
  try {
    counts = await collectCounts(
      new Date(now - ALERT_WINDOW_MINUTES * 60_000).toISOString(),
      new Date(now - WHOP_PENDING_GRACE_MINUTES * 60_000).toISOString()
    );
  } catch (error) {
    console.error("[alerts] count failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return new Response(null, { status: 503 });
  }

  const text = buildAlertText(counts);
  const webhook = process.env.FORMBOOK_ALERT_SLACK_WEBHOOK_URL;
  let slack: "sent" | "failed" | "not_configured" | "nothing_to_report" = "nothing_to_report";
  if (text) {
    if (!webhook) slack = "not_configured";
    else slack = (await postToSlack(webhook, text)) ? "sent" : "failed";
  }
  if (slack === "failed") console.error("[alerts] Slack post failed");
  return Response.json({ total: totalAlerts(counts), counts, slack }, { headers: { "Cache-Control": "no-store" } });
}
