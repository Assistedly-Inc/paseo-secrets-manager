// Native controls and the bounded picker rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useComposers, useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { Button, Text, View } from "react-native";
import type { z } from "zod";
import { approve, catalog, dismissRequest, listApprovals, revoke } from "../shared/contracts.js";

import { matchingSecrets } from "./secret-refs.js";
import { MachineTokenForm } from "./token-form.js";

type Catalog = z.output<typeof catalog.output>;
type Approved = z.output<typeof listApprovals.output>["approvals"];

function actionImpact({ auth, method }: Catalog["entries"][number]) {
  if (auth === "firecrawl-search") return "Uses Firecrawl credits";
  if (method === "POST" || method === "PUT") return "May change live data";
  return "Read";
}

function approvalStatus({
  used,
  outcome,
  expiresAt,
}: Pick<Approved[number], "used" | "outcome" | "expiresAt">) {
  if (!used) return `expires ${new Date(expiresAt).toLocaleTimeString()}`;
  if (typeof outcome === "number") return `HTTP ${outcome}`;
  if (outcome === "in-flight") return "Request in flight";
  return "No confirmed result. Check the service before retrying.";
}

export function BitwardenPicker(props: PluginButtonContentProps) {
  return props.context === "agent" ? (
    <Picker key={`${props.host.id}:${props.agentId}`} {...props} />
  ) : null;
}

function Picker({ agentId, theme, layout, close }: PluginButtonContentProps & { agentId: string }) {
  const [composer] = useComposers({ agentId });
  const load = useRpc(catalog);
  const list = useRpc(listApprovals);
  const grant = useRpc(approve);
  const remove = useRpc(revoke);
  const dismiss = useRpc(dismissRequest);
  const [result, setResult] = useState<Catalog | null>(null);
  const [approvals, setApprovals] = useState<Approved>([]);
  const [pending, setPending] = useState<z.output<typeof listApprovals.output>["request"]>(null);
  const updateApprovals = useCallback((current: z.output<typeof listApprovals.output>) => {
    setApprovals(current.approvals);
    setPending(current.request);
  }, []);
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      setNow(Date.now());
      void list({ agentId })
        .then((current) => (live ? updateApprovals(current) : undefined))
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [agentId, list, updateApprovals]);

  function perform(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    void operation()
      .catch(() =>
        setMessage("Bitwarden operation failed. Check the connection or refresh the list."),
      )
      .finally(() => setBusy(false));
  }
  const refreshSecrets = useCallback(async () => {
    setRefreshing(true);
    setLoadError(false);
    setMessage("");
    try {
      setResult(await load({}));
    } catch {
      setResult(null);
      setLoadError(true);
    } finally {
      setRefreshing(false);
    }
  }, [load]);
  useEffect(() => {
    void refreshSecrets();
  }, [refreshSecrets]);

  function insert(secretId: string) {
    if (!composer || busy || refreshing) return;
    composer.insertText(` ${secretId} `);
    close();
    void composer.focus().catch(() => undefined);
  }
  const foreground = { color: theme.colors.foreground };
  const enabled = approvals.filter(({ expiresAt }) => expiresAt > now);
  const filter = query.trim().toLowerCase();
  const requested = pending && pending.expiresAt > now ? pending : null;
  const target =
    requested &&
    result?.entries.find(
      (entry) => entry.action === requested.action && entry.revision === requested.revision,
    );
  const matches =
    result?.entries.filter(({ name, credentialIds, action }) =>
      `${name} ${credentialIds.join(" ")} ${action}`.toLowerCase().includes(filter),
    ) ?? [];
  return (
    <View style={{ gap: 10, width: layout.compact ? undefined : 360, maxWidth: "100%" }}>
      <Text style={foreground}>
        Search for a secret and insert its ID into this draft. An ID does not grant access.
      </Text>
      {requested && (
        <View style={{ gap: 4 }}>
          <Text accessibilityLiveRegion="polite" style={foreground}>
            Requested: {requested.action}
          </Text>
          {target ? (
            <>
              <Text selectable style={foreground}>
                {target.method} {target.url}
              </Text>
              <Text style={foreground}>
                {actionImpact(target)}
                {target.binding ? " · Binding: " + target.binding : ""}
              </Text>
              {target.query && (
                <Text selectable style={foreground}>
                  Search query: {target.query}
                </Text>
              )}
              <Button
                title="Approve once"
                disabled={busy || refreshing}
                onPress={() =>
                  perform(async () => {
                    await grant({
                      agentId,
                      secretId: target.secretId,
                      action: target.action,
                      revision: target.revision,
                    });
                    updateApprovals(await list({ agentId }));
                    setMessage("Approved for one request. Tell the agent to continue.");
                  })
                }
              />
            </>
          ) : (
            <Text style={foreground}>
              Refresh to check availability. Changed actions need a new request.
            </Text>
          )}
          <Button
            title="Dismiss request"
            disabled={busy}
            onPress={() =>
              perform(async () => {
                await dismiss({ agentId, action: requested.action, revision: requested.revision });
                updateApprovals(await list({ agentId }));
              })
            }
          />
        </View>
      )}
      {enabled.map(({ secretId, action, expiresAt, used, outcome }) => (
        <View key={`${secretId}:${action}`} style={{ gap: 4 }}>
          <Text selectable style={foreground}>
            {action} · {approvalStatus({ used, outcome, expiresAt })}
          </Text>
          <Button
            title={`Revoke ${action}`}
            disabled={busy}
            onPress={() =>
              perform(async () => {
                await remove({ agentId, secretId, action });
                updateApprovals(await list({ agentId }));
              })
            }
          />
        </View>
      ))}
      <SecretSearch
        theme={theme}
        result={result}
        query={query}
        onQuery={setQuery}
        onInsert={insert}
        onRefresh={refreshSecrets}
        onConnected={(secrets) => {
          setResult({
            connected: true,
            accessible: secrets.length,
            configured: 0,
            secrets,
            entries: [],
          });
          void refreshSecrets();
        }}
        refreshing={refreshing}
        loadError={loadError}
        disabled={busy || !composer}
      />
      {matches.length > 25 && (
        <Text style={foreground}>Showing the first 25 matches. Filter to find more.</Text>
      )}
      {matches
        .slice(0, 25)
        .map(
          ({
            secretId,
            action,
            name,
            url,
            revision,
            method,
            auth,
            binding,
            query: searchQuery,
            credentialIds,
          }) => (
            <View key={`${secretId}:${action}`} style={{ gap: 4 }}>
              <Text selectable style={foreground}>
                {name} · {secretId}
              </Text>
              <Text style={foreground}>
                {action} · {auth} · {method} {url}
              </Text>
              {credentialIds.length > 1 && (
                <Text selectable style={foreground}>
                  {auth === "basic" ? "Basic username ID" : "Cloudflare API token ID"}:{" "}
                  {credentialIds[1]}
                </Text>
              )}
              {binding && (
                <Text selectable style={foreground}>
                  Worker binding: {binding}
                </Text>
              )}
              {searchQuery && <Text style={foreground}>Search query: {searchQuery}</Text>}
              {(method === "POST" || method === "PUT") && (
                <Text style={foreground}>
                  {auth === "firecrawl-search"
                    ? "One search per approval. This may consume Firecrawl credits."
                    : "One request per approval. This may change data at the destination."}
                </Text>
              )}
              <Button
                title={`Approve ${action} once`}
                disabled={
                  busy ||
                  refreshing ||
                  enabled.some((entry) => entry.secretId === secretId && entry.action === action)
                }
                onPress={() =>
                  perform(async () => {
                    await grant({ agentId, secretId, action, revision });
                    updateApprovals(await list({ agentId }));
                    setMessage("Approved for one request. Tell the agent to continue.");
                  })
                }
              />
            </View>
          ),
        )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}

function SecretSearch({
  theme,
  result,
  query,
  onQuery,
  onInsert,
  onRefresh,
  onConnected,
  refreshing,
  loadError,
  disabled,
}: {
  theme: PluginButtonContentProps["theme"];
  result: Catalog | null;
  query: string;
  onQuery(query: string): void;
  onInsert(id: string): void;
  onRefresh(): void;
  onConnected(secrets: Catalog["secrets"]): void;
  refreshing: boolean;
  loadError: boolean;
  disabled: boolean;
}) {
  const foreground = { color: theme.colors.foreground };
  if (!result && refreshing) {
    return <Text style={foreground}>Loading Bitwarden…</Text>;
  }
  if (!result?.connected) {
    return (
      <View style={{ gap: 8 }}>
        {result?.invalidActions ? (
          <InvalidActions count={result.invalidActions} foreground={foreground} />
        ) : null}
        {loadError ? (
          <>
            <Text style={foreground}>Could not read your Bitwarden connection.</Text>
            <Button title="Retry saved token" onPress={onRefresh} />
          </>
        ) : null}
        <MachineTokenForm theme={theme} onConnected={onConnected} />
      </View>
    );
  }
  const matches = matchingSecrets(result.secrets, query);
  return (
    <View style={{ gap: 8 }}>
      <Button
        title={refreshing ? "Refreshing secrets…" : "Refresh secrets"}
        disabled={refreshing || disabled}
        onPress={onRefresh}
      />
      <Text accessibilityLiveRegion="polite" style={foreground}>
        Connected · {result.accessible} accessible · {result.entries.length} approvable actions
      </Text>
      <TextInput
        accessibilityLabel="Search Bitwarden secrets"
        placeholder="Search by secret name or ID"
        placeholderTextColor={theme.colors.foregroundMuted}
        value={query}
        onChangeText={onQuery}
        style={[foreground, { padding: 8, borderWidth: 1, borderColor: theme.colors.border }]}
      />
      {matches.length ? (
        <ScrollView style={{ maxHeight: 185 }} keyboardShouldPersistTaps="handled">
          {matches.slice(0, 25).map(({ secretId, name }) => (
            <Button
              key={secretId}
              title={`Insert ${name || "unnamed secret"} ID · …${secretId.slice(-8)}`}
              disabled={refreshing || disabled}
              onPress={() => onInsert(secretId)}
            />
          ))}
        </ScrollView>
      ) : (
        <Text style={foreground}>No matching secrets.</Text>
      )}
      {matches.length > 25 ? (
        <Text style={foreground}>Showing the first 25 matches. Filter to find more.</Text>
      ) : null}
      {result.invalidActions ? (
        <InvalidActions count={result.invalidActions} foreground={foreground} />
      ) : null}
      <ActionAvailability result={result} foreground={foreground} />
    </View>
  );
}

function InvalidActions({ count, foreground }: { count: number; foreground: { color: string } }) {
  return (
    <Text style={foreground}>
      Ignored {count} unsupported or invalid action {count === 1 ? "entry" : "entries"} in
      actions.json.
    </Text>
  );
}

function ActionAvailability({
  result,
  foreground,
}: {
  result: Catalog;
  foreground: { color: string };
}) {
  if (result.configured === 0)
    return <Text style={foreground}>No HTTPS actions configured. You can still insert IDs.</Text>;
  if (result.entries.length === 0)
    return <Text style={foreground}>No configured action matches the accessible secrets.</Text>;
  return (
    <Text style={foreground}>HTTPS action approvals are separate and expire after 10 minutes.</Text>
  );
}
