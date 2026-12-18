/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import type { PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { VaultPressable as Pressable } from "./vault-controls.js";

type Theme = PluginButtonContentProps["theme"];

export function DisconnectBitwarden({
  theme: { colors },
  disabled,
  onDisconnect,
}: {
  theme: Theme;
  disabled: boolean;
  onDisconnect(): void;
}) {
  const [open, setOpen] = useState(false);
  const button = {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  } as const;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Disconnect Bitwarden"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          ...button,
          flexDirection: "row",
          flexShrink: 0,
          gap: 5,
          backgroundColor: pressed ? colors.surface2 : colors.surface1,
          borderColor: colors.border,
          borderWidth: 1,
          opacity: disabled ? 0.65 : 1,
        })}
      >
        <Icon name="Unlink" size={16} color={colors.foreground} />
        <Text style={{ color: colors.foreground }}>Disconnect</Text>
      </Pressable>
      {open && (
        <Modal title="Disconnect Bitwarden?" open onOpenChange={setOpen}>
          <Modal.Content
            style={{ backgroundColor: colors.surface0 }}
            contentContainerStyle={{ padding: 16, gap: 12 }}
          >
            <Text style={{ color: colors.foreground }}>
              This ends the Bitwarden session and clears approvals on this Paseo host. It won’t
              revoke your token in Bitwarden or sign you out of other apps.
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                style={{ ...button, backgroundColor: colors.surface2 }}
                onPress={() => setOpen(false)}
              >
                <Text style={{ color: colors.foreground }}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={{ ...button, borderWidth: 1, borderColor: colors.statusDanger }}
                onPress={() => {
                  setOpen(false);
                  onDisconnect();
                }}
              >
                <Text style={{ color: colors.statusDanger }}>Disconnect Bitwarden</Text>
              </Pressable>
            </View>
          </Modal.Content>
        </Modal>
      )}
    </>
  );
}
