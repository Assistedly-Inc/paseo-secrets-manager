export type ConnectionStatus = boolean | undefined;

interface HostStatus {
  connected: ConnectionStatus;
  checkedAt: number;
  listeners: Set<() => void>;
  pending?: Promise<void>;
  disconnectEpoch: number;
  disconnecting: boolean;
}

const hosts = new Map<string, HostStatus>();
export const statusInterval = 60_000;

function hostStatus(hostId: string): HostStatus {
  const existing = hosts.get(hostId);
  if (existing) return existing;
  const status: HostStatus = {
    connected: undefined,
    checkedAt: 0,
    disconnectEpoch: 0,
    disconnecting: false,
    listeners: new Set(),
  };
  hosts.set(hostId, status);
  return status;
}

export function readConnectionStatus(hostId: string) {
  return hostStatus(hostId).connected;
}

export function subscribeConnectionStatus(hostId: string, listener: () => void) {
  const { listeners } = hostStatus(hostId);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setConnectionStatus(hostId: string, connected: ConnectionStatus) {
  const status = hostStatus(hostId);
  status.pending = undefined;
  status.checkedAt = connected === undefined ? 0 : Date.now();
  if (status.connected === connected) return;
  status.connected = connected;
  for (const listener of status.listeners) listener();
}

/** One check per visible host, regardless of how many composers are open. */
export function refreshConnectionStatus(hostId: string, check: () => Promise<boolean>) {
  const status = hostStatus(hostId);
  if (status.disconnecting) return;
  if (status.pending) return status.pending;
  if (status.checkedAt && Date.now() - status.checkedAt < statusInterval) return;
  const finish = (connected: boolean) => {
    if (status.pending === pending) setConnectionStatus(hostId, connected);
  };
  const pending = Promise.resolve()
    .then(check)
    .then(finish, () => finish(false));
  status.pending = pending;
  return pending;
}

export function isDisconnecting(hostId: string) {
  return hostStatus(hostId).disconnecting;
}

export function disconnectEpoch(hostId: string) {
  return hostStatus(hostId).disconnectEpoch;
}

/** Invalidate older checks and setup responses on this client, even if deletion fails. */
export function beginDisconnect(hostId: string) {
  const status = hostStatus(hostId);
  if (status.disconnecting) return;
  status.disconnecting = true;
  const epoch = ++status.disconnectEpoch;
  setConnectionStatus(hostId, undefined);
  return (connected: false | undefined) => {
    if (!status.disconnecting || status.disconnectEpoch !== epoch) return;
    status.disconnecting = false;
    setConnectionStatus(hostId, connected);
  };
}
