// Native controls and the bounded secret rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useState } from "react";
import { Button, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { listSecrets } from "../shared/contracts.js";
import { MachineTokenForm } from "./token-form.js";

type Secrets = NonNullable<z.output<typeof listSecrets.output>["secrets"]>;
const shown = 50;

/** Connect screen: paste the machine token once, then pick from the secrets it can see. */
export function BitwardenSettings({ theme, host }: PluginSurfaceProps) {
  const list = useRpc(listSecrets);
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(shown);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [replacing, setReplacing] = useState(false);
  const foreground = { color: theme.colors.foreground, fontSize: 14, lineHeight: 22 };
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };
  const card = {
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    gap: 12,
  };

  const refresh = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const { secrets: found } = await list({});
      setSecrets(found);
      setSelected((current) => (found?.some((row) => row.secretId === current) ? current : null));
    } catch {
      setSecrets(null);
      setSelected(null);
      setReplacing(false);
      setMessage("Could not load secrets. Retry with the saved token before replacing it.");
    } finally {
      setBusy(false);
    }
  }, [list]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function onConnected(found: Secrets) {
    setSecrets(found);
    setSelected(null);
    setReplacing(false);
    setQuery("");
    setLimit(shown);
    setMessage("");
  }

  const connected = secrets !== null;
  const showForm = !connected || replacing;
  const filter = query.trim().toLowerCase();
  const matches = (secrets ?? []).filter(({ name, secretId }) =>
    `${name} ${secretId}`.toLowerCase().includes(filter),
  );
  const choice = secrets?.find(({ secretId }) => secretId === selected);

  return (
    <View style={{ gap: 12 }}>
      {showForm ? (
        <View style={card}>
          <Text style={muted}>
            Paste a read-only Secrets Manager machine-account token. A saved token is never shown
            here.
          </Text>
          <MachineTokenForm
            host={host}
            theme={theme}
            disabled={busy}
            onConnected={onConnected}
            onCancel={replacing ? () => setReplacing(false) : undefined}
          />
          {!connected && message ? (
            <Button title="Retry saved token" disabled={busy} onPress={() => void refresh()} />
          ) : null}
        </View>
      ) : (
        <View style={card}>
          <Text style={foreground}>
            Connected · {secrets.length} accessible secret{secrets.length === 1 ? "" : "s"}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button title="Refresh" disabled={busy} onPress={() => void refresh()} />
            <Button title="Replace token" disabled={busy} onPress={() => setReplacing(true)} />
          </View>
        </View>
      )}
      {busy ? <Text style={muted}>Working…</Text> : null}
      {connected && !replacing ? (
        <View style={card}>
          <Text style={foreground}>Pick a secret</Text>
          {secrets.length === 0 ? (
            <Text style={muted}>
              This machine account cannot see any secrets. Grant it read access to a project in
              Bitwarden, then refresh.
            </Text>
          ) : (
            <>
              <TextInput
                accessibilityLabel="Filter by secret name or ID"
                placeholder="Filter by secret name or ID"
                placeholderTextColor={theme.colors.foregroundMuted}
                value={query}
                onChangeText={(search) => {
                  setQuery(search);
                  setLimit(shown);
                }}
                style={[
                  foreground,
                  {
                    backgroundColor: theme.colors.surface2,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                    borderRadius: 8,
                    padding: 12,
                  },
                ]}
              />
              {matches.length === 0 ? <Text style={muted}>No matching secrets.</Text> : null}
              {matches.slice(0, limit).map(({ secretId, name, actions }) => {
                const active = secretId === selected;
                return (
                  <Pressable
                    key={secretId}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, disabled: busy }}
                    disabled={busy}
                    onPress={() => setSelected(secretId)}
                    style={{
                      borderWidth: 1,
                      borderRadius: 8,
                      padding: 10,
                      gap: 2,
                      borderColor: active ? theme.colors.accent : theme.colors.border,
                      backgroundColor: active ? theme.colors.surface2 : theme.colors.surface1,
                    }}
                  >
                    <Text style={foreground}>
                      {active ? "✓ " : ""}
                      {name}
                    </Text>
                    <Text style={muted}>
                      …{secretId.slice(-8)} ·{" "}
                      {actions.length === 0
                        ? "no action configured"
                        : `used by ${actions.join(", ")}`}
                    </Text>
                  </Pressable>
                );
              })}
              {matches.length > limit ? (
                <Button title="Show more" onPress={() => setLimit(limit + shown)} />
              ) : null}
              {choice ? (
                <Text accessibilityLiveRegion="polite" style={foreground}>
                  Selected: {choice.name}
                  {choice.actions.length === 0
                    ? ". Add an HTTPS action for it in actions.json to use it in a chat."
                    : ". Approve it from the Secrets pill in a chat."}
                </Text>
              ) : null}
            </>
          )}
        </View>
      ) : null}
      <Text accessibilityLiveRegion="polite" style={foreground}>
        {message}
      </Text>
    </View>
  );
}
