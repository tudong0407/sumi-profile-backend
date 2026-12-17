/**
 * src/services/explorerService.js
 * Hệ thống Khám Phá Bản Đồ Đại Lục SuMi (/explorer — v1.4):
 * - 12 Địa danh (10k -> 1M lực chiến, Dễ -> Nightmare), 4 mốc giờ (2/3/6/12h).
 * - Đội hình Khám Phá (Loadout) riêng: 1 Pet (chính hoặc phụ) + 3 Pháp Bảo + 1 Linh Vực (kèm Thần Thức/Thần Cảnh).
 * - Khóa tài sản chặt (Pet + Pháp Bảo + Linh Vực đang đi khám phá không dùng được ở PvP/PvE/Tháp/Địa Mạch/Phá/Khắc/Tặng).
 * - Công thức sống sót:
 *   + P >= M: 90% + 5% mỗi +10% cách biệt lực (+Thức Ăn A +8%), trần 100%.
 *   + P < M: chết từ 20% + 10% mỗi -10% thua lực (-Thức Ăn A -8%), trần 95%.
 * - Tử vong:
 *   + Pet thường/Thần Thoại không Độc Nhất: mất vĩnh viễn (mất con cuối tự cấp 1 Pet Phàm khởi đầu Lv.1).
 *   + Pet Độc Nhất: chuyển 'injured', hồi sinh bằng Cửu Chuyển Hoàn Hồn Lộ (explorer_revive_elixir).
 *   + Cả 3 Pháp Bảo không Độc Nhất: rớt tại đúng tọa độ map + mốc giờ -> người sau đi qua cùng vị trí & giờ >= mà sống sót có 60% nhặt được (giữ nguyên bậc Khắc Ấn)!
 *   + Pháp Bảo Độc Nhất & Linh Vực: an toàn tuyệt đối, bay về kho chủ nhân.
 */

import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForExplorer(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
  uiTableSupportsPendingCol = true;
}
let roleBuffLoaderForExplorer = null;
export function __setRoleBuffLoaderForExplorer(loader) {
  roleBuffLoaderForExplorer = typeof loader === 'function' ? loader : null;
}
import { withGlobalUserLock } from '../utils/userMutex.js';
import { getActiveWishMultipliers } from './wishTreeService.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  MYTHIC_UNIQUE_PET_TYPES,
  MYTHIC_UNIQUE_ITEM_IDS,
  PUBLIC_BASE_URL,
  publicAssetUrl,
  getEnchantBonusPct,
  getEnchantMultiplier,
  normalizeEnchantGrade,
  computeCosmeticBuffTotals,
  resolveItemMaxStack,
  ROLE_EXPLORER_LT_CAP_PCT,
  getSignatureRelicStageStats,
  isSignatureRelicOffOwner,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  V30_VAMPIRE_SIG_DOMAIN_BY_ID,
  isVampireSignatureDomainItem,
  isVampireSignatureDomainOffOwner,
} from '../data/catalog.js';
import {
  rollCrossModeResetCard,
  grantInventoryItemCapped,
  RESET_CARD_NAMES,
} from '../data/v23ResetDropCatalog.js';
import { ALL_EQUIP_EVOLUTIONS } from '../data/catalog.js';
import {
  V14_EXPLORER_MAPS,
  V14_EXPLORER_MAP_BY_ID,
  V14_CONSUMABLES,
} from '../data/v14ExpansionCatalog.js';
import { em, petEmoji, itemEmoji, gradeEmoji, domainEmoji, tierEmoji, uiEm } from '../config/emojiHelper.js';
import {
  sanitizeUserId,
  ensureUserInitialized,
  pickCleanDisplayValue,
  computeRoleBuffTotals,
  getUserActiveRoleBuffTotals,
} from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { trackQuestActivity } from './questService.js';
import { getEffectiveLuckAndFortune, getAbsEnchantCharmRuns, consumeAbsEnchantCharmRun } from './luckAndFortuneService.js';
import { evaluateSetBonus, DOMAIN_TO_PET_ELEMENTS } from './battleEngine/setBonusEngine.js';
import { computeBondTierState, computeBondBuffsForTier } from '../data/v18PetBondCatalog.js';
import {
  getActivePetBondBuffs,
  applyAllSourceLtBonus,
  grantCombatBondPoints,
  __getSupabaseClientForPetBond,
} from './petBondService.js';
import { getRuntimeConfig } from './runtimeConfigService.js';
import {
  getActivePetDiscontentState,
  onActivePetOrPowerChanged,
  unassignPetFromStaffIfNeeded,
  refundPetWalletBeforeDelete,
  consumeSouvenirBuff,
} from './quanliService.js';
import { getLockedThuTrieuPetId } from './thuTrieuService.js';

async function loadExplorerRoleLtPctSafe(userId, { userLevel = null, db = supabase, now = new Date() } = {}) {
  if (roleBuffLoaderForExplorer) {
    try {
      const custom = await roleBuffLoaderForExplorer(userId, { userLevel, db, now });
      return Math.min(ROLE_EXPLORER_LT_CAP_PCT, Math.max(0, Number(custom?.explorerLtBonusPct ?? custom ?? 0)));
    } catch {
      return 0;
    }
  }
  if (!db) return 0;
  try {
    const buffs = await getUserActiveRoleBuffTotals(userId, { db, now, userLevel });
    return Math.min(ROLE_EXPLORER_LT_CAP_PCT, Math.max(0, Number(buffs?.explorerLtBonusPct || 0)));
  } catch {
    return 0;
  }
}

export const VALID_EXPLORER_DURATIONS = [2, 3, 6, 12];
export const EXPLORER_FOOD_EFFECTS = {
  food_survival_pill: { label: 'Hộ Mệnh Linh Đan (+8% Sống Sót)', survivalBonus: 0.08, yieldBonus: 0, timeReduction: 0 },
  food_yield_tea: { label: 'Tụ Bảo Tiên Trà (+18% Linh Thạch)', survivalBonus: 0, yieldBonus: 0.18, timeReduction: 0 },
  food_speed_fruit: { label: 'Ngự Phong Tốc Quả (-25% Thời Gian)', survivalBonus: 0, yieldBonus: 0, timeReduction: 0.25 },
  dish_hoang_kim_ca_nuong: { label: 'Cá Nướng Hoàng Kim (+6% Sống Sót & +12% Linh Thạch)', survivalBonus: 0.06, yieldBonus: 0.12, timeReduction: 0, craftOnly: true },
};
export const EXPLORER_TERRAIN_SURVIVAL_BONUS = 0.06;
export const EXPLORER_TERRAIN_YIELD_BONUS = 0.10;
export const EXPLORER_BASE_LT_PER_HOUR_MIN = 155;
export const EXPLORER_BASE_LT_PER_HOUR_MAX = 235;

export function evaluateExplorerTerrainBonus(mapDef, petOrType = null, domainOrIds = null) {
  const favored = Array.isArray(mapDef?.favored_elements) ? mapDef.favored_elements : [];
  if (favored.length === 0) {
    return { active: false, survivalBonus: 0, yieldBonus: 0, matchedElements: [], favoredElements: [] };
  }

  const matched = new Set();
  let petElem = '';
  if (typeof petOrType === 'string') {
    petElem = PET_BY_TYPE[petOrType]?.element || '';
  } else if (petOrType && typeof petOrType === 'object') {
    petElem = petOrType.element || PET_BY_TYPE[petOrType.pet_type || petOrType.type]?.element || '';
  }
  if (petElem && favored.includes(petElem)) {
    matched.add(petElem);
  }

  const domainCandidates = [];
  if (Array.isArray(domainOrIds)) {
    for (const id of domainOrIds) {
      if (id && DOMAIN_BY_ID[id]) domainCandidates.push(DOMAIN_BY_ID[id]);
    }
  } else if (typeof domainOrIds === 'string' && DOMAIN_BY_ID[domainOrIds]) {
    domainCandidates.push(DOMAIN_BY_ID[domainOrIds]);
  } else if (domainOrIds && typeof domainOrIds === 'object') {
    const did = domainOrIds.entity_id || domainOrIds.domain_id || domainOrIds.id;
    const cat = did && DOMAIN_BY_ID[did] ? DOMAIN_BY_ID[did] : domainOrIds;
    if (cat?.element) domainCandidates.push(cat);
  }

  for (const dom of domainCandidates) {
    const mapped = DOMAIN_TO_PET_ELEMENTS[String(dom?.element || '').trim()] || [];
    for (const el of mapped) {
      if (favored.includes(el)) matched.add(el);
    }
  }

  const active = matched.size > 0;
  const cfg = getRuntimeConfig('explorer');
  return {
    active,
    survivalBonus: active ? Number(cfg.terrainSurvivalBonus ?? EXPLORER_TERRAIN_SURVIVAL_BONUS) : 0,
    yieldBonus: active ? Number(cfg.terrainYieldBonus ?? EXPLORER_TERRAIN_YIELD_BONUS) : 0,
    matchedElements: Array.from(matched),
    favoredElements: favored,
  };
}

const memUiSelections = new Map();

async function withExplorerLock(userId, fn) {
  return withGlobalUserLock(userId || 'global', fn);
}

/**
 * Công thức sống sót & tử vong /explorer:
 * - Lực >= Map: 90% (+5% mỗi +10% vượt trội, tối đa 100% ở >= 120%; +8% từ Hộ Mệnh Linh Đan).
 * - 50% < Lực/Map < 100%: Giảm tuyến tính mượt từ 80% xuống >0% (+8% từ Hộ Mệnh Linh Đan, cap 88%).
 * - Lực <= 50% Map (thua >= 2x lực chiến): Chắc chắn 0% sống sót (100% tử vong), Hộ Mệnh Linh Đan không thể cứu.
 */
export function computeExplorerSurvival(petPowerRaw, mapPowerRaw, foodId = null, terrainBonus = 0, bondBonus = 0) {
  const cfg = getRuntimeConfig('explorer');
  const petPower = Math.max(0, Number(petPowerRaw) || 0);
  const mapPower = Math.max(1, Number(mapPowerRaw) || 10000);
  const foodCfg = typeof foodId === 'string' ? EXPLORER_FOOD_EFFECTS[foodId] : null;
  const foodBonus = foodId === 'food_survival_pill'
    ? Number(cfg.foodSurvivalBonus ?? foodCfg?.survivalBonus ?? 0.08)
    : Number(foodCfg?.survivalBonus || 0);
  const tBonus = Math.max(0, Number(terrainBonus) || 0);
  const bBonus = Math.max(0, Number(bondBonus) || 0);

  if (petPower >= mapPower) {
    const baseAbove = Number(cfg.survivalBaseAbove ?? 0.90);
    const stepAbove = Number(cfg.survivalStepAbove ?? 0.05);
    const diffRatio = (petPower - mapPower) / mapPower;
    const diffSteps = Math.floor(diffRatio / 0.10 + 1e-9);
    const survivalRate = Math.min(1.0, Math.max(0.05, baseAbove + diffSteps * stepAbove + foodBonus + tBonus + bBonus));
    return {
      survivalRate: Number(survivalRate.toFixed(4)),
      deathRate: Number((1 - survivalRate).toFixed(4)),
      survivalPct: Math.round(survivalRate * 100),
      deathPct: Math.round((1 - survivalRate) * 100),
      advantage: true,
      tooWeak: false,
      diffSteps,
    };
  }

  const ratio = petPower / mapPower;
  const deficitRatio = (mapPower - petPower) / mapPower;
  const diffSteps = Math.floor(deficitRatio / 0.10 + 1e-9);
  const killRatio = Math.min(0.99, Math.max(0.01, Number(cfg.killPowerRatio ?? 0.50)));

  if (ratio <= killRatio + 1e-9) {
    return {
      survivalRate: 0,
      deathRate: 1,
      survivalPct: 0,
      deathPct: 100,
      advantage: false,
      tooWeak: true,
      diffSteps,
    };
  }

  const baseSurvival = Math.max(0.01, 0.80 * ((ratio - killRatio) / Math.max(0.01, 1 - killRatio)));
  const belowCap = Number(cfg.belowPowerMaxCap ?? 0.88);
  const maxCap = Math.min(0.98, belowCap + tBonus + bBonus);
  const survivalRate = Math.min(maxCap, Math.max(0.01, baseSurvival + foodBonus + tBonus + bBonus));
  const deathRate = Math.max(0.0, 1.0 - survivalRate);
  return {
    survivalRate: Number(survivalRate.toFixed(4)),
    deathRate: Number(deathRate.toFixed(4)),
    survivalPct: Math.round(survivalRate * 100),
    deathPct: Math.round(deathRate * 100),
    advantage: false,
    tooWeak: false,
    diffSteps,
  };
}

function formatSurvivalSuffix(surv) {
  return surv.tooWeak ? ` ${uiEm('ui_skull_ko')} *(Quá yếu so với map — chắc chắn tử nạn!)*` : '';
}

const EXPLORER_MAP_CDN_URL = publicAssetUrl('assets/maps/explorer_world_map_v14.webp');

function explorerError(status, error, title, message, extra = {}) {
  return {
    success: false,
    status,
    error,
    title,
    description: message,
    message,
    map_image_url: EXPLORER_MAP_CDN_URL || '',
    ...extra,
  };
}

/**
 * Tính tổng lực chiến cho 1 bộ Loadout Khám Phá (Pet + 3 Pháp Bảo + Linh Vực),
 * đồng bộ 100% công thức Chiến Lực của /profile (Khắc Ấn, Pháp Bảo, Hôn Nhân, Role/Cảnh Giới).
 */
export function computeExplorerLoadoutPower(petRow, equipRows = [], domainRow = null, buffContext = {}) {
  if (!petRow) return 0;
  const petGrade = normalizeEnchantGrade(petRow.enchant_grade || 'D');
  const petMult = getEnchantMultiplier(petGrade);

  const rawBaseAtk = Number(petRow.atk) || 0;
  const rawBaseDef = Number(petRow.def) || 0;
  const rawBaseSpd = Number(petRow.spd) || 0;

  let basePower = 0;
  if (rawBaseAtk === 0 && rawBaseDef === 0 && rawBaseSpd === 0 && Number(petRow.power_score) > 0) {
    basePower = Math.round(Number(petRow.power_score) * petMult);
  } else {
    const baseAtk = Math.round(rawBaseAtk * petMult);
    const baseDef = Math.round(rawBaseDef * petMult);
    const baseSpd = Math.round(rawBaseSpd * petMult);
    const petLvl = Math.max(1, Number(petRow.level) || 1);
    const computedBasePower = baseAtk * 3 + baseDef * 2 + baseSpd * 2 + petLvl * 50;
    basePower = petRow.pet_type === 'cuu_vi_hong_ho' && Number(petRow.power_score) > computedBasePower
      ? Math.round(Number(petRow.power_score) * petMult)
      : computedBasePower;
  }

  const petType = String(petRow.pet_type || petRow.type || '').trim();
  let bonusAtk = 0;
  let bonusDef = 0;
  let bonusSpd = 0;
  let bonusHp = 0;
  const eqBySlot = {};
  for (const eq of equipRows || []) {
    if (!eq) continue;
    const def = EQUIPMENT_BY_ID[eq.item_id];
    if (!def) continue;
    eqBySlot[def.item_type] = def;
    const itemMult = getEnchantMultiplier(normalizeEnchantGrade(eq.enchant_grade || 'D'));
    if (def.is_signature || eq.is_signature) {
      const sigStage = normalizeSignatureStage(eq.signature_stage ?? 1);
      const sigRefine = normalizeSignatureRefine(eq.signature_refine ?? 1);
      const isOffOwner = Boolean(petType && isSignatureRelicOffOwner(eq.item_id, petType));
      const sigStats = getSignatureRelicStageStats(def, sigStage, isOffOwner, sigRefine, petType);
      bonusAtk += Math.round((Number(sigStats?.bonus_atk) || 0) * itemMult);
      bonusDef += Math.round((Number(sigStats?.bonus_def) || 0) * itemMult);
      bonusSpd += Math.round((Number(sigStats?.bonus_spd) || 0) * itemMult);
      bonusHp += Math.round((Number(sigStats?.bonus_hp) || 0) * itemMult);
    } else {
      const isEquipEvolved = Boolean(eq.is_evolved || eq.isEvolved);
      const wEvo = isEquipEvolved ? (ALL_EQUIP_EVOLUTIONS[eq.item_id] || null) : null;
      const wAtkMult = wEvo ? Number(wEvo.stat_mult?.atk || 1) : 1;
      const wDefMult = wEvo ? Number(wEvo.stat_mult?.def || 1) : 1;
      const wSpdMult = wEvo ? Number(wEvo.stat_mult?.spd || 1) : 1;
      const wHpMult = wEvo ? Number(wEvo.stat_mult?.hp || 1) : 1;
      bonusAtk += Math.round((Number(def.bonus_atk) || 0) * wAtkMult * itemMult);
      bonusDef += Math.round((Number(def.bonus_def) || 0) * wDefMult * itemMult);
      bonusSpd += Math.round((Number(def.bonus_spd) || 0) * wSpdMult * itemMult);
      bonusHp += Math.round((Number(def.bonus_hp) || 0) * wHpMult * itemMult);
    }
  }

  // Vampire Huyết Vực Cứu Cực (user_domains: sig_domain_*, sig_sense_*, sig_realm_*) stat bonuses
  const domainPieces = [];
  let primaryDomainRow = null;
  if (Array.isArray(domainRow)) {
    for (const d of domainRow) {
      if (!d) continue;
      domainPieces.push(d);
      const kind = String(d.entity_kind || d.kind || '').toLowerCase();
      if (!primaryDomainRow && (kind === 'domain' || (!kind && (d.domain_id || DOMAIN_BY_ID[d.entity_id || d.id])))) {
        primaryDomainRow = d;
      }
    }
  } else if (domainRow && (domainRow.domain || domainRow.sense || domainRow.realm)) {
    if (domainRow.domain) {
      primaryDomainRow = domainRow.domain;
      domainPieces.push(domainRow.domain);
    }
    if (domainRow.sense) domainPieces.push(domainRow.sense);
    if (domainRow.realm) domainPieces.push(domainRow.realm);
  } else if (domainRow) {
    primaryDomainRow = domainRow;
    domainPieces.push(domainRow);
  }
  if (Array.isArray(buffContext?.domainRows)) {
    for (const d of buffContext.domainRows) {
      if (d && !domainPieces.includes(d)) domainPieces.push(d);
    }
  } else if (buffContext?.domainLoadout && typeof buffContext.domainLoadout === 'object') {
    for (const key of ['domain', 'sense', 'realm']) {
      const d = buffContext.domainLoadout[key];
      if (d && !domainPieces.includes(d)) {
        domainPieces.push(d);
        if (key === 'domain' && !primaryDomainRow) primaryDomainRow = d;
      }
    }
  }

  for (const domPiece of domainPieces) {
    const pieceId = String(
      domPiece?.entity_id || domPiece?.domain_id || domPiece?.sense_id || domPiece?.realm_id || domPiece?.item_id || domPiece?.id || '',
    ).trim();
    const sigDomMeta = pieceId
      ? (V30_VAMPIRE_SIG_DOMAIN_BY_ID[pieceId] || DOMAIN_BY_ID[pieceId] || DIVINE_SENSE_BY_ID[pieceId] || DIVINE_REALM_BY_ID[pieceId] || null)
      : null;
    const isSigDom = Boolean(domPiece?.is_signature_domain || (sigDomMeta && isVampireSignatureDomainItem(sigDomMeta)));
    if (!isSigDom || !sigDomMeta) continue;
    const sigStage = normalizeSignatureStage(domPiece.signature_stage ?? 1);
    const sigRefine = normalizeSignatureRefine(domPiece.signature_refine ?? 1);
    const domMult = getEnchantMultiplier(normalizeEnchantGrade(domPiece.enchant_grade || 'D'));
    const isOffOwner = isVampireSignatureDomainOffOwner(pieceId || sigDomMeta, petType);
    const sigStats = getSignatureRelicStageStats(sigDomMeta, sigStage, isOffOwner, sigRefine, petType);
    bonusAtk += Math.round((Number(sigStats?.bonus_atk) || 0) * domMult);
    bonusDef += Math.round((Number(sigStats?.bonus_def) || 0) * domMult);
    bonusSpd += Math.round((Number(sigStats?.bonus_spd) || 0) * domMult);
    bonusHp += Math.round((Number(sigStats?.bonus_hp) || 0) * domMult);
  }

  const bonusPower = (bonusAtk * 3) + (bonusDef * 2) + (bonusSpd * 2) + Math.floor(bonusHp * 0.5);
  const rawTotalPower = basePower + bonusPower;

  const couplePowerPct = Number(buffContext?.couplePowerPct || 0);
  const rolePetPowerPct = Number(buffContext?.rolePetPowerPct || 0);
  const bondPetPowerPct = Number(
    buffContext?.bondPetPowerPct
    ?? computeBondBuffsForTier(computeBondTierState(petRow).tier, petRow).petPowerPct
    ?? 0,
  );
  const combinedPct = couplePowerPct + rolePetPowerPct + bondPetPowerPct;
  let finalPower = combinedPct > 0
    ? Math.round(rawTotalPower * (1 + combinedPct / 100))
    : rawTotalPower;

  const petCatalog = PET_BY_TYPE[petType] || null;
  const domId = primaryDomainRow?.entity_id || primaryDomainRow?.domain_id || primaryDomainRow?.id || null;
  const domCatalog = domId
    ? (DOMAIN_BY_ID[domId] || V30_VAMPIRE_SIG_DOMAIN_BY_ID[domId] || null)
    : (primaryDomainRow?.element ? primaryDomainRow : null);
  const setBonus = evaluateSetBonus({
    pet: {
      pet_type: petType,
      element: petRow.element || petCatalog?.element || '',
      rarity_key: petCatalog?.rarity_key || petRow.rarity_key || 'common',
    },
    equipment: eqBySlot,
    domainLoadout: { domain: domCatalog || null },
  });
  if (setBonus.statBonusPct > 0) {
    finalPower = Math.round(finalPower * (1 + setBonus.statBonusPct / 100));
  }

  return Math.max(100, Math.round(finalPower));
}

/**
 * Helper tập trung kiểm tra toàn bộ tài sản đang bị khóa bởi chuyến khám phá đang chạy của user.
 * Được dùng bởi /battle, /nhiemvu tower, /linhmach, /equip, /unequip, /dismantle, /enchant, /tangqua, /linhthu!
 */
export async function reconcileOrphanExploringPets(userId) {
  const cleanId = sanitizeUserId(userId || '');
  if (!cleanId || !supabase) return 0;

  const { data: orphanPets } = await supabase
    .from('user_pets')
    .select('pet_id')
    .eq('user_id', cleanId)
    .eq('status', 'exploring');

  if (!orphanPets?.length) return 0;

  const { data: activeExps } = await supabase
    .from('explorer_expeditions')
    .select('pet_id')
    .eq('user_id', cleanId)
    .eq('status', 'active');

  const activeSet = new Set((activeExps || []).map((e) => String(e.pet_id)));
  const stuckIds = orphanPets.map((p) => p.pet_id).filter((id) => !activeSet.has(String(id)));
  if (!stuckIds.length) return 0;

  await supabase
    .from('user_pets')
    .update({ status: 'ready' })
    .eq('user_id', cleanId)
    .in('pet_id', stuckIds);

  import('./inventoryService.js')
    .then((m) => m.invalidateInventoryCache?.(cleanId))
    .catch(() => {});

  return stuckIds.length;
}

export async function getUserBusyExplorationAssets(userId) {
  const cleanId = sanitizeUserId(userId || '');
  const empty = {
    isExploring: false,
    expedition: null,
    busyPetId: null,
    busyPetType: null,
    busyEquipIds: new Set(),
    busyDomainIds: new Set(),
  };
  if (!cleanId || !supabase) return empty;

  const { data: exp } = await supabase
    .from('explorer_expeditions')
    .select('*')
    .eq('user_id', cleanId)
    .eq('status', 'active')
    .maybeSingle();

  if (!exp) {
    await reconcileOrphanExploringPets(cleanId).catch(() => {});
    return empty;
  }
  return {
    isExploring: true,
    expedition: exp,
    busyPetId: exp.pet_id ? String(exp.pet_id) : null,
    busyPetType: exp.pet_type || null,
    busyEquipIds: new Set((Array.isArray(exp.locked_equip_ids) ? exp.locked_equip_ids : []).map(String)),
    busyDomainIds: new Set((Array.isArray(exp.locked_domain_ids) ? exp.locked_domain_ids : []).map(String)),
  };
}

let uiTableSupportsPendingCol = true;

async function saveUiState(userId, patch) {
  const cur = await loadUiState(userId);
  const pendingFoodId = patch.pending_food_id !== undefined
    ? patch.pending_food_id
    : (cur.pending_food_id ?? null);
  const dbRow = {
    user_id: userId,
    selected_duration: patch.selected_duration ?? cur.selected_duration ?? 2,
    selected_map_id: patch.selected_map_id !== undefined ? patch.selected_map_id : (cur.selected_map_id ?? null),
    selected_food_id: patch.selected_food_id !== undefined ? patch.selected_food_id : (cur.selected_food_id ?? null),
    draft_pet_id: patch.draft_pet_id !== undefined ? patch.draft_pet_id : (cur.draft_pet_id ?? null),
    draft_weapon_id: patch.draft_weapon_id !== undefined ? patch.draft_weapon_id : (cur.draft_weapon_id ?? null),
    draft_gem_id: patch.draft_gem_id !== undefined ? patch.draft_gem_id : (cur.draft_gem_id ?? null),
    draft_soul_id: patch.draft_soul_id !== undefined ? patch.draft_soul_id : (cur.draft_soul_id ?? null),
    draft_domain_id: patch.draft_domain_id !== undefined ? patch.draft_domain_id : (cur.draft_domain_id ?? null),
    updated_at: new Date().toISOString(),
  };
  const next = {
    ...dbRow,
    pending_food_id: pendingFoodId,
  };
  memUiSelections.set(userId, next);
  if (supabase) {
    try {
      const payloadToUpsert = uiTableSupportsPendingCol ? next : dbRow;
      const res = await supabase.from('explorer_ui_selections').upsert(payloadToUpsert, { onConflict: 'user_id' });
      if (res?.error && uiTableSupportsPendingCol) {
        const errCode = String(res.error.code || '').trim().toUpperCase();
        const errText = `${res.error.message || ''} ${res.error.details || ''} ${res.error.hint || ''}`;
        const isMissingPendingCol = errCode === '42703' || errCode === 'PGRST204' || /pending_food_id/i.test(errText);
        if (isMissingPendingCol) {
          uiTableSupportsPendingCol = false;
          await supabase.from('explorer_ui_selections').upsert(dbRow, { onConflict: 'user_id' });
        }
      }
    } catch { /* fallback to mem */ }
  }
  return next;
}

async function loadUiState(userId) {
  const mem = memUiSelections.get(userId) || null;
  if (supabase) {
    try {
      const { data } = await supabase.from('explorer_ui_selections').select('*').eq('user_id', userId).maybeSingle();
      if (data) {
        return {
          ...data,
          pending_food_id: data.pending_food_id !== undefined ? data.pending_food_id : (mem?.pending_food_id ?? null),
        };
      }
    } catch { /* fallback */ }
  }
  return mem || { selected_duration: 2, selected_map_id: null, selected_food_id: null, pending_food_id: null };
}

function formatDurationLeft(endsAtIso, now = new Date()) {
  const diffSec = Math.max(0, Math.floor((new Date(endsAtIso).getTime() - now.getTime()) / 1000));
  if (diffSec === 0) return 'Đã hoàn thành — Bấm Nhận Quà ngay!';
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${h} giờ ${m} phút ${s} giây`;
}

async function resolveUserLoadoutDetails(userId) {
  const [{ data: userRow }, { data: loadoutRows }, { data: pets }, { data: equipRows }, { data: domainRows }] = await Promise.all([
    supabase.from('users').select('level, marry_user_id, marry_ring_id, marry_date, active_loadout_slot').eq('user_id', userId).maybeSingle(),
    supabase.from('user_loadouts').select('*').eq('user_id', userId),
    supabase.from('user_pets').select('*').eq('user_id', userId).order('power_score', { ascending: false }),
    supabase.from('user_pet_items').select('*').eq('user_id', userId),
    supabase.from('user_domains').select('*').eq('user_id', userId),
  ]);

  const activeSlot = [1, 2, 3].includes(Number(userRow?.active_loadout_slot))
    ? Number(userRow.active_loadout_slot)
    : 1;
  const loadoutRow = (loadoutRows || []).find((r) => Number(r.slot_index) === activeSlot && r.is_initialized) || null;

  const userLevel = Number(userRow?.level || 1);
  let couplePowerPct = 0;
  if (userRow?.marry_user_id) {
    const mBuffs = computeMarriageBuffs(userRow.marry_ring_id || 'ring_common', userRow.marry_date);
    couplePowerPct = Number(mBuffs?.total_power_bonus_pct || 0);
  }
  const [roleBuffs, activeBond] = await Promise.all([
    computeRoleBuffTotals(userId, userLevel),
    getActivePetBondBuffs(userId, { client: supabase }).catch(() => null),
  ]);
  const buffContext = {
    couplePowerPct,
    rolePetPowerPct: Number(roleBuffs?.petPowerBonusPct || 0),
    bondPetPowerPct: Number(activeBond?.buffs?.petPowerPct || 0),
    bondSurvivePct: Number(activeBond?.buffs?.explorerSurvivePct || 0),
  };

  const allPets = pets || [];
  const allEquip = equipRows || [];
  const allDomains = domainRows || [];

  const hasSavedLoadout = Boolean(loadoutRow?.pet_id || loadoutRow?.pet_type);
  const findEqById = (itemId, type) => {
    if (!itemId) return null;
    return allEquip.find((e) => e.item_id === itemId && EQUIPMENT_BY_ID[e.item_id]?.item_type === type) || null;
  };
  const findEquippedSlot = (slotType) =>
    allEquip.find((e) => String(e.slot || '').toLowerCase() === slotType) || null;

  let chosenPet = null;
  let weapon = null;
  let gem = null;
  let soul = null;
  let domain = null;
  let sense = null;
  let realm = null;

  if (hasSavedLoadout) {
    chosenPet = allPets.find((p) => (
      (loadoutRow.pet_id && String(p.pet_id) === String(loadoutRow.pet_id)) || p.pet_type === loadoutRow.pet_type
    )) || null;
    if (!chosenPet && !loadoutRow.pet_id && !loadoutRow.pet_type) {
      chosenPet = allPets.find((p) => p.is_active && p.status === 'ready')
        || allPets.find((p) => p.status === 'ready')
        || allPets[0]
        || null;
    }
    weapon = findEqById(loadoutRow?.weapon_id, 'weapon');
    gem = findEqById(loadoutRow?.gem_id, 'gem');
    soul = findEqById(loadoutRow?.soul_id, 'soul');
    domain = loadoutRow?.domain_id
      ? allDomains.find((d) => d.entity_kind === 'domain' && d.entity_id === loadoutRow.domain_id) || null
      : null;
    sense = loadoutRow?.sense_id
      ? allDomains.find((d) => d.entity_kind === 'sense' && d.entity_id === loadoutRow.sense_id) || null
      : null;
    realm = loadoutRow?.realm_id
      ? allDomains.find((d) => d.entity_kind === 'realm' && d.entity_id === loadoutRow.realm_id) || null
      : null;
  } else {
    // Mặc định dùng Pet Chính đang xuất trận + 3 Pháp Bảo đang mặc + Linh Vực / Thần Thức / Thần Cảnh đang trang bị
    chosenPet = allPets.find((p) => p.is_active && p.status === 'ready')
      || allPets.find((p) => p.is_active)
      || allPets.find((p) => p.status === 'ready')
      || allPets[0]
      || null;
    weapon = findEquippedSlot('weapon');
    gem = findEquippedSlot('gem');
    soul = findEquippedSlot('soul');
    domain = allDomains.find((d) => d.entity_kind === 'domain' && d.is_equipped) || null;
    sense = allDomains.find((d) => d.entity_kind === 'sense' && d.is_equipped) || null;
    realm = allDomains.find((d) => d.entity_kind === 'realm' && d.is_equipped) || null;
  }

  if (chosenPet && String(chosenPet.pet_id) !== String(activeBond?.petId ?? '')) {
    const chosenBond = await getActivePetBondBuffs(userId, { petId: chosenPet.pet_id, client: supabase }).catch(() => null);
    buffContext.bondPetPowerPct = Number(chosenBond?.buffs?.petPowerPct || 0);
    buffContext.bondSurvivePct = Number(chosenBond?.buffs?.explorerSurvivePct || 0);
  }

  const power = computeExplorerLoadoutPower(chosenPet, [weapon, gem, soul].filter(Boolean), domain, {
    ...buffContext,
    domainLoadout: { domain, sense, realm },
  });
  return {
    activeSlot,
    hasSavedLoadout,
    loadoutRow,
    chosenPet,
    weapon,
    gem,
    soul,
    domain,
    sense,
    realm,
    power,
    buffContext,
    allPets,
    allEquip,
    allDomains,
  };
}

/**
 * Trung Tâm Khám Phá (/explorer — 0 tham số slash).
 */
export function buildExplorerProgressBar(expedition, now = new Date(), width = 10) {
  const w = Math.max(5, Number(width) || 10);
  if (!expedition?.ends_at) {
    return {
      pct: 0,
      bar: '░'.repeat(w),
      line: `• **Tiến Độ:** \`${'░'.repeat(w)}\` **0%** *(Chưa xuất phát)*`,
    };
  }
  const endMs = new Date(expedition.ends_at).getTime();
  const durationHours = Math.max(0.1, Number(expedition.duration_hours || 2));
  const inferredStartMs = expedition.started_at
    ? new Date(expedition.started_at).getTime()
    : (expedition.created_at ? new Date(expedition.created_at).getTime() : (endMs - durationHours * 3600000));
  const totalMs = Math.max(1000, endMs - inferredStartMs);
  const elapsedMs = Math.max(0, now.getTime() - inferredStartMs);
  const pct = now.getTime() >= endMs ? 100 : Math.min(99, Math.max(0, Math.round((elapsedMs / totalMs) * 100)));
  const filled = Math.min(w, Math.max(0, Math.round((pct / 100) * w)));
  const bar = `${'▓'.repeat(filled)}${'░'.repeat(w - filled)}`;
  const statusHint = pct >= 100
    ? 'Hoàn tất — bấm **[Nhận Thưởng]**!'
    : `Còn lại: **${formatDurationLeft(expedition.ends_at, now)}**`;
  return {
    pct,
    bar,
    line: `• **Tiến Độ:** \`${bar}\` **${pct}%** *(${statusHint})*`,
  };
}

function resolveExplorerPetIcon(petObj, fallback = '') {
  if (!petObj?.pet_type) return fallback || em('su_pet_paw');
  return petEmoji(
    petObj.pet_type,
    fallback,
    Boolean(petObj.is_evolved),
    Boolean(petObj.is_hon_nguyen || petObj.hon_nguyen_at),
  );
}

function resolveExplorerEquipView(eqRow, activePetType = null) {
  if (!eqRow?.item_id) return null;
  const def = EQUIPMENT_BY_ID[eqRow.item_id] || null;
  const isSig = Boolean(def?.is_signature || def?.rarity_key === 'cuu_cuc');
  const sigStage = isSig ? normalizeSignatureStage(eqRow.signature_stage ?? 1) : 0;
  const sigRefine = isSig ? normalizeSignatureRefine(eqRow.signature_refine ?? 1) : 0;
  const offOwner = isSig && activePetType ? isSignatureRelicOffOwner(eqRow.item_id, activePetType) : false;
  const evoMeta = !isSig && eqRow.is_evolved ? ALL_EQUIP_EVOLUTIONS[eqRow.item_id] : null;
  const isEvolved = Boolean(evoMeta);
  const displayName = evoMeta?.evolved_name || def?.item_name || eqRow.item_id;
  const icon = itemEmoji(eqRow.item_id, em('su_crossed_swords'), isEvolved, sigStage);
  const sigTag = isSig
    ? (offOwner ? ` [Khác Chủ • Dạng ${sigStage} • R${sigRefine}]` : ` [Dạng ${sigStage} • R${sigRefine}]`)
    : '';
  const rarityLabel = isEvolved
    ? 'Tối Thượng Chân Thần'
    : (isSig ? `Cứu Cực • Dạng ${sigStage} • R${sigRefine}` : (def?.rarity || ''));
  return {
    def,
    isSig,
    sigStage,
    sigRefine,
    offOwner,
    isEvolved,
    displayName,
    icon,
    sigTag,
    rarityLabel,
  };
}

export async function getExplorerHub(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI KHÁM PHÁ`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  await ensureUserInitialized(cleanId, {
    username: pickCleanDisplayValue(opts.username, opts.fallbackUsername),
    avatarUrl: pickCleanDisplayValue(opts.avatarUrl),
  });

  const now = opts.now instanceof Date ? opts.now : new Date();
  const [busy, details, absCharmRuns, { data: invFoods }] = await Promise.all([
    getUserBusyExplorationAssets(cleanId),
    resolveUserLoadoutDetails(cleanId),
    getAbsEnchantCharmRuns(cleanId),
    supabase
      .from('user_inventory')
      .select('item_id, quantity')
      .eq('user_id', cleanId)
      .in('item_id', ['food_survival_pill', 'food_yield_tea', 'food_speed_fruit', 'dish_hoang_kim_ca_nuong', 'explorer_revive_elixir']),
  ]);

  const foodCounts = Object.fromEntries((invFoods || []).map((r) => [r.item_id, Number(r.quantity || 0)]));
  const injuredPets = details.allPets.filter((p) => p.status === 'injured');

  const petLine = details.chosenPet
    ? `${resolveExplorerPetIcon(details.chosenPet)} **${details.chosenPet.pet_name}**\n\u00A0\u00A0↳ **Cấp:** \`Lv.${details.chosenPet.level}\` • \`${details.chosenPet.star}★\` • *${details.chosenPet.is_active ? 'Pet Chính' : 'Pet Phụ'}*`
    : '*Chưa chọn Linh Thú*';

  const activePetType = details.chosenPet?.pet_type || null;
  const formatSlotGear = (label, eq) => {
    if (!eq) return `\u00A0\u00A0↳ **${label}:** *Trống*`;
    const view = resolveExplorerEquipView(eq, activePetType);
    return `\u00A0\u00A0↳ **${label}:** ${view.icon} **${view.displayName}**${view.sigTag} (${gradeEmoji(eq.enchant_grade)}${eq.enchant_grade})`;
  };
  const eqBlock = [
    formatSlotGear('Vũ Khí', details.weapon),
    formatSlotGear('Bảo Ngọc', details.gem),
    formatSlotGear('Chiến Hồn', details.soul),
  ].join('\n');

  const domLine = details.domain
    ? `${domainEmoji(details.domain.entity_id)} **${DOMAIN_BY_ID[details.domain.entity_id]?.name || details.domain.entity_id}**`
    : '*Không dùng Linh Vực*';

  const progress = buildExplorerProgressBar(busy.isExploring ? busy.expedition : null, now);

  let activeBlock = [
    '• **Trạng Thái:** Sẵn sàng xuất hành! Chọn **Bộ 1 / Bộ 2 / Bộ 3** bên dưới hoặc bấm **[Xuất Phát Khám Phá]**.',
    progress.line,
  ].join('\n');
  let canClaim = false;
  if (busy.isExploring && busy.expedition) {
    const exp = busy.expedition;
    const mapDef = V14_EXPLORER_MAP_BY_ID[exp.map_id];
    const expPetRow = details.allPets.find((p) => String(p.pet_id) === String(exp.pet_id));
    const isStillMain = Boolean(expPetRow?.is_active);
    canClaim = now.getTime() >= new Date(exp.ends_at).getTime();
    activeBlock = [
      `${uiEm('ui_compass_dir')} **ĐANG KHÁM PHÁ:** **${mapDef?.name || exp.map_id}** *(${mapDef?.difficulty || ''} • Mốc ${exp.duration_hours} giờ)*`,
      `• **Linh Thú Xuất Hành:** ${resolveExplorerPetIcon(expPetRow || exp)} **${exp.pet_name}** (${isStillMain ? `${uiEm('ui_warn')} Pet Chính đang khóa chiến đấu` : 'Pet Phụ • Đang khám phá'})`,
      progress.line,
    ].join('\n');
  }

  const uiVariant = !busy.isExploring
    ? 'idle'
    : canClaim
      ? 'claimable'
      : 'exploring_locked';

  const injuredBlock = injuredPets.length > 0
    ? `\n${uiEm('ui_heal_band')} **Linh Thú Độc Nhất Trọng Thương (${injuredPets.length}):** ${injuredPets.map((p) => `${resolveExplorerPetIcon(p)} **${p.pet_name}**`).join(', ')} — dùng ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ** *(đang có ×${foodCounts.explorer_revive_elixir || 0})* để hồi sinh!`
    : '';

  const absCharmPct = Number((Number(getRuntimeConfig('explorer').absStoneCharmChance ?? 0.25) * 100).toFixed(2));
  const charmLine = absCharmRuns > 0
    ? `• ${em('abs_enchant_charm')} **Bùa Đá Tuyệt Ấn Đang Bật:** \`${absCharmPct}%\` rơi Đá Tuyệt Ấn *(còn **${absCharmRuns}** chuyến)*`
    : '';

  const foodBlock = [
    `• **Lương Thảo & Dược Phẩm:**`,
    `\u00A0\u00A0↳ ${em('food_survival_pill')} **Đan Hộ Mệnh:** \`×${foodCounts.food_survival_pill || 0}\``,
    `\u00A0\u00A0↳ ${em('food_yield_tea')} **Trà Bội Thu:** \`×${foodCounts.food_yield_tea || 0}\``,
    `\u00A0\u00A0↳ ${em('food_speed_fruit')} **Quả Tốc Hành:** \`×${foodCounts.food_speed_fruit || 0}\``,
    `\u00A0\u00A0↳ ${em('dish_hoang_kim_ca_nuong')} **Cá Nướng Hoàng Kim:** \`×${foodCounts.dish_hoang_kim_ca_nuong || 0}\` *(Tiên Trù \`/cauca\`)*`,
    `\u00A0\u00A0↳ ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ:** \`×${foodCounts.explorer_revive_elixir || 0}\``,
  ].join('\n');

  const desc = [
    activeBlock,
    '',
    `**${uiEm('ui_backpack_inv')} Đội Hình Khám Phá Hiện Tại (Bộ ${details.activeSlot} — Đồng bộ \`/inv\`):**`,
    `• **Linh Thú:** ${petLine}`,
    `• **Pháp Bảo (3 ô):**\n${eqBlock}`,
    `• **Linh Vực:** ${domLine}`,
    `• **Tổng Lực Chiến Đội Hình:** **${details.power.toLocaleString('vi-VN')} Lực**`,
    foodBlock,
    charmLine,
    injuredBlock,
  ].filter(Boolean).join('\n');

  return {
    success: true,
    is_exploring: busy.isExploring,
    can_claim: canClaim,
    progress_pct: progress.pct,
    progress_bar: progress.bar,
    ui_variant: uiVariant,
    active_loadout_slot: details.activeSlot,
    abs_enchant_charm_runs: absCharmRuns,
    has_saved_loadout: details.hasSavedLoadout,
    injured_count: injuredPets.length,
    loadout_power: details.power,
    map_image_url: EXPLORER_MAP_CDN_URL || publicAssetUrl('assets/maps/explorer_world_map_v14.webp'),
    title: `${em('explorer_world_map_v14')} TRUNG TÂM KHÁM PHÁ ĐẠI LỤC CỬU CHÂU (/explorer)`,
    description: desc,
    message: desc,
  };
}

export async function switchExplorerLoadoutSlot(userId, rawSlot, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI LOADOUT`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  const targetSlot = Number(rawSlot) || 1;
  const { switchLoadout } = await import('./loadoutService.js');
  const sw = await switchLoadout(cleanId, targetSlot, { ...opts, skipInventoryView: true });
  if (!sw?.success) {
    return explorerError(
      sw?.status || 400,
      sw?.error || 'LOADOUT_SWITCH_FAILED',
      `${uiEm('ui_warn')} KHÔNG THỂ ĐỔI BỘ KHÁM PHÁ`,
      sw?.message || 'Không thể chuyển bộ trang bị lúc này.',
    );
  }
  const hub = await getExplorerHub(cleanId, opts);
  if (hub && sw.bannerText) {
    const bannerPrefix = `${em('su_sparkle')} ${sw.bannerText}\n\n`;
    hub.bannerText = sw.bannerText;
    hub.description = `${bannerPrefix}${hub.description || ''}`;
    hub.message = `${bannerPrefix}${hub.message || ''}`;
  }
  return hub;
}

/**
 * Hiển thị danh sách Pet / Vũ Khí / Bảo Ngọc / Chiến Hồn / Linh Vực hiện có để chỉnh Loadout qua Dropdown.
 */
export async function getExplorerLoadoutEditor(userId, rawTab = 'pet') {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI LOADOUT`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  const tab = String(rawTab || 'pet').trim().toLowerCase();
  const details = await resolveUserLoadoutDetails(cleanId);
  let items = [];
  let heading = '';

  if (tab === 'pet') {
    heading = 'CHỌN LINH THÚ KHÁM PHÁ (Chính hoặc Phụ)';
    items = details.allPets.slice(0, 15).map((p, idx) => {
      const petPower = computeExplorerLoadoutPower(p, [], null, details.buffContext);
      return {
        slot: idx + 1,
        id: String(p.pet_id),
        label: `#${idx + 1} ${p.pet_name} (Lv.${p.level} • ${p.star}★ • ${p.is_active ? 'Chính' : 'Phụ'})`,
        line: `• **#${idx + 1}** ${resolveExplorerPetIcon(p)} **${p.pet_name}** *(Lv.${p.level} • ${p.star}★ • ${petPower.toLocaleString('vi-VN')} Lực • ${p.is_active ? 'Pet Chính' : 'Pet Phụ'}${p.status !== 'ready' ? ` • ${uiEm('ui_warn')} ${p.status}` : ''})*`,
      };
    });
  } else if (['weapon', 'gem', 'soul'].includes(tab)) {
    const typeLabel = tab === 'weapon' ? 'VŨ KHÍ' : tab === 'gem' ? 'BẢO NGỌC' : 'CHIẾN HỒN';
    heading = `CHỌN ${typeLabel} CHO LOADOUT KHÁM PHÁ`;
    const activePetType = details.chosenPet?.pet_type || null;
    const filtered = details.allEquip.filter((e) => EQUIPMENT_BY_ID[e.item_id]?.item_type === tab).slice(0, 15);
    items = filtered.map((e, idx) => {
      const view = resolveExplorerEquipView(e, activePetType);
      const protectTag = view.isSig
        ? ' • Cứu Cực — Không Mất'
        : (view.def?.is_unique ? ' • Độc Nhất — Không Mất' : '');
      return {
        slot: idx + 1,
        id: e.item_id,
        label: `#${idx + 1} ${view.displayName}${view.sigTag} (${e.enchant_grade})`,
        line: `• **#${idx + 1}** ${view.icon} ${gradeEmoji(e.enchant_grade)} **${view.displayName}**${view.sigTag} *(${view.rarityLabel}${protectTag})*`,
      };
    });
  } else {
    heading = 'CHỌN LINH VỰC CHO LOADOUT KHÁM PHÁ';
    const filtered = details.allDomains.filter((d) => d.entity_kind === 'domain').slice(0, 15);
    items = filtered.map((d, idx) => {
      const def = DOMAIN_BY_ID[d.entity_id];
      return {
        slot: idx + 1,
        id: d.entity_id,
        label: `#${idx + 1} ${def?.name || d.entity_id}`,
        line: `• **#${idx + 1}** ${domainEmoji(d.entity_id)} **${def?.name || d.entity_id}** *(${def?.element || ''} • ${def?.rarity || ''})*`,
      };
    });
  }

  return {
    success: true,
    tab,
    title: `${uiEm('ui_backpack_inv')} ${heading}`,
    description: [
      `Chọn số **#1 → #${Math.max(1, items.length)}** ở Dropdown bên dưới (hoặc chọn **0** để tháo ô này):`,
      '',
      ...(items.length > 0 ? items.map((i) => i.line) : ['• Kho hiện chưa có mục nào thuộc nhóm này.']),
    ].join('\n'),
    items,
  };
}

/**
 * Lưu 1 ô trong Loadout Khám Phá (hỗ trợ cả slot số #1..#15 lẫn ID trực tiếp).
 */
export async function saveExplorerLoadout(userId, patch = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI LOADOUT`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  const { withLoadoutLock } = await import('./loadoutService.js');
  return withLoadoutLock(cleanId, () => withExplorerLock(cleanId, async () => {
    const busy = await getUserBusyExplorationAssets(cleanId);
    if (busy.isExploring) {
      return explorerError(
        400,
        'EXPEDITION_IN_PROGRESS',
        `${uiEm('ui_clock_timer')} KHÔNG THỂ SỬA LOADOUT LÚC NÀY`,
        'Đang có chuyến khám phá đang diễn ra! Hãy chờ hoàn thành và nhận quà rồi mới chỉnh sửa Loadout.',
      );
    }

    const details = await resolveUserLoadoutDetails(cleanId);
    const cur = details.loadoutRow || {};

    let nextPetId = details.hasSavedLoadout ? (cur.pet_id || null) : (details.chosenPet ? String(details.chosenPet.pet_id) : null);
    let nextWeapon = details.hasSavedLoadout ? (cur.weapon_id || null) : (details.weapon?.item_id || null);
    let nextGem = details.hasSavedLoadout ? (cur.gem_id || null) : (details.gem?.item_id || null);
    let nextSoul = details.hasSavedLoadout ? (cur.soul_id || null) : (details.soul?.item_id || null);
    let nextDomain = details.hasSavedLoadout ? (cur.domain_id || null) : (details.domain?.entity_id || null);

    // Resolve slot index or explicit ID
    if (patch.slotType && patch.slotValue !== undefined) {
      const t = String(patch.slotType).toLowerCase();
      const v = String(patch.slotValue).trim();
      if (v === '0' || v === 'none' || v === 'clear') {
        if (t === 'weapon') nextWeapon = null;
        if (t === 'gem') nextGem = null;
        if (t === 'soul') nextSoul = null;
        if (t === 'domain') nextDomain = null;
      } else {
        const editor = await getExplorerLoadoutEditor(cleanId, t);
        const picked = /^\d{1,2}$/.test(v)
          ? editor.items[parseInt(v, 10) - 1]
          : editor.items.find((it) => String(it.id) === v);
        if (!picked) {
          return explorerError(404, 'LOADOUT_ITEM_NOT_FOUND', `${uiEm('ui_warn')} KHÔNG TÌM THẤY MỤC`, `Không tìm thấy mục '${v}' trong kho ${t}.`);
        }
        if (t === 'pet') nextPetId = String(picked.id);
        if (t === 'weapon') nextWeapon = String(picked.id);
        if (t === 'gem') nextGem = String(picked.id);
        if (t === 'soul') nextSoul = String(picked.id);
        if (t === 'domain') nextDomain = String(picked.id);
      }
    }

    if (patch.petId !== undefined) nextPetId = patch.petId ? String(patch.petId) : null;
    if (patch.weaponId !== undefined) nextWeapon = patch.weaponId || null;
    if (patch.gemId !== undefined) nextGem = patch.gemId || null;
    if (patch.soulId !== undefined) nextSoul = patch.soulId || null;
    if (patch.domainId !== undefined) nextDomain = patch.domainId || null;

    // Validate ownership
    if (nextPetId) {
      const petObj = details.allPets.find((p) => String(p.pet_id) === String(nextPetId) || p.pet_type === String(nextPetId));
      if (!petObj) return explorerError(404, 'PET_NOT_OWNED', `${uiEm('ui_warn')} CHƯA SỞ HỮU LINH THÚ`, 'Bạn không sở hữu Linh Thú này!');
      if (petObj.status === 'injured') {
        return explorerError(
          400,
          'PET_INJURED',
          `${uiEm('ui_heal_band')} LINH THÚ ĐANG TRỌNG THƯƠNG`,
          `Linh Thú **${petObj.pet_name}** đang bị Trọng Thương — cần dùng Cửu Chuyển Hoàn Hồn Lộ để hồi sinh trước!`,
        );
      }
      nextPetId = String(petObj.pet_id);
    }

    for (const [idVal, expectedType] of [[nextWeapon, 'weapon'], [nextGem, 'gem'], [nextSoul, 'soul']]) {
      if (!idVal) continue;
      const owned = details.allEquip.find((e) => e.item_id === idVal && EQUIPMENT_BY_ID[e.item_id]?.item_type === expectedType);
      if (!owned) return explorerError(404, 'EQUIP_NOT_OWNED', `${uiEm('ui_warn')} CHƯA SỞ HỮU PHÁP BẢO`, `Bạn không sở hữu Pháp Bảo \`${idVal}\` đúng loại ${expectedType}!`);
    }
    if (nextDomain) {
      const ownedDom = details.allDomains.find((d) => d.entity_kind === 'domain' && d.entity_id === nextDomain);
      if (!ownedDom) return explorerError(404, 'DOMAIN_NOT_OWNED', `${uiEm('ui_warn')} CHƯA SỞ HỮU LINH VỰC`, `Bạn không sở hữu Linh Vực \`${nextDomain}\`!`);
    }

    const activeSlot = [1, 2, 3].includes(Number(details.activeSlot)) ? Number(details.activeSlot) : 1;
    const pickedPetObj = details.allPets.find((p) => String(p.pet_id) === String(nextPetId)) || null;
    const nowIso = new Date().toISOString();

    await supabase.from('user_loadouts').upsert({
      user_id: cleanId,
      slot_index: activeSlot,
      pet_id: nextPetId,
      pet_type: pickedPetObj?.pet_type || null,
      weapon_id: nextWeapon,
      gem_id: nextGem,
      soul_id: nextSoul,
      domain_id: nextDomain,
      sense_id: details.sense?.entity_id || null,
      realm_id: details.realm?.entity_id || null,
      is_initialized: true,
      updated_at: nowIso,
    }, { onConflict: 'user_id,slot_index' });

    // Đồng bộ trực tiếp vào trang bị hiện tại của Bộ đang active để tránh ghi đè ngược khi /inv hoặc /equip lưu bộ
    if (pickedPetObj) {
      const prevActive = details.allPets.find((p) => p.is_active);
      if (prevActive && String(prevActive.pet_id) !== String(pickedPetObj.pet_id)) {
        await onActivePetOrPowerChanged(cleanId, { previousActivePetId: prevActive.pet_id });
      }
      await supabase.from('user_pets').update({ is_active: false }).eq('user_id', cleanId);
      await supabase.from('user_pets').update({ is_active: true }).eq('pet_id', pickedPetObj.pet_id);
      await onActivePetOrPowerChanged(cleanId, { newActivePetId: pickedPetObj.pet_id, skipOutgoingSettle: true });
    }
    const targetPetType = pickedPetObj?.pet_type || details.chosenPet?.pet_type || 'hoa_thach_nham_nham';
    await supabase.from('user_pet_items').update({ equipped_to_pet: null, slot: null }).eq('user_id', cleanId);
    for (const [slotName, eqId] of [['weapon', nextWeapon], ['gem', nextGem], ['soul', nextSoul]]) {
      if (!eqId) continue;
      await supabase
        .from('user_pet_items')
        .update({ equipped_to_pet: targetPetType, slot: slotName })
        .eq('user_id', cleanId)
        .eq('item_id', eqId);
    }
    await supabase
      .from('user_domains')
      .update({ is_equipped: false, updated_at: nowIso })
      .eq('user_id', cleanId)
      .eq('entity_kind', 'domain')
      .eq('is_equipped', true);
    if (nextDomain) {
      await supabase
        .from('user_domains')
        .update({ is_equipped: true, updated_at: nowIso })
        .eq('user_id', cleanId)
        .eq('entity_kind', 'domain')
        .eq('entity_id', nextDomain);
    }
    import('./inventoryService.js')
      .then((m) => m.invalidateInventoryCache?.(cleanId))
      .catch(() => {});

    const hub = await getExplorerHub(cleanId);
    const updatedMsg = [
      `${uiEm('ui_check')} **Đã cập nhật Loadout Khám Phá (Bộ ${activeSlot}) thành công!**`,
      `-> *Dùng các nút **[Bộ 1] [Bộ 2] [Bộ 3]** ở bảng chính (đã đồng bộ với \`/inv\`) hoặc bấm **[Xuất Phát Khám Phá]** để lên đường!*`,
      '',
      hub.description,
    ].join('\n');

    return {
      ...hub,
      saved: true,
      title: `${uiEm('ui_check')} ĐÃ CẬP NHẬT LOADOUT KHÁM PHÁ`,
      description: updatedMsg,
      message: updatedMsg,
    };
  }));
}

async function getFoodShopPrice(userId, foodId) {
  const foodDef = V14_CONSUMABLES.find((c) => c.item_id === foodId);
  const basePrice = Number(foodDef?.shop_price || 200);
  const { data: userRow } = await supabase
    .from('users')
    .select('level, linh_thach')
    .eq('user_id', userId)
    .maybeSingle();
  const roleBuffs = await computeRoleBuffTotals(userId, Number(userRow?.level || 1));
  const discountPct = Number(roleBuffs?.shopDiscountPct || 0);
  const finalPrice = Math.max(1, Math.round(basePrice * (1 - discountPct / 100)));
  return {
    foodDef,
    basePrice,
    finalPrice,
    discountPct,
    userLt: Number(userRow?.linh_thach || 0),
  };
}

/**
 * Luồng chọn từng bước khi Xuất Phát:
 * step = 'duration' (chọn 2/3/6/12h -> hiện bảng 12 Địa Danh kèm tỉ lệ sống sót dự kiến)
 * step = 'map' (chọn 1 trong 12 Địa Danh -> hiện bảng chọn Thức Ăn + nút Xác Nhận Xuất Phát)
 * step = 'food' (chọn Thức Ăn -> kiểm tra túi đồ, không cho dùng miễn phí nếu = 0; gợi ý Mua & Dùng Ngay)
 */
export async function selectExplorerPlanStep(userId, step, rawValue) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI KHÁM PHÁ`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  const [details, { data: availDrops }] = await Promise.all([
    resolveUserLoadoutDetails(cleanId),
    supabase
      .from('explorer_map_drops')
      .select('map_id, min_duration_hours')
      .eq('status', 'available')
      .neq('dropped_by_user_id', cleanId),
  ]);

  if (step === 'duration') {
    const hrs = parseInt(String(rawValue || '2'), 10);
    const validHrs = VALID_EXPLORER_DURATIONS.includes(hrs) ? hrs : 2;
    await saveUiState(cleanId, { selected_duration: validHrs });

    const mapLines = V14_EXPLORER_MAPS.map((m) => {
      const terrain = evaluateExplorerTerrainBonus(m, details.chosenPet, details.domain);
      const surv = computeExplorerSurvival(details.power, m.recommended_power, null, terrain.survivalBonus, (details.buffContext?.bondSurvivePct || 0) / 100);
      const dropCnt = (availDrops || []).filter((d) => d.map_id === m.map_id && Number(d.min_duration_hours) <= validHrs).length;
      const dropHint = dropCnt > 0 ? ` • ${uiEm('ui_gift_box')} **${dropCnt} đồ rơi!**` : '';
      const terrainSurvPct = Number((terrain.survivalBonus * 100).toFixed(2));
      const terrainYieldPct = Number((terrain.yieldBonus * 100).toFixed(2));
      const terrainHint = terrain.active ? ` • ${em('su_sparkle')} **Thuận Hệ (${terrain.matchedElements.join('/')}: +${terrainSurvPct}% sống/+${terrainYieldPct}% LT)**` : '';
      const survLabel = surv.tooWeak ? `Sống: **0%** ${uiEm('ui_skull_ko')}` : `Sống: **${surv.survivalPct}%**`;
      return `• **#${m.order} ${m.name}** *(${m.difficulty} • ${(m.recommended_power / 1000).toLocaleString('vi-VN')}k • Hệ ${m.favored_elements.join('/')})* — ${survLabel}${terrainHint}${dropHint}`;
    });

    const cfg = getRuntimeConfig('explorer');
    const minLtHr = Number(cfg.baseLtPerHourMin ?? EXPLORER_BASE_LT_PER_HOUR_MIN);
    const maxLtHr = Math.max(minLtHr, Number(cfg.baseLtPerHourMax ?? EXPLORER_BASE_LT_PER_HOUR_MAX));
    const absBasePct = Number((Number(cfg.absStoneBaseChance ?? 0.05) * 100).toFixed(2));
    return {
      success: true,
      step: 'choose_map',
      selected_duration: validHrs,
      map_image_url: EXPLORER_MAP_CDN_URL || publicAssetUrl('assets/maps/explorer_world_map_v14.webp'),
      title: `${em('explorer_world_map_v14')} BƯỚC 2/3 — CHỌN ĐỊA DANH KHÁM PHÁ (MỐC ${validHrs} GIỜ)`,
      description: [
        `• **Đội Hình:** ${details.chosenPet ? `${resolveExplorerPetIcon(details.chosenPet)} **${details.chosenPet.pet_name}**` : '*Chưa chọn*'} — **${details.power.toLocaleString('vi-VN')} Lực**`,
        `• Chọn 1 trong **12 Địa Danh** ở Dropdown bên dưới *(quà cơ bản ~${(validHrs * minLtHr).toLocaleString('vi-VN')}–${(validHrs * maxLtHr).toLocaleString('vi-VN')} LT × hệ số map + cơ hội rơi ${em('enchant_stone_absolute')} ${absBasePct}%)*:`,
        '',
        ...mapLines,
      ].join('\n'),
    };
  }

  if (step === 'map') {
    const raw = String(rawValue || '').trim();
    const mapDef = V14_EXPLORER_MAP_BY_ID[raw] || V14_EXPLORER_MAPS[parseInt(raw, 10) - 1] || null;
    if (!mapDef) return explorerError(404, 'MAP_NOT_FOUND', `${uiEm('ui_warn')} KHÔNG TÌM THẤY ĐỊA DANH`, 'Địa danh không hợp lệ!');

    const [ui, { data: invFoods }] = await Promise.all([
      saveUiState(cleanId, { selected_map_id: mapDef.map_id, selected_food_id: null }),
      supabase
        .from('user_inventory')
        .select('item_id, quantity')
        .eq('user_id', cleanId)
        .in('item_id', ['food_survival_pill', 'food_yield_tea', 'food_speed_fruit', 'dish_hoang_kim_ca_nuong']),
    ]);
    const fc = Object.fromEntries((invFoods || []).map((r) => [r.item_id, Number(r.quantity || 0)]));
    const hrs = Number(ui.selected_duration || 2);
    const terrain = evaluateExplorerTerrainBonus(mapDef, details.chosenPet, details.domain);
    const bondSurv = (details.buffContext?.bondSurvivePct || 0) / 100;
    const survBase = computeExplorerSurvival(details.power, mapDef.recommended_power, null, terrain.survivalBonus, bondSurv);
    const survFoodA = computeExplorerSurvival(details.power, mapDef.recommended_power, 'food_survival_pill', terrain.survivalBonus, bondSurv);
    const terrainLine = terrain.active
      ? `• **Thuận Hệ Địa Hình:** ${em('su_sparkle')} **Đang Kích Hoạt (${terrain.matchedElements.join(', ')})** — Cộng **+6% Sống Sót & +10% Linh Thạch**!`
      : `• **Hệ Địa Hình Thuận Lợi:** \`${(mapDef.favored_elements || []).join(' • ')}\` *(khớp Hệ Pet/Linh Vực để nhận +6% Sống & +10% LT)*`;

    return {
      success: true,
      step: 'choose_food',
      selected_duration: hrs,
      selected_map_id: mapDef.map_id,
      title: `${uiEm('ui_compass_dir')} BƯỚC 3/3 — XÁC NHẬN XUẤT PHÁT: ${mapDef.name.toUpperCase()}`,
      description: [
        `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(${mapDef.difficulty} • Yêu cầu ${mapDef.recommended_power.toLocaleString('vi-VN')} Lực • Hệ số ×${mapDef.reward_multiplier})*`,
        terrainLine,
        `• **Thời Gian:** **${hrs} giờ** *(dùng ${em('food_speed_fruit')} giảm còn **${(hrs * 0.75).toFixed(2)} giờ**)*`,
        survBase.tooWeak
          ? `• **Tỉ Lệ Sống Sót Dự Kiến:** **0%** ${uiEm('ui_skull_ko')} *(Lực chiến thua từ 2× trở lên — chắc chắn tử nạn, ${em('food_survival_pill')} không thể cứu!)*`
          : `• **Tỉ Lệ Sống Sót Dự Kiến:** **${survBase.survivalPct}%** *(dùng ${em('food_survival_pill')} tăng lên **${survFoodA.survivalPct}%**)*`,
        `• **Thức Ăn Trong Túi:** ${em('food_survival_pill')}×${fc.food_survival_pill || 0} *(180 LT)* | ${em('food_yield_tea')}×${fc.food_yield_tea || 0} *(220 LT)* | ${em('food_speed_fruit')}×${fc.food_speed_fruit || 0} *(250 LT)* | ${em('dish_hoang_kim_ca_nuong')}×${fc.dish_hoang_kim_ca_nuong || 0} *(/cauca)*`,
        `• **Cảnh Báo Nguy Hiểm:** Nếu tử nạn, Pet không Độc Nhất sẽ **mất vĩnh viễn** và Pháp Bảo không Độc Nhất sẽ **rớt lại trên bản đồ**!`,
        '',
        `Chọn **Thức Ăn Khám Phá** ở Dropdown bên dưới (tùy chọn; nếu chưa có có thể mua trực tiếp!) rồi bấm **[${em('crash_fly')} Xác Nhận Xuất Phát]**!`,
      ].join('\n'),
    };
  }

  // step === 'food'
  const foodId = rawValue && rawValue !== 'none' && EXPLORER_FOOD_EFFECTS[rawValue] ? rawValue : null;
  if (foodId) {
    const { data: invRow } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanId)
      .eq('item_id', foodId)
      .maybeSingle();
    const ownedQty = Number(invRow?.quantity || 0);

    if (ownedQty < 1) {
      if (EXPLORER_FOOD_EFFECTS[foodId]?.craftOnly) {
        const ui = await saveUiState(cleanId, { selected_food_id: null, pending_food_id: null });
        const mapDef = V14_EXPLORER_MAP_BY_ID[ui.selected_map_id] || V14_EXPLORER_MAPS[0];
        return {
          success: true,
          step: 'food_craft_only',
          needs_buy: false,
          craft_only: true,
          has_food: false,
          selected_food_id: null,
          selected_map_id: mapDef.map_id,
          selected_duration: Number(ui.selected_duration || 2),
          title: `${em(foodId)} CHƯA SỞ HỮU CÁ NƯỚNG HOÀNG KIM`,
          description: [
            `• Trong túi của bạn hiện đang có ${em(foodId)} **Cá Nướng Hoàng Kim ×0**!`,
            `• **Công Dụng:** ${EXPLORER_FOOD_EFFECTS[foodId].label}`,
            `• **Nguồn Chế Biến:** Chế biến trực tiếp từ cá tươi tại **Tiên Trù \`/cauca\`** *(không bán bằng Linh Thạch)*.`,
            '',
            `Hãy ghé \`/cauca\` chế biến hoặc chọn loại lương thảo khác / bấm **[Xuất Phát Không Thức Ăn]**!`,
          ].join('\n'),
        };
      }
      // Tuyệt đối không cho dùng miễn phí nếu chưa có trong túi! Lưu pending_food_id để nút Mua & Dùng Ngay dùng lại
      const ui = await saveUiState(cleanId, { selected_food_id: null, pending_food_id: foodId });
      const mapDef = V14_EXPLORER_MAP_BY_ID[ui.selected_map_id] || V14_EXPLORER_MAPS[0];
      const { foodDef, finalPrice, discountPct, userLt } = await getFoodShopPrice(cleanId, foodId);
      const ltIcon = em('su_linhthach');
      return {
        success: true,
        step: 'food_needs_buy',
        needs_buy: true,
        has_food: false,
        pending_food_id: foodId,
        food_price: finalPrice,
        user_lt: userLt,
        selected_food_id: null,
        selected_map_id: mapDef.map_id,
        selected_duration: Number(ui.selected_duration || 2),
        title: `${em(foodId)} CHƯA SỞ HỮU ${String(foodDef?.name || foodId).toUpperCase()}`,
        description: [
          `• Trong túi của bạn hiện đang có ${em(foodId)} **${foodDef?.name || foodId} ×0** — không thể dùng miễn phí!`,
          `• **Công Dụng:** ${EXPLORER_FOOD_EFFECTS[foodId].label}`,
          `• **Giá Mua 1 Phần:** **${finalPrice.toLocaleString('vi-VN')}** ${ltIcon}${discountPct > 0 ? ` *(đã giảm -${discountPct}% Role)*` : ''} • **Số Dư Của Bạn:** **${userLt.toLocaleString('vi-VN')}** ${ltIcon}`,
          '',
          `Bấm **[Mua & Dùng Ngay]** bên dưới để mua luôn từ Linh Thạch của bạn (hoặc mua số lượng lớn ở \`/shop\`), hoặc bấm **[Xuất Phát Không Thức Ăn]**!`,
        ].join('\n'),
      };
    }

    const ui = await saveUiState(cleanId, { selected_food_id: foodId });
    const mapDef = V14_EXPLORER_MAP_BY_ID[ui.selected_map_id] || V14_EXPLORER_MAPS[0];
    const hrs = Number(ui.selected_duration || 2);
    const terrain = evaluateExplorerTerrainBonus(mapDef, details.chosenPet, details.domain);
    const surv = computeExplorerSurvival(details.power, mapDef.recommended_power, foodId, terrain.survivalBonus, (details.buffContext?.bondSurvivePct || 0) / 100);
    const effHours = foodId === 'food_speed_fruit' ? +(hrs * 0.75).toFixed(2) : hrs;

    return {
      success: true,
      step: 'ready_launch',
      needs_buy: false,
      has_food: true,
      owned_qty: ownedQty,
      selected_duration: hrs,
      selected_map_id: mapDef.map_id,
      selected_food_id: foodId,
      title: `${em('crash_fly')} SẴN SÀNG XUẤT PHÁT — ${mapDef.name.toUpperCase()}`,
      description: [
        `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(${mapDef.difficulty})*`,
        terrain.active ? `• **Thuận Hệ Địa Hình (${terrain.matchedElements.join('/')}):** **+6% Sống Sót • +10% LT**` : '',
        `• **Thời Gian Thực Tế:** **${effHours} giờ** *(Mốc thưởng ${hrs} giờ)*`,
        `• **Thức Ăn Mang Theo:** ${em(foodId)} **${EXPLORER_FOOD_EFFECTS[foodId].label}** *(đang có ×${ownedQty} — tiêu hao ×1)*`,
        `• **Tỉ Lệ Sống Sót Cuối:** **${surv.survivalPct}%** (Tử vong: ${surv.deathPct}%)${formatSurvivalSuffix(surv)}`,
        '',
        `Bấm **[${em('crash_fly')} Xác Nhận Xuất Phát]** để đưa Linh Thú lên đường ngay!`,
      ].filter(Boolean).join('\n'),
    };
  }

  const ui = await saveUiState(cleanId, { selected_food_id: null });
  const mapDef = V14_EXPLORER_MAP_BY_ID[ui.selected_map_id] || V14_EXPLORER_MAPS[0];
  const hrs = Number(ui.selected_duration || 2);
  const terrain = evaluateExplorerTerrainBonus(mapDef, details.chosenPet, details.domain);
  const surv = computeExplorerSurvival(details.power, mapDef.recommended_power, null, terrain.survivalBonus, (details.buffContext?.bondSurvivePct || 0) / 100);

  return {
    success: true,
    step: 'ready_launch',
    needs_buy: false,
    has_food: true,
    selected_duration: hrs,
    selected_map_id: mapDef.map_id,
    selected_food_id: null,
    title: `${em('crash_fly')} SẴN SÀNG XUẤT PHÁT — ${mapDef.name.toUpperCase()}`,
    description: [
      `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(${mapDef.difficulty})*`,
      terrain.active ? `• **Thuận Hệ Địa Hình (${terrain.matchedElements.join('/')}):** **+6% Sống Sót • +10% LT**` : '',
      `• **Thời Gian Thực Tế:** **${hrs} giờ** *(Mốc thưởng ${hrs} giờ)*`,
      `• **Thức Ăn Mang Theo:** *Không mang thức ăn*`,
      `• **Tỉ Lệ Sống Sót Cuối:** **${surv.survivalPct}%** (Tử vong: ${surv.deathPct}%)${formatSurvivalSuffix(surv)}`,
      '',
      `Bấm **[${em('crash_fly')} Xác Nhận Xuất Phát]** để đưa Linh Thú lên đường ngay!`,
    ].filter(Boolean).join('\n'),
  };
}

/**
 * Mua trực tiếp 1 phần Thức Ăn Khám Phá tại màn hình /explorer và tự động chọn để xuất phát luôn.
 */
export async function buyAndSelectExplorerFood(userId, rawFoodId) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI MUA THỨC ĂN`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  let foodId = String(rawFoodId || '').trim();
  if (!EXPLORER_FOOD_EFFECTS[foodId]) {
    const uiCur = await loadUiState(cleanId);
    const uiPending = String(uiCur?.pending_food_id || '').trim();
    if (EXPLORER_FOOD_EFFECTS[uiPending]) {
      foodId = uiPending;
    } else {
      const { data: uRow } = await supabase.from('users').select('explorer_ui_state').eq('user_id', cleanId).maybeSingle();
      const pendingId = String(uRow?.explorer_ui_state?.pending_food_id || '').trim();
      if (EXPLORER_FOOD_EFFECTS[pendingId]) foodId = pendingId;
    }
  }
  if (!EXPLORER_FOOD_EFFECTS[foodId]) {
    return explorerError(400, 'INVALID_FOOD', `${uiEm('ui_warn')} THỨC ĂN KHÔNG HỢP LỆ`, 'Vui lòng chọn đúng loại thức ăn khám phá trước khi mua.');
  }
  if (EXPLORER_FOOD_EFFECTS[foodId]?.craftOnly) {
    return explorerError(
      400,
      'CRAFT_ONLY_FOOD',
      `${em(foodId)} MÓN ĐẶC SẢN TIÊN TRÙ`,
      `**Cá Nướng Hoàng Kim** chỉ có thể chế biến từ cá tươi tại **Tiên Trù \`/cauca\`**, không bán bằng Linh Thạch!`,
    );
  }

  return withExplorerLock(cleanId, async () => {
    const { foodDef, finalPrice, discountPct, userLt } = await getFoodShopPrice(cleanId, foodId);
    const ltIcon = em('su_linhthach');

    if (userLt < finalPrice) {
      return explorerError(
        400,
        'INSUFFICIENT_LT',
        `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
        `Cần **${finalPrice.toLocaleString('vi-VN')}** ${ltIcon} để mua ${em(foodId)} **${foodDef?.name || foodId}**, nhưng bạn hiện chỉ có **${userLt.toLocaleString('vi-VN')}** ${ltIcon}! Bạn vẫn có thể bấm **[Xuất Phát Không Thức Ăn]**.`,
      );
    }

    const ltRes = finalPrice > 0
      ? await adjustUserLinhThachAtomic(cleanId, -finalPrice, { client: supabase })
      : { ok: true, newBalance: userLt };
    if (!ltRes.ok) {
      return explorerError(
        400,
        'INSUFFICIENT_LT',
        `${uiEm('ui_cross')} KHÔNG ĐỦ LINH THẠCH`,
        `Cần **${finalPrice.toLocaleString('vi-VN')}** ${ltIcon} để mua ${em(foodId)} **${foodDef?.name || foodId}**!`,
      );
    }
    const remainingLt = ltRes.newBalance !== null ? Number(ltRes.newBalance) : Math.max(0, userLt - finalPrice);

    const invRes = await adjustInventoryQtyAtomic(cleanId, foodId, 'consumable', 1, null, { client: supabase });
    if (!invRes.ok) {
      if (finalPrice > 0) await adjustUserLinhThachAtomic(cleanId, finalPrice, { client: supabase }).catch(() => {});
      throw new Error(`Không thể thêm thức ăn khám phá: ${invRes.error}`);
    }
    const { invalidateInventoryCache } = await import('./inventoryService.js');
    await invalidateInventoryCache(cleanId);
    const [ui, details] = await Promise.all([
      saveUiState(cleanId, { selected_food_id: foodId, pending_food_id: null }),
      resolveUserLoadoutDetails(cleanId),
    ]);
    const mapDef = V14_EXPLORER_MAP_BY_ID[ui.selected_map_id] || V14_EXPLORER_MAPS[0];
    const hrs = Number(ui.selected_duration || 2);
    const terrain = evaluateExplorerTerrainBonus(mapDef, details.chosenPet, details.domain);
    const surv = computeExplorerSurvival(details.power, mapDef.recommended_power, foodId, terrain.survivalBonus, (details.buffContext?.bondSurvivePct || 0) / 100);
    const effHours = foodId === 'food_speed_fruit' ? +(hrs * 0.75).toFixed(2) : hrs;

    const desc = [
      `${uiEm('ui_check')} Đã mua **1× ${em(foodId)} ${foodDef?.name || foodId}** với giá **${finalPrice.toLocaleString('vi-VN')}** ${ltIcon}${discountPct > 0 ? ` *(-${discountPct}%)*` : ''} *(Còn **${remainingLt.toLocaleString('vi-VN')}** ${ltIcon})*!`,
      '',
      `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(${mapDef.difficulty})*`,
      `• **Thời Gian Thực Tế:** **${effHours} giờ** *(Mốc thưởng ${hrs} giờ)*`,
      `• **Thức Ăn Mang Theo:** ${em(foodId)} **${EXPLORER_FOOD_EFFECTS[foodId].label}**`,
      `• **Tỉ Lệ Sống Sót Cuối:** **${surv.survivalPct}%** (Tử vong: ${surv.deathPct}%)${formatSurvivalSuffix(surv)}`,
      '',
      `Bấm **[${em('crash_fly')} Xác Nhận Xuất Phát]** để đưa Linh Thú lên đường ngay!`,
    ].join('\n');

    return {
      success: true,
      bought: true,
      selected_food_id: foodId,
      price_paid: finalPrice,
      remaining_lt: remainingLt,
      title: `${em('crash_fly')} ĐÃ MUA & SẴN SÀNG XUẤT PHÁT — ${mapDef.name.toUpperCase()}`,
      description: desc,
      message: desc,
    };
  });
}

/**
 * Khởi chạy chuyến khám phá thực tế: khóa Pet + Pháp Bảo + Linh Vực & trừ Thức Ăn.
 */
export async function startExpedition(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI KHÁM PHÁ`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  return withExplorerLock(cleanId, async () => {
    const [busy, ui] = await Promise.all([
      getUserBusyExplorationAssets(cleanId),
      loadUiState(cleanId),
    ]);
    if (busy.isExploring) {
      return explorerError(
        400,
        'ALREADY_EXPLORING',
        `${uiEm('ui_compass_dir')} ĐANG CÓ CHUYẾN KHÁM PHÁ CHƯA KẾT THÚC`,
        'Bạn đang có một chuyến khám phá đang diễn ra! Hãy hoàn thành và nhận quà trước khi đi chuyến mới.',
      );
    }

    const durationHours = VALID_EXPLORER_DURATIONS.includes(Number(opts.durationHours))
      ? Number(opts.durationHours)
      : (VALID_EXPLORER_DURATIONS.includes(Number(ui.selected_duration)) ? Number(ui.selected_duration) : 2);
    const mapId = opts.mapId || ui.selected_map_id || 'map_01_truc_lam';
    const mapDef = V14_EXPLORER_MAP_BY_ID[mapId];
    if (!mapDef) return explorerError(404, 'MAP_NOT_FOUND', `${uiEm('ui_warn')} CHƯA CHỌN ĐỊA DANH`, 'Chưa chọn địa danh hợp lệ!');

    const foodIdRaw = opts.foodId !== undefined ? opts.foodId : ui.selected_food_id;
    const foodId = foodIdRaw && foodIdRaw !== 'none' && EXPLORER_FOOD_EFFECTS[foodIdRaw] ? foodIdRaw : null;

    const [details, discState] = await Promise.all([
      resolveUserLoadoutDetails(cleanId),
      getActivePetDiscontentState(cleanId).catch(() => null),
    ]);
    const pet = details.chosenPet;
    if (!pet) {
      return explorerError(400, 'NO_PET_FOR_EXPLORER', `${uiEm('ui_warn')} CHƯA CÓ LINH THÚ`, 'Bạn chưa có Linh Thú nào trong kho để đi khám phá!');
    }
    if (pet.status === 'exploring') {
      return explorerError(400, 'PET_BUSY_EXPLORING', `${uiEm('ui_compass_dir')} LINH THÚ ĐANG BẬN`, `Linh Thú **${pet.pet_name}** đang đi khám phá rồi!`);
    }
    const lockedThuTrieuPetId = await getLockedThuTrieuPetId(cleanId, { supabase, failClosed: true });
    if (lockedThuTrieuPetId !== null && String(pet.pet_id) === String(lockedThuTrieuPetId)) {
      return explorerError(
        400,
        'PET_BUSY_THUTRIEU',
        `${em('thutrieu_wave', uiEm('ui_warn'))} LINH THÚ ĐANG BẬN THÚ TRIỀU`,
        `Linh Thú **${pet.pet_name}** đang tham gia phiên \`/thutrieu\`! Hãy hoàn tất hoặc thu hoạch trước khi cử đi khám phá.`,
      );
    }
    if (pet.status === 'injured') {
      return explorerError(
        400,
        'PET_INJURED',
        `${uiEm('ui_heal_band')} LINH THÚ ĐANG TRỌNG THƯƠNG`,
        `Linh Thú **${pet.pet_name}** đang bị Trọng Thương — hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** để hồi sinh trước!`,
      );
    }

    // Chặn 100% Đình Công trước khi tiêu thức ăn / khởi hành /explorer
    if (pet.is_active && discState?.isStrike) {
      return explorerError(
        400,
        'PET_DISCONTENT_STRIKE',
        `${em('pet_wallet_pouch', uiEm('ui_warn'))} LINH THÚ ĐANG ĐÌNH CÔNG (100%)`,
        `Linh Thú chính **${pet.pet_name}** đang **Đình Công (100% Khó Chịu)**! Hãy mở \`/quanli\` dùng **Bồi Thường Khẩn** để hạ \`100% -> 65%\` rồi mới khởi hành.`,
      );
    }

    // Kiểm tra và trừ Thức Ăn nếu người chơi chọn
    if (foodId) {
      const foodDedRes = await adjustInventoryQtyAtomic(cleanId, foodId, 'consumable', -1, null, { client: supabase });
      if (!foodDedRes.ok) {
        return explorerError(
          400,
          'INSUFFICIENT_FOOD',
          `${em(foodId)} THIẾU THỨC ĂN KHÁM PHÁ`,
          `Bạn không có ${em(foodId)} **${EXPLORER_FOOD_EFFECTS[foodId].label}** trong túi! Hãy mua tại \`/shop\` hoặc bấm **[Mua & Dùng Ngay]** trước.`,
        );
      }
    }

    const now = opts.now instanceof Date ? opts.now : new Date();
    const cfg = getRuntimeConfig('explorer');
    const baseTimeReduction = foodId === 'food_speed_fruit'
      ? Number(cfg.foodSpeedReduce ?? EXPLORER_FOOD_EFFECTS[foodId].timeReduction ?? 0.25)
      : (foodId ? Number(EXPLORER_FOOD_EFFECTS[foodId].timeReduction || 0) : 0);
    const snowCreamBuff = await consumeSouvenirBuff(cleanId, 'souvenir_snow_cream', now).catch(() => null);
    const souvReduction = snowCreamBuff ? (Number(snowCreamBuff.discount_pct || 10) / 100) : 0;
    const wishMultipliers = await getActiveWishMultipliers(cleanId, { now, supabase }).catch(() => null);
    const wishReduction = Number(wishMultipliers?.explorerTimeReducePct || 0) / 100;
    const timeReduction = Math.min(0.8, baseTimeReduction + souvReduction + wishReduction);
    const effectiveSeconds = Math.max(60, Math.round(durationHours * 3600 * (1 - timeReduction)));
    const endsAtIso = new Date(now.getTime() + effectiveSeconds * 1000).toISOString();

    const lockedEquipIds = [details.weapon?.item_id, details.gem?.item_id, details.soul?.item_id].filter(Boolean);
    const lockedDomainIds = [details.domain?.entity_id, details.sense?.entity_id, details.realm?.entity_id].filter(Boolean);
    const isUniquePet = Boolean(pet.is_unique || MYTHIC_UNIQUE_PET_TYPES.has(pet.pet_type) || pet.pet_type === 'cuu_vi_hong_ho');

    // Lưu snapshot Loadout, xử lý nhân viên/dạo phố /quanli và hủy trấn giữ Linh Mạch song song trước khi khóa Pet
    const [{ syncActiveLoadoutFromCurrentGear }, { invalidateInventoryCache }, { forfeitUserSpiritVeinsForExplorer }] = await Promise.all([
      import('./loadoutService.js'),
      import('./inventoryService.js'),
      import('./spiritVeinService.js'),
    ]);
    const settlePetForExpedition = async () => {
      if (pet.is_active) {
        await onActivePetOrPowerChanged(cleanId, { previousActivePetId: pet.pet_id, now }).catch(() => {});
      }
      await unassignPetFromStaffIfNeeded(cleanId, pet.pet_id).catch(() => {});
    };
    const [, , cancelledVeins] = await Promise.all([
      syncActiveLoadoutFromCurrentGear(cleanId).catch(() => {}),
      settlePetForExpedition(),
      forfeitUserSpiritVeinsForExplorer(cleanId, now).catch(() => []),
    ]);
    await supabase.from('user_pets').update({ status: 'exploring', last_shopping_settled_at: now.toISOString() }).eq('pet_id', pet.pet_id);
    invalidateInventoryCache(cleanId);

    const { data: exp, error: expErr } = await supabase
      .from('explorer_expeditions')
      .insert({
        user_id: cleanId,
        map_id: mapDef.map_id,
        duration_hours: durationHours,
        effective_seconds: effectiveSeconds,
        food_item_id: foodId,
        pet_id: String(pet.pet_id),
        pet_type: pet.pet_type,
        pet_name: pet.pet_name,
        pet_is_unique: isUniquePet,
        is_main_pet: Boolean(pet.is_active),
        locked_equip_ids: lockedEquipIds,
        locked_domain_ids: lockedDomainIds,
        pet_power: details.power,
        map_power: mapDef.recommended_power,
        started_at: now.toISOString(),
        ends_at: endsAtIso,
        status: 'active',
      })
      .select('*')
      .single();

    if (expErr) {
      await supabase.from('user_pets').update({ status: 'ready' }).eq('pet_id', pet.pet_id);
      if (foodId) {
        await adjustInventoryQtyAtomic(cleanId, foodId, 'consumable', 1, null, { client: supabase }).catch(() => {});
      }
      throw new Error(`Start expedition failed: ${expErr.message}`);
    }

    const terrain = evaluateExplorerTerrainBonus(mapDef, pet, details.domain);
    const surv = computeExplorerSurvival(details.power, mapDef.recommended_power, foodId, terrain.survivalBonus, (details.buffContext?.bondSurvivePct || 0) / 100);
    const mainPetNotice = pet.is_active
      ? `\n${uiEm('ui_warn')} *Bạn đang dùng **Pet Chính** để khám phá — Pet này tạm khóa khỏi PvP/PvE/Tháp/Địa Mạch (bạn có thể dùng \`/linhthu\` đổi sang Pet phụ khác để vẫn chiến đấu bình thường!).*`
      : '';
    const veinForfeitNotice = cancelledVeins.length > 0
      ? `\n${uiEm('ui_warn')} *Đã hủy trấn giữ **${cancelledVeins.map((v) => `Mỏ Hạng ${v.tier_code}`).join(', ')}** bên \`/linhmach\` do xuất phát Khám Phá (giữ nguyên độ Mệt Mỏi hiện có).*`
      : '';

    const durationTags = [
      `Mốc ${durationHours}h`,
      foodId ? `Đã dùng ${em(foodId)}` : null,
      wishReduction > 0 ? `${em('wish_buff_explorer')} Thuận Phong -${Math.round(wishReduction * 100)}% giờ` : null,
    ].filter(Boolean).join(' • ');

    const startDesc = [
      `• **Linh Thú:** ${resolveExplorerPetIcon(pet)} **${pet.pet_name}** (${details.power.toLocaleString('vi-VN')} Lực)`,
      `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(${mapDef.difficulty} • ${mapDef.recommended_power.toLocaleString('vi-VN')} Lực)*`,
      terrain.active ? `• **Thuận Hệ Địa Hình (${terrain.matchedElements.join('/')}):** **+6% Sống Sót • +10% Linh Thạch**` : '',
      `• **Thời Gian:** **${(effectiveSeconds / 3600).toFixed(2)} giờ** *(${durationTags})*`,
      `• **Tỉ Lệ Sống Sót:** **${surv.survivalPct}%**${formatSurvivalSuffix(surv)}`,
      mainPetNotice,
      veinForfeitNotice,
    ].filter(Boolean).join('\n');

    return {
      success: true,
      expedition: exp,
      cancelled_spirit_veins: cancelledVeins,
      survival_pct: surv.survivalPct,
      effective_seconds: effectiveSeconds,
      ends_at: endsAtIso,
      title: `${em('crash_fly')} ĐÃ XUẤT PHÁT KHÁM PHÁ — ${mapDef.name.toUpperCase()}`,
      description: startDesc,
      message: startDesc,
    };
  });
}

async function addInventoryConsumable(userId, itemId, qty) {
  if (!supabase || !userId || !itemId || qty <= 0) {
    return { grantedQty: 0, newQty: 0, capped: false };
  }
  const maxStack = resolveItemMaxStack(itemId);
  if (maxStack !== null) {
    const capRes = await grantInventoryItemCapped(supabase, userId, itemId, qty, {
      category: 'consumable',
      maxStack,
    });
    if (!capRes.ok) {
      throw new Error(`Add inventory consumable failed (${itemId}): ${capRes.error || 'UNKNOWN'}`);
    }
    return capRes;
  }
  const res = await adjustInventoryQtyAtomic(userId, itemId, 'consumable', qty, null, { client: supabase });
  if (!res.ok) {
    throw new Error(`Add inventory consumable failed (${itemId}): ${res.error || 'UNKNOWN'}`);
  }
  return { grantedQty: qty, newQty: res.newQty, capped: false };
}

export async function grantEquipmentPreserveGrade(userId, itemId, grade = 'D', source = 'explorer') {
  try {
    const cleanGrade = normalizeEnchantGrade(grade);
    const gradeOrder = { D: 1, C: 2, B: 3, A: 4, S: 5 };
    const isSalvage = source === 'explorer_salvage';
    const eqDef = EQUIPMENT_BY_ID[itemId];
    const isSigEq = Boolean(eqDef?.is_signature || eqDef?.rarity_key === 'cuu_cuc');
    if (isSigEq && isSalvage) {
      return { ok: false, blocked: true, error: 'SIGNATURE_RELIC_SALVAGE_BLOCKED' };
    }
    const { data: ex, error: readErr } = await supabase
      .from('user_pet_items')
      .select('id, quantity, non_gacha_qty, enchant_grade')
      .eq('user_id', userId)
      .eq('item_id', itemId)
      .maybeSingle();
    if (readErr) {
      return { ok: false, error: readErr };
    }
    if (ex) {
      const bestGrade = (gradeOrder[cleanGrade] || 1) > (gradeOrder[normalizeEnchantGrade(ex.enchant_grade)] || 1)
        ? cleanGrade
        : normalizeEnchantGrade(ex.enchant_grade);
      if (isSigEq) {
        const { error: updErr } = await supabase
          .from('user_pet_items')
          .update({ quantity: 1, enchant_grade: bestGrade })
          .eq('id', ex.id);
        return { ok: !updErr, blocked_duplicate: true, quantity: 1, error: updErr || null };
      }
      const patch = { quantity: Number(ex.quantity || 1) + 1, enchant_grade: bestGrade };
      if (isSalvage) {
        patch.non_gacha_qty = Number(ex.non_gacha_qty || 0) + 1;
      }
      const { error: updErr } = await supabase
        .from('user_pet_items')
        .update(patch)
        .eq('id', ex.id);
      return { ok: !updErr, error: updErr || null };
    }
    const { error: insErr } = await supabase.from('user_pet_items').insert({
      user_id: userId,
      item_id: itemId,
      equipped_to_pet: null,
      slot: null,
      source,
      paid_price: 0,
      enchant_grade: cleanGrade,
      enchant_pity: 0,
      quantity: 1,
      ...(isSalvage ? { non_gacha_qty: 1 } : {}),
    });
    return { ok: !insErr, error: insErr || null };
  } catch (err) {
    return { ok: false, error: err };
  }
}

/**
 * Hoàn tất & Nhận kết quả chuyến khám phá (Sống sót: thưởng LT + đồ + 0.5% Đá Tuyệt Ấn + 0.01% Vũ Khí Thần Thoại + 60% nhặt đồ rơi;
 * Tử vong: mất Pet thường / hôn mê Pet Độc Nhất + rớt cả 3 Pháp Bảo không Độc Nhất lên đúng tọa độ Map!).
 */
export async function claimExpedition(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI NHẬN THƯỞNG`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withExplorerLock(cleanId, async () => {
    const busy = await getUserBusyExplorationAssets(cleanId);
    if (!busy.isExploring || !busy.expedition) {
      return explorerError(
        404,
        'NO_ACTIVE_EXPEDITION',
        `${em('explorer_world_map_v14')} CHƯA CÓ CHUYẾN KHÁM PHÁ NÀO`,
        'Bạn hiện chưa xuất phát chuyến khám phá nào! Hãy chọn **Bộ 1 / Bộ 2 / Bộ 3** rồi bấm **[Xuất Phát Khám Phá]** để đưa Linh Thú lên đường.',
      );
    }

    const exp = busy.expedition;
    const adminOv = exp?.outcome_json && typeof exp.outcome_json === 'object' ? (exp.outcome_json.admin_override || null) : null;
    const mapDef = V14_EXPLORER_MAP_BY_ID[exp.map_id] || V14_EXPLORER_MAPS[0];
    const now = opts.now instanceof Date ? opts.now : new Date();
    const nowIso = now.toISOString();
    if (!opts.forceComplete && !adminOv?.force_complete && now.getTime() < new Date(exp.ends_at).getTime()) {
      const rem = formatDurationLeft(exp.ends_at, now);
      return explorerError(
        400,
        'EXPEDITION_NOT_FINISHED',
        `${uiEm('ui_clock_timer')} CHUYẾN KHÁM PHÁ ĐANG TIẾN HÀNH`,
        `• **Linh Thú:** ${petEmoji(exp.pet_type)} **${exp.pet_name}**\n• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(Mốc ${exp.duration_hours} giờ)*\n• **Thời Gian Còn Lại:** **${rem}**\n\nHãy quay lại nhận quà sau khi chuyến khám phá kết thúc nhé!`,
        { remaining_text: rem },
      );
    }
    const lockedDomainIds = Array.isArray(exp.locked_domain_ids) ? exp.locked_domain_ids : [];
    const terrain = evaluateExplorerTerrainBonus(mapDef, { pet_type: exp.pet_type }, lockedDomainIds);
    // Đọc Buff Thiện Cảm theo đúng `exp.pet_id` (Linh Thú thực sự đi khám phá), KHÔNG lấy Pet đang active nếu đã đổi!
    const useBondInClaim = supabase === _supabase
      || __getSupabaseClientForPetBond() === supabase
      || Boolean(opts.includeBond);
    const expBond = useBondInClaim
      ? await getActivePetBondBuffs(cleanId, { petId: exp.pet_id, client: supabase }).catch(() => null)
      : null;
    const bondSurv = Number(expBond?.buffs?.explorerSurvivePct || 0) / 100;
    const surv = computeExplorerSurvival(exp.pet_power, exp.map_power, exp.food_item_id, terrain.survivalBonus, bondSurv);
    const ovMode = opts.forceOutcome || adminOv?.mode || null;
    const survivalRoll = rng();
    const survived = ovMode === 'survive' ? true : ovMode === 'die' ? false : (survivalRoll < surv.survivalRate);

    const ltIcon = em('su_linhthach');
    const lockedEquipIds = Array.isArray(exp.locked_equip_ids) ? exp.locked_equip_ids : [];

    // Atomic conditional claim BEFORE payouts to prevent duplicate claim races
    const { data: claimedRows, error: claimErr } = await supabase
      .from('explorer_expeditions')
      .update({ status: 'claimed', updated_at: nowIso })
      .eq('expedition_id', exp.expedition_id)
      .eq('status', 'active')
      .select('expedition_id');
    if (claimErr) {
      throw new Error(`Claim expedition failed: ${claimErr.message}`);
    }
    if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
      return explorerError(
        404,
        'NO_ACTIVE_EXPEDITION',
        `${em('explorer_world_map_v14')} CHUYẾN KHÁM PHÁ ĐÃ ĐƯỢC NHẬN THƯỞNG`,
        'Chuyến khám phá này đã được nhận thưởng trước đó rồi!',
      );
    }

    let creditedLt = 0;
    const creditedConsumables = [];

    try {
      if (survived) {
        const cfg = getRuntimeConfig('explorer');

        // 1. Tính Linh Thạch (+5% mới: 210-315 LT/giờ) * giờ * hệ số map * (1 + thức ăn B + Thuận Hệ +10% + Buff Viền/Nền + Role Explorer LT)
        const { data: uRow, error: uReadErr } = await supabase.from('users').select('linh_thach, level, avatar_frame, background_url').eq('user_id', cleanId).maybeSingle();
        if (uReadErr) throw new Error(`Read user failed: ${uReadErr.message}`);
        const cosmeticBuffs = computeCosmeticBuffTotals(uRow?.avatar_frame, uRow?.background_url);
        const fortuneInfo = supabase === _supabase
          ? await getEffectiveLuckAndFortune(cleanId).catch(() => null)
          : null;
        const foodYieldBonus = exp.food_item_id === 'food_yield_tea'
          ? Number(cfg.foodYieldBonus ?? EXPLORER_FOOD_EFFECTS.food_yield_tea.yieldBonus ?? 0.18)
          : (exp.food_item_id ? Number(EXPLORER_FOOD_EFFECTS[exp.food_item_id]?.yieldBonus || 0) : 0);
        const minLtHr = Number(cfg.baseLtPerHourMin ?? EXPLORER_BASE_LT_PER_HOUR_MIN);
        const maxLtHr = Math.max(minLtHr, Number(cfg.baseLtPerHourMax ?? EXPLORER_BASE_LT_PER_HOUR_MAX));
        const basePerHour = minLtHr + rng() * (maxLtHr - minLtHr);
        const bondLtPct = Number(expBond?.buffs?.allSourceLtPct || 0);
        const roleExplorerLtPct = await loadExplorerRoleLtPctSafe(cleanId, { userLevel: uRow?.level, db: supabase, now });
        const naturalEarnedLt = Math.round(exp.duration_hours * basePerHour * mapDef.reward_multiplier * Math.max(0.5, 1 + foodYieldBonus + terrain.yieldBonus + (cosmeticBuffs.ltPct || 0) / 100 + Number(fortuneInfo?.fortuneLtPct || 0) / 100 + bondLtPct / 100 + roleExplorerLtPct / 100));
        const hasCustomLt = adminOv?.custom_lt !== undefined && adminOv?.custom_lt !== null && adminOv?.custom_lt !== '' && Number.isFinite(Number(adminOv.custom_lt));
        const hasBonusLt = adminOv?.bonus_lt !== undefined && adminOv?.bonus_lt !== null && adminOv?.bonus_lt !== '' && Number.isFinite(Number(adminOv.bonus_lt));
        const earnedLt = hasCustomLt
          ? Math.max(0, Math.round(Number(adminOv.custom_lt)))
          : hasBonusLt
            ? Math.max(0, naturalEarnedLt + Math.round(Number(adminOv.bonus_lt)))
            : naturalEarnedLt;

        if (uRow && earnedLt > 0) {
          const ltRes = await adjustUserLinhThachAtomic(cleanId, earnedLt, { client: supabase });
          if (!ltRes.ok) {
            throw new Error(`Grant explorer LT failed: ${ltRes.error || 'UNKNOWN'}`);
          }
          creditedLt = earnedLt;
        }

        // 2. Quà rớt theo mốc thời gian (hỗ trợ extra_items / replace_loot từ admin_override nếu có)
        const bonusRollCount = exp.duration_hours >= 12 ? 5 : exp.duration_hours >= 6 ? 3 : exp.duration_hours >= 3 ? 2 : 1;
        const lootPool = ['enchant_stone', 'pet_star_stone', 'gacha_ticket_equip', 'gacha_ticket_pet', 'gacha_ticket_domain', 'tower_reset_card', 'food_survival_pill', 'food_yield_tea', 'food_speed_fruit'];
        const gainedItems = new Map();
        const replaceLoot = Boolean(adminOv?.replace_loot);
        const bonusLootHitChance = Number(cfg.bonusLootHitChance ?? 0.65);

        if (!replaceLoot) {
          for (let i = 0; i < bonusRollCount; i += 1) {
            if (rng() < bonusLootHitChance) {
              const picked = lootPool[Math.floor(rng() * lootPool.length) % lootPool.length];
              gainedItems.set(picked, (gainedItems.get(picked) || 0) + 1);
            }
          }
        }

        // 3. Đá Khắc Ấn Tuyệt Đối (5% thường, 25% khi bật Bùa Đá Tuyệt Ấn)
        const charmRes = supabase === _supabase
          ? await consumeAbsEnchantCharmRun(cleanId).catch(() => ({ used: false, remaining: 0 }))
          : { used: false, remaining: 0 };
        const absBaseChance = Number(cfg.absStoneBaseChance ?? 0.05);
        const absCharmChance = Number(cfg.absStoneCharmChance ?? 0.25);
        const absChance = charmRes.used ? absCharmChance : absBaseChance;
        let gotAbsoluteStone = !replaceLoot && (opts.forceAbsoluteStone === true || rng() < absChance);
        if (gotAbsoluteStone) {
          gainedItems.set('enchant_stone_absolute', (gainedItems.get('enchant_stone_absolute') || 0) + 1);
        }

        // 3b. Mảnh Tinh Hoa Hỗn Độn (0.5% CỐ ĐỊNH — MIỄN NHIỄM hoàn toàn Luck Potion & /gieoque; KHÔNG rơi evo_crystal)
        const chaosShardChance = Number(cfg.chaosShardChance ?? 0.005);
        let gotChaosShard = !replaceLoot && (opts.forceChaosShard === true || rng() < chaosShardChance);
        if (gotChaosShard) {
          gainedItems.set('chaos_essence_shard', (gainedItems.get('chaos_essence_shard') || 0) + 1);
        }

        // 3c. Thẻ Tự Động Chăm Farm 24h (5%) & Thuốc Nông Trại (55% rơi 1–2 gói)
        const farmAutoCardChance = Number(cfg.farmAutoCardChance ?? 0.05);
        const farmPackChance = Number(cfg.farmPackChance ?? 0.55);
        let gotFarmAutoCard = !replaceLoot && (opts.forceFarmAutoCard === true || rng() < farmAutoCardChance);
        if (gotFarmAutoCard) {
          gainedItems.set('farm_auto_card', (gainedItems.get('farm_auto_card') || 0) + 1);
        }
        if (!replaceLoot && (opts.forceFarmPack === true || rng() < farmPackChance)) {
          const packId = rng() < 0.5 ? 'farm_growth_med' : 'farm_yield_starch';
          const packQty = 1 + Math.floor(rng() * 2);
          gainedItems.set(packId, (gainedItems.get(packId) || 0) + packQty);
        }

        if (adminOv?.extra_items && typeof adminOv.extra_items === 'object') {
          for (const [eid, eqtyRaw] of Object.entries(adminOv.extra_items)) {
            const qty = Math.max(0, Math.floor(Number(eqtyRaw) || 0));
            if (eid && qty > 0) {
              gainedItems.set(eid, (gainedItems.get(eid) || 0) + qty);
              if (eid === 'enchant_stone_absolute') gotAbsoluteStone = true;
              if (eid === 'chaos_essence_shard') gotChaosShard = true;
              if (eid === 'farm_auto_card') gotFarmAutoCard = true;
            }
          }
        }

        const durHours = Number(exp.duration_hours || 0);
        const crossMode = durHours >= 12 ? 'explorer_12h' : (durHours >= 6 ? 'explorer_6h' : null);
        let droppedCrossResetCardId = null;
        let crossResetCardCapped = false;
        if (!replaceLoot && crossMode) {
          const dropRng = typeof opts.dropRng === 'function' ? opts.dropRng : rng;
          droppedCrossResetCardId = rollCrossModeResetCard(crossMode, dropRng);
          if (droppedCrossResetCardId) {
            gainedItems.set(droppedCrossResetCardId, (gainedItems.get(droppedCrossResetCardId) || 0) + 1);
          }
        }

        for (const [iid, qty] of gainedItems.entries()) {
          const capRes = await addInventoryConsumable(cleanId, iid, qty);
          const granted = Number(capRes?.grantedQty || 0);
          if (granted > 0) {
            creditedConsumables.push([iid, granted]);
          }
          if (iid === droppedCrossResetCardId && granted <= 0 && capRes?.capped) {
            crossResetCardCapped = true;
            gainedItems.delete(iid);
          } else if (granted > 0 && granted < qty) {
            gainedItems.set(iid, granted);
          }
        }

        // 4. Trả Pet về trạng thái 'ready' và đồng bộ lại đồng hồ mua sắm tránh tính bù ngày đi /explorer
        const { error: petReadyErr } = await supabase
          .from('user_pets')
          .update({ status: 'ready', last_shopping_settled_at: new Date().toISOString() })
          .eq('pet_id', exp.pet_id);
        if (petReadyErr) {
          throw new Error(`Restore pet status failed: ${petReadyErr.message}`);
        }

        // 5. Vũ Khí Thần Thoại KHÔNG Độc Nhất (0.01%) hoặc Pháp Bảo chỉ định từ admin_override
        let mythicWeaponDrop = null;
        const grantedCustomEquips = [];
        const customEquipList = Array.isArray(adminOv?.grant_equip_ids) ? adminOv.grant_equip_ids : [];
        const mythicWeaponDropChance = Number(cfg.mythicWeaponDropChance ?? 0.0001);
        if (customEquipList.length > 0) {
          for (const ge of customEquipList) {
            const itemDef = EQUIPMENT_BY_ID[ge?.item_id];
            if (!itemDef) continue;
            const cleanGr = normalizeEnchantGrade(ge.enchant_grade || 'C');
            const grRes = await grantEquipmentPreserveGrade(cleanId, itemDef.item_id, cleanGr, 'explorer_drop');
            if (grRes.ok) {
              grantedCustomEquips.push({ item_id: itemDef.item_id, item_name: itemDef.item_name, enchant_grade: cleanGr });
              if (!mythicWeaponDrop) mythicWeaponDrop = itemDef;
            } else {
              console.error(`[Explorer] Failed to grant custom equip (${itemDef.item_id}) for ${cleanId}:`, grRes.error);
            }
          }
        } else if (!replaceLoot && (opts.forceMythicWeapon === true || rng() < mythicWeaponDropChance)) {
          const mythicWeapons = EQUIPMENT_CATALOG.filter((e) => e.item_type === 'weapon' && e.rarity_key === 'mythic' && !e.is_unique && !e.is_exclusive_fuyumi);
          if (mythicWeapons.length > 0) {
            const w = mythicWeapons[Math.floor(rng() * mythicWeapons.length) % mythicWeapons.length];
            const mwRes = await grantEquipmentPreserveGrade(cleanId, w.item_id, 'C', 'explorer_mythic_drop');
            if (mwRes.ok) {
              mythicWeaponDrop = w;
            } else {
              console.error(`[Explorer] Failed to grant mythicWeaponDrop (${w.item_id}) for ${cleanId}:`, mwRes.error);
              mythicWeaponDrop = null;
            }
          }
        }

        // Cấp Linh Vực / Thần Thức / Thần Cảnh nếu có chỉ định trong admin_override
        const grantedDomainNames = [];
        if (Array.isArray(adminOv?.grant_domain_ids)) {
          for (const gd of adminOv.grant_domain_ids) {
            const kind = String(gd?.entity_kind || 'domain');
            const eid = String(gd?.entity_id || '').trim();
            const def = kind === 'sense' ? DIVINE_SENSE_BY_ID[eid] : kind === 'realm' ? DIVINE_REALM_BY_ID[eid] : DOMAIN_BY_ID[eid];
            if (!def) continue;
            const domSource = String(gd?.source || 'explorer_drop');
            const isSalvageDom = domSource === 'explorer_salvage';
            const { data: exDom } = await supabase
              .from('user_domains')
              .select('id, quantity, non_gacha_qty')
              .eq('user_id', cleanId)
              .eq('entity_id', eid)
              .maybeSingle();
            if (exDom) {
              const domPatch = { quantity: Number(exDom.quantity || 1) + 1, updated_at: nowIso };
              if (isSalvageDom) {
                domPatch.non_gacha_qty = Number(exDom.non_gacha_qty || 0) + 1;
              }
              await supabase.from('user_domains').update(domPatch).eq('id', exDom.id);
            } else if (!def.is_unique) {
              await supabase.from('user_domains').insert({
                user_id: cleanId,
                entity_kind: kind,
                entity_id: eid,
                quantity: 1,
                is_equipped: false,
                is_unique: false,
                source: domSource,
                ...(isSalvageDom ? { non_gacha_qty: 1 } : {}),
              });
            }
            grantedDomainNames.push(def.name || def.domain_name || def.sense_name || def.realm_name || eid);
          }
        }

        // 6. Cơ chế nhặt đồ rơi của người trước (60% tỉ lệ nếu đúng map & duration >= min_duration_hours!)
        let salvagedDrop = null;
        if (adminOv?.salvage_drop_id) {
          const { data: pickedRow } = await supabase
            .from('explorer_map_drops')
            .update({ status: 'claimed', claimed_by_user_id: cleanId, claimed_at: nowIso })
            .eq('drop_id', adminOv.salvage_drop_id)
            .eq('status', 'available')
            .select('*')
            .maybeSingle();
          if (pickedRow) {
            const salvRes = await grantEquipmentPreserveGrade(cleanId, pickedRow.item_id, pickedRow.enchant_grade, 'explorer_salvage');
            if (salvRes.ok) {
              salvagedDrop = pickedRow;
            } else {
              console.error(`[Explorer] Failed to grant admin salvagedDrop (${pickedRow.item_id}) for ${cleanId}:`, salvRes.error);
              await Promise.resolve(
                supabase
                  .from('explorer_map_drops')
                  .update({ status: 'available', claimed_by_user_id: null, claimed_at: null })
                  .eq('drop_id', pickedRow.drop_id),
              ).catch(() => {});
              salvagedDrop = null;
            }
          }
        }
        const { data: candidates } = !salvagedDrop ? await supabase
          .from('explorer_map_drops')
          .select('*')
          .eq('map_id', exp.map_id)
          .eq('status', 'available')
          .lte('min_duration_hours', exp.duration_hours)
          .neq('dropped_by_user_id', cleanId)
          .order('dropped_at', { ascending: true })
          .limit(5) : { data: [] };

        const salvageMatchChance = Number(cfg.salvageMatchChance ?? 0.60);
        if (!salvagedDrop && candidates && candidates.length > 0 && (opts.forceSalvage === true || rng() < salvageMatchChance)) {
          for (const cand of candidates) {
            const candDef = EQUIPMENT_BY_ID[cand.item_id];
            if (candDef?.is_signature || candDef?.rarity_key === 'cuu_cuc') continue;
            // Atomic conditional update chống 2 người nhặt trùng 1 món!
            const { data: claimedRow } = await supabase
              .from('explorer_map_drops')
              .update({ status: 'claimed', claimed_by_user_id: cleanId, claimed_at: nowIso })
              .eq('drop_id', cand.drop_id)
              .eq('status', 'available')
              .select('*')
              .maybeSingle();
            if (claimedRow) {
              const salvRes = await grantEquipmentPreserveGrade(cleanId, claimedRow.item_id, claimedRow.enchant_grade, 'explorer_salvage');
              if (salvRes.ok) {
                salvagedDrop = claimedRow;
              } else {
                console.error(`[Explorer] Failed to grant salvagedDrop (${claimedRow.item_id}) for ${cleanId}:`, salvRes.error);
                await Promise.resolve(
                  supabase
                    .from('explorer_map_drops')
                    .update({ status: 'available', claimed_by_user_id: null, claimed_at: null })
                    .eq('drop_id', claimedRow.drop_id),
                ).catch(() => {});
                salvagedDrop = null;
              }
              break;
            }
          }
        }

        const outcome = {
          survived: true,
          survivalPct: surv.survivalPct,
          earnedLt,
          gainedItems: Object.fromEntries(gainedItems),
          gotAbsoluteStone,
          gotChaosShard,
          gotFarmAutoCard,
          crossResetCard: droppedCrossResetCardId && !crossResetCardCapped ? droppedCrossResetCardId : null,
          crossResetCardCapped,
          absCharmUsed: charmRes.used,
          absCharmRemaining: charmRes.remaining,
          mythicWeaponDrop: mythicWeaponDrop ? mythicWeaponDrop.item_id : null,
          grantedDomains: grantedDomainNames,
          salvagedDrop: salvagedDrop ? { drop_id: salvagedDrop.drop_id, item_id: salvagedDrop.item_id, enchant_grade: salvagedDrop.enchant_grade } : null,
        };

        await Promise.resolve(
          supabase
            .from('explorer_expeditions')
            .update({ outcome_json: outcome, updated_at: nowIso })
            .eq('expedition_id', exp.expedition_id),
        ).catch((err) => console.error(`[Explorer] Failed saving outcome_json for ${exp.expedition_id}:`, err));

        const { invalidateInventoryCache } = await import('./inventoryService.js');
        await Promise.resolve(invalidateInventoryCache(cleanId)).catch(() => {});

        const lootText = Array.from(gainedItems.entries())
          .map(([iid, qty]) => `${em(iid)} ×${qty}`)
          .join('  ');

        const terrainSurvPct = Number((terrain.survivalBonus * 100).toFixed(2));
        const terrainYieldPct = Number((terrain.yieldBonus * 100).toFixed(2));
        const chaosShardPct = Number((chaosShardChance * 100).toFixed(2));
        const farmAutoCardPct = Number((farmAutoCardChance * 100).toFixed(2));
        const mythicWeaponPct = Number((mythicWeaponDropChance * 100).toFixed(4));
        const salvagePct = Number((salvageMatchChance * 100).toFixed(2));

        const lines = [
          `${uiEm('ui_party_celebrate')} **KHÁM PHÁ THÀNH CÔNG — TRỞ VỀ AN TOÀN!**`,
          `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(Mốc ${exp.duration_hours}h • Sống sót ${surv.survivalPct}%)*`,
          terrain.active ? `• **Thuận Hệ Địa Hình (${terrain.matchedElements.join('/')}):** **+${terrainSurvPct}% Sống Sót • +${terrainYieldPct}% Linh Thạch**` : '',
          `• **Linh Thạch Thu Hoạch:** **+${earnedLt.toLocaleString('vi-VN')}** ${ltIcon}`,
          lootText ? `• **Vật Phẩm Nhặt Được:** ${lootText}` : '',
          gotAbsoluteStone ? `• ${em('su_sparkle')} **CỰC PHẨM ${charmRes.used ? `${Number((absCharmChance * 100).toFixed(2))}%` : `${Number((absBaseChance * 100).toFixed(2))}%`}:** Nhặt được ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** *(100% Khắc Ấn)*!` : '',
          gotChaosShard ? `• ${em('chaos_essence_shard')} **HỖN ĐỘN KỲ NGỘ (${chaosShardPct}%):** Nhặt được **Mảnh Tinh Hoa Hỗn Độn** *(dùng cho \`/tienhoa\`)*!` : '',
          gotFarmAutoCard ? `• ${em('farm_auto_card')} **NÔNG TRẠI (${farmAutoCardPct}%):** Nhặt được **Thẻ Tự Động Chăm Farm 24h**!` : '',
          droppedCrossResetCardId && !crossResetCardCapped
            ? `• ${em(droppedCrossResetCardId)} **CƠ DUYÊN THÁM HIỂM ${durHours}H:** Nhặt được **+1 ${RESET_CARD_NAMES[droppedCrossResetCardId] || droppedCrossResetCardId}**!`
            : (crossResetCardCapped ? `• *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*` : ''),
          charmRes.used ? `• ${em('abs_enchant_charm')} *Đã dùng 1 lượt Bùa Đá Tuyệt Ấn (còn **${charmRes.remaining}** chuyến).*` : '',
          grantedCustomEquips.length > 0
            ? `• ${em('su_crossed_swords')} **KỲ NGỘ BẢO VẬT:** Nhặt được ${grantedCustomEquips.map((e) => `${itemEmoji(e.item_id)} **${e.item_name}** (${e.enchant_grade})`).join(', ')}!`
            : mythicWeaponDrop ? `• ${em('su_crossed_swords')} **KỲ NGỘ ${mythicWeaponPct}%:** Nhặt được ${itemEmoji(mythicWeaponDrop.item_id)} **${mythicWeaponDrop.item_name}**!` : '',
          grantedDomainNames.length > 0 ? `• ${em('su_realm_star')} **KỲ NGỘ LÃNH ĐỊA:** Nhặt được **${grantedDomainNames.join(', ')}**!` : '',
          salvagedDrop
            ? `• ${em('su_linhthach')} **NHẶT BẢO VẬT RƠI TRÊN BẢN ĐỒ (${salvagePct}%):** Nhặt được ${itemEmoji(salvagedDrop.item_id)} ${gradeEmoji(salvagedDrop.enchant_grade)} **${EQUIPMENT_BY_ID[salvagedDrop.item_id]?.item_name || salvagedDrop.item_id}** *(Bậc ${salvagedDrop.enchant_grade} — của tu sĩ đi trước bỏ lại)*!`
            : '',
        ].filter(Boolean);

        const expBondPts = Number(exp.duration_hours) >= 12 ? 25 : Number(exp.duration_hours) >= 6 ? 18 : Number(exp.duration_hours) >= 3 ? 14 : 10;
        if (supabase === _supabase) {
          await Promise.resolve(trackQuestActivity(cleanId, { explorerDelta: 1, now })).catch(() => null);
        }
        if (useBondInClaim) {
          await grantCombatBondPoints(cleanId, 'explorer', expBondPts, {
            now,
            petId: exp.pet_id,
            client: supabase,
          }).catch(() => null);
        }

        return {
          success: true,
          survived: true,
          outcome,
          title: `${uiEm('ui_party_celebrate')} KẾT QUẢ KHÁM PHÁ — ${mapDef.name.toUpperCase()}`,
          description: lines.join('\n'),
          message: lines.join('\n'),
        };
      }

      // ==================== NHÁNH TỬ VONG ====================
      const petIsUnique = Boolean(exp.pet_is_unique || MYTHIC_UNIQUE_PET_TYPES.has(exp.pet_type) || exp.pet_type === 'cuu_vi_hong_ho');
      let petDeathNote = '';
      let starterPetGranted = false;
      const stalePetIds = [];
      const staleItemIds = [];

      if (petIsUnique) {
        const { error: injErr } = await supabase.from('user_pets').update({ status: 'injured', is_active: false }).eq('pet_id', exp.pet_id);
        if (injErr) throw new Error(`Mark unique pet injured failed: ${injErr.message}`);
        petDeathNote = `${uiEm('ui_heal_band')} Linh Thú Độc Nhất ${petEmoji(exp.pet_type)} **${exp.pet_name}** bị **Trọng Thương Hôn Mê**! Hãy dùng ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ** để hồi sinh.`;
      } else {
        const { data: petRow } = await supabase.from('user_pets').select('pet_id, quantity, non_gacha_qty, wallet_lt').eq('pet_id', exp.pet_id).maybeSingle();
        if (petRow && Number(petRow.quantity || 1) > 1) {
          const nextQty = Number(petRow.quantity) - 1;
          const petPatch = { quantity: nextQty, status: 'ready' };
          if (Number(petRow.non_gacha_qty || 0) > nextQty) {
            petPatch.non_gacha_qty = nextQty;
          }
          const { error: decErr } = await supabase.from('user_pets').update(petPatch).eq('pet_id', exp.pet_id);
          if (decErr) throw new Error(`Decrement pet qty failed: ${decErr.message}`);
        } else {
          await unassignPetFromStaffIfNeeded(cleanId, exp.pet_id).catch(() => {});
          await refundPetWalletBeforeDelete(cleanId, petRow || exp.pet_id).catch(() => {});
          const { error: delPetErr } = await supabase.from('user_pets').delete().eq('pet_id', exp.pet_id);
          if (delPetErr) throw new Error(`Delete dead pet failed: ${delPetErr.message}`);
          stalePetIds.push(exp.pet_id);
        }
        petDeathNote = `${uiEm('ui_skull_ko')} Linh Thú ${petEmoji(exp.pet_type)} **${exp.pet_name}** đã **tử nạn vĩnh viễn** nơi hiểm địa!`;
      }

      // Kiểm tra đảm bảo user luôn còn ít nhất 1 Pet active sẵn sàng (nếu mất con cuối -> cấp 1 Pet Phàm khởi đầu Lv.1!)
      const { data: remainingPets } = await supabase
        .from('user_pets')
        .select('pet_id, status, is_active, power_score')
        .eq('user_id', cleanId)
        .order('power_score', { ascending: false });

      const readyRem = (remainingPets || []).filter((p) => p.status === 'ready');
      if ((remainingPets || []).length === 0) {
        const starter = PET_CATALOG.find((p) => p.rarity_key === 'common' && !p.is_unique) || PET_CATALOG[0];
        await supabase.from('user_pets').insert({
          user_id: cleanId,
          pet_type: starter.pet_type,
          pet_name: starter.pet_name,
          pet_rarity: starter.rarity,
          element: starter.element,
          hax_skill: starter.hax_skill || null,
          hax_description: starter.hax_description || '',
          level: 1,
          star: 1,
          atk: Number(starter.base_atk || 100),
          def: Number(starter.base_def || 100),
          spd: Number(starter.base_spd || 100),
          power_score: Number(starter.base_power || 3000),
          is_active: true,
          is_unique: false,
          status: 'ready',
          source: 'starter_fallback',
          paid_price: 0,
          enchant_grade: 'D',
          enchant_pity: 0,
          quantity: 1,
        });
        starterPetGranted = true;
      } else if (!readyRem.some((p) => p.is_active) && readyRem.length > 0) {
        await supabase.from('user_pets').update({ is_active: true }).eq('pet_id', readyRem[0].pet_id);
      }

      // Xử lý cả 3 Pháp Bảo đang mang theo: Độc Nhất tự bay về kho, KHÔNG Độc Nhất rớt lại đúng tọa độ Map!
      const droppedItems = [];
      const returnedUniqueItems = [];

      if (!adminOv?.skip_equip_drop) {
        for (const eqId of lockedEquipIds) {
          const eqDef = EQUIPMENT_BY_ID[eqId];
          if (!eqDef) continue;
          const isUniqueEq = Boolean(
            eqDef.is_unique
            || eqDef.is_signature
            || eqDef.rarity_key === 'cuu_cuc'
            || MYTHIC_UNIQUE_ITEM_IDS.has(eqId)
            || eqDef.is_exclusive_fuyumi,
          );
          if (isUniqueEq) {
            let retDisplayName = eqDef.item_name;
            try {
              const { data: retEqRow } = await supabase
                .from('user_pet_items')
                .select('item_id, is_evolved, signature_stage, signature_refine')
                .eq('user_id', cleanId)
                .eq('item_id', eqId)
                .maybeSingle();
              if (retEqRow) {
                const view = resolveExplorerEquipView(retEqRow, exp.pet_type);
                retDisplayName = view.displayName;
              }
            } catch { /* fallback to base item_name */ }
            returnedUniqueItems.push(retDisplayName);
            continue;
          }

          const { data: eqRow } = await supabase
            .from('user_pet_items')
            .select('id, item_id, quantity, non_gacha_qty, enchant_grade')
            .eq('user_id', cleanId)
            .eq('item_id', eqId)
            .maybeSingle();

          if (eqRow) {
            const grade = normalizeEnchantGrade(eqRow.enchant_grade || 'D');
            if (Number(eqRow.quantity || 1) > 1) {
              const nextQty = Number(eqRow.quantity) - 1;
              const eqPatch = { quantity: nextQty };
              if (Number(eqRow.non_gacha_qty || 0) > nextQty) {
                eqPatch.non_gacha_qty = nextQty;
              }
              await supabase.from('user_pet_items').update(eqPatch).eq('id', eqRow.id);
            } else {
              await supabase.from('user_pet_items').delete().eq('id', eqRow.id);
              staleItemIds.push(eqId);
            }
            await supabase.from('explorer_map_drops').insert({
              map_id: exp.map_id,
              min_duration_hours: exp.duration_hours,
              item_id: eqId,
              item_type: eqDef.item_type,
              enchant_grade: grade,
              dropped_by_user_id: cleanId,
              status: 'available',
              dropped_at: nowIso,
            });
            droppedItems.push({ item_id: eqId, item_name: eqDef.item_name, enchant_grade: grade });
          }
        }
      }

      // Đồng bộ lại Loadout (Bộ hiện tại) & dọn sạch pet_id/item_id đã mất trên cả 3 Bộ user_loadouts
      const [{ syncActiveLoadoutFromCurrentGear }, { clearStaleLoadoutReferences, invalidateInventoryCache }] = await Promise.all([
        import('./loadoutService.js'),
        import('./inventoryService.js'),
      ]);
      if (stalePetIds.length > 0 || staleItemIds.length > 0) {
        await clearStaleLoadoutReferences(cleanId, {
          petIds: stalePetIds,
          itemIds: staleItemIds,
          nowIso,
        });
      }
      await syncActiveLoadoutFromCurrentGear(cleanId).catch(() => {});

      const outcome = {
        survived: false,
        survivalPct: surv.survivalPct,
        petIsUnique,
        starterPetGranted,
        droppedItems,
        returnedUniqueItems,
      };

      await supabase
        .from('explorer_expeditions')
        .update({ outcome_json: outcome, updated_at: nowIso })
        .eq('expedition_id', exp.expedition_id);

      await invalidateInventoryCache(cleanId);

      const lines = [
        `${uiEm('ui_skull_ko')} **KHÁM PHÁ THẤT BẠI — LINH THÚ GẶP NẠN!**`,
        `• **Địa Danh:** **#${mapDef.order} ${mapDef.name}** *(Sống sót ${surv.survivalPct}%)*`,
        `• ${petDeathNote}`,
        starterPetGranted ? `• ${em('su_sprout')} *(Bạn vừa mất con Linh Thú cuối cùng — Tông Môn đã cấp tặng 1 Linh Thú Phàm Phẩm Lv.1 để tiếp tục tu luyện!)*` : '',
        droppedItems.length > 0
          ? `• ${uiEm('ui_wind_spd')} **Pháp Bảo Bị Rớt Tại ${mapDef.name}:** ${droppedItems.map((d) => `${itemEmoji(d.item_id)} **${d.item_name}** (${d.enchant_grade})`).join(', ')} *(Tu sĩ khác đi tới đây mốc ≥${exp.duration_hours}h có 60% cơ hội nhặt được!)*`
          : '',
        returnedUniqueItems.length > 0
          ? `• ${em('su_sparkle')} **Pháp Bảo Độc Nhất Tự Hộ Chủ Bay Về Kho:** ${returnedUniqueItems.join(', ')}`
          : '',
        `• ${em('su_shield_def')} **Linh Vực / Thần Thức / Thần Cảnh:** Hoàn toàn nguyên vẹn, đã thu hồi về kho.`,
      ].filter(Boolean);

      if (supabase === _supabase) {
        await Promise.resolve(trackQuestActivity(cleanId, { explorerDelta: 1, now })).catch(() => null);
      }

      return {
        success: true,
        survived: false,
        outcome,
        title: `${uiEm('ui_skull_ko')} BÁO TỬ KHÁM PHÁ — ${mapDef.name.toUpperCase()}`,
        description: lines.join('\n'),
        message: lines.join('\n'),
      };
    } catch (err) {
      if (creditedLt > 0) {
        await adjustUserLinhThachAtomic(cleanId, -creditedLt, { client: supabase }).catch(() => {});
      }
      for (const [iid, qty] of creditedConsumables) {
        await adjustInventoryQtyAtomic(cleanId, iid, 'consumable', -qty, null, { client: supabase }).catch(() => {});
      }
      await Promise.resolve(
        supabase
          .from('explorer_expeditions')
          .update({ status: 'active', updated_at: new Date().toISOString() })
          .eq('expedition_id', exp.expedition_id)
          .eq('status', 'claimed'),
      ).catch(() => {});
      throw err;
    }
  });
}

/**
 * Dùng 1 lọ Cửu Chuyển Hoàn Hồn Lộ (explorer_revive_elixir) hồi sinh Pet Độc Nhất đang Trọng Thương.
 */
export async function reviveInjuredUniquePet(userId) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return explorerError(400, 'INVALID_USER_ID', `${uiEm('ui_warn')} LỖI HỒI SINH`, 'ID không hợp lệ.');
  if (!supabase) return explorerError(503, 'DB_UNAVAILABLE', `${uiEm('ui_warn')} LỖI HỆ THỐNG`, 'Supabase chưa sẵn sàng.');

  return withExplorerLock(cleanId, async () => {
    const { data: injured } = await supabase
      .from('user_pets')
      .select('pet_id, pet_name, pet_type')
      .eq('user_id', cleanId)
      .eq('status', 'injured')
      .limit(1);

    const targetPet = injured?.[0] || null;
    if (!targetPet) {
      return explorerError(404, 'NO_INJURED_PET', `${uiEm('ui_heal_band')} KHÔNG CÓ LINH THÚ TRỌNG THƯƠNG`, 'Bạn không có Linh Thú Độc Nhất nào đang bị Trọng Thương!');
    }

    const { data: elixir } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', cleanId)
      .eq('item_id', 'explorer_revive_elixir')
      .maybeSingle();

    if (!elixir || Number(elixir.quantity || 0) < 1) {
      return explorerError(
        400,
        'NO_REVIVE_ELIXIR',
        `${em('explorer_revive_elixir')} THIẾU CỬU CHUYỂN HOÀN HỒN LỘ`,
        `Cần 1 lọ ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ** (mua trong \`/shop\`) để hồi sinh **${targetPet.pet_name}**!`,
      );
    }

    const elixRes = await adjustInventoryQtyAtomic(cleanId, 'explorer_revive_elixir', 'consumable', -1, null, { client: supabase });
    if (!elixRes.ok) {
      return explorerError(
        400,
        'NO_REVIVE_ELIXIR',
        `${em('explorer_revive_elixir')} THIẾU CỬU CHUYỂN HOÀN HỒN LỘ`,
        `Cần 1 lọ ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ** (mua trong \`/shop\`) để hồi sinh **${targetPet.pet_name}**!`,
      );
    }
    const { data: activeRows } = await supabase
      .from('user_pets')
      .select('pet_id')
      .eq('user_id', cleanId)
      .eq('is_active', true);
    const hasOtherActivePet = (activeRows || []).some((p) => String(p.pet_id) !== String(targetPet.pet_id));
    const revivePatch = {
      status: 'ready',
      last_shopping_settled_at: new Date().toISOString(),
      ...(!hasOtherActivePet ? { is_active: true } : {}),
    };
    const { error: revPetErr } = await supabase
      .from('user_pets')
      .update(revivePatch)
      .eq('pet_id', targetPet.pet_id);
    if (revPetErr) {
      await adjustInventoryQtyAtomic(cleanId, 'explorer_revive_elixir', 'consumable', 1, null, { client: supabase }).catch(() => {});
      throw new Error(`Revive pet failed: ${revPetErr.message}`);
    }
    const { invalidateInventoryCache } = await import('./inventoryService.js');
    await invalidateInventoryCache(cleanId);

    const okMsg = `${em('explorer_revive_elixir')} **HỒI SINH THÀNH CÔNG!** Linh Thú Độc Nhất ${resolveExplorerPetIcon(targetPet)} **${targetPet.pet_name}** đã bình phục hoàn toàn và sẵn sàng xuất trận!`;
    return {
      success: true,
      revived_pet_id: targetPet.pet_id,
      pet_name: targetPet.pet_name,
      activated: !hasOtherActivePet,
      title: `${em('explorer_revive_elixir')} HỒI SINH LINH THÚ THÀNH CÔNG`,
      description: okMsg,
      message: okMsg,
    };
  });
}

/**
 * Hiển thị Bản Đồ Đại Lục 4K + số lượng đồ rơi đang nằm tại từng địa danh & quy tắc Khám Phá (/wiki).
 */
export async function getExplorerMapBoard(userId = null) {
  const cleanId = sanitizeUserId(userId || '');
  let drops = [];
  if (supabase) {
    const { data } = await supabase
      .from('explorer_map_drops')
      .select('map_id, min_duration_hours, dropped_by_user_id')
      .eq('status', 'available');
    drops = data || [];
  }

  const lines = V14_EXPLORER_MAPS.map((m) => {
    const countHere = drops.filter((d) => d.map_id === m.map_id && (!cleanId || d.dropped_by_user_id !== cleanId)).length;
    return `• **#${m.order} ${m.name}** *(${m.difficulty} • ${m.recommended_power.toLocaleString('vi-VN')} Lực • ×${m.reward_multiplier})*${countHere > 0 ? ` — ${em('su_linhthach')} **${countHere} bảo vật đang rơi!**` : ''}`;
  });

  const cfg = getRuntimeConfig('explorer');
  const minLtHr = Number(cfg.baseLtPerHourMin ?? EXPLORER_BASE_LT_PER_HOUR_MIN);
  const maxLtHr = Math.max(minLtHr, Number(cfg.baseLtPerHourMax ?? EXPLORER_BASE_LT_PER_HOUR_MAX));
  const absBasePct = Number((Number(cfg.absStoneBaseChance ?? 0.05) * 100).toFixed(2));
  const mythicDropPct = Number((Number(cfg.mythicWeaponDropChance ?? 0.0001) * 100).toFixed(4));
  const salvagePct = Math.round(Number(cfg.salvageMatchChance ?? 0.6) * 100);
  const summary = [
    '',
    `**${em('su_wiki_scroll')} Quy Tắc & Phần Thưởng (/explorer):**`,
    `• **Mốc Thời Gian:** \`2 / 3 / 6 / 12 giờ\` • Thu hoạch \`${minLtHr}–${maxLtHr} LT/giờ × hệ số map\` + quà shop + **${absBasePct}%** ${em('enchant_stone_absolute')} **Thiên Đạo Tuyệt Ấn Thạch** *(100% Khắc Ấn)* + **${mythicDropPct}%** Vũ Khí Thần Thoại + **${salvagePct}%** nhặt Pháp Bảo rơi của người đi trước *(cùng địa danh & mốc ≥ giờ rơi)*.`,
    `• **Sinh Tử & Rớt Đồ:** Vượt lực map từ \`${Math.round(Number(cfg.survivalBaseAbove ?? 0.9) * 100)}% → 100%\` sống sót; yếu hơn map tử vong tăng dần về \`100%\` *(thua từ ${Math.round(1 / Math.max(0.05, Number(cfg.killPowerRatio ?? 0.5)) * 10) / 10}× lực chiến = **0% sống sót**, Hộ Mệnh Đan không thể cứu)*. Pet thường tử nạn mất vĩnh viễn; Pet Độc Nhất trọng thương hồi sinh bằng ${em('explorer_revive_elixir')} **Cửu Chuyển Hoàn Hồn Lộ**; Pháp Bảo Độc Nhất & Linh Vực an toàn tuyệt đối.`,
    `• **Thức Ăn Khám Phá (mua tại \`/shop\` hoặc ngay khi xuất phát):** ${em('food_survival_pill')} **Hộ Mệnh Linh Đan** *(+${Math.round(Number(cfg.foodSurvivalBonus ?? 0.08) * 100)}% sống sót • 180 LT)* • ${em('food_yield_tea')} **Tụ Bảo Tiên Trà** *(+${Math.round(Number(cfg.foodYieldBonus ?? 0.18) * 100)}% LT • 220 LT)* • ${em('food_speed_fruit')} **Ngự Phong Tốc Quả** *(-${Math.round(Number(cfg.foodSpeedReduce ?? 0.25) * 100)}% thời gian • 250 LT)*.`,
  ];

  return {
    success: true,
    map_image_url: EXPLORER_MAP_CDN_URL || publicAssetUrl('assets/maps/explorer_world_map_v14.webp'),
    title: `${em('explorer_world_map_v14')} BẢN ĐỒ ĐẠI LỤC CỬU CHÂU — 12 ĐỊA DANH KHÁM PHÁ`,
    description: [...lines, ...summary].join('\n'),
  };
}
