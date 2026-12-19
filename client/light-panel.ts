import type { PluginButtonContentProps } from "@getpaseo/plugin/client";

/**
 * A light, inviting palette for the plugin panel so it reads like a friendly
 * guide instead of a dark terminal. It replaces the host surfaces while
 * keeping the same contract, so every child component inherits it.
 */
export const lightPanelColors = {
  surface0: "#F1F7F2",
  surface1: "#FFFFFF",
  surface2: "#E9F2EC",
  border: "#C4D9CC",
  foreground: "#16302A",
  foregroundMuted: "#556F63",
  accent: "#2E6B4F",
  accentForeground: "#FFFFFF",
  statusSuccess: "#2E6B4F",
  statusWarning: "#8A5A12",
  statusDanger: "#9B2C2C",
} as const;

export function lightPanelTheme(
  theme: PluginButtonContentProps["theme"],
): PluginButtonContentProps["theme"] {
  return { ...theme, colors: { ...theme.colors, ...lightPanelColors } };
}
