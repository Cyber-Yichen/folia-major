// sync-server/src/security.ts
// Token length, constant-time comparison, listen host, and browser origins.
// No Node built-ins: the Cloudflare Worker bundles this file too.

export const MIN_SYNC_TOKEN_LENGTH = 32;
export const DEFAULT_SYNC_HOST = '127.0.0.1';
export const DASHBOARD_COOKIE = 'folia_dashboard';

export const syncTokenError = () => (
  `SYNC_TOKEN is too weak. Must be at least ${MIN_SYNC_TOKEN_LENGTH} characters long.`
);

// Walks the longer string so a length mismatch does not return before the compare.
export const secretsEqual = (left: string, right: string) => {
  const length = Math.max(left.length, right.length);
  let mismatch = left.length === right.length ? 0 : 1;
  for (let index = 0; index < length; index += 1) {
    const leftCode = index < left.length ? left.charCodeAt(index) : 0;
    const rightCode = index < right.length ? right.charCodeAt(index) : 0;
    mismatch |= leftCode ^ rightCode;
  }
  return mismatch === 0;
};

export const bearerFromAuthorization = (header: string | undefined) => {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  return match ? match[1] : null;
};

export const cookieValue = (header: string | undefined, name: string) => {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
};

// `null` means do not send Access-Control-Allow-Origin.
export const resolveCorsOrigin = (requestOrigin: string | undefined, configured: string | undefined) => {
  const allowlist = (configured ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (allowlist.includes('*')) return '*';
  if (!requestOrigin) return null;
  // The desktop window is a file:// page. Chromium sends this origin on its fetches.
  if (requestOrigin === 'null') return 'null';
  if (allowlist.includes(requestOrigin)) return requestOrigin;
  return null;
};

export const resolveSyncHost = (value: string | undefined) => {
  const host = value?.trim();
  return host ? host : DEFAULT_SYNC_HOST;
};

export const dashboardSetCookie = (token: string, secure: boolean) => {
  const suffix = secure ? '; Secure' : '';
  return `${DASHBOARD_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${suffix}`;
};
