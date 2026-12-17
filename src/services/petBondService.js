/**
 * src/services/petBondService.js
 * SuMi Family Ver 1.8B — Hệ Thống Thiện Cảm & Đồng Hành Linh Thú (/pet):
 * - Điểm thiện cảm & Bậc tuyến tính theo phẩm chất (3 / 5 / 7 / 8 / 10).
 * - Tương tác hằng ngày (8 lượt/ngày × 15đ, hồi chiêu 30s) + Quà đồng hành lượt đầu ngày (Tier 4+).
 * - Tặng quà từ Túi/Kho/TT (+2/+45/+100/+25đ trần 300/ngày; Mảnh Hỗn Độn +350đ & Đá Tuyệt Ấn +1800đ không trần).
 * - Điểm chiến đấu: PvP/PvE (+2, trần 20/ngày), Tháp/Linh Mạch (+3, trần 15/ngày), Khám Phá (+10..25).
 * - Tự động mở khóa Viền Chân Thần độc quyền (frame_bond_<pet_type>) khi đạt Tiến Hóa + Bậc 10/10.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
import { PET_BY_TYPE, FUYUMI_USER_ID, getHonNguyenPortraitUrl } from '../data/catalog.js';
import { em, uiEm, petEmoji } from '../config/emojiHelper.js';
import { getVnDateKey } from './luckAndFortuneService.js';
import { sanitizeUserId, ensureUserInitialized, pickCleanDisplayValue } from './profileService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserFarmEssenceAtomic,
  adjustUserRedGoldCrystalsAtomic,
  adjustInventoryQtyAtomic,
} from '../utils/atomicLedger.js';
import {
  PET_BOND_INTERACT_DAILY_MAX,
  PET_BOND_INTERACT_POINTS,
  PET_BOND_INTERACT_COOLDOWN_MS,
  PET_BOND_GIFT_DAILY_CAP,
  PET_BOND_COMBAT_BATTLE_DAILY_CAP,
  PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP,
  PET_BOND_GIFT_CATALOG,
  PET_BOND_INTERACTIONS,
  V18_BOND_FRAME_BY_PET,
  computeBondTierState,
  computeBondBuffsForTier,
  resolveBondScaleForPet,
  getAiChatDailyLimitForPet,
  getBondFrameIdForPet,
  getPetArchetype,
} from '../data/v18PetBondCatalog.js';
import { pickPetInteractionDialogue, ARCHETYPE_STYLE_PROMPTS } from '../data/v18PetDialogueBank.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import {
  getActivePetDiscontentState,
  getSettledActivePetDiscontentState,
  formatAllowanceModeVi,
  computeDiscontentPenaltyPct,
  resolveEffectiveDiscontent,
  __isQuanliTestMode,
} from './quanliService.js';

function computeRuntimeBondBuffs(tier, petOrType = null, isEvolved = false) {
  const base = computeBondBuffsForTier(tier, petOrType, isEvolved);
  const t = Math.max(0, Math.min(10, Math.floor(Number(tier) || 0)));
  const cfg = getRuntimeConfig('farm_bond');
  const petObj = typeof petOrType === 'object' && petOrType ? petOrType : null;
  const petType = petObj ? petObj.pet_type : String(petOrType || '');
  const meta = PET_BY_TYPE[petType] || {};
  const evolved = Boolean(isEvolved || petObj?.is_evolved);
  const isFuyumi = petType === 'cuu_vi_hong_ho' || Boolean(meta.is_exclusive_fuyumi);

  let autoFarmChancePct = base.autoFarmChancePct;
  if (t >= 5) {
    const effectiveTier = t >= 10 && (evolved || isFuyumi) ? 10 : Math.min(9, t);
    const rawProb = cfg.bondAutoFarmTiers?.[effectiveTier] ?? cfg.bondAutoFarmTiers?.[String(effectiveTier)];
    if (rawProb !== undefined && rawProb !== null) {
      autoFarmChancePct = Number((Number(rawProb) * 100).toFixed(2));
    }
  }

  let companionEvoChancePct = base.companionEvoChancePct;
  if (t >= 10 && petType) {
    const scaleKey = resolveBondScaleForPet(petType, evolved).key;
    if (scaleKey === 'mythic' || scaleKey === 'supreme') {
      companionEvoChancePct = Number((Number(cfg.companionEvoT10Chance ?? 0.005) * 100).toFixed(4));
    }
  }

  return {
    ...base,
    autoFarmChancePct,
    companionEvoChancePct,
  };
}

// Offline in-memory test store (khi chạy unit test với seedUsers)
const memBondStore = {
  users: new Map(),
  pets: new Map(), // userId -> pet[]
  inventory: new Map(), // userId -> { item_id: qty }
  chatHistory: new Map(), // `${userId}:${petId}` -> [{ role, content, mode, created_at }]
};

export function __setSupabaseMockForPetBond(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

export function __getSupabaseClientForPetBond() {
  return supabase;
}

export function __resetPetBondTestStore(seedUsers = null) {
  supabase = seedUsers !== null ? null : _supabase;
  memBondStore.users.clear();
  memBondStore.pets.clear();
  memBondStore.inventory.clear();
  memBondStore.chatHistory.clear();

  if (seedUsers && typeof seedUsers === 'object') {
    for (const [uid, data] of Object.entries(seedUsers)) {
      const cleanId = String(uid);
      memBondStore.users.set(cleanId, {
        user_id: cleanId,
        username: data.username || `TuSi_${cleanId}`,
        avatar_url: data.avatar_url || null,
        linh_thach: Number(data.linh_thach ?? data.coins ?? 0),
        red_gold_crystals: Number(data.red_gold_crystals ?? data.tinh_thach ?? 0),
        farm_essence: Number(data.farm_essence ?? 0),
        owned_frames: Array.isArray(data.owned_frames) ? [...data.owned_frames] : [],
        avatar_frame: data.avatar_frame || 'default',
      });
      const pets = Array.isArray(data.pets) ? data.pets.map((p, idx) => ({
        pet_id: Number(p.pet_id ?? (idx + 1)),
        user_id: cleanId,
        pet_type: p.pet_type || 'hoa_thach_nham_nham',
        pet_name: p.pet_name || PET_BY_TYPE[p.pet_type || 'hoa_thach_nham_nham']?.pet_name || 'Linh Thú',
        pet_rarity: p.pet_rarity || PET_BY_TYPE[p.pet_type || 'hoa_thach_nham_nham']?.rarity || 'Phàm Phẩm',
        level: Number(p.level || 1),
        exp: Number(p.exp || 0),
        star: Number(p.star || 1),
        is_active: p.is_active !== false && idx === 0 ? true : Boolean(p.is_active),
        is_evolved: Boolean(p.is_evolved),
        is_hon_nguyen: Boolean(p.is_hon_nguyen),
        hon_nguyen_at: p.hon_nguyen_at || null,
        status: p.status || 'ready',
        affection_points: Number(p.affection_points || 0),
        affection_tier: Number(p.affection_tier || 0),
        daily_interact_date: p.daily_interact_date || null,
        daily_interact_count: Number(p.daily_interact_count || 0),
        daily_gift_pts_date: p.daily_gift_pts_date || null,
        daily_gift_pts_used: Number(p.daily_gift_pts_used || 0),
        daily_companion_reward_date: p.daily_companion_reward_date || null,
        daily_ai_chat_date: p.daily_ai_chat_date || null,
        daily_ai_chat_count: Number(p.daily_ai_chat_count || 0),
        bond_frame_unlocked: Boolean(p.bond_frame_unlocked),
        last_interacted_at: p.last_interacted_at || null,
        daily_combat_bond_date: p.daily_combat_bond_date || null,
        daily_battle_bond_pts: Number(p.daily_battle_bond_pts || 0),
        daily_tower_vein_bond_pts: Number(p.daily_tower_vein_bond_pts || 0),
      })) : [];
      memBondStore.pets.set(cleanId, pets);
      memBondStore.inventory.set(cleanId, { ...(data.inventory || {}) });
    }
  }
}

export function __getPetBondTestState(userId) {
  const cleanId = String(userId);
  return {
    user: memBondStore.users.get(cleanId) || null,
    pets: memBondStore.pets.get(cleanId) || [],
    inventory: { ...(memBondStore.inventory.get(cleanId) || {}) },
    chatHistory: Array.from(memBondStore.chatHistory.entries())
      .filter(([k]) => k.startsWith(`${cleanId}:`))
      .flatMap(([, arr]) => arr),
  };
}

export function __getMemBondStore() {
  return memBondStore;
}

export function isPetBondTestMode() {
  return !supabase;
}

function randomInt(min, max, rng = Math.random) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  return Math.floor(rng() * (hi - lo + 1)) + lo;
}

export function buildBondProgressBar(ratio = 0, width = 10) {
  const w = Math.max(4, Math.min(20, Math.floor(Number(width) || 10)));
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  const filled = Math.min(w, Math.max(0, Math.round(r * w)));
  return `${'▓'.repeat(filled)}${'░'.repeat(w - filled)}`;
}

function getTierEmote(tier, maxTier) {
  if (tier >= maxTier && maxTier >= 8) return em('bond_tier_max', em('su_sparkle'));
  if (tier >= Math.ceil(maxTier * 0.65)) return em('bond_tier_high', em('su_sparkle'));
  if (tier >= Math.ceil(maxTier * 0.3)) return em('bond_tier_mid', em('su_sparkle'));
  return em('bond_tier_low', em('su_pet_paw'));
}

export async function fetchUserAndActivePet(userId, displayOpts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { user: null, pet: null, pets: [], inventory: {}, ownedFrames: [] };

  const db = displayOpts.client !== undefined ? displayOpts.client : supabase;
  const includeInventory = displayOpts.includeInventory !== false;
  if (!db) {
    const user = memBondStore.users.get(cleanId) || null;
    const pets = memBondStore.pets.get(cleanId) || [];
    const activePet = pets.find((p) => p.is_active) || pets[0] || null;
    const inv = includeInventory ? (memBondStore.inventory.get(cleanId) || {}) : {};
    const ownedFrames = Array.isArray(user?.owned_frames) ? [...user.owned_frames] : [];
    return { user, pet: activePet, pets, inventory: inv, ownedFrames };
  }

  // Chạy toàn bộ truy vấn song song trong 1 round-trip thay vì nối đuôi nhau
  const [{ data: userRow }, { data: pets }, invRes, { data: frameRows }] = await Promise.all([
    db
      .from('users')
      .select('user_id, username, avatar_url, linh_thach, red_gold_crystals, farm_essence, avatar_frame')
      .eq('user_id', cleanId)
      .maybeSingle(),
    db
      .from('user_pets')
      .select('*')
      .eq('user_id', cleanId)
      .order('is_active', { ascending: false })
      .order('pet_id', { ascending: true }),
    includeInventory
      ? db
          .from('user_inventory')
          .select('item_id, quantity')
          .eq('user_id', cleanId)
          .in('item_id', ['pill_ess_1', 'pill_ess_2', 'pet_bond_card', 'chaos_essence_shard', 'evo_crystal'])
      : Promise.resolve({ data: [] }),
    db
      .from('user_frames')
      .select('frame_id')
      .eq('user_id', cleanId),
  ]);

  let user = userRow || null;
  if (!user && db === _supabase) {
    const initRes = await ensureUserInitialized(cleanId, {
      username: pickCleanDisplayValue(displayOpts.username, displayOpts.fallbackUsername),
      avatarUrl: pickCleanDisplayValue(displayOpts.avatarUrl),
    });
    user = initRes?.user || null;
    if (user && pets?.length === 0) {
      const { data: freshPets } = await db
        .from('user_pets')
        .select('*')
        .eq('user_id', cleanId)
        .order('is_active', { ascending: false })
        .order('pet_id', { ascending: true });
      const list = freshPets || [];
      const activePet = list.find((p) => p.is_active) || list[0] || null;
      const ownedFrames = (frameRows || []).map((f) => String(f.frame_id)).filter(Boolean);
      user.owned_frames = ownedFrames;
      return { user, pet: activePet, pets: list, inventory: {}, ownedFrames };
    }
  } else if (user) {
    const nextName = pickCleanDisplayValue(displayOpts.username, displayOpts.fallbackUsername);
    const nextAva = pickCleanDisplayValue(displayOpts.avatarUrl);
    const patch = {};
    if (nextName && nextName !== user.username) patch.username = nextName;
    if (nextAva && nextAva !== user.avatar_url) patch.avatar_url = nextAva;
    if (Object.keys(patch).length > 0) {
      Object.assign(user, patch);
      db.from('users').update({ ...patch, updated_at: new Date().toISOString() }).eq('user_id', cleanId).then(() => {}, () => {});
    }
  }

  const list = pets || [];
  const activePet = list.find((p) => p.is_active) || list[0] || null;
  const inventory = Object.fromEntries((invRes?.data || []).map((r) => [r.item_id, Number(r.quantity || 0)]));
  const ownedFrames = (frameRows || []).map((f) => String(f.frame_id)).filter(Boolean);
  if (user) user.owned_frames = ownedFrames;
  return { user, pet: activePet, pets: list, inventory, ownedFrames };
}

export async function persistPetPatch(pet, patch, atomicBondOpts = null) {
  if (!pet) return null;
  const db = atomicBondOpts?.client !== undefined ? atomicBondOpts.client : supabase;
  if (!db) {
    Object.assign(pet, patch);
    return pet;
  }
  const safePatch = { ...patch };
  if (atomicBondOpts && Number(atomicBondOpts.delta || 0) > 0 && typeof db.rpc === 'function') {
    const { data: rpcPts, error: rpcErr } = await db.rpc('rpc_quanli_atomic_bond_add', {
      p_pet_id: Number(pet.pet_id),
      p_delta: Math.floor(Number(atomicBondOpts.delta)),
      p_max_pts: Math.floor(Number(atomicBondOpts.maxPoints || 12000)),
    });
    if (!rpcErr) {
      const nextPts = Number(rpcPts ?? safePatch.affection_points ?? pet.affection_points ?? 0);
      delete safePatch.affection_points;
      safePatch.affection_tier = computeBondTierState(pet, nextPts).tier;
      if (Object.keys(safePatch).length > 0) {
        const { error } = await db.from('user_pets').update(safePatch).eq('pet_id', pet.pet_id);
        if (error) throw new Error(`Update user_pets affection failed: ${error.message}`);
      }
      return { ...pet, ...safePatch, affection_points: nextPts };
    }
    const errMsg = String(rpcErr.message || '').toLowerCase();
    const errCode = String(rpcErr.code || '');
    const isMissingRpc = errCode === 'PGRST202'
      || errCode === '42883'
      || errMsg.includes('could not find the function')
      || errMsg.includes('does not exist')
      || errMsg.includes('unknown rpc')
      || errMsg.includes('not implemented');
    if (!isMissingRpc) {
      throw new Error(`Atomic bond add failed: ${rpcErr.message}`);
    }
  }
  const { error } = await db
    .from('user_pets')
    .update(safePatch)
    .eq('pet_id', pet.pet_id);
  if (error) throw new Error(`Update user_pets affection failed: ${error.message}`);
  return { ...pet, ...safePatch };
}

async function persistUserPatch(userId, userObj, patch) {
  if (!userId) return;
  if (!supabase) {
    if (userObj) Object.assign(userObj, patch);
    return;
  }
  const { error } = await supabase
    .from('users')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error) throw new Error(`Update user bond field failed: ${error.message}`);
}

async function grantInventoryItem(userId, itemId, qtyDelta, itemCategory = 'material') {
  const delta = Math.trunc(Number(qtyDelta));
  if (!Number.isSafeInteger(delta) || delta === 0 || !itemId) return 0;

  if (!supabase) {
    const bag = memBondStore.inventory.get(userId) || {};
    const next = Math.max(0, Number(bag[itemId] || 0) + delta);
    bag[itemId] = next;
    memBondStore.inventory.set(userId, bag);
    return next;
  }

  const res = await adjustInventoryQtyAtomic(userId, itemId, itemCategory, delta, null, { client: supabase });
  if (!res.ok) {
    const err = new Error(`Adjust user_inventory failed: ${res.error || 'UNKNOWN'}`);
    err.code = res.error;
    throw err;
  }
  invalidateInventoryCache(userId);
  return res.newQty;
}

/**
 * Tự động mở khóa Avatar Frame Chân Thần độc quyền khi Pet Độc Nhất đã Tiến Hóa (hoặc Cửu Vĩ Hồng Hồ) đạt Bậc 10/10.
 */
export async function maybeUnlockBondFrameForPet({ userId, user, pet, client }) {
  if (!userId || !pet) return { unlockedNow: false, frameId: null, frameMeta: null };
  const db = client !== undefined ? client : supabase;
  const frameId = getBondFrameIdForPet(pet.pet_type);
  if (!frameId) return { unlockedNow: false, frameId: null, frameMeta: null };

  const bondState = computeBondTierState(pet);
  const eligible = Boolean(pet.is_evolved || pet.pet_type === 'cuu_vi_hong_ho') && bondState.tier >= 10;
  if (!eligible) return { unlockedNow: false, frameId, frameMeta: V18_BOND_FRAME_BY_PET[pet.pet_type] || null };

  const ownedFrames = Array.isArray(user?.owned_frames) ? [...user.owned_frames] : [];
  const alreadyOwned = ownedFrames.includes(frameId) && Boolean(pet.bond_frame_unlocked);
  if (alreadyOwned) {
    return { unlockedNow: false, alreadyUnlocked: true, frameId, frameMeta: V18_BOND_FRAME_BY_PET[pet.pet_type] || null };
  }

  if (!ownedFrames.includes(frameId)) ownedFrames.push(frameId);
  if (user) user.owned_frames = ownedFrames;

  const tasks = [];
  if (db) {
    tasks.push(
      db.from('user_frames').upsert(
        { user_id: userId, frame_id: frameId, purchased_at: new Date().toISOString() },
        { onConflict: 'user_id,frame_id' },
      ).then(({ error }) => {
        if (error) throw new Error(`Upsert user_frames failed: ${error.message}`);
      }),
    );
  }
  if (!pet.bond_frame_unlocked) {
    tasks.push(persistPetPatch(pet, { bond_frame_unlocked: true }, { client: db }));
  }
  await Promise.all(tasks);
  pet.bond_frame_unlocked = true;

  return {
    unlockedNow: true,
    alreadyUnlocked: true,
    frameId,
    frameMeta: V18_BOND_FRAME_BY_PET[pet.pet_type] || null,
  };
}

export const PET_INTERACT_COMPANION_LT_TIERS = Object.freeze([
  { minTier: 10, maxTier: 10, min: 1000, max: 1600 },
  { minTier: 8, maxTier: 9, min: 750, max: 1250 },
  { minTier: 6, maxTier: 7, min: 500, max: 900 },
  { minTier: 4, maxTier: 5, min: 300, max: 600 },
]);

export function getPetInteractCompanionLtRange(tier = 0) {
  const t = Math.max(0, Math.floor(Number(tier) || 0));
  if (t >= 10) return { min: 1000, max: 1600 };
  if (t >= 8) return { min: 750, max: 1250 };
  if (t >= 6) return { min: 500, max: 900 };
  if (t >= 4) return { min: 300, max: 600 };
  return { min: 0, max: 0 };
}

/**
 * Quay thưởng Quà Đồng Hành từ Linh Thú (khi Thu hoạch Nông Trại / Lần tương tác đầu ngày).
 * - First daily /pet interact (Tier 4+): Bond 4–5 (300–600 LT), 6–7 (500–900 LT), 8–9 (750–1.250 LT), 10 (1.000–1.600 LT)
 * - Secondary /farm harvest gift (25%): giữ nguyên 150–400 LT (hoặc cấu hình runtime)
 * - Tier 6+: 5-12% cơ hội nhận 1-2 Tinh Thạch Hồng Kim
 * - Tier 6+: 2-5% cơ hội nhận 1 Đá Khắc Ấn Tuyệt Đối (Bậc 6: 2% -> Bậc 8: 3.5% -> Bậc 10: 5%)
 * - Tier 8+: 1.5-4% cơ hội nhận 1 Mảnh Linh Hoa Hỗn Độn
 * - Tier 9-10 (Thần Thoại / Độc Nhất): 0.15-0.5% cơ hội nhận 1 Hồng Mông Tiến Hóa Tinh
 */
export async function rollPetCompanionReward({
  userId,
  user = null,
  pet = null,
  context = 'interact', // 'interact' | 'farm_harvest'
  rng = Math.random,
} = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !pet) return null;

  const cfg = getRuntimeConfig('farm_bond');
  const bondState = computeBondTierState(pet);
  const buffs = computeRuntimeBondBuffs(bondState.tier, pet);
  if (!buffs.companionLtUnlock) return null;

  const harvestChance = Number(cfg.harvestCompanionChance ?? 0.25);
  if (context === 'farm_harvest' && rng() >= harvestChance) {
    return null;
  }

  let ltMin;
  let ltMax;
  if (context === 'farm_harvest') {
    ltMin = Number(cfg.companionLtMin ?? 150);
    ltMax = Math.max(ltMin, Number(cfg.companionLtMax ?? 400));
  } else {
    const tierRange = getPetInteractCompanionLtRange(bondState.tier);
    ltMin = tierRange.min;
    ltMax = tierRange.max;
  }
  let ltGained = ltMax > 0 ? randomInt(ltMin, ltMax, rng) : 0;
  let ttGained = 0;
  let absStoneGained = 0;
  let chaosShardGained = 0;
  let evoCrystalGained = 0;

  if (buffs.companionTtChancePct > 0 && rng() * 100 < buffs.companionTtChancePct) {
    ttGained = randomInt(1, 2, rng);
  }
  if (buffs.companionAbsStoneChancePct > 0 && rng() * 100 < buffs.companionAbsStoneChancePct) {
    absStoneGained = 1;
  }
  if (buffs.companionChaosChancePct > 0 && rng() * 100 < buffs.companionChaosChancePct) {
    chaosShardGained = 1;
  }
  if (buffs.companionEvoChancePct > 0 && rng() * 100 < buffs.companionEvoChancePct) {
    evoCrystalGained = 1;
  }

  let userRow = user;
  if (!userRow && supabase) {
    const { data } = await supabase.from('users').select('user_id, linh_thach, red_gold_crystals, farm_essence').eq('user_id', cleanId).maybeSingle();
    userRow = data;
  } else if (!userRow && !supabase) {
    userRow = memBondStore.users.get(cleanId) || null;
  }

  if (ltGained > 0 && userRow) {
    if (supabase) {
      const ltRes = await adjustUserLinhThachAtomic(cleanId, ltGained, { client: supabase });
      if (!ltRes.ok) throw new Error(`Adjust user LT failed: ${ltRes.error || 'UNKNOWN'}`);
      if (ltRes.newBalance !== null) userRow.linh_thach = ltRes.newBalance;
    } else {
      userRow.linh_thach = Number(userRow.linh_thach || 0) + ltGained;
    }
  }
  if (ttGained > 0 && userRow) {
    if (supabase) {
      const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, ttGained, { client: supabase });
      if (!ttRes.ok) throw new Error(`Adjust user TT failed: ${ttRes.error || 'UNKNOWN'}`);
      if (ttRes.newBalance !== null) userRow.red_gold_crystals = ttRes.newBalance;
    } else {
      userRow.red_gold_crystals = Number(userRow.red_gold_crystals || 0) + ttGained;
    }
  }
  if (absStoneGained > 0) {
    await grantInventoryItem(cleanId, 'enchant_stone_absolute', absStoneGained, 'consumable');
  }
  if (chaosShardGained > 0) {
    await grantInventoryItem(cleanId, 'chaos_essence_shard', chaosShardGained, 'material');
  }
  if (evoCrystalGained > 0) {
    await grantInventoryItem(cleanId, 'evo_crystal', evoCrystalGained, 'material');
  }

  const parts = [`**+${ltGained.toLocaleString('vi-VN')}** ${em('su_linhthach')}`];
  if (ttGained > 0) parts.push(`**+${ttGained}** ${em('red_gold_crystal')}`);
  if (absStoneGained > 0) parts.push(`**+${absStoneGained}** ${em('enchant_stone_absolute', em('su_sparkle'))} **Đá Khắc Ấn Tuyệt Đối**`);
  if (chaosShardGained > 0) parts.push(`**+${chaosShardGained}** ${em('chaos_essence_shard', em('su_sparkle'))} **Mảnh Hỗn Độn**`);
  if (evoCrystalGained > 0) parts.push(`**+${evoCrystalGained}** ${em('evo_crystal', em('su_sparkle'))} **Hồng Mông Tiến Hóa Tinh**`);

  return {
    ltGained,
    ttGained,
    absStoneGained,
    chaosShardGained,
    evoCrystalGained,
    summaryText: parts.join(' • '),
  };
}

export function buildHubResponsePayload({
  user,
  pet,
  inventory = {},
  dialogueObj = null,
  bannerText = '',
  companionGift = null,
  frameUnlocked = null,
  gainedPoints = 0,
  cooldownActive = false,
  cooldownSeconds = 0,
  dailyCapReached = false,
  now = new Date(),
  aiOverrides = null,
  quanliState = null,
  suppressFooterHint = false,
}) {
  const todayVn = getVnDateKey(now);
  const bond = computeBondTierState(pet);
  const buffs = computeRuntimeBondBuffs(bond.tier, pet);
  const interactLtRange = getPetInteractCompanionLtRange(bond.tier);
  const ltMin = interactLtRange.min;
  const ltMax = interactLtRange.max;
  const meta = PET_BY_TYPE[pet.pet_type] || {};
  const petIsHonNguyen = Boolean(pet.is_hon_nguyen || pet.hon_nguyen_at);
  const petIcon = petEmoji(pet.pet_type, em('su_pet_paw'), {
    isEvolved: Boolean(pet.is_evolved),
    isHonNguyen: petIsHonNguyen,
  });
  const hnPortraitUrl = petIsHonNguyen ? getHonNguyenPortraitUrl(pet.pet_type) : null;
  const tierEm = getTierEmote(bond.tier, bond.maxTier);
  const bar = buildBondProgressBar(bond.progressRatio, 10);

  const interactUsed = pet.daily_interact_date === todayVn ? Number(pet.daily_interact_count || 0) : 0;
  const giftPtsUsed = pet.daily_gift_pts_date === todayVn ? Number(pet.daily_gift_pts_used || 0) : 0;
  const aiLimit = getAiChatDailyLimitForPet(pet);
  const aiUsed = pet.daily_ai_chat_date === todayVn ? Number(pet.daily_ai_chat_count || 0) : 0;
  const aiRemaining = aiLimit === Infinity ? 9999 : Math.max(0, aiLimit - aiUsed);

  const combatToday = pet.daily_combat_bond_date === todayVn;
  const battlePtsToday = combatToday ? Number(pet.daily_battle_bond_pts || 0) : 0;
  const towerVeinPtsToday = combatToday ? Number(pet.daily_tower_vein_bond_pts || 0) : 0;

  const lastInteractMs = pet.last_interacted_at ? new Date(pet.last_interacted_at).getTime() : 0;
  const elapsedMs = lastInteractMs > 0 ? Math.max(0, now.getTime() - lastInteractMs) : PET_BOND_INTERACT_COOLDOWN_MS;
  const interactCooldownRemainingMs = lastInteractMs > 0 && elapsedMs < PET_BOND_INTERACT_COOLDOWN_MS
    ? (PET_BOND_INTERACT_COOLDOWN_MS - elapsedMs)
    : 0;

  const frameMeta = V18_BOND_FRAME_BY_PET[pet.pet_type] || null;
  const ownedFrames = Array.isArray(user?.owned_frames) ? user.owned_frames : [];
  const hasFrame = frameMeta ? ownedFrames.includes(frameMeta.frame_id) : false;

  const archKey = getPetArchetype(pet.pet_type);
  const archLabel = ARCHETYPE_STYLE_PROMPTS[archKey]?.label || 'Linh Thú';

  const buffLines = [
    `\u00A0\u00A0↳ **Lực Chiến Pet Chính:** \`+${buffs.petPowerPct}%\``,
    `\u00A0\u00A0↳ **EXP Tăng Cấp Pet (\`/upgrade\`):** \`+${buffs.petExpPct}%\``,
    `\u00A0\u00A0↳ **Sống Sót Khám Phá (\`/explorer\`):** \`+${buffs.explorerSurvivePct}%\``,
    `\u00A0\u00A0↳ **EXP Tu Sĩ (Chat/Voice/Nghề):** \`+${buffs.userExpPct}%\``,
    `\u00A0\u00A0↳ **Linh Thạch Toàn Nguồn:** \`+${buffs.allSourceLtPct}%\``,
  ];

  const farmLine = buffs.autoFarmChancePct > 0
    ? `${em('bond_auto_farm', em('farm_harvest'))} **Tự Chăm & Thu Hoạch Farm:** \`${buffs.autoFarmChancePct}%\` *(tưới \`-30p\` chống héo & tự thu khi tắt Auto 24h)*`
    : `${em('bond_auto_farm', em('farm_harvest'))} **Tự Chăm & Thu Hoạch Farm:** *Mở khóa ở Bậc 5*`;

  const giftDropLine = buffs.companionLtUnlock
    ? `${em('bond_gift_box', em('su_gift'))} **Quà Đồng Hành:** Đang bật *(${ltMin.toLocaleString('vi-VN')}–${ltMax.toLocaleString('vi-VN')} LT${buffs.companionTtChancePct > 0 ? ` • ${buffs.companionTtChancePct}% TT` : ''}${buffs.companionAbsStoneChancePct > 0 ? ` • ${buffs.companionAbsStoneChancePct}% Đá Khắc Ấn Tuyệt Đối` : ''}${buffs.companionChaosChancePct > 0 ? ` • ${buffs.companionChaosChancePct}% Mảnh Hỗn Độn` : ''}${buffs.companionEvoChancePct > 0 ? ` • ${buffs.companionEvoChancePct}% Hồng Mông` : ''})*`
    : `${em('bond_gift_box', em('su_gift'))} **Quà Đồng Hành:** *Mở khóa từ Bậc 4*`;

  let frameLine = '';
  if (frameMeta) {
    frameLine = hasFrame
      ? `${uiEm('ui_check')} **Viền Chân Thần (${frameMeta.name}):** Đã mở khóa (\`/frames\`)`
      : `${uiEm('ui_lock')} **Viền Chân Thần (${frameMeta.name}):** Chưa mở`;
  }

  const aiLine = aiLimit === Infinity
    ? `${em('pet_act_chat', em('su_sparkle'))} **AI Tâm Tình:** **Không giới hạn**`
    : aiLimit > 0
      ? `${em('pet_act_chat', em('su_sparkle'))} **AI Tâm Tình hôm nay:** **${aiRemaining}/${aiLimit}** lượt`
      : `${em('pet_act_chat', em('su_sparkle'))} **Kho Thoại Linh Thú:** Đang kích hoạt`;

  const lines = [
    bannerText || '',
    dialogueObj?.formatted ? `> ${dialogueObj.formatted}` : '',
    companionGift ? `${em('bond_gift_box', em('su_gift'))} **Quà Đồng Hành Hôm Nay:** ${pet.pet_name} mang tặng bạn ${companionGift.summaryText}!` : '',
    frameUnlocked?.unlockedNow ? `${em('bond_tier_max', em('su_sparkle'))} **MỞ KHÓA VIỀN ĐỘC QUYỀN:** Nhận vĩnh viễn **${frameUnlocked.frameMeta?.name}** — xem ID tại \`/frames\`!` : '',
    '',
    `${petIcon} **${pet.pet_name}** *(${meta.rarity || pet.pet_rarity} • Lv.${pet.level} • ${pet.star}★ • ${archLabel})*`,
    `• ${tierEm} **Thiện Cảm:** **Bậc ${bond.tier}/${bond.maxTier} — ${bond.tierLabel}**`,
    `\u00A0\u00A0↳ **Điểm:** **${bond.points.toLocaleString('vi-VN')}/${bond.maxPoints.toLocaleString('vi-VN')}** điểm${!bond.isMaxTier ? ` *(còn ${bond.pointsToNext.toLocaleString('vi-VN')}đ lên Bậc ${bond.tier + 1})*` : ''}`,
    `• **Sinh Hoạt Hôm Nay (UTC+7):**`,
    `\u00A0\u00A0↳ Tương tác tay: **${interactUsed}/${PET_BOND_INTERACT_DAILY_MAX}** lượt`,
    `\u00A0\u00A0↳ Tặng quà thường: **${giftPtsUsed}/${PET_BOND_GIFT_DAILY_CAP}** điểm`,
    `\u00A0\u00A0↳ Chiến đấu cộng thêm: Battle **${battlePtsToday}/${PET_BOND_COMBAT_BATTLE_DAILY_CAP}** • Tháp/Mạch **${towerVeinPtsToday}/${PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP}**`,
    `• **Quyền Lợi Đang Kích Hoạt:**`,
    ...buffLines,
    `• **Ví Tiêu Vặt & Tâm Trạng (\`/quanli\`):**`,
    ...(() => {
      const qRawD = quanliState?.rawDiscontent ?? pet.discontent ?? 0;
      const uLvl = Number(user?.level || 1);
      const qFrozen = Boolean(quanliState?.isFrozen || pet.status === 'exploring' || pet.status === 'injured');
      const rD = resolveEffectiveDiscontent(qRawD, pet, uLvl);
      const pPct = computeDiscontentPenaltyPct(qRawD, pet, uLvl, qFrozen);
      const wLt = Number(quanliState?.walletLt ?? pet.wallet_lt ?? 0);
      const lLt = Number(quanliState?.lockedWalletLt ?? 0);
      const aModeKey = quanliState?.autoAllowanceMode ?? pet.auto_allowance_mode ?? 'off';
      const aModeLabel = formatAllowanceModeVi(aModeKey);
      return [
        `\u00A0\u00A0↳ Độ Khó Chịu: **${rD.effectiveDiscontent}%** *(${qFrozen ? 'Đang đóng băng' : pPct >= 100 ? 'Đình Công — chặn chiến đấu' : pPct > 0 ? `Phạt -${pPct}% Lực Chiến` : 'Tâm trạng tốt'})*`,
        `\u00A0\u00A0↳ Ví Bé (**${pet.pet_name}**): **${wLt.toLocaleString('vi-VN')} LT** • Quỹ Khóa V2.0: **${lLt.toLocaleString('vi-VN')} LT** • Tự động: **${aModeLabel}**`,
      ];
    })(),
    farmLine,
    giftDropLine,
    frameLine,
    aiLine,
    ...(suppressFooterHint
      ? []
      : ['', '*Dùng các nút bên dưới để chăm sóc, trò chuyện hoặc tặng quà — xem chi tiết cơ chế trong `/wiki`.*']),
  ].filter((x, idx, arr) => {
    if (x !== '') return true;
    return idx > 0 && arr[idx - 1] !== '';
  });

  const description = lines.join('\n').trim();
  const displayName = user?.username || pickCleanDisplayValue(pet.pet_name) || 'Tu Sĩ';

  const qState = quanliState;
  const resPayload = {
    success: true,
    status: 200,
    has_pet: true,
    user_id: user?.user_id || '',
    username: displayName,
    pet: {
      pet_id: pet.pet_id,
      pet_type: pet.pet_type,
      pet_name: pet.pet_name,
      pet_rarity: meta.rarity || pet.pet_rarity,
      level: Number(pet.level || 1),
      star: Number(pet.star || 1),
      is_evolved: Boolean(pet.is_evolved),
      is_hon_nguyen: petIsHonNguyen,
      hon_nguyen_icon_url: hnPortraitUrl,
      status: pet.status || 'ready',
      archetype: archKey,
      archetype_label: archLabel,
    },
    bond,
    buffs,
    daily: {
      date_key: todayVn,
      interact_used: interactUsed,
      interact_max: PET_BOND_INTERACT_DAILY_MAX,
      interact_remaining: Math.max(0, PET_BOND_INTERACT_DAILY_MAX - interactUsed),
      gift_points_used: giftPtsUsed,
      gift_points_max: PET_BOND_GIFT_DAILY_CAP,
      gift_points_remaining: Math.max(0, PET_BOND_GIFT_DAILY_CAP - giftPtsUsed),
      battle_points_used: battlePtsToday,
      battle_points_max: PET_BOND_COMBAT_BATTLE_DAILY_CAP,
      tower_vein_points_used: towerVeinPtsToday,
      tower_vein_points_max: PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP,
      companion_reward_claimed_today: pet.daily_companion_reward_date === todayVn,
    },
    ai_chat: aiOverrides || {
      limit: aiLimit === Infinity ? 9999 : aiLimit,
      unlimited: aiLimit === Infinity,
      used: aiUsed,
      remaining: aiRemaining,
      eligible: aiLimit === Infinity || aiRemaining > 0,
    },
    bond_frame: frameMeta ? { ...frameMeta, unlocked: hasFrame } : null,
    gift_balances: {
      farm_essence: Number(user?.farm_essence || 0),
      pill_ess_1: Number(inventory?.pill_ess_1 || 0),
      pill_ess_2: Number(inventory?.pill_ess_2 || 0),
      pet_bond_card: Number(inventory?.pet_bond_card || 0),
      red_gold_crystals: Number(user?.red_gold_crystals || 0),
      chaos_essence_shard: Number(inventory?.chaos_essence_shard || 0),
      evo_crystal: Number(inventory?.evo_crystal || 0),
    },
    dialogue: dialogueObj,
    companion_gift: companionGift,
    frame_unlocked: frameUnlocked,
    gained_points: gainedPoints,
    cooldown_active: cooldownActive,
    cooldown_seconds: cooldownSeconds,
    daily_cap_reached: dailyCapReached,
    interact_cooldown_remaining_ms: interactCooldownRemainingMs,
    interactions: PET_BOND_INTERACTIONS,
    title: `${tierEm} LINH THÚ TÂM GIAO — ${(pet.pet_name || 'Linh Thú').toUpperCase()}`,
    description,
    message: description,
    ...(hnPortraitUrl ? { thumbnail_url: hnPortraitUrl, author_icon_url: hnPortraitUrl } : {}),
    color: bond.tier >= bond.maxTier ? '#f59e0b' : (bond.tier >= 5 ? '#ec4899' : '#38bdf8'),
    quanli: {
      discontent: resolveEffectiveDiscontent(qState?.rawDiscontent ?? pet.discontent ?? 0, pet, user?.level || 1).effectiveDiscontent,
      penalty_pct: computeDiscontentPenaltyPct(qState?.rawDiscontent ?? pet.discontent ?? 0, pet, user?.level || 1, Boolean(qState?.isFrozen)),
      wallet_lt: Number(qState?.walletLt ?? pet.wallet_lt ?? 0),
      locked_wallet_lt: Number(qState?.lockedWalletLt ?? 0),
      auto_allowance_mode: qState?.autoAllowanceMode ?? pet.auto_allowance_mode ?? 'off',
      auto_allowance_label: formatAllowanceModeVi(qState?.autoAllowanceMode ?? pet.auto_allowance_mode ?? 'off'),
    },
  };
  return resPayload;
}

export async function getPetBondHub(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const now = opts.now instanceof Date ? opts.now : new Date();
  const { user, pet, inventory } = await fetchUserAndActivePet(cleanId, { ...opts, includeInventory: true });
  if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };

  if (!pet) {
    const msg = `${em('su_pet_paw')} Bạn chưa sở hữu **Linh Thú** nào để bồi dưỡng thiện cảm! Hãy gõ \`/roll loai:pet\` để triệu hồi người bạn đồng hành đầu tiên.`;
    return {
      success: true,
      status: 200,
      has_pet: false,
      title: `${em('su_pet_paw')} LINH THÚ TÂM GIAO (/pet)`,
      description: msg,
      message: msg,
    };
  }

  const frameUnlocked = await maybeUnlockBondFrameForPet({ userId: cleanId, user, pet });
  const greeting = pickPetInteractionDialogue({
    petType: pet.pet_type,
    petName: pet.pet_name,
    action: 'chat',
    tier: computeBondTierState(pet).tier,
    maxTier: computeBondTierState(pet).maxTier,
  });

  const quanliState = (!supabase && !__isQuanliTestMode())
    ? null
    : await getSettledActivePetDiscontentState(cleanId, { now, skipLock: false }).catch(() => null);
  if (quanliState?.hasPet && quanliState.pet && Number(quanliState.pet.pet_id) === Number(pet.pet_id)) {
    pet.wallet_lt = quanliState.walletLt;
    pet.discontent = quanliState.rawDiscontent ?? pet.discontent;
    pet.auto_allowance_mode = quanliState.autoAllowanceMode ?? pet.auto_allowance_mode;
  }
  return buildHubResponsePayload({
    user,
    pet,
    inventory,
    dialogueObj: greeting,
    frameUnlocked: frameUnlocked.unlockedNow ? frameUnlocked : null,
    quanliState,
    now,
  });
}

export async function interactWithPet(userId, actionKey = 'pat', opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const normalizedAct = ['pat', 'hug', 'snack', 'brush', 'play', 'sleep', 'chat'].includes(String(actionKey || '').toLowerCase())
    ? String(actionKey).toLowerCase()
    : 'pat';

  return withGlobalUserLock(cleanId, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const todayVn = getVnDateKey(now);
    const { user, pet, pets, inventory } = await fetchUserAndActivePet(cleanId, { ...opts, includeInventory: true });

    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    if (!pet) {
      return {
        success: false,
        status: 200,
        has_pet: false,
        error: 'NO_ACTIVE_PET',
        message: `${em('su_pet_paw')} Bạn chưa có Linh Thú nào! Hãy dùng \`/roll loai:pet\` trước nhé.`,
      };
    }

    if (pet.status === 'injured') {
      return {
        success: false,
        status: 200,
        error: 'PET_INJURED',
        message: `${uiEm('ui_heal_band')} **${pet.pet_name}** đang bị **Trọng Thương**! Hãy hồi sinh bằng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` trước khi tương tác nhé.`,
      };
    }

    const beforeBond = computeBondTierState(pet);
    const usedToday = pet.daily_interact_date === todayVn ? Number(pet.daily_interact_count || 0) : 0;
    const lastMs = pet.last_interacted_at ? new Date(pet.last_interacted_at).getTime() : 0;
    const elapsedMs = lastMs > 0 ? Math.max(0, now.getTime() - lastMs) : PET_BOND_INTERACT_COOLDOWN_MS;
    const onCooldown = lastMs > 0 && elapsedMs < PET_BOND_INTERACT_COOLDOWN_MS;
    const cdSec = onCooldown ? Math.ceil((PET_BOND_INTERACT_COOLDOWN_MS - elapsedMs) / 1000) : 0;

    let gainedPoints = 0;
    let bannerText = '';
    let companionGift = null;
    let frameUnlocked = null;
    const dailyCapReached = usedToday >= PET_BOND_INTERACT_DAILY_MAX;
    const actionDef = PET_BOND_INTERACTIONS.find((x) => x.key === normalizedAct) || PET_BOND_INTERACTIONS[0];
    const actIcon = em(actionDef.emojiKey, em('su_pet_paw'));

    if (onCooldown) {
      bannerText = `${actIcon} **${actionDef.label}** • ${uiEm('ui_clock_timer')} Hồi chiêu cộng điểm còn **${cdSec} giây**.`;
    } else if (dailyCapReached) {
      // Kể cả khi người chơi đã Trò Chuyện đủ 8 lượt trước đó, vẫn mở khóa Quà Đồng Hành ngày 1 lần nếu chưa nhận
      const anyPetClaimedCompanionToday = (pets || []).some((p) => p?.daily_companion_reward_date === todayVn);
      if (!anyPetClaimedCompanionToday && pet.daily_companion_reward_date !== todayVn && beforeBond.tier >= 4) {
        const savedFlag = await persistPetPatch(pet, { daily_companion_reward_date: todayVn });
        Object.assign(pet, savedFlag || { daily_companion_reward_date: todayVn });
        companionGift = await rollPetCompanionReward({
          userId: cleanId,
          user,
          pet,
          context: 'interact',
          rng,
        });
      }
      bannerText = `${actIcon} **${actionDef.label}** • Đã nhận đủ **${PET_BOND_INTERACT_DAILY_MAX}/${PET_BOND_INTERACT_DAILY_MAX}** lượt hôm nay.`;
    } else {
      const nextPoints = Math.min(beforeBond.maxPoints, beforeBond.points + PET_BOND_INTERACT_POINTS);
      gainedPoints = nextPoints - beforeBond.points;
      const nextState = computeBondTierState(pet, nextPoints);
      const nextUsed = usedToday + 1;

      const patch = {
        affection_points: nextPoints,
        affection_tier: nextState.tier,
        daily_interact_date: todayVn,
        daily_interact_count: nextUsed,
        last_interacted_at: now.toISOString(),
      };

      // Quà đồng hành lượt đầu ngày (Tier 4+): tối đa 1 lần/ngày toàn tài khoản (chống đổi pet farm lặp),
      // kiểm tra độc lập theo `daily_companion_reward_date !== todayVn` để Trò Chuyện trước KHÔNG làm mất quà.
      const anyPetClaimedCompanionToday = (pets || []).some((p) => p?.daily_companion_reward_date === todayVn);
      if (!anyPetClaimedCompanionToday && pet.daily_companion_reward_date !== todayVn && nextState.tier >= 4) {
        patch.daily_companion_reward_date = todayVn;
      }

      const savedInteract = await persistPetPatch(pet, patch, { delta: gainedPoints, maxPoints: beforeBond.maxPoints });
      Object.assign(pet, savedInteract || patch);

      const postTasks = [];
      if (patch.daily_companion_reward_date === todayVn) {
        postTasks.push(
          rollPetCompanionReward({
            userId: cleanId,
            user,
            pet,
            context: 'interact',
            rng,
          }).then((g) => { companionGift = g; }),
        );
      }
      if ((pet.is_evolved || pet.pet_type === 'cuu_vi_hong_ho') && nextState.tier >= 10 && !pet.bond_frame_unlocked) {
        postTasks.push(
          maybeUnlockBondFrameForPet({ userId: cleanId, user, pet }).then((f) => { frameUnlocked = f; }),
        );
      }
      if (postTasks.length > 0) await Promise.all(postTasks);

      const tierUpTxt = nextState.tier > beforeBond.tier
        ? ` — ${em('bond_tier_high', em('su_sparkle'))} **LÊN BẬC ${nextState.tier}: ${nextState.tierLabel}!**`
        : '';
      bannerText = gainedPoints > 0
        ? `${actIcon} **${actionDef.label}** thành công: **+${gainedPoints} Thiện Cảm** (${nextUsed}/${PET_BOND_INTERACT_DAILY_MAX})${tierUpTxt}`
        : `${actIcon} **${actionDef.label}** thành công (${nextUsed}/${PET_BOND_INTERACT_DAILY_MAX}) — Thiện cảm đã đạt đỉnh **${nextState.maxPoints}**!`;
    }

    const afterBond = computeBondTierState(pet);
    const dialogueObj = pickPetInteractionDialogue({
      petType: pet.pet_type,
      petName: pet.pet_name,
      action: normalizedAct,
      tier: afterBond.tier,
      maxTier: afterBond.maxTier,
      userMessage: opts.userMessage || '',
      seed: opts.seed !== undefined ? opts.seed : `${cleanId}:${now.getTime()}`,
    });

    const quanliState = (!supabase && !__isQuanliTestMode())
      ? null
      : await getSettledActivePetDiscontentState(cleanId, { now, skipLock: true }).catch(() => null);
    if (quanliState?.hasPet && quanliState.pet && Number(quanliState.pet.pet_id) === Number(pet.pet_id)) {
      pet.wallet_lt = quanliState.walletLt;
      pet.discontent = quanliState.rawDiscontent ?? pet.discontent;
      pet.auto_allowance_mode = quanliState.autoAllowanceMode ?? pet.auto_allowance_mode;
    }
    return buildHubResponsePayload({
      user,
      pet,
      inventory,
      dialogueObj,
      bannerText,
      companionGift,
      frameUnlocked: frameUnlocked?.unlockedNow ? frameUnlocked : null,
      gainedPoints,
      cooldownActive: onCooldown,
      cooldownSeconds: cdSec,
      dailyCapReached,
      quanliState,
      now,
    });
  });
}

export async function giftToPet(userId, rawGiftItemId, rawQuantity = 1, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };

  const gift = PET_BOND_GIFT_CATALOG[String(rawGiftItemId || '').trim()];
  if (!gift) {
    return {
      success: false,
      status: 200,
      error: 'INVALID_GIFT_ITEM',
      message: `${uiEm('ui_cross')} Quà tặng \`${rawGiftItemId}\` không hợp lệ! Chỉ nhận: Linh Quả, 2 Đan Tinh Hoa, Thẻ Thiện Cảm Linh Thú (\`pet_bond_card\`), Tinh Thạch Hồng Kim, Mảnh Hỗn Độn, Hồng Mông Tiến Hóa Tinh.`,
    };
  }

  const reqQty = parsePositiveSafeInt(rawQuantity);
  if (reqQty === null) {
    return { success: false, status: 400, error: 'INVALID_QUANTITY', message: 'Số lượng quà tặng phải là số nguyên dương hợp lệ.' };
  }

  return withGlobalUserLock(cleanId, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const todayVn = getVnDateKey(now);
    const { user, pet, inventory } = await fetchUserAndActivePet(cleanId, opts);
    if (!user) return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ.' };
    if (!pet) return { success: false, status: 200, error: 'NO_ACTIVE_PET', message: 'Bạn chưa có Linh Thú nào!' };
    if (pet.status === 'injured') {
      return {
        success: false,
        status: 200,
        error: 'PET_INJURED',
        message: `${uiEm('ui_heal_band')} **${pet.pet_name}** đang bị **Trọng Thương**! Hãy hồi sinh bằng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` trước khi tặng quà nhé.`,
      };
    }

    const beforeBond = computeBondTierState(pet);
    if (beforeBond.isMaxTier) {
      return {
        success: false,
        status: 200,
        error: 'MAX_BOND_REACHED',
        message: `${em('bond_tier_max', em('su_sparkle'))} **${pet.pet_name}** đã đạt đỉnh **Bậc ${beforeBond.maxTier}/${beforeBond.maxTier} (${beforeBond.maxPoints.toLocaleString('vi-VN')} điểm)**! Không cần tiêu tốn thêm quà nữa đâu.`,
      };
    }

    const ownedQty = gift.storage === 'user_farm_essence'
      ? Number(user.farm_essence || 0)
      : gift.storage === 'user_tt'
        ? Number(user.red_gold_crystals || 0)
        : Number(inventory[gift.item_id] || 0);

    if (ownedQty <= 0 || ownedQty < reqQty) {
      return {
        success: false,
        status: 200,
        error: 'INSUFFICIENT_ITEM',
        message: `${uiEm('ui_cross')} Bạn hiện có **${ownedQty.toLocaleString('vi-VN')}× ${gift.name}**, không đủ **${reqQty}×** để tặng!`,
      };
    }

    const usedGiftToday = pet.daily_gift_pts_date === todayVn ? Number(pet.daily_gift_pts_used || 0) : 0;
    const remainingToMax = Math.max(0, beforeBond.maxPoints - beforeBond.points);

    let effectiveCap = remainingToMax;
    if (gift.capped) {
      const capLeft = Math.max(0, PET_BOND_GIFT_DAILY_CAP - usedGiftToday);
      if (capLeft <= 0) {
        return {
          success: false,
          status: 200,
          error: 'GIFT_DAILY_CAP_REACHED',
          message: `${uiEm('ui_warn')} Đã đạt trần quà thường hôm nay (**${PET_BOND_GIFT_DAILY_CAP}/${PET_BOND_GIFT_DAILY_CAP} điểm**)! Hãy quay lại sau 00:00 UTC+7 hoặc tặng **Thẻ Thiện Cảm Linh Thú** (\`pet_bond_card\`), **Mảnh Linh Hoa Hỗn Độn** / **Hồng Mông Tiến Hóa Tinh** *(không giới hạn ngày)*.`,
        };
      }
      effectiveCap = Math.min(remainingToMax, capLeft);
    }

    // Tự động kẹp số lượng tiêu thụ vừa đủ tới trần (không nuốt thừa đồ)
    const maxUsefulQty = Math.max(1, Math.min(reqQty, Math.ceil(effectiveCap / gift.points)));
    const actualQty = Math.min(reqQty, maxUsefulQty, ownedQty);
    const rawGain = actualQty * gift.points;
    const gainedPoints = Math.min(effectiveCap, rawGain);

    const nextPoints = Math.min(beforeBond.maxPoints, beforeBond.points + gainedPoints);
    const nextState = computeBondTierState(pet, nextPoints);
    const nextGiftUsed = gift.capped ? (usedGiftToday + gainedPoints) : usedGiftToday;

    const patch = {
      affection_points: nextPoints,
      affection_tier: nextState.tier,
      daily_gift_pts_date: todayVn,
      daily_gift_pts_used: nextGiftUsed,
    };

    const giftInvCat = (gift.item_id.startsWith('pill_') || gift.item_id === 'pet_bond_card') ? 'consumable' : 'material';
    let ttDeducted = false;
    let essenceDeducted = false;
    // Trừ vật phẩm/tiền tệ tương ứng; nếu ghi Thiện Cảm thất bại sẽ hoàn lại ngay lập tức
    if (gift.storage === 'user_farm_essence') {
      if (supabase) {
        const essRes = await adjustUserFarmEssenceAtomic(cleanId, -actualQty, { client: supabase });
        if (!essRes.ok) {
          if (essRes.error === 'INSUFFICIENT_FARM_ESSENCE') {
            return {
              success: false,
              status: 200,
              error: 'INSUFFICIENT_ITEM',
              message: `${uiEm('ui_cross')} Bạn hiện có **${Number(essRes.newBalance ?? 0).toLocaleString('vi-VN')}× ${gift.name}**, không đủ **${actualQty}×** để tặng!`,
            };
          }
          throw new Error(`Adjust user farm_essence failed: ${essRes.error || 'UNKNOWN'}`);
        }
        essenceDeducted = true;
        if (essRes.newBalance !== null) user.farm_essence = essRes.newBalance;
      } else {
        user.farm_essence = Math.max(0, ownedQty - actualQty);
        essenceDeducted = true;
      }
    } else if (gift.storage === 'user_tt') {
      if (supabase) {
        const ttRes = await adjustUserRedGoldCrystalsAtomic(cleanId, -actualQty, { client: supabase });
        if (!ttRes.ok) {
          if (ttRes.error === 'INSUFFICIENT_CRYSTALS') {
            return {
              success: false,
              status: 200,
              error: 'INSUFFICIENT_ITEM',
              message: `${uiEm('ui_cross')} Bạn hiện có **${Number(ttRes.newBalance ?? 0).toLocaleString('vi-VN')}× ${gift.name}**, không đủ **${actualQty}×** để tặng!`,
            };
          }
          throw new Error(`Adjust user TT failed: ${ttRes.error || 'UNKNOWN'}`);
        }
        ttDeducted = true;
        if (ttRes.newBalance !== null) user.red_gold_crystals = ttRes.newBalance;
      } else {
        user.red_gold_crystals = Math.max(0, ownedQty - actualQty);
        ttDeducted = true;
      }
    } else {
      await grantInventoryItem(cleanId, gift.item_id, -actualQty, giftInvCat);
      inventory[gift.item_id] = Math.max(0, ownedQty - actualQty);
    }

    let savedGift = null;
    try {
      savedGift = await persistPetPatch(pet, patch, { delta: gainedPoints, maxPoints: beforeBond.maxPoints });
    } catch (petUpdateErr) {
      if (gift.storage === 'user_farm_essence') {
        if (essenceDeducted) {
          if (supabase) {
            await adjustUserFarmEssenceAtomic(cleanId, actualQty, { client: supabase }).catch(() => {});
          } else {
            user.farm_essence = ownedQty;
          }
        }
      } else if (gift.storage === 'user_tt') {
        if (ttDeducted) {
          if (supabase) {
            await adjustUserRedGoldCrystalsAtomic(cleanId, actualQty, { client: supabase }).catch(() => {});
          } else {
            user.red_gold_crystals = ownedQty;
          }
        }
      } else {
        await grantInventoryItem(cleanId, gift.item_id, actualQty, giftInvCat).catch(() => {});
        inventory[gift.item_id] = ownedQty;
      }
      throw petUpdateErr;
    }
    Object.assign(pet, savedGift || patch);

    const frameUnlocked = await maybeUnlockBondFrameForPet({ userId: cleanId, user, pet });
    const dialogueObj = pickPetInteractionDialogue({
      petType: pet.pet_type,
      petName: pet.pet_name,
      action: 'gift',
      tier: nextState.tier,
      maxTier: nextState.maxTier,
      seed: opts.seed !== undefined ? opts.seed : `${cleanId}:gift:${now.getTime()}`,
    });

    const tierUpTxt = nextState.tier > beforeBond.tier
      ? ` — ${em('bond_tier_max', em('su_sparkle'))} **ĐỘT PHÁ BẬC ${nextState.tier}: ${nextState.tierLabel}!**`
      : '';
    const giftEm = em(gift.emoji_key, em('bond_gift_box'));
    const bannerText = `${giftEm} Đã tặng **${actualQty}× ${gift.name}**: **+${gainedPoints.toLocaleString('vi-VN')} Thiện Cảm**${tierUpTxt}`;

    const quanliState = (!supabase && !__isQuanliTestMode())
      ? null
      : await getSettledActivePetDiscontentState(cleanId, { now, skipLock: true }).catch(() => null);
    if (quanliState?.hasPet && quanliState.pet && Number(quanliState.pet.pet_id) === Number(pet.pet_id)) {
      pet.wallet_lt = quanliState.walletLt;
      pet.discontent = quanliState.rawDiscontent ?? pet.discontent;
      pet.auto_allowance_mode = quanliState.autoAllowanceMode ?? pet.auto_allowance_mode;
    }
    const res = buildHubResponsePayload({
      user,
      pet,
      inventory,
      dialogueObj,
      bannerText,
      frameUnlocked: frameUnlocked.unlockedNow ? frameUnlocked : null,
      gainedPoints,
      quanliState,
      now,
    });
    res.gifted_item_id = gift.item_id;
    res.gifted_quantity = actualQty;
    return res;
  });
}

/**
 * Cộng điểm thiện cảm thụ động từ Chiến đấu (/battle, /nhiemvu tower, /linhmach, /explorer).
 * - 'battle': +2/trận, trần 20/ngày
 * - 'tower_vein': +3/trận, trần 15/ngày
 * - 'explorer': +10..25 khi sống sót nhận quà
 */
export async function usePetBondCard(userId, rawQuantity = 1, opts = {}) {
  return giftToPet(userId, 'pet_bond_card', rawQuantity, opts);
}

export async function grantCombatBondPoints(userId, sourceType = 'battle', rawAmount = 2, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { gainedPoints: 0, frameUnlocked: null };

  const amt = Math.max(0, Math.floor(Number(rawAmount) || 0));
  if (amt <= 0) return { gainedPoints: 0, frameUnlocked: null };

  return withGlobalUserLock(cleanId, async () => {
    const now = opts.now instanceof Date ? opts.now : new Date();
    const todayVn = getVnDateKey(now);
    const db = opts?.client !== undefined ? opts.client : supabase;
    const { user, pet: activePet, pets } = await fetchUserAndActivePet(cleanId, { includeInventory: false, client: db });
    const hasTargetPetId = opts?.petId !== undefined && opts?.petId !== null && opts?.petId !== '';
    const pet = hasTargetPetId
      ? ((pets || []).find((p) => String(p.pet_id) === String(opts.petId)) || null)
      : activePet;
    if (!user || !pet || pet.status === 'injured') return { gainedPoints: 0, frameUnlocked: null };

    const bond = computeBondTierState(pet);
    if (bond.isMaxTier) return { gainedPoints: 0, tier: bond.tier, frameUnlocked: null };

    const sameDay = pet.daily_combat_bond_date === todayVn;
    let battleUsed = sameDay ? Number(pet.daily_battle_bond_pts || 0) : 0;
    let towerVeinUsed = sameDay ? Number(pet.daily_tower_vein_bond_pts || 0) : 0;

    let allowed = amt;
    if (sourceType === 'battle') {
      allowed = Math.min(amt, Math.max(0, PET_BOND_COMBAT_BATTLE_DAILY_CAP - battleUsed));
      battleUsed += allowed;
    } else if (sourceType === 'tower_vein' || sourceType === 'tower' || sourceType === 'vein' || sourceType === 'team_tower') {
      allowed = Math.min(amt, Math.max(0, PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP - towerVeinUsed));
      towerVeinUsed += allowed;
    }

    const maxRoom = Math.max(0, bond.maxPoints - bond.points);
    const gainedPoints = Math.min(allowed, maxRoom);
    if (gainedPoints <= 0) return { gainedPoints: 0, tier: bond.tier, frameUnlocked: null };

    const nextPoints = Math.min(bond.maxPoints, bond.points + gainedPoints);
    const nextState = computeBondTierState(pet, nextPoints);
    const patch = {
      affection_points: nextPoints,
      affection_tier: nextState.tier,
      daily_combat_bond_date: todayVn,
      daily_battle_bond_pts: battleUsed,
      daily_tower_vein_bond_pts: towerVeinUsed,
    };
    const savedCombat = await persistPetPatch(pet, patch, { delta: gainedPoints, maxPoints: bond.maxPoints, client: db });
    Object.assign(pet, savedCombat || patch);

    const frameUnlocked = await maybeUnlockBondFrameForPet({ userId: cleanId, user, pet, client: db });
    return {
      gainedPoints,
      points: nextPoints,
      tier: nextState.tier,
      tierLabel: nextState.tierLabel,
      leveledUpTier: nextState.tier > bond.tier,
      frameUnlocked: frameUnlocked.unlockedNow ? frameUnlocked : null,
    };
  });
}

/**
 * Helper nhanh đọc toàn bộ Buff Thiện Cảm của Pet Chính (hoặc `opts.petId` cụ thể, ví dụ `exp.pet_id` của `/explorer`).
 * - Pet đang `injured` (trọng thương hôn mê) luôn trả rỗng (0 buff), trừ khi `opts.allowInjured === true`.
 * - Pet đang `exploring` mặc định vẫn giữ buff (để `/explorer` & All-Source LT hoạt động bình thường);
 *   truyền `opts.excludeExploring: true` khi cần chặn hành động tại chỗ (như tự chăm/thu hoạch `/farm`).
 */
export async function getActivePetBondBuffs(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  const empty = {
    hasPet: false,
    petId: null,
    petType: null,
    petStatus: null,
    isEvolved: false,
    tier: 0,
    maxTier: 3,
    tierLabel: 'Xa Lạ',
    points: 0,
    maxPoints: 120,
    buffs: computeBondBuffsForTier(0, null, false),
  };
  if (!cleanId) return empty;

  const db = opts?.client !== undefined ? opts.client : supabase;
  const hasTargetPetId = opts?.petId !== undefined && opts?.petId !== null && opts?.petId !== '';
  let pet = null;
  if (!db) {
    const pets = memBondStore.pets.get(cleanId) || [];
    pet = hasTargetPetId
      ? (pets.find((p) => String(p.pet_id) === String(opts.petId)) || null)
      : (pets.find((p) => p.is_active) || pets[0] || null);
  } else if (hasTargetPetId) {
    const { data } = await db
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, status, is_evolved, is_hon_nguyen, hon_nguyen_at, affection_points, affection_tier, is_active')
      .eq('user_id', cleanId)
      .eq('pet_id', opts.petId)
      .maybeSingle();
    pet = data || null;
  } else {
    const { data } = await db
      .from('user_pets')
      .select('pet_id, pet_type, pet_name, status, is_evolved, is_hon_nguyen, hon_nguyen_at, affection_points, affection_tier, is_active')
      .eq('user_id', cleanId)
      .order('is_active', { ascending: false })
      .order('pet_id', { ascending: true })
      .limit(1)
      .maybeSingle();
    pet = data || null;
  }

  if (!pet) return empty;
  if (!opts.allowInjured && pet.status === 'injured') return empty;
  if (opts.excludeExploring && pet.status === 'exploring') return empty;

  const bond = computeBondTierState(pet);
  const buffs = computeRuntimeBondBuffs(bond.tier, pet);
  return {
    hasPet: true,
    petId: pet.pet_id,
    petType: pet.pet_type,
    petName: pet.pet_name,
    petStatus: pet.status || 'ready',
    isEvolved: Boolean(pet.is_evolved),
    tier: bond.tier,
    maxTier: bond.maxTier,
    tierLabel: bond.tierLabel,
    points: bond.points,
    maxPoints: bond.maxPoints,
    buffs,
    petRow: pet,
  };
}

/**
 * Helper cộng thêm buff % All-Source Linh Thạch (+1.5%/Bậc, max +15%) từ Pet Bond.
 * Tuyệt đối KHÔNG gọi ở minigames (/coinflip, /blackjack, /slots, /crash), /dismantle, /exchange, /tangqua, /updates.
 */
export async function applyAllSourceLtBonus(userId, baseLt) {
  const base = Math.max(0, Math.round(Number(baseLt) || 0));
  if (base <= 0 || !userId) return { finalLt: base, bonusLt: 0, bonusPct: 0 };
  const bondInfo = await getActivePetBondBuffs(userId).catch(() => null);
  const pct = Number(bondInfo?.buffs?.allSourceLtPct || 0);
  if (pct <= 0) return { finalLt: base, bonusLt: 0, bonusPct: 0 };
  const bonusLt = Math.round(base * (pct / 100));
  return {
    finalLt: base + bonusLt,
    bonusLt,
    bonusPct: pct,
    tier: bondInfo.tier,
  };
}

export { FUYUMI_USER_ID };
