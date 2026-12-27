import type { Intent, ServerMessage } from '@rpg/protocol';

type Without<T> = T extends unknown ? Omit<T, 'type' | 'seq'> : never;
/** What the person asked for, before it gets a number. */
export type Order = Without<Intent>;

/**
 * The server takes one order per tick and forgets the ones in between. Orders about things are therefore
 * sent one at a time, each after the previous one was taken, so that five quick clicks all count. Going
 * somewhere replaces whatever was still waiting: it closes the window those orders were about.
 */
export class Orders {
  private readonly send: (intent: Intent) => void;
  private waiting: Order[] = [];
  private seq = 0;
  /** Number of the order the server has not answered yet. */
  private unanswered: number | null = null;

  constructor(send: (intent: Intent) => void) {
    this.send = send;
  }

  go(order: Order): void {
    this.waiting = [];
    this.dispatch(order);
  }

  queue(order: Order): void {
    this.waiting.push(order);
    this.next();
  }

  /** To be told of everything the server says. */
  hear(message: ServerMessage): void {
    if (message.type === 'welcome') {
      // A new connection knows nothing of what was asked before.
      this.waiting = [];
      this.unanswered = null;
    } else if (message.type === 'tick' && message.ack === this.unanswered) {
      this.unanswered = null;
      this.next();
    }
  }

  private next(): void {
    if (this.unanswered !== null) return;
    const order = this.waiting.shift();
    if (order) this.dispatch(order);
  }

  private dispatch(order: Order): void {
    this.seq += 1;
    this.unanswered = this.seq;
    this.send({ type: 'intent', seq: this.seq, ...order } as Intent);
  }
}
