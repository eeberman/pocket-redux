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
  set(position: Position, progress: number) {
    this.pending = { position, progress, at: new Date().toISOString() };
    try { localStorage.setItem(key(this.id), JSON.stringify(this.pending)); } catch { /* No local storage. */ }
    this.timer ||= window.setTimeout(() => this.sync(), SYNC_MS);
  }
  sync = () => {
    clearTimeout(this.timer);
    this.timer = 0;
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    patch(this.id, { position: p.position, progress: p.progress }, true).catch(() => { this.pending ??= p; });
  };
}
