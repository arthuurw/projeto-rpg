import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Auth, sendJson } from './auth.ts';
import { readJsonBody } from './body.ts';
import { codeOf } from './chat-log.ts';
import type { Config } from './config.ts';
import type { Store } from './db/accounts.ts';
import type { Database } from './db/database.ts';
import {
  type Answers,
  declineFeedback,
  MAX_ANSWER_LENGTH,
  readFeedback,
  saveFeedback,
  WILL_RETURN,
} from './db/feedback.ts';
import { log } from './log.ts';
import { isAllowedOrigin } from './origin.ts';
import { createRateLimit } from './rate-limit.ts';

/** Two answers of the greatest length, with every character written as an escape. */
const MAX_BODY_BYTES = 16 * 1024;
const SENDS_PER_MINUTE = 5;

const METHODS: Record<string, string[]> = {
  '/feedback': ['GET', 'POST'],
  '/feedback/decline': ['POST'],
};

interface FeedbackOptions {
  config: Config;
  auth: Auth;
  store: Store;
  database: Database;
}

/** Answers what is about opinions; `false` when the path is something else. */
export function createFeedback({ config, auth, store, database }: FeedbackOptions) {
  const limit = createRateLimit(SENDS_PER_MINUTE);
  const { timeZone } = config;

  async function answer(request: IncomingMessage, response: ServerResponse, pathname: string): Promise<void> {
    const allowed = METHODS[pathname] ?? [];
    if (!allowed.includes(request.method ?? '')) {
      response.setHeader('allow', allowed.join(', '));
      return sendJson(response, 405, { error: 'method_not_allowed' });
    }
    const isPost = request.method === 'POST';
    if (isPost && !isAllowedOrigin(request.headers.origin, request.headers.host, config.allowedOrigins)) {
      return sendJson(response, 403, { error: 'forbidden' });
    }
    const session = auth.token(request);
    const accountId = session ? await store.account(session) : null;
    if (!accountId) return sendJson(response, 401, { error: 'unauthorized' });
    // The account goes along for the page to keep the draft of one person from the next.
    if (!isPost) {
      return sendJson(response, 200, {
        account: accountId,
        ...(await readFeedback(database, accountId, timeZone)),
      });
    }
    if (pathname === '/feedback/decline') await declineFeedback(database, accountId, timeZone);
    else {
      if (!limit(accountId)) return sendJson(response, 429, { error: 'too_many_requests' });
      const body = await readJsonBody(request, MAX_BODY_BYTES);
      const answers = parseAnswers(body);
      const { basedOn = null, account } = (body ?? {}) as { basedOn?: unknown; account?: unknown };
      // Someone else logged in on another tab: what is in this one was not written by them.
      if (account !== accountId) return sendJson(response, 401, { error: 'another_account' });
      if (!answers || (basedOn !== null && typeof basedOn !== 'string')) {
        return sendJson(response, 400, { error: 'invalid_answers' });
      }
      const saved = await saveFeedback(database, accountId, answers, { timeZone, basedOn });
      if (!saved) return sendJson(response, 409, { error: 'answered_elsewhere' });
    }
    response.writeHead(204).end();
  }

  return async (request: IncomingMessage, response: ServerResponse, pathname: string): Promise<boolean> => {
    if (!METHODS[pathname]) return false;
    response.setHeader('cache-control', 'no-store');
    try {
      await answer(request, response, pathname);
    } catch (error) {
      // Only the code: a message could quote what was written.
      log('error', 'feedback.unavailable', { code: codeOf(error) });
      if (response.headersSent) response.destroy();
      else sendJson(response, 503, { error: 'unavailable' });
    }
    return true;
  };
}

/** `null` when something is not an answer, or when there is none. */
export function parseAnswers(body: unknown): Answers | null {
  if (typeof body !== 'object' || body === null) return null;
  const { fun = null, willReturn = null, liked = null, disliked = null } = body as Record<string, unknown>;
  if (fun !== null && ![1, 2, 3, 4, 5].includes(fun as number)) return null;
  if (willReturn !== null && !WILL_RETURN.includes(willReturn as never)) return null;
  const texts = [liked, disliked].map(parseText);
  if (texts.includes(undefined)) return null;
  const [likedText = null, dislikedText = null] = texts;
  if (fun === null && willReturn === null && likedText === null && dislikedText === null) return null;
  return {
    fun: fun as number | null,
    willReturn: willReturn as Answers['willReturn'],
    liked: likedText,
    disliked: dislikedText,
  };
}

/** Control characters but tab and new line, marks of direction, and letters nobody sees. */
const HIDDEN =
  /(?![\n\t])[\p{Cc}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\u{e0000}-\u{e007f}]/gu;

/** `null` for nothing written, `undefined` for something that cannot be taken. */
function parseText(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const text = value
    .toWellFormed()
    .replace(/\r\n?/g, '\n')
    // Nothing that hides or reorders what the owner reads; what joins emoji together stays.
    .replace(HIDDEN, '')
    .trim();
  if (text.length > MAX_ANSWER_LENGTH) return undefined;
  return text || null;
}
