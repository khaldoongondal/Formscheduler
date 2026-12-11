import { NextResponse } from "next/server";
import { getClientIp } from "@/lib/security/client-ip";
import { DAILY_CAPS, EMAIL_SEND_COOLDOWNS, IP_LIMITS, type EmailSendScope, type IpLimitScope } from "@/lib/security/limits";
import {
  DEGRADED_LIMIT,
  DEGRADED_WINDOW_SECONDS,
  buildBucketKey,
  buildDailyCapChecks,
  hashSubject,
  hitDegradedLimit,
  isOverLimit,
  runCapChecks,
  type DegradedStore,
  utcDayStartSeconds,
  windowResetSeconds,
  windowStartSeconds
} from "@/lib/security/rate-limit-core";
import type { EmailSendReservation } from "@/lib/security/email-cooldown";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Fixed-window rate limiter backed by Postgres (table rate_limit_counters and
 * the atomic RPC rate_limit_hit, migration 0021), so limits hold across
 * serverless instances. If the RPC fails the limiter fails open and logs, so a
 * database hiccup never takes public forms down. The public lead-start and
 * booking routes pass onError "degraded": they then fall back to a small
 * per-instance in-memory limit instead of going unlimited.
 */

export type RateLimitOnError = "open" | "degraded";

const degradedStore: DegradedStore = new Map();
let warnedMissingSalt = false;

function degradedHit(scope: string, subject: string, nowMs: number, retryAfterSeconds: number) {
  const allowed = hitDegradedLimit(degradedStore, `${scope}:${subject}`, nowMs, DEGRADED_LIMIT, DEGRADED_WINDOW_SECONDS);
  console.error("rate_limit degraded in-memory limiter used", scope);
  return { allowed, retryAfterSeconds: Math.min(retryAfterSeconds, DEGRADED_WINDOW_SECONDS) };
}

export function getIpHashSalt(): string {
  const salt = process.env.FORMBOOK_IP_HASH_SALT ?? "";
  if (!salt && process.env.NODE_ENV === "production" && !warnedMissingSalt) {
    warnedMissingSalt = true;
    console.error("FORMBOOK_IP_HASH_SALT is empty in production: stored IP hashes can be reversed by guessing addresses. Set it.");
  }
  return salt;
}

/** Hashed client IP, used as the subject of IP limits and stored on reports. */
export function getHashedClientIp(headers: Headers): string {
  return hashSubject(getClientIp(headers), getIpHashSalt());
}

export async function hitRateLimit(opts: {
  scope: string;
  subject: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
  onError?: RateLimitOnError;
}): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const nowMs = opts.nowMs ?? Date.now();
  const retryAfterSeconds = windowResetSeconds(nowMs, opts.windowSeconds);
  const bucketKey = buildBucketKey(opts.scope, opts.subject, windowStartSeconds(nowMs, opts.windowSeconds));

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc("rate_limit_hit", {
      p_bucket_key: bucketKey,
      p_window_seconds: opts.windowSeconds
    });
    if (error || typeof data !== "number") {
      console.error("rate_limit_hit failed", opts.scope);
      return opts.onError === "degraded" ? degradedHit(opts.scope, opts.subject, nowMs, retryAfterSeconds) : { allowed: true, retryAfterSeconds };
    }
    return { allowed: !isOverLimit(data, opts.limit), retryAfterSeconds };
  } catch {
    console.error("rate_limit_hit failed", opts.scope);
    return opts.onError === "degraded" ? degradedHit(opts.scope, opts.subject, nowMs, retryAfterSeconds) : { allowed: true, retryAfterSeconds };
  }
}

function tooManyRequests(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: "Too many requests. Please try again shortly." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) }
    }
  );
}

/** Per-IP limit for a route. Returns a 429 response, or null when allowed. */
export async function enforceRateLimit(
  request: Request,
  scope: IpLimitScope,
  options: { onError?: RateLimitOnError } = {}
): Promise<NextResponse | null> {
  const { limit, windowSeconds } = IP_LIMITS[scope];
  const result = await hitRateLimit({
    scope,
    subject: getHashedClientIp(request.headers),
    limit,
    windowSeconds,
    onError: options.onError
  });
  return result.allowed ? null : tooManyRequests(result.retryAfterSeconds);
}

/** Per-IP limit for server actions (pass `await headers()`). Returns true when allowed. */
export async function checkActionRateLimit(headers: Headers, scope: IpLimitScope): Promise<boolean> {
  const { limit, windowSeconds } = IP_LIMITS[scope];
  const result = await hitRateLimit({
    scope,
    subject: getHashedClientIp(headers),
    limit,
    windowSeconds
  });
  return result.allowed;
}

/**
 * Like hitRateLimit, but only adds the hit while under the limit (RPC
 * rate_limit_hit_capped, migration 0024), so refused requests do not count.
 * Falls back to the counting RPC if 0024 is not applied yet.
 */
export async function hitCappedLimit(opts: {
  scope: string;
  subject: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}): Promise<{ allowed: boolean }> {
  const nowMs = opts.nowMs ?? Date.now();
  const bucketKey = buildBucketKey(opts.scope, opts.subject, windowStartSeconds(nowMs, opts.windowSeconds));

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc("rate_limit_hit_capped", {
      p_bucket_key: bucketKey,
      p_window_seconds: opts.windowSeconds,
      p_limit: opts.limit
    });
    if (!error && typeof data === "boolean") return { allowed: data };
    console.error("rate_limit_hit_capped failed", opts.scope);
  } catch {
    console.error("rate_limit_hit_capped failed", opts.scope);
  }
  return hitRateLimit(opts);
}

/**
 * Per-address cooldown for outgoing emails (verification, password reset).
 * Takes a slot when one is free. Call release() when the send fails or turns
 * out to be unnecessary, so only a real send starts the cooldown. Use it
 * through sendWithEmailCooldown (lib/security/email-cooldown).
 */
export async function reserveEmailSend(scope: EmailSendScope, email: string): Promise<EmailSendReservation> {
  const { limit, windowSeconds } = EMAIL_SEND_COOLDOWNS[scope];
  const nowMs = Date.now();
  const subject = hashSubject(email.trim().toLowerCase(), getIpHashSalt());
  // The same key is used for the release, even if the window rolls over meanwhile.
  const bucketKey = buildBucketKey(scope, subject, windowStartSeconds(nowMs, windowSeconds));
  const result = await hitCappedLimit({ scope, subject, limit, windowSeconds, nowMs });

  return {
    allowed: result.allowed,
    release: async () => {
      if (!result.allowed) return;
      try {
        const supabase = createServiceClient();
        const { error } = await supabase.rpc("rate_limit_release", { p_bucket_key: bucketKey });
        if (error) console.error("rate_limit_release failed", scope);
      } catch {
        console.error("rate_limit_release failed", scope);
      }
    }
  };
}

const DAILY_CAP_CONFIG = {
  lead: {
    scope: "cap-lead",
    perIpPerForm: DAILY_CAPS.leadSessionsPerIpPerForm,
    perForm: DAILY_CAPS.leadSessionsPerForm,
    perTenant: DAILY_CAPS.leadSessionsPerTenant
  },
  analytics: {
    scope: "cap-analytics",
    perIpPerForm: DAILY_CAPS.analyticsPerIpPerForm,
    perForm: DAILY_CAPS.analyticsPerForm,
    perTenant: DAILY_CAPS.analyticsPerTenant
  },
  report: {
    scope: "cap-report",
    perIpPerForm: DAILY_CAPS.reportsPerIpPerForm,
    perForm: DAILY_CAPS.reportsPerForm,
    perTenant: null
  }
} as const;

/**
 * Daily caps (UTC day): per IP and form, then per form, then per tenant.
 * Checks stop at the first block, and the shared form and tenant counters
 * only count requests that are allowed. Returns true when allowed.
 */
export async function enforceDailyCap(
  kind: "lead" | "analytics" | "report",
  ids: { funnelId: string; tenantId?: string; headers?: Headers }
): Promise<boolean> {
  const config = DAILY_CAP_CONFIG[kind];
  // The UTC day start is part of the key, so each day starts from zero.
  const dayStartMs = utcDayStartSeconds(Date.now()) * 1000;
  const windowSeconds = 86400;

  const checks = buildDailyCapChecks({
    scope: config.scope,
    funnelId: ids.funnelId,
    tenantId: ids.tenantId,
    ipHash: ids.headers ? getHashedClientIp(ids.headers) : undefined,
    perIpPerForm: config.perIpPerForm,
    perForm: config.perForm,
    perTenant: config.perTenant
  });

  return runCapChecks(checks, async (check) => {
    const args = { scope: check.scope, subject: check.subject, limit: check.limit, windowSeconds, nowMs: dayStartMs };
    const result = check.mode === "capped" ? await hitCappedLimit(args) : await hitRateLimit(args);
    return result.allowed;
  });
}
