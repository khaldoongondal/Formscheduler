import { createHmac, randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseWhopEvent, decideMembership, readWhopBody, verifyWhopSignature } from "@/lib/whop/webhook";
import { receiveWhopNotice } from "@/lib/whop/webhook-receiver";
import { WHOP_API_VERSION, type WhopConfig } from "@/lib/whop/config";

// Only generated test keys and synthetic provider handles.
const eventId = "msg_testReceipt";
// Whop's sandbox webhook form offers this exact version. Keep the provider fixture independent of the app pin.
const sandboxWebhookDate = "2026-12-09-3";
const accountId = "biz_testSeller";
const planId = "plan_testOffer";
const accountRef = "fba_0123456789abcdef01234567";
const membershipId = "mem_testBuyer";
const expected = { membershipId, planId, accountRef, accountId };
const snapshot = { id: membershipId, variant_id: planId, status: "active", metadata: { account_ref: accountRef } };
const initial = {
  id: "pay_test", status: "paid", billing_reason: "subscription_create", membership_id: membershipId,
  checkout_configuration_id: "ch_test", customer_email: "Owner@Example.test", metadata: { account_ref: accountRef },
  variant_id: planId, subtotal: { amount: "14.47", currency: "usd" }, total: { amount: "16.35", currency: "usd" }
};

function parse(type: string, data: unknown, extra = {}) {
  return parseWhopEvent(Buffer.from(JSON.stringify({
    id: eventId, api_version: "v1", api_version_date: sandboxWebhookDate, type, data, account_id: accountId, ...extra
  })), eventId, accountId, planId, WHOP_API_VERSION);
}

describe("Whop v1 signatures", () => {
  const now = 1860000000;
  const key = randomBytes(32).toString("hex");
  const raw = Buffer.from('{ "body": "signed exactly as received" }');
  const sign = (timestamp = now) => new Headers({
    "webhook-id": eventId, "webhook-timestamp": String(timestamp),
    "webhook-signature": "v1," + createHmac("sha256", key).update([eventId, timestamp, raw].join(".")).digest("base64")
  });

  it("accepts an intact body, including multiple versioned signatures", () => {
    const headers = sign();
    headers.set("webhook-signature", "v0,ignored " + headers.get("webhook-signature"));
    assert.equal(verifyWhopSignature(raw, headers, key, now * 1000), eventId);
  });
  it("rejects a different key, modified body, or missing headers", () => {
    assert.equal(verifyWhopSignature(raw, sign(), randomBytes(32).toString("hex"), now * 1000), null);
    assert.equal(verifyWhopSignature(Buffer.concat([raw, Buffer.from(" ")]), sign(), key, now * 1000), null);
    for (const name of ["webhook-timestamp", "webhook-id", "webhook-signature"]) {
      const headers = sign();
      headers.delete(name);
      assert.equal(verifyWhopSignature(raw, headers, key, now * 1000), null);
    }
  });
  it("rejects past or future timestamps outside five minutes", () => {
    for (const offset of [-301, 301]) assert.equal(verifyWhopSignature(raw, sign(now + offset), key, now * 1000), null);
    for (const offset of [-300, 300]) assert.equal(verifyWhopSignature(raw, sign(now + offset), key, now * 1000), eventId);
  });
  it("reads exact bytes and enforces the request size limit even without content-length", async () => {
    assert.deepEqual(await readWhopBody(new Request("https://unit.test", { method: "POST", body: raw.toString() })), raw);
    assert.equal(await readWhopBody(new Request("https://unit.test", { method: "POST", body: new Uint8Array(512 * 1024 + 1) })), null);
  });
});

describe("Whop receipt validation", () => {
  it("links the first successful payment by checkout and membership, checking price before tax", () => {
    const event = parse("payment.succeeded", initial);
    assert.equal(event.ignored, null);
    assert.equal(event.initialPayment, true);
    assert.equal(event.configurationId, "ch_test");
    assert.equal(event.membershipId, membershipId);
    assert.equal(event.customerEmail, "owner@example.test");
  });
  it("accepts membership changes and records failed payments before a membership exists", () => {
    assert.equal(parse("membership.updated", snapshot).membershipId, membershipId);
    assert.equal(parse("payment.failed", { ...initial, membership_id: null }).ignored, null);
  });
  it("flags unrelated plans, malformed metadata, mismatched versions, IDs and seller", () => {
    assert.equal(parse("payment.succeeded", { ...initial, variant_id: "plan_else" }).ignored, "wrong_plan");
    for (const ref of ["invalid", null, undefined, accountRef.toUpperCase()]) {
      assert.equal(parse("payment.succeeded", { ...initial, metadata: { account_ref: ref } }).ignored, "bad_reference");
    }
    assert.equal(parse("membership.updated", snapshot, { account_id: "biz_other" }).ignored, "wrong_seller");
    assert.equal(parse("membership.updated", snapshot, { api_version_date: null }).ignored, "wrong_version");
    assert.equal(parse("membership.updated", snapshot, { id: "msg_other" }).ignored, "id_mismatch");
  });
  it("does not bind an unpaid, unrelated-price, wrong-currency or uncorrelated checkout", () => {
    for (const changed of [
      { status: "open" }, { subtotal: { amount: "0.01", currency: "usd" } }, { subtotal: { amount: "14.47", currency: "cad" } }
    ]) assert.equal(parse("payment.succeeded", { ...initial, ...changed }).ignored, "payment_mismatch");
    assert.equal(parse("payment.succeeded", { ...initial, checkout_configuration_id: null }).ignored, "missing_checkout");
  });
  it("decides from the current membership even if an older success arrives last", () => {
    const scheduled = { ...snapshot, cancel_at_period_end: true };
    assert.equal(decideMembership(scheduled, expected), "activate");
    for (const status of ["canceled", "expired"]) assert.equal(decideMembership({ ...snapshot, status }, expected), "end");
    assert.equal(decideMembership({ ...snapshot, status: "past_due" }, expected), "preserve");
    assert.equal(decideMembership({ ...snapshot, status: "scheduled" }, expected), "review");
    assert.equal(decideMembership({ ...snapshot, account: { id: "biz_wrong" } }, expected), "review");
    assert.equal(decideMembership({ ...snapshot, metadata: {} }, expected), "review");
  });
});

describe("receipt acknowledgement", () => {
  const config: WhopConfig = {
    environment: "sandbox", accountId, planId, apiKey: randomBytes(8).toString("hex"),
    webhookSecret: randomBytes(32).toString("hex")
  };
  function request(valid = true, version = sandboxWebhookDate) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ id: eventId, api_version: "v1", api_version_date: version,
      account_id: accountId, type: "payment.succeeded", data: initial });
    const signature = createHmac("sha256", config.webhookSecret).update([eventId, timestamp, body].join(".")).digest("base64");
    return new Request("https://unit.test/whop", { method: "POST", body,
      headers: { "webhook-id": eventId, "webhook-timestamp": timestamp, "webhook-signature": valid ? "v1," + signature : "" } });
  }
  it("meters invalid requests and answers with an empty 401", async () => {
    let hits = 0;
    const response = await receiveWhopNotice(request(false), { config, enabled: true,
      record: async () => assert.fail(), schedule: () => assert.fail(),
      meterInvalid: async () => { hits++; return new Response(null, {status: 429}); }
    });
    assert.equal(response.status, 401);
    assert.equal(await response.text(), "");
    assert.equal(hits, 1);
  });
  it("requests a retry if durable storage fails", async () => {
    const response = await receiveWhopNotice(request(), { config, enabled: true,
      record: async () => { throw new Error("Unavailable"); }, schedule: () => assert.fail(),
      meterInvalid: async () => assert.fail()
    });
    assert.equal(response.status, 503);
  });
  it("journals a signed receipt on the previous date without applying it", async () => {
    const recorded: string[] = [];
    const response = await receiveWhopNotice(request(true, "2026-12-09-1"), { config, enabled: true,
      record: async (_config, event) => {
        assert.equal(event.ignored, "wrong_version");
        recorded.push(event.eventId);
        return event.ignored;
      },
      schedule: () => assert.fail(), meterInvalid: async () => assert.fail()
    });
    assert.equal(response.status, 204);
    assert.deepEqual(recorded, [eventId]);
  });
  it("records while disabled and schedules prompt reconciliation only when enabled", async () => {
    for (const enabled of [false, true]) {
      const calls: string[] = [];
      const response = await receiveWhopNotice(request(), { config, enabled,
        record: async () => { calls.push("record"); return "pending"; },
        schedule: () => calls.push("schedule"), meterInvalid: async () => assert.fail()
      });
      assert.equal(response.status, 204);
      assert.deepEqual(calls, enabled ? ["record", "schedule"] : ["record"]);
    }
  });
  it("logs an unknown version loudly while journaling it", async () => {
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      const response = await receiveWhopNotice(request(true, "2026-12-09-1"), { config, enabled: true,
        record: async (_config, event) => event.ignored ?? "pending",
        schedule: () => assert.fail(), meterInvalid: async () => assert.fail() });
      assert.equal(response.status, 204);
    } finally {
      console.error = original;
    }
    assert.match(String(errors[0]?.[0]), /unknown api_version_date/);
  });
});

describe("Whop refunds, disputes and unknown versions", () => {
  it("journals refund and dispute events for review and never as a grant decision", () => {
    const refund = parse("refund.created", { id: "ref_1", payment: { id: "pay_x", membership: { id: membershipId } }, metadata: { account_ref: accountRef } });
    assert.equal(refund.ignored, "refund_review");
    assert.equal(refund.membershipId, membershipId);
    assert.equal(refund.paymentId, "pay_x");
    const dispute = parse("dispute.created", { id: "dis_1", payment_id: "pay_y", membership_id: membershipId });
    assert.equal(dispute.ignored, "dispute_review");
    assert.equal(dispute.paymentId, "pay_y");
    assert.equal(parse("dispute.updated", {}).ignored, "dispute_review");
  });
  it("still rejects a refund from another seller or an unknown version first", () => {
    assert.equal(parse("refund.created", {}, { account_id: "biz_other" }).ignored, "wrong_seller");
    assert.equal(parse("refund.created", {}, { api_version_date: "2000-01-01" }).ignored, "wrong_version");
  });
});
