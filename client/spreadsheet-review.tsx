/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import { useRpc, useSubscription, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import type { z } from "zod";
import {
  spreadsheetRequest,
  spreadsheetRequests,
  decideSpreadsheetRequest,
} from "../shared/contracts.js";

import { ApprovalDecisions } from "./approval-decisions.js";
import { spreadsheetDisclosure } from "./spreadsheet-browser.js";

export function SpreadsheetReview({
  agentId,
  theme,
  now,
}: {
  agentId: string;
  theme: PluginButtonContentProps["theme"];
  now: number;
}) {
  const load = useRpc(spreadsheetRequest);
  const decide = useRpc(decideSpreadsheetRequest);
  const [request, setRequest] =
    useState<z.output<typeof spreadsheetRequest.output>["request"]>(null);
  const [notice, setNotice] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useSubscription(spreadsheetRequests, {}, () => setNotice((previous) => previous + 1));
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const { request: next } = await load({ agentId });
        if (live) setRequest(next);
      } catch {
        // A closed picker or a reloading plugin has no actionable result.
      }
    }
    void refresh();
    return () => {
      live = false;
    };
  }, [agentId, notice, load]);

  async function review(approve: boolean) {
    if (!request || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { accepted } = await decide({ agentId, requestId: request.id, approve });
      setRequest((current) => (current?.id === request.id ? null : current));
      if (!accepted) setMessage("This spreadsheet request is no longer pending.");
      else
        setMessage(
          approve
            ? "Approved. Checking Google Drive access."
            : "Denied. No Drive request was sent.",
        );
    } catch {
      setMessage("Could not submit your decision. Try again if the request is still pending.");
    } finally {
      setBusy(false);
    }
  }

  if (!request || request.expiresAt <= now) {
    return message ? (
      <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foreground }}>
        {message}
      </Text>
    ) : null;
  }
  return (
    <View style={{ gap: 6, padding: 8, backgroundColor: theme.colors.surface2 }}>
      <Text style={{ color: theme.colors.foreground }}>
        {request.nextPage ? "List the next page for this chat" : "List spreadsheets for this chat"}
      </Text>
      <Text style={{ color: theme.colors.foregroundMuted }}>{spreadsheetDisclosure}</Text>
      <Text style={{ color: theme.colors.foregroundMuted }}>
        This approval will share the names and IDs with the chat agent.
      </Text>
      <ApprovalDecisions
        approveDisabled={busy}
        denyDisabled={busy}
        onApprove={() => void review(true)}
        onDeny={() => void review(false)}
      />
      {message && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foreground }}>
          {message}
        </Text>
      )}
    </View>
  );
}
