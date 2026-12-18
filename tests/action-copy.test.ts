import { expect, test } from "vitest";
import {
  actionDescription,
  actionTitle,
  approvalCopy,
  successfulApprovalLabel,
} from "../client/action-copy.js";

test("Firecrawl displays an example rather than the configured search text", () => {
  const entry = {
    url: "https://api.firecrawl.dev/v2/search",
    method: "POST",
    auth: "firecrawl-search",
    query: "Private configured search",
  };
  expect(actionTitle(entry)).toBe("Firecrawl");
  expect(actionDescription(entry)).toBe(
    'Uses Firecrawl credits to search, such as: "Find Paseo secrets plugins that use Bitwarden"',
  );
});

test("known and arbitrary HTTPS providers get readable, destination-derived summaries", () => {
  const entry = {
    url: "https://analyticsdata.googleapis.com/v1beta",
    method: "GET",
    auth: "bearer",
  };
  expect(actionTitle(entry)).toBe("Google");
  expect(actionDescription(entry)).toBe("Checks Google using your saved credential.");
  const other = { ...entry, url: "https://api.example.test/v1/actions", method: "POST" };
  expect(actionTitle(other)).toBe("api.example.test");
  expect(actionDescription(other)).toBe(
    "Sends a request to api.example.test that may change live data.",
  );
});

test("successful approvals use the secret name and keep other outcomes distinguishable", () => {
  const name = "FIRECRAWL_API_KEY";
  expect(successfulApprovalLabel(name, true, 200)).toBe("FIRECRAWL_API_KEY Approved");
  expect(successfulApprovalLabel(name, true, 204)).toBe("FIRECRAWL_API_KEY Approved");
  expect(successfulApprovalLabel(name, true, 403)).toBeNull();
  expect(successfulApprovalLabel(name, true, "in-flight")).toBeNull();
  expect(successfulApprovalLabel(name, true, "no-result")).toBeNull();
  expect(successfulApprovalLabel(name, false, undefined)).toBeNull();
});

test("the approval summary names the action and mentions costs or live changes", () => {
  expect(
    approvalCopy({
      url: "https://api.firecrawl.dev/v2/search",
      method: "POST",
      auth: "firecrawl-search",
    }),
  ).toEqual({ title: "Allow a Firecrawl search?", note: "This may use Firecrawl credits." });
  expect(
    approvalCopy({
      url: "https://api.cloudflare.com/client/v4/accounts",
      method: "PUT",
      auth: "cloudflare-worker-secret",
    }).note,
  ).toBe("This changes a live setting.");
});
