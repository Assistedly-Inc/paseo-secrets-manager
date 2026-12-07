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

  watch(signal: AbortSignal) {
    if (signal.aborted || this.clients.has(signal)) return;
    this.session ??= new AbortController();
    this.clients.add(signal);
    signal.addEventListener(
      "abort",
      () => {
        if (this.clients.delete(signal) && !this.active) {
          const session = this.session;
          this.session = undefined;
          session?.abort();
          this.onEnd();
        }
      },
      { once: true },
    );
  }
}
