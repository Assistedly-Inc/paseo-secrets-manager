/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-array-as-prop */

import { TextInput } from "@getpaseo/plugin/client/ui";
import { forwardRef, useState } from "react";
import {
  Platform,
  StyleSheet,
  Pressable,
  type PressableProps,
  type TextInput as NativeTextInput,
  type TextInputProps,
} from "react-native";
import { vaultColors } from "./vault-theme.js";

const focusRing = {
  outlineColor: vaultColors.accent,
  outlineStyle: "solid",
  outlineWidth: 2,
  outlineOffset: -2,
} as const;

const focusOnAccent = { ...focusRing, outlineColor: vaultColors.accentForeground };

/** Inset so clipped service and secret lists do not hide keyboard focus. */
export function VaultPressable({ style, onFocus, onBlur, ...props }: PressableProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...props}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={(state) => {
        const base = typeof style === "function" ? style(state) : style;
        const ring =
          StyleSheet.flatten(base)?.backgroundColor === vaultColors.accent
            ? focusOnAccent
            : focusRing;
        return [base, Platform.OS === "web" && focused && ring];
      }}
    />
  );
}

export const VaultTextInput = forwardRef<NativeTextInput, TextInputProps>(function VaultTextInput(
  { style, onFocus, onBlur, ...props },
  ref,
) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      ref={ref}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={[style, Platform.OS === "web" && focused && focusRing]}
    />
  );
});
