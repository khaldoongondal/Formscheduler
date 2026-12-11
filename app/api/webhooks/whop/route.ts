import { after } from "next/server";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { getWhopConfig, getWhopReceiverConfig, planUpgradeHref, WHOP_UPGRADE_PATH } from "@/lib/whop/config";
import { receiveWhopNotice } from "@/lib/whop/webhook-receiver";
import { drainWhopEvents, recordWhopEvent } from "@/lib/whop/webhook-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function HEAD(): Promise<Response> {
  const enabled = getWhopConfig() !== null;
  const ownerCheckout = planUpgradeHref(enabled, "owner", null);
  return new Response(null, { headers: {
    "Cache-Control": "no-store",
    "X-FormBook-Whop-Mode": enabled ? "enabled" : "disabled",
    "X-FormBook-Upgrade-Mode": ownerCheckout === WHOP_UPGRADE_PATH ? "embedded" : "legacy"
  } });
}

export async function POST(request: Request): Promise<Response> {
  // Removing the enable flag stops grant changes while signed notices continue to be journaled.
  return receiveWhopNotice(request, {
    config: getWhopReceiverConfig(),
    enabled: getWhopConfig() !== null,
    record: recordWhopEvent,
    meterInvalid: request => enforceRateLimit(request, "whop-invalid"),
    schedule: (id, type, memberId) => after(async () => {
      try {
        await drainWhopEvents(memberId, 22000);
      } catch {
        // The journal and expiring lease preserve work for the recovery cron.
        console.info("[whop]", id, type, "retry");
      }
    })
  });
}
