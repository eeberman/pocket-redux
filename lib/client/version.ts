/** The version of the code that this page runs. */
const MINE = process.env.NEXT_PUBLIC_VERSION;
const KEY = "updated-to";

/**
 * A tab or a phone app can stay open for days, and then it runs old code against a new server. The list tells which
 * version is live. Call this only where a reload loses nothing. It tries once for each version, so it cannot loop.
 */
export function updateIfOld(live: string | null): boolean {
  if (!live || !MINE || live === MINE) return false;
  try {
    if (sessionStorage.getItem(KEY) === live) return false;
    sessionStorage.setItem(KEY, live);
  } catch { return false; }
  location.reload();
  return true;
}
