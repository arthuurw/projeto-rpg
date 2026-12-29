import type { Appearance } from '@rpg/content';
import type { Offer } from '@rpg/rules';
import {
  type CreateResult,
  createCharacter,
  type LoadedCharacter,
  loadCharacter,
  STALE,
  startPlaying,
  type WriteRequest,
  type WrittenState,
  writeCharacters,
} from './db/characters.ts';
import {
  extendGraves,
  type GraveWrite,
  type LoadedGrave,
  markSeen,
  markStopped,
  resumeGraves,
} from './db/graves.ts';
import { type Book, offersOf, readBook } from './db/market.ts';
import { Refused, type Writer } from './db/writer.ts';
import { log } from './log.ts';

/** Past this, what changes hands would only pile up; better to say so (TDD 4.4). */
const MAX_WAIT_MS = 60_000;

/**
 * How a write ended: it is in the database; the database will never take it, and nothing was written;
 * or somebody else wrote the character, so that what this process remembers is wrong.
 */
export type WriteOutcome = 'written' | 'refused' | 'stale';

/** What the market says no to in the course of play. */
const MARKET_REFUSALS: ReadonlySet<string> = new Set(['nothing_left', 'offers_full']);

/** Where the game has everything written down. */
export interface Recorder {
  startPlaying(playSession: string, characterId: string): void;
  /** After a time when nobody could open them. */
  extendGraves(graves: ReadonlyArray<Pick<GraveWrite, 'id' | 'lastsMs'>>): void;
  /** Settles only when the fate of the write is known, however long that takes. */
  write(request: WriteRequest): Promise<WriteOutcome>;
  /** The offers of a character as they are in the database, after every write asked for before. */
  offersOf(characterId: string): Promise<Offer[]>;
  /** The best prices for an item. */
  book(item: string): Promise<Book>;
  /** Whether what changes hands now can expect to be written down soon. */
  readonly keepsUp: boolean;
}

/** Reads and writes characters, in order, keeping track of the version each one is at. */
export class Keeper implements Recorder {
  private readonly writer: Writer;
  private readonly state: WrittenState = { versions: new Map(), recorded: new WeakSet() };

  private failures = 0;
  /** Which version of the game people are playing. */
  private readonly version: string;

  constructor(writer: Writer, version = 'dev') {
    this.version = version;
    this.writer = writer;
  }

  get keepsUp(): boolean {
    return this.writer.waitMs < MAX_WAIT_MS;
  }

  async create(accountId: string, name: string, appearance: Appearance | null): Promise<CreateResult> {
    try {
      return await this.writer.enqueue(createCharacter(accountId, name, appearance));
    } catch (error) {
      if (error instanceof Refused) return error.reason as CreateResult;
      throw error;
    }
  }

  /** Once, before the world starts. */
  resumeGraves(): Promise<LoadedGrave[]> {
    return this.writer.enqueue(resumeGraves);
  }

  extendGraves(graves: ReadonlyArray<Pick<GraveWrite, 'id' | 'lastsMs'>>): void {
    this.writer.enqueue(extendGraves(graves)).catch((error: unknown) => {
      log('error', 'graves.not_extended', { graves: graves.length, message: String(error) });
    });
  }

  /** To be called now and then: time without it counts as time stopped. */
  async markSeen(): Promise<void> {
    await this.writer.enqueue(markSeen).catch((error: unknown) => {
      log('error', 'seen.not_written', { message: String(error) });
    });
  }

  /** To be called when nothing else will be written, and nothing was lost. */
  async markStopped(): Promise<void> {
    await this.writer.enqueue(markStopped);
  }

  /** Writes given up on since the last time it was asked. */
  takeFailures(): number {
    const { failures } = this;
    this.failures = 0;
    return failures;
  }

  /** Waits for every write asked for before, so it never brings back an older state. */
  load(accountId: string): Promise<LoadedCharacter | null> {
    return this.writer.enqueue({
      ...loadCharacter(accountId),
      written: (character) => {
        if (character) this.state.versions.set(character.id, character.version);
      },
    });
  }

  offersOf(characterId: string): Promise<Offer[]> {
    return this.writer.enqueue({ run: (client) => offersOf(client, characterId) });
  }

  book(item: string): Promise<Book> {
    return this.writer.enqueue(readBook(item));
  }

  startPlaying(playSession: string, characterId: string): void {
    this.writer.enqueue(startPlaying(playSession, characterId, this.version)).catch((error: unknown) => {
      log('error', 'play_session.not_started', { character: characterId, message: String(error) });
    });
  }

  async write(request: WriteRequest): Promise<WriteOutcome> {
    try {
      await this.writer.enqueue(writeCharacters(request, this.state));
      return 'written';
    } catch (error) {
      const characters = request.characters.map(({ characterId }) => characterId).join(', ');
      // An offer that crossed just before being cancelled is the market at work, and no fault to raise.
      if (error instanceof Refused && MARKET_REFUSALS.has(error.reason)) {
        log('info', 'market.refused', { characters, reason: error.reason });
        return 'refused';
      }
      this.failures += 1;
      log('error', 'write.refused', { characters, message: String(error) });
      return error instanceof Refused && error.reason === STALE ? 'stale' : 'refused';
    }
  }
}
