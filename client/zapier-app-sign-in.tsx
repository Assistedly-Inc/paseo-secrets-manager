/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Button, Text, View } from "react-native";
import type { z } from "zod";
import { zapierSignIn } from "../shared/contracts.js";
import { zapierAppName } from "../shared/zapier-sign-in.js";

type Result = z.output<typeof zapierSignIn.output>;

function resultMessage(result: Result) {
  switch (result.status) {
    case "consent_required":
      return `Review the permissions for ${result.service} in your browser, then check the connection here. Sign-in is not complete yet.`;
    case "already_connected":
      return `${result.service} is connected in Zapier. This does not grant this chat access.`;
    case "not_connected":
      return `${result.service} is not connected in Zapier.`;
    case "choose_app":
      return "Which app do you want to connect?";
    case "not_found":
      return "Zapier found no matching app. Try the full app name.";
    case "not_configured":
      return "Zapier MCP sign-in is not configured on this host. Ask your host administrator to set it up.";
    case "unavailable":
      return "Zapier MCP could not check or prepare the connection. Verify the host’s Zapier MCP setup.";
  }
}

export function ZapierAppSignIn({ theme }: Pick<PluginButtonContentProps, "theme">) {
  const signIn = useRpc(zapierSignIn);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const foreground = { color: theme.colors.foreground };

  async function lookup(app: string, checkOnly = false) {
    if (busy || !zapierAppName.safeParse(app).success) return;
    setBusy(true);
    setQuery(app);
    setResult(null);
    setLinkError(false);
    try {
      setResult(await signIn({ app, checkOnly }));
    } catch {
      setResult({ status: "unavailable" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: theme.colors.foregroundMuted }}>
        Connect an account for Zapier actions. No Bitwarden token needed. Connecting does not enable
        actions or grant this chat access.
      </Text>
      <TextInput
        accessibilityLabel="Zapier app name"
        placeholder="App name (e.g. Slack or Notion)"
        placeholderTextColor={theme.colors.foregroundMuted}
        value={query}
        editable={!busy}
        maxLength={80}
        onChangeText={(value) => {
          setQuery(value);
          setResult(null);
          setLinkError(false);
        }}
        style={[
          foreground,
          { padding: 8, borderWidth: 1, borderColor: theme.colors.border, borderRadius: 8 },
        ]}
      />
      <Button
        title={busy ? "Checking Zapier…" : "Find app in Zapier"}
        disabled={busy || !zapierAppName.safeParse(query).success}
        onPress={() => void lookup(query)}
      />
      {result && (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {resultMessage(result)}
        </Text>
      )}
      {result?.status === "choose_app" &&
        result.options.map((app) => (
          <Button key={app} title={app} onPress={() => void lookup(app)} />
        ))}
      {result?.status === "consent_required" && (
        <Button
          title={`Authenticate ${result.service} in Zapier`}
          onPress={() => {
            setLinkError(false);
            void openExternalUrl(result.url).catch(() => setLinkError(true));
          }}
        />
      )}
      {(result?.status === "consent_required" || result?.status === "not_connected") && (
        <Button title="Check connection" onPress={() => void lookup(result.service, true)} />
      )}
      {linkError && <Text style={foreground}>Could not open the Zapier consent page.</Text>}
    </View>
  );
}
