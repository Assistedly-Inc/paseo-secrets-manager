import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lightPanelColors } from "../client/light-panel.js";

const picker = readFileSync(new URL("../client/picker.tsx", import.meta.url), "utf8");

test("panel palette is light and inviting", () => {
  expect(lightPanelColors.surface0).toBe("#F1F7F2");
  expect(lightPanelColors.surface1).toBe("#FFFFFF");
  expect(lightPanelColors.surface2).toBe("#E9F2EC");
  expect(lightPanelColors.foreground).toBe("#16302A");
  expect(lightPanelColors.foregroundMuted).toBe("#556F63");
});

test("picker paints the light background for the whole panel", () => {
  expect(picker).toContain("lightPanelTheme");
  expect(picker).toContain("backgroundColor: theme.colors.surface0");
  expect(picker).toContain("theme={lightPanelTheme(props.theme)}");
});
