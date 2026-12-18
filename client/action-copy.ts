import { serviceNameForUrl } from "../shared/service-name.js";

interface ActionSummary {
  url: string;
  auth: string;
  method: string;
}

export function actionTitle({ url }: ActionSummary) {
  return serviceNameForUrl(url);
}

export function actionDescription(entry: ActionSummary) {
  const service = actionTitle(entry);
  switch (entry.auth) {
    case "firecrawl-search":
      return 'Uses Firecrawl credits to search, such as: "Find Paseo secrets plugins that use Bitwarden"';
    case "dataforseo-keyword-overview":
      return "Looks up keyword metrics in DataForSEO. May incur charges.";
    case "cloudflare-worker-secret":
      return "Updates a Worker secret in Cloudflare.";
    default:
      return entry.method === "GET" || entry.method === "HEAD"
        ? `Checks ${service} using your saved credential.`
        : `Sends a request to ${service} that may change live data.`;
  }
}

export function approvalCopy(entry: ActionSummary) {
  const service = actionTitle(entry);
  switch (entry.auth) {
    case "firecrawl-search":
      return { title: "Allow a Firecrawl search?", note: "This may use Firecrawl credits." };
    case "dataforseo-keyword-overview":
      return { title: "Allow a DataForSEO keyword lookup?", note: "This may incur charges." };
    case "cloudflare-worker-secret":
      return {
        title: "Allow an update to a Cloudflare Worker secret?",
        note: "This changes a live setting.",
      };
    default:
      return { title: `Allow this request to ${service}?`, note: actionDescription(entry) };
  }
}

/** Successful requests need only a short confirmation; other outcomes stay visible. */
export function successfulApprovalLabel(
  name: string,
  used: boolean,
  outcome: number | string | undefined,
) {
  return used && typeof outcome === "number" && outcome >= 200 && outcome < 300
    ? `${name.trim() || "Unnamed secret"} Approved`
    : null;
}
