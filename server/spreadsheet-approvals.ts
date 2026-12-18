import { randomUUID } from "node:crypto";

const waitMs = 75_000; // Leave time for OneCLI's own approval within Paseo's tool deadline.
type Decision = "approved" | "denied" | "expired" | "cancelled" | "busy";
interface Request {
  id: string;
  expiresAt: number;
  nextPage: boolean;
}

export class SpreadsheetApprovals {
  private readonly pending = new Map<string, Request & { finish(decision: Decision): void }>();
  private readonly listeners = new Set<() => void>();

  subscribe(notify: () => void) {
    this.listeners.add(notify);
    notify();
    return () => {
      this.listeners.delete(notify);
    };
  }

  agents() {
    return [...this.pending.keys()];
  }

  get(agentId: string): Request | null {
    const item = this.pending.get(agentId);
    return (item && { id: item.id, expiresAt: item.expiresAt, nextPage: item.nextPage }) || null;
  }

  wait(agentId: string, nextPage: boolean, signal: AbortSignal): Promise<Decision> {
    if (signal.aborted) return Promise.resolve("cancelled");
    if (this.pending.has(agentId) || this.pending.size >= 64) return Promise.resolve("busy");
    return new Promise((resolve) => {
      const abort = () => finish("cancelled");
      const finish = (decision: Decision) => {
        if (this.pending.get(agentId) !== request) return;
        this.pending.delete(agentId);
        signal.removeEventListener("abort", abort);
        clearTimeout(timer);
        // The map identity check makes this a one-shot completion.
        // oxlint-disable-next-line promise/no-multiple-resolved
        resolve(decision);
        for (const notify of this.listeners) notify();
      };
      const request = { id: randomUUID(), nextPage, expiresAt: Date.now() + waitMs, finish };
      const timer = setTimeout(() => finish("expired"), waitMs);
      timer.unref();
      signal.addEventListener("abort", abort, { once: true });
      this.pending.set(agentId, request);
      for (const notify of this.listeners) notify();
    });
  }

  decide(agentId: string, requestId: string, approve: boolean) {
    const request = this.pending.get(agentId);
    if (!request || request.id !== requestId || request.expiresAt <= Date.now()) return false;
    request.finish(approve ? "approved" : "denied");
    return true;
  }

  cancel(agentId: string) {
    this.pending.get(agentId)?.finish("cancelled");
  }
}
