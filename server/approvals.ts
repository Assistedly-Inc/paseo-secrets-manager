import { randomUUID } from "node:crypto";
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

class PreparationCancelled extends Error {
  constructor() {
    super(unavailable);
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
  target: string;
  expiresAt: number;
  used: boolean;
  outcome?: "in-flight" | "no-result" | number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export class Approvals {
  private readonly grants = new Map<string, Grant>();
  private readonly requests = new Map<string, PendingRequest>();
  private readonly preparations = new Map<AbortController, string>();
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
  private closed = false;

  constructor(private readonly actions: BitwardenActions) {}

  private key(agentId: string, { secretId, action }: Selection) {
    return JSON.stringify([agentId, secretId, action]);
  }

  // Keep only live validation work, not a permanent generation entry per chat.
  private async prepare<T, R>(
    agentId: string,
    validate: (signal: AbortSignal) => Promise<T>,
    commit: (value: T) => R,
  ): Promise<R> {
    if (this.closed) throw new Error(unavailable);
    const controller = new AbortController();
    this.preparations.set(controller, agentId);
    try {
      const value = await validate(controller.signal);
      if (controller.signal.aborted) throw new Error(unavailable);
      // No await between the cancellation check and publishing the request or grant.
      return commit(value);
    } catch (error) {
      if (controller.signal.aborted) throw new PreparationCancelled();
      throw error;
    } finally {
      this.preparations.delete(controller);
    }
  }

  async request(agentId: string, action: string, signal: AbortSignal) {
    const decision = await this.prepare(
      agentId,
      (revoked) => this.actions.requestTarget(action, signal, revoked),
      (revision) => {
        this.prune();
        if (signal.aborted || this.requests.size >= limit || this.requests.has(agentId))
          throw new Error(unavailable);
        return this.waitForDecision(agentId, action, revision, signal);
      },
    ).catch((error: unknown): Decision => {
      if (error instanceof PreparationCancelled) return { status: "cancelled" };
      throw error;
    });
    if (decision.status !== "approved") return { action, status: decision.status };
    const result = await this.runGrant(decision.grant, signal);
    return { ...result, action };
  }

  approve(
    agentId: string,
    selection: Selection,
    revision: string,
    requestId: string | undefined,
    isActive: () => Promise<boolean>,
  ) {
    const credentialRevision = this.actions.credentialRevision;
    return this.prepare(
      agentId,
      async (signal) => {
        const target = await this.actions.eligible(selection, signal);
        if (signal.aborted || target !== revision) throw new Error(unavailable);
        if (!(await isActive()) || this.actions.credentialRevision !== credentialRevision)
          throw new Error(unavailable);
        return target;
      },
      (target) =>
        requestId
          ? this.approveRequest(agentId, requestId, selection, target)
          : this.add(agentId, selection, target),
    );
  }

  private waitForDecision(agentId: string, action: string, revision: string, signal: AbortSignal) {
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
      resolve(decision);
      this.changed();
    };
    const request = {
      id: randomUUID(),
      action,
      revision,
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

  approveRequest(agentId: string, id: string, selection: Selection, target: string) {
    this.prune();
    const request = this.requests.get(agentId);
    if (
      !request ||
      request.id !== id ||
      request.action !== selection.action ||
      request.revision !== target
    )
      throw new Error(unavailable);
    const grant = this.createGrant(agentId, selection, target, true);
    request.finish({ status: "approved", grant });
    return { expiresAt: grant.expiresAt };
  }

  add(agentId: string, selection: Selection, target: string) {
    this.prune();
    if (this.requests.get(agentId)?.action === selection.action) throw new Error(unavailable);
    return { expiresAt: this.createGrant(agentId, selection, target, false).expiresAt };
  }

  private createGrant(agentId: string, selection: Selection, target: string, reserved: boolean) {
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

  async run(agentId: string, selection: Selection, signal: AbortSignal) {
    this.prune();
    const grant = this.grants.get(this.key(agentId, selection));
    if (!grant || grant.used || grant.reserved) throw new ApprovalRequired();
    return this.runGrant(grant, signal);
  }

  private async runGrant(grant: Grant, signal: AbortSignal) {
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
        grant.target,
        claimAttempt,
        signal,
        grant.controller.signal,
      );
      grant.outcome = result.status;
      return result;
    } catch (error) {
      if (grant.reserved || (grant.outcome === "in-flight" && claimedByThisCall)) {
        grant.used = true;
        grant.outcome = "no-result";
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

  private cancelPreparations(agentId?: string) {
    for (const [controller, owner] of this.preparations) {
      if (agentId !== undefined && agentId !== owner) continue;
      this.preparations.delete(controller);
      controller.abort();
    }
  }

  revokeAgent(agentId: string) {
    this.cancelPreparations(agentId);
    for (const grant of this.grants.values())
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection);
    this.requests.get(agentId)?.finish({ status: "cancelled" });
  }

  clear() {
    this.cancelPreparations();
    for (const request of this.requests.values()) request.finish({ status: "cancelled" });
    for (const grant of this.grants.values()) this.revoke(grant.agentId, grant.selection);
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
