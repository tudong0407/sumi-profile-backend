import crypto from 'node:crypto';
import { supabase as defaultSupabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import {
  adjustUserLinhThachAtomic,
  adjustUserFarmEssenceAtomic,
  adjustInventoryQtyAtomic,
} from '../utils/atomicLedger.js';
import { invalidateInventoryCache } from './inventoryService.js';
import {
  sanitizeUserId,
  ensureUserInitializedWithClient,
  pickCleanDisplayValue,
  computeRoleBuffTotalsFromList,
  getMaxRoleSlotsByLevel,
} from './profileService.js';
import { computeMarriageBuffs } from './marryService.js';
import { getUserBusyExplorationAssets } from './explorerService.js';
import { resolveEffectiveDiscontent } from './quanliService.js';
import {
  applyAllSourceLtBonus,
  grantCombatBondPoints,
} from './petBondService.js';
import {
  PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP,
  computeBondTierState,
  computeBondBuffsForTier,
  getBondFrameIdForPet,
} from '../data/v18PetBondCatalog.js';
import {
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  ALL_EQUIP_EVOLUTIONS,
  V20_WEAPON_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  ALL_CONSUMABLE_BY_ID,
  RARITY_TIERS,
  publicAssetUrl,
  PUBLIC_BASE_URL,
  normalizeRarityKey,
  getSignatureRelicStageStats,
  isSignatureRelicOffOwner,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  getEnchantMultiplier,
  normalizeEnchantGrade,
} from '../data/catalog.js';
import {
  PET_TASTE_BY_TYPE,
  SPECIES_LABELS_VI,
  resolvePetSpeciesTag,
} from '../data/v20ShopCatalog.js';
import {
  em,
  uiEm,
  petEmoji,
  itemEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
} from '../config/emojiHelper.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { simulateTeamBattle } from './battleEngine/teamBattleService.js';
import { getCachedTurnBuffer, setCachedTurnBuffer } from './battleEngine/battleLogStore.js';
import { withCanvasRenderSlot } from '../canvas/drawUtils.js';
import { renderTeamBattleCard } from '../canvas/teamBattleRenderer.js';
import {
  renderTeamTowerLineupCard,
  computeTeamTowerCardSignature,
} from '../canvas/teamTowerLineupRenderer.js';
import { getVnDateKey } from './questService.js';
import { tryGrantResetCardDrop } from '../data/v23ResetDropCatalog.js';

export const TEAM_TOWER_MAX_FLOOR = 300;
export const TEAM_TOWER_DAILY_ATTEMPTS = 5;
export const TEAM_TOWER_DAILY_RESET_LIMIT = 1;
export const TEAM_TOWER_BANNER_FILE = 'assets/cdn_webp/banner_tri_beast_tower.webp';
export const TEAM_TOWER_CREST_FILE = 'assets/cdn_webp/v22_tri_beast_tower_crest.webp';

export const TEAM_TOWER_MILESTONE_LT = Object.freeze({
  50: 3000,
  100: 6000,
  150: 12000,
  200: 20000,
  250: 35000,
  300: 60000,
});

export function computeTeamTowerFloorBaseLt(floor) {
  const targetFloor = Math.max(1, Math.min(TEAM_TOWER_MAX_FLOOR, Math.floor(Number(floor) || 1)));
  const isBoss = targetFloor % 10 === 0;
  return Math.round(((55 + targetFloor * 6.5 + targetFloor * targetFloor * 0.00625) * (isBoss ? 2 : 1)) * 1.2);
}

const RARITY_SORT_RANK = {
  cuu_cuc: 11,
  hon_nguyen: 10,
  evolved_supreme: 9,
  unique_supreme: 9,
  supreme: 8,
  mythic: 7,
  legendary: 6,
  epic: 5,
  rare: 4,
  common: 3,
};

const ENCHANT_SORT_RANK = { S: 5, A: 4, B: 3, C: 2, D: 1 };

const MILESTONE_CHAO_SHARDS = { 50: 1, 100: 2, 150: 2, 200: 3, 250: 3, 300: 5 };
const MILESTONE_EVO_CRYSTALS = { 100: 1, 200: 1, 300: 1 };
const MILESTONE_ABSOLUTE_STONES = { 150: 1, 250: 1, 300: 2 };

function resolveDb(opts = {}) {
  return opts?.supabase !== undefined ? opts.supabase : defaultSupabase;
}

function validateEntryContext(userId, opts = {}, defaultTitle = 'TAM THÚ THẦN THÁP') {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{15,22}$/.test(cleanId)) {
    return {
      ok: false,
      errorResponse: {
        success: false,
        status: 400,
        error: 'INVALID_USER_ID',
        title: defaultTitle,
        description: 'Discord User ID không hợp lệ.',
        message: 'Discord User ID không hợp lệ.',
      },
    };
  }
  const db = resolveDb(opts);
  if (!db || typeof db.from !== 'function') {
    return {
      ok: false,
      errorResponse: {
        success: false,
        status: 503,
        error: 'SUPABASE_NOT_CONFIGURED',
        title: defaultTitle,
        description: 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.',
        message: 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.',
      },
    };
  }
  const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
  return { ok: true, cleanId, db, now, todayKey: getVnDateKey(now) };
}

function hashString32(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seedNum) {
  let a = seedNum >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getRarityRank(entity = {}, row = null) {
  const key = normalizeRarityKey(row?.rarity_key || entity?.rarity_key || row?.pet_rarity || entity?.rarity || 'common');
  if (entity?.is_signature || row?.is_signature || key === 'cuu_cuc') return 11;
  if (row?.is_hon_nguyen) return 10;
  return Number(RARITY_SORT_RANK[key] || RARITY_TIERS[key]?.rank || 1);
}

/**
 * Tinh cong huong doi hinh 3 Linh Thu cho Tam Thu Than Thap:
 * - Dong He (3 cung he): +10% ATK, +8% Xuyen Giap
 * - Tam Tai Tuong Sinh (3 khac he): +8% ATK/DEF/SPD, +10% HP
 * - Chung Toc (species_tag): 2/3 (+5% SPD, +5% Khien dau tran) | 3/3 (+8% SPD, +10% Khien dau tran, +5% ty le HAX)
 */
export function computeTeamTowerSynergies(petEntries = []) {
  const validPets = (Array.isArray(petEntries) ? petEntries : []).filter(Boolean).slice(0, 3);
  let atkPct = 0;
  let defPct = 0;
  let spdPct = 0;
  let hpPct = 0;
  let defPiercePct = 0;
  let startShieldPct = 0;
  let haxBonusPct = 0;

  let elementSynergy = 'none';
  let elementLabel = 'Chưa kích hoạt';

  if (validPets.length === 3) {
    const elements = validPets.map((p) => {
      const cat = p.pet_type ? PET_BY_TYPE[p.pet_type] : null;
      return String(p.element || cat?.element || '').trim();
    }).filter(Boolean);

    if (elements.length === 3) {
      const uniq = new Set(elements);
      if (uniq.size === 1) {
        elementSynergy = 'same_element';
        elementLabel = `Đồng Hệ ${elements[0]} (+10% ATK, +8% Xuyên Giáp)`;
        atkPct += 10;
        defPiercePct += 8;
      } else if (uniq.size === 3) {
        elementSynergy = 'tri_element';
        elementLabel = 'Tam Tài Tương Sinh (+8% ATK/DEF/SPD, +10% HP)';
        atkPct += 8;
        defPct += 8;
        spdPct += 8;
        hpPct += 10;
      }
    }
  }

  let speciesSynergy = 'none';
  let speciesTag = null;
  let speciesLabel = 'Chưa kích hoạt';
  const speciesCounts = new Map();

  for (const p of validPets) {
    const tag = PET_TASTE_BY_TYPE[p.pet_type]?.species_tag || resolvePetSpeciesTag({ pet_type: p.pet_type });
    if (!tag) continue;
    speciesCounts.set(tag, (speciesCounts.get(tag) || 0) + 1);
  }

  let bestTag = null;
  let bestCount = 0;
  for (const [tag, count] of speciesCounts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestTag = tag;
    }
  }

  if (bestCount >= 3 && validPets.length === 3) {
    speciesSynergy = 'species_3';
    speciesTag = bestTag;
    const tagLabel = SPECIES_LABELS_VI[bestTag] || bestTag;
    speciesLabel = `Đồng Tộc Tam Thú • ${tagLabel} (+8% SPD, +10% Khiên, +5% HAX)`;
    spdPct += 8;
    startShieldPct += 10;
    haxBonusPct += 5;
  } else if (bestCount === 2) {
    speciesSynergy = 'species_2';
    speciesTag = bestTag;
    const tagLabel = SPECIES_LABELS_VI[bestTag] || bestTag;
    speciesLabel = `Song Thú Đồng Tộc • ${tagLabel} (+5% SPD, +5% Khiên)`;
    spdPct += 5;
    startShieldPct += 5;
  }

  const activeLabels = [];
  if (elementSynergy !== 'none') activeLabels.push(elementLabel);
  if (speciesSynergy !== 'none') activeLabels.push(speciesLabel);

  return {
    elementSynergy,
    elementLabel,
    speciesSynergy,
    speciesTag,
    speciesLabel,
    atkPct,
    defPct,
    spdPct,
    hpPct,
    defPiercePct,
    startShieldPct,
    haxBonusPct,
    summaryText: activeLabels.length > 0 ? activeLabels.join(' | ') : 'Chưa kích hoạt Cộng Hưởng Hệ/Tộc',
  };
}

function normalizeTeamSelectionInput(selection = {}) {
  if (Array.isArray(selection?.slots)) {
    const rawSlots = selection.slots;
    const slots = [0, 1, 2].map((idx) => {
      const s = rawSlots[idx] || {};
      return {
        pet_id: s.pet_id != null && s.pet_id !== '' ? Number(s.pet_id) : null,
        weapon_id: s.weapon_id ? String(s.weapon_id).trim() : null,
        gem_id: s.gem_id ? String(s.gem_id).trim() : null,
        soul_id: s.soul_id ? String(s.soul_id).trim() : null,
        _rawDomainId: s.domain_id || null,
        _rawSenseId: s.sense_id || null,
        _rawRealmId: s.realm_id || null,
      };
    });
    const leaderSlot = rawSlots[0] || {};
    return {
      slots,
      domain_id: selection.domain_id ?? leaderSlot.domain_id ?? null,
      sense_id: selection.sense_id ?? leaderSlot.sense_id ?? null,
      realm_id: selection.realm_id ?? leaderSlot.realm_id ?? null,
    };
  }

  const slots = [1, 2, 3].map((num) => ({
    pet_id: selection?.[`slot${num}_pet_id`] != null && selection?.[`slot${num}_pet_id`] !== ''
      ? Number(selection[`slot${num}_pet_id`])
      : null,
    weapon_id: selection?.[`slot${num}_weapon_id`] ? String(selection[`slot${num}_weapon_id`]).trim() : null,
    gem_id: selection?.[`slot${num}_gem_id`] ? String(selection[`slot${num}_gem_id`]).trim() : null,
    soul_id: selection?.[`slot${num}_soul_id`] ? String(selection[`slot${num}_soul_id`]).trim() : null,
    _rawDomainId: null,
    _rawSenseId: null,
    _rawRealmId: null,
  }));
  const rawDom = selection?.domain_id ?? selection?.slot1_domain_id;
  const rawSense = selection?.sense_id ?? selection?.slot1_sense_id;
  const rawRealm = selection?.realm_id ?? selection?.slot1_realm_id;
  return {
    slots,
    domain_id: rawDom ? String(rawDom).trim() : null,
    sense_id: rawSense ? String(rawSense).trim() : null,
    realm_id: rawRealm ? String(rawRealm).trim() : null,
  };
}

function buildBusySets(busyExp = {}) {
  const busyPetIds = new Set(
    (busyExp?.busyPetIds instanceof Set ? [...busyExp.busyPetIds] : [])
      .concat(busyExp?.busyPetId ? [busyExp.busyPetId] : [])
      .filter(Boolean)
      .map(String),
  );
  const busyPetTypes = new Set(
    (busyExp?.busyPetTypes instanceof Set ? [...busyExp.busyPetTypes] : [])
      .concat(busyExp?.busyPetType ? [busyExp.busyPetType] : [])
      .filter(Boolean)
      .map(String),
  );
  const busyEquipIds = new Set(
    (busyExp?.busyEquipIds instanceof Set ? [...busyExp.busyEquipIds] : Array.isArray(busyExp?.busyEquipIds) ? busyExp.busyEquipIds : [])
      .filter(Boolean)
      .map(String),
  );
  const busyDomainIds = new Set(
    (busyExp?.busyDomainIds instanceof Set ? [...busyExp.busyDomainIds] : Array.isArray(busyExp?.busyDomainIds) ? busyExp.busyDomainIds : [])
      .filter(Boolean)
      .map(String),
  );
  return { busyPetIds, busyPetTypes, busyEquipIds, busyDomainIds };
}

function isPetDiscontentStruck(petRow, userLevel = 1, _quanliProfile = null) {
  if (!petRow) return false;
  const status = String(petRow.status || 'ready').toLowerCase();
  if (status === 'exploring' || status === 'injured') return false;
  const cat = PET_BY_TYPE[petRow.pet_type] || {};
  const rarityKey = normalizeRarityKey(petRow.rarity_key || petRow.pet_rarity || cat.rarity_key || 'common');
  const resolved = resolveEffectiveDiscontent(petRow.discontent ?? 0, { rarity_key: rarityKey }, userLevel);
  return resolved.effectiveDiscontent >= 100;
}

/**
 * Kiem duyet an toan toan bo doi hinh Tam Thu Than Thap:
 * - 3 Linh Thu so huu thuc (quantity > 0), khac pet_id va khac pet_type (chan nhan ban quantity > 1)
 * - Toi da 9 Phap Bao (3 o x weapon/gem/soul) so huu thuc va doi mot khac nhau (chan nhan ban S-enchant)
 * - Linh Vuc / Than Thuc / Than Canh chi gan cho Doi Truong (Slot #1), so huu thuc
 * - Chan pet/trang bi/linh vuc dang di kham pha (/explorer) hoac dang thuong tich (injured)
 * - Chan neu BAT KY pet nao co Do Kho Chiu = 100% Dinh Cong (can ve /quanli giai toa)
 * - Giu nguyen ca truc /quanli (khong tu go user_shop_staff, chi xuat canh bao)
 */
export function validateTeamTowerSelection(selection = {}, liveAssets = {}, _opts = {}) {
  const norm = normalizeTeamSelectionInput(selection);
  const userLevel = Math.max(1, Number(liveAssets?.user?.level || 1));
  const quanliProfile = liveAssets?.quanliProfile || null;
  const pets = Array.isArray(liveAssets?.pets) ? liveAssets.pets : [];
  const items = Array.isArray(liveAssets?.items) ? liveAssets.items : [];
  const domains = Array.isArray(liveAssets?.domains) ? liveAssets.domains : [];
  const staffPetIds = liveAssets?.staffPetIds instanceof Set
    ? liveAssets.staffPetIds
    : new Set((Array.isArray(liveAssets?.staffPetIds) ? liveAssets.staffPetIds : []).map(String));
  const { busyPetIds, busyPetTypes, busyEquipIds, busyDomainIds } = buildBusySets(liveAssets?.busyExp);

  // Reject explicit Domain/Sense/Realm on Slot #2 or Slot #3
  for (const idx of [1, 2]) {
    const s = norm.slots[idx];
    if (s._rawDomainId || s._rawSenseId || s._rawRealmId) {
      return {
        ok: false,
        error: 'LEADER_ONLY_DOMAIN',
        message: 'Linh Vực / Thần Thức / Thần Cảnh chỉ được trang bị duy nhất trên Đội Trưởng (Slot #1).',
        warnings: [],
      };
    }
  }

  const ownedPetById = new Map();
  const qtyByPetType = new Map();
  for (const p of pets) {
    const qty = Number(p.quantity ?? 1);
    if (qty <= 0 || p.pet_id == null) continue;
    ownedPetById.set(String(p.pet_id), p);
    qtyByPetType.set(String(p.pet_type), (qtyByPetType.get(String(p.pet_type)) || 0) + qty);
  }

  const pickedPetIds = norm.slots.map((s) => s.pet_id).filter((id) => id != null && Number.isFinite(id));
  if (pickedPetIds.length !== 3) {
    return {
      ok: false,
      error: 'TEAM_REQUIRES_3_PETS',
      message: 'Tam Thú Thần Tháp bắt buộc ra trận đủ **3 Linh Thú** khác loại.',
      warnings: [],
    };
  }

  if (new Set(pickedPetIds.map(String)).size !== 3) {
    return {
      ok: false,
      error: 'DUPLICATE_PET_ID',
      message: 'Không thể chọn trùng cùng một Linh Thú (`pet_id`) cho nhiều vị trí.',
      warnings: [],
    };
  }

  const resolvedPets = [];
  const seenPetTypes = new Set();

  for (let i = 0; i < 3; i++) {
    const pid = String(norm.slots[i].pet_id);
    const petRow = ownedPetById.get(pid);
    if (!petRow) {
      return {
        ok: false,
        error: 'PET_NOT_OWNED',
        message: `Linh Thú Slot #${i + 1} (ID #${pid}) không còn trong túi hoặc số lượng = 0.`,
        warnings: [],
      };
    }

    const pType = String(petRow.pet_type || '');
    if (seenPetTypes.has(pType)) {
      return {
        ok: false,
        error: 'DUPLICATE_PET_TYPE',
        message: `Cấm trùng chủng loại Linh Thú (${petRow.pet_name || pType}): mỗi ô phải dùng 1 loài riêng biệt (kể cả khi sở hữu nhiều bản thể).`,
        warnings: [],
      };
    }
    seenPetTypes.add(pType);

    const statusLower = String(petRow.status || 'ready').toLowerCase();
    if (statusLower === 'injured') {
      return {
        ok: false,
        error: 'PET_INJURED',
        message: `Linh Thú **${petRow.pet_name || pType}** (Slot #${i + 1}) đang bị trọng thương, hãy hồi phục trong \`/explorer\` trước khi vào tháp.`,
        warnings: [],
      };
    }

    if (
      statusLower === 'exploring'
      || busyPetIds.has(pid)
      || (busyPetTypes.has(pType) && (qtyByPetType.get(pType) || 1) <= 1)
    ) {
      return {
        ok: false,
        error: 'PET_BUSY_EXPLORING',
        message: `Linh Thú **${petRow.pet_name || pType}** (Slot #${i + 1}) đang đi khám phá (\`/explorer\`), không thể xuất chiến.`,
        warnings: [],
      };
    }

    if (isPetDiscontentStruck(petRow, userLevel, quanliProfile)) {
      return {
        ok: false,
        error: 'PET_DISCONTENT_STRIKE',
        message: `Linh Thú **${petRow.pet_name || pType}** (Slot #${i + 1}) đang đạt **100% Độ Khó Chịu (Đình Công)**! Hãy vào \`/quanli\` xoa dịu trước khi ra trận.`,
        warnings: [],
      };
    }

    resolvedPets.push(petRow);
  }

  // Validate equipment (up to 9 distinct item_ids)
  const ownedItemById = new Map();
  for (const it of items) {
    if (Number(it.quantity ?? 1) <= 0 || !it.item_id) continue;
    ownedItemById.set(String(it.item_id), it);
  }

  const seenItemIds = new Set();
  const equipmentBySlot = [];

  for (let i = 0; i < 3; i++) {
    const slotReq = norm.slots[i];
    const slotGear = { weapon: null, gem: null, soul: null };

    for (const [fieldKey, expectedSlotType] of [
      ['weapon_id', 'weapon'],
      ['gem_id', 'gem'],
      ['soul_id', 'soul'],
    ]) {
      const itemId = slotReq[fieldKey];
      if (!itemId) continue;

      if (seenItemIds.has(itemId)) {
        return {
          ok: false,
          error: 'DUPLICATE_ITEM_ID',
          message: `Pháp Bảo **${EQUIPMENT_BY_ID[itemId]?.item_name || itemId}** bị gắn trùng giữa các ô (cấm nhân bản giữa 3 Linh Thú kể cả khi quantity > 1).`,
          warnings: [],
        };
      }
      seenItemIds.add(itemId);

      const ownedRow = ownedItemById.get(itemId);
      if (!ownedRow) {
        return {
          ok: false,
          error: 'ITEM_NOT_OWNED',
          message: `Pháp Bảo **${EQUIPMENT_BY_ID[itemId]?.item_name || itemId}** ở Slot #${i + 1} không còn trong túi đồ.`,
          warnings: [],
        };
      }

      const catItem = EQUIPMENT_BY_ID[itemId];
      const actualSlotType = ownedRow.item_type || catItem?.item_type || catItem?.slot;
      if (actualSlotType && actualSlotType !== expectedSlotType) {
        return {
          ok: false,
          error: 'ITEM_SLOT_MISMATCH',
          message: `Pháp Bảo **${catItem?.item_name || itemId}** không đúng loại ô **${expectedSlotType}**.`,
          warnings: [],
        };
      }

      if (busyEquipIds.has(itemId) && Number(ownedRow.quantity ?? 1) <= 1) {
        return {
          ok: false,
          error: 'ITEM_BUSY_EXPLORING',
          message: `Pháp Bảo **${catItem?.item_name || itemId}** đang được mang đi khám phá (\`/explorer\`), không thể dùng song song.`,
          warnings: [],
        };
      }

      slotGear[expectedSlotType] = {
        ...(catItem || {}),
        ...ownedRow,
        slot: expectedSlotType,
      };
    }

    equipmentBySlot.push(slotGear);
  }

  // Validate Leader Domain/Sense/Realm on Slot #1 only
  const ownedDomainByKey = new Map();
  for (const d of domains) {
    if (Number(d.quantity ?? 1) <= 0 || !d.entity_id) continue;
    ownedDomainByKey.set(`${d.entity_kind || ''}:${d.entity_id}`, d);
    if (!ownedDomainByKey.has(`id:${d.entity_id}`)) {
      ownedDomainByKey.set(`id:${d.entity_id}`, d);
    }
  }

  const validateDomainPiece = (rawId, kind, catalogMap) => {
    if (!rawId) return { ok: true, value: null, obj: null };
    const cleanDomId = String(rawId).trim();
    const row = ownedDomainByKey.get(`${kind}:${cleanDomId}`) || ownedDomainByKey.get(`id:${cleanDomId}`);
    if (!row) {
      return {
        ok: false,
        error: 'DOMAIN_NOT_OWNED',
        message: `Lãnh Địa/Thần Thức/Thần Cảnh **${catalogMap[cleanDomId]?.name || cleanDomId}** không có trong túi đồ.`,
      };
    }
    if (busyDomainIds.has(cleanDomId) && Number(row.quantity ?? 1) <= 1) {
      return {
        ok: false,
        error: 'DOMAIN_BUSY_EXPLORING',
        message: `Lãnh Địa/Thần Thức/Thần Cảnh **${catalogMap[cleanDomId]?.name || cleanDomId}** đang xuất hành trong \`/explorer\`.`,
      };
    }
    return {
      ok: true,
      value: cleanDomId,
      obj: catalogMap[cleanDomId] ? { ...catalogMap[cleanDomId], ...row } : row,
    };
  };

  const domChk = validateDomainPiece(norm.domain_id, 'domain', DOMAIN_BY_ID);
  if (!domChk.ok) return { ...domChk, warnings: [] };
  const senseChk = validateDomainPiece(norm.sense_id, 'sense', DIVINE_SENSE_BY_ID);
  if (!senseChk.ok) return { ...senseChk, warnings: [] };
  const realmChk = validateDomainPiece(norm.realm_id, 'realm', DIVINE_REALM_BY_ID);
  if (!realmChk.ok) return { ...realmChk, warnings: [] };

  // Check /quanli staff warning ONLY (never remove or block!)
  const warnings = [];
  const staffNames = resolvedPets
    .filter((p) => staffPetIds.has(String(p.pet_id)))
    .map((p) => p.pet_name || PET_BY_TYPE[p.pet_type]?.pet_name || `#${p.pet_id}`);
  if (staffNames.length > 0) {
    warnings.push(
      `Lưu ý: **${staffNames.join(', ')}** đang trực quầy \`/quanli\` (vẫn giữ nguyên ca làm việc /quanli, không tự gỡ nhân sự).`,
    );
  }

  const synergies = computeTeamTowerSynergies(resolvedPets);

  return {
    ok: true,
    normalized: {
      slots: [0, 1, 2].map((i) => ({
        pet_id: Number(norm.slots[i].pet_id),
        weapon_id: norm.slots[i].weapon_id || null,
        gem_id: norm.slots[i].gem_id || null,
        soul_id: norm.slots[i].soul_id || null,
      })),
      domain_id: domChk.value,
      sense_id: senseChk.value,
      realm_id: realmChk.value,
    },
    pets: resolvedPets,
    equipmentBySlot,
    domainLoadout: {
      domain: domChk.obj,
      sense: senseChk.obj,
      realm: realmChk.obj,
    },
    warnings,
    synergies,
  };
}

async function resolveBusyAssets(cleanId, db, livePets = []) {
  const busy = {
    isExploring: false,
    busyPetId: null,
    busyPetIds: new Set(),
    busyPetType: null,
    busyPetTypes: new Set(),
    busyEquipIds: new Set(),
    busyDomainIds: new Set(),
  };

  for (const p of livePets) {
    if (String(p.status || '').toLowerCase() === 'exploring') {
      busy.isExploring = true;
      busy.busyPetIds.add(String(p.pet_id));
      if (p.pet_type) busy.busyPetTypes.add(String(p.pet_type));
      if (!busy.busyPetId) {
        busy.busyPetId = String(p.pet_id);
        busy.busyPetType = p.pet_type ? String(p.pet_type) : null;
      }
    }
  }

  if (db === defaultSupabase) {
    try {
      const exp = await getUserBusyExplorationAssets(cleanId);
      if (exp?.isExploring) {
        busy.isExploring = true;
        if (exp.busyPetId) busy.busyPetIds.add(String(exp.busyPetId));
        if (exp.busyPetType) busy.busyPetTypes.add(String(exp.busyPetType));
        for (const id of exp.busyEquipIds || []) busy.busyEquipIds.add(String(id));
        for (const id of exp.busyDomainIds || []) busy.busyDomainIds.add(String(id));
      }
    } catch {
      // keep pet.status fallback
    }
    return busy;
  }

  try {
    const { data: expRows } = await db
      .from('explorer_expeditions')
      .select('*')
      .eq('user_id', cleanId);
    for (const row of expRows || []) {
      const st = String(row.status || '').toLowerCase();
      if (st === 'completed' || st === 'claimed' || st === 'cancelled') continue;
      busy.isExploring = true;
      if (row.pet_id != null) busy.busyPetIds.add(String(row.pet_id));
      if (row.pet_type) busy.busyPetTypes.add(String(row.pet_type));
      if (Array.isArray(row.locked_equip_ids)) {
        for (const id of row.locked_equip_ids) if (id) busy.busyEquipIds.add(String(id));
      }
      if (Array.isArray(row.locked_domain_ids)) {
        for (const id of row.locked_domain_ids) if (id) busy.busyDomainIds.add(String(id));
      }
      for (const k of ['weapon_id', 'gem_id', 'soul_id']) {
        if (row[k]) busy.busyEquipIds.add(String(row[k]));
      }
      for (const k of ['domain_id', 'sense_id', 'realm_id']) {
        if (row[k]) busy.busyDomainIds.add(String(row[k]));
      }
    }
  } catch {
    // explorer_expeditions may be absent in minimal mocks
  }
  return busy;
}

async function fetchUserLiveAssets(cleanId, db) {
  if (db === defaultSupabase) {
    await ensureUserInitializedWithClient(db, cleanId, {}).catch(() => null);
  }
  const [userRes, petsRes, itemsRes, domainsRes, quanliRes, rolesRes, phapTuongRes] = await Promise.all([
    db.from('users').select('*').eq('user_id', cleanId).maybeSingle(),
    db.from('user_pets').select('*').eq('user_id', cleanId),
    db.from('user_pet_items').select('*').eq('user_id', cleanId),
    db.from('user_domains').select('*').eq('user_id', cleanId),
    db.from('user_quanli_profiles').select('*').eq('user_id', cleanId).maybeSingle(),
    db.from('user_roles').select('role_id, is_permanent, expires_at, is_equipped, equipped_slot').eq('user_id', cleanId),
    Promise.resolve(db.from('user_pet_phap_tuong').select('*').eq('user_id', cleanId)).catch(() => ({ data: [], error: null })),
  ]);

  const user = userRes?.data || null;
  const phapTuongByPetId = new Map(
    (!phapTuongRes?.error && Array.isArray(phapTuongRes?.data) ? phapTuongRes.data : [])
      .filter((r) => r && r.pet_id !== undefined && r.pet_id !== null)
      .map((r) => [String(r.pet_id), r]),
  );
  const pets = (petsRes?.data || [])
    .filter((p) => Number(p.quantity ?? 1) > 0)
    .map((p) => {
      const ptRow = p?.pet_id != null ? phapTuongByPetId.get(String(p.pet_id)) : null;
      return ptRow ? { ...p, phap_tuong: ptRow } : p;
    });
  const items = (itemsRes?.data || []).filter((i) => Number(i.quantity ?? 1) > 0);
  const domains = (domainsRes?.data || []).filter((d) => Number(d.quantity ?? 1) > 0);
  const quanliProfile = quanliRes?.data || null;
  const roles = rolesRes?.data || [];

  const petIds = pets.map((p) => p.pet_id).filter((id) => id != null);
  let staffPetIds = new Set();
  if (petIds.length > 0) {
    try {
      const { data: staffRows } = await db
        .from('user_shop_staff')
        .select('pet_id')
        .in('pet_id', petIds);
      staffPetIds = new Set((staffRows || []).map((r) => String(r.pet_id)));
    } catch {
      staffPetIds = new Set();
    }
  }

  const busyExp = await resolveBusyAssets(cleanId, db, pets);

  return {
    user,
    pets,
    items,
    domains,
    quanliProfile,
    roles,
    phapTuongByPetId,
    staffPetIds,
    busyExp,
  };
}

function resolveActiveEquippedRoleIds(roles = [], userLevel = 1, now = new Date()) {
  const maxSlots = getMaxRoleSlotsByLevel(userLevel);
  return (Array.isArray(roles) ? roles : [])
    .filter((r) => {
      if (!r || !r.role_id) return false;
      if (!r.is_equipped) return false;
      if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > maxSlots) {
        return false;
      }
      return Boolean(r.is_permanent) || !r.expires_at || new Date(r.expires_at) > now;
    })
    .map((r) => r.role_id);
}

function normalizeTeamTowerStateRow(row, todayKey) {
  if (!row) {
    return {
      floor: 0,
      totalClears: 0,
      attemptsToday: 0,
      attemptsDate: todayKey,
      resetsUsedToday: 0,
      resetsDate: todayKey,
      dailyLimit: TEAM_TOWER_DAILY_ATTEMPTS,
      attemptsRemaining: TEAM_TOWER_DAILY_ATTEMPTS,
      rawRow: null,
    };
  }
  const sameDay = String(row.team_tower_attempts_date || '') === todayKey;
  const sameResetDay = String(row.resets_date || '') === todayKey;
  const resetsUsedToday = sameResetDay ? Math.max(0, Number(row.resets_used_today || 0)) : 0;
  const dailyLimit = TEAM_TOWER_DAILY_ATTEMPTS + resetsUsedToday * TEAM_TOWER_DAILY_ATTEMPTS;
  const attemptsToday = sameDay ? Math.max(0, Number(row.team_tower_attempts_today || 0)) : 0;
  const attemptsRemaining = Math.max(0, dailyLimit - attemptsToday);
  return {
    floor: Math.max(0, Math.min(TEAM_TOWER_MAX_FLOOR, Number(row.team_tower_floor || 0))),
    totalClears: Math.max(0, Number(row.total_clears || 0)),
    attemptsToday,
    attemptsDate: todayKey,
    resetsUsedToday,
    resetsDate: sameResetDay ? String(row.resets_date) : null,
    dailyLimit,
    attemptsRemaining,
    rawRow: {
      ...row,
      domain_id: row.domain_id ?? row.slot1_domain_id ?? null,
      sense_id: row.sense_id ?? row.slot1_sense_id ?? null,
      realm_id: row.realm_id ?? row.slot1_realm_id ?? null,
    },
  };
}

async function upsertTeamTowerRow(cleanId, db, normalizedSelection, existingRow, todayKey, patch = {}) {
  const existingSameResetDay = String(existingRow?.resets_date || '') === todayKey;
  const existingResetsToday = existingSameResetDay ? Math.max(0, Number(existingRow?.resets_used_today || 0)) : 0;
  const nextResetsUsed = patch.resets_used_today !== undefined
    ? Math.max(0, Number(patch.resets_used_today || 0))
    : existingResetsToday;
  const nextResetsDate = patch.resets_date !== undefined
    ? patch.resets_date
    : (patch.resets_used_today !== undefined
        ? todayKey
        : (existingSameResetDay ? existingRow.resets_date : null));

  const payload = {
    user_id: cleanId,
    slot1_pet_id: normalizedSelection ? normalizedSelection.slots[0].pet_id : (existingRow?.slot1_pet_id ?? null),
    slot1_weapon_id: normalizedSelection ? normalizedSelection.slots[0].weapon_id : (existingRow?.slot1_weapon_id ?? null),
    slot1_gem_id: normalizedSelection ? normalizedSelection.slots[0].gem_id : (existingRow?.slot1_gem_id ?? null),
    slot1_soul_id: normalizedSelection ? normalizedSelection.slots[0].soul_id : (existingRow?.slot1_soul_id ?? null),
    slot2_pet_id: normalizedSelection ? normalizedSelection.slots[1].pet_id : (existingRow?.slot2_pet_id ?? null),
    slot2_weapon_id: normalizedSelection ? normalizedSelection.slots[1].weapon_id : (existingRow?.slot2_weapon_id ?? null),
    slot2_gem_id: normalizedSelection ? normalizedSelection.slots[1].gem_id : (existingRow?.slot2_gem_id ?? null),
    slot2_soul_id: normalizedSelection ? normalizedSelection.slots[1].soul_id : (existingRow?.slot2_soul_id ?? null),
    slot3_pet_id: normalizedSelection ? normalizedSelection.slots[2].pet_id : (existingRow?.slot3_pet_id ?? null),
    slot3_weapon_id: normalizedSelection ? normalizedSelection.slots[2].weapon_id : (existingRow?.slot3_weapon_id ?? null),
    slot3_gem_id: normalizedSelection ? normalizedSelection.slots[2].gem_id : (existingRow?.slot3_gem_id ?? null),
    slot3_soul_id: normalizedSelection ? normalizedSelection.slots[2].soul_id : (existingRow?.slot3_soul_id ?? null),
    domain_id: normalizedSelection ? normalizedSelection.domain_id : (existingRow?.domain_id ?? existingRow?.slot1_domain_id ?? null),
    sense_id: normalizedSelection ? normalizedSelection.sense_id : (existingRow?.sense_id ?? existingRow?.slot1_sense_id ?? null),
    realm_id: normalizedSelection ? normalizedSelection.realm_id : (existingRow?.realm_id ?? existingRow?.slot1_realm_id ?? null),
    team_tower_floor: patch.team_tower_floor !== undefined ? patch.team_tower_floor : Number(existingRow?.team_tower_floor || 0),
    total_clears: patch.total_clears !== undefined ? patch.total_clears : Number(existingRow?.total_clears || 0),
    team_tower_attempts_today: patch.team_tower_attempts_today !== undefined
      ? patch.team_tower_attempts_today
      : (String(existingRow?.team_tower_attempts_date || '') === todayKey ? Number(existingRow?.team_tower_attempts_today || 0) : 0),
    team_tower_attempts_date: patch.team_tower_attempts_date || todayKey,
    resets_used_today: nextResetsUsed,
    resets_date: nextResetsDate,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await db
    .from('user_team_tower')
    .upsert(payload, { onConflict: 'user_id' })
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(`[TeamTower:upsert] ${error.message || 'DB_ERROR'}`);
  }
  return data || payload;
}

function sortEligiblePets(liveAssets) {
  const userLevel = Math.max(1, Number(liveAssets?.user?.level || 1));
  const quanliProfile = liveAssets?.quanliProfile || null;
  const { busyPetIds, busyPetTypes } = buildBusySets(liveAssets?.busyExp);

  const qtyByPetType = new Map();
  for (const p of liveAssets?.pets || []) {
    if (Number(p.quantity ?? 1) > 0) {
      qtyByPetType.set(String(p.pet_type), (qtyByPetType.get(String(p.pet_type)) || 0) + Number(p.quantity ?? 1));
    }
  }

  const candidates = (liveAssets?.pets || []).filter((p) => {
    if (Number(p.quantity ?? 1) <= 0) return false;
    const st = String(p.status || 'ready').toLowerCase();
    if (st === 'injured' || st === 'exploring') return false;
    if (busyPetIds.has(String(p.pet_id))) return false;
    if (busyPetTypes.has(String(p.pet_type)) && (qtyByPetType.get(String(p.pet_type)) || 1) <= 1) return false;
    if (isPetDiscontentStruck(p, userLevel, quanliProfile)) return false;
    return true;
  });

  candidates.sort((a, b) => {
    const pDiff = Number(b.power_score || 0) - Number(a.power_score || 0);
    if (pDiff !== 0) return pDiff;
    const hnDiff = Number(Boolean(b.is_hon_nguyen)) - Number(Boolean(a.is_hon_nguyen));
    if (hnDiff !== 0) return hnDiff;
    const evoDiff = Number(Boolean(b.is_evolved)) - Number(Boolean(a.is_evolved));
    if (evoDiff !== 0) return evoDiff;
    const rarDiff = getRarityRank(PET_BY_TYPE[b.pet_type], b) - getRarityRank(PET_BY_TYPE[a.pet_type], a);
    if (rarDiff !== 0) return rarDiff;
    const lvDiff = Number(b.level || 1) - Number(a.level || 1);
    if (lvDiff !== 0) return lvDiff;
    return Number(a.pet_id) - Number(b.pet_id);
  });

  // Deduplicate by pet_type keeping strongest specimen
  const bestByType = [];
  const seenType = new Set();
  for (const p of candidates) {
    const t = String(p.pet_type || '');
    if (!t || seenType.has(t)) continue;
    seenType.add(t);
    bestByType.push(p);
  }
  return bestByType;
}

export function computeEligibleItemScore(row, targetPetType = null) {
  const cat = EQUIPMENT_BY_ID[row?.item_id] || {};
  const gradeMult = getEnchantMultiplier(normalizeEnchantGrade(row?.enchant_grade || 'D'));
  const isSig = Boolean(cat.is_signature || row?.is_signature);
  let atk = Number(cat.bonus_atk || 0);
  let def = Number(cat.bonus_def || 0);
  let spd = Number(cat.bonus_spd || 0);
  let hp = Number(cat.bonus_hp || 0);
  let ownerBonus = 0;
  if (isSig) {
    const stage = normalizeSignatureStage(row?.signature_stage ?? 1);
    const refine = normalizeSignatureRefine(row?.signature_refine ?? 1);
    const isOffOwner = Boolean(targetPetType && isSignatureRelicOffOwner(row.item_id, targetPetType));
    const st = getSignatureRelicStageStats(cat, stage, isOffOwner, refine, targetPetType || '');
    atk = Number(st?.bonus_atk || 0);
    def = Number(st?.bonus_def || 0);
    spd = Number(st?.bonus_spd || 0);
    hp = Number(st?.bonus_hp || 0);
    if (targetPetType && cat.signature_pet_type === targetPetType) {
      ownerBonus = 100_000 + (stage * 10_000) + (refine * 2_000);
    }
  } else if (row?.is_evolved) {
    const wEvo = ALL_EQUIP_EVOLUTIONS?.[row.item_id] || V20_WEAPON_EVOLUTIONS?.[row.item_id] || null;
    if (wEvo?.stat_mult) {
      atk = Math.round(atk * Number(wEvo.stat_mult.atk || 1));
      def = Math.round(def * Number(wEvo.stat_mult.def || 1));
      spd = Math.round(spd * Number(wEvo.stat_mult.spd || 1));
      hp = Math.round(hp * Number(wEvo.stat_mult.hp || 1));
    }
  }
  const statPower = Math.round(((atk * 3) + (def * 2) + (spd * 2) + Math.floor(hp * 0.5)) * gradeMult);
  return ownerBonus + (getRarityRank(cat, row) * 1_000) + statPower;
}

function sortEligibleItemsBySlot(liveAssets, slotType, targetPetType = null) {
  const { busyEquipIds } = buildBusySets(liveAssets?.busyExp);
  const items = (liveAssets?.items || []).filter((it) => {
    if (Number(it.quantity ?? 1) <= 0) return false;
    const cat = EQUIPMENT_BY_ID[it.item_id];
    const actualSlot = it.item_type || cat?.item_type || cat?.slot;
    if (actualSlot !== slotType) return false;
    if (busyEquipIds.has(String(it.item_id)) && Number(it.quantity ?? 1) <= 1) return false;
    return true;
  });

  items.sort((a, b) => {
    const scoreDiff = computeEligibleItemScore(b, targetPetType) - computeEligibleItemScore(a, targetPetType);
    if (scoreDiff !== 0) return scoreDiff;
    const ca = EQUIPMENT_BY_ID[a.item_id] || {};
    const cb = EQUIPMENT_BY_ID[b.item_id] || {};
    const rarDiff = getRarityRank(cb, b) - getRarityRank(ca, a);
    if (rarDiff !== 0) return rarDiff;
    const evoDiff = Number(Boolean(b.is_evolved)) - Number(Boolean(a.is_evolved));
    if (evoDiff !== 0) return evoDiff;
    const gradeDiff = (ENCHANT_SORT_RANK[String(b.enchant_grade || 'D').toUpperCase()] || 1)
      - (ENCHANT_SORT_RANK[String(a.enchant_grade || 'D').toUpperCase()] || 1);
    if (gradeDiff !== 0) return gradeDiff;
    return String(a.item_id).localeCompare(String(b.item_id));
  });

  return items;
}

function sortEligibleDomainsByKind(liveAssets, kind, catalogMap) {
  const { busyDomainIds } = buildBusySets(liveAssets?.busyExp);
  const rows = (liveAssets?.domains || []).filter((d) => {
    if (Number(d.quantity ?? 1) <= 0) return false;
    const meta = catalogMap[d.entity_id];
    if (!meta && d.entity_kind !== kind) return false;
    if (d.entity_kind && d.entity_kind !== kind) return false;
    if (busyDomainIds.has(String(d.entity_id)) && Number(d.quantity ?? 1) <= 1) return false;
    return true;
  });

  rows.sort((a, b) => {
    const rarDiff = getRarityRank(catalogMap[b.entity_id], b) - getRarityRank(catalogMap[a.entity_id], a);
    if (rarDiff !== 0) return rarDiff;
    return String(a.entity_id).localeCompare(String(b.entity_id));
  });
  return rows;
}

const LINEUP_CARD_CACHE_MAX = 150;
const lineupCardCache = new Map();

function getCachedLineupCard(cacheKey) {
  if (!lineupCardCache.has(cacheKey)) return null;
  const hit = lineupCardCache.get(cacheKey);
  lineupCardCache.delete(cacheKey);
  lineupCardCache.set(cacheKey, hit);
  return hit;
}

function setCachedLineupCard(cacheKey, buffer) {
  if (!buffer) return;
  if (lineupCardCache.has(cacheKey)) lineupCardCache.delete(cacheKey);
  else if (lineupCardCache.size >= LINEUP_CARD_CACHE_MAX) {
    const oldest = lineupCardCache.keys().next().value;
    if (oldest !== undefined) lineupCardCache.delete(oldest);
  }
  lineupCardCache.set(cacheKey, buffer);
}

function buildLineupPayloadFromValidation(cleanId, liveAssets, rowState, validation) {
  const slots = [0, 1, 2].map((i) => {
    const pet = validation.pets[i] || null;
    const gear = validation.equipmentBySlot?.[i] || {};
    return {
      pet_id: pet?.pet_id || null,
      pet_type: pet?.pet_type || '',
      level: Number(pet?.level || 1),
      star: Number(pet?.star || 1),
      enchant_grade: String(pet?.enchant_grade || 'D'),
      is_evolved: Boolean(pet?.is_evolved),
      is_hon_nguyen: Boolean(pet?.is_hon_nguyen),
      power_score: Number(pet?.power_score || 0),
      pet,
      weapon_id: gear.weapon?.item_id || null,
      weapon: gear.weapon || null,
      gem_id: gear.gem?.item_id || null,
      gem: gear.gem || null,
      soul_id: gear.soul?.item_id || null,
      soul: gear.soul || null,
    };
  });
  return {
    userId: cleanId,
    username: pickCleanDisplayValue(liveAssets?.user?.username, 'Tu Sĩ'),
    current_floor: rowState.floor,
    max_floor: TEAM_TOWER_MAX_FLOOR,
    attempts_today: rowState.attemptsToday,
    attempts_remaining: rowState.attemptsRemaining,
    daily_limit: rowState.dailyLimit,
    resets_used_today: rowState.resetsUsedToday,
    domain_id: validation.normalized?.domain_id || null,
    sense_id: validation.normalized?.sense_id || null,
    realm_id: validation.normalized?.realm_id || null,
    domain: validation.domainLoadout?.domain || null,
    sense: validation.domainLoadout?.sense || null,
    realm: validation.domainLoadout?.realm || null,
    synergy_text: validation.synergies?.summaryText || '',
    synergyText: validation.synergies?.summaryText || '',
    synergies: validation.synergies,
    slots,
  };
}

function buildTeamTowerCardUrl(cleanId, liveAssets, rowState, validation) {
  if (!validation?.ok) return publicAssetUrl(TEAM_TOWER_BANNER_FILE);
  const cardData = buildLineupPayloadFromValidation(cleanId, liveAssets, rowState, validation);
  const sig = computeTeamTowerCardSignature(cardData);
  return `${PUBLIC_BASE_URL}/api/team-tower/card/${encodeURIComponent(cleanId)}.webp?sig=${sig}`;
}

function formatTeamTowerHubSummary(cleanId, liveAssets, rowState, validation, todayKey) {
  const nextFloor = Math.min(TEAM_TOWER_MAX_FLOOR, rowState.floor + 1);
  const isAtMaxFloor = rowState.floor >= TEAM_TOWER_MAX_FLOOR;
  const attemptsLeft = rowState.attemptsRemaining;
  const dailyLimit = rowState.dailyLimit;
  const crestTag = em('v22_tri_beast_tower_crest', em('su_arena'));
  const bannerUrl = validation?.ok
    ? buildTeamTowerCardUrl(cleanId, liveAssets, rowState, validation)
    : publicAssetUrl(TEAM_TOWER_BANNER_FILE);
  const crestUrl = publicAssetUrl(TEAM_TOWER_CREST_FILE);

  const slotLines = [];
  if (validation?.ok) {
    for (let i = 0; i < 3; i++) {
      const pet = validation.pets[i];
      const gear = validation.equipmentBySlot[i];
      const pTag = petEmoji(pet.pet_type, em('su_pet_paw'), Boolean(pet.is_evolved), Boolean(pet.is_hon_nguyen));
      const slotName = i === 0 ? `Đội Trưởng #1` : `Chiến Tướng #${i + 1}`;
      const gearNames = [gear.weapon, gear.gem, gear.soul]
        .filter(Boolean)
        .map((g) => `${itemEmoji(g.item_id, em('su_crossed_swords'), Boolean(g.is_evolved))} ${g.item_name || g.item_id}`)
        .join(' | ');
      slotLines.push(`• **${slotName}:** ${pTag} **${pet.pet_name || pet.pet_type}** *(Lv.${pet.level || 1} • ${Number(pet.power_score || 0).toLocaleString('en-US')})*`);
      slotLines.push(`\u00A0\u00A0↳ Pháp Bảo: ${gearNames || 'Chưa trang bị'}`);
    }
    const dl = validation.domainLoadout;
    const domStr = [
      dl.domain ? `${domainEmoji(dl.domain.domain_id, em('su_realm_star'))} ${dl.domain.name}` : null,
      dl.sense ? `${senseEmoji(dl.sense.sense_id, em('su_sparkle'))} ${dl.sense.name}` : null,
      dl.realm ? `${realmEmojiById(dl.realm.realm_id, em('su_arena'))} ${dl.realm.name}` : null,
    ].filter(Boolean).join(' • ');
    slotLines.push(`• **Lãnh Địa Đội Trưởng:** ${domStr || 'Chưa gắn (chỉ Slot #1 kích hoạt)'}`);
    slotLines.push(`• **Cộng Hưởng Đội Hình:** ${validation.synergies.summaryText}`);
  } else {
    slotLines.push(`• **Trạng Thái Đội Hình:** Chưa thiết lập đủ 3 Linh Thú hợp lệ (${validation?.message || 'Bấm Tự Xếp Tối Ưu hoặc Chép Bộ 1-2-3'}).`);
  }

  const bossTag = nextFloor % 10 === 0 ? ' *(Cửa Ải BOSS 3vBoss)*' : ' *(3v3 Hộ Tháp)*';
  const resetNote = rowState.resetsUsedToday > 0 ? ` *(đã dùng ${rowState.resetsUsedToday}/${TEAM_TOWER_DAILY_RESET_LIMIT} Thẻ Reset)*` : ' lượt miễn phí';
  const lines = [
    `• **Tiến Độ Tháp:** Tầng **${rowState.floor}/${TEAM_TOWER_MAX_FLOOR}** • Mục tiêu kế tiếp: **Tầng ${isAtMaxFloor ? TEAM_TOWER_MAX_FLOOR : nextFloor}**${bossTag}`,
    `• **Lượt Ngày (${todayKey}):** **${attemptsLeft}/${dailyLimit}**${resetNote}`,
    ...slotLines,
    ...(validation?.warnings?.length ? validation.warnings.map((w) => `• ${w}`) : []),
  ];

  return {
    success: true,
    userId: cleanId,
    title: `${crestTag} TAM THÚ THẦN THÁP (${rowState.floor}/${TEAM_TOWER_MAX_FLOOR})`,
    description: lines.join('\n'),
    message: lines.join('\n'),
    banner_image_url: bannerUrl,
    crest_url: crestUrl,
    current_floor: rowState.floor,
    total_clears: rowState.totalClears || 0,
    next_floor: isAtMaxFloor ? TEAM_TOWER_MAX_FLOOR : nextFloor,
    max_floor: TEAM_TOWER_MAX_FLOOR,
    attempts_today: rowState.attemptsToday,
    attempts_remaining: attemptsLeft,
    daily_limit: dailyLimit,
    resets_used_today: rowState.resetsUsedToday,
    resets_date: rowState.resetsDate,
    attempts_date: todayKey,
    setup_ready: Boolean(validation?.ok),
    setup_error: validation?.ok ? null : validation?.error,
    warnings: validation?.warnings || [],
    synergies: validation?.synergies || computeTeamTowerSynergies([]),
    slots: validation?.ok ? validation.normalized.slots : null,
    domain_id: validation?.ok ? validation.normalized.domain_id : (rowState.rawRow?.domain_id ?? rowState.rawRow?.slot1_domain_id ?? null),
    sense_id: validation?.ok ? validation.normalized.sense_id : (rowState.rawRow?.sense_id ?? rowState.rawRow?.slot1_sense_id ?? null),
    realm_id: validation?.ok ? validation.normalized.realm_id : (rowState.rawRow?.realm_id ?? rowState.rawRow?.slot1_realm_id ?? null),
    loadout: validation?.ok
      ? {
          ...validation.normalized,
          pets: validation.pets.map((p) => ({
            pet_id: p.pet_id,
            pet_type: p.pet_type,
            pet_name: p.pet_name,
            element: p.element,
            level: p.level,
            power_score: p.power_score,
          })),
        }
      : null,
  };
}

/**
 * Lay Hub Tam Thu Than Thap cho user (khong tu y sua DB neu chua co doi hinh).
 */
export async function getTeamTowerHub(userId, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'TAM THÚ THẦN THÁP');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  const [liveAssets, ttRes] = await Promise.all([
    fetchUserLiveAssets(cleanId, db),
    db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
  ]);

  if (!liveAssets.user) {
    return {
      success: false,
      status: 404,
      error: 'USER_NOT_FOUND',
      title: 'TAM THÚ THẦN THÁP',
      description: 'Không tìm thấy hồ sơ tu sĩ.',
      message: 'Không tìm thấy hồ sơ tu sĩ.',
    };
  }

  const rowState = normalizeTeamTowerStateRow(ttRes?.data || null, todayKey);
  const validation = rowState.rawRow
    ? validateTeamTowerSelection(rowState.rawRow, liveAssets, opts)
    : { ok: false, error: 'TEAM_NOT_CONFIGURED', message: 'Chưa thiết lập đội hình Tam Thú.', warnings: [] };

  return formatTeamTowerHubSummary(cleanId, liveAssets, rowState, validation, todayKey);
}

/**
 * Luu doi hinh Tam Thu sau khi kiem tra chat che chong nhan ban, explorer, dinh cong va giu nguyen /quanli.
 */
export async function saveTeamTowerLoadout(userId, selection = {}, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'LƯU ĐỘI HÌNH TAM THÚ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const [liveAssets, ttRes] = await Promise.all([
      fetchUserLiveAssets(cleanId, db),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
    ]);
    if (!liveAssets.user) {
      return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    }

    const validation = validateTeamTowerSelection(selection, liveAssets, opts);
    if (!validation.ok) {
      return {
        success: false,
        status: 400,
        error: validation.error,
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} LƯU ĐỘI HÌNH THẤT BẠI`,
        description: validation.message,
        message: validation.message,
        warnings: validation.warnings || [],
      };
    }

    const savedRow = await upsertTeamTowerRow(cleanId, db, validation.normalized, ttRes?.data || null, todayKey);
    const rowState = normalizeTeamTowerStateRow(savedRow, todayKey);
    const hub = formatTeamTowerHubSummary(cleanId, liveAssets, rowState, validation, todayKey);
    return {
      ...hub,
      title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} ĐÃ LƯU ĐỘI HÌNH TAM THÚ`,
    };
  });
}

/**
 * 1-Click Tu Xep Toi Uu: chon 3 Linh Thu manh nhat khac loai (bo qua explorer/injured/100% dinh cong),
 * 9 Phap Bao khac item_id + Linh Vuc/Than Thuc/Than Canh tot nhat len Slot #1. Tuyet doi khong xoa /quanli staff.
 */
export async function autoFillTeamTower(userId, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'TỰ XẾP ĐỘI HÌNH TAM THÚ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const [liveAssets, ttRes] = await Promise.all([
      fetchUserLiveAssets(cleanId, db),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
    ]);
    if (!liveAssets.user) {
      return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    }

    const eligiblePets = sortEligiblePets(liveAssets);
    if (eligiblePets.length < 3) {
      return {
        success: false,
        status: 400,
        error: 'NOT_ENOUGH_ELIGIBLE_PETS',
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} KHÔNG ĐỦ 3 LINH THÚ KHÁC LOẠI`,
        description: `Bạn hiện chỉ có **${eligiblePets.length}/3** Linh Thú khác loại đủ điều kiện ra trận (không thương tích, không khám phá \`/explorer\`, không đình công 100%).`,
        message: `Chỉ có ${eligiblePets.length}/3 Linh Thú khác loại đủ điều kiện ra trận.`,
      };
    }

    const chosenPets = eligiblePets.slice(0, 3);
    const weapons = sortEligibleItemsBySlot(liveAssets, 'weapon');
    const gems = sortEligibleItemsBySlot(liveAssets, 'gem');
    const souls = sortEligibleItemsBySlot(liveAssets, 'soul');
    const domains = sortEligibleDomainsByKind(liveAssets, 'domain', DOMAIN_BY_ID);
    const senses = sortEligibleDomainsByKind(liveAssets, 'sense', DIVINE_SENSE_BY_ID);
    const realms = sortEligibleDomainsByKind(liveAssets, 'realm', DIVINE_REALM_BY_ID);

    const assignSlotItemsOptimal = (pets3, pool) => {
      const assigned = [null, null, null];
      const usedIds = new Set();
      // Pass 1: Match each pet to its rightful owner signature relic (highest stage/refine/grade first)
      for (let i = 0; i < pets3.length; i += 1) {
        const petType = pets3[i].pet_type;
        const ownerMatches = pool
          .filter((it) => !usedIds.has(it.item_id) && EQUIPMENT_BY_ID[it.item_id]?.signature_pet_type === petType)
          .sort((a, b) => computeEligibleItemScore(b, petType) - computeEligibleItemScore(a, petType));
        if (ownerMatches.length > 0) {
          assigned[i] = ownerMatches[0];
          usedIds.add(ownerMatches[0].item_id);
        }
      }
      // Pass 2: Fill remaining empty slots with strongest available unused item for that pet
      for (let i = 0; i < pets3.length; i += 1) {
        if (assigned[i]) continue;
        const petType = pets3[i].pet_type;
        const rem = pool
          .filter((it) => !usedIds.has(it.item_id))
          .sort((a, b) => computeEligibleItemScore(b, petType) - computeEligibleItemScore(a, petType));
        if (rem.length > 0) {
          assigned[i] = rem[0];
          usedIds.add(rem[0].item_id);
        }
      }
      return assigned;
    };

    const assignedWeapons = assignSlotItemsOptimal(chosenPets, weapons);
    const assignedGems = assignSlotItemsOptimal(chosenPets, gems);
    const assignedSouls = assignSlotItemsOptimal(chosenPets, souls);

    const selection = {
      slots: [0, 1, 2].map((i) => ({
        pet_id: chosenPets[i].pet_id,
        weapon_id: assignedWeapons[i]?.item_id || null,
        gem_id: assignedGems[i]?.item_id || null,
        soul_id: assignedSouls[i]?.item_id || null,
      })),
      domain_id: domains[0]?.entity_id || null,
      sense_id: senses[0]?.entity_id || null,
      realm_id: realms[0]?.entity_id || null,
    };

    const validation = validateTeamTowerSelection(selection, liveAssets, opts);
    if (!validation.ok) {
      return { success: false, status: 400, error: validation.error, message: validation.message, warnings: validation.warnings };
    }

    const savedRow = await upsertTeamTowerRow(cleanId, db, validation.normalized, ttRes?.data || null, todayKey);
    const rowState = normalizeTeamTowerStateRow(savedRow, todayKey);
    const hub = formatTeamTowerHubSummary(cleanId, liveAssets, rowState, validation, todayKey);
    return {
      ...hub,
      action: 'auto_fill',
      title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} ĐÃ TỰ XẾP TỐI ƯU 3 LINH THÚ`,
    };
  });
}

/**
 * Chep Tu Bo 1-2-3 (`user_loadouts` slot_index 1, 2, 3), tu dong khu trung pet_type & item_id va dien bo khuyet.
 */
export async function copyFromLoadouts123(userId, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'CHÉP TỪ BỘ 1•2•3');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const [liveAssets, ttRes, loadoutsRes] = await Promise.all([
      fetchUserLiveAssets(cleanId, db),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
      db.from('user_loadouts')
        .select('*')
        .eq('user_id', cleanId)
        .in('slot_index', [1, 2, 3])
        .order('slot_index', { ascending: true }),
    ]);

    if (!liveAssets.user) {
      return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    }

    const eligiblePets = sortEligiblePets(liveAssets);
    if (eligiblePets.length < 3) {
      return {
        success: false,
        status: 400,
        error: 'NOT_ENOUGH_ELIGIBLE_PETS',
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} KHÔNG ĐỦ 3 LINH THÚ KHÁC LOẠI`,
        description: `Bạn hiện chỉ có **${eligiblePets.length}/3** Linh Thú khác loại đủ điều kiện để ghép đội hình Tam Thú.`,
        message: `Chỉ có ${eligiblePets.length}/3 Linh Thú khác loại đủ điều kiện ra trận.`,
      };
    }

    const eligiblePetById = new Map();
    const allEligibleById = new Map();
    const userLevel = Math.max(1, Number(liveAssets?.user?.level || 1));
    const { busyPetIds, busyPetTypes } = buildBusySets(liveAssets?.busyExp);

    for (const p of liveAssets.pets) {
      if (Number(p.quantity ?? 1) <= 0) continue;
      const st = String(p.status || 'ready').toLowerCase();
      if (st === 'injured' || st === 'exploring') continue;
      if (busyPetIds.has(String(p.pet_id))) continue;
      if (busyPetTypes.has(String(p.pet_type)) && (liveAssets.pets.filter((x) => x.pet_type === p.pet_type).reduce((s, x) => s + Number(x.quantity ?? 1), 0) <= 1)) continue;
      if (isPetDiscontentStruck(p, userLevel, liveAssets.quanliProfile)) continue;
      allEligibleById.set(String(p.pet_id), p);
    }
    for (const p of eligiblePets) {
      eligiblePetById.set(String(p.pet_id), p);
    }

    const initializedLoadouts = (loadoutsRes?.data || []).filter((l) => l && l.is_initialized !== false);
    const loadoutsByIndex = new Map(initializedLoadouts.map((l) => [Number(l.slot_index), l]));
    const pickedPets = [null, null, null];
    const usedPetTypes = new Set();

    for (const idx of [0, 1, 2]) {
      const lo = loadoutsByIndex.get(idx + 1);
      if (!lo || lo.pet_id == null) continue;
      const candidate = allEligibleById.get(String(lo.pet_id));
      if (candidate && !usedPetTypes.has(String(candidate.pet_type))) {
        pickedPets[idx] = candidate;
        usedPetTypes.add(String(candidate.pet_type));
      }
    }

    for (const idx of [0, 1, 2]) {
      if (pickedPets[idx]) continue;
      const fallback = eligiblePets.find((p) => !usedPetTypes.has(String(p.pet_type)));
      if (fallback) {
        pickedPets[idx] = fallback;
        usedPetTypes.add(String(fallback.pet_type));
      }
    }

    const eligibleWeapons = sortEligibleItemsBySlot(liveAssets, 'weapon');
    const eligibleGems = sortEligibleItemsBySlot(liveAssets, 'gem');
    const eligibleSouls = sortEligibleItemsBySlot(liveAssets, 'soul');
    const eligibleWeaponSet = new Set(eligibleWeapons.map((x) => String(x.item_id)));
    const eligibleGemSet = new Set(eligibleGems.map((x) => String(x.item_id)));
    const eligibleSoulSet = new Set(eligibleSouls.map((x) => String(x.item_id)));

    const usedItemIds = new Set();
    const pickDeduplicatedGear = (key, validSet, pool) => {
      const picked = [null, null, null];
      for (const idx of [0, 1, 2]) {
        const lo = loadoutsByIndex.get(idx + 1);
        const itemId = lo?.[key] ? String(lo[key]) : null;
        if (itemId && validSet.has(itemId) && !usedItemIds.has(itemId)) {
          picked[idx] = itemId;
          usedItemIds.add(itemId);
        }
      }
      for (const idx of [0, 1, 2]) {
        if (picked[idx]) continue;
        const fill = pool.find((it) => !usedItemIds.has(String(it.item_id)));
        if (fill) {
          picked[idx] = String(fill.item_id);
          usedItemIds.add(String(fill.item_id));
        }
      }
      return picked;
    };

    const pickedWeapons = pickDeduplicatedGear('weapon_id', eligibleWeaponSet, eligibleWeapons);
    const pickedGems = pickDeduplicatedGear('gem_id', eligibleGemSet, eligibleGems);
    const pickedSouls = pickDeduplicatedGear('soul_id', eligibleSoulSet, eligibleSouls);

    const activeSlotIdx = [1, 2, 3].includes(Number(liveAssets.user?.active_loadout_slot))
      ? Number(liveAssets.user.active_loadout_slot)
      : 1;
    const preferredOrder = [
      activeSlotIdx,
      ...[1, 2, 3].filter((s) => s !== activeSlotIdx),
    ];
    const domains = sortEligibleDomainsByKind(liveAssets, 'domain', DOMAIN_BY_ID);
    const senses = sortEligibleDomainsByKind(liveAssets, 'sense', DIVINE_SENSE_BY_ID);
    const realms = sortEligibleDomainsByKind(liveAssets, 'realm', DIVINE_REALM_BY_ID);

    const pickDomFromLoadouts = (fieldKey, pool) => {
      for (const sIdx of preferredOrder) {
        const lo = loadoutsByIndex.get(sIdx);
        const rawId = lo?.[fieldKey];
        if (rawId && pool.some((d) => String(d.entity_id) === String(rawId))) return String(rawId);
      }
      return pool[0]?.entity_id || null;
    };

    const selection = {
      slots: [0, 1, 2].map((i) => ({
        pet_id: pickedPets[i]?.pet_id || null,
        weapon_id: pickedWeapons[i] || null,
        gem_id: pickedGems[i] || null,
        soul_id: pickedSouls[i] || null,
      })),
      domain_id: pickDomFromLoadouts('domain_id', domains),
      sense_id: pickDomFromLoadouts('sense_id', senses),
      realm_id: pickDomFromLoadouts('realm_id', realms),
    };

    const validation = validateTeamTowerSelection(selection, liveAssets, opts);
    if (!validation.ok) {
      return { success: false, status: 400, error: validation.error, message: validation.message, warnings: validation.warnings };
    }

    const savedRow = await upsertTeamTowerRow(cleanId, db, validation.normalized, ttRes?.data || null, todayKey);
    const rowState = normalizeTeamTowerStateRow(savedRow, todayKey);
    const hub = formatTeamTowerHubSummary(cleanId, liveAssets, rowState, validation, todayKey);
    return {
      ...hub,
      action: 'copy_loadouts',
      title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} ĐÃ CHÉP & KHỬ TRÙNG TỪ BỘ 1•2•3`,
    };
  });
}

/**
 * Thao toan bo 3 o Linh Thu / Phap Bao / Lanh Dia khoi Tam Thu Than Thap de mo khoa phan ra & tien hoa,
 * giu nguyen tien do tang va luot ngay da dung.
 */
export async function clearTeamTowerLoadout(userId, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'THÁO ĐỘI HÌNH TAM THÚ');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    const [liveAssets, ttRes] = await Promise.all([
      fetchUserLiveAssets(cleanId, db),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
    ]);
    if (!liveAssets.user) {
      return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    }

    const rowState = normalizeTeamTowerStateRow(ttRes?.data || null, todayKey);
    const crestTag = em('v22_tri_beast_tower_crest', em('su_arena'));
    const bannerUrl = publicAssetUrl(TEAM_TOWER_BANNER_FILE);
    const crestUrl = publicAssetUrl(TEAM_TOWER_CREST_FILE);
    const attemptsLeft = rowState.attemptsRemaining;
    const dailyLimit = rowState.dailyLimit;

    if (!rowState.rawRow) {
      const msg = [
        `• **Trạng Thái:** Bạn chưa lưu đội hình nào trong **Tam Thú Thần Tháp**.`,
        `• **Tiến Độ Tháp:** Tầng **${rowState.floor}/${TEAM_TOWER_MAX_FLOOR}** • **Lượt hôm nay:** **${attemptsLeft}/${dailyLimit}**`,
      ].join('\n');
      return {
        success: true,
        already_empty: true,
        action: 'clear',
        userId: cleanId,
        title: `${crestTag} ĐỘI HÌNH TAM THÚ ĐANG TRỐNG`,
        description: msg,
        message: msg,
        banner_image_url: bannerUrl,
        crest_url: crestUrl,
        current_floor: rowState.floor,
        attempts_today: rowState.attemptsToday,
        attempts_remaining: attemptsLeft,
        daily_limit: dailyLimit,
        resets_used_today: rowState.resetsUsedToday,
        setup_ready: false,
      };
    }

    const emptySelection = {
      slots: [
        { pet_id: null, weapon_id: null, gem_id: null, soul_id: null },
        { pet_id: null, weapon_id: null, gem_id: null, soul_id: null },
        { pet_id: null, weapon_id: null, gem_id: null, soul_id: null },
      ],
      domain_id: null,
      sense_id: null,
      realm_id: null,
    };
    const savedRow = await upsertTeamTowerRow(cleanId, db, emptySelection, rowState.rawRow, todayKey, {
      team_tower_floor: rowState.floor,
      total_clears: rowState.totalClears,
      team_tower_attempts_today: rowState.attemptsToday,
      team_tower_attempts_date: rowState.rawRow.team_tower_attempts_date || todayKey,
      resets_used_today: rowState.resetsUsedToday,
      resets_date: rowState.resetsDate,
    });
    if (cleanId) invalidateInventoryCache(cleanId);

    const nextState = normalizeTeamTowerStateRow(savedRow, todayKey);
    const msg = [
      `• **Đã tháo sạch 3 ô Linh Thú, Pháp Bảo và Lãnh Địa** khỏi đội hình **Tam Thú Thần Tháp**!`,
      `• **Mở Khóa Tài Sản:** Các Linh Thú, Pháp Bảo & Lãnh Địa cũ hiện có thể **phân rã** (\`/dismantle\`), **tiến hóa** (\`/tienhoa\`) hoặc **dung luyện** bình thường.`,
      `• **Tiến Độ Bảo Lưu:** Vẫn giữ nguyên **Tầng ${nextState.floor}/${TEAM_TOWER_MAX_FLOOR}** • **Lượt còn lại:** **${attemptsLeft}/${dailyLimit}** *(dùng **1-Click Tự Xếp Tối Ưu** hoặc **Chép Từ Bộ 1•2•3** để xếp lại đội hình)*.`,
    ].join('\n');

    return {
      success: true,
      action: 'clear',
      userId: cleanId,
      title: `${crestTag} ĐÃ THÁO ĐỘI HÌNH TAM THÚ`,
      description: msg,
      message: msg,
      banner_image_url: bannerUrl,
      crest_url: crestUrl,
      current_floor: nextState.floor,
      total_clears: nextState.totalClears,
      attempts_today: nextState.attemptsToday,
      attempts_remaining: attemptsLeft,
      daily_limit: dailyLimit,
      resets_used_today: nextState.resetsUsedToday,
      setup_ready: false,
      slots: null,
      domain_id: null,
      sense_id: null,
      realm_id: null,
    };
  });
}

/**
 * Ket xuat anh doi hinh 3v3 Tam Thu Than Thap (1600x800 WebP) theo du lieu live hoac mock DB.
 */
export async function getTeamTowerLineupCardImage(userId, opts = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'INVALID_USER_ID', message: 'ID người dùng không hợp lệ.' };
  }
  const db = resolveDb(opts);
  if (!db) {
    return { ok: false, status: 503, error: 'DB_UNAVAILABLE', message: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }
  const now = opts.now instanceof Date ? opts.now : new Date();
  const todayKey = getVnDateKey(now);

  const [liveAssets, ttRes] = await Promise.all([
    fetchUserLiveAssets(cleanId, db),
    db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
  ]);
  if (!liveAssets.user) {
    return { ok: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
  }
  const rowState = normalizeTeamTowerStateRow(ttRes?.data || null, todayKey);
  if (!rowState.rawRow) {
    return { ok: false, status: 404, error: 'TEAM_NOT_CONFIGURED', message: 'Chưa thiết lập đội hình Tam Thú.' };
  }

  const validation = validateTeamTowerSelection(rowState.rawRow, liveAssets, opts);
  if (!validation.ok) {
    return { ok: false, status: 404, error: validation.error || 'TEAM_NOT_CONFIGURED', message: validation.message };
  }

  const cardData = buildLineupPayloadFromValidation(cleanId, liveAssets, rowState, validation);
  const sig = computeTeamTowerCardSignature(cardData);
  const cacheKey = `${cleanId}:${sig}`;
  const cached = getCachedLineupCard(cacheKey);
  if (cached) {
    return { ok: true, buffer: cached, sig };
  }

  const compiledUnits = await compileUserTeamUnits(cleanId, liveAssets, validation, now).catch(() => null);
  if (Array.isArray(compiledUnits) && compiledUnits.length === 3) {
    for (let i = 0; i < 3; i++) {
      cardData.slots[i].cp = Math.round(Number(compiledUnits[i]?.powerScore || cardData.slots[i].power_score || 0));
    }
    cardData.total_cp = cardData.slots.reduce((s, x) => s + Number(x.cp || 0), 0);
  }

  const buffer = await renderTeamTowerLineupCard({ ...cardData, sig }, opts);
  setCachedLineupCard(cacheKey, buffer);
  return { ok: true, buffer, sig };
}

function getPoolByRarity(list, minRanks) {
  const rankSet = new Set(minRanks);
  const publicList = list.filter((it) => !it.is_exclusive_fuyumi);
  const baseList = publicList.length > 0 ? publicList : list;
  const filtered = baseList.filter((it) => rankSet.has(normalizeRarityKey(it.rarity_key)));
  return filtered.length > 0 ? filtered : baseList;
}

const NON_FUYUMI_EVO_PET_TYPES = Object.freeze(
  Object.keys(ALL_PET_EVOLUTIONS).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return pt !== 'cuu_vi_hong_ho' && Boolean(meta) && !meta.is_exclusive_fuyumi;
  }),
);
const NON_FUYUMI_HN_PET_TYPES = Object.freeze(
  Object.keys(ALL_V20_HON_NGUYEN_BY_PET).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return pt !== 'cuu_vi_hong_ho' && Boolean(meta) && !meta.is_exclusive_fuyumi;
  }),
);
const NON_FUYUMI_EVO_PET_POOL = Object.freeze(
  NON_FUYUMI_EVO_PET_TYPES.map((pt) => PET_BY_TYPE[pt]).filter(Boolean),
);
const NON_FUYUMI_HN_PET_POOL = Object.freeze(
  NON_FUYUMI_HN_PET_TYPES.map((pt) => PET_BY_TYPE[pt]).filter(Boolean),
);
const EVOLVED_WEAPON_POOL = Object.freeze(
  Object.keys(V20_WEAPON_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && !eq.is_exclusive_fuyumi),
);

/**
 * Tao doi hinh Ho Thap cho tang 1..300 (3v3 thuong hoac 3vBoss khi floor % 10 === 0).
 */
export async function buildTeamTowerGuardianUnits(floor) {
  const cleanFloor = Math.max(1, Math.min(TEAM_TOWER_MAX_FLOOR, Math.floor(Number(floor) || 1)));
  const isBoss = cleanFloor % 10 === 0;
  const bossAoeSplashPct = isBoss
    ? Number((0.25 + ((cleanFloor / 10 - 1) / 29) * 0.30).toFixed(4))
    : 0;

  const rng = createSeededRng(hashString32(`team_tower_v22_floor_${cleanFloor}`));
  const level = Math.min(100, Math.round(20 + ((cleanFloor - 1) / 299) * 80));
  const star = Math.min(10, Math.round(2 + (cleanFloor / 300) * 8));
  const unitCount = isBoss ? 1 : 3;

  // Calibrated baseComputedPower curve (~6,000 at F1 -> ~356,000 per unit / ~480,000 Boss at F300)
  const progress = (cleanFloor - 1) / 299;
  const baseUnitPower = Math.round(6000 + Math.pow(progress, 2.2) * 350000);
  const targetPower = isBoss ? Math.round(baseUnitPower * 1.35) : baseUnitPower;

  let petPool = PET_CATALOG;
  let itemRarities = ['common', 'rare'];
  let domRarities = ['rare', 'epic'];
  let isEvolved = false;
  let isHonNguyen = false;
  let isWeaponEvolved = false;

  if (cleanFloor >= 200) {
    petPool = NON_FUYUMI_HN_PET_POOL.length > 0
      ? NON_FUYUMI_HN_PET_POOL
      : getPoolByRarity(PET_CATALOG, ['mythic', 'supreme', 'unique_supreme']);
    itemRarities = ['mythic', 'unique_supreme'];
    domRarities = ['mythic', 'unique_supreme'];
    isEvolved = true;
    isHonNguyen = true;
    isWeaponEvolved = true;
  } else if (cleanFloor >= 100) {
    petPool = NON_FUYUMI_EVO_PET_POOL.length > 0
      ? NON_FUYUMI_EVO_PET_POOL
      : getPoolByRarity(PET_CATALOG, ['legendary', 'mythic', 'supreme']);
    itemRarities = ['legendary', 'mythic'];
    domRarities = ['legendary', 'mythic'];
    isEvolved = true;
    isWeaponEvolved = cleanFloor >= 150;
  } else if (cleanFloor >= 80) {
    petPool = NON_FUYUMI_EVO_PET_POOL.length > 0
      ? NON_FUYUMI_EVO_PET_POOL
      : getPoolByRarity(PET_CATALOG, ['rare', 'epic', 'legendary']);
    itemRarities = ['epic', 'legendary'];
    domRarities = ['epic', 'legendary'];
    isEvolved = true;
  } else if (cleanFloor >= 41) {
    petPool = getPoolByRarity(PET_CATALOG, ['rare', 'epic', 'legendary']);
    itemRarities = ['epic', 'legendary'];
    domRarities = ['epic', 'legendary'];
  } else {
    petPool = getPoolByRarity(PET_CATALOG, ['common', 'rare', 'epic']);
  }

  const weapons = (isWeaponEvolved && EVOLVED_WEAPON_POOL.length > 0)
    ? EVOLVED_WEAPON_POOL
    : getPoolByRarity(EQUIPMENT_CATALOG.filter((e) => (e.item_type || e.slot) === 'weapon'), itemRarities);
  const gems = getPoolByRarity(EQUIPMENT_CATALOG.filter((e) => (e.item_type || e.slot) === 'gem'), itemRarities);
  const souls = getPoolByRarity(EQUIPMENT_CATALOG.filter((e) => (e.item_type || e.slot) === 'soul'), itemRarities);
  const domPool = getPoolByRarity(DOMAIN_CATALOG, domRarities);
  const sensePool = getPoolByRarity(DIVINE_SENSE_CATALOG, domRarities);
  const realmPool = getPoolByRarity(DIVINE_REALM_CATALOG, domRarities);

  const leaderDomainObj = cleanFloor >= 30 ? domPool[Math.floor(rng() * domPool.length)] : null;
  const leaderSenseObj = cleanFloor >= 50 ? sensePool[Math.floor(rng() * sensePool.length)] : null;
  const leaderRealmObj = cleanFloor >= 80 ? realmPool[Math.floor(rng() * realmPool.length)] : null;

  const usedPetTypes = new Set();
  const units = [];

  for (let i = 0; i < unitCount; i++) {
    let petMeta = petPool[Math.floor(rng() * petPool.length)];
    for (let retry = 0; retry < 10 && usedPetTypes.has(petMeta.pet_type); retry++) {
      petMeta = petPool[Math.floor(rng() * petPool.length)];
    }
    usedPetTypes.add(petMeta.pet_type);

    const wMeta = weapons[Math.floor(rng() * weapons.length)];
    const gMeta = gems[Math.floor(rng() * gems.length)];
    const sMeta = souls[Math.floor(rng() * souls.length)];
    const hasEvoWeapon = isWeaponEvolved && Boolean(V20_WEAPON_EVOLUTIONS?.[wMeta.item_id]);
    const hasHnPet = isHonNguyen && Boolean(ALL_V20_HON_NGUYEN_BY_PET?.[petMeta.pet_type]);
    const hasEvoPet = isEvolved && Boolean(ALL_PET_EVOLUTIONS?.[petMeta.pet_type]);

    const unitId = isBoss ? `ttower_${cleanFloor}_boss` : `ttower_${cleanFloor}_${i + 1}`;
    const unitTitle = isBoss
      ? `Tháp Chủ Tầng ${cleanFloor}`
      : `Hộ Tháp Tầng ${cleanFloor} #${i + 1}`;

    const makeProfile = (scale) => ({
      user_id: unitId,
      username: unitTitle,
      isNpc: true,
      isBoss,
      level,
      avatar_frame: hasHnPet ? 'frame_van_thu_chi_ton' : 'default',
      domain_loadout: i === 0
        ? { domain: leaderDomainObj, sense: leaderSenseObj, realm: leaderRealmObj }
        : { domain: null, sense: null, realm: null },
      pet: {
        pet_type: petMeta.pet_type,
        pet_name: isBoss ? `[BOSS] ${petMeta.pet_name}` : petMeta.pet_name,
        rarity: hasHnPet ? 'Tối Thượng Hồn Nguyên' : (hasEvoPet ? 'Tối Thượng Chân Thần' : petMeta.rarity),
        rarity_key: hasHnPet ? 'hon_nguyen' : petMeta.rarity_key,
        element: petMeta.element,
        level,
        star,
        enchant_grade: cleanFloor >= 120 ? 'S' : (cleanFloor >= 60 ? 'A' : 'B'),
        enchant_applied: true,
        is_evolved: hasEvoPet,
        evo_stats_applied: hasEvoPet,
        is_hon_nguyen: hasHnPet,
        hn_stats_applied: hasHnPet,
        ignoreDiscontent: true,
        base_atk: Math.max(20, Math.round((petMeta.base_atk || 200) * scale)),
        base_def: Math.max(15, Math.round((petMeta.base_def || 120) * scale)),
        base_spd: Math.max(15, Math.round((petMeta.base_spd || 150) * scale)),
        hax_skill: petMeta.hax_skill,
        hax_description: petMeta.hax_description,
        equipment: {
          weapon: wMeta ? { ...wMeta, slot: 'weapon', enchant_grade: cleanFloor >= 120 ? 'S' : 'A', is_evolved: hasEvoWeapon } : null,
          gem: gMeta ? { ...gMeta, slot: 'gem', enchant_grade: cleanFloor >= 120 ? 'S' : 'A' } : null,
          soul: sMeta ? { ...sMeta, slot: 'soul', enchant_grade: cleanFloor >= 120 ? 'S' : 'A' } : null,
        },
      },
    });

    const approxBase = Math.max(1, Number(petMeta.base_power || 3000));
    const probeScale = Math.max(0.5, targetPower / (approxBase * 1.6));
    const [baseline, probe] = await Promise.all([
      compileCombatant(makeProfile(0.05), 'defender', { ignoreDiscontent: true }),
      compileCombatant(makeProfile(probeScale), 'defender', { ignoreDiscontent: true }),
    ]);
    const slope = Math.max(1, probe.powerScore - baseline.powerScore);
    const calibrated = Math.max(0.05, probeScale * (Math.max(100, targetPower - baseline.powerScore) / slope));
    const unit = await compileCombatant(makeProfile(calibrated), 'defender', { ignoreDiscontent: true });
    unit.id = unitId;
    unit.slotIndex = i;
    if (isBoss) {
      unit.isBoss = true;
      unit.teamTowerBoss = true;
      unit.aoeSplashPct = bossAoeSplashPct;
      unit.bossAoeSplashPct = bossAoeSplashPct;
      const bossHpMult = 1.6 + (cleanFloor / 300) * 1.4;
      unit.maxHp = Math.round(unit.maxHp * bossHpMult);
      unit.initialMaxHp = unit.maxHp;
      unit.currentHp = unit.maxHp;
      unit.critRate = Math.min(0.65, Math.max(unit.critRate || 0.1, 0.14 + (cleanFloor / 300) * 0.22));
    }
    units.push(unit);
  }

  return {
    floor: cleanFloor,
    isBoss,
    bossAoeSplashPct,
    mode: isBoss ? '3vBoss' : '3v3',
    units,
  };
}

export async function compileUserTeamUnits(cleanId, liveAssets, validation, now = new Date()) {
  const user = liveAssets.user;
  const userLevel = Math.max(1, Number(user.level || 1));
  const avatarUrl = user.avatar_url || null;
  const avatarFrame = user.avatar_frame || 'default';
  const displayName = pickCleanDisplayValue(user.username, user.discord_name, `Tu Sĩ ${cleanId.slice(-4)}`);
  const marryBuffs = user.marry_user_id
    ? computeMarriageBuffs(user.marry_ring_id || 'ring_common', user.marry_date, now)
    : null;
  const roleBuffs = computeRoleBuffTotalsFromList(
    resolveActiveEquippedRoleIds(liveAssets.roles, userLevel, now),
    userLevel,
  );
  const { synergies } = validation;
  const compiledUnits = [];

  for (let i = 0; i < 3; i++) {
    const petRow = validation.pets[i];
    const gear = validation.equipmentBySlot[i];
    const catPet = PET_BY_TYPE[petRow.pet_type] || {};
    const rarityKey = normalizeRarityKey(petRow.rarity_key || petRow.pet_rarity || catPet.rarity_key || 'common');
    const resolvedD = resolveEffectiveDiscontent(petRow.discontent ?? 0, { rarity_key: rarityKey }, userLevel);
    const statusLower = String(petRow.status || 'ready').toLowerCase();
    const frozen = statusLower === 'exploring' || statusLower === 'injured';

    const profileObj = {
      user_id: cleanId,
      ownerUserId: cleanId,
      username: i === 0 ? `${displayName} (Đội Trưởng)` : `${displayName} (#${i + 1})`,
      avatar_url: avatarUrl,
      avatar_frame: avatarFrame,
      level: userLevel,
      married: marryBuffs
        ? { ...marryBuffs, power_bonus_pct: Number(marryBuffs.total_power_bonus_pct || 0) }
        : null,
      role_pet_power_bonus_pct: Number(roleBuffs?.petPowerBonusPct || 0),
      quanli_profile: liveAssets.quanliProfile || null,
      domain_loadout: i === 0 ? validation.domainLoadout : { domain: null, sense: null, realm: null },
      pet: {
        ...catPet,
        ...petRow,
        base_atk: petRow.atk != null ? Number(petRow.atk) : Number(petRow.base_atk ?? catPet.base_atk ?? 200),
        base_def: petRow.def != null ? Number(petRow.def) : Number(petRow.base_def ?? catPet.base_def ?? 100),
        base_spd: petRow.spd != null ? Number(petRow.spd) : Number(petRow.base_spd ?? catPet.base_spd ?? 150),
        enchant_applied: Boolean(petRow.enchant_applied),
        evo_stats_applied: petRow.evo_stats_applied !== undefined ? Boolean(petRow.evo_stats_applied) : Boolean(petRow.is_evolved),
        hn_stats_applied: petRow.hn_stats_applied !== undefined ? Boolean(petRow.hn_stats_applied) : Boolean(petRow.is_hon_nguyen),
        equipment: {
          weapon: gear.weapon || null,
          gem: gear.gem || null,
          soul: gear.soul || null,
        },
      },
    };

    const unit = await compileCombatant(profileObj, 'attacker', {
      preloadedBusyExp: liveAssets.busyExp,
      preloadedDiscontentState: {
        hasPet: true,
        rawDiscontent: resolvedD.effectiveDiscontent,
        isFrozen: frozen,
      },
    });

    unit.id = `${cleanId}#${i + 1}`;
    unit.ownerUserId = cleanId;
    unit.slotIndex = i;

    const prevComputedPower = Math.max(1, unit.atk * 3 + unit.def * 2 + unit.spd * 2 + (Number(unit.level) || 1) * 50);

    if (synergies.atkPct > 0) {
      unit.atk = Math.round(unit.atk * (1 + synergies.atkPct / 100));
      unit.baseAtk = Math.round((unit.baseAtk || unit.atk) * (1 + synergies.atkPct / 100));
    }
    if (synergies.defPct > 0) {
      unit.def = Math.round(unit.def * (1 + synergies.defPct / 100));
      unit.baseDef = Math.round((unit.baseDef || unit.def) * (1 + synergies.defPct / 100));
    }
    if (synergies.spdPct > 0) {
      unit.spd = Math.round(unit.spd * (1 + synergies.spdPct / 100));
      unit.baseSpd = Math.round((unit.baseSpd || unit.spd) * (1 + synergies.spdPct / 100));
    }
    if (synergies.hpPct > 0) {
      const hpMult = 1 + synergies.hpPct / 100;
      const nextMaxHp = Math.round(unit.maxHp * hpMult);
      unit.initialMaxHp = unit.initialMaxHp !== undefined
        ? Math.round(unit.initialMaxHp * hpMult)
        : nextMaxHp;
      unit.maxHp = nextMaxHp;
      unit.currentHp = nextMaxHp;
    }

    if (synergies.atkPct > 0 || synergies.defPct > 0 || synergies.spdPct > 0 || synergies.hpPct > 0) {
      const nextComputedPower = unit.atk * 3 + unit.def * 2 + unit.spd * 2 + (Number(unit.level) || 1) * 50;
      const statRatio = nextComputedPower / prevComputedPower;
      const scaledPrevPower = Math.round((Number(unit.powerScore) || prevComputedPower) * statRatio);
      unit.powerScore = Math.max(100, nextComputedPower, scaledPrevPower);
    }

    unit.synergyBonuses = {
      startShieldPct: synergies.startShieldPct,
      defPiercePct: synergies.defPiercePct,
      haxBonusPct: synergies.haxBonusPct,
    };

    compiledUnits.push(unit);
  }

  return compiledUnits;
}

async function computeEffectiveLtReward(cleanId, baseLt, liveAssets, db) {
  const base = Math.max(0, Math.round(Number(baseLt) || 0));
  if (db === defaultSupabase) {
    return applyAllSourceLtBonus(cleanId, base).catch(() => ({ finalLt: base, bonusPct: 0, totalPct: 0 }));
  }
  const activePet = liveAssets.pets.find((p) => p.is_active) || liveAssets.pets[0] || null;
  let bondPct = 0;
  if (activePet) {
    const tierState = computeBondTierState(activePet);
    bondPct = Number(computeBondBuffsForTier(tierState.tier, activePet).allSourceLtPct || 0);
  }
  const bonusLt = bondPct > 0 ? Math.round(base * (bondPct / 100)) : 0;
  return {
    finalLt: Math.max(1, base + bonusLt),
    bonusLt,
    bonusPct: bondPct,
    totalPct: bondPct,
  };
}

async function grantBondPointsForThreePets(cleanId, pets, amountPerPet, db, now) {
  if (db === defaultSupabase) {
    const results = [];
    for (const pet of pets) {
      const r = await grantCombatBondPoints(cleanId, 'team_tower', amountPerPet, {
        petId: pet.pet_id,
        now,
      }).catch(() => ({ gainedPoints: 0 }));
      results.push(r);
    }
    return results.reduce((s, r) => s + Number(r?.gainedPoints ?? r?.gained ?? 0), 0);
  }

  const todayKey = getVnDateKey(now);
  let totalGained = 0;
  for (const pet of pets) {
    const bondBefore = computeBondTierState(pet);
    if (bondBefore.isMaxTier) continue;
    const sameDay = String(pet.daily_combat_bond_date || '') === todayKey;
    const usedToday = sameDay ? Math.max(0, Number(pet.daily_tower_vein_bond_pts || 0)) : 0;
    const remainingCap = Math.max(0, PET_BOND_COMBAT_TOWER_VEIN_DAILY_CAP - usedToday);
    const maxRoom = Math.max(0, bondBefore.maxPoints - bondBefore.points);
    const addPts = Math.min(amountPerPet, remainingCap, maxRoom);
    if (addPts <= 0) continue;

    const { data: rpcPts, error: rpcErr } = await db.rpc('rpc_quanli_atomic_bond_add', {
      p_pet_id: pet.pet_id,
      p_delta: addPts,
      p_max_pts: bondBefore.maxPoints,
    });
    if (rpcErr) {
      throw new Error(`[TeamTower:bondRpc] ${rpcErr.message || 'RPC_ERROR'}`);
    }
    const nextPoints = Math.min(bondBefore.maxPoints, Number(rpcPts ?? (bondBefore.points + addPts)));
    const nextState = computeBondTierState(pet, nextPoints);
    const petPatch = {
      affection_tier: nextState.tier,
      daily_tower_vein_bond_pts: usedToday + addPts,
      daily_combat_bond_date: todayKey,
    };

    if (nextState.tier >= 10 && (pet.is_evolved || pet.pet_type === 'cuu_vi_hong_ho') && pet.pet_type) {
      const frameId = getBondFrameIdForPet(pet.pet_type);
      if (frameId) {
        const { error: frameErr } = await db.from('user_frames').upsert(
          { user_id: cleanId, frame_id: frameId, purchased_at: now.toISOString() },
          { onConflict: 'user_id,frame_id' },
        );
        if (frameErr) {
          throw new Error(`[TeamTower:bondFrame] ${frameErr.message || 'DB_ERROR'}`);
        }
        petPatch.bond_frame_unlocked = true;
      }
    }

    const { error: petErr } = await db
      .from('user_pets')
      .update(petPatch)
      .eq('pet_id', pet.pet_id);
    if (petErr) {
      throw new Error(`[TeamTower:bondPetUpdate] ${petErr.message || 'DB_ERROR'}`);
    }
    totalGained += addPts;
  }
  return totalGained;
}

/**
 * Khieu chien tang tiep theo trong Tam Thu Than Thap (F1 -> F300).
 * - Khoa bang withGlobalUserLock(cleanId)
 * - 5 luot/ngay (00:00 UTC+7 reset)
 * - Tang thuong 3v3; Tang chia het cho 10 la 3vBoss voi aoeSplashPct 0.25 -> 0.55
 * - Tran 30 hiep hoa hoac het gio -> Phe Thu (Tower) thang (chan 3-Tank stall)
 * - Phan thuong: LT, Linh Qua (farm_essence), +2 Thien Cam cho CA 3 Linh Thu, da/ve/manh moc 5/10/50..300,
 *   0.8% unique_forge_reset_card o F200-F300 *0 Boss, va F300 1-time hon_nguyen_dao_tinh + frame_van_thu_chi_ton.
 */
export async function challengeTeamTower(userId, opts = {}) {
  const ctx = validateEntryContext(userId, opts, 'TAM THÚ THẦN THÁP');
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

  return withGlobalUserLock(cleanId, async () => {
    const [liveAssets, ttRes] = await Promise.all([
      fetchUserLiveAssets(cleanId, db),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
    ]);

    if (!liveAssets.user) {
      return { success: false, status: 404, error: 'USER_NOT_FOUND', message: 'Không tìm thấy hồ sơ tu sĩ.' };
    }

    const rowState = normalizeTeamTowerStateRow(ttRes?.data || null, todayKey);
    if (!rowState.rawRow) {
      return {
        success: false,
        status: 400,
        error: 'TEAM_NOT_CONFIGURED',
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} CHƯA XẾP ĐỘI HÌNH`,
        description: 'Bạn chưa thiết lập đội hình **Tam Thú Thần Tháp**. Hãy bấm **1-Click Tự Xếp Tối Ưu** hoặc **Chép Từ Bộ 1•2•3** trước!',
        message: 'Chưa thiết lập đội hình Tam Thú Thần Tháp.',
      };
    }

    if (rowState.floor >= TEAM_TOWER_MAX_FLOOR) {
      return {
        success: false,
        status: 400,
        error: 'TEAM_TOWER_MAXED',
        title: `${em('v22_tri_beast_tower_crest', em('su_winner_trophy'))} ĐÃ CHINH PHỤC ĐỈNH THÁP`,
        description: `Chúc mừng đạo hữu đã chinh phục trọn vẹn đỉnh cao **Tầng ${TEAM_TOWER_MAX_FLOOR}/${TEAM_TOWER_MAX_FLOOR}** của **Tam Thú Thần Tháp**!`,
        message: `Chúc mừng đạo hữu đã chinh phục đỉnh cao Tầng ${TEAM_TOWER_MAX_FLOOR}/${TEAM_TOWER_MAX_FLOOR} của Tam Thú Thần Tháp!`,
        current_floor: rowState.floor,
        attempts_used: rowState.attemptsToday,
        attempts_remaining: rowState.attemptsRemaining,
      };
    }

    if (rowState.attemptsToday >= rowState.dailyLimit) {
      return {
        success: false,
        status: 400,
        error: 'TEAM_TOWER_LIMIT_REACHED',
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} HẾT LƯỢT THÁP HÔM NAY`,
        description: `Bạn đã dùng hết **${rowState.attemptsToday}/${rowState.dailyLimit}** lượt Tam Thú Thần Tháp hôm nay${rowState.resetsUsedToday === 0 ? ` *(có thể dùng ${em('team_tower_reset_card')} **Thẻ Tẩy Tủy Tam Thú** hoặc chờ hồi lại vào **00:00 UTC+7**)*` : ' (hồi lại vào **00:00 UTC+7**)'}.`,
        message: `Đã hết ${rowState.attemptsToday}/${rowState.dailyLimit} lượt Tam Thú Thần Tháp hôm nay.`,
        current_floor: rowState.floor,
        attempts_used: rowState.attemptsToday,
        attempts_remaining: 0,
        daily_limit: rowState.dailyLimit,
      };
    }

    const validation = validateTeamTowerSelection(rowState.rawRow, liveAssets, opts);
    if (!validation.ok) {
      return {
        success: false,
        status: 400,
        error: validation.error,
        title: `${em('v22_tri_beast_tower_crest', em('su_arena'))} ĐỘI HÌNH KHÔNG HỢP LỆ`,
        description: validation.message,
        message: validation.message,
        warnings: validation.warnings || [],
      };
    }

    const targetFloor = rowState.floor + 1;
    const isFirstClear = targetFloor > Number(rowState.floor || 0);

    const [teamA, guardian] = await Promise.all([
      compileUserTeamUnits(cleanId, liveAssets, validation, now),
      buildTeamTowerGuardianUnits(targetFloor),
    ]);

    const battle = await simulateTeamBattle(teamA, guardian.units, {
      mode: guardian.mode,
      maxTurns: 60,
      defenderWinsOnTimeout: true,
      shareLeaderDomainForSetBonus: true,
      synergySummaryA: validation.synergies.summaryText,
      veinLabel: `Tam Thú Thần Tháp — Tầng ${targetFloor}`,
      contextTitle: `Tam Thú Thần Tháp — Tầng ${targetFloor}`,
      winText: 'TAM THÚ ĐẠI THẮNG!',
      loseText: 'HỘ THÁP GIỮ VỮNG TẦNG THÁP!',
      leftTitle: `Đội Tam Thú (${cleanId === liveAssets.user.user_id ? pickCleanDisplayValue(liveAssets.user.username, 'Tu Sĩ') : 'Tu Sĩ'})`,
      rightTitle: guardian.isBoss ? `BOSS Hộ Tháp Tầng ${targetFloor}` : `Tam Thú Hộ Tháp Tầng ${targetFloor}`,
      bannerFile: TEAM_TOWER_BANNER_FILE,
      rng,
    });

    if (opts.preRender !== false && battle?.battleId) {
      void withCanvasRenderSlot(`vein:${battle.battleId}:webp`, async () => {
        const hit = getCachedTurnBuffer(battle.battleId, 'team_final');
        if (hit) return hit;
        const buf = await renderTeamBattleCard(battle, { format: 'webp', renderTarget: 'team_battle' });
        if (buf) setCachedTurnBuffer(battle.battleId, 'team_final', buf);
        return buf;
      }).catch(() => null);
    }

    const won = battle.winnerSide === 'A';
    const nextAttemptsUsed = rowState.attemptsToday + 1;
    const newFloor = won ? Math.max(rowState.floor, targetFloor) : rowState.floor;
    const nextTotalClears = rowState.totalClears + (won ? 1 : 0);

    const rewardSummary = {
      reward_linh_thach: 0,
      reward_farm_essence: 0,
      reward_bond_points: 0,
      reward_star_stones: 0,
      reward_enchant_stones: 0,
      reward_pet_tickets: 0,
      reward_equip_tickets: 0,
      reward_chan_than_binh_manh: 0,
      reward_unique_forge_reset_card: 0,
      reward_cross_reset_card: null,
      reward_cross_reset_card_capped: false,
      reward_chaos_shards: 0,
      reward_evo_crystals: 0,
      reward_absolute_stones: 0,
      reward_hon_nguyen_dao_tinh: 0,
      unlocked_frame_id: null,
    };

    const grantItem = async (itemId, qty) => {
      if (!qty || qty <= 0) return 0;
      const meta = ALL_CONSUMABLE_BY_ID[itemId];
      const cat = meta?.category || 'consumable';
      const maxStack = meta?.max_stack ?? null;
      let adjRes = await adjustInventoryQtyAtomic(cleanId, itemId, cat, qty, maxStack, { client: db });
      if (!adjRes?.ok && adjRes?.error === 'EXCEEDS_MAX_STACK' && maxStack !== null) {
        const { data: curInv } = await db
          .from('user_inventory')
          .select('quantity')
          .eq('user_id', cleanId)
          .eq('item_id', itemId)
          .maybeSingle();
        const room = Math.max(0, maxStack - Number(curInv?.quantity || 0));
        if (room > 0) {
          adjRes = await adjustInventoryQtyAtomic(cleanId, itemId, cat, room, maxStack, { client: db });
          return adjRes?.ok ? room : 0;
        }
        return 0;
      }
      return adjRes?.ok ? qty : 0;
    };

    let grantedLtRollback = 0;
    let grantedEssenceRollback = 0;
    try {
      if (won) {
        let f300ShouldGrantHn = false;
        if (isFirstClear && targetFloor === TEAM_TOWER_MAX_FLOOR) {
          const { data: pityRow, error: pityReadErr } = await db
            .from('v20_pity_claims')
            .select('*')
            .eq('user_id', cleanId)
            .maybeSingle();
          if (pityReadErr) {
            throw new Error(`[TeamTower:f300ReadPity] ${pityReadErr.message || 'DB_ERROR'}`);
          }

          if (!pityRow?.team_tower_300_hn) {
            // Claim 1-time flag BEFORE granting Hon Nguyen Dao Tinh or any F300 rewards
            const { error: pityUpErr } = await db.from('v20_pity_claims').upsert(
              { user_id: cleanId, team_tower_300_hn: true, updated_at: now.toISOString() },
              { onConflict: 'user_id' },
            );
            if (pityUpErr) {
              throw new Error(`[TeamTower:f300UpsertPity] ${pityUpErr.message || 'DB_ERROR'}`);
            }
            f300ShouldGrantHn = true;
          }
        }

        const baseLt = computeTeamTowerFloorBaseLt(targetFloor);
        const milestoneLt = isFirstClear ? Number(TEAM_TOWER_MILESTONE_LT[targetFloor] || 0) : 0;
        const { finalLt } = await computeEffectiveLtReward(cleanId, baseLt + milestoneLt, liveAssets, db);
        const ltAdj = await adjustUserLinhThachAtomic(cleanId, finalLt, { client: db });
        if (!ltAdj.ok) {
          throw new Error(`[TeamTower:ltAdj] ${ltAdj.error || 'LT_ADJUST_FAILED'}`);
        }
        grantedLtRollback = finalLt;
        rewardSummary.reward_linh_thach = finalLt;
        rewardSummary.reward_milestone_lt = milestoneLt;

        const essenceGain = Math.round((8 + Math.floor(targetFloor / 15)) * (guardian.isBoss ? 1.5 : 1));
        const essAdj = await adjustUserFarmEssenceAtomic(cleanId, essenceGain, { client: db });
        if (!essAdj.ok) {
          throw new Error(`[TeamTower:updateEssence] ${essAdj.error || 'ESSENCE_ADJUST_FAILED'}`);
        }
        grantedEssenceRollback = essenceGain;
        rewardSummary.reward_farm_essence = essenceGain;

        rewardSummary.reward_bond_points = await grantBondPointsForThreePets(
          cleanId,
          validation.pets,
          2,
          db,
          now,
        );

        if (isFirstClear && targetFloor % 5 === 0) {
          rewardSummary.reward_star_stones = await grantItem('pet_star_stone', 2);
          rewardSummary.reward_enchant_stones = await grantItem('enchant_stone', 2);
        }

        if (isFirstClear && targetFloor % 10 === 0) {
          rewardSummary.reward_pet_tickets = await grantItem('gacha_ticket_pet', 1);
          rewardSummary.reward_equip_tickets = await grantItem('gacha_ticket_equip', 1);
          if (targetFloor >= 100) {
            rewardSummary.reward_chan_than_binh_manh = await grantItem('chan_than_binh_manh', 1);
          }
        }

        if (isFirstClear && targetFloor >= 200 && targetFloor % 10 === 0 && rng() < 0.008) {
          rewardSummary.reward_unique_forge_reset_card = await grantItem('unique_forge_reset_card', 1);
        }

        if (isFirstClear && targetFloor % 10 === 0) {
          const crossRng = typeof opts.dropRng === 'function' ? opts.dropRng : rng;
          const crossRes = await tryGrantResetCardDrop(db, cleanId, 'team_tower_boss', { rng: crossRng, skipInvalidate: true });
          if (crossRes.granted) {
            rewardSummary.reward_cross_reset_card = crossRes.itemId;
          } else if (crossRes.capped) {
            rewardSummary.reward_cross_reset_card_capped = true;
          }
        }

        if (isFirstClear && MILESTONE_CHAO_SHARDS[targetFloor]) {
          const qty = MILESTONE_CHAO_SHARDS[targetFloor];
          rewardSummary.reward_chaos_shards = await grantItem('chaos_essence_shard', qty);
        }
        if (isFirstClear && MILESTONE_EVO_CRYSTALS[targetFloor]) {
          const qty = MILESTONE_EVO_CRYSTALS[targetFloor];
          rewardSummary.reward_evo_crystals = await grantItem('evo_crystal', qty);
        }
        if (isFirstClear && MILESTONE_ABSOLUTE_STONES[targetFloor]) {
          const qty = MILESTONE_ABSOLUTE_STONES[targetFloor];
          rewardSummary.reward_absolute_stones = await grantItem('enchant_stone_absolute', qty);
        }

        if (isFirstClear && targetFloor === TEAM_TOWER_MAX_FLOOR) {
          if (f300ShouldGrantHn) {
            rewardSummary.reward_hon_nguyen_dao_tinh = await grantItem('hon_nguyen_dao_tinh', 1);
          }

          const { error: f300FrameErr } = await db.from('user_frames').upsert(
            {
              user_id: cleanId,
              frame_id: 'frame_van_thu_chi_ton',
              purchased_at: now.toISOString(),
            },
            { onConflict: 'user_id,frame_id' },
          );
          if (f300FrameErr) {
            throw new Error(`[TeamTower:f300Frame] ${f300FrameErr.message || 'DB_ERROR'}`);
          }
          rewardSummary.unlocked_frame_id = 'frame_van_thu_chi_ton';
        }
      }

      // Persist new floor / clears / attempts ONLY after atomic LT, essence, F300 pity & milestone rewards succeed
      await upsertTeamTowerRow(cleanId, db, validation.normalized, rowState.rawRow, todayKey, {
        team_tower_floor: newFloor,
        total_clears: nextTotalClears,
        team_tower_attempts_today: nextAttemptsUsed,
        team_tower_attempts_date: todayKey,
      });

      if (won && cleanId) invalidateInventoryCache(cleanId);
    } catch (rewardPersistErr) {
      if (grantedLtRollback > 0) {
        await adjustUserLinhThachAtomic(cleanId, -grantedLtRollback, { client: db }).catch(() => {});
      }
      if (grantedEssenceRollback > 0) {
        await adjustUserFarmEssenceAtomic(cleanId, -grantedEssenceRollback, { client: db }).catch(() => {});
      }
      throw rewardPersistErr;
    }

    const battleImageUrl = battle?.battleId
      ? `${PUBLIC_BASE_URL}/api/vein/battle/${encodeURIComponent(battle.battleId)}.webp`
      : '';
    const battleLogUrl = battle?.webLogUrl || '';

    const rewardBullets = [];
    if (won) {
      rewardBullets.push(`• **Chiến Lợi Phẩm Tầng ${targetFloor}:**`);
      rewardBullets.push(`\u00A0\u00A0↳ ${em('su_linhthach')} **+${rewardSummary.reward_linh_thach.toLocaleString('en-US')} Linh Thạch**${rewardSummary.reward_milestone_lt > 0 ? ` *(gồm mốc lần đầu +${rewardSummary.reward_milestone_lt.toLocaleString('en-US')} LT)*` : ''} | ${em('su_sparkle')} **+${rewardSummary.reward_farm_essence} Linh Quả**`);
      if (rewardSummary.reward_bond_points > 0) {
        rewardBullets.push(`\u00A0\u00A0↳ ${em('su_heart_sparkle', uiEm('ui_heart_couple'))} **+2 Thiện Cảm** cho cả 3 Linh Thú *(tổng +${rewardSummary.reward_bond_points})*`);
      }
      if (rewardSummary.reward_star_stones > 0) {
        rewardBullets.push(`\u00A0\u00A0↳ **+${rewardSummary.reward_star_stones} Đá Nâng Sao** • **+${rewardSummary.reward_enchant_stones} Đá Cường Hóa**`);
      }
      if (rewardSummary.reward_pet_tickets > 0) {
        rewardBullets.push(`\u00A0\u00A0↳ **+${rewardSummary.reward_pet_tickets} Vé Thú** • **+${rewardSummary.reward_equip_tickets} Vé Bảo Vật**${rewardSummary.reward_chan_than_binh_manh ? ` • **+${rewardSummary.reward_chan_than_binh_manh} Mảnh Chân Thần Binh**` : ''}`);
      }
      if (rewardSummary.reward_chaos_shards || rewardSummary.reward_evo_crystals || rewardSummary.reward_absolute_stones || rewardSummary.reward_unique_forge_reset_card) {
        const extra = [];
        if (rewardSummary.reward_chaos_shards) extra.push(`+${rewardSummary.reward_chaos_shards} Mảnh Hỗn Độn`);
        if (rewardSummary.reward_evo_crystals) extra.push(`+${rewardSummary.reward_evo_crystals} Tinh Thể Tiến Hóa`);
        if (rewardSummary.reward_absolute_stones) extra.push(`+${rewardSummary.reward_absolute_stones} Đá Tuyệt Đối`);
        if (rewardSummary.reward_unique_forge_reset_card) extra.push(`+${rewardSummary.reward_unique_forge_reset_card} Thẻ Tẩy Trần Dung Luyện`);
        rewardBullets.push(`\u00A0\u00A0↳ **Mốc Đặc Biệt:** ${extra.join(' • ')}`);
      }
      if (rewardSummary.reward_cross_reset_card) {
        const cardMeta = ALL_CONSUMABLE_BY_ID[rewardSummary.reward_cross_reset_card];
        rewardBullets.push(`\u00A0\u00A0↳ ${em(rewardSummary.reward_cross_reset_card)} **Cơ Duyên Boss Tháp:** Nhặt được **+1 ${cardMeta?.name || rewardSummary.reward_cross_reset_card}**!`);
      } else if (rewardSummary.reward_cross_reset_card_capped) {
        rewardBullets.push(`\u00A0\u00A0↳ *Túi đã đầy 10/10 thẻ Reset chéo vừa rơi.*`);
      }
      if (rewardSummary.reward_hon_nguyen_dao_tinh > 0 || rewardSummary.unlocked_frame_id) {
        rewardBullets.push(`\u00A0\u00A0↳ **Đỉnh Cao F300:** ${rewardSummary.reward_hon_nguyen_dao_tinh ? '+1 Hồn Nguyên Đạo Tinh (1 lần) • ' : ''}Mở khóa Viền **Vạn Thú Chí Tôn**!`);
      }
    } else {
      rewardBullets.push(`• **Kết Quả:** Hộ Tháp giữ vững Tầng **${targetFloor}** sau **${battle.turnCount} hiệp**. Hãy tinh chỉnh đội hình hoặc cường hóa Pháp Bảo rồi thử lại!`);
    }

    const lines = [
      `• **Chế Độ:** ${guardian.mode} • **Hiệp Đấu:** ${battle.turnCount}/60`,
      `• **Tiến Độ Tháp:** Tầng **${newFloor}/${TEAM_TOWER_MAX_FLOOR}** • **Lượt còn lại:** ${Math.max(0, rowState.dailyLimit - nextAttemptsUsed)}/${rowState.dailyLimit}`,
      `• **Cộng Hưởng:** ${validation.synergies.summaryText}`,
      ...rewardBullets,
      ...(validation.warnings?.length ? validation.warnings.map((w) => `• ${w}`) : []),
    ];

    const crestTag = em('v22_tri_beast_tower_crest', em('su_arena'));
    const title = won
      ? `${crestTag} ĐẠI THẮNG TẦNG ${targetFloor} — TAM THÚ THẦN THÁP!`
      : `${crestTag} THẤT THỦ TẦNG ${targetFloor} — TAM THÚ THẦN THÁP`;

    const postRowState = {
      ...rowState,
      floor: newFloor,
      totalClears: nextTotalClears,
      attemptsToday: nextAttemptsUsed,
    };
    const cardBannerUrl = buildTeamTowerCardUrl(cleanId, liveAssets, postRowState, validation);

    return {
      success: true,
      won,
      floor: targetFloor,
      new_floor: newFloor,
      total_clears: nextTotalClears,
      is_boss: guardian.isBoss,
      boss_aoe_splash_pct: guardian.bossAoeSplashPct,
      attempts_used: nextAttemptsUsed,
      attempts_remaining: Math.max(0, rowState.dailyLimit - nextAttemptsUsed),
      daily_limit: rowState.dailyLimit,
      resets_used_today: rowState.resetsUsedToday,
      title,
      description: lines.join('\n'),
      message: lines.join('\n'),
      battle_id: battle.battleId,
      battle_image_url: battleImageUrl,
      battle_log_url: battleLogUrl,
      banner_image_url: cardBannerUrl,
      crest_url: publicAssetUrl(TEAM_TOWER_CREST_FILE),
      synergies: validation.synergies,
      warnings: validation.warnings || [],
      battle: {
        battleId: battle.battleId,
        mode: battle.mode,
        winnerSide: battle.winnerSide,
        turnCount: battle.turnCount,
        webLogUrl: battleLogUrl,
        imageUrl: battleImageUrl,
      },
      ...rewardSummary,
    };
  });
}

/**
 * Dùng 1 Thẻ Tẩy Tủy Tam Thú (team_tower_reset_card) để cộng thêm +5 lượt Tam Thú Thần Tháp trong ngày.
 * Anti-exploit:
 * - Tối đa 1 thẻ/ngày (00:00 UTC+7).
 * - Chặn nếu đã chạm đỉnh Tầng 300.
 * - Chặn nếu vẫn còn lượt miễn phí hôm nay (attempts_remaining > 0, gồm cả khi chưa đi lượt nào).
 * - Trừ thẻ nguyên tử và hoàn lại 100% nếu ghi DB thất bại.
 */
export async function resetTeamTowerAttempts(userId, opts = {}) {
  const cardIcon = em('team_tower_reset_card');
  const ctx = validateEntryContext(userId, opts, `${cardIcon} THẺ TẨY TỦY TAM THÚ`);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, todayKey } = ctx;

  return withGlobalUserLock(cleanId, async () => {
    if (db === defaultSupabase) {
      await ensureUserInitializedWithClient(db, cleanId, {}).catch(() => null);
    }
    const [userRes, ttRes] = await Promise.all([
      db.from('users').select('user_id, username').eq('user_id', cleanId).maybeSingle(),
      db.from('user_team_tower').select('*').eq('user_id', cleanId).maybeSingle(),
    ]);

    if (userRes?.error) {
      return {
        success: false,
        status: 500,
        error: 'DB_READ_FAILED',
        title: `${uiEm('ui_warn')} LỖI HỆ THỐNG`,
        description: 'Không thể kiểm tra hồ sơ tu sĩ lúc này.',
        message: 'Không thể kiểm tra hồ sơ tu sĩ lúc này.',
      };
    }
    if (!userRes?.data) {
      return {
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
        description: 'Không tìm thấy hồ sơ tu sĩ.',
        message: 'Không tìm thấy hồ sơ tu sĩ.',
      };
    }
    if (ttRes?.error) {
      return {
        success: false,
        status: 500,
        error: 'DB_READ_FAILED',
        title: `${uiEm('ui_warn')} LỖI HỆ THỐNG`,
        description: 'Không thể kiểm tra tiến độ Tam Thú Thần Tháp lúc này.',
        message: 'Không thể kiểm tra tiến độ Tam Thú Thần Tháp lúc này.',
      };
    }

    const rowState = normalizeTeamTowerStateRow(ttRes?.data || null, todayKey);
    if (rowState.floor >= TEAM_TOWER_MAX_FLOOR) {
      const msg = `${em('v22_tri_beast_tower_crest', em('su_winner_trophy'))} Bạn đã chinh phục đỉnh **Tầng ${TEAM_TOWER_MAX_FLOOR}/${TEAM_TOWER_MAX_FLOOR}** của **Tam Thú Thần Tháp**, không cần dùng ${cardIcon} **Thẻ Tẩy Tủy Tam Thú** *(chưa tiêu hao thẻ)*!`;
      return {
        success: false,
        status: 400,
        error: 'TEAM_TOWER_MAXED',
        current_floor: rowState.floor,
        title: `${cardIcon} ĐÃ CHINH PHỤC ĐỈNH THÁP 300`,
        description: msg,
        message: msg,
      };
    }

    if (rowState.resetsUsedToday >= TEAM_TOWER_DAILY_RESET_LIMIT) {
      const msg = `${cardIcon} Hôm nay bạn đã dùng tối đa **${rowState.resetsUsedToday}/${TEAM_TOWER_DAILY_RESET_LIMIT} Thẻ Tẩy Tủy Tam Thú** rồi *(đặt lại lúc \`00:00 UTC+7\`, chưa tiêu hao thẻ)*!`;
      return {
        success: false,
        status: 400,
        error: 'DAILY_RESET_LIMIT_REACHED',
        resets_used_today: rowState.resetsUsedToday,
        resets_date: todayKey,
        title: `${cardIcon} ĐẠT GIỚI HẠN RESET HÔM NAY`,
        description: msg,
        message: msg,
      };
    }

    if (rowState.attemptsRemaining > 0) {
      const msg = `${cardIcon} Bạn vẫn còn **${rowState.attemptsRemaining}/${rowState.dailyLimit}** lượt **Tam Thú Thần Tháp** hôm nay! Hãy dùng hết lượt trước khi kích hoạt thẻ *(chưa tiêu hao thẻ)*.`;
      return {
        success: false,
        status: 400,
        error: 'ATTEMPTS_REMAINING',
        attempts_used: rowState.attemptsToday,
        attempts_remaining: rowState.attemptsRemaining,
        daily_limit: rowState.dailyLimit,
        title: `${cardIcon} VẪN CÒN LƯỢT TAM THÚ HÔM NAY`,
        description: msg,
        message: msg,
      };
    }

    const cardDed = await adjustInventoryQtyAtomic(cleanId, 'team_tower_reset_card', 'consumable', -1, null, { client: db });
    if (!cardDed.ok) {
      const isMissing = cardDed.error === 'INSUFFICIENT_QTY';
      const msg = isMissing
        ? `${cardIcon} Bạn chưa có **Thẻ Tẩy Tủy Tam Thú** trong túi! Hãy săn rớt chéo từ \`/explorer\`, \`/cauca\`, \`/dungeon\`, \`/Tournament\`, Tháp Đơn F500+, Hợp Đồng Tuần hoặc Sinh Hoạt.`
        : 'Không thể kiểm tra Thẻ Tẩy Tủy Tam Thú lúc này.';
      return {
        success: false,
        status: isMissing ? 400 : 500,
        error: isMissing ? 'NO_RESET_CARD' : (cardDed.error || 'INVENTORY_ERROR'),
        title: `${cardIcon} CHƯA CÓ THẺ TẨY TỦY TAM THÚ`,
        description: msg,
        message: msg,
      };
    }

    const nextResets = rowState.resetsUsedToday + 1;
    let savedRow;
    try {
      savedRow = await upsertTeamTowerRow(cleanId, db, null, rowState.rawRow, todayKey, {
        team_tower_floor: rowState.floor,
        total_clears: rowState.totalClears,
        team_tower_attempts_today: rowState.attemptsToday,
        team_tower_attempts_date: rowState.rawRow?.team_tower_attempts_date || todayKey,
        resets_used_today: nextResets,
        resets_date: todayKey,
      });
    } catch (resetErr) {
      await adjustInventoryQtyAtomic(cleanId, 'team_tower_reset_card', 'consumable', 1, null, { client: db }).catch(() => {});
      const errMsg = `${cardIcon} Không thể cộng lượt Tam Thú Thần Tháp lúc này *(đã tự động hoàn lại **1× Thẻ Tẩy Tủy Tam Thú**)*.`;
      return {
        success: false,
        status: 500,
        error: 'TEAM_TOWER_RESET_FAILED',
        rolled_back: true,
        detail: resetErr?.message || 'RESET_FAILED',
        title: `${uiEm('ui_warn')} LỖI RESET TAM THÚ THẦN THÁP`,
        description: errMsg,
        message: errMsg,
      };
    }

    invalidateInventoryCache(cleanId);
    const nextState = normalizeTeamTowerStateRow(savedRow, todayKey);
    const desc = [
      `• ${cardIcon} Đã tiêu hao **1× Thẻ Tẩy Tủy Tam Thú**!`,
      `• ${em('v22_tri_beast_tower_crest', em('su_arena'))} Cộng ngay **+${TEAM_TOWER_DAILY_ATTEMPTS} lượt** Tam Thú Thần Tháp hôm nay *(Hiện còn: **${nextState.attemptsRemaining}/${nextState.dailyLimit}** lượt • Đã reset \`${nextState.resetsUsedToday}/${TEAM_TOWER_DAILY_RESET_LIMIT}\` lần/ngày)*.`,
      `• **Thẻ còn lại trong túi:** \`×${cardDed.newQty}\``,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'team_tower_reset_card',
      current_floor: nextState.floor,
      attempts_used: nextState.attemptsToday,
      attempts_remaining: nextState.attemptsRemaining,
      daily_limit: nextState.dailyLimit,
      resets_used_today: nextState.resetsUsedToday,
      resets_date: todayKey,
      remaining_cards: cardDed.newQty,
      title: `${cardIcon} TẨY TỦY TAM THÚ THẦN THÁP THÀNH CÔNG!`,
      description: desc,
      message: desc,
      image_url: publicAssetUrl('assets/items/team_tower_reset_card.webp'),
      color: '#10b981',
    };
  });
}
