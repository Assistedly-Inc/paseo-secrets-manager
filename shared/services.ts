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
  youtube: "YouTube",
  attio: "Attio",
  bitbucket: "Bitbucket",
  confluence: "Confluence",
  dropbox: "Dropbox",
  fathom: "Fathom",
  gitlab: "GitLab",
  hubspot: "HubSpot",
  jira: "Jira",
  linear: "Linear",
  linkedin: "LinkedIn",
  "microsoft-onenote": "Microsoft OneNote",
  "microsoft-word": "Microsoft Word",
  monday: "monday.com",
  notion: "Notion",
  "outlook-calendar": "Outlook Calendar",
  "outlook-mail": "Outlook Mail",
  salesforce: "Salesforce",
  sentry: "Sentry",
  supabase: "Supabase",
  todoist: "Todoist",
  webflow: "Webflow",
  x: "X",
  "zoho-crm": "Zoho CRM",
  zoom: "Zoom",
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
aliases.set("atlassian jira", "jira");
aliases.set("atlassian confluence", "confluence");
aliases.set("onenote", "microsoft-onenote");
aliases.set("monday.com", "monday");
aliases.set("microsoft outlook mail", "outlook-mail");
aliases.set("microsoft outlook calendar", "outlook-calendar");
aliases.set("twitter", "x");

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
