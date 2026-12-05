import type { Selection } from "../shared/contracts.js";
import { unavailable, type BitwardenActions } from "./bitwarden.js";

const lifetimeMs = 10 * 60_000;
const limit = 128;

export class ApprovalRequired extends Error {
  constructor() {
    super(
      "No usable approval for this action in this chat. Approve it in the Bitwarden composer picker.",
    );
  }
}

interface Grant {
  agentId: string;
  selection: Selection;
  target: string;
  expiresAt: number;
  used: boolean;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export class Approvals {
  private readonly grants = new Map<string, Grant>();
  private closed = false;

  constructor(private readonly actions: BitwardenActions) {}

  private key(agentId: string, { secretId, action }: Selection) {
    return JSON.stringify([agentId, secretId, action]);
  }

  add(agentId: string, selection: Selection, target: string) {
    this.prune();
    const key = this.key(agentId, selection);
    if (this.closed || (this.grants.size >= limit && !this.grants.has(key)))
      throw new Error(unavailable);
    this.revoke(agentId, selection);
    const controller = new AbortController();
    const expiresAt = Date.now() + lifetimeMs;
    const timer = setTimeout(() => this.revoke(agentId, selection), lifetimeMs);
    timer.unref();
    this.grants.set(key, { agentId, selection, target, expiresAt, used: false, controller, timer });
    return { expiresAt };
  }

  list(agentId: string) {
    this.prune();
    return {
      approvals: [...this.grants.values()]
        .filter((grant) => grant.agentId === agentId)
        .map(({ selection: { secretId, action }, expiresAt, used }) =>
          used ? { secretId, action, expiresAt, used } : { secretId, action, expiresAt },
        ),
    };
  }

  async run(agentId: string, selection: Selection, signal: AbortSignal) {
    this.prune();
    const grant = this.grants.get(this.key(agentId, selection));
    if (!grant || grant.used) throw new ApprovalRequired();
    const claimWrite = () => {
      if (grant.used || grant.controller.signal.aborted || Date.now() >= grant.expiresAt)
        return false;
      grant.used = true;
      return true;
    };
    return this.actions.run(selection, grant.target, claimWrite, signal, grant.controller.signal);
  }

  private prune() {
    const now = Date.now();
    for (const grant of this.grants.values())
      if (grant.expiresAt <= now) this.revoke(grant.agentId, grant.selection);
  }

  revoke(agentId: string, selection: Selection) {
    const key = this.key(agentId, selection);
    const grant = this.grants.get(key);
    if (!grant) return false;
    this.grants.delete(key);
    clearTimeout(grant.timer);
    grant.controller.abort();
    return true;
  }

  revokeAgent(agentId: string) {
    for (const grant of this.grants.values())
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection);
  }

  clear() {
    for (const grant of this.grants.values()) this.revoke(grant.agentId, grant.selection);
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
