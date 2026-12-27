import { readConfig } from './config.ts';
import { log } from './log.ts';
import { createGameServer } from './server.ts';

const config = readConfig(process.env);
const server = createGameServer(config, {
  onLockStolen() {
    log('error', 'db.lock_stolen');
    process.exit(1);
  },
});
const port = await server.start();
log('info', 'server.started', { host: config.host, port });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    log('info', 'server.stopping', { signal });
    const written = await server.stop();
    log('info', 'server.stopped', { written });
    process.exit(written ? 0 : 1);
  });
}
