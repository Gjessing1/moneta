// SpareBank 1 personal client: the OAuth authorization-code flow and token bookkeeping.
// Pure functions only; the backend does the HTTP (A1). Endpoints and lifetimes follow
// SpareBank 1's own tutorials (github.com/SpareBank1/sb1-open-api-tutorial).

export const SB1_AUTH_BASE = 'https://api.sparebank1.no';
export const SB1_API_BASE = 'https://api.sparebank1.no';

// Lifetimes the bank documents (access 10 minutes, refresh 30 days), used when a
// token response doesn't state its own. Live responses say 60 days for the refresh token,
// counted again from every refresh (seen 2026-11-18).
const DEFAULT_ACCESS_SECONDS = 10 * 60;
const DEFAULT_REFRESH_SECONDS = 30 * 24 * 60 * 60;
// Treat a token as expired a little early, so it can't run out between the check
// and the request that uses it.
const EXPIRY_MARGIN_MS = 30_000;

export interface Sb1Client {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  // The bank's identifier (e.g. fid-smn). Optional: without it the user picks the
  // bank on SpareBank 1's login page.
  finInst: string;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  // ISO 8601, UTC.
  accessExpiresAt: string;
  refreshExpiresAt: string;
  // When the user last logged in with BankID. Each refresh issues a new refresh token
  // with a new lifetime, so this, not refreshExpiresAt, shows how old the login is.
  // Absent in token files written before it was recorded.
  connectedAt?: string;
}

export type TokenStatus = 'fresh' | 'needs-refresh' | 'expired';

// Core has no DOM or Node types (it must run on any client), so URLs and forms are
// built as plain strings and records here and wrapped in URL/URLSearchParams by the caller.
function queryString(params: Record<string, string>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return parts.join('&');
}

export function buildAuthorizeUrl(client: Sb1Client, state: string): string {
  const params: Record<string, string> = {
    client_id: client.clientId,
    state,
    redirect_uri: client.redirectUri,
    response_type: 'code',
  };
  if (client.finInst !== '') {
    params.finInst = client.finInst;
  }
  return `${SB1_AUTH_BASE}/oauth/authorize?${queryString(params)}`;
}

export function authorizationCodeForm(
  client: Sb1Client,
  code: string,
  state: string,
): Record<string, string> {
  return {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    code,
    grant_type: 'authorization_code',
    state,
    redirect_uri: client.redirectUri,
  };
}

export function refreshTokenForm(client: Sb1Client, refreshToken: string): Record<string, string> {
  return {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  };
}

function positiveNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return fallback;
}

// A login starts the clock; a refresh carries the previous login's time over.
function withConnectedAt(tokens: TokenSet, now: Date, previous?: TokenSet): TokenSet {
  if (!previous) {
    return { ...tokens, connectedAt: now.toISOString() };
  }
  if (previous.connectedAt) {
    return { ...tokens, connectedAt: previous.connectedAt };
  }
  return tokens;
}

// A refresh response may leave out the refresh token; then the previous one stays valid.
export function parseTokenResponse(body: unknown, now: Date, previous?: TokenSet): TokenSet {
  if (typeof body !== 'object' || body === null) {
    throw new Error('token response is not a JSON object');
  }
  const fields = body as Record<string, unknown>;
  if (typeof fields.access_token !== 'string' || fields.access_token === '') {
    throw new Error('token response has no access_token');
  }
  const accessSeconds = positiveNumber(fields.expires_in, DEFAULT_ACCESS_SECONDS);
  const accessExpiresAt = new Date(now.getTime() + accessSeconds * 1000).toISOString();

  if (typeof fields.refresh_token === 'string' && fields.refresh_token !== '') {
    const refreshSeconds = positiveNumber(fields.refresh_token_expires_in, DEFAULT_REFRESH_SECONDS);
    return withConnectedAt(
      {
        accessToken: fields.access_token,
        refreshToken: fields.refresh_token,
        accessExpiresAt,
        refreshExpiresAt: new Date(now.getTime() + refreshSeconds * 1000).toISOString(),
      },
      now,
      previous,
    );
  }
  if (previous) {
    return withConnectedAt(
      {
        accessToken: fields.access_token,
        refreshToken: previous.refreshToken,
        accessExpiresAt,
        refreshExpiresAt: previous.refreshExpiresAt,
      },
      now,
      previous,
    );
  }
  throw new Error('token response has no refresh_token');
}

export function tokenStatus(tokens: TokenSet, now: Date): TokenStatus {
  const soon = now.getTime() + EXPIRY_MARGIN_MS;
  if (Date.parse(tokens.accessExpiresAt) > soon) {
    return 'fresh';
  }
  if (Date.parse(tokens.refreshExpiresAt) > soon) {
    return 'needs-refresh';
  }
  return 'expired';
}

// The raw proxy forwards the bearer token, so a path must never be able to change
// the host it's sent to ("//evil.example", "https://…", backslashes). The backend
// still checks the origin of the URL it builds; this is the first line.
export function isSafeApiPath(path: string): boolean {
  return /^\/[A-Za-z0-9/_\-.~?=&%:+,]*$/.test(path) && !path.startsWith('//');
}

export interface Sb1Status {
  configured: boolean;
  connected: boolean;
  accessExpiresAt: string | null;
  refreshExpiresAt: string | null;
  connectedAt: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// Below this many days the app asks for attention instead of mentioning it in the footer.
export const LOGIN_WARNING_DAYS = 7;

// Whole days until the login runs out, rounded down, never negative: "0" means today.
export function loginDaysLeft(refreshExpiresAt: string, now: Date): number {
  const left = Date.parse(refreshExpiresAt) - now.getTime();
  if (!Number.isFinite(left) || left <= 0) {
    return 0;
  }
  return Math.floor(left / DAY_MS);
}
