/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { Pressable, Text } from "react-native";

export function SecretIdLink({
  name,
  id,
  color,
  disabled,
  onAddId,
}: {
  name: string;
  id: string;
  color: string;
  disabled: boolean;
  onAddId(id: string): void;
}) {
  if (!name.trim()) return <Text style={{ color }}>Unnamed secret</Text>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={name}
      accessibilityHint="Adds this Bitwarden record ID to the current chat draft"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onAddId(id)}
      style={{ alignSelf: "flex-start", maxWidth: "100%", minHeight: 32, justifyContent: "center" }}
    >
      <Text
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
