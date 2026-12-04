/**
 * src/data/v22TournamentCatalog.js
 * Danh mục Đấu Trường Roguelike Đội Hình Ảo /Tournament (30 Ải • 6 Chương × 5 Ải — SuMi Ver 2.2 Đợt 5):
 * - 2 lượt/ngày (reset 00:00 UTC+7), hạn chọn thẻ 90s, khóa thưởng AFK >= 5 lần auto-pick liên tiếp.
 * - Tỉ lệ tổ đội Solo 1p (1.0x HP, 1.0x ATK), Party 2p (1.85x HP, 1.15x ATK), Party 3p (2.65x HP, 1.28x ATK, AoE 30%).
 * - 30 Ải tất định: Ải 15 khớp ngưỡng Tháp Đơn F500 (~205k-215k Lực); Ải 25-30 100% Hồn Nguyên + Vũ Khí Chân Thần + Lãnh Địa.
 * - Tuyệt đối 0 xuất hiện cuu_vi_hong_ho hay vật phẩm độc quyền Fuyumi, và 0 ký tự pictograph Unicode.
 */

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
  V20_WEAPON_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  normalizeEnchantGrade,
} from './catalog.js';
import { doesDomainMatchElement } from '../services/battleEngine/setBonusEngine.js';

export const TOURNAMENT_DAILY_RUNS = 2;
export const TOURNAMENT_MAX_STAGE = 30;
export const TOURNAMENT_CHAPTER_SIZE = 5;
export const TOURNAMENT_BOSS_STAGES = Object.freeze([5, 10, 15, 20, 25, 30]);
export const TOURNAMENT_CARD_DEADLINE_MS = 90 * 1000;
export const TOURNAMENT_AFK_FREEZE_STREAK = 5;
export const TOURNAMENT_REWARD_LT_HARD_CAP = 15000;

export const TOURNAMENT_BANNER_FILE = 'assets/cdn_webp/banner_tournament_arena.webp';
export const TOURNAMENT_CREST_FILE = 'assets/cdn_webp/tourn_crest_emblem.webp';
export const TOURNAMENT_GRAND_CHEST_FILE = 'assets/cdn_webp/tourn_grand_chest.webp';
export const TOURNAMENT_CARD_ICONS = Object.freeze({
  weapon: 'assets/cdn_webp/tourn_card_weapon.webp',
  blessing: 'assets/cdn_webp/tourn_card_blessing.webp',
  ascension: 'assets/cdn_webp/tourn_card_ascension.webp',
});

export const TOURNAMENT_PARTY_SCALING = Object.freeze({
  1: Object.freeze({ partySize: 1, key: '1p', hpMult: 1.0, atkMult: 1.0, aoeSplashPct: 0 }),
  2: Object.freeze({ partySize: 2, key: '2p', hpMult: 1.85, atkMult: 1.15, aoeSplashPct: 0 }),
  3: Object.freeze({ partySize: 3, key: '3p', hpMult: 2.65, atkMult: 1.28, aoeSplashPct: 0.30 }),
  '1p': Object.freeze({ partySize: 1, key: '1p', hpMult: 1.0, atkMult: 1.0, aoeSplashPct: 0 }),
  '2p': Object.freeze({ partySize: 2, key: '2p', hpMult: 1.85, atkMult: 1.15, aoeSplashPct: 0 }),
  '3p': Object.freeze({ partySize: 3, key: '3p', hpMult: 2.65, atkMult: 1.28, aoeSplashPct: 0.30 }),
});

export const TOURNAMENT_CHAPTERS = Object.freeze([
  Object.freeze({
    chapter: 1,
    roman: 'I',
    name: 'Khởi Đạo Linh Cảnh',
    minStage: 1,
    maxStage: 5,
    bossStage: 5,
    bossTitle: 'Linh Cảnh Trấn Thủ Vương',
    cardTier: 'tier1',
  }),
  Object.freeze({
    chapter: 2,
    roman: 'II',
    name: 'Tiên Vực Tranh Phong',
    minStage: 6,
    maxStage: 10,
    bossStage: 10,
    bossTitle: 'Tiên Vực Thần Tướng',
    cardTier: 'tier1',
  }),
  Object.freeze({
    chapter: 3,
    roman: 'III',
    name: 'Thần Tháp Lâm Môn',
    minStage: 11,
    maxStage: 15,
    bossStage: 15,
    bossTitle: 'Thần Tháp Tuyệt Đỉnh Chủ',
    cardTier: 'tier2',
  }),
  Object.freeze({
    chapter: 4,
    roman: 'IV',
    name: 'Chân Thần Kiếp Cảnh',
    minStage: 16,
    maxStage: 20,
    bossStage: 20,
    bossTitle: 'Chân Thần Kiếp Chủ',
    cardTier: 'tier2',
  }),
  Object.freeze({
    chapter: 5,
    roman: 'V',
    name: 'Thái Cổ Hỗn Độn Cảnh',
    minStage: 21,
    maxStage: 25,
    bossStage: 25,
    bossTitle: 'Thái Cổ Hỗn Độn Đế Quân',
    cardTier: 'tier3',
  }),
  Object.freeze({
    chapter: 6,
    roman: 'VI',
    name: 'Vạn Giới Đỉnh Phong',
    minStage: 26,
    maxStage: 30,
    bossStage: 30,
    bossTitle: 'Vạn Giới Chí Tôn Chúa Tể',
    cardTier: 'tier3',
  }),
]);

function isFuyumiExclusiveEntity(entity) {
  if (!entity || typeof entity !== 'object') return false;
  if (entity.is_exclusive_fuyumi) return true;
  const rawIds = [
    entity.pet_type,
    entity.item_id,
    entity.domain_id,
    entity.sense_id,
    entity.realm_id,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());
  return rawIds.some((id) => id === 'cuu_vi_hong_ho' || id.includes('fuyumi'));
}

// Public non-exclusive catalog pools (guaranteed 0 cuu_vi_hong_ho & 0 Fuyumi exclusives)
const PUBLIC_PETS = Object.freeze(
  PET_CATALOG.filter((p) => !isFuyumiExclusiveEntity(p) && !p.is_hon_nguyen_only),
);

export const TOURNAMENT_STARTER_PET_POOL = Object.freeze(
  (() => {
    const starterPool = PUBLIC_PETS.filter(
      (p) => !p.is_unique && ['rare', 'epic', 'mythic'].includes(p.rarity_key),
    );
    return starterPool.length >= 3
      ? starterPool
      : PUBLIC_PETS.filter((p) => ['rare', 'epic', 'mythic'].includes(p.rarity_key));
  })(),
);

const NON_FUYUMI_EVO_PET_TYPES = Object.freeze(
  Object.keys(ALL_PET_EVOLUTIONS).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return Boolean(meta) && !isFuyumiExclusiveEntity(meta);
  }),
);

const NON_FUYUMI_HN_PET_TYPES = Object.freeze(
  Object.keys(ALL_V20_HON_NGUYEN_BY_PET).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return Boolean(meta) && !isFuyumiExclusiveEntity(meta);
  }),
);

const PUBLIC_EQUIPMENT = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => !isFuyumiExclusiveEntity(e) && !e.is_hon_nguyen_only),
);

const EVOLVED_WEAPON_POOL = Object.freeze(
  Object.keys(V20_WEAPON_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && !isFuyumiExclusiveEntity(eq)),
);

const PUBLIC_DOMAINS = Object.freeze(
  DOMAIN_CATALOG.filter((d) => !isFuyumiExclusiveEntity(d) && !d.is_hon_nguyen_only),
);

const PUBLIC_SENSES = Object.freeze(
  DIVINE_SENSE_CATALOG.filter((s) => !isFuyumiExclusiveEntity(s) && !s.is_hon_nguyen_only),
);

const PUBLIC_REALMS = Object.freeze(
  DIVINE_REALM_CATALOG.filter((r) => !isFuyumiExclusiveEntity(r) && !r.is_hon_nguyen_only),
);

function filterEquipPool(slot, rarities = null, uniqueMode = 'non_unique') {
  const rSet = Array.isArray(rarities) && rarities.length > 0 ? new Set(rarities) : null;
  const list = PUBLIC_EQUIPMENT.filter((e) => {
    if ((e.item_type || e.slot) !== slot) return false;
    if (rSet && !rSet.has(e.rarity_key)) return false;
    if (uniqueMode === 'only_unique') return Boolean(e.is_unique);
    if (uniqueMode === 'non_unique') return !e.is_unique;
    return true;
  });
  if (list.length > 0) return list;
  return PUBLIC_EQUIPMENT.filter((e) => (e.item_type || e.slot) === slot);
}

function filterDomainLikePool(baseList, rarities = null, uniqueMode = 'non_unique') {
  const rSet = Array.isArray(rarities) && rarities.length > 0 ? new Set(rarities) : null;
  const list = baseList.filter((d) => {
    if (rSet && !rSet.has(d.rarity_key)) return false;
    if (uniqueMode === 'only_unique') return Boolean(d.is_unique);
    if (uniqueMode === 'non_unique') return !d.is_unique;
    return true;
  });
  return list.length > 0 ? list : baseList;
}

export function hashTournamentSeed(key) {
  const s = String(key || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function createSeededTournamentRng(seedInput) {
  let a = (typeof seedInput === 'number' ? seedInput : hashTournamentSeed(seedInput)) >>> 0;
  if (a === 0) a = 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSeededFrom(pool, stage, salt = '') {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const idx = hashTournamentSeed(`sumi_v22_tourn:${stage}:${salt}`) % pool.length;
  return pool[idx];
}

function pickRngFrom(pool, rng = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const r = Math.max(0, Math.min(0.9999999, Number(rng()) || 0));
  return pool[Math.floor(r * pool.length)];
}

export function isTournamentBossStage(stage) {
  return TOURNAMENT_BOSS_STAGES.includes(Number(stage));
}

export function getTournamentChapterNumber(stage) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  return Math.ceil(s / TOURNAMENT_CHAPTER_SIZE);
}

export function getTournamentChapter(stage) {
  const chNum = getTournamentChapterNumber(stage);
  return TOURNAMENT_CHAPTERS[chNum - 1] || TOURNAMENT_CHAPTERS[0];
}

export function getTournamentPartyScaling(partySize = 1) {
  const n = Math.max(1, Math.min(3, Math.floor(Number(partySize) || 1)));
  return TOURNAMENT_PARTY_SCALING[n] || TOURNAMENT_PARTY_SCALING[1];
}

// Target solo power curve across 30 stages:
// Stage 1: ~24,000 -> Stage 5: ~52,000 -> Stage 10: ~115,000 -> Stage 15: ~208,000 (~Tower F500!)
// -> Stage 20: ~385,000 -> Stage 25: ~680,000 -> Stage 30: ~1,150,000
const STAGE_TARGET_SOLO_POWERS = Object.freeze([
  0,
  // Ch. I (1-5)
  24_000, 30_000, 36_500, 43_500, 52_000,
  // Ch. II (6-10)
  63_000, 75_000, 88_000, 101_000, 115_000,
  // Ch. III (11-15: Stage 15 = 208,000 ~ Tower F500!)
  132_000, 150_000, 169_000, 188_000, 208_000,
  // Ch. IV (16-20)
  238_000, 272_000, 308_000, 345_000, 385_000,
  // Ch. V (21-25: Stage 25 starts 100% Hon Nguyen + Evolved Weapon + Domain!)
  435_000, 490_000, 550_000, 615_000, 685_000,
  // Ch. VI (26-30: 100% Hon Nguyen + Evolved Weapon + Full Unique Domain/Sense/Realm!)
  765_000, 855_000, 950_000, 1_045_000, 1_160_000,
]);

export function getTournamentStageTargetPower(stage) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  return STAGE_TARGET_SOLO_POWERS[s] || 24_000;
}

function buildSingleStageEnemyUnitSpec(stage, unitIdx = 0, isBoss = false) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  const chapter = getTournamentChapter(s);
  const targetPower = getTournamentStageTargetPower(s);

  // Stages 25-30 MUST feature full Hon Nguyen + Evolved Weapon + Domain synergies!
  const isHonNguyen = s >= 25;
  const isEvolvedPet = isHonNguyen || s >= 15 || (s === 10 && isBoss);
  const isWeaponEvolved = s >= 25 || (s >= 18 && isBoss) || s >= 21;

  const level = s >= 16 ? 100 : Math.min(100, Math.round(50 + ((s - 1) / 15) * 50));
  const star = s >= 18 ? 10 : Math.min(10, Math.max(5, Math.round(5 + ((s - 1) / 17) * 5)));
  const enchantGrade = s >= 16 ? 'S' : s >= 11 ? 'A' : s >= 6 ? 'B' : 'C';

  // 1. Pet selection (strictly 0 cuu_vi_hong_ho & 0 Fuyumi exclusives)
  let petTypePool;
  if (isHonNguyen) {
    petTypePool = NON_FUYUMI_HN_PET_TYPES;
  } else if (isEvolvedPet) {
    petTypePool = NON_FUYUMI_EVO_PET_TYPES;
  } else if (s <= 5) {
    petTypePool = PUBLIC_PETS.filter((p) => ['rare', 'epic'].includes(p.rarity_key)).map((p) => p.pet_type);
  } else if (s <= 10) {
    petTypePool = PUBLIC_PETS.filter((p) => ['epic', 'mythic'].includes(p.rarity_key) && !p.is_unique).map((p) => p.pet_type);
  } else {
    petTypePool = NON_FUYUMI_EVO_PET_TYPES;
  }
  if (!petTypePool || petTypePool.length === 0) petTypePool = NON_FUYUMI_EVO_PET_TYPES;

  const pickedPetType = pickSeededFrom(petTypePool, s, `enemy_pet_${unitIdx}`) || NON_FUYUMI_EVO_PET_TYPES[0];
  const petMeta = PET_BY_TYPE[pickedPetType];
  const petEvo = isEvolvedPet ? (ALL_PET_EVOLUTIONS[pickedPetType] || null) : null;
  const petHn = isHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[pickedPetType] || null) : null;
  const displayPetName = isHonNguyen && petHn
    ? petHn.hon_nguyen_name
    : (isEvolvedPet && petEvo ? petEvo.evolved_name : petMeta.pet_name);

  // 2. Weapon selection
  let weaponPool;
  if (isWeaponEvolved) {
    const matchedEvo = EVOLVED_WEAPON_POOL.filter((w) => w.element === petMeta.element);
    weaponPool = matchedEvo.length > 0 ? matchedEvo : EVOLVED_WEAPON_POOL;
  } else if (s <= 5) {
    weaponPool = filterEquipPool('weapon', ['rare', 'epic'], 'non_unique');
  } else if (s <= 12) {
    weaponPool = filterEquipPool('weapon', ['epic', 'mythic'], 'non_unique');
  } else {
    weaponPool = filterEquipPool('weapon', ['mythic'], s >= 16 ? 'any' : 'non_unique');
  }
  const elemWeapons = weaponPool.filter((w) => w.element === petMeta.element);
  const weaponMeta = pickSeededFrom(elemWeapons.length > 0 ? elemWeapons : weaponPool, s, `enemy_w_${unitIdx}`) || weaponPool[0];
  const weaponEvo = isWeaponEvolved ? (V20_WEAPON_EVOLUTIONS[weaponMeta.item_id] || null) : null;

  // 3. Gem & Soul selection
  const accRarities = s <= 5 ? ['rare', 'epic'] : s <= 10 ? ['epic', 'mythic'] : ['mythic'];
  const accUniqueMode = s >= 21 ? 'only_unique' : s >= 15 ? 'any' : 'non_unique';
  const gemPool = filterEquipPool('gem', accRarities, accUniqueMode);
  const soulPool = filterEquipPool('soul', accRarities, accUniqueMode);
  const elemGems = gemPool.filter((g) => g.element === petMeta.element);
  const elemSouls = soulPool.filter((sl) => sl.element === petMeta.element);
  const gemMeta = pickSeededFrom(elemGems.length > 0 ? elemGems : gemPool, s, `enemy_g_${unitIdx}`) || gemPool[0];
  const soulMeta = pickSeededFrom(elemSouls.length > 0 ? elemSouls : soulPool, s, `enemy_s_${unitIdx}`) || soulPool[0];

  // 4. Domain + Sense + Realm (Unlocked on leader unitIdx === 0 from Stage 6+, 100% matched synergy at 25-30)
  let domainMeta = null;
  let senseMeta = null;
  let realmMeta = null;
  if (unitIdx === 0 && (s >= 6 || isBoss)) {
    const domRarities = s <= 10 ? ['epic', 'mythic'] : ['mythic'];
    const domUniqueMode = s >= 25 ? 'only_unique' : s >= 15 ? 'any' : 'non_unique';
    const dPool = filterDomainLikePool(PUBLIC_DOMAINS, domRarities, domUniqueMode);
    const matchedDoms = dPool.filter((d) => doesDomainMatchElement(d, petMeta.element));
    domainMeta = pickSeededFrom(matchedDoms.length > 0 ? matchedDoms : dPool, s, 'enemy_dom') || dPool[0];

    if (s >= 10) {
      const sPool = filterDomainLikePool(PUBLIC_SENSES, ['epic', 'mythic'], s >= 25 ? 'only_unique' : (s >= 18 ? 'any' : 'non_unique'));
      senseMeta = pickSeededFrom(sPool, s, 'enemy_sense') || sPool[0];
    }
    if (s >= 15) {
      const rPool = filterDomainLikePool(PUBLIC_REALMS, ['epic', 'mythic'], s >= 25 ? 'only_unique' : (s >= 21 ? 'any' : 'non_unique'));
      realmMeta = pickSeededFrom(rPool, s, 'enemy_realm') || rPool[0];
    }
  }

  const unitTitle = isBoss
    ? `Trùm Ải ${s} • ${chapter.bossTitle}`
    : `Thủ Vệ Ải ${s}${unitIdx > 0 ? ` #${unitIdx + 1}` : ''}`;

  return {
    stage: s,
    unit_index: unitIdx,
    unit_id: isBoss ? `tourn_boss_${s}` : `tourn_stage_${s}_${unitIdx + 1}`,
    title: unitTitle,
    is_boss: isBoss,
    target_solo_power: targetPower,
    level,
    star,
    enchant_grade: enchantGrade,
    pet: {
      pet_type: petMeta.pet_type,
      pet_name: isBoss ? `[BOSS] ${displayPetName}` : displayPetName,
      base_pet_name: petMeta.pet_name,
      element: petMeta.element,
      rarity: isHonNguyen ? 'Tối Thượng Hồn Nguyên' : (isEvolvedPet ? 'Tối Thượng Chân Thần' : petMeta.rarity),
      rarity_key: isHonNguyen ? 'hon_nguyen' : petMeta.rarity_key,
      is_evolved: Boolean(isEvolvedPet),
      is_hon_nguyen: Boolean(isHonNguyen),
      hax_skill: petMeta.hax_skill,
      hax_description: petMeta.hax_description,
    },
    weapon: weaponMeta
      ? {
          item_id: weaponMeta.item_id,
          item_name: weaponEvo ? weaponEvo.evolved_name : weaponMeta.item_name,
          element: weaponMeta.element,
          rarity_key: weaponMeta.rarity_key,
          is_unique: Boolean(weaponMeta.is_unique),
          is_evolved: Boolean(weaponEvo),
          enchant_grade: enchantGrade,
        }
      : null,
    gem: gemMeta
      ? {
          item_id: gemMeta.item_id,
          item_name: gemMeta.item_name,
          element: gemMeta.element,
          rarity_key: gemMeta.rarity_key,
          is_unique: Boolean(gemMeta.is_unique),
          enchant_grade: enchantGrade,
        }
      : null,
    soul: soulMeta
      ? {
          item_id: soulMeta.item_id,
          item_name: soulMeta.item_name,
          element: soulMeta.element,
          rarity_key: soulMeta.rarity_key,
          is_unique: Boolean(soulMeta.is_unique),
          enchant_grade: enchantGrade,
        }
      : null,
    domain: domainMeta
      ? { domain_id: domainMeta.domain_id, name: domainMeta.name, element: domainMeta.element }
      : null,
    sense: senseMeta
      ? { sense_id: senseMeta.sense_id, name: senseMeta.name, element: senseMeta.element }
      : null,
    realm: realmMeta
      ? { realm_id: realmMeta.realm_id, name: realmMeta.name, element: realmMeta.element }
      : null,
  };
}

export function resolveTournamentStageSpec(stage) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  const chapter = getTournamentChapter(s);
  const isBoss = isTournamentBossStage(s);
  const primaryEnemy = buildSingleStageEnemyUnitSpec(s, 0, isBoss);
  return {
    stage: s,
    chapter: chapter.chapter,
    chapter_roman: chapter.roman,
    chapter_name: chapter.name,
    card_tier: chapter.cardTier,
    is_boss: isBoss,
    target_power: primaryEnemy.target_solo_power,
    guardian_title: primaryEnemy.title,
    primary_enemy: primaryEnemy,
  };
}

export const TOURNAMENT_STAGE_SPECS = Object.freeze(
  Array.from({ length: TOURNAMENT_MAX_STAGE }, (_, idx) => Object.freeze(resolveTournamentStageSpec(idx + 1))),
);

export function buildTournamentEnemyWaveSpecs(stage, partySize = 1) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  const scaling = getTournamentPartyScaling(partySize);
  const isBoss = isTournamentBossStage(s);
  const enemyCount = isBoss ? 1 : scaling.partySize;
  const units = [];
  const usedPetTypes = new Set();

  for (let i = 0; i < enemyCount; i += 1) {
    let spec = buildSingleStageEnemyUnitSpec(s, i, isBoss);
    if (usedPetTypes.has(spec.pet.pet_type)) {
      for (let retry = 1; retry <= 10; retry += 1) {
        const alt = buildSingleStageEnemyUnitSpec(s, i + retry * 7, isBoss);
        if (!usedPetTypes.has(alt.pet.pet_type)) {
          spec = {
            ...alt,
            unit_index: i,
            unit_id: `tourn_stage_${s}_${i + 1}`,
            title: `Thủ Vệ Ải ${s} #${i + 1}`,
          };
          break;
        }
      }
    }
    usedPetTypes.add(spec.pet.pet_type);
    units.push(spec);
  }

  return {
    stage: s,
    is_boss: isBoss,
    party_size: scaling.partySize,
    scaling,
    mode: scaling.partySize === 1
      ? (isBoss ? '1vBoss' : '1v1')
      : (isBoss ? `${scaling.partySize}vBoss` : `${scaling.partySize}v${scaling.partySize}`),
    units,
  };
}

// ============================================================================
// STARTER DRAFT POOL (STAGE 0: 3 DISTINCT NON-EXCLUSIVE PETS PER PLAYER)
// ============================================================================

function buildStarterEquipmentForElement(element, seedTag) {
  const starterWeapons = filterEquipPool('weapon', ['common', 'rare'], 'non_unique');
  const starterGems = filterEquipPool('gem', ['common', 'rare'], 'non_unique');
  const starterSouls = filterEquipPool('soul', ['common', 'rare'], 'non_unique');

  const pickSlot = (pool, slotTag) => {
    const matched = pool.filter((it) => it.element === element);
    const chosen = pickSeededFrom(matched.length > 0 ? matched : pool, 0, `${seedTag}:${slotTag}`) || pool[0];
    if (!chosen) return null;
    return {
      item_id: chosen.item_id,
      item_name: chosen.item_name,
      slot: chosen.item_type || chosen.slot,
      rarity_key: chosen.rarity_key,
      element: chosen.element,
      enchant_grade: 'C',
      is_evolved: false,
      is_unique: false,
    };
  };

  return {
    weapon: pickSlot(starterWeapons, 'w'),
    gem: pickSlot(starterGems, 'g'),
    soul: pickSlot(starterSouls, 's'),
  };
}

export function createEmptyTournamentBlessings() {
  return {
    atkPct: 0,
    defPct: 0,
    spdPct: 0,
    hpPct: 0,
    critPct: 0,
    lifestealPct: 0,
    startShieldPct: 0,
    defPiercePct: 0,
    trueDmgResistPct: 0,
    haxBonusPct: 0,
    mythicSealStacks: 0,
  };
}

export function drawTournamentStarterChoices(rng = Math.random, opts = {}) {
  const excludeTypes = new Set(Array.isArray(opts.excludePetTypes) ? opts.excludePetTypes : []);
  let candidates = TOURNAMENT_STARTER_PET_POOL.filter((p) => !excludeTypes.has(p.pet_type));
  if (candidates.length < 3) {
    candidates = [...TOURNAMENT_STARTER_PET_POOL];
  }

  const picked = [];
  const usedTypes = new Set();
  const poolCopy = [...candidates];

  while (picked.length < 3 && poolCopy.length > 0) {
    const r = Math.max(0, Math.min(0.9999999, Number(rng()) || 0));
    const idx = Math.floor(r * poolCopy.length);
    const [petMeta] = poolCopy.splice(idx, 1);
    if (!petMeta || usedTypes.has(petMeta.pet_type) || isFuyumiExclusiveEntity(petMeta)) continue;
    usedTypes.add(petMeta.pet_type);

    const starterEquip = buildStarterEquipmentForElement(petMeta.element, `${petMeta.pet_type}:${picked.length}`);
    picked.push({
      choice_index: picked.length,
      card_id: `starter_pet:${petMeta.pet_type}`,
      deck_kind: 'starter_pet',
      category: 'starter_pet',
      icon_key: 'tourn_crest_emblem',
      icon_file: TOURNAMENT_CREST_FILE,
      pet_type: petMeta.pet_type,
      pet_name: petMeta.pet_name,
      element: petMeta.element,
      rarity: petMeta.rarity,
      rarity_key: petMeta.rarity_key,
      level: 50,
      star: 5,
      enchant_grade: 'C',
      hax_skill: petMeta.hax_skill || 'Linh Kỹ Bẩm Sinh',
      hax_description: petMeta.hax_description || '',
      starter_equipment: starterEquip,
      title: `${petMeta.pet_name} (Hệ ${petMeta.element})`,
      subtitle: 'Lv.50 • 5 Sao • Khắc Ấn C + Bộ Trang Bị Khởi Đầu',
      description: `Linh Thú tinh anh khởi đầu Lv.50 • 5 Sao • Khắc Ấn C. HAX: ${petMeta.hax_skill || 'Nội tại chiến đấu'}.`,
    });
  }

  return picked;
}

// ============================================================================
// 3-TIER ROGUELIKE CƠ DUYÊN CARD POOL (STAGES 1..30)
// ============================================================================

const ENCHANT_STEP_NEXT = Object.freeze({ D: 'C', C: 'B', B: 'A', A: 'S', S: 'S' });

function buildWeaponOrDomainCard(tierBand, participantState, rng, usedCardIds) {
  const petEl = participantState?.pet?.element || 'Kim';
  const curEquip = participantState?.equipment || {};
  const curDom = participantState?.domain_loadout || {};

  if (tierBand === 'tier1') {
    // Stages 1-10: Rare/Epic/Mythic normal equipment & Domains/Senses
    const rollKind = rng();
    if (rollKind < 0.35 && (!curDom.domain || !curDom.sense)) {
      if (!curDom.domain) {
        const dPool = filterDomainLikePool(PUBLIC_DOMAINS, ['rare', 'epic', 'mythic'], 'non_unique');
        const matched = dPool.filter((d) => doesDomainMatchElement(d, petEl));
        const dom = pickRngFrom(matched.length > 0 ? matched : dPool, rng) || dPool[0];
        const cardId = `t1_dom:${dom.domain_id}`;
        if (!usedCardIds.has(cardId)) {
          return {
            card_id: cardId,
            tier_band: 'tier1',
            category: 'weapon',
            icon_key: 'tourn_card_weapon',
            icon_file: TOURNAMENT_CARD_ICONS.weapon,
            title: `Khai Mở Linh Vực: ${dom.name}`,
            subtitle: `Linh Vực (${dom.element}) • Ảo`,
            description: dom.buff_desc || `Triển khai Linh Vực ${dom.name} hỗ trợ toàn phe.`,
            effect: { kind: 'equip_domain', domain_id: dom.domain_id },
          };
        }
      } else {
        const sPool = filterDomainLikePool(PUBLIC_SENSES, ['rare', 'epic', 'mythic'], 'non_unique');
        const sense = pickRngFrom(sPool, rng) || sPool[0];
        const cardId = `t1_sense:${sense.sense_id}`;
        if (!usedCardIds.has(cardId)) {
          return {
            card_id: cardId,
            tier_band: 'tier1',
            category: 'weapon',
            icon_key: 'tourn_card_weapon',
            icon_file: TOURNAMENT_CARD_ICONS.weapon,
            title: `Thức Tỉnh Thần Thức: ${sense.name}`,
            subtitle: 'Thần Thức Trợ Chiến • Ảo',
            description: sense.desc || `Trang bị Thần Thức ${sense.name} gia tăng áp chế Linh Vực.`,
            effect: { kind: 'equip_sense', sense_id: sense.sense_id },
          };
        }
      }
    }

    const slots = ['weapon', 'gem', 'soul'];
    const slot = slots[Math.floor(rng() * slots.length)];
    const eqPool = filterEquipPool(slot, ['rare', 'epic', 'mythic'], 'non_unique');
    const matchedEq = eqPool.filter((e) => e.element === petEl && e.item_id !== curEquip[slot]?.item_id);
    const item = pickRngFrom(matchedEq.length > 0 ? matchedEq : eqPool, rng) || eqPool[0];
    const grade = item.rarity_key === 'mythic' ? 'B' : item.rarity_key === 'epic' ? 'B' : 'C';
    return {
      card_id: `t1_eq:${item.item_id}`,
      tier_band: 'tier1',
      category: 'weapon',
      icon_key: 'tourn_card_weapon',
      icon_file: TOURNAMENT_CARD_ICONS.weapon,
      title: `Pháp Bảo Ảo: ${item.item_name}`,
      subtitle: `${slot.toUpperCase()} • Hệ ${item.element} • Khắc Ấn ${grade}`,
      description: item.hax_skill
        ? `${item.hax_skill}: ${item.hax_description || 'Cường hóa HAX chiến đấu.'}`
        : `Trang bị Pháp Bảo ${item.item_name} (Khắc Ấn ${grade}).`,
      effect: { kind: 'equip_item', slot, item_id: item.item_id, enchant_grade: grade, is_evolved: false },
    };
  }

  if (tierBand === 'tier2') {
    // Stages 11-20: Virtual Unique gear, Divine Realms, Unique Domains/Senses
    const rollKind = rng();
    if (!curDom.realm && rollKind < 0.42) {
      const rPool = filterDomainLikePool(PUBLIC_REALMS, ['epic', 'mythic'], 'any');
      const realm = pickRngFrom(rPool, rng) || rPool[0];
      return {
        card_id: `t2_realm:${realm.realm_id}`,
        tier_band: 'tier2',
        category: 'weapon',
        icon_key: 'tourn_card_weapon',
        icon_file: TOURNAMENT_CARD_ICONS.weapon,
        title: `Giáng Lâm Thần Cảnh: ${realm.name}`,
        subtitle: 'Thần Cảnh Thượng Cổ • Ảo',
        description: realm.desc || `Khai mở Thần Cảnh ${realm.name} cộng hưởng Linh Vực.`,
        effect: { kind: 'equip_realm', realm_id: realm.realm_id },
      };
    }
    if (rollKind < 0.60) {
      const uDoms = filterDomainLikePool(PUBLIC_DOMAINS, ['mythic'], 'only_unique');
      const matched = uDoms.filter((d) => doesDomainMatchElement(d, petEl));
      const dom = pickRngFrom(matched.length > 0 ? matched : uDoms, rng) || uDoms[0];
      if (dom && curDom.domain?.domain_id !== dom.domain_id) {
        return {
          card_id: `t2_udom:${dom.domain_id}`,
          tier_band: 'tier2',
          category: 'weapon',
          icon_key: 'tourn_card_weapon',
          icon_file: TOURNAMENT_CARD_ICONS.weapon,
          title: `Linh Vực Độc Nhất (Ảo): ${dom.name}`,
          subtitle: `Độc Nhất • ${dom.element}`,
          description: dom.buff_desc || `Triển khai Linh Vực Độc Nhất ${dom.name}.`,
          effect: { kind: 'equip_domain', domain_id: dom.domain_id },
        };
      }
    }

    const slots = curEquip.weapon?.is_evolved ? ['gem', 'soul'] : ['weapon', 'gem', 'soul'];
    const slot = slots[Math.floor(rng() * slots.length)];
    const uEqPool = filterEquipPool(slot, ['mythic'], 'only_unique');
    const matched = uEqPool.filter((e) => e.element === petEl && e.item_id !== curEquip[slot]?.item_id);
    const item = pickRngFrom(matched.length > 0 ? matched : uEqPool, rng) || uEqPool[0];
    return {
      card_id: `t2_ueq:${item.item_id}`,
      tier_band: 'tier2',
      category: 'weapon',
      icon_key: 'tourn_card_weapon',
      icon_file: TOURNAMENT_CARD_ICONS.weapon,
      title: `Thần Khí Độc Nhất (Ảo): ${item.item_name}`,
      subtitle: `Độc Nhất ${slot.toUpperCase()} • Hệ ${item.element} • Khắc Ấn A`,
      description: `${item.hax_skill || 'Độc Nhất HAX'}: ${item.hax_description || 'Uy năng Thần Khí Độc Nhất tạm thời.'}`,
      effect: { kind: 'equip_item', slot, item_id: item.item_id, enchant_grade: 'A', is_evolved: false },
    };
  }

  // Tier 3 (Stages 21-30): Supreme Unique Domain+Sense+Realm Triad or Evolved Unique Gear
  const uRealms = filterDomainLikePool(PUBLIC_REALMS, ['mythic'], 'only_unique');
  const uSenses = filterDomainLikePool(PUBLIC_SENSES, ['mythic'], 'only_unique');
  const uDoms = filterDomainLikePool(PUBLIC_DOMAINS, ['mythic'], 'only_unique');
  const matchedDom = pickRngFrom(uDoms.filter((d) => doesDomainMatchElement(d, petEl)), rng) || pickRngFrom(uDoms, rng) || uDoms[0];
  const pickedSense = pickRngFrom(uSenses, rng) || uSenses[0];
  const pickedRealm = pickRngFrom(uRealms, rng) || uRealms[0];

  return {
    card_id: `t3_dom_triad:${matchedDom?.domain_id || 'dom'}:${pickedRealm?.realm_id || 'realm'}`,
    tier_band: 'tier3',
    category: 'weapon',
    icon_key: 'tourn_card_weapon',
    icon_file: TOURNAMENT_CARD_ICONS.weapon,
    title: `Tam Vị Lãnh Địa Độc Nhất: ${matchedDom?.name || 'Thánh Vực'}`,
    subtitle: 'Full Linh Vực + Thần Thức + Thần Cảnh Độc Nhất (Ảo)',
    description: `Đồng bộ tức thì Linh Vực ${matchedDom?.name || ''}, Thần Thức ${pickedSense?.name || ''} và Thần Cảnh ${pickedRealm?.name || ''}.`,
    effect: {
      kind: 'equip_domain_triad',
      domain_id: matchedDom?.domain_id || null,
      sense_id: pickedSense?.sense_id || null,
      realm_id: pickedRealm?.realm_id || null,
    },
  };
}

const TIER1_BLESSING_TEMPLATES = Object.freeze([
  {
    key: 't1_atk_spd',
    title: 'Ấn Cuồng Lôi Xung Kích',
    subtitle: 'Chúc Phúc Chỉ Số • Chương I–II',
    description: 'Tăng vĩnh viễn trong giải +18% ATK và +14% SPD cho Linh Thú.',
    effect: { kind: 'blessing_stats', atkPct: 18, spdPct: 14 },
  },
  {
    key: 't1_def_hp',
    title: 'Ấn Huyền Vũ Bất Động',
    subtitle: 'Chúc Phúc Phòng Ngự • Chương I–II',
    description: 'Tăng vĩnh viễn trong giải +20% DEF và +22% MaxHP cho Linh Thú.',
    effect: { kind: 'blessing_stats', defPct: 20, hpPct: 22 },
  },
  {
    key: 't1_lifesteal_crit',
    title: 'Ấn Huyết Nguyệt Đoạt Mệnh',
    subtitle: 'Chúc Phúc HAX • Chương I–II',
    description: 'Nhận +12% Hút Máu theo đòn đánh và +10% Tỉ lệ Bạo Kích.',
    effect: { kind: 'blessing_stats', lifestealPct: 12, critPct: 10 },
  },
  {
    key: 't1_start_shield',
    title: 'Ấn Kim Cang Hộ Thể Thuẫn',
    subtitle: 'Chúc Phúc Khiên Đầu Trận • Chương I–II',
    description: 'Mỗi ải khai trận nhận lớp Khiên bằng +22% MaxHP và +12% DEF.',
    effect: { kind: 'blessing_stats', startShieldPct: 22, defPct: 12 },
  },
  {
    key: 't1_awaken_lv_star',
    title: 'Đá Thức Tỉnh Linh Căn',
    subtitle: 'Thức Tỉnh Cấp & Sao • Chương I–II',
    description: 'Thăng ngay +10 Cấp (tối đa Lv.100) và +1 Sao (tối đa 10 Sao) cho Linh Thú ảo.',
    effect: { kind: 'awaken_pet', levelDelta: 10, starDelta: 1 },
  },
  {
    key: 't1_enchant_step',
    title: 'Thần Phù Cường Hóa Khắc Ấn',
    subtitle: 'Nâng Bậc Khắc Ấn C -> B -> A',
    description: 'Nâng +1 bậc Khắc Ấn (C -> B -> A) cho cả Linh Thú và toàn bộ Pháp Bảo đang mặc.',
    effect: { kind: 'upgrade_enchant_step', maxGrade: 'A' },
  },
]);

const TIER2_BLESSING_TEMPLATES = Object.freeze([
  {
    key: 't2_enchant_s',
    title: 'Thiên Đạo Tuyệt Ấn S (Ảo)',
    subtitle: 'Khắc Ấn Tối Đa Bậc S • Chương III–IV',
    description: 'Đột phá thẳng Khắc Ấn S cho Linh Thú và toàn bộ 3 Pháp Bảo hiện tại, cộng thêm +10 Cấp & +2 Sao.',
    effect: { kind: 'set_enchant_s', levelDelta: 10, starDelta: 2 },
  },
  {
    key: 't2_pierce_atk',
    title: 'Ấn Phá Thiên Trảm Giáp',
    subtitle: 'Chúc Phúc Cao Cấp • Chương III–IV',
    description: 'Cộng dồn +26% ATK, +15% Xuyên Giáp và +12% Tỉ lệ Bạo Kích.',
    effect: { kind: 'blessing_stats', atkPct: 26, defPiercePct: 15, critPct: 12 },
  },
  {
    key: 't2_bastion_sustain',
    title: 'Ấn Bất Diệt Thần Khu',
    subtitle: 'Chúc Phúc Sinh Tồn • Chương III–IV',
    description: 'Cộng dồn +28% MaxHP, +20% Khiên Đầu Trận, +10% Hút Máu và +10% Kháng ST Chuẩn.',
    effect: { kind: 'blessing_stats', hpPct: 28, startShieldPct: 20, lifestealPct: 10, trueDmgResistPct: 10 },
  },
  {
    key: 't2_full_awaken_100',
    title: 'Cửu Chuyển Hóa Thần Đan (Ảo)',
    subtitle: 'Viễn Mãn Cấp Sao • Chương III–IV',
    description: 'Đưa Linh Thú tăng +15 Cấp (tối đa Lv.100), +2 Sao (tối đa 10 Sao) và +16% SPD.',
    effect: { kind: 'awaken_pet', levelDelta: 15, starDelta: 2, spdPct: 16 },
  },
]);

const TIER3_MYTHIC_SEAL_TEMPLATES = Object.freeze([
  {
    key: 't3_mythic_seal_chaos',
    title: 'Ấn Thần Thoại: Hồng Mông Khai Thiên',
    subtitle: 'Ấn Thần Thoại Cộng Dồn • Chương V–VI',
    description: 'Cộng dồn +1 Ấn Thần Thoại: +25% Toàn Chỉ Số (ATK/DEF/SPD/HP), +8% Xuyên Giáp, +8% Kháng ST Chuẩn, +10% Khiên Đầu Trận.',
    effect: {
      kind: 'mythic_seal_stack',
      stacks: 1,
      atkPct: 25,
      defPct: 25,
      spdPct: 25,
      hpPct: 25,
      defPiercePct: 8,
      trueDmgResistPct: 8,
      startShieldPct: 10,
    },
  },
  {
    key: 't3_mythic_seal_slayer',
    title: 'Ấn Thần Thoại: Vạn Kiếp Diệt Thần',
    subtitle: 'Ấn Thần Thoại Sát Phạt Cộng Dồn • Chương V–VI',
    description: 'Cộng dồn +1 Ấn Thần Thoại: +35% ATK, +22% SPD, +12% Xuyên Giáp, +12% Hút Máu.',
    effect: {
      kind: 'mythic_seal_stack',
      stacks: 1,
      atkPct: 35,
      spdPct: 22,
      defPiercePct: 12,
      lifestealPct: 12,
    },
  },
  {
    key: 't3_mythic_seal_aegis',
    title: 'Ấn Thần Thoại: Bất Hoại Vạn Cổ',
    subtitle: 'Ấn Thần Thoại Trấn Thủ Cộng Dồn • Chương V–VI',
    description: 'Cộng dồn +1 Ấn Thần Thoại: +38% MaxHP, +30% DEF, +25% Khiên Đầu Trận, +12% Kháng ST Chuẩn.',
    effect: {
      kind: 'mythic_seal_stack',
      stacks: 1,
      hpPct: 38,
      defPct: 30,
      startShieldPct: 25,
      trueDmgResistPct: 12,
    },
  },
]);

function pickAscensionTargetPetType(poolTypes, preferredPetType, petElement, rngOrSalt) {
  if (preferredPetType && poolTypes.includes(preferredPetType) && PET_BY_TYPE[preferredPetType] && !isFuyumiExclusiveEntity(PET_BY_TYPE[preferredPetType])) {
    return preferredPetType;
  }
  const sameElem = poolTypes.filter((pt) => PET_BY_TYPE[pt]?.element === petElement);
  const candidates = sameElem.length > 0 ? sameElem : poolTypes;
  if (typeof rngOrSalt === 'function') {
    return pickRngFrom(candidates, rngOrSalt) || poolTypes[0] || null;
  }
  return pickSeededFrom(candidates, 25, String(rngOrSalt || 'asc_pet')) || poolTypes[0] || null;
}

function buildAscensionCandidates(tierBand, participantState, rng) {
  const pet = participantState?.pet || {};
  const petType = pet.pet_type;
  const petEl = pet.element || 'Kim';
  const curWeapon = participantState?.equipment?.weapon || null;
  const out = [];

  if (tierBand === 'tier2') {
    if (!pet.is_evolved) {
      const targetPetType = pickAscensionTargetPetType(NON_FUYUMI_EVO_PET_TYPES, petType, petEl, rng);
      const targetMeta = targetPetType ? PET_BY_TYPE[targetPetType] : null;
      const evo = targetPetType ? ALL_PET_EVOLUTIONS[targetPetType] : null;
      const isTransmute = Boolean(targetPetType && targetPetType !== petType);
      out.push({
        card_id: `t2_asc_pet_evo:${targetPetType || petType || 'pet'}`,
        tier_band: 'tier2',
        category: 'ascension',
        icon_key: 'tourn_card_ascension',
        icon_file: TOURNAMENT_CARD_ICONS.ascension,
        title: `Đột Phá Chân Thần: ${evo?.evolved_name || targetMeta?.pet_name || pet.pet_name || 'Linh Thú'}`,
        subtitle: isTransmute
          ? `Hóa Thân Chân Thần Hệ ${targetMeta?.element || petEl} • Mở Khóa Ultimate`
          : 'Tiến Hóa Chân Thần Tạm Thời • Mở Khóa Ultimate',
        description: evo?.ultimate?.name
          ? `Thăng hoa Chân Thần tạm thời thành ${evo.evolved_name}, kích hoạt Tuyệt Kỹ Ultimate « ${evo.ultimate.name} » & HAX Độc Nhất!`
          : 'Thăng hoa Chân Thần tạm thời, gia tăng mạnh chỉ số chiến đấu xuyên suốt giải!',
        effect: { kind: 'ascend_chan_than_pet', target_pet_type: targetPetType || undefined },
      });
    }

    if (!curWeapon?.is_evolved) {
      const canEvoCurrent = curWeapon?.item_id && Boolean(V20_WEAPON_EVOLUTIONS[curWeapon.item_id]);
      const matchedPool = EVOLVED_WEAPON_POOL.filter((w) => w.element === petEl);
      const targetWeapon = canEvoCurrent
        ? EQUIPMENT_BY_ID[curWeapon.item_id]
        : (pickRngFrom(matchedPool.length > 0 ? matchedPool : EVOLVED_WEAPON_POOL, rng) || EVOLVED_WEAPON_POOL[0]);
      const wEvo = targetWeapon ? V20_WEAPON_EVOLUTIONS[targetWeapon.item_id] : null;
      if (targetWeapon && wEvo) {
        out.push({
          card_id: `t2_asc_weapon_evo:${targetWeapon.item_id}`,
          tier_band: 'tier2',
          category: 'ascension',
          icon_key: 'tourn_card_ascension',
          icon_file: TOURNAMENT_CARD_ICONS.ascension,
          title: `Thần Binh Chân Thần: ${wEvo.evolved_name}`,
          subtitle: `Vũ Khí Chân Thần • Hệ ${targetWeapon.element} • Ấn S`,
          description: `${wEvo.hax_skill || 'Chân Thần Binh'}: ${wEvo.hax_description || 'Cường hóa sát thương & HAX thần binh.'}`,
          effect: { kind: 'ascend_chan_than_weapon', weapon_id: targetWeapon.item_id },
        });
      }
    }
  }

  if (tierBand === 'tier3') {
    if (!pet.is_hon_nguyen) {
      const targetPetType = pickAscensionTargetPetType(NON_FUYUMI_HN_PET_TYPES, petType, petEl, rng);
      const targetMeta = targetPetType ? PET_BY_TYPE[targetPetType] : null;
      const hn = targetPetType ? ALL_V20_HON_NGUYEN_BY_PET[targetPetType] : null;
      out.push({
        card_id: `t3_asc_hon_nguyen:${targetPetType || petType || 'pet'}`,
        tier_band: 'tier3',
        category: 'ascension',
        icon_key: 'tourn_card_ascension',
        icon_file: TOURNAMENT_CARD_ICONS.ascension,
        title: `Đột Phá Hồn Nguyên: ${hn?.hon_nguyen_name || targetMeta?.pet_name || `${pet.pet_name || 'Linh Thú'} • Hồn Nguyên`}`,
        subtitle: 'Thăng Cấp Hồn Nguyên Đỉnh Phong (Ảo • Lv.100 • 10 Sao • Ấn S)',
        description: `Thức tỉnh cảnh giới Hồn Nguyên Đỉnh Phong${hn?.hon_nguyen_name ? ` (${hn.hon_nguyen_name})` : ''}, mở khóa Định Luật Đạo Uy Hồn Nguyên & tối đa Lv.100 • 10 Sao • Ấn S!`,
        effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: targetPetType || undefined },
      });
    }

    const matchedEvoW = EVOLVED_WEAPON_POOL.filter((w) => w.element === petEl);
    const chosenW = (curWeapon?.item_id && V20_WEAPON_EVOLUTIONS[curWeapon.item_id])
      ? EQUIPMENT_BY_ID[curWeapon.item_id]
      : (pickRngFrom(matchedEvoW.length > 0 ? matchedEvoW : EVOLVED_WEAPON_POOL, rng) || EVOLVED_WEAPON_POOL[0]);
    const uGems = filterEquipPool('gem', ['mythic'], 'only_unique');
    const uSouls = filterEquipPool('soul', ['mythic'], 'only_unique');
    const chosenG = pickRngFrom(uGems.filter((g) => g.element === petEl), rng) || pickRngFrom(uGems, rng) || uGems[0];
    const chosenS = pickRngFrom(uSouls.filter((sl) => sl.element === petEl), rng) || pickRngFrom(uSouls, rng) || uSouls[0];

    out.push({
      card_id: `t3_asc_full_set:${chosenW?.item_id || 'w'}:${chosenG?.item_id || 'g'}:${chosenS?.item_id || 's'}`,
      tier_band: 'tier3',
      category: 'ascension',
      icon_key: 'tourn_card_ascension',
      icon_file: TOURNAMENT_CARD_ICONS.ascension,
      title: 'Bộ Trang Bị Chân Thần Full Set (Ảo)',
      subtitle: 'Vũ Khí Chân Thần + Bảo Ngọc & Chiến Hồn Độc Nhất • Full Ấn S',
      description: 'Trang bị trọn bộ Thần Binh Chân Thần cùng Bảo Ngọc & Chiến Hồn Độc Nhất đồng hệ bậc S, cộng thêm +20% Toàn Chỉ Số!',
      effect: {
        kind: 'ascend_full_chan_than_set',
        weapon_id: chosenW?.item_id || null,
        gem_id: chosenG?.item_id || null,
        soul_id: chosenS?.item_id || null,
        bonusAllPct: 20,
      },
    });
  }

  return out;
}

export function resolveCardTierBandForStage(stage) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  if (s <= 10) return 'tier1';
  if (s <= 20) return 'tier2';
  return 'tier3';
}

export function drawTournamentCoDuyenDeck(nextStage, participantState = {}, rng = Math.random, opts = {}) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(nextStage) || 1)));
  const tierBand = resolveCardTierBandForStage(s);
  const excludeIds = new Set(Array.isArray(opts.excludeCardIds) ? opts.excludeCardIds : []);
  const usedIds = new Set(excludeIds);
  const cards = [];

  const pushUniqueCard = (card) => {
    if (!card || usedIds.has(card.card_id)) return false;
    usedIds.add(card.card_id);
    cards.push(card);
    return true;
  };

  // 1. Slot #1: Weapon / Domain / Triad card
  for (let attempt = 0; attempt < 8 && cards.length < 1; attempt += 1) {
    pushUniqueCard(buildWeaponOrDomainCard(tierBand, participantState, rng, usedIds));
  }

  // 2. Slot #2: Ascension card (Tier 2 & Tier 3) or another weapon/blessing card (Tier 1)
  if (tierBand === 'tier2' || tierBand === 'tier3') {
    const ascPool = buildAscensionCandidates(tierBand, participantState, rng).filter((c) => !usedIds.has(c.card_id));
    if (ascPool.length > 0) {
      pushUniqueCard(pickRngFrom(ascPool, rng));
    }
  } else {
    for (let attempt = 0; attempt < 6 && cards.length < 2; attempt += 1) {
      pushUniqueCard(buildWeaponOrDomainCard('tier1', participantState, rng, usedIds));
    }
  }

  // 3. Fill remaining slots up to 3 from tier-appropriate Blessing / Mythic Seal pool
  const blessingTemplates = tierBand === 'tier1'
    ? TIER1_BLESSING_TEMPLATES
    : tierBand === 'tier2'
      ? TIER2_BLESSING_TEMPLATES
      : TIER3_MYTHIC_SEAL_TEMPLATES;

  const shuffledBlessings = [...blessingTemplates];
  for (let i = shuffledBlessings.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.max(0, Math.min(0.9999999, Number(rng()) || 0)) * (i + 1));
    [shuffledBlessings[i], shuffledBlessings[j]] = [shuffledBlessings[j], shuffledBlessings[i]];
  }

  for (const tpl of shuffledBlessings) {
    if (cards.length >= 3) break;
    if (tpl.effect.kind === 'awaken_pet' && Number(participantState?.pet?.level || 50) >= 100 && Number(participantState?.pet?.star || 5) >= 10 && !tpl.effect.spdPct) {
      continue;
    }
    const cardId = `blessing:${tpl.key}`;
    pushUniqueCard({
      card_id: cardId,
      tier_band: tierBand,
      category: 'blessing',
      icon_key: 'tourn_card_blessing',
      icon_file: TOURNAMENT_CARD_ICONS.blessing,
      title: tpl.title,
      subtitle: tpl.subtitle,
      description: tpl.description,
      effect: { ...tpl.effect },
    });
  }

  // Fallback fill if excludeCardIds filtered too aggressively during reroll
  if (cards.length < 3) {
    for (const tpl of [...blessingTemplates, ...TIER1_BLESSING_TEMPLATES]) {
      if (cards.length >= 3) break;
      const fallbackId = `blessing:${tpl.key}:alt_${cards.length}`;
      if (!cards.some((c) => c.title === tpl.title)) {
        cards.push({
          card_id: fallbackId,
          tier_band: tierBand,
          category: 'blessing',
          icon_key: 'tourn_card_blessing',
          icon_file: TOURNAMENT_CARD_ICONS.blessing,
          title: tpl.title,
          subtitle: tpl.subtitle,
          description: tpl.description,
          effect: { ...tpl.effect },
        });
      }
    }
  }

  return cards.slice(0, 3).map((c, idx) => ({
    ...c,
    choice_index: idx,
  }));
}

export function applyTournamentCardChoice(participantState, choice) {
  const next = structuredClone(participantState || {});
  next.blessings = {
    ...createEmptyTournamentBlessings(),
    ...(next.blessings || {}),
  };
  next.equipment = {
    weapon: next.equipment?.weapon || null,
    gem: next.equipment?.gem || null,
    soul: next.equipment?.soul || null,
  };
  next.domain_loadout = {
    domain: next.domain_loadout?.domain || null,
    sense: next.domain_loadout?.sense || null,
    realm: next.domain_loadout?.realm || null,
  };
  next.picked_cards = Array.isArray(next.picked_cards) ? [...next.picked_cards] : [];

  if (!choice) return next;

  if (choice.deck_kind === 'starter_pet' || choice.category === 'starter_pet') {
    const petMeta = PET_BY_TYPE[choice.pet_type] || TOURNAMENT_STARTER_PET_POOL[0];
    next.pet = {
      pet_type: petMeta.pet_type,
      pet_name: petMeta.pet_name,
      base_pet_name: petMeta.pet_name,
      element: petMeta.element,
      rarity: petMeta.rarity,
      rarity_key: petMeta.rarity_key,
      level: Number(choice.level || 50),
      star: Number(choice.star || 5),
      enchant_grade: normalizeEnchantGrade(choice.enchant_grade || 'C'),
      is_evolved: false,
      is_hon_nguyen: false,
      hax_skill: petMeta.hax_skill,
      hax_description: petMeta.hax_description,
    };
    if (choice.starter_equipment) {
      next.equipment = structuredClone(choice.starter_equipment);
    }
    next.picked_cards.push({
      card_id: choice.card_id,
      title: choice.title,
      category: 'starter_pet',
    });
    return next;
  }

  const eff = choice.effect || {};
  const pet = next.pet || {};

  switch (eff.kind) {
    case 'equip_item': {
      const cat = EQUIPMENT_BY_ID[eff.item_id];
      if (cat && !isFuyumiExclusiveEntity(cat)) {
        const slot = eff.slot || cat.item_type || 'weapon';
        const prevGrade = next.equipment[slot]?.enchant_grade || 'C';
        const gradeOrder = { D: 1, C: 2, B: 3, A: 4, S: 5 };
        const bestGrade = (gradeOrder[eff.enchant_grade] || 2) >= (gradeOrder[prevGrade] || 2)
          ? eff.enchant_grade
          : prevGrade;
        // Never allow a non-evolved weapon card to downgrade an already-evolved Chân Thần Weapon!
        if (slot === 'weapon' && next.equipment.weapon?.is_evolved && !eff.is_evolved && !V20_WEAPON_EVOLUTIONS[cat.item_id]) {
          next.equipment.weapon.enchant_grade = normalizeEnchantGrade(bestGrade);
          break;
        }
        const keepEvo = slot === 'weapon' && Boolean(eff.is_evolved || (next.equipment.weapon?.is_evolved && V20_WEAPON_EVOLUTIONS[cat.item_id]));
        const wEvo = keepEvo ? V20_WEAPON_EVOLUTIONS[cat.item_id] : null;
        next.equipment[slot] = {
          item_id: cat.item_id,
          item_name: wEvo ? wEvo.evolved_name : cat.item_name,
          slot,
          rarity_key: cat.rarity_key,
          element: cat.element,
          is_unique: Boolean(cat.is_unique),
          is_evolved: Boolean(wEvo),
          enchant_grade: normalizeEnchantGrade(bestGrade),
        };
      }
      break;
    }
    case 'equip_domain': {
      const dom = DOMAIN_BY_ID[eff.domain_id];
      if (dom && !isFuyumiExclusiveEntity(dom)) {
        next.domain_loadout.domain = { domain_id: dom.domain_id, name: dom.name, element: dom.element };
      }
      break;
    }
    case 'equip_sense': {
      const sense = DIVINE_SENSE_BY_ID[eff.sense_id];
      if (sense && !isFuyumiExclusiveEntity(sense)) {
        next.domain_loadout.sense = { sense_id: sense.sense_id, name: sense.name, element: sense.element };
      }
      break;
    }
    case 'equip_realm': {
      const realm = DIVINE_REALM_BY_ID[eff.realm_id];
      if (realm && !isFuyumiExclusiveEntity(realm)) {
        next.domain_loadout.realm = { realm_id: realm.realm_id, name: realm.name, element: realm.element };
      }
      break;
    }
    case 'equip_domain_triad': {
      if (eff.domain_id && DOMAIN_BY_ID[eff.domain_id] && !isFuyumiExclusiveEntity(DOMAIN_BY_ID[eff.domain_id])) {
        const dom = DOMAIN_BY_ID[eff.domain_id];
        next.domain_loadout.domain = { domain_id: dom.domain_id, name: dom.name, element: dom.element };
      }
      if (eff.sense_id && DIVINE_SENSE_BY_ID[eff.sense_id] && !isFuyumiExclusiveEntity(DIVINE_SENSE_BY_ID[eff.sense_id])) {
        const sense = DIVINE_SENSE_BY_ID[eff.sense_id];
        next.domain_loadout.sense = { sense_id: sense.sense_id, name: sense.name, element: sense.element };
      }
      if (eff.realm_id && DIVINE_REALM_BY_ID[eff.realm_id] && !isFuyumiExclusiveEntity(DIVINE_REALM_BY_ID[eff.realm_id])) {
        const realm = DIVINE_REALM_BY_ID[eff.realm_id];
        next.domain_loadout.realm = { realm_id: realm.realm_id, name: realm.name, element: realm.element };
      }
      break;
    }
    case 'blessing_stats': {
      for (const k of ['atkPct', 'defPct', 'spdPct', 'hpPct', 'critPct', 'lifestealPct', 'startShieldPct', 'defPiercePct', 'trueDmgResistPct', 'haxBonusPct']) {
        if (Number(eff[k] || 0) !== 0) {
          next.blessings[k] = Number(next.blessings[k] || 0) + Number(eff[k]);
        }
      }
      break;
    }
    case 'awaken_pet': {
      if (next.pet) {
        next.pet.level = Math.min(100, Math.max(1, Number(next.pet.level || 50) + Number(eff.levelDelta || 0)));
        next.pet.star = Math.min(10, Math.max(1, Number(next.pet.star || 5) + Number(eff.starDelta || 0)));
      }
      if (Number(eff.spdPct || 0) > 0) {
        next.blessings.spdPct = Number(next.blessings.spdPct || 0) + Number(eff.spdPct);
      }
      break;
    }
    case 'upgrade_enchant_step': {
      const stepGrade = (g) => {
        const cur = normalizeEnchantGrade(g || 'C');
        if (eff.maxGrade === 'A' && (cur === 'A' || cur === 'S')) return cur;
        return ENCHANT_STEP_NEXT[cur] || cur;
      };
      if (next.pet) next.pet.enchant_grade = stepGrade(next.pet.enchant_grade);
      for (const slot of ['weapon', 'gem', 'soul']) {
        if (next.equipment[slot]) {
          next.equipment[slot].enchant_grade = stepGrade(next.equipment[slot].enchant_grade);
        }
      }
      break;
    }
    case 'set_enchant_s': {
      if (next.pet) {
        next.pet.enchant_grade = 'S';
        next.pet.level = Math.min(100, Number(next.pet.level || 50) + Number(eff.levelDelta || 0));
        next.pet.star = Math.min(10, Number(next.pet.star || 5) + Number(eff.starDelta || 0));
      }
      for (const slot of ['weapon', 'gem', 'soul']) {
        if (next.equipment[slot]) next.equipment[slot].enchant_grade = 'S';
      }
      break;
    }
    case 'ascend_chan_than_pet': {
      if (next.pet) {
        const preferred = eff.target_pet_type && NON_FUYUMI_EVO_PET_TYPES.includes(eff.target_pet_type)
          ? eff.target_pet_type
          : pet.pet_type;
        const resolvedPetType = pickAscensionTargetPetType(
          NON_FUYUMI_EVO_PET_TYPES,
          preferred,
          pet.element || 'Kim',
          `asc_evo:${pet.pet_type || 'pet'}:${pet.element || 'Kim'}`,
        );
        const targetMeta = resolvedPetType ? PET_BY_TYPE[resolvedPetType] : null;
        const evo = resolvedPetType ? ALL_PET_EVOLUTIONS[resolvedPetType] : null;

        next.pet.is_evolved = true;
        next.pet.level = Math.max(Number(next.pet.level || 50), 80);
        next.pet.star = Math.max(Number(next.pet.star || 5), 8);
        if (!next.pet.is_hon_nguyen && targetMeta && evo) {
          next.pet.pet_type = targetMeta.pet_type;
          next.pet.base_pet_name = targetMeta.pet_name;
          next.pet.pet_name = evo.evolved_name || targetMeta.pet_name;
          next.pet.element = targetMeta.element;
          next.pet.hax_skill = targetMeta.hax_skill;
          next.pet.hax_description = targetMeta.hax_description;
          next.pet.rarity = 'Tối Thượng Chân Thần';
          next.pet.rarity_key = 'evolved_supreme';
        }
      }
      break;
    }
    case 'ascend_chan_than_weapon': {
      const wId = eff.weapon_id || next.equipment.weapon?.item_id;
      const catW = wId ? EQUIPMENT_BY_ID[wId] : null;
      const wEvo = wId ? V20_WEAPON_EVOLUTIONS[wId] : null;
      if (catW && wEvo && !isFuyumiExclusiveEntity(catW)) {
        next.equipment.weapon = {
          item_id: catW.item_id,
          item_name: wEvo.evolved_name,
          slot: 'weapon',
          rarity_key: catW.rarity_key,
          element: catW.element,
          is_unique: Boolean(catW.is_unique),
          is_evolved: true,
          enchant_grade: 'S',
        };
      }
      break;
    }
    case 'ascend_hon_nguyen_pet': {
      if (next.pet) {
        const preferred = eff.target_pet_type && NON_FUYUMI_HN_PET_TYPES.includes(eff.target_pet_type)
          ? eff.target_pet_type
          : pet.pet_type;
        const resolvedPetType = pickAscensionTargetPetType(
          NON_FUYUMI_HN_PET_TYPES,
          preferred,
          pet.element || 'Kim',
          `asc_hn:${pet.pet_type || 'pet'}:${pet.element || 'Kim'}`,
        );
        const targetMeta = resolvedPetType ? PET_BY_TYPE[resolvedPetType] : null;
        const hn = resolvedPetType ? ALL_V20_HON_NGUYEN_BY_PET[resolvedPetType] : null;

        if (targetMeta && hn) {
          next.pet.pet_type = targetMeta.pet_type;
          next.pet.base_pet_name = targetMeta.pet_name;
          next.pet.pet_name = hn.hon_nguyen_name;
          next.pet.element = targetMeta.element;
          next.pet.hax_skill = targetMeta.hax_skill;
          next.pet.hax_description = targetMeta.hax_description;
        }
        next.pet.is_evolved = true;
        next.pet.is_hon_nguyen = true;
        next.pet.level = 100;
        next.pet.star = 10;
        next.pet.enchant_grade = 'S';
        next.pet.rarity = 'Tối Thượng Hồn Nguyên';
        next.pet.rarity_key = 'hon_nguyen';
        delete next.pet.virtual_hn_stat_mult;
      }
      break;
    }
    case 'ascend_full_chan_than_set': {
      const wCat = eff.weapon_id ? EQUIPMENT_BY_ID[eff.weapon_id] : null;
      const wEvo = eff.weapon_id ? V20_WEAPON_EVOLUTIONS[eff.weapon_id] : null;
      if (wCat && !isFuyumiExclusiveEntity(wCat)) {
        next.equipment.weapon = {
          item_id: wCat.item_id,
          item_name: wEvo ? wEvo.evolved_name : wCat.item_name,
          slot: 'weapon',
          rarity_key: wCat.rarity_key,
          element: wCat.element,
          is_unique: Boolean(wCat.is_unique),
          is_evolved: Boolean(wEvo),
          enchant_grade: 'S',
        };
      }
      for (const [slot, rawId] of [['gem', eff.gem_id], ['soul', eff.soul_id]]) {
        const cat = rawId ? EQUIPMENT_BY_ID[rawId] : null;
        if (cat && !isFuyumiExclusiveEntity(cat)) {
          next.equipment[slot] = {
            item_id: cat.item_id,
            item_name: cat.item_name,
            slot,
            rarity_key: cat.rarity_key,
            element: cat.element,
            is_unique: Boolean(cat.is_unique),
            is_evolved: false,
            enchant_grade: 'S',
          };
        }
      }
      const addAll = Number(eff.bonusAllPct || 20);
      next.blessings.atkPct += addAll;
      next.blessings.defPct += addAll;
      next.blessings.spdPct += addAll;
      next.blessings.hpPct += addAll;
      break;
    }
    case 'mythic_seal_stack': {
      next.blessings.mythicSealStacks = Number(next.blessings.mythicSealStacks || 0) + Number(eff.stacks || 1);
      for (const k of ['atkPct', 'defPct', 'spdPct', 'hpPct', 'critPct', 'lifestealPct', 'startShieldPct', 'defPiercePct', 'trueDmgResistPct', 'haxBonusPct']) {
        if (Number(eff[k] || 0) !== 0) {
          next.blessings[k] = Number(next.blessings[k] || 0) + Number(eff[k]);
        }
      }
      break;
    }
    default:
      break;
  }

  next.picked_cards.push({
    card_id: choice.card_id,
    title: choice.title,
    category: choice.category || 'blessing',
  });
  return next;
}

// ============================================================================
// REWARD SCHEDULE (computeTournamentStageRewardSpec)
// ============================================================================

const STAGE_BASE_LT_TABLE = Object.freeze([
  0, // Stage 0: 0 LT
  // Stages 1-14: 300 -> 3,800 LT
  300, 550, 800, 1050, 1400, 1650, 1900, 2150, 2400, 2800, 3050, 3300, 3550, 3800,
  // Stages 15-18: 4,000 -> 6,000 LT
  4000, 4650, 5300, 6000,
  // Stages 19-29: 6,500 -> 12,500 LT
  6500, 7200, 7700, 8250, 8800, 9350, 10100, 10700, 11300, 11900, 12500,
  // Stage 30 clear: 15,000 LT cap
  15000,
]);

export function computeTournamentStageRewardSpec(stage) {
  const s = Math.max(0, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 0)));
  if (s === 0) {
    return {
      stage: 0,
      baseLt: 0,
      base_lt: 0,
      ltHardCap: TOURNAMENT_REWARD_LT_HARD_CAP,
      lt_hard_cap: TOURNAMENT_REWARD_LT_HARD_CAP,
      items: {},
      enchant_stone: 0,
      pet_star_stone: 0,
      star_stone: 0,
      chaos_essence_shard: 0,
      chan_than_binh_manh: 0,
      enchantStoneAbsoluteChance: 0,
      enchant_stone_absolute_chance: 0,
      uniqueForgeResetCardChance: 0,
      unique_forge_reset_card_chance: 0,
      chanceDrops: [],
    };
  }

  const baseLt = STAGE_BASE_LT_TABLE[s] ?? 0;
  const items = {};
  let enchantStoneQty = 0;
  let starStoneQty = 0;
  let chaosShardQty = 0;
  let binhManhQty = 0;
  let absStoneChance = 0;
  let forgeResetChance = 0;

  if (s >= 15 && s <= 18) {
    enchantStoneQty = s >= 17 ? 4 : 3;
    starStoneQty = s >= 17 ? 4 : 3;
  } else if (s >= 19 && s <= 29) {
    enchantStoneQty = s >= 25 ? 6 : 5;
    starStoneQty = s >= 25 ? 6 : 5;
    chaosShardQty = 1;
    binhManhQty = 1;
    if (s >= 25) {
      forgeResetChance = 0.004; // 0.4% at Stage 25+
    }
  } else if (s === 30) {
    enchantStoneQty = 8;
    starStoneQty = 8;
    chaosShardQty = 2; // +2 chaos_essence_shard
    binhManhQty = 1;   // +1 chan_than_binh_manh
    absStoneChance = 0.15;   // 15% enchant_stone_absolute
    forgeResetChance = 0.01; // 1.0% unique_forge_reset_card
  }

  if (enchantStoneQty > 0) items.enchant_stone = enchantStoneQty;
  if (starStoneQty > 0) items.pet_star_stone = starStoneQty;
  if (chaosShardQty > 0) items.chaos_essence_shard = chaosShardQty;
  if (binhManhQty > 0) items.chan_than_binh_manh = binhManhQty;

  const chanceDrops = [];
  if (absStoneChance > 0) {
    chanceDrops.push({ item_id: 'enchant_stone_absolute', qty: 1, chance: absStoneChance });
  }
  if (forgeResetChance > 0) {
    chanceDrops.push({ item_id: 'unique_forge_reset_card', qty: 1, chance: forgeResetChance });
  }

  return {
    stage: s,
    baseLt,
    base_lt: baseLt,
    ltHardCap: TOURNAMENT_REWARD_LT_HARD_CAP,
    lt_hard_cap: TOURNAMENT_REWARD_LT_HARD_CAP,
    items,
    enchant_stone: enchantStoneQty,
    pet_star_stone: starStoneQty,
    star_stone: starStoneQty,
    chaos_essence_shard: chaosShardQty,
    chan_than_binh_manh: binhManhQty,
    enchantStoneAbsoluteChance: absStoneChance,
    enchant_stone_absolute_chance: absStoneChance,
    uniqueForgeResetCardChance: forgeResetChance,
    unique_forge_reset_card_chance: forgeResetChance,
    chanceDrops,
  };
}
