import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEGRADED_LIMIT, hitDegradedLimit, type DegradedStore } from "@/lib/security/rate-limit-core";
import { hitRateLimit } from "@/lib/security/rate-limit";

describe("hitDegradedLimit", () => {
  it("allows the limit then blocks within the window", () => {
    const store: DegradedStore = new Map();
    const now = 1_800_000_000_000;
    for (let i = 0; i < DEGRADED_LIMIT; i++) assert.equal(hitDegradedLimit(store, "k", now), true);
    assert.equal(hitDegradedLimit(store, "k", now), false);
    assert.equal(hitDegradedLimit(store, "other", now), true);
  });

  it("starts a fresh window and keeps memory bounded", () => {
    const store: DegradedStore = new Map();
    const now = 1_800_000_000_000;
    for (let i = 0; i < DEGRADED_LIMIT + 1; i++) hitDegradedLimit(store, "k", now);
    assert.equal(hitDegradedLimit(store, "k", now + 61_000), true);
    for (let i = 0; i < 6000; i++) hitDegradedLimit(store, `ip-${i}`, now);
    assert.ok(store.size <= 5000);
  });
});

describe("hitRateLimit when the database is unavailable", () => {
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  const originalError = console.error;
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    console.error = () => undefined;
  });
  afterEach(() => {
    console.error = originalError;
    if (saved.url !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved.url;
    if (saved.key !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = saved.key;
  });

  it("fails open by default", async () => {
    for (let i = 0; i < 20; i++) {
      assert.equal((await hitRateLimit({ scope: "analytics", subject: "open-ip", limit: 1, windowSeconds: 60 })).allowed, true);
    }
  });

  it("falls back to a small in-memory limit when degraded", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < DEGRADED_LIMIT + 2; i++) {
      results.push((await hitRateLimit({ scope: "bookings", subject: "degraded-ip", limit: 5, windowSeconds: 60, onError: "degraded" })).allowed);
    }
    assert.deepEqual(results.slice(0, DEGRADED_LIMIT), Array(DEGRADED_LIMIT).fill(true));
    assert.equal(results[DEGRADED_LIMIT], false);
  });
});
