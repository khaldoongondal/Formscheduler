import { WHOP_API_VERSION, type WhopConfig } from "@/lib/whop/config";
import { parseWhopEvent, readWhopBody, verifyWhopSignature, WHOP_REVIEW_OUTCOMES, type WhopEvent } from "@/lib/whop/webhook";

type Receiver = {
  config: WhopConfig | null;
  enabled: boolean;
  record: (config: WhopConfig, event: WhopEvent) => Promise<string>;
  schedule: (eventId: string, type: string, membership: string) => void;
  meterInvalid: (request: Request) => Promise<Response | null>;
};

/** Both enabled and disabled receivers acknowledge only after a successful journal transaction. */
export async function receiveWhopNotice(request: Request, receiver: Receiver): Promise<Response> {
  const { config } = receiver;
  if (!config) return new Response(null, { status: 503 });
  let raw: Buffer | null;
  try {
    raw = await readWhopBody(request);
  } catch {
    raw = null;
  }
  const id = raw && verifyWhopSignature(raw, request.headers, config.webhookSecret);
  if (!id || !raw) {
    // Return 401 for every invalid signature. Only invalid traffic consumes the IP quota.
    const limited = await receiver.meterInvalid(request);
    const retryAfter = limited?.headers.get("retry-after");
    return new Response(null, { status: 401, headers: retryAfter ? { "Retry-After": retryAfter } : undefined });
  }

  let event: WhopEvent;
  try {
    event = parseWhopEvent(raw, id, config.accountId, config.planId, WHOP_API_VERSION);
  } catch {
    return new Response(null, { status: 400 });
  }
  let outcome: string;
  try {
    outcome = await receiver.record(config, event);
  } catch {
    return new Response(null, { status: 503 });
  }
  if (event.ignored === WHOP_REVIEW_OUTCOMES.wrongVersion) {
    // The event is journaled and grants nothing. The hourly alert counts it so the version pin gets checked.
    console.error("[whop] unknown api_version_date; event journaled, nothing granted", id, event.eventType);
  } else if (event.ignored === WHOP_REVIEW_OUTCOMES.refund || event.ignored === WHOP_REVIEW_OUTCOMES.dispute) {
    console.error("[whop] refund or dispute needs a person to review", id, event.eventType);
  }
  console.info("[whop]", id, event.eventType, outcome);
  if (receiver.enabled && event.membershipId && (outcome === "pending" || outcome === "duplicate")) {
    receiver.schedule(id, event.eventType, event.membershipId);
  }
  return new Response(null, { status: 204 });
}
