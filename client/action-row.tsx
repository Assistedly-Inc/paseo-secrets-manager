/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { VaultPressable as Pressable } from "./vault-controls.js";
import { useState } from "react";
import type { z } from "zod";
import { Text, View } from "react-native";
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
  expiresAt,
  foreground,
  muted,
  green,
  disabled,
  onApprove,
  onDeny,
  linkColor,
  credentialNames,
  onAddId,
}: {
  entry: z.output<typeof catalog.output>["entries"][number];
  requested?: boolean;
  requestedQuery?: string;
  expiresAt?: number;
  foreground: TextColor;
  muted: TextColor;
  green: string;
  disabled: boolean;
  onApprove(): void;
  onDeny?(): void;
  linkColor: string;
  credentialNames: ReadonlyMap<string, string>;
  onAddId(id: string): void;
}) {
  const [details, setDetails] = useState(false);
  const query = requestedQuery ?? entry.query;
  const canApprove = !entry.queryFromRequest || Boolean(requested && requestedQuery);
  const detailsButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: details }}
      accessibilityLabel={details ? "Hide request details" : "Show request details"}
      onPress={() => setDetails(!details)}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}
    >
      <Text style={foreground}>{details ? "Hide details" : "Details"}</Text>
    </Pressable>
  );
  const approveButton = canApprove ? (
    <ApprovalButton
      color={requested ? linkColor : green}
      filled={Boolean(requested)}
      title={requested ? "Approve once" : "Turn on for one use"}
      disabled={approvalDisabled(disabled, requested, query, details)}
      onPress={onApprove}
    />
  ) : (
    <Text style={muted}>Ask the agent to propose a search query for approval.</Text>
  );
  return (
    <View style={{ gap: 4 }}>
      {requested ? (
        <>
          {query && (
            <Text style={muted}>Open Details to review the exact search before approving.</Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            {approveButton}
            {onDeny && (
              <ApprovalButton
                title="Deny"
                color={foreground.color}
                filled={false}
                disabled={disabled}
                onPress={onDeny}
              />
            )}
            {detailsButton}
          </View>
        </>
      ) : (
        <SecretIdLink
          name={entry.name}
          id={entry.secretId}
          color={linkColor}
          disabled={disabled}
          onAddId={onAddId}
        />
      )}
      {(!requested || details) && (
        <ActionDestination entry={entry} query={query} foreground={foreground} muted={muted} />
      )}
      {!requested && detailsButton}
      {details && (
        <View style={{ gap: 4 }}>
          {expiresAt !== undefined && (
            <Text style={muted}>Expires at {new Date(expiresAt).toLocaleTimeString()}</Text>
          )}
          {!requested && <Text style={muted}>{actionDescription(entry)}</Text>}
          <Text selectable style={foreground}>
            Authentication: {entry.auth}
          </Text>
          <ActionCredentials
            entry={entry}
            foreground={foreground}
            linkColor={linkColor}
            disabled={disabled}
            credentialNames={credentialNames}
            onAddId={onAddId}
          />
        </View>
      )}
      {!requested && approveButton}
    </View>
  );
}

function approvalDisabled(
  disabled: boolean,
  requested: boolean | undefined,
  query: string | undefined,
  details: boolean,
) {
  return disabled || Boolean(requested && query && !details);
}

function ActionCredentials({
  entry,
  foreground,
  linkColor,
  disabled,
  credentialNames,
  onAddId,
}: Pick<
  Parameters<typeof ActionRow>[0],
  "entry" | "foreground" | "linkColor" | "disabled" | "credentialNames" | "onAddId"
>) {
  const basic = entry.auth === "basic" || entry.auth === "dataforseo-keyword-overview";
  const primaryLabel = basic ? "Password:" : "Primary credential:";
  const secondaryLabel = basic ? "Login:" : "Secondary credential:";
  return (
    <>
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
    </>
  );
}

function ActionDestination({
  entry,
  query,
  foreground,
  muted,
}: {
  entry: Parameters<typeof ActionRow>[0]["entry"];
  query?: string;
  foreground: TextColor;
  muted: TextColor;
}) {
  return (
    <>
      <Text style={foreground}>
        {entry.action} · {actionTitle(entry)}
      </Text>
      <Text selectable style={foreground}>
        <Text style={muted}>Destination: </Text>
        {entry.method} {entry.url}
      </Text>
      {query && (
        <Text selectable style={foreground}>
          <Text style={muted}>Search query: </Text>
          {query}
        </Text>
      )}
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
  filled,
  disabled,
  onPress,
}: {
  title: string;
  color: string;
  filled: boolean;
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
        backgroundColor: filled ? color : undefined,
        borderWidth: 1,
        borderRadius: 8,
        opacity: Math.min(disabled ? 0.5 : 1, pressed ? 0.75 : 1),
      })}
    >
      <Text style={{ color: filled ? "#142112" : color, textAlign: "center", fontWeight: "600" }}>
        {title}
      </Text>
    </Pressable>
  );
}
