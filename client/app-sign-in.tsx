/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { openExternalUrl, useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Button, Image, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { signInOptions, zapierSignIn } from "../shared/contracts.js";
import type { LoginProvider } from "../shared/services.js";
import { zapierAppName } from "../shared/zapier-sign-in.js";
import { findSignInApps, routeSignInApp, type SignInApp } from "./sign-in-apps.js";
import { appIcons } from "./sign-in-icons.js";

type Result = z.output<typeof zapierSignIn.output>;
type Options = z.output<typeof signInOptions.output>;

function resultMessage(result: Result) {
  switch (result.status) {
    case "consent_required":
      return `Finish signing in to ${result.service} in your browser, then check the connection here.`;
    case "already_connected":
      return `${result.service} is connected. This does not grant this chat access.`;
    case "not_connected":
      return `${result.service} is not connected yet.`;
    case "choose_app":
      return "Which app do you want to connect?";
    case "not_found":
      return "No matching app found. Try the full app name.";
    case "not_configured":
      return "Sign-in for this app isn’t configured on this host. Ask your host administrator to set it up.";
    case "unavailable":
      return "App sign-in is temporarily unavailable. Try again or ask your host administrator.";
  }
}

export function AppSignIn({
  theme,
  busy,
  onAuthenticate,
}: {
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
}) {
  const load = useRpc(signInOptions);
  const signIn = useRpc(zapierSignIn);
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void load({}).then(
      (value) => {
        if (live) setOptions(value);
        return undefined;
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [load, attempt]);

  const disabled = busy || working || !options;
  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const apps = findSignInApps(options?.providers ?? [], query);

  async function openConsent(url: string) {
    setLinkError(false);
    try {
      await openExternalUrl(url);
    } catch {
      setLinkError(true);
    }
  }

  async function start(app: SignInApp, checkOnly = false) {
    if (!options || disabled) return;
    setResult(null);
    setLinkError(false);
    const route = routeSignInApp(app, options.providers, options.zapierConfigured);
    if (route.kind === "onecli") {
      onAuthenticate(route.provider);
      return;
    }
    setWorking(true);
    try {
      const response = await signIn({ app: route.app, checkOnly });
      if (!mounted.current) return;
      setResult(response);
      if (response.status === "consent_required") await openConsent(response.url);
    } catch {
      setResult({ status: "unavailable" });
    } finally {
      setWorking(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <TextInput
        accessibilityLabel="Search apps"
        placeholder="Search apps (e.g. Google or Microsoft)"
        placeholderTextColor={theme.colors.foregroundMuted}
        value={query}
        editable={!busy && !working}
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
      {!query.trim() && (
        <Text accessibilityRole="header" style={muted}>
          Popular apps
        </Text>
      )}
      <ScrollView
        style={{ maxHeight: 230 }}
        contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}
        keyboardShouldPersistTaps="handled"
      >
        {apps.map((app) => (
          <Pressable
            key={app.name}
            accessibilityLabel={`Sign in to ${app.name}`}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => void start(app)}
            style={({ pressed }) => ({
              flexBasis: "48%",
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 6,
              gap: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: 8,
              backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
              opacity: disabled ? 0.6 : 1,
            })}
          >
            {appIcons[app.name] ? (
              <Image
                accessible={false}
                source={{ uri: appIcons[app.name] }}
                style={{ width: 20, height: 20 }}
              />
            ) : (
              <Icon name="AppWindow" size={20} color={theme.colors.foregroundMuted} />
            )}
            <Text numberOfLines={2} style={[foreground, { flexShrink: 1 }]}>
              {app.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {!options &&
        (failed ? (
          <Button
            title="Retry loading apps"
            onPress={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          />
        ) : (
          <Text style={muted}>Loading sign-in options…</Text>
        ))}
      {options?.zapierConfigured &&
        query.trim() &&
        zapierAppName.safeParse(query).success &&
        !apps.some(({ name }) => name.toLowerCase() === query.trim().toLowerCase()) && (
          <Button
            title={`Find “${query.trim()}”`}
            disabled={disabled}
            onPress={() => void start({ name: query.trim() })}
          />
        )}
      <ConnectionFeedback
        result={result}
        working={working}
        disabled={disabled}
        linkError={linkError}
        foreground={foreground}
        muted={muted}
        onLookup={(name, checkOnly) => void start({ name }, checkOnly)}
        onOpen={(url) => void openConsent(url)}
      />
    </View>
  );
}

function ConnectionFeedback({
  result,
  working,
  disabled,
  linkError,
  foreground,
  muted,
  onLookup,
  onOpen,
}: {
  result: Result | null;
  working: boolean;
  disabled: boolean;
  linkError: boolean;
  foreground: { color: string };
  muted: { color: string };
  onLookup(name: string, checkOnly?: boolean): void;
  onOpen(url: string): void;
}) {
  if (working)
    return (
      <Text accessibilityLiveRegion="polite" style={muted}>
        Checking connection…
      </Text>
    );
  if (!result) return null;
  return (
    <View style={{ gap: 4 }}>
      <Text accessibilityLiveRegion="polite" style={foreground}>
        {resultMessage(result)}
      </Text>
      {result.status === "choose_app" &&
        result.options.map((name) => (
          <Button key={name} title={name} disabled={disabled} onPress={() => onLookup(name)} />
        ))}
      {result.status === "consent_required" && (
        <Button
          title="Reopen sign-in page"
          disabled={disabled}
          onPress={() => onOpen(result.url)}
        />
      )}
      {(result.status === "consent_required" || result.status === "not_connected") && (
        <Button
          title="Check connection"
          disabled={disabled}
          onPress={() => onLookup(result.service, true)}
        />
      )}
      {linkError && <Text style={foreground}>Could not open the sign-in page automatically.</Text>}
    </View>
  );
}
