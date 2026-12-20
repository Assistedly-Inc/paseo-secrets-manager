import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { lightPanelColors } from "../client/light-panel.js";

const picker = readFileSync(new URL("../client/picker.tsx", import.meta.url), "utf8");

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((position) => {
    const channel = Number.parseInt(hex.slice(position, position + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string) {
  const a = luminance(first) + 0.05;
  const b = luminance(second) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
}

const colors = lightPanelColors;

test("panel uses light surfaces and distinct action and success colors", () => {
  expect(colors.surface0).toBe("#F8FAFC");
  expect(colors.surface1).toBe("#FFFFFF");
  expect(colors.accent).not.toBe(colors.statusSuccess);
});

test.each([colors.surface0, colors.surface1, colors.surface2])(
  "light surface %s meets WCAG AA contrast for text and control boundaries",
  (surface) => {
    for (const ink of [
      colors.foreground,
      colors.foregroundMuted,
      colors.accent,
      colors.statusSuccess,
      colors.statusWarning,
      colors.statusDanger,
    ]) {
      expect(contrast(ink, surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(colors.border, surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.accentForeground, colors.accent)).toBeGreaterThanOrEqual(4.5);
  },
);

test("picker paints the light background for the whole panel", () => {
  expect(picker).toContain("lightPanelTheme");
  expect(picker).toContain("backgroundColor: theme.colors.surface0");
  expect(picker).toContain("theme={lightPanelTheme(props.theme)}");
});

test.each([colors.statusSuccess, colors.statusDanger])(
  "white approval button text meets WCAG AA on %s",
  (fill) => {
    expect(contrast(colors.accentForeground, fill)).toBeGreaterThanOrEqual(4.5);
  },
);
