import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { isAllowedGhlBaseUrl } from "@/lib/ghl/base-url";
import { upsertContact, type GhlRuntimeConfig } from "@/lib/ghl/client";
import { ghlConnectionSchema, updateGhlConnectionSchema } from "@/lib/validation/funnels";

const OFFICIAL = "https://services.leadconnectorhq.com";
const ID = "11111111-1111-4111-8111-111111111111";
const config = (baseUrl: string): GhlRuntimeConfig => ({ token: "t", locationId: "loc", baseUrl, apiVersion: "2023-02-21" });
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("isAllowedGhlBaseUrl", () => {
  it("accepts only the official origin", () => {
    assert.equal(isAllowedGhlBaseUrl(OFFICIAL), true);
    assert.equal(isAllowedGhlBaseUrl(`${OFFICIAL}/`), true);
    for (const bad of [
      "http://services.leadconnectorhq.com",
      "https://services.leadconnectorhq.com.evil.test",
      "https://evil.test@services.leadconnectorhq.com/x",
      "https://services.leadconnectorhq.com:8443",
      "https://services.leadconnectorhq.com/v2",
      "http://169.254.169.254",
      "https://localhost",
      "https://evil.test",
      "",
      null
    ]) {
      assert.equal(isAllowedGhlBaseUrl(bad), false, String(bad));
    }
  });
});

describe("GHL connection schema", () => {
  const base = { tenant_id: ID, name: "Main", location_id: "loc12" };
  it("defaults to the official address and rejects others", () => {
    assert.equal(ghlConnectionSchema.parse(base).api_base_url, OFFICIAL);
    assert.equal(ghlConnectionSchema.safeParse({ ...base, api_base_url: "https://evil.test" }).success, false);
    assert.equal(updateGhlConnectionSchema.safeParse({ id: ID, api_base_url: "http://169.254.169.254" }).success, false);
  });
});

describe("GHL client", () => {
  it("refuses to send the token to a stored non-allowlisted base url", async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    await assert.rejects(upsertContact(config("https://evil.test"), {}), /blocked API address/);
    assert.equal(called, false);
  });

  it("does not follow redirects and treats 3xx as an error", async () => {
    let init: RequestInit | undefined;
    globalThis.fetch = (async (_url: unknown, i?: RequestInit) => {
      init = i;
      return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
    }) as typeof fetch;
    await assert.rejects(upsertContact(config(OFFICIAL), {}), /redirected and not followed/);
    assert.equal(init?.redirect, "manual");
  });

  it("returns json on success", async () => {
    globalThis.fetch = (async () => Response.json({ contact: { id: "c1" } })) as typeof fetch;
    assert.deepEqual(await upsertContact(config(OFFICIAL), {}), { contact: { id: "c1" } });
  });
});
