import { guard, saveKey } from "../../../lib/auth.ts";
/** The key that a phone shortcut uses. It can add links and nothing else. */
export const GET = guard(async () => Response.json({ key: saveKey() }));
