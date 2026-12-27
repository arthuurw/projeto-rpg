import { items } from '@rpg/content';
import type { PrivateState } from '@rpg/protocol';
import type { TextKey } from './i18n.ts';
import { iconOf } from './icons.ts';
import type { Orders } from './orders.ts';
import type { WorldState } from './world-state.ts';

/** After something changes, nobody confirms by reflex what they have not read. */
const HOLD_MS = 2000;

export type OpenTrade = Extract<NonNullable<PrivateState['trade']>, { state: 'open' }>;

export interface TradeWindowOptions {
  state: WorldState;
  orders: Orders;
  text: (key: TextKey) => string;
  contentText: (key: string) => string;
  toast: (message: string, forMs?: number) => void;
  now?: () => number;
}

/** The request to trade, and the window where both see what goes and what comes. */
export class TradeWindow {
  private readonly options: TradeWindowOptions;
  private readonly panel = byId('trade');
  private readonly confirm = byId('trade-confirm') as HTMLButtonElement;
  private drawn = -1;
  private last: PrivateState['trade'];
  /** What is on the screen, which is what a click is about. */
  private shown: OpenTrade | null = null;
  private holdUntil = 0;

  constructor(options: TradeWindowOptions) {
    this.options = options;
    const { text, orders, state } = options;
    byId('trade-mine-title').textContent = text('trade.mine');
    byId('trade-cancel').textContent = text('trade.cancel');
    byId('trade-cancel').onclick = () => orders.go({ action: 'cancel_trade' });
    byId('trade-back').textContent = text('trade.back');
    byId('trade-back').onclick = () => orders.queue({ action: 'reopen_trade' });
    byId('asked-yes').textContent = text('trade.accept');
    byId('asked-no').textContent = text('trade.decline');
    byId('asked-yes').onclick = () => {
      if (state.asked) orders.go({ action: 'trade', target: state.asked.id });
    };
    byId('asked-no').onclick = () => orders.go({ action: 'cancel_trade' });
    this.confirm.onclick = () => {
      if (this.shown) orders.queue({ action: 'confirm', revision: this.shown.revision });
      // One click, one confirmation.
      this.holdUntil = this.now() + HOLD_MS;
    };
  }

  /** To be called every frame. */
  refresh(): void {
    const { state } = this.options;
    if (state.revision !== this.drawn) {
      this.drawn = state.revision;
      this.draw();
    }
    const trade = openTrade(state);
    this.confirm.disabled = !trade || trade.confirmed.mine || this.now() < this.holdUntil;
  }

  private now(): number {
    return this.options.now?.() ?? performance.now();
  }

  private draw(): void {
    const { state, text } = this.options;
    const { trade, asked } = state;
    byId('asked').hidden = !asked;
    if (asked) byId('asked-text').textContent = `${asked.name} ${text('trade.asks')}`;
    this.announceEnd();
    const open = openTrade(state);
    this.panel.hidden = !open;
    this.shown = open;
    if (open) {
      const before = this.last?.state === 'open' ? this.last : null;
      if (!before || needsAnotherLook(before, open)) this.holdUntil = this.now() + HOLD_MS;
      this.drawOpen(open);
    }
    this.last = trade;
  }

  private announceEnd(): void {
    const { state, text, toast } = this.options;
    const { trade } = state;
    if (!trade || trade.state === 'open' || trade.state === this.last?.state) return;
    // Known from before this page was opened: old news.
    if (this.last === undefined) return;
    if (trade.state !== 'saving') toast(text(`trade.${trade.state}`));
  }

  private drawOpen(trade: OpenTrade): void {
    const { orders, text } = this.options;
    const review = trade.stage === 'review';
    byId('trade-title').textContent = `${text('trade.with')} ${trade.with}`;
    byId('trade-theirs-title').textContent = `${trade.with} ${text('trade.gives')}`;
    byId('trade-theirs-box').className = trade.changed ? 'changed' : '';
    byId('trade-back').hidden = !review;
    this.drawSide(
      'mine',
      trade.mine,
      review ? null : (item) => orders.queue({ action: 'offer', item, quantity: 0 }),
    );
    this.drawSide('theirs', trade.theirs, null);
    this.confirm.textContent = text(review ? 'trade.confirm_last' : 'trade.confirm');
    byId('trade-hint').textContent = text(hintFor(trade));
  }

  private drawSide(
    side: 'mine' | 'theirs',
    offered: OpenTrade['mine'],
    takeBack: ((item: string) => void) | null,
  ): void {
    const { contentText, text } = this.options;
    byId(`trade-${side}`).replaceChildren(
      ...offered.map(({ item, quantity }) => {
        const name = `${contentText(`item.${item}`)} (${quantity})`;
        const row = document.createElement(takeBack ? 'button' : 'div');
        const icon = document.createElement('img');
        icon.src = iconOf(item);
        icon.alt = '';
        const label = document.createElement('span');
        label.textContent = name;
        row.append(icon, label);
        if (row instanceof HTMLButtonElement) {
          row.type = 'button';
          row.title = text('trade.take_back');
          row.onclick = () => takeBack?.(item);
        }
        return row;
      }),
    );
    byId(`trade-${side}-value`).textContent = `${text('trade.value')} ${referenceValue(offered)}`;
  }
}

/** Whether what the person gets, or what confirming means, is not what it was. */
export function needsAnotherLook(before: OpenTrade, now: OpenTrade): boolean {
  return (
    before.stage !== now.stage ||
    (before.revision !== now.revision && JSON.stringify(before.theirs) !== JSON.stringify(now.theirs))
  );
}

export function hintFor({ stage, noRoom, changed, confirmed }: OpenTrade): TextKey {
  if (noRoom) return noRoom === 'mine' ? 'trade.no_room_mine' : 'trade.no_room_theirs';
  if (confirmed.mine) return 'trade.waiting';
  if (changed) return 'trade.changed';
  if (confirmed.theirs) return 'trade.ready';
  return stage === 'review' ? 'trade.review' : 'trade.hint';
}

export function referenceValue(offered: OpenTrade['mine']): number {
  return offered.reduce((sum, { item, quantity }) => sum + (items[item]?.value ?? 0) * quantity, 0);
}

export function openTrade({ trade }: Pick<WorldState, 'trade'>): OpenTrade | null {
  return trade?.state === 'open' ? trade : null;
}

function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found;
}
