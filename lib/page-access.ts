import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { access, COOKIE } from "./auth.ts";

export async function requireAccess(next = "/") {
  const a = access((await headers()).get("host"), (await cookies()).get(COOKIE)?.value);
  if (a !== "ok") redirect(`/login?next=${encodeURIComponent(next)}`);
}
