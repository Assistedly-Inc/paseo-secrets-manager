import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { onePasswordRequest } from "../shared/onepassword.js";
import { loadOnePasswordTarget, sendOnePasswordAction } from "./onepassword-host.js";

// React Native ambient types omit these Node >=22 statics.
export const onePasswordSignal = AbortSignal as typeof AbortSignal & {
  any(signals: AbortSignal[]): AbortSignal;
  timeout(milliseconds: number): AbortSignal;
};

type Decision = "approved" | "denied" | "expired" | "cancelled";
type Review = NonNullable<z.output<typeof onePasswordRequest.output>["request"]>;
const waitMs = 4 * 60_000;
const runMs = 25_000;
export const onePasswordUnavailable =
  "1Password action unavailable or unconfirmed. Check host configuration and the destination before requesting a new approval.";

interface Attempt {
  controller: AbortController;
  pending?: { review: Review; finish(decision: Decision): void };
}

export class OnePasswordApprovals {
  private readonly active = new Map<string, Attempt>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly directory: string,
    private readonly load = loadOnePasswordTarget,
    private readonly send = sendOnePasswordAction,
  ) {}

  subscribe(notify: () => void) {
    this.listeners.add(notify);
    notify();
    return () => {
      this.listeners.delete(notify);
    };
  }

  private changed() {
    for (const notify of this.listeners) notify();
  }

  agents() {
    return [...this.active.keys()].filter((agentId) => this.get(agentId));
  }

  get(agentId: string) {
    const review = this.active.get(agentId)?.pending?.review;
    return review && review.expiresAt > Date.now() ? { ...review } : null;
  }

  decide(agentId: string, requestId: string, approve: boolean) {
    const attempt = this.active.get(agentId);
    const pending = attempt?.pending;
    if (
      !pending ||
      pending.review.id !== requestId ||
      attempt?.controller.signal.aborted ||
      pending.review.expiresAt <= Date.now()
    )
      return false;
    pending.finish(approve ? "approved" : "denied");
    return true;
  }

  cancel(agentId: string) {
    this.active.get(agentId)?.controller.abort();
  }

  private wait(attempt: Attempt, review: Review, signal: AbortSignal) {
    if (signal.aborted) return Promise.resolve<Decision>("cancelled");
    if (review.expiresAt <= Date.now()) return Promise.resolve<Decision>("expired");
    return new Promise<Decision>((resolve) => {
      const abort = () => finish("cancelled");
      const finish = (decision: Decision) => {
        if (attempt.pending?.review !== review) return;
        attempt.pending = undefined;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        // The pending identity makes this a one-shot completion.
        // oxlint-disable-next-line promise/no-multiple-resolved
        resolve(decision);
        this.changed();
      };
      const timer = setTimeout(() => finish("expired"), review.expiresAt - Date.now());
      timer.unref();
      attempt.pending = { review, finish };
      signal.addEventListener("abort", abort, { once: true });
      this.changed();
    });
  }

  async request(agentId: string, action: string, signal: AbortSignal) {
    if (signal.aborted) return { action, status: "cancelled" as const };
    if (this.active.has(agentId) || this.active.size >= 64)
      return { action, status: "busy" as const };
    const attempt: Attempt = { controller: new AbortController() };
    const active = onePasswordSignal.any([signal, attempt.controller.signal]);
    const expiresAt = Date.now() + waitMs;
    this.active.set(agentId, attempt);
    try {
      const target = await this.load(this.directory, action);
      const review = {
        id: randomUUID(),
        expiresAt,
        action,
        url: target.url,
        method: target.method,
        reference: target.reference,
      };
      const decision = await this.wait(attempt, review, active);
      if (decision !== "approved") return { action, status: decision };
      if (active.aborted) return { action, status: "cancelled" as const };
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) return { action, status: "expired" as const };
      const run = onePasswordSignal.any([
        active,
        onePasswordSignal.timeout(Math.min(runMs, remaining)),
      ]);
      const current = await this.load(this.directory, action);
      if (
        current.cli !== target.cli ||
        current.reference !== target.reference ||
        current.url !== target.url ||
        current.method !== target.method ||
        Date.now() >= expiresAt
      )
        throw new Error("1Password action changed or expired");
      if (run.aborted) return { action, status: "cancelled" as const };
      return { action, status: await this.send(this.directory, target, run) };
    } catch {
      // Never propagate CLI output, request details, or validation errors.
      throw new Error(onePasswordUnavailable);
    } finally {
      this.active.delete(agentId);
    }
  }
}
