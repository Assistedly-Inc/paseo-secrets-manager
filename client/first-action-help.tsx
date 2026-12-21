/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, type PluginHostProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { Button, Pressable, Text, View } from "react-native";

const checklistUrl = "https://paseovault.com/paseo-security-checklist";

export function FirstActionHelp({
  theme,
  onDismiss,
}: {
  theme: PluginHostProps["theme"];
  onDismiss(): void;
}) {
  const [linkError, setLinkError] = useState(false);
  const { colors } = theme;
  const muted = { color: colors.foregroundMuted };

  function openChecklist() {
    setLinkError(false);
    void openExternalUrl(checklistUrl).catch(() => setLinkError(true));
  }

  return (
    <View style={{ gap: 4, padding: 8, borderRadius: 8, backgroundColor: colors.surface1 }}>
      <Text accessibilityLiveRegion="polite" style={muted}>
        Need help with Bitwarden setup or approval?
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="link"
          onPress={openChecklist}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <Text style={{ color: colors.accent, textDecorationLine: "underline" }}>
            Paseo Security Checklist
          </Text>
        </Pressable>
        <Button title="Dismiss" accessibilityLabel="Dismiss Bitwarden help" onPress={onDismiss} />
      </View>
      {linkError && (
        <Text accessibilityLiveRegion="polite" selectable style={muted}>
          Could not open the checklist. Open {checklistUrl} in your browser.
        </Text>
      )}
    </View>
  );
}
