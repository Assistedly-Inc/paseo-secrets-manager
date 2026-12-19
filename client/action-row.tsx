/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useState } from "react";
import type { z } from "zod";
import { Pressable, Text, View } from "react-native";
import type { catalog } from "../shared/contracts.js";
import { actionDescription, actionTitle } from "./action-copy.js";
import { SecretIdLink } from "./secret-id-link.js";

export interface TextColor {
  color: string;
}

export function ActionRow({
  entry,
  requested,
  requestedQuery,
  compact = false,
  foreground,
  muted,
  approvalAccent,
  disabled,
  onApprove,
  linkColor,
  credentialNames,
  onAddId,
}: {
  entry: z.output<typeof catalog.output>["entries"][number];
  requested?: boolean;
  requestedQuery?: string;
  compact?: boolean;
  foreground: TextColor;
  muted: TextColor;
  approvalAccent: string;
  disabled: boolean;
  onApprove(): void;
  linkColor: string;
  credentialNames: ReadonlyMap<string, string>;
  onAddId(id: string): void;
}) {
  const [details, setDetails] = useState(false);
  const basic = entry.auth === "basic" || entry.auth === "dataforseo-keyword-overview";
  const primaryLabel = basic ? "Password:" : "Primary credential:";
  const secondaryLabel = basic ? "Login:" : "Secondary credential:";
  const query = requestedQuery ?? entry.query;
  const showDetailsLabel = query ? "Review search query" : "View action details";
  const canApprove = !entry.queryFromRequest || Boolean(requested && requestedQuery);
  return (
    <View style={{ gap: 4 }}>
      {!compact && (
        <>
          <View
            style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6 }}
          >
            {requested && (
              <Text style={{ color: approvalAccent, fontWeight: "600" }}>Requested:</Text>
            )}
            <SecretIdLink
              name={entry.name}
              id={entry.secretId}
              color={linkColor}
              disabled={disabled}
              onAddId={onAddId}
            />
          </View>
          <Text style={foreground}>
            {entry.action} · {actionTitle(entry)}
          </Text>
          <ActionDestination entry={entry} foreground={foreground} />
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        onPress={() => setDetails(!details)}
        style={{ minHeight: 32, justifyContent: "center" }}
      >
        <Text style={foreground}>{details ? "Hide action details" : showDetailsLabel}</Text>
      </Pressable>
      {details && (
        <View style={{ gap: 4 }}>
          <Text style={muted}>{actionDescription(entry)}</Text>
          {compact && <ActionDestination entry={entry} foreground={foreground} />}
          {query && (
            <Text selectable style={foreground}>
              Search query: {query}
            </Text>
          )}
          <Text selectable style={foreground}>
            Authentication: {entry.auth}
          </Text>
          {entry.credentialIds.map((id, index) => (
            <View
              key={id}
              style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 6 }}
            >
              <Text style={foreground}>{index === 0 ? primaryLabel : secondaryLabel}</Text>
              <SecretIdLink
                name={index === 0 ? entry.name : (credentialNames.get(id) ?? "")}
                id={id}
                color={linkColor}
                disabled={disabled}
                onAddId={onAddId}
              />
            </View>
          ))}
        </View>
      )}
      {canApprove ? (
        <ApprovalButton
          color={approvalAccent}
          title={requested ? "Approve once" : "Turn on for one use"}
          disabled={disabled || Boolean(requested && query && !details)}
          onPress={onApprove}
        />
      ) : (
        <Text style={muted}>Ask the agent to propose a search query for approval.</Text>
      )}
    </View>
  );
}

function ActionDestination({
  entry,
  foreground,
}: {
  entry: z.output<typeof catalog.output>["entries"][number];
  foreground: TextColor;
}) {
  return (
    <>
      <Text selectable style={foreground}>
        {entry.method} {entry.url}
      </Text>
      {entry.binding && <Text style={foreground}>Worker binding: {entry.binding}</Text>}
      {entry.keywords && (
        <Text style={foreground}>U.S. English keywords: {entry.keywords.join(", ")}</Text>
      )}
    </>
  );
}

function ApprovalButton({
  title,
  color,
  disabled,
  onPress,
}: {
  title: string;
  color: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderColor: color,
        borderWidth: 1,
        borderRadius: 8,
        opacity: Math.min(disabled ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Text style={{ color, textAlign: "center", fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}
