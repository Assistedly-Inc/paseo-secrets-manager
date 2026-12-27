// Native controls use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import {
  openExternalUrl,
  useRpc,
  useSubscription,
  type PluginHostProps,
} from "@getpaseo/plugin/client";
import { Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Pressable, Text, type TextInput as NativeTextInput, View } from "react-native";
import type { z } from "zod";
import { beginMachineToken, pendingRequests, saveMachineToken } from "../shared/contracts.js";
import { sealBytes } from "../shared/sealing.js";
import { setConnectionStatus } from "./connection-status.js";
import { FirstActionHelp } from "./first-action-help.js";

const secretsManagerUrl = "https://vault.bitwarden.com/#/sm";
const tokenPrompt = "2. Paste your access token";
const emptySubscriptionInput = {};
function ignorePending() {}

type SavedSecrets = z.output<typeof saveMachineToken.output>["secrets"];

interface TokenDialogProps {
  theme: PluginHostProps["theme"];
  host: PluginHostProps["host"];
  onConnected(secrets: SavedSecrets): void;
  onClose(): void;
}

export function MachineTokenDialog(props: TokenDialogProps) {
  return <MachineTokenForm {...props} />;
}

export function InlineMachineTokenForm(props: TokenDialogProps) {
  return <MachineTokenForm {...props} inline />;
}

function MachineTokenForm({
  theme,
  host,
  onConnected,
  onClose,
  inline = false,
}: TokenDialogProps & { inline?: boolean }) {
  // Token submission requires an acknowledged Bitwarden session on the host.
  const { status: sessionStatus } = useSubscription(
    pendingRequests,
    emptySubscriptionInput,
    ignorePending,
  );
  const sessionReady = sessionStatus === "live";
  const begin = useRpc(beginMachineToken);
  const save = useRpc(saveMachineToken);
  const input = useRef<NativeTextInput>(null);
  const value = useRef("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [error, setError] = useState(false);
  const [helpDismissed, setHelpDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const { colors } = theme;
  const goDisabled = busy || !hasToken || !sessionReady;
  const foreground = { color: colors.foreground, fontSize: 14, lineHeight: 22 };

  function openMachineAccounts() {
    setLinkError(false);
    void openExternalUrl(secretsManagerUrl).catch(() => setLinkError(true));
  }

  function clear() {
    value.current = "";
    input.current?.clear();
    setHasToken(false);
  }

  async function connect() {
    if (!sessionReady || saving.current || !value.current.trim()) return;
    saving.current = true;
    const bytes = new TextEncoder().encode(value.current.trim());
    clear();
    setBusy(true);
    setError(false);
    setHelpDismissed(false);
    let saved: SavedSecrets;
    try {
      const ticket = await begin({});
      const envelope = sealBytes(ticket, bytes);
      bytes.fill(0);
      ({ secrets: saved } = await save({ ticketId: ticket.id, envelope }));
    } catch {
      setError(true);
      return;
    } finally {
      bytes.fill(0);
      saving.current = false;
      setBusy(false);
    }
    setConnectionStatus(host.id, true);
    onConnected(saved);
  }

  function close() {
    if (saving.current) return;
    clear();
    onClose();
  }

  const content = (
    <>
      <Pressable
        accessibilityRole="link"
        onPress={openMachineAccounts}
        style={({ pressed }) => ({
          minHeight: 44,
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderRadius: 8,
          backgroundColor: colors.surface1,
          borderWidth: 1,
          borderColor: colors.accent,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Text
          style={{
            color: colors.foreground,
            fontSize: 16,
            fontWeight: "600",
            textAlign: "center",
          }}
        >
          1. Open Bitwarden Machine Accounts ↗
        </Text>
      </Pressable>
      {linkError && (
        <Text accessibilityLiveRegion="polite" selectable style={foreground}>
          Could not open Bitwarden. Open {secretsManagerUrl} in your browser.
        </Text>
      )}
      <View style={{ gap: 8 }}>
        <Text style={[foreground, { fontSize: 16, fontWeight: "600" }]}>{tokenPrompt}</Text>
        <TextInput
          ref={input}
          accessibilityLabel={tokenPrompt}
          placeholder="Paste access token"
          placeholderTextColor={colors.foregroundMuted}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="done"
          onSubmitEditing={connect}
          secureTextEntry
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          editable={!busy}
          onChangeText={(token) => {
            value.current = token;
            setHasToken(Boolean(token.trim()));
          }}
          style={[
            foreground,
            {
              backgroundColor: colors.surface2,
              borderColor: focused ? colors.accent : colors.border,
              borderWidth: 2,
              borderRadius: 8,
              minHeight: 52,
              width: "100%",
              maxWidth: "100%",
              minWidth: 0,
              flexShrink: 1,
              paddingHorizontal: 14,
              paddingVertical: 12,
              fontSize: 16,
            },
          ]}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: goDisabled, busy }}
            disabled={goDisabled}
            onPress={connect}
            style={({ pressed }) => ({
              alignItems: "center",
              justifyContent: "center",
              minWidth: 92,
              minHeight: 44,
              paddingHorizontal: 16,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: goDisabled ? colors.border : colors.accent,
              backgroundColor: goDisabled ? colors.surface2 : colors.accent,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text
              style={{
                color: goDisabled ? colors.foregroundMuted : colors.accentForeground,
                fontSize: 16,
                fontWeight: "600",
              }}
            >
              {busy ? "Connecting…" : "Connect Bitwarden"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={close}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12 }}
          >
            <Text style={{ color: colors.foregroundMuted }}>Cancel</Text>
          </Pressable>
        </View>
        {(sessionStatus === "closed" || sessionStatus === "error") && (
          <Text accessibilityLiveRegion="polite" style={foreground}>
            The Bitwarden session is unavailable. Close and reopen this form to reconnect.
          </Text>
        )}
        {error ? (
          <Text accessibilityLiveRegion="polite" style={foreground}>
            Could not connect. Check the token and the host’s bws setup.
          </Text>
        ) : null}
        {inline && error && !helpDismissed && (
          <FirstActionHelp theme={theme} onDismiss={() => setHelpDismissed(true)} />
        )}
      </View>
    </>
  );
  if (inline) {
    return (
      <View style={{ gap: 8, width: "100%", maxWidth: "100%", minWidth: 0, flexShrink: 1 }}>
        <Text accessibilityRole="header" style={[foreground, { fontWeight: "600" }]}>
          Connect Bitwarden
        </Text>
        {content}
      </View>
    );
  }
  return (
    <Modal
      title="Connect to Bitwarden"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal.Content>{content}</Modal.Content>
    </Modal>
  );
}
