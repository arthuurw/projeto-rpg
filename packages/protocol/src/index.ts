import { z } from 'zod';

// Zod compiles validators with `new Function` when it can; the page's security policy forbids that, and
// even probing for it is reported in the console.
z.config({ jitless: true });

/** Bumped whenever a client built before the change could no longer play. */
export const PROTOCOL_VERSION = 13;

/** Longest thing one can say, in characters. */
export const MAX_SPEECH_LENGTH = 120;

/** Largest message a client may send, in bytes. */
export const MAX_CLIENT_MESSAGE_BYTES = 4096;

const count = z.int().nonnegative();
const tile = z.object({ x: z.int(), y: z.int() });

const helloSchema = z.object({
  type: z.literal('hello'),
  protocol: count,
  /** `CONTENT_VERSION` the page was built with. Absent in pages older than protocol 2. */
  content: z.string().max(64).optional(),
  /** Random, one per page load: tells a page reconnecting from another one taking the character over. */
  tab: z.uuid().optional(),
  /** Set once this page load has been in the world: it may not take the character from another page. */
  resume: z.boolean().optional(),
});

/** Position in the inventory or in the bank, from 0. */
const space = z.int().min(0).max(199);
const quantity = z.int().min(1).max(1_000_000_000);
/** Id of something in the content or in sight. */
const id = z.string().min(1).max(64);
const equipmentSlot = z.enum(['weapon', 'shield', 'head', 'body']);

/** One order; the server takes one per tick, the latest. */
const intent = <Action extends string, Shape extends z.ZodRawShape>(action: Action, shape: Shape) =>
  z.object({
    type: z.literal('intent'),
    /** Grows with each intent the client sends. */
    seq: count,
    action: z.literal(action),
    ...shape,
  });

const intentSchema = z.discriminatedUnion('action', [
  intent('walk', { target: tile }),
  /** Swaps two spaces of the inventory. */
  intent('move', { from: space, to: space }),
  intent('equip', { slot: space }),
  intent('unequip', { slot: equipmentSlot }),
  intent('drop', { slot: space }),
  intent('pick_up', { target: id }),
  /** Walks up to a counter and opens its window. */
  intent('use', { target: id }),
  intent('close', {}),
  /** Walks up to a vein or a shoal and works it until something ends it. */
  intent('gather', { target: id }),
  /** Goes after a monster until one of the two falls. */
  intent('attack', { target: id }),
  /** What fighting trains from now on. */
  intent('style', { style: z.enum(['attack', 'strength', 'defence']) }),
  intent('eat', { slot: space }),
  /** Walks up to a grave of one's own and takes what fits. */
  intent('open_grave', { target: id }),
  /** Walks up to somebody to ask for a trade, or to accept theirs. */
  intent('trade', { target: id }),
  /** Sets how much of an item is on the table; 0 takes it back. */
  intent('offer', { item: id, quantity: z.int().min(0).max(1_000_000_000) }),
  /** `revision` is the one on the screen. */
  intent('confirm', { revision: count }),
  /** From the last look back to the offers. */
  intent('reopen_trade', {}),
  /** Leaves a trade, or turns down a request. */
  intent('cancel_trade', {}),
  /** In front of whoever gives it: accepts the quest, or ends the step under way. */
  intent('quest', { quest: id }),
  /** At the counter of the market: what is offered leaves the backpack and stays there. */
  intent('create_offer', {
    side: z.enum(['buy', 'sell']),
    item: id,
    quantity: z.int().min(1).max(1_000_000_000),
    price: z.int().min(1).max(1_000_000_000),
  }),
  /** What is left of one of one's own offers goes to its box. */
  intent('cancel_offer', { offer: id }),
  /** Takes from the box of an offer what fits in the backpack. */
  intent('collect', { offer: id }),
  /** The best prices for an item, on both sides. */
  intent('browse', { item: id }),
  /** At the forge or the oven whose window is open. */
  intent('produce', { recipe: id, quantity }),
  intent('deposit', { slot: space, quantity }),
  intent('withdraw', { slot: space, quantity }),
  intent('buy', { item: id, quantity }),
  intent('sell', { slot: space, quantity }),
]);

/** Heard by whoever has the speaker in sight. Does not take the place of an order. */
const saySchema = z.object({
  type: z.literal('say'),
  text: z
    .string()
    .min(1)
    .max(MAX_SPEECH_LENGTH * 2),
});

export const REPORT_REASONS = ['abuse', 'cheating', 'scam', 'name'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
const reportSchema = z.object({
  type: z.literal('report'),
  /** Id of the person, in sight or not. */
  target: id,
  reason: z.enum(REPORT_REASONS),
});

/** End of a sanction, in milliseconds since 1970; `null` for one with no end. */
const untilSchema = z.number().nullable();

const clientMessageSchema = z.discriminatedUnion('type', [
  helloSchema,
  intentSchema,
  saySchema,
  reportSchema,
]);

/** What others see of someone: what they wear, by item, and the skill they are working at, or `dead`. */
const lookSchema = z.object({
  weapon: z.string().nullable(),
  shield: z.string().nullable(),
  head: z.string().nullable(),
  body: z.string().nullable(),
  doing: z.string().nullable(),
  /** The options they chose, by id; without it, everyone works out the same one from the id of the person. */
  appearance: z.object({ body: z.string(), hair: z.string(), skin: z.string() }).nullable(),
});

const entitySchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.string(),
    kind: z.literal('player'),
    x: z.int(),
    y: z.int(),
    name: z.string(),
    look: lookSchema,
  }),
  /** Something lying on the ground. */
  z.object({
    id: z.string(),
    kind: z.literal('item'),
    x: z.int(),
    y: z.int(),
    item: z.string(),
    quantity: count,
  }),
  z.object({
    id: z.string(),
    kind: z.literal('monster'),
    x: z.int(),
    y: z.int(),
    monster: z.string(),
    health: count,
  }),
  /** A vein that has nothing to give for now; it leaves the sight when it comes back. */
  z.object({ id: z.string(), kind: z.literal('spent'), x: z.int(), y: z.int(), node: z.string() }),
]);

const heldSchema = z.object({
  slot: count,
  item: z.string(),
  quantity: count,
  /** Changing hands right now: it is there, but cannot be touched. */
  locked: z.literal(true).optional(),
});

const activitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('gather'), node: z.string(), waiting: z.boolean() }),
  z.object({ kind: z.literal('produce'), recipe: z.string(), done: count, total: count }),
]);

const graveSchema = z.object({
  id: z.string(),
  x: z.int(),
  y: z.int(),
  /** Tick at which it goes away. */
  expiresAt: count,
  items: z.array(z.object({ item: z.string(), quantity: count })),
});

const offeredSchema = z.array(z.object({ item: z.string(), quantity: count }));

const tradeSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('open'),
    with: z.string(),
    /** `review` is the last look, with nothing left to change. */
    stage: z.enum(['offer', 'review']),
    revision: count,
    mine: offeredSchema,
    theirs: offeredSchema,
    confirmed: z.object({ mine: z.boolean(), theirs: z.boolean() }),
    /** What the other gives has changed since the player last confirmed. */
    changed: z.boolean(),
    /** Who has to free some space. */
    noRoom: z.enum(['mine', 'theirs']).nullable(),
  }),
  z.object({ state: z.enum(['saving', 'done', 'failed', 'cancelled']) }),
]);

const offerSchema = z.object({
  id,
  side: z.enum(['buy', 'sell']),
  item: z.string(),
  price: count,
  quantity: count,
  remaining: count,
  /** Waiting to be collected. */
  items: count,
  coins: count,
});

const pricesSchema = z.array(z.object({ price: count, quantity: count }));

/** What only the player gets to know; a part that is absent has not changed. */
const privateSchema = z.object({
  inventory: z.array(heldSchema).optional(),
  equipment: z.array(heldSchema).optional(),
  /** Only while the bank's window is open. */
  bank: z.array(heldSchema).optional(),
  /** Station whose window is open. */
  window: z.string().nullable().optional(),
  /** Only while the market's window is open: whether it takes new offers, and one's own. */
  market: z.object({ open: z.boolean(), offers: z.array(offerSchema) }).optional(),
  /** Experience by skill; a skill that is absent has none. */
  skills: z.record(z.string(), count).optional(),
  health: z.object({ now: count, max: count }).optional(),
  /** What a death while nobody was connected left behind; told once. */
  fell: z.enum(['nothing', 'grave']).optional(),
  style: z.string().optional(),
  /** What the player left where they died, wherever it is. */
  graves: z.array(graveSchema).optional(),
  /** The quests the player has accepted; a step that is over is `done`. */
  quests: z.array(z.object({ quest: z.string(), step: z.string(), count })).optional(),
  /** The trade under way, or how the last one ended. */
  trade: tradeSchema.optional(),
  /** Who is waiting for the player to accept a trade. */
  asked: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  /** What they are doing, or `null` once it is over. */
  activity: activitySchema.nullable().optional(),
});

const rejectionReasonSchema = z.enum([
  'out_of_map',
  'empty_slot',
  'cannot_equip',
  'inventory_full',
  'bank_full',
  'not_enough_coins',
  'not_sold',
  'worthless',
  'not_there',
  'in_transit',
  'busy',
  'level_too_low',
  'no_tool',
  'no_materials',
  /** Somebody else is fighting it. */
  'in_combat',
  'dead',
  'not_hurt',
  'cannot_eat',
  /** The other is fighting, trading, or in no state to trade. */
  'unavailable',
  /** The backpack stays as it is until the trade is over. */
  'trading',
  'offer_changed',
  /** As many offers in the market as one may have. */
  'offers_full',
  /** More coins than an offer may be worth. */
  'too_much',
  /** In the last look nothing changes; one has to go back first. */
  'offer_closed',
  /** Not a refusal: the other was asked. */
  'trade_asked',
  /** What was asked for in the quest is still missing. */
  'not_yet',
  /** Silenced by whoever runs the server, until `until`. */
  'muted',
  'too_fast',
  /** Turned off for now by whoever runs the server. */
  'switched_off',
  /** What is said could not be written down, so nobody hears it. */
  'chat_down',
  /** Not a refusal: the report was written down. */
  'reported',
  /** Not a refusal: what was in the oven went wrong. */
  'burnt',
  'not_saved',
]);

const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    tick: count,
    tickMs: z.int().positive(),
    /** Id of the receiver's own player, which is also in `entities`. */
    self: z.string(),
    entities: z.array(entitySchema),
    you: privateSchema,
  }),
  z.object({
    type: z.literal('tick'),
    tick: count,
    /** The last intent this tick took into account, when there was one. */
    ack: count.optional(),
    enter: z.array(entitySchema),
    /** Tiles each entity went through during the tick, in order. */
    move: z.array(z.object({ id: z.string(), steps: z.array(z.tuple([z.int(), z.int()])).min(1) })),
    leave: z.array(z.string()),
    /** Blows struck in sight, in order; absent when there are none. */
    hits: z
      .array(
        z.object({
          by: z.string(),
          target: z.string(),
          /** 0 for a miss. */
          damage: count,
          /** What the target is left with. */
          health: count,
          max: count,
        }),
      )
      .optional(),
    /** What was said in sight, in order; absent when nobody spoke. */
    said: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })).optional(),
    /** Players who look different; absent when nobody does. */
    look: z.array(lookSchema.extend({ id: z.string() })).optional(),
    you: privateSchema.optional(),
  }),
  z.object({
    type: z.literal('rejected'),
    /** 0 for what is not an order. */
    seq: count,
    reason: rejectionReasonSchema,
    until: untilSchema.optional(),
  }),
  /** The answer to `browse`: the best prices, without saying whose. */
  z.object({ type: z.literal('book'), item: z.string(), buys: pricesSchema, sells: pricesSchema }),
  /** The game is going to stop in this long, in milliseconds; `null` when it no longer is. */
  z.object({ type: z.literal('maintenance'), inMs: count.nullable() }),
  z.object({
    type: z.literal('closing'),
    reason: z.enum([
      'version_mismatch',
      'maintenance',
      'session_taken',
      'signed_out',
      'no_character',
      'banned',
      /** Nobody comes in for now; those inside go on. */
      'closed',
    ]),
    until: untilSchema.optional(),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type Intent = z.infer<typeof intentSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type TickMessage = Extract<ServerMessage, { type: 'tick' }>;
export type Entity = z.infer<typeof entitySchema>;
export type Look = z.infer<typeof lookSchema>;
export type Held = z.infer<typeof heldSchema>;
export type PrivateState = z.infer<typeof privateSchema>;
export type MarketOffer = z.infer<typeof offerSchema>;
export type MarketBook = Extract<ServerMessage, { type: 'book' }>;
export type RejectionReason = z.infer<typeof rejectionReasonSchema>;
export type ClosingReason = Extract<ServerMessage, { type: 'closing' }>['reason'];

/** Returns the message, or `null` when the text is not one this protocol declares. */
export function parseClientMessage(text: string): ClientMessage | null {
  return parse(clientMessageSchema, text);
}

export function parseServerMessage(text: string): ServerMessage | null {
  return parse(serverMessageSchema, text);
}

export function encode(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

function parse<T>(schema: z.ZodType<T>, text: string): T | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}
