import type { PluginHostProps } from "@getpaseo/plugin/client";

export const vaultColors = {
  surface0: "#101e1a",
  surface1: "#182822",
  surface2: "#233d31",
  border: "#829b90",
  foreground: "#f4faf8",
  foregroundMuted: "#b5c8c3",
  accent: "#c8fc96",
  accentForeground: "#142112",
  statusSuccess: "#a7e6b9",
  statusDanger: "#ffb4a9",
};

/** Match the vault's visual style without changing the host theme. */
export function vaultTheme(theme: PluginHostProps["theme"]) {
  return {
    ...theme,
    colors: { ...theme.colors, ...vaultColors },
  };
}
