import type { Held, Intent, PrivateState, ServerMessage, TickMessage } from '@rpg/protocol';
import type { Action } from '@rpg/rules';
import pg from 'pg';
import { expect, vi } from 'vitest';
import type { Account } from '../../../tools/player.ts';
import { audit } from '../src/db/characters.ts';
import { newPlayer, play } from './harness.ts';
import type { InspectedDatabase } from './inspect.ts';

/** Someone in the world, with what a browser would keep about them. */
export async function enter(url: string, account?: Account) {
  const who = account ?? (await newPlayer(url));
  const client = await play(url, who);
  let seq = 0;
  const latest = <Part extends keyof PrivateState>(part: Part) =>
    client.messages
      .flatMap((message) => {
        const you = message.type === 'welcome' || message.type === 'tick' ? message.you : undefined;
        return you?.[part] === undefined ? [] : [you[part]];
      })
      .at(-1);
  const self = {
    ...client,
    account: who,
    inventory: () => list(latest('inventory')),
    equipment: () => list(latest('equipment')),
    bank: () => list(latest('bank')),
    window: () => latest('window'),
    skills: () => latest('skills') ?? {},
    activity: () => latest('activity'),
    health: () => latest('health'),
    style: () => latest('style'),
    graves: () => latest('graves') ?? [],
    trade: () => latest('trade'),
    asked: () => latest('asked'),
    quests: () => latest('quests'),
    ground: () => onGround(client.messages),
    reasons: () =>
      client.messages.flatMap((message) => (message.type === 'rejected' ? [message.reason] : [])),
    /** Gives an order and waits for the tick that took it. */
    async order(action: Action): Promise<void> {
      const number = ++seq;
      client.socket.send(JSON.stringify({ type: 'intent', seq: number, ...action } satisfies Intent));
      await vi.waitFor(() => expect(ticksOf(client.messages).some(({ ack }) => ack === number)).toBe(true), {
        timeout: 5000,
        interval: 20,
      });
    },
  };
  return self;
}

const ticksOf = (messages: ServerMessage[]) => messages.filter((m): m is TickMessage => m.type === 'tick');
const list = (held: Held[] | undefined) =>
  (held ?? []).map(({ quantity, item, locked }) => `${quantity} ${item}${locked ? ' (locked)' : ''}`);

/** Items the person can see lying around. */
function onGround(messages: ServerMessage[]) {
  const seen = new Map<string, string>();
  for (const message of messages) {
    if (message.type !== 'tick' && message.type !== 'welcome') continue;
    for (const thing of message.type === 'tick' ? message.enter : message.entities) {
      if (thing.kind === 'item') seen.set(thing.id, thing.item);
    }
    if (message.type === 'tick') for (const id of message.leave) seen.delete(id);
  }
  return [...seen].map(([id, item]) => ({ id, item }));
}

/** What does not match between the ledger and what everyone has. */
export async function auditOf(url: string) {
  const client = new pg.Client(url);
  await client.connect();
  try {
    return await audit(client);
  } finally {
    await client.end();
  }
}

/** The next save of a character takes a while and is then refused, once. */
export function refuseNextSave(database: InspectedDatabase, seconds: number) {
  return database.query(`
    CREATE SEQUENCE saves;
    CREATE FUNCTION refuse_once() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF nextval('saves') = 1 THEN
        PERFORM pg_sleep(${seconds});
        RAISE EXCEPTION 'no' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER refuse_once BEFORE UPDATE ON character FOR EACH ROW EXECUTE FUNCTION refuse_once();`);
}
