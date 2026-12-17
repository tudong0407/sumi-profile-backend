import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForDungeon(mockClient) {
  _activeRunCache.clear();
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import {
  V19_CDN_BASE,
  DUNGEON_DAILY_LIMIT,
  DUNGEON_TOTAL_FLOORS,
  DUNGEON_MIN_CP_LT_CAP,
  DUNGEON_MAX_CP_LT_CAP,
  DUNGEON_MAX_CP_REF,
  DUNGEON_MINIBOSSES,
  DUNGEON_BOSSES,
  DUNGEON_BUFF_CHESTS,
  DUNGEON_NPC_EVENTS,
  DUNGEON_TRAPS,
} from '../data/v19DungeonCatalog.js';
import { generateDoorClue } from '../data/v19DungeonClueBank.js';
import {
  PUBLIC_BASE_URL,
  publicAssetUrl,
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  resolveItemMaxStack,
} from '../data/catalog.js';
import { rollCrossModeResetCard, grantInventoryItemCapped } from '../data/v23ResetDropCatalog.js';
import { sanitizeUserId } from './profileService.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { simulateBattle } from './battleEngine/battleService.js';
import { invalidateInventoryCache } from './inventoryService.js';
import { renderBattleCardQueued, setCachedBattleFrame } from './battleService.js';
import { em, uiEm } from '../config/emojiHelper.js';
import { getRuntimeConfig, getRuntimeConfigRevision } from './runtimeConfigService.js';
import { getVnWeekKey } from './specialShopService.js';
import { getActivePetDiscontentState, registerDungeonCacheInvalidator } from './quanliService.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';

export const DUNGEON_F12_DAO_TINH_HARD_PITY = 36;
export const DUNGEON_F12_DAO_TINH_NATURAL_RATES = Object.freeze({
  dg_boss_1: 0.002,   // 0.20%
  dg_boss_2: 0.0035,  // 0.35%
  dg_boss_3: 0.005,   // 0.50%
});

export function resolveDungeonDaoTinhNaturalRate(bossId) {
  return DUNGEON_F12_DAO_TINH_NATURAL_RATES[String(bossId || '')] ?? DUNGEON_F12_DAO_TINH_NATURAL_RATES.dg_boss_1;
}

const PLAYER_PROFILE_CACHE_TTL_MS = 3 * 60 * 1000;
const ACTIVE_RUN_CACHE_TTL_MS = 2 * 60 * 1000;
const TERMINAL_RESULT_TTL_MS = 25 * 1000;
const _playerProfileCache = new Map();
const _activeRunCache = new Map();
const _bossPreviewBufCache = new Map();
const _inFlightBossPreviews = new Map();
let _bossPreviewCacheRev = 0;
const _inFlightDoorActions = new Map();
const _recentTerminalRunResults = new Map();

export function invalidateDungeonProfileCache(userId) {
  if (!userId) {
    _playerProfileCache.clear();
    return;
  }
  _playerProfileCache.delete(String(userId));
}
registerDungeonCacheInvalidator(invalidateDungeonProfileCache);

let _memStore = null;

function rememberTerminalResult(uid, payload) {
  if (!uid || !payload) return payload;
  if (_recentTerminalRunResults.size >= 128) {
    const firstKey = _recentTerminalRunResults.keys().next().value;
    _recentTerminalRunResults.delete(firstKey);
  }
  _recentTerminalRunResults.set(String(uid), {
    payload,
    expiresAt: Date.now() + TERMINAL_RESULT_TTL_MS,
  });
  return payload;
}

function getRecentTerminalResult(uid) {
  const entry = _recentTerminalRunResults.get(String(uid));
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    _recentTerminalRunResults.delete(String(uid));
    return null;
  }
  return entry.payload;
}

export function __resetDungeonTestStore(seed = null) {
  _bossPreviewCacheRev += 1;
  _activeRunCache.clear();
  _bossPreviewBufCache.clear();
  _inFlightBossPreviews.clear();
  _inFlightDoorActions.clear();
  _recentTerminalRunResults.clear();
  if (!seed) {
    _memStore = null;
    return;
  }
  _memStore = {
    users: new Map(Object.entries(seed.users || {})),
    runs: [...(seed.runs || [])],
    inventory: new Map(Object.entries(seed.inventory || {})),
    combatPowerByUser: new Map(Object.entries(seed.combatPowerByUser || {})),
    statsByUser: new Map(Object.entries(seed.statsByUser || {})),
    pityClaims: new Map(Object.entries(seed.pityClaims || {})),
    quests: new Map(Object.entries(seed.quests || {})),
  };
}

export function __getDungeonTestState(userId) {
  if (!_memStore) return null;
  const uid = String(userId);
  const inv = {};
  for (const [k, v] of _memStore.inventory.entries()) {
    if (k.startsWith(`${uid}:`)) inv[k.slice(uid.length + 1)] = v;
  }
  return {
    user: _memStore.users.get(uid) || null,
    runs: _memStore.runs.filter((r) => String(r.user_id) === uid),
    inventory: inv,
    pityClaims: _memStore.pityClaims.get(uid) || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null },
    quest: _memStore.quests.get(uid) || null,
  };
}

async function loadDungeonPityClaims(userId, opts = {}) {
  const uid = String(userId);
  const db = opts?.db || supabase;
  if (_memStore && !opts?.db) {
    return _memStore.pityClaims.get(uid) || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
  }
  const { data, error } = await db
    .from('v20_pity_claims')
    .select('hon_nguyen_dungeon_pity, hon_nguyen_weekly_drop_key')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) {
    throw new Error(`[DungeonService:loadDungeonPityClaims] ${error.message || JSON.stringify(error)}`);
  }
  return data || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
}

async function saveDungeonPityClaims(userId, patch, opts = {}) {
  const uid = String(userId);
  const db = opts?.db || supabase;
  if (_memStore && !opts?.db) {
    const prev = _memStore.pityClaims.get(uid) || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
    _memStore.pityClaims.set(uid, { ...prev, ...patch });
    return;
  }
  const { error } = await db
    .from('v20_pity_claims')
    .upsert({ user_id: uid, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) {
    throw new Error(`[DungeonService:saveDungeonPityClaims] ${error.message || JSON.stringify(error)}`);
  }
}

function getTodayKey(now = new Date()) {
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date(now || Date.now());
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function randInt(min, max, rng = Math.random) {
  return Math.floor(min + rng() * (max - min + 1));
}

function pickRandom(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

export function computeDungeonLtCap(combatPower) {
  const cfg = getRuntimeConfig('dungeon');
  const minCap = Number(cfg.minCpLtCap ?? DUNGEON_MIN_CP_LT_CAP);
  const maxCap = Math.max(minCap, Number(cfg.maxCpLtCap ?? DUNGEON_MAX_CP_LT_CAP));
  const ratio = Math.max(0, Math.min(1, Number(combatPower || 0) / DUNGEON_MAX_CP_REF));
  return Math.round(minCap + ratio * (maxCap - minCap));
}

export function generateFloorDoors(floor, rng = Math.random) {
  const cfg = getRuntimeConfig('dungeon');
  const clueProbs = {
    accurateProb: Number(cfg.clueAccurateProb ?? 0.90),
    noisyProb: Number(cfg.clueNoisyProb ?? 0.05),
    misleadProb: Number(cfg.clueMisleadProb ?? 0.05),
  };
  const typesPool = floor <= 2
    ? ['chest_buff', 'miniboss', 'npc', 'chest_buff']
    : ['chest_buff', 'miniboss', 'npc', 'trap'];
  const chosenTypes = [];
  for (let i = 0; i < 3; i++) {
    chosenTypes.push(pickRandom(typesPool, rng));
  }
  if (!chosenTypes.includes('miniboss') && floor % 2 === 1) {
    chosenTypes[randInt(0, 2, rng)] = 'miniboss';
  }
  return chosenTypes.map((type, idx) => {
    const clueObj = generateDoorClue(type, clueProbs);
    return {
      idx,
      type,
      clue: clueObj.text,
      fidelity: clueObj.fidelity,
    };
  });
}

async function getPlayerCombatProfile(userId, db = supabase, opts = {}) {
  const uid = String(userId);
  const forceFresh = Boolean(opts?.forceFresh);
  if (_memStore && db === supabase) {
    const cp = _memStore.combatPowerByUser.get(uid) ?? 120000;
    const stats = _memStore.statsByUser.get(uid) || {
      hp: Math.round(8000 + cp * 0.25),
      atk: Math.round(1200 + cp * 0.06),
      def: Math.round(700 + cp * 0.04),
      spd: 350,
      crit: 0.22,
    };
    return { cp, stats };
  }
  const now = Date.now();
  const cached = (!forceFresh && db === _supabase) ? _playerProfileCache.get(uid) : null;
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }
  const compiled = db === _supabase
    ? await compileCombatant(uid, 'attacker').catch(() => null)
    : null;
  const s = compiled?.stats || compiled || {};
  const stats = {
    hp: Number(s.maxHp || s.max_hp || s.hp || 12000),
    atk: Number(s.baseAtk ?? s.atk ?? 1800),
    def: Number(s.baseDef ?? s.def ?? 900),
    spd: Number(s.baseSpd ?? s.spd ?? 350),
    crit: Number(s.critRate || s.crit_chance || s.crit || 0.15),
  };
  const cp = Number(compiled?.powerScore || compiled?.power || compiled?.combat_power || Math.round(stats.hp * 0.4 + stats.atk * 6 + stats.def * 4));
  const value = {
    cp,
    stats,
    compiled,
    discontent: Number(compiled?.discontent || 0),
    discontent_penalty_pct: Number(compiled?.discontent_penalty_pct || 0),
  };
  if (db === _supabase) {
    if (_playerProfileCache.size >= 64) {
      const firstKey = _playerProfileCache.keys().next().value;
      _playerProfileCache.delete(firstKey);
    }
    _playerProfileCache.set(uid, { value, expiresAt: now + PLAYER_PROFILE_CACHE_TTL_MS });
  }
  return value;
}

function serializeLockedCombatant(compiled) {
  if (!compiled || compiled.maxHp === undefined || compiled.petName === undefined) return null;
  const snapEquipPiece = (piece) => {
    if (!piece?.item_id) return null;
    return {
      item_id: piece.item_id,
      item_name: piece.item_name,
      slot: piece.slot || piece.item_type,
      item_type: piece.item_type || piece.slot,
      rarity_key: piece.rarity_key,
      element: piece.element,
      enchant_grade: piece.enchant_grade,
      is_unique: Boolean(piece.is_unique),
      is_evolved: Boolean(piece.is_evolved),
      is_signature: Boolean(piece.is_signature),
      owner_pet_id: piece.owner_pet_id || undefined,
      signature_stage: piece.signature_stage,
      signature_refine: piece.signature_refine,
      bonus_atk: piece.bonus_atk,
      bonus_def: piece.bonus_def,
      bonus_spd: piece.bonus_spd,
      bonus_hp: piece.bonus_hp,
      hax_skill: piece.hax_skill,
      hax_description: piece.hax_description,
    };
  };
  const snapDomainObj = (obj, idKey) => {
    if (!obj?.[idKey]) return null;
    return {
      [idKey]: obj[idKey],
      name: obj.name,
      element: obj.element,
      rarity_key: obj.rarity_key,
      is_unique: Boolean(obj.is_unique),
      is_signature: Boolean(obj.is_signature),
      is_signature_domain: Boolean(obj.is_signature_domain),
      owner_pet_id: obj.owner_pet_id || undefined,
      enchant_grade: obj.enchant_grade,
      signature_stage: obj.signature_stage,
      signature_refine: obj.signature_refine,
    };
  };
  return {
    id: compiled.id,
    ownerUserId: compiled.ownerUserId || compiled.id,
    name: compiled.name,
    avatarUrl: compiled.avatarUrl,
    userLevel: compiled.userLevel,
    avatarFrame: compiled.avatarFrame,
    petName: compiled.petName,
    petType: compiled.petType,
    isEvolved: Boolean(compiled.isEvolved),
    isHonNguyen: Boolean(compiled.isHonNguyen),
    suppressFuyumiSupreme: Boolean(compiled.suppressFuyumiSupreme),
    petRarity: compiled.petRarity,
    petRarityKey: compiled.petRarityKey,
    petIcon: compiled.petIcon,
    petHaxName: compiled.petHaxName,
    petHaxDesc: compiled.petHaxDesc,
    element: compiled.element,
    level: compiled.level,
    star: compiled.star,
    enchantGrade: compiled.enchantGrade,
    enchant_grade: compiled.enchant_grade || compiled.enchantGrade,
    powerScore: compiled.powerScore,
    base_power: compiled.base_power,
    discontent: Number(compiled.discontent || 0),
    discontent_penalty_pct: Number(compiled.discontent_penalty_pct || 0),
    pet: compiled.pet ? { ...compiled.pet } : null,
    baseAtk: compiled.baseAtk ?? compiled.atk,
    baseDef: compiled.baseDef ?? compiled.def,
    baseSpd: compiled.baseSpd ?? compiled.spd,
    atk: compiled.baseAtk ?? compiled.atk,
    def: compiled.baseDef ?? compiled.def,
    spd: compiled.baseSpd ?? compiled.spd,
    critRate: compiled.critRate,
    ptCritRatePreScaled: compiled.ptCritRatePreScaled,
    bonusCrit: compiled.bonusCrit,
    maxHp: compiled.maxHp,
    currentHp: compiled.maxHp,
    shield: 0,
    setBonus: compiled.setBonus ? { ...compiled.setBonus } : null,
    signatureSetBonus: compiled.signatureSetBonus ? { ...compiled.signatureSetBonus } : null,
    phapTuong: compiled.phapTuong ? { ...compiled.phapTuong } : null,
    equipment: {
      weapon: snapEquipPiece(compiled.equipment?.weapon),
      gem: snapEquipPiece(compiled.equipment?.gem),
      soul: snapEquipPiece(compiled.equipment?.soul),
    },
    domainLoadout: compiled.domainLoadout
      ? {
          domain: snapDomainObj(compiled.domainLoadout.domain, 'domain_id'),
          sense: snapDomainObj(compiled.domainLoadout.sense, 'sense_id'),
          realm: snapDomainObj(compiled.domainLoadout.realm, 'realm_id'),
        }
      : { domain: null, sense: null, realm: null },
    hax: compiled.hax ? { ...compiled.hax } : null,
  };
}

function hydrateLockedCombatant(snap) {
  if (!snap || snap.maxHp === undefined || snap.petName === undefined) return null;
  const hydrateEquip = (piece) => {
    if (!piece?.item_id) return null;
    const cat = EQUIPMENT_BY_ID[piece.item_id];
    return cat ? { ...cat, ...piece } : { ...piece };
  };
  const hydrateDom = (obj, map, idKey) => {
    if (!obj?.[idKey]) return null;
    const cat = map[obj[idKey]];
    return cat ? { ...cat, ...obj } : { ...obj };
  };
  const base = cloneCompiledCombatant(snap);
  base.equipment = {
    weapon: hydrateEquip(snap.equipment?.weapon),
    gem: hydrateEquip(snap.equipment?.gem),
    soul: hydrateEquip(snap.equipment?.soul),
  };
  base.domainLoadout = snap.domainLoadout
    ? {
        domain: hydrateDom(snap.domainLoadout.domain, DOMAIN_BY_ID, 'domain_id'),
        sense: hydrateDom(snap.domainLoadout.sense, DIVINE_SENSE_BY_ID, 'sense_id'),
        realm: hydrateDom(snap.domainLoadout.realm, DIVINE_REALM_BY_ID, 'realm_id'),
      }
    : { domain: null, sense: null, realm: null };
  base.domainRuntime = { own: null, incomingDebuffs: {} };
  return base;
}

function cloneCompiledCombatant(base) {
  if (!base) return null;
  const clone = {
    ...base,
    atk: base.baseAtk ?? base.atk,
    def: base.baseDef ?? base.def,
    spd: base.baseSpd ?? base.spd,
    currentHp: base.maxHp,
    shield: 0,
    equipment: base.equipment ? { ...base.equipment } : {},
    domainLoadout: base.domainLoadout ? { ...base.domainLoadout } : null,
    bossConfig: base.bossConfig ? { ...base.bossConfig } : null,
  };
  delete clone.state;
  return clone;
}

export function simulateDungeonCombat(playerState, enemyConfig) {
  const pMaxHp = Math.max(1000, Number(playerState.maxHp || 10000));
  let pHp = Math.max(1, Number(playerState.currentHp || pMaxHp));
  const pAtk = Math.max(200, Number(playerState.atk || 1500) * (1 + Number(playerState.atkBuff || 0)));
  const pDef = Math.max(100, Number(playerState.def || 800) * (1 + Number(playerState.defBuff || 0)));
  const pCrit = Math.min(0.85, Math.max(0.05, Number(playerState.crit || 0.18) + Number(playerState.critBuff || 0)));
  const shieldMult = Number(getRuntimeConfig('dungeon').shieldMult ?? 0.5);
  let pShield = Math.round(Number(playerState.baseShield || 0) * shieldMult);

  let eHp = Math.round(pMaxHp * Number(enemyConfig.hpRatio || 0.9));
  const eAtk = Math.round(pAtk * Number(enemyConfig.powerRatio || 0.78));
  const eDef = Math.round(pDef * Number(enemyConfig.powerRatio || 0.75));

  let turns = 0;
  while (pHp > 0 && eHp > 0 && turns < 20) {
    turns += 1;
    const isCrit = Math.random() < pCrit;
    const rawDmg = Math.max(pAtk * 0.35, pAtk * (isCrit ? 1.65 : 1.0) - eDef * 0.42);
    eHp -= Math.round(rawDmg);
    if (eHp <= 0) break;

    let incoming = Math.max(eAtk * 0.28, eAtk - pDef * 0.45);
    if (pShield > 0) {
      const absorbed = Math.min(pShield, incoming);
      pShield -= absorbed;
      incoming -= absorbed;
    }
    pHp -= Math.round(incoming);
  }

  return {
    won: eHp <= 0 && pHp > 0,
    remainingHp: Math.max(0, pHp),
    turns,
    damageTaken: Math.max(0, Number(playerState.currentHp || pMaxHp) - Math.max(0, pHp)),
  };
}

async function grantDungeonRewards(userId, ltAmount, items = [], opts = {}) {
  const uid = String(userId);
  const lt = Math.max(0, Math.round(Number(ltAmount || 0)));
  const countWeeklyQuest = opts.countWeeklyQuest !== false;
  const db = opts.db || supabase;

  if (_memStore && !opts.db) {
    const u = _memStore.users.get(uid) || { user_id: uid, linh_thach: 0 };
    u.linh_thach = Number(u.linh_thach || 0) + lt;
    _memStore.users.set(uid, u);
    for (const itemId of items) {
      const k = `${uid}:${itemId}`;
      const maxStack = resolveItemMaxStack(itemId);
      const cur = Number(_memStore.inventory.get(k) || 0);
      const next = maxStack !== null ? Math.min(maxStack, cur + 1) : (cur + 1);
      _memStore.inventory.set(k, next);
    }
    if (countWeeklyQuest && _memStore.quests?.has(uid)) {
      const q = _memStore.quests.get(uid);
      q.weekly_dungeon_explorer_done = Number(q.weekly_dungeon_explorer_done || 0) + 1;
    }
    return;
  }

  const itemCounts = new Map();
  for (const itemId of items) {
    itemCounts.set(itemId, (itemCounts.get(itemId) || 0) + 1);
  }

  let qRes = null;
  if (countWeeklyQuest) {
    qRes = await db.from('user_quests').select('weekly_dungeon_explorer_done').eq('user_id', uid).maybeSingle();
    if (qRes?.error) {
      throw new Error(`[DungeonService:grantDungeonRewards:read] ${qRes.error.message || JSON.stringify(qRes.error)}`);
    }
  }

  let grantedLt = 0;
  const grantedItems = [];
  const rollbackGrants = async () => {
    for (let i = grantedItems.length - 1; i >= 0; i -= 1) {
      const entry = grantedItems[i];
      await adjustInventoryQtyAtomic(uid, entry.itemId, 'consumable', -entry.count, null, { client: db }).catch(() => {});
    }
    if (grantedItems.length > 0) {
      invalidateInventoryCache(uid);
    }
    if (grantedLt > 0) {
      await adjustUserLinhThachAtomic(uid, -grantedLt, { client: db }).catch(() => {});
    }
  };

  if (lt > 0) {
    const ltRes = await adjustUserLinhThachAtomic(uid, lt, { client: db });
    if (!ltRes?.ok) {
      throw new Error(`[DungeonService:grantDungeonRewards:lt] ${ltRes?.error?.message || ltRes?.error || 'ATOMIC_LT_FAILED'}`);
    }
    grantedLt = lt;
  }

  for (const [itemId, count] of itemCounts.entries()) {
    const capRes = await grantInventoryItemCapped(db, uid, itemId, count, { category: 'consumable' });
    if (!capRes.ok) {
      await rollbackGrants();
      throw new Error(`[DungeonService:grantDungeonRewards:item] ${capRes.error || 'ATOMIC_INV_FAILED'}`);
    }
    if (capRes.grantedQty > 0) {
      grantedItems.push({ itemId, count: capRes.grantedQty });
    }
  }

  if (countWeeklyQuest && qRes?.data) {
    const { error: qErr } = await db
      .from('user_quests')
      .update({ weekly_dungeon_explorer_done: Number(qRes.data.weekly_dungeon_explorer_done || 0) + 1 })
      .eq('user_id', uid);
    if (qErr) {
      await rollbackGrants();
      throw new Error(`[DungeonService:grantDungeonRewards:quest] ${qErr.message || JSON.stringify(qErr)}`);
    }
  }
  if (grantedItems.length > 0) {
    invalidateInventoryCache(uid);
  }
}

function setActiveRunCache(userId, run, db = supabase) {
  const uid = String(userId || '');
  if (!uid || _memStore || db !== _supabase) return;
  if (!run || run.status !== 'active') {
    _activeRunCache.delete(uid);
    return;
  }
  if (_activeRunCache.has(uid)) {
    _activeRunCache.delete(uid);
  }
  while (_activeRunCache.size >= 128) {
    const firstKey = _activeRunCache.keys().next().value;
    _activeRunCache.delete(firstKey);
  }
  _activeRunCache.set(uid, { run, expiresAt: Date.now() + ACTIVE_RUN_CACHE_TTL_MS });
}

async function getActiveRunFast(userId, opts = {}) {
  const uid = String(userId || '');
  const db = opts?.db || supabase;
  const today = opts?.todayKey || getTodayKey(opts?.now);
  const forceFresh = Boolean(opts?.forceFresh);
  if (_memStore && !opts?.db) {
    const todayRuns = _memStore.runs.filter((r) => r.user_id === uid && r.date_key === today);
    return todayRuns.find((r) => r.status === 'active') || _memStore.runs.find((r) => r.user_id === uid && r.status === 'active') || null;
  }
  const useCache = db === _supabase && !forceFresh;
  const cached = useCache ? _activeRunCache.get(uid) : null;
  const totalFloors = resolveDungeonTotalFloors();
  if (cached && Date.now() < cached.expiresAt && cached.run?.status === 'active' && Number(cached.run.floor || 1) < totalFloors) {
    _activeRunCache.delete(uid);
    _activeRunCache.set(uid, cached);
    return cached.run;
  }
  if (forceFresh) {
    _activeRunCache.delete(uid);
  }
  const { data: activeList, error } = await db
    .from('dungeon_runs')
    .select('*')
    .eq('user_id', uid)
    .eq('status', 'active')
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) {
    _activeRunCache.delete(uid);
    throw error;
  }
  const active = activeList?.[0] || null;
  setActiveRunCache(uid, active, db);
  return active;
}

async function getRunsTodayAndActive(userId, opts = {}) {
  const uid = String(userId);
  const db = opts?.db || supabase;
  const today = opts?.todayKey || getTodayKey(opts?.now);
  if (_memStore && !opts?.db) {
    const todayRuns = _memStore.runs.filter((r) => r.user_id === uid && r.date_key === today);
    const maxRunNumber = todayRuns.reduce((mx, r) => Math.max(mx, Number(r?.run_number || 0)), 0);
    const active = todayRuns.find((r) => r.status === 'active') || _memStore.runs.find((r) => r.user_id === uid && r.status === 'active') || null;
    return { runsToday: todayRuns.length, maxRunNumber, active };
  }
  const [todayRes, activeRes] = await Promise.all([
    db.from('dungeon_runs').select('id, run_number').eq('user_id', uid).eq('date_key', today),
    db.from('dungeon_runs').select('*').eq('user_id', uid).eq('status', 'active').order('updated_at', { ascending: false }).limit(1),
  ]);
  if (todayRes.error) throw todayRes.error;
  if (activeRes.error) {
    _activeRunCache.delete(uid);
    throw activeRes.error;
  }
  const todayRows = todayRes.data || [];
  const maxRunNumber = todayRows.reduce((mx, r) => Math.max(mx, Number(r?.run_number || 0)), 0);
  const active = activeRes.data?.[0] || null;
  setActiveRunCache(uid, active, db);
  return { runsToday: todayRows.length, maxRunNumber, active };
}

async function loadDungeonBonusState(userId, todayKey, opts = {}) {
  const uid = String(userId);
  const db = opts?.db || supabase;
  let qRow = null;
  if (_memStore && !opts?.db) {
    qRow = _memStore.quests?.get(uid) || null;
  } else if (db) {
    const { data, error } = await db
      .from('user_quests')
      .select('user_id, dungeon_bonus_runs, dungeon_bonus_date, dungeon_resets_today')
      .eq('user_id', uid)
      .maybeSingle();
    if (error) {
      throw new Error(`[DungeonService:readBonusRuns] ${error.message || JSON.stringify(error)}`);
    }
    qRow = data || null;
  }
  const sameBonusDay = String(qRow?.dungeon_bonus_date || '') === todayKey;
  return {
    rowExists: Boolean(qRow),
    rawBonusDate: qRow ? (qRow.dungeon_bonus_date ?? null) : null,
    rawResetsToday: qRow ? (qRow.dungeon_resets_today ?? null) : null,
    bonusRunsToday: sameBonusDay ? Math.max(0, Number(qRow?.dungeon_bonus_runs || 0)) : 0,
    resetsToday: sameBonusDay ? Math.max(0, Number(qRow?.dungeon_resets_today || 0)) : 0,
  };
}

function unpackRun(run) {
  const state = run.current_doors_json || {};
  const buffs = run.buffs_json || {};
  const debuffs = run.debuffs_json || {};
  const maxHp = Number(buffs.maxHp || 10000);
  const currentHp = Math.max(0, Math.round((Number(run.hp_pct ?? 100) / 100) * maxHp));
  const maxLtCap = Number(buffs.maxLtCap || computeDungeonLtCap(run.player_power));
  const items = Array.isArray(run.bag_items_json?.list) ? run.bag_items_json.list : [];
  return { state, buffs, debuffs, maxHp, currentHp, maxLtCap, items };
}

function formatEnemyLoadoutSummary(enemyCfg) {
  const lo = enemyCfg?.loadout || {};
  const pet = PET_BY_TYPE[lo.petType];
  const w = EQUIPMENT_BY_ID[lo.weaponId];
  const g = EQUIPMENT_BY_ID[lo.gemId];
  const s = EQUIPMENT_BY_ID[lo.soulId];
  const d = DOMAIN_BY_ID[lo.domainId];
  const se = DIVINE_SENSE_BY_ID[lo.senseId];
  const r = DIVINE_REALM_BY_ID[lo.realmId];
  const clean = (x) => String(x || 'Không có').replace(/[«»]/g, '').trim();
  return (
    `• **Linh Thú:** ${pet ? `${clean(pet.pet_name)} (${pet.element})` : enemyCfg.name}\n` +
    `• **Pháp Bảo [${lo.grade || 'A'}]:** ${clean(w?.item_name)} • ${clean(g?.item_name)} • ${clean(s?.item_name)}\n` +
    `• **Lãnh Địa:** ${[d?.name, se?.name, r?.name].filter(Boolean).join(' • ') || 'Không có'}`
  );
}

function buildDungeonEnemyProfile(enemyCfg, playerStats, isBoss = false) {
  const lo = enemyCfg?.loadout || {};
  const pet = PET_BY_TYPE[lo.petType] || PET_CATALOG[0];
  const grade = lo.grade || (isBoss ? 'S' : 'A');
  const weapon = EQUIPMENT_BY_ID[lo.weaponId] ? { ...EQUIPMENT_BY_ID[lo.weaponId], enchant_grade: grade } : null;
  const gem = EQUIPMENT_BY_ID[lo.gemId] ? { ...EQUIPMENT_BY_ID[lo.gemId], enchant_grade: grade } : null;
  const soul = EQUIPMENT_BY_ID[lo.soulId] ? { ...EQUIPMENT_BY_ID[lo.soulId], enchant_grade: grade } : null;
  const domain = DOMAIN_BY_ID[lo.domainId] || null;
  const sense = DIVINE_SENSE_BY_ID[lo.senseId] || null;
  const realm = DIVINE_REALM_BY_ID[lo.realmId] || null;

  const pRatio = Number(enemyCfg.powerRatio || (isBoss ? 1.08 : 0.78));
  const hRatio = Number(enemyCfg.hpRatio || (isBoss ? 1.3 : 0.9));
  const targetAtk = Math.max(300, Math.round(Number(playerStats.atk || 1500) * pRatio));
  const targetDef = Math.max(150, Math.round(Number(playerStats.def || 800) * pRatio));
  const targetHp = Math.max(1500, Math.round(Number(playerStats.maxHp || 10000) * hRatio));

  return {
    user_id: `dg_${enemyCfg.id || 'enemy'}`,
    username: enemyCfg.name,
    level: isBoss ? 92 : 76,
    avatar_frame: 'default',
    avatar_url: enemyCfg.imageUrl,
    pet: {
      name: enemyCfg.name,
      pet_type: pet.pet_type,
      rarity: pet.rarity,
      element: enemyCfg.element || pet.element,
      hax_skill: pet.hax_skill,
      hax_desc: pet.hax_description,
      level: isBoss ? 90 : 72,
      star: isBoss ? 8 : 6,
      enchant_grade: grade,
      atk: Math.max(100, Math.round(targetAtk * 0.16)),
      def: Math.max(80, Math.round(targetDef * 0.16)),
      spd: Math.max(120, Math.round((pet.base_spd || 300) * (isBoss ? 1.15 : 0.95))),
      base_atk: pet.base_atk,
      base_def: pet.base_def,
      base_spd: pet.base_spd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      bonus_hp: Math.max(500, Math.round(targetHp * 0.45)),
      equipment: { weapon, gem, soul },
    },
    domain_loadout: { domain, sense, realm },
  };
}

function applyDiscontentSnapshotToCombatant(combatant, snapPenaltyPct = 0) {
  if (!combatant) return combatant;
  const pct = Math.min(100, Math.max(0, Number(snapPenaltyPct) || 0));
  combatant.discontent_penalty_pct = pct;
  if (pct <= 0) return combatant;
  const scale = Math.max(0, 1 - pct / 100);
  combatant.atk = Math.max(1, Math.round(Number(combatant.atk || 0) * scale));
  combatant.def = Math.max(1, Math.round(Number(combatant.def || 0) * scale));
  combatant.spd = Math.max(1, Math.round(Number(combatant.spd || 0) * scale));
  combatant.baseAtk = Math.max(1, Math.round(Number(combatant.baseAtk ?? combatant.atk ?? 0) * scale));
  combatant.baseDef = Math.max(1, Math.round(Number(combatant.baseDef ?? combatant.def ?? 0) * scale));
  combatant.baseSpd = Math.max(1, Math.round(Number(combatant.baseSpd ?? combatant.spd ?? 0) * scale));
  combatant.maxHp = Math.max(1, Math.round(Number(combatant.maxHp || 1000) * scale));
  combatant.currentHp = combatant.maxHp;
  if (combatant.powerScore !== undefined) {
    combatant.powerScore = Math.max(100, Math.round(Number(combatant.powerScore || 0) * scale));
  }
  return combatant;
}

async function resolveDungeonPlayerInput(userId, combatState, opts = {}) {
  if (opts?.playerProfile) return opts.playerProfile;
  const uid = String(userId || '');
  const db = opts?.db || supabase;
  const snapPct = Math.min(100, Math.max(0, Number(combatState?.discontentPenaltyPct ?? combatState?.discontent_penalty_pct ?? 0)));

  // Enforce locked start-of-run combatant snapshot when available so mid-run loadout swaps cannot exploit dungeon scaling
  if (combatState?.lockedCombatant) {
    const locked = hydrateLockedCombatant(combatState.lockedCombatant);
    if (locked) return locked;
  }

  if ((!_memStore || opts?.db) && db === _supabase && /^[0-9]{15,22}$/.test(uid)) {
    const profile = await getPlayerCombatProfile(uid, db, { forceFresh: true }).catch(() => null);
    const cloned = cloneCompiledCombatant(profile?.compiled);
    if (cloned && Number(cloned.discontent_penalty_pct || 0) === snapPct) {
      return cloned;
    }
    const baseCompiled = await compileCombatant(uid, 'attacker', { ignoreDiscontent: true }).catch(() => null);
    if (baseCompiled) {
      return applyDiscontentSnapshotToCombatant(baseCompiled, snapPct);
    }
    if (cloned) return cloned;
  }

  const pet = PET_BY_TYPE.bach_ho || PET_CATALOG[0];
  const rawSynthetic = {
    user_id: uid || 'dg_player',
    username: 'Tu Sĩ Thử Thách',
    level: 70,
    avatar_frame: 'default',
    pet: {
      name: pet.pet_name,
      pet_type: pet.pet_type,
      rarity: pet.rarity,
      element: pet.element,
      level: 70,
      star: 5,
      atk: Math.max(100, Math.round((combatState.atk || 1500) * 0.25)),
      def: Math.max(80, Math.round((combatState.def || 800) * 0.25)),
      spd: 350,
      base_atk: pet.base_atk,
      base_def: pet.base_def,
      base_spd: pet.base_spd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      bonus_hp: Math.max(500, Math.round((combatState.maxHp || 10000) * 0.5)),
      equipment: {},
    },
  };
  if (snapPct > 0) {
    const compiled = await compileCombatant(rawSynthetic, 'attacker', { ignoreDiscontent: true });
    return applyDiscontentSnapshotToCombatant(compiled, snapPct);
  }
  return rawSynthetic;
}

async function resolveDungeonCombatPair(userId, combatState, enemyCfg, isBoss = false, opts = {}) {
  const rawPlayerIn = await resolveDungeonPlayerInput(userId, combatState, opts);
  const compiledPlayer = await compileCombatant(
    rawPlayerIn?.currentHp !== undefined && rawPlayerIn?.maxHp !== undefined && rawPlayerIn?.petName !== undefined
      ? cloneCompiledCombatant(rawPlayerIn)
      : rawPlayerIn,
    'attacker',
    { ignoreDiscontent: true, skipExplorerCheck: true },
  );
  // Defense-in-depth anti-loadout-swap scaling: enemy ALWAYS scales to max(startSnapshot, livePlayer)
  // so legacy runs or injected stronger loadouts can NEVER face weak-snapshot bosses for a 1-turn clear.
  const snapMaxHp = Math.max(1000, Number(combatState.maxHp || 10000));
  const snapAtk = Math.max(100, Number(combatState.atk || 1500));
  const snapDef = Math.max(50, Number(combatState.def || 800));
  const liveMaxHp = Number(compiledPlayer?.maxHp || 0);
  const liveAtk = Number(compiledPlayer?.baseAtk ?? compiledPlayer?.atk ?? 0);
  const liveDef = Number(compiledPlayer?.baseDef ?? compiledPlayer?.def ?? 0);
  const liveSpd = Number(compiledPlayer?.baseSpd ?? compiledPlayer?.spd ?? 0);
  const swappedUp = liveAtk > snapAtk * 1.15 || liveDef > snapDef * 1.15 || liveMaxHp > snapMaxHp * 1.15;
  const effectiveEnemyStats = {
    maxHp: Math.max(snapMaxHp, liveMaxHp),
    atk: Math.max(snapAtk, liveAtk),
    def: Math.max(snapDef, liveDef),
    spd: swappedUp ? liveSpd : 0,
  };
  const enemyCompiled = await buildCompiledDungeonEnemy(enemyCfg, effectiveEnemyStats, isBoss);
  return { playerIn: compiledPlayer, enemyCompiled };
}

async function buildCompiledDungeonEnemy(enemyCfg, playerStats, isBoss = false) {
  const enemyProfile = buildDungeonEnemyProfile(enemyCfg, playerStats, isBoss);
  const enemyCompiled = await compileCombatant(enemyProfile, 'defender');
  const pRatio = Number(enemyCfg.powerRatio || (isBoss ? 1.08 : 0.78));
  const hRatio = Number(enemyCfg.hpRatio || (isBoss ? 1.3 : 0.9));
  enemyCompiled.atk = Math.max(300, Math.round(Number(playerStats.atk || 1500) * pRatio));
  enemyCompiled.def = Math.max(150, Math.round(Number(playerStats.def || 800) * pRatio));
  enemyCompiled.baseAtk = enemyCompiled.atk;
  enemyCompiled.baseDef = enemyCompiled.def;
  const scaledHp = Math.max(1500, Math.round(Number(playerStats.maxHp || 10000) * hRatio));
  enemyCompiled.maxHp = scaledHp;
  enemyCompiled.currentHp = scaledHp;
  if (Number(playerStats?.spd || 0) > 0) {
    const scaledSpd = Math.max(enemyCompiled.spd, Math.round(Number(playerStats.spd) * (isBoss ? 1.02 : 0.88)));
    enemyCompiled.spd = scaledSpd;
    enemyCompiled.baseSpd = scaledSpd;
  }
  return enemyCompiled;
}

async function reconcileLegacyRunStats(run, userId) {
  if (_memStore || !run || Number(run?.buffs_json?.maxHp || 0) !== 12000) {
    return run;
  }
  const { cp, stats } = await getPlayerCombatProfile(userId, supabase, { forceFresh: true });
  if (stats.hp > 12000) {
    run.buffs_json = {
      ...(run.buffs_json || {}),
      maxHp: stats.hp,
      atk: stats.atk,
      def: stats.def,
      spd: stats.spd || 350,
      crit: stats.crit,
      maxLtCap: computeDungeonLtCap(cp),
    };
    run.player_power = Math.round(cp);
    await supabase
      .from('dungeon_runs')
      .update({
        buffs_json: run.buffs_json,
        player_power: run.player_power,
        updated_at: new Date().toISOString(),
      })
      .eq('id', run.id)
      .eq('status', 'active');
  }
  return run;
}

async function loadDungeonRunById(runId) {
  if (_memStore) {
    return _memStore.runs.find((r) => String(r.id) === String(runId)) || null;
  }
  const { data, error } = await supabase.from('dungeon_runs').select('*').eq('id', runId).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function getDungeonBossPreviewBattle(runId, preloadedRun = null) {
  const run = preloadedRun || (await loadDungeonRunById(runId));
  if (!run) return null;
  await reconcileLegacyRunStats(run, run.user_id);
  const { state, buffs, debuffs, maxHp, currentHp } = unpackRun(run);
  const boss = state.boss || DUNGEON_BOSSES[0];
  const { playerIn, enemyCompiled: bossCompiled } = await resolveDungeonCombatPair(
    run.user_id,
    {
      maxHp,
      atk: buffs.atk || 1500,
      def: buffs.def || 800,
      spd: buffs.spd || 350,
      discontentPenaltyPct: Number(buffs.discontent_penalty_pct || 0),
      lockedCombatant: buffs.lockedCombatant || null,
    },
    boss,
    true,
  );
  return simulateBattle(playerIn, bossCompiled, {
    seed: Number(run.id || 1) * 991 + 12,
    mode: 'dungeon',
    dungeonRules: true,
    playerInitialHp: currentHp,
    playerFloorBuffs: {
      atkMult: (buffs.atkBuff || 0) - (debuffs.atkDebuff || 0),
      defMult: (buffs.defBuff || 0) - (debuffs.defDebuff || 0),
      critAdd: buffs.critBuff || 0,
    },
    applyRewards: false,
    enforceCooldown: false,
    skipExplorerPetCheck: true,
    skipQuestTracking: true,
    skipClanWar: true,
    preRender: false,
    saveBattleLog: false,
    maxTurns: 2,
  });
}

export async function getDungeonBossPreviewBuffer(runId, format = 'webp', options = {}) {
  const fmt = format === 'png' ? 'png' : 'webp';
  const run = options?.run && String(options.run.id) === String(runId)
    ? options.run
    : await loadDungeonRunById(runId);
  if (!run) return null;
  const hpPct = Math.max(0, Math.round(Number(options?.hpPct ?? run.hp_pct ?? 100)));
  const renderRev = typeof getRuntimeConfigRevision === 'function' ? getRuntimeConfigRevision('canvas_render') : 0;
  const cacheKey = `${runId}:${fmt}:hp${hpPct}:rev${renderRev}`;
  if (_bossPreviewBufCache.has(cacheKey)) {
    const hit = _bossPreviewBufCache.get(cacheKey);
    _bossPreviewBufCache.delete(cacheKey);
    _bossPreviewBufCache.set(cacheKey, hit);
    return hit;
  }
  if (_inFlightBossPreviews.has(cacheKey)) {
    return _inFlightBossPreviews.get(cacheKey);
  }
  const task = (async () => {
    const revAtStart = _bossPreviewCacheRev;
    const battleResult = await getDungeonBossPreviewBattle(runId, run);
    if (!battleResult) return null;
    const buf = await renderBattleCardQueued(
      `dungeon_boss_preview:${cacheKey}`,
      battleResult,
      {
        format: fmt,
        renderTarget: 'dungeon_card',
        frame: {
          isFinal: false,
          currentTurn: 0,
          attackerHp: battleResult.initialHp.attacker,
          defenderHp: battleResult.initialHp.defender,
          statusText: 'CHUẨN BỊ CHIẾN',
          turnHeadline: 'TẦNG 12 • TRÙM CUỐI',
          turnLabel: 'Soi trang bị Trùm Cuối trước khi đánh',
        },
      },
    );
    if (buf && _bossPreviewCacheRev === revAtStart) {
      if (_bossPreviewBufCache.has(cacheKey)) {
        _bossPreviewBufCache.delete(cacheKey);
      }
      while (_bossPreviewBufCache.size >= 16) {
        const firstKey = _bossPreviewBufCache.keys().next().value;
        _bossPreviewBufCache.delete(firstKey);
      }
      _bossPreviewBufCache.set(cacheKey, buf);
    }
    return buf;
  })();
  _inFlightBossPreviews.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (_inFlightBossPreviews.get(cacheKey) === task) {
      _inFlightBossPreviews.delete(cacheKey);
    }
  }
}

function resolveDungeonTotalFloors(cfg = getRuntimeConfig('dungeon')) {
  const raw = Number(cfg?.totalFloors ?? DUNGEON_TOTAL_FLOORS);
  if (!Number.isFinite(raw) || raw < 1) return Math.min(12, Number(DUNGEON_TOTAL_FLOORS) || 12);
  return Math.min(12, Math.max(1, Math.floor(raw)));
}

export function clearDungeonPreviewCache() {
  _bossPreviewCacheRev += 1;
  _bossPreviewBufCache.clear();
  _inFlightBossPreviews.clear();
}

function buildFloorResponse(run, extraNote = '', combatMeta = null) {
  const { state, buffs, debuffs, maxHp, currentHp, maxLtCap } = unpackRun(run);
  const hpPct = Math.max(0, Math.round(Number(run.hp_pct ?? 100)));
  const portalEm = em('dungeon_portal', em('su_portal'));
  const atkPct = Math.round(((buffs.atkBuff || 0) - (debuffs.atkDebuff || 0)) * 100);
  const defPct = Math.round(((buffs.defBuff || 0) - (debuffs.defDebuff || 0)) * 100);
  const critPct = Math.round((buffs.critBuff || 0) * 100);

  const cfg = getRuntimeConfig('dungeon');
  const totalFloors = resolveDungeonTotalFloors(cfg);
  const shieldPct = Math.round(Number(cfg.shieldMult ?? 0.5) * 100);
  const maxCpCap = Number(cfg.maxCpLtCap ?? DUNGEON_MAX_CP_LT_CAP);

  if (run.floor >= totalFloors) {
    const boss = state.boss || DUNGEON_BOSSES[0];
    const topText =
      `## ${boss.icon} Tầng ${run.floor}/${totalFloors} — TRÙM CUỐI: ${boss.name}\n` +
      `• **Sinh Lực Còn Lại:** \`${currentHp.toLocaleString('vi-VN')}/${maxHp.toLocaleString('vi-VN')}\` (${hpPct}%)\n` +
      `• **LT Đang Tích Lũy:** \`${Number(run.bag_lt || 0).toLocaleString('vi-VN')}/${maxLtCap.toLocaleString('vi-VN')}\` LT • **Tinh Anh đã hạ:** \`${run.miniboss_kills}\`\n` +
      `• **Luật Bí Cảnh:** Cấm mọi Hax Hồi Máu / Hồi Sinh / Bất Tử • Khiên còn ${shieldPct}%.`;
    const bodyText =
      `${extraNote ? `${extraNote}\n\n` : ''}` +
      `**Trang Bị & Lãnh Địa Trùm Cuối:**\n${formatEnemyLoadoutSummary(boss)}\n\n` +
      `• ${uiEm('ui_sparkle')} [Soi Full HAX Trùm Cuối (Web)](${PUBLIC_BASE_URL}/dungeon/boss-loadout/${run.id})\n` +
      `• Bấm **Khiêu Chiến Trùm Cuối** để đoạt phần thưởng lớn, hoặc **Rút Lui** để bảo toàn 100% LT hiện có.`;
    const previewUrl = `${PUBLIC_BASE_URL}/api/dungeon/boss-preview/${run.id}.webp?hp=${hpPct}`;
    if (!_memStore) {
      void getDungeonBossPreviewBuffer(run.id, 'webp', { run, hpPct }).catch(() => {});
    }

    return {
      success: true,
      status: 'active',
      ui_state: 'boss',
      floor: run.floor,
      isBossFloor: true,
      runId: run.id,
      title: `${boss.icon} Tầng ${run.floor}/${totalFloors} — TRÙM CUỐI: ${boss.name}`,
      description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
      top_text: topText,
      body_text: bodyText,
      thumbnail_url: boss.imageUrl,
      image_url: previewUrl,
      web_log_url: combatMeta?.webLogUrl || '',
      has_web_log: combatMeta?.webLogUrl ? 'true' : 'false',
      canRetreat: true,
      isBoss: true,
    };
  }

  const doors = state.doors || [];
  const doorLines = doors.map((d, i) => `• **Cửa ${i + 1}:** *${d.clue}*`).join('\n');
  const topText =
    `## ${portalEm} Bí Cảnh Cổ Mộ — Tầng ${run.floor}/${totalFloors}\n` +
    `• **Sinh Lực:** \`${currentHp.toLocaleString('vi-VN')}/${maxHp.toLocaleString('vi-VN')}\` (${hpPct}%) • **LT Tích Lũy:** \`${Number(run.bag_lt || 0).toLocaleString('vi-VN')}/${maxLtCap.toLocaleString('vi-VN')}\` LT\n` +
    `• **Tinh Anh đã hạ:** \`${run.miniboss_kills}\` *(Hạ ≥1 mở trần ${maxCpCap.toLocaleString('vi-VN')} LT • ≥3 mở rơi Đạo Tinh/Thẻ F12)*\n` +
    `• **Buff/Debuff:** Công \`${atkPct}%\` • Thủ \`${defPct}%\` • Bạo \`+${critPct}%\``;
  const webNote = combatMeta?.webLogUrl ? `\n• ${uiEm('ui_sparkle')} [Xem Diễn Biến Trận Đấu (Web)](${combatMeta.webLogUrl})` : '';
  const bodyText =
    `${extraNote ? `${extraNote}${webNote}\n\n` : ''}` +
    `**3 Cánh Cửa Phía Trước (Manh Mối Thần Thức):**\n${doorLines}`;

  return {
    success: true,
    status: 'active',
    ui_state: 'doors',
    floor: run.floor,
    isBossFloor: false,
    runId: run.id,
    title: `${portalEm} Bí Cảnh Cổ Mộ — Tầng ${run.floor}/${totalFloors}`,
    description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: combatMeta?.thumbnailUrl || `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
    image_url: combatMeta?.imageUrl || `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
    web_log_url: combatMeta?.webLogUrl || '',
    has_web_log: combatMeta?.webLogUrl ? 'true' : 'false',
    doors,
    canRetreat: true,
  };
}

export async function getDungeonHub(userId, opts = {}) {
  const db = opts?.supabase !== undefined ? opts.supabase : supabase;
  const useDbOpt = opts?.supabase !== undefined ? db : undefined;
  const now = opts?.now instanceof Date ? opts.now : new Date(opts?.now || Date.now());
  const todayKey = getTodayKey(now);
  const [{ runsToday, active }, bonusState] = await Promise.all([
    getRunsTodayAndActive(userId, { db: useDbOpt, todayKey, now }),
    loadDungeonBonusState(userId, todayKey, { db: useDbOpt }),
  ]);
  if (active) {
    await reconcileLegacyRunStats(active, userId);
    return buildFloorResponse(active);
  }
  const cfg = getRuntimeConfig('dungeon');
  const baseDailyLimit = Number(cfg.dailyLimit ?? DUNGEON_DAILY_LIMIT);
  const dailyLimit = baseDailyLimit + bonusState.bonusRunsToday;
  const totalFloors = resolveDungeonTotalFloors(cfg);
  const passiveCap = Number(cfg.passiveLtCap ?? 1500);
  const defeatKeepPct = Math.round(Number(cfg.defeatKeepPct ?? 0.5) * 100);
  const { cp } = await getPlayerCombatProfile(userId, db, { forceFresh: true });
  const ltCap = computeDungeonLtCap(cp);
  const portalEm = em('dungeon_portal', em('su_portal'));
  const remaining = Math.max(0, dailyLimit - runsToday);

  const topText =
    `## ${portalEm} Bí Cảnh Cổ Mộ (/dungeon)\n` +
    `• **Lượt hôm nay:** \`${remaining}/${dailyLimit}\` lượt còn lại${bonusState.bonusRunsToday > 0 ? ` *(gồm +${bonusState.bonusRunsToday} lượt Thẻ Khai Mở Bí Cảnh)*` : ''}\n` +
    `• **Lực Chiến của bạn:** \`${cp.toLocaleString('vi-VN')}\` → Trần thưởng: \`${ltCap.toLocaleString('vi-VN')}\` LT/lượt`;
  const bodyText =
    `• **Cơ chế ${totalFloors} tầng:** Tầng 1–${Math.max(1, totalFloors - 1)} chọn 1/3 cửa theo manh mối (${Math.round(Number(cfg.clueAccurateProb ?? 0.9) * 100)}% chuẩn • ${Math.round(Number(cfg.clueNoisyProb ?? 0.05) * 100)}% nhiễu • ${Math.round(Number(cfg.clueMisleadProb ?? 0.05) * 100)}% bẫy lừa). Hạ Tinh Anh để chạm trần \`${ltCap.toLocaleString('vi-VN')}\` LT; né giao tranh chỉ tích được tối đa \`${passiveCap.toLocaleString('vi-VN')}\` LT.\n` +
    `• **Luật Khắc Nghiệt:** Vô hiệu hóa toàn bộ Hax Hồi Máu / Hồi Sinh / Bất Tử, Khiên còn ${Math.round(Number(cfg.shieldMult ?? 0.5) * 100)}%. Chỉ Rương Buff mới hồi 15–25% HP.\n` +
    `• **Bảo Toàn:** Rút lui giữ **100%** LT & đá; Thua trận giữ **${defeatKeepPct}%** LT & **100%** đá.`;

  return {
    success: true,
    status: 'idle',
    ui_state: remaining > 0 ? 'hub' : 'ended',
    runsToday,
    maxRuns: dailyLimit,
    runsRemaining: remaining,
    bonusRuns: bonusState.bonusRunsToday,
    resetsToday: bonusState.resetsToday,
    title: `${portalEm} Bí Cảnh Cổ Mộ (/dungeon)`,
    description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
    top_text: topText,
    body_text: bodyText,
    thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
    image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
    web_log_url: '',
    has_web_log: 'false',
  };
}

async function checkActivePetStatusForDungeon(uid, db) {
  if (!db || typeof db.from !== 'function') return null;
  let petData = null;
  try {
    const res = await db
      .from('user_pets')
      .select('pet_name, status')
      .eq('user_id', uid)
      .eq('is_active', true)
      .maybeSingle();
    if (res?.error) return null;
    petData = res?.data || null;
  } catch {
    return null;
  }
  if (!petData) return null;
  const st = String(petData.status || '').trim().toLowerCase();
  if (st === 'exploring') {
    const title = 'Linh Thú đang đi Khám Phá';
    const msg = `${uiEm('ui_compass_dir')} Linh Thú chính **${petData.pet_name || 'Linh Thú'}** đang đi **Khám Phá Bản Đồ** (\`/explorer\`), tạm khóa vào **Bí Cảnh Cổ Mộ**! Hãy đổi sang Linh Thú khác bằng \`/linhthu\` hoặc chờ hoàn tất khám phá.`;
    return {
      success: false,
      status: 'blocked',
      ui_state: 'error',
      error: 'PET_BUSY_EXPLORING',
      pet_status: 'exploring',
      title,
      description: msg,
      message: msg,
      top_text: `## ${uiEm('ui_compass_dir')} ${title}`,
      body_text: msg,
      thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      web_log_url: '',
      has_web_log: 'false',
    };
  }
  if (st === 'injured') {
    const title = 'Linh Thú đang Trọng Thương';
    const msg = `${uiEm('ui_heal_band')} Linh Thú chính **${petData.pet_name || 'Linh Thú'}** đang bị **Trọng Thương**, không thể chiến đấu tại **Bí Cảnh Cổ Mộ**! Hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` hoặc đổi Linh Thú khác.`;
    return {
      success: false,
      status: 'blocked',
      ui_state: 'error',
      error: 'PET_INJURED',
      pet_status: 'injured',
      title,
      description: msg,
      message: msg,
      top_text: `## ${uiEm('ui_heal_band')} ${title}`,
      body_text: msg,
      thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      web_log_url: '',
      has_web_log: 'false',
    };
  }
  return null;
}

export async function startDungeonRun(userId, opts = {}) {
  const uid = String(userId || '');
  const db = opts?.supabase !== undefined ? opts.supabase : supabase;
  const useDbOpt = opts?.supabase !== undefined ? db : undefined;
  const now = opts?.now instanceof Date ? opts.now : new Date(opts?.now || Date.now());
  const todayKey = getTodayKey(now);

  return withGlobalUserLock(uid, async () => {
    const [{ runsToday, maxRunNumber, active }, bonusState] = await Promise.all([
      getRunsTodayAndActive(uid, { db: useDbOpt, todayKey, now }),
      loadDungeonBonusState(uid, todayKey, { db: useDbOpt }),
    ]);
    if (active) {
      return buildFloorResponse(active, `${uiEm('ui_sparkle')} Bạn đang có 1 lượt Bí Cảnh chưa hoàn tất!`);
    }
    const cfg = getRuntimeConfig('dungeon');
    const baseDailyLimit = Number(cfg.dailyLimit ?? DUNGEON_DAILY_LIMIT);
    const dailyLimit = baseDailyLimit + bonusState.bonusRunsToday;
    const totalFloors = resolveDungeonTotalFloors(cfg);
    if (runsToday >= dailyLimit) {
      const topText = `## ${em('dungeon_portal', em('su_portal'))} Hết lượt Bí Cảnh hôm nay\n• Bạn đã đi đủ \`${runsToday}/${dailyLimit}\` lượt Bí Cảnh trong ngày.`;
      return {
        success: false,
        status: 'ended',
        ui_state: 'ended',
        runsToday,
        maxRuns: dailyLimit,
        title: 'Hết lượt Bí Cảnh hôm nay',
        description: `Bạn đã đi đủ \`${runsToday}/${dailyLimit}\` lượt Bí Cảnh trong ngày. Hãy quay lại vào ngày mai${bonusState.resetsToday === 0 ? ` hoặc dùng ${em('dungeon_reset_card')} **Thẻ Khai Mở Bí Cảnh**` : ''}!`,
        top_text: topText,
        body_text: 'Hãy quay lại vào ngày mai để tiếp tục chinh phục Bí Cảnh Cổ Mộ!',
        thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        web_log_url: '',
        has_web_log: 'false',
      };
    }

    if (!_memStore || useDbOpt) {
      const petBlock = await checkActivePetStatusForDungeon(uid, db);
      if (petBlock) return petBlock;
    }

    const discState = db === _supabase ? await getActivePetDiscontentState(uid).catch(() => null) : null;
    if (discState?.isStrike) {
      const strikeTitle = 'Linh Thú đang Đình Công (100%)';
      const strikeMsg = `Linh Thú chính **${discState.pet?.pet_name || 'Linh Thú'}** đang **Đình Công (100% Khó Chịu)** vì thiếu tiêu vặt!\n• Hãy vào \`/quanli\` dùng **Bồi Thường Khẩn** để hạ ngay \`100% -> 65%\` trước khi mở Bí Cảnh.`;
      return {
        success: false,
        status: 'blocked',
        ui_state: 'error',
        error: 'PET_DISCONTENT_STRIKE',
        discontent: discState.discontent,
        title: strikeTitle,
        description: strikeMsg,
        top_text: `## ${em('pet_wallet_pouch', uiEm('ui_warn'))} ${strikeTitle}`,
        body_text: strikeMsg,
        thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        web_log_url: '',
        has_web_log: 'false',
      };
    }

    _recentTerminalRunResults.delete(uid);
    const profileRes = await getPlayerCombatProfile(uid, db, { forceFresh: true });
    const { cp, stats } = profileRes;
    const maxLtCap = computeDungeonLtCap(cp);
    const maxHp = Math.max(2000, Number(stats.hp || 10000));
    const doors = generateFloorDoors(1);
    const boss = pickRandom(DUNGEON_BOSSES);
    const snapDiscontentPct = Number(profileRes?.discontent_penalty_pct ?? discState?.penaltyPct ?? 0);
    const lockedCombatant = serializeLockedCombatant(profileRes?.compiled);

    const row = {
      user_id: uid,
      date_key: todayKey,
      run_number: Math.max(runsToday, maxRunNumber) + 1,
      status: 'active',
      floor: 1,
      max_floors: totalFloors,
      hp_pct: 100,
      player_power: Math.round(cp),
      bag_lt: 0,
      bag_items_json: { list: [] },
      buffs_json: {
        maxHp,
        maxLtCap,
        atk: stats.atk || 1500,
        def: stats.def || 800,
        spd: stats.spd || 350,
        crit: stats.crit || 0.18,
        atkBuff: 0,
        defBuff: 0,
        critBuff: 0,
        discontent_penalty_pct: snapDiscontentPct,
        ...(lockedCombatant ? { lockedCombatant } : {}),
      },
      debuffs_json: { atkDebuff: 0, defDebuff: 0 },
      miniboss_kills: 0,
      current_doors_json: { doors, boss },
      last_event_text: 'Khởi hành vào Bí Cảnh Cổ Mộ',
      updated_at: now.toISOString(),
    };

    if (_memStore && !useDbOpt) {
      const created = { id: `mem_${_memStore.runs.length + 1}`, ...row };
      _memStore.runs.push(created);
      return buildFloorResponse(created, `${uiEm('ui_sparkle')} Đã mở cổng Bí Cảnh! Chúc đạo hữu thượng lộ bình an.`);
    }

    const { data, error } = await db.from('dungeon_runs').insert(row).select('*').single();
    if (error) {
      _activeRunCache.delete(uid);
      throw error;
    }
    setActiveRunCache(uid, data, db);
    return buildFloorResponse(data, `${uiEm('ui_sparkle')} Đã mở cổng Bí Cảnh! Chúc đạo hữu thượng lộ bình an.`);
  });
}

function snapshotRunRow(run) {
  return {
    floor: run.floor,
    status: run.status,
    hp_pct: run.hp_pct,
    bag_lt: run.bag_lt,
    bag_items_json: JSON.parse(JSON.stringify(run.bag_items_json || { list: [] })),
    buffs_json: JSON.parse(JSON.stringify(run.buffs_json || {})),
    debuffs_json: JSON.parse(JSON.stringify(run.debuffs_json || {})),
    miniboss_kills: run.miniboss_kills,
    current_doors_json: JSON.parse(JSON.stringify(run.current_doors_json || {})),
    last_event_text: run.last_event_text,
  };
}

async function saveRun(run, opts = {}) {
  const db = opts?.db || supabase;
  if (_memStore && !opts?.db) return;
  const uid = String(run.user_id || '');
  let updQuery = db
    .from('dungeon_runs')
    .update({
      floor: run.floor,
      status: run.status,
      hp_pct: run.hp_pct,
      bag_lt: run.bag_lt,
      bag_items_json: run.bag_items_json,
      buffs_json: run.buffs_json,
      debuffs_json: run.debuffs_json,
      miniboss_kills: run.miniboss_kills,
      current_doors_json: run.current_doors_json,
      last_event_text: run.last_event_text,
      updated_at: new Date().toISOString(),
    })
    .eq('id', run.id)
    .eq('status', 'active');
  if (Number.isFinite(Number(opts?.expectedFloor))) {
    updQuery = updQuery.eq('floor', Number(opts.expectedFloor));
  }
  const { data: updatedRows, error } = await updQuery.select('id');
  if (error) {
    _activeRunCache.delete(uid);
    throw error;
  }
  if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
    _activeRunCache.delete(uid);
    const casErr = new Error('[DungeonService] Lượt Bí Cảnh đã thay đổi hoặc kết thúc ở tiến trình khác.');
    casErr.code = 'DUNGEON_RUN_STALE_OR_ENDED';
    throw casErr;
  }
  setActiveRunCache(uid, run, db);
}

async function finalizeTerminalRun(userId, run, prevSnapshot, grantLt, items = [], opts = {}) {
  const uid = String(userId || '');
  const countWeeklyQuest = opts?.countWeeklyQuest !== false;
  const db = opts?.db || supabase;
  _activeRunCache.delete(uid);
  if (_memStore && !opts?.db) {
    await saveRun(run);
    await grantDungeonRewards(uid, grantLt, items, { countWeeklyQuest });
    return;
  }
  const { data: claimedRows, error: claimErr } = await db
    .from('dungeon_runs')
    .update({
      floor: run.floor,
      status: run.status,
      hp_pct: run.hp_pct,
      bag_lt: run.bag_lt,
      bag_items_json: run.bag_items_json,
      buffs_json: run.buffs_json,
      debuffs_json: run.debuffs_json,
      miniboss_kills: run.miniboss_kills,
      current_doors_json: run.current_doors_json,
      last_event_text: run.last_event_text,
      updated_at: new Date().toISOString(),
    })
    .eq('id', run.id)
    .eq('status', 'active')
    .select('id');
  if (claimErr) {
    _activeRunCache.delete(uid);
    throw claimErr;
  }
  if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
    _activeRunCache.delete(uid);
    throw new Error('[DungeonService] Lượt Bí Cảnh đã kết thúc ở tiến trình khác.');
  }
  _activeRunCache.delete(uid);
  try {
    await grantDungeonRewards(uid, grantLt, items, { countWeeklyQuest, db });
  } catch (grantErr) {
    _activeRunCache.delete(uid);
    await db
      .from('dungeon_runs')
      .update({
        ...prevSnapshot,
        updated_at: new Date().toISOString(),
      })
      .eq('id', run.id)
      .eq('status', run.status);
    throw grantErr;
  }
}

export async function chooseDungeonDoor(userId, doorIdx = 0, options = {}) {
  const uid = String(userId || '');
  if (_inFlightDoorActions.has(uid)) {
    return _inFlightDoorActions.get(uid);
  }
  const task = (async () => withGlobalUserLock(uid, async () => {
    const res = await executeChooseDungeonDoor(userId, doorIdx, options);
    if (res && (res.status === 'cleared' || res.status === 'defeated')) {
      rememberTerminalResult(uid, res);
    }
    return res;
  }))();
  _inFlightDoorActions.set(uid, task);
  try {
    return await task;
  } finally {
    if (_inFlightDoorActions.get(uid) === task) {
      _inFlightDoorActions.delete(uid);
    }
  }
}

async function executeChooseDungeonDoor(userId, doorIdx = 0, options = {}) {
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const now = options.now instanceof Date ? options.now : new Date();
  const db = options?.supabase !== undefined ? options.supabase : supabase;
  const useDbOpt = options?.supabase !== undefined ? db : undefined;
  const todayKey = getTodayKey(now);
  const run = await getActiveRunFast(userId, { db: useDbOpt, todayKey, now });
  if (!run) {
    const recent = getRecentTerminalResult(userId);
    if (recent) return recent;
    return {
      success: false,
      status: 'ended',
      ui_state: 'ended',
      title: 'Chưa vào Bí Cảnh',
      description: 'Hãy bấm **Tiến Vào Bí Cảnh** để bắt đầu lượt mới.',
      top_text: '## Chưa vào Bí Cảnh\n• Bạn hiện chưa có lượt Bí Cảnh đang mở.',
      body_text: 'Gõ lại **/dungeon** để mở Sảnh Bí Cảnh và bắt đầu lượt mới.',
      thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      web_log_url: '',
      has_web_log: 'false',
    };
  }

  if (!_memStore || useDbOpt) {
    const petBlock = await checkActivePetStatusForDungeon(String(userId || ''), db);
    if (petBlock) return petBlock;
  }

  const prevSnapshot = snapshotRunRow(run);
  await reconcileLegacyRunStats(run, userId);
  const { state, buffs, debuffs, maxHp, currentHp, maxLtCap, items } = unpackRun(run);
  const cfg = getRuntimeConfig('dungeon');
  const totalFloors = resolveDungeonTotalFloors(cfg);
  const maxCpCapRef = Number(cfg.maxCpLtCap ?? DUNGEON_MAX_CP_LT_CAP);
  const passiveCapCfg = Number(cfg.passiveLtCap ?? 1500);
  const defeatKeepRate = Number(cfg.defeatKeepPct ?? 0.5);
  const chestStoneChance = Number(cfg.chestStoneChance ?? 0.14);
  const mbBaseScale = Number(cfg.minibossStoneBaseChance ?? 0.24) / 0.24;
  const bossBaseScale = Number(cfg.bossStoneBaseChance ?? 0.48) / 0.48;
  const scaleFactor = maxLtCap / Math.max(1, maxCpCapRef);
  const combatState = {
    maxHp,
    currentHp,
    atk: buffs.atk || 1500,
    def: buffs.def || 800,
    spd: buffs.spd || 350,
    crit: buffs.crit || 0.18,
    atkBuff: (buffs.atkBuff || 0) - (debuffs.atkDebuff || 0),
    defBuff: (buffs.defBuff || 0) - (debuffs.defDebuff || 0),
    critBuff: buffs.critBuff || 0,
    discontentPenaltyPct: Number(buffs.discontent_penalty_pct || 0),
    lockedCombatant: buffs.lockedCombatant || null,
  };

  let combatMeta = null;
  if (run.floor >= totalFloors) {
    const boss = state.boss || DUNGEON_BOSSES[0];
    const { playerIn, enemyCompiled: bossCompiled } = await resolveDungeonCombatPair(
      userId,
      combatState,
      boss,
      true,
      { db, playerProfile: options.playerProfile },
    );
    const battleResult = await simulateBattle(playerIn, bossCompiled, {
      mode: 'dungeon',
      maxTurns: 60,
      defenderWinsOnTimeout: true,
      dungeonRules: true,
      ignoreDiscontent: true,
      playerInitialHp: currentHp,
      playerFloorBuffs: {
        atkMult: combatState.atkBuff,
        defMult: combatState.defBuff,
        critAdd: combatState.critBuff,
      },
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: false,
      saveBattleLog: !_memStore && db === _supabase,
    });
    const won = options.forceBossWon === true
      ? true
      : (battleResult?.winner?.side === 'attacker' || battleResult?.winner?.id === String(userId) || battleResult?.winner?.id === playerIn?.user_id);
    const remHp = Math.max(0, Number(battleResult?.finalHp?.attacker ?? 0));
    const battleId = battleResult?.battleId || '';
    const battleCardUrl = battleId ? `${PUBLIC_BASE_URL}/api/battle/report/${battleId}.webp?q=fast` : boss.imageUrl;
    if (battleId && !_memStore && db === _supabase) {
      void renderBattleCardQueued(`battle:${battleId}:fast:webp`, battleResult, { renderTarget: 'dungeon_card', format: 'webp' })
        .then((buf) => { if (buf) setCachedBattleFrame(battleId, 'fast', buf); })
        .catch(() => {});
    }
    const webLogUrl = battleId ? `${PUBLIC_BASE_URL}/battle/logs/${battleId}` : '';

    if (won) {
      const ltGain = Math.round(randInt(boss.ltBonusMin, boss.ltBonusMax, rng) * scaleFactor);
      const passiveCap = run.miniboss_kills === 0 ? Math.min(maxLtCap, passiveCapCfg) : maxLtCap;
      const nextLt = Math.min(passiveCap, Number(run.bag_lt || 0) + ltGain);
      if (rng() < boss.stoneChance * bossBaseScale) {
        items.push(rng() < 0.55 ? 'enchant_stone' : 'pet_star_stone');
      }
      // Ver 2.0 F12 Mảnh Chân Thần Binh Tinh
      if (rng() < 0.55) {
        items.push('chan_than_binh_manh');
      }
      // Ver 2.7 F12 Hồn Nguyên Đạo Tinh (0.2%/0.35%/0.5% Boss 1/2/3, bắt buộc >= 3 Tinh Anh, tối đa 1/tuần, bảo hiểm 36 lượt)
      let droppedDaoTinh = false;
      let droppedCrossResetCard = null;
      let pendingPityPatch = null;
      if (Number(run.miniboss_kills || 0) >= 3) {
        const bossRate = resolveDungeonDaoTinhNaturalRate(boss.id);
        const weekKey = getVnWeekKey(now);
        const claims = await loadDungeonPityClaims(userId, { db: useDbOpt });
        if (claims.hon_nguyen_weekly_drop_key !== weekKey) {
          const nextPity = Number(claims.hon_nguyen_dungeon_pity || 0) + 1;
          const pityHit = nextPity >= DUNGEON_F12_DAO_TINH_HARD_PITY;
          if (pityHit || rng() < bossRate) {
            items.push('hon_nguyen_dao_tinh');
            droppedDaoTinh = true;
            pendingPityPatch = {
              hon_nguyen_dungeon_pity: 0,
              hon_nguyen_weekly_drop_key: weekKey,
            };
          } else {
            pendingPityPatch = { hon_nguyen_dungeon_pity: nextPity };
          }
        }
        // Ver 2.3 F12 Cross-Mode Reset Card (5.0% 3v3 / 0% Dungeon / 2.5% Tourn)
        const crossRng = typeof options.dropRng === 'function' ? options.dropRng : rng;
        const crossCardId = rollCrossModeResetCard('dungeon_f12', crossRng);
        if (crossCardId) {
          items.push(crossCardId);
          droppedCrossResetCard = crossCardId;
        }
      }
      run.bag_lt = nextLt;
      run.hp_pct = Math.max(1, Math.round((remHp / maxHp) * 100));
      run.status = 'cleared';
      run.bag_items_json = { list: items };
      run.last_event_text = droppedDaoTinh
        ? `Hạ gục Trùm Cuối ${boss.name} (Rơi Hồn Nguyên Đạo Tinh!)`
        : `Hạ gục Trùm Cuối ${boss.name}`;
      await finalizeTerminalRun(userId, run, prevSnapshot, nextLt, items, { countWeeklyQuest: true, db: useDbOpt });
      if (pendingPityPatch) {
        let pitySaved = false;
        for (let attempt = 0; attempt < 2 && !pitySaved; attempt += 1) {
          try {
            await saveDungeonPityClaims(userId, pendingPityPatch, { db: useDbOpt });
            pitySaved = true;
          } catch (pityErr) {
            if (attempt === 1) {
              console.warn('[DungeonService] Post-finalize saveDungeonPityClaims failed:', pityErr?.message || pityErr);
            }
          }
        }
      }

      const crossDropMeta = droppedCrossResetCard ? ALL_CONSUMABLE_BY_ID[droppedCrossResetCard] : null;
      const topText =
        `## ${boss.icon} CHINH PHỤC BÍ CẢNH THÀNH CÔNG!\n` +
        `• Hạ gục **${boss.name}** sau \`${battleResult?.totalTurns || 1}\` hiệp!\n` +
        `• **Tổng Linh Thạch nhận:** \`+${nextLt.toLocaleString('vi-VN')}\` LT *(100%)*`;
      const bodyText =
        `• **Vật phẩm rơi:** ${items.length ? items.map((id) => em(id)).join(' ') + ` (\`${items.length}\` món)` : 'Không có'}\n` +
        (droppedCrossResetCard
          ? `• ${em(droppedCrossResetCard)} **Cơ Duyên F12:** Rớt thêm **+1 ${crossDropMeta?.name || droppedCrossResetCard}** *(trần túi 10)*\n`
          : '') +
        `• **Tinh Anh đã hạ:** \`${run.miniboss_kills}\`\n` +
        `${formatEnemyLoadoutSummary(boss)}` +
        (webLogUrl ? `\n• ${uiEm('ui_sparkle')} [Xem Diễn Biến Trận Đấu (Web)](${webLogUrl})` : '');

      return {
        success: true,
        status: 'cleared',
        ui_state: 'ended',
        battle_id: battleId,
        dropped_reset_card: droppedCrossResetCard,
        title: `${boss.icon} CHINH PHỤC BÍ CẢNH THÀNH CÔNG!`,
        description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
        top_text: topText,
        body_text: bodyText,
        thumbnail_url: boss.imageUrl,
        image_url: battleCardUrl,
        web_log_url: webLogUrl,
        has_web_log: webLogUrl ? 'true' : 'false',
      };
    }

    const keptLt = Math.floor(Number(run.bag_lt || 0) * defeatKeepRate);
    run.hp_pct = 0;
    run.status = 'defeated';
    run.last_event_text = `Bại trận trước ${boss.name}`;
    await finalizeTerminalRun(userId, run, prevSnapshot, keptLt, items, { countWeeklyQuest: true, db: useDbOpt });

    const topText =
      `## ${em('dungeon_trap', em('su_boss_skull'))} BẠI TRẬN TRƯỚC TRÙM CUỐI\n` +
      `• Bạn đã ngã xuống trước **${boss.name}** sau \`${battleResult?.totalTurns || 1}\` hiệp.\n` +
      `• **Bảo toàn ${Math.round(defeatKeepRate * 100)}% LT:** \`+${keptLt.toLocaleString('vi-VN')}\` LT`;
    const bodyText =
      `• **Bảo toàn 100% vật phẩm:** ${items.length ? items.map((id) => em(id)).join(' ') : 'Không có'}\n` +
      `${formatEnemyLoadoutSummary(boss)}` +
      (webLogUrl ? `\n• ${uiEm('ui_sparkle')} [Xem Diễn Biến Trận Đấu (Web)](${webLogUrl})` : '');

    return {
      success: true,
      status: 'defeated',
      ui_state: 'ended',
      battle_id: battleId,
      title: `${em('dungeon_trap', em('su_boss_skull'))} BẠI TRẬN TRƯỚC TRÙM CUỐI`,
      description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
      top_text: topText,
      body_text: bodyText,
      thumbnail_url: boss.imageUrl,
      image_url: battleCardUrl,
      web_log_url: webLogUrl,
      has_web_log: webLogUrl ? 'true' : 'false',
    };
  }

  const doors = state.doors || [];
  const chosen = doors[Math.max(0, Math.min(2, Number(doorIdx || 0)))] || doors[0];
  let eventSummary = '';
  let nextHp = currentHp;

  if (chosen.type === 'chest_buff') {
    const chest = pickRandom(DUNGEON_BUFF_CHESTS, rng);
    const healAmt = Math.round(maxHp * chest.healPct);
    nextHp = Math.min(maxHp, currentHp + healAmt);
    buffs.atkBuff = (buffs.atkBuff || 0) + chest.atkPct;
    buffs.defBuff = (buffs.defBuff || 0) + chest.defPct;
    buffs.critBuff = (buffs.critBuff || 0) + chest.critPct;
    const ltGain = Math.round(randInt(chest.ltMin, chest.ltMax, rng) * scaleFactor);
    const passiveCap = run.miniboss_kills === 0 ? Math.min(maxLtCap, passiveCapCfg) : maxLtCap;
    run.bag_lt = Math.min(passiveCap, Number(run.bag_lt || 0) + ltGain);
    let dropTxt = '';
    if (rng() < chestStoneChance) {
      const stone = rng() < 0.5 ? 'pet_star_stone' : 'enchant_stone';
      items.push(stone);
      dropTxt = ` • Nhặt thêm ${em(stone)}`;
    }
    eventSummary = `${em('dungeon_chest_buff', em('su_chest'))} **${chest.label}:** ${chest.desc} • \`+${ltGain}\` LT${dropTxt}`;
  } else if (chosen.type === 'miniboss') {
    const mb = pickRandom(DUNGEON_MINIBOSSES, rng);
    const { playerIn, enemyCompiled: mbCompiled } = await resolveDungeonCombatPair(
      userId,
      combatState,
      mb,
      false,
      { db, playerProfile: options.playerProfile },
    );
    const battleResult = await simulateBattle(playerIn, mbCompiled, {
      mode: 'dungeon',
      maxTurns: 60,
      defenderWinsOnTimeout: true,
      dungeonRules: true,
      ignoreDiscontent: true,
      playerInitialHp: currentHp,
      playerFloorBuffs: {
        atkMult: combatState.atkBuff,
        defMult: combatState.defBuff,
        critAdd: combatState.critBuff,
      },
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: false,
      saveBattleLog: !_memStore && db === _supabase,
    });
    const won = battleResult?.winner?.side === 'attacker' || battleResult?.winner?.id === String(userId) || battleResult?.winner?.id === playerIn?.user_id;
    const remHp = Math.max(0, Number(battleResult?.finalHp?.attacker ?? 0));
    const battleId = battleResult?.battleId || '';
    const battleCardUrl = battleId ? `${PUBLIC_BASE_URL}/api/battle/report/${battleId}.webp?q=fast` : mb.imageUrl;
    if (battleId && !_memStore && db === _supabase) {
      void renderBattleCardQueued(`battle:${battleId}:fast:webp`, battleResult, { renderTarget: 'dungeon_card', format: 'webp' })
        .then((buf) => { if (buf) setCachedBattleFrame(battleId, 'fast', buf); })
        .catch(() => {});
    }
    const webLogUrl = battleId ? `${PUBLIC_BASE_URL}/battle/logs/${battleId}` : '';

    if (!won) {
      const keptLt = Math.floor(Number(run.bag_lt || 0) * defeatKeepRate);
      run.hp_pct = 0;
      run.status = 'defeated';
      run.bag_items_json = { list: items };
      run.last_event_text = `Bại trận trước ${mb.name}`;
      await finalizeTerminalRun(userId, run, prevSnapshot, keptLt, items, { countWeeklyQuest: true, db: useDbOpt });
      const topText =
        `## ${mb.icon} BẠI TRẬN TRƯỚC TINH ANH ${mb.name.toUpperCase()}\n` +
        `• Bạn đã kiệt sức tại Tầng ${run.floor} sau \`${battleResult?.totalTurns || 1}\` hiệp.\n` +
        `• **Bảo toàn ${Math.round(defeatKeepRate * 100)}% LT:** \`+${keptLt.toLocaleString('vi-VN')}\` LT`;
      const bodyText =
        `• **Bảo toàn 100% vật phẩm:** ${items.length ? items.map((id) => em(id)).join(' ') : 'Không có'}\n` +
        `${formatEnemyLoadoutSummary(mb)}` +
        (webLogUrl ? `\n• ${uiEm('ui_sparkle')} [Xem Diễn Biến Trận Đấu (Web)](${webLogUrl})` : '');
      return {
        success: true,
        status: 'defeated',
        ui_state: 'ended',
        battle_id: battleId,
        title: `${mb.icon} BẠI TRẬN TRƯỚC TINH ANH ${mb.name.toUpperCase()}`,
        description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
        top_text: topText,
        body_text: bodyText,
        thumbnail_url: mb.imageUrl,
        image_url: battleCardUrl,
        web_log_url: webLogUrl,
        has_web_log: webLogUrl ? 'true' : 'false',
      };
    }
    run.miniboss_kills += 1;
    nextHp = Math.max(1, remHp);
    const dmgTaken = Math.max(0, currentHp - nextHp);
    const ltGain = Math.round(randInt(mb.ltBonusMin, mb.ltBonusMax, rng) * scaleFactor);
    run.bag_lt = Math.min(maxLtCap, Number(run.bag_lt || 0) + ltGain);
    let dropTxt = '';
    if (rng() < mb.stoneChance * mbBaseScale) {
      const stone = rng() < 0.5 ? 'enchant_stone' : 'pet_star_stone';
      items.push(stone);
      dropTxt = ` • Rơi ${em(stone)}`;
    }
    eventSummary = `${mb.icon} Hạ gục Tinh Anh **${mb.name}** (${battleResult?.totalTurns || 1} hiệp, mất \`${dmgTaken.toLocaleString('vi-VN')}\` HP) → \`+${ltGain}\` LT${dropTxt}`;
    combatMeta = { imageUrl: battleCardUrl, webLogUrl, thumbnailUrl: mb.imageUrl };
  } else if (chosen.type === 'npc') {
    const npc = pickRandom(DUNGEON_NPC_EVENTS, rng);
    const hpCost = Math.round(maxHp * npc.hpCostPct);
    nextHp = Math.max(1, currentHp - hpCost);
    debuffs.atkDebuff = (debuffs.atkDebuff || 0) + (npc.atkDebuffPct || 0);
    debuffs.defDebuff = (debuffs.defDebuff || 0) + (npc.defDebuffPct || 0);
    const ltGain = Math.round(randInt(npc.ltMin, npc.ltMax, rng) * scaleFactor);
    const passiveCap = run.miniboss_kills === 0 ? Math.min(maxLtCap, passiveCapCfg) : maxLtCap;
    run.bag_lt = Math.min(passiveCap, Number(run.bag_lt || 0) + ltGain);
    eventSummary = `${em('dungeon_merchant_npc', em('su_merchant'))} **${npc.label}:** ${npc.desc} • \`+${ltGain}\` LT`;
  } else {
    const trap = pickRandom(DUNGEON_TRAPS, rng);
    const hpCost = Math.round(maxHp * trap.hpCostPct);
    nextHp = Math.max(1, currentHp - hpCost);
    debuffs.atkDebuff = (debuffs.atkDebuff || 0) + (trap.atkDebuffPct || 0);
    debuffs.defDebuff = (debuffs.defDebuff || 0) + (trap.defDebuffPct || 0);
    const ltGain = Math.round(randInt(trap.ltMin, trap.ltMax, rng) * scaleFactor);
    const passiveCap = run.miniboss_kills === 0 ? Math.min(maxLtCap, passiveCapCfg) : maxLtCap;
    run.bag_lt = Math.min(passiveCap, Number(run.bag_lt || 0) + ltGain);
    eventSummary = `${em('dungeon_trap', em('su_warning'))} **${trap.label}:** ${trap.desc} • \`+${ltGain}\` LT`;
  }

  // Ver 2.0: Tầng 8–12 (trước Boss) có tỷ lệ rơi Mảnh Chân Thần Binh Tinh
  if (run.floor >= 8 && run.floor < totalFloors) {
    const manhChance = chosen.type === 'miniboss' ? 0.32 : 0.16;
    if (rng() < manhChance) {
      items.push('chan_than_binh_manh');
      eventSummary = `${eventSummary} • Rơi ${em('chan_than_binh_manh', em('chaos_essence_shard'))} **Mảnh Chân Thần Binh Tinh**`;
    }
  }

  run.floor += 1;
  run.hp_pct = Math.max(1, Math.min(100, Math.round((nextHp / maxHp) * 100)));
  run.buffs_json = buffs;
  run.debuffs_json = debuffs;
  run.bag_items_json = { list: items };
  run.last_event_text = eventSummary;
  if (run.floor < totalFloors) {
    state.doors = generateFloorDoors(run.floor, rng);
  }
  run.current_doors_json = state;
  await saveRun(run, { db: useDbOpt, expectedFloor: prevSnapshot.floor });
  return buildFloorResponse(run, eventSummary, combatMeta);
}

export async function retreatDungeonRun(userId, opts = {}) {
  const uid = String(userId || '');
  const db = opts?.supabase !== undefined ? opts.supabase : supabase;
  const useDbOpt = opts?.supabase !== undefined ? db : undefined;
  const now = opts?.now instanceof Date ? opts.now : new Date(opts?.now || Date.now());
  const todayKey = getTodayKey(now);

  return withGlobalUserLock(uid, async () => {
    const run = await getActiveRunFast(uid, { db: useDbOpt, todayKey, now, forceFresh: true });
    if (!run) {
      const recent = getRecentTerminalResult(uid);
      if (recent) return recent;
      return {
        success: false,
        status: 'ended',
        ui_state: 'ended',
        title: 'Không có lượt đang chạy',
        description: 'Bạn hiện không ở trong Bí Cảnh.',
        top_text: '## Không có lượt đang chạy\n• Bạn hiện không ở trong Bí Cảnh.',
        body_text: 'Gõ lại **/dungeon** để mở Sảnh Bí Cảnh và bắt đầu lượt mới.',
        thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        web_log_url: '',
        has_web_log: 'false',
      };
    }
    if (!_memStore || useDbOpt) {
    const petBlock = await checkActivePetStatusForDungeon(String(userId || ''), db);
    if (petBlock) return petBlock;
  }

  const prevSnapshot = snapshotRunRow(run);
    const { items } = unpackRun(run);
    // Anti-exploit: rút lui ngay F1/F2 khi chưa hạ Tinh Anh (>=1) và chưa tới Tầng >=3 KHÔNG tính Hợp Đồng Tuần
    const countWeeklyQuest = Number(run.miniboss_kills || 0) >= 1 || Number(run.floor || 1) >= 3;
    run.status = 'retreated';
    run.last_event_text = 'Rút lui an toàn';
    await finalizeTerminalRun(uid, run, prevSnapshot, run.bag_lt, items, { countWeeklyQuest, db: useDbOpt });

    const totalFloors = resolveDungeonTotalFloors();
    const questNote = countWeeklyQuest
      ? ''
      : `\n• *Lưu ý:* Rút lui trước **Tầng 3** và chưa hạ Tinh Anh nào nên chưa tính tiến độ Hợp Đồng Tuần.`;
    const topText =
      `## ${em('dungeon_portal', em('su_portal'))} RÚT LUI AN TOÀN KHỎI BÍ CẢNH\n` +
      `• Dừng chân tại Tầng ${Math.min(Number(run.floor || 1), totalFloors)}/${totalFloors} và bảo toàn **100%** chiến lợi phẩm.`;
    const bodyText =
      `• **Linh Thạch nhận:** \`+${Number(run.bag_lt || 0).toLocaleString('vi-VN')}\` LT\n` +
      `• **Vật phẩm nhận:** ${items.length ? items.map((id) => em(id)).join(' ') : 'Không có'}\n` +
      `• Gõ lại **/dungeon** để mở Sảnh Bí Cảnh.${questNote}`;

    return rememberTerminalResult(uid, {
      success: true,
      status: 'retreated',
      ui_state: 'ended',
      weekly_quest_counted: countWeeklyQuest,
      title: `${em('dungeon_portal', em('su_portal'))} RÚT LUI AN TOÀN KHỎI BÍ CẢNH`,
      description: `${topText.replace(/^## [^\n]+\n/, '')}\n\n${bodyText}`,
      top_text: topText,
      body_text: bodyText,
      thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
      web_log_url: '',
      has_web_log: 'false',
    });
  });
}

/**
 * Dùng 1 Thẻ Khai Mở Bí Cảnh (dungeon_reset_card) để cộng +1 lượt /dungeon hôm nay.
 * Anti-exploit:
 * - Tối đa 1 thẻ/ngày (00:00 UTC+7).
 * - TUYỆT ĐỐI KHÔNG xóa dòng dungeon_runs (tránh lỗi 23505 UNIQUE (user_id, date_key, run_number));
 *   chỉ ghi user_quests.dungeon_bonus_runs / dungeon_bonus_date / dungeon_resets_today.
 * - Chặn khi đang có lượt Bí Cảnh active hoặc khi hôm nay chưa đi lượt nào (runsToday === 0).
 * - Hoàn thẻ nguyên tử nếu ghi DB thất bại.
 */
export async function useDungeonResetCard(userId, opts = {}) {
  const cardIcon = em('dungeon_reset_card');
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{15,22}$/.test(cleanId)) {
    const msg = 'ID người dùng không hợp lệ.';
    return {
      success: false,
      status: 400,
      error: 'INVALID_USER_ID',
      title: `${cardIcon} THẺ KHAI MỞ BÍ CẢNH`,
      description: msg,
      message: msg,
    };
  }
  const db = opts?.supabase !== undefined ? opts.supabase : supabase;
  const useDbOpt = opts?.supabase !== undefined ? db : undefined;
  const isMem = Boolean(_memStore && !useDbOpt);
  if (!isMem && (!db || typeof db.from !== 'function')) {
    const msg = 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.';
    return {
      success: false,
      status: 503,
      error: 'DB_UNAVAILABLE',
      title: `${cardIcon} THẺ KHAI MỞ BÍ CẢNH`,
      description: msg,
      message: msg,
    };
  }

  const now = opts?.now instanceof Date ? opts.now : new Date(opts?.now || Date.now());
  const todayKey = getTodayKey(now);
  const cfg = getRuntimeConfig('dungeon');
  const baseDailyLimit = Number(cfg.dailyLimit ?? DUNGEON_DAILY_LIMIT);

  return withGlobalUserLock(cleanId, async () => {
    if (!isMem) {
      const { data: uRow, error: uErr } = await db
        .from('users')
        .select('user_id')
        .eq('user_id', cleanId)
        .maybeSingle();
      if (uErr) {
        return {
          success: false,
          status: 500,
          error: 'DB_READ_FAILED',
          title: `${uiEm('ui_warn')} LỖI HỆ THỐNG`,
          description: 'Không thể kiểm tra hồ sơ tu sĩ lúc này.',
          message: 'Không thể kiểm tra hồ sơ tu sĩ lúc này.',
        };
      }
      if (!uRow) {
        return {
          success: false,
          status: 404,
          error: 'USER_NOT_FOUND',
          title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
          description: 'Không tìm thấy hồ sơ tu sĩ.',
          message: 'Không tìm thấy hồ sơ tu sĩ.',
        };
      }
    } else if (!_memStore.users.get(cleanId)) {
      return {
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
        description: 'Không tìm thấy hồ sơ tu sĩ.',
        message: 'Không tìm thấy hồ sơ tu sĩ.',
      };
    }

    const [{ runsToday, active }, bonusState] = await Promise.all([
      getRunsTodayAndActive(cleanId, { db: useDbOpt, todayKey, now }),
      loadDungeonBonusState(cleanId, todayKey, { db: useDbOpt }),
    ]);

    if (active && active.status === 'active') {
      const msg = `${cardIcon} Bạn đang có 1 lượt **Bí Cảnh Cổ Mộ** đang chạy ở Tầng **${active.floor || 1}**! Hãy hoàn tất hoặc rút lui trước khi dùng Thẻ Khai Mở Bí Cảnh *(chưa tiêu hao thẻ)*.`;
      return {
        success: false,
        status: 400,
        error: 'DUNGEON_RUN_ACTIVE',
        active_run_id: active.id || null,
        title: `${cardIcon} ĐANG TRONG BÍ CẢNH`,
        description: msg,
        message: msg,
      };
    }

    if (bonusState.resetsToday >= 1) {
      const msg = `${cardIcon} Hôm nay bạn đã dùng tối đa **${bonusState.resetsToday}/1 Thẻ Khai Mở Bí Cảnh** rồi *(đặt lại lúc \`00:00 UTC+7\`, chưa tiêu hao thẻ)*!`;
      return {
        success: false,
        status: 400,
        error: 'DAILY_RESET_LIMIT_REACHED',
        dungeon_resets_today: bonusState.resetsToday,
        dungeon_bonus_date: todayKey,
        title: `${cardIcon} ĐẠT GIỚI HẠN RESET HÔM NAY`,
        description: msg,
        message: msg,
      };
    }

    if (runsToday <= 0) {
      const msg = `${cardIcon} Hôm nay bạn chưa đi lượt **Bí Cảnh Cổ Mộ** nào (\`0/${baseDailyLimit + bonusState.bonusRunsToday}\`), không cần dùng Thẻ Khai Mở Bí Cảnh *(chưa tiêu hao thẻ)*!`;
      return {
        success: false,
        status: 400,
        error: 'NO_RUNS_USED_TODAY',
        runs_today: 0,
        max_runs: baseDailyLimit + bonusState.bonusRunsToday,
        title: `${cardIcon} CHƯA ĐI BÍ CẢNH HÔM NAY`,
        description: msg,
        message: msg,
      };
    }

    let remainingCards = 0;
    if (isMem) {
      const k = `${cleanId}:dungeon_reset_card`;
      const curCards = Number(_memStore.inventory.get(k) || 0);
      if (curCards < 1) {
        const msg = `${cardIcon} Bạn chưa có **Thẻ Khai Mở Bí Cảnh** trong túi! Hãy săn rớt chéo từ \`/explorer\`, \`/cauca\`, \`/Tournament\`, Tháp Đơn F500+, Tam Thú Thần Tháp, Hợp Đồng Tuần hoặc Sinh Hoạt.`;
        return {
          success: false,
          status: 400,
          error: 'NO_RESET_CARD',
          title: `${cardIcon} CHƯA CÓ THẺ KHAI MỞ BÍ CẢNH`,
          description: msg,
          message: msg,
        };
      }
      remainingCards = curCards - 1;
      if (remainingCards <= 0) _memStore.inventory.delete(k);
      else _memStore.inventory.set(k, remainingCards);

      const prevQ = _memStore.quests.get(cleanId) || { user_id: cleanId };
      _memStore.quests.set(cleanId, {
        ...prevQ,
        dungeon_bonus_runs: bonusState.bonusRunsToday + 1,
        dungeon_bonus_date: todayKey,
        dungeon_resets_today: bonusState.resetsToday + 1,
      });
    } else {
      const cardDed = await adjustInventoryQtyAtomic(cleanId, 'dungeon_reset_card', 'consumable', -1, null, { client: db });
      if (!cardDed.ok) {
        const isMissing = cardDed.error === 'INSUFFICIENT_QTY';
        const msg = isMissing
          ? `${cardIcon} Bạn chưa có **Thẻ Khai Mở Bí Cảnh** trong túi! Hãy săn rớt chéo từ \`/explorer\`, \`/cauca\`, \`/Tournament\`, Tháp Đơn F500+, Tam Thú Thần Tháp, Hợp Đồng Tuần hoặc Sinh Hoạt.`
          : 'Không thể kiểm tra Thẻ Khai Mở Bí Cảnh lúc này.';
        return {
          success: false,
          status: isMissing ? 400 : 500,
          error: isMissing ? 'NO_RESET_CARD' : (cardDed.error || 'INVENTORY_ERROR'),
          title: `${cardIcon} CHƯA CÓ THẺ KHAI MỞ BÍ CẢNH`,
          description: msg,
          message: msg,
        };
      }
      remainingCards = cardDed.newQty;

      const nextBonus = bonusState.bonusRunsToday + 1;
      const nextResets = bonusState.resetsToday + 1;
      const nowIso = now.toISOString();
      let dbErr = null;
      let casConflict = false;
      try {
        if (bonusState.rowExists) {
          let qUpd = db
            .from('user_quests')
            .update({
              dungeon_bonus_runs: nextBonus,
              dungeon_bonus_date: todayKey,
              dungeon_resets_today: nextResets,
              updated_at: nowIso,
            })
            .eq('user_id', cleanId);
          if (bonusState.rawBonusDate === null || bonusState.rawBonusDate === undefined) {
            if (typeof qUpd.is === 'function') qUpd = qUpd.is('dungeon_bonus_date', null);
          } else {
            qUpd = qUpd.eq('dungeon_bonus_date', bonusState.rawBonusDate);
          }
          if (bonusState.rawResetsToday === null || bonusState.rawResetsToday === undefined) {
            if (typeof qUpd.is === 'function') qUpd = qUpd.is('dungeon_resets_today', null);
          } else {
            qUpd = qUpd.eq('dungeon_resets_today', Number(bonusState.rawResetsToday));
          }
          const qWrite = await qUpd.select('user_id');
          dbErr = qWrite?.error || null;
          if (!dbErr && (!Array.isArray(qWrite?.data) || qWrite.data.length === 0)) {
            casConflict = true;
          }
        } else {
          const qWrite = await db
            .from('user_quests')
            .insert({
              user_id: cleanId,
              quest_date: todayKey,
              dungeon_bonus_runs: nextBonus,
              dungeon_bonus_date: todayKey,
              dungeon_resets_today: nextResets,
              updated_at: nowIso,
            })
            .select('user_id');
          if (qWrite?.error?.code === '23505') {
            casConflict = true;
          } else {
            dbErr = qWrite?.error || null;
            if (!dbErr && (!Array.isArray(qWrite?.data) || qWrite.data.length === 0)) {
              casConflict = true;
            }
          }
        }
      } catch (ex) {
        dbErr = ex;
      }

      if (casConflict) {
        await adjustInventoryQtyAtomic(cleanId, 'dungeon_reset_card', 'consumable', 1, null, { client: db }).catch(() => {});
        const conflictMsg = `${cardIcon} Hôm nay bạn đã dùng tối đa **1/1 Thẻ Khai Mở Bí Cảnh** trên tiến trình khác *(đã tự động hoàn lại **1× Thẻ Khai Mở Bí Cảnh**)*.`;
        return {
          success: false,
          status: 400,
          error: 'DAILY_RESET_LIMIT_REACHED',
          rolled_back: true,
          title: `${cardIcon} ĐẠT GIỚI HẠN RESET HÔM NAY`,
          description: conflictMsg,
          message: conflictMsg,
        };
      }

      if (dbErr) {
        await adjustInventoryQtyAtomic(cleanId, 'dungeon_reset_card', 'consumable', 1, null, { client: db }).catch(() => {});
        const errMsg = `${cardIcon} Không thể cộng lượt Bí Cảnh lúc này *(đã tự động hoàn lại **1× Thẻ Khai Mở Bí Cảnh**)*.`;
        return {
          success: false,
          status: 500,
          error: 'DUNGEON_RESET_FAILED',
          rolled_back: true,
          detail: dbErr?.message || 'RESET_FAILED',
          title: `${uiEm('ui_warn')} LỖI RESET BÍ CẢNH`,
          description: errMsg,
          message: errMsg,
        };
      }
      invalidateInventoryCache(cleanId);
    }

    const nextBonusRuns = bonusState.bonusRunsToday + 1;
    const nextResetsToday = bonusState.resetsToday + 1;
    const newMaxRuns = baseDailyLimit + nextBonusRuns;
    const newRemaining = Math.max(0, newMaxRuns - runsToday);
    const desc = [
      `• ${cardIcon} Đã tiêu hao **1× Thẻ Khai Mở Bí Cảnh**!`,
      `• ${em('dungeon_portal', em('su_portal'))} Cộng ngay **+1 lượt** Bí Cảnh Cổ Mộ hôm nay *(Còn lại: **${newRemaining}/${newMaxRuns}** lượt • Đã reset \`${nextResetsToday}/1\` lần/ngày)*.`,
      `• **Thẻ còn lại trong túi:** \`×${remainingCards}\``,
    ].join('\n');

    return {
      success: true,
      status: 200,
      item_id: 'dungeon_reset_card',
      runs_today: runsToday,
      max_runs: newMaxRuns,
      runs_remaining: newRemaining,
      dungeon_bonus_runs: nextBonusRuns,
      dungeon_bonus_date: todayKey,
      dungeon_resets_today: nextResetsToday,
      remaining_cards: remainingCards,
      title: `${cardIcon} KHAI MỞ BÍ CẢNH THÀNH CÔNG!`,
      description: desc,
      message: desc,
      image_url: publicAssetUrl('assets/items/dungeon_reset_card.webp'),
      color: '#10b981',
    };
  });
}
