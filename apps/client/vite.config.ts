import { defineConfig } from 'vite';

const server = 'http://127.0.0.1:3000';

export default defineConfig({
  // Small pictures would become `data:` addresses, which the page's security policy refuses.
  build: { assetsInlineLimit: 0 },
  server: {
    proxy: {
      '/ws': { target: server, ws: true },
      '/health': server,
      '/auth': server,
      '/me': server,
      '/characters': server,
    },
  },
});
