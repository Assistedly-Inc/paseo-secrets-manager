/** Append rather than replacing the user's text or current selection. Never submits the draft. */
export function appendServiceName(draft: string, service: string) {
  return draft && !/\s$/.test(draft) ? `${draft} ${service}` : draft + service;
}
