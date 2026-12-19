/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Button, Image, Pressable, StyleSheet, Text, View } from "react-native";
import {
  demoStageDetails,
  demoStages,
  firecrawlDashboard,
  firecrawlSetupGuide,
  type firstActionStep,
} from "./first-action-copy.js";
import { walkthroughStages } from "./walkthrough-media.js";

const stageDurations = [3000, 3000, 3000, 5000];

export function FirstActionGuide({
  theme,
  step,
  onDraftSearch,
}: {
  theme: PluginButtonContentProps["theme"];
  step: ReturnType<typeof firstActionStep>;
  onDraftSearch(): void;
}) {
  const [playing, setPlaying] = useState(false);
  const [stage, setStage] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    let receivedPreference = false;
    function updatePreference(reduce: boolean) {
      if (!active) return;
      if (!receivedPreference && !reduce) setPlaying(true);
      receivedPreference = true;
      setReduceMotion(reduce);
      if (reduce) setPlaying(false);
    }
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      updatePreference,
    );
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduce) => (receivedPreference ? undefined : updatePreference(reduce)),
      () => {
        if (!receivedPreference) updatePreference(true);
      },
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  // One step is shown at a time and the copy follows the frame on screen.
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (stage < demoStages.length - 1) setStage(stage + 1);
      else setPlaying(false);
    }, stageDurations[stage] ?? 3000);
    return () => clearTimeout(timer);
  }, [playing, stage]);

  function start() {
    setStage(0);
    setPlaying(true);
  }

  function open(url: string) {
    setLinkError(false);
    void openExternalUrl(url).catch(() => setLinkError(true));
  }
  const { colors } = theme;
  const muted = { color: colors.foregroundMuted, fontSize: 13 };
  return (
    <View
      style={{
        gap: 6,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        padding: 8,
        backgroundColor: colors.surface1,
      }}
    >
      {!mediaError && (
        <View style={{ position: "relative" }}>
          <Image
            accessible={false}
            source={{ uri: walkthroughStages[stage] }}
            resizeMode="contain"
            onError={() => setMediaError(true)}
            style={{ width: "100%", aspectRatio: 720 / 295, borderRadius: 6 }}
          />
          {!playing && reduceMotion === false && (
            <View pointerEvents="box-none" style={styles.playOverlay}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Play walkthrough"
                onPress={start}
                style={({ pressed }) => [styles.playButton, pressed && styles.playButtonPressed]}
              >
                <Text accessible={false} style={styles.playIcon}>
                  ▶
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
      <View style={{ gap: 2 }}>
        {stage !== 0 && (
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            {`Step ${stage + 1} of ${demoStages.length}: ${demoStages[stage]}`}
          </Text>
        )}
        <Text style={muted}>{demoStageDetails[stage]}</Text>
      </View>
      {reduceMotion && (
        <Text style={muted}>Reduced motion is on, so the walkthrough shows a still frame.</Text>
      )}
      {step === "setup" && (
        <View style={{ gap: 4 }}>
          <Text style={muted}>
            Sign in on Firecrawl’s website. Save its API key in Bitwarden and have your host admin
            configure a Firecrawl search action that accepts a query. A browser sign-in alone does
            not let the agent search.
          </Text>
          <Button
            title="Open Firecrawl sign-in / API keys"
            onPress={() => open(firecrawlDashboard)}
          />
          <Button title="Firecrawl host setup guide" onPress={() => open(firecrawlSetupGuide)} />
        </View>
      )}
      {step === "ready" && (
        <View style={{ gap: 4 }}>
          <Text style={muted}>Add the Bitwarden Secrets ID to your draft.</Text>
          <Button title="Add Firecrawl record ID to draft" onPress={onDraftSearch} />
        </View>
      )}
      {linkError && <Text style={muted}>That link could not be opened.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  playButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "#14213D",
    alignItems: "center",
    justifyContent: "center",
  },
  playButtonPressed: { backgroundColor: "#244781" },
  playIcon: { color: "#fff", fontSize: 23, marginLeft: 3 },
});
