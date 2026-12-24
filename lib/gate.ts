import { lookup } from "node:dns/promises";
import { createServer, request, type Server } from "node:http";
import { connect, isIP, type AddressInfo, type Socket } from "node:net";
import { assertPublic, isPrivateAddress } from "./url.ts";

/** Adverts and trackers only cost time, and they cover the page. */
const JUNK = /(^|\.)(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|googletagservices\.com|adservice\.google\.com|amazon-adsystem\.com|adnxs\.com|criteo\.(com|net)|taboola\.com|outbrain\.com|scorecardresearch\.com|hotjar\.com|facebook\.net|segment\.(io|com))$/;

/**
 * The only way out for the browser. A saved page runs its own scripts, and its links can redirect, so a check
 * of the first address is not enough. This proxy checks every connection, and it connects to the address it checked.
 */
export async function openGate(): Promise<{ address: string; close(): void }> {
  const upstream = process.env.HTTPS_PROXY && new URL(process.env.HTTPS_PROXY);
  const open = new Set<Socket>();

  async function reach(host: string, port: number): Promise<Socket> {
    const name = host.replace(/^\[|\]$/g, "");
    if (JUNK.test(name)) throw new Error("Blocked");
    await assertPublic(new URL(`https://${host}`));
    const track = (s: Socket) => { open.add(s); s.on("close", () => open.delete(s)); s.on("error", () => s.destroy()); return s; };
    if (upstream) {
      const s = track(connect(Number(upstream.port || 80), upstream.hostname));
      s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`);
      return new Promise((yes, no) => {
        s.once("data", (d) => (/^HTTP\/1\.\d 200/.test(d.toString("latin1")) ? yes(s) : (s.destroy(), no(new Error("Refused")))));
        s.once("close", () => no(new Error("Closed")));
      });
    }
    const ip = isIP(name) ? name : (await lookup(name)).address;
    if (isPrivateAddress(ip)) throw new Error("Private");
    const s = track(connect(port, ip));
    return new Promise((yes, no) => { s.once("connect", () => yes(s)); s.once("close", () => no(new Error("Closed"))); });
  }

  const server: Server = createServer((req, res) => {
    const url = URL.parse(req.url ?? "");
    if (url?.protocol !== "http:") return void res.writeHead(400).end();
    reach(url.hostname, Number(url.port || 80)).then((socket) => {
      const out = request({ createConnection: () => socket, method: req.method, path: url.pathname + url.search, headers: { ...req.headers, connection: "close" } },
        (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
      out.on("error", () => res.destroy());
      req.pipe(out);
    }, () => res.writeHead(403).end());
  });
  server.on("connect", (req, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    const { hostname, port } = new URL(`https://${req.url}`);
    reach(hostname, Number(port || 443)).then((socket) => {
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      if (head.length) socket.write(head);
      socket.pipe(client); client.pipe(socket);
      client.on("close", () => socket.destroy());
    }, () => client.end("HTTP/1.1 403 Forbidden\r\n\r\n"));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close() { server.close(); server.closeAllConnections(); open.forEach((s) => s.destroy()); },
  };
}
