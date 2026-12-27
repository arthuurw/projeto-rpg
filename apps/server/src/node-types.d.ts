import type { IncomingMessage } from 'node:http';

// In Node since 22.21, missing from @types/node 22.
declare module 'node:http' {
  interface ServerOptions {
    shouldUpgradeCallback?: (request: IncomingMessage) => boolean;
  }
}
