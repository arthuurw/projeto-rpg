type Fields = Record<string, string | number | boolean | null>;

/** One JSON line per event. Never pass cookies, tokens, secrets or chat text (TDD 9). */
export function log(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}): void {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), level, event, ...fields })}\n`);
}
