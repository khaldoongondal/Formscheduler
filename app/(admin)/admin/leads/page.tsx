import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { SetupRequired } from "@/components/setup/setup-required";
import { getAdminTenantId } from "@/lib/auth/tenant";
import { getMissingSupabaseAdminEnv } from "@/lib/env";
import {
  LEADS_PAGE_SIZE,
  LEAD_RANGES,
  LEAD_STATUS_FILTERS,
  applyLeadFilters,
  hasActiveFilters,
  leadsHref,
  parseLeadFilters,
  type LeadTone
} from "@/lib/lead-sessions/directory";
import { createServiceClient } from "@/lib/supabase/server";
import type { LeadSession } from "@/lib/types/database";
import { formatEventTime } from "../pixels/delivery-ui";
import { FiltersToggle } from "./filters-toggle";

type Lead = Pick<LeadSession, "id" | "full_name" | "first_name" | "last_name" | "email" | "phone" | "status" | "created_at" | "funnel_id">;

/** Status words in plain language, with a tone so the list scans at a glance. */
function leadStatus(status: string): { label: string; tone: LeadTone } {
  const known = LEAD_STATUS_FILTERS.find((s) => s.value === status);
  return known ? { label: known.label, tone: known.tone } : { label: status, tone: "neutral" };
}

export default async function LeadDirectory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const missingEnv = getMissingSupabaseAdminEnv();
  if (missingEnv.length) return <SetupRequired title="Connect Supabase to view leads" description="Your workspace’s lead records are stored in Supabase." missingEnv={missingEnv} />;
  const tenantId = await getAdminTenantId();
  const supabase = createServiceClient();
  const parsed = parseLeadFilters(await searchParams);

  // The form list comes from this tenant only; a form id that is not one of them is ignored.
  const { data: funnelRows, error: funnelError } = await supabase.from("funnels").select("id,name").eq("tenant_id", tenantId).order("name", { ascending: true });
  if (funnelError) throw new Error("The workspace lead directory could not load.");
  const funnels = (funnelRows ?? []) as { id: string; name: string }[];
  const filters = parsed.funnelId && !funnels.some((f) => f.id === parsed.funnelId) ? { ...parsed, funnelId: null } : parsed;

  const query = supabase.from("lead_sessions")
    .select("id,full_name,first_name,last_name,email,phone,status,created_at,funnel_id", { count: "exact" });
  const { data, error, count } = await applyLeadFilters(query, tenantId, filters, new Date());
  if (error) throw new Error("The workspace lead directory could not load.");
  const rows = (data ?? []) as Lead[];
  const total = count ?? rows.length;
  const pages = Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE));
  const filtered = hasActiveFilters(filters);
  const funnelName = new Map(funnels.map((f) => [f.id, f.name]));
  const activeCount = [filters.funnelId, filters.range !== "all" ? filters.range : null].filter(Boolean).length;

  return <div className="space-y-6">
    <header className="workspace-heading"><div><h1>Leads</h1>
      <p className="mt-2 text-sm text-slate-600">Review captured contacts, booking activity, and delivery history.</p>
    </div></header>

    <section aria-label="Search and filter leads" className="workspace-filters">
      <form method="get" action="/admin/leads" className="workspace-filter-form">
        <label className="workspace-search">
          <span className="sr-only">Search leads by name, email or phone</span>
          <Search size={16} aria-hidden="true" />
          <input type="search" name="q" defaultValue={filters.q} placeholder="Search name, email or phone" maxLength={80} />
        </label>
        {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
        <FiltersToggle activeCount={activeCount}>
          <label className="workspace-filter-field">
            <span>Form</span>
            <select name="form" defaultValue={filters.funnelId ?? ""}>
              <option value="">All forms</option>
              {funnels.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label className="workspace-filter-field">
            <span>Captured</span>
            <select name="range" defaultValue={filters.range}>
              {LEAD_RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
        </FiltersToggle>
        <button type="submit" className="workspace-filter-apply">Apply</button>
      </form>
      <nav aria-label="Filter by status" className="workspace-chip-filters">
        <Link href={leadsHref(filters, { status: null })} className="workspace-chip-link" aria-current={filters.status === null ? "true" : undefined}>All</Link>
        {LEAD_STATUS_FILTERS.map((s) => (
          <Link key={s.value} href={leadsHref(filters, { status: filters.status === s.value ? null : s.value })}
            className="workspace-chip-link" data-tone={s.tone} aria-current={filters.status === s.value ? "true" : undefined}>{s.label}</Link>
        ))}
      </nav>
      <div className="workspace-filter-summary">
        <p aria-live="polite"><strong>{total}</strong> {total === 1 ? "lead" : "leads"}{filtered ? " match these filters" : ""}</p>
        {filtered ? <Link href="/admin/leads">Clear filters</Link> : null}
      </div>
    </section>

    {rows.length ? <div className="workspace-table-card">
      <table className="workspace-table" aria-label="Captured leads">
        <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Form</th><th scope="col">Status</th><th scope="col" className="is-num">Captured</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {rows.map(lead => {
            const identity = lead.full_name?.trim() || [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || lead.phone || "Lead";
            const contact = [lead.email, lead.phone].filter(value => value && value !== identity).join(" · ");
            const status = leadStatus(lead.status);
            return <tr key={lead.id}>
              <td data-label="Name"><Link className="workspace-table-link" href={`/admin/leads/${lead.id}`}>{identity}</Link></td>
              <td data-label="Contact" className="workspace-table-quiet">{contact || "Not given"}</td>
              <td data-label="Form" className="workspace-table-quiet">{funnelName.get(lead.funnel_id) ?? "Removed form"}</td>
              <td data-label="Status"><span className="workspace-chip" data-tone={status.tone}>{status.label}</span></td>
              <td data-label="Captured" className="is-num"><time dateTime={lead.created_at}>{formatEventTime(lead.created_at)}</time></td>
              <td className="is-action"><Link href={`/admin/leads/${lead.id}`} className="workspace-row-action" aria-label={`Open ${identity}`}><ArrowUpRight size={17} aria-hidden="true" /></Link></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div> : <div className="workspace-record-empty">
      {filtered
        ? <><p>No leads match these filters.</p><Link className="workspace-empty-action" href="/admin/leads">Clear filters</Link></>
        : <p>{filters.page === 1 ? "Captured contacts will appear here when visitors enter their details." : "You’ve reached the end of this directory."}</p>}
    </div>}

    {pages > 1 ? <nav className="workspace-record-pagination" aria-label="Lead directory pages">
      {filters.page > 1 ? <Link href={leadsHref(filters, { page: filters.page - 1 })}>Previous page</Link> : null}
      <span>Page {Math.min(filters.page, pages)} of {pages}</span>
      {filters.page < pages ? <Link href={leadsHref(filters, { page: filters.page + 1 })}>Next page</Link> : null}
    </nav> : null}
  </div>;
}
