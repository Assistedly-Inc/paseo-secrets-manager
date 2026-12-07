/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { loginProvider, serviceNames, type LoginProvider } from "../shared/services.js";
import { ActionRow } from "./action-row.js";
import { SecretNameLink } from "./secret-name-link.js";
import { secretStatus, type SecretRows } from "./secret-refs.js";

type Entry = Parameters<typeof ActionRow>[0]["entry"];
interface Colors {
  foreground: string;
  foregroundMuted: string;
  statusSuccess: string;
  statusDanger: string;
}

export function SecretRow({
  row,
  theme,
  busy,
  expanded,
  onToggle,
  onApprove,
  onAddName,
  credentialNames,
  onAuthenticate,
  onRevoke,
}: {
  row: SecretRows<Entry>[number];
  theme: {
    colors: Colors & { accent: string; border: string; surface1: string; surface2: string };
  };
  busy: boolean;
  expanded: boolean;
  onToggle(): void;
  onAddName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onApprove(entry: Entry): void;
  onAuthenticate(provider: LoginProvider): void;
  onRevoke(): void;
}) {
  const { secret, available, active, requested, configured } = row;
  const { name } = secret;
  const label = name || "Unnamed secret";
  const isOn = active.length > 0;
  const provider = loginProvider(name);
  const status = secretStatus(active.length, available.length, requested, configured);
  const highlight = isOn ? theme.colors.statusSuccess : theme.colors.foreground;
  const title = (
    <View style={{ flex: 1, gap: 2 }}>
      <SecretNameLink
        name={name}
        color={isOn ? highlight : theme.colors.accent}
        disabled={busy}
        onAddName={onAddName}
      />
      {status && (
        <Text style={{ color: isOn ? highlight : theme.colors.foregroundMuted }}>{status}</Text>
      )}
    </View>
  );
  let borderColor = expanded ? theme.colors.accent : theme.colors.border;
  if (isOn) borderColor = theme.colors.statusSuccess;
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          padding: 10,
          minHeight: 44,
          borderWidth: 1,
          borderRadius: 8,
          borderColor,
          backgroundColor: isOn ? theme.colors.surface2 : theme.colors.surface1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {title}
          {configured && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Actions for ${label}`}
              accessibilityState={{ expanded }}
              onPress={onToggle}
              style={{
                minWidth: 36,
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text accessible={false} style={{ color: theme.colors.foregroundMuted }}>
                {expanded ? "▾" : "▸"}
              </Text>
            </Pressable>
          )}
          {provider && (
            <SignInControl
              provider={provider}
              color={theme.colors.accent}
              busy={busy}
              onAuthenticate={onAuthenticate}
            />
          )}
          {isOn && <OffButton label={label} theme={theme} disabled={busy} onPress={onRevoke} />}
        </View>
        {configured && expanded && (
          <SecretDetails
            requested={requested}
            isOn={isOn}
            available={available}
            theme={theme}
            busy={busy}
            onApprove={onApprove}
            onAddName={onAddName}
            credentialNames={credentialNames}
          />
        )}
      </View>
    </View>
  );
}

export function OffButton({
  label,
  theme,
  disabled,
  onPress,
}: {
  label: string;
  theme: { colors: { statusDanger: string; surface1: string } };
  disabled: boolean;
  onPress(): void;
}) {
  const red = theme.colors.statusDanger;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: true, disabled }}
      accessibilityLabel={label}
      accessibilityHint="Turns off the unused approval for this chat"
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 32,
        minWidth: 48,
        paddingHorizontal: 8,
        borderWidth: 1,
        borderRadius: 999,
        borderColor: red,
        backgroundColor: theme.colors.surface1,
        opacity: Math.min(disabled ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Text style={{ color: red, fontSize: 12, fontWeight: "600" }}>Off</Text>
    </Pressable>
  );
}

function SignInControl({
  provider,
  color,
  busy,
  onAuthenticate,
}: {
  provider: LoginProvider;
  color: string;
  busy: boolean;
  onAuthenticate(provider: LoginProvider): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Authenticate ${serviceNames[provider]} with OneCLI`}
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={() => onAuthenticate(provider)}
      style={({ pressed }) => ({
        flexDirection: "row",
        minHeight: 44,
        minWidth: 44,
        alignItems: "center",
        justifyContent: "center",
        opacity: Math.min(busy ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Icon name="LogIn" color={color} size={18} />
    </Pressable>
  );
}

function SecretDetails({
  requested,
  isOn,
  available,
  theme,
  busy,
  onApprove,
  onAddName,
  credentialNames,
}: {
  requested: boolean;
  isOn: boolean;
  available: Entry[];
  theme: {
    colors: { foreground: string; foregroundMuted: string; statusSuccess: string; accent: string };
  };
  busy: boolean;
  onApprove(entry: Entry): void;
  onAddName(name: string): void;
  credentialNames: ReadonlyMap<string, string>;
}) {
  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const green = theme.colors.statusSuccess;
  return (
    <View style={{ gap: 10, paddingTop: 8 }}>
      {requested && <Text style={muted}>Review the pending request above.</Text>}
      {!available.length && !isOn && !requested && (
        <Text style={muted}>
          See the list above for recent results or to clear an old approval.
        </Text>
      )}
      {available.map((entry) => (
        <ActionRow
          key={entry.action}
          entry={entry}
          foreground={foreground}
          muted={muted}
          green={green}
          disabled={busy}
          onApprove={() => onApprove(entry)}
          linkColor={theme.colors.accent}
          credentialNames={credentialNames}
          onAddName={onAddName}
        />
      ))}
    </View>
  );
}
