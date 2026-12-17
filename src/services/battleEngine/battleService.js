import crypto from 'crypto';
import { compileCombatant } from './statsCompiler.js';
import { getElementalAdvantage } from './elementalMatrix.js';
import {
  PUBLIC_BASE_URL,
  PET_CATALOG,
  EQUIPMENT_CATALOG,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_EQUIP_EVOLUTIONS,
  upgradeHonNguyenUltimateDef,
  isSignatureRelicItem,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
  computePhapTuongEffects,
  getPhapTuongIconMeta,
  resolvePetLinhNguyenTierKey,
} from '../../data/catalog.js';
import { em, tierEmoji, petEmoji, itemEmoji, domainEmoji, domainElementEmoji, senseEmoji, realmEmojiById, phapTuongEmoji, uiEm } from '../../config/emojiHelper.js';
import {
  initDomainBattleState,
  processTurnDomainPhase,
  computeEffectiveDomainEnergy,
  isVampireHuyetVucSide,
  applyVampireDomainVeinBurn,
  syncVampireModeShockState,
  syncDomainModifiersAndMaxHp,
} from './domainEngine.js';
import { isVampirePetType } from '../../data/v30VampireCatalog.js';
import { getCombatantV13HaxList } from './v13HaxRegistry.js';
import { supabase as _supabase } from '../../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForBattle(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import { withGlobalUserLock } from '../../utils/userMutex.js';
import { adjustUserLinhThachAtomic } from '../../utils/atomicLedger.js';
import { recordClanWarScore } from '../clanService.js';
import { trackQuestActivity } from '../questService.js';
import { applyAllSourceLtBonus, grantCombatBondPoints } from '../petBondService.js';
import { getActivePetDiscontentState } from '../quanliService.js';
import {
  BATTLE_LOG_TTL_MS,
  getCachedTurnBuffer,
  setCachedTurnBuffer,
  saveBattleLogRecord,
  loadBattleLogRecord,
} from './battleLogStore.js';
import {
  renderExpiredBattleLogHtml,
  renderInteractiveBattleLogPage,
  renderPreBattleLoadoutPage,
  stripDiscordTagsToHtml,
} from './webBattleLogHtml.js';
import {
  SUBSTEP_LABELS,
  cleanInlineMarkdown,
  dedupeNoteList,
  splitFlatTagsToSubSteps,
  createTurnChronoCollector,
} from './battleLogFormatter.js';

function getVietnamDateKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + 7 * 3600 * 1000);
  return vnTime.toISOString().slice(0, 10);
}
import { ensureUserInitialized, getProfileData } from '../profileService.js';
import { getUserBusyExplorationAssets } from '../explorerService.js';
import { renderBattleCard } from '../../canvas/battleRenderer.js';
import { withCanvasRenderSlot } from '../../canvas/drawUtils.js';
import {
  triggerBattleStart,
  triggerTurnStart,
  triggerAttackPhase,
  evaluateTargetDodgePhase,
  triggerDamageReceived,
  applyPostShieldReflect,
  triggerPostDamage,
  triggerLethalInterception,
  resolveLethalForUnits,
  triggerHaxTurnEnd,
  hasHax,
  hasPet,
  hasItem,
  hasFirstStrikePriority,
  applyHeal,
  getEffectiveCombatSpd,
  getConvertedBonusAtk,
  shouldTriggerExtraStrike,
  getTrueDamageResistPct,
  computeEffectiveDefPiercePct,
  computeEffectiveShieldPiercePct,
  clampSubStrikeDefPierce,
  clampSubStrikeShieldPierce,
  isCombatantImmortal,
  tickEndOfTurnImmortality,
  tickEndOfTurnAntiEffects,
  getHaxProcMultiplier,
  absorbDamageWithShield,
  clearDodgeAtkSteals,
} from './haxEngine.js';
import {
  getTierRank,
  getGenesisSkillMeta,
  getLaw2OffensiveSuppression,
  guardGenesisIncomingHpChange,
  resetTurnGenesisBudgets,
  initGenesisBattleState,
  triggerGenesisBattleStart,
  triggerGenesisPreAttack,
  triggerGenesisTurnEnd,
  consumeGenesisExtraHits,
  getGenesisFirstStrikeTier,
  getGenesisAntiPierceCut,
  hasGenesisActiveUnit,
} from './genesisEngine.js';
import { applySuddenDeathTurnEnd } from './suddenDeathEngine.js';

export function resolveBattleWinnerIsAttacker(attacker, defender, opts = {}) {
  if (attacker.currentHp > 0 && defender.currentHp <= 0) return true;
  if (defender.currentHp > 0 && attacker.currentHp <= 0) return false;
  if (attacker.currentHp <= 0 && defender.currentHp <= 0) {
    if (opts?.suddenDeathResult?.mutualWipe === true && opts?.suddenDeathResult?.winnerSide) {
      return opts.suddenDeathResult.winnerSide === 'A';
    }
    return false;
  }
  if (opts?.defenderWinsOnTimeout === true) return false;
  const atkGenRank = hasGenesisActiveUnit([attacker], opts) ? getTierRank(attacker) : 0;
  const defGenRank = hasGenesisActiveUnit([defender], opts) ? getTierRank(defender) : 0;
  if (atkGenRank !== defGenRank) return atkGenRank > defGenRank;
  const useInitDenominator = Boolean(opts?.suddenDeathResult?.triggered);
  const atkMax = Math.max(1, (useInitDenominator ? attacker.initialMaxHp : attacker.maxHp) || attacker.maxHp || 1);
  const defMax = Math.max(1, (useInitDenominator ? defender.initialMaxHp : defender.maxHp) || defender.maxHp || 1);
  const atkPct = attacker.currentHp / atkMax;
  const defPct = defender.currentHp / defMax;
  return atkPct >= defPct;
}

function applyUnitSynergyPreBattle(units = []) {
  for (const u of units) {
    if (!u) continue;
    const synDefPierce = Number(u.synergyBonuses?.defPiercePct || 0);
    if (!u._synergyDefPierceApplied && synDefPierce > 0) {
      u.setBonus = {
        ...(u.setBonus || { active: false, statBonusPct: 0, defPiercePct: 0, bonusStartingLinhMach: 0 }),
        defPiercePct: Math.min(85, Number(u.setBonus?.defPiercePct || 0) + synDefPierce),
      };
      u._synergyDefPierceApplied = true;
    }
  }
}

function applyUnitSynergyGenesisBonus(units = []) {
  for (const u of units) {
    if (!u) continue;
    const haxBonusPct = Number(u.synergyBonuses?.haxBonusPct || 0);
    if (haxBonusPct > 0 && u.state?.genesis && !u.state.genesis._synergyHaxBonusApplied) {
      u.state.genesis.haxProcBonus = Number(u.state.genesis.haxProcBonus || 0) + (haxBonusPct / 100);
      u.state.genesis._synergyHaxBonusApplied = true;
    }
  }
}

function applyUnitSynergyStartShields(units = [], { fastMode = false } = {}) {
  const events = [];
  for (const u of units) {
    if (!u) continue;
    const startShieldPct = Number(u.synergyBonuses?.startShieldPct || 0);
    if (startShieldPct > 0 && !(u.state?.antiShieldTurns > 0)) {
      const bonusShield = Math.max(1, Math.round((u.maxHp || u.initialMaxHp || 0) * (startShieldPct / 100)));
      u.shield = Number(u.shield || 0) + bonusShield;
      if (!fastMode) {
        const label = u.synergyBonuses?.label || 'Cộng Hưởng Chủng Tộc';
        events.push({
          actor: u.id,
          skill: `[${label}] Nhận +${bonusShield.toLocaleString('vi-VN')} Khiên (${startShieldPct}% HP)`,
        });
      }
    }
  }
  return events;
}
import {
  tickUltimateTurn,
  recordUltimateCombatMetrics,
  tryTriggerUltimate,
  tryTriggerSignatureRelicUltimates,
} from './ultimateEngine.js';

export const PVP_DAILY_LT_LIMIT = 15;
export const PVP_PER_TARGET_DAILY_LIMIT = 2;
export const PVP_DEF_PER_ATTACKER_DAILY_LIMIT = 1;
export const PVP_DEF_DAILY_WIN_LIMIT = 5;
export const PVP_ATK_MIN_TARGET_POWER_RATIO = 0.40;
export const PVP_DEF_MIN_ATTACKER_POWER_RATIO = 0.65;
export const PVE_FREE_DAILY_LT_LIMIT = 25;
export const BATTLE_WIN_LT = 45;
export const BATTLE_WIN_LT_MIN = 40;
export const BATTLE_WIN_LT_MAX = 50;
export const BATTLE_LOSS_LT = 5;

function rollBattleWinLt() {
  return BATTLE_WIN_LT_MIN + Math.floor(Math.random() * (BATTLE_WIN_LT_MAX - BATTLE_WIN_LT_MIN + 1));
}
export const BATTLE_COOLDOWN_MS = 15000;

const BATTLE_CACHE_MAX = 30;
const BATTLE_CACHE_TTL_MS = BATTLE_LOG_TTL_MS;
const battleReportCache = new Map();
const latestBattleByChannel = new Map();
const latestBattleByUser = new Map();
const battleCooldowns = new Map();

export { withCanvasRenderSlot };

export function renderBattleCardQueued(dedupKey, battleResult, options = {}) {
  return withCanvasRenderSlot(dedupKey, () => renderBattleCard(battleResult, options));
}

export function checkBattleCooldown(userId, nowMs = Date.now()) {
  const uid = String(userId || '').replace(/[<@!>]/g, '').trim();
  if (!uid) return { blocked: false, waitSeconds: 0, remainingMs: 0 };
  const lastAt = battleCooldowns.get(uid) || 0;
  const elapsed = nowMs - lastAt;
  if (lastAt > 0 && elapsed < BATTLE_COOLDOWN_MS) {
    const remainingMs = BATTLE_COOLDOWN_MS - elapsed;
    return {
      blocked: true,
      waitSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      remainingMs,
    };
  }
  return { blocked: false, waitSeconds: 0, remainingMs: 0 };
}

export function markBattleCooldown(userId, nowMs = Date.now()) {
  const uid = String(userId || '').replace(/[<@!>]/g, '').trim();
  if (!uid) return;
  battleCooldowns.delete(uid);
  battleCooldowns.set(uid, nowMs);
  if (battleCooldowns.size > 500) {
    const cutoff = nowMs - BATTLE_COOLDOWN_MS * 2;
    for (const [k, ts] of battleCooldowns.entries()) {
      if (ts < cutoff) battleCooldowns.delete(k);
    }
    trimIndexMap(battleCooldowns, 500);
  }
}

function trimIndexMap(map, maxSize) {
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function cacheBattleReport(battleId, result, extra = {}) {
  if (!battleId || !result) return;
  if (battleReportCache.has(battleId)) battleReportCache.delete(battleId);
  while (battleReportCache.size >= BATTLE_CACHE_MAX) {
    const oldestKey = battleReportCache.keys().next().value;
    if (!oldestKey) break;
    battleReportCache.delete(oldestKey);
  }
  const now = Date.now();
  const expiresAtMs = Number(result.expiresAtMs) || (now + BATTLE_CACHE_TTL_MS);
  battleReportCache.set(battleId, {
    result,
    framesMeta: extra.framesMeta || result.framesMeta || [],
    frameBuffers: extra.frameBuffers || new Map(),
    createdAt: now,
    expiresAtMs,
  });

  if (extra.channelId) {
    latestBattleByChannel.delete(extra.channelId);
    latestBattleByChannel.set(extra.channelId, battleId);
    trimIndexMap(latestBattleByChannel, 200);
  }
  for (const uid of [extra.attackerId, extra.defenderId]) {
    if (uid && /^[0-9]{17,20}$/.test(String(uid))) {
      const sUid = String(uid);
      latestBattleByUser.delete(sUid);
      latestBattleByUser.set(sUid, battleId);
    }
  }
  trimIndexMap(latestBattleByUser, 300);
}

function getCacheEntry(battleId) {
  if (!battleId || !battleReportCache.has(battleId)) return null;
  const entry = battleReportCache.get(battleId);
  const expMs = Number(entry.expiresAtMs) || (entry.createdAt + BATTLE_CACHE_TTL_MS);
  if (Date.now() > expMs) {
    battleReportCache.delete(battleId);
    return null;
  }
  return entry;
}

export function getCachedBattleReport(battleId) {
  return getCacheEntry(battleId)?.result || null;
}

export async function loadBattleReport(battleId) {
  return getCacheEntry(battleId)?.result || await loadBattleLogRecord({ battleId, battleKind: '1v1' });
}

export function getCachedBattleFrame(battleId, frameIndex) {
  const entry = getCacheEntry(battleId);
  const ram = entry?.frameBuffers?.get(Number(frameIndex));
  if (ram) return ram;
  return getCachedTurnBuffer(battleId, `frame:${frameIndex}`);
}

export function setCachedBattleFrame(battleId, frameIndex, buffer, ttlMs = null) {
  const entry = getCacheEntry(battleId);
  if (entry && buffer) entry.frameBuffers.set(Number(frameIndex), buffer);
  if (buffer) {
    const entryExp = Number(entry?.expiresAtMs || entry?.result?.expiresAtMs || 0);
    const derivedTtl = ttlMs !== null && ttlMs !== undefined
      ? Math.max(60_000, Number(ttlMs) || BATTLE_LOG_TTL_MS)
      : (entryExp > 0 ? Math.max(60_000, entryExp - Date.now()) : BATTLE_LOG_TTL_MS);
    setCachedTurnBuffer(battleId, `frame:${frameIndex}`, buffer, derivedTtl);
  }
}

export function getBattleFrameMeta(battleId, frameIndex, cachedReport = null) {
  const entry = getCacheEntry(battleId);
  const metaList = entry?.framesMeta || cachedReport?.framesMeta || [];
  const idx = Number(frameIndex);
  return metaList.find((f) => f.index === idx) || null;
}

export async function getBattleLogPayload({ battleId, channelId, userId } = {}) {
  const cleanId = battleId && !/^\{/.test(String(battleId)) ? String(battleId).trim() : null;
  let r = cleanId ? getCacheEntry(cleanId)?.result : null;
  if (!r) {
    r = await loadBattleLogRecord({ battleId: cleanId, channelId, userId, battleKind: '1v1' });
  }

  if (!r) {
    return {
      success: true,
      found: false,
      battleId: null,
      webLogUrl: `${PUBLIC_BASE_URL}/api/battle/logs/expired/view`,
      title: `${em('su_wiki_scroll')} NHẬT KÝ TRẬN ĐẤU`,
      description: 'Nhật ký trận đấu này đã quá hạn lưu trữ (tối đa 6 giờ) hoặc không tồn tại. Hãy dùng `/battle` để mở trận đấu mới!',
      footer: '',
    };
  }

  const bid = r.battleId || cleanId;
  return {
    success: true,
    found: true,
    battleId: bid,
    webLogUrl: r.webLogUrl || `${PUBLIC_BASE_URL}/api/battle/logs/${bid}/view`,
    title: `${em('su_wiki_scroll')} NHẬT KÝ TRẬN ĐẤU • ${r.winner.name} VS ${r.loser.name}`,
    description: r.fullBattleLog || r.discordReport || r.summary,
    footer: '',
  };
}

function buildFrameFromTurnSnapshot(r, snap) {
  const atkHp = snap?.hpBars?.[0]?.hp ?? r.finalHp?.attacker ?? 0;
  const defHp = snap?.hpBars?.[1]?.hp ?? r.finalHp?.defender ?? 0;
  const isFinal = Boolean(snap?.isFinal) || Number(snap?.turn) >= Number(r.turnCount || 1);
  return {
    index: Number(snap?.turn || 0),
    scale: 0.9,
    isFinal,
    currentTurn: Number(snap?.turn || 0),
    totalTurns: Number(r.turnCount || 1),
    turnLabel: Number(snap?.turn || 0) === 0
      ? 'KHAI TRẬN • CHUẨN BỊ XUẤT CHIÊU'
      : isFinal
        ? `HIỆP ${snap.turn} • KẾT THÚC`
        : `HIỆP ${snap.turn} / ${r.turnCount}`,
    attackerHp: atkHp,
    defenderHp: defHp,
    domainAtkEnergy: snap?.domainAtkEnergy,
    domainDefEnergy: snap?.domainDefEnergy,
  };
}

export async function renderSingleBattleTurnOnDemand(battleId, rawTurn) {
  const cleanId = String(battleId || '').trim();
  const r = await loadBattleReport(cleanId);
  if (!r) return null;

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [{ turn: Number(r.turnCount || 1), isFinal: true, hpBars: [{ hp: r.finalHp?.attacker ?? 0 }, { hp: r.finalHp?.defender ?? 0 }] }];

  const targetTurn = Math.max(0, Math.min(Number(r.turnCount || 1), Number(rawTurn) || 0));
  const cacheKey = `turn:${targetTurn}`;
  const hit = getCachedTurnBuffer(cleanId, cacheKey);
  if (hit) return hit;

  const snap = snaps.find((s) => Number(s.turn) === targetTurn) || snaps[snaps.length - 1];
  const frameObj = buildFrameFromTurnSnapshot(r, snap);
  const buf = await renderBattleCardQueued(`battle:${cleanId}:${cacheKey}:webp`, r, {
    renderTarget: 'battle_mid',
    format: 'webp',
    frame: frameObj,
  });
  if (buf) {
    const remTtlMs = r.expiresAtMs ? Math.max(60_000, Number(r.expiresAtMs) - Date.now()) : BATTLE_LOG_TTL_MS;
    setCachedTurnBuffer(cleanId, cacheKey, buf, remTtlMs);
  }
  return buf;
}

export async function renderAllBattleTurnsOnDemand(battleId) {
  const cleanId = String(battleId || '').trim();
  const r = await loadBattleReport(cleanId);
  if (!r) return { success: false, found: false, rendered_count: 0, urls: [] };

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [{ turn: Number(r.turnCount || 1), isFinal: true }];

  const urls = [];
  for (const snap of snaps) {
    const t = Number(snap.turn || 0);
    await renderSingleBattleTurnOnDemand(cleanId, t);
    urls.push(`/api/battle/logs/${encodeURIComponent(cleanId)}/turn/${t}.webp`);
  }
  return {
    success: true,
    found: true,
    battle_id: cleanId,
    rendered_count: urls.length,
    total_turns: Number(r.turnCount || 1),
    urls,
  };
}

export function clearBattleReportCache() {
  for (const entry of battleReportCache.values()) {
    entry?.frameBuffers?.clear?.();
  }
  battleReportCache.clear();
}

export function getBattleCacheStats() {
  return {
    reports: battleReportCache.size,
    limit: BATTLE_CACHE_MAX,
  };
}

function resolveCombatantDomainMeta(c, domSummarySide = null) {
  const dl = c?.domainLoadout || {};
  const rawDom = dl.domain || (domSummarySide?.domainId ? DOMAIN_BY_ID[domSummarySide.domainId] : null);
  const dom = rawDom?.domain_id ? (DOMAIN_BY_ID[rawDom.domain_id] || rawDom) : rawDom;
  if (!dom) return null;

  const rawSense = dl.sense || (domSummarySide?.senseId ? DIVINE_SENSE_BY_ID[domSummarySide.senseId] : null)
    || (domSummarySide?.senseName ? Object.values(DIVINE_SENSE_BY_ID).find((x) => x.name === domSummarySide.senseName) : null);
  const sense = rawSense?.sense_id ? (DIVINE_SENSE_BY_ID[rawSense.sense_id] || rawSense) : rawSense;

  const rawRealm = dl.realm || (domSummarySide?.realmId ? DIVINE_REALM_BY_ID[domSummarySide.realmId] : null)
    || (domSummarySide?.realmName ? Object.values(DIVINE_REALM_BY_ID).find((x) => x.name === domSummarySide.realmName) : null);
  const realm = rawRealm?.realm_id ? (DIVINE_REALM_BY_ID[rawRealm.realm_id] || rawRealm) : rawRealm;

  const energyInfo = computeEffectiveDomainEnergy({
    domain: dom,
    sense,
    equipment: c?.equipment,
    setBonus: c?.setBonus,
    signatureSetBonus: c?.signatureSetBonus,
  });
  const lm = energyInfo.isInfinite ? '∞ Linh Mạch' : `${energyInfo.totalEnergy} Linh Mạch`;

  return {
    iconTag: domainEmoji(dom.domain_id, em('su_realm_star')),
    name: dom.name,
    elementTag: domainElementEmoji(dom.element, em('su_realm_star')),
    element: dom.element || '',
    energyLabel: lm,
    buffDesc: dom.buff_desc || '',
    debuffDesc: dom.debuff_desc || '',
    daoApLabel: dom.dao_ap?.label || '',
    sense: sense
      ? {
          iconTag: senseEmoji(sense.sense_id, em('su_sparkle')),
          name: sense.name,
          desc: sense.desc || '',
        }
      : null,
    realm: realm
      ? {
          iconTag: realmEmojiById(realm.realm_id, em('su_arena')),
          name: realm.name,
          desc: realm.desc || '',
        }
      : null,
  };
}

export function buildStructuredPhapTuongForWeb(rawPt, rawFx = null, element = 'Thổ', petForTier = null, isBoss = false) {
  const ptObj = rawPt && typeof rawPt === 'object' ? rawPt : null;
  const fx = (rawFx && rawFx.active)
    ? rawFx
    : (ptObj
      ? computePhapTuongEffects({
          ...ptObj,
          element: ptObj.element || element,
          tier_key: ptObj.tier_key || resolvePetLinhNguyenTierKey(petForTier || {}),
        })
      : null);
  if (!fx || !fx.active) {
    return isBoss ? null : { active: false };
  }
  const elName = ptObj?.element || element || 'Thổ';
  const branchKey = ptObj?.branch_key || fx.activeBranches?.[0]?.branch_key || 'b1';
  const iconMeta = getPhapTuongIconMeta({
    element: elName,
    tierKey: fx.tierKey || ptObj?.tier_key || 'common',
    branchKey,
    isThaiSo: Boolean(fx.isThaiSo),
  });
  return {
    active: true,
    isThaiSo: Boolean(fx.isThaiSo),
    powerPct: Number(fx.powerPct || 100),
    iconTag: phapTuongEmoji(iconMeta?.emoji_key || '', elName, ''),
    title: iconMeta?.name_vi || (fx.isThaiSo ? `Thái Sơ Pháp Tướng • ${elName}` : `Pháp Tướng • ${elName}`),
    branches: (fx.activeBranches || []).map((br) => ({
      name: br.name_vi,
      scaleLabel: `+${Number((Number(br.effective_scale_pct || 0) * 100).toFixed(2))}%`,
      desc: br.desc_vi || '',
    })),
  };
}

export function mapEquipmentItemForWeb(rawItem, slotLabel, fallbackIcon) {
  if (!rawItem) return { slotLabel, name: '' };
  const itemId = rawItem.item_id || '';
  const cat = itemId ? (EQUIPMENT_BY_ID[itemId] || rawItem) : rawItem;
  const resolvedId = itemId || cat.item_id || '';
  const isEvo = Boolean(rawItem.is_evolved || rawItem.isEvolved);
  const isSig = Boolean(cat.is_signature || rawItem.is_signature || isSignatureRelicItem(resolvedId));
  const sigStoredStage = isSig ? normalizeSignatureStage(rawItem.signature_stage ?? 1) : 0;
  const sigOffOwner = isSig && Boolean(rawItem.signature_off_owner);
  const sigEffStage = isSig
    ? normalizeSignatureStage(rawItem.signature_effective_stage ?? (sigOffOwner ? 1 : sigStoredStage))
    : 0;
  const sigRefine = isSig ? normalizeSignatureRefine(rawItem.signature_refine ?? 1) : 0;
  const sigBadge = isSig
    ? (sigOffOwner
      ? `Cứu Cực • Bậc 1 • R${sigRefine} (Khác Chủ)`
      : `Cứu Cực • Dạng ${sigEffStage} • R${sigRefine}`)
    : '';
  const sigUlt = isSig ? getSignatureRelicUltimateForStage(resolvedId, sigEffStage, sigOffOwner) : null;
  const sigGen = isSig ? getSignatureRelicGenesisForStage(resolvedId, sigEffStage, sigOffOwner) : null;
  const wEvo = !isSig && isEvo && resolvedId ? (ALL_EQUIP_EVOLUTIONS[resolvedId] || null) : null;
  return {
    slotLabel,
    iconTag: itemEmoji(resolvedId, fallbackIcon, isEvo, isSig ? sigEffStage : 0),
    name: rawItem.item_name || (wEvo ? wEvo.evolved_name : cat.item_name) || resolvedId || '',
    grade: rawItem.enchant_grade || rawItem.enchantGrade || '',
    haxName: cat.hax_skill || rawItem.hax_skill || '',
    haxDesc: cat.hax_description || rawItem.hax_description || '',
    evoHaxName: rawItem.evo_hax_skill || wEvo?.hax_skill || '',
    evoHaxDesc: rawItem.evo_hax_description || wEvo?.hax_description || '',
    isSignature: isSig,
    sigStage: sigEffStage,
    sigRefine,
    sigOffOwner,
    sigBadge,
    sigUltName: sigUlt?.name || '',
    sigUltDesc: sigUlt?.description || sigUlt?.desc || '',
    sigGenesisName: sigGen?.name || '',
    sigGenesisDesc: sigGen?.desc || '',
  };
}

function buildStructuredUnitForWeb(c, initHp, domSummarySide = null) {
  if (!c) return null;
  const catPet = PET_BY_TYPE[c.petType];
  const isSuppressedFuyumi = c.petType === 'cuu_vi_hong_ho' && Boolean(c.suppressFuyumiSupreme || c.pet?.suppress_fuyumi_supreme);
  const petHaxName = isSuppressedFuyumi
    ? (c.petHaxName || c.pet?.hax_skill || c.hax?.pet || (c.isEvolved ? 'Hồng Hồ Phong Ấn (Chân Thần Ảo)' : 'Hồng Hồ Phong Ấn (Tới Ải 25)'))
    : (c.petHaxName || c.hax?.pet || catPet?.hax_skill || '');
  const petHaxDesc = isSuppressedFuyumi
    ? (c.petHaxDesc || c.pet?.hax_description || c.hax?.petDesc || 'Phong ấn Chí Tôn tạm thời trong Giải Đấu: +22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt.')
    : (c.petHaxDesc || c.hax?.petDesc || catPet?.hax_description || '');
  const isHn = Boolean(c.isHonNguyen || c.is_hon_nguyen || String(c.petRarity || '').includes('Hồn Nguyên'));
  const resolvedGenesis = c.genesisSkill || (isHn ? getGenesisSkillMeta({ ...c, isHonNguyen: true }) : null);
  const resolvedPhapTuong = buildStructuredPhapTuongForWeb(
    c.phapTuong || c.phap_tuong || c.pet?.phap_tuong || null,
    c.phapTuongEffects || null,
    c.element || catPet?.element || 'Thổ',
    { ...(catPet || {}), is_evolved: Boolean(c.isEvolved), is_hon_nguyen: isHn },
    Boolean(c.isBoss),
  );
  return {
    playerName: c.name || 'Tu Sĩ',
    petIconTag: c.petIcon || petEmoji(c.petType, em('su_pet_paw'), Boolean(c.isEvolved), isHn),
    petName: c.petName || catPet?.pet_name || 'Linh Thú',
    isHonNguyen: isHn,
    tierRank: Number(c.tierRank ?? getTierRank(c)),
    genesisSkill: resolvedGenesis,
    phapTuong: resolvedPhapTuong,
    setBonus: c.setBonus || null,
    metaLine: `${c.petRarity || catPet?.rarity || 'Phàm Phẩm'} • Hệ ${c.element || catPet?.element || 'Thổ'} • Lv.${c.level || 1} • ${c.star || 1}★`,
    stats: {
      atk: c.atk || 0,
      def: c.def || 0,
      spd: c.spd || 0,
      hp: initHp || c.maxHp || 0,
    },
    petHax: petHaxName ? { name: petHaxName, desc: petHaxDesc } : null,
    ultimate: (() => {
      const isFuyumiFox = c.petType === 'cuu_vi_hong_ho' && !isSuppressedFuyumi;
      const rawUDef = c.ultimateDef
        || (isFuyumiFox ? FUYUMI_SUPREME_EVOLUTION.ultimate : null)
        || (!isSuppressedFuyumi && c.isEvolved ? ALL_PET_EVOLUTIONS[c.petType]?.ultimate : null);
      const uDef = !c.ultimateDef && isHn && rawUDef ? upgradeHonNguyenUltimateDef(rawUDef) : rawUDef;
      return uDef && (c.isEvolved || isFuyumiFox || c.state?.ultimate?.enabled)
        ? {
            name: uDef.name,
            desc: uDef.desc || '',
            triggerCount: Number(c.ultCount || 0),
          }
        : null;
    })(),
    domain: resolveCombatantDomainMeta(c, domSummarySide),
    equipment: [
      mapEquipmentItemForWeb(c.equipment?.weapon, 'Vũ Khí', em('su_crossed_swords')),
      mapEquipmentItemForWeb(c.equipment?.gem, 'Bảo Ngọc', em('su_linhthach')),
      mapEquipmentItemForWeb(c.equipment?.soul, 'Chiến Hồn', em('su_sparkle')),
    ],
  };
}

export async function renderBattleLogHtml(battleId) {
  const cleanId = String(battleId || '').trim();
  const r = await loadBattleReport(cleanId);
  if (!r) {
    return {
      found: false,
      html: renderExpiredBattleLogHtml(cleanId, false),
    };
  }

  const snaps = Array.isArray(r.turnSnapshots) && r.turnSnapshots.length > 0
    ? r.turnSnapshots
    : [
        {
          turn: 0,
          isFinal: false,
          hpBars: [
            { side: 'A', label: `${r.combatants?.attacker?.name || 'Công'} (${r.combatants?.attacker?.petName || 'Pet'})`, hp: r.initialHp?.attacker || 0, prevHp: r.initialHp?.attacker || 0, maxHp: r.initialHp?.attacker || 1, shield: 0 },
            { side: 'B', label: `${r.combatants?.defender?.name || 'Thủ'} (${r.combatants?.defender?.petName || 'Pet'})`, hp: r.initialHp?.defender || 0, prevHp: r.initialHp?.defender || 0, maxHp: r.initialHp?.defender || 1, shield: 0 },
          ],
          events: ['• Khai trận đấu 1v1!'],
        },
        {
          turn: Number(r.turnCount || 1),
          isFinal: true,
          hpBars: [
            { side: 'A', label: `${r.combatants?.attacker?.name || 'Công'} (${r.combatants?.attacker?.petName || 'Pet'})`, hp: r.finalHp?.attacker ?? 0, prevHp: r.initialHp?.attacker || 0, maxHp: r.initialHp?.attacker || 1, shield: 0 },
            { side: 'B', label: `${r.combatants?.defender?.name || 'Thủ'} (${r.combatants?.defender?.petName || 'Pet'})`, hp: r.finalHp?.defender ?? 0, prevHp: r.initialHp?.defender || 0, maxHp: r.initialHp?.defender || 1, shield: 0 },
          ],
          events: (r.untruncatedLogLines || []).filter((l) => l.startsWith('• **H')),
        },
      ];

  const { rosterHtmlLines, rosterStructured } = buildStructuredRosterFromBattle(r, { includeOpeningEvents: true });
  const winnerSummaryHtml = stripDiscordTagsToHtml(
    `${em('su_winner_trophy')} **KẾT QUẢ:** **${r.winner?.name}** (${r.winner?.pet}) chiến thắng **${r.loser?.name}** (${r.loser?.pet}) sau **${r.turnCount} hiệp**!${r.reward_summary ? ` • ${r.reward_summary}` : ''}`,
  );

  const html = renderInteractiveBattleLogPage({
    battleId: cleanId,
    title: `${r.combatants?.attacker?.name || 'Phe Công'} vs ${r.combatants?.defender?.name || 'Phe Thủ'}`,
    subtitle: `${r.opponent_tier_label || r.mode || '1v1'} • ${r.combatants?.attacker?.petName || ''} vs ${r.combatants?.defender?.petName || ''}`,
    totalTurns: r.turnCount || 1,
    createdAtMs: r.createdAtMs || null,
    expiresAtMs: r.expiresAtMs || ((r.createdAtMs || Date.now()) + BATTLE_LOG_TTL_MS),
    renderAllUrl: `/api/battle/logs/${encodeURIComponent(cleanId)}/render-all`,
    turnImageTemplate: `/api/battle/logs/${encodeURIComponent(cleanId)}/turn/{turn}.webp`,
    snapshots: snaps,
    rosterHtmlLines,
    rosterStructured,
    winnerSummaryHtml,
    themeAccent: '#ec4899',
  });

  return { found: true, html };
}

function buildStructuredRosterFromBattle(r, { includeOpeningEvents = true } = {}) {
  const headerEndIdx = (r.untruncatedLogLines || []).findIndex((l) => l.startsWith('**Diễn Biến'));
  const rosterHtmlLines = headerEndIdx > 0 ? r.untruncatedLogLines.slice(0, headerEndIdx) : [];
  const openingIdx = rosterHtmlLines.findIndex((l) => l.includes('Khai Trận HAX'));
  const openingEvents = includeOpeningEvents && openingIdx >= 0
    ? rosterHtmlLines.slice(openingIdx + 1).filter((l) => l.trim())
    : [];
  const matchupLineRaw = rosterHtmlLines.find((l) => l.includes('Tương khắc:')) || '';
  const matchupNote = matchupLineRaw
    ? matchupLineRaw.replace(/^•\s*Tương khắc:\s*/i, '').replace(/\*\*/g, '').trim()
    : '';
  const leftUnit = buildStructuredUnitForWeb(r.combatants?.attacker, r.initialHp?.attacker, r.domainSummary?.attacker);
  const rightUnit = buildStructuredUnitForWeb(r.combatants?.defender, r.initialHp?.defender, r.domainSummary?.defender);
  const rosterStructured = (leftUnit && rightUnit)
    ? {
        leftTitle: 'Phe Công',
        rightTitle: 'Phe Thủ',
        leftUnits: [leftUnit],
        rightUnits: [rightUnit],
        matchupNote,
        openingEvents,
      }
    : null;
  return { rosterHtmlLines, rosterStructured };
}

export function renderPreBattleLoadoutHtml(r, opts = {}) {
  if (!r) return null;
  // Tuyệt đối không gửi openingEvents để tránh lộ diễn biến/kết quả; chỉ giữ tương khắc + loadout 2 bên
  const { rosterStructured } = buildStructuredRosterFromBattle(r, { includeOpeningEvents: false });
  return renderPreBattleLoadoutPage({
    title: opts.title || `${r.combatants?.attacker?.name || 'Phe Công'} vs ${r.combatants?.defender?.name || 'Phe Thủ'}`,
    subtitle: opts.subtitle || `${r.combatants?.attacker?.petName || ''} vs ${r.combatants?.defender?.petName || ''}`,
    badgeText: opts.badgeText || 'Soi HAX Trước Trận',
    statusBanner: opts.statusBanner,
    previewImageUrl: opts.previewImageUrl || '',
    rosterStructured,
    countdownSec: opts.countdownSec ?? null,
    themeAccent: opts.themeAccent || '#8b5cf6',
  });
}

export function buildAdaptiveFrames(turns, turnCount, initialHp, finalHp, headline) {
  const getHpAtEndOfTurn = (tNum) => {
    let found = null;
    for (const t of turns) {
      if (t.turn <= tNum) found = t;
      else break;
    }
    return found
      ? { attackerHp: found.attackerHp, defenderHp: found.defenderHp }
      : { attackerHp: initialHp.attacker, defenderHp: initialHp.defender };
  };

  if (turnCount <= 1) {
    return [
      {
        index: 1,
        scale: 0.72,
        isFinal: false,
        currentTurn: 0,
        totalTurns: turnCount,
        turnLabel: 'KHAI TRẬN • CHUẨN BỊ XUẤT CHIÊU',
        title: `${em('su_crossed_swords')} ĐẤU TRƯỜNG LINH THÚ 1V1 • KHAI TRẬN!`,
        attackerHp: initialHp.attacker,
        defenderHp: initialHp.defender,
      },
      {
        index: 2,
        scale: 1.25,
        isFinal: true,
        currentTurn: turnCount,
        totalTurns: turnCount,
        turnLabel: `HIỆP ${turnCount} • KẾT THÚC`,
        title: headline,
        attackerHp: finalHp.attacker,
        defenderHp: finalHp.defender,
      },
    ];
  }

  // Discord render: <=30 hiệp (H1,5,10,15,20); >30 hiệp (H1,10,25,40,50) + Final
  const schedule = turnCount > 30 ? [1, 10, 25, 40, 50] : [1, 5, 10, 15, 20];
  const milestones = schedule.filter((m) => m < turnCount);
  if (milestones.length === 0) milestones.push(1);
  const frames = [];
  let idx = 1;
  for (const m of milestones) {
    const hp = getHpAtEndOfTurn(m);
    frames.push({
      index: idx,
      scale: 0.72,
      isFinal: false,
      currentTurn: m,
      totalTurns: turnCount,
      turnLabel: `ĐANG GIAO CHIẾN • HIỆP ${m}/${turnCount}`,
      title: `${em('su_crossed_swords')} ĐẤU TRƯỜNG LINH THÚ 1V1 • HIỆP ${m}/${turnCount}...`,
      attackerHp: hp.attackerHp,
      defenderHp: hp.defenderHp,
    });
    idx += 1;
  }

  frames.push({
    index: idx,
    scale: 1.25,
    isFinal: true,
    currentTurn: turnCount,
    totalTurns: turnCount,
    turnLabel: `HIỆP ${turnCount} • KẾT THÚC`,
    title: headline,
    attackerHp: finalHp.attacker,
    defenderHp: finalHp.defender,
  });

  return frames;
}

function formatEquipDetailedLines(c, compact = false) {
  const w = c.equipment?.weapon;
  const g = c.equipment?.gem;
  const s = c.equipment?.soul;
  if (compact) {
    const shortDesc = (item, icon, label) => {
      if (!item) return `${icon} ${label}: *Trống*`;
      const tag = item.hax_skill ? ` *[${item.hax_skill}]*` : '';
      return `${icon} **${item.item_name}**${tag}`;
    };
    return [
      `• Pháp Bảo: ${shortDesc(w, `${em('su_crossed_swords')}`, 'VK')} • ${shortDesc(g, `${em('su_linhthach')}`, 'Ngọc')} • ${shortDesc(s, `${em('su_el_hoa')}`, 'Hồn')}`,
    ];
  }
  const desc = (item, label) => {
    if (!item) return `${label}: *Chưa trang bị*`;
    const haxTxt = item.hax_skill
      ? `[${item.hax_skill}] ${item.hax_description || ''}`
      : (item.hax_description || 'Cộng chỉ số nền');
    return `${label}: **${item.item_name}** — *${haxTxt}*`;
  };
  return [
    `• ${w ? itemEmoji(w.item_id, em('su_crossed_swords')) : em('su_crossed_swords')} ${desc(w, 'Vũ Khí')}`,
    `• ${g ? itemEmoji(g.item_id, em('su_linhthach')) : em('su_linhthach')} ${desc(g, 'Bảo Ngọc')}`,
    `• ${s ? itemEmoji(s.item_id, em('su_sparkle')) : em('su_sparkle')} ${desc(s, 'Chiến Hồn')}`,
  ];
}

function formatBattleTurnDiscordLine(t, attacker, defender, { compactMode = false, includeTurnPrefix = true } = {}) {
  const actorObj = t.actor === 'attacker' ? attacker : defender;
  const targetObj = t.actor === 'attacker' ? defender : attacker;
  const turnPrefix = includeTurnPrefix ? `**H${t.turn}** ` : '';
  const hpPair = compactMode
    ? `*(HP: ${t.attackerHp.toLocaleString('vi-VN')}/${t.defenderHp.toLocaleString('vi-VN')})*`
    : `*(HP: ${t.attackerHp.toLocaleString('vi-VN')} / ${t.defenderHp.toLocaleString('vi-VN')})*`;
  const cleanHax = cleanInlineMarkdown(t.haxTriggered || '');

  if (t.action === 'turn_start') {
    return `• ${turnPrefix}${em('su_sparkle')} **[Đầu lượt ${actorObj.petName}]** ${cleanHax} ${hpPair}`;
  }
  if (t.action === 'hax_turn_end') {
    return `• ${turnPrefix}${em('su_sparkle')} **[Cuối hiệp • ${actorObj.petName}]** ${cleanHax} ${hpPair}`;
  }
  if (t.action === 'genesis_phase') {
    return `• ${turnPrefix}**[Cuối hiệp]** ${cleanHax} ${hpPair}`;
  }
  if (t.action === 'sudden_death') {
    return `• ${turnPrefix}${em('su_thunder_hax')} **[Thiên Kiếp • ${actorObj.petName}]** ${cleanHax} ${hpPair}`;
  }
  if (t.action === 'ultimate') {
    return `• ${turnPrefix}${tierEmoji('evolved_supreme')} **${actorObj.petName}** ${cleanHax} ${hpPair}`;
  }
  if (t.action === 'skip') {
    return `• ${turnPrefix}${em('su_shield_def')} **[${actorObj.petName}]** ${cleanHax || 'Mất lượt'}`;
  }
  if (t.action === 'miss') {
    if (compactMode) {
      return `• ${turnPrefix}**${actorObj.petName}**: *Trượt (${cleanHax || 'Né'})*`;
    }
    return `• ${turnPrefix}**${actorObj.petName}** → **${targetObj.petName}**: *Trượt (${cleanHax || 'Né'})*`;
  }

  const phaseBadge = t.phase === 'counter'
    ? '**[Phản Công]** '
    : (t.phase === 'extra_strike' ? '**[Liên Kích]** ' : '');
  const critTag = t.isCrit ? ` ${em('su_crit_boom')} **CRIT**` : '';
  const shieldTag = t.absorbedByShield > 0 ? ` *(khiên chặn ${t.absorbedByShield.toLocaleString('vi-VN')})*` : '';
  const cleanNotes = dedupeNoteList(cleanHax ? [cleanHax] : [], t.absorbedByShield || 0);
  const haxTag = cleanNotes.length > 0 ? ` *(${cleanNotes.join(' • ')})*` : '';
  if (t.selfHit) {
    return `• ${turnPrefix}${phaseBadge}**${actorObj.petName}** *(Tự đánh bản thân)*: **-${t.damage.toLocaleString('vi-VN')} HP**${critTag}${shieldTag}${haxTag} ${hpPair}`;
  }
  if (compactMode) {
    return `• ${turnPrefix}${phaseBadge}**${actorObj.petName}**: **-${t.damage.toLocaleString('vi-VN')} HP**${critTag}${shieldTag}${haxTag} ${hpPair}`;
  }
  return `• ${turnPrefix}${phaseBadge}**${actorObj.petName}** → **${targetObj.petName}**: **-${t.damage.toLocaleString('vi-VN')} HP**${critTag}${shieldTag}${haxTag} ${hpPair}`;
}

function buildFullBattleLog({
  battleId,
  attacker,
  defender,
  initialHp,
  elementMatchup,
  battleStartEvents,
  domainEvents = [],
  domainLethalEvents = [],
  turns,
  turnNumber,
  winner,
  winnerPetEmoji,
  loser,
  rewardSummary,
}) {
  const atkIcon = attacker.petIcon || petEmoji(attacker.petType, em('su_pet_paw'));
  const defIcon = defender.petIcon || petEmoji(defender.petType, em('su_pet_paw'));
  const webLogUrl = battleId ? `${PUBLIC_BASE_URL}/api/battle/logs/${battleId}/view` : null;

  const elemNote = (() => {
    const a2d = elementMatchup?.attackerToDefender;
    const d2a = elementMatchup?.defenderToAttacker;
    if ((a2d?.isTrueDamage || a2d?.defPiercePct > 0) && !(d2a?.isTrueDamage || d2a?.defPiercePct > 0)) return 'Hỗn Độn xuyên giáp (+20% DMG)';
    if ((d2a?.isTrueDamage || d2a?.defPiercePct > 0) && !(a2d?.isTrueDamage || a2d?.defPiercePct > 0)) return 'Hỗn Độn xuyên giáp (+20% DMG)';
    if (a2d?.multiplier >= 1.25 && d2a?.multiplier >= 1.25) return `Ám <-> Quang Tương Sát (+25% DMG)`;
    if (a2d?.multiplier > 1.0) return `${attacker.element} khắc ${defender.element} (+${Math.round((a2d.multiplier - 1) * 100)}% DMG)`;
    if (d2a?.multiplier > 1.0) return `${defender.element} khắc ${attacker.element} (+${Math.round((d2a.multiplier - 1) * 100)}% DMG)`;
    return 'Ngũ Hành Cân Bằng';
  })();

  const petHaxTxt = (c) => {
    const cat = PET_BY_TYPE[c.petType];
    const isSuppressedFuyumi = c.petType === 'cuu_vi_hong_ho' && Boolean(c.suppressFuyumiSupreme || c.pet?.suppress_fuyumi_supreme);
    const name = isSuppressedFuyumi
      ? (c.petHaxName || c.pet?.hax_skill || c.hax?.pet || 'Hồng Hồ Phong Ấn')
      : (c.petHaxName || c.hax?.pet || cat?.hax_skill || 'Không có');
    const d = isSuppressedFuyumi
      ? (c.petHaxDesc || c.pet?.hax_description || c.hax?.petDesc || '')
      : (c.petHaxDesc || c.hax?.petDesc || cat?.hax_description || '');
    return d ? `**${name}** — *${d}*` : `**${name}**`;
  };

  const domainLineTxt = (c, compact = false) => {
    const dl = c.domainLoadout || {};
    if (!dl.domain) return null;
    const d = DOMAIN_BY_ID[dl.domain.domain_id] || dl.domain;
    const sense = dl.sense ? (DIVINE_SENSE_BY_ID[dl.sense.sense_id] || dl.sense) : null;
    const realm = dl.realm ? (DIVINE_REALM_BY_ID[dl.realm.realm_id] || dl.realm) : null;
    const energyInfo = computeEffectiveDomainEnergy({
      domain: d,
      sense,
      equipment: c.equipment,
      setBonus: c.setBonus,
      signatureSetBonus: c.signatureSetBonus,
    });
    const lm = energyInfo.isInfinite ? '∞' : energyInfo.totalEnergy;
    const domElIcon = domainElementEmoji(d.element, em('su_realm_star'));
    if (compact) {
      const compactParts = [
        sense ? `${senseEmoji(sense.sense_id, em('su_sparkle'))} ${sense.name}` : null,
        realm ? `${realmEmojiById(realm.realm_id, em('su_arena'))} ${realm.name}` : null,
      ].filter(Boolean).join(' • ');
      return `• ${domainEmoji(d.domain_id, em('su_realm_star'))} Linh Vực: **${d.name}** *(${domElIcon} ${d.element} • ${lm} Linh Mạch${compactParts ? ` | ${compactParts}` : ''})*`;
    }
    const sensePart = sense
      ? `${senseEmoji(sense.sense_id, em('su_sparkle'))} ${sense.name}${sense.desc ? ` (${sense.desc})` : ''}`.trim()
      : null;
    const realmPart = realm
      ? `${realmEmojiById(realm.realm_id, em('su_arena'))} ${realm.name}${realm.desc ? ` (${realm.desc})` : ''}`.trim()
      : null;
    const haxParts = [d.buff_desc, d.debuff_desc, d.dao_ap?.label].filter(Boolean).join(' • ');
    const extras = [sensePart, realmPart].filter(Boolean).join(' • ');
    return `• ${domainEmoji(d.domain_id, em('su_realm_star'))} Linh Vực: **${d.name}** *(${domElIcon} ${d.element} • ${lm} Linh Mạch${haxParts ? ` — ${haxParts}` : ''}${extras ? ` | ${extras}` : ''})*`;
  };

  const makeHeaderLines = (compact = false) => [
    `**1. Phe Công:** **${attacker.name}** — ${atkIcon} **${attacker.petName}** *(${attacker.petRarity || 'Phàm'} • Hệ ${attacker.element} • Lv.${attacker.level} • ${attacker.star || 1}★)*`,
    `• \`ATK ${attacker.atk.toLocaleString('vi-VN')} | DEF ${attacker.def.toLocaleString('vi-VN')} | SPD ${attacker.spd.toLocaleString('vi-VN')} | HP ${initialHp.attacker.toLocaleString('vi-VN')}\``,
    `• HAX Pet: ${petHaxTxt(attacker)}`,
    ...(domainLineTxt(attacker, compact) ? [domainLineTxt(attacker, compact)] : []),
    ...formatEquipDetailedLines(attacker, compact),
    '',
    `**2. Phe Thủ:** **${defender.name}** — ${defIcon} **${defender.petName}** *(${defender.petRarity || 'Phàm'} • Hệ ${defender.element} • Lv.${defender.level} • ${defender.star || 1}★)*`,
    `• \`ATK ${defender.atk.toLocaleString('vi-VN')} | DEF ${defender.def.toLocaleString('vi-VN')} | SPD ${defender.spd.toLocaleString('vi-VN')} | HP ${initialHp.defender.toLocaleString('vi-VN')}\``,
    `• HAX Pet: ${petHaxTxt(defender)}`,
    ...(domainLineTxt(defender, compact) ? [domainLineTxt(defender, compact)] : []),
    ...formatEquipDetailedLines(defender, compact),
    `• Tương khắc: **${elemNote}**`,
  ];

  const headerLines = makeHeaderLines(false);
  const compactHeaderLines = makeHeaderLines(true);

  // Khai Tran chi chua su kien H0 (battleStartEvents); Linh Vuc H2+ nam dung trong tung hiep H2, H3...
  const startLines = battleStartEvents.length > 0
    ? [
        '',
        '**Khai Trận HAX (Đầu Trận):**',
        ...battleStartEvents.map((ev) => {
          const pet = ev.actor === attacker.id ? attacker.petName : defender.petName;
          return `• ${em('su_thunder_hax')} **${pet}**: ${cleanInlineMarkdown(ev.skill)}`;
        }),
      ]
    : [];

  const buildTurnLines = (compactMode = false) => {
    const domByTurn = new Map();
    for (const ev of domainEvents || []) {
      const tn = Number(ev.turn || 0);
      if (!domByTurn.has(tn)) domByTurn.set(tn, []);
      domByTurn.get(tn).push(ev);
    }
    const domLethalByTurn = new Map();
    for (const ev of domainLethalEvents || []) {
      const tn = Number(ev.turn || 0);
      if (!domLethalByTurn.has(tn)) domLethalByTurn.set(tn, []);
      domLethalByTurn.get(tn).push(ev);
    }
    const turnsByTurn = new Map();
    for (const t of turns || []) {
      const tn = Number(t.turn || 0);
      if (!turnsByTurn.has(tn)) turnsByTurn.set(tn, []);
      turnsByTurn.get(tn).push(t);
    }
    const maxTurnIter = Math.max(
      Number(turnNumber || 0),
      ...domByTurn.keys(),
      ...domLethalByTurn.keys(),
      ...turnsByTurn.keys(),
    );
    const lines = [];
    for (let tn = 1; tn <= maxTurnIter; tn += 1) {
      for (const ev of domByTurn.get(tn) || []) {
        const petLabel = ev.actor === attacker.id ? attacker.petName : defender.petName;
        lines.push(`• **H${tn}** ${em('su_realm_star')} **[Linh Vực • ${petLabel}]** ${cleanInlineMarkdown(ev.skill)}`);
      }
      for (const lev of domLethalByTurn.get(tn) || []) {
        lines.push(`• **H${tn}** ${em('su_shield_def')} **[Bất Tử • ${lev.petName}]** ${cleanInlineMarkdown(lev.skill)}`);
      }
      for (const t of turnsByTurn.get(tn) || []) {
        lines.push(formatBattleTurnDiscordLine(t, attacker, defender, { compactMode, includeTurnPrefix: true }));
      }
    }
    return lines;
  };

  const allTurnLines = buildTurnLines(false);
  const compactTurnLines = buildTurnLines(true);

  const webFooterLines = [
    '',
    `${em('su_winner_trophy')} **KẾT QUẢ:** **${winner.name}** (${winnerPetEmoji} **${winner.pet}**) thắng **${loser.name}** (${loser.pet}) sau **${turnNumber} hiệp**!`,
    ...(rewardSummary ? [`• ${rewardSummary}`] : []),
  ];

  const discordFooterLines = [
    ...webFooterLines,
    ...(webLogUrl ? [`• ${em('su_realm_star')} **Bản Web đầy đủ 100% hiệp:** [Mở Xem Chi Tiết Trên Web](${webLogUrl})`] : []),
  ];

  const untruncatedLogLines = [
    ...headerLines,
    ...startLines,
    '',
    `**Diễn Biến Chi Tiết (${turnNumber} Hiệp):**`,
    ...allTurnLines,
    ...webFooterLines,
  ];

  const assembleBody = (tLines, hLines = headerLines) => [
    ...hLines,
    ...startLines,
    '',
    `**Diễn Biến Chi Tiết (${turnNumber} Hiệp):**`,
    ...tLines,
  ].join('\n');

  const footerBlock = '\n' + discordFooterLines.join('\n');
  const assembleDiscord = (tLines, hLines = headerLines) => `${assembleBody(tLines, hLines)}${footerBlock}`;

  let activeHeader = headerLines;
  let activeTurns = allTurnLines;
  let fullText = assembleDiscord(activeTurns, activeHeader);
  if (fullText.length > 3880) {
    activeHeader = compactHeaderLines;
    fullText = assembleDiscord(activeTurns, activeHeader);
  }
  if (fullText.length > 3880) {
    activeTurns = compactTurnLines;
    fullText = assembleDiscord(activeTurns, activeHeader);
  }

  if (fullText.length > 3880 && compactTurnLines.length > 2) {
    for (let keep = compactTurnLines.length - 1; keep >= 2; keep -= 1) {
      const headCount = Math.ceil(keep / 2);
      const tailCount = Math.floor(keep / 2);
      const omitted = compactTurnLines.length - headCount - tailCount;
      const omitNote = webLogUrl
        ? `• *... (đã ẩn ${omitted} lượt giữa do giới hạn 4096 ký tự Discord — [Bấm xem Full 100% trên Web](${webLogUrl})) ...*`
        : `• *... (đã rút gọn ${omitted} lượt giữa để vừa giới hạn tin nhắn Discord) ...*`;
      const trimmedTurns = [
        ...compactTurnLines.slice(0, headCount),
        omitNote,
        ...compactTurnLines.slice(-tailCount),
      ];
      const candidate = assembleDiscord(trimmedTurns, activeHeader);
      if (candidate.length <= 3880 || keep === 2) {
        activeTurns = trimmedTurns;
        fullText = candidate;
        break;
      }
    }
  }

  if (fullText.length > 3950) {
    const bodyOnly = assembleBody(activeTurns, activeHeader);
    const maxBodyLen = Math.max(400, 3920 - footerBlock.length - 4);
    const clippedBody = bodyOnly.length > maxBodyLen ? `${bodyOnly.slice(0, maxBodyLen)}\n…` : bodyOnly;
    fullText = `${clippedBody}${footerBlock}`;
    if (fullText.length > 3950) {
      fullText = fullText.slice(0, 3940) + '\n…';
    }
  }
  return {
    fullText,
    untruncatedLogLines,
    webLogUrl,
  };
}

export function createRng(seed, useStrongRng = false) {
  if (typeof seed === 'number') {
    if (useStrongRng) {
      let h = Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b) >>> 0;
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
    let s = seed;
    return () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
  }
  return () => Math.random();
}

/**
 * Chọn đối thủ PvE Tự Do theo đúng tỉ lệ 50% Ngang Cấp / 10% Dưới Cấp / 40% Trên Cấp
 * (60% Huyễn Ảnh người chơi thật read-only, 40% Yêu Linh hoang dã).
 */
export async function resolveFreePveOpponent(attackerCombatant, rng = Math.random) {
  const rDiff = rng();
  const band = rDiff < 0.50
    ? { key: 'even', label: 'Ngang Cấp', minRatio: 0.92, maxRatio: 1.08 }
    : rDiff < 0.60
      ? { key: 'weaker', label: 'Dưới Cấp', minRatio: 0.72, maxRatio: 0.88 }
      : { key: 'stronger', label: 'Trên Cấp', minRatio: 1.12, maxRatio: 1.32 };

  const targetRatio = band.minRatio + rng() * (band.maxRatio - band.minRatio);
  const attackerPower = Math.max(
    1500,
    attackerCombatant.atk * 3 + attackerCombatant.def * 2 + attackerCombatant.spd * 2 + attackerCombatant.level * 50,
  );
  const targetPower = Math.round(attackerPower * targetRatio);

  const scaleCombatantToRatio = (c) => {
    const curPow = Math.max(1000, c.atk * 3 + c.def * 2 + c.spd * 2 + c.level * 50);
    const ratio = curPow / attackerPower;
    if (ratio >= band.minRatio && ratio <= band.maxRatio) return c;
    const factor = Math.max(0.25, Math.min(3.0, targetPower / curPow));
    c.atk = Math.max(100, Math.round(c.atk * factor));
    c.def = Math.max(80, Math.round(c.def * factor));
    c.spd = Math.max(80, Math.round(c.spd * factor));
    c.baseAtk = c.atk;
    c.baseDef = c.def;
    c.baseSpd = c.spd;
    c.maxHp = Math.max(800, Math.round(c.maxHp * factor));
    c.currentHp = c.maxHp;
    return c;
  };

  const pickItem = (slot, rKeys) => {
    const items = EQUIPMENT_CATALOG.filter((i) => (
      i.item_type === slot
      && rKeys.includes(i.rarity_key)
      && !i.is_unique
      && !i.is_exclusive_fuyumi
      && !i.is_hon_nguyen_only
    ));
    return items.length ? items[Math.floor(rng() * items.length)] : null;
  };
  const equipTiers = band.key === 'weaker' ? ['common', 'rare'] : band.key === 'even' ? ['rare', 'epic'] : ['epic', 'mythic'];

  const tryShadow = rng() < 0.60 && Boolean(supabase);
  if (tryShadow) {
    try {
      const { data: candidates } = await supabase
        .from('users')
        .select('user_id, username, avatar_url, level, avatar_frame')
        .neq('user_id', attackerCombatant.id)
        .limit(25);

      if (candidates && candidates.length > 0) {
        const pickedUser = candidates[Math.floor(rng() * candidates.length)];
        const shadowCombatant = await compileCombatant(pickedUser.user_id, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
        shadowCombatant.id = `pve_shadow_${pickedUser.user_id}`;
        shadowCombatant.name = `${shadowCombatant.name} (Huyễn Ảnh • ${band.label})`;
        shadowCombatant.isShadow = true;
        shadowCombatant.isNpc = true;
        if (!shadowCombatant.equipment) shadowCombatant.equipment = { weapon: null, gem: null, soul: null };
        if (!shadowCombatant.hax) shadowCombatant.hax = { pet: shadowCombatant.petHaxName || null, weapon: null, gem: null, soul: null };
        for (const slot of ['weapon', 'gem', 'soul']) {
          if (!shadowCombatant.equipment[slot]) {
            const filler = pickItem(slot, equipTiers);
            if (filler) {
              shadowCombatant.equipment[slot] = { ...filler, slot };
              shadowCombatant.hax[slot] = filler.hax_skill || filler.hax_description || null;
              shadowCombatant.atk += Number(filler.bonus_atk || 0);
              shadowCombatant.def += Number(filler.bonus_def || 0);
              shadowCombatant.spd += Number(filler.bonus_spd || 0);
              shadowCombatant.maxHp += Number(filler.bonus_hp || 0);
              shadowCombatant.currentHp = shadowCombatant.maxHp;
            }
          }
        }
        return { combatant: scaleCombatantToRatio(shadowCombatant), band, sourceType: 'shadow' };
      }
    } catch {
      // fallback to wild spirit
    }
  }

  const publicPets = PET_CATALOG.filter((p) => !p.is_exclusive_fuyumi && !p.is_hon_nguyen_only);
  const preferredRarity = band.key === 'weaker'
    ? ['common', 'rare']
    : band.key === 'even'
      ? ['rare', 'epic']
      : ['epic', 'mythic'];
  const poolPets = publicPets.filter((p) => preferredRarity.includes(p.rarity_key));
  const pickedPet = (poolPets.length ? poolPets : publicPets)[Math.floor(rng() * (poolPets.length || publicPets.length))];

  const weapon = pickItem('weapon', equipTiers);
  const gem = pickItem('gem', equipTiers);
  const soul = pickItem('soul', equipTiers);

  const botLevel = Math.max(1, Math.round(attackerCombatant.level * targetRatio));
  const botProfile = {
    user_id: 'pve_wild_spirit',
    username: `Yêu Linh • ${pickedPet.pet_name} (${band.label})`,
    level: botLevel,
    avatar_frame: 'default',
    pet: {
      name: pickedPet.pet_name,
      pet_type: pickedPet.pet_type,
      rarity: pickedPet.rarity,
      element: pickedPet.element,
      hax_skill: pickedPet.hax_skill,
      hax_desc: pickedPet.hax_description,
      level: botLevel,
      star: Math.max(1, Math.min(10, Math.round((attackerCombatant.star || 1) * targetRatio))),
      atk: pickedPet.base_atk,
      def: pickedPet.base_def,
      spd: pickedPet.base_spd,
      base_atk: pickedPet.base_atk,
      base_def: pickedPet.base_def,
      base_spd: pickedPet.base_spd,
      bonus_atk: 0,
      bonus_def: 0,
      bonus_spd: 0,
      bonus_hp: 0,
      equipment: { weapon, gem, soul },
    },
  };

  const botCombatant = await compileCombatant(botProfile, 'defender');
  botCombatant.isNpc = true;
  return { combatant: scaleCombatantToRatio(botCombatant), band, sourceType: 'wild_spirit' };
}

function extractPvpGuard(qRow, today) {
  const rawProg = (qRow?.daily_progress && typeof qRow.daily_progress === 'object')
    ? qRow.daily_progress
    : {};
  const g = (rawProg._pvp_guard && typeof rawProg._pvp_guard === 'object' && rawProg._pvp_guard.date === today)
    ? rawProg._pvp_guard
    : null;
  return {
    rawProg,
    guard: {
      date: today,
      atk_targets: (g?.atk_targets && typeof g.atk_targets === 'object') ? { ...g.atk_targets } : {},
      def_wins: Math.max(0, Math.trunc(Number(g?.def_wins || 0))),
      def_from: (g?.def_from && typeof g.def_from === 'object') ? { ...g.def_from } : {},
    },
  };
}

async function applyAtomicBattleLt(userId, delta, currentKnownBalance = null, adjustLtFn = adjustUserLinhThachAtomic) {
  const uid = String(userId || '').trim();
  if (!supabase || !/^[0-9]{15,22}$/.test(uid)) return null;
  let targetDelta = Math.trunc(Number(delta) || 0);
  if (targetDelta < 0 && currentKnownBalance !== null && currentKnownBalance !== undefined) {
    const avail = Math.max(0, Math.trunc(Number(currentKnownBalance) || 0));
    targetDelta = -Math.min(avail, Math.abs(targetDelta));
  }
  if (targetDelta === 0) {
    const cur = Math.max(0, Math.trunc(Number(currentKnownBalance) || 0));
    return { ok: true, before: cur, after: cur, delta: 0 };
  }
  let res = await adjustLtFn(uid, targetDelta, { client: supabase });
  if (!res.ok && targetDelta < 0 && res.error === 'INSUFFICIENT_LT') {
    const cur = Math.max(0, Math.trunc(Number(res.newBalance || 0)));
    if (cur <= 0) return { ok: true, before: 0, after: 0, delta: 0 };
    targetDelta = -Math.min(cur, Math.abs(targetDelta));
    res = await adjustLtFn(uid, targetDelta, { client: supabase });
  }
  if (!res.ok) {
    return { ok: false, before: currentKnownBalance ?? 0, after: res.newBalance ?? currentKnownBalance ?? 0, delta: 0, error: res.error };
  }
  const after = Number(res.newBalance ?? 0);
  return { ok: true, before: after - targetDelta, after, delta: targetDelta };
}

export async function applyBattleLinhThachReward({
  mode,
  attackerId,
  defenderId,
  attackerWon,
  isMirror = false,
  attackerPower = 0,
  defenderPower = 0,
  now = new Date(),
  _deps = {},
} = {}) {
  const cleanAtkId = String(attackerId || '').replace(/[<@!>]/g, '').trim();
  const cleanDefId = String(defenderId || '').replace(/[<@!>]/g, '').trim();
  if (!supabase || !/^[0-9]{15,22}$/.test(cleanAtkId)) {
    return { applied: false, delta: 0, reward_summary: '' };
  }

  const ensureUserFn = typeof _deps.ensureUserFn === 'function' ? _deps.ensureUserFn : ensureUserInitialized;
  const applyLtBonusFn = typeof _deps.applyLtBonusFn === 'function' ? _deps.applyLtBonusFn : applyAllSourceLtBonus;
  const adjustLtFn = typeof _deps.adjustLtFn === 'function' ? _deps.adjustLtFn : adjustUserLinhThachAtomic;

  const hasValidDef = mode === 'pvp' && !isMirror && /^[0-9]{15,22}$/.test(cleanDefId) && cleanDefId !== cleanAtkId;
  const lockIds = hasValidDef ? [cleanAtkId, cleanDefId] : [cleanAtkId];

  return withGlobalUserLock(lockIds, async () => {
    const today = getVietnamDateKey(now);
    const { user: atkUser } = await ensureUserFn(cleanAtkId);
    const defUserRes = hasValidDef ? await ensureUserFn(cleanDefId) : null;

    const [atkQRes, defQRes] = await Promise.all([
      supabase.from('user_quests').select('*').eq('user_id', cleanAtkId).maybeSingle(),
      hasValidDef
        ? supabase.from('user_quests').select('*').eq('user_id', cleanDefId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const qRow = atkQRes?.data || { user_id: cleanAtkId };
    const defQRow = defQRes?.data || { user_id: cleanDefId };

    if (mode === 'pve_free') {
      const usedToday = qRow.pve_free_date === today ? Number(qRow.pve_free_rewards_today || 0) : 0;
      if (usedToday >= PVE_FREE_DAILY_LT_LIMIT) {
        return {
          applied: false,
          delta: 0,
          used_today: usedToday,
          daily_limit: PVE_FREE_DAILY_LT_LIMIT,
          reward_summary: `${em('su_linhthach')} Đã hết **${PVE_FREE_DAILY_LT_LIMIT}/${PVE_FREE_DAILY_LT_LIMIT}** lượt nhận thưởng PvE Tự Do hôm nay (vẫn giao đấu tự do 0 LT).`,
        };
      }

      const nextCount = usedToday + 1;
      const { error: qErr } = await supabase.from('user_quests').upsert({
        user_id: cleanAtkId,
        pve_free_date: today,
        pve_free_rewards_today: nextCount,
        updated_at: now.toISOString(),
      }, { onConflict: 'user_id' });
      if (qErr) {
        return { applied: false, delta: 0, reward_summary: '' };
      }

      const winLt = rollBattleWinLt();
      const rawDelta = attackerWon ? (await applyLtBonusFn(cleanAtkId, winLt)).finalLt : -BATTLE_LOSS_LT;
      const bal = await applyAtomicBattleLt(cleanAtkId, rawDelta, atkUser?.linh_thach ?? null, adjustLtFn);
      if (!bal || !bal.ok) {
        return { applied: false, delta: 0, used_today: nextCount, daily_limit: PVE_FREE_DAILY_LT_LIMIT, reward_summary: '' };
      }
      const actualDelta = bal.delta;
      const signStr = actualDelta >= 0 ? `+${actualDelta}` : `${actualDelta}`;
      return {
        applied: true,
        delta: actualDelta,
        used_today: nextCount,
        daily_limit: PVE_FREE_DAILY_LT_LIMIT,
        linh_thach: bal.after,
        reward_summary: `${em('su_linhthach')} PvE Tự Do: **${signStr} Linh Thạch** *(Lượt thưởng hôm nay: ${nextCount}/${PVE_FREE_DAILY_LT_LIMIT} • Ví: ${(bal.after ?? 0).toLocaleString('vi-VN')} LT)*`,
      };
    }

    if (mode === 'pvp' && !isMirror) {
      const usedToday = qRow.pvp_reward_date === today ? Number(qRow.pvp_rewards_today || 0) : 0;
      if (usedToday >= PVP_DAILY_LT_LIMIT) {
        return {
          applied: false,
          delta: 0,
          defender_delta: 0,
          used_today: usedToday,
          daily_limit: PVP_DAILY_LT_LIMIT,
          reward_summary: `${em('su_linhthach')} Đã đạt giới hạn **${PVP_DAILY_LT_LIMIT}/${PVP_DAILY_LT_LIMIT}** trận PvP tính LT hôm nay (giao đấu danh dự 0 LT).`,
        };
      }

      const { rawProg: atkRawProg, guard: atkGuard } = extractPvpGuard(qRow, today);
      const pairAtkCount = hasValidDef ? Number(atkGuard.atk_targets[cleanDefId] || 0) : 0;
      if (hasValidDef && pairAtkCount >= PVP_PER_TARGET_DAILY_LIMIT) {
        return {
          applied: false,
          delta: 0,
          defender_delta: 0,
          used_today: usedToday,
          daily_limit: PVP_DAILY_LT_LIMIT,
          reward_summary: `${em('su_linhthach')} Đã tính thưởng tối đa **${PVP_PER_TARGET_DAILY_LIMIT}/${PVP_PER_TARGET_DAILY_LIMIT}** trận với cùng đối thủ hôm nay (giao đấu danh dự 0 LT).`,
        };
      }

      const atkPwr = Math.max(0, Number(attackerPower) || 0);
      const defPwr = Math.max(0, Number(defenderPower) || 0);
      if (attackerWon && hasValidDef && atkPwr > 0 && defPwr > 0 && defPwr < atkPwr * PVP_ATK_MIN_TARGET_POWER_RATIO) {
        return {
          applied: false,
          delta: 0,
          defender_delta: 0,
          used_today: usedToday,
          daily_limit: PVP_DAILY_LT_LIMIT,
          reward_summary: `${em('su_linhthach')} Giao đấu chỉ điểm (chênh lệch thực lực quá lớn — **0 LT**).`,
        };
      }

      const nextCount = usedToday + 1;
      if (hasValidDef) {
        atkGuard.atk_targets[cleanDefId] = pairAtkCount + 1;
      }
      const { error: qErr } = await supabase.from('user_quests').upsert({
        user_id: cleanAtkId,
        pvp_reward_date: today,
        pvp_rewards_today: nextCount,
        daily_progress: { ...atkRawProg, _pvp_guard: atkGuard },
        updated_at: now.toISOString(),
      }, { onConflict: 'user_id' });
      if (qErr) {
        return { applied: false, delta: 0, reward_summary: '' };
      }

      let atkBal = null;
      let dDelta = 0;

      if (attackerWon) {
        const winLt = rollBattleWinLt();
        const atkDeltaRaw = (await applyLtBonusFn(cleanAtkId, winLt)).finalLt;
        atkBal = await applyAtomicBattleLt(cleanAtkId, atkDeltaRaw, atkUser?.linh_thach ?? null, adjustLtFn);
        if (!atkBal || !atkBal.ok) {
          return { applied: false, delta: 0, used_today: nextCount, daily_limit: PVP_DAILY_LT_LIMIT, reward_summary: '' };
        }
      } else {
        atkBal = await applyAtomicBattleLt(cleanAtkId, -BATTLE_LOSS_LT, atkUser?.linh_thach ?? null, adjustLtFn);
        if (!atkBal || !atkBal.ok) {
          return { applied: false, delta: 0, used_today: nextCount, daily_limit: PVP_DAILY_LT_LIMIT, reward_summary: '' };
        }

        const confiscatedLt = Math.max(0, Math.min(BATTLE_LOSS_LT, -atkBal.delta));
        if (hasValidDef && confiscatedLt > 0) {
          const isSuicidePowerGap = atkPwr > 0 && defPwr > 0 && atkPwr < defPwr * PVP_DEF_MIN_ATTACKER_POWER_RATIO;
          const { rawProg: defRawProg, guard: defGuard } = extractPvpGuard(defQRow, today);
          const defFromAtkCount = Number(defGuard.def_from[cleanAtkId] || 0);
          const defEligible = !isSuicidePowerGap
            && defFromAtkCount < PVP_DEF_PER_ATTACKER_DAILY_LIMIT
            && defGuard.def_wins < PVP_DEF_DAILY_WIN_LIMIT;

          if (defEligible) {
            defGuard.def_wins += 1;
            defGuard.def_from[cleanAtkId] = defFromAtkCount + 1;
            const { error: defQErr } = await supabase.from('user_quests').upsert({
              user_id: cleanDefId,
              daily_progress: { ...defRawProg, _pvp_guard: defGuard },
              updated_at: now.toISOString(),
            }, { onConflict: 'user_id' });
            if (!defQErr) {
              const defBal = await applyAtomicBattleLt(cleanDefId, confiscatedLt, defUserRes?.user?.linh_thach ?? null, adjustLtFn);
              dDelta = defBal?.ok ? defBal.delta : 0;
            }
          }
        }
      }

      const aDelta = atkBal.delta;
      const aSign = aDelta >= 0 ? `+${aDelta}` : `${aDelta}`;
      const dSign = dDelta >= 0 ? `+${dDelta}` : `${dDelta}`;
      return {
        applied: true,
        delta: aDelta,
        defender_delta: dDelta,
        used_today: nextCount,
        daily_limit: PVP_DAILY_LT_LIMIT,
        reward_summary: `${em('su_linhthach')} Thưởng/Phạt PvP: Bên Công **${aSign} LT** • Bên Thủ **${dSign} LT** *(${nextCount}/${PVP_DAILY_LT_LIMIT} trận hôm nay)*`,
      };
    }

    return { applied: false, delta: 0, reward_summary: '' };
  });
}

/**
 * Thống nhất thực thi 1 đòn đánh (chính & phụ) đi qua đầy đủ Né, Giảm ST, Khiên, Nổ Khiên, Phản Đòn, PostDamage & Bất Tử (Bug #5 fixed!)
 */
function executeHit({
  actor,
  target,
  rawBaseDamage,
  elemData,
  rng,
  attacker,
  defender,
  turnNumber,
  role,
  turns,
  label = null,
  forcedDamage = null,
  forcedDefPiercePct = 0,
  forcedShieldPiercePct = 0,
  forcedShieldDamageMult = 1.0,
  forcedDodgeIgnorePct = 0,
  rollForcedDodge = false,
  isExtraStrike = false,
  hitKind = null,
  extraEvents = [],
  selfHit = false,
  fastMode = false,
  mode = null,
  dungeonRules = false,
  collector = null,
  domainEvents = null,
}) {
  const gCtxOpts = { mode, dungeonRules: Boolean(dungeonRules) };
  const resolvedPhase = hitKind || (isExtraStrike ? 'extra_strike' : 'attack');
  let attackPhase;
  let preAttackLabelParts = null;
  if (forcedDamage !== null) {
    const lawSup = getLaw2OffensiveSuppression(actor, target, turnNumber, gCtxOpts);
    const genHitCtx = triggerGenesisPreAttack(actor, target, {
      critRateAdd: 0,
      critDmgBonusPct: 0,
      defPiercePct: 0,
      shieldPiercePct: 0,
      ignoreEnemyDmgRedPct: 0,
      dodgeIgnorePct: 0,
      forcedDodgeIgnore: false,
      bypassGuaranteedDodge: false,
      shieldDamageMult: 1.0,
      lifestealPct: 0,
      dmgMult: 1.0,
      minElemMultiplier: 0,
      bonusTrueDmg: 0,
    }, rng, { ...gCtxOpts, turnNumber, fastMode });
    const dodgeRes = rollForcedDodge && !selfHit && !elemData.isTrueDamage && !lawSup.ignoreDodge && !genHitCtx.forcedDodgeIgnore
      ? evaluateTargetDodgePhase(actor, target, rng, {
        extraDodgeIgnorePct: Math.max(forcedDodgeIgnorePct, Number(genHitCtx.dodgeIgnorePct || 0)),
        dodgeMult: lawSup.dodgeMult ?? 1,
        turnNumber,
        fastMode,
        mode,
        dungeonRules: Boolean(dungeonRules),
        checkGuaranteedDodge: !(lawSup.bypassGuaranteedDodge || genHitCtx.bypassGuaranteedDodge),
      })
      : null;
    if (dodgeRes && !dodgeRes.isGraze) {
      attackPhase = dodgeRes;
    } else {
      const totalDefRed = Math.min(0.75, (target.state?.defDebuffPct || 0) + Number(target.domainRuntime?.incomingDebuffs?.defReductionPct || 0));
      const baseDefTarget = elemData.isTrueDamage ? 0 : Math.max(0, Math.round(target.def * (1 - totalDefRed)));
      const targetAntiPierceCut = getGenesisAntiPierceCut(target, actor, turnNumber, gCtxOpts);
      const { defPiercePct: effDefPierce } = computeEffectiveDefPiercePct(actor, {
        elemData,
        genDefPiercePct: Number(genHitCtx.defPiercePct || 0),
        forcedDefPiercePct,
        includeActorPassives: false,
        targetAntiPierceCut,
        fastMode,
      });
      const effDef = effDefPierce >= 1.0 ? 0 : Math.floor(baseDefTarget * Math.max(0, 1 - effDefPierce));
      const effElemMult = Math.max(Number(elemData.multiplier || 1), Number(genHitCtx.minElemMultiplier || 0));
      const targetTrueRes = getTrueDamageResistPct(target, actor, turnNumber, gCtxOpts);
      const forcedDefMit = effDef / (effDef + 10000);
      let calc = Math.max(50, Math.floor(forcedDamage * 2.00 * (1 - forcedDefMit) * effElemMult * Number(genHitCtx.dmgMult || 1)))
        + Math.floor((Number(genHitCtx.bonusTrueDmg || 0) + Number(genHitCtx.bonusTrueDamage || 0)) * Math.max(0, 1 - targetTrueRes));
      if (dodgeRes?.isGraze) {
        calc = Math.max(1, Math.floor(calc * Number(dodgeRes.grazeMult || 0.5)));
      }
      const { shieldPiercePct: effShieldPierce } = computeEffectiveShieldPiercePct(actor, target, {
        genShieldPiercePct: Number(genHitCtx.shieldPiercePct || 0),
        forcedShieldPiercePct,
        includeActorPassives: false,
        targetAntiPierceCut,
      });
      if (!fastMode) {
        preAttackLabelParts = [
          label,
          dodgeRes?.isGraze ? dodgeRes.haxTriggered : null,
          ...(Array.isArray(genHitCtx.notes) ? genHitCtx.notes : []),
        ].filter(Boolean);
      }
      const mergedLabel = preAttackLabelParts && preAttackLabelParts.length > 0
        ? preAttackLabelParts.join(' + ')
        : null;
      attackPhase = {
        damage: calc,
        isCrit: false,
        isMiss: false,
        isGraze: Boolean(dodgeRes?.isGraze),
        isDodged: false,
        triggerCounter: false,
        defPiercePct: effDefPierce,
        shieldPiercePct: effShieldPierce,
        shieldDamageMult: Math.max(1.0, Number(forcedShieldDamageMult || 1.0), Number(genHitCtx.shieldDamageMult || 1.0)),
        bonusTrueOnShieldBreakPct: 0,
        ignoreEnemyDmgRedPct: Math.min(1.0, Number(genHitCtx.ignoreEnemyDmgRedPct || 0)),
        isTrueDamage: Boolean(elemData.isTrueDamage),
        lifestealPct: Math.min(0.65, Number(genHitCtx.lifestealPct || 0)),
        onHitMaxHpHealPct: 0,
        applyOnHitEffects: null,
        instantExecute: false,
        haxTriggered: mergedLabel,
      };
    }
  } else {
    attackPhase = triggerAttackPhase(actor, target, rawBaseDamage, rng, elemData, {
      deferOnHitEffects: true,
      fastMode,
      turnNumber,
      mode,
      dungeonRules: Boolean(dungeonRules),
    });
  }

  const subSteps = fastMode ? null : [];
  const notes = fastMode ? null : [];
  const pushSubStep = (kind, rawText, { addToNotes = true } = {}) => {
    if (fastMode || !rawText) return;
    const cleaned = cleanInlineMarkdown(rawText);
    if (!cleaned) return;
    subSteps.push({
      kind,
      label: SUBSTEP_LABELS[kind] || SUBSTEP_LABELS.pre_attack,
      text: cleaned,
    });
    if (addToNotes) {
      notes.push(cleaned);
    }
  };

  if (!fastMode) {
    for (const ev of extraEvents || []) {
      pushSubStep('pre_attack', ev);
    }
    if (attackPhase.isMiss) {
      if (attackPhase.haxTriggered) {
        pushSubStep(attackPhase.isDodged ? 'defense' : 'pre_attack', attackPhase.haxTriggered);
      }
    } else if (preAttackLabelParts && preAttackLabelParts.length > 0) {
      for (const p of preAttackLabelParts) {
        pushSubStep('pre_attack', p);
      }
    } else if (attackPhase.haxTriggered) {
      pushSubStep('pre_attack', attackPhase.haxTriggered);
    }
  }

  let actualDamageDealt = 0;
  let absorbedByShield = 0;
  let targetHadShieldAtHit = false;

  if (attackPhase.isMiss) {
    if (attackPhase.isDodged) {
      recordUltimateCombatMetrics(actor, target, { dodgedByTarget: true });
    } else {
      recordUltimateCombatMetrics(actor, target, { missedByActor: true });
    }
  } else {
    const damageRecv = triggerDamageReceived(target, attackPhase.damage, actor, rng, {
      ignoreEnemyDmgRedPct: attackPhase.ignoreEnemyDmgRedPct || 0,
      isTrueDamage: Boolean(attackPhase.isTrueDamage),
      isCrit: Boolean(attackPhase.isCrit),
      turnNumber,
      mode,
      dungeonRules: Boolean(dungeonRules),
      fastMode,
    });
    if (!damageRecv.nullified && typeof attackPhase.applyOnHitEffects === 'function') {
      const onHitNotes = attackPhase.applyOnHitEffects();
      if (!fastMode && onHitNotes.length > 0) {
        for (const hn of onHitNotes) pushSubStep('on_hit', hn);
      }
    }
    if (!damageRecv.nullified && !selfHit && isVampirePetType(actor.petType) && actor.currentHp > 0 && (actor.state?.haxLockedTurns || 0) === 0) {
      const hasBurnOrPoison = Boolean(target.state?.burnTurns > 0 || target.state?.poisonActive);
      if (attackPhase.isCrit || hasBurnOrPoison) {
        const actorSide = actor.domainRuntime?.side || null;
        const targetSide = target.domainRuntime?.side || null;
        if (actorSide && targetSide && isVampireHuyetVucSide(actorSide)) {
          const burnRes = applyVampireDomainVeinBurn(actorSide, targetSide, 1, {
            sourceLabel: attackPhase.isCrit ? 'Huyết Bạo Bào Mạch' : 'Huyết Độc Bào Mạch',
            ownerId: actor.id,
            targetName: target.name,
          });
          if (burnRes.drained > 0 && !fastMode) {
            pushSubStep('on_hit', `Bào -${burnRes.drained} Linh Mạch địch${burnRes.brokeEnemyDomain ? ' (Vỡ Vực → Mode Shock!)' : ''}`);
          }
          if (burnRes.brokeEnemyDomain) {
            if (attacker?.domainRuntime?.side && defender?.domainRuntime?.side) {
              const syncEvents = [];
              syncDomainModifiersAndMaxHp(
                attacker,
                defender,
                { attacker: attacker.domainRuntime.side, defender: defender.domainRuntime.side },
                syncEvents,
                turnNumber,
                gCtxOpts,
              );
              if (!fastMode && syncEvents.length > 0) {
                for (const ev of syncEvents) {
                  if (ev?.skill) pushSubStep('on_hit', ev.skill);
                }
              }
            }
            const shockEvents = [];
            syncVampireModeShockState(actor, [target], turnNumber, shockEvents, { ...gCtxOpts, fastMode });
            if (!fastMode && shockEvents.length > 0) {
              for (const sev of shockEvents) {
                if (sev?.skill) pushSubStep('on_hit', sev.skill);
              }
            }
          }
        }
      }
    }
    if (!fastMode) {
      for (const ev of damageRecv.events || []) {
        if (ev?.skill) pushSubStep('defense', ev.skill);
      }
    }

    let dmgToApply = damageRecv.finalDamage;
    const hadShield = target.shield || 0;
    targetHadShieldAtHit = hadShield > 0;
    const targetHadShieldOrBuff = hadShield > 0
      || (target.state?.damageReductionTurns || 0) > 0
      || Boolean(target.state?.ultAtkBuff)
      || Boolean(target.state?.ultDefBuff)
      || Boolean(target.state?.ultSpdBuff)
      || (target.state?.ultDodgeBuffTurns || 0) > 0
      || (target.state?.ultTrueDmgResistTurns || 0) > 0
      || (target.state?.ultShieldReflectTurns || 0) > 0
      || Boolean(target.domainRuntime?.own?.active);

    const hitDmgType = attackPhase.isTrueDamage ? 'true' : (attackPhase.isCrit ? 'crit' : 'phys');
    const hitAbs = absorbDamageWithShield(target, dmgToApply, {
      damageType: hitDmgType,
      pierceRatio: Number(attackPhase.shieldPiercePct) || 0,
      shieldDamageMult: Number(attackPhase.shieldDamageMult) || 1.0,
      minHp: 0,
      turnNumber,
      attacker: actor,
      ...gCtxOpts,
    });
    absorbedByShield = hitAbs.absorbed;
    actualDamageDealt = hitAbs.hpLoss;

    if (!fastMode) {
      if (absorbedByShield > 0) {
        pushSubStep('shield', `khiên chặn ${absorbedByShield.toLocaleString('vi-VN')}`, { addToNotes: false });
      } else if (hadShield > 0 && actualDamageDealt > 0 && (attackPhase.isTrueDamage || Number(attackPhase.shieldPiercePct || 0) >= 1)) {
        pushSubStep('shield', `Xuyên 100% khiên (${hadShield.toLocaleString('vi-VN')} khiên bị bỏ qua)`, { addToNotes: false });
      }
    }

    if (hadShield > 0 && target.shield === 0) {
      if (attackPhase.bonusTrueOnShieldBreakPct > 0) {
        const breakBonus = Math.floor(target.maxHp * attackPhase.bonusTrueOnShieldBreakPct * (1 - getTrueDamageResistPct(target, actor, turnNumber, gCtxOpts)));
        const brRes = guardGenesisIncomingHpChange(target, breakBonus, turnNumber, { attacker: actor, minHp: 0, channel: 'true_damage', ...gCtxOpts });
        actualDamageDealt += brRes.appliedLoss;
        if (!fastMode) pushSubStep('shield', `Vỡ Khiên +${brRes.appliedLoss.toLocaleString('vi-VN')} ST Chuẩn`);
      }
      if (target.state.shieldExplodePct > 0) {
        const pct = target.state.shieldExplodePct;
        target.state.shieldExplodePct = 0;
        if (!isCombatantImmortal(actor)) {
          const explodeDmg = Math.floor(target.maxHp * pct * (1 - getTrueDamageResistPct(actor, target, turnNumber, gCtxOpts)));
          const exRes = guardGenesisIncomingHpChange(actor, explodeDmg, turnNumber, {
            attacker: target,
            minHp: 0,
            channel: 'shield_explode',
            ...gCtxOpts,
          });
          if (!fastMode && exRes.appliedLoss > 0) {
            pushSubStep('shield', `Nổ Hộ Thuẫn (-${exRes.appliedLoss.toLocaleString('vi-VN')} ST chuẩn, bỏ qua khiên)`);
          }
          if (actor.currentHp <= 0) {
            const li = triggerLethalInterception(actor, target, rng, turnNumber, gCtxOpts);
            if (!fastMode && li.survived && li.skill) pushSubStep('lethal', li.skill);
          }
        } else {
          pushSubStep('shield', 'Kim Thân Miễn Nhiễm Nổ Hộ Thuẫn');
        }
      }
    }
    recordUltimateCombatMetrics(actor, target, {
      damageDealt: actualDamageDealt + absorbedByShield,
      isCrit: attackPhase.isCrit,
      shieldAbsorbed: absorbedByShield,
      enemyShieldBroken: absorbedByShield > 0 && target.shield === 0,
      ownShieldBroken: absorbedByShield > 0 && target.shield === 0,
      hitOnBuffed: targetHadShieldOrBuff,
    });

    const lifestealBaseDmg = (attackPhase.lifestealPiercesShield || isVampirePetType(actor.petType))
      ? (actualDamageDealt + absorbedByShield)
      : actualDamageDealt;
    if (attackPhase.lifestealPct > 0 && lifestealBaseDmg > 0 && actor.currentHp > 0 && !selfHit) {
      const healed = applyHeal(actor, lifestealBaseDmg * attackPhase.lifestealPct);
      if (!fastMode && healed > 0) pushSubStep('sustain', `Hút Máu +${healed.toLocaleString('vi-VN')}`);
    }

    if (!damageRecv.nullified && attackPhase.onHitMaxHpHealPct > 0 && actor.currentHp > 0 && !selfHit) {
      const healed = applyHeal(actor, actor.maxHp * attackPhase.onHitMaxHpHealPct);
      if (!fastMode && healed > 0) pushSubStep('sustain', `Hồi Đòn Đánh +${healed.toLocaleString('vi-VN')} HP`);
    }

    if ((damageRecv.reflectedDamage > 0 || target._lastReflectMeta?.cappedReflectPct > 0) && actor.currentHp > 0 && !selfHit) {
      if (isCombatantImmortal(actor)) {
        target._lastReflectMeta = null;
        pushSubStep('reflect', 'Kim Thân Miễn Nhiễm Phản Đòn');
      } else {
        const refRes = applyPostShieldReflect(target, actor, damageRecv, actualDamageDealt, absorbedByShield, { turnNumber, ...gCtxOpts });
        const totalRefOut = refRes.hpLoss + refRes.absorbed;
        if (totalRefOut > 0) {
          if (actor.state?.ultimate?.active) actor.state.ultimate.dmgTaken += totalRefOut;
          if (target.state?.ultimate?.active) target.state.ultimate.dmgDealt += totalRefOut;
          if (!fastMode) {
            const shTag = refRes.absorbed > 0 ? ` (khiên chặn ${refRes.absorbed.toLocaleString('vi-VN')})` : '';
            pushSubStep('reflect', `Phản Đòn -${refRes.hpLoss.toLocaleString('vi-VN')} ST${shTag}`);
          }
        }
        if (actor.currentHp <= 0) {
          const li = triggerLethalInterception(actor, target, rng, turnNumber, gCtxOpts);
          if (!fastMode && li.survived && li.skill) pushSubStep('lethal', li.skill);
        }
      }
    }

    if (damageRecv.counterStrikeDamage > 0 && actor.currentHp > 0 && !selfHit) {
      if (isCombatantImmortal(actor)) {
        pushSubStep('reflect', 'Kim Thân Miễn Nhiễm Phản Trảm');
      } else {
        const ctrRes = absorbDamageWithShield(actor, damageRecv.counterStrikeDamage, {
          damageType: 'counter_strike',
          pierceRatio: damageRecv.counterStrikeShieldPierce ?? 0.25,
          minHp: 0,
          turnNumber,
          attacker: target,
          ...gCtxOpts,
        });
        if (actor.state?.ultimate?.active) actor.state.ultimate.dmgTaken += ctrRes.hpLoss + ctrRes.absorbed;
        if (target.state?.ultimate?.active) target.state.ultimate.dmgDealt += ctrRes.hpLoss + ctrRes.absorbed;
        if (!fastMode) {
          const shTag = ctrRes.absorbed > 0 ? ` (khiên chặn ${ctrRes.absorbed.toLocaleString('vi-VN')})` : '';
          pushSubStep('reflect', `Phản Trảm -${ctrRes.hpLoss.toLocaleString('vi-VN')} ST${shTag}`);
        }
        if (actor.currentHp <= 0) {
          const li = triggerLethalInterception(actor, target, rng, turnNumber, gCtxOpts);
          if (!fastMode && li.survived && li.skill) pushSubStep('lethal', li.skill);
        }
      }
    }

    if (actor.currentHp <= 0 && !selfHit) {
      const liRecv = triggerLethalInterception(actor, target, rng, turnNumber, gCtxOpts);
      if (!fastMode && liRecv.survived && liRecv.skill) pushSubStep('lethal', liRecv.skill);
    }

    if (target.currentHp > 0) {
      const postEvents = triggerPostDamage(target, actor, {
        incomingDamage: actualDamageDealt + absorbedByShield,
        damageDealt: actualDamageDealt,
        absorbedByShield,
        shieldConsumed: hitAbs.shieldConsumed,
        isCrit: Boolean(attackPhase.isCrit),
        isExtraStrike: Boolean(isExtraStrike),
        nullified: Boolean(damageRecv.nullified),
        turnNumber,
        allies: [actor],
        enemies: [target],
        fastMode,
        rng,
        ...gCtxOpts,
      });
      if (!fastMode) {
        for (const pev of postEvents) {
          if (pev?.skill) pushSubStep('post_damage', pev.skill);
        }
      }
    }
    for (const liEv of resolveLethalForUnits([target, actor], (u) => (u === target ? actor : target), rng, turnNumber, gCtxOpts)) {
      if (!fastMode && liEv?.skill) pushSubStep('lethal', liEv.skill);
    }
  }

  if (!fastMode && turns) {
    const cleanNotes = dedupeNoteList(notes, absorbedByShield);
    const shieldBypassed = Boolean(attackPhase.isTrueDamage || Number(attackPhase.shieldPiercePct || 0) >= 1);
    const turnItem = {
      turn: turnNumber,
      actor: role,
      action: attackPhase.isMiss ? 'miss' : 'attack',
      phase: resolvedPhase,
      selfHit: Boolean(selfHit),
      damage: actualDamageDealt,
      absorbedByShield,
      isCrit: attackPhase.isCrit,
      isTrueDamage: Boolean(attackPhase.isTrueDamage),
      shieldBypassed,
      targetHadShield: targetHadShieldAtHit,
      attackerShield: attacker.shield || 0,
      defenderShield: defender.shield || 0,
      elementAdvantage: elemData.elementAdvantage,
      steps: subSteps,
      haxTriggered: cleanNotes.length > 0 ? cleanNotes.join(' • ') : null,
      attackerHp: attacker.currentHp,
      defenderHp: defender.currentHp,
    };
    turns.push(turnItem);

    if (collector) {
      const critLabel = attackPhase.isCrit ? ' [CRIT]' : '';
      const shieldSuffix = absorbedByShield > 0 ? ` (khiên chặn ${absorbedByShield.toLocaleString('vi-VN')})` : '';
      const bypassSuffix = (targetHadShieldAtHit && absorbedByShield === 0 && actualDamageDealt > 0 && shieldBypassed)
        ? ' • Xuyên khiên'
        : '';
      const headline = attackPhase.isMiss
        ? `**${actor.petName}** → **${target.petName}**: Trượt (${cleanNotes[0] || attackPhase.haxTriggered || 'Né'})`
        : (selfHit
            ? `**${actor.petName}** *(Tự đánh bản thân)*: **-${actualDamageDealt.toLocaleString('vi-VN')} HP**${critLabel}${shieldSuffix}${bypassSuffix}`
            : `**${actor.petName}** → **${target.petName}**: **-${actualDamageDealt.toLocaleString('vi-VN')} HP**${critLabel}${shieldSuffix}${bypassSuffix}`);
      collector.push({
        phase: resolvedPhase,
        actor: actor.petName,
        target: target.petName,
        headline,
        subSteps,
        hpText: `HP: ${attacker.currentHp.toLocaleString('vi-VN')} / ${defender.currentHp.toLocaleString('vi-VN')} | Khiên: ${(attacker.shield || 0).toLocaleString('vi-VN')} / ${(defender.shield || 0).toLocaleString('vi-VN')}`,
        ko: target.currentHp <= 0 || attacker.currentHp <= 0,
      });
    }
  }

  return { attackPhase, actualDamageDealt };
}

/**
 * Điều phối trận chiến Linh Thú theo lượt (Turn-based Pet Battle Simulation)
 */
/**
 * Xây dựng snapshot thuần tiền-chiến (KHÔNG chạy hiệp chiến đấu nào) để render Preview Card
 * & Web Soi HAX trước trận mà tuyệt đối không rò rỉ chỉ số sau trận hay lưu battle_logs.
 */
export async function buildPreBattleSnapshotResult(attackerInput, defenderInput, opts = {}) {
  const ignoreDiscontent = Boolean(opts.ignoreDiscontent || opts.mode === 'bet_arena');
  const [attacker, defender] = await Promise.all([
    compileCombatant(attackerInput, 'attacker', ignoreDiscontent ? { ignoreDiscontent: true } : {}),
    compileCombatant(defenderInput, 'defender', ignoreDiscontent ? { ignoreDiscontent: true } : {}),
  ]);
  const elAdv = getElementalAdvantage(attacker.element, defender.element);
  const domainState = initDomainBattleState(attacker, defender);
  const snap = (c) => ({
    id: c.id,
    name: c.name,
    avatarUrl: c.avatarUrl || null,
    userLevel: c.userLevel || 1,
    avatarFrame: c.avatarFrame || 'default',
    petName: c.petName,
    petType: c.petType,
    isEvolved: Boolean(c.isEvolved),
    isHonNguyen: Boolean(c.isHonNguyen),
    suppressFuyumiSupreme: Boolean(c.suppressFuyumiSupreme || c.pet?.suppress_fuyumi_supreme),
    tierRank: Number(c.tierRank ?? getTierRank(c)),
    genesisSkill: c.genesisSkill || (c.isHonNguyen ? getGenesisSkillMeta(c) : null),
    ultimateDef: c.ultimateDef || null,
    petHaxName: c.petHaxName || c.pet?.hax_skill || null,
    petHaxDesc: c.petHaxDesc || c.pet?.hax_description || null,
    phapTuong: c.phapTuong || null,
    phapTuongEffects: c.phapTuongEffects || null,
    setBonus: c.setBonus || null,
    ultCount: 0,
    petRarity: c.petRarity || 'Phàm Phẩm',
    petIcon: c.petIcon || petEmoji(c.petType, em('su_pet_paw'), Boolean(c.isEvolved), Boolean(c.isHonNguyen)),
    element: c.element,
    level: c.level,
    star: c.star,
    enchantGrade: c.enchantGrade || c.enchant_grade || 'D',
    enchant_grade: c.enchantGrade || c.enchant_grade || 'D',
    atk: c.atk,
    def: c.def,
    spd: c.spd,
    maxHp: c.maxHp,
    finalHp: c.maxHp,
    shield: 0,
    critRate: c.critRate,
    equipment: c.equipment,
    domainLoadout: c.domainLoadout || {},
    hax: c.hax,
    reviveUsed: Boolean(c.state?.reviveUsed),
    cheatDeathUsed: Boolean(c.state?.cheatDeathUsed),
    pendingLethalCheck: Boolean(c.state?._pendingLethalCheck),
  });

  const matchupText = elAdv?.description || ((elAdv?.isTrueDamage || elAdv?.defPiercePct > 0)
    ? 'Hệ Hỗn Độn: +20% Sát Thương xuyên giáp'
    : 'Ngũ Hành Cân Bằng');

  return {
    battleId: String(opts.battleId || 'preview'),
    mode: opts.mode || 'bet_arena',
    initialHp: { attacker: attacker.maxHp, defender: defender.maxHp },
    finalHp: { attacker: attacker.maxHp, defender: defender.maxHp },
    elementalAdvantage: elAdv,
    domainSummary: {
      attacker: domainState.attacker,
      defender: domainState.defender,
    },
    combatants: {
      attacker: snap(attacker),
      defender: snap(defender),
    },
    untruncatedLogLines: [`• **Tương khắc:** ${matchupText}`, '**Diễn Biến**'],
  };
}

export async function simulateBattle(attackerUserOrId, defenderUserOrId, options = {}) {
  const safeOptions = options || {};
  const maxTurns = Math.max(1, Math.min(100, Number(safeOptions.maxTurns) || 60));
  const channelId = safeOptions.channelId ? String(safeOptions.channelId).trim() : null;

  const isFreePve = safeOptions.mode === 'pve_free' || defenderUserOrId === 'pve_free' || !defenderUserOrId;
  const mode = safeOptions.mode || (isFreePve ? 'pve_free' : 'pvp');
  const rng = typeof safeOptions.rng === 'function'
    ? safeOptions.rng
    : createRng(safeOptions.seed, safeOptions.useStrongRng === true || mode === 'bet_arena');

  // Stage 1 Parallel Preload: activePetRow, busyExplorationAssets, discontentState & profiles cho cả 2 phía!
  const rawAttackerId = typeof attackerUserOrId === 'string'
    ? attackerUserOrId.replace(/[<@!>]/g, '').trim()
    : String(attackerUserOrId?.user_id || attackerUserOrId?.userId || '').replace(/[<@!>]/g, '').trim();
  const rawDefenderId = typeof defenderUserOrId === 'string'
    ? defenderUserOrId.replace(/[<@!>]/g, '').trim()
    : String(defenderUserOrId?.user_id || defenderUserOrId?.userId || '').replace(/[<@!>]/g, '').trim();
  const isSnowflake = (v) => /^[0-9]{15,22}$/.test(String(v));
  const atkIsSnowflake = isSnowflake(rawAttackerId);
  const defIsSnowflake = mode !== 'pve_free' && isSnowflake(rawDefenderId);

  const isPrecompiledUnit = (u) => Boolean(u && u.currentHp !== undefined && u.maxHp !== undefined && u.petName !== undefined);
  const needsProfileFetch = (u) => {
    if (isPrecompiledUnit(u)) return false;
    if (typeof u === 'string') return true;
    if (typeof u === 'object' && u !== null) {
      return !(u.pet && (u.username || u.name || u.userId || u.user_id));
    }
    return false;
  };
  const atkNeedsProfile = needsProfileFetch(attackerUserOrId);
  const defNeedsProfile = mode !== 'pve_free' && needsProfileFetch(defenderUserOrId);
  const atkProfileId = typeof attackerUserOrId === 'string'
    ? rawAttackerId
    : (attackerUserOrId?.userId || attackerUserOrId?.user_id || 'unknown');
  const defProfileId = typeof defenderUserOrId === 'string'
    ? rawDefenderId
    : (defenderUserOrId?.userId || defenderUserOrId?.user_id || 'unknown');

  const activePetPromise = (supabase && atkIsSnowflake && !safeOptions.skipExplorerPetCheck)
    ? supabase
        .from('user_pets')
        .select('pet_name, status')
        .eq('user_id', String(rawAttackerId))
        .eq('is_active', true)
        .maybeSingle()
        .then((res) => res?.data || null, () => null)
    : Promise.resolve(null);

  const atkBusyExpPromise = safeOptions.preloadedAttackerBusyExp !== undefined
    ? Promise.resolve(safeOptions.preloadedAttackerBusyExp)
    : (!safeOptions.skipExplorerCheck && atkIsSnowflake
        ? getUserBusyExplorationAssets(rawAttackerId).catch(() => null)
        : Promise.resolve(undefined));

  const atkDiscPromise = (mode !== 'bet_arena' && atkIsSnowflake && !safeOptions.ignoreDiscontent)
    ? (safeOptions.preloadedDiscontentState !== undefined
        ? Promise.resolve(safeOptions.preloadedDiscontentState)
        : getActivePetDiscontentState(rawAttackerId).catch(() => null))
    : Promise.resolve(undefined);

  const atkProfilePromise = atkNeedsProfile
    ? getProfileData(atkProfileId)
    : Promise.resolve(null);

  const isMirrorIds = defIsSnowflake && atkIsSnowflake && String(rawDefenderId) === String(rawAttackerId);
  const defBusyExpPromise = mode === 'pve_free'
    ? Promise.resolve(undefined)
    : (safeOptions.preloadedDefenderBusyExp !== undefined
        ? Promise.resolve(safeOptions.preloadedDefenderBusyExp)
        : (!safeOptions.skipExplorerCheck && defIsSnowflake
            ? (isMirrorIds ? atkBusyExpPromise : getUserBusyExplorationAssets(rawDefenderId).catch(() => null))
            : Promise.resolve(undefined)));

  const defDiscPromise = (mode !== 'pve_free' && mode !== 'bet_arena' && defIsSnowflake && !safeOptions.ignoreDiscontent)
    ? (isMirrorIds ? atkDiscPromise : getActivePetDiscontentState(rawDefenderId).catch(() => null))
    : Promise.resolve(undefined);

  const defProfilePromise = defNeedsProfile
    ? (atkNeedsProfile && String(defProfileId) === String(atkProfileId)
        ? atkProfilePromise
        : getProfileData(defProfileId))
    : Promise.resolve(null);

  const [
    activePetRow,
    atkBusyExp,
    atkDiscState,
    atkProfile,
    defBusyExp,
    defDiscState,
    defProfile,
  ] = await Promise.all([
    activePetPromise,
    atkBusyExpPromise,
    atkDiscPromise,
    atkProfilePromise,
    defBusyExpPromise,
    defDiscPromise,
    defProfilePromise,
  ]);

  // Chặn nếu Linh Thú chính của người khiêu chiến đang bận đi Khám Phá (/explorer) hoặc Trọng Thương!
  if (activePetRow?.status === 'exploring') {
    return {
      success: false,
      status: 400,
      error: 'PET_BUSY_EXPLORING',
      message: `${uiEm('ui_compass_dir')} Linh Thú chính **${activePetRow.pet_name}** của bạn hiện đang đi **Khám Phá Bản Đồ** (\`/explorer\`) nên không thể tham gia PvP/PvE!\n• Bạn có thể dùng \`/linhthu\` chuyển sang một **Linh Thú phụ đang rảnh** làm Pet chính để tiếp tục chiến đấu bình thường.`,
    };
  }
  if (activePetRow?.status === 'injured') {
    return {
      success: false,
      status: 400,
      error: 'PET_INJURED',
      message: `${uiEm('ui_heal_band')} Linh Thú chính **${activePetRow.pet_name}** đang bị **Trọng Thương** sau chuyến khám phá! Hãy dùng **Cửu Chuyển Hoàn Hồn Lộ** trong \`/explorer\` hoặc đổi sang Linh Thú khác.`,
    };
  }

  // Chặn 100% Đình Công CHỈ cho attacker (KHÔNG chặn defender), đặt TRƯỚC markBattleCooldown!
  // Khớp teamTowerService.js:360-368: vacation_mode không miễn Đình Công 100% khi Pet đang ở trạng thái ready!
  const atkPetStatus = String(activePetRow?.status || atkDiscState?.pet?.status || 'ready').toLowerCase();
  const atkCombatFrozen = atkPetStatus === 'exploring' || atkPetStatus === 'injured';
  const atkIsDiscontentStruck = Boolean(
    atkDiscState?.isStrike
    || (atkDiscState?.hasPet && !atkCombatFrozen && Number(atkDiscState.discontent || 0) >= 100),
  );
  if (atkIsDiscontentStruck) {
    return {
      success: false,
      status: 400,
      error: 'PET_DISCONTENT_STRIKE',
      discontent: atkDiscState.discontent,
      message: `${em('pet_wallet_pouch', uiEm('ui_warn'))} Linh Thú chính **${atkDiscState.pet?.pet_name || 'Linh Thú'}** đang **Đình Công (100% Khó Chịu)** vì thiếu tiêu vặt!\n• Hãy mở \`/quanli\` dùng **Bồi Thường Khẩn (1x ngân sách min)** để hạ ngay \`100% -> 65%\` hoặc cấp ví tiêu vặt cho bé.`,
    };
  }

  if (safeOptions.enforceCooldown === true) {
    const rawCdUid = rawAttackerId;
    const cd = checkBattleCooldown(rawCdUid);
    if (cd.blocked) {
      return {
        success: false,
        status: 200,
        error: 'BATTLE_COOLDOWN',
        cooldown_seconds: cd.waitSeconds,
        remaining_ms: cd.remainingMs,
        message: `${em('su_thunder_hax')} Đạo hữu thao tác quá nhanh! Vui lòng chờ **${cd.waitSeconds} giây** để Linh Thú hồi sức rồi hãy khiêu chiến trận tiếp theo.`,
      };
    }
    markBattleCooldown(rawCdUid);
  }

  const combatantOpts = (mode === 'bet_arena' || safeOptions.ignoreDiscontent) ? { ignoreDiscontent: true } : {};
  const atkCompileOpts = {
    ...combatantOpts,
    ...(safeOptions.skipExplorerCheck ? { skipExplorerCheck: true } : {}),
    ...(atkBusyExp !== undefined ? { preloadedBusyExp: atkBusyExp } : {}),
    ...(atkDiscState !== undefined ? { preloadedDiscontentState: atkDiscState } : {}),
  };
  const defCompileOpts = {
    ...combatantOpts,
    ...(safeOptions.skipExplorerCheck ? { skipExplorerCheck: true } : {}),
    ...(defBusyExp !== undefined ? { preloadedBusyExp: defBusyExp } : {}),
    ...(defDiscState !== undefined ? { preloadedDiscontentState: defDiscState } : {}),
  };
  const atkInput = atkProfile || (typeof attackerUserOrId === 'string' ? rawAttackerId : attackerUserOrId);
  const defInput = defProfile || (typeof defenderUserOrId === 'string' ? rawDefenderId : defenderUserOrId);

  let attacker = null;
  let defender = null;
  let opponentBand = null;

  if (mode === 'pve_free') {
    attacker = await compileCombatant(atkInput, 'attacker', atkCompileOpts);
    const pve = await resolveFreePveOpponent(attacker, rng);
    defender = pve.combatant;
    opponentBand = pve.band;
  } else {
    [attacker, defender] = await Promise.all([
      compileCombatant(atkInput, 'attacker', atkCompileOpts),
      compileCombatant(defInput, 'defender', defCompileOpts),
    ]);
  }

  if (safeOptions.dungeonRules) {
    attacker.state.dungeonNoHeal = true;
    attacker.state.dungeonHalfShield = true;
    attacker.state.dungeonNoRevive = true;
    const fb = safeOptions.playerFloorBuffs || {};
    if (fb.atkMult) attacker.atk = Math.max(100, Math.round(attacker.atk * (1 + Number(fb.atkMult))));
    if (fb.defMult) attacker.def = Math.max(50, Math.round(attacker.def * (1 + Number(fb.defMult))));
    if (fb.critAdd) attacker.critRate = Math.min(0.85, Math.max(0.05, Number(attacker.critRate || 0.05) + Number(fb.critAdd)));
    if (Number.isFinite(Number(safeOptions.playerInitialHp)) && Number(safeOptions.playerInitialHp) > 0) {
      attacker.currentHp = Math.max(1, Math.min(attacker.maxHp, Math.round(Number(safeOptions.playerInitialHp))));
    }
  }

  attacker.initialMaxHp = Math.max(1, Number(attacker.maxHp || 1));
  defender.initialMaxHp = Math.max(1, Number(defender.maxHp || 1));
  const initialHp = {
    attacker: attacker.maxHp,
    defender: defender.maxHp,
  };
  const gCtxOpts = {
    mode,
    dungeonRules: Boolean(safeOptions.dungeonRules),
    suddenDeathEnabled: safeOptions.suddenDeathEnabled,
    suddenDeathStartTurn: safeOptions.suddenDeathStartTurn,
    symmetricSuddenDeath: Boolean(safeOptions.symmetricSuddenDeath),
  };
  if (attacker.state) attacker.state._totalDmgDealt = 0;
  if (defender.state) defender.state._totalDmgDealt = 0;

  applyUnitSynergyPreBattle([attacker, defender]);
  initGenesisBattleState([attacker], [defender], gCtxOpts);
  applyUnitSynergyGenesisBonus([attacker, defender]);

  const turns = [];
  const legacyStartEvents = triggerBattleStart(attacker, defender, rng, gCtxOpts) || [];
  const genesisStartEvents = triggerGenesisBattleStart([attacker], [defender], rng, gCtxOpts) || [];
  const synergyStartEvents = applyUnitSynergyStartShields([attacker, defender], { fastMode: false });
  const startLethalEvents = resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, 1, gCtxOpts)
    .map((ev) => ({ actor: ev.unit.id, action: 'immortal', skill: ev.skill }));
  const battleStartEvents = [...genesisStartEvents, ...legacyStartEvents, ...synergyStartEvents, ...startLethalEvents];
  const domainState = initDomainBattleState(attacker, defender);
  const domainEvents = [];
  const domainLethalEvents = [];

  const computeAttackerFirst = (turnNum = 1) => {
    const atkGenFirst = getGenesisFirstStrikeTier(attacker, turnNum);
    const defGenFirst = getGenesisFirstStrikeTier(defender, turnNum);
    if (atkGenFirst !== defGenFirst) return atkGenFirst > defGenFirst;
    const atkHasSpeedPriority = hasFirstStrikePriority(attacker);
    const defHasSpeedPriority = hasFirstStrikePriority(defender);
    if (atkHasSpeedPriority && !defHasSpeedPriority) return true;
    if (!atkHasSpeedPriority && defHasSpeedPriority) return false;
    return getEffectiveCombatSpd(attacker) >= getEffectiveCombatSpd(defender);
  };
  let attackerFirst = computeAttackerFirst(1);

  const formatDomainTurnInfo = () => {
    const da = domainState.attacker;
    const dd = domainState.defender;
    if (!da.hasDomain && !dd.hasDomain) return '';
    const fa = da.hasDomain ? `${da.domain.name}: ${da.indestructible ? '∞' : da.energy}/${da.indestructible ? '∞' : da.maxEnergy}` : 'Trống';
    const fb = dd.hasDomain ? `${dd.domain.name}: ${dd.indestructible ? '∞' : dd.energy}/${dd.indestructible ? '∞' : dd.maxEnergy}` : 'Trống';
    return `Linh Mạch: ${fa} vs ${fb}`;
  };

  const openingCollector = createTurnChronoCollector(0);
  const openingHpText = `HP: ${attacker.currentHp.toLocaleString('vi-VN')} / ${defender.currentHp.toLocaleString('vi-VN')} | Khiên: ${(attacker.shield || 0).toLocaleString('vi-VN')} / ${(defender.shield || 0).toLocaleString('vi-VN')}`;
  if (battleStartEvents.length > 0) {
    for (const ev of battleStartEvents) {
      const actorPet = ev.actor === attacker.id ? attacker.petName : defender.petName;
      openingCollector.push({
        phase: ev.action === 'immortal' ? 'lethal' : 'opening',
        actor: actorPet,
        headline: `**${actorPet}**: ${cleanInlineMarkdown(ev.skill)}`,
        subSteps: [],
        hpText: openingHpText,
      });
    }
  } else {
    openingCollector.push({
      phase: 'opening',
      actor: attacker.petName,
      target: defender.petName,
      headline: 'Đôi bên chuẩn bị khai chiến!',
      subSteps: [],
      hpText: openingHpText,
    });
  }

  const openingTurnOrder = (attackerFirst ? [attacker, defender] : [defender, attacker]).map((u) => ({
    name: u.name,
    petName: u.petName,
    side: u === attacker ? 'A' : 'B',
    spd: getEffectiveCombatSpd(u),
  }));

  const turnSnapshots = [
    {
      turn: 0,
      isFinal: false,
      domainAtkEnergy: domainState.attacker.energy,
      domainDefEnergy: domainState.defender.energy,
      domainLabel: formatDomainTurnInfo(),
      turnOrder: openingTurnOrder,
      structuredEvents: openingCollector.getEntries(),
      hpBars: [
        { side: 'A', label: `${attacker.name} (${attacker.petName})`, hp: attacker.currentHp, prevHp: initialHp.attacker, maxHp: initialHp.attacker, shield: attacker.shield || 0 },
        { side: 'B', label: `${defender.name} (${defender.petName})`, hp: defender.currentHp, prevHp: initialHp.defender, maxHp: initialHp.defender, shield: defender.shield || 0 },
      ],
      events: battleStartEvents.length > 0
        ? battleStartEvents.map((ev) => `• ${em('su_thunder_hax')} **${ev.actor === attacker.id ? attacker.petName : defender.petName}**: ${cleanInlineMarkdown(ev.skill)}`)
        : ['• Đôi bên chuẩn bị khai chiến!'],
    },
  ];

  let turnNumber = 0;
  let lastSuddenDeathResult = null;

  while (attacker.currentHp > 0 && defender.currentHp > 0 && turnNumber < maxTurns) {
    turnNumber += 1;
    resetTurnGenesisBudgets([attacker, defender], turnNumber);
    const prevAtkHp = attacker.currentHp;
    const prevDefHp = defender.currentHp;
    const startTurnIdx = turns.length;
    const turnDomLogLines = [];
    const turnCollector = createTurnChronoCollector(turnNumber);
    const fmtHpText = () => `HP: ${attacker.currentHp.toLocaleString('vi-VN')} / ${defender.currentHp.toLocaleString('vi-VN')} | Khiên: ${(attacker.shield || 0).toLocaleString('vi-VN')} / ${(defender.shield || 0).toLocaleString('vi-VN')}`;

    if (turnNumber >= 2) {
      const dEvs = processTurnDomainPhase(turnNumber, attacker, defender, domainState, rng, gCtxOpts) || [];
      if (dEvs.length > 0) {
        domainEvents.push(...dEvs.map((e) => ({ ...e, turn: turnNumber })));
        for (const ev of dEvs) {
          const petLabel = ev.actor === attacker.id ? attacker.petName : defender.petName;
          const cleanSkill = cleanInlineMarkdown(ev.skill);
          turnDomLogLines.push(`• ${em('su_realm_star')} **[Linh Vực • ${petLabel}]** ${cleanSkill}`);
          turnCollector.push({
            phase: 'domain',
            actor: petLabel,
            headline: `**${petLabel}**: ${cleanSkill}`,
            subSteps: ev.desc && cleanInlineMarkdown(ev.desc) !== cleanSkill
              ? [{ kind: 'pre_attack', label: SUBSTEP_LABELS.pre_attack, text: ev.desc }]
              : [],
            hpText: fmtHpText(),
          });
        }
      }
      for (const liEv of resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gCtxOpts)) {
        if (liEv?.skill) {
          const cleanLi = cleanInlineMarkdown(liEv.skill);
          domainLethalEvents.push({ turn: turnNumber, petName: liEv.unit.petName, skill: cleanLi });
          turnDomLogLines.push(`• ${em('su_shield_def')} **[Bất Tử • ${liEv.unit.petName}]** ${cleanLi}`);
          turnCollector.push({
            phase: 'lethal',
            actor: liEv.unit.petName,
            headline: `**${liEv.unit.petName}**: ${cleanLi}`,
            subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
            hpText: fmtHpText(),
          });
        }
      }
    }

    attackerFirst = computeAttackerFirst(turnNumber);
    const order = attackerFirst
      ? [{ actor: attacker, target: defender, role: 'attacker' }, { actor: defender, target: attacker, role: 'defender' }]
      : [{ actor: defender, target: attacker, role: 'defender' }, { actor: attacker, target: defender, role: 'attacker' }];
    const turnOrder = order.map((s) => ({
      name: s.actor.name,
      petName: s.actor.petName,
      side: s.actor === attacker ? 'A' : 'B',
      spd: getEffectiveCombatSpd(s.actor),
    }));

    for (let stepIdx = 0; stepIdx < order.length; stepIdx += 1) {
      const step = order[stepIdx];
      if (attacker.currentHp <= 0 || defender.currentHp <= 0) break;

      const { actor, target, role } = step;
      const oppRole = role === 'attacker' ? 'defender' : 'attacker';
      const ultTick = tickUltimateTurn(actor, turnNumber, target, { rng, ...gCtxOpts });
      if (stepIdx === 0) {
        recordUltimateCombatMetrics(actor, target, { firstStrike: true });
      }
      const ultTickLethals = resolveLethalForUnits([actor, target], (u) => (u === actor ? target : actor), rng, turnNumber, gCtxOpts);
      if (actor.currentHp <= 0 || target.currentHp <= 0) {
        const ultKillTags = [
          ...(ultTick?.auraLogs || []),
          ...ultTickLethals.map((e) => (e?.skill ? `[${e.unit.petName}] ${e.skill}` : null)).filter(Boolean),
        ].map((s) => cleanInlineMarkdown(s)).filter(Boolean);
        if (ultKillTags.length > 0) {
          turns.push({
            turn: turnNumber,
            actor: role,
            action: 'turn_start',
            damage: 0,
            absorbedByShield: 0,
            isCrit: false,
            elementAdvantage: null,
            haxTriggered: ultKillTags.join(' • '),
            attackerHp: attacker.currentHp,
            defenderHp: defender.currentHp,
          });
          turnCollector.push({
            phase: 'turn_start',
            actor: actor.petName,
            headline: `**[Đầu lượt ${actor.petName}]**`,
            subSteps: splitFlatTagsToSubSteps(ultKillTags, 'pre_attack'),
            hpText: fmtHpText(),
            ko: true,
          });
        }
        break;
      }
      const turnStartResult = triggerTurnStart(actor, target, rng, turnNumber, gCtxOpts);
      const turnStartLethals = resolveLethalForUnits([actor, target], (u) => (u === actor ? target : actor), rng, turnNumber, gCtxOpts);
      const startTags = [
        ...(ultTick?.auraLogs || []),
        ...ultTickLethals.map((e) => (e?.skill ? `[${e.unit.petName}] ${e.skill}` : null)).filter(Boolean),
        ...(turnStartResult.events || []).map((e) => (typeof e === 'object' ? e.skill : e)).filter(Boolean),
        ...turnStartLethals.map((e) => (e?.skill ? `[${e.unit.petName}] ${e.skill}` : null)).filter(Boolean),
      ].map((s) => cleanInlineMarkdown(s)).filter(Boolean);

      if (turnStartResult.skipTurn) {
        const skipText = startTags.length > 0 ? startTags.join(' • ') : 'Mất lượt do khống chế';
        turns.push({
          turn: turnNumber,
          actor: role,
          action: 'skip',
          damage: 0,
          isCrit: false,
          elementAdvantage: null,
          haxTriggered: skipText,
          attackerHp: attacker.currentHp,
          defenderHp: defender.currentHp,
        });
        turnCollector.push({
          phase: 'turn_start',
          actor: actor.petName,
          headline: `**[Đầu lượt ${actor.petName}]** Mất lượt do khống chế`,
          subSteps: splitFlatTagsToSubSteps(startTags.length > 0 ? startTags : ['Mất lượt do khống chế'], 'on_hit'),
          hpText: fmtHpText(),
        });
        continue;
      }

      // Tách riêng dòng Đầu Lượt (Độc/Thiêu Đốt/Hồi HP/Hóa Giải trên chủ lượt) để log minh bạch 100%!
      if (startTags.length > 0) {
        turns.push({
          turn: turnNumber,
          actor: role,
          action: 'turn_start',
          damage: 0,
          absorbedByShield: 0,
          isCrit: false,
          elementAdvantage: null,
          haxTriggered: startTags.join(' • '),
          attackerHp: attacker.currentHp,
          defenderHp: defender.currentHp,
        });
        turnCollector.push({
          phase: 'turn_start',
          actor: actor.petName,
          headline: `**[Đầu lượt ${actor.petName}]**`,
          subSteps: splitFlatTagsToSubSteps(startTags, 'pre_attack'),
          hpText: fmtHpText(),
        });
      }

      if (actor.currentHp <= 0 || target.currentHp <= 0) break;

      const isSelfHit = Boolean(turnStartResult.attackSelf);
      const actualTarget = isSelfHit ? actor : target;
      const elemData = getElementalAdvantage(actor.element, actualTarget.element);
      const rawBaseDmg = Math.max(50, Math.floor(((actor.atk * 1.5) - (actualTarget.def * 0.5)) * elemData.multiplier));

      const mainRes = executeHit({
        actor,
        target: actualTarget,
        rawBaseDamage: rawBaseDmg,
        elemData,
        rng,
        attacker,
        defender,
        turnNumber,
        role,
        turns,
        hitKind: 'attack',
        selfHit: isSelfHit,
        collector: turnCollector,
        domainEvents,
        ...gCtxOpts,
      });

      // Phản công tức thì nếu Thái Âm Ngọc Thỏ hoặc Thiên Cơ Ngọc Hồ / Chiến Hồn né đòn thành công
      if (!isSelfHit && mainRes.attackPhase.triggerCounter && actualTarget.currentHp > 0 && actor.currentHp > 0) {
        recordUltimateCombatMetrics(actor, actualTarget, { targetCounterTriggered: true });
        const counterElem = getElementalAdvantage(actualTarget.element, actor.element);
        const ratio = mainRes.attackPhase.counterAtkRatio || 0.80;
        const pierce = mainRes.attackPhase.counterDefPierce || 0;
        const cLabel = mainRes.attackPhase.counterLabel || 'Nguyệt Hoa Phản Công (80% ATK)';
        executeHit({
          actor: actualTarget,
          target: actor,
          rawBaseDamage: 0,
          elemData: counterElem,
          rng,
          attacker,
          defender,
          turnNumber,
          role: oppRole,
          turns,
          label: cLabel,
          forcedDamage: Math.floor(actualTarget.atk * ratio),
          forcedDefPiercePct: pierce,
          hitKind: 'counter',
          collector: turnCollector,
          domainEvents,
          ...gCtxOpts,
        });
      }

      // Liên kích phụ & Tuyệt kỹ chu kỳ 2 hiệp (chỉ chạy khi không bị Mị Hoặc tự đánh mình)
      if (!isSelfHit && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        if (hasPet(actor, 'cuu_thien_loi_phuong') && rng() < Math.min(0.55, 0.30 * getHaxProcMultiplier(actor))) {
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns,
            label: 'Lôi Kiếp Liên Hoàn (60% ATK • Xuyên 30% Giáp)',
            forcedDamage: Math.floor(actor.atk * 0.60),
            forcedDefPiercePct: 0.30,
            isExtraStrike: true,
            hitKind: 'extra_strike',
            collector: turnCollector,
            domainEvents,
            ...gCtxOpts,
          });
        }

        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && turnNumber % 2 === 0 && hasItem(actor, 'soul_mythic_4')) {
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns,
            label: 'Vạn Kiếm Quy Tông (70% ATK • Xuyên 45% Giáp)',
            forcedDamage: Math.floor(actor.atk * 0.70),
            forcedDefPiercePct: 0.45,
            isExtraStrike: true,
            hitKind: 'extra_strike',
            collector: turnCollector,
            domainEvents,
            ...gCtxOpts,
          });
        }

        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && (actor.state?.haxLockedTurns || 0) === 0) {
          const actorV13 = getCombatantV13HaxList(actor);
          const haxMult = getHaxProcMultiplier(actor);
          for (const h of actorV13) {
            if (h.extraStrike && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              const es = h.extraStrike;
              const shouldTrigger = shouldTriggerExtraStrike(es, actor, actualTarget, turnNumber, rng, haxMult);
              if (shouldTrigger) {
                executeHit({
                  actor,
                  target: actualTarget,
                  rawBaseDamage: 0,
                  elemData,
                  rng,
                  attacker,
                  defender,
                  turnNumber,
                  role,
                  turns,
                  label: h.extraStrike.label,
                  forcedDamage: Math.floor((actor.atk + getConvertedBonusAtk(actor)) * h.extraStrike.atkRatio),
                  forcedDefPiercePct: clampSubStrikeDefPierce(h.extraStrike.defPierce || 0, h, actor),
                  forcedShieldPiercePct: clampSubStrikeShieldPierce(h.extraStrike.shieldPierce || 0, h, actor),
                  forcedDodgeIgnorePct: h.extraStrike.dodgeIgnore || 0,
                  rollForcedDodge: true,
                  isExtraStrike: true,
                  hitKind: 'extra_strike',
                  collector: turnCollector,
                  domainEvents,
                  ...gCtxOpts,
                });
              }
            }
            if (h.every2TurnStrike && turnNumber % 2 === 0 && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              executeHit({
                actor,
                target: actualTarget,
                rawBaseDamage: 0,
                elemData,
                rng,
                attacker,
                defender,
                turnNumber,
                role,
                turns,
                label: h.every2TurnStrike.label,
                forcedDamage: Math.floor(actor.atk * h.every2TurnStrike.atkRatio),
                forcedDefPiercePct: clampSubStrikeDefPierce(h.every2TurnStrike.defPierce || 0, h, actor),
                forcedShieldPiercePct: clampSubStrikeShieldPierce(h.every2TurnStrike.shieldPierce || 0, h, actor),
                isExtraStrike: true,
                hitKind: 'extra_strike',
                collector: turnCollector,
                domainEvents,
                ...gCtxOpts,
              });
            }
          }
        }

        const genExtras = consumeGenesisExtraHits(actor);
        for (let ei = 0; ei < genExtras.length; ei += 1) {
          if (actor.currentHp <= 0 || actualTarget.currentHp <= 0) break;
          const gh = genExtras[ei];
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns,
            label: gh.label || 'Hồn Nguyên Liên Kích',
            forcedDamage: Math.floor(actor.atk * Number(gh.atkRatio || 0.75)),
            forcedDefPiercePct: Number(gh.defPierce || 0),
            forcedShieldPiercePct: Number(gh.shieldPierce || 0),
            forcedShieldDamageMult: Number(gh.shieldDamageMult || 1.0),
            forcedDodgeIgnorePct: Number(gh.dodgeIgnore || 0),
            rollForcedDodge: true,
            isExtraStrike: true,
            hitKind: 'extra_strike',
            collector: turnCollector,
            domainEvents,
            ...gCtxOpts,
          });
        }
      }

      // Skill Ultimate Tái Kích Hoạt (40 Pet Tối Thượng Chân Thần & Cửu Vĩ Hồng Hồ)
      if (!isSelfHit && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        const ultRes = tryTriggerUltimate(actor, actualTarget, { rng, turnNumber, ...gCtxOpts });
        if (ultRes.triggered) {
          const ultActorRole = ultRes.nullifiedAndStolen
            ? (ultRes.interceptorId === attacker.id ? 'attacker' : 'defender')
            : role;
          const ultActorObj = ultActorRole === 'attacker' ? attacker : defender;
          const ultTargetObj = ultActorRole === 'attacker' ? defender : attacker;
          const ultPrefix = ultRes.nullifiedAndStolen
            ? `[VÔ HIỆU & CƯỚP ULTIMATE #${ultRes.triggerCount}]`
            : `[ULTIMATE #${ultRes.triggerCount}]`;
          const cleanUltLogs = (ultRes.logs || []).map((l) => cleanInlineMarkdown(l)).filter(Boolean);
          turns.push({
            turn: turnNumber,
            actor: ultActorRole,
            action: 'ultimate',
            damage: ultRes.damage || 0,
            shieldAbsorbed: ultRes.shieldAbsorbed || 0,
            isCrit: false,
            elementAdvantage: null,
            haxTriggered: `${ultPrefix} ${ultRes.ultimateName}${cleanUltLogs.length ? ` • ${cleanUltLogs.join(' • ')}` : ''}`,
            attackerHp: attacker.currentHp,
            defenderHp: defender.currentHp,
          });
          turnCollector.push({
            phase: 'ultimate',
            actor: ultActorObj.petName,
            target: ultTargetObj.petName,
            headline: `**${ultActorObj.petName}** ${ultPrefix} ${ultRes.ultimateName}`,
            subSteps: splitFlatTagsToSubSteps(cleanUltLogs, 'pre_attack'),
            hpText: fmtHpText(),
            ko: ultTargetObj.currentHp <= 0,
          });
        }

        // Tuyệt Kỹ Trấn Bảo Cứu Cực (Dạng 2 / Dạng 3)
        if (actor.currentHp > 0 && actualTarget.currentHp > 0) {
          const relicUlts = tryTriggerSignatureRelicUltimates(actor, actualTarget, { rng, turnNumber, ...gCtxOpts });
          for (const ru of relicUlts) {
            const syncTag = ru.synchronized ? ' ĐỒNG KÍCH' : '';
            const cleanRelicLogs = (ru.logs || []).map((l) => cleanInlineMarkdown(l)).filter(Boolean);
            turns.push({
              turn: turnNumber,
              actor: role,
              action: 'ultimate',
              damage: ru.damage || 0,
              shieldAbsorbed: ru.shieldAbsorbed || 0,
              isCrit: false,
              elementAdvantage: null,
              haxTriggered: `[TRẤN BẢO ULTIMATE${syncTag} #${ru.triggerCount}] ${ru.ultimateName}${cleanRelicLogs.length ? ` • ${cleanRelicLogs.join(' • ')}` : ''}`,
              attackerHp: attacker.currentHp,
              defenderHp: defender.currentHp,
            });
            turnCollector.push({
              phase: 'ultimate',
              actor: actor.petName,
              target: actualTarget.petName,
              headline: `**${actor.petName}** [TRẤN BẢO ULTIMATE${syncTag} #${ru.triggerCount}] ${ru.ultimateName}`,
              subSteps: splitFlatTagsToSubSteps(cleanRelicLogs, 'pre_attack'),
              hpText: fmtHpText(),
              ko: actualTarget.currentHp <= 0,
            });
          }
        }
      }

      // Thời Không Đình Chỉ / Nguyệt Thần Bạch Vĩ Hồ: Đánh thêm 1 lượt qua cùng pipeline chuẩn!
      if (actor.state.isDoubleTurn) {
        actor.state.isDoubleTurn = false;
        if (actor.currentHp > 0 && target.currentHp > 0) {
          executeHit({
            actor,
            target,
            rawBaseDamage: rawBaseDmg,
            elemData: getElementalAdvantage(actor.element, target.element),
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns,
            extraEvents: ['Liên Hoàn Đòn (Thêm Lượt)'],
            hitKind: 'extra_strike',
            collector: turnCollector,
            domainEvents,
            ...gCtxOpts,
          });
        }
      }
    }

    const haxEndEvents = triggerHaxTurnEnd([attacker], [defender], rng, turnNumber, gCtxOpts) || [];
    for (let he = 0; he < haxEndEvents.length; he += 1) {
      const hev = haxEndEvents[he];
      const heRole = hev.actor === attacker.id ? 'attacker' : 'defender';
      const hePet = heRole === 'attacker' ? attacker.petName : defender.petName;
      const cleanSkill = cleanInlineMarkdown(hev.skill);
      turns.push({
        turn: turnNumber,
        actor: heRole,
        action: 'hax_turn_end',
        damage: hev.damage || 0,
        absorbedByShield: hev.absorbedByShield || 0,
        isCrit: false,
        elementAdvantage: null,
        haxTriggered: cleanSkill,
        attackerHp: attacker.currentHp,
        defenderHp: defender.currentHp,
      });
      turnCollector.push({
        phase: 'turn_end',
        actor: hePet,
        headline: `**${hePet}**: ${cleanSkill}`,
        subSteps: [],
        hpText: fmtHpText(),
      });
    }
    for (const liHaxEnd of resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gCtxOpts)) {
      if (liHaxEnd?.skill) {
        const cleanLi = cleanInlineMarkdown(liHaxEnd.skill);
        turns.push({
          turn: turnNumber,
          actor: liHaxEnd.unit.id === attacker.id ? 'attacker' : 'defender',
          action: 'hax_turn_end',
          damage: 0,
          absorbedByShield: 0,
          isCrit: false,
          elementAdvantage: null,
          haxTriggered: `[${liHaxEnd.unit.petName}] ${cleanLi}`,
          attackerHp: attacker.currentHp,
          defenderHp: defender.currentHp,
        });
        turnCollector.push({
          phase: 'lethal',
          actor: liHaxEnd.unit.petName,
          headline: `**${liHaxEnd.unit.petName}**: ${cleanLi}`,
          subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
          hpText: fmtHpText(),
        });
      }
    }

    const genEndEvents = triggerGenesisTurnEnd([attacker], [defender], rng, turnNumber, gCtxOpts) || [];
    for (let ge = 0; ge < genEndEvents.length; ge += 1) {
      const gev = genEndEvents[ge];
      const geRole = gev.actor === attacker.id ? 'attacker' : 'defender';
      const gePet = geRole === 'attacker' ? attacker.petName : defender.petName;
      const cleanSkill = cleanInlineMarkdown(gev.skill);
      turns.push({
        turn: turnNumber,
        actor: geRole,
        action: 'genesis_phase',
        damage: 0,
        absorbedByShield: 0,
        isCrit: false,
        elementAdvantage: null,
        haxTriggered: cleanSkill,
        attackerHp: attacker.currentHp,
        defenderHp: defender.currentHp,
      });
      turnCollector.push({
        phase: 'turn_end',
        actor: gePet,
        headline: `**${gePet}**: ${cleanSkill}`,
        subSteps: [],
        hpText: fmtHpText(),
      });
    }
    for (const liEv of resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gCtxOpts)) {
      if (liEv?.skill) {
        const cleanLi = cleanInlineMarkdown(liEv.skill);
        turns.push({
          turn: turnNumber,
          actor: liEv.unit.id === attacker.id ? 'attacker' : 'defender',
          action: 'genesis_phase',
          damage: 0,
          absorbedByShield: 0,
          isCrit: false,
          elementAdvantage: null,
          haxTriggered: `[${liEv.unit.petName}] ${cleanLi}`,
          attackerHp: attacker.currentHp,
          defenderHp: defender.currentHp,
        });
        turnCollector.push({
          phase: 'lethal',
          actor: liEv.unit.petName,
          headline: `**${liEv.unit.petName}**: ${cleanLi}`,
          subSteps: [{ kind: 'lethal', label: SUBSTEP_LABELS.lethal, text: cleanLi }],
          hpText: fmtHpText(),
        });
      }
    }

    const sdRes = applySuddenDeathTurnEnd([attacker], [defender], turnNumber, {
      ...gCtxOpts,
      defenderWinsOnTimeout: Boolean(safeOptions.defenderWinsOnTimeout),
    });
    if (sdRes?.triggered) {
      lastSuddenDeathResult = sdRes;
      for (const sev of sdRes.events) {
        const sdRole = sev.side === 'A' ? 'attacker' : 'defender';
        const shTag = sev.shieldAbsorbed > 0 ? ` (khiên chặn ${sev.shieldAbsorbed.toLocaleString('vi-VN')})` : '';
        const sdDesc = `Thiên Kiếp Suy Kiệt: -${sev.hpLoss.toLocaleString('vi-VN')} HP${shTag} [Trần HP: ${sev.newMaxHp.toLocaleString('vi-VN')}]`;
        turns.push({
          turn: turnNumber,
          actor: sdRole,
          action: 'sudden_death',
          damage: sev.hpLoss,
          absorbedByShield: sev.shieldAbsorbed,
          isCrit: false,
          elementAdvantage: null,
          haxTriggered: sdDesc,
          attackerHp: attacker.currentHp,
          defenderHp: defender.currentHp,
          newMaxHp: sev.newMaxHp,
        });
        turnCollector.push({
          phase: 'turn_end',
          actor: sev.petName,
          headline: `**[Thiên Kiếp Suy Kiệt • ${sev.petName}]** -${sev.hpLoss.toLocaleString('vi-VN')} HP [Trần HP: ${sev.newMaxHp.toLocaleString('vi-VN')}]`,
          subSteps: sev.shieldAbsorbed > 0
            ? [{ kind: 'shield', label: SUBSTEP_LABELS.shield, text: `khiên chặn ${sev.shieldAbsorbed.toLocaleString('vi-VN')}` }]
            : [],
          hpText: fmtHpText(),
          ko: sev.ko,
        });
      }
    }

    // Cuối hiệp: giảm thời hạn Bất Tử theo hiệp & khóa Bất Tử / Khiên (đảm bảo đủ trọn 3 hiệp!)
    tickEndOfTurnImmortality(attacker, turnNumber);
    tickEndOfTurnImmortality(defender, turnNumber);
    tickEndOfTurnAntiEffects(attacker);
    tickEndOfTurnAntiEffects(defender);

    const thisTurnActions = turns.slice(startTurnIdx).map((t) => formatBattleTurnDiscordLine(t, attacker, defender, {
      compactMode: false,
      includeTurnPrefix: false,
    }));

    turnSnapshots.push({
      turn: turnNumber,
      isFinal: false,
      domainAtkEnergy: domainState.attacker.energy,
      domainDefEnergy: domainState.defender.energy,
      domainLabel: formatDomainTurnInfo(),
      turnOrder,
      structuredEvents: turnCollector.getEntries(),
      hpBars: [
        { side: 'A', label: `${attacker.name} (${attacker.petName})`, hp: attacker.currentHp, prevHp: prevAtkHp, maxHp: initialHp.attacker, effectiveMaxHp: attacker.maxHp, shield: attacker.shield || 0 },
        { side: 'B', label: `${defender.name} (${defender.petName})`, hp: defender.currentHp, prevHp: prevDefHp, maxHp: initialHp.defender, effectiveMaxHp: defender.maxHp, shield: defender.shield || 0 },
      ],
      events: [...turnDomLogLines, ...thisTurnActions],
    });
  }

  clearDodgeAtkSteals(attacker);
  clearDodgeAtkSteals(defender);

  if (turnSnapshots.length > 0) {
    turnSnapshots[turnSnapshots.length - 1].isFinal = true;
  }

  const attackerWon = resolveBattleWinnerIsAttacker(attacker, defender, {
    ...gCtxOpts,
    defenderWinsOnTimeout: Boolean(safeOptions.defenderWinsOnTimeout),
    suddenDeathResult: lastSuddenDeathResult,
  });
  const winnerCombatant = attackerWon ? attacker : defender;
  const loserCombatant = attackerWon ? defender : attacker;
  const winner = { id: winnerCombatant.id, name: winnerCombatant.name, pet: winnerCombatant.petName };
  const loser = { id: loserCombatant.id, name: loserCombatant.name, pet: loserCombatant.petName };

  // Tính thưởng/phạt Linh Thạch & Bond song song, sau đó ghi nhận Quest để luôn bảo toàn _pvp_guard trong user_quests.daily_progress
  const atkIsValidSnowflake = /^[0-9]{15,22}$/.test(String(attacker.id || ''));
  const rewardPromise = safeOptions.applyRewards
    ? applyBattleLinhThachReward({
        mode,
        attackerId: attacker.id,
        defenderId: defender.id,
        attackerWon,
        isMirror: attacker.id === defender.id,
        attackerPower: Number(attacker.powerScore || 0),
        defenderPower: Number(defender.powerScore || 0),
        now: new Date(),
      })
    : Promise.resolve({ applied: false, delta: 0, reward_summary: '' });
  const bondPromise = (safeOptions.applyRewards && atkIsValidSnowflake && (mode === 'pvp' || mode === 'pve_free'))
    ? grantCombatBondPoints(attacker.id, 'battle', 2).catch(() => null)
    : Promise.resolve(null);
  const [rewardInfo] = await Promise.all([rewardPromise, bondPromise]);
  if (!safeOptions.skipQuestTracking && atkIsValidSnowflake) {
    await trackQuestActivity(attacker.id, { battleDelta: 1, winDelta: attackerWon ? 1 : 0 }).catch(() => null);
  }

  const winnerPetEmoji = winnerCombatant.petIcon || petEmoji(winnerCombatant.petType, em('su_pet_paw'));
  const summary = `Trận đấu kết thúc sau ${turnNumber} hiệp. ${winner.name} cùng linh thú ${winner.pet} giành chiến thắng áp đảo!`;
  const headline = `${em('su_winner_trophy')} ${winner.name} (${winnerPetEmoji} ${winner.pet}) chiến thắng ${loser.name} (${loser.pet}) sau ${turnNumber} hiệp!`;

  const elementMatchup = {
    attackerToDefender: getElementalAdvantage(attacker.element, defender.element),
    defenderToAttacker: getElementalAdvantage(defender.element, attacker.element),
  };

  const shortPet = (s) => (s && s.length > 12 ? s.slice(0, 11) + '…' : s);
  const highlights = [];
  for (const ev of battleStartEvents.slice(0, 2)) {
    const actorName = shortPet(ev.actor === attacker.id ? attacker.petName : defender.petName);
    const skillShort = String(ev.skill || '').replace(/«[^»]+»\s*/g, '').trim();
    highlights.push(`Khai trận • ${actorName}: ${skillShort}`);
  }
  for (const t of turns) {
    if (highlights.length >= 5) break;
    const aName = shortPet(t.actor === 'attacker' ? attacker.petName : defender.petName);
    const dName = shortPet(t.actor === 'attacker' ? defender.petName : attacker.petName);
    if (t.action === 'skip') {
      highlights.push(`H${t.turn} • ${aName}: ${t.haxTriggered || 'Mất lượt'}`);
    } else if (t.action === 'turn_start') {
      highlights.push(`H${t.turn} • Đầu lượt ${aName}: ${String(t.haxTriggered || '').slice(0, 48)}`);
    } else if (t.action === 'hax_turn_end' || t.action === 'genesis_phase') {
      highlights.push(`H${t.turn} • Cuối hiệp ${aName}: ${String(t.haxTriggered || '').slice(0, 48)}`);
    } else if (t.action === 'sudden_death') {
      highlights.push(`H${t.turn} • Thiên Kiếp (${aName}): -${t.damage.toLocaleString('vi-VN')} HP`);
    } else if (t.action === 'ultimate') {
      highlights.push(`H${t.turn} • ${aName}: ${String(t.haxTriggered || 'Tuyệt Kỹ').slice(0, 48)}`);
    } else if (t.action === 'miss') {
      highlights.push(`H${t.turn} • ${aName} → ${dName}: Trượt`);
    } else if (t.haxTriggered || t.isCrit || t.turn === 1 || t.turn === turnNumber) {
      const critTxt = t.isCrit ? ' CRIT' : '';
      const haxTxt = t.haxTriggered ? ` (${t.haxTriggered.split('(')[0].trim().slice(0, 26)})` : '';
      highlights.push(`H${t.turn} • ${aName} → ${dName}: -${t.damage.toLocaleString('vi-VN')} HP${critTxt}${haxTxt}`);
    }
  }
  if (highlights.length === 0 && turns.length > 0) {
    const lastT = turns[turns.length - 1];
    const aName = shortPet(lastT.actor === 'attacker' ? attacker.petName : defender.petName);
    highlights.push(`H${lastT.turn} • ${aName} tung đòn kết liễu -${lastT.damage.toLocaleString('vi-VN')} HP`);
  }

  const snapshotCombatant = (c, initHp) => ({
    id: c.id,
    name: c.name,
    avatarUrl: c.avatarUrl || null,
    userLevel: c.userLevel || 1,
    avatarFrame: c.avatarFrame || 'default',
    petName: c.petName,
    petType: c.petType,
    isEvolved: Boolean(c.isEvolved),
    isHonNguyen: Boolean(c.isHonNguyen),
    suppressFuyumiSupreme: Boolean(c.suppressFuyumiSupreme || c.pet?.suppress_fuyumi_supreme),
    tierRank: Number(c.tierRank ?? getTierRank(c)),
    genesisSkill: c.genesisSkill || (c.isHonNguyen ? getGenesisSkillMeta(c) : null),
    ultimateDef: c.ultimateDef || null,
    petHaxName: c.petHaxName || c.pet?.hax_skill || null,
    petHaxDesc: c.petHaxDesc || c.pet?.hax_description || null,
    phapTuong: c.phapTuong || null,
    phapTuongEffects: c.phapTuongEffects || null,
    setBonus: c.setBonus || null,
    ultCount: Number(c.state?.ultimate?.triggerCount || 0),
    petRarity: c.petRarity || 'Phàm Phẩm',
    petIcon: c.petIcon || petEmoji(c.petType, em('su_pet_paw'), Boolean(c.isEvolved), Boolean(c.isHonNguyen)),
    element: c.element,
    level: c.level,
    star: c.star,
    enchantGrade: c.enchantGrade || c.enchant_grade || 'D',
    enchant_grade: c.enchantGrade || c.enchant_grade || 'D',
    atk: c.atk,
    def: c.def,
    spd: c.spd,
    maxHp: initHp,
    finalHp: c.currentHp,
    shield: c.shield || 0,
    critRate: c.critRate,
    equipment: c.equipment,
    domainLoadout: c.domainLoadout || {},
    hax: c.hax,
    reviveUsed: Boolean(c.state?.reviveUsed),
    cheatDeathUsed: Boolean(c.state?.cheatDeathUsed),
    pendingLethalCheck: Boolean(c.state?._pendingLethalCheck),
  });

  const battleId = safeOptions.forcedBattleId ? String(safeOptions.forcedBattleId) : crypto.randomBytes(6).toString('hex');
  const reportImagePath = `/api/battle/report/${battleId}.png`;
  const reportImageUrl = `${PUBLIC_BASE_URL}${reportImagePath}`;

  const logBundle = buildFullBattleLog({
    battleId,
    attacker,
    defender,
    initialHp,
    elementMatchup,
    battleStartEvents,
    domainEvents,
    domainLethalEvents,
    turns,
    turnNumber,
    winner,
    winnerPetEmoji,
    loser,
    rewardSummary: rewardInfo.reward_summary,
  });
  const fullBattleLog = logBundle.fullText;

  const finalHp = {
    attacker: attacker.currentHp,
    defender: defender.currentHp,
  };
  const framesMeta = buildAdaptiveFrames(turns, turnNumber, initialHp, finalHp, headline);
  const frameAt = (pos) => framesMeta[pos] || framesMeta[framesMeta.length - 1];
  const frameUrlFor = (idxNum) => `${PUBLIC_BASE_URL}/api/battle/report/${battleId}/${idxNum}.webp`;
  const frame1 = frameAt(0);
  const frame2 = frameAt(1);
  const frame3 = frameAt(2);
  const frame4 = frameAt(3);
  const frame5 = frameAt(4);
  const frame6 = frameAt(5);
  const frameLast = framesMeta[framesMeta.length - 1];
  const rawLogTtl = Number(safeOptions.battleLogTtlMs);
  const logTtlMs = Number.isFinite(rawLogTtl) && rawLogTtl > 0
    ? Math.max(60_000, rawLogTtl)
    : BATTLE_LOG_TTL_MS;
  const nowCreatedMs = Date.now();
  const expiresAtMs = nowCreatedMs + logTtlMs;

  const finalResult = {
    success: true,
    mode,
    opponent_tier_label: opponentBand?.label || (mode === 'pvp' ? 'PvP 1v1' : 'PvE'),
    linh_thach_delta: rewardInfo.delta || 0,
    reward_summary: rewardInfo.reward_summary || '',
    battleId,
    createdAtMs: nowCreatedMs,
    expiresAtMs,
    turnCount: turnNumber,
    winnerRole: attackerWon ? 'attacker' : 'defender',
    winner,
    loser,
    turns,
    turnSnapshots,
    initialHp,
    finalHp,
    combatants: {
      attacker: snapshotCombatant(attacker, initialHp.attacker),
      defender: snapshotCombatant(defender, initialHp.defender),
    },
    elementMatchup,
    highlights,
    headline,
    summary,
    domainSummary: {
      activatedAtTurn2: domainState.activatedAtTurn2,
      attacker: {
        hasDomain: domainState.attacker.hasDomain,
        domainId: domainState.attacker.domain?.domain_id || null,
        domainName: domainState.attacker.domain?.name || null,
        element: domainState.attacker.domain?.element || null,
        senseName: domainState.attacker.sense?.name || null,
        realmName: domainState.attacker.realm?.name || null,
        startEnergy: domainState.attacker.maxEnergy,
        endEnergy: domainState.attacker.energy,
      },
      defender: {
        hasDomain: domainState.defender.hasDomain,
        domainId: domainState.defender.domain?.domain_id || null,
        domainName: domainState.defender.domain?.name || null,
        element: domainState.defender.domain?.element || null,
        senseName: domainState.defender.sense?.name || null,
        realmName: domainState.defender.realm?.name || null,
        startEnergy: domainState.defender.maxEnergy,
        endEnergy: domainState.defender.energy,
      },
      events: domainEvents,
    },
    reportImagePath,
    reportImageUrl,
    frameCount: framesMeta.length,
    hasFrame3: framesMeta.length >= 3,
    hasFrame4: framesMeta.length >= 4,
    hasFrame5: framesMeta.length >= 5,
    hasFrame6: framesMeta.length >= 6,
    frame1Url: frameUrlFor(frame1.index),
    frame1Title: frame1.title,
    frame2Url: frameUrlFor(frame2.index),
    frame2Title: frame2.title,
    frame3Url: frameUrlFor(frame3.index),
    frame3Title: frame3.title,
    frame4Url: frameUrlFor(frame4.index),
    frame4Title: frame4.title,
    frame5Url: frameUrlFor(frame5.index),
    frame5Title: frame5.title,
    frame6Url: frameUrlFor(frame6.index),
    frame6Title: frame6.title,
    finalImageWebpUrl: frameUrlFor(frameLast.index),
    framesMeta,
    fullBattleLog,
    discordReport: fullBattleLog,
    untruncatedLogLines: logBundle.untruncatedLogLines,
    webLogUrl: logBundle.webLogUrl,
    footer: '',
  };

  const frameBuffers = new Map();
  const shouldSaveBattleLog = safeOptions.saveBattleLog !== false;
  if (shouldSaveBattleLog) {
    cacheBattleReport(battleId, finalResult, {
      channelId,
      attackerId: attacker.id,
      defenderId: defender.id,
      framesMeta,
      frameBuffers,
    });
  }

  const persistLogTask = shouldSaveBattleLog
    ? saveBattleLogRecord({
        battleId,
        battleKind: safeOptions.battleKind || (mode === 'tower' ? 'tower' : (mode === 'build_test' ? 'build_test' : '1v1')),
        channelId,
        participantIds: [attacker.ownerUserId || attacker.id, defender.ownerUserId || defender.id],
        payload: finalResult,
        nowMs: nowCreatedMs,
        ttlMs: logTtlMs,
      })
    : Promise.resolve(null);

  // Ver 1.5 + v2.2 Speed-up:
  // - Tháp (preRenderMode === 'final_only' hoặc mode === 'tower'): CHỈ pre-render đúng 1 khung Kết Quả Cuối (giảm ~80% CPU).
  // - 1v1 (/battle): Khung Cuối (`finalFrameTask`) được ưu tiên render & race <= 800ms để có sẵn trong RAM cache trước khi trả response;
  //   Khung 1 (`midFrameTask`) & tác vụ DB chạy song song trong background (`bgTasks`).
  const shouldPreRender = safeOptions.preRender !== false && (shouldSaveBattleLog || safeOptions.preRender === true);
  const isFinalOnly = safeOptions.preRenderMode === 'final_only' || mode === 'tower';
  const finalFrameMeta = !shouldPreRender
    ? null
    : (framesMeta.find((f) => f.isFinal) || null);
  const midFramesToPreRender = (!shouldPreRender || isFinalOnly)
    ? []
    : framesMeta.filter((f) => f.index === 1 && !f.isFinal);

  const renderAndCacheFrame = async (f) => {
    try {
      const buf = await renderBattleCardQueued(`battle:${battleId}:${f.index}:webp`, finalResult, {
        renderTarget: f.isFinal ? 'battle_final' : 'battle_mid',
        format: 'webp',
        frame: f,
      });
      if (buf) {
        frameBuffers.set(f.index, buf);
        setCachedTurnBuffer(battleId, `frame:${f.index}`, buf, logTtlMs);
      }
      return buf || null;
    } catch (err) {
      console.warn(`[BattleService] Pre-render frame ${f.index} failed:`, err.message);
      return null;
    }
  };

  const finalFrameTask = finalFrameMeta ? renderAndCacheFrame(finalFrameMeta) : null;
  const midFrameTask = midFramesToPreRender.length > 0
    ? Promise.all(midFramesToPreRender.map(renderAndCacheFrame))
    : Promise.resolve();
  const preRenderTask = finalFrameTask
    ? Promise.all([finalFrameTask, midFrameTask])
    : midFrameTask;

  const clanWarTask = (!safeOptions.skipClanWar && supabase && /^[0-9]{17,20}$/.test(String(winner.id || '')))
    ? (async () => {
      try {
        const ids = /^[0-9]{17,20}$/.test(String(loser.id || '')) ? [winner.id, loser.id] : [winner.id];
        const { data: clanRows } = await supabase.from('users').select('user_id, clan_id').in('user_id', ids);
        const wClanId = clanRows?.find((r) => r.user_id === winner.id)?.clan_id || null;
        const lClanId = clanRows?.find((r) => r.user_id === loser.id)?.clan_id || null;
        if (wClanId) {
          let warPoints = 500;
          if (lClanId && lClanId !== wClanId) {
            const { data: directWar } = await supabase
              .from('clan_wars')
              .select('war_id')
              .eq('status', 'active')
              .or(`and(challenger_clan_id.eq.${wClanId},target_clan_id.eq.${lClanId}),and(challenger_clan_id.eq.${lClanId},target_clan_id.eq.${wClanId})`)
              .limit(1)
              .maybeSingle();
            if (directWar) warPoints = 1000;
          }
          await recordClanWarScore(wClanId, warPoints);
        }
      } catch {
        // non-blocking
      }
    })()
    : Promise.resolve();

  const bgTasks = Promise.allSettled([persistLogTask, preRenderTask, clanWarTask]);
  if (safeOptions.awaitBackgroundTasks) {
    await bgTasks;
  } else {
    void bgTasks;
    if (finalFrameTask) {
      void finalFrameTask.catch(() => {});
    }
  }

  return finalResult;
}

/**
 * Phiên bản mô phỏng 1v1 siêu tốc (zero-allocation log/canvas/DB) chạy CÙNG 100% engine toán học,
 * HAX, Domain, Ultimate & RNG như `simulateBattle` — dùng cho kiểm định & benchmark 30M–100M ván.
 */
export function simulateBattleFast(attacker, defender, options = {}) {
  const maxTurns = Math.max(1, Math.min(100, Number(options.maxTurns) || 60));
  const rng = typeof options.rng === 'function' ? options.rng : Math.random;
  const mode = options.mode || null;
  const dungeonRules = Boolean(options.dungeonRules);
  const gFastOpts = {
    fastMode: true,
    mode,
    dungeonRules,
    suddenDeathEnabled: options.suddenDeathEnabled,
    suddenDeathStartTurn: options.suddenDeathStartTurn,
    symmetricSuddenDeath: Boolean(options.symmetricSuddenDeath),
  };

  attacker.initialMaxHp = Math.max(1, Number(attacker.maxHp || 1));
  defender.initialMaxHp = Math.max(1, Number(defender.maxHp || 1));
  if (attacker.state) attacker.state._totalDmgDealt = 0;
  if (defender.state) defender.state._totalDmgDealt = 0;

  applyUnitSynergyPreBattle([attacker, defender]);
  initGenesisBattleState([attacker], [defender], gFastOpts);
  applyUnitSynergyGenesisBonus([attacker, defender]);
  triggerBattleStart(attacker, defender, rng, gFastOpts);
  triggerGenesisBattleStart([attacker], [defender], rng, gFastOpts);
  applyUnitSynergyStartShields([attacker, defender], { fastMode: true });
  resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, 1, gFastOpts);
  const domainState = initDomainBattleState(attacker, defender);

  const elemAtoD = getElementalAdvantage(attacker.element, defender.element);
  const elemDtoA = getElementalAdvantage(defender.element, attacker.element);
  const elemSelfA = getElementalAdvantage(attacker.element, attacker.element);
  const elemSelfD = getElementalAdvantage(defender.element, defender.element);

  let turnNumber = 0;
  let lastSuddenDeathResult = null;
  while (attacker.currentHp > 0 && defender.currentHp > 0 && turnNumber < maxTurns) {
    turnNumber += 1;
    resetTurnGenesisBudgets([attacker, defender], turnNumber);

    if (turnNumber >= 2) {
      processTurnDomainPhase(turnNumber, attacker, defender, domainState, rng, gFastOpts);
      resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gFastOpts);
    }

    const atkGenFirst = getGenesisFirstStrikeTier(attacker, turnNumber);
    const defGenFirst = getGenesisFirstStrikeTier(defender, turnNumber);
    const atkHasSpeedPriority = hasFirstStrikePriority(attacker);
    const defHasSpeedPriority = hasFirstStrikePriority(defender);
    const attackerFirst = atkGenFirst !== defGenFirst
      ? atkGenFirst > defGenFirst
      : ((atkHasSpeedPriority && !defHasSpeedPriority)
        ? true
        : (!atkHasSpeedPriority && defHasSpeedPriority)
          ? false
          : getEffectiveCombatSpd(attacker) >= getEffectiveCombatSpd(defender));

    for (let stepIdx = 0; stepIdx < 2; stepIdx += 1) {
      if (attacker.currentHp <= 0 || defender.currentHp <= 0) break;
      const isAtkStep = (stepIdx === 0) ? attackerFirst : !attackerFirst;
      const actor = isAtkStep ? attacker : defender;
      const target = isAtkStep ? defender : attacker;
      const role = isAtkStep ? 'attacker' : 'defender';
      const oppRole = isAtkStep ? 'defender' : 'attacker';

      tickUltimateTurn(actor, turnNumber, target, { rng, fastMode: true, ...gFastOpts });
      if (stepIdx === 0) {
        recordUltimateCombatMetrics(actor, target, { firstStrike: true });
      }
      resolveLethalForUnits([actor, target], (u) => (u === actor ? target : actor), rng, turnNumber, gFastOpts);
      if (actor.currentHp <= 0 || target.currentHp <= 0) break;
      const turnStartResult = triggerTurnStart(actor, target, rng, turnNumber, gFastOpts);
      resolveLethalForUnits([actor, target], (u) => (u === actor ? target : actor), rng, turnNumber, gFastOpts);
      if (turnStartResult.skipTurn) continue;
      if (actor.currentHp <= 0 || target.currentHp <= 0) break;

      const isSelfHit = Boolean(turnStartResult.attackSelf);
      const actualTarget = isSelfHit ? actor : target;
      const elemData = isSelfHit
        ? (isAtkStep ? elemSelfA : elemSelfD)
        : (isAtkStep ? elemAtoD : elemDtoA);
      const rawBaseDmg = Math.max(50, Math.floor(((actor.atk * 1.5) - (actualTarget.def * 0.5)) * elemData.multiplier));

      const mainRes = executeHit({
        actor,
        target: actualTarget,
        rawBaseDamage: rawBaseDmg,
        elemData,
        rng,
        attacker,
        defender,
        turnNumber,
        role,
        turns: null,
        selfHit: isSelfHit,
        ...gFastOpts,
      });

      if (!isSelfHit && mainRes.attackPhase.triggerCounter && actualTarget.currentHp > 0 && actor.currentHp > 0) {
        recordUltimateCombatMetrics(actor, actualTarget, { targetCounterTriggered: true });
        const counterElem = isAtkStep ? elemDtoA : elemAtoD;
        executeHit({
          actor: actualTarget,
          target: actor,
          rawBaseDamage: 0,
          elemData: counterElem,
          rng,
          attacker,
          defender,
          turnNumber,
          role: oppRole,
          turns: null,
          forcedDamage: Math.floor(actualTarget.atk * (mainRes.attackPhase.counterAtkRatio || 0.80)),
          forcedDefPiercePct: mainRes.attackPhase.counterDefPierce || 0,
          ...gFastOpts,
        });
      }

      if (!isSelfHit && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        if (hasPet(actor, 'cuu_thien_loi_phuong') && rng() < Math.min(0.55, 0.30 * getHaxProcMultiplier(actor))) {
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns: null,
            forcedDamage: Math.floor(actor.atk * 0.60),
            forcedDefPiercePct: 0.30,
            isExtraStrike: true,
            ...gFastOpts,
          });
        }
        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && turnNumber % 2 === 0 && hasItem(actor, 'soul_mythic_4')) {
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns: null,
            forcedDamage: Math.floor(actor.atk * 0.70),
            forcedDefPiercePct: 0.45,
            isExtraStrike: true,
            ...gFastOpts,
          });
        }
        if (actor.currentHp > 0 && actualTarget.currentHp > 0 && (actor.state?.haxLockedTurns || 0) === 0) {
          const actorV13 = getCombatantV13HaxList(actor);
          const haxMult = getHaxProcMultiplier(actor);
          for (let i = 0; i < actorV13.length; i += 1) {
            const h = actorV13[i];
            if (h.extraStrike && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              const es = h.extraStrike;
              const shouldTrigger = shouldTriggerExtraStrike(es, actor, actualTarget, turnNumber, rng, haxMult);
              if (shouldTrigger) {
                executeHit({
                  actor,
                  target: actualTarget,
                  rawBaseDamage: 0,
                  elemData,
                  rng,
                  attacker,
                  defender,
                  turnNumber,
                  role,
                  turns: null,
                  forcedDamage: Math.floor((actor.atk + getConvertedBonusAtk(actor)) * h.extraStrike.atkRatio),
                  forcedDefPiercePct: clampSubStrikeDefPierce(h.extraStrike.defPierce || 0, h, actor),
                  forcedShieldPiercePct: clampSubStrikeShieldPierce(h.extraStrike.shieldPierce || 0, h, actor),
                  forcedDodgeIgnorePct: h.extraStrike.dodgeIgnore || 0,
                  rollForcedDodge: true,
                  isExtraStrike: true,
                  ...gFastOpts,
                });
              }
            }
            if (h.every2TurnStrike && turnNumber % 2 === 0 && actor.currentHp > 0 && actualTarget.currentHp > 0) {
              executeHit({
                actor,
                target: actualTarget,
                rawBaseDamage: 0,
                elemData,
                rng,
                attacker,
                defender,
                turnNumber,
                role,
                turns: null,
                forcedDamage: Math.floor(actor.atk * h.every2TurnStrike.atkRatio),
                forcedDefPiercePct: clampSubStrikeDefPierce(h.every2TurnStrike.defPierce || 0, h, actor),
                forcedShieldPiercePct: clampSubStrikeShieldPierce(h.every2TurnStrike.shieldPierce || 0, h, actor),
                isExtraStrike: true,
                ...gFastOpts,
              });
            }
          }
        }
        const genExtras = consumeGenesisExtraHits(actor);
        for (let ei = 0; ei < genExtras.length; ei += 1) {
          if (actor.currentHp <= 0 || actualTarget.currentHp <= 0) break;
          const gh = genExtras[ei];
          executeHit({
            actor,
            target: actualTarget,
            rawBaseDamage: 0,
            elemData,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns: null,
            forcedDamage: Math.floor(actor.atk * Number(gh.atkRatio || 0.75)),
            forcedDefPiercePct: Number(gh.defPierce || 0),
            forcedShieldPiercePct: Number(gh.shieldPierce || 0),
            forcedShieldDamageMult: Number(gh.shieldDamageMult || 1.0),
            forcedDodgeIgnorePct: Number(gh.dodgeIgnore || 0),
            rollForcedDodge: true,
            isExtraStrike: true,
            ...gFastOpts,
          });
        }
      }

      if (!isSelfHit && actor.currentHp > 0 && actualTarget.currentHp > 0) {
        tryTriggerUltimate(actor, actualTarget, { rng, turnNumber, ...gFastOpts });
        if (actor.currentHp > 0 && actualTarget.currentHp > 0) {
          tryTriggerSignatureRelicUltimates(actor, actualTarget, { rng, turnNumber, ...gFastOpts });
        }
      }

      if (actor.state.isDoubleTurn) {
        actor.state.isDoubleTurn = false;
        if (actor.currentHp > 0 && target.currentHp > 0) {
          executeHit({
            actor,
            target,
            rawBaseDamage: rawBaseDmg,
            elemData: isAtkStep ? elemAtoD : elemDtoA,
            rng,
            attacker,
            defender,
            turnNumber,
            role,
            turns: null,
            ...gFastOpts,
          });
        }
      }
    }

    triggerHaxTurnEnd([attacker], [defender], rng, turnNumber, gFastOpts);
    resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gFastOpts);
    triggerGenesisTurnEnd([attacker], [defender], rng, turnNumber, gFastOpts);
    resolveLethalForUnits([attacker, defender], (u) => (u === attacker ? defender : attacker), rng, turnNumber, gFastOpts);
    const sdRes = applySuddenDeathTurnEnd([attacker], [defender], turnNumber, {
      ...gFastOpts,
      defenderWinsOnTimeout: Boolean(options.defenderWinsOnTimeout),
    });
    if (sdRes?.triggered) lastSuddenDeathResult = sdRes;
    tickEndOfTurnImmortality(attacker, turnNumber);
    tickEndOfTurnImmortality(defender, turnNumber);
    tickEndOfTurnAntiEffects(attacker);
    tickEndOfTurnAntiEffects(defender);
  }

  clearDodgeAtkSteals(attacker);
  clearDodgeAtkSteals(defender);

  const attackerDmgDealt = Number(attacker.state?._totalDmgDealt || attacker.state?.ultimate?.dmgDealt || 0)
    || Math.max(0, Number(defender.maxHp || 0) - Math.max(0, Number(defender.currentHp || 0)));
  const defenderDmgDealt = Number(defender.state?._totalDmgDealt || defender.state?.ultimate?.dmgDealt || 0)
    || Math.max(0, Number(attacker.maxHp || 0) - Math.max(0, Number(attacker.currentHp || 0)));

  return {
    attackerWon: resolveBattleWinnerIsAttacker(attacker, defender, {
      ...gFastOpts,
      defenderWinsOnTimeout: Boolean(options.defenderWinsOnTimeout),
      suddenDeathResult: lastSuddenDeathResult,
    }),
    turnCount: turnNumber,
    attackerHp: attacker.currentHp,
    defenderHp: defender.currentHp,
    attackerDmgDealt,
    defenderDmgDealt,
    attackerUltCount: attacker.state?.ultimate?.triggerCount || 0,
    defenderUltCount: defender.state?.ultimate?.triggerCount || 0,
  };
}
