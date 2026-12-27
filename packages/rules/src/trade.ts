import { COIN, EQUIPMENT_SLOTS, type EquipmentSlot, items, type Station, shops } from '@rpg/content';
import {
  add,
  addUpTo,
  available,
  type Container,
  copy,
  countAvailable,
  isLocked,
  take,
} from './container.ts';
import type { LedgerLine, Player } from './player.ts';
import { levelOf } from './skills.ts';
import type { RejectionReason } from './world.ts';

/** The shop pays this share of the reference value. */
const SHOP_PAYS = 0.4;

/** Actions that touch only the player's own things: they take effect at once, or say why not. */
export type OwnAction =
  | { action: 'move'; from: number; to: number }
  | { action: 'equip'; slot: number }
  | { action: 'unequip'; slot: EquipmentSlot }
  | { action: 'deposit'; slot: number; quantity: number }
  | { action: 'withdraw'; slot: number; quantity: number }
  | { action: 'buy'; item: string; quantity: number }
  | { action: 'sell'; slot: number; quantity: number };

export function sellPrice(item: string): number {
  return Math.floor((items[item]?.value ?? 0) * SHOP_PAYS);
}

/** `window` is the station the player has open, if any. Returns why nothing changed, or `null`. */
export function applyOwnAction(
  player: Player,
  action: OwnAction,
  window: Station | null,
): RejectionReason | null {
  switch (action.action) {
    case 'move':
      return move(player, action.from, action.to);
    case 'equip':
      return equip(player, action.slot);
    case 'unequip':
      return unequip(player, action.slot);
    case 'deposit':
      return window?.kind === 'bank' ? deposit(player, action.slot, action.quantity) : 'not_there';
    case 'withdraw':
      return window?.kind === 'bank' ? withdraw(player, action.slot, action.quantity) : 'not_there';
    case 'buy':
      return window?.kind === 'shop' ? buy(player, window.id, action.item, action.quantity) : 'not_there';
    case 'sell':
      return window?.kind === 'shop' ? sell(player, window.id, action.slot, action.quantity) : 'not_there';
  }
}

/** Why a space has nothing to act on. */
function missing(container: Container, slot: number): RejectionReason {
  return isLocked(container, slot) ? 'in_transit' : 'empty_slot';
}

function move({ inventory, news }: Player, from: number, to: number): RejectionReason | null {
  if (from >= inventory.slots.length || to >= inventory.slots.length) return 'empty_slot';
  const stack = available(inventory, from);
  if (!stack) return missing(inventory, from);
  if (isLocked(inventory, to)) return 'in_transit';
  inventory.slots[from] = inventory.slots[to] ?? null;
  inventory.slots[to] = stack;
  news.add('inventory');
  return null;
}

function equip({ inventory, equipment, news, xp }: Player, slot: number): RejectionReason | null {
  const stack = available(inventory, slot);
  if (!stack) return missing(inventory, slot);
  const place = items[stack.item]?.slot;
  if (!place) return 'cannot_equip';
  const requires = items[stack.item]?.requires;
  if (requires && levelOf(xp, requires.skill) < requires.level) return 'level_too_low';
  const position = EQUIPMENT_SLOTS.indexOf(place);
  inventory.slots[slot] = equipment.slots[position] ?? null;
  equipment.slots[position] = stack;
  news.add('inventory').add('equipment');
  return null;
}

function unequip({ inventory, equipment, news }: Player, slot: EquipmentSlot): RejectionReason | null {
  const position = EQUIPMENT_SLOTS.indexOf(slot);
  const stack = available(equipment, position);
  if (!stack) return missing(equipment, position);
  if (!add(inventory, stack)) return 'inventory_full';
  equipment.slots[position] = null;
  news.add('inventory').add('equipment');
  return null;
}

function deposit({ inventory, bank, news }: Player, slot: number, wanted: number): RejectionReason | null {
  const item = available(inventory, slot)?.item;
  if (!item) return missing(inventory, slot);
  const quantity = Math.min(wanted, countAvailable(inventory, item));
  if (!add(bank, { item, quantity })) return 'bank_full';
  take(inventory, item, quantity, slot);
  news.add('inventory').add('bank');
  return null;
}

function withdraw({ inventory, bank, news }: Player, slot: number, wanted: number): RejectionReason | null {
  const stack = available(bank, slot);
  if (!stack) return missing(bank, slot);
  const { item } = stack;
  const quantity = addUpTo(inventory, { item, quantity: Math.min(wanted, stack.quantity) });
  if (quantity === 0) return 'inventory_full';
  take(bank, item, quantity, slot);
  news.add('inventory').add('bank');
  return null;
}

function buy(player: Player, shop: string, item: string, quantity: number): RejectionReason | null {
  const value = items[item]?.value;
  if (!value || !shops[shop]?.sells.includes(item)) return 'not_sold';
  const cost = value * quantity;
  if (countAvailable(player.inventory, COIN) < cost) return 'not_enough_coins';
  // Tried on a copy: paying first may free the very space the goods need.
  const after = copy(player.inventory);
  take(after, COIN, cost);
  if (!add(after, { item, quantity })) return 'inventory_full';
  Object.assign(player.inventory.slots, after.slots);
  player.ledger.push(
    { ...line('buy', COIN, cost), from: 'character', fromId: player.id, to: 'shop', toId: shop },
    { ...line('buy', item, quantity), from: 'shop', fromId: shop, to: 'character', toId: player.id },
  );
  player.news.add('inventory');
  return null;
}

function sell(player: Player, shop: string, slot: number, wanted: number): RejectionReason | null {
  const item = available(player.inventory, slot)?.item;
  if (!item) return missing(player.inventory, slot);
  if (item === COIN) return 'not_sold';
  const price = sellPrice(item);
  if (price === 0) return 'worthless';
  const quantity = Math.min(wanted, countAvailable(player.inventory, item));
  const after = copy(player.inventory);
  take(after, item, quantity, slot);
  if (!add(after, { item: COIN, quantity: price * quantity })) return 'inventory_full';
  Object.assign(player.inventory.slots, after.slots);
  player.ledger.push(
    { ...line('sell', item, quantity), from: 'character', fromId: player.id, to: 'shop', toId: shop },
    { ...line('sell', COIN, price * quantity), from: 'shop', fromId: shop, to: 'character', toId: player.id },
  );
  player.news.add('inventory');
  return null;
}

function line(reason: LedgerLine['reason'], item: string, quantity: number) {
  return { reason, item, quantity, origin: null };
}
