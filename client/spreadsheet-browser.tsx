/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import { useSubscription, type PluginButtonContentProps } from "@getpaseo/plugin/client";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Button, Text, View } from "react-native";
import type { z } from "zod";
import { browseSpreadsheets } from "../shared/contracts.js";
import type { SignInSuite } from "./sign-in-apps.js";

export const spreadsheetDisclosure =
  "Read up to 50 spreadsheet names and IDs from Google Drive through OneCLI. No sheet contents are read and no files are changed.";

type Theme = PluginButtonContentProps["theme"];

export function SpreadsheetShortcut({
  suite,
  agentId,
  theme,
}: {
  suite: SignInSuite;
  agentId: string;
  theme: Theme;
}) {
  const [open, setOpen] = useState(false);
  if (suite !== "google") return null;
  return open ? (
    <SpreadsheetBrowser agentId={agentId} theme={theme} onClose={() => setOpen(false)} />
  ) : (
    <Button title="List spreadsheets" onPress={() => setOpen(true)} />
  );
}

export function SpreadsheetBrowser({
  agentId,
  theme,
  onClose,
}: {
  agentId: string;
  theme: Theme;
  onClose(): void;
}) {
  const [request, setRequest] = useState<{ pageToken?: string; sequence: number } | null>(null);
  const { colors } = theme;
  return (
    <Modal
      title="List spreadsheets"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal.Content
        style={{ backgroundColor: colors.surface0 }}
        contentContainerStyle={{ padding: 16, gap: 8 }}
      >
        {request === null ? (
          <>
            <Text style={{ color: colors.foreground }}>{spreadsheetDisclosure}</Text>
            <Text style={{ color: colors.foregroundMuted }}>
              Results stay here and aren’t added to chat.
            </Text>
            <Button title="Approve once" onPress={() => setRequest({ sequence: 1 })} />
            <Button title="Cancel" onPress={onClose} />
          </>
        ) : (
          <SpreadsheetPage
            key={request.sequence}
            agentId={agentId}
            theme={theme}
            pageToken={request.pageToken}
            onClose={onClose}
            onNext={(pageToken) => setRequest({ pageToken, sequence: request.sequence + 1 })}
          />
        )}
      </Modal.Content>
    </Modal>
  );
}

function SpreadsheetPage({
  agentId,
  theme,
  pageToken,
  onClose,
  onNext,
}: {
  agentId: string;
  theme: Theme;
  pageToken?: string;
  onClose(): void;
  onNext(pageToken: string): void;
}) {
  const [result, setResult] = useState<z.output<typeof browseSpreadsheets.event> | null>(null);
  const stream = useSubscription(
    browseSpreadsheets,
    { agentId, pageToken, approved: true },
    setResult,
  );
  const { colors } = theme;
  let error = result?.status === "error" ? result.message : null;
  if (!result && (stream.status === "error" || stream.status === "closed")) {
    error = "The spreadsheet listing didn’t complete. Close this window and try again.";
  }
  if (result?.status !== "ready")
    return (
      <>
        <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>
          {error ?? "Checking Google Drive access…"}
        </Text>
        <Button title={error ? "Close" : "Cancel"} onPress={onClose} />
      </>
    );
  const { files, incompleteSearch, nextPageToken } = result.page;
  return (
    <>
      {files.length === 0 && (
        <Text style={{ color: colors.foreground }}>No spreadsheets on this page.</Text>
      )}
      {files.length > 0 && (
        <ScrollView style={{ maxHeight: 240 }} contentContainerStyle={{ gap: 6 }}>
          {files.map(({ id, name }) => (
            <View key={id} style={{ paddingVertical: 4 }}>
              <Text selectable style={{ color: colors.foreground }}>
                {name || "Untitled spreadsheet"}
              </Text>
              <Text selectable style={{ color: colors.foregroundMuted }}>
                {id}
              </Text>
            </View>
          ))}
        </ScrollView>
      )}
      {incompleteSearch && (
        <Text style={{ color: colors.foregroundMuted }}>
          Google Drive reported that some results may be missing.
        </Text>
      )}
      {nextPageToken && <Button title="Approve next page" onPress={() => onNext(nextPageToken)} />}
      <Button title="Close" onPress={onClose} />
    </>
  );
}
