// OpenRender: which network addresses the server may reach for someone else's content: a dashboard's url source
// (lib/dash-sources.mjs) and, on a shared server, what a board loads while it is exported (lib/egress.mjs). Only
// public addresses; this computer, the local network and cloud metadata are refused. No dependencies.
//
// A name is looked up once: resolvePublic() gives the addresses it checked, and lookupOf() hands exactly those to the
// connection, so a name that changes its answer between the check and the connection (DNS rebinding) gains nothing.

import dns from "node:dns";
import net from "node:net";

// An IPv6 address as its eight 16-bit groups, or null. Takes a dotted IPv4 tail and drops a zone (%en0).
export function groupsOf(ip) {
  let s = String(ip).toLowerCase().replace(/%.*$/, "");
  if (!net.isIPv6(s)) return null;
  const v4 = /^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) s = `${v4[1]}${((+v4[2] << 8) | +v4[3]).toString(16)}:${((+v4[4] << 8) | +v4[5]).toString(16)}`;
  const [head, tail] = s.split("::");
  const a = head ? head.split(":") : [], b = tail ? tail.split(":") : [];
  const all = tail === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
  return all.map((x) => parseInt(x, 16));
}
const v4Of = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

// Whether an address is anything but a public one. What isn't an address counts as private.
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99)
      || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
  }
  const g = groupsOf(ip);
  if (!g) return true;
  const zero = (n) => g.slice(0, n).every((x) => x === 0);
  // An IPv4 address inside an IPv6 one is judged as what it reaches: mapped (::ffff:a.b.c.d), NAT64 (64:ff9b::a.b.c.d)
  // and 6to4 (2002:aabb:ccdd::).
  if (zero(5) && g[5] === 0xffff) return isPrivateAddress(v4Of(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateAddress(v4Of(g[6], g[7]));
  if (g[0] === 0x2002) return isPrivateAddress(v4Of(g[1], g[2]));
  // Public IPv6 is 2000::/3 and nothing else (so ::1, fc00::/7, fe80::/10, ff00::/8 and the rest are out), less Teredo
  // and the other special ranges under 2001::/23, and the documentation ranges.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  return (g[0] === 0x2001 && g[1] < 0x200) || (g[0] === 0x2001 && g[1] === 0xdb8) || (g[0] === 0x3fff && g[1] < 0x1000);
}

export class PrivateAddressError extends Error {
  constructor(host, address) { super(`${host} is a private or local address${address && address !== host ? ` (${address})` : ""}`); this.code = "EPRIVATE"; this.address = address; }
}

// A lookup of a name ({all: true}: [{address, family}]) by DNS itself (c-ares), each try within timeout: a DNS server
// that doesn't answer gives up in seconds, and holds none of the four threads the server's files are read on, as the
// system's lookup (getaddrinfo) would until it gives up by itself. A name DNS doesn't know (one in /etc/hosts) is then
// looked up as the system does, as that answer came at once.
export function boundedLookup({ timeout = 3000, tries = 2, servers = null } = {}) {
  const r = new dns.promises.Resolver({ timeout, tries });
  if (servers) r.setServers(servers);
  return async (host) => {
    const [a, b] = await Promise.allSettled([r.resolve4(host), r.resolve6(host)]);
    const list = [...(a.value || []).map((address) => ({ address, family: 4 })), ...(b.value || []).map((address) => ({ address, family: 6 }))];
    if (list.length) return list;
    const why = [a.reason?.code, b.reason?.code];
    if (why.some((c) => c === "ETIMEOUT" || c === "ECONNREFUSED")) throw Object.assign(new Error(`${host} wasn't looked up: its DNS server didn't answer`), { code: "ETIMEOUT" });
    return dns.promises.lookup(host, { all: true });
  };
}
const lookupDefault = boundedLookup();

// The addresses of a host (a name, or an address with or without brackets): [{address, family}], every one public.
// Throws a PrivateAddressError when any isn't, or the lookup's own error.
export async function resolvePublic(hostname, { lookup = lookupDefault } = {}) {
  const host = String(hostname).replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) throw new PrivateAddressError(host, null);
  const list = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await lookup(host, { all: true });
  const bad = list.find((a) => isPrivateAddress(a.address));
  if (bad) throw new PrivateAddressError(host, bad.address);
  if (!list.length) throw Object.assign(new Error(`no address for ${host}`), { code: "ENOTFOUND" });
  return list;
}

// A lookup for net, http and https connections that answers with these addresses and nothing else.
export const lookupOf = (addresses) => (_host, opts, cb) => {
  if (typeof opts === "function") { cb = opts; opts = {}; }
  const list = opts?.family === 4 || opts?.family === 6 ? addresses.filter((a) => a.family === opts.family) : addresses;
  if (!list.length) return cb(Object.assign(new Error("no address of that family"), { code: "ENOTFOUND" }));
  if (opts?.all) cb(null, list); else cb(null, list[0].address, list[0].family);
};
