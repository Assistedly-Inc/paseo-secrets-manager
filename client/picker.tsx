// Native controls and the bounded picker rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { Button, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { approve, catalog, denyRequest, listApprovals, revoke } from "../shared/contracts.js";

import { actionDescription, actionTitle } from "./action-copy.js";
import { approvableActions, unconfiguredSecretMatches } from "./secret-refs.js";
import { RecentReceipts } from "./receipts.js";
import { MachineTokenForm } from "./token-form.js";

type Catalog = z.output<typeof catalog.output>;
type Approved = z.output<typeof listApprovals.output>["approvals"];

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

function ApprovalButton({
  title,
  color,
  disabled,
  onPress,
}: {
  title: string;
  color: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderColor: color,
        borderWidth: 1,
        borderRadius: 8,
        opacity: Math.min(disabled ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Text style={{ color, textAlign: "center", fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}

export function BitwardenPicker(props: PluginButtonContentProps) {
  return props.context === "agent" ? (
    <Picker key={`${props.host.id}:${props.agentId}`} {...props} />
  ) : null;
}

function Picker({ agentId, theme, layout, host }: PluginButtonContentProps & { agentId: string }) {
  const load = useRpc(catalog);
  const list = useRpc(listApprovals);
  const grant = useRpc(approve);
  const remove = useRpc(revoke);
  const dismiss = useRpc(denyRequest);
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
  const [showReceipts, setShowReceipts] = useState(false);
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

  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const green = theme.colors.statusSuccess;
  const approved = approvals.filter(({ expiresAt }) => expiresAt > now);
  const requested = pending && pending.expiresAt > now ? pending : null;
  const available = result ? approvableActions(result, approved, query) : [];
  // A pending request stays visible while searching, without duplicating its row.
  const target =
    requested &&
    result &&
    result.entries.find(
      ({ action, revision }) => action === requested.action && revision === requested.revision,
    );
  const matches = available.filter((entry) => entry.action !== requested?.action);

  function approveOnce(
    { secretId, action, revision }: Catalog["entries"][number],
    requestId?: string,
  ) {
    perform(async () => {
      await grant({ agentId, secretId, action, revision, ...(requestId ? { requestId } : {}) });
      updateApprovals(await list({ agentId }));
      setMessage(
        requestId
          ? "Approved. Running the requested action."
          : "Approved for one use in this chat.",
      );
    });
  }

  return (
    <View style={{ gap: 10, width: layout.compact ? undefined : 360, maxWidth: "100%" }}>
      {result?.connected ? (
        <>
          <Text style={muted}>
            Search your {result.accessible} secrets by name. Filter to find more.
          </Text>
          <TextInput
            accessibilityLabel="Search secrets by name"
            placeholder="Search by name"
            placeholderTextColor={theme.colors.foregroundMuted}
            value={query}
            onChangeText={setQuery}
            style={[
              foreground,
              { padding: 8, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8 },
            ]}
          />
        </>
      ) : (
        <Connection
          theme={theme}
          host={host}
          refreshing={refreshing}
          loadError={loadError}
          onRetry={refreshSecrets}
          onConnected={() => void refreshSecrets()}
        />
      )}
      <ActionLists
        requested={requested}
        target={target}
        approved={approved}
        entries={result?.entries ?? []}
        matches={matches}
        unconfigured={unconfiguredSecretMatches(result?.secrets ?? [], query)}
        empty={available.length === 0}
        connected={Boolean(result?.connected)}
        searching={Boolean(query.trim())}
        theme={theme}
        foreground={foreground}
        muted={muted}
        green={green}
        busy={busy}
        refreshing={refreshing}
        onApprove={approveOnce}
        onDismiss={() =>
          requested &&
          perform(async () => {
            const { denied } = await dismiss({ agentId, requestId: requested.id });
            setMessage(
              denied
                ? "Denied. No request was sent."
                : "This approval request is no longer pending.",
            );
            updateApprovals(await list({ agentId }));
          })
        }
        onRevoke={(secretId, action) =>
          perform(async () => {
            await remove({ agentId, secretId, action });
            updateApprovals(await list({ agentId }));
          })
        }
      />
      <Button
        title={showReceipts ? "Hide action receipts" : "Recent action receipts"}
        onPress={() => setShowReceipts(!showReceipts)}
      />
      {showReceipts && <RecentReceipts agentId={agentId} theme={theme} />}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}

interface TextColor {
  color: string;
}

function ActionRow({
  entry,
  requested,
  foreground,
  muted,
  green,
  disabled,
  onApprove,
}: {
  entry: Catalog["entries"][number];
  requested?: boolean;
  foreground: TextColor;
  muted: TextColor;
  green: string;
  disabled: boolean;
  onApprove(): void;
}) {
  const [details, setDetails] = useState(false);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: green, fontWeight: "600" }}>
        {requested ? "Requested: " : ""}
        {actionTitle(entry)}
      </Text>
      <Text style={muted}>{actionDescription(entry)}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        onPress={() => setDetails(!details)}
        style={{ minHeight: 32, justifyContent: "center" }}
      >
        <Text style={foreground}>{details ? "Hide action details" : "View action details"}</Text>
      </Pressable>
      {details && (
        <View style={{ gap: 4 }}>
          <Text selectable style={foreground}>
            {entry.action} · {entry.name} · {entry.auth}
          </Text>
          <Text selectable style={foreground}>
            {entry.method} {entry.url}
          </Text>
          {entry.binding && <Text style={foreground}>Worker binding: {entry.binding}</Text>}
          {entry.query && (
            <Text selectable style={foreground}>
              Configured search: {entry.query}
            </Text>
          )}
        </View>
      )}
      <ApprovalButton color={green} title="Approve once" disabled={disabled} onPress={onApprove} />
    </View>
  );
}

function Connection({
  theme,
  host,
  refreshing,
  loadError,
  onRetry,
  onConnected,
}: {
  theme: PluginButtonContentProps["theme"];
  host: PluginButtonContentProps["host"];
  refreshing: boolean;
  loadError: boolean;
  onRetry(): void;
  onConnected(): void;
}) {
  const foreground = { color: theme.colors.foreground };
  if (refreshing) return <Text style={foreground}>Loading Bitwarden…</Text>;
  return (
    <View style={{ gap: 8 }}>
      {loadError && (
        <>
          <Text style={foreground}>Could not read your Bitwarden connection.</Text>
          <Button title="Retry saved token" onPress={onRetry} />
        </>
      )}
      <MachineTokenForm theme={theme} host={host} onConnected={onConnected} />
    </View>
  );
}

function RequestedAction({
  requested,
  target,
  foreground,
  muted,
  green,
  busy,
  refreshing,
  onApprove,
  onDismiss,
}: {
  requested: NonNullable<z.output<typeof listApprovals.output>["request"]>;
  target: Catalog["entries"][number] | null | undefined;
  foreground: TextColor;
  muted: TextColor;
  green: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string): void;
  onDismiss(): void;
}) {
  return (
    <View style={{ gap: 4 }}>
      {target ? (
        <ActionRow
          entry={target}
          requested
          foreground={foreground}
          muted={muted}
          green={green}
          disabled={busy || refreshing}
          onApprove={() => onApprove(target, requested.id)}
          key={requested.id}
        />
      ) : (
        <Text style={muted}>Requested: {requested.action} · Not available for approval</Text>
      )}
      <Button title="Deny" disabled={busy} onPress={onDismiss} />
    </View>
  );
}

function ApprovedList({
  approved,
  entries,
  theme,
  foreground,
  busy,
  onRevoke,
}: {
  approved: Approved;
  entries: Catalog["entries"];
  theme: PluginButtonContentProps["theme"];
  foreground: TextColor;
  busy: boolean;
  onRevoke(secretId: string, action: string): void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={foreground}>
        Approved
      </Text>
      {approved.map(({ secretId, action, expiresAt, used, outcome }) => {
        const entry = entries.find((item) => item.action === action && item.secretId === secretId);
        const title = entry ? actionTitle(entry) : action;
        return (
          <View key={`${secretId}:${action}`} style={{ gap: 4 }}>
            <Text selectable style={foreground}>
              {title} · {approvalStatus({ used, outcome, expiresAt })}
            </Text>
            <ApprovalButton
              color={theme.colors.statusDanger}
              title={`Revoke ${title}`}
              disabled={busy}
              onPress={() => onRevoke(secretId, action)}
            />
          </View>
        );
      })}
    </View>
  );
}

function ActionLists({
  requested,
  target,
  approved,
  entries,
  matches,
  unconfigured,
  empty,
  connected,
  searching,
  theme,
  foreground,
  muted,
  green,
  busy,
  refreshing,
  onApprove,
  onDismiss,
  onRevoke,
}: {
  requested: z.output<typeof listApprovals.output>["request"];
  target: Catalog["entries"][number] | null | undefined;
  approved: Approved;
  entries: Catalog["entries"];

  matches: Catalog["entries"];
  unconfigured: Catalog["secrets"];
  empty: boolean;
  connected: boolean;
  searching: boolean;
  theme: PluginButtonContentProps["theme"];
  foreground: TextColor;
  muted: TextColor;
  green: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string): void;
  onDismiss(): void;
  onRevoke(secretId: string, action: string): void;
}) {
  if (!requested && approved.length === 0 && !connected) return null;
  return (
    <ScrollView
      style={{ maxHeight: 320 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 12 }}
    >
      {requested && (
        <RequestedAction
          requested={requested}
          target={target}
          foreground={foreground}
          muted={muted}
          green={green}
          busy={busy}
          refreshing={refreshing}
          onApprove={onApprove}
          onDismiss={onDismiss}
        />
      )}
      {matches.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={{ color: green }}>
            Approvable actions
          </Text>
          {matches.slice(0, 25).map((entry) => (
            <ActionRow
              key={entry.action}
              entry={entry}
              foreground={foreground}
              muted={muted}
              green={green}
              disabled={busy || refreshing}
              onApprove={() => onApprove(entry)}
            />
          ))}
        </View>
      )}
      {unconfigured.length > 0 ? (
        <UnconfiguredResults secrets={unconfigured} foreground={foreground} muted={muted} />
      ) : (
        connected &&
        empty && (
          <Text style={muted}>No approvable actions{searching ? " match this search" : ""}.</Text>
        )
      )}
      {approved.length > 0 && (
        <ApprovedList
          approved={approved}
          entries={entries}
          theme={theme}
          foreground={foreground}
          busy={busy}
          onRevoke={onRevoke}
        />
      )}
    </ScrollView>
  );
}

function UnconfiguredResults({
  secrets,
  foreground,
  muted,
}: {
  secrets: Catalog["secrets"];
  foreground: TextColor;
  muted: TextColor;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text accessibilityRole="header" style={foreground}>
        Secrets without an action ({secrets.length})
      </Text>
      <Text style={muted}>Accessible in Bitwarden. Configure an action to use them here.</Text>
      {secrets.slice(0, 25).map(({ secretId, name }) => (
        <Text key={secretId} style={foreground}>
          {name}
        </Text>
      ))}
      {secrets.length > 25 && (
        <Text style={muted}>Showing 25. Narrow your search to find more.</Text>
      )}
    </View>
  );
}
