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
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { Button, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import {
  approve,
  catalog,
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
import { appendServiceName } from "./service-draft.js";
import { ActionRow, type TextColor } from "./action-row.js";
import { AppSignIn } from "./app-sign-in.js";
import { OffButton, SecretRow } from "./secret-row.js";
import { ServiceOffer } from "./service-offer.js";
import { secretButtonRows } from "./secret-refs.js";
import { MachineTokenDialog } from "./token-form.js";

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
  const [showAppSignIn, setShowAppSignIn] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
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

  function perform(
    operation: () => Promise<void>,
    failure = "Bitwarden operation failed. Check the connection or refresh the list.",
  ) {
    setBusy(true);
    setMessage("");
    void operation()
      .catch(() => setMessage(failure))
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
          `Finish signing in to ${service} in the host browser, then select Sign in to ${service} again here to check the connection.`,
        );
      } else {
        setMessage(
          `Could not authenticate ${service} from this host. Check the OneCLI connection.`,
        );
      }
    }, "Could not start app sign-in. Check OneCLI settings on this Paseo host.");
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
      <Text accessibilityRole="header" style={[foreground, { fontWeight: "600" }]}>
        Secrets &amp; sign-in
      </Text>
      <PickerModes theme={theme} showAppSignIn={showAppSignIn} onChange={setShowAppSignIn} />
      {!showAppSignIn && (
        <BitwardenSearch
          theme={theme}
          host={host}
          refreshing={refreshing}
          loadError={loadError}
          onRetry={refreshSecrets}
          result={result}
          query={query}
          onQueryChange={setQuery}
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
        showAppSignIn={showAppSignIn}
        theme={theme}
        foreground={foreground}
        muted={muted}
        green={green}
        busy={busy}
        refreshing={refreshing}
        onApprove={approveOnce}
        onAddSecretName={addSecretName}
        credentialNames={credentialNames}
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
      {showAppSignIn && <AppSignIn theme={theme} busy={busy} onAuthenticate={launch} />}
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

function PickerModes({
  theme,
  showAppSignIn,
  onChange,
}: {
  theme: PluginButtonContentProps["theme"];
  showAppSignIn: boolean;
  onChange(value: boolean): void;
}) {
  const modes = [
    { label: "Search Bitwarden secrets", signIn: false },
    { label: "Sign in to apps", signIn: true },
  ];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {modes.map(({ label, signIn }) => {
        const selected = showAppSignIn === signIn;
        return (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(signIn)}
            style={{
              padding: 8,
              minHeight: 44,
              justifyContent: "center",
              borderWidth: 1,
              borderRadius: 8,
              borderColor: selected ? theme.colors.accent : theme.colors.border,
              backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
            }}
          >
            <Text style={{ color: theme.colors.foreground, fontWeight: selected ? "600" : "400" }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function BitwardenSearch({
  theme,
  host,
  refreshing,
  loadError,
  onRetry,
  result,
  query,
  onQueryChange,
}: {
  theme: PluginButtonContentProps["theme"];
  host: PluginButtonContentProps["host"];
  refreshing: boolean;
  loadError: boolean;
  onRetry(): Promise<void>;
  result: Catalog | null;
  query: string;
  onQueryChange(text: string): void;
}) {
  const muted = { color: theme.colors.foregroundMuted };
  return (
    <View style={{ gap: 8 }}>
      <Text style={muted}>
        Find Secrets Manager records by name or ID. Secret values are never shown in chat.
      </Text>
      {!result?.connected ? (
        <Connection
          theme={theme}
          host={host}
          refreshing={refreshing}
          loadError={loadError}
          onRetry={onRetry}
          onConnected={() => void onRetry()}
        />
      ) : (
        <>
          <Text style={muted}>
            {result.secrets.length} accessible {result.secrets.length === 1 ? "secret" : "secrets"}
          </Text>
          <TextInput
            accessibilityLabel="Search Bitwarden secrets by name or ID"
            placeholder="Search by secret name or ID"
            placeholderTextColor={theme.colors.foregroundMuted}
            value={query}
            onChangeText={onQueryChange}
            style={{
              color: theme.colors.foreground,
              padding: 8,
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: 8,
            }}
          />
        </>
      )}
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
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);
  if (refreshing) return <Text style={foreground}>Loading Bitwarden…</Text>;
  return (
    <View style={{ gap: 8 }}>
      {loadError && (
        <>
          <Text style={foreground}>Could not read your Bitwarden connection.</Text>
          <Button title="Retry connection" onPress={onRetry} />
        </>
      )}
      <Button title="Connect Bitwarden" onPress={() => setTokenDialogOpen(true)} />
      {tokenDialogOpen && (
        <MachineTokenDialog
          theme={theme}
          host={host}
          onClose={() => setTokenDialogOpen(false)}
          onConnected={() => {
            setTokenDialogOpen(false);
            onConnected();
          }}
        />
      )}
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
  showAppSignIn,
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
  showAppSignIn: boolean;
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
  onRevoke(selections: readonly Selection[]): void;
}) {
  const showSecrets = connected && !showAppSignIn;
  if (!requested && approved.length === 0 && !showSecrets) return null;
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
      {showSecrets && (
        <SecretButtons
          key={query}
          secrets={secrets}
          searching={Boolean(query.trim())}
          theme={theme}
          busy={busy || refreshing}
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
  onRevoke,
}: {
  secrets: SecretRows;
  searching: boolean;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onApprove(entry: Catalog["entries"][number]): void;
  onAddSecretName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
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
