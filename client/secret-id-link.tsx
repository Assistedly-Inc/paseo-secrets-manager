/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import { Text } from "react-native";

export function SecretIdLink({
  name,
  id,
  color,
  disabled,
  onAddId,
  compact = false,
}: {
  name: string;
  id: string;
  color: string;
  disabled: boolean;
  onAddId(id: string): void;
  compact?: boolean;
}) {
  const label = name.trim() ? name : "Unnamed secret";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Adds this Bitwarden record ID to the current chat draft"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onAddId(id)}
      style={{
        alignSelf: compact ? "stretch" : "flex-start",
        maxWidth: "100%",
        minHeight: compact ? 28 : 36,
        justifyContent: "center",
      }}
    >
      <Text
        numberOfLines={compact ? 1 : undefined}
        ellipsizeMode="tail"
        style={{
          color,
          fontWeight: "600",
          textDecorationLine: "underline",
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
