/**
 * Whether a page at `origin` may open the game socket on `host`. Browsers always send `Origin` and
 * scripts cannot forge it, so this stops other sites from connecting on a visitor's behalf.
 */
export function isAllowedOrigin(
  origin: string | undefined,
  host: string | undefined,
  allowed: readonly string[],
): boolean {
  if (!origin) return false;
  if (allowed.includes(origin)) return true;
  if (!host || !URL.canParse(origin)) return false;
  return new URL(origin).host === host.toLowerCase();
}
