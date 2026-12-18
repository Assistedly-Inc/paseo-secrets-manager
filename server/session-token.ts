import type { TokenStore } from "./token-store.js";

/** A fresh plugin instance starts disconnected and never reads a persisted token. */
export class SessionToken implements TokenStore {
  private token: Uint8Array | null = null;

  async read(signal: AbortSignal) {
    if (signal.aborted) throw new Error("Bitwarden session ended.");
    return this.token === null ? null : new TextDecoder().decode(this.token);
  }

  async save(token: string, signal: AbortSignal) {
    if (signal.aborted) throw new Error("Bitwarden session ended.");
    this.clear();
    this.token = new TextEncoder().encode(token);
  }

  clear() {
    this.token?.fill(0);
    this.token = null;
  }
}

/** Paseo aborts each client subscription when it disconnects or is released. */
export class ClientSessions {
  private readonly clients = new Set<AbortSignal>();
  private session: AbortController | undefined;

  get signal() {
    return this.session?.signal;
  }

  constructor(private readonly onEnd: () => void) {}

  get active() {
    return this.clients.size > 0;
  }

  /** End the current credential session without closing connected Paseo clients. */
  reset() {
    const previous = this.session;
    this.session = this.active ? new AbortController() : undefined;
    previous?.abort();
    this.onEnd();
  }

  watch(signal: AbortSignal) {
    if (signal.aborted || this.clients.has(signal)) return;
    this.session ??= new AbortController();
    this.clients.add(signal);
    signal.addEventListener(
      "abort",
      () => {
        if (this.clients.delete(signal) && !this.active) {
          this.reset();
        }
      },
      { once: true },
    );
  }
}
