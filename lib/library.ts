import { setTimeout as sleep } from "node:timers/promises";
import { Conflict, type Files } from "./files.ts";
import type { Item, Slip } from "./types.ts";

export type StoredSlip = Omit<Slip, "title"> & { itemId: string };
/** One small file lists every piece. The texts and files stand beside it. */
export type Index = { items: Item[]; slips: StoredSlip[] };

const PATH = "library.json";
const TRIES = 8;

export class Library {
  private queue: Promise<unknown> = Promise.resolve();
  private files: Files;
  constructor(files: Files) { this.files = files; }

  private async load(): Promise<{ index: Index; tag: string | null }> {
    const found = await this.files.read(PATH);
    return found
      ? { index: JSON.parse(new TextDecoder().decode(found.bytes)), tag: found.tag }
      : { index: { items: [], slips: [] }, tag: null };
  }
  async read(): Promise<Index> { return (await this.load()).index; }

  /** Applies a change to the newest version. If another device wrote first, it reads again and repeats the change. */
  change<T>(edit: (index: Index) => T): Promise<T> {
    const job = this.queue.then(async () => {
      for (let n = 0; ; n++) {
        const { index, tag } = await this.load();
        const before = JSON.stringify(index);
        const result = edit(index);
        const after = JSON.stringify(index);
        if (after === before) return result;
        try {
          await this.files.write(PATH, new TextEncoder().encode(after), tag);
          return result;
        } catch (e) {
          if (!(e instanceof Conflict) || n + 1 >= TRIES) throw e;
          await sleep(50 * 2 ** n * (0.5 + Math.random()));
        }
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }
}
