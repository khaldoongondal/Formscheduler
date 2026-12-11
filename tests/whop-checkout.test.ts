import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildUpgradeUrl } from "@/lib/billing/account-ref";
import { checkoutReturnState, checkoutReturnUrl } from "@/lib/whop/checkout";
import { createWhopCheckout, getWhopMembership, verifyCheckoutConfiguration } from "@/lib/whop/client";
import { getWhopConfig, getWhopReceiverConfig, planUpgradeHref, WHOP_UPGRADE_PATH, type WhopConfig } from "@/lib/whop/config";

const env = {
  FORMBOOK_WHOP_ENABLED: "true", WHOP_API_KEY: "fixture", WHOP_WEBHOOK_SECRET: "fixture",
  WHOP_ACCOUNT_ID: "biz_Example", WHOP_SCALING_PLAN_ID: "plan_Example", WHOP_ENVIRONMENT: "sandbox", VERCEL_ENV: "preview"
};
const config = getWhopConfig(env) as WhopConfig;
const accountRef = "fba_" + "a".repeat(24);
const returnUrl = "https://app.example.test/admin/plan/upgrade/return";
const variant = { id: env.WHOP_SCALING_PLAN_ID, currency: "usd", billing_type: "renewal", billing_period: 30,
  initial_price: 0, renewal_price: 14.47, trial_period_days: null, release_method: "buy_now" };
const response = { id: "ch_Example", account_id: env.WHOP_ACCOUNT_ID, mode: "payment",
  redirect_url: returnUrl, metadata: { account_ref: accountRef }, variant };

describe("Whop checkout", () => {
  it("requests checkout and current membership using the sandbox webhook date", async (t) => {
    const urls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      urls.push(url);
      assert.equal(new Headers(init.headers).get("Api-Version-Date"), "2026-12-09-3");
      return Response.json(init.method === "POST" ? response : {
        id: "mem_Example", variant_id: config.planId, status: "active", cancel_at_period_end: false
      });
    });
    assert.equal(await createWhopCheckout(config, accountRef, returnUrl, "fixture"), response.id);
    assert.equal((await getWhopMembership(config, "mem_Example")).status, "active");
    assert.deepEqual(urls, [
      "https://sandbox-api.whop.com/api/v1/checkout_configurations",
      "https://sandbox-api.whop.com/api/v1/memberships/mem_Example"
    ]);
  });

  it("preserves the legacy external ref URL when incomplete or switched off", () => {
    const ref = "fba_" + "1".repeat(24);
    const legacy = buildUpgradeUrl("https://billing.example/start?source=plan", ref);
    for (const [key] of Object.entries(env).filter(([key]) => key !== "VERCEL_ENV")) {
      assert.equal(getWhopConfig({ ...env, [key]: "" }), null);
    }
    assert.equal(getWhopConfig({ ...env, FORMBOOK_WHOP_ENABLED: "false" }), null);
    assert.equal(planUpgradeHref(false, "owner", legacy), "https://billing.example/start?source=plan&ref=" + ref);
    assert.equal(planUpgradeHref(false, "member", legacy), legacy);
    assert.equal(planUpgradeHref(true, "admin", legacy), null);
    assert.equal(planUpgradeHref(true, "owner", legacy), WHOP_UPGRADE_PATH);
  });

  it("keeps verification available when disabled and refuses environment mixups", () => {
    assert.equal(getWhopReceiverConfig({ ...env, FORMBOOK_WHOP_ENABLED: "" })?.planId, env.WHOP_SCALING_PLAN_ID);
    assert.equal(getWhopReceiverConfig({ ...env, VERCEL_ENV: "production" }), null);
    assert.equal(getWhopConfig({ ...env, WHOP_ENVIRONMENT: "production" }), null);
  });

  it("binds only the correct seller, monthly base offer and variant", () => {
    assert.equal(verifyCheckoutConfiguration(response, config, accountRef, returnUrl), response.id);
    for (const change of [{ initial_price: 14.47 }, { renewal_price: 15 }, { billing_period: 365 }, { currency: "cad" },
      { trial_period_days: 7 }, { id: "plan_Other" }, { billing_type: "one_time" }]) {
      assert.throws(() => verifyCheckoutConfiguration({ ...response, variant: { ...variant, ...change } }, config, accountRef, returnUrl));
    }
    assert.throws(() => verifyCheckoutConfiguration({ ...response, account_id: "biz_Other" }, config, accountRef, returnUrl));
  });

  it("checks the returned destination and any visible account binding before opening the payment form", () => {
    for (const metadata of [null, undefined, { account_ref: accountRef }]) {
      assert.equal(verifyCheckoutConfiguration({ ...response, metadata }, config, accountRef, returnUrl), response.id);
    }
    for (const change of [{ metadata: {} }, { metadata: { account_ref: "other" } },
      { redirect_url: null }, { redirect_url: "https://other.example.test/return" }]) {
      assert.throws(() => verifyCheckoutConfiguration({ ...response, ...change }, config, accountRef, returnUrl));
    }
  });

  it("uses the configured HTTPS app origin for a clean return URL", () => {
    assert.equal(checkoutReturnUrl("https://app.example.test/anything?next=wrong"), "https://app.example.test/admin/plan/upgrade/return");
    for (const url of ["", "http://app.example.test", "https://user:pass@app.example.test"]) assert.throws(() => checkoutReturnUrl(url));
  });

  it("shows payment received only for a verified paid binding and reads the effective plan separately", () => {
    const paid = { payment_status: "paid", open: true } as const;
    assert.equal(checkoutReturnState("free", null), "pending");
    assert.equal(checkoutReturnState("free", { payment_status: "failed", open: true }), "failed");
    assert.equal(checkoutReturnState("free", paid), "received");
    assert.equal(checkoutReturnState("scaling", null), "scaling");
    assert.equal(checkoutReturnState("scaling", paid), "active");
    assert.equal(checkoutReturnState("suspended", paid), "suspended");
  });

  it("shows a confirmed ended membership and preserves current access from another grant or suspension", () => {
    const closedPaid = { payment_status: "paid", open: false } as const;
    assert.equal(checkoutReturnState("free", closedPaid, true), "ended");
    assert.equal(checkoutReturnState("scaling", closedPaid, true), "endedWithScaling");
    assert.equal(checkoutReturnState("suspended", closedPaid, true), "suspended");
  });

  it("separates an unconfirmed closed payment, a failed payment and an abandoned checkout from membership end", () => {
    const closedPaid = { payment_status: "paid", open: false } as const;
    assert.equal(checkoutReturnState("free", closedPaid), "closedPaid");
    assert.equal(checkoutReturnState("scaling", closedPaid), "active");
    assert.equal(checkoutReturnState("free", { payment_status: "failed", open: false }), "failed");
    assert.equal(checkoutReturnState("free", { payment_status: null, open: false }), "closed");
    assert.equal(checkoutReturnState("scaling", { payment_status: null, open: false }), "scaling");
  });
});
