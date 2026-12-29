import {
  isLive,
  type LedgerLine,
  MAX_OFFERS,
  type MarketOp,
  matchOffers,
  type Offer,
  type OfferSide,
} from '@rpg/rules';
import type pg from 'pg';
import type { Job } from './writer.ts';
import { Refused } from './writer.ts';

type Queryable = Pick<pg.ClientBase, 'query'>;

/** By character: the offers each one has that still hold or owe something. */
export type OffersByCharacter = ReadonlyMap<string, Offer[]>;

interface Row {
  id: string;
  character_id: string;
  side: OfferSide;
  item: string;
  price: string;
  quantity: string;
  remaining: string;
  items: string;
  coins: string;
  gross: string;
  tax: string;
}

const LIVE = '(remaining > 0 OR items > 0 OR coins > 0)';

const offerOf = (row: Row): Offer => ({
  id: row.id,
  side: row.side,
  item: row.item,
  price: Number(row.price),
  quantity: Number(row.quantity),
  remaining: Number(row.remaining),
  items: Number(row.items),
  coins: Number(row.coins),
  gross: Number(row.gross),
  tax: Number(row.tax),
});

/**
 * One operation on the market, inside the transaction that writes the character who asked for it. What it
 * takes from an offer is exactly what that character was written as receiving, or nothing is written.
 */
export async function applyMarket(
  client: pg.ClientBase,
  characterId: string,
  op: MarketOp,
  record: (lines: readonly LedgerLine[]) => Promise<void>,
): Promise<void> {
  switch (op.kind) {
    case 'create':
      return create(client, characterId, op.offer, record);
    case 'cancel': {
      const { rowCount } = await client.query(
        `UPDATE market_offer SET remaining = 0,
           items = items + CASE side WHEN 'sell' THEN remaining ELSE 0 END,
           coins = coins + CASE side WHEN 'buy' THEN remaining * price ELSE 0 END
         WHERE id = $1 AND character_id = $2 AND remaining > 0`,
        [op.offer, characterId],
      );
      if (rowCount !== 1) throw new Refused('nothing_left');
      return;
    }
    case 'collect': {
      const { rowCount } = await client.query(
        `UPDATE market_offer SET items = items - $3, coins = coins - $4
         WHERE id = $1 AND character_id = $2 AND items >= $3 AND coins >= $4`,
        [op.offer, characterId, op.items, op.coins],
      );
      if (rowCount !== 1) throw new Refused('nothing_left');
      return;
    }
  }
}

async function create(
  client: pg.ClientBase,
  characterId: string,
  offer: Offer,
  record: (lines: readonly LedgerLine[]) => Promise<void>,
): Promise<void> {
  const own = await client.query(`SELECT FROM market_offer WHERE character_id = $1 AND ${LIVE}`, [
    characterId,
  ]);
  if ((own.rowCount ?? 0) >= MAX_OFFERS) throw new Refused('offers_full');
  await client.query(
    `INSERT INTO market_offer (id, character_id, side, item, price, quantity, remaining)
     VALUES ($1, $2, $3, $4, $5, $6, $6)`,
    [offer.id, characterId, offer.side, offer.item, offer.price, offer.quantity],
  );
  const [wanted, bound, order] = offer.side === 'buy' ? ['sell', '<=', 'price'] : ['buy', '>=', 'price DESC'];
  const { rows } = await client.query<Row>(
    `SELECT * FROM market_offer
     WHERE item = $1 AND side = $2 AND price ${bound} $3 AND remaining > 0 AND character_id <> $4
     ORDER BY ${order}, created_at, id FOR UPDATE`,
    [offer.item, wanted, offer.price, characterId],
  );
  const { offer: after, executions } = matchOffers(offer, rows.map(offerOf));
  for (const { resting, quantity, price, tax, ledger } of executions) {
    await update(client, resting);
    const [buy, sell] = offer.side === 'buy' ? [offer.id, resting.id] : [resting.id, offer.id];
    await client.query(
      'INSERT INTO market_trade (buy_id, sell_id, quantity, price, tax) VALUES ($1, $2, $3, $4, $5)',
      [buy, sell, quantity, price, tax],
    );
    await record(ledger);
  }
  if (executions.length > 0) await update(client, after);
}

async function update(client: pg.ClientBase, { id, remaining, items, coins, gross, tax }: Offer) {
  await client.query(
    'UPDATE market_offer SET remaining = $2, items = $3, coins = $4, gross = $5, tax = $6 WHERE id = $1',
    [id, remaining, items, coins, gross, tax],
  );
}

/** The offers of one character, oldest first. */
export async function offersOf(client: Queryable, characterId: string): Promise<Offer[]> {
  const { rows } = await client.query<Row>(
    `SELECT * FROM market_offer WHERE character_id = $1 AND ${LIVE} ORDER BY created_at, id`,
    [characterId],
  );
  return rows.map(offerOf).filter(isLive);
}

/** Of whoever asked, and of everyone whose offer crossed with the one the operation was about. */
export async function affectedBy(
  client: pg.ClientBase,
  characterId: string,
  op: MarketOp,
): Promise<OffersByCharacter> {
  const offer = op.kind === 'create' ? op.offer.id : op.offer;
  const { rows } = await client.query<{ character_id: string }>(
    `SELECT DISTINCT o.character_id FROM market_trade t
       JOIN market_offer o ON o.id = CASE WHEN t.buy_id = $1 THEN t.sell_id ELSE t.buy_id END
     WHERE t.buy_id = $1 OR t.sell_id = $1`,
    [offer],
  );
  const affected = new Map<string, Offer[]>();
  for (const id of new Set([characterId, ...rows.map((row) => row.character_id)])) {
    affected.set(id, await offersOf(client, id));
  }
  return affected;
}

export interface Price {
  price: number;
  quantity: number;
}

export interface Book {
  buys: Price[];
  sells: Price[];
}

/** How many prices of each side are told. */
const DEPTH = 5;

export function readBook(item: string): Job<Book> {
  return {
    async run(client) {
      const side = async (which: OfferSide, order: string): Promise<Price[]> => {
        const { rows } = await client.query<{ price: string; quantity: string }>(
          `SELECT price, sum(remaining) AS quantity FROM market_offer
           WHERE item = $1 AND side = $2 AND remaining > 0 GROUP BY price ORDER BY price ${order} LIMIT ${DEPTH}`,
          [item, which],
        );
        return rows.map(({ price, quantity }) => ({ price: Number(price), quantity: Number(quantity) }));
      };
      return { buys: await side('buy', 'DESC'), sells: await side('sell', 'ASC') };
    },
  };
}
