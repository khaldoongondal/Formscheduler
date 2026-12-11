export type WhopEnvironment = "sandbox" | "production";

export interface WhopConfig {
  environment: WhopEnvironment;
  accountId: string;
  planId: string;
  apiKey: string;
  webhookSecret: string;
}

export const WHOP_API_VERSION = "2026-12-09-1";
export const WHOP_UPGRADE_PATH = "/admin/plan/upgrade";
export const WHOP_RETURN_PATH = "/admin/plan/upgrade/return";

type Env = Record<string, string | undefined>;

/** Server-side only. The receiver must still authenticate notices while checkout is disabled. */
export function getWhopReceiverConfig(env: Env = process.env): WhopConfig | null {
  const environment = env.WHOP_ENVIRONMENT;
  const accountId = env.WHOP_ACCOUNT_ID?.trim();
  const planId = env.WHOP_SCALING_PLAN_ID?.trim();
  const apiKey = env.WHOP_API_KEY?.trim();
  const webhookSecret = env.WHOP_WEBHOOK_SECRET?.trim();
  if (environment !== "sandbox" && environment !== "production") return null;
  if (env.VERCEL_ENV && (env.VERCEL_ENV === "production") !== (environment === "production")) return null;
  if (!accountId || !/^biz_[a-zA-Z0-9]+$/.test(accountId) || !planId || !/^plan_[a-zA-Z0-9]+$/.test(planId)) return null;
  if (!apiKey || !webhookSecret) return null;
  return { environment, accountId, planId, apiKey, webhookSecret };
}

export function getWhopConfig(env: Env = process.env): WhopConfig | null {
  return env.FORMBOOK_WHOP_ENABLED === "true" ? getWhopReceiverConfig(env) : null;
}

/** The existing external link remains the fallback when Whop is unconfigured. */
export function planUpgradeHref(configured: boolean, role: string, legacyUrl: string | null): string | null {
  if (!configured) return legacyUrl;
  return role === "owner" ? WHOP_UPGRADE_PATH : null;
}
