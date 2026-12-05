import { supabase } from '../config/supabase.js';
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
  PET_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
} from '../data/catalog.js';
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
  };
}

async function loadDungeonPityClaims(userId) {
  const uid = String(userId);
  if (_memStore) {
    return _memStore.pityClaims.get(uid) || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
  }
  const { data, error } = await supabase
    .from('v20_pity_claims')
    .select('hon_nguyen_dungeon_pity, hon_nguyen_weekly_drop_key')
    .eq('user_id', uid)
    .maybeSingle();
  if (error) {
    throw new Error(`[DungeonService:loadDungeonPityClaims] ${error.message || JSON.stringify(error)}`);
  }
  return data || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
}

async function saveDungeonPityClaims(userId, patch) {
  const uid = String(userId);
  if (_memStore) {
    const prev = _memStore.pityClaims.get(uid) || { hon_nguyen_dungeon_pity: 0, hon_nguyen_weekly_drop_key: null };
    _memStore.pityClaims.set(uid, { ...prev, ...patch });
    return;
  }
  const { error } = await supabase
    .from('v20_pity_claims')
    .upsert({ user_id: uid, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) {
    throw new Error(`[DungeonService:saveDungeonPityClaims] ${error.message || JSON.stringify(error)}`);
  }
}

function getTodayKey() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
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

async function getPlayerCombatProfile(userId) {
  const uid = String(userId);
  if (_memStore) {
    const cp = _memStore.combatPowerByUser.get(uid) ?? 120000;
    const stats = _memStore.statsByUser.get(uid) || {
      hp: Math.round(8000 + cp * 0.25),
      atk: Math.round(1200 + cp * 0.06),
      def: Math.round(700 + cp * 0.04),
      crit: 0.22,
    };
    return { cp, stats };
  }
  const now = Date.now();
  const cached = _playerProfileCache.get(uid);
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }
  const compiled = await compileCombatant(uid, 'attacker').catch(() => null);
  const s = compiled?.stats || compiled || {};
  const stats = {
    hp: Number(s.maxHp || s.max_hp || s.hp || 12000),
    atk: Number(s.atk || 1800),
    def: Number(s.def || 900),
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
  if (_playerProfileCache.size >= 64) {
    const firstKey = _playerProfileCache.keys().next().value;
    _playerProfileCache.delete(firstKey);
  }
  _playerProfileCache.set(uid, { value, expiresAt: now + PLAYER_PROFILE_CACHE_TTL_MS });
  return value;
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

async function grantDungeonRewards(userId, ltAmount, items = []) {
  const uid = String(userId);
  const lt = Math.max(0, Math.round(Number(ltAmount || 0)));
  if (_memStore) {
    const u = _memStore.users.get(uid) || { user_id: uid, linh_thach: 0 };
    u.linh_thach = Number(u.linh_thach || 0) + lt;
    _memStore.users.set(uid, u);
    for (const itemId of items) {
      const k = `${uid}:${itemId}`;
      _memStore.inventory.set(k, (_memStore.inventory.get(k) || 0) + 1);
    }
    return;
  }

  const itemCounts = new Map();
  for (const itemId of items) {
    itemCounts.set(itemId, (itemCounts.get(itemId) || 0) + 1);
  }

  const qRes = await supabase.from('user_quests').select('weekly_dungeon_explorer_done').eq('user_id', uid).maybeSingle();
  if (qRes?.error) {
    throw new Error(`[DungeonService:grantDungeonRewards:read] ${qRes.error.message || JSON.stringify(qRes.error)}`);
  }

  let grantedLt = 0;
  const grantedItems = [];
  const rollbackGrants = async () => {
    for (let i = grantedItems.length - 1; i >= 0; i -= 1) {
      const entry = grantedItems[i];
      await adjustInventoryQtyAtomic(uid, entry.itemId, 'consumable', -entry.count).catch(() => {});
    }
    if (grantedItems.length > 0) {
      invalidateInventoryCache(uid);
    }
    if (grantedLt > 0) {
      await adjustUserLinhThachAtomic(uid, -grantedLt).catch(() => {});
    }
  };

  if (lt > 0) {
    const ltRes = await adjustUserLinhThachAtomic(uid, lt);
    if (!ltRes?.ok) {
      throw new Error(`[DungeonService:grantDungeonRewards:lt] ${ltRes?.error?.message || ltRes?.error || 'ATOMIC_LT_FAILED'}`);
    }
    grantedLt = lt;
  }

  for (const [itemId, count] of itemCounts.entries()) {
    const invRes = await adjustInventoryQtyAtomic(uid, itemId, 'consumable', count);
    if (!invRes?.ok) {
      await rollbackGrants();
      throw new Error(`[DungeonService:grantDungeonRewards:item] ${invRes?.error?.message || invRes?.error || 'ATOMIC_INV_FAILED'}`);
    }
    grantedItems.push({ itemId, count });
  }

  if (qRes?.data) {
    const { error: qErr } = await supabase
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

function setActiveRunCache(userId, run) {
  const uid = String(userId || '');
  if (!uid || _memStore) return;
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

async function getActiveRunFast(userId) {
  const uid = String(userId || '');
  if (_memStore) {
    const today = getTodayKey();
    const todayRuns = _memStore.runs.filter((r) => r.user_id === uid && r.date_key === today);
    return todayRuns.find((r) => r.status === 'active') || _memStore.runs.find((r) => r.user_id === uid && r.status === 'active') || null;
  }
  const cached = _activeRunCache.get(uid);
  if (cached && Date.now() < cached.expiresAt && cached.run?.status === 'active') {
    _activeRunCache.delete(uid);
    _activeRunCache.set(uid, cached);
    return cached.run;
  }
  const { data: activeList, error } = await supabase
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
  setActiveRunCache(uid, active);
  return active;
}

async function getRunsTodayAndActive(userId) {
  const uid = String(userId);
  const today = getTodayKey();
  if (_memStore) {
    const todayRuns = _memStore.runs.filter((r) => r.user_id === uid && r.date_key === today);
    const active = todayRuns.find((r) => r.status === 'active') || _memStore.runs.find((r) => r.user_id === uid && r.status === 'active') || null;
    return { runsToday: todayRuns.length, active };
  }
  const [todayRes, activeRes] = await Promise.all([
    supabase.from('dungeon_runs').select('id').eq('user_id', uid).eq('date_key', today),
    supabase.from('dungeon_runs').select('*').eq('user_id', uid).eq('status', 'active').order('updated_at', { ascending: false }).limit(1),
  ]);
  if (todayRes.error) throw todayRes.error;
  if (activeRes.error) {
    _activeRunCache.delete(uid);
    throw activeRes.error;
  }
  const active = activeRes.data?.[0] || null;
  setActiveRunCache(uid, active);
  return { runsToday: todayRes.data?.length || 0, active };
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

async function resolveDungeonPlayerInput(userId, combatState) {
  const uid = String(userId || '');
  const snapPct = Math.min(100, Math.max(0, Number(combatState?.discontentPenaltyPct ?? combatState?.discontent_penalty_pct ?? 0)));

  if (!_memStore && /^[0-9]{15,22}$/.test(uid)) {
    const profile = await getPlayerCombatProfile(uid).catch(() => null);
    const cloned = cloneCompiledCombatant(profile?.compiled);
    if (cloned && Number(cloned.discontent_penalty_pct || 0) === snapPct) {
      return cloned;
    }
    const baseCompiled = await compileCombatant(uid, 'attacker', { ignoreDiscontent: true }).catch(() => null);
    if (baseCompiled) {
      return applyDiscontentSnapshotToCombatant(baseCompiled, snapPct);
    }
    if (cloned) return cloned;
    return uid;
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
  return enemyCompiled;
}

async function reconcileLegacyRunStats(run, userId) {
  if (_memStore || !run || Number(run?.buffs_json?.maxHp || 0) !== 12000) {
    return run;
  }
  const { cp, stats } = await getPlayerCombatProfile(userId);
  if (stats.hp > 12000) {
    run.buffs_json = {
      ...(run.buffs_json || {}),
      maxHp: stats.hp,
      atk: stats.atk,
      def: stats.def,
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
      .eq('id', run.id);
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
  const playerIn = await resolveDungeonPlayerInput(run.user_id, { maxHp, atk: buffs.atk, def: buffs.def });
  const bossCompiled = await buildCompiledDungeonEnemy(boss, { maxHp, atk: buffs.atk || 1500, def: buffs.def || 800 }, true);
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
    `• **Tinh Anh đã hạ:** \`${run.miniboss_kills}\` *(Hạ 3–4 Tinh Anh để mở trần ${maxCpCap.toLocaleString('vi-VN')} LT)*\n` +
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

export async function getDungeonHub(userId) {
  const { runsToday, active } = await getRunsTodayAndActive(userId);
  if (active) {
    await reconcileLegacyRunStats(active, userId);
    return buildFloorResponse(active);
  }
  const cfg = getRuntimeConfig('dungeon');
  const dailyLimit = Number(cfg.dailyLimit ?? DUNGEON_DAILY_LIMIT);
  const totalFloors = resolveDungeonTotalFloors(cfg);
  const passiveCap = Number(cfg.passiveLtCap ?? 2000);
  const defeatKeepPct = Math.round(Number(cfg.defeatKeepPct ?? 0.5) * 100);
  const { cp } = await getPlayerCombatProfile(userId);
  const ltCap = computeDungeonLtCap(cp);
  const portalEm = em('dungeon_portal', em('su_portal'));
  const remaining = Math.max(0, dailyLimit - runsToday);

  const topText =
    `## ${portalEm} Bí Cảnh Cổ Mộ (/dungeon)\n` +
    `• **Lượt hôm nay:** \`${remaining}/${dailyLimit}\` lượt còn lại\n` +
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

export async function startDungeonRun(userId) {
  const uid = String(userId || '');
  return withGlobalUserLock(uid, async () => {
    const { runsToday, active } = await getRunsTodayAndActive(uid);
    if (active) {
      return buildFloorResponse(active, `${uiEm('ui_sparkle')} Bạn đang có 1 lượt Bí Cảnh chưa hoàn tất!`);
    }
    const cfg = getRuntimeConfig('dungeon');
    const dailyLimit = Number(cfg.dailyLimit ?? DUNGEON_DAILY_LIMIT);
    const totalFloors = resolveDungeonTotalFloors(cfg);
    if (runsToday >= dailyLimit) {
      const topText = `## ${em('dungeon_portal', em('su_portal'))} Hết lượt Bí Cảnh hôm nay\n• Bạn đã đi đủ \`${dailyLimit}/${dailyLimit}\` lượt Bí Cảnh trong ngày.`;
      return {
        success: false,
        status: 'ended',
        ui_state: 'ended',
        title: 'Hết lượt Bí Cảnh hôm nay',
        description: `Bạn đã đi đủ \`${dailyLimit}/${dailyLimit}\` lượt Bí Cảnh trong ngày. Hãy quay lại vào ngày mai!`,
        top_text: topText,
        body_text: 'Hãy quay lại vào ngày mai để tiếp tục chinh phục Bí Cảnh Cổ Mộ!',
        thumbnail_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        image_url: `${V19_CDN_BASE}/banner_dungeon_hall.webp`,
        web_log_url: '',
        has_web_log: 'false',
      };
    }

    const discState = await getActivePetDiscontentState(uid).catch(() => null);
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
    const profileRes = await getPlayerCombatProfile(uid);
    const { cp, stats } = profileRes;
    const maxLtCap = computeDungeonLtCap(cp);
    const maxHp = Math.max(2000, Number(stats.hp || 10000));
    const doors = generateFloorDoors(1);
    const boss = pickRandom(DUNGEON_BOSSES);
    const snapDiscontentPct = Number(profileRes?.discontent_penalty_pct ?? discState?.penaltyPct ?? 0);

    const row = {
      user_id: uid,
      date_key: getTodayKey(),
      run_number: runsToday + 1,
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
        crit: stats.crit || 0.18,
        atkBuff: 0,
        defBuff: 0,
        critBuff: 0,
        discontent_penalty_pct: snapDiscontentPct,
      },
      debuffs_json: { atkDebuff: 0, defDebuff: 0 },
      miniboss_kills: 0,
      current_doors_json: { doors, boss },
      last_event_text: 'Khởi hành vào Bí Cảnh Cổ Mộ',
      updated_at: new Date().toISOString(),
    };

    if (_memStore) {
      const created = { id: `mem_${_memStore.runs.length + 1}`, ...row };
      _memStore.runs.push(created);
      return buildFloorResponse(created, `${uiEm('ui_sparkle')} Đã mở cổng Bí Cảnh! Chúc đạo hữu thượng lộ bình an.`);
    }

    const { data, error } = await supabase.from('dungeon_runs').insert(row).select('*').single();
    if (error) {
      _activeRunCache.delete(uid);
      throw error;
    }
    setActiveRunCache(uid, data);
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

async function saveRun(run) {
  if (_memStore) return;
  const uid = String(run.user_id || '');
  const { error } = await supabase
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
    .eq('id', run.id);
  if (error) {
    _activeRunCache.delete(uid);
    throw error;
  }
  setActiveRunCache(uid, run);
}

async function finalizeTerminalRun(userId, run, prevSnapshot, grantLt, items = []) {
  const uid = String(userId || '');
  if (_memStore) {
    await saveRun(run);
    await grantDungeonRewards(uid, grantLt, items);
    return;
  }
  const { data: claimedRows, error: claimErr } = await supabase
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
  setActiveRunCache(uid, run);
  try {
    await grantDungeonRewards(uid, grantLt, items);
  } catch (grantErr) {
    _activeRunCache.delete(uid);
    await supabase
      .from('dungeon_runs')
      .update({
        ...prevSnapshot,
        updated_at: new Date().toISOString(),
      })
      .eq('id', run.id);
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
  const run = await getActiveRunFast(userId);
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

  const prevSnapshot = snapshotRunRow(run);
  await reconcileLegacyRunStats(run, userId);
  const { state, buffs, debuffs, maxHp, currentHp, maxLtCap, items } = unpackRun(run);
  const cfg = getRuntimeConfig('dungeon');
  const totalFloors = resolveDungeonTotalFloors(cfg);
  const maxCpCapRef = Number(cfg.maxCpLtCap ?? DUNGEON_MAX_CP_LT_CAP);
  const passiveCapCfg = Number(cfg.passiveLtCap ?? 2000);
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
    crit: buffs.crit || 0.18,
    atkBuff: (buffs.atkBuff || 0) - (debuffs.atkDebuff || 0),
    defBuff: (buffs.defBuff || 0) - (debuffs.defDebuff || 0),
    critBuff: buffs.critBuff || 0,
    discontentPenaltyPct: Number(buffs.discontent_penalty_pct || 0),
  };

  let combatMeta = null;
  if (run.floor >= totalFloors) {
    const boss = state.boss || DUNGEON_BOSSES[0];
    const playerIn = await resolveDungeonPlayerInput(userId, combatState);
    const bossCompiled = await buildCompiledDungeonEnemy(boss, combatState, true);
    const battleResult = await simulateBattle(playerIn, bossCompiled, {
      mode: 'dungeon',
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
      saveBattleLog: !_memStore,
    });
    const won = options.forceBossWon === true
      ? true
      : (battleResult?.winner?.side === 'attacker' || battleResult?.winner?.id === String(userId) || battleResult?.winner?.id === playerIn?.user_id);
    const remHp = Math.max(0, Number(battleResult?.finalHp?.attacker ?? 0));
    const battleId = battleResult?.battleId || '';
    const battleCardUrl = battleId ? `${PUBLIC_BASE_URL}/api/battle/report/${battleId}.webp?q=fast` : boss.imageUrl;
    if (battleId && !_memStore) {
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
      // Ver 2.0 F12 Hồn Nguyên Đạo Tinh (3%/4%/5% Boss 1/2/3, bắt buộc >= 3 Tinh Anh, tối đa 1/tuần, bảo hiểm 15 lượt)
      let droppedDaoTinh = false;
      if (Number(run.miniboss_kills || 0) >= 3) {
        const bossRate = boss.id === 'dg_boss_3' ? 0.05 : boss.id === 'dg_boss_2' ? 0.04 : 0.03;
        const weekKey = getVnWeekKey(now);
        const claims = await loadDungeonPityClaims(userId);
        if (claims.hon_nguyen_weekly_drop_key !== weekKey) {
          const nextPity = Number(claims.hon_nguyen_dungeon_pity || 0) + 1;
          const pityHit = nextPity >= 15;
          if (pityHit || rng() < bossRate) {
            items.push('hon_nguyen_dao_tinh');
            droppedDaoTinh = true;
            await saveDungeonPityClaims(userId, {
              hon_nguyen_dungeon_pity: 0,
              hon_nguyen_weekly_drop_key: weekKey,
            });
          } else {
            await saveDungeonPityClaims(userId, { hon_nguyen_dungeon_pity: nextPity });
          }
        }
      }
      run.bag_lt = nextLt;
      run.hp_pct = Math.max(1, Math.round((remHp / maxHp) * 100));
      run.status = 'cleared';
      run.bag_items_json = { list: items };
      run.last_event_text = droppedDaoTinh
        ? `Hạ gục Trùm Cuối ${boss.name} (Rơi Hồn Nguyên Đạo Tinh!)`
        : `Hạ gục Trùm Cuối ${boss.name}`;
      await finalizeTerminalRun(userId, run, prevSnapshot, nextLt, items);

      const topText =
        `## ${boss.icon} CHINH PHỤC BÍ CẢNH THÀNH CÔNG!\n` +
        `• Hạ gục **${boss.name}** sau \`${battleResult?.totalTurns || 1}\` hiệp!\n` +
        `• **Tổng Linh Thạch nhận:** \`+${nextLt.toLocaleString('vi-VN')}\` LT *(100%)*`;
      const bodyText =
        `• **Vật phẩm rơi:** ${items.length ? items.map((id) => em(id)).join(' ') + ` (\`${items.length}\` đá)` : 'Không có'}\n` +
        `• **Tinh Anh đã hạ:** \`${run.miniboss_kills}\`\n` +
        `${formatEnemyLoadoutSummary(boss)}` +
        (webLogUrl ? `\n• ${uiEm('ui_sparkle')} [Xem Diễn Biến Trận Đấu (Web)](${webLogUrl})` : '');

      return {
        success: true,
        status: 'cleared',
        ui_state: 'ended',
        battle_id: battleId,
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
    await finalizeTerminalRun(userId, run, prevSnapshot, keptLt, items);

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
    const playerIn = await resolveDungeonPlayerInput(userId, combatState);
    const mbCompiled = await buildCompiledDungeonEnemy(mb, combatState, false);
    const battleResult = await simulateBattle(playerIn, mbCompiled, {
      mode: 'dungeon',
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
      saveBattleLog: !_memStore,
    });
    const won = battleResult?.winner?.side === 'attacker' || battleResult?.winner?.id === String(userId) || battleResult?.winner?.id === playerIn?.user_id;
    const remHp = Math.max(0, Number(battleResult?.finalHp?.attacker ?? 0));
    const battleId = battleResult?.battleId || '';
    const battleCardUrl = battleId ? `${PUBLIC_BASE_URL}/api/battle/report/${battleId}.webp?q=fast` : mb.imageUrl;
    if (battleId && !_memStore) {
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
      await finalizeTerminalRun(userId, run, prevSnapshot, keptLt, items);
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
  await saveRun(run);
  return buildFloorResponse(run, eventSummary, combatMeta);
}

export async function retreatDungeonRun(userId) {
  const uid = String(userId || '');
  return withGlobalUserLock(uid, async () => {
    const run = await getActiveRunFast(uid);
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
    const prevSnapshot = snapshotRunRow(run);
    const { items } = unpackRun(run);
    run.status = 'retreated';
    run.last_event_text = 'Rút lui an toàn';
    await finalizeTerminalRun(uid, run, prevSnapshot, run.bag_lt, items);

    const totalFloors = resolveDungeonTotalFloors();
    const topText =
      `## ${em('dungeon_portal', em('su_portal'))} RÚT LUI AN TOÀN KHỎI BÍ CẢNH\n` +
      `• Dừng chân tại Tầng ${Math.min(Number(run.floor || 1), totalFloors)}/${totalFloors} và bảo toàn **100%** chiến lợi phẩm.`;
    const bodyText =
      `• **Linh Thạch nhận:** \`+${Number(run.bag_lt || 0).toLocaleString('vi-VN')}\` LT\n` +
      `• **Vật phẩm nhận:** ${items.length ? items.map((id) => em(id)).join(' ') : 'Không có'}\n` +
      `• Gõ lại **/dungeon** để mở Sảnh Bí Cảnh.`;

    return rememberTerminalResult(uid, {
      success: true,
      status: 'retreated',
      ui_state: 'ended',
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
