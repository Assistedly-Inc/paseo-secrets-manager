import { z } from "zod";

// OneCLI uses separate OAuth providers for each Google app. Keep these IDs fixed:
// a vault label must never determine the authorization endpoint or redirect.
export const serviceNames = {
  gmail: "Gmail",
  github: "GitHub",
  "google-drive": "Google Drive",
  "google-calendar": "Google Calendar",
  "google-chat": "Google Chat",
  "google-contacts": "Google Contacts",
  "google-admin": "Google Admin",
  "google-analytics": "Google Analytics",
  "google-classroom": "Google Classroom",
  "google-docs": "Google Docs",
  "google-forms": "Google Forms",
  "google-meet": "Google Meet",
  "google-photos": "Google Photos",
  "google-search-console": "Google Search Console",
  "google-sheets": "Google Sheets",
  "google-slides": "Google Slides",
  "google-tasks": "Google Tasks",
  "google-keep": "Google Keep",
} as const;
type Provider = keyof typeof serviceNames;
const ids = Object.keys(serviceNames) as Provider[];
export const providers = z.enum(ids);
export type LoginProvider = z.output<typeof providers>;

const aliases = new Map<string, LoginProvider>(ids.map((id) => [id.replaceAll("-", " "), id]));
aliases.set("google", "gmail");
aliases.set("google gmail", "gmail");
aliases.set("google mail", "gmail");
aliases.set("google workspace admin", "google-admin");

export function loginProvider(name: string): LoginProvider | null {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[ _-]+/g, " ");
  const service = normalized.replace(
    / (?:oauth(?: token)?|api (?:key|token)|(?:access )?token|pat)$/,
    "",
  );
  return aliases.get(service) ?? null;
}
