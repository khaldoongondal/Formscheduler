import { PLANS, type PlanState } from "@/lib/billing/plans";
import { WHOP_RETURN_PATH } from "@/lib/whop/config";

export const REFUND_POLICY = "Payments are not refunded. 30 day guarantee: if FormBook Scaling does not provide what the plan page says it includes, tell us within 30 days of your first payment and we refund that payment. We also refund any charge made in error, and anything the law requires. To use the guarantee, email khaldoon@gondaltech.com.";
export const SCALING_PRICE = "USD " + (PLANS.scaling.monthlyPriceCents / 100).toFixed(2);

export function checkoutReturnUrl(appUrl?: string): string {
  const origin = new URL(appUrl || "");
  if (origin.protocol !== "https:" || origin.username || origin.password) throw new Error("A secure return URL is required.");
  return new URL(WHOP_RETURN_PATH, origin.origin).href;
}

export type CheckoutReturnBinding = { payment_status: "paid" | "failed" | null; open: boolean };

export function checkoutReturnState(plan: PlanState, binding: CheckoutReturnBinding | null, membershipEnded = false) {
  if (plan === "suspended") return "suspended";
  if (binding?.payment_status === "failed") return "failed";
  if (binding?.payment_status === "paid") {
    if (membershipEnded) return plan === "scaling" ? "endedWithScaling" : "ended";
    if (plan === "scaling") return "active";
    return binding.open ? "received" : "closedPaid";
  }
  if (plan === "scaling") return "scaling";
  return binding?.open === false ? "closed" : "pending";
}
