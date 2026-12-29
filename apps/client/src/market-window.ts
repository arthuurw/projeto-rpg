import { COIN, items } from '@rpg/content';
import type { MarketOffer } from '@rpg/protocol';
import type { TextKey } from './i18n.ts';
import type { Order } from './orders.ts';
import type { WorldState } from './world-state.ts';

export interface MarketOptions {
  state: WorldState;
  order: (order: Order) => void;
  text: (key: TextKey) => string;
  contentText: (key: string) => string;
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, content = '') => {
  const made = document.createElement(tag);
  made.textContent = content;
  return made;
};

/**
 * The counter of the market: a form for a new offer, the best prices of what is chosen in it, and one's own
 * offers with what waits to be collected. The form is made once, so that what is being typed stays.
 */
export class MarketWindow {
  private readonly options: MarketOptions;
  private readonly form = element('form');
  private readonly side = element('select');
  private readonly item = element('select');
  private readonly quantity = element('input');
  private readonly price = element('input');
  private readonly prices = element('p');

  constructor(options: MarketOptions) {
    this.options = options;
    const { text } = options;
    this.form.className = 'offer-form';
    for (const side of ['sell', 'buy'] as const) {
      const option = element('option', text(`market.${side}`));
      option.value = side;
      this.side.append(option);
    }
    this.side.onchange = () => {
      this.fillItems();
      this.look();
    };
    this.item.onchange = () => this.look();
    for (const input of [this.quantity, this.price]) {
      input.type = 'number';
      input.min = '1';
      // More than this is not an order the server understands.
      input.max = '1000000000';
      input.required = true;
    }
    this.quantity.value = '1';
    const field = (name: TextKey, control: HTMLElement) => {
      const label = element('label', text(name));
      label.append(control);
      return label;
    };
    const send = element('button', text('market.offer'));
    send.type = 'submit';
    this.prices.className = 'prices';
    this.form.append(
      field('market.side', this.side),
      field('market.item', this.item),
      field('market.quantity', this.quantity),
      field('market.price', this.price),
      this.prices,
      send,
    );
    // The keys that turn the camera and talk have nothing to do with what is written here.
    this.form.onkeydown = (event) => {
      if (event.key !== 'Escape') event.stopPropagation();
    };
    this.form.onsubmit = (event) => {
      event.preventDefault();
      const [quantity, price] = [
        Math.floor(Number(this.quantity.value)),
        Math.floor(Number(this.price.value)),
      ];
      if (!this.item.value || !(quantity >= 1) || !(price >= 1)) return;
      const side = this.side.value as MarketOffer['side'];
      this.options.order({ action: 'create_offer', side, item: this.item.value, quantity, price });
      // The offer changes what there is to see; what was typed stays.
      this.options.order({ action: 'browse', item: this.item.value });
    };
  }

  /** Coming back to the counter: what was seen before may be gone. */
  opened(): void {
    this.options.state.book = undefined;
    if (this.item.value) this.options.order({ action: 'browse', item: this.item.value });
  }

  /** What goes in the counter, given what is known now. */
  draw(): HTMLElement[] {
    const { state, text } = this.options;
    const { market } = state;
    if (!market) return [];
    this.form.hidden = !market.open;
    if (market.open) {
      this.fillItems();
      this.showPrices();
    }
    const note = element('p', market.open ? '' : text('market.closed'));
    note.hidden = market.open;
    return [note, this.form, ...market.offers.map((offer) => this.row(offer))];
  }

  private fillItems(): void {
    const { state, contentText, text } = this.options;
    const held = state.inventory.map(({ item }) => item);
    const wanted = (this.side.value === 'sell' ? [...new Set(held)] : Object.keys(items)).filter(
      (item) => item !== COIN,
    );
    const present = [...this.item.options].map(({ value }) => value).filter(Boolean);
    if (present.join() === wanted.join()) return;
    const chosen = this.item.value;
    const blank = element('option', text('market.choose'));
    blank.value = '';
    this.item.replaceChildren(
      blank,
      ...wanted.map((item) => {
        const option = element('option', contentText(`item.${item}`));
        option.value = item;
        return option;
      }),
    );
    this.item.value = wanted.includes(chosen) ? chosen : '';
  }

  /** Asks for the prices of what is chosen, and suggests its reference value. */
  private look(): void {
    const item = this.item.value;
    this.showPrices();
    if (!item) return;
    this.price.value = String(items[item]?.value ?? 1);
    this.options.order({ action: 'browse', item });
  }

  private showPrices(): void {
    const { state, text } = this.options;
    const { book } = state;
    const list = (prices: ReadonlyArray<{ price: number; quantity: number }>) =>
      prices.map(({ price, quantity }) => `${price} (${quantity})`).join(', ') || text('market.none');
    this.prices.textContent =
      book && book.item === this.item.value
        ? `${text('market.selling_at')} ${list(book.sells)}. ${text('market.buying_at')} ${list(book.buys)}.`
        : '';
  }

  private row(offer: MarketOffer): HTMLElement {
    const { text, contentText } = this.options;
    const name = contentText(`item.${offer.item}`);
    const row = element('article');
    row.className = 'offer';
    row.dataset.offer = offer.id;
    const title = `${text(`market.${offer.side}`)}: ${name}, ${offer.price} ${text('market.each')}`;
    const left = offer.remaining
      ? `${text('market.left')} ${offer.remaining}/${offer.quantity}`
      : text('market.over');
    row.append(element('strong', title), element('span', left));
    const waiting = [
      offer.items > 0 ? `${offer.items} × ${name}` : '',
      offer.coins > 0 ? `${offer.coins} × ${contentText(`item.${COIN}`)}` : '',
    ].filter(Boolean);
    // Both always there: were one to vanish, the keyboard would land on the other, and undo what it did.
    const button = (label: TextKey, order: Order, can: boolean) => {
      const made = element('button', text(label));
      made.type = 'button';
      made.disabled = !can;
      made.onclick = () => this.options.order(order);
      return made;
    };
    if (waiting.length > 0) row.append(element('span', `${text('market.box')} ${waiting.join(', ')}`));
    row.append(
      button('market.collect', { action: 'collect', offer: offer.id }, waiting.length > 0),
      button('market.cancel', { action: 'cancel_offer', offer: offer.id }, offer.remaining > 0),
    );
    return row;
  }
}
