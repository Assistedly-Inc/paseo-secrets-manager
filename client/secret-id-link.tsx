/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { Pressable, Text } from "react-native";
import { secretId } from "../shared/contracts.js";

export function SecretIdLink({
  name,
  id,
  color,
  disabled,
  onAddId,
  compact = false,
}: {
  name?: string;
  id: string;
  color: string;
  disabled: boolean;
  onAddId(id: string): void;
  compact?: boolean;
}) {
  const parsed = secretId.safeParse(id);
  if (!parsed.success) return <Text>Bitwarden record ID unavailable</Text>;
  const reference = parsed.data;
  const label = name?.trim() || reference;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={compact ? label : "Add Bitwarden record ID " + reference + " to draft"}
      accessibilityHint="Adds this Bitwarden record ID to the current chat draft"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onAddId(reference)}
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
        {compact ? label : reference}
      </Text>
    </Pressable>
  );
}
