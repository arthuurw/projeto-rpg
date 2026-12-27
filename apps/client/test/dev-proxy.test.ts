import { expect, it } from 'vitest';
import config from '../vite.config.ts';

it('tells the server the address people typed, or logging in while developing never ends', () => {
  const routes = Object.entries(config.server?.proxy ?? {});
  expect(routes.map(([path]) => path)).toContain('/auth');
  for (const [path, route] of routes) expect(route, path).toMatchObject({ changeOrigin: false });
});
