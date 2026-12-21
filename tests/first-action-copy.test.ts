import { describe, expect, it } from "vitest";
import {
  firstActionStep,
  firstSearchPrompt,
  firstSearchQuery,
  guidedApprovalFailed,
} from "../client/first-action-copy.js";

const base = { connected: true, refreshing: false, loadError: false, entries: [] };
const search = { auth: "firecrawl-search", queryFromRequest: true };

describe("first approved action guide", () => {
  it("waits for the catalog before offering setup or showing readiness", () => {
    expect(firstActionStep({ ...base, refreshing: true })).toBe("checking");
    expect(firstActionStep({ ...base, loadError: true })).toBe("checking");
    expect(firstActionStep({ ...base, connected: false, entries: [search] })).toBe("connect");
  });

  it("offers a sample draft only for a connected host with query-enabled Firecrawl", () => {
    expect(firstActionStep(base)).toBe("setup");
    expect(firstActionStep({ ...base, entries: [{ auth: "firecrawl-search" }] })).toBe("setup");
    expect(firstActionStep({ ...base, entries: [search] })).toBe("ready");
    expect(firstSearchPrompt()).toContain(firstSearchQuery);
    expect(firstSearchPrompt()).toContain("Request approval");
  });
});

describe("guided approval help", () => {
  const attempt = { secretId: "record", action: "firecrawl-search", expiresAt: 100 };
  const failed = { ...attempt, used: true, outcome: 403 };

  it("does not prompt without an attempted approval, even with an existing failed receipt", () => {
    expect(guidedApprovalFailed(null, [])).toBe(false);
    expect(guidedApprovalFailed(null, [failed])).toBe(false);
  });

  it("prompts when Approve once fails or its matching receipt shows failure", () => {
    expect(guidedApprovalFailed("rejected", [])).toBe(true);
    expect(guidedApprovalFailed(attempt, [failed])).toBe(true);
    expect(guidedApprovalFailed(attempt, [{ ...failed, outcome: "no-result" }])).toBe(true);
  });

  it("ignores unmatched, unused, in-flight, and successful receipts", () => {
    expect(
      guidedApprovalFailed(attempt, [
        { ...failed, secretId: "other" },
        { ...failed, action: "other" },
        { ...failed, expiresAt: 99 },
        { ...failed, used: false },
      ]),
    ).toBe(false);
    for (const outcome of [undefined, "in-flight", 200, 299] as const) {
      expect(guidedApprovalFailed(attempt, [{ ...failed, outcome }])).toBe(false);
    }
  });
});
