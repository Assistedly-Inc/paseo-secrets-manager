const services: ReadonlyMap<string, string> = new Map([
  ["api.firecrawl.dev", "Firecrawl"],
  ["api.cloudflare.com", "Cloudflare"],
  ["api.github.com", "GitHub"],
  ["api.dataforseo.com", "DataForSEO"],
]);

export function serviceNameForUrl(url: string) {
  const host = new URL(url).hostname;
  return services.get(host) ?? (host.endsWith(".googleapis.com") ? "Google" : host);
}
