// Native controls and the bounded picker rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import {
  useRpc,
  useSettings,
  useSubscription,
  type PluginComposer,
  type PluginButtonContentProps,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Button, Image, Text, View } from "react-native";
import type { z } from "zod";
import {
  approve,
  catalog,
  denyRequest,
  disconnectBitwarden,
  launchAuthentication,
  listApprovals,
  pendingRequests,
  revoke,
  type Selection,
} from "../shared/contracts.js";

import type { ActionInputs } from "../shared/action-inputs.js";
import { chatPreferences } from "../shared/preferences.js";
import { serviceNames, type LoginProvider } from "../shared/services.js";
import { actionTitle, approvalCopy, successfulApprovalLabel } from "./action-copy.js";
import { appendServiceName } from "./service-draft.js";
import { ActionRow, type TextColor } from "./action-row.js";
import { AppConnectionDialog, AppNextSteps } from "./app-connection-dialog.js";
import { AppSignIn } from "./app-sign-in.js";
import { setConnectionStatus } from "./connection-status.js";
import { DisconnectBitwarden } from "./disconnect-bitwarden.js";
import { OffButton, SecretRow } from "./secret-row.js";
import { SearchRow } from "./search-row.js";
import { ServiceOffer } from "./service-offer.js";
import { appendSecretId, secretButtonRows } from "./secret-refs.js";
import { signInSuiteLabels, type SignInSuite } from "./sign-in-apps.js";
import { suiteIcons } from "./sign-in-icons.js";
import { InlineMachineToken } from "./token-form.js";
import { vaultTheme } from "./vault-theme.js";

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
  theme: hostTheme,
  layout,
  host,
  findComposer,
  close,
}: PickerProps & { agentId: string }) {
  const theme = useMemo(() => vaultTheme(hostTheme), [hostTheme]);
  const authenticate = useRpc(launchAuthentication);
  const preferences = useSettings(chatPreferences);
  const [signedInApp, setSignedInApp] = useState<string | null>(null);
  const [serviceToPaste, setServiceToPaste] = useState<string | null>(null);
  const autoPaste = preferences.status === "ready" && preferences.values.autoPasteService;
  const load = useRpc(catalog);
  const list = useRpc(listApprovals);
  const grant = useRpc(approve);
  const remove = useRpc(revoke);
  const dismiss = useRpc(denyRequest);
  const disconnect = useRpc(disconnectBitwarden);
  const [result, setResult] = useState<Catalog | null>(null);
  const [approvals, setApprovals] = useState<Approved>([]);
  const [recentSecretIds, setRecentSecretIds] = useState<readonly string[]>([]);
  const [pending, setPending] = useState<z.output<typeof listApprovals.output>["request"]>(null);
  const updateApprovals = useCallback((current: z.output<typeof listApprovals.output>) => {
    setApprovals(current.approvals);
    setRecentSecretIds(current.recentSecretIds ?? []);
    setPending(current.request);
  }, []);
  const [query, setQuery] = useState("");
  const [servicesExpanded, setServicesExpanded] = useState(true);
  const [suite, setSuite] = useState<SignInSuite | null>(null);
  const [appQuery, setAppQuery] = useState("");
  function selectSuite(next: SignInSuite | null) {
    setAppQuery("");
    setSuite(next);
  }
  function toggleServices() {
    setServicesExpanded((expanded) => !expanded);
    selectSuite(null);
  }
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
  const connected = Boolean(result?.connected);
  const approved = approvals.filter(({ expiresAt }) => expiresAt > now);
  const requested = pending && pending.expiresAt > now ? pending : null;
  // A pending request stays visible while searching, without duplicating its row.
  const target = result?.entries.find(
    ({ action, revision }) => action === requested?.action && revision === requested?.revision,
  );
  const credentialNames = useMemo(
    () => new Map(result?.secrets.map(({ secretId, name }) => [secretId, name])),
    [result],
  );
  const secrets = result
    ? secretButtonRows(result, approved, requested?.action, query, recentSecretIds)
    : [];

  function signOut() {
    perform(async () => {
      await disconnect({ confirmed: true });
      setConnectionStatus(host.id, false);
      setResult(null);
      setApprovals([]);
      setPending(null);
      setRecentSecretIds([]);
      setQuery("");
      selectSuite(null);
      setServiceToPaste(null);
      setMessage("Bitwarden disconnected.");
    }, "Could not disconnect Bitwarden. Try again.");
  }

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

  function addSecretId(id: string) {
    const composer = findComposer(agentId);
    if (!composer) {
      setMessage("Could not find this chat’s draft.");
      return;
    }
    const next = appendSecretId(composer.prompt, id);
    if (next === null) return;
    try {
      composer.setPrompt(next);
    } catch {
      setMessage("Could not update this chat’s draft.");
      return;
    }
    close();
  }

  function offerService(service: string) {
    setServiceToPaste(autoPaste && pasteService(service) ? null : service);
  }

  function draftAppTask(text: string) {
    if (pasteService(text)) {
      setSignedInApp(null);
      close();
      return;
    }
    setMessage("Could not find this chat’s draft.");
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
        setSignedInApp(service);
      } else if (status === "consent_opened") {
        setMessage(
          `Finish signing in to ${service} in the host browser, then select ${service} again here to check the connection.`,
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

  function denyPending() {
    if (!requested) return;
    perform(async () => {
      const { denied } = await dismiss({ agentId, requestId: requested.id });
      setMessage(
        denied ? "Denied. No request was sent." : "This approval request is no longer pending.",
      );
      updateApprovals(await list({ agentId }));
    });
  }

  return (
    <View
      style={{
        gap: 12,
        maxHeight: 360,
        flexShrink: 1,
        minHeight: 0,
        width: layout.compact ? undefined : 360,
        maxWidth: "100%",
        backgroundColor: theme.colors.surface0,
        borderColor: theme.colors.border,
        borderWidth: 1,
        borderRadius: 14,
        padding: 12,
      }}
    >
      {signedInApp && (
        <AppConnectionDialog
          title={`${signedInApp} is signed in`}
          theme={theme}
          onClose={() => setSignedInApp(null)}
        >
          <AppNextSteps service={signedInApp} theme={theme} onDraft={draftAppTask} />
        </AppConnectionDialog>
      )}
      <ScrollView
        key={suite ?? "vault"}
        style={{ flexGrow: 0, flexShrink: 1, minHeight: 0 }}
        contentContainerStyle={{ gap: 12 }}
        keyboardShouldPersistTaps="handled"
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
            onApprove={approveOnce}
            onDismiss={denyPending}
            onAddSecretId={addSecretId}
            credentialNames={credentialNames}
            theme={theme}
          />
        )}
        <PickerDirectory
          suite={suite}
          appQuery={appQuery}
          theme={theme}
          busy={busy}
          onAuthenticate={launch}
          onDraft={draftAppTask}
        >
          <ActionLists
            approved={approved}
            entries={result?.entries ?? []}
            secrets={secrets}
            query={query}
            connected={connected}
            theme={theme}
            busy={busy}
            refreshing={refreshing}
            onApprove={approveOnce}
            onAddSecretId={addSecretId}
            credentialNames={credentialNames}
            onRevoke={turnOff}
          />
          {!connected && (
            <ConnectionStatus
              theme={theme}
              host={host}
              refreshing={refreshing}
              loadError={loadError}
              onRetry={refreshSecrets}
            />
          )}
        </PickerDirectory>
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
        {message ? (
          <Text accessibilityLiveRegion="polite" style={foreground}>
            {message}
          </Text>
        ) : null}
      </ScrollView>
      {/* The footer is a sibling, not an overlay: list scrolling cannot bury its controls. */}
      <View style={{ gap: 8, flexShrink: 0 }}>
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <ServiceTools
              theme={theme}
              expanded={servicesExpanded}
              onToggle={toggleServices}
              suite={suite}
              onChange={selectSuite}
              busy={busy}
              onAuthenticate={launch}
              onDraft={draftAppTask}
            />
          </View>
          <ConnectionControl
            connected={connected}
            theme={theme}
            disabled={busy || refreshing}
            onDisconnect={signOut}
          />
        </View>
        <PickerSearch
          theme={theme}
          suite={suite}
          connected={connected}
          query={query}
          appQuery={appQuery}
          onSecretsSearch={setQuery}
          onAppSearch={setAppQuery}
        >
          {autoPaste && (
            <StopAutoButton
              theme={theme}
              disabled={busy || preferences.saving}
              onPress={stopAuto}
            />
          )}
        </PickerSearch>
      </View>
    </View>
  );
}

function ConnectionControl({
  connected,
  ...props
}: Parameters<typeof DisconnectBitwarden>[0] & { connected: boolean }) {
  return connected ? <DisconnectBitwarden {...props} /> : null;
}

function PickerSearch({
  theme,
  suite,
  connected,
  query,
  appQuery,
  onSecretsSearch,
  onAppSearch,
  children,
}: {
  theme: PickerProps["theme"];
  suite: SignInSuite | null;
  connected: boolean;
  query: string;
  appQuery: string;
  onSecretsSearch(query: string): void;
  onAppSearch(query: string): void;
  children: ReactNode;
}) {
  if (suite) {
    return (
      <SearchRow
        key={suite}
        theme={theme}
        query={appQuery}
        onSearch={onAppSearch}
        placeholder={`Search ${signInSuiteLabels[suite]} apps`}
        maxLength={80}
      />
    );
  }
  if (!connected) return null;
  return (
    <SearchRow
      key="vault"
      theme={theme}
      query={query}
      onSearch={onSecretsSearch}
      placeholder="Search secrets by name or ID"
      label="Search Bitwarden secrets by name or ID"
    >
      {children}
    </SearchRow>
  );
}

function PickerDirectory({
  suite,
  appQuery,
  theme,
  busy,
  onAuthenticate,
  onDraft,
  children,
}: {
  suite: SignInSuite | null;
  appQuery: string;
  theme: PickerProps["theme"];
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
  onDraft(text: string): void;
  children: ReactNode;
}) {
  if (!suite) return children;
  return (
    <AppSignIn
      key={suite}
      suite={suite}
      query={appQuery}
      theme={theme}
      busy={busy}
      onAuthenticate={onAuthenticate}
      onDraft={onDraft}
    />
  );
}

function StopAutoButton({
  theme,
  disabled,
  onPress,
}: {
  theme: PluginButtonContentProps["theme"];
  disabled: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Stop automatically adding service names"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name="Unplug" size={20} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

function ServiceTools({
  theme,
  expanded,
  onToggle,
  suite,
  onChange,
  busy,
  onAuthenticate,
  onDraft,
}: {
  theme: PluginButtonContentProps["theme"];
  expanded: boolean;
  onToggle(): void;
  suite: SignInSuite | null;
  onChange(suite: SignInSuite | null): void;
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
  onDraft(text: string): void;
}) {
  const { colors } = theme;
  const modes = [
    { label: "Google", target: "google" },
    { label: "Microsoft", target: "microsoft" },
    { label: "More", target: "other" },
  ] as const;
  return (
    <View style={{ gap: 6, flexShrink: 0 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={suite ? "Collapse app sign-in and return to secrets" : "App sign-in"}
          accessibilityState={{ expanded }}
          onPress={onToggle}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingHorizontal: 8,
            minWidth: 44,
            minHeight: 44,
            borderWidth: 1,
            borderRadius: 8,
            borderColor: colors.border,
            backgroundColor: pressed ? colors.surface2 : colors.surface1,
          })}
        >
          <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={20} color={colors.foreground} />
          {!expanded && <Text style={{ color: colors.foreground }}>App sign-in</Text>}
        </Pressable>
        <View style={{ display: expanded ? "flex" : "none", flex: 1, minWidth: 0 }}>
          <AppSignIn
            suite="other"
            theme={theme}
            busy={busy}
            onAuthenticate={onAuthenticate}
            onDraft={onDraft}
            toolbarControls={
              <>
                {modes.map(({ label, target }) => {
                  const selected = suite === target;
                  return (
                    <Pressable
                      key={label}
                      accessibilityLabel={
                        target === "other" ? "Browse more apps" : `Browse ${label} apps`
                      }
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => onChange(selected ? null : target)}
                      style={{
                        width: 44,
                        flexShrink: 0,
                        minHeight: 44,
                        alignItems: "center",
                        justifyContent: "center",
                        borderWidth: 1,
                        borderRadius: 8,
                        borderColor: selected ? theme.colors.accent : theme.colors.border,
                        backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
                      }}
                    >
                      {target === "other" ? (
                        <Icon name="AppWindow" size={21} color={colors.foreground} />
                      ) : (
                        <Image
                          accessible={false}
                          source={{ uri: suiteIcons[target] }}
                          style={{ width: 23, height: 23 }}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </>
            }
          />
        </View>
      </View>
    </View>
  );
}

function ConnectionStatus({
  theme,
  host,
  refreshing,
  loadError,
  onRetry,
}: {
  theme: PickerProps["theme"];
  host: PickerProps["host"];
  refreshing: boolean;
  loadError: boolean;
  onRetry(): void;
}) {
  const foreground = { color: theme.colors.foreground };
  if (refreshing)
    return (
      <Text accessibilityLiveRegion="polite" style={foreground}>
        Loading Your Bitwarden Secrets
      </Text>
    );
  return (
    <View style={{ gap: 8 }}>
      {loadError && (
        <>
          <Text style={foreground}>Could not read your Bitwarden connection.</Text>
          <Button title="Retry connection" onPress={onRetry} />
        </>
      )}
      <InlineMachineToken theme={theme} host={host} onConnected={onRetry} />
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
  onAddSecretId,
  credentialNames,
  theme,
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
  onAddSecretId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  theme: PluginButtonContentProps["theme"];
}) {
  const copy = target && approvalCopy(target);
  return (
    <View
      style={{
        gap: 6,
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      }}
    >
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={{ color: theme.colors.accent, fontWeight: "700" }}
      >
        {copy?.title ?? "Approval unavailable"}
      </Text>
      <Text style={muted}>Once, in this chat only. {copy?.note}</Text>
      {target ? (
        <ActionRow
          entry={target}
          requested
          requestedQuery={requested.inputs?.query}
          expiresAt={requested.expiresAt}
          foreground={foreground}
          muted={muted}
          green={green}
          disabled={busy || refreshing}
          onApprove={() => onApprove(target, requested.id, requested.inputs)}
          onDeny={onDismiss}
          onAddId={onAddSecretId}
          credentialNames={credentialNames}
          linkColor={theme.colors.accent}
          key={requested.id}
        />
      ) : (
        <>
          <Text style={muted}>This action is no longer available to approve.</Text>
          <Button title="Deny" disabled={busy} onPress={onDismiss} />
        </>
      )}
    </View>
  );
}

function ApprovedList({
  approved,
  entries,
  credentialNames,
  theme,
  busy,
  onRevoke,
}: {
  approved: Approved;
  entries: Catalog["entries"];
  credentialNames: ReadonlyMap<string, string>;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onRevoke(selections: readonly Selection[]): void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {approved.map(({ secretId, action, expiresAt, used, outcome }) => {
        const entry = entries.find((item) => item.action === action && item.secretId === secretId);
        const name = entry?.name || credentialNames.get(secretId) || "Unnamed secret";
        const success = successfulApprovalLabel(name, used === true, outcome);
        const title = success ?? `${name} · ${action}`;
        return (
          <View
            key={`${secretId}:${action}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <View style={{ flex: 1 }}>
              <Text
                selectable
                style={{
                  color: used && !success ? theme.colors.foreground : theme.colors.statusSuccess,
                }}
              >
                {title}
              </Text>
              {!success && (
                <Text style={{ color: theme.colors.foregroundMuted }}>
                  {approvalStatus({ used, outcome, expiresAt })}
                </Text>
              )}
            </View>
            {used ? (
              <Button
                title={outcome === "in-flight" ? "Cancel" : "Dismiss result"}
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
  approved,
  entries,
  secrets,
  query,
  connected,
  theme,
  busy,
  refreshing,
  onApprove,
  onAddSecretId,
  credentialNames,
  onRevoke,
}: {
  approved: Approved;
  entries: Catalog["entries"];

  secrets: SecretRows;
  query: string;
  connected: boolean;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string, inputs?: ActionInputs): void;
  onAddSecretId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onRevoke(selections: readonly Selection[]): void;
}) {
  if (approved.length === 0 && !connected) return null;
  return (
    <View style={{ gap: 12 }}>
      {approved.length > 0 && (
        <ApprovedList
          approved={approved}
          entries={entries}
          credentialNames={credentialNames}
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
          onApprove={onApprove}
          onAddSecretId={onAddSecretId}
          credentialNames={credentialNames}
          onRevoke={onRevoke}
        />
      )}
    </View>
  );
}

function SecretButtons({
  secrets,
  searching,
  theme,
  busy,
  onApprove,
  onAddSecretId,
  credentialNames,
  onRevoke,
}: {
  secrets: SecretRows;
  searching: boolean;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onApprove(entry: Catalog["entries"][number]): void;
  onAddSecretId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onRevoke(selections: readonly Selection[]): void;
}) {
  const [limit, setLimit] = useState(pageSize);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const muted = { color: theme.colors.foregroundMuted };
  return (
    <View style={{ gap: 4 }}>
      {!secrets.length && (
        <Text accessibilityLiveRegion="polite" style={muted}>
          {searching
            ? "No matching secrets. Try a different name or ID."
            : "No accessible secrets in this Bitwarden connection."}
        </Text>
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
          onAddId={onAddSecretId}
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
