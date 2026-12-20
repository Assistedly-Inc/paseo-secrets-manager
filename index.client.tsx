/* oxlint-disable react-perf/jsx-no-new-function-as-prop */
import type {
  PluginButtonContentProps,
  PluginButtonRegistration,
  PluginClientContext,
} from "@getpaseo/plugin/client";
import { SecretsApprovalIcon, SecretsKeyIcon } from "./client/connection-icon.js";
import { BitwardenSettings } from "./client/connect.js";
import { BitwardenMention } from "./client/mention.js";
import { BitwardenPicker } from "./client/picker.js";
import { onePasswordPending } from "./shared/onepassword.js";
import { pendingRequests, spreadsheetRequests } from "./shared/contracts.js";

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
  const findComposer = (agentId: string) => client.composers({ agentId })[0];
  function SecretsPicker(props: PluginButtonContentProps) {
    return <BitwardenPicker {...props} findComposer={findComposer} />;
  }
  const pills = new Map<string, PluginButtonRegistration>();
  const lifetime = new AbortController();
  let pending = new Set<string>();
  function presentation(needsApproval: boolean) {
    const label = needsApproval ? "Secrets · Approval needed" : "Secrets & sign-in";
    return {
      label,
      title: needsApproval
        ? label
        : "See the first-action guide, review secret actions, search Bitwarden secrets, or sign in to apps",
      icon: needsApproval ? SecretsApprovalIcon : SecretsKeyIcon,
    };
  }
  function updatePending(agentIds: string[]) {
    const previous = pending;
    pending = new Set(agentIds);
    for (const [id, pill] of pills) {
      const needsApproval = pending.has(id);
      if (needsApproval !== previous.has(id)) pill.update(presentation(needsApproval));
    }
  }
  let bitwardenPending: string[] = [];
  let spreadsheetPending: string[] = [];
  let onePasswordPendingAgents: string[] = [];
  function updateAll() {
    updatePending([...bitwardenPending, ...spreadsheetPending, ...onePasswordPendingAgents]);
  }
  const onePasswordSubscription = client.subscribe(
    onePasswordPending,
    {},
    ({ agentIds }) => {
      onePasswordPendingAgents = agentIds;
      updateAll();
    },
    {
      onClosed: () => {
        onePasswordPendingAgents = [];
        updateAll();
      },
    },
  );
  void onePasswordSubscription.ready.catch(() => undefined);
  const spreadsheetSubscription = client.subscribe(
    spreadsheetRequests,
    {},
    ({ agentIds }) => {
      spreadsheetPending = agentIds;
      updateAll();
    },
    {
      onClosed: () => {
        spreadsheetPending = [];
        updateAll();
      },
    },
  );
  void spreadsheetSubscription.ready.catch(() => undefined);
  const pendingSubscription = client.subscribe(
    pendingRequests,
    {},
    ({ agentIds }) => {
      bitwardenPending = agentIds;
      updateAll();
    },
    {
      onClosed: () => {
        bitwardenPending = [];
        updateAll();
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
          ...presentation(pending.has(agent.id)),
          behavior: { kind: "popover", Content: SecretsPicker },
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
    spreadsheetSubscription();
    onePasswordSubscription();
    removeMention();
    lifetime.abort();
    for (const id of pills.keys()) remove(id);
  };
}
