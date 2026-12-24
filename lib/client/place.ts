import type { ItemWithText, Position } from "../types.ts";
import { patch } from "./api.ts";

type Place = { position: Position; progress: number; at: string };
const key = (id: string) => `place:${id}`;
const SYNC_MS = 4 * 60_000;

/**
 * Remembers where you are. Every page turn goes to this device at once. The online copy follows every few
 * minutes and when you leave, because the storage plan counts every write.
 */
export class PlaceKeeper {
  private pending: Place | null = null;
  private timer = 0;
  /** When this device last showed or turned a page of this piece. */
  private last = new Date().toISOString();
  constructor(private id: string) {}

  /** This device can be ahead of the online copy, for example after a crash. */
  start(item: ItemWithText): Position | null {
    if (item.finishedAt) return null;
    try {
      const local = JSON.parse(localStorage.getItem(key(this.id)) ?? "null") as Place | null;
      if (local && (!item.openedAt || local.at > item.openedAt)) return local.position;
    } catch { /* No local storage. */ }
    return item.position;
  }
  /** If you read on with another device since then, this gives the place that you reached there. */
  async elsewhere(load: () => Promise<ItemWithText>): Promise<Position | null> {
    if (this.pending) return null;
    const item = await load().catch(() => null);
    if (!item?.position || item.finishedAt || !item.openedAt || item.openedAt <= this.last || this.pending) return null;
    this.last = item.openedAt;
    try { localStorage.removeItem(key(this.id)); } catch { /* No local storage. */ }
    return item.position;
  }
  /** The moment that this device opened the piece. */
  opened(at: string) { this.last = at; }
  set(position: Position, progress: number) {
    this.pending = { position, progress, at: (this.last = new Date().toISOString()) };
    try { localStorage.setItem(key(this.id), JSON.stringify(this.pending)); } catch { /* No local storage. */ }
    this.timer ||= window.setTimeout(() => this.sync(), SYNC_MS);
  }
  sync = () => {
    clearTimeout(this.timer);
    this.timer = 0;
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    patch(this.id, { position: p.position, progress: p.progress, openedAt: p.at }, true).catch(() => { this.pending ??= p; });
  };
}
