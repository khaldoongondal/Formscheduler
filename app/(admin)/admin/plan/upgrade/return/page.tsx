import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getTenantPlanState } from "@/lib/billing/plan-service";
import { CONTACT_EMAIL } from "@/lib/billing/plans";
import { createServiceClient } from "@/lib/supabase/server";
import { checkoutReturnState } from "@/lib/whop/checkout";
import { getWhopReceiverConfig } from "@/lib/whop/config";
import { getCheckoutOwner } from "@/lib/whop/owner";
import { RefreshStatus } from "./refresh-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your checkout status" };

const messages = {
  active: ["Payment received", "Scaling is active on your account."],
  received: ["Payment received", "Scaling usually switches on within a minute. Check your status here before starting another payment."],
  pending: ["Checking your payment", "Your account is on the free plan. Once Whop confirms your payment, Scaling usually switches on within a minute."],
  scaling: ["Scaling is active", "Your account currently has Scaling access."],
  failed: ["Payment unsuccessful", "Whop reported that this payment failed. You can return to your Plan page."],
  suspended: ["Account suspended", "Contact support to review billing for this account."]
} as const;

export default async function CheckoutReturnPage() {
  const owner = await getCheckoutOwner();
  if (!owner) redirect("/admin/plan");
  const config = getWhopReceiverConfig();
  const attempt = (await cookies()).get("formbook_whop_checkout")?.value;
  let status: "paid" | "failed" | null = null;
  if (config && attempt && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(attempt)) {
    const result = await createServiceClient().from("whop_checkout_bindings").select("payment_status")
      .eq("id", attempt).eq("tenant_id", owner.tenantId).eq("owner_user_id", owner.userId)
      .eq("environment", config.environment).maybeSingle();
    if (result.error) throw new Error("Unable to check billing status.");
    status = result.data?.payment_status ?? null;
  }
  const state = checkoutReturnState(await getTenantPlanState(owner.tenantId), status);
  const [title, description] = messages[state];
  return (
    <Card className="max-w-lg">
      <CardHeader><h1 className="text-2xl font-semibold tracking-tight">{title}</h1></CardHeader>
      <CardContent className="space-y-4 text-sm leading-6 text-slate-700">
        <p>{description}</p>
        {state === "pending" || state === "received" ? <RefreshStatus /> : null}
        <p>If you need help, email <a className="font-semibold text-emerald-700 hover:underline" href={"mailto:" + CONTACT_EMAIL}>{CONTACT_EMAIL}</a>.</p>
        <Link className="inline-block font-semibold text-emerald-700 hover:underline" href="/admin/plan">Back to your plan</Link>
      </CardContent>
    </Card>
  );
}
