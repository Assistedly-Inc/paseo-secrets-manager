import { randomUUID } from "node:crypto";
import type { ActionInputs } from "../shared/action-inputs.js";
import type { Selection } from "../shared/contracts.js";
import { unavailable, type BitwardenActions } from "./bitwarden.js";

const lifetimeMs = 10 * 60_000;
// Leave time to execute an approved action before Paseo's five-minute tool timeout.
const approvalWaitMs = 4 * 60_000;
const limit = 128;
const recentSecretLimit = 256;

export class ApprovalRequired extends Error {
  constructor() {
    super(
      "No usable approval for this action in this chat. Use bitwarden_request_approval to request this action in the Secrets picker.",
    );
  }
}

export class CredentialMismatch extends Error {}

interface PendingRequest {
  id: string;
  selection: Selection;
  revision: string;
  target: string;
  inputs?: ActionInputs;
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
  inputs?: ActionInputs;
  expiresAt: number;
  used: boolean;
  outcome?: "in-flight" | "no-result" | number;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

export class Approvals {
  // IDs only; kept in memory for the lifetime of the current vault connection.
  private readonly recentlyUsed = new Set<string>();

  private readonly grants = new Map<string, Grant>();
  private readonly requests = new Map<string, PendingRequest>();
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

  constructor(private readonly actions: BitwardenActions) {}

  private key(agentId: string, { secretId, action }: Selection) {
    return JSON.stringify([agentId, secretId, action]);
  }

  findActions(input: Parameters<BitwardenActions["findActions"]>[0], signal: AbortSignal) {
    return this.actions.findActions(input, signal);
  }

  async request(
    agentId: string,
    action: string,
    signal: AbortSignal,
    expectedId?: string,
    inputs?: ActionInputs,
  ) {
    const deadline = Date.now() + approvalWaitMs;
    const generation = this.generation;
    const { selection, credentialIds, revision, serviceName, prepare } =
      await this.actions.requestTarget(action, signal);
    if (expectedId !== undefined && !credentialIds.includes(expectedId))
      throw new CredentialMismatch(`Record doesn't authenticate ${serviceName}.`);
    this.prune();
    if (
      this.closed ||
      signal.aborted ||
      generation !== this.generation ||
      this.requests.size >= limit ||
      this.requests.has(agentId)
    )
      throw new Error(unavailable);
    if (Date.now() >= deadline) return { action, status: "expired" as const };
    const decision = await this.waitForDecision(
      agentId,
      { selection, revision, ...prepare(inputs) },
      signal,
      deadline,
    );
    if (decision.status !== "approved") return { action, status: decision.status };
    const result = await this.runGrant(decision.grant, signal);
    return { ...result, action };
  }

  private waitForDecision(
    agentId: string,
    details: Pick<PendingRequest, "selection" | "revision" | "target" | "inputs">,
    signal: AbortSignal,
    expiresAt: number,
  ) {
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
      ...details,
      expiresAt,
      finish,
    };
    const timer = setTimeout(() => finish({ status: "expired" }), expiresAt - Date.now());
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
      request.selection.action !== selection.action ||
      request.selection.secretId !== selection.secretId ||
      request.target !== target
    )
      throw new Error(unavailable);
    const grant = this.createGrant(agentId, selection, target, true, request.inputs);
    request.finish({ status: "approved", grant });
    return { expiresAt: grant.expiresAt };
  }

  add(agentId: string, selection: Selection, target: string) {
    this.prune();
    if (this.requests.get(agentId)?.selection.action === selection.action)
      throw new Error(unavailable);
    return { expiresAt: this.createGrant(agentId, selection, target, false).expiresAt };
  }

  private createGrant(
    agentId: string,
    selection: Selection,
    target: string,
    reserved: boolean,
    inputs?: ActionInputs,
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
      inputs,
      expiresAt,
      used: false,
      reserved,
      controller,
      timer,
    };
    this.grants.set(key, grant);
    return grant;
  }

  private recordSecretUse(ids: readonly string[]) {
    for (const id of ids.toReversed()) {
      this.recentlyUsed.delete(id);
      this.recentlyUsed.add(id);
    }
    if (this.recentlyUsed.size > recentSecretLimit) {
      for (const id of this.recentlyUsed) {
        this.recentlyUsed.delete(id);
        if (this.recentlyUsed.size <= recentSecretLimit) break;
      }
    }
  }

  list(agentId: string) {
    this.prune();
    const pending = this.requests.get(agentId);
    return {
      request: pending
        ? {
            id: pending.id,
            action: pending.selection.action,
            revision: pending.revision,
            expiresAt: pending.expiresAt,
            ...(pending.inputs ? { inputs: { ...pending.inputs } } : {}),
          }
        : null,
      recentSecretIds: Array.from(this.recentlyUsed).toReversed(),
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
    if (!grant) {
      const target = await this.actions.requestTarget(selection.action, signal);
      if (!target.credentialIds.includes(selection.secretId))
        throw new CredentialMismatch(`Record doesn't authenticate ${target.serviceName}.`);
      if (target.selection.secretId !== selection.secretId)
        throw new CredentialMismatch(
          "The supplied Bitwarden ID is a secondary credential, not the ID of a manual approval. Use bitwarden_request_approval with this action and ID to request both configured credentials together.",
        );
      throw new ApprovalRequired();
    }
    if (grant.used || grant.reserved) throw new ApprovalRequired();
    return this.runGrant(grant, signal);
  }

  private async runGrant(grant: Grant, signal: AbortSignal) {
    let claimedByThisCall = false;
    const claimAttempt = (ids: readonly string[]) => {
      if (grant.used || grant.controller.signal.aborted || Date.now() >= grant.expiresAt)
        return false;
      claimedByThisCall = true;
      grant.used = true;
      grant.outcome = "in-flight";
      this.recordSecretUse(ids);
      return true;
    };
    try {
      const result = await this.actions.run(
        grant.selection,
        grant.target,
        claimAttempt,
        grant.inputs,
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

  revokeAgent(agentId: string) {
    this.generation++;
    this.requests.get(agentId)?.finish({ status: "cancelled" });
    for (const grant of this.grants.values())
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection);
  }

  clear() {
    this.recentlyUsed.clear();
    this.generation++;
    for (const request of this.requests.values()) request.finish({ status: "cancelled" });
    for (const grant of this.grants.values()) this.revoke(grant.agentId, grant.selection);
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
