export interface Preference {
  /** From 0 to 1. */
  volume: number;
  muted: boolean;
}

const KEY = 'sound';
const FIRST: Preference = { volume: 0.5, muted: false };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** What this browser was last told; anything else in its place is as good as nothing. */
export function readPreference(store: () => Store): Preference {
  try {
    const { volume, muted } = JSON.parse(store().getItem(KEY) ?? 'null') as Partial<Preference>;
    if (typeof volume === 'number' && volume >= 0 && volume <= 1 && typeof muted === 'boolean')
      return { volume, muted };
  } catch {
    // Nothing there yet, or a browser that keeps nothing.
  }
  return { ...FIRST };
}

export function keepPreference(store: () => Store, preference: Preference): void {
  try {
    store().setItem(KEY, JSON.stringify(preference));
  } catch {
    // It still holds for as long as the page is open.
  }
}
