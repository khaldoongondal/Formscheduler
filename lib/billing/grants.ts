import { PublicError } from "@/lib/api/responses";
import { getRestorableFormIds, PLAN_UPDATE_PAUSED_MESSAGE, type AppliedPlanChange } from "@/lib/billing/plan-change-service";
import { parsePlanState } from "@/lib/billing/plans";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json, TenantScalingGrant } from "@/lib/types/database";
import { getWhopReceiverConfig } from "@/lib/whop/config";

export type GrantSource = TenantScalingGrant["source"];
export type LegacyResolution = "agency" | "complimentary" | "end";

/** The owner directory links to the next twenty-five unresolved reviews. */
export async function pendingScalingReviews(): Promise<string[]> {
  const { data, error } = await createServiceClient().from("tenant_scaling_grants")
    .select("tenant_id").eq("source", "legacy").eq("active", true)
    .order("tenant_id").limit(25);
  if (error?.code === "42P01" || error?.code === "PGRST205") return [];
  if (error) throw new Error(error.message);
  return (data ?? []).map(row => row.tenant_id);
}

export async function listScalingGrants(tenantId: string): Promise<GrantSource[] | null> {
  const { data, error } = await createServiceClient().from("tenant_scaling_grants")
    .select("source").eq("tenant_id", tenantId).eq("active", true);
  if (error?.code === "42P01" || error?.code === "PGRST205") return null;
  if (error) throw new Error(error.message);
  return [...new Set((data ?? []).map(row => row.source))];
}

type GrantRequest =
  | { kind: "set"; source: "agency" | "complimentary"; active: boolean }
  | { kind: "review"; resolution: LegacyResolution }
  | { kind: "restore" };

function submitGrant(tenantId: string, actor: string, request: GrantRequest, restoreIds: string[] | null) {
  const db = createServiceClient();
  const args = { p_tenant_id: tenantId, p_actor: actor, p_restorable_form_ids: restoreIds };
  switch (request.kind) {
    case "set": return db.rpc("set_scaling_grant", { ...args, p_source: request.source, p_active: request.active });
    case "review": return db.rpc("review_legacy_scaling", { ...args, p_resolution: request.resolution });
    case "restore": return db.rpc("reconcile_scaling_grants", { ...args, p_origin: "owner", p_restore: true });
  }
}

/** Null means this schema predates grants. Callers can use their original plan path then. */
export async function applyGrantRequest(
  tenantId: string, actor: string, request: GrantRequest
): Promise<AppliedPlanChange | null> {
  let result = await submitGrant(tenantId, actor, request, null);
  if (result.error?.message.includes("FORMBOOK_PLAN:restore_snapshot_required")) {
    result = await submitGrant(tenantId, actor, request, await getRestorableFormIds(tenantId));
  }
  const { data, error } = result;
  if (error?.code === "PGRST202") {
    // Never bypass a live grant table during a schema-cache refresh.
    if (!getWhopReceiverConfig() && await listScalingGrants(tenantId) === null) return null;
    throw new PublicError(PLAN_UPDATE_PAUSED_MESSAGE, 503);
  }
  if (error) throw new Error(error.message);
  const row = data as Record<string, Json>;
  return {
    changed: row.changed === true,
    historyId: typeof row.history_id === "string" ? row.history_id : null,
    from: parsePlanState(row.from),
    to: parsePlanState(row.to),
    frozenForms: Number(row.frozen_forms ?? 0),
    frozenPixels: Number(row.frozen_pixels ?? 0),
    restoredForms: Number(row.restored_forms ?? 0),
    restoredPixels: Number(row.restored_pixels ?? 0),
    endedSplitTests: Number(row.ended_split_tests ?? 0)
  };
}
