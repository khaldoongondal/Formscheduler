import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { showPlanBilling } from "@/lib/billing/account-ref";

const whop = "https://whop.com/@me/settings/orders/";
const oldPortal = "https://billing.example.test/account";

describe("billing card and frozen-resource links", () => {
  it("shows Whop billing to an owner with an active Whop grant, including overlapping access and shutdown", () => {
    for (const installed of [true, false]) {
      assert.equal(showPlanBilling(whop, ["whop"], "owner", installed), true);
      assert.equal(showPlanBilling(whop, ["complimentary", "whop"], "owner", installed), true);
      assert.equal(showPlanBilling(whop, ["whop"], "admin", installed), false);
      assert.equal(showPlanBilling(whop, ["whop"], "member", installed), false);
    }
  });
  it("keeps Whop cancellation copy away from Free and non-Whop grant holders", () => {
    for (const grants of [[], ["complimentary"], ["agency"], ["legacy"], ["agency", "legacy"]]) {
      assert.equal(showPlanBilling(whop, grants, "owner", true), false);
      assert.equal(showPlanBilling("https://sandbox.whop.com/@me/settings/orders/", grants, "owner", false), false);
      assert.equal(showPlanBilling(null, grants, "owner", true), false);
    }
  });
  it("preserves the original external link or support email for existing billing relationships", () => {
    assert.equal(showPlanBilling(oldPortal, ["agency"], "owner", true), true);
    assert.equal(showPlanBilling(oldPortal, ["legacy"], "admin", false), true);
    assert.equal(showPlanBilling(null, null, "owner", false), true);
    assert.equal(showPlanBilling(whop, null, "owner", false), true);
    assert.equal(showPlanBilling(oldPortal, ["complimentary"], "owner", false), false);
  });
});
