import { createHash, randomBytes } from 'node:crypto';

export interface Provider {
  id: 'discord' | 'github';
  clientId: string;
  clientSecret: string;
  authorizeUrl: string;
  tokenUrl: string;
  userUrl: string;
  scope: string;
}

/** Where each provider's endpoints are, and what is asked of the person: only an identifier. */
export const PROVIDER_ENDPOINTS = {
  discord: {
    authorizeUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    userUrl: 'https://discord.com/api/users/@me',
    scope: 'identify',
  },
  // A GitHub App without permissions takes no scope.
  github: {
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    userUrl: 'https://api.github.com/user',
    scope: '',
  },
};

const PROVIDER_TIMEOUT_MS = 10_000;
const STATE_TTL_MS = 10 * 60_000;
/** Far beyond honest use; past it the oldest logins in progress are forgotten. */
const MAX_PENDING = 10_000;
const USER_AGENT = 'projeto-rpg';

export interface Attempt {
  provider: Provider['id'];
  verifier: string;
  /** Page to go back to. */
  from: string;
}

export interface Attempts {
  start(provider: Provider['id'], from?: string): { state: string; challenge: string };
  /** Returns the attempt once; `null` when unknown, used or older than 10 minutes. */
  take(state: string): Attempt | null;
}

export function createAttempts(now: () => number = Date.now): Attempts {
  const pending = new Map<string, Attempt & { expires: number }>();
  return {
    start(provider, from = '/') {
      const state = randomBytes(16).toString('base64url');
      const verifier = randomBytes(32).toString('base64url');
      for (const [key, { expires }] of pending) {
        if (expires > now() && pending.size < MAX_PENDING) break;
        pending.delete(key);
      }
      pending.set(state, { provider, verifier, from, expires: now() + STATE_TTL_MS });
      return { state, challenge: createHash('sha256').update(verifier).digest('base64url') };
    },
    take(state) {
      const attempt = pending.get(state);
      pending.delete(state);
      return attempt && attempt.expires > now() ? attempt : null;
    },
  };
}

export function authorizeUrl(
  provider: Provider,
  redirectUri: string,
  { state, challenge }: { state: string; challenge: string },
): string {
  const url = new URL(provider.authorizeUrl);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: provider.clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(provider.scope ? { scope: provider.scope } : {}),
  }).toString();
  return url.href;
}

/** Trades the code for the person's stable id. The provider's token is used here and dropped. */
export async function identify(
  provider: Provider,
  { code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string },
): Promise<string> {
  const signal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  const exchange = await fetch(provider.tokenUrl, {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: { accept: 'application/json', 'user-agent': USER_AGENT },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    }),
  });
  // GitHub reports some failures with status 200, so only the token itself tells.
  const { access_token: token } = await readJson(exchange);
  if (typeof token !== 'string' || !token) throw new Error(`no token, status ${exchange.status}`);
  const answer = await fetch(provider.userUrl, {
    signal,
    redirect: 'error',
    headers: { accept: 'application/json', authorization: `Bearer ${token}`, 'user-agent': USER_AGENT },
  });
  const { id } = await readJson(answer);
  if (!answer.ok || (typeof id !== 'string' && !Number.isSafeInteger(id)) || id === '') {
    throw new Error(`no id, status ${answer.status}`);
  }
  return String(id);
}

/** A parse error would quote the body, and the body may hold the token. */
async function readJson(response: Response): Promise<{ access_token?: unknown; id?: unknown }> {
  const body: unknown = await response.json().catch(() => null);
  return typeof body === 'object' && body !== null ? body : {};
}
