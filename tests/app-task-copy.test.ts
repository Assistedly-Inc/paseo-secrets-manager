import { expect, test } from "vitest";
import { appTaskSuggestions } from "../client/app-task-copy.js";

test("Google Sheets suggestions describe tasks without fabricating IDs or authorizing writes", () => {
  const tasks = appTaskSuggestions(" Google Sheets ");
  expect(tasks.map(({ label }) => label)).toEqual([
    "List spreadsheets",
    "Find a spreadsheet",
    "Add a sheet",
  ]);
  expect(tasks[2].prompt).toContain("confirm before making changes");
  expect(appTaskSuggestions("Slack")).toEqual([]);
});
