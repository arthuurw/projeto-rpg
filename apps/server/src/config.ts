import { fileURLToPath } from 'node:url';
import { PROVIDER_ENDPOINTS, type Provider } from './oauth.ts';

export interface Config {
  host: string;
  port: number;
  /** Origins accepted on `/ws` and on `POST` besides the server's own host. */
  allowedOrigins: string[];
  /** Built client. */
  staticDir: string;
  databaseUrl: string;
  /** Address people type to play; `null` means this machine, on the port in use. */
  publicUrl: string | null;
  /** Login providers with credentials. */
  providers: Provider[];
  /** `provider:id` of who may create an account, or `*` for anyone; empty lets nobody new in. */
  invites: ReadonlySet<string>;
  maxConnectionsPerAddress: number;
  authRequestsPerMinute: number;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT is not a port: ${env.PORT}`);
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  return {
    host: env.HOST ?? '127.0.0.1',
    port,
    allowedOrigins: list(env.ALLOWED_ORIGINS),
    staticDir: env.STATIC_DIR ?? fileURLToPath(new URL('../../client/dist', import.meta.url)),
    databaseUrl: env.DATABASE_URL,
    publicUrl: env.PUBLIC_URL ? publicUrl(env.PUBLIC_URL) : null,
    providers: providers(env),
    invites: new Set(list(env.INVITES)),
    maxConnectionsPerAddress: positive(env, 'MAX_CONNECTIONS_PER_ADDRESS', 8),
    authRequestsPerMinute: positive(env, 'AUTH_REQUESTS_PER_MINUTE', 30),
  };
}

function list(text: string | undefined): string[] {
  return (text ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function positive(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} is not a positive whole number`);
  return value;
}

/** The session cookie may only cross a network encrypted. */
function publicUrl(text: string): string {
  const url = new URL(text);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
    throw new Error(`PUBLIC_URL must be HTTPS or this machine: ${text}`);
  }
  return url.origin;
}

function providers(env: NodeJS.ProcessEnv): Provider[] {
  return (['discord', 'github'] as const).flatMap((id) => {
    const prefix = id.toUpperCase();
    const clientId = env[`${prefix}_CLIENT_ID`];
    const clientSecret = env[`${prefix}_CLIENT_SECRET`];
    if (!clientId || !clientSecret) return [];
    const provider = { id, clientId, clientSecret, ...PROVIDER_ENDPOINTS[id] };
    // Stands in for the real provider during development and tests, on this machine only.
    const fake = env[`${prefix}_FAKE_URL`];
    if (!fake) return [provider];
    if (!LOOPBACK.has(new URL(fake).hostname)) throw new Error(`${prefix}_FAKE_URL must be this machine`);
    return [
      { ...provider, authorizeUrl: `${fake}/authorize`, tokenUrl: `${fake}/token`, userUrl: `${fake}/user` },
    ];
  });
}
