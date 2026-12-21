import type { PluginHostProps } from "@getpaseo/plugin/client";
import type { ReactElement } from "react";
import { expect, test, vi } from "vitest";
import { FirstActionHelp } from "../client/first-action-help.js";

const { openExternalUrl } = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));
vi.mock("@getpaseo/plugin/client", () => ({ openExternalUrl }));
vi.mock("react-native", () => ({
  Button: "Button",
  Pressable: "Pressable",
  Text: "Text",
  View: "View",
}));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: boolean) => [initial, vi.fn()],
}));

test("the inline help only opens the fixed checklist on request and can be dismissed separately", () => {
  openExternalUrl.mockResolvedValue(undefined);
  const dismiss = vi.fn();
  const theme = { colors: {} } as PluginHostProps["theme"];
  type Control = ReactElement<{ onPress(): void }>;
  const prompt = FirstActionHelp({ theme, onDismiss: dismiss }) as ReactElement<{
    children: [ReactElement, ReactElement<{ children: [Control, Control] }>, false];
  }>;
  const [link, dismissButton] = prompt.props.children[1].props.children;
  expect(openExternalUrl).not.toHaveBeenCalled();
  dismissButton.props.onPress();
  expect(dismiss).toHaveBeenCalledOnce();
  expect(openExternalUrl).not.toHaveBeenCalled();
  link.props.onPress();
  expect(openExternalUrl).toHaveBeenCalledExactlyOnceWith(
    "https://paseovault.com/paseo-security-checklist",
  );
});
