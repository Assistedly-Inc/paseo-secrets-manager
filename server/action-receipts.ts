import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  chatReceiptLimit,
  receipt,
  receiptScope,
  type Receipt,
  type ReceiptScope,
} from "../shared/receipts.js";

const totalLimit = 256;
const queueLimit = 128;
const maxBytes = 512 * 1024;
const basename = "action-receipts-v1.json";
const snapshot = z.array(z.object({ scope: receiptScope, receipt }).strict()).max(totalLimit);
type Row = z.output<typeof snapshot>[number];
const sameScope = (a: ReceiptScope, b: ReceiptScope) =>
  a.agentId === b.agentId && a.workspaceId === b.workspaceId;

/** Single writer per daemon state directory; publish bounded snapshots by atomic rename. */
export class ActionReceipts {
  private tail = Promise.resolve();
  private readonly pending: Row[] = [];
  private writing = false;
  private dropped = false;

  constructor(private readonly directory: string) {}

  private async privateDirectory(create = false) {
    if (create) await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const info = await lstat(this.directory);
    if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & 0o077)
      throw new Error("Invalid receipt directory");
  }

  private async read() {
    try {
      await this.privateDirectory();
      const file = await open(
        path.join(this.directory, basename),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const info = await file.stat();
        if (
          !info.isFile() ||
          info.uid !== process.getuid?.() ||
          info.mode & 0o077 ||
          info.size > maxBytes
        )
          throw new Error("Invalid receipt file");
        const bytes = Buffer.alloc(info.size + 1);
        const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
        if (bytesRead !== info.size) throw new Error("Invalid receipt size");
        return snapshot.parse(JSON.parse(bytes.toString("utf8", 0, bytesRead)));
      } finally {
        await file.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  private async save(rows: z.output<typeof snapshot>) {
    await this.privateDirectory(true);
    const temp = path.join(this.directory, `.${basename}.tmp`);
    // One daemon owns this directory. Discard only the scratch name after an interrupted write.
    await rm(temp, { force: true });
    const file = await open(temp, "wx", 0o600);
    try {
      try {
        await file.writeFile(JSON.stringify(rows));
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temp, path.join(this.directory, basename));
      const directory = await open(
        this.directory,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
      );
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } finally {
      await rm(temp, { force: true });
    }
  }

  record(
    scope: ReceiptScope,
    action: Receipt["action"],
    service: Receipt["service"],
    outcome: Receipt["outcome"],
  ) {
    // Explicit field projection: never serialize a grant, configured URL, or tool result.
    const row = {
      scope: { agentId: scope.agentId, workspaceId: scope.workspaceId },
      receipt: { id: randomUUID(), action, service, outcome, at: Date.now() },
    };
    if (
      this.pending.length >= queueLimit ||
      !receiptScope.safeParse(row.scope).success ||
      !receipt.safeParse(row.receipt).success
    ) {
      this.dropped = true;
      return;
    }
    this.pending.push(row);
    if (!this.writing) {
      this.writing = true;
      this.tail = this.tail.then(() => this.drain());
    }
  }

  private async drain() {
    while (this.pending.length) {
      const batch = this.pending.splice(0);
      try {
        let rows = await this.read();
        for (const row of batch) {
          let keptForChat = 1;
          const history = rows.filter(
            (entry) => !sameScope(entry.scope, row.scope) || keptForChat++ < chatReceiptLimit,
          );
          rows = [row, ...history].slice(0, totalLimit);
        }
        await this.save(rows);
      } catch {
        // Missing history must not fail a decision, replay a request, or expose disk errors.
        this.dropped = true;
      }
    }
    this.writing = false;
  }

  async list(scope: ReceiptScope) {
    await this.flush();
    try {
      const rows = await this.read();
      return {
        receipts: rows
          .filter((row) => sameScope(row.scope, scope))
          .slice(0, chatReceiptLimit)
          .map((row) => row.receipt),
        incomplete: this.dropped,
      };
    } catch {
      return { receipts: [], incomplete: true };
    }
  }

  flush() {
    return this.tail;
  }
}
