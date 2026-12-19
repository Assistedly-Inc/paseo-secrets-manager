import { readFileSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { demoStages } from "../client/first-action-copy.js";

const guide = readFileSync(new URL("../client/first-action-guide.tsx", import.meta.url), "utf8");
const renderer = readFileSync(new URL("../design/first-action/render.py", import.meta.url), "utf8");
const gif = statSync(new URL("../assets/first-approved-action.gif", import.meta.url)).size;
const poster = statSync(
  new URL("../assets/first-approved-action-poster.png", import.meta.url),
).size;

test("demo exposes five numbered stages in order", () => {
  expect([...demoStages]).toEqual([
    "Connect Bitwarden",
    "Choose Service",
    "Copy ID--Never a Secret!",
    "Send it Paseo",
    "No secrets...No sweat!",
  ]);
  expect(guide).toContain("demoStages.map");
  expect(guide).toContain("`${index + 1}. ${stage}`");
  expect(guide).not.toContain("Your first approved action");
});

test("demo media draws numbered stage icons 1-5 on every frame", () => {
  expect(renderer).toContain("def draw_stage_rail(draw, current):");
  expect(renderer).toContain(
    "STAGE_LABELS = ('Connect', 'Firecrawl', 'Record ID', 'Approve', 'Reply')",
  );
  expect(renderer).toContain("str(index + 1)");
  expect(renderer).toContain("draw_stage_rail(d, step)");
  expect(renderer).toContain("draw_stage_rail(d, 4)");
});

test("demo playback is slowed with a readable dwell per frame", () => {
  const durations = renderer.match(/duration=\[([^\]]+)\]/)?.[1] ?? "";
  const values = durations
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value));

  expect(values.length).toBe(7);
  expect(Math.min(...values)).toBeGreaterThanOrEqual(2000);
  expect(values.reduce((total, value) => total + value, 0)).toBeGreaterThanOrEqual(20000);
});

test("demo art uses a light, inviting palette", () => {
  expect(renderer).toContain("BG, CARD, LINE, RAIL = '#F1F7F2', '#FFFFFF', '#BFD4C8', '#E6F0E9'");
  expect(renderer).toContain(
    "INK, MUTED, GREEN, ORANGE = '#16302A', '#556F63', '#2E6B4F', '#A1521F'",
  );
  expect(guide).toContain("backgroundColor: colors.surface1");
  expect(gif).toBeGreaterThan(1000);
  expect(poster).toBeGreaterThan(1000);
});

test("demo is opt-in and plays once without a stop button", () => {
  expect(guide).toContain("const [playing, setPlaying] = useState(false)");
  expect(guide).toContain('title="Play demo"');
  expect(guide).not.toContain("Stop demo");
  expect(guide).not.toContain("Get Started");
  expect(renderer).not.toMatch(/\bloop\s*=/);
});
