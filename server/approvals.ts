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
  outcome?: "in-flight" | "no-result" | number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export class Approvals {
  private readonly grants = new Map<string, Grant>();
  private readonly requests = new Map<
    string,
    { action: string; revision: string; expiresAt: number }
  >();
  private generation = 0;
  private closed = false;

  constructor(private readonly actions: BitwardenActions) {}

  private key(agentId: string, { secretId, action }: Selection) {
    return JSON.stringify([agentId, secretId, action]);
  }

  async request(agentId: string, action: string, signal: AbortSignal) {
    // Capture lifecycle state around the asynchronous config read.
    const generation = this.generation;
    const revision = await this.actions.requestTarget(action, signal);
    this.prune();
    if (
      this.closed ||
      signal.aborted ||
      generation !== this.generation ||
      (this.requests.size >= limit && !this.requests.has(agentId))
    )
      throw new Error(unavailable);
    const current = this.requests.get(agentId);
    if (current) {
      if (current.action !== action || current.revision !== revision) throw new Error(unavailable);
      return { action, expiresAt: current.expiresAt };
    }
    const expiresAt = Date.now() + lifetimeMs;
    this.requests.set(agentId, { action, revision, expiresAt });
    return { action, expiresAt };
  }

  dismiss(agentId: string, action: string, revision: string) {
    const request = this.requests.get(agentId);
    return (
      request?.action === action && request.revision === revision && this.requests.delete(agentId)
    );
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
    this.dismiss(agentId, selection.action, target);
    return { expiresAt };
  }

  list(agentId: string) {
    this.prune();
    return {
      request: this.requests.get(agentId) ?? null,
      approvals: [...this.grants.values()]
        .filter((grant) => grant.agentId === agentId)
        .map(({ selection: { secretId, action }, expiresAt, used, outcome }) =>
          used ? { secretId, action, expiresAt, used, outcome } : { secretId, action, expiresAt },
        ),
    };
  }

  async run(agentId: string, selection: Selection, signal: AbortSignal) {
    this.prune();
    const grant = this.grants.get(this.key(agentId, selection));
    if (!grant || grant.used) throw new ApprovalRequired();
    let claimedByThisCall = false;
    const claimAttempt = () => {
      if (grant.used || grant.controller.signal.aborted || Date.now() >= grant.expiresAt)
        return false;
      claimedByThisCall = true;
      grant.used = true;
      grant.outcome = "in-flight";
      return true;
    };
    try {
      const result = await this.actions.run(
        selection,
        grant.target,
        claimAttempt,
        signal,
        grant.controller.signal,
      );
      grant.outcome = result.status;
      return result;
    } catch (error) {
      if (grant.outcome === "in-flight" && claimedByThisCall) grant.outcome = "no-result";
      throw error;
    }
  }

  private prune() {
    const now = Date.now();
    for (const [agentId, request] of this.requests)
      if (request.expiresAt <= now) this.requests.delete(agentId);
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
    this.generation++;
    this.requests.delete(agentId);
    for (const grant of this.grants.values())
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection);
  }

  clear() {
    this.generation++;
    this.requests.clear();
    for (const grant of this.grants.values()) this.revoke(grant.agentId, grant.selection);
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
