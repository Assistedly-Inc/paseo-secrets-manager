/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Button, Image, Text, View } from "react-native";
import {
  demoStages,
  firecrawlDashboard,
  firecrawlSetupGuide,
  type firstActionStep,
} from "./first-action-copy.js";
import { walkthroughGif, walkthroughPoster } from "./walkthrough-media.js";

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
        Share a record ID, not a secret.
      </Text>
      <View
        accessibilityLabel="Demo stages: 1 Connect Bitwarden, 2 Choose Service, 3 Copy ID, 4 Send it Paseo, 5 No secrets"
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
      >
        {demoStages.map((stage, index) => (
          <View
            key={stage}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 999,
              paddingHorizontal: 6,
              paddingVertical: 2,
              backgroundColor: colors.surface2,
            }}
          >
            <View
              style={{
                minWidth: 16,
                height: 16,
                borderRadius: 8,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.accent,
              }}
            >
              <Text style={{ color: colors.accentForeground, fontSize: 11, fontWeight: "600" }}>
                {index + 1}
              </Text>
            </View>
            <Text style={{ color: colors.foreground, fontSize: 12 }}>{stage}</Text>
          </View>
        ))}
      </View>
      {!mediaError && (
        <Image
          accessible={false}
          source={{ uri: playing ? walkthroughGif : walkthroughPoster }}
          resizeMode="contain"
          onError={() => setMediaError(true)}
          style={{ width: "100%", aspectRatio: 2, borderRadius: 6 }}
        />
      )}
      <Text style={muted}>
        Demo: select the Firecrawl record to add only its ID to your Paseo draft. After you send it
        and approve the search, the agent replies with what it found using Firecrawl.
      </Text>
      {!mediaError && !playing && !reduceMotion && (
        <Button title="Play demo" onPress={() => setPlaying(true)} />
      )}
      {!mediaError && playing && <Button title="Get Started" onPress={() => setPlaying(false)} />}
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
            Add the Firecrawl record ID to your draft, type your search request, then send it when
            ready. Return here when approval is requested to review the query. An approved search
            may use Firecrawl credits.
          </Text>
          <Button title="Add Firecrawl record ID to draft" onPress={onDraftSearch} />
        </View>
      )}
      {linkError && (
        <Text accessibilityLiveRegion="polite" style={muted}>
          Could not open the browser. Try again.
        </Text>
      )}
    </View>
  );
}
