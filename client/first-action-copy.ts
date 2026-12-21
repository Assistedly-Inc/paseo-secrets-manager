export const firecrawlDashboard = "https://www.firecrawl.dev/app/api-keys";
export const firecrawlSetupGuide =
  "https://github.com/Assistedly-Inc/paseo-secrets-manager#firecrawl-search";
export const firstSearchQuery = "Paseo plugin documentation";
export const demoStages = [
  "Connect Bitwarden",
  "Search for Secret",
  "Copy ID in chat",
  "You're authenticated!",
] as const;

export function walkthroughSteps(connected: boolean) {
  const firstFrame = connected ? 1 : 0;
  return demoStages.slice(firstFrame).map((label, index) => ({
    frame: firstFrame + index,
    caption: `Step ${index + 1}: ${label}`,
  }));
}

export function firstSearchPrompt() {
  return `Use the configured Bitwarden-backed Firecrawl search to find “${firstSearchQuery}”. Request approval for this query in Secrets & sign-in before running it.`;
}

export function firstActionStep({
  connected,
  refreshing,
  loadError,
  entries,
}: {
  connected: boolean;
  refreshing: boolean;
  loadError: boolean;
  entries: readonly { auth: string; queryFromRequest?: boolean }[];
}) {
  if (refreshing || loadError) return "checking";
  if (!connected) return "connect";
  return entries.some(
    ({ auth, queryFromRequest }) => auth === "firecrawl-search" && queryFromRequest,
  )
    ? "ready"
    : "setup";
}

interface GuidedReceipt {
  secretId: string;
  action: string;
  expiresAt: number;
}

export function guidedApprovalFailed(
  attempt: GuidedReceipt | "rejected" | null,
  receipts: readonly (GuidedReceipt & {
    used?: boolean;
    outcome?: number | "in-flight" | "no-result";
  })[],
) {
  if (attempt === "rejected") return true;
  if (!attempt) return false;
  // Match the receipt from this approval, not an older attempt for the same action.
  const receipt = receipts.find(
    ({ secretId, action, expiresAt }) =>
      secretId === attempt.secretId && action === attempt.action && expiresAt === attempt.expiresAt,
  );
  if (!receipt?.used) return false;
  const { outcome } = receipt;
  return (
    outcome === "no-result" || (typeof outcome === "number" && (outcome < 200 || outcome >= 300))
  );
}
