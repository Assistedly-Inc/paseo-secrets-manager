/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import type { PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useRef, type ReactNode } from "react";
import { Text, type TextInput as NativeTextInput, View } from "react-native";
import { VaultPressable as Pressable, VaultTextInput as TextInput } from "./vault-controls.js";

export function SearchRow({
  theme,
  query,
  placeholder,
  label = placeholder,
  maxLength,
  onSearch,
  children,
}: {
  theme: PluginButtonContentProps["theme"];
  query: string;
  placeholder: string;
  label?: string;
  maxLength?: number;
  onSearch(query: string): void;
  children?: ReactNode;
}) {
  const input = useRef<NativeTextInput>(null);
  const finish = () => input.current?.blur();
  function clearSearch() {
    onSearch("");
    input.current?.focus();
  }
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          borderWidth: 1,
          borderRadius: 8,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
        }}
      >
        <TextInput
          ref={input}
          accessibilityLabel={label}
          placeholder={placeholder}
          maxLength={maxLength}
          placeholderTextColor={theme.colors.foregroundMuted}
          value={query}
          onChangeText={onSearch}
          onSubmitEditing={finish}
          returnKeyType="go"
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            paddingHorizontal: 8,
            borderRadius: 7,
            color: theme.colors.foreground,
          }}
        />
        {query.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={clearSearch}
            style={({ pressed }) => ({
              width: 44,
              minHeight: 44,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 7,
              backgroundColor: pressed ? theme.colors.surface1 : "transparent",
            })}
          >
            <Icon name="X" size={18} color={theme.colors.foreground} />
          </Pressable>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Go: ${label.toLowerCase()}`}
        onPress={finish}
        style={({ pressed }) => ({
          minWidth: 44,
          minHeight: 44,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderRadius: 8,
          borderColor: theme.colors.accent,
          backgroundColor: theme.colors.accent,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Text style={{ color: theme.colors.accentForeground, fontWeight: "700" }}>Go</Text>
      </Pressable>
      {children}
    </View>
  );
}
