import { items as catalogue, type Items } from '@rpg/content';

export interface Stack {
  item: string;
  quantity: number;
}

/**
 * A row of numbered spaces: the inventory, the equipment or the bank.
 *
 * A space takes part in at most one change of hands at a time. What is on its way out stays in `slots`,
 * marked in `leaving`; what is on its way in waits in `arriving`. Until the change is settled the space
 * is locked: nothing may use, move, fill or empty it, so there is room for either outcome (D3).
 */
export interface Container {
  readonly slots: Array<Stack | null>;
  readonly leaving: boolean[];
  readonly arriving: Array<Stack | null>;
  /** Any amount of anything fits in one space, as in the bank. */
  readonly stacksAll: boolean;
}

export function createContainer(size: number, { stacksAll = false } = {}): Container {
  return {
    slots: new Array(size).fill(null),
    leaving: new Array(size).fill(false),
    arriving: new Array(size).fill(null),
    stacksAll,
  };
}

/** A copy to try things on, so that what turns out not to fit leaves no trace. */
export function copy({ slots, leaving, arriving, stacksAll }: Container): Container {
  const clone = (stack: Stack | null) => stack && { ...stack };
  return { slots: slots.map(clone), leaving: [...leaving], arriving: arriving.map(clone), stacksAll };
}

export function isLocked({ leaving, arriving }: Container, slot: number): boolean {
  return leaving[slot] === true || (arriving[slot] ?? null) !== null;
}

/** What is in a space and free to be used. */
export function available(container: Container, slot: number): Stack | null {
  return isLocked(container, slot) ? null : (container.slots[slot] ?? null);
}

export function countAvailable(container: Container, item: string): number {
  return container.slots.reduce((sum, _, slot) => {
    const stack = available(container, slot);
    return stack?.item === item ? sum + stack.quantity : sum;
  }, 0);
}

function stacks({ stacksAll }: Container, item: string, items: Items): boolean {
  return stacksAll || items[item]?.stackable === true;
}

/** Spaces that would take `quantity` of the item, with how much goes in each; shorter if it does not all fit. */
function placesFor(container: Container, { item, quantity }: Stack, items: Items): Array<[number, number]> {
  const places: Array<[number, number]> = [];
  if (stacks(container, item, items)) {
    const same = container.slots.findIndex((_, slot) => available(container, slot)?.item === item);
    const slot = same === -1 ? firstEmpty(container) : same;
    if (slot !== -1) places.push([slot, quantity]);
    return places;
  }
  for (let slot = 0; slot < container.slots.length && places.length < quantity; slot++) {
    if (isEmpty(container, slot)) places.push([slot, 1]);
  }
  return places;
}

function isEmpty(container: Container, slot: number): boolean {
  return container.slots[slot] === null && !isLocked(container, slot);
}

function firstEmpty(container: Container): number {
  return container.slots.findIndex((_, slot) => isEmpty(container, slot));
}

/** Puts in as much as fits and returns how much that was. */
export function addUpTo(container: Container, stack: Stack, items: Items = catalogue): number {
  let added = 0;
  for (const [slot, quantity] of placesFor(container, stack, items)) {
    const present = container.slots[slot];
    if (present) present.quantity += quantity;
    else container.slots[slot] = { item: stack.item, quantity };
    added += quantity;
  }
  return added;
}

/** Puts in all of it or nothing. */
export function add(container: Container, stack: Stack, items: Items = catalogue): boolean {
  if (sum(placesFor(container, stack, items)) < stack.quantity) return false;
  addUpTo(container, stack, items);
  return true;
}

export function hasRoom(container: Container, stack: Stack, items: Items = catalogue): boolean {
  return sum(placesFor(container, stack, items)) >= stack.quantity;
}

/** Keeps the room for something on its way in; all of it or nothing. */
export function expect(container: Container, stack: Stack, items: Items = catalogue): boolean {
  const places = placesFor(container, stack, items);
  if (sum(places) < stack.quantity) return false;
  for (const [slot, quantity] of places) container.arriving[slot] = { item: stack.item, quantity };
  return true;
}

/** Keeps the room for as much of it as fits, and returns how much that is. */
export function expectUpTo(container: Container, stack: Stack, items: Items = catalogue): number {
  const places = placesFor(container, stack, items);
  for (const [slot, quantity] of places) container.arriving[slot] = { item: stack.item, quantity };
  return sum(places);
}

/**
 * On its way to being like `after`, which was worked out on a copy: every space that differs is locked,
 * and one that something leaves may be the one something else arrives in.
 */
export function become(container: Container, after: Container): void {
  container.slots.forEach((present, slot) => {
    const next = after.slots[slot] ?? null;
    if (present?.item === next?.item && present?.quantity === next?.quantity) return;
    if (present) container.leaving[slot] = true;
    if (next) container.arriving[slot] = { ...next };
  });
}

/** Marks everything as on its way out except `kept` units of each space, and returns what goes. */
export function releaseAllBut(container: Container, kept: readonly number[]): Stack[] {
  return container.slots.flatMap((stack, slot) => {
    const staying = kept[slot] ?? 0;
    if (!stack || stack.quantity <= staying) return [];
    container.leaving[slot] = true;
    if (staying > 0) container.arriving[slot] = { item: stack.item, quantity: staying };
    return [{ item: stack.item, quantity: stack.quantity - staying }];
  });
}

const sum = (places: Array<[number, number]>) => places.reduce((total, [, quantity]) => total + quantity, 0);

/**
 * Takes `quantity` of an item from wherever it is free, starting with `first`. Returns how much it took,
 * which is less when there is not enough.
 */
export function take(container: Container, item: string, quantity: number, first = 0): number {
  const { length } = container.slots;
  let left = quantity;
  for (let i = 0; i < length && left > 0; i++) {
    const slot = (first + i) % length;
    const stack = available(container, slot);
    if (stack?.item !== item) continue;
    const taken = Math.min(stack.quantity, left);
    stack.quantity -= taken;
    left -= taken;
    if (stack.quantity === 0) container.slots[slot] = null;
  }
  return quantity - left;
}

/** The container as it will be if every change under way succeeds, which is what gets written down. */
export function outcome(container: Container): Array<Stack | null> {
  return container.slots.map((present, slot) => {
    const staying = container.leaving[slot] ? null : present;
    const coming = container.arriving[slot];
    if (!coming) return staying && { ...staying };
    return { item: coming.item, quantity: coming.quantity + (staying?.quantity ?? 0) };
  });
}

/** Ends the changes under way, as they were meant to or as if they had never been asked for. */
export function settle(container: Container, succeeded: boolean): void {
  if (succeeded) {
    outcome(container).forEach((stack, slot) => {
      container.slots[slot] = stack;
    });
  }
  container.leaving.fill(false);
  container.arriving.fill(null);
}
