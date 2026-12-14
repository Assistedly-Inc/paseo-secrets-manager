import { expect, test } from "vitest";
import { filterSignInApps } from "../client/sign-in-apps.js";
import type { LoginProvider } from "../shared/services.js";

const available: readonly LoginProvider[] = [
  "outlook-mail",
  "microsoft-word",
  "github",
  "google-drive",
  "gmail",
];

test("finds only host-available apps by brand or app name, including Outlook under Microsoft", () => {
  expect(filterSignInApps(available, " microsoft ")).toEqual(["microsoft-word", "outlook-mail"]);
  expect(filterSignInApps(available, "outlook MICROSOFT")).toEqual(["outlook-mail"]);
  expect(filterSignInApps(available, "google")).toEqual(["gmail", "google-drive"]);
  expect(filterSignInApps(available, "google calendar")).toEqual([]);
});
