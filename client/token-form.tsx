// Native controls use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable, VaultTextInput as TextInput } from "./vault-controls.js";
import { openExternalUrl, useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { ExternalLink, Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Text, type TextInput as NativeTextInput, View } from "react-native";
import type { z } from "zod";
import { beginMachineToken, saveMachineToken } from "../shared/contracts.js";
import { sealBytes } from "../shared/sealing.js";
import { setConnectionStatus } from "./connection-status.js";
import { vaultTheme } from "./vault-theme.js";

const machineAccountsUrl =
  "https://vault.bitwarden.com/#/sm/26c21e5b-25cd-42c8-8aed-b39500fdab65/machine-accounts";
const tokenPrompt = "Enter Bitwarden Secrets Access Token";

type SavedSecrets = z.output<typeof saveMachineToken.output>["secrets"];

interface TokenDialogProps {
  theme: PluginHostProps["theme"];
  host: PluginHostProps["host"];
  onConnected(secrets: SavedSecrets): void;
  onClose(): void;
}

function useMachineTokenSubmission(
  host: PluginHostProps["host"],
  onConnected: TokenDialogProps["onConnected"],
) {
  const begin = useRpc(beginMachineToken);
  const save = useRpc(saveMachineToken);
  const input = useRef<NativeTextInput>(null);
  const value = useRef("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [error, setError] = useState(false);

  function changeToken(token: string) {
    value.current = token;
    setHasToken(Boolean(token.trim()));
    setError(false);
  }

  function clear() {
    value.current = "";
    input.current?.clear();
    setHasToken(false);
  }

  async function connect() {
    if (saving.current || !value.current.trim()) return;
    saving.current = true;
    const bytes = new TextEncoder().encode(value.current.trim());
    clear();
    setBusy(true);
    setError(false);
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

  return { input, saving, busy, hasToken, error, clear, connect, changeToken };
}

export function InlineMachineToken({
  theme,
  host,
  onConnected,
}: Omit<TokenDialogProps, "onClose">) {
  const { colors } = theme;
  const { input, busy, hasToken, error, connect, changeToken } = useMachineTokenSubmission(
    host,
    onConnected,
  );
  const [focused, setFocused] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const editing = focused || hasToken || busy || error;
  const disabled = busy || !hasToken;

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput
          ref={input}
          accessibilityLabel={tokenPrompt}
          accessibilityHint="Use a read-only Bitwarden Secrets Manager machine-account token."
          placeholder={editing ? tokenPrompt : "Securely connect to Bitwarden Secrets."}
          placeholderTextColor={editing ? colors.foregroundMuted : colors.accentForeground}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="go"
          onSubmitEditing={connect}
          secureTextEntry
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          editable={!busy}
          onChangeText={changeToken}
          style={{
            flex: 1,
            minWidth: 0,
            height: 44,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderRadius: 8,
            borderColor: focused || !editing ? colors.accent : colors.border,
            backgroundColor: editing ? colors.surface2 : colors.accent,
            color: colors.foreground,
            textAlign: editing ? "left" : "center",
          }}
        />
        {editing && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={busy ? "Connecting to Bitwarden" : "Connect to Bitwarden"}
            accessibilityState={{ disabled, busy }}
            disabled={disabled}
            onPress={connect}
            style={({ pressed }) => ({
              minWidth: 44,
              height: 44,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: disabled ? colors.border : colors.accent,
              backgroundColor: disabled ? colors.surface2 : colors.accent,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: disabled ? colors.foregroundMuted : colors.accentForeground }}>
              {busy ? "Connecting…" : "Go"}
            </Text>
          </Pressable>
        )}
      </View>
      <ExternalLink href={machineAccountsUrl} onError={() => setLinkError(true)}>
        <Text style={{ color: colors.accent, textDecorationLine: "underline", paddingVertical: 4 }}>
          Generate a Bitwarden access token here
        </Text>
      </ExternalLink>
      {linkError && (
        <Text accessibilityLiveRegion="polite" selectable style={{ color: colors.foreground }}>
          Could not open Bitwarden. Open {machineAccountsUrl} in your browser.
        </Text>
      )}
      {error && (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.statusDanger }}>
          Could not connect. Check the token and the host’s bws setup.
        </Text>
      )}
    </View>
  );
}

export function MachineTokenDialog({ theme, host, onConnected, onClose }: TokenDialogProps) {
  const { input, saving, busy, hasToken, error, clear, connect, changeToken } =
    useMachineTokenSubmission(host, onConnected);
  const [focused, setFocused] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const { colors } = vaultTheme(theme);
  const goDisabled = busy || !hasToken;
  const foreground = { color: colors.foreground, fontSize: 14, lineHeight: 22 };
  const muted = { ...foreground, color: colors.foregroundMuted };

  function openMachineAccounts() {
    setLinkError(false);
    void openExternalUrl(machineAccountsUrl).catch(() => setLinkError(true));
  }

  function close() {
    if (saving.current) return;
    clear();
    onClose();
  }

  return (
    <Modal
      title="Connect to Bitwarden"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal.Content
        style={{ backgroundColor: colors.surface0 }}
        contentContainerStyle={{ padding: 16, gap: 16 }}
      >
        <Text style={muted}>
          Use a read-only Bitwarden Secrets Manager machine-account token. You can reuse the same
          token in a new Paseo session until it expires or is revoked.
        </Text>
        <View
          style={{
            gap: 4,
            padding: 12,
            backgroundColor: colors.surface1,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: 12,
          }}
        >
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Open Bitwarden Machine Accounts"
            onPress={openMachineAccounts}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              minHeight: 44,
              gap: 8,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text
              style={{
                ...foreground,
                color: colors.accent,
                fontWeight: "700",
                textDecorationLine: "underline",
                flexShrink: 1,
              }}
            >
              Open Bitwarden Machine Accounts
            </Text>
            <Icon name="ExternalLink" size={16} color={colors.accent} />
          </Pressable>
          <Text style={muted}>Sign in to Bitwarden if prompted.</Text>
          {linkError && (
            <Text accessibilityLiveRegion="polite" selectable style={foreground}>
              Could not open Bitwarden. Open {machineAccountsUrl} in your browser.
            </Text>
          )}
        </View>
        <View style={{ gap: 8 }}>
          <TextInput
            ref={input}
            accessibilityLabel={tokenPrompt}
            placeholder={tokenPrompt}
            placeholderTextColor={colors.foregroundMuted}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            returnKeyType="go"
            onSubmitEditing={connect}
            secureTextEntry
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={4096}
            editable={!busy}
            onChangeText={changeToken}
            style={[
              foreground,
              {
                backgroundColor: colors.surface2,
                borderColor: focused ? colors.accent : colors.border,
                borderWidth: 1,
                borderRadius: 8,
                minHeight: 52,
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
                {busy ? "Connecting…" : "Connect"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={close}
              style={({ pressed }) => ({
                alignItems: "center",
                justifyContent: "center",
                minHeight: 44,
                paddingHorizontal: 16,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: pressed ? colors.surface2 : colors.surface1,
                opacity: busy ? 0.6 : 1,
              })}
            >
              <Text style={foreground}>Cancel</Text>
            </Pressable>
          </View>
          {error ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[foreground, { color: colors.statusDanger }]}
            >
              Could not connect. Check the token and the host’s bws setup.
            </Text>
          ) : null}
        </View>
      </Modal.Content>
    </Modal>
  );
}
