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
  expect(demoStageDetails[0]).toBe("Start by clicking Connect Bitwarden button.");
  expect(guide).toMatch(/\{stage !== 0 && \(\s*<Text[^>]*>\s*\{`Step /);
});

test("artwork drops the redundant bottom step rail", () => {
  expect(renderer).not.toContain("draw_stage_rail");
  expect(renderer).toContain("STAGE_OF_STEP = {0: 0, 1: 0, 2: 1, 3: 2, 4: 3}");
  expect(renderer).toContain("STEP {stage+1} OF 4");
});

test("panel shows one step at a time and syncs the copy to each transition", () => {
  expect(guide).toContain("walkthroughStages[stage]");
  expect(guide).toContain("`Step ${stage + 1} of ${demoStages.length}: ${demoStages[stage]}`");
  expect(guide).toContain("demoStageDetails[stage]");
  expect(guide).toContain("setStage(stage + 1)");
  expect(guide).not.toContain("demoStages.map");
  expect(guide).not.toContain("Play the demo to walk through");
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
  expect(renderer).toContain("BG, CARD, LINE, RAIL = '#F8FAFC', '#FFFFFF', '#75839A', '#EDF3FC'");
  expect(renderer).toContain(
    "INK, MUTED, BLUE, GREEN, ORANGE = '#14213D', '#475569', '#174DB7', '#17643F', '#A1521F'",
  );
  expect(guide).toContain("backgroundColor: colors.surface1");
  expect(gif).toBeGreaterThan(1000);
  expect(poster).toBeGreaterThan(1000);
});

test("demo autoplays once, runs one second faster per step, and offers replay", () => {
  expect(renderer).not.toMatch(/\bloop\s*=/);
  expect(guide).toContain("const stageDurations = [3000, 3000, 3000, 5000]");
  expect(guide).toContain("if (!receivedPreference && !reduce) setPlaying(true)");
  expect(guide).not.toContain('title="Play demo"');
  expect(guide).toMatch(
    /source=\{\{ uri: walkthroughStages\[stage\] \}\}[\s\S]*?style=\{styles\.playOverlay\}[\s\S]*?<Pressable\s+accessibilityRole="button"\s+accessibilityLabel="Play walkthrough"\s+onPress=\{start\}/,
  );
  expect(guide).toContain("...StyleSheet.absoluteFillObject");
  expect(guide).not.toContain("Stop demo");
});

test("playing demo does not introduce a competing Get Started button", () => {
  expect(guide).not.toContain('title="Get Started"');
  expect(guide).not.toContain("Stop demo");
});

test("the artwork and caption stay on the same step when playback is stopped", () => {
  expect(guide).toContain("source={{ uri: walkthroughStages[stage] }}");
  expect(guide).not.toContain("walkthroughPoster");
});

test("reduced motion disables playback and keeps the current step still", () => {
  expect(guide).toContain("AccessibilityInfo.isReduceMotionEnabled()");
  expect(guide).toContain('"reduceMotionChanged"');
  expect(guide).toContain("if (reduce) setPlaying(false)");
  expect(guide).toContain("reduceMotion === false");
});
