import { isCronAuthorized } from "@/lib/api/cron-auth";
import { drainWhopEvents } from "@/lib/whop/webhook-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET, process.env.NODE_ENV === "production")) {
    return new Response(null, { status: 401 });
  }
  try {
    return Response.json({ processed: await drainWhopEvents(null, 35000) });
  } catch {
    return new Response(null, { status: 503 });
  }
}
