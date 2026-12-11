/**
 * Pure rate limit maths and key building. No Next.js or Supabase imports, so
 * node:test can load it. I/O lives in lib/security/rate-limit.ts.
 */
import { createHash } from "node:crypto";

const SCOPE_PATTERN = /^[a-z0-9:_-]{1,40}$/;

/** Start of the fixed window that contains `nowMs`, in whole seconds. */
export function windowStartSeconds(nowMs: number, windowSeconds: number): number {
  return Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;
}

/** Seconds until the current window ends, at least 1. */
export function windowResetSeconds(nowMs: number, windowSeconds: number): number {
  const end = windowStartSeconds(nowMs, windowSeconds) + windowSeconds;
  return Math.max(1, Math.ceil(end - nowMs / 1000));
}

/** sha256(`${salt}:${subject}`) as hex, first 32 characters. */
export function hashSubject(subject: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${subject}`).digest("hex").slice(0, 32);
}

/** `${scope}:${subject}:${windowStart}`. Throws on an invalid scope name. */
export function buildBucketKey(scope: string, subject: string, windowStart: number): string {
  if (!SCOPE_PATTERN.test(scope)) {
    throw new Error(`Invalid rate limit scope: ${scope}`);
  }
  return `${scope}:${subject}:${windowStart}`;
}

/** Start of the UTC day that contains `nowMs`, in seconds. */
export function utcDayStartSeconds(nowMs: number): number {
  return windowStartSeconds(nowMs, 86400);
}

/** The counter includes the current hit, so `limit` hits are allowed. */
export function isOverLimit(hits: number, limit: number): boolean {
  return hits > limit;
}

export type CapCheck = {
  scope: string;
  subject: string;
  limit: number;
  /**
   * "count": always adds the hit (a visitor's own budget).
   * "capped": adds the hit only while under the limit, so blocked attempts
   * never use up a shared form or tenant allowance.
   */
  mode: "count" | "capped";
};

/**
 * Runs cap checks in order and stops at the first one that blocks, so later
 * (shared) counters are not touched by a request that is already refused.
 */
export async function runCapChecks(
  checks: CapCheck[],
  hit: (check: CapCheck) => Promise<boolean>
): Promise<boolean> {
  for (const check of checks) {
    if (!(await hit(check))) return false;
  }
  return true;
}

/** Daily cap checks for one request: per IP and form first, then form, then tenant. */
export function buildDailyCapChecks(input: {
  scope: string;
  funnelId: string;
  tenantId?: string;
  ipHash?: string;
  perIpPerForm: number;
  perForm: number;
  perTenant: number | null;
}): CapCheck[] {
  const checks: CapCheck[] = [];
  if (input.ipHash) {
    checks.push({ scope: input.scope, subject: `ip-${input.ipHash}-form-${input.funnelId}`, limit: input.perIpPerForm, mode: "count" });
  }
  checks.push({ scope: input.scope, subject: `form-${input.funnelId}`, limit: input.perForm, mode: "capped" });
  if (input.tenantId && input.perTenant !== null) {
    checks.push({ scope: input.scope, subject: `tenant-${input.tenantId}`, limit: input.perTenant, mode: "capped" });
  }
  return checks;
}

/** What a degraded (database unavailable) limiter allows per client and scope. */
export const DEGRADED_LIMIT = 5;
export const DEGRADED_WINDOW_SECONDS = 60;
const DEGRADED_MAX_KEYS = 5000;

export type DegradedStore = Map<string, { windowStart: number; hits: number }>;

/**
 * In-memory fixed-window counter used when the Postgres limiter fails on a
 * public entry point. It is per server instance, so the real ceiling is
 * DEGRADED_LIMIT times the number of warm instances: coarse but not open.
 * Returns true when the request is allowed. Expired keys are pruned when the
 * store grows, so memory stays bounded.
 */
export function hitDegradedLimit(
  store: DegradedStore,
  key: string,
  nowMs: number,
  limit = DEGRADED_LIMIT,
  windowSeconds = DEGRADED_WINDOW_SECONDS
): boolean {
  const windowStart = windowStartSeconds(nowMs, windowSeconds);
  if (store.size >= DEGRADED_MAX_KEYS) {
    for (const [storedKey, entry] of store) {
      if (entry.windowStart < windowStart) store.delete(storedKey);
    }
    if (store.size >= DEGRADED_MAX_KEYS) store.clear();
  }
  const current = store.get(key);
  if (!current || current.windowStart !== windowStart) {
    store.set(key, { windowStart, hits: 1 });
    return true;
  }
  current.hits += 1;
  return !isOverLimit(current.hits, limit);
}
