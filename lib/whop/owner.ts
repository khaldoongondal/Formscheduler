import { createAuthServerClient } from "@/lib/supabase/auth";
import { createServiceClient } from "@/lib/supabase/server";

/** Payments require a real authenticated owner, including in local development. */
export async function getCheckoutOwner() {
  const auth = await createAuthServerClient();
  const { data: { user } } = await auth.auth.getUser();
  if (!user?.email || !user.email_confirmed_at) return null;

  const { data, error } = await createServiceClient()
    .from("tenant_members")
    .select("tenant_id,role")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Unable to verify billing access.");
  if (data?.role !== "owner") return null;
  return { userId: user.id, tenantId: data.tenant_id, email: user.email };
}
