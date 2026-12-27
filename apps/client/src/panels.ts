import { COIN, EQUIPMENT_SLOTS, items, shops, worldMap } from '@rpg/content';
import type { Held } from '@rpg/protocol';
import { INVENTORY_SIZE, sellPrice } from '@rpg/rules';
import type { TextKey } from './i18n.ts';
import { iconOf } from './icons.ts';
import type { Order, Orders } from './orders.ts';
import type { WorldState } from './world-state.ts';

/** More than anyone can have; the server gives what there is. */
const ALL = 1_000_000_000;
const AMOUNTS = [1, 5, 10, ALL];

interface Choice {
  label: string;
  order: Order;
}

export interface PanelsOptions {
  state: WorldState;
  orders: Orders;
  text: (key: TextKey) => string;
  /** Text of a content key, such as `item.bread`. */
  contentText: (key: string) => string;
}

/**
 * What the player carries, wears and stores, and the window of the counter they are at. A click does the
 * obvious thing for the moment; the right button, or the menu key, offers everything else.
 */
export class Panels {
  private readonly options: PanelsOptions;
  private readonly inventory = byId('inventory');
  private readonly equipment = byId('equipment');
  private readonly counter = byId('counter');
  private readonly menu = byId('menu');
  private amount = 1;
  private drawn = -1;

  constructor(options: PanelsOptions) {
    this.options = options;
    const { text } = options;
    byId('inventory-title').textContent = text('inventory');
    this.inventory.ariaLabel = text('inventory');
    this.equipment.ariaLabel = text('equipment');
    window.addEventListener('pointerdown', (event) => {
      if (!this.menu.contains(event.target as Node)) this.closeMenu();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!this.menu.hidden) this.closeMenu();
      else if (this.options.state.window) this.options.orders.queue({ action: 'close' });
    });
  }

  /** To be called every frame; only does something when there is news. */
  refresh(): void {
    const { state } = this.options;
    if (state.revision === this.drawn) return;
    this.drawn = state.revision;
    this.drawInventory();
    this.drawEquipment();
    this.drawCounter();
  }

  private get station() {
    return worldMap.stations.find(({ id }) => id === this.options.state.window) ?? null;
  }

  private drawInventory(): void {
    const held = new Map(this.options.state.inventory.map((stack) => [stack.slot, stack]));
    const spaces = Array.from({ length: INVENTORY_SIZE }, (_, slot) => {
      const stack = held.get(slot);
      const space = this.space(stack, stack ? this.choicesFor(stack) : []);
      this.letDrag(space, slot, stack);
      return space;
    });
    update(this.inventory, spaces);
  }

  /** What can be done with something carried, the obvious first. */
  private choicesFor({ slot, item }: Held): Choice[] {
    const { text } = this.options;
    const equip: Choice[] = items[item]?.slot
      ? [{ label: text('do.equip'), order: { action: 'equip', slot } }]
      : [];
    const drop: Choice = { label: text('do.drop'), order: { action: 'drop', slot } };
    const counter = this.station;
    if (counter?.kind === 'bank') {
      const deposit = this.amounts('do.deposit', (quantity) => ({ action: 'deposit', slot, quantity }));
      return [...deposit, ...equip, drop];
    }
    if (counter?.kind === 'shop' && sellPrice(item) > 0) {
      const sell = this.amounts('do.sell', (quantity) => ({ action: 'sell', slot, quantity }));
      return [...sell, ...equip, drop];
    }
    return [...equip, drop];
  }

  /** The same action for each amount, the chosen one first. */
  private amounts(key: TextKey, order: (quantity: number) => Order): Choice[] {
    const { text } = this.options;
    const ordered = [this.amount, ...AMOUNTS.filter((amount) => amount !== this.amount)];
    return ordered.map((amount) => ({
      label: `${text(key)} ${this.amountLabel(amount)}`,
      order: order(amount),
    }));
  }

  private amountLabel(amount: number): string {
    return amount === ALL ? this.options.text('all') : String(amount);
  }

  private drawEquipment(): void {
    const { state, text } = this.options;
    const worn = new Map(state.equipment.map((stack) => [stack.slot, stack]));
    const spaces = EQUIPMENT_SLOTS.map((slot, index) => {
      const stack = worn.get(index);
      const space = this.space(
        stack,
        stack ? [{ label: text('do.unequip'), order: { action: 'unequip', slot } }] : [],
      );
      if (!stack) {
        space.title = text(`slot.${slot}`);
        space.dataset.empty = text(`slot.${slot}`);
      }
      return space;
    });
    update(this.equipment, spaces);
  }

  private drawCounter(): void {
    const { text, contentText, orders } = this.options;
    const counter = this.station;
    this.counter.hidden = counter === null;
    if (!counter) return;
    byId('counter-title').textContent = contentText(`station.${counter.id}`);
    const close = byId('counter-close');
    close.ariaLabel = text('close');
    close.onclick = () => orders.queue({ action: 'close' });

    update(
      byId('amounts'),
      AMOUNTS.map((amount) => {
        const button = create('button', this.amountLabel(amount));
        button.type = 'button';
        button.ariaPressed = String(amount === this.amount);
        button.onclick = () => {
          this.amount = amount;
          this.drawn = -1;
        };
        return button;
      }),
    );
    const goods = byId('goods');
    goods.className = counter.kind;
    update(goods, counter.kind === 'bank' ? this.stored() : this.offered(counter.id));
    byId('counter-hint').textContent = text(counter.kind === 'bank' ? 'hint.bank' : 'hint.shop');
  }

  private stored(): HTMLElement[] {
    return this.options.state.bank.map((stack) =>
      this.space(
        stack,
        this.amounts('do.withdraw', (quantity) => ({ action: 'withdraw', slot: stack.slot, quantity })),
      ),
    );
  }

  private offered(shop: string): HTMLElement[] {
    return (shops[shop]?.sells ?? []).map((item) => {
      const price = items[item]?.value ?? 0;
      const button = this.space(
        { slot: 0, item, quantity: 1 },
        this.amounts('do.buy', (quantity) => ({
          action: 'buy',
          item,
          quantity: quantity === ALL ? this.mostToBuy(item, price) : quantity,
        })),
      );
      const row = create('div');
      const tag = create('span', String(price));
      tag.className = 'price';
      row.append(button, create('span', this.options.contentText(`item.${item}`)), tag);
      return row;
    });
  }

  /** As many as there is money and room for; at least one, so that the server says what is missing. */
  private mostToBuy(item: string, price: number): number {
    const { inventory } = this.options.state;
    const coins = inventory
      .filter((held) => held.item === COIN)
      .reduce((sum, { quantity }) => sum + quantity, 0);
    const room = items[item]?.stackable ? ALL : INVENTORY_SIZE - inventory.length;
    return Math.max(1, Math.min(Math.floor(coins / price), room));
  }

  /** One space of any of the grids. */
  private space(stack: Held | undefined, choices: Choice[]): HTMLButtonElement {
    const button = create('button');
    button.type = 'button';
    button.className = 'space';
    if (!stack) return button;
    const { orders, contentText } = this.options;
    const name = contentText(`item.${stack.item}`);
    button.title = stack.quantity > 1 ? `${name} (${stack.quantity})` : name;
    button.ariaLabel = button.title;
    const icon = create('img');
    icon.src = iconOf(stack.item);
    icon.alt = '';
    icon.draggable = false;
    button.append(icon);
    if (stack.quantity > 1) button.append(create('span', shortCount(stack.quantity)));
    button.disabled = stack.locked === true;
    button.onclick = () => {
      const [first] = choices;
      // Dropping is never what a careless click does.
      if (first && first.order.action !== 'drop') orders.queue(first.order);
      else this.openMenu(button, name, choices);
    };
    button.oncontextmenu = (event) => {
      event.preventDefault();
      this.openMenu(button, name, choices);
    };
    return button;
  }

  private letDrag(space: HTMLButtonElement, slot: number, stack: Held | undefined): void {
    space.dataset.slot = String(slot);
    space.draggable = stack !== undefined && !stack.locked;
    space.ondragstart = (event) => event.dataTransfer?.setData('text/plain', String(slot));
    space.ondragover = (event) => event.preventDefault();
    space.ondrop = (event) => {
      event.preventDefault();
      const from = Number(event.dataTransfer?.getData('text/plain') || Number.NaN);
      if (Number.isInteger(from) && from !== slot)
        this.options.orders.queue({ action: 'move', from, to: slot });
    };
  }

  private openMenu(at: HTMLElement, title: string, choices: Choice[]): void {
    this.menu.replaceChildren(
      create('p', title),
      ...choices.map(({ label, order }) => {
        const button = create('button', label);
        button.type = 'button';
        button.onclick = () => {
          this.closeMenu();
          this.options.orders.queue(order);
        };
        return button;
      }),
    );
    this.menu.hidden = false;
    const { left, bottom } = at.getBoundingClientRect();
    const { width, height } = this.menu.getBoundingClientRect();
    this.menu.style.left = `${Math.max(4, Math.min(left, window.innerWidth - width - 4))}px`;
    this.menu.style.top = `${Math.max(4, Math.min(bottom, window.innerHeight - height - 4))}px`;
    this.menu.querySelector('button')?.focus();
  }

  private closeMenu(): void {
    this.menu.hidden = true;
  }
}

/** Says for a few seconds why something did not happen. */
export function createToast(element: HTMLElement): (message: string) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (message) => {
    element.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      element.textContent = '';
    }, 4000);
  };
}

/** `12345` as `12k`: what fits over an icon. The exact number is in the title. */
export function shortCount(quantity: number): string {
  if (quantity < 10_000) return String(quantity);
  if (quantity < 10_000_000) return `${Math.floor(quantity / 1000)}k`;
  return `${Math.floor(quantity / 1_000_000)}M`;
}

/**
 * Shows `children` in `parent`, keeping the elements that would look the same. Replacing one between the
 * press and the release of the mouse would lose the click, and news can come at any moment.
 */
function update(parent: HTMLElement, children: HTMLElement[]): void {
  const buttons = () => [...parent.querySelectorAll('button')];
  const focused = buttons().indexOf(document.activeElement as HTMLButtonElement);
  children.forEach((next, index) => {
    const present = parent.children[index];
    if (!present) parent.append(next);
    else if (present.outerHTML === next.outerHTML) takeHandlers(present, next);
    else present.replaceWith(next);
  });
  while (parent.children.length > children.length) parent.lastElementChild?.remove();
  // Keyboard users stay on the space they were on.
  if (focused !== -1 && !parent.contains(document.activeElement)) buttons()[focused]?.focus();
}

/** Same look, but the orders behind it may be new. */
function takeHandlers(present: Element, next: Element): void {
  const buttonsOf = (element: Element) =>
    element instanceof HTMLButtonElement ? [element] : [...element.querySelectorAll('button')];
  const from = buttonsOf(next);
  buttonsOf(present).forEach((button, index) => {
    const { onclick, oncontextmenu, ondragstart, ondragover, ondrop } = from[index] as HTMLButtonElement;
    Object.assign(button, { onclick, oncontextmenu, ondragstart, ondragover, ondrop });
  });
}

function byId(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found;
}

function create<K extends keyof HTMLElementTagNameMap>(tag: K, content = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = content;
  return element;
}
