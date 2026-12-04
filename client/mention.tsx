/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useComposer, useRpc, type PluginComposerItemProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { listSecrets } from "../shared/contracts.js";
import { matchingSecrets, replaceMention, trailingMention } from "./secret-refs.js";

type Secrets = z.output<typeof listSecrets.output>["secrets"];

export function BitwardenMention(props: PluginComposerItemProps) {
  const composer = useComposer();
  const mention = trailingMention(composer.prompt);
  if (!mention || composer.context !== "agent") return null;
  return <Suggestions {...props} query={mention.query} />;
}

function Suggestions({ theme, query }: PluginComposerItemProps & { query: string }) {
  const list = useRpc(listSecrets);
  const composer = useComposer();
  const [secrets, setSecrets] = useState<Secrets>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void list({})
        .then(({ secrets: found }) => {
          if (!active) return;
          setSecrets(found);
          setStatus("ready");
          return undefined;
        })
        .catch(() => {
          if (active) setStatus("error");
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [list]);

  const prompt = composer.prompt;
  const foreground = { color: theme.colors.foreground };
  const matches = matchingSecrets(secrets ?? [], query).slice(0, 5);
  function choose(secretId: string) {
    const next = replaceMention(composer.prompt, prompt, secretId);
    if (next === null) return;
    composer.setPrompt(next);
    void composer
      .focus({ selection: { start: next.length, end: next.length } })
      .catch(() => undefined);
  }

  if (status === "loading") return <Text style={foreground}>Looking up Bitwarden secrets…</Text>;
  if (status === "error")
    return (
      <Text style={foreground}>
        Could not load Bitwarden secrets. Open the Bitwarden picker to retry.
      </Text>
    );
  if (secrets === null)
    return <Text style={foreground}>Connect from the Bitwarden picker to insert IDs.</Text>;
  return (
    <View style={{ gap: 5 }}>
      <Text style={foreground}>
        {matches.length ? "Bitwarden · Insert secret ID" : "No matching Bitwarden secrets."}
      </Text>
      {matches.map(({ name, secretId }) => (
        <Pressable key={secretId} accessibilityRole="button" onPress={() => choose(secretId)}>
          <Text style={foreground}>
            {name || "Unnamed secret"} · …{secretId.slice(-8)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
