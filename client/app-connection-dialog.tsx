/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import type { PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { appTaskSuggestions } from "./app-task-copy.js";
import { VaultPressable as Pressable } from "./vault-controls.js";

type Theme = PluginButtonContentProps["theme"];

export function AppConnectionDialog({
  title,
  theme,
  onClose,
  children,
}: {
  title: string;
  theme: Theme;
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <Modal
      title={title}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Content
        style={{ backgroundColor: theme.colors.surface0 }}
        contentContainerStyle={{ padding: 16, gap: 8 }}
      >
        {children}
      </Modal.Content>
    </Modal>
  );
}

export function AppNextSteps({
  service,
  theme,
  onDraft,
}: {
  service: string;
  theme: Theme;
  onDraft(text: string): void;
}) {
  const { colors } = theme;
  const suggestions = appTaskSuggestions(service);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.foreground }}>What would you like to do next?</Text>
      <Text style={{ color: colors.foregroundMuted }}>
        Add a request to your draft. Nothing is sent, and the task still needs permission to run.
      </Text>
      {[...suggestions, { label: `Add ${service} to draft`, prompt: service }].map(
        ({ label, prompt }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            onPress={() => onDraft(prompt)}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 10,
              borderRadius: 8,
              backgroundColor: colors.surface2,
            }}
          >
            <Text style={{ color: colors.accent }}>{label}</Text>
          </Pressable>
        ),
      )}
    </View>
  );
}
