import { secretId as secretIdSchema } from "../shared/contracts.js";
import { appendServiceName } from "./service-draft.js";

/** Label the validated reference so chat can distinguish it from other UUIDs. */
function secretReference(id: string) {
  const parsed = secretIdSchema.safeParse(id);
  return parsed.success ? `Bitwarden secret ID: ${parsed.data}` : null;
}

export function appendSecretId(prompt: string, id: string) {
  const reference = secretReference(id);
  return reference ? appendServiceName(prompt, reference) : null;
}

/** The SDK exposes the draft text, not the caret or native @ menu. Only match a trailing token. */
export function trailingMention(prompt: string) {
  const match = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(prompt);
  if (!match || !prompt.endsWith(`@${match[1]}`)) return null;
  return { query: match[1], start: prompt.length - match[1].length - 1 };
}

export function replaceMention(prompt: string, expectedPrompt: string, id: string) {
  if (prompt !== expectedPrompt) return null;
  const reference = secretReference(id);
  const mention = trailingMention(prompt);
  return mention && reference ? `${prompt.slice(0, mention.start)}${reference} ` : null;
}

export function matchingSecrets<T extends { secretId: string; name: string }>(
  secrets: readonly T[],
  query: string,
) {
  const search = query.trim().toLowerCase();
  return secrets.filter(
    ({ name, secretId }) =>
      (name || "Unnamed secret").toLowerCase().includes(search) ||
      secretId.toLowerCase().includes(search),
  );
}

/** Browse accessible credentials by name; status and approval still belong to each fixed action. */
export function secretStatus(
  active: number,
  available: number,
  requested: boolean,
  configured: boolean,
) {
  const parts: string[] = [];
  if (active === 1) parts.push("On for this chat");
  if (active > 1) parts.push(`On for this chat (${active} actions)`);
  if (available) parts.push(`${available} ready to turn on`);
  if (requested) parts.push("Approval requested");
  if (parts.length) return parts.join(" · ");
  return configured ? "No actions ready to turn on" : null;
}

export function secretButtonRows<
  T extends { action: string; secretId: string; credentialIds: readonly string[] },
  S extends { secretId: string; name: string },
>(
  catalog: { entries: readonly T[]; secrets: readonly S[] },
  approvals: readonly { action: string; secretId: string; used?: boolean }[],
  pendingAction: string | undefined,
  query: string,
  recentSecretIds: readonly string[] = [],
) {
  const entriesById = new Map<string, T[]>();
  for (const entry of catalog.entries) {
    for (const id of entry.credentialIds) {
      const entries = entriesById.get(id) ?? [];
      entries.push(entry);
      entriesById.set(id, entries);
    }
  }
  const approvalsByAction = new Map(approvals.map((approval) => [approval.action, approval]));
  const rank = new Map(recentSecretIds.map((id, index) => [id, index]));
  const matches = matchingSecrets(catalog.secrets, query);
  // The catalog is already alphabetical. Stable sort preserves it for unused secrets.
  matches.sort((a, b) => (rank.get(a.secretId) ?? rank.size) - (rank.get(b.secretId) ?? rank.size));
  return matches.map((secret) => {
    const entries = entriesById.get(secret.secretId) ?? [];
    const available: T[] = [];
    const active: T[] = [];
    let requested = false;
    for (const entry of entries) {
      const approval = approvalsByAction.get(entry.action);
      const pending = entry.action === pendingAction;
      if (pending) requested = true;
      if (approval?.secretId === entry.secretId) {
        if (!approval.used) active.push(entry);
      } else if (!pending) {
        available.push(entry);
      }
    }
    return { secret, available, active, requested, configured: entries.length > 0 };
  });
}

export type SecretRows<
  T extends { action: string; secretId: string; credentialIds: readonly string[] },
> = ReturnType<typeof secretButtonRows<T, { secretId: string; name: string }>>;
