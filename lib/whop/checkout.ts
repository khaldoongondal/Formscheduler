import { PLANS, type PlanState } from "@/lib/billing/plans";
import { WHOP_RETURN_PATH } from "@/lib/whop/config";

export const REFUND_POLICY = "Payments are not refunded. 30 day guarantee: if FormBook Scaling does not provide what the plan page says it includes, tell us within 30 days of your first payment and we refund that payment. We also refund any charge made in error, and anything the law requires. To use the guarantee, email khaldoon@gondaltech.com.";
export const SCALING_PRICE = "USD " + (PLANS.scaling.monthlyPriceCents / 100).toFixed(2);

export function checkoutReturnUrl(appUrl?: string): string {
  const origin = new URL(appUrl || "");
  if (origin.protocol !== "https:" || origin.username || origin.password) throw new Error("A secure return URL is required.");
  return new URL(WHOP_RETURN_PATH, origin.origin).href;
}

export function checkoutReturnState(plan: PlanState, status: "paid" | "failed" | null) {
  if (plan === "suspended") return "suspended";
  if (status === "failed") return "failed";
  if (status === "paid" && plan === "scaling") return "active";
  if (status === "paid") return "received";
  return plan === "scaling" ? "scaling" : "pending";
}
