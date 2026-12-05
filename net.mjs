// Web requests with specific error messages. Node's fetch() reports every network problem as just
// "fetch failed" and hides the real reason (DNS, timeout, reset, certificate...) in error.cause.
// These helpers dig that out and say which URL failed, how, and after how long.

const REASONS = {
  ENOTFOUND: 'DNS lookup failed (no internet connection, or the domain is down)',
  EAI_AGAIN: 'DNS lookup timed out (network not ready yet, e.g. just after waking from sleep)',
  ECONNREFUSED: 'the server refused the connection',
  ECONNRESET: 'the connection was reset partway through',
  ETIMEDOUT: 'the connection timed out',
  EHOSTUNREACH: 'host unreachable (no network route)',
  ENETUNREACH: 'network unreachable (the computer is probably offline)',
  ENETDOWN: 'the network is down',
  EPIPE: 'the connection closed unexpectedly',
  UND_ERR_CONNECT_TIMEOUT: 'timed out connecting to the server',
  UND_ERR_HEADERS_TIMEOUT: 'connected, but the server never answered',
  UND_ERR_BODY_TIMEOUT: 'the server stopped sending data partway through',
  UND_ERR_SOCKET: 'the connection dropped',
  UND_ERR_CLOSED: 'the connection closed unexpectedly',
  CERT_HAS_EXPIRED: "the site's security certificate has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "the site's security certificate isn't trusted (self-signed)",
  SELF_SIGNED_CERT_IN_CHAIN: "the security certificate isn't trusted (a network filter or VPN may be intercepting traffic)",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "the security certificate isn't trusted (a network filter or VPN may be intercepting traffic)",
  ERR_TLS_CERT_ALTNAME_INVALID: "the security certificate doesn't match the site (wrong network or captive Wi-Fi portal?)",
};

const STATUS_HINTS = {
  401: 'not authorized', 403: 'the site refused the request; it may be blocking automated requests',
  404: 'page not found; the site may have moved it', 408: 'the server timed out',
  429: 'too many requests; the site is rate-limiting', 500: "the site's server had an error; usually temporary",
  502: "the site's server is down or restarting; usually temporary", 503: 'the site is temporarily unavailable',
  504: "the site's server timed out; usually temporary",
};

// One readable line for any error thrown by fetch() or while reading its response body.
export function describeError(e) {
  if (e?.name === 'TimeoutError') return 'gave up waiting for a response';
  if (e?.name === 'AbortError') return 'the request was cancelled';
  let c = e; while (c?.cause) c = c.cause;                     // innermost cause carries the system error code
  const inner = c instanceof AggregateError && c.errors?.length ? c.errors[0] : c;   // e.g. IPv4 and IPv6 both failed
  const code = c?.code || inner?.code;
  const reason = REASONS[code] || (/CERT|SSL|TLS/i.test(code || '') ? 'the secure (TLS) connection failed' : null);
  const raw = inner?.message && inner.message !== e?.message && inner.message !== code ? inner.message : '';
  return [reason || raw || e?.message || String(e), code && `[${code}]`].filter(Boolean).join(' ');
}

const label = url => { try { const u = new URL(url); return (u.host + u.pathname).replace(/\/$/, ''); } catch { return url; } };
const secs = t0 => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

// fetch() that throws a specific error on network failure. Returns the Response, whatever its HTTP status.
export async function request(url, { name = label(url), timeoutMs = 60000, ...opts } = {}) {
  const t0 = Date.now();
  try { return await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new Error(`couldn't reach ${name} after ${secs(t0)}: ${describeError(e)}`, { cause: e }); }
}

// Error text for a non-2xx response.
export const httpError = (name, r) => `${name} returned HTTP ${r.status}${r.statusText ? ' ' + r.statusText : ''}${STATUS_HINTS[r.status] ? ` (${STATUS_HINTS[r.status]})` : ''}`;

// GET a page as text: specific errors for network failures, HTTP errors and downloads cut off partway.
export async function fetchText(url, opts = {}) {
  const name = opts.name || label(url), t0 = Date.now();
  const r = await request(url, { ...opts, name });
  if (!r.ok) throw new Error(httpError(name, r));
  try { return await r.text(); }
  catch (e) { throw new Error(`${name}: download cut off after ${secs(t0)}: ${describeError(e)}`, { cause: e }); }
}

// Message for an error caught at the top level. Errors from our own code paths already read well; an
// unexpected bug (TypeError etc.) also gets the file and line it came from.
export function why(e) {
  if (!(e instanceof Error)) return String(e);
  if (!['TypeError', 'ReferenceError', 'SyntaxError', 'RangeError'].includes(e.name)) return e.message;
  const at = (e.stack || '').split('\n').find(l => /\.mjs:\d+/.test(l))?.match(/([^/\\(]+\.mjs:\d+)/)?.[1];
  return `${e.name}: ${describeError(e)}${at ? ` (at ${at})` : ''}`;
}
