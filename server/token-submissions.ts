import { randomUUID } from "node:crypto";
import {
  newSealingKey,
  openEnvelope,
  type Envelope,
  type SealingTicket,
} from "../shared/sealing.js";

export const saveFailed =
  "Could not save the machine access token. Check the token, bws configuration, and host credential store.";
const ttl = 60_000;

interface Pending {
  ticket: SealingTicket;
  secret: Uint8Array;
  timer: ReturnType<typeof setTimeout>;
}

export class TokenSubmissions {
  private readonly pending = new Map<string, Pending>();
  private closed = false;

  begin() {
    if (this.closed || this.pending.size >= 32) throw new Error(saveFailed);
    const { secret, publicKey } = newSealingKey();
    const ticket = {
      id: randomUUID(),
      publicKey,
      scope: "bitwarden-machine-token",
      expiresAt: Date.now() + ttl,
    };
    const timer = setTimeout(() => this.remove(ticket.id), ttl);
    timer.unref();
    this.pending.set(ticket.id, { ticket, secret, timer });
    return ticket;
  }

  async complete<T>(id: string, envelope: Envelope, consume: (token: string) => Promise<T>) {
    const entry = this.pending.get(id);
    if (!entry) throw new Error(saveFailed);
    this.pending.delete(id);
    clearTimeout(entry.timer);
    let plaintext: Uint8Array | undefined;
    let token: string;
    try {
      if (Date.now() >= entry.ticket.expiresAt) throw new Error(saveFailed);
      plaintext = openEnvelope(entry.ticket, entry.secret, envelope);
      token = new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
      if (!/^[\x21-\x7e]{1,4096}$/.test(token)) throw new Error(saveFailed);
    } catch {
      throw new Error(saveFailed);
    } finally {
      entry.secret.fill(0);
      plaintext?.fill(0);
    }
    try {
      return await consume(token);
    } catch {
      throw new Error(saveFailed);
    }
  }

  private remove(id: string) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    entry.secret.fill(0);
  }

  clear() {
    for (const id of this.pending.keys()) this.remove(id);
  }

  close() {
    this.closed = true;
    this.clear();
  }
}
