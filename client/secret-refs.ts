/** The SDK exposes the draft text, not the caret or native @ menu. Only match a trailing token. */
export function trailingMention(prompt: string) {
  const match = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(prompt);
  if (!match || !prompt.endsWith(`@${match[1]}`)) return null;
  return { query: match[1], start: prompt.length - match[1].length - 1 };
}

export function replaceMention(prompt: string, expectedPrompt: string, secretId: string) {
  if (prompt !== expectedPrompt) return null;
  const mention = trailingMention(prompt);
  return mention ? `${prompt.slice(0, mention.start)}${secretId} ` : null;
}

export function matchingSecrets<T extends { secretId: string; name: string }>(
  secrets: readonly T[],
  query: string,
) {
  const search = query.trim().toLowerCase();
  return secrets.filter(
    ({ name, secretId }) =>
      name.toLowerCase().includes(search) || secretId.toLowerCase().includes(search),
  );
}

/** The composer lists only actionable entries, searchable by any attached secret's name. */
export function approvableActions<
  T extends { action: string; secretId: string; credentialIds: readonly string[] },
>(
  catalog: { entries: readonly T[]; secrets: readonly { secretId: string; name: string }[] },
  approved: readonly { action: string; secretId: string }[],
  query: string,
) {
  const search = query.trim().toLowerCase();
  const matchingIds = new Set(
    catalog.secrets
      .filter(({ name }) => name.toLowerCase().includes(search))
      .map(({ secretId }) => secretId),
  );
  return catalog.entries.filter(
    ({ action, secretId, credentialIds }) =>
      (!search || credentialIds.some((id) => matchingIds.has(id))) &&
      !approved.some((entry) => entry.action === action && entry.secretId === secretId),
  );
}
