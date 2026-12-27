import words from './blocked-words.json' with { type: 'json' };

/** What digits and signs stand for when a word is written to get past the filter. */
const DISGUISES: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};
const blocked = new Set([...words.pt, ...words.en].map(plain));
const squeezed = new Set([...blocked].map(squeeze));

/** One line without anything that could hide, reorder or pass for something else; empty if nothing is left. */
export function cleanText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/[\p{C}\u2028\u2029]/gu, '')
    .trim();
}

/** Without accents, capitals or disguises. */
function plain(word: string): string {
  return word
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[013457@$]/g, (sign) => DISGUISES[sign] ?? sign);
}

/** Each letter once in a row. */
function squeeze(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

function isBlocked(word: string): boolean {
  const bare = plain(word);
  if (blocked.has(bare)) return true;
  // Only for words that do repeat a letter: `as` is not `ass` with one missing.
  return /(.)\1/.test(bare) && squeezed.has(squeeze(bare));
}

/** Covers the words of the list, and only when they stand by themselves. */
export function maskWords(text: string): string {
  return text.replace(/[\p{L}\p{M}\p{N}@$]+/gu, (word) => (isBlocked(word) ? '*'.repeat(word.length) : word));
}

/** Names that would pass for whoever runs the game, or for someone of the town. */
const OFFICIAL = new Set([
  'adm',
  'admin',
  'admins',
  'administrador',
  'administradora',
  'administrator',
  'equipe',
  'gm',
  'mod',
  'mods',
  'moderador',
  'moderadora',
  'moderator',
  'operador',
  'operadora',
  'operator',
  'quiteria',
  'sistema',
  'staff',
  'suporte',
  'support',
  'system',
]);

/** Shown over a head for everyone to see, so it follows the rules of what is said, spaces or not. */
export function isAcceptableName(name: string): boolean {
  const words = name.split(/[^\p{L}\p{M}]+/u);
  return ![...name.split(' '), ...words, name.replace(/\s+/g, '')].some(
    (word) => isBlocked(word) || OFFICIAL.has(plain(word)),
  );
}

/** At most `most` in any stretch of `windowMs`, for each key. */
export function createLimiter(most: number, windowMs: number): (key: string, now: number) => boolean {
  const recent = new Map<string, number[]>();
  return (key, now) => {
    const times = (recent.get(key) ?? []).filter((time) => now - time < windowMs);
    const allowed = times.length < most;
    if (allowed) times.push(now);
    recent.set(key, times);
    // Those who have been quiet are forgotten, so that it does not grow with everyone who ever spoke.
    if (recent.size > 1000) {
      for (const [other, last] of recent) if (now - (last.at(-1) ?? 0) >= windowMs) recent.delete(other);
    }
    return allowed;
  };
}
