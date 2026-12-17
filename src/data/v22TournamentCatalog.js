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
  ALL_WEAPON_EVOLUTIONS,
  ALL_GEM_EVOLUTIONS,
  ALL_SOUL_EVOLUTIONS,
  ALL_EQUIP_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  normalizeEnchantGrade,
} from './catalog.js';
import { doesDomainMatchElement } from '../services/battleEngine/setBonusEngine.js';
import {
  V13_PET_HAX,
  V13_EQUIP_HAX,
  ALL_EVOLVED_EQUIP_HAX,
} from '../services/battleEngine/v13HaxRegistry.js';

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

// Public non-exclusive catalog pools (guaranteed 0 cuu_vi_hong_ho & 0 Fuyumi exclusives in enemy/public pools)
export const TOURNAMENT_F1_HONG_HO_SUPPRESSED_STATS = Object.freeze({
  base_atk: 640,
  base_def: 615,
  base_spd: 635,
  base_hp: 6400,
});
export const TOURNAMENT_SUPPRESSED_HONG_HO_EVO_STAT_MULT = Object.freeze({
  atk: 1.35,
  def: 1.35,
  spd: 1.35,
  hp: 1.35,
});
export const TOURNAMENT_SUPPRESSED_HONG_HO_ULTIMATE = Object.freeze({
  id: 'ult_tourn_hong_ho_phong_an',
  name: 'Hồng Hồ Phong Ấn Trảm',
  trigger: { kind: 'dmgDealtAndTaken', pctMaxHp: 1.8 },
  cooldownTurns: 4,
  desc: 'Tích đủ 180% MaxHP tổng ST gây+nhận -> Giáng 165% ATK xuyên 35% DEF & 30% Khiên, hồi máu 20% sát thương gây ra (CD 4, giữ phong ấn Định Luật 2).',
  effect: {
    atkDmgPct: 1.65,
    defPierce: 0.35,
    shieldPierce: 0.30,
    lifestealUltPct: 0.20,
  },
});
export const TOURNAMENT_STARTER_HONG_HO_RATE = 0.015;
export const TOURNAMENT_F25_HONG_HO_RATE = 0.14;

const LEGACY_PET_TURN_HEAL = Object.freeze({
  thanh_truc_tien_loc: 0.08,
  thanh_long_au_xa: 0.10,
  bach_ngoc_thien_nga: 0.06,
});

const LEGACY_EQUIP_TURN_HEAL = Object.freeze({
  gem_epic_5: 0.09,
  gem_rare_2: 0.05,
  gem_common_1: 0.03,
  gem_common_4: 0.02,
  soul_mythic_5: 0.10,
});

function getTournamentEntityHealProfile(kind, id, isEvolved = false) {
  if (!id) {
    return {
      turnHealPct: 0,
      spdToHealBonusPct: 0,
      turnShieldPct: 0,
      spdToTurnShieldPct: 0,
      startShieldPct: 0,
      absorbDmgAsShieldPct: 0,
      lifestealPct: 0,
      hasImmortal: false,
    };
  }
  if (kind === 'pet') {
    const v13 = V13_PET_HAX[id] || {};
    return {
      turnHealPct: Number(v13.turnHealPct || 0) + Number(LEGACY_PET_TURN_HEAL[id] || 0),
      spdToHealBonusPct: Number(v13.spdToHealBonusPct || 0),
      turnShieldPct: Number(v13.turnShieldPct || 0),
      spdToTurnShieldPct: Number(v13.spdToTurnShieldPct || 0),
      startShieldPct: Number(v13.startShieldPct || 0),
      absorbDmgAsShieldPct: Number(v13.absorbDmgAsShieldPct || 0),
      lifestealPct: Number(v13.lifestealPct || 0) + Number(v13.vampOnHitPct || 0),
      hasImmortal: Boolean(v13.immortalTurns || v13.cheatDeath),
    };
  }
  const v13 = (isEvolved && ALL_EVOLVED_EQUIP_HAX[id])
    ? ALL_EVOLVED_EQUIP_HAX[id]
    : (V13_EQUIP_HAX[id] || {});
  const legacyStartShield = id === 'gem_mythic_3' ? 1.0 : (id === 'gem_mythic_5' ? 0.75 : 0);
  const legacyImmortal = id === 'gem_mythic_1' || id === 'gem_unique_8';
  return {
    turnHealPct: Number(v13.turnHealPct || 0) + Number(LEGACY_EQUIP_TURN_HEAL[id] || 0),
    spdToHealBonusPct: Number(v13.spdToHealBonusPct || 0),
    turnShieldPct: Number(v13.turnShieldPct || 0),
    spdToTurnShieldPct: Number(v13.spdToTurnShieldPct || 0),
    startShieldPct: Number(v13.startShieldPct || 0) + legacyStartShield,
    absorbDmgAsShieldPct: Number(v13.absorbDmgAsShieldPct || 0),
    lifestealPct: Number(v13.lifestealPct || 0) + Number(v13.vampOnHitPct || 0),
    hasImmortal: Boolean(v13.immortalTurns || v13.cheatDeath || legacyImmortal),
  };
}

const PUBLIC_PETS = Object.freeze(
  PET_CATALOG.filter((p) => !isFuyumiExclusiveEntity(p) && !p.is_hon_nguyen_only),
);

export const TOURNAMENT_STARTER_PET_POOL = Object.freeze(
  PUBLIC_PETS.filter((p) => p.rarity_key === 'mythic'),
);

const STARTER_MYTHIC_NORMAL = Object.freeze(
  TOURNAMENT_STARTER_PET_POOL.filter((p) => !p.is_unique),
);

const STARTER_MYTHIC_UNIQUE_HN = Object.freeze(
  TOURNAMENT_STARTER_PET_POOL.filter((p) => p.is_unique && Boolean(ALL_V20_HON_NGUYEN_BY_PET[p.pet_type])),
);

const STARTER_MYTHIC_UNIQUE_OTHER = Object.freeze(
  TOURNAMENT_STARTER_PET_POOL.filter((p) => p.is_unique && !ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]),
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
  EQUIPMENT_CATALOG.filter((e) => !isFuyumiExclusiveEntity(e) && !e.is_hon_nguyen_only && !e.is_signature),
);

const PUBLIC_SIGNATURE_RELICS = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => Boolean(e.is_signature) && !isFuyumiExclusiveEntity(e) && e.owner_pet_id !== 'cuu_vi_hong_ho'),
);

const FUYUMI_SIGNATURE_RELICS = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => Boolean(e.is_signature) && e.owner_pet_id === 'cuu_vi_hong_ho'),
);

const SIGNATURES_BY_OWNER = (() => {
  const map = new Map();
  for (const sig of [...PUBLIC_SIGNATURE_RELICS, ...FUYUMI_SIGNATURE_RELICS]) {
    const owner = String(sig.owner_pet_id || sig.signature_pet_type || '').trim();
    if (!owner) continue;
    if (!map.has(owner)) map.set(owner, []);
    map.get(owner).push(sig);
  }
  return map;
})();

const EVOLVED_WEAPON_POOL = Object.freeze(
  Object.keys(V20_WEAPON_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && !isFuyumiExclusiveEntity(eq) && !eq.is_signature),
);

const EVOLVED_GEM_POOL = Object.freeze(
  Object.keys(ALL_EQUIP_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && (eq.item_type || eq.slot) === 'gem' && !isFuyumiExclusiveEntity(eq) && !eq.is_signature),
);

const EVOLVED_SOUL_POOL = Object.freeze(
  Object.keys(ALL_EQUIP_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && (eq.item_type || eq.slot) === 'soul' && !isFuyumiExclusiveEntity(eq) && !eq.is_signature),
);

const PUBLIC_DOMAINS = Object.freeze(
  DOMAIN_CATALOG.filter((d) => !isFuyumiExclusiveEntity(d) && !d.is_hon_nguyen_only && !d.is_signature),
);

const PUBLIC_SENSES = Object.freeze(
  DIVINE_SENSE_CATALOG.filter((s) => !isFuyumiExclusiveEntity(s) && !s.is_hon_nguyen_only && !s.is_signature),
);

const PUBLIC_REALMS = Object.freeze(
  DIVINE_REALM_CATALOG.filter((r) => !isFuyumiExclusiveEntity(r) && !r.is_hon_nguyen_only && !r.is_signature),
);

const PUBLIC_SIGNATURE_DOMAINS = Object.freeze([
  ...DOMAIN_CATALOG.filter((d) => Boolean(d.is_signature) && !isFuyumiExclusiveEntity(d)).map((d) => ({
    ...d,
    _domSlot: 'domain',
    _domId: d.domain_id,
    _domLabel: 'Huyết Vực Cứu Cực',
  })),
  ...DIVINE_SENSE_CATALOG.filter((s) => Boolean(s.is_signature) && !isFuyumiExclusiveEntity(s)).map((s) => ({
    ...s,
    _domSlot: 'sense',
    _domId: s.sense_id,
    _domLabel: 'Huyết Thức Cứu Cực',
  })),
  ...DIVINE_REALM_CATALOG.filter((r) => Boolean(r.is_signature) && !isFuyumiExclusiveEntity(r)).map((r) => ({
    ...r,
    _domSlot: 'realm',
    _domId: r.realm_id,
    _domLabel: 'Huyết Cảnh Cứu Cực',
  })),
]);

const DOMAIN_SIGNATURES_BY_OWNER = (() => {
  const map = new Map();
  for (const sig of PUBLIC_SIGNATURE_DOMAINS) {
    const owner = String(sig.owner_pet_id || sig.signature_pet_type || '').trim();
    if (!owner) continue;
    if (!map.has(owner)) map.set(owner, []);
    map.get(owner).push(sig);
  }
  return map;
})();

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

// Calibrated target solo power curve across 30 stages (Plan 2.7C):
// Stage 1-5: 11,500 -> 20,500 (smooth starter clearance >= 95%)
// Stage 15: 79,000 | Stage 16-20: 110,000 -> 285,000 (Unlucky 0 HN & 0 Sig ceiling: F15-F20)
// Stage 25-30: 525,000 -> 880,000 (100% Hon Nguyen + Evolved Weapon + Domain/Sense/Realm!)
const STAGE_TARGET_SOLO_POWERS = Object.freeze([
  0,
  // Ch. I (1-5)
  11_500, 13_500, 15_500, 18_000, 20_500,
  // Ch. II (6-10)
  23_500, 27_000, 30_500, 34_500, 39_000,
  // Ch. III (11-15)
  45_000, 52_000, 60_000, 69_000, 79_000,
  // Ch. IV (16-20)
  110_000, 145_000, 185_000, 232_000, 285_000,
  // Ch. V (21-25: Stage 25 starts 100% Hon Nguyen + Evolved Weapon + Domain!)
  325_000, 370_000, 420_000, 470_000, 525_000,
  // Ch. VI (26-30: 100% Hon Nguyen + Evolved Weapon + Full Unique Domain/Sense/Realm!)
  585_000, 650_000, 720_000, 795_000, 880_000,
]);

export function getTournamentStageTargetPower(stage) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  return STAGE_TARGET_SOLO_POWERS[s] || 11_500;
}

function buildSingleStageEnemyUnitSpec(stage, unitIdx = 0, isBoss = false) {
  const s = Math.max(1, Math.min(TOURNAMENT_MAX_STAGE, Math.floor(Number(stage) || 1)));
  const chapter = getTournamentChapter(s);
  const targetPower = getTournamentStageTargetPower(s);

  // Stages 25-30 MUST feature full Hon Nguyen + Evolved Weapon + Domain synergies!
  // Chan Than enemies begin at Stage 16 so Ch. I-III ramp smoothly for starter Mythic/Unique picks.
  const isHonNguyen = s >= 25;
  const isEvolvedPet = isHonNguyen || s >= 16;
  const isWeaponEvolved = s >= 21;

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

  const petSalt = (s === 5 && isBoss && unitIdx === 0) ? 'enemy_pet_boss5_0' : `enemy_pet_${unitIdx}`;
  const pickedPetType = pickSeededFrom(petTypePool, s, petSalt) || NON_FUYUMI_EVO_PET_TYPES[0];
  const petMeta = PET_BY_TYPE[pickedPetType];
  const petEvo = isEvolvedPet ? (ALL_PET_EVOLUTIONS[pickedPetType] || null) : null;
  const petHn = isHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[pickedPetType] || null) : null;
  const displayPetName = isHonNguyen && petHn
    ? petHn.hon_nguyen_name
    : (isEvolvedPet && petEvo ? petEvo.evolved_name : petMeta.pet_name);

  // Anti-double-heal, anti-lifesteal/immortal & anti-shield-stall tracking across Pet + Weapon + Gem + Soul
  const petHealInfo = getTournamentEntityHealProfile('pet', petMeta.pet_type);
  let unitHasHighHeal = petHealInfo.turnHealPct >= 0.06 || petHealInfo.spdToHealBonusPct > 0 || petHealInfo.lifestealPct >= 0.25;
  let unitHasHeavyShield = petHealInfo.spdToTurnShieldPct > 0 || petHealInfo.turnShieldPct > 0 || petHealInfo.startShieldPct >= 0.50 || petHealInfo.absorbDmgAsShieldPct > 0 || petHealInfo.hasImmortal;
  const isExcessiveStackedSustainEquip = (eq, evolved = false) => {
    if (!eq?.item_id) return false;
    const h = getTournamentEntityHealProfile('equip', eq.item_id, evolved);
    if (unitHasHighHeal) {
      if (eq.item_id === 'soul_unique_9' || h.turnHealPct >= 0.08 || h.spdToHealBonusPct > 0 || h.lifestealPct >= 0.25 || h.hasImmortal) return true;
      if (h.spdToTurnShieldPct > 0 || h.turnShieldPct > 0 || h.absorbDmgAsShieldPct > 0 || h.startShieldPct >= 0.50) return true;
    }
    if (unitHasHeavyShield) {
      if (h.spdToTurnShieldPct > 0 || h.turnShieldPct > 0 || h.absorbDmgAsShieldPct > 0 || h.startShieldPct >= 0.50 || h.hasImmortal) return true;
      if (eq.item_id === 'soul_unique_9' || h.turnHealPct >= 0.08 || h.spdToHealBonusPct > 0 || h.lifestealPct >= 0.25) return true;
    }
    return false;
  };
  const pickAntiDoubleHealEquip = (pool, salt, evolved = false) => {
    const safePool = (unitHasHighHeal || unitHasHeavyShield)
      ? (() => {
          const filtered = pool.filter((it) => !isExcessiveStackedSustainEquip(it, evolved));
          return filtered.length > 0 ? filtered : pool;
        })()
      : pool;
    const elemMatched = safePool.filter((it) => it.element === petMeta.element);
    return pickSeededFrom(elemMatched.length > 0 ? elemMatched : safePool, s, salt) || safePool[0];
  };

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
  const weaponMeta = pickAntiDoubleHealEquip(weaponPool, `enemy_w_${unitIdx}`, isWeaponEvolved);
  const weaponEvo = isWeaponEvolved ? (V20_WEAPON_EVOLUTIONS[weaponMeta.item_id] || null) : null;
  if (weaponMeta?.item_id) {
    const wHeal = getTournamentEntityHealProfile('equip', weaponMeta.item_id, Boolean(weaponEvo));
    if (wHeal.turnHealPct >= 0.06 || wHeal.spdToHealBonusPct > 0 || wHeal.lifestealPct >= 0.25) unitHasHighHeal = true;
    if (wHeal.spdToTurnShieldPct > 0 || wHeal.turnShieldPct > 0 || wHeal.absorbDmgAsShieldPct > 0 || wHeal.startShieldPct >= 0.50 || wHeal.hasImmortal) unitHasHeavyShield = true;
  }

  // 3. Gem & Soul selection
  const accRarities = s <= 5 ? ['rare', 'epic'] : s <= 10 ? ['epic', 'mythic'] : ['mythic'];
  const accUniqueMode = s >= 21 ? 'only_unique' : s >= 15 ? 'any' : 'non_unique';
  const gemPool = filterEquipPool('gem', accRarities, accUniqueMode);
  const soulPool = filterEquipPool('soul', accRarities, accUniqueMode);
  const gemMeta = pickAntiDoubleHealEquip(gemPool, `enemy_g_${unitIdx}`, false);
  if (gemMeta?.item_id) {
    const gHeal = getTournamentEntityHealProfile('equip', gemMeta.item_id, false);
    if (gHeal.turnHealPct >= 0.06 || gHeal.spdToHealBonusPct > 0 || gHeal.lifestealPct >= 0.25) unitHasHighHeal = true;
    if (gHeal.spdToTurnShieldPct > 0 || gHeal.turnShieldPct > 0 || gHeal.absorbDmgAsShieldPct > 0 || gHeal.startShieldPct >= 0.50 || gHeal.hasImmortal) unitHasHeavyShield = true;
  }
  const soulMeta = pickAntiDoubleHealEquip(soulPool, `enemy_s_${unitIdx}`, false);

  // 4. Domain + Sense + Realm (Domain from Stage 10+, Sense 15+, Realm 20+; 100% unique synergy at 25-30)
  let domainMeta = null;
  let senseMeta = null;
  let realmMeta = null;
  if (unitIdx === 0 && s >= 10) {
    const domRarities = s <= 15 ? ['epic', 'mythic'] : ['mythic'];
    const domUniqueMode = s >= 25 ? 'only_unique' : s >= 16 ? 'any' : 'non_unique';
    const dPool = filterDomainLikePool(PUBLIC_DOMAINS, domRarities, domUniqueMode);
    const matchedDoms = dPool.filter((d) => doesDomainMatchElement(d, petMeta.element));
    domainMeta = pickSeededFrom(matchedDoms.length > 0 ? matchedDoms : dPool, s, 'enemy_dom') || dPool[0];

    if (s >= 15) {
      const sPool = filterDomainLikePool(PUBLIC_SENSES, ['epic', 'mythic'], s >= 25 ? 'only_unique' : (s >= 18 ? 'any' : 'non_unique'));
      senseMeta = pickSeededFrom(sPool, s, 'enemy_sense') || sPool[0];
    }
    if (s >= 20) {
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
  const starterWeapons = filterEquipPool('weapon', ['mythic'], 'non_unique');
  const starterGems = filterEquipPool('gem', ['epic'], 'non_unique');
  const starterSouls = filterEquipPool('soul', ['epic'], 'non_unique');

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
      enchant_grade: 'B',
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
  const picked = [];
  const usedTypes = new Set();

  const pickUnusedFrom = (subPool) => {
    const avail = subPool.filter((p) => !usedTypes.has(p.pet_type) && !excludeTypes.has(p.pet_type));
    if (avail.length > 0) return pickRngFrom(avail, rng);
    const fallbackAvail = TOURNAMENT_STARTER_PET_POOL.filter((p) => !usedTypes.has(p.pet_type) && !excludeTypes.has(p.pet_type));
    if (fallbackAvail.length > 0) return pickRngFrom(fallbackAvail, rng);
    const allAvail = TOURNAMENT_STARTER_PET_POOL.filter((p) => !usedTypes.has(p.pet_type));
    return allAvail.length > 0 ? pickRngFrom(allAvail, rng) : null;
  };

  while (picked.length < 3) {
    const r = Math.max(0, Math.min(0.9999999, Number(rng()) || 0));
    let petMeta = null;
    let isF1SuppressedHongHo = false;

    if (!usedTypes.has('cuu_vi_hong_ho') && !excludeTypes.has('cuu_vi_hong_ho') && PET_BY_TYPE.cuu_vi_hong_ho && r < TOURNAMENT_STARTER_HONG_HO_RATE) {
      petMeta = PET_BY_TYPE.cuu_vi_hong_ho;
      isF1SuppressedHongHo = true;
    } else if (r < 0.48) {
      const subRoll = Math.max(0, Math.min(0.9999999, Number(rng()) || 0));
      const uniqueBucket = subRoll < 0.60 ? STARTER_MYTHIC_UNIQUE_HN : STARTER_MYTHIC_UNIQUE_OTHER;
      petMeta = pickUnusedFrom(uniqueBucket) || pickUnusedFrom(STARTER_MYTHIC_UNIQUE_HN) || pickUnusedFrom(TOURNAMENT_STARTER_PET_POOL);
    } else {
      petMeta = pickUnusedFrom(STARTER_MYTHIC_NORMAL) || pickUnusedFrom(TOURNAMENT_STARTER_PET_POOL);
    }

    if (!petMeta || usedTypes.has(petMeta.pet_type)) break;
    usedTypes.add(petMeta.pet_type);

    const starterEquip = buildStarterEquipmentForElement(petMeta.element, `${petMeta.pet_type}:${picked.length}`);
    const displayRarity = isF1SuppressedHongHo ? 'Tối Thượng Độc Nhất' : petMeta.rarity;
    const displayHaxSkill = isF1SuppressedHongHo ? 'Hồng Hồ Phong Ấn (Tới Ải 25)' : (petMeta.hax_skill || 'Linh Kỹ Bẩm Sinh');
    const displayHaxDesc = isF1SuppressedHongHo
      ? 'Phong ấn Chí Tôn ở dạng Tối Thượng (~36k): +22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt; có thể đột phá Chân Thần Phong Ấn từ Ải 11 và chạm mốc F25 sẽ thức tỉnh 100% thành Hồng - Nguyên Sơ Thánh Nữ!'
      : (petMeta.hax_description || '');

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
      rarity: displayRarity,
      rarity_key: isF1SuppressedHongHo ? 'mythic' : petMeta.rarity_key,
      is_unique: isF1SuppressedHongHo ? true : Boolean(petMeta.is_unique),
      suppress_fuyumi_supreme: isF1SuppressedHongHo,
      level: 60,
      star: 6,
      enchant_grade: 'B',
      hax_skill: displayHaxSkill,
      hax_description: displayHaxDesc,
      starter_equipment: starterEquip,
      title: isF1SuppressedHongHo
        ? `${petMeta.pet_name} (Ảo • Phong Ấn F25)`
        : `${petMeta.pet_name} (Hệ ${petMeta.element})`,
      subtitle: isF1SuppressedHongHo
        ? 'Tối Thượng (Phong Ấn) • Lv.60 • 6 Sao • Ấn B + Vũ Khí Thần Thoại'
        : `${petMeta.is_unique ? 'Tối Thượng' : 'Thần Thoại'} • Lv.60 • 6 Sao • Ấn B + Vũ Khí Thần Thoại`,
      description: isF1SuppressedHongHo
        ? 'Khởi đầu ở ngưỡng Tối Thượng Độc Nhất (~36k). Sống sót tới mốc Ải 25 sẽ mở khóa 100% Hồn Nguyên Chí Tôn Hồng - Nguyên Sơ Thánh Nữ!'
        : `${petMeta.is_unique ? 'Tối Thượng Độc Nhất' : 'Thần Thoại'} khởi đầu Lv.60 • 6 Sao • Ấn B. HAX: ${displayHaxSkill}.`,
    });
  }

  return picked;
}

// ============================================================================
// 3-TIER ROGUELIKE CƠ DUYÊN CARD POOL (STAGES 1..30)
// ============================================================================

const ENCHANT_STEP_NEXT = Object.freeze({ D: 'C', C: 'B', B: 'A', A: 'S', S: 'S' });

function getSignatureStageDescLabel(stage) {
  const s = Math.max(1, Math.min(3, Number(stage || 1)));
  if (s >= 3) return 'Dạng 3 • Sáng Thế';
  if (s === 2) return 'Dạng 2 • Cường Hóa';
  return 'Dạng 1 • Nguyên Bản';
}

function buildWeaponOrDomainCard(tierBand, participantState, rng, usedCardIds, nextStage = 2) {
  const pet = participantState?.pet || {};
  const petEl = pet.element || 'Kim';
  const curEquip = participantState?.equipment || {};
  const curDom = participantState?.domain_loadout || {};

  if (tierBand === 'tier1') {
    const rollKind = rng();
    if (rollKind < 0.36 && (!curDom.domain || (nextStage >= 8 && !curDom.sense))) {
      if (!curDom.domain) {
        const dPool = filterDomainLikePool(PUBLIC_DOMAINS, ['epic', 'mythic'], 'non_unique');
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
        const sPool = filterDomainLikePool(PUBLIC_SENSES, ['epic', 'mythic'], 'non_unique');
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

    const slots = ['weapon', 'gem', 'soul'].filter((sl) => !EQUIPMENT_BY_ID[curEquip[sl]?.item_id]?.is_signature && !curEquip[sl]?.is_evolved);
    const activeSlots = slots.length > 0 ? slots : ['weapon', 'gem', 'soul'];
    const slot = activeSlots[Math.floor(Math.max(0, Math.min(0.9999999, Number(rng()) || 0)) * activeSlots.length)];
    const eqPool = filterEquipPool(slot, nextStage >= 6 ? ['mythic'] : ['epic', 'mythic'], 'any');
    const matchedEq = eqPool.filter((e) => e.element === petEl && e.item_id !== curEquip[slot]?.item_id);
    const item = pickRngFrom(matchedEq.length > 0 ? matchedEq : eqPool, rng) || eqPool[0];
    const targetGrade = nextStage >= 6 ? 'A' : 'B';
    return {
      card_id: `t1_eq:${item.item_id}`,
      tier_band: 'tier1',
      category: 'weapon',
      icon_key: 'tourn_card_weapon',
      icon_file: TOURNAMENT_CARD_ICONS.weapon,
      title: `Pháp Bảo Ảo: ${item.item_name}`,
      subtitle: `${slot.toUpperCase()} • Hệ ${item.element} • Khắc Ấn ${targetGrade}`,
      description: item.hax_skill
        ? `${item.hax_skill}: ${item.hax_description || 'Cường hóa HAX chiến đấu.'}`
        : `Trang bị Pháp Bảo ${item.item_name} (Khắc Ấn ${targetGrade}).`,
      effect: { kind: 'equip_item', slot, item_id: item.item_id, enchant_grade: targetGrade, is_evolved: false },
    };
  }

  // Tier 2 & Tier 3 (Stages 11-30): Cứu Cực RNG (Chuyên Vũ + Huyết Vực Vampire + Thức Tỉnh D1->D3) + Unique Domains/Relics
  const ownedSigSlots = ['weapon', 'gem', 'soul'].filter((sl) => {
    const piece = curEquip[sl];
    const cat = piece?.item_id ? EQUIPMENT_BY_ID[piece.item_id] : null;
    return Boolean(cat?.is_signature) && Number(piece?.signature_stage || 1) < 3;
  });
  const ownedSigDomSlots = [
    { slot: 'domain', idKey: 'domain_id', map: DOMAIN_BY_ID },
    { slot: 'sense', idKey: 'sense_id', map: DIVINE_SENSE_BY_ID },
    { slot: 'realm', idKey: 'realm_id', map: DIVINE_REALM_BY_ID },
  ].filter(({ slot, idKey, map }) => {
    const piece = curDom[slot];
    const eid = piece?.[idKey];
    const cat = eid ? map[eid] : null;
    return Boolean(cat?.is_signature) && Number(piece?.signature_stage || 1) < 3;
  });

  if ((ownedSigSlots.length > 0 || ownedSigDomSlots.length > 0) && rng() < (tierBand === 'tier2' ? 0.26 : 0.36)) {
    if (ownedSigDomSlots.length > 0 && (ownedSigSlots.length === 0 || rng() < 0.65)) {
      const target = pickRngFrom(ownedSigDomSlots, rng) || ownedSigDomSlots[0];
      const piece = curDom[target.slot];
      const entityId = piece[target.idKey];
      const sigCat = target.map[entityId];
      const nextSigStage = Math.min(3, Math.max(2, Number(piece.signature_stage || 1) + 1));
      const cardId = `${tierBand}_awaken_sig_dom:${entityId}:s${nextSigStage}`;
      if (!usedCardIds.has(cardId)) {
        return {
          card_id: cardId,
          tier_band: tierBand,
          category: 'weapon',
          icon_key: 'tourn_card_weapon',
          icon_file: TOURNAMENT_CARD_ICONS.weapon,
          title: `Thức Tỉnh Huyết Vực (${getSignatureStageDescLabel(nextSigStage)}): ${sigCat?.name || piece.name || 'Huyết Vực'}`,
          subtitle: `Huyết Vực Cứu Cực • Mở Khóa ${getSignatureStageDescLabel(nextSigStage)} • +1 Tinh Luyện`,
          description: `Thức tỉnh Huyết Vực Cứu Cực lên ${getSignatureStageDescLabel(nextSigStage)}, khuếch đại HAX Huyết Vực & ấn ký Huyết Tộc.`,
          effect: {
            kind: 'awaken_signature_domain',
            slot: target.slot,
            entity_id: entityId,
            next_stage: nextSigStage,
            refine_delta: 1,
          },
        };
      }
    }
    if (ownedSigSlots.length > 0) {
      const slot = pickRngFrom(ownedSigSlots, rng) || ownedSigSlots[0];
      const piece = curEquip[slot];
      const sigCat = EQUIPMENT_BY_ID[piece.item_id];
      const nextSigStage = Math.min(3, Math.max(2, Number(piece.signature_stage || 1) + 1));
      const cardId = `${tierBand}_awaken_sig:${piece.item_id}:s${nextSigStage}`;
      if (!usedCardIds.has(cardId)) {
        return {
          card_id: cardId,
          tier_band: tierBand,
          category: 'weapon',
          icon_key: 'tourn_card_weapon',
          icon_file: TOURNAMENT_CARD_ICONS.weapon,
          title: `Thức Tỉnh Cứu Cực (${getSignatureStageDescLabel(nextSigStage)}): ${sigCat?.item_name || piece.item_name || 'Chuyên Vũ'}`,
          subtitle: `Chuyên Vũ Cứu Cực • Mở Khóa ${getSignatureStageDescLabel(nextSigStage)} • +1 Tinh Luyện`,
          description: `Thức tỉnh Chuyên Vũ lên ${getSignatureStageDescLabel(nextSigStage)}, khuếch đại HAX Chuyên Vũ & khai mở Tuyệt Kỹ / Thần Kỹ Sáng Thế.`,
          effect: {
            kind: 'awaken_signature',
            slot,
            item_id: piece.item_id,
            next_stage: nextSigStage,
            refine_delta: 1,
          },
        };
      }
    }
  }

  const sigRollChance = tierBand === 'tier2' ? 0.18 : 0.30;
  if (rng() < sigRollChance) {
    // Ver 3.0 Vampire pets own Huyết Vực Cứu Cực (Domain/Sense/Realm) instead of equipment signatures
    const ownDomSigs = DOMAIN_SIGNATURES_BY_OWNER.get(pet.pet_type) || [];
    if (ownDomSigs.length > 0) {
      const missingOwnDomSigs = ownDomSigs.filter((d) => {
        const idKey = d._domSlot === 'domain' ? 'domain_id' : (d._domSlot === 'sense' ? 'sense_id' : 'realm_id');
        return curDom[d._domSlot]?.[idKey] !== d._domId;
      });
      const chosenDomSig = pickRngFrom(missingOwnDomSigs.length > 0 ? missingOwnDomSigs : ownDomSigs, rng);
      if (chosenDomSig) {
        const initRefine = tierBand === 'tier3' ? 2 : 1;
        const cardId = `${tierBand}_sig_dom:${chosenDomSig._domId}`;
        if (!usedCardIds.has(cardId)) {
          return {
            card_id: cardId,
            tier_band: tierBand,
            category: 'weapon',
            icon_key: 'tourn_card_weapon',
            icon_file: TOURNAMENT_CARD_ICONS.weapon,
            title: `${chosenDomSig._domLabel} (Ảo): ${chosenDomSig.name}`,
            subtitle: `Đúng Chủ Nhân Huyết Tộc • ${chosenDomSig._domSlot.toUpperCase()} • Dạng 1 (R${initRefine})`,
            description: chosenDomSig.buff_desc || chosenDomSig.desc || `Trang bị ${chosenDomSig._domLabel} ${chosenDomSig.name} đồng bộ 100% HAX Huyết Tộc.`,
            effect: {
              kind: 'equip_signature_domain',
              slot: chosenDomSig._domSlot,
              entity_id: chosenDomSig._domId,
              enchant_grade: 'S',
              signature_stage: 1,
              signature_refine: initRefine,
            },
          };
        }
      }
    }

    const allowFuyumiSig = Boolean(pet.is_hon_nguyen && pet.pet_type === 'cuu_vi_hong_ho');
    const ownSigs = (SIGNATURES_BY_OWNER.get(pet.pet_type) || []).filter((s) => allowFuyumiSig || s.owner_pet_id !== 'cuu_vi_hong_ho');
    const missingOwnSigs = ownSigs.filter((s) => curEquip[s.item_type || s.slot]?.item_id !== s.item_id);
    const chosenSig = (missingOwnSigs.length > 0 && rng() < 0.62)
      ? pickRngFrom(missingOwnSigs, rng)
      : (pickRngFrom(PUBLIC_SIGNATURE_RELICS.filter((s) => curEquip[s.item_type || s.slot]?.item_id !== s.item_id), rng) || pickRngFrom(PUBLIC_SIGNATURE_RELICS, rng));
    if (chosenSig) {
      const slot = chosenSig.item_type || chosenSig.slot || 'weapon';
      const initRefine = tierBand === 'tier3' ? 2 : 1;
      const isOwnOwner = Boolean(chosenSig.owner_pet_id && chosenSig.owner_pet_id === pet.pet_type);
      const cardId = `${tierBand}_sig:${chosenSig.item_id}`;
      if (!usedCardIds.has(cardId)) {
        return {
          card_id: cardId,
          tier_band: tierBand,
          category: 'weapon',
          icon_key: 'tourn_card_weapon',
          icon_file: TOURNAMENT_CARD_ICONS.weapon,
          title: `Chuyên Vũ Cứu Cực (Ảo): ${chosenSig.item_name}`,
          subtitle: `${isOwnOwner ? 'Đúng Chủ Nhân' : 'Cứu Cực Vạn Giới'} • ${slot.toUpperCase()} • Dạng 1 (R${initRefine})`,
          description: `${chosenSig.hax_skill || 'HAX Chuyên Vũ'}: ${chosenSig.hax_description || 'Pháp bảo Cứu Cực ảo tăng vọt chỉ số & HAX.'}`,
          effect: {
            kind: 'equip_signature',
            slot,
            item_id: chosenSig.item_id,
            enchant_grade: 'S',
            signature_stage: 1,
            signature_refine: initRefine,
          },
        };
      }
    }
  }

  if (tierBand === 'tier2') {
    const rollKind = rng();
    if (!curDom.realm && nextStage >= 14 && rollKind < 0.42) {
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

    const nonProtectedSlots = ['weapon', 'gem', 'soul'].filter((sl) => !EQUIPMENT_BY_ID[curEquip[sl]?.item_id]?.is_signature && !curEquip[sl]?.is_evolved);
    const slots = nonProtectedSlots.length > 0 ? nonProtectedSlots : ['weapon', 'gem', 'soul'];
    const slot = slots[Math.floor(Math.max(0, Math.min(0.9999999, Number(rng()) || 0)) * slots.length)];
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

  // Tier 3 (Stages 21-30): Supreme Unique Domain+Sense+Realm Triad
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

function buildHonNguyenAscensionCard(participantState, rng, opts = {}) {
  const pet = participantState?.pet || {};
  const petType = pet.pet_type;
  const petEl = pet.element || 'Kim';
  const { allowHongHoJackpot = false, forceHongHo = false, isF25Guarantee = false, excludeIds = new Set() } = opts;

  const rollHongHo = Boolean(
    PET_BY_TYPE.cuu_vi_hong_ho
    && (forceHongHo || (allowHongHoJackpot && (petType === 'cuu_vi_hong_ho' || rng() < TOURNAMENT_F25_HONG_HO_RATE))),
  );

  if (rollHongHo) {
    const baseCardId = `${isF25Guarantee ? 'f25' : 't3'}_asc_hon_nguyen:cuu_vi_hong_ho`;
    const cardId = excludeIds.has(baseCardId) ? `${baseCardId}:r${excludeIds.size}` : baseCardId;
    return {
      card_id: cardId,
      tier_band: 'tier3',
      category: 'ascension',
      icon_key: 'tourn_card_ascension',
      icon_file: TOURNAMENT_CARD_ICONS.ascension,
      title: 'Hồn Nguyên Chí Tôn: Hồng - Nguyên Sơ Thánh Nữ',
      subtitle: 'Mốc Ải 25 • Thức Tỉnh Toàn Lực Cửu Vĩ Hồng Hồ (Ảo)',
      description: 'Giác ngộ cảnh giới Chí Tôn Vô Thượng Hồng - Nguyên Sơ Thánh Nữ (Lv.100 • 10 Sao • Ấn S), mở khóa Định Luật 2 & Cửu Vĩ Hộ Thể!',
      effect: {
        kind: 'ascend_hon_nguyen_pet',
        target_pet_type: 'cuu_vi_hong_ho',
        allow_fuyumi_hon_nguyen: true,
      },
    };
  }

  let targetPetType = pickAscensionTargetPetType(NON_FUYUMI_HN_PET_TYPES, petType, petEl, rng);
  let baseCardId = `${isF25Guarantee ? 'f25' : 't3'}_asc_hon_nguyen:${targetPetType || petType || 'pet'}`;
  if (excludeIds.has(baseCardId)) {
    const altTypes = NON_FUYUMI_HN_PET_TYPES.filter((pt) => !excludeIds.has(`${isF25Guarantee ? 'f25' : 't3'}_asc_hon_nguyen:${pt}`));
    if (altTypes.length > 0) {
      targetPetType = pickRngFrom(altTypes, rng) || altTypes[0];
      baseCardId = `${isF25Guarantee ? 'f25' : 't3'}_asc_hon_nguyen:${targetPetType}`;
    } else {
      baseCardId = `${baseCardId}:r${excludeIds.size}`;
    }
  }
  const targetMeta = targetPetType ? PET_BY_TYPE[targetPetType] : null;
  const hn = targetPetType ? ALL_V20_HON_NGUYEN_BY_PET[targetPetType] : null;
  return {
    card_id: baseCardId,
    tier_band: 'tier3',
    category: 'ascension',
    icon_key: 'tourn_card_ascension',
    icon_file: TOURNAMENT_CARD_ICONS.ascension,
    title: `${isF25Guarantee ? 'Mốc 25 Hồn Nguyên' : 'Đột Phá Hồn Nguyên'}: ${hn?.hon_nguyen_name || targetMeta?.pet_name || `${pet.pet_name || 'Linh Thú'} • Hồn Nguyên`}`,
    subtitle: `${isF25Guarantee ? 'Bảo Chứng 100% Ải 25 • ' : ''}Hồn Nguyên Đỉnh Phong (Lv.100 • 10 Sao • Ấn S)`,
    description: `Thức tỉnh cảnh giới Hồn Nguyên Đỉnh Phong${hn?.hon_nguyen_name ? ` (${hn.hon_nguyen_name})` : ''}, mở khóa Định Luật Đạo Uy Hồn Nguyên & tối đa Lv.100 • 10 Sao • Ấn S!`,
    effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: targetPetType || undefined },
  };
}

function buildAscensionCandidates(tierBand, participantState, rng, nextStage = 12) {
  const pet = participantState?.pet || {};
  const petType = pet.pet_type;
  const petEl = pet.element || 'Kim';
  const curWeapon = participantState?.equipment?.weapon || null;
  const curGem = participantState?.equipment?.gem || null;
  const curSoul = participantState?.equipment?.soul || null;
  const out = [];

  // Hướng A RNG: Early Hồn Nguyên opportunity from Stage 16..24 (NEVER Fuyumi before F25)
  if (!pet.is_hon_nguyen && petType !== 'cuu_vi_hong_ho' && nextStage >= 16 && nextStage <= 24) {
    const hnChance = nextStage <= 20 ? 0.08 : 0.16;
    if (rng() < hnChance) {
      out.push(buildHonNguyenAscensionCard(participantState, rng, { allowHongHoJackpot: false, isF25Guarantee: false }));
      return out;
    }
  }

  // Suppressed starter cuu_vi_hong_ho (pre-F25) cannot roll Early HN or Fuyumi Signatures before F25:
  // allow up to 3 balanced Seal Loosening cards in Stages 16..24 (strictly tierRank 4, ZERO Law 2 / 3-hit immortal / CC immune).
  if (petType === 'cuu_vi_hong_ho' && !pet.is_hon_nguyen && pet.is_evolved && nextStage >= 16 && nextStage <= 24) {
    const curSealTier = Math.max(0, Math.floor(Number(pet.suppressed_seal_tier || 0)));
    if (curSealTier < 3) {
      const nextSealTier = curSealTier + 1;
      const loosenChance = nextStage <= 20 ? 0.45 : 0.62;
      if (rng() < loosenChance) {
        out.push({
          card_id: `${tierBand}_asc_hong_ho_seal_t${nextSealTier}`,
          tier_band: tierBand,
          category: 'ascension',
          icon_key: 'tourn_card_ascension',
          icon_file: TOURNAMENT_CARD_ICONS.ascension,
          title: `Giải Ấn Hồng Mông (Tầng ${nextSealTier}/3): Hồng Mông Đế Nữ • Phong Ấn`,
          subtitle: `Chân Thần Phong Ấn Tầng ${nextSealTier} (Giữ Khóa Định Luật 2 Tới F25)`,
          description: 'Nới lỏng một tầng phong ấn Hồng Mông: +95% ATK, +75% DEF, +80% MaxHP, +55% SPD, +14% Xuyên DEF, +10% Hút Máu và +12% Kháng ST Chuẩn (vẫn khóa Định Luật 2 tới Ải 25).',
          effect: {
            kind: 'loosen_hong_ho_seal',
            seal_tier: nextSealTier,
            atkPct: 95,
            defPct: 75,
            spdPct: 55,
            hpPct: 80,
            defPiercePct: 14,
            lifestealPct: 10,
            trueDmgResistPct: 12,
          },
        });
        return out;
      }
    }
  }

  if (tierBand === 'tier2' || tierBand === 'tier3') {
    // Allow F1 suppressed cuu_vi_hong_ho to evolve to Suppressed Chân Thần in Stages 11-24 while keeping Law 2 / Rank 6 locked until F25!
    if (!pet.is_evolved && petType === 'cuu_vi_hong_ho' && !pet.is_hon_nguyen) {
      out.push({
        card_id: `${tierBand}_asc_pet_evo:hong_ho_phong_an`,
        tier_band: tierBand,
        category: 'ascension',
        icon_key: 'tourn_card_ascension',
        icon_file: TOURNAMENT_CARD_ICONS.ascension,
        title: 'Đột Phá Chân Thần: Hồng Mông Đế Nữ • Phong Ấn',
        subtitle: 'Chân Thần Phong Ấn (Ảo • Giữ Mốc F25) • Mở Khóa Tuyệt Kỹ Phong Ấn',
        description: 'Thăng hoa Chân Thần tạm thời thành Hồng Mông Đế Nữ • Phong Ấn (~1.35× chỉ số, giữ phong ấn Định Luật 2 tới Ải 25) và mở khóa Tuyệt Kỹ « Hồng Hồ Phong Ấn Trảm »!',
        effect: { kind: 'ascend_chan_than_pet', suppressed_hong_ho_evo: true },
      });
    } else if (!pet.is_evolved && petType !== 'cuu_vi_hong_ho') {
      const targetPetType = pickAscensionTargetPetType(NON_FUYUMI_EVO_PET_TYPES, petType, petEl, rng);
      const targetMeta = targetPetType ? PET_BY_TYPE[targetPetType] : null;
      const evo = targetPetType ? ALL_PET_EVOLUTIONS[targetPetType] : null;
      const isTransmute = Boolean(targetPetType && targetPetType !== petType);
      out.push({
        card_id: `${tierBand}_asc_pet_evo:${targetPetType || petType || 'pet'}`,
        tier_band: tierBand,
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

    if (!curWeapon?.is_evolved && !EQUIPMENT_BY_ID[curWeapon?.item_id]?.is_signature) {
      const canEvoCurrent = curWeapon?.item_id && Boolean(V20_WEAPON_EVOLUTIONS[curWeapon.item_id]);
      const matchedPool = EVOLVED_WEAPON_POOL.filter((w) => w.element === petEl);
      const targetWeapon = canEvoCurrent
        ? EQUIPMENT_BY_ID[curWeapon.item_id]
        : (pickRngFrom(matchedPool.length > 0 ? matchedPool : EVOLVED_WEAPON_POOL, rng) || EVOLVED_WEAPON_POOL[0]);
      const wEvo = targetWeapon ? V20_WEAPON_EVOLUTIONS[targetWeapon.item_id] : null;
      if (targetWeapon && wEvo) {
        out.push({
          card_id: `${tierBand}_asc_weapon_evo:${targetWeapon.item_id}`,
          tier_band: tierBand,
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

    if (nextStage >= 13 && !curGem?.is_evolved && !EQUIPMENT_BY_ID[curGem?.item_id]?.is_signature && EVOLVED_GEM_POOL.length > 0) {
      const canEvoCurrentGem = curGem?.item_id && Boolean(ALL_EQUIP_EVOLUTIONS[curGem.item_id]);
      const matchedGemPool = EVOLVED_GEM_POOL.filter((g) => g.element === petEl);
      const targetGem = canEvoCurrentGem
        ? EQUIPMENT_BY_ID[curGem.item_id]
        : (pickRngFrom(matchedGemPool.length > 0 ? matchedGemPool : EVOLVED_GEM_POOL, rng) || EVOLVED_GEM_POOL[0]);
      const gEvo = targetGem ? ALL_EQUIP_EVOLUTIONS[targetGem.item_id] : null;
      if (targetGem && gEvo) {
        out.push({
          card_id: `${tierBand}_asc_gem_evo:${targetGem.item_id}`,
          tier_band: tierBand,
          category: 'ascension',
          icon_key: 'tourn_card_ascension',
          icon_file: TOURNAMENT_CARD_ICONS.ascension,
          title: `Bảo Ngọc Chân Thần: ${gEvo.evolved_name}`,
          subtitle: `Bảo Ngọc Chân Thần • Hệ ${targetGem.element} • Ấn S`,
          description: `${gEvo.hax_skill || 'Chân Thần Bảo Ngọc'}: ${gEvo.hax_description || 'Gia tăng mạnh phòng ngự, HP & HAX hộ thể.'}`,
          effect: { kind: 'ascend_chan_than_gem', gem_id: targetGem.item_id },
        });
      }
    }

    if (nextStage >= 13 && !curSoul?.is_evolved && !EQUIPMENT_BY_ID[curSoul?.item_id]?.is_signature && EVOLVED_SOUL_POOL.length > 0) {
      const canEvoCurrentSoul = curSoul?.item_id && Boolean(ALL_EQUIP_EVOLUTIONS[curSoul.item_id]);
      const matchedSoulPool = EVOLVED_SOUL_POOL.filter((s) => s.element === petEl);
      const targetSoul = canEvoCurrentSoul
        ? EQUIPMENT_BY_ID[curSoul.item_id]
        : (pickRngFrom(matchedSoulPool.length > 0 ? matchedSoulPool : EVOLVED_SOUL_POOL, rng) || EVOLVED_SOUL_POOL[0]);
      const sEvo = targetSoul ? ALL_EQUIP_EVOLUTIONS[targetSoul.item_id] : null;
      if (targetSoul && sEvo) {
        out.push({
          card_id: `${tierBand}_asc_soul_evo:${targetSoul.item_id}`,
          tier_band: tierBand,
          category: 'ascension',
          icon_key: 'tourn_card_ascension',
          icon_file: TOURNAMENT_CARD_ICONS.ascension,
          title: `Chiến Hồn Chân Thần: ${sEvo.evolved_name}`,
          subtitle: `Chiến Hồn Chân Thần • Hệ ${targetSoul.element} • Ấn S`,
          description: `${sEvo.hax_skill || 'Chân Thần Chiến Hồn'}: ${sEvo.hax_description || 'Gia tăng mạnh công thủ, tốc độ & HAX chiến hồn.'}`,
          effect: { kind: 'ascend_chan_than_soul', soul_id: targetSoul.item_id },
        });
      }
    }
  }

  if (tierBand === 'tier3') {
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
      description: 'Trang bị trọn bộ Thần Binh Chân Thần cùng Bảo Ngọc & Chiến Hồn Độc Nhất đồng hệ bậc S (giữ nguyên món Cứu Cực đang đeo), cộng +20% Toàn Chỉ Số!',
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

  // 1. Slot #1: Weapon / Cứu Cực RNG / Domain / Triad card
  for (let attempt = 0; attempt < 8 && cards.length < 1; attempt += 1) {
    pushUniqueCard(buildWeaponOrDomainCard(tierBand, participantState, rng, usedIds, s));
  }

  // 2. Slot #2: F25 100% Guaranteed Hồn Nguyên (incl. Hồng Hồ Hồn Nguyên) OR Ascension/Gear card
  const pet = participantState?.pet || {};
  const isF25GuaranteedHonNguyen = !pet.is_hon_nguyen && (s === 25 || s === 26);
  if (isF25GuaranteedHonNguyen) {
    const hnCard = buildHonNguyenAscensionCard(participantState, rng, {
      allowHongHoJackpot: true,
      forceHongHo: pet.pet_type === 'cuu_vi_hong_ho',
      isF25Guarantee: true,
      excludeIds: usedIds,
    });
    if (!pushUniqueCard(hnCard)) {
      pushUniqueCard({ ...hnCard, card_id: `${hnCard.card_id}:g${usedIds.size}` });
    }
  } else if (tierBand === 'tier2' || tierBand === 'tier3') {
    const ascPool = buildAscensionCandidates(tierBand, participantState, rng, s).filter((c) => !usedIds.has(c.card_id));
    if (ascPool.length > 0) {
      pushUniqueCard(pickRngFrom(ascPool, rng));
    }
  } else {
    for (let attempt = 0; attempt < 6 && cards.length < 2; attempt += 1) {
      pushUniqueCard(buildWeaponOrDomainCard('tier1', participantState, rng, usedIds, s));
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
    const isSuppressedHongHo = Boolean(choice.suppress_fuyumi_supreme);
    next.pet = {
      pet_type: petMeta.pet_type,
      pet_name: petMeta.pet_name,
      base_pet_name: petMeta.pet_name,
      element: petMeta.element,
      rarity: isSuppressedHongHo ? 'Tối Thượng Độc Nhất' : (choice.rarity || petMeta.rarity),
      rarity_key: isSuppressedHongHo ? 'mythic' : (choice.rarity_key || petMeta.rarity_key),
      is_unique: isSuppressedHongHo ? true : Boolean(choice.is_unique ?? petMeta.is_unique),
      suppress_fuyumi_supreme: isSuppressedHongHo,
      level: Number(choice.level || 60),
      star: Number(choice.star || 6),
      enchant_grade: normalizeEnchantGrade(choice.enchant_grade || 'B'),
      is_evolved: false,
      is_hon_nguyen: false,
      hax_skill: choice.hax_skill || petMeta.hax_skill,
      hax_description: choice.hax_description || petMeta.hax_description,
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
      if (cat && !cat.is_signature && !isFuyumiExclusiveEntity(cat)) {
        const slot = eff.slot || cat.item_type || 'weapon';
        const curPiece = next.equipment[slot];
        const prevGrade = curPiece?.enchant_grade || 'B';
        const gradeOrder = { D: 1, C: 2, B: 3, A: 4, S: 5 };
        const bestGrade = (gradeOrder[eff.enchant_grade] || 2) >= (gradeOrder[prevGrade] || 2)
          ? eff.enchant_grade
          : prevGrade;
        // Never allow a normal item card to overwrite an already-equipped Cứu Cực or Chân Thần Weapon/Gem!
        if (curPiece?.item_id && EQUIPMENT_BY_ID[curPiece.item_id]?.is_signature) {
          curPiece.enchant_grade = normalizeEnchantGrade(bestGrade);
          break;
        }
        if ((slot === 'weapon' || slot === 'gem' || slot === 'soul') && curPiece?.is_evolved && !eff.is_evolved && !ALL_EQUIP_EVOLUTIONS[cat.item_id]) {
          curPiece.enchant_grade = normalizeEnchantGrade(bestGrade);
          break;
        }
        const evoMap = slot === 'weapon' ? V20_WEAPON_EVOLUTIONS : ((slot === 'gem' || slot === 'soul') ? ALL_EQUIP_EVOLUTIONS : null);
        const keepEvo = Boolean(evoMap && (eff.is_evolved || curPiece?.is_evolved) && evoMap[cat.item_id]);
        const itemEvo = keepEvo ? evoMap[cat.item_id] : null;
        next.equipment[slot] = {
          item_id: cat.item_id,
          item_name: itemEvo ? itemEvo.evolved_name : cat.item_name,
          slot,
          rarity_key: cat.rarity_key,
          element: cat.element,
          is_unique: Boolean(cat.is_unique),
          is_evolved: Boolean(itemEvo),
          enchant_grade: normalizeEnchantGrade(bestGrade),
        };
      }
      break;
    }
    case 'equip_signature': {
      const cat = EQUIPMENT_BY_ID[eff.item_id];
      const allowFuyumiSig = Boolean(next.pet?.is_hon_nguyen && next.pet?.pet_type === 'cuu_vi_hong_ho');
      if (cat?.is_signature && (cat.owner_pet_id !== 'cuu_vi_hong_ho' || allowFuyumiSig)) {
        const slot = eff.slot || cat.item_type || 'weapon';
        next.equipment[slot] = {
          item_id: cat.item_id,
          item_name: cat.item_name,
          slot,
          rarity_key: 'cuu_cuc',
          element: cat.element,
          is_unique: true,
          is_signature: true,
          is_evolved: false,
          signature_stage: Math.max(1, Math.min(3, Number(eff.signature_stage || 1))),
          signature_refine: Math.max(1, Math.min(5, Number(eff.signature_refine || 1))),
          enchant_grade: normalizeEnchantGrade(eff.enchant_grade || 'S'),
        };
      }
      break;
    }
    case 'awaken_signature': {
      const slot = eff.slot || 'weapon';
      const curPiece = next.equipment[slot];
      const sigCat = curPiece?.item_id ? EQUIPMENT_BY_ID[curPiece.item_id] : null;
      if (sigCat?.is_signature) {
        const nextStage = Math.max(1, Math.min(3, Number(eff.next_stage || (Number(curPiece.signature_stage || 1) + 1))));
        const nextRef = Math.max(1, Math.min(5, Number(curPiece.signature_refine || 1) + Number(eff.refine_delta || 1)));
        next.equipment[slot] = {
          ...curPiece,
          is_signature: true,
          is_evolved: false,
          signature_stage: nextStage,
          signature_refine: nextRef,
          enchant_grade: 'S',
        };
      }
      break;
    }
    case 'equip_signature_domain': {
      const slot = eff.slot || 'domain';
      const map = slot === 'domain' ? DOMAIN_BY_ID : (slot === 'sense' ? DIVINE_SENSE_BY_ID : DIVINE_REALM_BY_ID);
      const idKey = slot === 'domain' ? 'domain_id' : (slot === 'sense' ? 'sense_id' : 'realm_id');
      const cat = map[eff.entity_id];
      if (cat?.is_signature && !isFuyumiExclusiveEntity(cat)) {
        next.domain_loadout[slot] = {
          [idKey]: cat[idKey],
          name: cat.name,
          element: cat.element,
          rarity_key: 'cuu_cuc',
          is_signature: true,
          is_signature_domain: true,
          owner_pet_id: cat.owner_pet_id,
          enchant_grade: normalizeEnchantGrade(eff.enchant_grade || 'S'),
          signature_stage: Math.max(1, Math.min(3, Number(eff.signature_stage || 1))),
          signature_refine: Math.max(1, Math.min(5, Number(eff.signature_refine || 1))),
        };
      }
      break;
    }
    case 'awaken_signature_domain': {
      const slot = eff.slot || 'domain';
      const map = slot === 'domain' ? DOMAIN_BY_ID : (slot === 'sense' ? DIVINE_SENSE_BY_ID : DIVINE_REALM_BY_ID);
      const idKey = slot === 'domain' ? 'domain_id' : (slot === 'sense' ? 'sense_id' : 'realm_id');
      const curPiece = next.domain_loadout[slot];
      const cat = curPiece?.[idKey] ? map[curPiece[idKey]] : null;
      if (cat?.is_signature) {
        const nextStage = Math.max(1, Math.min(3, Number(eff.next_stage || (Number(curPiece.signature_stage || 1) + 1))));
        const nextRef = Math.max(1, Math.min(5, Number(curPiece.signature_refine || 1) + Number(eff.refine_delta || 1)));
        next.domain_loadout[slot] = {
          ...curPiece,
          is_signature: true,
          is_signature_domain: true,
          signature_stage: nextStage,
          signature_refine: nextRef,
          enchant_grade: 'S',
        };
      }
      break;
    }
    case 'equip_domain': {
      if (DOMAIN_BY_ID[next.domain_loadout.domain?.domain_id]?.is_signature) break;
      const dom = DOMAIN_BY_ID[eff.domain_id];
      if (dom && !dom.is_signature && !isFuyumiExclusiveEntity(dom)) {
        next.domain_loadout.domain = { domain_id: dom.domain_id, name: dom.name, element: dom.element };
      }
      break;
    }
    case 'equip_sense': {
      if (DIVINE_SENSE_BY_ID[next.domain_loadout.sense?.sense_id]?.is_signature) break;
      const sense = DIVINE_SENSE_BY_ID[eff.sense_id];
      if (sense && !sense.is_signature && !isFuyumiExclusiveEntity(sense)) {
        next.domain_loadout.sense = { sense_id: sense.sense_id, name: sense.name, element: sense.element };
      }
      break;
    }
    case 'equip_realm': {
      if (DIVINE_REALM_BY_ID[next.domain_loadout.realm?.realm_id]?.is_signature) break;
      const realm = DIVINE_REALM_BY_ID[eff.realm_id];
      if (realm && !realm.is_signature && !isFuyumiExclusiveEntity(realm)) {
        next.domain_loadout.realm = { realm_id: realm.realm_id, name: realm.name, element: realm.element };
      }
      break;
    }
    case 'equip_domain_triad': {
      if (!DOMAIN_BY_ID[next.domain_loadout.domain?.domain_id]?.is_signature && eff.domain_id && DOMAIN_BY_ID[eff.domain_id] && !DOMAIN_BY_ID[eff.domain_id].is_signature && !isFuyumiExclusiveEntity(DOMAIN_BY_ID[eff.domain_id])) {
        const dom = DOMAIN_BY_ID[eff.domain_id];
        next.domain_loadout.domain = { domain_id: dom.domain_id, name: dom.name, element: dom.element };
      }
      if (!DIVINE_SENSE_BY_ID[next.domain_loadout.sense?.sense_id]?.is_signature && eff.sense_id && DIVINE_SENSE_BY_ID[eff.sense_id] && !DIVINE_SENSE_BY_ID[eff.sense_id].is_signature && !isFuyumiExclusiveEntity(DIVINE_SENSE_BY_ID[eff.sense_id])) {
        const sense = DIVINE_SENSE_BY_ID[eff.sense_id];
        next.domain_loadout.sense = { sense_id: sense.sense_id, name: sense.name, element: sense.element };
      }
      if (!DIVINE_REALM_BY_ID[next.domain_loadout.realm?.realm_id]?.is_signature && eff.realm_id && DIVINE_REALM_BY_ID[eff.realm_id] && !DIVINE_REALM_BY_ID[eff.realm_id].is_signature && !isFuyumiExclusiveEntity(DIVINE_REALM_BY_ID[eff.realm_id])) {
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
        if (
          (eff.suppressed_hong_ho_evo === true || next.pet.pet_type === 'cuu_vi_hong_ho')
          && next.pet.pet_type === 'cuu_vi_hong_ho'
          && !next.pet.is_hon_nguyen
        ) {
          next.pet.is_evolved = true;
          next.pet.is_hon_nguyen = false;
          next.pet.suppress_fuyumi_supreme = true;
          next.pet.is_unique = true;
          next.pet.level = Math.max(Number(next.pet.level || 60), 80);
          next.pet.star = Math.max(Number(next.pet.star || 6), 8);
          next.pet.pet_name = 'Hồng Mông Đế Nữ • Phong Ấn';
          next.pet.rarity = 'Tối Thượng Chân Thần (Phong Ấn)';
          next.pet.rarity_key = 'evolved_supreme';
          next.pet.hax_skill = 'Hồng Hồ Phong Ấn (Chân Thần Ảo)';
          next.pet.hax_description = 'Chân Thần Phong Ấn tạm thời (+22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt); chạm mốc Ải 25 sẽ mở khóa 100% Hồn Nguyên Chí Tôn!';
          break;
        }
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
    case 'loosen_hong_ho_seal': {
      if (next.pet && next.pet.pet_type === 'cuu_vi_hong_ho' && !next.pet.is_hon_nguyen) {
        const curTier = Math.max(0, Math.floor(Number(next.pet.suppressed_seal_tier || 0)));
        const targetTier = Math.min(3, Math.max(curTier + 1, Number(eff.seal_tier || curTier + 1)));
        if (targetTier > curTier) {
          next.pet.suppressed_seal_tier = targetTier;
          next.pet.suppress_fuyumi_supreme = true;
          next.pet.is_hon_nguyen = false;
          for (const k of ['atkPct', 'defPct', 'spdPct', 'hpPct', 'critPct', 'lifestealPct', 'startShieldPct', 'defPiercePct', 'trueDmgResistPct', 'haxBonusPct']) {
            if (Number(eff[k] || 0) !== 0) {
              next.blessings[k] = Number(next.blessings[k] || 0) + Number(eff[k]);
            }
          }
        }
      }
      break;
    }
    case 'ascend_chan_than_weapon': {
      if (EQUIPMENT_BY_ID[next.equipment.weapon?.item_id]?.is_signature) break;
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
    case 'ascend_chan_than_gem': {
      if (EQUIPMENT_BY_ID[next.equipment.gem?.item_id]?.is_signature) break;
      const gId = eff.gem_id || next.equipment.gem?.item_id;
      const catG = gId ? EQUIPMENT_BY_ID[gId] : null;
      const gEvo = gId ? ALL_EQUIP_EVOLUTIONS[gId] : null;
      if (catG && gEvo && !isFuyumiExclusiveEntity(catG)) {
        next.equipment.gem = {
          item_id: catG.item_id,
          item_name: gEvo.evolved_name,
          slot: 'gem',
          rarity_key: catG.rarity_key,
          element: catG.element,
          is_unique: Boolean(catG.is_unique),
          is_evolved: true,
          enchant_grade: 'S',
        };
      }
      break;
    }
    case 'ascend_chan_than_soul': {
      if (EQUIPMENT_BY_ID[next.equipment.soul?.item_id]?.is_signature) break;
      const sId = eff.soul_id || next.equipment.soul?.item_id;
      const catS = sId ? EQUIPMENT_BY_ID[sId] : null;
      const sEvo = sId ? ALL_SOUL_EVOLUTIONS[sId] : null;
      if (catS && sEvo && !isFuyumiExclusiveEntity(catS)) {
        next.equipment.soul = {
          item_id: catS.item_id,
          item_name: sEvo.evolved_name,
          slot: 'soul',
          rarity_key: catS.rarity_key,
          element: catS.element,
          is_unique: Boolean(catS.is_unique),
          is_evolved: true,
          enchant_grade: 'S',
        };
      }
      break;
    }
    case 'ascend_hon_nguyen_pet': {
      if (next.pet) {
        if (eff.allow_fuyumi_hon_nguyen === true && eff.target_pet_type === 'cuu_vi_hong_ho' && PET_BY_TYPE.cuu_vi_hong_ho) {
          const hhMeta = PET_BY_TYPE.cuu_vi_hong_ho;
          const hhHn = ALL_V20_HON_NGUYEN_BY_PET.cuu_vi_hong_ho;
          next.pet.pet_type = 'cuu_vi_hong_ho';
          next.pet.base_pet_name = hhMeta.pet_name;
          next.pet.pet_name = hhHn?.hon_nguyen_name || 'Hồng - Nguyên Sơ Thánh Nữ';
          next.pet.element = hhMeta.element || 'Hỗn Độn';
          next.pet.hax_skill = hhMeta.hax_skill;
          next.pet.hax_description = hhMeta.hax_description;
          next.pet.is_evolved = true;
          next.pet.is_hon_nguyen = true;
          next.pet.suppress_fuyumi_supreme = false;
          next.pet.is_unique = true;
          next.pet.level = 100;
          next.pet.star = 10;
          next.pet.enchant_grade = 'S';
          next.pet.rarity = 'Tối Thượng Thần Thoại';
          next.pet.rarity_key = 'supreme';
          delete next.pet.suppressed_seal_tier;
          delete next.pet.virtual_hn_stat_mult;
          break;
        }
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
        next.pet.suppress_fuyumi_supreme = false;
        next.pet.is_unique = true;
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
      if (!EQUIPMENT_BY_ID[next.equipment.weapon?.item_id]?.is_signature) {
        const wCat = eff.weapon_id ? EQUIPMENT_BY_ID[eff.weapon_id] : null;
        const wEvo = eff.weapon_id ? (ALL_WEAPON_EVOLUTIONS[eff.weapon_id] || V20_WEAPON_EVOLUTIONS[eff.weapon_id]) : null;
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
      }
      for (const [slot, rawId] of [['gem', eff.gem_id], ['soul', eff.soul_id]]) {
        if (EQUIPMENT_BY_ID[next.equipment[slot]?.item_id]?.is_signature) continue;
        const prevSlot = next.equipment[slot] || null;
        const cat = rawId ? EQUIPMENT_BY_ID[rawId] : null;
        if (cat && !isFuyumiExclusiveEntity(cat)) {
          const evoMap = slot === 'gem' ? ALL_GEM_EVOLUTIONS : ALL_SOUL_EVOLUTIONS;
          const slotEvo = evoMap[cat.item_id] || ALL_EQUIP_EVOLUTIONS[cat.item_id] || null;
          const alreadyEvolvedSame = Boolean(prevSlot?.is_evolved && prevSlot?.item_id === cat.item_id);
          const evolved = Boolean(slotEvo) || alreadyEvolvedSame;
          next.equipment[slot] = {
            item_id: cat.item_id,
            item_name: slotEvo ? slotEvo.evolved_name : (alreadyEvolvedSame ? (prevSlot.item_name || cat.item_name) : cat.item_name),
            slot,
            rarity_key: cat.rarity_key,
            element: cat.element,
            is_unique: Boolean(cat.is_unique),
            is_evolved: evolved,
            enchant_grade: 'S',
          };
        } else if (prevSlot && !cat) {
          const evoMap = slot === 'gem' ? ALL_GEM_EVOLUTIONS : ALL_SOUL_EVOLUTIONS;
          const prevEvo = prevSlot.item_id ? (evoMap[prevSlot.item_id] || ALL_EQUIP_EVOLUTIONS[prevSlot.item_id] || null) : null;
          if (prevEvo) {
            next.equipment[slot] = {
              ...prevSlot,
              item_name: prevEvo.evolved_name,
              is_evolved: true,
              enchant_grade: 'S',
            };
          }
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
