import { z } from "zod";
import { PLANS } from "@/lib/billing/plans";
import { WHOP_API_VERSION, type WhopConfig } from "@/lib/whop/config";

const membership = z.object({
  id: z.string(),
  account: z.object({ id: z.string() }).nullable().optional(),
  variant_id: z.string(),
  status: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  cancel_at_period_end: z.boolean(),
  current_period_end: z.string().nullable().optional()
});

export type WhopMembership = z.infer<typeof membership>;

const checkoutConfiguration = z.object({
  id: z.string().regex(/^ch_[a-zA-Z0-9]+$/),
  account_id: z.string(),
  mode: z.literal("payment"),
  variant: z.object({
    id: z.string(),
    currency: z.literal("usd"),
    billing_type: z.literal("renewal"),
    billing_period: z.literal(30),
    initial_price: z.literal(0),
    renewal_price: z.number(),
    trial_period_days: z.number().nullable(),
    release_method: z.literal("buy_now")
  })
});

export function verifyCheckoutConfiguration(response: unknown, config: WhopConfig): string {
  const data = checkoutConfiguration.parse(response);
  if (data.account_id !== config.accountId || data.variant.id !== config.planId ||
      data.variant.renewal_price !== PLANS.scaling.monthlyPriceCents / 100 || (data.variant.trial_period_days ?? 0) !== 0) {
    throw new Error("Whop returned a different offer.");
  }
  return data.id;
}

async function whopRequest(config: WhopConfig, path: string, post?: { key: string; body: object }): Promise<unknown> {
  const origin = config.environment === "sandbox" ? "https://sandbox-api.whop.com" : "https://api.whop.com";
  const response = await fetch(origin + "/api/v1" + path, {
    method: post ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + config.apiKey,
      "Api-Version-Date": WHOP_API_VERSION,
      ...(post ? { "Content-Type": "application/json", "Idempotency-Key": post.key } : {})
    },
    body: post ? JSON.stringify(post.body) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("Whop request failed (" + response.status + ").");
  return response.json();
}

export async function createWhopCheckout(config: WhopConfig, accountRef: string, returnUrl: string, requestId: string) {
  const response = await whopRequest(config, "/checkout_configurations", {
    key: requestId,
    body: { account_id: config.accountId, variant_id: config.planId, metadata: { account_ref: accountRef }, redirect_url: returnUrl }
  });
  return verifyCheckoutConfiguration(response, config);
}

export async function getWhopMembership(config: WhopConfig, id: string): Promise<WhopMembership> {
  if (!/^mem_[a-zA-Z0-9]+$/.test(id)) throw new Error("Invalid membership.");
  const result = membership.parse(await whopRequest(config, "/memberships/" + encodeURIComponent(id)));
  if (result.id !== id || (result.account && result.account.id !== config.accountId)) throw new Error("Unexpected membership.");
  return result;
}
