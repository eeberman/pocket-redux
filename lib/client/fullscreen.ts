import type { Mode } from "./prefs.ts";

type Keyboard = { lock?(codes?: string[]): Promise<void>; unlock?(): void };
const keyboard = () => (navigator as Navigator & { keyboard?: Keyboard }).keyboard;

/**
 * Must run inside a click or key press. At work, the page takes only Esc, so Alt-Tab still reaches Teams.
 * Off work, it asks for every key that the browser and the system allow.
 */
export async function enter(mode: Mode): Promise<void> {
  if (!document.fullscreenEnabled) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await keyboard()?.lock?.(mode === "work" ? ["Escape"] : undefined);
  } catch { /* The browser said no. Reading still works in the window. */ }
}
export function exit() {
  keyboard()?.unlock?.();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
