// Native controls and the bounded secret rows use inline styles and handlers.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useState } from "react";
import { Button, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { listSecrets } from "../shared/contracts.js";
import { loginProvider, serviceNames } from "../shared/services.js";
import { MachineTokenDialog } from "./token-form.js";

type Secrets = NonNullable<z.output<typeof listSecrets.output>["secrets"]>;
const shown = 50;

function secretHint(provider: ReturnType<typeof loginProvider>, actions: readonly string[]) {
  if (provider) return `Authenticate ${serviceNames[provider]} from Secrets in a chat`;
  return actions.length === 0 ? "" : `used by ${actions.join(", ")}`;
}

function selectionHint(choice: { name: string; actions: readonly string[] }) {
  if (loginProvider(choice.name)) return ". Open Secrets in a chat to authenticate.";
  return choice.actions.length === 0 ? "" : ". Approve it from the Secrets pill in a chat.";
}

/** Connect screen: paste the machine token once, then pick from the secrets it can see. */
export function BitwardenSettings({ theme, host }: PluginSurfaceProps) {
  const list = useRpc(listSecrets);
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(shown);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(true);
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false);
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
      setMessage("Could not load secrets for this session.");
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
    setTokenDialogOpen(false);
    setQuery("");
    setLimit(shown);
    setMessage("");
  }

  const connected = secrets !== null;
  const filter = query.trim().toLowerCase();
  const matches = (secrets ?? []).filter(({ name, secretId }) =>
    `${name} ${secretId}`.toLowerCase().includes(filter),
  );
  const choice = secrets?.find(({ secretId }) => secretId === selected);

  return (
    <View style={{ gap: 12 }}>
      {!connected ? (
        <View style={card}>
          <Button
            title="Connect Bitwarden"
            disabled={busy}
            onPress={() => setTokenDialogOpen(true)}
          />
          {message ? (
            <Button title="Retry connection" disabled={busy} onPress={() => void refresh()} />
          ) : null}
        </View>
      ) : (
        <View style={card}>
          <Text style={foreground}>
            Connected · {secrets.length} accessible secret{secrets.length === 1 ? "" : "s"}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button title="Refresh" disabled={busy} onPress={() => void refresh()} />
            <Button
              title="Replace token"
              disabled={busy}
              onPress={() => setTokenDialogOpen(true)}
            />
          </View>
        </View>
      )}
      {busy ? <Text style={muted}>Working…</Text> : null}
      {tokenDialogOpen && (
        <MachineTokenDialog
          host={host}
          theme={theme}
          onConnected={onConnected}
          onClose={() => setTokenDialogOpen(false)}
        />
      )}
      {connected ? (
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
                const hint = secretHint(loginProvider(name), actions);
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
                      …{secretId.slice(-8)}
                      {hint && ` · ${hint}`}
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
                  {selectionHint(choice)}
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
