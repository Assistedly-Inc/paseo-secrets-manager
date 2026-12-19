/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Button, Image, Text, View } from "react-native";
import {
  demoStageDetails,
  demoStages,
  firecrawlDashboard,
  firecrawlSetupGuide,
  type firstActionStep,
} from "./first-action-copy.js";
import { walkthroughPoster, walkthroughStages } from "./walkthrough-media.js";

const stageDurations = [4000, 4000, 4000, 6000];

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
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => {
      setReduceMotion(reduce);
      if (reduce) setPlaying(false);
    });
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (active) setReduceMotion(reduce);
        return undefined;
      })
      .catch(() => undefined);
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
    }, stageDurations[stage] ?? 4000);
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
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600" }}>
        Stop Bots from Seeing Your Secrets!
      </Text>
      {!mediaError && (
        <Image
          accessible={false}
          accessibilityLabel={
            playing
              ? `Step ${stage + 1} of ${demoStages.length}: ${demoStages[stage]}`
              : "Walkthrough preview"
          }
          source={{ uri: playing ? walkthroughStages[stage] : walkthroughPoster }}
          resizeMode="contain"
          onError={() => setMediaError(true)}
          style={{ width: "100%", aspectRatio: 720 / 295, borderRadius: 6 }}
        />
      )}
      {playing ? (
        <View style={{ gap: 2 }}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {`Step ${stage + 1} of ${demoStages.length}`}
          </Text>
          <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            {demoStages[stage]}
          </Text>
          <Text style={muted}>{demoStageDetails[stage]}</Text>
        </View>
      ) : (
        <Text style={muted}>
          Play the demo to walk through the {demoStages.length} steps. It uses sample data and makes
          no requests.
        </Text>
      )}
      {!mediaError && !playing && !reduceMotion && <Button title="Play demo" onPress={start} />}
      {playing && <Button title="Get Started" onPress={() => setPlaying(false)} />}
      {reduceMotion && (
        <Text style={muted}>Reduced motion is on, so the walkthrough shows a still frame.</Text>
      )}
      {step === "connect" && (
        <Text style={muted}>
          To start, select Connect Bitwarden below. Never paste a token into chat.
        </Text>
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
          <Text style={muted}>
            The Firecrawl search action is ready. Select it below to add only the record ID to your
            draft.
          </Text>
          <Button title="Add Firecrawl record ID to draft" onPress={onDraftSearch} />
        </View>
      )}
      {linkError && <Text style={muted}>That link could not be opened.</Text>}
    </View>
  );
}
