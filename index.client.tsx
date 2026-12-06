import type { PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { SecretsKeyIcon } from "./client/connection-icon.js";
import { BitwardenSettings } from "./client/connect.js";
import { BitwardenMention } from "./client/mention.js";
import { BitwardenPicker } from "./client/picker.js";
import { pendingRequests } from "./shared/contracts.js";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "connection",
    title: "Bitwarden connection",
    icon: "KeyRound",
    Component: BitwardenSettings,
  });
  const removeMention = client.addComposerItem({
    id: "bitwarden-mention",
    Component: BitwardenMention,
  });
  const pills = new Map<string, PluginButtonRegistration>();
  const lifetime = new AbortController();
  let pending = new Set<string>();
  const label = (id: string) => (pending.has(id) ? "Secrets · Approval needed" : "Secrets");
  const pendingSubscription = client.subscribe(
    pendingRequests,
    {},
    ({ agentIds }) => {
      pending = new Set(agentIds);
      for (const [id, pill] of pills) pill.update({ label: label(id), title: label(id) });
    },
    {
      onClosed: () => {
        pending.clear();
        for (const pill of pills.values()) pill.update({ label: "Secrets", title: "Secrets" });
      },
    },
  );
  void pendingSubscription.ready.catch(() => undefined);
  function remove(id: string) {
    pills.get(id)?.remove();
    pills.delete(id);
  }
  function register(agent: {
    id: string;
    workspaceId?: string | null;
    archivedAt?: string | number | null;
  }) {
    if (agent.archivedAt || !agent.workspaceId) return remove(agent.id);
    if (pills.has(agent.id)) return;
    pills.set(
      agent.id,
      client.addComposerPill({
        id: "bitwarden",
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        button: {
          title: label(agent.id),
          label: label(agent.id),
          icon: SecretsKeyIcon,
          behavior: { kind: "popover", Content: BitwardenPicker },
        },
      }),
    );
  }
  void client.paseo.agents
    .list({ subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      if (lifetime.signal.aborted) return undefined;
      subscription.subscribe({
        snapshot({ entries }) {
          for (const id of pills.keys()) remove(id);
          for (const { agent } of entries) register(agent);
        },
        update(message) {
          if (message.type !== "agent_update") return;
          if (message.payload.kind === "upsert") register(message.payload.agent);
          else remove(message.payload.agentId);
        },
      });
      return undefined;
    })
    .catch(() => undefined);
  return () => {
    pendingSubscription();
    removeMention();
    lifetime.abort();
    for (const id of pills.keys()) remove(id);
  };
}
