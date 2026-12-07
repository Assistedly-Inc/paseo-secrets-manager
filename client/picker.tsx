// Native controls and the bounded picker rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import {
  useRpc,
  useSettings,
  useSubscription,
  type PluginComposer,
  type PluginButtonContentProps,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { Button, Text, View } from "react-native";
import type { z } from "zod";
import {
  approve,
  catalog,
  connectBitwarden,
  denyRequest,
  launchAuthentication,
  listApprovals,
  pendingRequests,
  revoke,
  type Selection,
} from "../shared/contracts.js";

import type { ActionInputs } from "../shared/action-inputs.js";
import { chatPreferences } from "../shared/preferences.js";
import { serviceNames, type LoginProvider } from "../shared/services.js";
import { actionTitle } from "./action-copy.js";
import {
  connectOnHost,
  connectionCheckFailed,
  connectionSetupRequired,
  connectionPrompt,
} from "./connection-copy.js";
import { setConnectionStatus } from "./connection-status.js";
import { appendServiceName } from "./service-draft.js";
import { ActionRow, type TextColor } from "./action-row.js";
import { OffButton, SecretRow } from "./secret-row.js";
import { ServiceOffer } from "./service-offer.js";
import { secretButtonRows } from "./secret-refs.js";

type Catalog = z.output<typeof catalog.output>;
type Approved = z.output<typeof listApprovals.output>["approvals"];
type SecretRows = ReturnType<
  typeof secretButtonRows<Catalog["entries"][number], Catalog["secrets"][number]>
>;
const pageSize = 25;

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

type PickerProps = PluginButtonContentProps & {
  findComposer(agentId: string): PluginComposer | undefined;
};

export function BitwardenPicker(props: PickerProps) {
  return props.context === "agent" ? (
    <Picker key={`${props.host.id}:${props.agentId}`} {...props} />
  ) : null;
}

function Picker({
  agentId,
  theme,
  layout,
  host,
  findComposer,
  close,
}: PickerProps & { agentId: string }) {
  const authenticate = useRpc(launchAuthentication);
  const preferences = useSettings(chatPreferences);
  const [serviceToPaste, setServiceToPaste] = useState<string | null>(null);
  const autoPaste = preferences.status === "ready" && preferences.values.autoPasteService;
  const load = useRpc(catalog);
  const connect = useRpc(connectBitwarden);
  const hostId = host.id;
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
  const [setupOpen, setSetupOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(Date.now);
  // Refresh immediately when a request arrives, with polling as a fallback.
  const [requestNotice, setRequestNotice] = useState(false);
  useSubscription(pendingRequests, {}, ({ agentIds }) => {
    setRequestNotice(agentIds.includes(agentId));
  });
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
  }, [agentId, list, requestNotice, updateApprovals]);

  function perform(operation: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    void operation()
      .catch(() =>
        setMessage("Bitwarden operation failed. Check the connection or refresh the list."),
      )
      .finally(() => setBusy(false));
  }
  const refreshSecrets = useCallback(
    async (shouldConnect = false) => {
      setRefreshing(true);
      setLoadError(false);
      setMessage("");
      try {
        if (shouldConnect) {
          const status = await connectOnHost(connect, () => setSetupOpen(true));
          if (status === "cancelled") {
            setMessage("Bitwarden setup canceled. No token was saved.");
            return;
          }
          if (status === "unavailable") throw new Error(connectionCheckFailed);
          if (status === "setup_required") {
            setResult(null);
            setConnectionStatus(hostId, false);
            return;
          }
        }
        const current = await load({});
        setResult(current);
        setConnectionStatus(hostId, current.connected);
      } catch {
        setResult(null);
        setLoadError(true);
        setConnectionStatus(hostId, false);
      } finally {
        setSetupOpen(false);
        setRefreshing(false);
      }
    },
    [connect, hostId, load],
  );
  useEffect(() => {
    void refreshSecrets();
  }, [refreshSecrets]);

  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const green = theme.colors.statusSuccess;
  const approved = approvals.filter(({ expiresAt }) => expiresAt > now);
  const requested = pending && pending.expiresAt > now ? pending : null;
  // A pending request stays visible while searching, without duplicating its row.
  const target =
    requested &&
    result &&
    result.entries.find(
      ({ action, revision }) => action === requested.action && revision === requested.revision,
    );
  const credentialNames = useMemo(
    () => new Map(result?.secrets.map(({ secretId, name }) => [secretId, name])),
    [result],
  );
  const secrets = result ? secretButtonRows(result, approved, requested?.action, query) : [];

  function turnOff(selections: readonly Selection[]) {
    perform(async () => {
      const results = await Promise.allSettled(
        selections.map(({ secretId, action }) => remove({ agentId, secretId, action })),
      );
      updateApprovals(await list({ agentId }));
      if (results.some(({ status }) => status === "rejected")) {
        setMessage("Could not turn off every approval. Review the remaining active actions.");
      }
    });
  }

  function pasteService(service: string) {
    const composer = findComposer(agentId);
    if (!composer) return false;
    composer.setPrompt(appendServiceName(composer.prompt, service));
    return true;
  }

  function addSecretName(name: string) {
    const composer = findComposer(agentId);
    if (!composer) {
      setMessage("Could not find this chat’s draft.");
      return;
    }
    if (!name.trim()) return;
    try {
      composer.setPrompt(appendServiceName(composer.prompt, name));
    } catch {
      setMessage("Could not update this chat’s draft.");
      return;
    }
    close();
  }

  function offerService(service: string) {
    setServiceToPaste(autoPaste && pasteService(service) ? null : service);
  }

  function addService(service: string, remember: boolean) {
    if (!pasteService(service)) {
      setMessage("Could not find this chat’s draft.");
      return;
    }
    setServiceToPaste(null);
    if (!remember || preferences.status !== "ready") return;
    void preferences.save({ autoPasteService: true }, preferences.revision).then((saved) => {
      if (!saved) setMessage("Name added. Could not save your preference.");
      return undefined;
    });
  }

  function stopAuto() {
    if (preferences.status !== "ready") return;
    void preferences.save({ autoPasteService: false }, preferences.revision).then((saved) => {
      if (!saved) setMessage("Could not turn off automatic insertion.");
      return undefined;
    });
  }

  function launch(provider: LoginProvider) {
    perform(async () => {
      const service = serviceNames[provider];
      const { status } = await authenticate({ provider });
      if (status === "already_connected") {
        setMessage(`${service} is connected. This does not grant chat access.`);
        offerService(service);
      } else if (status === "consent_opened") {
        setMessage(
          `Finish signing in to ${service} in the host browser, then use its Authenticate button again to confirm the connection.`,
        );
      } else {
        setMessage(
          `Could not authenticate ${service} from this host. Check the OneCLI connection.`,
        );
      }
    });
  }

  function approveOnce(
    entry: Catalog["entries"][number],
    requestId?: string,
    inputs?: ActionInputs,
  ) {
    const { secretId, action, revision } = entry;
    perform(async () => {
      await grant({
        agentId,
        secretId,
        action,
        revision,
        ...(requestId ? { requestId } : {}),
        ...(inputs ? { inputs } : {}),
      });
      setMessage(
        requestId
          ? "Approved. Running the requested action."
          : "Approved for one use in this chat.",
      );
      offerService(actionTitle(entry));
      await list({ agentId })
        .then(updateApprovals)
        .catch(() => undefined);
    });
  }

  return (
    <View style={{ gap: 10, width: layout.compact ? undefined : 360, maxWidth: "100%" }}>
      {result?.connected ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Icon name="Lock" color={theme.colors.foregroundMuted} size={16} />
          </View>
          <TextInput
            accessibilityLabel={secretSearchLabel(result.secrets.length)}
            placeholder={secretSearchLabel(result.secrets.length)}
            placeholderTextColor={theme.colors.foregroundMuted}
            value={query}
            onChangeText={setQuery}
            style={[
              foreground,
              {
                flex: 1,
                minWidth: 0,
                padding: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 8,
              },
            ]}
          />
        </View>
      ) : (
        <Connection
          theme={theme}
          refreshing={refreshing}
          loadError={loadError}
          setupOpen={setupOpen}
          onRetry={() => void refreshSecrets(true)}
        />
      )}
      <ActionLists
        requested={requested}
        target={target}
        approved={approved}
        entries={result?.entries ?? []}
        secrets={secrets}
        query={query}
        connected={Boolean(result?.connected)}
        theme={theme}
        foreground={foreground}
        muted={muted}
        green={green}
        busy={busy}
        refreshing={refreshing}
        onApprove={approveOnce}
        onAddSecretName={addSecretName}
        credentialNames={credentialNames}
        onAuthenticate={launch}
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
        onRevoke={turnOff}
      />
      {serviceToPaste && (
        <ServiceOffer
          service={serviceToPaste}
          busy={busy}
          canRemember={preferences.status === "ready"}
          theme={theme}
          onAdd={(remember) => addService(serviceToPaste, remember)}
          onDismiss={() => setServiceToPaste(null)}
        />
      )}
      {autoPaste && (
        <Button
          title="Stop automatically adding service names"
          disabled={busy || preferences.saving}
          onPress={stopAuto}
        />
      )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}

function secretSearchLabel(count: number) {
  return `Search ${count} Bitwarden ${count === 1 ? "secret" : "secrets"} by name or ID`;
}

function Connection({
  theme,
  refreshing,
  loadError,
  setupOpen,
  onRetry,
}: {
  theme: PluginButtonContentProps["theme"];
  refreshing: boolean;
  loadError: boolean;
  setupOpen: boolean;
  onRetry(): void;
}) {
  const foreground = { color: theme.colors.foreground };
  let status = connectionSetupRequired;
  if (setupOpen) status = connectionPrompt;
  else if (refreshing) status = "Connecting to Bitwarden…";
  else if (loadError) status = connectionCheckFailed;
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityLiveRegion="polite" style={foreground}>
        {status}
      </Text>
      <Button title="Connect Bitwarden" disabled={refreshing} onPress={onRetry} />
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
  onAddSecretName,
  credentialNames,
  linkColor,
}: {
  requested: NonNullable<z.output<typeof listApprovals.output>["request"]>;
  target: Catalog["entries"][number] | null | undefined;
  foreground: TextColor;
  muted: TextColor;
  green: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string, inputs?: ActionInputs): void;
  onDismiss(): void;
  onAddSecretName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
  linkColor: string;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text accessibilityLiveRegion="polite" style={foreground}>
        Approval needed by {new Date(requested.expiresAt).toLocaleTimeString()}
      </Text>
      {target ? (
        <ActionRow
          entry={target}
          requested
          requestedQuery={requested.inputs?.query}
          foreground={foreground}
          muted={muted}
          green={green}
          disabled={busy || refreshing}
          onApprove={() => onApprove(target, requested.id, requested.inputs)}
          onAddName={onAddSecretName}
          credentialNames={credentialNames}
          linkColor={linkColor}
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
  busy,
  onRevoke,
}: {
  approved: Approved;
  entries: Catalog["entries"];
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onRevoke(selections: readonly Selection[]): void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={{ color: theme.colors.foreground }}>
        Approved
      </Text>
      {approved.map(({ secretId, action, expiresAt, used, outcome }) => {
        const entry = entries.find((item) => item.action === action && item.secretId === secretId);
        const title = entry ? `${entry.name || "Unnamed secret"} · ${action}` : action;
        return (
          <View
            key={`${secretId}:${action}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <View style={{ flex: 1 }}>
              <Text
                selectable
                style={{ color: used ? theme.colors.foreground : theme.colors.statusSuccess }}
              >
                {title}
              </Text>
              <Text style={{ color: theme.colors.foregroundMuted }}>
                {approvalStatus({ used, outcome, expiresAt })}
              </Text>
            </View>
            {used ? (
              <Button
                title={outcome === "in-flight" ? "Cancel" : "Clear"}
                disabled={busy}
                onPress={() => onRevoke([{ secretId, action }])}
              />
            ) : (
              <OffButton
                label={title}
                theme={theme}
                disabled={busy}
                onPress={() => onRevoke([{ secretId, action }])}
              />
            )}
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
  secrets,
  query,
  connected,
  theme,
  foreground,
  muted,
  green,
  busy,
  refreshing,
  onApprove,
  onAddSecretName,
  credentialNames,
  onAuthenticate,
  onDismiss,
  onRevoke,
}: {
  requested: z.output<typeof listApprovals.output>["request"];
  target: Catalog["entries"][number] | null | undefined;
  approved: Approved;
  entries: Catalog["entries"];

  secrets: SecretRows;
  query: string;
  connected: boolean;
  theme: PluginButtonContentProps["theme"];
  foreground: TextColor;
  muted: TextColor;
  green: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string, inputs?: ActionInputs): void;
  onAddSecretName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onDismiss(): void;
  onAuthenticate(provider: LoginProvider): void;
  onRevoke(selections: readonly Selection[]): void;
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
          onAddSecretName={onAddSecretName}
          credentialNames={credentialNames}
          linkColor={theme.colors.accent}
        />
      )}
      {approved.length > 0 && (
        <ApprovedList
          approved={approved}
          entries={entries}
          theme={theme}
          busy={busy}
          onRevoke={onRevoke}
        />
      )}
      {connected && (
        <SecretButtons
          key={query}
          secrets={secrets}
          searching={Boolean(query.trim())}
          theme={theme}
          busy={busy || refreshing}
          onAuthenticate={onAuthenticate}
          onApprove={onApprove}
          onAddSecretName={onAddSecretName}
          credentialNames={credentialNames}
          onRevoke={onRevoke}
        />
      )}
    </ScrollView>
  );
}

function SecretButtons({
  secrets,
  searching,
  theme,
  busy,
  onApprove,
  onAddSecretName,
  credentialNames,
  onAuthenticate,
  onRevoke,
}: {
  secrets: SecretRows;
  searching: boolean;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onApprove(entry: Catalog["entries"][number]): void;
  onAddSecretName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onAuthenticate(provider: LoginProvider): void;
  onRevoke(selections: readonly Selection[]): void;
}) {
  const [limit, setLimit] = useState(pageSize);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const muted = { color: theme.colors.foregroundMuted };
  return (
    <View style={{ gap: 8 }}>
      {!secrets.length && (
        <Text style={muted}>{searching ? "No matching secrets." : "No accessible secrets."}</Text>
      )}
      {secrets.slice(0, limit).map((row) => (
        <SecretRow
          key={row.secret.secretId}
          row={row}
          theme={theme}
          busy={busy}
          expanded={row.secret.secretId === expandedId}
          onToggle={() =>
            setExpandedId(row.secret.secretId === expandedId ? null : row.secret.secretId)
          }
          onApprove={onApprove}
          onAuthenticate={onAuthenticate}
          onAddName={onAddSecretName}
          credentialNames={credentialNames}
          onRevoke={() => onRevoke(row.active)}
        />
      ))}
      {secrets.length > limit && (
        <Button title="Show more secrets" onPress={() => setLimit(limit + pageSize)} />
      )}
    </View>
  );
}
