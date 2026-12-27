import { defineConfig } from 'vite';

// The server has to see the address people typed: logging in from any other one sends them back to it. Given
// only a target, Vite would replace it.
const server = { target: 'http://127.0.0.1:3000', changeOrigin: false };

export default defineConfig({
  // Small pictures would become `data:` addresses, which the page's security policy refuses.
  build: {
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', 'opiniao.html'] },
  },
  server: {
    proxy: {
      '/ws': { ...server, ws: true },
      '/health': server,
      '/auth': server,
      '/me': server,
      '/characters': server,
      '/feedback': server,
    },
  },
});
