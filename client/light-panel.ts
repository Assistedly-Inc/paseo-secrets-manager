import type { PluginButtonContentProps } from "@getpaseo/plugin/client";

/**
 * A light, inviting palette for the plugin panel so it reads like a friendly
 * guide instead of a dark terminal. It replaces the host surfaces while
 * keeping the same contract, so every child component inherits it.
 */
export const lightPanelColors = {
  surface0: "#F8FAFC",
  surface1: "#FFFFFF",
  surface2: "#EDF3FC",
  border: "#75839A",
  foreground: "#14213D",
  foregroundMuted: "#475569",
  accent: "#174DB7",
  accentForeground: "#FFFFFF",
  statusSuccess: "#17643F",
  statusWarning: "#8A5A12",
  statusDanger: "#9B2C2C",
} as const;

export function lightPanelTheme(
  theme: PluginButtonContentProps["theme"],
): PluginButtonContentProps["theme"] {
  return { ...theme, colors: { ...theme.colors, ...lightPanelColors } };
}
