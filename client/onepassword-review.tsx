/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import { useRpc, useSubscription, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import type { z } from "zod";
import {
  decideOnePasswordRequest,
  onePasswordPending,
  onePasswordRequest,
} from "../shared/onepassword.js";
import { ApprovalDecisions } from "./approval-decisions.js";

export function OnePasswordReview({
  agentId,
  theme,
  now,
}: {
  agentId: string;
  theme: PluginButtonContentProps["theme"];
  now: number;
}) {
  const load = useRpc(onePasswordRequest);
  const decide = useRpc(decideOnePasswordRequest);
  const [request, setRequest] =
    useState<z.output<typeof onePasswordRequest.output>["request"]>(null);
  const [notice, setNotice] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useSubscription(onePasswordPending, {}, () => setNotice((previous) => previous + 1));
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const { request: next } = await load({ agentId });
        if (live) setRequest(next);
      } catch {
        if (live) setRequest(null);
      }
    }
    void refresh();
    return () => {
      live = false;
    };
  }, [agentId, load, notice]);

  async function review(approve: boolean) {
    if (!request || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const { accepted } = await decide({ agentId, requestId: request.id, approve });
      setRequest((current) => (current?.id === request.id ? null : current));
      if (!accepted) setMessage("This 1Password request is no longer pending.");
      else
        setMessage(
          approve
            ? "Approved. Running the 1Password action once."
            : "Denied. No 1Password field was read or sent.",
        );
    } catch {
      setMessage("Could not confirm your decision. Check whether the request is still pending.");
    } finally {
      setBusy(false);
    }
  }

  const pending = request && request.expiresAt > now ? request : null;
  const foreground = { color: theme.colors.foreground };
  if (!pending && !message) return null;
  return (
    <View style={{ gap: 6, padding: 8, backgroundColor: theme.colors.surface2 }}>
      {pending && (
        <>
          <Text style={foreground}>1Password · {pending.action}</Text>
          <Text style={foreground}>
            {pending.method} {pending.url}
          </Text>
          <Text style={foreground}>Field: {pending.reference}</Text>
          <Text style={foreground}>
            Approve once to send this field as a bearer credential to the HTTPS destination above.
            Only the HTTP status goes to the agent.
          </Text>
          <ApprovalDecisions
            approveDisabled={busy}
            denyDisabled={busy}
            onApprove={() => void review(true)}
            onDeny={() => void review(false)}
          />
        </>
      )}
      {message && (
        <Text accessibilityLiveRegion="polite" style={foreground}>
          {message}
        </Text>
      )}
    </View>
  );
}
