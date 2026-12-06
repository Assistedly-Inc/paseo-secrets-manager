import { useRpc, type PluginButtonIconProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { connectionStatus } from "../shared/contracts.js";
import {
  readConnectionStatus,
  refreshConnectionStatus,
  statusInterval,
  subscribeConnectionStatus,
} from "./connection-status.js";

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
