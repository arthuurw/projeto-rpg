/**
 * Stands in for Discord and GitHub during development and tests: whoever asks is approved at once.
 * Each browser is its own person, remembered in a cookie of this server; a `fake_user` cookie set to
 * `deny` refuses.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeProvider {
  url: string;
  /** Environment that points a game server at this provider. */
  env: NodeJS.ProcessEnv;
  close(): Promise<void>;
}

export async function startFakeProvider(port = 0): Promise<FakeProvider> {
  const codes = new Map<string, { user: string; challenge: string; redirectUri: string }>();
  const tokens = new Map<string, string>();

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://fake');
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };

    if (url.pathname === '/authorize') {
      const query = url.searchParams;
      const redirect = new URL(query.get('redirect_uri') ?? '');
      redirect.searchParams.set('state', query.get('state') ?? '');
      const known = /fake_user=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1];
      const user = known ?? randomUUID();
      if (user === 'deny') redirect.searchParams.set('error', 'access_denied');
      else {
        const code = randomBytes(16).toString('hex');
        codes.set(code, {
          user,
          challenge: query.get('code_challenge') ?? '',
          redirectUri: query.get('redirect_uri') ?? '',
        });
        redirect.searchParams.set('code', code);
      }
      response.writeHead(302, {
        location: redirect.href,
        'set-cookie': `fake_user=${user}; Path=/; SameSite=Lax`,
      });
      return response.end();
    }

    if (url.pathname === '/token') {
      const form = new URLSearchParams(await readBody(request));
      const code = form.get('code') ?? '';
      const grant = codes.get(code);
      codes.delete(code);
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      // Like GitHub, a refusal still answers 200.
      if (grant?.challenge !== challenge || grant.redirectUri !== form.get('redirect_uri')) {
        return send(200, { error: 'bad_verification_code' });
      }
      const token = `fake-token-${randomBytes(16).toString('hex')}`;
      tokens.set(token, grant.user);
      return send(200, { access_token: token, token_type: 'bearer' });
    }

    const user = tokens.get((request.headers.authorization ?? '').replace('Bearer ', ''));
    if (url.pathname === '/user' && user) return send(200, { id: user });
    send(404, { error: 'not_found' });
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    env: Object.fromEntries(
      ['DISCORD', 'GITHUB'].flatMap((name) => [
        [`${name}_CLIENT_ID`, 'fake-client'],
        [`${name}_CLIENT_SECRET`, 'fake-secret'],
        [`${name}_FAKE_URL`, url],
      ]),
    ),
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}
