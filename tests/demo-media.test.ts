import { readFileSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { demoStages, walkthroughSteps } from "../client/first-action-copy.js";

const guide = readFileSync(new URL("../client/first-action-guide.tsx", import.meta.url), "utf8");
const picker = readFileSync(new URL("../client/picker.tsx", import.meta.url), "utf8");
const renderer = readFileSync(new URL("../design/first-action/render.py", import.meta.url), "utf8");
const media = readFileSync(new URL("../client/walkthrough-media.ts", import.meta.url), "utf8");
const gif = statSync(new URL("../assets/first-approved-action.gif", import.meta.url)).size;
const poster = statSync(
  new URL("../assets/first-approved-action-poster.png", import.meta.url),
).size;

test("demo exposes four steps in order", () => {
  expect([...demoStages]).toEqual([
    "Connect Bitwarden",
    "Search for Secret",
    "Copy ID in chat",
    "You're authenticated!",
  ]);
  for (const label of demoStages) expect(renderer).toContain(label);
});

test("walkthrough shows only one step label and no explanatory subtitles", () => {
  expect(guide).toContain("walkthroughStages[frame]");
  expect(guide).toContain("{caption}");
  expect(guide).not.toContain("demoStageDetails");
  expect(guide).not.toContain("demoStages.map");
  expect(renderer).not.toContain("footer");
  expect(renderer).not.toContain("draw_stage_rail");
  expect(renderer).toContain(
    "frames = [add_step_label(frame, stage) for stage, frame in enumerate(stage_frames)]",
  );
});

test("connected walkthrough skips the connect frame and renumbers the remaining frames", () => {
  expect(walkthroughSteps(true)).toEqual([
    { frame: 1, caption: "Step 1: Search for Secret" },
    { frame: 2, caption: "Step 2: Copy ID in chat" },
    { frame: 3, caption: "Step 3: You're authenticated!" },
  ]);
  expect(walkthroughSteps(false)).toEqual([
    { frame: 0, caption: "Step 1: Connect Bitwarden" },
    { frame: 1, caption: "Step 2: Search for Secret" },
    { frame: 2, caption: "Step 3: Copy ID in chat" },
    { frame: 3, caption: "Step 4: You're authenticated!" },
  ]);
});

test("the picker waits for the initial connection check and resets playback on connection changes", () => {
  expect(picker).toContain("(connected || !refreshing) &&");
  expect(picker).toMatch(
    /<FirstActionGuide\s+key=\{connected \? "connected" : "disconnected"\}[\s\S]*?connected=\{connected\}/,
  );
  expect(guide).toContain("connected ? connectedWalkthrough : fullWalkthrough");
  expect(guide).toContain("const { frame, caption } = steps[stage]");
  expect(guide).toContain("setStage(0)");
});

test("demo media ships one still per step", () => {
  expect(media).toContain("export const walkthroughStages: string[]");
  const stageBlock = media.slice(media.indexOf("export const walkthroughStages"));
  expect(stageBlock.split("data:image/png;base64,").length - 1).toBe(4);
});

test("the GitHub animation uses the same timing as the panel", () => {
  expect(renderer).toContain("STAGE_DURATIONS = [3000, 3000, 3000, 5000]");
  expect(renderer).toContain("duration=STAGE_DURATIONS");
});

test("demo art uses a light, inviting palette", () => {
  expect(renderer).toContain("BG, CARD, LINE = '#F8FAFC', '#FFFFFF', '#75839A'");
  expect(renderer).toContain(
    "INK, MUTED, BLUE, GREEN = '#14213D', '#475569', '#174DB7', '#17643F'",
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
    /source=\{\{ uri: walkthroughStages\[frame\] \}\}[\s\S]*?style=\{styles\.playOverlay\}[\s\S]*?<Pressable\s+accessibilityRole="button"\s+accessibilityLabel="Play walkthrough"\s+onPress=\{start\}/,
  );
  expect(guide).toContain("...StyleSheet.absoluteFillObject");
  expect(guide).not.toContain("Stop demo");
});

test("playing demo does not introduce a competing Get Started button", () => {
  expect(guide).not.toContain('title="Get Started"');
  expect(guide).not.toContain("Stop demo");
});

test("the artwork and caption stay on the same step when playback is stopped", () => {
  expect(guide).toContain("source={{ uri: walkthroughStages[frame] }}");
  expect(guide).not.toContain("walkthroughPoster");
});

test("reduced motion disables playback and keeps the current step still", () => {
  expect(guide).toContain("AccessibilityInfo.isReduceMotionEnabled()");
  expect(guide).toContain('"reduceMotionChanged"');
  expect(guide).toContain("if (reduce) setPlaying(false)");
  expect(guide).toContain("reduceMotion === false");
});
