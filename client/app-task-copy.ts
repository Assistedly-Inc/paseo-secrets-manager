export function appTaskSuggestions(service: string): readonly { label: string; prompt: string }[] {
  if (service.trim().toLowerCase() !== "google sheets") return [];
  return [
    { label: "List spreadsheets", prompt: "List the spreadsheets I can access in Google Sheets." },
    {
      label: "Find a spreadsheet",
      prompt: "Help me find a spreadsheet in Google Sheets. Ask me what to search for.",
    },
    {
      label: "Add a sheet",
      prompt:
        "Help me add a tab to a Google Sheets spreadsheet. Ask which spreadsheet and confirm before making changes.",
    },
  ];
}
