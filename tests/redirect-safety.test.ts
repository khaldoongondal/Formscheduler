import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSafeHttpUrl } from "@/lib/security/safe-url";
import { buildPopupSnippet, buildSplitTestIframeSnippet } from "@/lib/embed/snippets";
import { updateFunnelSchema } from "@/lib/validation/funnels";

describe("isSafeHttpUrl", () => {
  it("accepts http and https", () => {
    assert.equal(isSafeHttpUrl("https://example.com/thanks?a=1"), true);
    assert.equal(isSafeHttpUrl("http://example.com"), true);
    assert.equal(isSafeHttpUrl("HTTPS://example.com"), true);
  });

  it("rejects script, data and other schemes in any case or spacing", () => {
    for (const bad of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "  javascript:alert(1)",
      "\tjavascript:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "https://example.com ",
      "//example.com",
      "/relative",
      "",
      null,
      42
    ]) {
      assert.equal(isSafeHttpUrl(bad), false, String(bad));
    }
  });
});

const ID = "11111111-1111-4111-8111-111111111111";

describe("redirect_url schema", () => {
  it("rejects non-http schemes", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", " javascript:alert(1)", "data:text/html,x", "vbscript:x"]) {
      assert.equal(updateFunnelSchema.safeParse({ id: ID, redirect_url: bad }).success, false, bad);
    }
  });

  it("accepts https", () => {
    assert.equal(updateFunnelSchema.safeParse({ id: ID, redirect_url: "https://example.com/thanks" }).success, true);
  });
});

describe("embed snippets", () => {
  it("only follow http(s) redirects from the form", () => {
    const popup = buildPopupSnippet("https://app.example.com/embed/x");
    assert.match(popup, /target\.protocol === "https:"/);
    const split = buildSplitTestIframeSnippet("https://app.example.com/embed/x", { splitTestId: "a", splitVariant: "b" });
    assert.match(split, /target\.protocol === `https:`/);
  });
});
