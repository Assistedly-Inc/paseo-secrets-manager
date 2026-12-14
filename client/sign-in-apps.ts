import { serviceNames, type LoginProvider } from "../shared/services.js";

function searchableName(provider: LoginProvider) {
  let brand = "";
  if (provider.startsWith("outlook-")) brand = "Microsoft";
  else if (provider === "gmail" || provider === "youtube") brand = "Google";
  return `${brand} ${serviceNames[provider]}`.toLowerCase();
}

export function filterSignInApps(available: readonly LoginProvider[], query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return available
    .filter((provider) => terms.every((term) => searchableName(provider).includes(term)))
    .sort((a, b) => serviceNames[a].localeCompare(serviceNames[b]));
}
