import { readFileSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { demoStageDetails, demoStages } from "../client/first-action-copy.js";

const guide = readFileSync(new URL("../client/first-action-guide.tsx", import.meta.url), "utf8");
const renderer = readFileSync(new URL("../design/first-action/render.py", import.meta.url), "utf8");
const media = readFileSync(new URL("../client/walkthrough-media.ts", import.meta.url), "utf8");
const gif = statSync(new URL("../assets/first-approved-action.gif", import.meta.url)).size;
const poster = statSync(
  new URL("../assets/first-approved-action-poster.png", import.meta.url),
).size;

test("demo exposes four steps in order", () => {
  expect([...demoStages]).toEqual([
    "Connect Bitwarden",
    "Copy ID--Never a Secret!",
    "Send it Paseo",
    "No secrets...No sweat!",
  ]);
  expect(demoStageDetails).toHaveLength(4);
});

test("artwork drops the redundant bottom step rail", () => {
  expect(renderer).not.toContain("draw_stage_rail");
  expect(renderer).toContain("STAGE_OF_STEP = {0: 0, 1: 0, 2: 1, 3: 2, 4: 3}");
  expect(renderer).toContain("STEP {stage+1} OF 4");
});

test("panel shows one step at a time and syncs the copy to each transition", () => {
  expect(guide).toContain("walkthroughStages[stage]");
  expect(guide).toContain("demoStages[stage]");
  expect(guide).toContain("demoStageDetails[stage]");
  expect(guide).toContain("setStage(stage + 1)");
  expect(guide).not.toContain("demoStages.map");
});

test("demo media ships one still per step", () => {
  expect(media).toContain("export const walkthroughStages: string[]");
  const stageBlock = media.slice(media.indexOf("export const walkthroughStages"));
  expect(stageBlock.split("data:image/png;base64,").length - 1).toBe(4);
});

test("demo playback is slowed with a readable dwell per frame", () => {
  const durations = renderer.match(/duration=\[([^\]]+)\]/)?.[1] ?? "";
  const values = durations
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isFinite(value));

  expect(values.length).toBe(6);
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

test("demo plays once on request and never loops", () => {
  expect(renderer).not.toMatch(/\bloop\s*=/);
  expect(guide).toContain('title="Play demo"');
  expect(guide).not.toContain("Stop demo");
});

test("playing demo shows the approved Get Started label", () => {
  expect(guide).toContain('title="Get Started"');
  expect(guide).not.toContain("Stop demo");
});

test("reduced motion keeps the still poster instead of the animation", () => {
  expect(guide).toContain("AccessibilityInfo.isReduceMotionEnabled()");
  expect(guide).toContain('"reduceMotionChanged"');
  expect(guide).toContain("!reduceMotion");
  expect(guide).toContain(
    "source={{ uri: playing ? walkthroughStages[stage] : walkthroughPoster }}",
  );
});
