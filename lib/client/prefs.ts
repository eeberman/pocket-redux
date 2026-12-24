export type Mode = "work" | "off";
export type Light = "day" | "dusk" | "night";
export type Prefs = { mode: Mode; light: Light; size: number };

const DEFAULTS: Prefs = { mode: "off", light: "day", size: 20 };
export const HOLD_MS: Record<Mode, number> = { work: 1000, off: 5000 };
export const SIZES = [16, 18, 20, 22, 25, 28];

export function readPrefs(): Prefs {
  try { return { ...DEFAULTS, ...(innerWidth < 700 && { size: 18 }), ...JSON.parse(localStorage.getItem("prefs") ?? "{}") }; } catch { return DEFAULTS; }
}
export function writePrefs(p: Prefs) { try { localStorage.setItem("prefs", JSON.stringify(p)); } catch { /* private window */ } }
