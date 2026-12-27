import { defineConfig } from 'vite';

const server = 'http://127.0.0.1:3000';

export default defineConfig({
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
