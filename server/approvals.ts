import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  listApprovals,
  researchInput,
  type ResearchInput,
  type Selection,
} from "../shared/contracts.js";
import { unavailable, type BitwardenActions } from "./bitwarden.js";
import { researchAction } from "./firecrawl-research.js";

const lifetimeMs = 10 * 60_000;
const limit = 128;

export class ApprovalRequired extends Error {
  constructor() {
    super(
      "No usable approval for this action in this chat. Approve it in the Bitwarden composer picker.",
    );
  }
}

interface ResearchRequest {
  input: ResearchInput;
  secretId: string;
}

interface PendingRequest {
  id: string;
  action: string;
  revision: string;
  expiresAt: number;
  research?: ResearchRequest;
  finish(decision: Decision): void;
}

type Decision =
  | { status: "approved"; grant: Grant }
  | { status: "denied" | "expired" | "cancelled" };

interface Grant {
  reserved: boolean;
  research?: ResearchInput;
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

  private key(agentId: string, { secretId, action }: Selection, research = false) {
    return JSON.stringify([agentId, secretId, action, research]);
  }

  async request(agentId: string, action: string, signal: AbortSignal) {
    const generation = this.generation;
    const revision = await this.actions.requestTarget(action, signal);
    return this.requestOnce(agentId, action, revision, generation, signal);
  }

  async requestResearch(agentId: string, input: ResearchInput, signal: AbortSignal) {
    const generation = this.generation;
    const validated = researchInput.safeParse(input);
    if (!validated.success) throw new Error(unavailable);
    const { revision, secretId } = await this.actions.researchTarget(validated.data, signal);
    return this.requestOnce(agentId, researchAction, revision, generation, signal, {
      input: validated.data,
      secretId,
    });
  }

  private async requestOnce(
    agentId: string,
    action: string,
    revision: string,
    generation: number,
    signal: AbortSignal,
    research?: ResearchRequest,
  ) {
    this.prune();
    if (
      this.closed ||
      signal.aborted ||
      generation !== this.generation ||
      this.requests.size >= limit ||
      this.requests.has(agentId)
    )
      throw new Error(unavailable);
    const decision = await this.waitForDecision(agentId, action, revision, signal, research);
    if (decision.status !== "approved") return { action, status: decision.status };
    const result = await this.runGrant(decision.grant, signal);
    return { ...result, action };
  }

  private waitForDecision(
    agentId: string,
    action: string,
    revision: string,
    signal: AbortSignal,
    research?: ResearchRequest,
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
      action,
      revision,
      expiresAt: Date.now() + lifetimeMs,
      finish,
      research,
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
      request.research ||
      request.id !== id ||
      request.action !== selection.action ||
      request.revision !== target
    )
      throw new Error(unavailable);
    const grant = this.createGrant(agentId, selection, target, true);
    request.finish({ status: "approved", grant });
    return { expiresAt: grant.expiresAt };
  }

  approveResearch(agentId: string, id: string, revision: string) {
    this.prune();
    const request = this.requests.get(agentId);
    if (!request?.research || request.id !== id || request.revision !== revision)
      throw new Error(unavailable);
    const { secretId, input } = request.research;
    const grant = this.createGrant(
      agentId,
      { secretId, action: researchAction },
      revision,
      true,
      input,
    );
    request.finish({ status: "approved", grant });
    return { expiresAt: grant.expiresAt };
  }

  add(agentId: string, selection: Selection, target: string) {
    this.prune();
    const pending = this.requests.get(agentId);
    if (pending && !pending.research && pending.action === selection.action)
      throw new Error(unavailable);
    return { expiresAt: this.createGrant(agentId, selection, target, false).expiresAt };
  }

  private createGrant(
    agentId: string,
    selection: Selection,
    target: string,
    reserved: boolean,
    research?: ResearchInput,
  ) {
    const key = this.key(agentId, selection, Boolean(research));
    if (this.closed || (this.grants.size >= limit && !this.grants.has(key)))
      throw new Error(unavailable);
    const existing = this.grants.get(key);
    if (existing?.reserved && (!existing.used || existing.outcome === "in-flight"))
      throw new Error(unavailable);
    this.revoke(agentId, selection, Boolean(research));
    const controller = new AbortController();
    const expiresAt = Date.now() + lifetimeMs;
    const timer = setTimeout(() => this.revoke(agentId, selection, Boolean(research)), lifetimeMs);
    timer.unref();
    const grant = {
      agentId,
      selection,
      target,
      expiresAt,
      used: false,
      reserved,
      research,
      controller,
      timer,
    };
    this.grants.set(key, grant);
    return grant;
  }

  list(agentId: string): z.output<typeof listApprovals.output> {
    this.prune();
    const pending = this.requests.get(agentId);
    return {
      request: pending
        ? {
            id: pending.id,
            action: pending.action,
            revision: pending.revision,
            expiresAt: pending.expiresAt,
            ...(pending.research ? { research: structuredClone(pending.research) } : {}),
          }
        : null,
      approvals: [...this.grants.values()]
        .filter((grant) => grant.agentId === agentId)
        .map(
          ({ selection: { secretId, action }, expiresAt, used, reserved, outcome, research }) => {
            const row: z.output<typeof listApprovals.output>["approvals"][number] = {
              secretId,
              action,
              expiresAt,
            };
            if (used || reserved) {
              row.used = true;
              row.outcome = outcome ?? "in-flight";
            }
            if (research) row.research = true;
            return row;
          },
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
      const args = [
        grant.selection,
        grant.target,
        claimAttempt,
        signal,
        grant.controller.signal,
      ] as const;
      const result = grant.research
        ? await this.actions.runResearch(grant.research, ...args)
        : await this.actions.run(...args);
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
      if (grant.expiresAt <= now)
        this.revoke(grant.agentId, grant.selection, Boolean(grant.research));
  }

  revoke(agentId: string, selection: Selection, research = false) {
    const key = this.key(agentId, selection, Boolean(research));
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
      if (grant.agentId === agentId) this.revoke(agentId, grant.selection, Boolean(grant.research));
  }

  clear() {
    this.generation++;
    for (const request of this.requests.values()) request.finish({ status: "cancelled" });
    for (const grant of this.grants.values())
      this.revoke(grant.agentId, grant.selection, Boolean(grant.research));
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
