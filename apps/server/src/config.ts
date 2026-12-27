import { fileURLToPath } from 'node:url';

export interface Config {
  host: string;
  port: number;
  /** Origins accepted on `/ws` besides the server's own host. */
  allowedOrigins: string[];
  /** Built client. */
  staticDir: string;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT is not a port: ${env.PORT}`);
  return {
    host: env.HOST ?? '127.0.0.1',
    port,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ''),
    staticDir: env.STATIC_DIR ?? fileURLToPath(new URL('../../client/dist', import.meta.url)),
  };
}
