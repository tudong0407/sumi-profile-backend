import crypto from 'node:crypto';
import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForBet(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}

async function runQuerySafely(queryOrPromise) {
  try {
    return await queryOrPromise;
  } catch {
    return { data: null, error: null };
  }
}
import {
  BET_EPOCH_MS,
  BET_RESULT_COOLDOWN_SECONDS,
  BET_MIN_WAGER,
  BET_MAX_WAGER,
  BET_CASHOUT_FEE_RATE,
  BET_DAILY_WIN_CHIP_CAP,
  BET_PAYOUT_MULTIPLIER,
  BET_STREAK_STEP_PCT,
  BET_STREAK_CAP_PCT,
  BET_BOT_FIGHTERS,
  BET_SHOP_ITEMS,
  BET_SHOP_BY_ID,
} from '../data/v19BetCatalog.js';
import { V19_CDN_BASE } from '../data/v19DungeonCatalog.js';
import {
  PUBLIC_BASE_URL,
  publicAssetUrl,
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  DIVINE_SENSE_CATALOG,
  DIVINE_REALM_CATALOG,
  ALL_V20_HON_NGUYEN_BY_PET,
  resolveItemMaxStack,
} from '../data/catalog.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { trackQuestActivity } from './questService.js';
import {
  simulateBattle,
  simulateBattleFast,
  createRng,
  buildPreBattleSnapshotResult,
  renderBattleCardQueued,
} from './battleEngine/battleService.js';
import { getElementalAdvantage } from './battleEngine/elementalMatrix.js';
import { em, uiEm, petEmoji } from '../config/emojiHelper.js';
import { invalidateInventoryCache, computeScaledPetBaseStats } from './inventoryService.js';
import { getRuntimeConfig, getRuntimeConfigRevision } from './runtimeConfigService.js';
import { withGlobalUserLock, parsePositiveSafeInt } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';

export const BET_LOCK_SECONDS = BET_RESULT_COOLDOWN_SECONDS;
const _betBattleCache = new Map();
const _betMatchupCache = new Map();
const _betBalancedCache = new Map();
const _betCardBufferCache = new Map();
const _inFlightMatchups = new Map();
const _inFlightBattles = new Map();
const _inFlightCards = new Map();
let _betCardCacheRev = 0;

function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet(map, key, val, maxSize) {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, val);
}

export function getBetLockSeconds() {
  return Number(getRuntimeConfig('bet')?.cooldownSeconds ?? BET_RESULT_COOLDOWN_SECONDS);
}

function withBetUserLock(userId, fn) {
  return withGlobalUserLock(String(userId || '').trim() || 'global', fn);
}

function getBetRngSecret() {
  return process.env.BET_RNG_SECRET
    || process.env.BACKEND_API_KEY
    || process.env.SUPABASE_KEY
    || 'sumi_local_bet_rng_secret_v2';
}

export function deriveBetBattleSeed(epoch) {
  const digest = crypto
    .createHmac('sha256', getBetRngSecret())
    .update(`sumi_bet_v2:${Number(epoch)}`)
    .digest();
  return digest.readUInt32BE(0) || 1;
}

let _memStore = null;

export function __resetBetTestStore(seed = null) {
  if (!seed) {
    _memStore = null;
    return;
  }
  _memStore = {
    users: new Map(Object.entries(seed.users || {})),
    wagers: [...(seed.wagers || [])],
    purchases: new Map(),
    inventory: new Map(Object.entries(seed.inventory || {})),
    nowMs: seed.nowMs || null,
  };
}

function nowMs() {
  return _memStore?.nowMs || Date.now();
}

function seededRand(seed) {
  let h = (Math.imul(Number(seed) ^ 0x9e3779b9, 0x85ebca6b) >>> 0);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  let a = (h || 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getBetEpochInfo(ts = nowMs()) {
  const cfg = getRuntimeConfig('bet');
  const bettingSec = Number(cfg.bettingSeconds ?? 180);
  const lockSeconds = getBetLockSeconds();
  const epochMs = Math.max(1000, (bettingSec + lockSeconds) * 1000);
  const epoch = Math.floor(ts / epochMs);
  const startMs = epoch * epochMs;
  const endMs = startMs + epochMs;
  const remainingSec = Math.max(0, Math.ceil((endMs - ts) / 1000));
  const bettingRemainingSec = Math.max(0, remainingSec - lockSeconds);
  const cooldownRemainingSec = remainingSec <= lockSeconds ? remainingSec : 0;
  return { epoch, startMs, endMs, remainingSec, bettingRemainingSec, cooldownRemainingSec };
}

function pickByRng(arr, rng, excludeSet = null) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  const filtered = excludeSet && excludeSet.size > 0 ? arr.filter((x) => !excludeSet.has(x)) : arr;
  const pool = filtered.length > 0 ? filtered : arr;
  return pool[Math.floor(rng() * pool.length)];
}

export function isGenesisPet(x) {
  if (!x || typeof x !== 'object') return false;
  return Boolean(
    x.is_hon_nguyen
    || x.isHonNguyen
    || x.is_hon_nguyen_only
    || x.rarity_key === 'hon_nguyen'
    || x.display_rarity_key === 'hon_nguyen'
    || x.pet?.is_hon_nguyen
    || x.pet?.rarity_key === 'hon_nguyen',
  );
}

export function buildFullBotLoadout(seed, opts = {}, sideTag = 'A') {
  const rng = seededRand(seed);
  const isGenesisTier = Boolean(opts.isGenesisTier);
  const isUniqueTier = !isGenesisTier && Boolean(opts.isUniqueTier);
  const exclude = opts.exclude || {};

  const petsPublic = isGenesisTier
    ? PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && Boolean(ALL_V20_HON_NGUYEN_BY_PET[p.pet_type]))
    : PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && !p.is_hon_nguyen_only && !isGenesisPet(p));
  const petTierPool = isGenesisTier
    ? petsPublic
    : petsPublic.filter((p) => (isUniqueTier
      ? (p.rarity_key === 'mythic' && Boolean(p.is_unique) && !isGenesisPet(p))
      : (p.rarity_key === 'mythic' && !p.is_unique)));
  const petPool = petTierPool.length ? petTierPool : petsPublic;

  const level = Number.isFinite(opts.level) ? opts.level : (isGenesisTier ? 100 : (82 + Math.floor(rng() * 7)));
  const star = Number.isFinite(opts.star) ? opts.star : (isGenesisTier ? 10 : (7 + Math.floor(rng() * 2)));
  const grade = opts.grade || (rng() < 0.5 ? 'A' : 'S');

  let pet = null;
  if (opts.forcedPetType) {
    pet = petsPublic.find((p) => p.pet_type === opts.forcedPetType) || null;
  }
  if (!pet) {
    const exPets = exclude.petType ? new Set([exclude.petType]) : null;
    const filteredPets = exPets ? petPool.filter((p) => !exPets.has(p.pet_type)) : petPool;
    pet = pickByRng(filteredPets.length ? filteredPets : petPool, rng);
  }

  const sigStageForGenesis = grade === 'S' ? 3 : 2;
  const sigRefineForGenesis = grade === 'S' ? 5 : 3;

  const pickEquip = (slot, exId) => {
    const allSlot = EQUIPMENT_CATALOG.filter((e) => e.item_type === slot && !e.is_exclusive_fuyumi);
    if (isGenesisTier) {
      const ownSigPool = allSlot.filter(
        (e) => Boolean(e.is_signature) && String(e.owner_pet_id || e.signature_pet_type || '') === pet.pet_type,
      );
      const mythicUniquePool = allSlot.filter(
        (e) => !e.is_signature && !e.is_hon_nguyen_only && !isGenesisPet(e) && e.rarity_key === 'mythic' && Boolean(e.is_unique),
      );
      const mythicFallback = allSlot.filter(
        (e) => !e.is_signature && !e.is_hon_nguyen_only && !isGenesisPet(e) && e.rarity_key === 'mythic',
      );
      const pool = ownSigPool.length ? ownSigPool : (mythicUniquePool.length ? mythicUniquePool : mythicFallback);
      const filtered = exId ? pool.filter((e) => e.item_id !== exId) : pool;
      const picked = pickByRng(filtered.length ? filtered : pool, rng);
      if (!picked) return null;
      return picked.is_signature
        ? { ...picked, enchant_grade: grade, signature_stage: sigStageForGenesis, signature_refine: sigRefineForGenesis }
        : { ...picked, enchant_grade: grade };
    }
    const nonSigBase = allSlot.filter((e) => !e.is_signature && !e.is_hon_nguyen_only && !isGenesisPet(e));
    const tierPool = nonSigBase.filter((e) => (isUniqueTier
      ? (e.rarity_key === 'mythic' && Boolean(e.is_unique))
      : (e.rarity_key === 'mythic' && !e.is_unique)));
    const mythicFallback = nonSigBase.filter((e) => e.rarity_key === 'mythic');
    const pool = tierPool.length ? tierPool : (mythicFallback.length ? mythicFallback : nonSigBase);
    const filtered = exId ? pool.filter((e) => e.item_id !== exId) : pool;
    const picked = pickByRng(filtered.length ? filtered : pool, rng);
    return picked ? { ...picked, enchant_grade: grade } : null;
  };

  const pickDom = (list, idKey, exId) => {
    const allItems = list.filter((d) => !d.is_exclusive_fuyumi);
    if (isGenesisTier) {
      const ownSigPool = allItems.filter(
        (d) => Boolean(d.is_signature) && String(d.owner_pet_id || d.signature_pet_type || '') === pet.pet_type,
      );
      const mythicUniquePool = allItems.filter(
        (d) => !d.is_signature && !d.is_hon_nguyen_only && !isGenesisPet(d) && d.rarity_key === 'mythic' && Boolean(d.is_unique),
      );
      const mythicFallback = allItems.filter(
        (d) => !d.is_signature && !d.is_hon_nguyen_only && !isGenesisPet(d) && d.rarity_key === 'mythic',
      );
      const pool = ownSigPool.length ? ownSigPool : (mythicUniquePool.length ? mythicUniquePool : mythicFallback);
      const filtered = exId ? pool.filter((d) => d[idKey] !== exId) : pool;
      const picked = pickByRng(filtered.length ? filtered : pool, rng);
      if (!picked) return null;
      return picked.is_signature
        ? { ...picked, is_signature_domain: true, enchant_grade: grade, signature_stage: sigStageForGenesis, signature_refine: sigRefineForGenesis }
        : picked;
    }
    const nonSigBase = allItems.filter((d) => !d.is_signature && !d.is_hon_nguyen_only && !isGenesisPet(d));
    const tierPool = nonSigBase.filter((d) => (isUniqueTier
      ? (d.rarity_key === 'mythic' && Boolean(d.is_unique))
      : (d.rarity_key === 'mythic' && !d.is_unique)));
    const mythicFallback = nonSigBase.filter((d) => d.rarity_key === 'mythic');
    const pool = tierPool.length ? tierPool : (mythicFallback.length ? mythicFallback : nonSigBase);
    const filtered = exId ? pool.filter((d) => d[idKey] !== exId) : pool;
    return pickByRng(filtered.length ? filtered : pool, rng);
  };

  const hnDef = isGenesisTier ? ALL_V20_HON_NGUYEN_BY_PET[pet.pet_type] : null;
  const weapon = pickEquip('weapon', exclude.weaponId);
  const gem = pickEquip('gem', exclude.gemId);
  const soul = pickEquip('soul', exclude.soulId);
  const domain = pickDom(DOMAIN_CATALOG, 'domain_id', exclude.domainId);
  const sense = pickDom(DIVINE_SENSE_CATALOG, 'sense_id', exclude.senseId);
  const realm = pickDom(DIVINE_REALM_CATALOG, 'realm_id', exclude.realmId);

  const scaled = computeScaledPetBaseStats(pet, level, star, isGenesisTier, isGenesisTier);
  const realmLabel = isGenesisTier
    ? 'Hồn Nguyên Vô Thượng'
    : (level >= 90 ? 'Đại Thừa Vô Cực' : (level >= 80 ? 'Hóa Thần Hậu Kỳ' : (level >= 70 ? 'Hóa Thần Sơ Kỳ' : 'Nguyên Anh Chân Quân')));
  const icon = petEmoji(pet.pet_type, em('su_pet_paw'), isGenesisTier, isGenesisTier);
  const displayPetName = (isGenesisTier && hnDef?.hon_nguyen_name) ? hnDef.hon_nguyen_name : pet.pet_name;
  const name = displayPetName.replace(/[«»]/g, '').trim();

  const profile = {
    user_id: `bet_bot_${sideTag}_${seed}`,
    username: `Cửa ${sideTag} • ${name}`,
    level,
    avatar_frame: 'default',
    avatar_url: publicAssetUrl(`assets/${pet.image_file || 'pets/bach_ho.webp'}`),
    pet: {
      name: displayPetName,
      pet_type: pet.pet_type,
      rarity: isGenesisTier ? 'Hồn Nguyên Thái Cổ' : pet.rarity,
      rarity_key: isGenesisTier ? 'hon_nguyen' : (pet.rarity_key || 'mythic'),
      is_evolved: isGenesisTier,
      evolved_at: isGenesisTier ? 'bet_sim' : null,
      evo_stats_applied: isGenesisTier,
      is_hon_nguyen: isGenesisTier,
      hon_nguyen_at: isGenesisTier ? 'bet_sim' : null,
      hn_stats_applied: isGenesisTier,
      element: pet.element,
      hax_skill: pet.hax_skill,
      hax_desc: pet.hax_description,
      level,
      star,
      enchant_grade: grade,
      atk: scaled.atk,
      def: scaled.def,
      spd: scaled.spd,
      base_atk: scaled.atk,
      base_def: scaled.def,
      base_spd: scaled.spd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      bonus_hp: 0,
      equipment: { weapon, gem, soul },
    },
    domain_loadout: { domain, sense, realm },
  };

  const gradeMult = grade === 'S' ? 1.55 : (grade === 'A' ? 1.35 : 1.15);
  const eqSum = (k) => [weapon, gem, soul].reduce((s, e) => s + Number(e?.[k] || 0), 0);
  const estAtk = Math.round(scaled.atk + eqSum('bonus_atk') * gradeMult);
  const estDef = Math.round(scaled.def + eqSum('bonus_def') * gradeMult);
  const estSpd = Math.round(scaled.spd + eqSum('bonus_spd') * gradeMult);
  const estHp = Math.round(level * 1000 + estDef * 5 + eqSum('bonus_hp') * gradeMult);
  const domainEnergy = Number(domain?.base_energy || 0) + Number(sense?.bonus_energy || 0);
  const setMatchCount = [weapon, gem, soul, domain].filter((x) => x?.element === pet.element).length;

  return {
    id: profile.user_id,
    name,
    petType: pet.pet_type,
    isUniqueTier,
    isHonNguyen: isGenesisTier,
    realm: realmLabel,
    element: pet.element,
    level,
    star,
    grade,
    basePower: Number(scaled.power_score || 0) + eqSum('bonus_atk') + eqSum('bonus_def') + eqSum('bonus_spd'),
    estStats: { hp: estHp, atk: estAtk, def: estDef, spd: estSpd },
    domainEnergy,
    domainElement: domain?.element || '',
    setMatchCount,
    icon,
    weaponId: weapon?.item_id || '',
    gemId: gem?.item_id || '',
    soulId: soul?.item_id || '',
    domainId: domain?.domain_id || '',
    senseId: sense?.sense_id || '',
    realmId: realm?.realm_id || '',
    weaponName: weapon?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    gemName: gem?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    soulName: soul?.item_name?.replace(/[«»]/g, '').trim() || 'Không có',
    domainName: domain?.name || 'Không có',
    senseName: sense?.name || 'Không có',
    realmName: realm?.name || 'Không có',
    profile,
  };
}

const DOMAIN_COUNTER_MAP = {
  'Kiếm Vực': 'Huyễn Vực',
  'Huyễn Vực': 'Trận Vực',
  'Trận Vực': 'Minh Vực',
  'Minh Vực': 'Thánh Vực',
  'Thánh Vực': 'Kiếm Vực',
};

function scoreBetTension(botA, botB) {
  const cA = botA.estStats || {};
  const cB = botB.estStats || {};
  const relDiff = (a, b) => Math.abs(Number(a || 1) - Number(b || 1)) / Math.max(1, Number(a || 1), Number(b || 1));

  const hpDiff = relDiff(cA.hp, cB.hp);
  const atkDiff = relDiff(cA.atk, cB.atk);
  const defDiff = relDiff(cA.def, cB.def);
  const spdDiff = relDiff(cA.spd, cB.spd);
  const pwrDiff = relDiff(botA.basePower, botB.basePower);
  const domDiff = Math.abs((botA.domainEnergy || 0) - (botB.domainEnergy || 0));
  const setDiff = Math.abs((botA.setMatchCount || 0) - (botB.setMatchCount || 0));

  const advAB = getElementalAdvantage(botA.element, botB.element);
  const advBA = getElementalAdvantage(botB.element, botA.element);
  const effAB = Number(advAB?.multiplier || 1) * (advAB?.isTrueDamage ? 1.15 : 1);
  const effBA = Number(advBA?.multiplier || 1) * (advBA?.isTrueDamage ? 1.15 : 1);
  const elBias = Math.abs(effAB - effBA);

  const aCountersDom = DOMAIN_COUNTER_MAP[botA.domainElement] === botB.domainElement;
  const bCountersDom = DOMAIN_COUNTER_MAP[botB.domainElement] === botA.domainElement;
  const domCounterDir = aCountersDom ? 1 : (bCountersDom ? -1 : 0);
  const domCounterPenalty = domCounterDir !== 0 ? 1.2 : 0;

  const elDir = effAB - effBA;
  const oneSidedPenalty = ((elDir * domCounterDir > 0) || (elDir * ((botA.domainEnergy || 0) - (botB.domainEnergy || 0)) > 0)) ? 1.8 : 0;

  return hpDiff * 4.5 + atkDiff * 3.5 + defDiff * 2.0 + spdDiff * 2.5 + pwrDiff * 4.0 + domDiff * 0.35 + setDiff * 0.45 + elBias * 2.5 + domCounterPenalty + oneSidedPenalty;
}

export function computeBetMatchup(epoch) {
  const ep = Number(epoch);
  const cachedMatch = lruGet(_betMatchupCache, ep);
  if (cachedMatch) return cachedMatch;

  const cfg = getRuntimeConfig('bet');
  const rng = seededRand(ep * 1000003 + 7919);
  const isMismatch = false;

  const isGenesisTier = rng() < Number(cfg.botGenesisChance ?? 0.02);
  const isUniqueTier = !isGenesisTier && (rng() < Number(cfg.botUniqueChance ?? 0.40));
  const sharedLevel = isGenesisTier ? 100 : (82 + Math.floor(rng() * 7));
  const sharedStar = isGenesisTier ? 10 : (7 + Math.floor(rng() * 2));
  const sharedGrade = rng() < 0.5 ? 'A' : 'S';
  const allowMirrorPet = rng() < Number(cfg.mirrorPetChance ?? 0.025); // Hiếm (~2.5%) mới trùng Pet

  const botA = buildFullBotLoadout(ep * 2654435761 + 17, {
    isGenesisTier,
    isUniqueTier,
    level: sharedLevel,
    star: sharedStar,
    grade: sharedGrade,
  }, 'A');

  const excludeForB = {
    petType: allowMirrorPet ? null : botA.petType,
    weaponId: botA.weaponId,
    gemId: botA.gemId,
    soulId: botA.soulId,
    domainId: botA.domainId,
    senseId: botA.senseId,
    realmId: botA.realmId,
  };

  let bestB = null;
  let bestScore = Infinity;
  for (let i = 0; i < 12; i += 1) {
    const candB = buildFullBotLoadout(ep * 2654435761 + 97 + i * 104729, {
      isGenesisTier,
      isUniqueTier,
      level: sharedLevel,
      star: sharedStar,
      grade: sharedGrade,
      forcedPetType: allowMirrorPet ? botA.petType : null,
      exclude: excludeForB,
    }, 'B');
    const score = scoreBetTension(botA, candB);
    if (score < bestScore) {
      bestScore = score;
      bestB = candB;
    }
  }

  const botB = bestB;
  const diff = (botA.basePower - botB.basePower) / 6000;
  const minOdds = Number(cfg.offlineFallbackMinOdds ?? 46);
  const maxOdds = Math.max(minOdds, Number(cfg.offlineFallbackMaxOdds ?? 54));
  const winProbA = Math.max(minOdds, Math.min(maxOdds, Math.round(50 + diff)));
  const winnerSide = rng() * 100 < winProbA ? 'A' : 'B';
  const rounds = 5 + Math.floor(rng() * 6);

  const out = {
    epoch: ep,
    isMismatch,
    modeLabel: '100% Cân Sức',
    botA,
    botB,
    winProbA,
    winProbB: 100 - winProbA,
    winnerSide,
    winnerBot: winnerSide === 'A' ? botA : botB,
    rounds,
  };

  lruSet(_betMatchupCache, ep, out, 64);
  return out;
}

function buildMatchCandidates(epoch, attemptOffset = 0) {
  const cfg = getRuntimeConfig('bet');
  const ep = Number(epoch);
  const rng = seededRand(ep * 1000003 + 7919 + attemptOffset * 49999);
  const isGenesisTier = rng() < Number(cfg.botGenesisChance ?? 0.02);
  const isUniqueTier = !isGenesisTier && (rng() < Number(cfg.botUniqueChance ?? 0.40));
  const sharedLevel = isGenesisTier ? 100 : (82 + Math.floor(rng() * 7));
  const sharedStar = isGenesisTier ? 10 : (7 + Math.floor(rng() * 2));
  const sharedGrade = rng() < 0.5 ? 'A' : 'S';
  const allowMirrorPet = rng() < Number(cfg.mirrorPetChance ?? 0.025);

  const botA = buildFullBotLoadout(ep * 2654435761 + 17 + attemptOffset * 65537, {
    isGenesisTier,
    isUniqueTier,
    level: sharedLevel,
    star: sharedStar,
    grade: sharedGrade,
  }, 'A');

  const excludeForB = {
    petType: allowMirrorPet ? null : botA.petType,
    weaponId: botA.weaponId,
    gemId: botA.gemId,
    soulId: botA.soulId,
    domainId: botA.domainId,
    senseId: botA.senseId,
    realmId: botA.realmId,
  };

  const cands = [];
  for (let i = 0; i < 20; i += 1) {
    const candB = buildFullBotLoadout(ep * 2654435761 + 97 + attemptOffset * 131071 + i * 104729, {
      isGenesisTier,
      isUniqueTier,
      level: sharedLevel,
      star: sharedStar,
      grade: sharedGrade,
      forcedPetType: allowMirrorPet ? botA.petType : null,
      exclude: excludeForB,
    }, 'B');
    cands.push({ botB: candB, score: scoreBetTension(botA, candB) });
  }
  cands.sort((x, y) => x.score - y.score);
  return { botA, cands, rng };
}

function cloneCombatantForFastSim(combatant) {
  return structuredClone(combatant);
}

export async function getBalancedBetMatchup(epoch) {
  const ep = Number(epoch);
  const cachedBalanced = lruGet(_betBalancedCache, ep);
  if (cachedBalanced) return cachedBalanced;
  if (_inFlightMatchups.has(ep)) return _inFlightMatchups.get(ep);

  const task = (async () => {
    if (!_memStore && supabase) {
      try {
        const { data: dbRound } = await supabase
          .from('bet_rounds')
          .select('round_id, bot_a_json, bot_b_json')
          .eq('round_id', ep)
          .maybeSingle();
        if (dbRound?.bot_a_json?.profile && dbRound?.bot_b_json?.profile) {
          const out = {
            epoch: ep,
            isMismatch: false,
            modeLabel: '100% Cân Sức',
            botA: dbRound.bot_a_json,
            botB: dbRound.bot_b_json,
            rounds: 6,
          };
          lruSet(_betBalancedCache, ep, out, 64);
          return out;
        }
      } catch (_) {}
    }

    let bestBotA = null;
    let bestBotB = null;
    let bestMetric = Infinity;
    let foundTight = false;

    // Thử tối đa 3 cặp botA khác nhau nếu botA đầu quá lệch (vd: dính outlier 93% WR)
    for (let attempt = 0; attempt < 3 && !foundTight; attempt += 1) {
      const { botA, cands } = buildMatchCandidates(ep, attempt);
      const compiledA = await compileCombatant(botA.profile, 'attacker', {
        ignoreDiscontent: true,
        skipExplorerCheck: true,
      });
      if (!bestBotA) {
        bestBotA = botA;
        bestBotB = cands[0].botB;
      }

      for (let idx = 0; idx < cands.length; idx += 1) {
        const candB = cands[idx].botB;
        const compiledB = await compileCombatant(candB.profile, 'defender', {
          ignoreDiscontent: true,
          skipExplorerCheck: true,
        });
        let aWins = 0;
        let timeouts = 0;
        const stage1 = 5;
        for (let s = 1; s <= stage1; s += 1) {
          const seed = (ep * 131071 + attempt * 50021 + idx * 997 + s * 31337) >>> 0;
          const sim = simulateBattleFast(
            cloneCombatantForFastSim(compiledA),
            cloneCombatantForFastSim(compiledB),
            {
              maxTurns: 60,
              mode: 'bet_arena',
              rng: createRng(seed, true),
            },
          );
          if (sim?.attackerWon) aWins += 1;
          if ((sim?.turnCount || 0) >= 60) timeouts += 1;
        }
        if (aWins === 0 || aWins === stage1) {
          const fallbackMetric = Math.abs((aWins / stage1) - 0.5) * 10 + (timeouts / stage1) * 0.5 + idx * 0.001;
          if (fallbackMetric < bestMetric) {
            bestMetric = fallbackMetric;
            bestBotA = botA;
            bestBotB = candB;
          }
          continue;
        }

        const totalSeeds = 16;
        for (let s = stage1 + 1; s <= totalSeeds; s += 1) {
          const seed = (ep * 131071 + attempt * 50021 + idx * 997 + s * 31337) >>> 0;
          const sim = simulateBattleFast(
            cloneCombatantForFastSim(compiledA),
            cloneCombatantForFastSim(compiledB),
            {
              maxTurns: 60,
              mode: 'bet_arena',
              rng: createRng(seed, true),
            },
          );
          if (sim?.attackerWon) aWins += 1;
          if ((sim?.turnCount || 0) >= 60) timeouts += 1;
        }

        const wrA = aWins / totalSeeds;
        const timeoutRate = timeouts / totalSeeds;
        const metric = Math.abs(wrA - 0.5) * 10 + timeoutRate * 0.5;
        if (metric < bestMetric) {
          bestMetric = metric;
          bestBotA = botA;
          bestBotB = candB;
        }
        if (aWins >= 7 && aWins <= 9 && timeoutRate <= 0.25) {
          foundTight = true;
          break;
        }
      }
    }

    const botA = bestBotA;
    const out = {
      epoch: ep,
      isMismatch: false,
      modeLabel: '100% Cân Sức',
      botA,
      botB: bestBotB,
      rounds: 6,
    };

    lruSet(_betBalancedCache, ep, out, 64);

    if (!_memStore && supabase) {
      const stripRuntime = (b) => {
        const { estStats, ...rest } = b;
        return rest;
      };
      supabase.from('bet_rounds').upsert({
        round_id: ep,
        difficulty: '100_can_suc',
        bot_a_json: stripRuntime(botA),
        bot_b_json: stripRuntime(bestBotB),
      }, { onConflict: 'round_id', ignoreDuplicates: true }).then(() => {}, () => {});
    }

    return out;
  })();

  _inFlightMatchups.set(ep, task);
  try {
    return await task;
  } finally {
    if (_inFlightMatchups.get(ep) === task) _inFlightMatchups.delete(ep);
  }
}

export async function buildBetPreviewResult(epoch) {
  const ep = Number(epoch);
  const match = await getBalancedBetMatchup(ep);
  const battleResult = await buildPreBattleSnapshotResult(match.botA.profile, match.botB.profile, {
    battleId: `bet_${ep}`,
    mode: 'bet_arena',
  });
  return { epoch: ep, match, battleResult };
}

export async function resolveBetBattle(epoch) {
  const ep = Number(epoch);
  const cachedBattle = lruGet(_betBattleCache, ep);
  if (cachedBattle) return cachedBattle;
  if (_inFlightBattles.has(ep)) return _inFlightBattles.get(ep);

  const task = (async () => {
    const match = await getBalancedBetMatchup(ep);

    if (!_memStore && supabase) {
      try {
        const { data: dbRound } = await supabase
          .from('bet_rounds')
          .select('round_id, winner_side, battle_summary_json')
          .eq('round_id', ep)
          .maybeSingle();
        if (dbRound?.winner_side && dbRound?.battle_summary_json?.combatants) {
          const winnerSide = dbRound.winner_side;
          const resolved = {
            epoch: ep,
            match,
            battleResult: dbRound.battle_summary_json,
            winnerSide,
            winnerBot: winnerSide === 'A' ? match.botA : match.botB,
            rounds: dbRound.battle_summary_json?.turnCount || 6,
            webLogUrl: `${PUBLIC_BASE_URL}/battle/logs/bet_${ep}`,
          };
          lruSet(_betBattleCache, ep, resolved, 30);
          return resolved;
        }
      } catch (_) {}
    }

    const battleResult = await simulateBattle(match.botA.profile, match.botB.profile, {
      seed: deriveBetBattleSeed(ep),
      useStrongRng: true,
      mode: 'bet_arena',
      forcedBattleId: `bet_${ep}`,
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      preRender: false,
    });
    const winnerId = battleResult?.winner?.id || '';
    const winnerSide = winnerId === match.botA.profile.user_id ? 'A' : 'B';
    const resolved = {
      epoch: ep,
      match,
      battleResult,
      winnerSide,
      winnerBot: winnerSide === 'A' ? match.botA : match.botB,
      rounds: battleResult?.turnCount || match.rounds,
      webLogUrl: `${PUBLIC_BASE_URL}/battle/logs/bet_${ep}`,
    };

    if (!_memStore && supabase) {
      supabase.from('bet_rounds').upsert({
        round_id: ep,
        difficulty: '100_can_suc',
        bot_a_json: match.botA,
        bot_b_json: match.botB,
        winner_side: winnerSide,
        battle_summary_json: battleResult,
        settled_at: new Date().toISOString(),
      }, { onConflict: 'round_id' }).then(() => {}, () => {});
    }

    lruSet(_betBattleCache, ep, resolved, 30);
    return resolved;
  })();

  _inFlightBattles.set(ep, task);
  try {
    return await task;
  } finally {
    if (_inFlightBattles.get(ep) === task) _inFlightBattles.delete(ep);
  }
}

function buildBetCardCacheKey(epoch, isPreview = true, format = 'webp') {
  const ep = Number(epoch);
  const fmt = format === 'png' ? 'png' : 'webp';
  const cfgRev = Number(getRuntimeConfigRevision('canvas_render') || 0);
  return `${ep}:${isPreview ? 'preview' : 'final'}:${fmt}:r${cfgRev}`;
}

export function isBetCardCached(epoch, isPreview = true, format = 'webp') {
  return _betCardBufferCache.has(buildBetCardCacheKey(epoch, isPreview, format));
}

export async function getBetCardBuffer(epoch, isPreview, format = 'webp', opts = {}) {
  const ep = Number(epoch);
  const fmt = format === 'png' ? 'png' : 'webp';
  const cacheKey = buildBetCardCacheKey(ep, isPreview, fmt);
  const cachedBuf = lruGet(_betCardBufferCache, cacheKey);
  if (cachedBuf) return cachedBuf;
  if (_inFlightCards.has(cacheKey)) return _inFlightCards.get(cacheKey);

  const startRev = _betCardCacheRev;
  const prewarmGen = opts?.prewarmGen;
  const isAborted = () => {
    if (_betCardCacheRev !== startRev) return true;
    if (prewarmGen !== undefined && (!_prewarmerActive || prewarmGen !== _prewarmGen)) return true;
    return false;
  };

  const task = (async () => {
    const source = isPreview ? await buildBetPreviewResult(ep) : await resolveBetBattle(ep);
    const frameOpt = isPreview
      ? {
        isFinal: false,
        currentTurn: 0,
        attackerHp: source.battleResult.initialHp.attacker,
        defenderHp: source.battleResult.initialHp.defender,
        statusText: 'CHUẨN BỊ ĐẤU',
        turnHeadline: 'ĐANG MỞ CƯỢC',
        turnLabel: 'Soi trang bị & chọn cửa A hoặc B',
      }
      : null;
    const buf = await renderBattleCardQueued(`bet:${cacheKey}:rev${startRev}`, source.battleResult, {
      format: fmt,
      renderTarget: 'bet_card',
      frame: frameOpt,
    });
    if (buf && !isAborted()) {
      lruSet(_betCardBufferCache, cacheKey, buf, 16);
    }
    return buf;
  })();

  _inFlightCards.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (_inFlightCards.get(cacheKey) === task) _inFlightCards.delete(cacheKey);
  }
}

export function clearBetCardCache() {
  _betCardBufferCache.clear();
  _inFlightCards.clear();
  _betCardCacheRev += 1;
  _lastPrewarmedEpoch = -1;
}

function getTodayKey() {
  return new Date(nowMs() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function getIsoWeekKey() {
  const d = new Date(nowMs() + 7 * 3600 * 1000);
  const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function getUserRow(userId) {
  const uid = String(userId);
  const wk = getIsoWeekKey();
  const today = getTodayKey();
  if (_memStore) {
    const row = _memStore.users.get(uid) || {
      user_id: uid,
      linh_thach: 0,
      bet_chips: 0,
      bet_win_streak: 0,
      bet_weekly_profit: 0,
      bet_weekly_key: wk,
      bet_daily_won_chips: 0,
      bet_daily_won_date: today,
    };
    if (row.bet_weekly_key !== wk) {
      row.bet_weekly_profit = 0;
      row.bet_weekly_key = wk;
    }
    if (row.bet_daily_won_date !== today) {
      row.bet_daily_won_chips = 0;
      row.bet_daily_won_date = today;
    }
    return row;
  }
  const { data, error } = await supabase
    .from('users')
    .select('user_id, linh_thach, bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key, bet_daily_won_chips, bet_daily_won_date')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    return { user_id: uid, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0, bet_weekly_key: wk, bet_daily_won_chips: 0, bet_daily_won_date: today };
  }
  const resetPatch = {};
  if (data.bet_weekly_key !== wk) {
    data.bet_weekly_profit = 0;
    data.bet_weekly_key = wk;
    resetPatch.bet_weekly_profit = 0;
    resetPatch.bet_weekly_key = wk;
  }
  if (data.bet_daily_won_date !== today) {
    data.bet_daily_won_chips = 0;
    data.bet_daily_won_date = today;
    resetPatch.bet_daily_won_chips = 0;
    resetPatch.bet_daily_won_date = today;
  }
  if (Object.keys(resetPatch).length > 0) {
    await supabase.from('users').update(resetPatch).eq('user_id', uid);
  }
  return data;
}

async function updateUserRow(userId, patch) {
  const uid = String(userId);
  if (_memStore) {
    const cur = await getUserRow(uid);
    const next = { ...cur, ...patch };
    _memStore.users.set(uid, next);
    return next;
  }
  const { error } = await supabase.from('users').update(patch).eq('user_id', uid);
  if (error) throw error;
  return { user_id: uid, ...patch };
}

async function fetchUserAndWagers(uid, currentEpoch, settleCurrent = false) {
  const wk = getIsoWeekKey();
  const today = getTodayKey();
  const maxSettleRound = settleCurrent ? currentEpoch : currentEpoch - 1;
  if (_memStore) {
    const user = await getUserRow(uid);
    const pending = _memStore.wagers.filter((w) => w.user_id === uid && w.status === 'open' && Number(w.round_id) <= maxSettleRound);
    const currentWager = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === currentEpoch) || null;
    return { user, pending, currentWager };
  }
  const [{ data: uData, error: uErr }, { data: wRows }] = await Promise.all([
    supabase
      .from('users')
      .select('user_id, linh_thach, bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key, bet_daily_won_chips, bet_daily_won_date')
      .eq('user_id', uid)
      .maybeSingle(),
    supabase
      .from('bet_wagers')
      .select('id, round_id, side, amount, status')
      .eq('user_id', uid)
      .or(`status.eq.open,round_id.eq.${currentEpoch}`)
      .order('round_id', { ascending: true }),
  ]);
  if (uErr) throw uErr;
  const user = uData
    ? { ...uData }
    : { user_id: uid, linh_thach: 0, bet_chips: 0, bet_win_streak: 0, bet_weekly_profit: 0, bet_weekly_key: wk, bet_daily_won_chips: 0, bet_daily_won_date: today };
  const resetPatch = {};
  if (user.bet_weekly_key !== wk) {
    user.bet_weekly_profit = 0;
    user.bet_weekly_key = wk;
    resetPatch.bet_weekly_profit = 0;
    resetPatch.bet_weekly_key = wk;
  }
  if (user.bet_daily_won_date !== today) {
    user.bet_daily_won_chips = 0;
    user.bet_daily_won_date = today;
    resetPatch.bet_daily_won_chips = 0;
    resetPatch.bet_daily_won_date = today;
  }
  if (uData && Object.keys(resetPatch).length > 0) {
    void runQuerySafely(supabase.from('users').update(resetPatch).eq('user_id', uid));
  }
  const allRows = wRows || [];
  const pending = allRows.filter((w) => w.status === 'open' && Number(w.round_id) <= maxSettleRound);
  const currentWager = allRows.find((w) => Number(w.round_id) === currentEpoch) || null;
  return { user, pending, currentWager };
}

async function settlePreloadedWagers(uid, user, pending) {
  if (!pending || pending.length === 0) return { user, settledLogs: [] };
  const wk = getIsoWeekKey();
  const today = getTodayKey();
  const prevPatch = {
    bet_chips: Number(user.bet_chips || 0),
    bet_win_streak: Number(user.bet_win_streak || 0),
    bet_weekly_profit: Number(user.bet_weekly_profit || 0),
    bet_weekly_key: user.bet_weekly_key ?? wk,
    bet_daily_won_chips: Number(user.bet_daily_won_chips || 0),
    bet_daily_won_date: user.bet_daily_won_date ?? today,
  };
  let chips = prevPatch.bet_chips;
  let streak = prevPatch.bet_win_streak;
  let weeklyProfit = prevPatch.bet_weekly_profit;
  let dailyWonChips = user.bet_daily_won_date === today ? prevPatch.bet_daily_won_chips : 0;
  const settledLogs = [];
  const cfg = getRuntimeConfig('bet');
  const payoutMult = Number(cfg.payoutMultiplier ?? BET_PAYOUT_MULTIPLIER);
  const streakStepPct = Math.min(BET_STREAK_STEP_PCT, Math.max(0, Number(cfg.streakStepPct ?? BET_STREAK_STEP_PCT)));
  const streakCapPct = Math.min(BET_STREAK_CAP_PCT, Math.max(0, Number(cfg.streakCapPct ?? BET_STREAK_CAP_PCT)));
  const dailyWinChipCap = Number(cfg.dailyWinChipCap ?? BET_DAILY_WIN_CHIP_CAP);

  if (_memStore) {
    for (const w of pending) {
      const match = computeBetMatchup(w.round_id);
      const won = w.side === match.winnerSide;
      let payout = 0;
      if (won) {
        streak += 1;
        const streakBonusRate = streak >= 3 ? Math.min(streakCapPct, (streak - 2) * streakStepPct) : 0;
        const rawPayout = Math.floor(w.amount * payoutMult * (1 + streakBonusRate));
        const rawProfit = Math.max(0, rawPayout - w.amount);
        const capLeft = Math.max(0, dailyWinChipCap - dailyWonChips);
        const allowedProfit = Math.min(rawProfit, capLeft);
        payout = w.amount + allowedProfit;
        dailyWonChips += allowedProfit;
        chips += payout;
        weeklyProfit += allowedProfit;
      } else {
        streak = 0;
        weeklyProfit -= w.amount;
      }
      w.status = won ? 'won' : 'lost';
      w.payout = payout;
      settledLogs.push({ epoch: w.round_id, side: w.side, winnerSide: match.winnerSide, amount: w.amount, won, payout });
    }
    const nextUser = await updateUserRow(uid, {
      bet_chips: chips,
      bet_win_streak: streak,
      bet_weekly_profit: weeklyProfit,
      bet_weekly_key: wk,
      bet_daily_won_chips: dailyWonChips,
      bet_daily_won_date: today,
    });
    return { user: nextUser, settledLogs };
  }

  const resolvedByRound = new Map();
  for (const w of pending) {
    const roundKey = Number(w.round_id);
    if (!resolvedByRound.has(roundKey)) {
      resolvedByRound.set(roundKey, await resolveBetBattle(roundKey));
    }
  }

  // ATOMIC CLAIM-FIRST: claim bet_wagers (status: 'open' -> 'won'/'lost') BEFORE mutating users.bet_chips!
  // Prevents dual-node settlement races from overwriting or subtracting winning payouts.
  const markedWagers = [];
  let claimedChipsDelta = 0;
  let claimedDailyDelta = 0;
  let claimedWeeklyDelta = 0;
  let runningStreak = streak;
  let runningDailyWon = dailyWonChips;

  for (const w of pending) {
    const resolved = resolvedByRound.get(Number(w.round_id));
    const won = w.side === resolved.winnerSide;
    let payout = 0;
    let allowedProfit = 0;
    let nextStreak = 0;
    let nextDailyWon = runningDailyWon;
    if (won) {
      nextStreak = runningStreak + 1;
      const streakBonusRate = nextStreak >= 3 ? Math.min(streakCapPct, (nextStreak - 2) * streakStepPct) : 0;
      const rawPayout = Math.floor(w.amount * payoutMult * (1 + streakBonusRate));
      const rawProfit = Math.max(0, rawPayout - w.amount);
      const capLeft = Math.max(0, dailyWinChipCap - runningDailyWon);
      allowedProfit = Math.min(rawProfit, capLeft);
      payout = w.amount + allowedProfit;
      nextDailyWon = runningDailyWon + allowedProfit;
    }

    const { data: claimed, error: updErr } = await supabase
      .from('bet_wagers')
      .update({ status: won ? 'won' : 'lost', payout })
      .eq('id', w.id)
      .eq('status', 'open')
      .select('id');
    if (updErr) {
      for (const m of markedWagers) {
        await runQuerySafely(
          supabase.from('bet_wagers').update({ status: 'open', payout: 0 }).eq('id', m.id),
        );
      }
      throw updErr;
    }
    if (!Array.isArray(claimed) || claimed.length === 0) {
      // Already claimed by a peer node; do NOT credit or subtract from users.bet_chips
      continue;
    }

    markedWagers.push(w);
    runningStreak = nextStreak;
    runningDailyWon = nextDailyWon;
    if (won) {
      claimedChipsDelta += payout;
      claimedDailyDelta += allowedProfit;
      claimedWeeklyDelta += allowedProfit;
    } else {
      claimedWeeklyDelta -= w.amount;
    }
    settledLogs.push({
      epoch: w.round_id,
      side: w.side,
      winnerSide: resolved.winnerSide,
      amount: w.amount,
      won,
      payout,
    });
  }

  if (markedWagers.length === 0) {
    const { data: freshUser } = await runQuerySafely(
      supabase
        .from('users')
        .select('user_id, linh_thach, bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key, bet_daily_won_chips, bet_daily_won_date')
        .eq('user_id', uid)
        .maybeSingle(),
    );
    return { user: freshUser ? { ...user, ...freshUser } : user, settledLogs: [] };
  }

  let appliedPatch = null;
  let lastUserErr = null;
  const MAX_CAS_ATTEMPTS = 4;
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const { data: freshRow, error: readErr } = await supabase
      .from('users')
      .select('bet_chips, bet_win_streak, bet_weekly_profit, bet_weekly_key, bet_daily_won_chips, bet_daily_won_date')
      .eq('user_id', uid)
      .maybeSingle();
    if (readErr) {
      lastUserErr = readErr;
      break;
    }
    const rawCurChips = freshRow ? freshRow.bet_chips : prevPatch.bet_chips;
    const curChips = Number(rawCurChips || 0);
    const curDailyWon = freshRow?.bet_daily_won_date === today ? Number(freshRow.bet_daily_won_chips || 0) : 0;
    const curWeeklyProfit = freshRow?.bet_weekly_key === wk ? Number(freshRow.bet_weekly_profit || 0) : 0;
    const nextPatch = {
      bet_chips: Math.max(0, curChips + claimedChipsDelta),
      bet_win_streak: runningStreak,
      bet_weekly_profit: curWeeklyProfit + claimedWeeklyDelta,
      bet_weekly_key: wk,
      bet_daily_won_chips: Math.min(dailyWinChipCap, Math.max(0, curDailyWon + claimedDailyDelta)),
      bet_daily_won_date: today,
    };

    let updQuery = supabase.from('users').update(nextPatch).eq('user_id', uid);
    let usedCas = false;
    if (rawCurChips === null || rawCurChips === undefined) {
      if (updQuery && typeof updQuery.is === 'function') {
        updQuery = updQuery.is('bet_chips', null);
        usedCas = true;
      }
    } else if (updQuery && typeof updQuery.eq === 'function') {
      updQuery = updQuery.eq('bet_chips', curChips);
      usedCas = true;
    }
    let usedSelect = false;
    if (updQuery && typeof updQuery.select === 'function') {
      updQuery = updQuery.select('bet_chips');
      usedSelect = true;
    }
    const { data: updatedRows, error: uUpdErr } = await updQuery;
    if (uUpdErr) {
      lastUserErr = uUpdErr;
      break;
    }
    if (usedCas && usedSelect && Array.isArray(updatedRows) && updatedRows.length === 0) {
      lastUserErr = new Error('CONCURRENT_BET_CHIPS_MODIFICATION');
      continue;
    }
    appliedPatch = nextPatch;
    lastUserErr = null;
    break;
  }

  if (!appliedPatch) {
    for (const m of markedWagers) {
      await runQuerySafely(
        supabase.from('bet_wagers').update({ status: 'open', payout: 0 }).eq('id', m.id),
      );
    }
    throw lastUserErr || new Error('BET_SETTLEMENT_USER_UPDATE_FAILED');
  }

  return { user: { ...user, ...appliedPatch }, settledLogs };
}

async function settlePastWagers(userId) {
  const { epoch: currentEpoch } = getBetEpochInfo();
  const uid = String(userId);
  const { user, pending } = await fetchUserAndWagers(uid, currentEpoch);
  const { settledLogs } = await settlePreloadedWagers(uid, user, pending);
  return settledLogs;
}

function formatBotLoadoutText(side, bot) {
  const domParts = [bot.domainName, bot.senseName, bot.realmName].filter((x) => x && x !== 'Không có');
  return (
    `• **Cửa ${side}:** ${bot.icon} **${bot.name}** *(${bot.realm} • ${bot.element} • Lv.${bot.level} ${bot.star}★)*\n` +
    `  ↳ **Pháp Bảo [${bot.grade}]:** ${bot.weaponName} • ${bot.gemName} • ${bot.soulName}\n` +
    `  ↳ **Lãnh Địa:** ${domParts.join(' • ') || 'Không có'} • **Lực:** \`${bot.basePower.toLocaleString('vi-VN')}\``
  );
}

export async function getBetHub(userId, actionNote = '', preloaded = null) {
  const cfg = getRuntimeConfig('bet');
  const lockSeconds = getBetLockSeconds();
  const dailyWinChipCap = Number(cfg.dailyWinChipCap ?? BET_DAILY_WIN_CHIP_CAP);
  const cashoutFeeRate = Number(cfg.cashoutFeeRate ?? BET_CASHOUT_FEE_RATE);
  const uid = String(userId);
  const epochInfo = preloaded?.epochInfo || getBetEpochInfo();
  const { epoch, remainingSec } = epochInfo;
  const bettingRemainingSec = Number.isFinite(epochInfo.bettingRemainingSec)
    ? epochInfo.bettingRemainingSec
    : Math.max(0, remainingSec - lockSeconds);
  const phase = remainingSec <= lockSeconds ? 'fighting' : 'betting';
  let user;
  let currentWager;
  let settledLogs;

  if (preloaded) {
    user = preloaded.user;
    currentWager = preloaded.currentWager || null;
    settledLogs = preloaded.settledLogs || [];
  } else {
    const lockedRes = await withBetUserLock(uid, async () => {
      const fetched = await fetchUserAndWagers(uid, epoch, phase === 'fighting');
      if (fetched.pending.length > 0) {
        const settled = await settlePreloadedWagers(uid, fetched.user, fetched.pending);
        return { user: settled.user, currentWager: fetched.currentWager, settledLogs: settled.settledLogs };
      }
      return { user: fetched.user, currentWager: fetched.currentWager, settledLogs: [] };
    });
    user = lockedRes.user;
    currentWager = lockedRes.currentWager;
    settledLogs = lockedRes.settledLogs;
  }

  const match = await getBalancedBetMatchup(epoch);
  const displaySec = phase === 'fighting' ? remainingSec : bettingRemainingSec;
  const mm = String(Math.floor(displaySec / 60)).padStart(2, '0');
  const ss = String(displaySec % 60).padStart(2, '0');
  const chipEm = em('bet_chip', em('su_coin'));

  let liveOutcomeNote = '';
  let resolvedCurrent = null;
  if (phase === 'fighting' && !_memStore) {
    resolvedCurrent = await resolveBetBattle(epoch);
    liveOutcomeNote = `\n${uiEm('ui_sparkle')} **Khai Chiến Phiên #${epoch}:** **Cửa ${resolvedCurrent.winnerSide}** (${resolvedCurrent.winnerBot.name}) thắng sau \`${resolvedCurrent.rounds}\` hiệp!`;
  }

  const settledNote = settledLogs.length > 0
    ? `\n${uiEm('ui_sparkle')} **Kết quả vừa chốt:** ${settledLogs.map((l) => (l.won ? `Phiên #${l.epoch} Thắng +${l.payout.toLocaleString('vi-VN')} Chip` : `Phiên #${l.epoch} Thua -${l.amount.toLocaleString('vi-VN')} Chip`)).join(' • ')}`
    : '';

  const wagerLine = currentWager
    ? `${uiEm('ui_check')} **Cược hiện tại:** Cửa **${currentWager.side}** • \`${currentWager.amount.toLocaleString('vi-VN')}\` ${chipEm}${phase === 'fighting' ? ` *(đợi \`${remainingSec}s\` sang phiên #${epoch + 1})*` : ''}`
    : `${uiEm('ui_sparkle')} ${phase === 'fighting' ? `Phiên #${epoch} đã công bố kết quả — đợi \`${remainingSec}s\` để sang phiên #${epoch + 1}.` : `Soi kỹ trang bị bên dưới và chọn **Cửa A** hoặc **Cửa B** cho phiên #${epoch}.`}`;

  const dailyWonChips = user.bet_daily_won_date === getTodayKey() ? Number(user.bet_daily_won_chips || 0) : 0;
  const topText =
    `## ${chipEm} Đấu Trường Cá Cược Huyền Vũ — Phiên #${epoch}\n` +
    `• **Số dư:** \`${Number(user.linh_thach || 0).toLocaleString('vi-VN')}\` LT • \`${Number(user.bet_chips || 0).toLocaleString('vi-VN')}\` ${chipEm} *(Chuỗi thắng: ${Number(user.bet_win_streak || 0)})*\n` +
    `• **Nhận hôm nay:** \`${dailyWonChips.toLocaleString('vi-VN')}/${dailyWinChipCap.toLocaleString('vi-VN')}\` ${chipEm} • **Thuế rút:** \`${Math.round(cashoutFeeRate * 100)}%\`\n` +
    `• **Trạng thái:** \`${mm}:${ss}\` • ${phase === 'fighting' ? `**Đã công bố kết quả • Đợi ${remainingSec}s sang phiên mới**` : '**Đang mở cược**'} • **${match.modeLabel}**`;

  const prevEpoch = Math.max(1, epoch - 1);
  const inspectUrl = `${PUBLIC_BASE_URL}/battle/logs/bet_${epoch}`;
  const prevLogUrl = `${PUBLIC_BASE_URL}/battle/logs/bet_${prevEpoch}`;
  const webLogUrl = phase === 'fighting' ? inspectUrl : prevLogUrl;

  const bodyText =
    `${actionNote ? `${actionNote}\n\n` : ''}` +
    `**Thông Số Trang Bị & Lãnh Địa 2 Cửa:**\n` +
    `${formatBotLoadoutText('A', match.botA)}\n` +
    `${formatBotLoadoutText('B', match.botB)}\n\n` +
    `${wagerLine}${liveOutcomeNote}${settledNote}\n` +
    `• ${uiEm('ui_sparkle')} [Soi Full HAX & Trang Bị Phiên #${epoch} (Web)](${inspectUrl})\n` +
    `• ${uiEm('ui_sparkle')} [Xem Kết Quả Phiên Trước #${prevEpoch} (Web)](${prevLogUrl})`;

  const imageUrl = `${PUBLIC_BASE_URL}/api/bet/card/${epoch}.webp?p=${phase}`;
  const thumbnailUrl = `${V19_CDN_BASE}/banner_bet_arena.webp`;

  if (!_memStore) {
    void getBetCardBuffer(epoch, phase === 'betting', 'webp').catch(() => {});
  }

  return {
    success: true,
    epoch,
    remainingSec,
    phase,
    user: {
      linh_thach: Number(user.linh_thach || 0),
      bet_chips: Number(user.bet_chips || 0),
      bet_win_streak: Number(user.bet_win_streak || 0),
      bet_weekly_profit: Number(user.bet_weekly_profit || 0),
    },
    currentWager,
    match,
    title: `${chipEm} Đấu Trường Cá Cược Huyền Vũ — Phiên #${epoch}`,
    description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: thumbnailUrl,
    image_url: imageUrl,
    web_log_url: webLogUrl,
    shopItems: BET_SHOP_ITEMS,
  };
}

function betErrorPayload(title, description) {
  const { epoch } = getBetEpochInfo();
  return {
    success: false,
    title,
    description,
    top_text: `## ${title}\n${description}`,
    body_text: description,
    thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    image_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    web_log_url: `${PUBLIC_BASE_URL}/battle/logs/bet_${Math.max(1, epoch - 1)}`,
  };
}

export async function convertBetChips(userId, direction, rawAmount) {
  const amount = parsePositiveSafeInt(rawAmount, { min: 10 });
  if (amount === null) {
    return {
      ...betErrorPayload('Số lượng không hợp lệ', 'Vui lòng nhập số nguyên từ 10 trở lên (>= 10).'),
      status: 400,
      error: 'INVALID_AMOUNT',
    };
  }

  const uid = String(userId);
  return withBetUserLock(uid, async () => {
  const epochInfo = getBetEpochInfo();
  const fetched = await fetchUserAndWagers(uid, epochInfo.epoch);
  let user = fetched.user;
  let settledLogs = [];
  if (fetched.pending.length > 0) {
    const settled = await settlePreloadedWagers(uid, user, fetched.pending);
    user = settled.user;
    settledLogs = settled.settledLogs;
  }

  const lt = Number(user.linh_thach || 0);
  const chips = Number(user.bet_chips || 0);
  const chipEm = em('bet_chip', em('su_coin'));

  if (direction === 'lt_to_chip') {
    if (lt < amount) {
      return {
        ...betErrorPayload('Không đủ Linh Thạch', `Bạn chỉ có \`${lt.toLocaleString('vi-VN')}\` LT.`),
        status: 400,
        error: 'INSUFFICIENT_LT',
      };
    }
    let nextLt = lt - amount;
    const nextChips = chips + amount;
    if (_memStore) {
      await updateUserRow(uid, { linh_thach: nextLt, bet_chips: nextChips });
    } else {
      const ltRes = await adjustUserLinhThachAtomic(uid, -amount);
      if (!ltRes.ok) {
        return {
          ...betErrorPayload('Không đủ Linh Thạch', `Bạn chỉ có \`${Number(ltRes.newBalance ?? lt).toLocaleString('vi-VN')}\` LT.`),
          status: 400,
          error: 'INSUFFICIENT_LT',
        };
      }
      nextLt = Number(ltRes.newBalance ?? nextLt);
      try {
        await updateUserRow(uid, { bet_chips: nextChips });
      } catch (err) {
        await adjustUserLinhThachAtomic(uid, amount).catch(() => {});
        throw err;
      }
    }
    const nextUser = { ...user, linh_thach: nextLt, bet_chips: nextChips };
    const note = `${uiEm('ui_check')} **Quy đổi thành công:** \`-${amount.toLocaleString('vi-VN')}\` LT → \`+${amount.toLocaleString('vi-VN')}\` ${chipEm} *(1:1)*.`;
    const hub = await getBetHub(uid, note, { user: nextUser, currentWager: fetched.currentWager, settledLogs, epochInfo });
    return {
      ...hub,
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      title: `${chipEm} Quy Đổi Linh Thạch → Chip Thành Công`,
    };
  }

  if (direction === 'chip_to_lt') {
    if (chips < amount) {
      return {
        ...betErrorPayload('Không đủ Chip', `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}.`),
        status: 400,
        error: 'INSUFFICIENT_CHIPS',
      };
    }
    const cashoutFeeRate = Number(getRuntimeConfig('bet').cashoutFeeRate ?? BET_CASHOUT_FEE_RATE);
    const fee = cashoutFeeRate <= 0 ? 0 : Math.max(1, Math.floor(amount * cashoutFeeRate));
    const ltGain = Math.max(0, amount - fee);
    let nextLt = lt + ltGain;
    const nextChips = chips - amount;
    if (_memStore) {
      await updateUserRow(uid, { linh_thach: nextLt, bet_chips: nextChips });
    } else {
      await updateUserRow(uid, { bet_chips: nextChips });
      if (ltGain > 0) {
        let ltRes;
        try {
          ltRes = await adjustUserLinhThachAtomic(uid, ltGain);
        } catch (err) {
          await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
          throw err;
        }
        if (!ltRes?.ok) {
          await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
          return {
            ...betErrorPayload('Lỗi quy đổi Linh Thạch', 'Không thể cộng Linh Thạch lúc này, Chip đã được giữ nguyên.'),
            status: 400,
            error: ltRes?.error || 'CONVERT_CHIP_TO_LT_FAILED',
          };
        }
        if (ltRes.newBalance !== null) nextLt = Number(ltRes.newBalance);
      }
    }
    const nextUser = { ...user, linh_thach: nextLt, bet_chips: nextChips };
    const note = `${uiEm('ui_check')} **Rút Chip thành công:** \`-${amount.toLocaleString('vi-VN')}\` ${chipEm} → \`+${ltGain.toLocaleString('vi-VN')}\` LT *(thuế ${Math.round(cashoutFeeRate * 100)}%: ${fee.toLocaleString('vi-VN')})*.`;
    const hub = await getBetHub(uid, note, { user: nextUser, currentWager: fetched.currentWager, settledLogs, epochInfo });
    return {
      ...hub,
      success: true,
      linh_thach: nextLt,
      bet_chips: nextChips,
      fee,
      ltGain,
      title: `${chipEm} Quy Đổi Chip → Linh Thạch Thành Công`,
    };
  }

  return {
    ...betErrorPayload('Hướng quy đổi không hợp lệ', 'Chọn `lt_to_chip` hoặc `chip_to_lt`.'),
    status: 400,
    error: 'INVALID_DIRECTION',
  };
  });
}

export async function placeBetWager(userId, side, rawAmount) {
  const normSide = String(side || '').trim().toUpperCase();
  if (normSide !== 'A' && normSide !== 'B') {
    return betErrorPayload('Cửa cược không hợp lệ', 'Chỉ được chọn Cửa `A` hoặc Cửa `B`.');
  }

  const cfg = getRuntimeConfig('bet');
  const minWager = Number(cfg.minWager ?? BET_MIN_WAGER);
  const maxWager = Number(cfg.maxWager ?? BET_MAX_WAGER);
  const lockSeconds = getBetLockSeconds();
  const dailyWinChipCap = Number(cfg.dailyWinChipCap ?? BET_DAILY_WIN_CHIP_CAP);
  const amount = parsePositiveSafeInt(rawAmount, { min: minWager, max: maxWager });
  if (amount === null) {
    return {
      ...betErrorPayload(
        'Mức cược ngoài giới hạn',
        `Mỗi phiên chỉ được cược từ \`${minWager}\` đến \`${maxWager.toLocaleString('vi-VN')}\` Chip.`,
      ),
      status: 400,
      error: 'INVALID_BET_AMOUNT',
    };
  }

  const uid = String(userId);
  return withBetUserLock(uid, async () => {
  const epochInfo = getBetEpochInfo();
  const { epoch, remainingSec } = epochInfo;
  if (remainingSec <= lockSeconds) {
    return betErrorPayload(
      'Đã Khóa Sổ Cược Phiên Này',
      `Phiên #${epoch} đã đóng sổ & công bố kết quả! Vui lòng đợi \`${remainingSec}s\` để sang phiên #${epoch + 1}.`,
    );
  }
  const fetched = await fetchUserAndWagers(uid, epoch);
  let user = fetched.user;
  let settledLogs = [];
  if (fetched.pending.length > 0) {
    const settled = await settlePreloadedWagers(uid, user, fetched.pending);
    user = settled.user;
    settledLogs = settled.settledLogs;
  }

  const chips = Number(user.bet_chips || 0);
  const dailyWonChips = user.bet_daily_won_date === getTodayKey() ? Number(user.bet_daily_won_chips || 0) : 0;
  const chipEm = em('bet_chip', em('su_coin'));

  if (dailyWonChips >= dailyWinChipCap) {
    return betErrorPayload(
      'Đạt giới hạn nhận Chip hôm nay',
      `Bạn đã nhận đủ \`${dailyWinChipCap.toLocaleString('vi-VN')}/${dailyWinChipCap.toLocaleString('vi-VN')}\` ${chipEm} thắng trong ngày! Vui lòng quay lại sau \`00:00 UTC+7\` hoặc đổi thưởng tại **Quầy Đổi Chip**.`,
    );
  }

  if (chips < amount) {
    return betErrorPayload('Không đủ Chip', `Bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` ${chipEm}. Hãy quy đổi LT → Chip trước!`);
  }

  if (_memStore) {
    const existing = _memStore.wagers.find((w) => w.user_id === uid && w.round_id === epoch);
    if (existing) {
      return betErrorPayload('Đã đặt cược phiên này', `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${existing.side}** \`${existing.amount}\` Chip).`);
    }
    _memStore.wagers.push({
      id: _memStore.wagers.length + 1,
      user_id: uid,
      round_id: epoch,
      side: normSide,
      amount,
      status: 'open',
      payout: 0,
    });
    const nextChips = chips - amount;
    await updateUserRow(uid, { bet_chips: nextChips });
    await trackQuestActivity(uid, { minigameDelta: 1 }).catch(() => {});
    const match = await getBalancedBetMatchup(epoch);
    const chosen = normSide === 'A' ? match.botA : match.botB;
    return {
      success: true,
      epoch,
      side: normSide,
      amount,
      bet_chips: nextChips,
      title: `${chipEm} Đặt Cược Phiên #${epoch} Thành Công`,
      description: `• Đã đặt \`${amount.toLocaleString('vi-VN')}\` ${chipEm} vào **Cửa ${normSide}**: ${chosen.icon} **${chosen.name}**.\n• Thắng nhận **x${Number(getRuntimeConfig('bet').payoutMultiplier ?? BET_PAYOUT_MULTIPLIER)}** *(+ thưởng chuỗi)* • Còn lại: \`${nextChips.toLocaleString('vi-VN')}\` ${chipEm}.`,
    };
  }

  if (fetched.currentWager) {
    return betErrorPayload('Đã đặt cược phiên này', `Mỗi phiên chỉ được cược 1 cửa (đã cược Cửa **${fetched.currentWager.side}** \`${fetched.currentWager.amount}\` Chip).`);
  }

  const latestEpochInfo = getBetEpochInfo();
  if (latestEpochInfo.epoch !== epoch || latestEpochInfo.remainingSec <= lockSeconds) {
    return betErrorPayload(
      'Đã Khóa Sổ Cược Phiên Này',
      `Phiên #${epoch} vừa đóng sổ cược! Vui lòng đợi \`${latestEpochInfo.remainingSec}s\` để cược phiên tiếp theo.`,
    );
  }

  const nextChips = chips - amount;
  await updateUserRow(uid, { bet_chips: nextChips });
  const newWager = { user_id: uid, round_id: epoch, side: normSide, amount, status: 'open' };
  try {
    const { error: insErr } = await supabase.from('bet_wagers').insert(newWager);
    if (insErr) {
      await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
      if (insErr.code === '23505') {
        return betErrorPayload('Đã đặt cược phiên này', 'Mỗi phiên chỉ được cược 1 cửa.');
      }
      throw insErr;
    }
  } catch (err) {
    await updateUserRow(uid, { bet_chips: chips }).catch(() => {});
    throw err;
  }

  const nextUser = { ...user, bet_chips: nextChips };
  await trackQuestActivity(uid, { minigameDelta: 1 }).catch(() => {});
  const match = await getBalancedBetMatchup(epoch);
  const chosen = normSide === 'A' ? match.botA : match.botB;
  const note = `${uiEm('ui_check')} **Đã đặt cược:** \`${amount.toLocaleString('vi-VN')}\` ${chipEm} vào **Cửa ${normSide}** (${chosen.icon} **${chosen.name}**).`;
  const hub = await getBetHub(uid, note, { user: nextUser, currentWager: { side: normSide, amount }, settledLogs, epochInfo });
  return {
    ...hub,
    success: true,
    epoch,
    side: normSide,
    amount,
    bet_chips: nextChips,
    title: `${chipEm} Đặt Cược Phiên #${epoch} Thành Công`,
  };
  });
}

export async function buyBetShopItem(userId, itemId, rawQty = 1) {
  const uid = String(userId);
  const rawQtyStr = rawQty === undefined || rawQty === null ? '' : String(rawQty).trim();
  let qty = 1;
  if (rawQtyStr !== '') {
    const parsedQty = parsePositiveSafeInt(rawQty, { min: 1, max: 10 });
    if (parsedQty === null) {
      return {
        success: false,
        status: 400,
        error: 'INVALID_QUANTITY',
        title: 'Số lượng không hợp lệ',
        description: 'Số lượng phải là số nguyên dương từ 1 đến 10.',
      };
    }
    qty = parsedQty;
  }

  return withBetUserLock(uid, async () => {
  await settlePastWagers(uid);
  const item = BET_SHOP_BY_ID[String(itemId || '').trim()];
  if (!item) {
    return { success: false, title: 'Vật phẩm không tồn tại', description: 'Không tìm thấy vật phẩm trong Quầy Đổi Chip.' };
  }

  const today = getTodayKey();
  const user = await getUserRow(uid);
  const chips = Number(user.bet_chips || 0);
  const totalCost = item.chip_price * qty;

  let boughtToday = 0;
  const memKey = `${uid}:${today}:${item.item_id}`;
  if (_memStore) {
    boughtToday = Number(_memStore.purchases.get(memKey) || 0);
  } else {
    const { data } = await supabase
      .from('bet_shop_purchases')
      .select('qty')
      .eq('user_id', uid)
      .eq('date_key', today)
      .eq('item_id', item.item_id)
      .maybeSingle();
    boughtToday = Number(data?.qty || 0);
  }

  if (boughtToday + qty > item.daily_limit) {
    return {
      success: false,
      title: 'Vượt giới hạn mua trong ngày',
      description: `${item.icon} **${item.name}** chỉ được mua tối đa \`${item.daily_limit}\` lần/ngày (đã mua \`${boughtToday}/${item.daily_limit}\`).`,
    };
  }

  if (chips < totalCost) {
    return {
      success: false,
      title: 'Không đủ Chip',
      description: `Cần \`${totalCost.toLocaleString('vi-VN')}\` Chip nhưng bạn chỉ có \`${chips.toLocaleString('vi-VN')}\` Chip.`,
    };
  }

  const maxStack = resolveItemMaxStack(item.item_id);
  if (_memStore) {
    const invKey = `${uid}:${item.item_id}`;
    const curInvQty = Number(_memStore.inventory.get(invKey) || 0);
    if (maxStack !== null && curInvQty + qty > maxStack) {
      return {
        success: false,
        status: 400,
        error: 'EXCEEDS_MAX_STACK',
        max_stack: maxStack,
        current_qty: curInvQty,
        title: 'Túi đồ đã đầy vật phẩm này',
        description: `${item.icon} **${item.name}** chỉ được giữ tối đa \`${maxStack}\` cái trong túi *(hiện có \`${curInvQty}/${maxStack}\`, không thể mua thêm \`+${qty}\`)*.`,
      };
    }
  } else if (maxStack !== null) {
    const { data: invRow } = await supabase
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', uid)
      .eq('item_id', item.item_id)
      .maybeSingle();
    const curInvQty = Number(invRow?.quantity || 0);
    if (curInvQty + qty > maxStack) {
      return {
        success: false,
        status: 400,
        error: 'EXCEEDS_MAX_STACK',
        max_stack: maxStack,
        current_qty: curInvQty,
        title: 'Túi đồ đã đầy vật phẩm này',
        description: `${item.icon} **${item.name}** chỉ được giữ tối đa \`${maxStack}\` cái trong túi *(hiện có \`${curInvQty}/${maxStack}\`, không thể mua thêm \`+${qty}\`)*.`,
      };
    }
  }

  const nextChips = chips - totalCost;
  await updateUserRow(uid, { bet_chips: nextChips });

  if (_memStore) {
    _memStore.purchases.set(memKey, boughtToday + qty);
    const invKey = `${uid}:${item.item_id}`;
    _memStore.inventory.set(invKey, (_memStore.inventory.get(invKey) || 0) + qty);
  } else {
    const { error: purErr } = await supabase.from('bet_shop_purchases').upsert(
      { user_id: uid, date_key: today, item_id: item.item_id, qty: boughtToday + qty },
      { onConflict: 'user_id,date_key,item_id' },
    );
    if (purErr) {
      await runQuerySafely(updateUserRow(uid, { bet_chips: chips }));
      throw new Error(`Không thể ghi lịch sử Quầy Đổi Chip: ${purErr.message}`);
    }
    const invRes = await adjustInventoryQtyAtomic(uid, item.item_id, 'consumable', qty, maxStack, { client: supabase });
    if (!invRes.ok) {
      await runQuerySafely(updateUserRow(uid, { bet_chips: chips }));
      if (boughtToday > 0) {
        await runQuerySafely(
          supabase.from('bet_shop_purchases').upsert(
            { user_id: uid, date_key: today, item_id: item.item_id, qty: boughtToday },
            { onConflict: 'user_id,date_key,item_id' },
          ),
        );
      } else {
        await runQuerySafely(
          supabase.from('bet_shop_purchases').delete().eq('user_id', uid).eq('date_key', today).eq('item_id', item.item_id),
        );
      }
      if (invRes.error === 'EXCEEDS_MAX_STACK') {
        return {
          success: false,
          status: 400,
          error: 'EXCEEDS_MAX_STACK',
          max_stack: maxStack,
          title: 'Túi đồ đã đầy vật phẩm này',
          description: `${item.icon} **${item.name}** chỉ được giữ tối đa \`${maxStack}\` cái trong túi *(đã hoàn lại Chip)*.`,
        };
      }
      throw new Error(`Không thể cộng vật phẩm vào túi đồ: ${invRes.error}`);
    }
    invalidateInventoryCache(uid);
  }

  return {
    success: true,
    item_id: item.item_id,
    quantity: qty,
    bet_chips: nextChips,
    title: `${item.icon} Đổi Quà Thành Công`,
    description: `• Đã đổi \`${qty}x\` **${item.name}** với giá \`${totalCost.toLocaleString('vi-VN')}\` Chip.\n• Chip còn lại: \`${nextChips.toLocaleString('vi-VN')}\` Chip.`,
  };
  });
}

export async function getBetHistoryAndLeaderboard(userId) {
  const uid = String(userId);
  await withBetUserLock(uid, () => settlePastWagers(uid));
  const { epoch: currentEpoch, remainingSec } = getBetEpochInfo();
  const lockSeconds = getBetLockSeconds();
  const canViewRoundLog = (ep) => Number(ep) < currentEpoch || (Number(ep) === currentEpoch && remainingSec <= lockSeconds);
  const formatHistRow = (h) => {
    const statusTxt = h.status !== 'open'
      ? (h.status === 'won' ? `**THẮNG** \`+${Number(h.payout || 0).toLocaleString('vi-VN')}\`` : `**THUA** \`-${Number(h.amount || 0).toLocaleString('vi-VN')}\``)
      : `Đang mở (\`${Number(h.amount || 0).toLocaleString('vi-VN')}\` Chip)`;
    const logLink = canViewRoundLog(h.round_id) ? ` • [Xem Trận](${PUBLIC_BASE_URL}/battle/logs/bet_${h.round_id})` : '';
    return `• Phiên #${h.round_id} (Cửa **${h.side}**): ${statusTxt}${logLink}`;
  };

  if (_memStore) {
    const history = _memStore.wagers.filter((w) => w.user_id === uid).slice(-8).reverse();
    const top = [..._memStore.users.values()]
      .sort((a, b) => Number(b.bet_weekly_profit || 0) - Number(a.bet_weekly_profit || 0))
      .slice(0, 5);
    const desc =
      `**8 Phiên Cược Gần Nhất:**\n` +
      (history.length ? history.map(formatHistRow).join('\n') : '• Chưa có lịch sử cược.') +
      `\n\n**Top Lời Chip Tuần:**\n` +
      top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n');
    return {
      success: true,
      title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
      description: desc,
      top_text: `## ${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần\n${desc}`,
      thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
    };
  }

  const [{ data: history }, { data: top }] = await Promise.all([
    supabase.from('bet_wagers').select('round_id, side, amount, status, payout').eq('user_id', uid).order('round_id', { ascending: false }).limit(8),
    supabase.from('users').select('user_id, bet_weekly_profit').order('bet_weekly_profit', { ascending: false }).limit(5),
  ]);

  const desc =
    `**8 Phiên Cược Gần Nhất:**\n` +
    (history?.length ? history.map(formatHistRow).join('\n') : '• Chưa có lịch sử cược.') +
    `\n\n**Top Lời Chip Tuần:**\n` +
    (top?.length
      ? top.map((u, i) => `• #${i + 1} <@${u.user_id}>: \`${Number(u.bet_weekly_profit || 0).toLocaleString('vi-VN')}\` Chip`).join('\n')
      : '• Chưa có dữ liệu BXH.');

  return {
    success: true,
    title: `${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần`,
    description: desc,
    top_text: `## ${em('bet_chip', em('su_coin'))} Lịch Sử & BXH Cá Cược Tuần\n${desc}`,
    thumbnail_url: `${V19_CDN_BASE}/banner_bet_arena.webp`,
  };
}

let _prewarmerTimer = null;
let _prewarmerActive = false;
let _lastPrewarmedEpoch = -1;
let _prewarmGen = 0;

async function warmBetEpoch(targetEpoch, myGen) {
  if (!_prewarmerActive || myGen !== _prewarmGen) return false;
  if (targetEpoch <= _lastPrewarmedEpoch) return true;
  await getBalancedBetMatchup(targetEpoch);
  if (!_prewarmerActive || myGen !== _prewarmGen) return false;
  await resolveBetBattle(targetEpoch);
  if (!_prewarmerActive || myGen !== _prewarmGen) return false;
  await Promise.all([
    getBetCardBuffer(targetEpoch, true, 'webp', { prewarmGen: myGen }),
    getBetCardBuffer(targetEpoch, false, 'webp', { prewarmGen: myGen }),
  ]);
  if (!_prewarmerActive || myGen !== _prewarmGen) return false;
  _lastPrewarmedEpoch = Math.max(_lastPrewarmedEpoch, targetEpoch);
  return true;
}

function scheduleNextBetPrewarm() {
  if (!_prewarmerActive) return;
  if (_prewarmerTimer) {
    clearTimeout(_prewarmerTimer);
    _prewarmerTimer = null;
  }
  const { epoch, startMs, endMs } = getBetEpochInfo();
  const epochMs = Math.max(1000, endMs - startMs);
  const targetEpoch = _lastPrewarmedEpoch >= epoch + 1 ? epoch + 2 : epoch + 1;
  const targetOpenMs = targetEpoch === epoch + 1 ? endMs : endMs + epochMs;
  const leadMs = Math.min(15000, Math.floor(epochMs * 0.8));
  const delayMs = Math.max(50, (targetOpenMs - leadMs) - nowMs());
  const scheduledGen = _prewarmGen;

  _prewarmerTimer = setTimeout(async () => {
    _prewarmerTimer = null;
    const myGen = scheduledGen;
    if (!_prewarmerActive || myGen !== _prewarmGen) return;
    try {
      if (targetEpoch > _lastPrewarmedEpoch) {
        await warmBetEpoch(targetEpoch, myGen);
      }
    } catch (err) {
      console.warn('[BetPrewarmer] Warm epoch failed:', err?.message || err);
    }
    if (_prewarmerActive && myGen === _prewarmGen) {
      scheduleNextBetPrewarm();
    }
  }, delayMs);
  _prewarmerTimer.unref?.();
}

/**
 * Khởi động background pre-warmer cho phiên /bet tiếp theo (thức 15s trước khi epoch+1 mở).
 */
export function startBetEpochPrewarmer() {
  if (_prewarmerActive) return;
  _prewarmerActive = true;
  _prewarmGen += 1;
  const myGen = _prewarmGen;
  const { epoch: curEpoch } = getBetEpochInfo();
  void warmBetEpoch(curEpoch, myGen).catch((err) => {
    console.warn('[BetPrewarmer] Boot warm epoch failed:', err?.message || err);
  });
  scheduleNextBetPrewarm();
}

/**
 * Dừng background pre-warmer & dọn sạch timer (an toàn cho unit tests / shutdown).
 */
export function stopBetEpochPrewarmer() {
  _prewarmerActive = false;
  _prewarmGen += 1;
  _lastPrewarmedEpoch = -1;
  if (_prewarmerTimer) {
    clearTimeout(_prewarmerTimer);
    _prewarmerTimer = null;
  }
}
