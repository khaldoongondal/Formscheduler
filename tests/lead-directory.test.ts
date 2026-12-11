import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  HAS_CONTACT,
  LEADS_PAGE_SIZE,
  applyLeadFilters,
  cleanSearch,
  hasActiveFilters,
  leadsHref,
  parseLeadFilters,
  type LeadQuery
} from "@/lib/lead-sessions/directory";

/** Records every builder call so the test can see exactly what reaches Supabase. */
class Recorder implements LeadQuery<Recorder> {
  calls: string[] = [];
  eq(c: string, v: string) { this.calls.push(`eq ${c}=${v}`); return this; }
  gte(c: string, v: string) { this.calls.push(`gte ${c}=${v}`); return this; }
  or(f: string) { this.calls.push(`or ${f}`); return this; }
  order(c: string, o: { ascending: boolean }) { this.calls.push(`order ${c} ${o.ascending ? "asc" : "desc"}`); return this; }
  range(a: number, b: number) { this.calls.push(`range ${a}-${b}`); return this; }
}

const TENANT = "00000000-0000-0000-0000-000000000001";
const FUNNEL = "10000000-0000-0000-0000-000000000001";
const NOW = new Date("2026-12-11T12:00:00Z");
const run = (params: Record<string, string>) => applyLeadFilters(new Recorder(), TENANT, parseLeadFilters(params), NOW).calls;

describe("lead directory filters", () => {
  it("always scopes to the tenant first and keeps the has-contact rule, with no filters", () => {
    const calls = run({});
    assert.equal(calls[0], `eq tenant_id=${TENANT}`);
    assert.equal(calls[1], `or ${HAS_CONTACT}`);
    assert.deepEqual(calls.slice(2), ["order created_at desc", "order id desc", `range 0-${LEADS_PAGE_SIZE - 1}`]);
  });

  it("keeps the tenant scope with every filter applied", () => {
    const calls = run({ q: "ann", status: "booked", form: FUNNEL, range: "30", page: "3" });
    assert.equal(calls[0], `eq tenant_id=${TENANT}`);
    assert.ok(calls.includes(`eq funnel_id=${FUNNEL}`));
    assert.ok(calls.includes("eq status=booked"));
    assert.ok(calls.includes(`gte created_at=${new Date(NOW.getTime() - 30 * 86400000).toISOString()}`));
    assert.ok(calls.includes("or full_name.ilike.*ann*,first_name.ilike.*ann*,last_name.ilike.*ann*,email.ilike.*ann*,phone.ilike.*ann*"));
    assert.equal(calls.at(-1), `range ${2 * LEADS_PAGE_SIZE}-${3 * LEADS_PAGE_SIZE - 1}`);
  });

  it("refuses to run without a tenant", () => {
    assert.throws(() => applyLeadFilters(new Recorder(), "", parseLeadFilters({}), NOW));
  });

  it("drops values that do not parse instead of passing them through", () => {
    const f = parseLeadFilters({ status: "won", form: "not-a-uuid", range: "365", page: "-2" });
    assert.deepEqual(f, { q: "", status: null, funnelId: null, range: "all", page: 1 });
    assert.equal(hasActiveFilters(f), false);
  });

  it("strips PostgREST filter syntax from the search so it can only match text", () => {
    assert.equal(cleanSearch("a,b)(c*%\""), "a b c");
    assert.equal(cleanSearch("  ann.lee+1@example.com "), "ann.lee+1@example.com");
    assert.equal(cleanSearch("+1 (555) 010-0001"), "+1 555 010-0001");
    assert.equal(cleanSearch("x".repeat(200)).length, 80);
    // A crafted search stays one substring per column: still exactly five ilike clauses, no extra filter.
    const search = run({ q: "x),tenant_id.neq.0" }).find((c) => c.includes(".ilike."))!;
    assert.equal(search.slice(3).split(",").length, 5);
    assert.ok(search.slice(3).split(",").every((part) => /^[a-z_]+\.ilike\.\*[^,()]*\*$/.test(part)));
  });

  it("builds shareable URLs and resets paging when a filter changes", () => {
    const f = parseLeadFilters({ q: "ann", status: "booked", page: "4" });
    assert.equal(leadsHref(f), "/admin/leads?q=ann&status=booked");
    assert.equal(leadsHref(f, { page: 5 }), "/admin/leads?q=ann&status=booked&page=5");
    assert.equal(leadsHref(f, { status: null }), "/admin/leads?q=ann");
    assert.equal(leadsHref(parseLeadFilters({})), "/admin/leads");
  });
});
