import { randomUUID } from "node:crypto";
import { getRestorableFormIds } from "@/lib/billing/plan-change-service";
import { createServiceClient } from "@/lib/supabase/server";
import { getWhopMembership } from "@/lib/whop/client";
import { getWhopConfig, type WhopConfig } from "@/lib/whop/config";
import { decideMembership, type MembershipDecision, type WhopEvent } from "@/lib/whop/webhook";

export async function recordWhopEvent(config: WhopConfig, event: WhopEvent): Promise<string> {
  const { data, error } = await createServiceClient().rpc("record_whop_event", {
    p_environment: config.environment, p_seller_id: config.accountId, p_variant_id: config.planId,
    p_event_id: event.eventId, p_type: event.eventType, p_ref: event.accountRef,
    p_membership: event.membershipId, p_payment: event.paymentId, p_configuration: event.configurationId,
    p_email: event.customerEmail, p_initial: event.initialPayment, p_ignored: event.ignored
  });
  if (error || !data) throw new Error("Could not record Whop event");
  return data;
}

/** Both the post-response task and recovery cron use a fenced, database-backed claim. */
export async function drainWhopEvents(membershipId: string | null, budgetMs: number): Promise<number> {
  const config = getWhopConfig();
  if (!config) return 0;
  const client = createServiceClient();
  const end = Date.now() + budgetMs;
  let completed = 0;
  while (Date.now() < end && completed < 20) {
    const token = randomUUID();
    const { data, error } = await client.rpc("claim_whop_event", {
      p_environment: config.environment, p_seller_id: config.accountId, p_variant_id: config.planId,
      p_token: token, p_membership: membershipId
    });
    if (error) throw new Error("Could not claim Whop event");
    const job = data?.[0];
    if (!job) break;

    let decision: MembershipDecision | "retry" = "review";
    let restoreIds: string[] = [];
    if (job.account_ref === job.receipt_ref) {
      try {
        const snapshot = await getWhopMembership(config, job.membership_id);
        decision = decideMembership(snapshot, {
          membershipId: job.membership_id, accountRef: job.account_ref,
          accountId: config.accountId, planId: config.planId
        });
        if (decision === "activate") restoreIds = await getRestorableFormIds(job.tenant_id);
      } catch {
        decision = "retry";
      }
    }
    const { data: outcome, error: finishError } = await client.rpc("finish_whop_event", {
      p_environment: config.environment, p_event_id: job.event_id, p_token: token,
      p_decision: decision, p_restore_ids: restoreIds
    });
    if (finishError || !outcome) throw new Error("Could not finish Whop event");
    console.info("[whop]", job.event_id, job.event_type, outcome);
    completed++;
  }
  return completed;
}
