/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import { Text, View } from "react-native";
import { ActionRow } from "./action-row.js";
import { SecretIdLink } from "./secret-id-link.js";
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
  onAddId,
  credentialNames,
  onRevoke,
}: {
  row: SecretRows<Entry>[number];
  theme: {
    colors: Colors & { accent: string; border: string; surface1: string; surface2: string };
  };
  busy: boolean;
  expanded: boolean;
  onToggle(): void;
  onAddId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
  onApprove(entry: Entry): void;
  onRevoke(): void;
}) {
  const { secret, available, active, requested, configured } = row;
  const { name } = secret;
  const label = name || "Unnamed secret";
  const isOn = active.length > 0;
  const status = secretStatus(active.length, available.length, requested, configured);
  const highlight = isOn ? theme.colors.statusSuccess : theme.colors.foreground;
  let borderColor = expanded ? theme.colors.accent : theme.colors.border;
  if (isOn) borderColor = theme.colors.statusSuccess;
  return (
    <View
      style={{
        paddingHorizontal: 8,
        borderWidth: 1,
        borderRadius: 6,
        borderColor,
        backgroundColor: isOn ? theme.colors.surface2 : theme.colors.surface1,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <SecretIdLink
            name={name}
            id={secret.secretId}
            color={isOn ? highlight : theme.colors.accent}
            disabled={busy}
            onAddId={onAddId}
            compact
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`How Paseo can use ${label}`}
          accessibilityHint={status ?? "Not set up for use in chat"}
          accessibilityState={{ expanded }}
          onPress={onToggle}
          hitSlop={2}
          style={{
            minWidth: 40,
            minHeight: 28,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text accessible={false} style={{ color: theme.colors.foregroundMuted }}>
            {expanded ? "▾" : "▸"}
          </Text>
        </Pressable>
        {isOn && <OffButton label={label} theme={theme} disabled={busy} onPress={onRevoke} />}
      </View>
      {expanded && (
        <SecretDetails
          configured={configured}
          requested={requested}
          isOn={isOn}
          available={available}
          theme={theme}
          busy={busy}
          onApprove={onApprove}
          onAddId={onAddId}
          credentialNames={credentialNames}
        />
      )}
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
      hitSlop={2}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 28,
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

function SecretDetails({
  configured,
  requested,
  isOn,
  available,
  theme,
  busy,
  onApprove,
  onAddId,
  credentialNames,
}: {
  configured: boolean;
  requested: boolean;
  isOn: boolean;
  available: Entry[];
  theme: {
    colors: { foreground: string; foregroundMuted: string; statusSuccess: string; accent: string };
  };
  busy: boolean;
  onApprove(entry: Entry): void;
  onAddId(id: string): void;
  credentialNames: ReadonlyMap<string, string>;
}) {
  const foreground = { color: theme.colors.foreground };
  const muted = { color: theme.colors.foregroundMuted };
  const green = theme.colors.statusSuccess;
  if (!configured) {
    return (
      <Text style={{ ...muted, paddingVertical: 8 }}>
        This record is in Bitwarden, but isn’t set up for use in chat. Ask your Paseo host admin to
        set up what this key can do.
      </Text>
    );
  }
  return (
    <View style={{ gap: 10, paddingVertical: 8 }}>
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
          onAddId={onAddId}
        />
      ))}
    </View>
  );
}
