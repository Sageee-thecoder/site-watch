import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { AppError } from './errors.js';
import { config } from '../config.js';

const MAX_URL_LENGTH = 2048;
const MAX_BODY_BYTES = 1024 * 1024;
const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

export interface SafeRequestResult {
  statusCode: number;
  responseMs: number;
  finalUrl: string;
}

export interface ResolvedHost {
  address: string;
  family: number;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(h)) return true;
  return (
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.home.arpa') ||
    h === '[::1]'
  );
}

export function isPublicAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 192 && b === 0 && parts[2] === 0) return false;
    if (a === 192 && b === 0 && parts[2] === 2) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && parts[2] === 100) return false;
    if (a === 203 && b === 0 && parts[2] === 113) return false;
    if (a >= 224) return false;
    return true;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    // IPv4-mapped addresses must be judged by the embedded IPv4 address.
    if (lower.startsWith('::ffff:')) return isPublicAddress(lower.slice(7));
    // ::/8 contains unspecified, loopback and deprecated IPv4-compatible forms.
    if (lower.startsWith('::')) return false;
    if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return false;
    // Documentation, multicast, 6to4 and NAT64 ranges can embed or reach unexpected targets.
    if (lower.startsWith('2001:db8') || lower.startsWith('ff') || lower.startsWith('2002:') || lower.startsWith('64:ff9b')) return false;
    return true;
  }
  return false;
}

export async function resolvePublicHost(hostname: string): Promise<ResolvedHost[]> {
  if (isBlockedHostname(hostname)) {
    throw new AppError(422, 'UNSAFE_URL', 'This hostname is not allowed');
  }
  if (net.isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw new AppError(422, 'UNSAFE_URL', 'Private or internal addresses are not allowed');
    return [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new AppError(422, 'UNRESOLVABLE_HOST', `Could not resolve ${hostname}`);
  }
  if (!records.length) throw new AppError(422, 'UNRESOLVABLE_HOST', `Could not resolve ${hostname}`);
  if (records.some((r) => !isPublicAddress(r.address))) {
    throw new AppError(422, 'UNSAFE_URL', 'This hostname resolves to a private or internal address');
  }
  // Prefer IPv4 for maximum compatibility.
  return records
    .map((r) => ({ address: r.address, family: r.family }))
    .sort((a, b) => (a.family === 4 ? -1 : 1) - (b.family === 4 ? -1 : 1));
}

export function parseHttpUrl(input: string): URL {
  if (input.length > MAX_URL_LENGTH) throw new AppError(422, 'INVALID_URL', 'URL is too long');
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new AppError(422, 'INVALID_URL', 'Enter a valid URL, for example https://example.com');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError(422, 'INVALID_URL', 'Only http and https URLs can be monitored');
  }
  if (url.username || url.password) {
    throw new AppError(422, 'INVALID_URL', 'URLs with embedded credentials are not allowed');
  }
  if (!url.hostname) throw new AppError(422, 'INVALID_URL', 'URL must include a hostname');
  url.hash = '';
  return url;
}

function assertPortAllowed(url: URL, allowPrivate: boolean): void {
  if (allowPrivate) return;
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (!ALLOWED_PORTS.has(port)) {
    throw new AppError(422, 'UNSAFE_URL', `Port ${port} is not allowed for monitoring`);
  }
}

/** Validates syntax + DNS + SSRF policy. Called when a website is registered or edited. */
export async function assertSafeUrl(input: string, allowPrivate = config.allowPrivateTargets): Promise<URL> {
  const url = parseHttpUrl(input);
  assertPortAllowed(url, allowPrivate);
  await resolveHostForCheck(url.hostname, allowPrivate);
  return url;
}

export function pinnedLookup(target: ResolvedHost) {
  return (
    _hostname: string,
    options: unknown,
    callback?: (err: NodeJS.ErrnoException | null, address: string | unknown, family?: number) => void,
  ): void => {
    const cb = (typeof options === 'function' ? options : callback) as (
      err: NodeJS.ErrnoException | null,
      address: unknown,
      family?: number,
    ) => void;
    const opts = typeof options === 'object' && options !== null ? (options as { all?: boolean }) : {};
    if (opts.all) {
      cb(null, [{ address: target.address, family: target.family }], undefined);
      return;
    }
    cb(null, target.address, target.family);
  };
}

function requestOnce(
  url: URL,
  timeoutMs: number,
  resolved: ResolvedHost,
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === 'https:';
    const requestFn = isHttps ? https.request : http.request;
    const req = requestFn(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: {
          'user-agent': 'SiteWatch-Monitor/1.0 (+https://sitewatch.dev/bot)',
          accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'accept-encoding': 'identity',
        },
        agent: false,
        lookup: pinnedLookup(resolved) as never,
        servername: isHttps ? url.hostname : undefined,
        timeout: timeoutMs,
      },
      (res) => {
        let received = 0;
        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > MAX_BODY_BYTES) {
            res.destroy();
            resolve({ statusCode: res.statusCode ?? 0, headers: res.headers });
          }
        });
        res.on('end', () => resolve({ statusCode: res.statusCode ?? 0, headers: res.headers }));
        res.on('error', (err) => reject(err));
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', (err) => reject(err));
    req.end();
  });
}

/**
 * SSRF-safe HTTP check:
 * - every hop is DNS-resolved and validated against private/reserved ranges
 * - the socket is pinned to the validated IP (defeats DNS rebinding)
 * - redirects are followed manually so each Location is revalidated
 */
export async function safeHttpRequest(
  input: string,
  options: { timeoutMs?: number; maxRedirects?: number; allowPrivate?: boolean } = {},
): Promise<SafeRequestResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? config.checkTimeoutMs;
  const maxRedirects = options.maxRedirects ?? config.maxRedirects;
  const allowPrivate = options.allowPrivate ?? config.allowPrivateTargets;
  let url = parseHttpUrl(input);
  let redirects = 0;

  for (;;) {
    if (!allowPrivate) assertPortAllowed(url, allowPrivate);
    const resolved = await resolveHostForCheck(url.hostname, allowPrivate);
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining <= 0) throw new Error('Request timed out');
    const { statusCode, headers } = await requestOnce(url, remaining, resolved[0]);
    if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
      if (redirects >= maxRedirects) throw new Error('Too many redirects');
      redirects += 1;
      const next = new URL(headers.location, url);
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        throw new Error('Redirected to an unsupported protocol');
      }
      if (next.username || next.password) throw new Error('Redirect included credentials');
      url = next;
      continue;
    }
    return { statusCode, responseMs: Date.now() - started, finalUrl: url.toString() };
  }
}

export async function resolveHostForCheck(hostname: string, allowPrivate: boolean): Promise<ResolvedHost[]> {
  if (!allowPrivate) return resolvePublicHost(hostname);
  if (net.isIP(hostname)) {
    return [{ address: hostname, family: net.isIPv6(hostname) ? 6 : 4 }];
  }
  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (records.length) {
      return records
        .map((r) => ({ address: r.address, family: r.family }))
        .sort((a, b) => (a.family === 4 ? -1 : 1) - (b.family === 4 ? -1 : 1));
    }
  } catch {
    // fall through
  }
  throw new AppError(422, 'UNRESOLVABLE_HOST', `Could not resolve ${hostname}`);
}
