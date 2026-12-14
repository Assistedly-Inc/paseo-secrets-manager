/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { Pressable, Text } from "react-native";

export function SecretNameLink({
  name,
  color,
  disabled,
  onAddName,
  compact = false,
}: {
  name: string;
  color: string;
  disabled: boolean;
  onAddName(name: string): void;
  compact?: boolean;
}) {
  if (!name.trim()) return <Text style={{ color }}>Unnamed secret</Text>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={name}
      accessibilityHint="Adds this Bitwarden record name to the current chat draft"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onAddName(name)}
      style={{
        alignSelf: "flex-start",
        maxWidth: "100%",
        minHeight: compact ? 32 : 36,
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
        {name}
      </Text>
    </Pressable>
  );
}
