/**
 * Everything that happens after GoHighLevel has created the appointment.
 * The booking exists at that point, so no step here may turn it into an
 * error for the visitor (a retry would book a second appointment). Each step
 * is isolated; failures are logged and flagged for a person to redo the CRM
 * handoff, the same rule lib/bookings/outcomes.ts applies to other calendars.
 *
 * The flag: booking_attempts.error_message starts with
 * POST_BOOKING_FOLLOWUP_PREFIX while status stays "booked", and a
 * booking_error analytics event with phase "post_booking_followup" is
 * written (the hourly alert counts it).
 *
 * Dependencies are injected so tests need no database.
 */
import type { QueuedMetaEvent } from "@/lib/meta/queue";
import type { BookingAttempt, Json, LeadSession } from "@/lib/types/database";

export const POST_BOOKING_FOLLOWUP_PREFIX = "post_booking_followup:";

export type GhlFollowupDeps = {
  markAttemptBooked: (fields: { appointmentId: string; response: Json }) => Promise<BookingAttempt>;
  setLeadBooked: () => Promise<LeadSession>;
  ensureOpportunity: () => Promise<string>;
  saveOpportunity: (opportunityId: string) => Promise<void>;
  trackBooked: (opportunityId: string | null) => Promise<unknown>;
  metaBooked: (session: LeadSession) => Promise<QueuedMetaEvent | null>;
  flagFollowup: (message: string) => Promise<void>;
  trackFollowupError: (message: string) => Promise<unknown>;
};

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : "Unknown error").slice(0, 300);
}

export async function completeGhlBooking(
  deps: GhlFollowupDeps,
  input: { attempt: BookingAttempt; session: LeadSession; appointmentId: string; response: Json }
): Promise<{ attempt: BookingAttempt; metaEvents: Array<QueuedMetaEvent | null> }> {
  const failures: string[] = [];
  async function step<T>(label: string, run: () => Promise<T>): Promise<T | undefined> {
    try {
      return await run();
    } catch (error) {
      failures.push(`${label}: ${errorText(error)}`);
      console.error("[bookings] ghl post-booking step failed", label, error instanceof Error ? error.name : "unknown");
      return undefined;
    }
  }

  let attempt: BookingAttempt = { ...input.attempt, status: "booked", ghl_appointment_id: input.appointmentId };
  const saved = await step("attempt", () => deps.markAttemptBooked({ appointmentId: input.appointmentId, response: input.response }));
  if (saved) attempt = saved;

  const lead = await step("lead_status", () => deps.setLeadBooked());
  const opportunityId = (await step("opportunity", () => deps.ensureOpportunity())) ?? null;
  if (opportunityId) {
    await step("opportunity_save", () => deps.saveOpportunity(opportunityId));
    attempt = { ...attempt, ghl_opportunity_id: opportunityId };
  }
  await step("analytics", () => deps.trackBooked(opportunityId));
  const metaEvent = await step("meta", () => deps.metaBooked(lead ?? { ...input.session, status: "booked" }));

  if (failures.length) {
    const message = failures.join("; ");
    try {
      await deps.flagFollowup(`${POST_BOOKING_FOLLOWUP_PREFIX} ${message}`.slice(0, 500));
    } catch (error) {
      console.error("[bookings] ghl follow-up flag failed", error instanceof Error ? error.name : "unknown");
    }
    try {
      await deps.trackFollowupError(message);
    } catch (error) {
      console.error("[bookings] ghl follow-up event failed", error instanceof Error ? error.name : "unknown");
    }
  }

  return { attempt, metaEvents: [metaEvent ?? null] };
}
