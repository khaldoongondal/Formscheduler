import { createServiceClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public liveness check for uptime monitors. Exposes no secrets or data: only a database ping and the short commit. */
export async function GET(): Promise<Response> {
  let db: "ok" | "error" = "error";
  try {
    const { error } = await createServiceClient().from("tenants").select("id", { head: true, count: "exact" }).limit(1);
    if (!error) db = "ok";
  } catch {
    // A missing config or network failure is reported as db: "error".
  }
  const ok = db === "ok";
  return Response.json(
    { ok, db, version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev", time: new Date().toISOString() },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
