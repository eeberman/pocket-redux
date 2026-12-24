import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_hsenc|_hsmi|ref_src|cmpid)$/i;

/** One article must have one address, so that a second save finds the first. Null if not a web link. */
export function cleanUrl(input: string): string | null {
  // Phones often share "Title https://…", so take the first link in the text.
  const text = input.trim();
  const found = text.match(/https?:\/\/[^\s<>"]+/i)?.[0] ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text) ? `https://${text}` : null);
  if (!found) return null;
  let url: URL;
  try { url = new URL(found); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  url.username = url.password = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  if (!/^#!?\//.test(url.hash)) url.hash = "";
  return url.href;
}

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const)
  blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const)
  blocked.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(ip: string): boolean {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return blocked.check(mapped, "ipv4");
  if (/^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

/** The server must not fetch from the private network that it runs in. */
export async function assertPublic(url: URL): Promise<void> {
  if (!/^https?:$/.test(url.protocol)) throw new Error("This is not a web link.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let ips: string[];
  if (isIP(host)) ips = [host];
  else {
    if (host === "localhost" || /\.(local|localhost|internal)$/.test(host)) throw new Error("This address is on a private network.");
    // If DNS does not answer, the fetch itself fails with its own message.
    ips = await lookup(host, { all: true }).then((r) => r.map((x) => x.address), () => []);
  }
  if (ips.some(isPrivateAddress)) throw new Error("This address is on a private network.");
}
