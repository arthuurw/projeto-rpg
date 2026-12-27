import { readFile, statfs } from 'node:fs/promises';
import { freemem, totalmem } from 'node:os';
import { join } from 'node:path';

/** Of the whole machine: the game shares it with the database. */
export function memoryShare(): number {
  return 1 - freemem() / totalmem();
}

export async function diskShare(): Promise<number | null> {
  try {
    const { blocks, bavail } = await statfs('/');
    return blocks > 0 ? 1 - bavail / blocks : null;
  } catch {
    return null;
  }
}

/** `null` when no copies are made on this machine; endless when none has ever gone well. */
export async function backupAge(folder: string | null): Promise<number | null> {
  if (!folder) return null;
  try {
    const age = Date.now() - Date.parse(await readFile(join(folder, 'last-success'), 'utf8'));
    return Number.isNaN(age) ? Number.POSITIVE_INFINITY : age;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
