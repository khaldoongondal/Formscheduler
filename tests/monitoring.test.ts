import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildAlertText, totalAlerts, WHOP_QUIET_OUTCOMES, type AlertCounts } from "@/lib/monitoring/alerts";
import { WHOP_REVIEW_OUTCOMES } from "@/lib/whop/webhook";

const zero: AlertCounts = {
  crmDeliveriesFailed: 0, leadSessionsErrored: 0, bookingErrorEvents: 0,
  bookingAttemptsErrored: 0, whopAttention: 0, whopStuckPending: 0
};

describe("alert summary", () => {
  it("is silent when nothing failed", () => {
    assert.equal(totalAlerts(zero), 0);
    assert.equal(buildAlertText(zero), null);
  });

  it("lists only the non-zero counts", () => {
    const text = buildAlertText({ ...zero, bookingErrorEvents: 2, whopAttention: 1 });
    assert.ok(text);
    assert.match(text, /3 problems in the last 60 minutes/);
    assert.match(text, /- 2 booking_error events/);
    assert.match(text, /- 1 Whop notices needing review/);
    assert.doesNotMatch(text, /CRM/);
  });

  it("uses the singular for one problem", () => {
    assert.match(buildAlertText({ ...zero, crmDeliveriesFailed: 1 }) ?? "", /1 problem in/);
  });

  it("never treats the review outcomes as quiet", () => {
    for (const outcome of Object.values(WHOP_REVIEW_OUTCOMES)) {
      assert.equal((WHOP_QUIET_OUTCOMES as readonly string[]).includes(outcome), false, outcome);
    }
    assert.equal((WHOP_QUIET_OUTCOMES as readonly string[]).includes("review"), false);
  });
});
