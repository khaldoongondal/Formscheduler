"use server";

import { cookies } from "next/headers";
import { isAccountRef } from "@/lib/billing/account-ref";
import { getAppUrl } from "@/lib/signup/service";
import { createServiceClient } from "@/lib/supabase/server";
import { createWhopCheckout } from "@/lib/whop/client";
import { checkoutReturnUrl } from "@/lib/whop/checkout";
import { getWhopConfig, WHOP_RETURN_PATH, type WhopEnvironment } from "@/lib/whop/config";
import { getCheckoutOwner } from "@/lib/whop/owner";

type CheckoutResult = { error: string } | {
  configurationId: string;
  environment: WhopEnvironment;
  email: string;
  returnUrl: string;
  expiresAt: string;
};

export async function beginCheckoutAction(tabId: string): Promise<CheckoutResult> {
  const config = getWhopConfig();
  if (!config || typeof tabId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tabId)) {
    return { error: "Checkout is unavailable. Return to your Plan page." };
  }
  const owner = await getCheckoutOwner();
  if (!owner) return { error: "Only the signed-in account owner can start checkout." };

  try {
    const returnUrl = checkoutReturnUrl(getAppUrl());
    const db = createServiceClient();
    const reserved = await db.rpc("reserve_whop_checkout", {
      p_tenant_id: owner.tenantId, p_user_id: owner.userId, p_environment: config.environment,
      p_tab_id: tabId, p_variant: config.planId, p_seller: config.accountId, p_return_url: returnUrl
    });
    if (reserved.error?.message.includes("CHECKOUT_IN_PROGRESS")) {
      return { error: "Checkout is open in another tab. Finish there, or try again in 30 minutes." };
    }
    if (reserved.error?.message.includes("CHECKOUT_PLAN")) return { error: "Your plan has changed. Return to your Plan page." };
    if (reserved.error?.message.includes("CHECKOUT_PAID")) return { error: "Whop has already confirmed a payment. Check your Plan page before paying again." };
    if (reserved.error || !reserved.data) throw new Error("Checkout reservation unavailable.");
    const { data: binding, error } = await db.from("whop_checkout_bindings")
      .select("id,account_ref,owner_email,configuration_id,lease_expires_at").eq("id", reserved.data)
      .eq("tenant_id", owner.tenantId).eq("owner_user_id", owner.userId).single();
    if (error || !binding || !isAccountRef(binding.account_ref) || binding.owner_email !== owner.email) {
      throw new Error("Checkout reservation unavailable.");
    }
    const configurationId = binding.configuration_id ?? await createWhopCheckout(config, binding.account_ref, returnUrl, binding.id);
    const attached = await db.rpc("attach_whop_checkout", { p_binding: binding.id, p_configuration: configurationId });
    if (attached.error || !attached.data) throw new Error("Checkout no longer available.");
    (await cookies()).set("formbook_whop_checkout", binding.id, {
      httpOnly: true, secure: true, sameSite: "lax", path: WHOP_RETURN_PATH, maxAge: 24 * 60 * 60
    });
    return { configurationId, environment: config.environment, email: binding.owner_email, returnUrl, expiresAt: binding.lease_expires_at };
  } catch {
    return { error: "Checkout could not start. Please try again or contact support." };
  }
}
