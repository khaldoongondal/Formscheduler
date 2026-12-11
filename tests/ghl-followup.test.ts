import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { completeGhlBooking, POST_BOOKING_FOLLOWUP_PREFIX, type GhlFollowupDeps } from "@/lib/bookings/ghl-followup";
import type { BookingAttempt, LeadSession } from "@/lib/types/database";

const attempt = { id: "a1", status: "pending", ghl_appointment_id: null, ghl_opportunity_id: null } as unknown as BookingAttempt;
const session = { id: "s1", status: "qualified" } as unknown as LeadSession;
const input = { attempt, session, appointmentId: "appt-1", response: {} };

function makeDeps(overrides: Partial<GhlFollowupDeps> = {}) {
  const calls: string[] = [];
  const deps: GhlFollowupDeps = {
    markAttemptBooked: async ({ appointmentId }) => {
      calls.push("attempt");
      return { ...attempt, status: "booked", ghl_appointment_id: appointmentId } as BookingAttempt;
    },
    setLeadBooked: async () => {
      calls.push("lead");
      return { ...session, status: "booked" } as LeadSession;
    },
    ensureOpportunity: async () => {
      calls.push("opportunity");
      return "opp-1";
    },
    saveOpportunity: async () => void calls.push("saveOpportunity"),
    trackBooked: async () => void calls.push("trackBooked"),
    metaBooked: async () => {
      calls.push("meta");
      return null;
    },
    flagFollowup: async (message) => void calls.push(`flag:${message}`),
    trackFollowupError: async () => void calls.push("trackFollowupError"),
    ...overrides
  };
  return { deps, calls };
}

describe("completeGhlBooking", () => {
  it("records everything and flags nothing when all steps pass", async () => {
    const { deps, calls } = makeDeps();
    const result = await completeGhlBooking(deps, input);
    assert.equal(result.attempt.status, "booked");
    assert.equal(result.attempt.ghl_opportunity_id, "opp-1");
    assert.deepEqual(calls, ["attempt", "lead", "opportunity", "saveOpportunity", "trackBooked", "meta"]);
  });

  it("still returns a booked attempt when the opportunity step throws, and flags it", async () => {
    const { deps, calls } = makeDeps({
      ensureOpportunity: async () => {
        throw new Error("GHL 500");
      }
    });
    const result = await completeGhlBooking(deps, input);
    assert.equal(result.attempt.status, "booked");
    assert.equal(result.attempt.ghl_appointment_id, "appt-1");
    assert.ok(calls.includes("lead"));
    assert.ok(calls.includes("trackFollowupError"));
    const flag = calls.find((call) => call.startsWith("flag:"));
    assert.ok(flag?.startsWith(`flag:${POST_BOOKING_FOLLOWUP_PREFIX}`));
    assert.match(flag ?? "", /opportunity: GHL 500/);
  });

  it("returns a booked attempt even when every database write fails", async () => {
    const boom = async () => {
      throw new Error("db down");
    };
    const { deps } = makeDeps({
      markAttemptBooked: boom,
      setLeadBooked: boom,
      ensureOpportunity: boom,
      trackBooked: boom,
      metaBooked: boom,
      flagFollowup: boom,
      trackFollowupError: boom
    });
    const result = await completeGhlBooking(deps, input);
    assert.equal(result.attempt.status, "booked");
    assert.equal(result.attempt.ghl_appointment_id, "appt-1");
  });
});
