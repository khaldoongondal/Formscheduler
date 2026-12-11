import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SetupRequired } from "@/components/setup/setup-required";
import { getAdminTenantId } from "@/lib/auth/tenant";
import { getMissingSupabaseAdminEnv } from "@/lib/env";
import { createServiceClient } from "@/lib/supabase/server";
import type { LeadSession } from "@/lib/types/database";
import { formatEventTime } from "../pixels/delivery-ui";

const PAGE_SIZE = 30;
type Lead = Pick<LeadSession, "id" | "full_name" | "first_name" | "last_name" | "email" | "phone" | "status" | "created_at">;

type Tone = "good" | "info" | "neutral" | "warn";
/** Status words in plain language, with a tone so the list scans at a glance. */
function leadStatus(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "booked": return { label: "Booked", tone: "good" };
    case "slots_shown": return { label: "Calendar shown", tone: "info" };
    case "qualified": return { label: "Qualified", tone: "info" };
    case "potential": return { label: "Lead", tone: "neutral" };
    case "started": return { label: "Started", tone: "neutral" };
    case "disqualified": return { label: "Disqualified", tone: "warn" };
    case "abandoned": return { label: "Abandoned", tone: "warn" };
    case "error": return { label: "Error", tone: "warn" };
    default: return { label: status, tone: "neutral" };
  }
}

export default async function LeadDirectory({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const missingEnv = getMissingSupabaseAdminEnv();
  if (missingEnv.length) return <SetupRequired title="Connect Supabase to view leads" description="Your workspace’s lead records are stored in Supabase." missingEnv={missingEnv} />;
  const tenantId = await getAdminTenantId();
  const rawPage = Number((await searchParams).page ?? 1);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage < 1000000 ? rawPage : 1;
  const start = (page - 1) * PAGE_SIZE;
  const { data, error } = await createServiceClient().from("lead_sessions")
    .select("id,full_name,first_name,last_name,email,phone,status,created_at").eq("tenant_id", tenantId)
    .or("email.not.is.null,phone.not.is.null,full_name.not.is.null,first_name.not.is.null,last_name.not.is.null")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, start + PAGE_SIZE);
  if (error) throw new Error("The workspace lead directory could not load.");
  const rows = (data ?? []) as Lead[];

  return <div className="space-y-6">
    <header className="workspace-heading"><div><h1>Leads</h1>
      <p className="mt-2 text-sm text-slate-600">Review captured contacts, booking activity, and delivery history.</p>
    </div></header>
    {rows.length ? <div className="workspace-table-card">
      <table className="workspace-table" aria-label="Captured leads">
        <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Status</th><th scope="col" className="is-num">Captured</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {rows.slice(0, PAGE_SIZE).map(lead => {
            const identity = lead.full_name?.trim() || [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || lead.phone || "Lead";
            const contact = [lead.email, lead.phone].filter(value => value && value !== identity).join(" · ");
            const status = leadStatus(lead.status);
            return <tr key={lead.id}>
              <td data-label="Name"><Link className="workspace-table-link" href={`/admin/leads/${lead.id}`}>{identity}</Link></td>
              <td data-label="Contact" className="workspace-table-quiet">{contact || "—"}</td>
              <td data-label="Status"><span className="workspace-chip" data-tone={status.tone}>{status.label}</span></td>
              <td data-label="Captured" className="is-num"><time dateTime={lead.created_at}>{formatEventTime(lead.created_at)}</time></td>
              <td className="is-action"><Link href={`/admin/leads/${lead.id}`} className="workspace-row-action" aria-label={`Open ${identity}`}><ArrowUpRight size={17} aria-hidden="true" /></Link></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div> : <p className="workspace-record-empty">{page === 1 ? "Captured contacts will appear here when visitors enter their details." : "You’ve reached the end of this directory."}</p>}
    {page > 1 || rows.length > PAGE_SIZE ? <nav className="workspace-record-pagination" aria-label="Lead directory pages">
      {page > 1 && <Link href={`?page=${page - 1}`}>Previous page</Link>}
      <span>Page {page}</span>
      {rows.length > PAGE_SIZE && <Link href={`?page=${page + 1}`}>Next page</Link>}
    </nav> : null}
  </div>;
}
