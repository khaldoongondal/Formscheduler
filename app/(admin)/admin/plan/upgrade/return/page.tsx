import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getTenantPlanState } from "@/lib/billing/plan-service";
import { CONTACT_EMAIL } from "@/lib/billing/plans";
import { createServiceClient } from "@/lib/supabase/server";
import { checkoutReturnState, type CheckoutReturnBinding } from "@/lib/whop/checkout";
import { getWhopReceiverConfig } from "@/lib/whop/config";
import { getCheckoutOwner } from "@/lib/whop/owner";
import { RefreshStatus } from "./refresh-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your checkout status" };

const messages = {
  active: ["Payment received", "Scaling is active on your account."],
  received: ["Payment received", "Scaling usually switches on within a minute. Check your status here before starting another payment."],
  ended: ["Whop membership ended", "Your payment was received. Your account is now on Bootstrapping."],
  endedWithScaling: ["Whop membership ended", "Your payment was received. You still have Scaling access."],
  closedPaid: ["Payment received", "This checkout is closed. Your account is currently on Bootstrapping."],
  closed: ["Checkout closed", "Your account is on Bootstrapping. You can check your current plan below."],
  pending: ["Checking your payment", "Your account is on the free plan. Once Whop confirms your payment, Scaling usually switches on within a minute."],
  scaling: ["Scaling is active", "Your account currently has Scaling access."],
  failed: ["Payment unsuccessful", "Whop reported that this payment failed. You can return to your Plan page."],
  suspended: ["Account suspended", "Contact support to review billing for this account."]
} as const;

async function hasEndedMembership(db: ReturnType<typeof createServiceClient>, tenantId: string, environment: string, configurationId: string) {
  // An expired checkout can close before a delayed payment arrives. Look up its
  // actual grant, and leave reused configurations with multiple memberships ambiguous.
  const members = await db.from("whop_memberships").select("membership_id")
    .eq("environment", environment).eq("tenant_id", tenantId).eq("configuration_id", configurationId).limit(2);
  if (members.error) throw new Error("Unable to check membership status.");
  if (members.data.length !== 1) return false;
  const grant = await db.from("tenant_scaling_grants").select("active")
    .eq("tenant_id", tenantId).eq("source", "whop").eq("grant_key", members.data[0].membership_id).maybeSingle();
  if (grant.error) throw new Error("Unable to check membership status.");
  return grant.data?.active === false;
}

export default async function CheckoutReturnPage() {
  const owner = await getCheckoutOwner();
  if (!owner) redirect("/admin/plan");
  const config = getWhopReceiverConfig();
  const attempt = (await cookies()).get("formbook_whop_checkout")?.value;
  let binding: CheckoutReturnBinding | null = null;
  let membershipEnded = false;
  if (config && attempt && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(attempt)) {
    const db = createServiceClient();
    const result = await db.from("whop_checkout_bindings").select("payment_status,open,configuration_id")
      .eq("id", attempt).eq("tenant_id", owner.tenantId).eq("owner_user_id", owner.userId)
      .eq("environment", config.environment).maybeSingle();
    if (result.error) throw new Error("Unable to check billing status.");
    binding = result.data;
    if (result.data?.payment_status === "paid" && !result.data.open && result.data.configuration_id) {
      membershipEnded = await hasEndedMembership(db, owner.tenantId, config.environment, result.data.configuration_id);
    }
  }
  const state = checkoutReturnState(await getTenantPlanState(owner.tenantId), binding, membershipEnded);
  const [title, description] = messages[state];
  return (
    <Card className="max-w-lg">
      <CardHeader><h1 className="text-2xl font-semibold tracking-tight">{title}</h1></CardHeader>
      <CardContent className="space-y-4 text-sm leading-6 text-slate-700">
        <p>{description}</p>
        {state === "pending" || state === "received" || state === "closedPaid" ? <RefreshStatus /> : null}
        <p>If you need help, email <a className="font-semibold text-emerald-700 hover:underline" href={"mailto:" + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>.</p>
        <Link className="inline-block font-semibold text-emerald-700 hover:underline" href="/admin/plan">Back to your plan</Link>
      </CardContent>
    </Card>
  );
}
