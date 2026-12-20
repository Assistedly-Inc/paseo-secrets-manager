/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react-perf/jsx-no-new-array-as-prop, react-perf/jsx-no-new-function-as-prop */
import { useState } from "react";
import type { z } from "zod";
import { Pressable, Text, View } from "react-native";
import type { catalog } from "../shared/contracts.js";
import { actionDescription, actionTitle } from "./action-copy.js";
import { ApprovalDecisions } from "./approval-decisions.js";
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
  onDeny,
  denyDisabled = disabled,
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
  onDeny?: () => void;
  denyDisabled?: boolean;
  linkColor: string;
  credentialNames: ReadonlyMap<string, string>;
  onAddId(id: string): void;
}) {
  const [details, setDetails] = useState(false);
  const query = requestedQuery ?? entry.query;
  const conciseSearch = compact && requested && entry.auth === "firecrawl-search";
  let detailsLabel = query ? "Review search query" : "View action details";
  if (conciseSearch) detailsLabel = "Technical details";
  else if (details) detailsLabel = "Hide action details";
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
      {conciseSearch && (
        <>
          <Text style={foreground}>Send this search to Firecrawl? It may use credits.</Text>
          {query && (
            <Text selectable style={foreground}>
              {query}
            </Text>
          )}
        </>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        onPress={() => setDetails(!details)}
        style={{ minHeight: 32, justifyContent: "center", cursor: "pointer" }}
      >
        <Text style={foreground}>{detailsLabel}</Text>
      </Pressable>
      {details && (
        <ActionDetails
          {...{
            entry,
            foreground,
            muted,
            compact,
            conciseSearch,
            query,
            credentialNames,
            linkColor,
            disabled,
            onAddId,
          }}
        />
      )}
      <ActionControls
        canApprove={canApprove}
        needsReview={Boolean(query) && !conciseSearch && !details}
        disabled={disabled}
        denyDisabled={denyDisabled}
        onApprove={onApprove}
        onDeny={onDeny}
        muted={muted}
        approvalAccent={approvalAccent}
      />
    </View>
  );
}

function ActionDetails({
  entry,
  foreground,
  muted,
  compact,
  conciseSearch,
  query,
  credentialNames,
  linkColor,
  disabled,
  onAddId,
}: Pick<
  Parameters<typeof ActionRow>[0],
  | "entry"
  | "foreground"
  | "muted"
  | "compact"
  | "credentialNames"
  | "linkColor"
  | "disabled"
  | "onAddId"
> & { conciseSearch?: boolean; query?: string }) {
  const basic = entry.auth === "basic" || entry.auth === "dataforseo-keyword-overview";
  const primaryLabel = basic ? "Password:" : "Primary credential:";
  const secondaryLabel = basic ? "Login:" : "Secondary credential:";
  return (
    <View style={{ gap: 4 }}>
      {!conciseSearch && <Text style={muted}>{actionDescription(entry)}</Text>}
      {compact && <ActionDestination entry={entry} foreground={foreground} />}
      {query && !conciseSearch && (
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
  );
}

function ActionControls({
  canApprove,
  needsReview,
  disabled,
  denyDisabled,
  onApprove,
  onDeny,
  muted,
  approvalAccent,
}: {
  canApprove: boolean;
  needsReview: boolean;
  disabled: boolean;
  denyDisabled: boolean;
  onApprove(): void;
  onDeny?: () => void;
  muted: TextColor;
  approvalAccent: string;
}) {
  return (
    <>
      {!canApprove && (
        <Text style={muted}>Ask the agent to propose a search query for approval.</Text>
      )}
      {onDeny && canApprove && needsReview && (
        <Text style={muted}>Open Review search query to enable Approve once.</Text>
      )}
      {onDeny ? (
        <ApprovalDecisions
          approveDisabled={disabled || !canApprove || needsReview}
          denyDisabled={denyDisabled}
          onApprove={onApprove}
          onDeny={onDeny}
        />
      ) : null}
      {!onDeny && canApprove && (
        <ApprovalButton
          color={approvalAccent}
          title="Turn on for one use"
          disabled={disabled}
          onPress={onApprove}
        />
      )}
    </>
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
