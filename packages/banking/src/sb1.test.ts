import { describe, expect, it } from 'vitest';
import {
  authorizationCodeForm,
  buildAuthorizeUrl,
  isSafeApiPath,
  loginDaysLeft,
  parseTokenResponse,
  refreshTokenForm,
  tokenStatus,
  type Sb1Client,
  type TokenSet,
} from './sb1.js';

const client: Sb1Client = {
  clientId: 'id-1',
  clientSecret: 'secret-1',
  redirectUri: 'http://localhost:3050/api/sb1/callback',
  finInst: '',
};
const now = new Date('2026-11-18T12:00:00Z');

describe('buildAuthorizeUrl', () => {
  it('sends the client, state and redirect to the auth host', () => {
    const url = new URL(buildAuthorizeUrl(client, 'st-1'));
    expect(url.origin + url.pathname).toBe('https://api.sparebank1.no/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('id-1');
    expect(url.searchParams.get('state')).toBe('st-1');
    expect(url.searchParams.get('redirect_uri')).toBe(client.redirectUri);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.has('finInst')).toBe(false);
  });

  it('adds finInst only when one is configured', () => {
    const url = new URL(buildAuthorizeUrl({ ...client, finInst: 'fid-smn' }, 's'));
    expect(url.searchParams.get('finInst')).toBe('fid-smn');
  });
});

describe('token forms', () => {
  it('exchanges a code with the client credentials', () => {
    const form = authorizationCodeForm(client, 'code-1', 'st-1');
    expect(form).toEqual({
      client_id: 'id-1',
      client_secret: 'secret-1',
      code: 'code-1',
      grant_type: 'authorization_code',
      state: 'st-1',
      redirect_uri: client.redirectUri,
    });
  });

  it('refreshes with the refresh token', () => {
    const form = refreshTokenForm(client, 'rt-1');
    expect(form.grant_type).toBe('refresh_token');
    expect(form.refresh_token).toBe('rt-1');
  });
});

describe('parseTokenResponse', () => {
  it('uses the lifetimes the response states', () => {
    const tokens = parseTokenResponse(
      { access_token: 'a', refresh_token: 'r', expires_in: 60, refresh_token_expires_in: 3600 },
      now,
    );
    expect(tokens).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      accessExpiresAt: '2026-11-18T12:01:00.000Z',
      refreshExpiresAt: '2026-11-18T13:00:00.000Z',
      connectedAt: '2026-11-18T12:00:00.000Z',
    });
  });

  it('keeps the login time through a refresh that issues a new refresh token', () => {
    const previous = parseTokenResponse({ access_token: 'a', refresh_token: 'r' }, now);
    const later = new Date('2026-11-25T12:00:00Z');
    const tokens = parseTokenResponse(
      { access_token: 'b', refresh_token: 'r2', refresh_token_expires_in: 60 * 86400 },
      later,
      previous,
    );
    expect(tokens.refreshExpiresAt).toBe('2027-01-24T12:00:00.000Z');
    expect(tokens.connectedAt).toBe('2026-11-18T12:00:00.000Z');
  });

  it('leaves the login time unknown for tokens saved before it was recorded', () => {
    const previous: TokenSet = {
      accessToken: 'a',
      refreshToken: 'r',
      accessExpiresAt: '2026-11-18T12:10:00.000Z',
      refreshExpiresAt: '2026-12-18T12:00:00.000Z',
    };
    const tokens = parseTokenResponse({ access_token: 'b', refresh_token: 'r2' }, now, previous);
    expect(tokens.connectedAt).toBeUndefined();
  });

  it('falls back to 10 minutes and 30 days', () => {
    const tokens = parseTokenResponse({ access_token: 'a', refresh_token: 'r' }, now);
    expect(tokens.accessExpiresAt).toBe('2026-11-18T12:10:00.000Z');
    expect(tokens.refreshExpiresAt).toBe('2026-12-18T12:00:00.000Z');
  });

  it('keeps the previous refresh token when a refresh omits it', () => {
    const previous = parseTokenResponse({ access_token: 'a', refresh_token: 'r' }, now);
    const tokens = parseTokenResponse({ access_token: 'b' }, now, previous);
    expect(tokens.accessToken).toBe('b');
    expect(tokens.refreshToken).toBe('r');
    expect(tokens.refreshExpiresAt).toBe(previous.refreshExpiresAt);
  });

  it('rejects a response without an access token', () => {
    expect(() => parseTokenResponse({ error: 'invalid_grant' }, now)).toThrow(/access_token/);
  });
});

describe('tokenStatus', () => {
  const tokens: TokenSet = {
    accessToken: 'a',
    refreshToken: 'r',
    accessExpiresAt: '2026-11-18T12:10:00.000Z',
    refreshExpiresAt: '2026-12-18T12:00:00.000Z',
  };

  it('is fresh before the access token expires', () => {
    expect(tokenStatus(tokens, now)).toBe('fresh');
  });

  it('needs a refresh within 30 seconds of access expiry', () => {
    expect(tokenStatus(tokens, new Date('2026-11-18T12:09:45Z'))).toBe('needs-refresh');
  });

  it('is expired once the refresh token is gone too', () => {
    expect(tokenStatus(tokens, new Date('2026-12-18T12:00:00Z'))).toBe('expired');
  });
});

describe('isSafeApiPath', () => {
  it('accepts API paths with a query', () => {
    expect(isSafeApiPath('/personal/banking/accounts?x=1')).toBe(true);
  });

  it.each(['//evil.example/x', 'https://evil.example/', 'personal', '/a\\b', '/a b', ''])(
    'refuses %j',
    (path) => {
      expect(isSafeApiPath(path)).toBe(false);
    },
  );
});

describe('loginDaysLeft', () => {
  it('counts whole days, rounded down', () => {
    expect(loginDaysLeft('2027-01-17T14:41:58.406Z', now)).toBe(60);
    expect(loginDaysLeft('2026-11-19T11:59:00.000Z', now)).toBe(0);
    expect(loginDaysLeft('2026-11-19T12:00:00.000Z', now)).toBe(1);
  });

  it('is zero once expired or unreadable', () => {
    expect(loginDaysLeft('2026-11-01T00:00:00.000Z', now)).toBe(0);
    expect(loginDaysLeft('not a date', now)).toBe(0);
  });
});
