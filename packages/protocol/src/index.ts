import { z } from 'zod';

// Zod compiles validators with `new Function` when it can; the page's security policy forbids that, and
// even probing for it is reported in the console.
z.config({ jitless: true });

/** Bumped whenever a client built before the change could no longer play. */
export const PROTOCOL_VERSION = 3;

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

const intentSchema = z.object({
  type: z.literal('intent'),
  /** Grows with each intent the client sends. */
  seq: count,
  action: z.literal('walk'),
  target: tile,
});

const clientMessageSchema = z.discriminatedUnion('type', [helloSchema, intentSchema]);

const entitySchema = z.object({
  id: z.string(),
  kind: z.literal('player'),
  x: z.int(),
  y: z.int(),
  name: z.string(),
});

const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('welcome'),
    tick: count,
    tickMs: z.int().positive(),
    /** Id of the receiver's own player, which is also in `entities`. */
    self: z.string(),
    entities: z.array(entitySchema),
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
  }),
  z.object({ type: z.literal('rejected'), seq: count, reason: z.enum(['out_of_map']) }),
  z.object({
    type: z.literal('closing'),
    reason: z.enum(['version_mismatch', 'maintenance', 'session_taken', 'signed_out', 'no_character']),
  }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type Intent = z.infer<typeof intentSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type TickMessage = Extract<ServerMessage, { type: 'tick' }>;
export type Entity = z.infer<typeof entitySchema>;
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
