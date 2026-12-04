// Native controls use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Button, Text, type TextInput as NativeTextInput, View } from "react-native";
import type { z } from "zod";
import { beginMachineToken, saveMachineToken } from "../shared/contracts.js";
import { sealBytes } from "../shared/sealing.js";

type SavedSecrets = z.output<typeof saveMachineToken.output>["secrets"];

export function MachineTokenForm({
  theme,
  onConnected,
  disabled,
  onCancel,
}: {
  theme: PluginHostProps["theme"];
  onConnected(secrets: SavedSecrets): void;
  disabled?: boolean;
  onCancel?: () => void;
}) {
  const begin = useRpc(beginMachineToken);
  const save = useRpc(saveMachineToken);
  const input = useRef<NativeTextInput>(null);
  const value = useRef("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [error, setError] = useState(false);
  const foreground = { color: theme.colors.foreground, fontSize: 14, lineHeight: 22 };

  function clear() {
    value.current = "";
    input.current?.clear();
    setHasToken(false);
  }

  async function connect() {
    if (disabled || saving.current || !value.current.trim()) return;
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
    onConnected(saved);
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={foreground}>Provide secrets</Text>
      <Text style={foreground}>Machine access token</Text>
      <TextInput
        ref={input}
        accessibilityLabel="Machine access token"
        placeholder="Enter secret value"
        placeholderTextColor={theme.colors.foregroundMuted}
        secureTextEntry
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        maxLength={4096}
        editable={!busy && !disabled}
        onChangeText={(token) => {
          value.current = token;
          setHasToken(Boolean(token.trim()));
        }}
        style={[
          foreground,
          {
            backgroundColor: theme.colors.surface2,
            borderColor: theme.colors.border,
            borderWidth: 1,
            borderRadius: 8,
            padding: 12,
          },
        ]}
      />
      <Text style={{ color: theme.colors.foregroundMuted }}>
        Private input · Encrypted before sending · Saved on this host
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          title={busy ? "Connecting…" : "Connect"}
          disabled={busy || disabled || !hasToken}
          onPress={connect}
        />
        <Button title="Clear form" disabled={busy || disabled || !hasToken} onPress={clear} />
        {onCancel ? <Button title="Cancel" disabled={busy || disabled} onPress={onCancel} /> : null}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          Could not verify and save the token. Check the token, bws setup, and the host credential
          store.
        </Text>
      ) : null}
    </View>
  );
}
