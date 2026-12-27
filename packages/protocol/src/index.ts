import { z } from 'zod';

/** Bumped whenever a client built before the change could no longer play. */
export const PROTOCOL_VERSION = 1;

/** Largest message a client may send, in bytes. */
export const MAX_CLIENT_MESSAGE_BYTES = 4096;

const count = z.int().nonnegative();

export const helloSchema = z.object({ type: z.literal('hello'), protocol: count });

export const clientMessageSchema = z.discriminatedUnion('type', [helloSchema]);

export const closingReasonSchema = z.enum(['version_mismatch', 'maintenance']);

export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('welcome'), tick: count, tickMs: z.int().positive() }),
  z.object({ type: z.literal('tick'), tick: count }),
  z.object({ type: z.literal('closing'), reason: closingReasonSchema }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type ClosingReason = z.infer<typeof closingReasonSchema>;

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
