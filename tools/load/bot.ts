import { randomBytes, randomUUID } from 'node:crypto';
import { CONTENT_VERSION, worldMap } from '@rpg/content';
import { encode, PROTOCOL_VERSION, parseServerMessage } from '@rpg/protocol';
import { WebSocket } from 'ws';
import { createCharacter, logIn } from '../player.ts';

export interface BotReport {
  /** Milliseconds between sending each intent and the tick that took it into account. */
  delays: number[];
  bytes: number;
  /** Whether the server or the network ended the connection before `stop`. */
  dropped: boolean;
}

export interface Bot {
  stop(): BotReport;
}

/** Plays through the same channel as a browser: walks somewhere near, waits a little, walks again. */
export async function startBot(url: string, around: { x: number; y: number }, reach: number): Promise<Bot> {
  const account = await logIn(url);
  const created = await createCharacter(url, account, `Bot ${randomBytes(5).toString('hex')}`);
  if (created.status !== 201) throw new Error(`character refused: ${created.status}`);
  const socket = new WebSocket(url.replace('http', 'ws').concat('/ws'), {
    origin: url,
    headers: { cookie: account.cookie },
  });
  const report: BotReport = { delays: [], bytes: 0, dropped: false };
  let stopped = false;
  let seq = 0;
  let sentAt = 0;

  function walk(): void {
    const near = (center: number) =>
      Math.min(worldMap.size - 1, Math.max(0, Math.round(center + (Math.random() * 2 - 1) * reach)));
    sentAt = performance.now();
    socket.send(
      encode({
        type: 'intent',
        seq: ++seq,
        action: 'walk',
        target: { x: near(around.x), y: near(around.y) },
      }),
    );
  }

  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.on('close', () => {
      if (!stopped) report.dropped = true;
      reject(new Error('refused'));
    });
    socket.on('open', () =>
      socket.send(
        encode({ type: 'hello', protocol: PROTOCOL_VERSION, content: CONTENT_VERSION, tab: randomUUID() }),
      ),
    );
    socket.on('message', (data) => {
      report.bytes += (data as Buffer).length;
      const message = parseServerMessage(data.toString());
      if (!message) throw new Error(`message outside the protocol: ${data}`);
      if (message.type === 'welcome') {
        resolve();
        setTimeout(walk, Math.random() * 3000);
      } else if (message.type === 'tick' && message.ack === seq) {
        report.delays.push(performance.now() - sentAt);
        setTimeout(() => !stopped && walk(), 500 + Math.random() * 4000);
      }
    });
  });

  return {
    stop() {
      stopped = true;
      socket.close();
      return report;
    },
  };
}
