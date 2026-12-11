import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PLAN_COPY } from "@/lib/billing/plan-copy";
import { getTenantPlanState } from "@/lib/billing/plan-service";
import { REFUND_POLICY, SCALING_PRICE } from "@/lib/whop/checkout";
import { getWhopConfig } from "@/lib/whop/config";
import { getCheckoutOwner } from "@/lib/whop/owner";
import { CheckoutForm } from "./checkout-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upgrade to Scaling" };

export default async function UpgradePage() {
  if (!getWhopConfig()) redirect("/admin/plan");
  const owner = await getCheckoutOwner();
  if (!owner || await getTenantPlanState(owner.tenantId) !== "free") redirect("/admin/plan");
  return (
    <div className="max-w-5xl space-y-6">
      <Link href="/admin/plan" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden="true" /> Your plan
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight text-slate-950">Upgrade to Scaling</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)]">
        <Card>
          <CardHeader><CardTitle>FormBook Scaling</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <p className="text-lg text-slate-950"><strong>{SCALING_PRICE}</strong> per month</p>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">
              {PLAN_COPY.addsItems.map((item) => <li key={item}>{item}</li>)}
            </ul>
            <div className="border-t pt-4">
              <h2 className="text-sm font-semibold text-slate-950">Refund policy</h2>
              <p className="mt-2 break-words text-sm leading-6 text-slate-700">{REFUND_POLICY}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="min-w-0">
          <CardHeader><CardTitle>Payment details</CardTitle></CardHeader>
          <CardContent><CheckoutForm ownerEmail={owner.email} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
