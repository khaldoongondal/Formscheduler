import { createHmac, timingSafeEqual } from "node:crypto";
import { isAccountRef } from "@/lib/billing/account-ref";
import { PLANS } from "@/lib/billing/plans";

const bodyLimit = 512 * 1024;
const eventIdPattern = /^msg_[A-Za-z0-9_-]{1,120}$/;
const membershipIdPattern = /^mem_[A-Za-z0-9_-]{1,120}$/;
const paymentIdPattern = /^pay_[A-Za-z0-9_-]{1,120}$/;
const configurationIdPattern = /^ch_[A-Za-z0-9_-]{1,120}$/;

export async function readWhopBody(request: Request): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length") ?? 0) > bodyLimit || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += value.byteLength;
      if (size > bodyLimit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

/** Whop v1 signs the untouched body and uses the full UTF-8 signing key. */
export function verifyWhopSignature(body: Buffer, headers: Headers, secret: string, now = Date.now()): string | null {
  const id = headers.get("webhook-id") ?? "";
  const timestamp = headers.get("webhook-timestamp") ?? "";
  if (!secret || !eventIdPattern.test(id) || !/^\d{1,12}$/.test(timestamp)) return null;
  if (Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(id + "." + timestamp + ".").update(body).digest("base64"));
  const signatures = headers.get("webhook-signature") ?? "";
  for (const candidate of signatures.split(/\s+/)) {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(candidate)) continue;
    // Comparing the canonical textual form also rejects noncanonical base64 padding bits.
    if (timingSafeEqual(Buffer.from(candidate.slice(3)), expected)) return id;
  }
  return null;
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function providerId(value: unknown, pattern: RegExp): string | null {
  return typeof value === "string" && pattern.test(value) ? value : null;
}

/**
 * Whop v1 refund and dispute event types. ASSUMED from Whop's naming (no reference in
 * this repo): verify refund.* and dispute.* against Whop's webhook docs before go-live.
 * Any type starting with these prefixes is routed to a person, never to a grant change.
 */
export const WHOP_REFUND_TYPE_PREFIX = "refund.";
export const WHOP_DISPUTE_TYPE_PREFIX = "dispute.";

/** Journal outcomes that mean a person must look (read by the hourly alert). */
export const WHOP_REVIEW_OUTCOMES = {
  refund: "refund_review",
  dispute: "dispute_review",
  wrongVersion: "wrong_version"
} as const;

/** The payload shape of refunds and disputes is not pinned, so look in the likely places for the ids. */
function relatedId(data: Record<string, unknown>, field: "membership" | "payment", pattern: RegExp): string | null {
  const payment = object(data.payment);
  const candidates = [data[`${field}_id`], object(data[field]).id, payment[`${field}_id`], object(payment[field]).id];
  for (const candidate of candidates) {
    const id = providerId(candidate, pattern);
    if (id) return id;
  }
  return null;
}

export type WhopEvent = {
  eventId: string;
  eventType: string;
  accountRef: string | null;
  membershipId: string | null;
  paymentId: string | null;
  configurationId: string | null;
  customerEmail: string | null;
  initialPayment: boolean;
  ignored: string | null;
};

/** Extract only the fields needed to establish identity or reconcile. Never persist the payload. */
export function parseWhopEvent(
  raw: Buffer, deliveryId: string, accountId: string, planId: string, version: string
): WhopEvent {
  const envelope = object(JSON.parse(raw.toString("utf8")));
  const data = object(envelope.data);
  const type = typeof envelope.type === "string" && /^[a-z][a-z._]{0,63}$/.test(envelope.type) ? envelope.type : "unknown";
  const membership = type === "membership.updated";
  const payment = type === "payment.succeeded" || type === "payment.failed";
  const ref = object(data.metadata).account_ref;
  const event: WhopEvent = {
    eventId: deliveryId, eventType: type, accountRef: isAccountRef(ref) ? ref : null,
    membershipId: providerId(membership ? data.id : data.membership_id, membershipIdPattern),
    paymentId: payment ? providerId(data.id, paymentIdPattern) : null,
    configurationId: payment ? providerId(data.checkout_configuration_id, configurationIdPattern) : null,
    customerEmail: payment && typeof data.customer_email === "string" && data.customer_email.length <= 320
      ? data.customer_email.trim().toLowerCase() : null,
    initialPayment: payment && data.billing_reason === "subscription_create",
    ignored: null
  };
  const reversal = type.startsWith(WHOP_REFUND_TYPE_PREFIX) ? WHOP_REVIEW_OUTCOMES.refund
    : type.startsWith(WHOP_DISPUTE_TYPE_PREFIX) ? WHOP_REVIEW_OUTCOMES.dispute : null;
  if (reversal) {
    event.membershipId = relatedId(data, "membership", membershipIdPattern);
    event.paymentId = relatedId(data, "payment", paymentIdPattern);
  }
  if (envelope.id !== deliveryId) event.ignored = "id_mismatch";
  else if (envelope.api_version !== "v1" || envelope.api_version_date !== version) event.ignored = WHOP_REVIEW_OUTCOMES.wrongVersion;
  else if (envelope.account_id !== accountId) event.ignored = "wrong_seller";
  // Money going back to a buyer is never decided from an unverified payload: journal it and alert.
  else if (reversal) event.ignored = reversal;
  else if (!membership && !payment) event.ignored = "unknown_type";
  else if (data.variant_id !== planId) event.ignored = "wrong_plan";
  else if (!event.accountRef) event.ignored = "bad_reference";
  else if (payment && !event.paymentId) event.ignored = "bad_payment";
  else if (!event.membershipId && type !== "payment.failed") event.ignored = "bad_membership";
  else if (type === "payment.succeeded" && event.initialPayment && !event.configurationId) event.ignored = "missing_checkout";
  else if (type === "payment.succeeded" && event.initialPayment) {
    const subtotal = object(data.subtotal);
    const expected = (PLANS.scaling.monthlyPriceCents / 100).toFixed(2);
    if (data.status !== "paid" || subtotal.currency !== "usd" || subtotal.amount !== expected) {
      event.ignored = "payment_mismatch";
    }
  }
  return event;
}

export type MembershipDecision = "activate" | "end" | "preserve" | "review";
export function decideMembership(
  snapshot: {id: string; variant_id: string | null; status: string; metadata?: unknown; account?: {id: string} | null},
  expected: {membershipId: string; planId: string; accountRef: string; accountId: string}
): MembershipDecision {
  if (snapshot.id !== expected.membershipId || snapshot.variant_id !== expected.planId ||
      (snapshot.account && snapshot.account.id !== expected.accountId) ||
      object(snapshot.metadata).account_ref !== expected.accountRef) return "review";
  // Cancellation scheduled at period end leaves an active membership active.
  switch (snapshot.status) {
    case "active": return "activate";
    case "expired":
    case "canceled": return "end";
    case "past_due": return "preserve";
    default: return "review"; // Scaling has no trial and never grants from an unknown billing state.
  }
}
