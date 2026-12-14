/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";
import type { z } from "zod";
import { oneCliProviders } from "../shared/contracts.js";
import { serviceNames, type LoginProvider } from "../shared/services.js";
import { ZapierAppSignIn } from "./zapier-app-sign-in.js";
import { filterSignInApps } from "./sign-in-apps.js";

type Catalog = z.output<typeof oneCliProviders.output>;

export function AppSignIn(props: {
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
}) {
  const [mode, setMode] = useState<"zapier" | "onecli">("zapier");
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          title="Zapier apps"
          disabled={mode === "zapier"}
          onPress={() => setMode("zapier")}
        />
        <Button
          title="OneCLI apps"
          disabled={mode === "onecli"}
          onPress={() => setMode("onecli")}
        />
      </View>
      {mode === "zapier" ? <ZapierAppSignIn theme={props.theme} /> : <OneCliAppSignIn {...props} />}
    </View>
  );
}

function OneCliAppSignIn({
  theme,
  busy,
  onAuthenticate,
}: {
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
}) {
  const load = useRpc(oneCliProviders);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let active = true;
    void load({})
      .catch(() => ({ status: "unavailable" as const }))
      .then((result) => {
        if (active) setCatalog(result);
        return undefined;
      });
    return () => {
      active = false;
    };
  }, [load, attempt]);

  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const available = catalog?.status === "ready" ? catalog.providers : [];
  const matches = filterSignInApps(available, query);
  let status = "";
  if (!catalog) status = "Loading sign-in options…";
  else if (catalog.status === "unavailable") {
    status = "App sign-in is unavailable. Check OneCLI settings on this Paseo host.";
  } else if (!available.length) status = "This host has no supported apps available for sign-in.";
  else if (!matches.length) status = "No matching apps. Try another app or provider name.";

  return (
    <View style={{ gap: 8 }}>
      <Text style={muted}>
        Use OneCLI for CLI or direct API access. Finish sign-in in the browser on the Paseo host.
        Connecting an app does not grant this chat access.
      </Text>
      {available.length > 0 && (
        <TextInput
          accessibilityLabel="Search apps by app or provider name"
          placeholder="Search apps (e.g. Google or Microsoft)"
          placeholderTextColor={theme.colors.foregroundMuted}
          value={query}
          onChangeText={setQuery}
          style={[
            foreground,
            { padding: 8, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8 },
          ]}
        />
      )}
      {status && (
        <Text accessibilityLiveRegion="polite" style={muted}>
          {status}
        </Text>
      )}
      {catalog?.status === "unavailable" && (
        <Button
          title="Retry app sign-in"
          onPress={() => {
            setCatalog(null);
            setAttempt(attempt + 1);
          }}
        />
      )}
      {matches.length > 0 && (
        <ScrollView style={{ maxHeight: 210 }} keyboardShouldPersistTaps="handled">
          {matches.map((provider) => (
            <Button
              key={provider}
              title={`Sign in to ${serviceNames[provider]}`}
              disabled={busy}
              onPress={() => onAuthenticate(provider)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}
