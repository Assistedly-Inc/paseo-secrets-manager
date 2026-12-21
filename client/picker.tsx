// Native controls and the bounded picker rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import {
  useRpc,
  useSubscription,
  type PluginComposer,
  type PluginButtonContentProps,
} from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { Button, Image, Pressable, Text, View } from "react-native";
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
import { serviceNames, type LoginProvider } from "../shared/services.js";
import { ActionRow, type TextColor } from "./action-row.js";
import { ApprovalDecisions } from "./approval-decisions.js";
import { firstActionStep, guidedApprovalFailed } from "./first-action-copy.js";
import { FirstActionHelp } from "./first-action-help.js";
import { lightPanelTheme } from "./light-panel.js";
import { FirstActionGuide } from "./first-action-guide.js";
import { AppSignIn } from "./app-sign-in.js";
import { OffButton, SecretRow } from "./secret-row.js";
import { SpreadsheetShortcut } from "./spreadsheet-browser.js";
import { OnePasswordReview } from "./onepassword-review.js";
import { SpreadsheetReview } from "./spreadsheet-review.js";
import { SecretIdLink } from "./secret-id-link.js";
import { appendSecretId, secretButtonRows } from "./secret-refs.js";
import type { SignInSuite } from "./sign-in-apps.js";
import { suiteIcons } from "./sign-in-icons.js";
import { InlineMachineTokenForm } from "./token-form.js";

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
    <Picker
      key={`${props.host.id}:${props.agentId}`}
      {...props}
      theme={lightPanelTheme(props.theme)}
    />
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
  const [approvedId, setApprovedId] = useState<string | null>(null);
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
  const [suite, setSuite] = useState<SignInSuite | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [editingToken, setEditingToken] = useState(false);
  const showAppSignIn = suite !== null;
  const [refreshing, setRefreshing] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [guidedApproval, setGuidedApproval] =
    useState<Parameters<typeof guidedApprovalFailed>[0]>(null);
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
    setApprovedId(null);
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
  const approvalAccent = theme.colors.accent;
  const { connected = false, entries = [], secrets: records = [] } = result ?? {};
  const approved = approvals.filter(({ expiresAt }) => expiresAt > now);
  const requested = pending && pending.expiresAt > now ? pending : null;
  // A pending request stays visible while searching, without duplicating its row.
  const target =
    requested &&
    entries.find(
      ({ action, revision }) => action === requested.action && revision === requested.revision,
    );
  const firecrawlApproved = approved.some(({ action, secretId }) =>
    entries.some(
      (entry) =>
        entry.action === action && entry.secretId === secretId && entry.auth === "firecrawl-search",
    ),
  );
  const credentialNames = useMemo(
    () => new Map(result?.secrets.map(({ secretId, name }) => [secretId, name])),
    [result],
  );
  const secrets =
    result && query.trim() ? secretButtonRows(result, approved, requested?.action, query) : [];
  const firstEntry = entries.find(
    ({ auth, queryFromRequest }) => auth === "firecrawl-search" && queryFromRequest,
  );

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

  function addSecretId(id: string) {
    const composer = findComposer(agentId);
    if (!composer) {
      setMessage("Could not find this chat’s draft.");
      return;
    }
    const next = appendSecretId(composer.prompt, id);
    if (next === null) {
      setMessage("No valid Bitwarden record ID is available.");
      return;
    }
    try {
      composer.setPrompt(next);
    } catch {
      setMessage("Could not update this chat’s draft.");
      return;
    }
    close();
  }

  function draftFirstSecretId() {
    if (!firstEntry) {
      setMessage("No valid Bitwarden record ID is available for the first action.");
      return;
    }
    addSecretId(firstEntry.secretId);
  }
  function launch(provider: LoginProvider) {
    perform(async () => {
      const service = serviceNames[provider];
      const { status } = await authenticate({ provider });
      if (status === "already_connected") {
        setMessage(`${service} is connected. This does not grant chat access.`);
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
    const guided = Boolean(requestId) && entry === firstEntry;
    setGuidedApproval(null);
    perform(async () => {
      try {
        const { expiresAt } = await grant({
          agentId,
          secretId,
          action,
          revision,
          ...(requestId ? { requestId } : {}),
          ...(inputs ? { inputs } : {}),
        });
        if (guided) setGuidedApproval({ secretId, action, expiresAt });
      } catch (error) {
        if (guided) setGuidedApproval("rejected");
        throw error;
      }
      if (entry.auth !== "firecrawl-search") {
        setMessage(
          requestId
            ? "Approved. Running the requested action."
            : "Approved for one use in this chat.",
        );
        setApprovedId(secretId);
      }
      await list({ agentId })
        .then(updateApprovals)
        .catch(() => undefined);
    });
  }

  return (
    <View
      style={{
        gap: 10,
        width: layout.compact ? undefined : 360,
        maxWidth: "100%",
        backgroundColor: theme.colors.surface0,
        borderRadius: 12,
        padding: 10,
      }}
    >
      <OnePasswordReview agentId={agentId} theme={theme} now={now} />
      {editingToken ? (
        <InlineMachineTokenForm
          theme={theme}
          host={host}
          onClose={() => setEditingToken(false)}
          onConnected={() => {
            setEditingToken(false);
            void refreshSecrets();
          }}
        />
      ) : (
        <>
          <View
            style={{
              borderLeftWidth: 3,
              borderLeftColor: theme.colors.accent,
              borderRadius: 6,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <Text
              accessibilityRole="header"
              style={[foreground, { fontSize: 22, lineHeight: 27, fontWeight: "700" }]}
            >
              Passwords & Secrets Vault
            </Text>
          </View>
          <SpreadsheetReview agentId={agentId} theme={theme} now={now} />
          <BitwardenSearch
            appSignIn={showAppSignIn}
            target={target}
            firecrawlApproved={firecrawlApproved}
            theme={theme}
            refreshing={refreshing}
            loadError={loadError}
            connected={connected}
          />
          {
            <ActionLists
              requested={requested}
              target={target}
              approved={approved}
              entries={entries}
              secrets={secrets}
              query={query}
              connected={connected}
              showAppSignIn={showAppSignIn}
              firecrawlApproved={firecrawlApproved}
              guideStep={firstActionStep({ connected, refreshing, loadError, entries })}
              onDraftSearch={draftFirstSecretId}
              theme={theme}
              foreground={foreground}
              muted={muted}
              approvalAccent={approvalAccent}
              busy={busy}
              refreshing={refreshing}
              onApprove={approveOnce}
              onAddSecretId={addSecretId}
              credentialNames={credentialNames}
              onDismiss={() =>
                requested &&
                perform(async () => {
                  setGuidedApproval(null);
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
          }
          {suite && (
            <View key={suite} style={{ gap: 8 }}>
              <SpreadsheetShortcut suite={suite} agentId={agentId} theme={theme} />
              <AppSignIn suite={suite} theme={theme} busy={busy} onAuthenticate={launch} />
            </View>
          )}
          {approvedId && (
            <SecretIdLink
              id={approvedId}
              color={theme.colors.accent}
              disabled={busy}
              onAddId={addSecretId}
            />
          )}
          {message ? (
            <Text accessibilityLiveRegion="polite" style={foreground}>
              {message}
            </Text>
          ) : null}
          {!showAppSignIn && guidedApprovalFailed(guidedApproval, approved) && (
            <FirstActionHelp theme={theme} onDismiss={() => setGuidedApproval(null)} />
          )}
          {moreOpen && (
            <View style={{ height: 44, zIndex: 1 }}>
              <AppSignIn
                suite="other"
                theme={theme}
                busy={busy}
                onAuthenticate={launch}
                iconStrip
              />
            </View>
          )}
          <PickerModes
            theme={theme}
            suite={suite}
            onChange={setSuite}
            secretCount={connected ? records.length : null}
            query={query}
            onQueryChange={setQuery}
            refreshing={refreshing}
            onConnect={() => {
              setMoreOpen(false);
              setEditingToken(true);
            }}
            moreOpen={moreOpen}
            onMoreChange={setMoreOpen}
          />
        </>
      )}
    </View>
  );
}

function PickerModes({
  theme,
  suite,
  onChange,
  secretCount,
  query,
  onQueryChange,
  refreshing,
  onConnect,
  moreOpen,
  onMoreChange,
}: {
  theme: PluginButtonContentProps["theme"];
  suite: SignInSuite | null;
  onChange(suite: SignInSuite | null): void;
  secretCount: number | null;
  query: string;
  onQueryChange(text: string): void;
  refreshing: boolean;
  onConnect(): void;
  moreOpen: boolean;
  onMoreChange(open: boolean): void;
}) {
  const showConnect = !refreshing && secretCount === null;
  const modes = [
    { label: "Google", target: "google" },
    { label: "Microsoft", target: "microsoft" },
  ] as const;
  return (
    <View style={{ gap: 8, width: "100%", maxWidth: "100%", minWidth: 0 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          paddingLeft: 12,
          width: "100%",
          maxWidth: "100%",
          minWidth: 0,
        }}
      >
        {secretCount !== null && (
          <TextInput
            autoFocus
            accessibilityLabel="Search Bitwarden secrets by name or ID"
            placeholder={`Search ${secretCount} Secrets`}
            placeholderTextColor={theme.colors.foregroundMuted}
            value={query}
            onFocus={() => {
              onMoreChange(false);
              onChange(null);
            }}
            onChangeText={onQueryChange}
            style={{
              flex: 1,
              minWidth: 108,
              minHeight: 40,
              paddingHorizontal: 8,
              color: theme.colors.foreground,
              borderWidth: 1,
              borderRadius: 8,
              borderColor: suite === null ? theme.colors.accent : theme.colors.border,
              backgroundColor: suite === null ? theme.colors.surface2 : theme.colors.surface1,
            }}
          />
        )}
        {showConnect && (
          <Pressable
            accessibilityLabel="Connect Bitwarden"
            accessibilityRole="button"
            onPress={onConnect}
            style={{
              paddingHorizontal: 8,
              minWidth: 40,
              minHeight: 40,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderRadius: 8,
              borderColor: theme.colors.accent,
              backgroundColor: theme.colors.accent,
            }}
          >
            <Text style={{ color: theme.colors.accentForeground, fontWeight: "400" }}>
              Connect Bitwarden
            </Text>
          </Pressable>
        )}
        {modes.map(({ label, target }) => {
          const selected = suite === target;
          return (
            <Pressable
              key={label}
              accessibilityLabel={`Sign in to ${label} apps`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                onMoreChange(false);
                onChange(target);
              }}
              style={{
                paddingHorizontal: 8,
                minWidth: 40,
                minHeight: 40,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
                borderRadius: 8,
                borderColor: selected ? theme.colors.accent : theme.colors.border,
                backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
              }}
            >
              <Image
                accessible={false}
                source={{ uri: suiteIcons[target] }}
                style={{ width: 23, height: 23 }}
              />
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="More sign-in services"
          accessibilityState={{ expanded: moreOpen }}
          onPress={() => onMoreChange(!moreOpen)}
          style={{
            width: 40,
            height: 40,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderRadius: 8,
            borderColor: moreOpen ? theme.colors.accent : theme.colors.border,
            backgroundColor: moreOpen ? theme.colors.surface2 : theme.colors.surface1,
          }}
        >
          <Icon
            name={moreOpen ? "ChevronDown" : "ChevronUp"}
            size={20}
            color={theme.colors.foreground}
          />
        </Pressable>
      </View>
    </View>
  );
}

function BitwardenSearch({
  appSignIn,
  target,
  firecrawlApproved,
  theme,
  refreshing,
  loadError,
  connected,
}: {
  appSignIn: boolean;
  target: Catalog["entries"][number] | null | undefined;
  firecrawlApproved: boolean;
  theme: PluginButtonContentProps["theme"];
  refreshing: boolean;
  loadError: boolean;
  connected: boolean;
}) {
  if (appSignIn || target?.auth === "firecrawl-search" || firecrawlApproved) return null;
  const muted = { color: theme.colors.foregroundMuted };
  return (
    <View style={{ gap: 8 }}>
      {connected && <Text style={muted}>Search by name or ID to find a secret.</Text>}
      {!connected && (
        <ConnectionStatus
          foreground={{ color: theme.colors.foreground }}
          refreshing={refreshing}
          loadError={loadError}
        />
      )}
    </View>
  );
}

function ConnectionStatus({
  foreground,
  refreshing,
  loadError,
}: {
  foreground: { color: string };
  refreshing: boolean;
  loadError: boolean;
}) {
  if (refreshing) return <Text style={foreground}>Loading Bitwarden…</Text>;
  if (!loadError) return null;
  return <Text style={foreground}>Could not read your Bitwarden connection.</Text>;
}

function RequestedAction({
  requested,
  target,
  foreground,
  muted,
  approvalAccent,
  busy,
  refreshing,
  onApprove,
  onDismiss,
  onAddSecretId,
  credentialNames,
  linkColor,
}: {
  requested: NonNullable<z.output<typeof listApprovals.output>["request"]>;
  target: Catalog["entries"][number] | null | undefined;
  foreground: TextColor;
  muted: TextColor;
  approvalAccent: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string, inputs?: ActionInputs): void;
  onDismiss(): void;
  onAddSecretId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  linkColor: string;
}) {
  return (
    <View style={{ gap: 4 }}>
      {target?.auth !== "firecrawl-search" && (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {`Approval needed by ${new Date(requested.expiresAt).toLocaleTimeString()}`}
        </Text>
      )}
      {target ? (
        <ActionRow
          entry={target}
          requested
          requestedQuery={requested.inputs?.query}
          compact={target.auth === "firecrawl-search"}
          foreground={foreground}
          muted={muted}
          approvalAccent={approvalAccent}
          disabled={busy || refreshing}
          onApprove={() => onApprove(target, requested.id, requested.inputs)}
          onDeny={onDismiss}
          denyDisabled={busy}
          onAddId={onAddSecretId}
          credentialNames={credentialNames}
          linkColor={linkColor}
          key={requested.id}
        />
      ) : (
        <>
          <Text style={muted}>Requested: {requested.action} · Not available for approval</Text>
          <ApprovalDecisions denyDisabled={busy} onDeny={onDismiss} />
        </>
      )}
    </View>
  );
}

function ApprovedList({
  approved,
  entries,
  theme,
  busy,
  onRevoke,
  onAddSecretId,
}: {
  approved: Approved;
  entries: Catalog["entries"];
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onAddSecretId(id: string): void;
  onRevoke(selections: readonly Selection[]): void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {approved.some(
        ({ secretId, action }) =>
          !entries.some(
            (entry) =>
              entry.secretId === secretId &&
              entry.action === action &&
              entry.auth === "firecrawl-search",
          ),
      ) && (
        <Text accessibilityRole="header" style={{ color: theme.colors.foreground }}>
          Approved
        </Text>
      )}
      {approved.map(({ secretId, action, expiresAt, used, outcome }) => {
        const entry = entries.find((item) => item.action === action && item.secretId === secretId);
        const firecrawl = entry?.auth === "firecrawl-search";
        let title = action;
        if (firecrawl) title = "Firecrawl access approved";
        else if (entry) title = `${entry.name || "Unnamed secret"} · ${action}`;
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
              {!firecrawl && (
                <SecretIdLink
                  id={secretId}
                  color={theme.colors.accent}
                  disabled={busy}
                  onAddId={onAddSecretId}
                />
              )}
              {(!firecrawl ||
                (used &&
                  outcome !== "in-flight" &&
                  (typeof outcome !== "number" || outcome < 200 || outcome >= 300))) && (
                <Text style={{ color: theme.colors.foregroundMuted }}>
                  {approvalStatus({ used, outcome, expiresAt })}
                </Text>
              )}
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
  guideStep,
  firecrawlApproved,
  onDraftSearch,
  theme,
  foreground,
  muted,
  approvalAccent,
  busy,
  refreshing,
  onApprove,
  onAddSecretId,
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
  guideStep: ReturnType<typeof firstActionStep>;
  firecrawlApproved: boolean;
  onDraftSearch(): void;
  theme: PluginButtonContentProps["theme"];
  foreground: TextColor;
  muted: TextColor;
  approvalAccent: string;
  busy: boolean;
  refreshing: boolean;
  onApprove(entry: Catalog["entries"][number], requestId?: string, inputs?: ActionInputs): void;
  onAddSecretId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onDismiss(): void;
  onRevoke(selections: readonly Selection[]): void;
}) {
  const searching = Boolean(query.trim());
  const showSecrets = connected && !showAppSignIn && searching;
  const showGuide =
    (connected || !refreshing) &&
    !showAppSignIn &&
    !showSecrets &&
    !requested &&
    !firecrawlApproved;
  if (!requested && approved.length === 0 && !showSecrets && !showGuide) return null;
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
          approvalAccent={approvalAccent}
          busy={busy}
          refreshing={refreshing}
          onApprove={onApprove}
          onDismiss={onDismiss}
          onAddSecretId={onAddSecretId}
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
          onAddSecretId={onAddSecretId}
        />
      )}
      {showGuide && (
        <FirstActionGuide
          key={connected ? "connected" : "disconnected"}
          theme={theme}
          step={guideStep}
          connected={connected}
          onDraftSearch={onDraftSearch}
        />
      )}
      {showSecrets && (
        <SecretButtons
          key={query}
          secrets={secrets}
          theme={theme}
          busy={busy || refreshing}
          onApprove={onApprove}
          onAddSecretId={onAddSecretId}
          credentialNames={credentialNames}
          onRevoke={onRevoke}
        />
      )}
    </ScrollView>
  );
}

function SecretButtons({
  secrets,
  theme,
  busy,
  onApprove,
  onAddSecretId,
  credentialNames,
  onRevoke,
}: {
  secrets: SecretRows;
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
    <View style={{ gap: 1 }}>
      {!secrets.length && <Text style={muted}>No matching secrets.</Text>}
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
