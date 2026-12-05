/**
 * src/data/v23ResetDropCatalog.js
 * Ver 2.3 Track 4 (Task 14): Centralized 10-Mode Cross-Mode Reset Card Drop Matrix & Shared Cap-Safe Grant Helpers.
 *
 * Rules:
 * - Strictly non-overlapping single-draw categorical roll: each event rolls AT MOST 1 card
 *   across cumulative intervals [0, p1), [p1, p1+p2), [p1+p2, p1+p2+p3).
 * - Strict 0% self-drop on tournament, dungeon, and team_tower modes.
 * - Real max_stack: 10 enforced across all drop paths (clamped cleanly without overflowing or crashing).
 */

import { ALL_CONSUMABLE_BY_ID, resolveItemMaxStack } from './catalog.js';
import { em } from '../config/emojiHelper.js';
import { adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from '../services/inventoryService.js';

export const RESET_CARD_MAX_STACK = 10;

export const RESET_CARD_IDS = Object.freeze([
  'team_tower_reset_card',
  'dungeon_reset_card',
  'tournament_reset_card',
]);

export const RESET_CARD_SET = new Set(RESET_CARD_IDS);

export const RESET_CARD_NAMES = Object.freeze({
  team_tower_reset_card: 'Thẻ Tẩy Tủy Tam Thú',
  dungeon_reset_card: 'Thẻ Khai Mở Bí Cảnh',
  tournament_reset_card: 'Thẻ Chiêu Chiến Vạn Giới',
});

/**
 * Exact Spirit Vein S+ and above tier codes from src/data/v14ExpansionCatalog.js
 */
export const SPIRIT_VEIN_SP_PLUS_TIERS = new Set(['S+', 'SS', 'SS+', 'SSS', 'SSS+']);

/**
 * 10-Mode Cross-Mode Drop Matrix (single categorical draw per event).
 */
export const CROSS_MODE_RESET_DROP_MATRIX = Object.freeze({
  explorer_6h: Object.freeze({
    team_tower_reset_card: 0.020,
    dungeon_reset_card: 0.015,
    tournament_reset_card: 0.006,
  }),
  explorer_12h: Object.freeze({
    team_tower_reset_card: 0.045,
    dungeon_reset_card: 0.035,
    tournament_reset_card: 0.015,
  }),
  cauca_seaboss: Object.freeze({
    team_tower_reset_card: 0.025,
    dungeon_reset_card: 0.030,
    tournament_reset_card: 0.012,
  }),
  tournament_20_29: Object.freeze({
    team_tower_reset_card: 0.040,
    dungeon_reset_card: 0.030,
    tournament_reset_card: 0,
  }),
  tournament_30: Object.freeze({
    team_tower_reset_card: 0.080,
    dungeon_reset_card: 0.060,
    tournament_reset_card: 0,
  }),
  dungeon_f12: Object.freeze({
    team_tower_reset_card: 0.050,
    dungeon_reset_card: 0,
    tournament_reset_card: 0.025,
  }),
  solo_tower_boss: Object.freeze({
    team_tower_reset_card: 0.035,
    dungeon_reset_card: 0.025,
    tournament_reset_card: 0.010,
  }),
  team_tower_boss: Object.freeze({
    team_tower_reset_card: 0,
    dungeon_reset_card: 0.040,
    tournament_reset_card: 0.020,
  }),
  weekly_contract: Object.freeze({
    team_tower_reset_card: 0.450,
    dungeon_reset_card: 0.350,
    tournament_reset_card: 0.200,
  }),
  life_skill: Object.freeze({
    team_tower_reset_card: 0.006,
    dungeon_reset_card: 0.004,
    tournament_reset_card: 0.002,
  }),
});

/**
 * Pure single-draw categorical roll across cumulative non-overlapping buckets:
 * [0, p1) -> team_tower_reset_card
 * [p1, p1+p2) -> dungeon_reset_card
 * [p1+p2, p1+p2+p3) -> tournament_reset_card
 * [p1+p2+p3, 1) -> null
 */
export function rollCrossModeResetCard(sourceMode, rng = Math.random, opts = {}) {
  const modeKey = String(sourceMode || '').trim();
  const rates = opts?.rates || CROSS_MODE_RESET_DROP_MATRIX[modeKey];
  if (!rates || typeof rates !== 'object') return null;

  const draw = typeof rng === 'function' ? Number(rng()) : Math.random();
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) return null;

  let totalProb = 0;
  let lastNonZeroId = null;
  for (const id of RESET_CARD_IDS) {
    const p = Math.max(0, Number(rates[id] || 0));
    totalProb += p;
    if (p > 0) lastNonZeroId = id;
  }

  let cumulative = 0;
  for (const id of RESET_CARD_IDS) {
    const p = Math.max(0, Number(rates[id] || 0));
    if (p <= 0) continue;
    cumulative += p;
    if (draw < cumulative) {
      return id;
    }
  }

  if (totalProb >= 1 - 1e-12 && lastNonZeroId) {
    return lastNonZeroId;
  }
  return null;
}

/**
 * Shared atomic inventory grant helper that strictly respects resolveItemMaxStack(itemId)
 * without crashing or overflowing when inventory is full or partially full.
 */
export async function grantInventoryItemCapped(db, userId, itemId, qty = 1, opts = {}) {
  const cleanId = String(userId || '').trim();
  const cleanItemId = String(itemId || '').trim();
  const safeQty = Math.max(0, Math.floor(Number(qty) || 0));
  if (!cleanId || !cleanItemId || safeQty <= 0) {
    return { ok: false, grantedQty: 0, newQty: 0, maxStack: null, capped: false, error: 'INVALID_INPUT' };
  }

  const meta = ALL_CONSUMABLE_BY_ID[cleanItemId];
  const category = String(opts.category || meta?.category || 'consumable').trim() || 'consumable';
  const maxStack = opts.maxStack !== undefined
    ? (opts.maxStack === null ? null : Math.max(1, Math.floor(Number(opts.maxStack))))
    : resolveItemMaxStack(cleanItemId);

  if (!db) {
    return { ok: false, grantedQty: 0, newQty: 0, maxStack, capped: false, error: 'DB_UNAVAILABLE' };
  }

  let adj = await adjustInventoryQtyAtomic(cleanId, cleanItemId, category, safeQty, maxStack, { client: db });
  if (!adj?.ok && adj?.error === 'EXCEEDS_MAX_STACK' && maxStack !== null) {
    const { data: curInv, error: readErr } = await db
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanId)
      .eq('item_id', cleanItemId)
      .maybeSingle();
    if (readErr) {
      return { ok: false, grantedQty: 0, newQty: Number(adj.newQty || 0), maxStack, capped: true, error: readErr.message || 'READ_ERROR' };
    }
    const curQty = Math.max(0, Number(curInv?.quantity || adj.newQty || 0));
    const room = Math.max(0, maxStack - curQty);
    if (room <= 0) {
      return { ok: true, grantedQty: 0, newQty: curQty, maxStack, capped: true, error: null };
    }
    adj = await adjustInventoryQtyAtomic(cleanId, cleanItemId, category, room, maxStack, { client: db });
    if (adj?.ok) {
      return { ok: true, grantedQty: room, newQty: Number(adj.newQty || curQty + room), maxStack, capped: true, error: null };
    }
    return { ok: false, grantedQty: 0, newQty: curQty, maxStack, capped: true, error: adj?.error || 'GRANT_FAILED' };
  }

  if (!adj?.ok) {
    return { ok: false, grantedQty: 0, newQty: Number(adj?.newQty || 0), maxStack, capped: false, error: adj?.error || 'GRANT_FAILED' };
  }

  return {
    ok: true,
    grantedQty: safeQty,
    newQty: Number(adj.newQty || safeQty),
    maxStack,
    capped: false,
    error: null,
  };
}

/**
 * Shared 10-mode reset card drop & atomic grant helper respecting max_stack: 10.
 * Never throws on full inventory; logs & degrades cleanly on unexpected DB failure unless opts.throwOnError is true.
 */
export async function tryGrantResetCardDrop(db, userId, sourceMode, opts = {}) {
  const cleanId = String(userId || '').trim();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const rolledItemId = opts.forcedItemId
    ? String(opts.forcedItemId).trim()
    : rollCrossModeResetCard(sourceMode, rng, opts);

  if (!rolledItemId || !RESET_CARD_SET.has(rolledItemId)) {
    return {
      dropped: false,
      granted: false,
      itemId: null,
      grantedQty: 0,
      newQty: 0,
      maxStack: RESET_CARD_MAX_STACK,
      capped: false,
      name: null,
      icon: '',
      formattedLabel: '',
    };
  }

  const meta = ALL_CONSUMABLE_BY_ID[rolledItemId] || {};
  const maxStack = Number.isFinite(Number(opts.maxStack)) && Number(opts.maxStack) > 0
    ? Math.floor(Number(opts.maxStack))
    : (resolveItemMaxStack(rolledItemId) ?? RESET_CARD_MAX_STACK);
  const name = meta.name || RESET_CARD_NAMES[rolledItemId] || rolledItemId;
  const icon = meta.icon || em(rolledItemId);
  const formattedLabel = `${icon} **${name}**`;

  if (!cleanId) {
    return {
      dropped: true,
      granted: false,
      itemId: rolledItemId,
      grantedQty: 0,
      newQty: 0,
      maxStack,
      capped: false,
      name,
      icon,
      formattedLabel,
      error: 'INVALID_USER_ID',
    };
  }

  if (!db && typeof opts.grantInMemory === 'function') {
    const memRes = await opts.grantInMemory(rolledItemId, maxStack);
    const grantedQty = Math.max(0, Number(memRes?.grantedQty || 0));
    return {
      dropped: true,
      granted: grantedQty > 0,
      itemId: rolledItemId,
      grantedQty,
      newQty: Number(memRes?.newQty || 0),
      maxStack,
      capped: Boolean(memRes?.capped),
      name,
      icon,
      formattedLabel,
    };
  }

  const grantRes = await grantInventoryItemCapped(db, cleanId, rolledItemId, 1, {
    category: 'consumable',
    maxStack,
  });

  if (!grantRes.ok) {
    if (opts.throwOnError) {
      throw new Error(`[ResetDrop:${sourceMode}:${rolledItemId}] ${grantRes.error || 'GRANT_FAILED'}`);
    }
    console.error(`[ResetDrop] Grant ${rolledItemId} from ${sourceMode} failed for ${cleanId}:`, grantRes.error);
    return {
      dropped: true,
      granted: false,
      itemId: rolledItemId,
      grantedQty: 0,
      newQty: grantRes.newQty,
      maxStack,
      capped: Boolean(grantRes.capped),
      name,
      icon,
      formattedLabel,
      error: grantRes.error,
    };
  }

  if (grantRes.grantedQty > 0 && opts.skipInvalidate !== true) {
    invalidateInventoryCache(cleanId);
  }

  return {
    dropped: true,
    granted: grantRes.grantedQty > 0,
    itemId: rolledItemId,
    grantedQty: grantRes.grantedQty,
    newQty: grantRes.newQty,
    maxStack,
    capped: Boolean(grantRes.capped && grantRes.grantedQty === 0),
    name,
    icon,
    formattedLabel,
  };
}
