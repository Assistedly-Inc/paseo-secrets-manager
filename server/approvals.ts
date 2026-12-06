import { randomUUID } from "node:crypto";
import type { Selection } from "../shared/contracts.js";
import type { Receipt, ReceiptScope } from "../shared/receipts.js";
import type { ActionReceipts } from "./action-receipts.js";
import { unavailable, type ActionTarget, type BitwardenActions } from "./bitwarden.js";

const lifetimeMs = 10 * 60_000;
const limit = 128;

export class ApprovalRequired extends Error {
  constructor() {
    super(
      "No usable approval for this action in this chat. Approve it in the Bitwarden composer picker.",
    );
  }
}

interface PendingRequest {
  id: string;
  action: string;
  revision: string;
  expiresAt: number;
  finish(decision: Decision): void;
}

type Decision =
  | { status: "approved"; grant: Grant }
  | { status: "denied" | "expired" | "cancelled" };

interface Grant {
  reserved: boolean;
  agentId: string;
  selection: Selection;
  target: ActionTarget;
  expiresAt: number;
  used: boolean;
  outcome?: "in-flight" | "no-result" | number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export class Approvals {
  private readonly grants = new Map<string, Grant>();
  private readonly requests = new Map<string, PendingRequest>();
  private readonly running = new Set<Promise<unknown>>();
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    listener();
    return () => {
      this.listeners.delete(listener);
    };
  }

  pendingAgents() {
    return { agentIds: [...this.requests.keys()] };
  }

  private changed() {
    for (const listener of this.listeners) listener();
  }
  private generation = 0;
  private closed = false;

  constructor(
    private readonly actions: BitwardenActions,
    private readonly receipts?: ActionReceipts,
  ) {}

  private record(
    scope: ReceiptScope,
    action: string,
    target: ActionTarget,
    outcome: Receipt["outcome"],
  ) {
    this.receipts?.record(scope, action, target.service, outcome);
  }

  private key(agentId: string, { secretId, action }: Selection) {
    return JSON.stringify([agentId, secretId, action]);
  }

  async request(scope: ReceiptScope, action: string, signal: AbortSignal) {
    const { agentId } = scope;
    const generation = this.generation;
    const target = await this.actions.requestTarget(action, signal);
    this.prune();
    if (
      this.closed ||
      signal.aborted ||
      generation !== this.generation ||
      this.requests.size >= limit ||
      this.requests.has(agentId)
    )
      throw new Error(unavailable);
    const decision = await this.waitForDecision(scope, action, target, signal);
    if (decision.status !== "approved") return { action, status: decision.status };
    if (this.closed) {
      this.record(scope, action, decision.grant.target, "not-sent");
      throw new Error(unavailable);
    }
    const result = await this.runGrant(scope, decision.grant, signal);
    return { ...result, action };
  }

  private waitForDecision(
    scope: ReceiptScope,
    action: string,
    target: ActionTarget,
    signal: AbortSignal,
  ) {
    const { agentId } = scope;
    let resolve!: (decision: Decision) => void;
    const promise = new Promise<Decision>((settle) => {
      resolve = settle;
    });
    const abort = () => finish({ status: "cancelled" });
    const finish = (decision: Decision) => {
      if (this.requests.get(agentId) !== request) return;
      this.requests.delete(agentId);
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (decision.status !== "approved") this.record(scope, action, target, decision.status);
      resolve(decision);
      this.changed();
    };
    const request = {
      id: randomUUID(),
      action,
      revision: target.revision,
      expiresAt: Date.now() + lifetimeMs,
      finish,
    };
    const timer = setTimeout(() => finish({ status: "expired" }), lifetimeMs);
    timer.unref();
    this.requests.set(agentId, request);
    signal.addEventListener("abort", abort, { once: true });
    this.changed();
    return promise;
  }

  deny(agentId: string, id: string) {
    this.prune();
    const request = this.requests.get(agentId);
    if (!request || request.id !== id) return false;
    request.finish({ status: "denied" });
    return true;
  }

  approveRequest(agentId: string, id: string, selection: Selection, target: ActionTarget) {
    this.prune();
    const request = this.requests.get(agentId);
    if (
      !request ||
      request.id !== id ||
      request.action !== selection.action ||
      request.revision !== target.revision
    )
      throw new Error(unavailable);
    const grant = this.createGrant(agentId, selection, target, true);
    request.finish({ status: "approved", grant });
    return { expiresAt: grant.expiresAt };
  }

  add(agentId: string, selection: Selection, target: ActionTarget) {
    this.prune();
    if (this.requests.get(agentId)?.action === selection.action) throw new Error(unavailable);
    return { expiresAt: this.createGrant(agentId, selection, target, false).expiresAt };
  }

  private createGrant(
    agentId: string,
    selection: Selection,
    target: ActionTarget,
    reserved: boolean,
  ) {
    const key = this.key(agentId, selection);
    if (this.closed || (this.grants.size >= limit && !this.grants.has(key)))
      throw new Error(unavailable);
    const existing = this.grants.get(key);
    if (existing?.reserved && (!existing.used || existing.outcome === "in-flight"))
      throw new Error(unavailable);
    this.revoke(agentId, selection);
    const controller = new AbortController();
    const expiresAt = Date.now() + lifetimeMs;
    const timer = setTimeout(() => this.revoke(agentId, selection), lifetimeMs);
    timer.unref();
    const grant = {
      agentId,
      selection,
      target,
      expiresAt,
      used: false,
      reserved,
      controller,
      timer,
    };
    this.grants.set(key, grant);
    return grant;
  }

  list(agentId: string) {
    this.prune();
    const pending = this.requests.get(agentId);
    return {
      request: pending
        ? {
            id: pending.id,
            action: pending.action,
            revision: pending.revision,
            expiresAt: pending.expiresAt,
          }
        : null,
      approvals: [...this.grants.values()]
        .filter((grant) => grant.agentId === agentId)
        .map(({ selection: { secretId, action }, expiresAt, used, reserved, outcome }) =>
          used || reserved
            ? {
                secretId,
                action,
                expiresAt,
                used: true,
                outcome: outcome ?? ("in-flight" as const),
              }
            : { secretId, action, expiresAt },
        ),
    };
  }

  async run(scope: ReceiptScope, selection: Selection, signal: AbortSignal) {
    const { agentId } = scope;
    this.prune();
    const grant = this.grants.get(this.key(agentId, selection));
    if (!grant || grant.used || grant.reserved) throw new ApprovalRequired();
    return this.runGrant(scope, grant, signal);
  }

  private async runGrant(scope: ReceiptScope, grant: Grant, signal: AbortSignal) {
    const attempt = this.attempt(scope, grant, signal);
    this.running.add(attempt);
    try {
      return await attempt;
    } finally {
      this.running.delete(attempt);
    }
  }

  private async attempt(scope: ReceiptScope, grant: Grant, signal: AbortSignal) {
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
        grant.selection,
        grant.target.revision,
        claimAttempt,
        signal,
        grant.controller.signal,
      );
      grant.outcome = result.status;
      if (claimedByThisCall)
        this.record(scope, grant.selection.action, grant.target, result.status);
      return result;
    } catch (error) {
      if (grant.reserved || claimedByThisCall) {
        grant.used = true;
        grant.outcome = "no-result";
        this.record(
          scope,
          grant.selection.action,
          grant.target,
          claimedByThisCall ? "no-result" : "not-sent",
        );
      } else if (!grant.used) {
        this.record(scope, grant.selection.action, grant.target, "not-sent");
      }
      throw error;
    }
  }

  private prune() {
    const now = Date.now();
    for (const request of this.requests.values())
      if (request.expiresAt <= now) request.finish({ status: "expired" });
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
    this.requests.get(agentId)?.finish({ status: "cancelled" });
    for (const grant of this.grants.values())
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection);
  }

  clear() {
    this.generation++;
    for (const request of this.requests.values()) request.finish({ status: "cancelled" });
    for (const grant of this.grants.values()) this.revoke(grant.agentId, grant.selection);
  }

  close() {
    this.closed = true;
    this.clear();
    return Promise.allSettled(this.running);
  }
}
