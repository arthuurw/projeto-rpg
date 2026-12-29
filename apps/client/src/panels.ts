import {
  COIN,
  EQUIPMENT_SLOTS,
  items,
  QUEST_DONE,
  quests,
  recipes,
  type Skill,
  shops,
  worldMap,
} from '@rpg/content';
import { type Held, REPORT_REASONS, type ReportReason } from '@rpg/protocol';
import { INVENTORY_SIZE, levelAt, STYLES } from '@rpg/rules';
import type { TextKey } from './i18n.ts';
import { iconOf } from './icons.ts';
import { isKnownStep, isStepDone, journal, stepOf } from './journal.ts';
import { MarketWindow } from './market-window.ts';
import { fillMeter } from './names.ts';
import type { Order, Orders } from './orders.ts';
import { countOf, describeActivity, skillRows } from './skills-panel.ts';
import { openTrade } from './trade-window.ts';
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
  toast: (message: string, forMs?: number) => void;
  report: (id: string, reason: ReportReason) => void;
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
  /** What the amount was chosen for: it does not go along to the next window. */
  private amountFor: string | null = null;
  private drawn = -1;
  private readonly market: MarketWindow;

  constructor(options: PanelsOptions) {
    this.options = options;
    const { text, state, orders, contentText } = options;
    this.market = new MarketWindow({ state, order: (order) => orders.queue(order), text, contentText });
    this.addTabs();
    this.inventory.ariaLabel = text('inventory');
    this.equipment.ariaLabel = text('equipment');
    window.addEventListener('pointerdown', (event) => {
      if (!this.menu.contains(event.target as Node)) this.closeMenu();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!this.menu.hidden) this.closeMenu();
      else if (openTrade(this.options.state)) this.options.orders.go({ action: 'cancel_trade' });
      else if (this.options.state.window) this.options.orders.queue({ action: 'close' });
    });
  }

  /** To be called every frame; only does something when there is news. */
  refresh(): void {
    const { state } = this.options;
    this.countDown();
    if (state.revision === this.drawn) return;
    this.drawn = state.revision;
    const window = openTrade(state) ? 'trade' : state.window;
    if (window !== this.amountFor) {
      this.amount = 1;
      if (window === 'market') this.market.opened();
    }
    this.amountFor = window;
    this.drawInventory();
    this.drawEquipment();
    this.drawCounter();
    this.drawSkills();
    this.drawJournal();
    this.drawActivity();
    this.drawCondition();
    this.drawGraves();
    this.announceGains();
    // Last, because there is room for one notice, and this is the one that matters.
    this.noticeDeath();
  }

  private addTabs(): void {
    const { text } = this.options;
    const tabs = [
      { tab: byId('inventory-tab'), panel: byId('belongings'), name: text('inventory') },
      { tab: byId('skills-tab'), panel: byId('skills'), name: text('skills') },
      { tab: byId('journal-tab'), panel: byId('journal'), name: text('journal') },
    ];
    byId('skills').ariaLabel = text('skills');
    byId('journal').ariaLabel = text('journal');
    for (const { tab, name } of tabs) {
      tab.textContent = name;
      tab.onclick = () => {
        for (const other of tabs) {
          other.panel.hidden = other.tab !== tab;
          other.tab.ariaPressed = String(other.tab === tab);
        }
      };
    }
  }

  private drawCondition(): void {
    const { state, text, contentText, orders } = this.options;
    const { now, max } = state.health;
    const bar = byId('health') as HTMLMeterElement;
    bar.ariaLabel = text('health');
    bar.max = Math.max(1, max);
    fillMeter(bar, now);
    byId('health-text').textContent = `${now} / ${max}`;
    byId('styles').ariaLabel = text('styles');
    update(
      byId('styles'),
      STYLES.map((style) => {
        const button = create('button', contentText(`skill.${style}`));
        button.type = 'button';
        button.title = text('styles');
        button.ariaPressed = String(state.style === style);
        button.onclick = () => orders.queue({ action: 'style', style });
        return button;
      }),
    );
  }

  private drawGraves(): void {
    const { state, text, contentText, orders } = this.options;
    update(
      byId('graves'),
      state.graves.map(({ id, x, y, expiresAt, items: held }) => {
        const line = create('li');
        const name = contentText(`region.${worldMap.regionAt(x, y).id}`);
        const left = create('time');
        left.dataset.expires = String(expiresAt);
        const fetch = create('button', text('do.fetch'));
        fetch.type = 'button';
        fetch.onclick = () => orders.go({ action: 'open_grave', target: id });
        line.title = held
          .map(({ item, quantity }) => `${contentText(`item.${item}`)} (${quantity})`)
          .join('\n');
        line.append(create('span', `${text('grave')}: ${name}`), left, fetch);
        return line;
      }),
    );
    this.countDown();
  }

  private countDown(): void {
    const { state } = this.options;
    for (const left of byId('graves').querySelectorAll('time')) {
      const seconds = Math.max(0, ((Number(left.dataset.expires) - state.tick) * state.tickMs) / 1000);
      const shown = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
      if (left.textContent !== shown) left.textContent = shown;
    }
  }

  private noticeDeath(): void {
    const { state, text, toast } = this.options;
    const notice = byId('fallen');
    notice.hidden = !state.isDead;
    if (state.isDead) notice.textContent = text('dead');
    for (const { grave } of state.deaths.splice(0))
      toast(text(grave ? 'died.grave' : 'died.nothing'), 12_000);
    if (state.fellAway === 'nothing') toast(text('died.away_nothing'), 15_000);
    // Back too late for it.
    if (state.fellAway === 'grave') {
      toast(text(state.graves.length > 0 ? 'died.away_grave' : 'died.away_late'), 15_000);
    }
    state.fellAway = null;
  }

  private drawSkills(): void {
    const { state, text, contentText } = this.options;
    update(
      byId('skills'),
      skillRows(state, text, contentText).map(({ name, level, progress, hint }) => {
        const row = create('div');
        row.title = hint;
        const bar = create('progress');
        bar.value = progress;
        bar.ariaLabel = `${name}: ${hint}`;
        row.append(create('span', name), create('strong', String(level)), bar);
        return row;
      }),
    );
  }

  private drawJournal(): void {
    const { state, text, contentText } = this.options;
    const entries = journal(state, text, contentText);
    if (entries.length === 0) {
      update(byId('journal'), [create('p', text('journal.empty'))]);
      return;
    }
    update(
      byId('journal'),
      entries.map(({ title, instruction, needs, hint, done }) => {
        const entry = create('article');
        entry.className = done ? 'done' : '';
        const list = create('ul');
        for (const { label, met } of needs) {
          const line = create('li', `${met ? '✓' : '○'} ${label}`);
          line.className = met ? 'met' : 'missing';
          list.append(line);
        }
        entry.append(create('h3', title), create('p', instruction), list);
        if (hint) entry.append(create('p', hint));
        return entry;
      }),
    );
  }

  private drawActivity(): void {
    const { state, text, contentText } = this.options;
    const line = byId('activity');
    line.hidden = state.activity === null;
    if (state.activity) line.textContent = describeActivity(state.activity, state, text, contentText);
  }

  /** Each gain floats for a moment; a new level is said out loud. */
  private announceGains(): void {
    const { state, text, contentText, toast } = this.options;
    for (const { skill, before, after } of state.gains.splice(0)) {
      const name = contentText(`skill.${skill}`);
      const gain = create('span', `+${after - before} ${name}`);
      gain.onanimationend = () => gain.remove();
      byId('gains').append(gain);
      if (levelAt(after) > levelAt(before)) toast(`${text('skill.up')} ${name}: ${levelAt(after)}`);
    }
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
    const { text, state } = this.options;
    const trade = openTrade(state);
    if (trade) {
      const already = trade.mine.find((offered) => offered.item === item)?.quantity ?? 0;
      return this.amounts('do.offer', (quantity) => ({
        action: 'offer',
        item,
        quantity: Math.min(ALL, already + quantity),
      }));
    }
    const equip: Choice[] = items[item]?.slot
      ? [{ label: text('do.equip'), order: { action: 'equip', slot } }]
      : [];
    const eat: Choice[] = items[item]?.heals
      ? [{ label: text('do.eat'), order: { action: 'eat', slot } }]
      : [];
    const drop: Choice = { label: text('do.drop'), order: { action: 'drop', slot } };
    const counter = this.station;
    if (counter?.kind === 'bank') {
      const deposit = this.amounts('do.deposit', (quantity) => ({ action: 'deposit', slot, quantity }));
      return [...deposit, ...equip, ...eat, drop];
    }
    // Offered even for what is worth nothing: the server says so, which beats a missing choice.
    if (counter?.kind === 'shop' && item !== COIN) {
      const sell = this.amounts('do.sell', (quantity) => ({ action: 'sell', slot, quantity }));
      return [...sell, ...equip, ...eat, drop];
    }
    return [...equip, ...eat, drop];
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
    byId('amounts').hidden = counter.kind === 'giver' || counter.kind === 'market';
    if (counter.kind === 'giver') update(goods, this.conversation(counter.id));
    else if (counter.kind === 'bank') update(goods, this.stored());
    else if (counter.kind === 'shop') update(goods, this.offered(counter.id));
    else if (counter.kind === 'market') update(goods, this.market.draw());
    else update(goods, this.makeable(counter.kind));
    const hints = { bank: 'hint.bank', shop: 'hint.shop', market: 'hint.market', giver: null };
    const hint = (hints as Record<string, TextKey | null>)[counter.kind];
    byId('counter-hint').textContent = hint === null ? '' : text(hint ?? 'hint.make');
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
      return wholeRow(row);
    });
  }

  /** What whoever stands there has to say at this point, and the answer to give. */
  private conversation(giver: string): HTMLElement[] {
    const { state, orders, text, contentText } = this.options;
    return Object.entries(quests)
      .filter(([, quest]) => quest.giver === giver)
      .flatMap(([id]) => {
        const progress = state.quests.find(({ quest }) => quest === id);
        const title = create('h3', contentText(`quest.${id}`));
        if (!isKnownStep(id, state)) return [title, create('p', text('journal.unknown_step'))];
        const speech = create('p', contentText(`quest.${id}.${progress?.step ?? 'offer'}`));
        if (progress?.step === QUEST_DONE) return [title, speech];
        const answer = create('button', text(progress ? 'quest.hand_over' : 'quest.accept'));
        answer.type = 'button';
        answer.className = 'answer';
        answer.disabled = progress !== undefined && !isStepDone(id, state);
        answer.onclick = () => {
          orders.queue({ action: 'quest', quest: id });
          // Where it says what to do next; the last time, there is a reward to look at instead.
          if (progress?.step !== quests[id]?.steps.at(-1)?.id) byId('journal-tab').click();
        };
        return [title, speech, answer];
      });
  }

  private makeable(station: string): HTMLElement[] {
    const { state, contentText } = this.options;
    const wanted = new Set(
      state.quests
        .map(({ quest }) => stepOf(quest, state))
        .map((step) => step?.kind === 'deliver' && step.item),
    );
    // What somebody is waiting for, and then from the easiest.
    const made = Object.entries(recipes)
      .filter(([, recipe]) => recipe.station === station)
      .sort(
        ([, a], [, b]) => Number(wanted.has(b.product)) - Number(wanted.has(a.product)) || a.level - b.level,
      );
    return made.map(([id, { skill, level, tool, materials, product }]) => {
      const button = this.space(
        { slot: 0, item: product, quantity: 1 },
        this.amounts('do.make', (quantity) => ({ action: 'produce', recipe: id, quantity })),
      );
      const needs = create('small');
      const learned = levelAt(state.skills[skill as Skill] ?? 0) >= level;
      const parts = [
        { label: `${contentText(`skill.${skill}`)} ${level}`, met: learned },
        ...Object.entries(materials).map(([item, quantity]) => {
          const has = countOf(state.inventory, item);
          return { label: `${contentText(`item.${item}`)} ${has}/${quantity}`, met: has >= quantity };
        }),
        ...(tool ? [{ label: contentText(`item.${tool}`), met: countOf(state.inventory, tool) > 0 }] : []),
      ];
      parts.forEach(({ label, met }, index) => {
        if (index > 0) needs.append(' · ');
        const part = create('span', label);
        part.className = met ? 'met' : 'missing';
        needs.append(part);
      });
      const what = create('span', contentText(`item.${product}`));
      what.append(needs);
      const row = create('div');
      row.className = parts.every(({ met }) => met) ? '' : 'out-of-reach';
      row.append(button, what);
      return wholeRow(row);
    });
  }

  /** As many as there is money and room for; at least one, so that the server says what is missing. */
  private mostToBuy(item: string, price: number): number {
    const { inventory } = this.options.state;
    const coins = countOf(inventory, COIN);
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
    // Not `button`: another that looks the same may already be on the page, and take only its handlers.
    button.onclick = ({ currentTarget }) => {
      const [first] = choices;
      // Dropping is never what a careless click does.
      if (first && first.order.action !== 'drop') orders.queue(first.order);
      else this.openMenu(currentTarget as HTMLElement, name, choices);
    };
    button.oncontextmenu = (event) => {
      event.preventDefault();
      this.openMenu(event.currentTarget as HTMLElement, name, choices);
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

  /** What can be done about somebody, at a point of the page. */
  openPersonMenu({ id, name }: { id: string; name: string }, { x, y }: { x: number; y: number }): void {
    const { text, orders, report } = this.options;
    const entries = [
      { label: text('do.trade'), run: () => orders.go({ action: 'trade', target: id }) },
      ...REPORT_REASONS.map((reason) => ({
        label: `${text('do.report')} ${text(`report.${reason}`)}`,
        run: () => report(id, reason),
      })),
    ];
    this.showMenu(name, entries, { left: x, bottom: y });
  }

  private openMenu(at: HTMLElement, title: string, choices: Choice[]): void {
    const run = (order: Order) => () => this.options.orders.queue(order);
    const entries = choices.map(({ label, order }) => ({ label, run: run(order) }));
    this.showMenu(title, entries, at.getBoundingClientRect());
  }

  private showMenu(
    title: string,
    entries: Array<{ label: string; run: () => void }>,
    { left, bottom }: { left: number; bottom: number },
  ): void {
    this.menu.replaceChildren(
      create('p', title),
      ...entries.map(({ label, run }) => {
        const button = create('button', label);
        button.type = 'button';
        button.onclick = () => {
          this.closeMenu();
          run();
        };
        return button;
      }),
    );
    this.menu.hidden = false;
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
export function createToast(element: HTMLElement): (message: string, forMs?: number) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (message, forMs = 4000) => {
    element.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => {
      element.textContent = '';
    }, forMs);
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

/** The name and the price are as good a place to click as the picture. */
function wholeRow(row: HTMLElement): HTMLElement {
  row.className = `${row.className} pressable`.trim();
  row.onclick = ({ target }) => {
    if (!(target as Element).closest('button')) row.querySelector('button')?.click();
  };
  row.oncontextmenu = (event) => {
    if ((event.target as Element).closest('button')) return;
    event.preventDefault();
    row
      .querySelector('button')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: false, cancelable: true }));
  };
  return row;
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
