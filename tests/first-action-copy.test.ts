import { describe, expect, it } from "vitest";
import {
  firstActionStep,
  firstSearchPrompt,
  firstSearchQuery,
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
