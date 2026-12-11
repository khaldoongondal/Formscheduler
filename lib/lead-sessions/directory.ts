/**
 * Lead directory search and filters (/admin/leads). Pure: parse the URL search params into a validated filter set,
 * and apply it to a Supabase query that is ALWAYS scoped to the caller's tenant. Anything that does not parse is
 * dropped (never passed through), so a crafted URL cannot widen the query.
 */

export const LEADS_PAGE_SIZE = 25;

/** Statuses a lead can be filtered by, in the order the chips show. */
export const LEAD_STATUS_FILTERS = [
  { value: "booked", label: "Booked", tone: "good" },
  { value: "slots_shown", label: "Calendar shown", tone: "info" },
  { value: "qualified", label: "Qualified", tone: "info" },
  { value: "potential", label: "Lead", tone: "neutral" },
  { value: "started", label: "Started", tone: "neutral" },
  { value: "disqualified", label: "Disqualified", tone: "warn" },
  { value: "abandoned", label: "Abandoned", tone: "warn" },
  { value: "error", label: "Error", tone: "warn" }
] as const;

export type LeadStatusFilter = (typeof LEAD_STATUS_FILTERS)[number]["value"];
export type LeadTone = (typeof LEAD_STATUS_FILTERS)[number]["tone"];

export const LEAD_RANGES = [
  { value: "7", label: "Last 7 days", days: 7 },
  { value: "30", label: "Last 30 days", days: 30 },
  { value: "90", label: "Last 90 days", days: 90 },
  { value: "all", label: "All time", days: null }
] as const;

export type LeadRange = (typeof LEAD_RANGES)[number]["value"];

export type LeadFilters = {
  /** Search text, already reduced to characters that are safe inside a PostgREST or() filter. Empty = no search. */
  q: string;
  status: LeadStatusFilter | null;
  funnelId: string | null;
  range: LeadRange;
  page: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUERY = 80;
const MAX_PAGE = 100000;

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

/**
 * Keep letters, digits, spaces and the characters names, emails and phone numbers use. Everything else (commas,
 * parentheses, quotes, * and %, which carry meaning in PostgREST filters) is removed, so the text can only ever
 * be a literal substring.
 */
export function cleanSearch(raw: string): string {
  return raw.normalize("NFKC").replace(/[^\p{L}\p{N} @.+\-_']/gu, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
}

export function parseLeadFilters(params: Params): LeadFilters {
  const status = first(params.status);
  const funnel = first(params.form).toLowerCase();
  const range = first(params.range);
  const page = Number(first(params.page) || 1);
  return {
    q: cleanSearch(first(params.q)),
    status: LEAD_STATUS_FILTERS.some((s) => s.value === status) ? (status as LeadStatusFilter) : null,
    funnelId: UUID.test(funnel) ? funnel : null,
    range: LEAD_RANGES.some((r) => r.value === range) ? (range as LeadRange) : "all",
    page: Number.isSafeInteger(page) && page > 0 && page < MAX_PAGE ? page : 1
  };
}

export const hasActiveFilters = (f: LeadFilters) => !!(f.q || f.status || f.funnelId || f.range !== "all");

/** The URL for these filters with some fields changed. Paging resets unless the change is the page itself. */
export function leadsHref(f: LeadFilters, change: Partial<LeadFilters> = {}): string {
  const next = { ...f, page: "page" in change ? change.page ?? 1 : 1, ...change };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.status) params.set("status", next.status);
  if (next.funnelId) params.set("form", next.funnelId);
  if (next.range !== "all") params.set("range", next.range);
  if (next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return query ? `/admin/leads?${query}` : "/admin/leads";
}

/** The query methods this module uses; the Supabase builder satisfies it. */
export interface LeadQuery<Q> {
  eq(column: string, value: string): Q;
  gte(column: string, value: string): Q;
  or(filters: string): Q;
  order(column: string, options: { ascending: boolean }): Q;
  range(from: number, to: number): Q;
}

/** Contact columns: a lead is listed only once one of them is filled (same rule as before filters existed). */
export const HAS_CONTACT = "email.not.is.null,phone.not.is.null,full_name.not.is.null,first_name.not.is.null,last_name.not.is.null";

export function sinceFor(range: LeadRange, now: Date): string | null {
  const days = LEAD_RANGES.find((r) => r.value === range)?.days ?? null;
  return days === null ? null : new Date(now.getTime() - days * 86400000).toISOString();
}

/**
 * Applies tenant scope first, then the filters, ordering and the page window. The tenant filter is never optional.
 * PostgREST ANDs separate or() groups, so the search group narrows the "has contact" group rather than widening it.
 */
export function applyLeadFilters<Q extends LeadQuery<Q>>(query: Q, tenantId: string, f: LeadFilters, now: Date): Q {
  if (!tenantId) throw new Error("Lead directory needs a tenant.");
  let q = query.eq("tenant_id", tenantId).or(HAS_CONTACT);
  if (f.funnelId) q = q.eq("funnel_id", f.funnelId);
  if (f.status) q = q.eq("status", f.status);
  const since = sinceFor(f.range, now);
  if (since) q = q.gte("created_at", since);
  if (f.q) {
    const term = `*${f.q}*`;
    q = q.or(["full_name", "first_name", "last_name", "email", "phone"].map((c) => `${c}.ilike.${term}`).join(","));
  }
  const start = (f.page - 1) * LEADS_PAGE_SIZE;
  return q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, start + LEADS_PAGE_SIZE - 1);
}
