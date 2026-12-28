import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Appearance, isAppearance } from '@rpg/content';
import { parseName } from '@rpg/rules';
import { readJsonBody } from './body.ts';
import type { Config } from './config.ts';
import { readCookie, writeCookie } from './cookies.ts';
import { SESSION_DAYS, type Store } from './db/accounts.ts';
import type { CreateResult } from './db/characters.ts';
import { log } from './log.ts';
import { authorizeUrl, createAttempts, identify, type Provider } from './oauth.ts';
import { isAllowedOrigin } from './origin.ts';
import { createRateLimit } from './rate-limit.ts';
import { isAcceptableName } from './speech.ts';

const MAX_BODY_BYTES = 1024;
const STATE_COOKIE = 'oauth_state';
/** Pages a login may start from, and goes back to. */
const PAGES = ['/', '/opiniao'] as const;
type PageOfOurs = (typeof PAGES)[number];
const pageFrom = (text: string | null) => PAGES.find((page) => page === text) ?? '/';

export interface Auth {
  /** Answers a login, logout or character request; `false` when the path is none of those. */
  handle(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean>;
  /** The session token the request carries, valid or not. */
  token(request: IncomingMessage): string | null;
  addressOf(request: IncomingMessage): string;
}

export interface AuthOptions {
  config: Config;
  store: Store;
  /** Without a trailing slash; known once the server listens. */
  publicUrl: () => string;
  createCharacter: (accountId: string, name: string, appearance: Appearance | null) => Promise<CreateResult>;
  /** The session ended: connections opened with it must go. */
  onSignedOut: (token: string) => void;
}

export function createAuth({
  config,
  store,
  publicUrl,
  onSignedOut,
  createCharacter: create,
}: AuthOptions): Auth {
  const attempts = createAttempts();
  const limit = createRateLimit(config.authRequestsPerMinute);
  const secure = () => publicUrl().startsWith('https:');
  const sessionCookie = () => (secure() ? '__Host-session' : 'session');
  const token = (request: IncomingMessage) => readCookie(request.headers.cookie, sessionCookie()) || null;

  function addressOf(request: IncomingMessage): string {
    // Over HTTPS there is a proxy in front, and the last entry is the one it added.
    const forwarded = secure() ? request.headers['x-forwarded-for'] : undefined;
    const last = String(forwarded ?? '')
      .split(',')
      .at(-1)
      ?.trim();
    return last || (request.socket.remoteAddress ?? '');
  }

  function redirect(response: ServerResponse, location: string, cookies: string[] = []): void {
    response.writeHead(302, { location, 'cache-control': 'no-store', 'set-cookie': cookies });
    response.end();
  }

  function startLogin(response: ServerResponse, provider: Provider, from: PageOfOurs): void {
    const attempt = attempts.start(provider.id, from);
    const redirectUri = `${publicUrl()}/auth/${provider.id}/callback`;
    redirect(response, authorizeUrl(provider, redirectUri, attempt), [
      writeCookie(STATE_COOKIE, attempt.state, { maxAge: 600, secure: secure(), path: '/auth' }),
    ]);
  }

  async function finishLogin(
    request: IncomingMessage,
    response: ServerResponse,
    provider: Provider,
    query: URLSearchParams,
  ): Promise<void> {
    const forget = writeCookie(STATE_COOKIE, '', { maxAge: 0, secure: secure(), path: '/auth' });
    let from: PageOfOurs = '/';
    const fail = (reason: 'failed' | 'denied' | 'closed') =>
      redirect(response, `${from}?login=${reason}`, [forget]);
    const state = query.get('state');
    // The cookie ties the answer to the browser that asked, so nobody can log a visitor into another account.
    if (!state || state !== readCookie(request.headers.cookie, STATE_COOKIE)) return fail('failed');
    const attempt = attempts.take(state);
    from = pageFrom(attempt?.from ?? null);
    if (attempt?.provider !== provider.id) return fail('failed');
    const code = query.get('code');
    if (!code) return fail(query.get('error') === 'access_denied' ? 'denied' : 'failed');

    let providerId: string;
    try {
      const redirectUri = `${publicUrl()}/auth/${provider.id}/callback`;
      providerId = await identify(provider, { code, verifier: attempt.verifier, redirectUri });
    } catch (error) {
      // The messages of `identify` carry a status, never the code or a token.
      log('warn', 'auth.provider_failed', { provider: provider.id, message: (error as Error).message });
      return fail('failed');
    }
    const identity = { provider: provider.id, providerId };
    let accountId = await store.findAccount(identity);
    if (!accountId) {
      if (!config.invites.has('*') && !config.invites.has(`${provider.id}:${providerId}`)) {
        return fail('closed');
      }
      accountId = await store.createAccount(identity);
    }
    const session = await store.openSession(accountId);
    log('info', 'auth.logged_in', { account: accountId, provider: provider.id });
    redirect(response, from, [
      forget,
      writeCookie(sessionCookie(), session, { maxAge: SESSION_DAYS * 86_400, secure: secure() }),
    ]);
  }

  async function me(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = token(request);
    const accountId = session ? await store.account(session) : null;
    if (!accountId) return sendJson(response, 401, { providers: config.providers.map(({ id }) => id) });
    const name = await store.characterName(accountId);
    sendJson(response, 200, { character: name === null ? null : { name } });
  }

  async function createCharacter(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = token(request);
    const accountId = session ? await store.account(session) : null;
    if (!accountId) return sendJson(response, 401, { error: 'unauthorized' });
    const { appearance = null, ...given } = await readNewcomer(request);
    const name = parseName(given.name);
    if (!name || !isAcceptableName(name)) return sendJson(response, 400, { error: 'invalid_name' });
    if (appearance !== null && !isAppearance(appearance))
      return sendJson(response, 400, { error: 'invalid_appearance' });
    const result = await create(accountId, name, appearance);
    if (result === 'created') return sendJson(response, 201, { name });
    sendJson(response, 409, { error: result });
  }

  async function logout(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const session = token(request);
    if (session) {
      await store.closeSession(session);
      onSignedOut(session);
    }
    response.writeHead(204, {
      'set-cookie': writeCookie(sessionCookie(), '', { maxAge: 0, secure: secure() }),
    });
    response.end();
  }

  return {
    token,
    addressOf,
    async handle(request, response, url) {
      const { pathname } = url;
      const login = /^\/auth\/(\w+)(\/callback)?$/.exec(pathname);
      const isPost = pathname === '/characters' || pathname === '/auth/logout';
      if (!login && !isPost && pathname !== '/me') return false;
      response.setHeader('cache-control', 'no-store');

      const expected = isPost ? 'POST' : 'GET';
      if (request.method !== expected) {
        response.setHeader('allow', expected);
        sendJson(response, 405, { error: 'method_not_allowed' });
      } else if (pathname === '/me') {
        await me(request, response);
      } else if (!limit(addressOf(request))) {
        sendJson(response, 429, { error: 'too_many_requests' });
      } else if (isPost) {
        const { origin, host } = request.headers;
        if (!isAllowedOrigin(origin, host, config.allowedOrigins)) {
          sendJson(response, 403, { error: 'forbidden' });
        } else if (pathname === '/characters') await createCharacter(request, response);
        else await logout(request, response);
      } else {
        const provider = config.providers.find(({ id }) => id === login?.[1]);
        if (!provider) sendJson(response, 404, { error: 'not_found' });
        else if (login?.[2]) await finishLogin(request, response, provider, url.searchParams);
        else if (request.headers.host !== new URL(publicUrl()).host) {
          // The cookies of this login have to be set on the address the provider sends people back to.
          redirect(response, `${publicUrl()}${pathname}${url.search}`);
        } else startLogin(response, provider, pageFrom(url.searchParams.get('from')));
      }
      return true;
    },
  };
}

/** The `name` in the body, or an empty string. */
/** A page opened before there was a choice sends only the name. */
async function readNewcomer(request: IncomingMessage): Promise<{ name: string; appearance?: unknown }> {
  const body = (await readJsonBody(request, MAX_BODY_BYTES)) as {
    name?: unknown;
    appearance?: unknown;
  } | null;
  return { name: typeof body?.name === 'string' ? body.name : '', appearance: body?.appearance };
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}
