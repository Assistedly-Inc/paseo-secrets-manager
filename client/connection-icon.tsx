import { useRpc, type PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { connectionStatus } from "../shared/contracts.js";
import {
  readConnectionStatus,
  refreshConnectionStatus,
  statusInterval,
  subscribeConnectionStatus,
} from "./connection-status.js";

const approvalStyles = StyleSheet.create({ dimmed: { opacity: 0.35 } });

export function SecretsApprovalIcon({ size, theme }: PluginButtonIconProps) {
  const [canBlink, setCanBlink] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo?.addEventListener("reduceMotionChanged", (reduced) => {
      changed = true;
      if (active) setCanBlink(!reduced);
    });
    void AccessibilityInfo?.isReduceMotionEnabled()
      .then((reduced) => {
        if (active && !changed) setCanBlink(!reduced);
        return undefined;
      })
      .catch(() => undefined);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  useEffect(() => {
    if (!canBlink) return;
    const timer = setInterval(() => setDimmed((value) => !value), 800);
    return () => clearInterval(timer);
  }, [canBlink]);
  return (
    <View style={canBlink && dimmed ? approvalStyles.dimmed : undefined}>
      <Icon name="KeyRound" color={theme.colors.statusWarning} size={size} />
    </View>
  );
}

export function SecretsKeyIcon({ host, size, color, theme }: PluginButtonIconProps) {
  const check = useRpc(connectionStatus);
  const hostId = host.id;
  const subscribe = useCallback(
    (listener: () => void) => subscribeConnectionStatus(hostId, listener),
    [hostId],
  );
  const snapshot = useCallback(() => readConnectionStatus(hostId), [hostId]);
  const connected = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    function refresh() {
      void refreshConnectionStatus(hostId, async () => (await check({})).connected);
    }
    refresh();
    const timer = setInterval(refresh, statusInterval);
    return () => clearInterval(timer);
  }, [check, hostId]);
  let tint = color;
  if (connected === true) tint = theme.colors.statusSuccess;
  if (connected === false) tint = theme.colors.statusDanger;
  return <Icon name="KeyRound" color={tint} size={size} />;
}
