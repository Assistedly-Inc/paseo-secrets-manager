/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { Pressable, Text, View } from "react-native";
import { lightPanelColors } from "./light-panel.js";

export function ApprovalDecisions({
  approveDisabled = false,
  denyDisabled,
  onApprove,
  onDeny,
}: {
  approveDisabled?: boolean;
  denyDisabled: boolean;
  onApprove?: () => void;
  onDeny(): void;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <DecisionButton
        title="Approve once"
        color={lightPanelColors.statusSuccess}
        disabled={approveDisabled || !onApprove}
        onPress={onApprove}
      />
      <DecisionButton
        title="Deny"
        color={lightPanelColors.statusDanger}
        disabled={denyDisabled}
        onPress={onDeny}
      />
    </View>
  );
}

function DecisionButton({
  title,
  color,
  disabled,
  onPress,
}: {
  title: string;
  color: string;
  disabled: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexBasis: 0,
        flexGrow: 1,
        minWidth: 0,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 8,
        paddingVertical: 8,
        backgroundColor: color,
        borderRadius: 8,
        cursor: disabled ? "auto" : "pointer",
        opacity: Math.min(disabled ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Text
        style={{ color: lightPanelColors.accentForeground, textAlign: "center", fontWeight: "600" }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
