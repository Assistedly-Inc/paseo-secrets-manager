/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import { openExternalUrl, useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Button, Image, Text, View } from "react-native";
import type { z } from "zod";
import { signInOptions, zapierSignIn } from "../shared/contracts.js";
import type { LoginProvider } from "../shared/services.js";
import {
  findLeadingServiceApps,
  findSuiteApps,
  routeSignInApp,
  signInSuiteLabels,
  type SignInApp,
  type SignInSuite,
} from "./sign-in-apps.js";
import { appIcons, serviceStripIcons } from "./sign-in-icons.js";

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
  suite,
  query = "",
  theme,
  busy,
  onAuthenticate,
  onBack,
  toolbarControls,
}: {
  suite: SignInSuite;
  query?: string;
  theme: PluginButtonContentProps["theme"];
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
  onBack?(): void;
  toolbarControls?: ReactNode;
}) {
  const load = useRpc(signInOptions);
  const signIn = useRpc(zapierSignIn);
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [working, setWorking] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const mounted = useRef(false);
  const iconStrip = toolbarControls !== undefined;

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
  const label = signInSuiteLabels[suite];
  const apps = selectApps(options, iconStrip, suite, query);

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

  const icons = iconStrip ? serviceStripIcons : appIcons;
  const feedback = (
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
  );
  function retry() {
    setFailed(false);
    setAttempt((value) => value + 1);
  }

  const appButtons = apps.map((app) => (
    <Pressable
      key={app.name}
      accessibilityLabel={`Sign in to ${app.name}`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => void start(app)}
      style={({ pressed }) => ({
        ...(iconStrip
          ? { width: 44, flexShrink: 0, justifyContent: "center" }
          : { flexBasis: "48%" }),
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
      {icons[app.name] && (
        <Image
          accessible={false}
          source={{ uri: icons[app.name] }}
          style={{ width: 20, height: 20 }}
        />
      )}
      {!icons[app.name] && !iconStrip && (
        <Icon name="AppWindow" size={20} color={theme.colors.foregroundMuted} />
      )}
      {!iconStrip && (
        <Text numberOfLines={2} style={[foreground, { flexShrink: 1 }]}>
          {app.name}
        </Text>
      )}
    </Pressable>
  ));
  return (
    <View style={{ gap: 8 }}>
      <DirectoryHeader label={label} theme={theme} onBack={onBack} />
      {iconStrip ? (
        <ServiceToolbar theme={theme} loading={options === null && !failed}>
          {toolbarControls}
          <ServiceStripItems
            theme={theme}
            loaded={options !== null}
            failed={failed}
            empty={apps.length === 0}
            onRetry={retry}
          >
            {appButtons}
          </ServiceStripItems>
        </ServiceToolbar>
      ) : (
        <ScrollView
          style={{ maxHeight: 230 }}
          contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}
          keyboardShouldPersistTaps="handled"
        >
          {appButtons}
        </ScrollView>
      )}
      {!iconStrip && (
        <AppSignInStatus
          loaded={options !== null}
          failed={failed}
          empty={apps.length === 0}
          searching={Boolean(query.trim())}
          label={label}
          muted={muted}
          onRetry={retry}
        />
      )}
      {feedback}
    </View>
  );
}

function DirectoryHeader({
  label,
  theme,
  onBack,
}: {
  label: string;
  theme: PluginButtonContentProps["theme"];
  onBack?: () => void;
}) {
  if (!onBack) return null;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        columnGap: 8,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.foreground, fontWeight: "700" }}
      >
        {label} apps
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}
      >
        <Text style={{ color: theme.colors.accent }}>Back to secrets</Text>
      </Pressable>
    </View>
  );
}

const scrollButtonWidth = 44;
const toolbarGap = 4;

const skeletonServices = Object.keys(serviceStripIcons);

function ServiceStripItems({
  theme,
  loaded,
  failed,
  empty,
  onRetry,
  children,
}: {
  theme: PluginButtonContentProps["theme"];
  loaded: boolean;
  failed: boolean;
  empty: boolean;
  onRetry(): void;
  children: ReactNode;
}) {
  const { colors } = theme;
  if (failed) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Could not load more services. Retry loading apps"
        onPress={onRetry}
        style={{
          width: scrollButtonWidth,
          height: 44,
          flexShrink: 0,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 8,
          backgroundColor: colors.surface1,
        }}
      >
        <Icon name="RefreshCw" size={18} color={colors.foreground} />
      </Pressable>
    );
  }
  if (!loaded) {
    return skeletonServices.map((service, index) => (
      <View
        key={service}
        accessible={index === 0}
        accessibilityLabel={index === 0 ? "Loading more sign-in services" : undefined}
        accessibilityLiveRegion={index === 0 ? "polite" : undefined}
        style={{
          width: scrollButtonWidth,
          height: 44,
          flexShrink: 0,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: colors.surface2,
          borderRadius: 8,
          backgroundColor: colors.surface1,
        }}
      >
        <View
          style={{ width: 20, height: 20, borderRadius: 5, backgroundColor: colors.surface2 }}
        />
      </View>
    ));
  }
  if (empty) {
    return (
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted }}>
        No other services
      </Text>
    );
  }
  return children;
}

function ServiceToolbar({
  theme,
  loading,
  children,
}: {
  theme: PluginButtonContentProps["theme"];
  loading: boolean;
  children: ReactNode;
}) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [offset, setOffset] = useState(0);
  const overflows = !loading && rowWidth > 0 && contentWidth - rowWidth > 1;
  const viewportWidth = Math.max(0, rowWidth - scrollButtonWidth - toolbarGap);
  const end = Math.max(0, contentWidth - viewportWidth);
  const atEnd = end - offset <= 1;

  function scrollServices() {
    // Advance one icon less than a full page so the next group has context.
    const step = Math.max(1, Math.floor(viewportWidth / (scrollButtonWidth + toolbarGap)) - 1);
    scroll.current?.scrollTo({
      x: atEnd ? 0 : Math.min(end, offset + step * (scrollButtonWidth + toolbarGap)),
      animated: true,
    });
  }

  return (
    <View
      onLayout={({ nativeEvent }) => setRowWidth(nativeEvent.layout.width)}
      style={{ flexDirection: "row", alignItems: "center", gap: toolbarGap }}
    >
      <ScrollView
        ref={scroll}
        horizontal
        scrollEnabled={!loading}
        style={{ flex: 1, minWidth: 0, height: 44 }}
        contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: toolbarGap }}
        onContentSizeChange={setContentWidth}
        onScroll={({ nativeEvent }) => setOffset(nativeEvent.contentOffset.x)}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {overflows && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={atEnd ? "Back to first services" : "Scroll right for more services"}
          onPress={scrollServices}
          style={({ pressed }) => ({
            width: scrollButtonWidth,
            height: 44,
            flexShrink: 0,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderRadius: 8,
            borderColor: theme.colors.border,
            backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
          })}
        >
          <Icon
            name={atEnd ? "ChevronLeft" : "ChevronRight"}
            size={20}
            color={theme.colors.foreground}
          />
        </Pressable>
      )}
    </View>
  );
}

function AppSignInStatus({
  loaded,
  failed,
  empty,
  searching,
  label,
  muted,
  onRetry,
}: {
  loaded: boolean;
  failed: boolean;
  empty: boolean;
  searching: boolean;
  label: string;
  muted: { color: string };
  onRetry(): void;
}) {
  if (!loaded) {
    return failed ? (
      <Button title="Retry loading apps" onPress={onRetry} />
    ) : (
      <Text style={muted}>Loading sign-in options…</Text>
    );
  }
  if (!empty) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={muted}>
      {searching
        ? `No matching ${label} apps.`
        : `No ${label} apps are available for sign-in on this host.`}
    </Text>
  );
}

function selectApps(
  options: Options | null,
  iconStrip: boolean,
  suite: SignInSuite,
  query: string,
) {
  if (!options) return [];
  return iconStrip
    ? findLeadingServiceApps(options.providers, options.zapierConfigured)
    : findSuiteApps(suite, options.providers, query, options.zapierConfigured);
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
