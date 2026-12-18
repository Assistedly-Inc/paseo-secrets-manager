/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import { useState } from "react";
import { Button, Text, View } from "react-native";

/** Asks before adding a service name to the chat draft. The value never leaves the vault. */
export function ServiceOffer({
  service,
  busy,
  canRemember,
  theme,
  onAdd,
  onDismiss,
}: {
  service: string;
  busy: boolean;
  canRemember: boolean;
  theme: { colors: { foreground: string } };
  onAdd(remember: boolean): void;
  onDismiss(): void;
}) {
  const [remember, setRemember] = useState(false);
  const foreground = { color: theme.colors.foreground };
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityLiveRegion="polite" style={foreground}>
        Add {service} to your chat draft? Nothing is sent.
      </Text>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="Always add service names to chat drafts on this device"
        accessibilityState={{ checked: remember, disabled: !canRemember || busy }}
        disabled={!canRemember || busy}
        onPress={() => setRemember(!remember)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text accessible={false} style={foreground}>
          {remember ? "☑" : "☐"} Always add service names on this device
        </Text>
      </Pressable>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button title="Add to draft" disabled={busy} onPress={() => onAdd(remember)} />
        <Button title="Not now" disabled={busy} onPress={onDismiss} />
      </View>
    </View>
  );
}
