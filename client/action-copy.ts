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
