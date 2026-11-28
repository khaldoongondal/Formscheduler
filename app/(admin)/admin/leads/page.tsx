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
    {rows.length ? <ul className="workspace-record-list" aria-label="Captured leads">
      {rows.slice(0, PAGE_SIZE).map(lead => {
        const identity = lead.full_name?.trim() || [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || lead.phone || "Lead";
        return <li key={lead.id}><Link href={`/admin/leads/${lead.id}`}>
          <span className="workspace-record-identity"><strong>{identity}</strong><span>{[lead.email,lead.phone].filter(value => value && value !== identity).join(" · ")}</span></span>
          <span className="workspace-record-status">{lead.status === "slots_shown" ? "Calendar shown" : lead.status === "potential" ? "Lead" : lead.status}</span>
          <time dateTime={lead.created_at}>{formatEventTime(lead.created_at)}</time><ArrowUpRight size={17} aria-hidden="true" />
        </Link></li>;
      })}
    </ul> : <p className="workspace-record-empty">{page === 1 ? "Captured contacts will appear here when visitors enter their details." : "You’ve reached the end of this directory."}</p>}
    {page > 1 || rows.length > PAGE_SIZE ? <nav className="workspace-record-pagination" aria-label="Lead directory pages">
      {page > 1 && <Link href={`?page=${page - 1}`}>Previous page</Link>}
      <span>Page {page}</span>
      {rows.length > PAGE_SIZE && <Link href={`?page=${page + 1}`}>Next page</Link>}
    </nav> : null}
  </div>;
}
