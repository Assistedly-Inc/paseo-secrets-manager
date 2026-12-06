/* oxlint-disable react-perf/jsx-no-new-object-as-prop */
import { useEffect, useState } from "react";
import { useRpc, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { z } from "zod";
import { listActionReceipts } from "../shared/contracts.js";
import type { Receipt } from "../shared/receipts.js";

const statusLabels = {
  denied: "Denied · not sent",
  expired: "Approval request expired · not sent",
  cancelled: "Approval request cancelled · not sent",
  "not-sent": "Stopped before sending",
  "no-result": "No confirmed result · check the service before retrying",
} satisfies Record<Exclude<Receipt["outcome"], number>, string>;

export function RecentReceipts({
  agentId,
  theme,
}: {
  agentId: string;
  theme: PluginButtonContentProps["theme"];
}) {
  const list = useRpc(listActionReceipts);
  const [data, setData] = useState<z.output<typeof listActionReceipts.output> | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await list({ agentId });
        if (live) setData(next);
      } catch {
        if (live) setData({ receipts: [], incomplete: true });
      } finally {
        if (live) timer = setTimeout(() => void refresh(), 5000);
      }
    }
    void refresh();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [agentId, list]);

  const muted = { color: theme.colors.foregroundMuted };
  const foreground = { color: theme.colors.foreground };
  return (
    <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
      {!data && <Text style={muted}>Loading local action receipts…</Text>}
      {data?.incomplete && (
        <Text style={muted}>Local action history is unavailable or incomplete.</Text>
      )}
      {data && !data.incomplete && data.receipts.length === 0 && (
        <Text style={muted}>No recent action receipts for this chat.</Text>
      )}
      {data?.receipts.map(({ id, service, action, at, outcome }) => (
        <View key={id} style={{ gap: 2 }}>
          <Text style={foreground}>
            {service} · {action}
          </Text>
          <Text style={muted}>
            {new Date(at).toLocaleString()} ·{" "}
            {typeof outcome === "number" ? `HTTP ${outcome}` : statusLabels[outcome]}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
