import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from '../src/db/migrate.ts';
import { type Job, Refused, Writer, type WriterOptions } from '../src/db/writer.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';

let database: InspectedDatabase;
let writers: Writer[];
beforeEach(async () => {
  database = await inspect();
  await database.query('CREATE TABLE note (id serial, text text UNIQUE CHECK (length(text) > 0))');
  writers = [];
});
afterEach(async () => {
  await Promise.all(writers.map((writer) => writer.close(1000)));
  await database.drop();
});

async function open(options: Partial<WriterOptions> = {}): Promise<Writer> {
  const writer = await Writer.open({ connectionString: database.url, onLost: () => {}, ...options });
  writers.push(writer);
  return writer;
}

const note = (text: string): Job<string> => ({
  async run(client) {
    await client.query('INSERT INTO note (text) VALUES ($1)', [text]);
    return text;
  },
  async recover(client) {
    const { rowCount } = await client.query('SELECT FROM note WHERE text = $1', [text]);
    return rowCount ? text : undefined;
  },
});
const notes = async () =>
  (await database.query<{ text: string }>('SELECT text FROM note ORDER BY id')).map((r) => r.text);

describe('order and failure', () => {
  it('runs jobs in the order they were asked for', async () => {
    const writer = await open();
    const texts = Array.from({ length: 20 }, (_, i) => `n${i}`);
    expect(await Promise.all(texts.map((text) => writer.enqueue(note(text))))).toEqual(texts);
    expect(await notes()).toEqual(texts);
  });

  it('undoes a refused job entirely and goes on', async () => {
    const writer = await open();
    const half = writer.enqueue({
      async run(client) {
        await client.query("INSERT INTO note (text) VALUES ('half')");
        throw new Refused('changed my mind');
      },
    });
    const invalid = writer.enqueue(note(''));
    const after = writer.enqueue(note('after'));
    await expect(half).rejects.toThrow('changed my mind');
    await expect(invalid).rejects.toThrow('check constraint');
    await after;
    expect(await notes()).toEqual(['after']);
  });

  it('repeats, before any later one, a job cut in the middle', async () => {
    const writer = await open();
    let attempts = 0;
    const cut = writer.enqueue({
      async run(client) {
        attempts += 1;
        await client.query('INSERT INTO note (text) VALUES ($1)', [`attempt ${attempts}`]);
        if (attempts === 1) {
          expect(await database.killWriter()).toBe(1);
          await client.query('SELECT 1');
        }
      },
    });
    const later = writer.enqueue(note('later'));
    await Promise.all([cut, later]);
    expect(await notes()).toEqual(['attempt 2', 'later']);
  });

  /** Loses the answer to the first commit, either before or after the database gets it. */
  function losingCommit(when: 'before' | 'after') {
    let armed = true;
    return (config: pg.ClientConfig) => {
      const client = new pg.Client(config);
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      Object.assign(client, {
        query: async (...args: unknown[]) => {
          if (args[0] !== 'COMMIT' || !armed || !started) return query(...args);
          armed = false;
          if (when === 'after') await query('COMMIT');
          await database.killWriter();
          throw new Error('connection reset');
        },
      });
      return client;
    };
  }
  let started = false;

  it.each(['before', 'after'] as const)(
    'writes exactly once when the answer is lost %s committing',
    async (when) => {
      started = false;
      const writer = await open({ createClient: losingCommit(when) });
      started = true;
      expect(await writer.enqueue(note('once'))).toBe('once');
      await writer.enqueue(note('next'));
      expect(await notes()).toEqual(['once', 'next']);
    },
  );

  it('keeps everything queued while the database is away', async () => {
    let away = false;
    const writer = await open({
      createClient: (config) =>
        new pg.Client(away ? { ...config, connectionString: 'postgres://127.0.0.1:1/x' } : config),
    });
    away = true;
    await database.killWriter();
    const jobs = ['a', 'b', 'c'].map((text) => writer.enqueue(note(text)));
    await vi.waitFor(() => expect(writer.waitMs).toBeGreaterThan(500), { timeout: 3000 });
    expect(writer.connected).toBe(false);
    away = false;
    await Promise.all(jobs);
    expect(await notes()).toEqual(['a', 'b', 'c']);
    expect(writer.waitMs).toBe(0);
  });

  it('comes back by itself with nothing to write', async () => {
    const writer = await open();
    await database.killWriter();
    await vi.waitFor(() => expect(writer.connected).toBe(false), { interval: 1 });
    await vi.waitFor(() => expect(writer.connected).toBe(true), { timeout: 3000 });
  });

  it('finishes what is queued before closing', async () => {
    const writer = await open();
    void writer.enqueue(note('a'));
    void writer.enqueue(note('b'));
    expect(await writer.close(5000)).toBe(true);
    expect(await notes()).toEqual(['a', 'b']);
    await expect(writer.enqueue(note('c'))).rejects.toThrow('closing');
  });

  it('says so when it could not finish in time', async () => {
    const writer = await open();
    const stuck = writer.enqueue({ run: (client) => client.query('SELECT pg_sleep(3)') });
    stuck.catch(() => {});
    expect(await writer.close(200)).toBe(false);
  });
});

describe('one server at a time', () => {
  it('refuses to open while another one holds the lock, and opens once it is gone', async () => {
    const first = await open();
    await expect(open({ lockWaitMs: 300 })).rejects.toThrow('another server is in operation');
    const waiting = open({ lockWaitMs: 5000 });
    await first.close(1000);
    await (await waiting).enqueue(note('second'));
    expect(await notes()).toEqual(['second']);
  });

  it('stops for good when another server operated while it was disconnected', async () => {
    let away = false;
    const lost: string[] = [];
    const first = await open({
      onLost: (reason) => lost.push(reason),
      createClient: (config) =>
        new pg.Client(away ? { ...config, connectionString: 'postgres://127.0.0.1:1/x' } : config),
    });
    away = true;
    await database.killWriter();
    const stale = first.enqueue(note('stale'));
    stale.catch(() => {});
    const second = await open();
    await second.enqueue(note('newer'));
    await second.close(1000);
    away = false;
    await expect(stale).rejects.toThrow('another server operated');
    await expect(first.enqueue(note('later'))).rejects.toThrow('another server operated');
    expect(lost).toHaveLength(1);
    expect(await notes()).toEqual(['newer']);
  });
});

describe('migrations', () => {
  it('applies each file once, in order, and nothing of a broken one', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'rpg-migrations-'));
    const url = pathToFileURL(`${folder}/`);
    const client = new pg.Client(database.url);
    await client.connect();
    try {
      await writeFile(join(folder, '002-more.sql'), "INSERT INTO note (text) VALUES ('two')");
      await writeFile(join(folder, '001-first.sql'), "INSERT INTO note (text) VALUES ('one')");
      expect(await migrate(client, url)).toEqual(['001-first.sql', '002-more.sql']);
      expect(await migrate(client, url)).toEqual([]);
      await writeFile(
        join(folder, '003-broken.sql'),
        "INSERT INTO note (text) VALUES ('three'); SELECT nonsense",
      );
      await expect(migrate(client, url)).rejects.toThrow('migration 003-broken.sql failed');
      expect(await notes()).toEqual(['one', 'two']);
    } finally {
      await client.end();
      await rm(folder, { recursive: true });
    }
  });
});
