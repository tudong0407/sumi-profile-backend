/**
 * src/services/tournamentService.js
 * Động cơ Đấu Trường Roguelike Đội Hình Ảo /Tournament (30 Ải • Solo 1p & Party 2-3p — SuMi Ver 2.2 Đợt 5):
 * - Khóa toàn cục theo thứ tự user_id tăng dần (withOrderedUserLocks / withGlobalUserLock — 0 Map khóa riêng).
 * - Giới hạn 2 lượt/ngày (00:00 UTC+7), trừ lượt NGAY LẬP TỨC khi bấm bắt đầu & rút 3 Pet khởi đầu.
 *   Phiên bắt đầu trước 00:00 UTC+7 tiếp tục chạy qua nửa đêm không bị ngắt và không trừ thêm lượt ngày mới.
 * - Cô lập 100% (100% Virtual Isolation): biên dịch với user_id = "tourn_" + uid, TUYỆT ĐỐI KHÔNG truy vấn
 *   hay ghi vào user_pets, user_pet_items, user_domains!
 * - Hạn chọn thẻ 90s + Chống AFK kéo clone: quá 90s khi Đội Trưởng bấm [Sang Ải Tiếp] tự chọn Thẻ #1 (Option 0),
 *   tăng auto_pick_streak; chạm >= 5 lần liên tiếp đóng băng frozen_reward_stage tại mốc thủ công cuối cùng!
 * - Đầu mỗi ải hồi 100% MaxHP toàn đội (hồi sinh đồng đội gục ở ải trước).
 * - Thanh toán thưởng: nhân applyAllSourceLtBonus TRƯỚC, sau đó kẹp trần cứng Math.min(15000, boostedLt) POST-BUFF,
 *   đánh dấu rewards_claimed = true TRƯỚC khi gọi adjustUserLinhThachAtomic & adjustInventoryQtyAtomic.
 */

import crypto from 'node:crypto';
import { supabase as defaultSupabase } from '../config/supabase.js';
import { withGlobalUserLock } from '../utils/userMutex.js';
import { adjustUserLinhThachAtomic, adjustInventoryQtyAtomic } from '../utils/atomicLedger.js';
import { invalidateInventoryCache, computeScaledPetBaseStats } from './inventoryService.js';
import { sanitizeUserId, pickCleanDisplayValue } from './profileService.js';
import { applyAllSourceLtBonus } from './petBondService.js';
import { getVnDateKey, getVnWeekKey } from './questService.js';
import { compileCombatant } from './battleEngine/statsCompiler.js';
import { evaluateSetBonus, doesDomainMatchElement } from './battleEngine/setBonusEngine.js';
import { simulateBattle, withCanvasRenderSlot } from './battleEngine/battleService.js';
import { simulateTeamBattle } from './battleEngine/teamBattleService.js';
import { getCachedTurnBuffer, setCachedTurnBuffer } from './battleEngine/battleLogStore.js';
import { renderTeamBattleCard } from '../canvas/teamBattleRenderer.js';
import { renderTournamentDeckCard } from '../canvas/tournamentDeckRenderer.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  ALL_CONSUMABLE_BY_ID,
  PUBLIC_BASE_URL,
  publicAssetUrl,
} from '../data/catalog.js';
import {
  TOURNAMENT_DAILY_RUNS,
  TOURNAMENT_MAX_STAGE,
  TOURNAMENT_CARD_DEADLINE_MS,
  TOURNAMENT_AFK_FREEZE_STREAK,
  TOURNAMENT_REWARD_LT_HARD_CAP,
  TOURNAMENT_BANNER_FILE,
  TOURNAMENT_CREST_FILE,
  TOURNAMENT_GRAND_CHEST_FILE,
  TOURNAMENT_F1_HONG_HO_SUPPRESSED_STATS,
  TOURNAMENT_SUPPRESSED_HONG_HO_EVO_STAT_MULT,
  TOURNAMENT_SUPPRESSED_HONG_HO_ULTIMATE,
  getTournamentChapter,
  getTournamentChapterNumber,
  getTournamentPartyScaling,
  isTournamentBossStage,
  resolveTournamentStageSpec,
  buildTournamentEnemyWaveSpecs,
  createEmptyTournamentBlessings,
  drawTournamentStarterChoices,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
  computeTournamentStageRewardSpec,
} from '../data/v22TournamentCatalog.js';
import {
  em,
  uiEm,
  petEmoji,
  itemEmoji,
  domainEmoji,
  senseEmoji,
  realmEmojiById,
} from '../config/emojiHelper.js';
import {
  rollCrossModeResetCard,
  RESET_CARD_NAMES,
} from '../data/v23ResetDropCatalog.js';

export const TOURNAMENT_BATTLE_LOG_TTL_MS = 60 * 60 * 1000;
export const TOURNAMENT_RESET_MIN_LEVEL = 25;
export const TOURNAMENT_RESET_MAX_DAILY = 1;
export const TOURNAMENT_RESET_MAX_WEEKLY = 2;

export function resolveTournamentStageBattleOptions(stage) {
  const isBoss = isTournamentBossStage(stage);
  return {
    maxTurns: isBoss ? 45 : 60,
    suddenDeathStartTurn: isBoss ? 36 : 51,
    symmetricSuddenDeath: true,
  };
}

export function resolveTournamentDailyMaxRuns(dailyRow) {
  const resetsUsed = Math.max(0, Math.floor(Number(dailyRow?.resets_used || 0)));
  return TOURNAMENT_DAILY_RUNS + resetsUsed;
}
const TOURNAMENT_DECK_CARD_TTL_MS = 10 * 60 * 1000;
const ACTIVE_RUN_STATUSES = ['drafting', 'active'];

function bumpTimestampIso(now, prevIso = null) {
  const baseMs = now instanceof Date ? now.getTime() : Date.now();
  const prevMs = prevIso ? Date.parse(prevIso) : NaN;
  const nextMs = Number.isFinite(prevMs) && baseMs <= prevMs ? prevMs + 1 : baseMs;
  return new Date(nextMs).toISOString();
}

export function buildTournamentDeckRevisionHash(choices = [], pickState = null) {
  const normalized = Array.isArray(choices) ? choices : [];
  const picked = Boolean(pickState?.picked);
  const pickedIndex = picked && pickState?.picked_index !== undefined && pickState?.picked_index !== null
    ? Number(pickState.picked_index)
    : null;
  return crypto
    .createHash('sha1')
    .update(JSON.stringify({
      choices: normalized,
      picked,
      picked_index: pickedIndex,
    }))
    .digest('hex')
    .slice(0, 8);
}

function buildTournamentDeckCardUrl({ runId, userId, stage, rev }) {
  const safeRun = encodeURIComponent(String(runId || '').trim());
  const safeUser = encodeURIComponent(String(userId || '').trim());
  const safeStage = Math.max(0, Math.floor(Number(stage) || 0));
  const safeRev = encodeURIComponent(String(rev || '').trim());
  return `${PUBLIC_BASE_URL}/api/tournament/deck-card/${safeRun}/${safeUser}/${safeStage}/${safeRev}.webp`;
}

function triggerTournamentDeckPreRender({ runId, userId, stage, rev, deckPayload }) {
  if (!runId || !userId || !rev || !Array.isArray(deckPayload?.choices) || deckPayload.choices.length === 0) {
    return;
  }
  const cacheBucket = `deck:${runId}`;
  const cacheSubKey = `${userId}:${stage}:${rev}`;
  if (getCachedTurnBuffer(cacheBucket, cacheSubKey)) return;
  void withCanvasRenderSlot(`deck:${runId}:${userId}:${stage}:${rev}`, async () => {
    const hit = getCachedTurnBuffer(cacheBucket, cacheSubKey);
    if (hit) return hit;
    const buf = await renderTournamentDeckCard(deckPayload, { format: 'webp' });
    if (buf) {
      setCachedTurnBuffer(cacheBucket, cacheSubKey, buf, TOURNAMENT_DECK_CARD_TTL_MS);
    }
    return buf;
  }).catch(() => null);
}

export function withOrderedUserLocks(participantIds, fn, opts = {}) {
  const list = Array.isArray(participantIds) ? participantIds : [participantIds];
  const sorted = [...new Set(list.map((id) => String(id || '').trim()).filter(Boolean))].sort();
  return withGlobalUserLock(sorted, fn, opts);
}

function resolveDb(opts = {}) {
  return opts?.supabase !== undefined ? opts.supabase : defaultSupabase;
}

function resolveNow(opts = {}) {
  if (opts?.now instanceof Date && !Number.isNaN(opts.now.getTime())) {
    return opts.now;
  }
  if (opts?.now !== undefined && opts?.now !== null) {
    const parsed = new Date(opts.now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function resolveRng(opts = {}) {
  return typeof opts?.rng === 'function' ? opts.rng : Math.random;
}

function parseJsonSafe(raw, fallback) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  return raw;
}

function formatEnvelope(payload, fallbackTitle) {
  const safeTitle = payload.title || fallbackTitle || `${em('tourn_crest_emblem', em('su_arena'))} VẠN GIỚI ĐẤU TRƯỜNG`;
  const desc = String(payload.description ?? payload.message ?? '').trim();
  const msg = String(payload.message ?? payload.description ?? desc).trim();
  const img = typeof payload.image_url === 'string'
    ? payload.image_url.trim()
    : publicAssetUrl(TOURNAMENT_BANNER_FILE);
  const thumb = typeof payload.thumbnail_url === 'string' && payload.thumbnail_url.trim()
    ? payload.thumbnail_url.trim()
    : publicAssetUrl(TOURNAMENT_CREST_FILE);
  return {
    ...payload,
    title: safeTitle,
    description: desc,
    message: msg || desc,
    top_text: payload.top_text || `## ${safeTitle}`,
    body_text: payload.body_text || desc || msg,
    thumbnail_url: thumb,
    image_url: img,
    has_image: img ? 'true' : 'false',
  };
}

function validateTournamentContext(userId, opts = {}, defaultTitle = 'VẠN GIỚI ĐẤU TRƯỜNG') {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{15,22}$/.test(cleanId)) {
    const desc = 'Discord User ID không hợp lệ.';
    return {
      ok: false,
      errorResponse: formatEnvelope({
        success: false,
        status: 400,
        error: 'INVALID_USER_ID',
        title: defaultTitle,
        description: desc,
        message: desc,
      }, defaultTitle),
    };
  }
  const db = resolveDb(opts);
  if (!db || typeof db.from !== 'function') {
    const desc = 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.';
    return {
      ok: false,
      errorResponse: formatEnvelope({
        success: false,
        status: 503,
        error: 'SUPABASE_NOT_CONFIGURED',
        title: defaultTitle,
        description: desc,
        message: desc,
      }, defaultTitle),
    };
  }
  const now = resolveNow(opts);
  const rng = resolveRng(opts);
  const todayKey = getVnDateKey(now);
  return { ok: true, cleanId, db, now, rng, todayKey };
}

function parseChoiceIndex(input, choices = []) {
  let raw = input;
  if (input && typeof input === 'object') {
    raw = input.choiceIndex
      ?? input.choice_index
      ?? input.cardIndex
      ?? input.card_index
      ?? input.pickIndex
      ?? input.pick_index
      ?? input.index
      ?? input.idx;

    if (raw === undefined || raw === null) {
      const slotRaw = input.slot ?? input.slot_num;
      if (slotRaw !== undefined && slotRaw !== null && /^[1-3]$/.test(String(slotRaw).trim())) {
        return Number(String(slotRaw).trim()) - 1;
      }
    }

    if ((raw === undefined || raw === null) && Array.isArray(choices) && choices.length > 0) {
      const idCandidate = String(
        input.cardId ?? input.card_id ?? input.optionId ?? input.option_id ?? input.choice ?? '',
      ).trim();
      if (idCandidate) {
        const foundIdx = choices.findIndex(
          (c) => c?.card_id === idCandidate || c?.pet_type === idCandidate,
        );
        if (foundIdx >= 0) return foundIdx;
      }
    }
  }
  if (raw === null || raw === undefined || typeof raw === 'boolean' || typeof raw === 'symbol' || typeof raw === 'object') {
    return null;
  }
  const str = String(raw).trim();
  if (!/^[0-2]$/.test(str)) return null;
  const n = Number(str);
  return Number.isSafeInteger(n) && n >= 0 && n <= 2 ? n : null;
}

/**
 * Ensures a user row exists in public.users ONLY (100% isolated — NEVER touches user_pets!).
 */
async function ensureTournamentUserRow(db, userId, meta = {}, nowIso = new Date().toISOString()) {
  const { data: existing, error: readErr } = await db
    .from('users')
    .select('user_id, username, avatar_url, avatar_frame, level, linh_thach')
    .eq('user_id', userId)
    .maybeSingle();

  if (readErr) {
    throw new Error(`[Tournament:readUser] ${readErr.message || 'DB_ERROR'}`);
  }
  if (existing) return existing;

  const cleanName = pickCleanDisplayValue(meta.username, meta.fallbackUsername) || `Tu Sĩ #${userId.slice(-4)}`;
  const cleanAvatar = pickCleanDisplayValue(meta.avatarUrl) || 'assets/default_avatar.png';
  const newRow = {
    user_id: userId,
    username: cleanName,
    avatar_url: cleanAvatar,
    avatar_frame: 'default',
    level: 1,
    exp: 0,
    linh_thach: 0,
    updated_at: nowIso,
  };
  const { error: insErr } = await db.from('users').upsert(newRow, { onConflict: 'user_id' });
  if (insErr) {
    throw new Error(`[Tournament:initUser] ${insErr.message || 'DB_ERROR'}`);
  }
  return newRow;
}

async function fetchPartyForUser(db, cleanId) {
  const { data: mem } = await db
    .from('party_members')
    .select('party_id')
    .eq('user_id', cleanId)
    .maybeSingle();

  if (!mem?.party_id) return null;

  const [{ data: party }, { data: members }] = await Promise.all([
    db.from('parties').select('*').eq('party_id', mem.party_id).maybeSingle(),
    db.from('party_members').select('user_id, joined_at').eq('party_id', mem.party_id).order('joined_at', { ascending: true }),
  ]);

  if (!party) return null;
  const memberIds = [...new Set((members || []).map((m) => String(m.user_id || '').trim()).filter(Boolean))];
  if (memberIds.length === 0) return null;
  memberIds.sort((a, b) => (a === party.leader_id ? -1 : b === party.leader_id ? 1 : 0));

  return {
    party_id: party.party_id,
    leader_id: String(party.leader_id),
    member_ids: memberIds.slice(0, 3),
  };
}

async function findActiveRunContextForUser(db, userId) {
  const { data: partRows } = await db
    .from('tournament_participants')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('updated_at', { ascending: false })
    .limit(5);

  const candidates = Array.isArray(partRows) ? partRows : [];
  for (const part of candidates) {
    if (!part?.run_id) continue;
    const { data: runRow } = await db
      .from('tournament_runs')
      .select('*')
      .eq('run_id', part.run_id)
      .maybeSingle();
    if (runRow && ACTIVE_RUN_STATUSES.includes(String(runRow.status || '').toLowerCase())) {
      const { data: allParts } = await db
        .from('tournament_participants')
        .select('*')
        .eq('run_id', runRow.run_id);
      const sortedParts = sortParticipantsBySlot(allParts || [], runRow.leader_user_id);
      return {
        run: runRow,
        participants: sortedParts,
        participantIds: sortedParts.map((p) => String(p.user_id)),
      };
    }
  }
  return null;
}

async function findLatestFinishedRunContextForUser(db, userId) {
  const { data: partRows } = await db
    .from('tournament_participants')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(5);

  for (const part of (partRows || [])) {
    if (!part?.run_id) continue;
    const { data: runRow } = await db
      .from('tournament_runs')
      .select('*')
      .eq('run_id', part.run_id)
      .maybeSingle();
    if (runRow && !ACTIVE_RUN_STATUSES.includes(String(runRow.status || '').toLowerCase())) {
      const { data: allParts } = await db
        .from('tournament_participants')
        .select('*')
        .eq('run_id', runRow.run_id);
      const sortedParts = sortParticipantsBySlot(allParts || [], runRow.leader_user_id);
      return {
        run: runRow,
        participants: sortedParts,
        participantIds: sortedParts.map((p) => String(p.user_id)),
      };
    }
  }
  return null;
}

function sortParticipantsBySlot(parts = [], leaderId = '') {
  return [...parts].sort((a, b) => {
    const aJson = parseJsonSafe(a?.participant_json, {});
    const bJson = parseJsonSafe(b?.participant_json, {});
    const aLeader = String(a?.user_id) === String(leaderId) ? 0 : 1;
    const bLeader = String(b?.user_id) === String(leaderId) ? 0 : 1;
    if (aLeader !== bLeader) return aLeader - bLeader;
    const aSlot = Number(aJson?.slot_index ?? 99);
    const bSlot = Number(bJson?.slot_index ?? 99);
    if (aSlot !== bSlot) return aSlot - bSlot;
    return String(a?.user_id || '').localeCompare(String(b?.user_id || ''));
  });
}

/**
 * Acquires ordered locks across all participants of the user's active run (or party)
 * without ever violating ascending lock order in userMutex.js.
 */
async function withRunParticipantLocks(db, cleanId, { includeParty = false } = {}, fn) {
  let candidateIds = [cleanId];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const preActive = await findActiveRunContextForUser(db, cleanId);
    if (preActive?.participantIds?.length) {
      candidateIds = [...new Set([cleanId, ...preActive.participantIds])];
    } else if (includeParty) {
      const preParty = await fetchPartyForUser(db, cleanId);
      if (preParty?.member_ids?.length) {
        candidateIds = [...new Set([cleanId, ...preParty.member_ids])];
      }
    }

    const lockedSorted = [...candidateIds].sort();
    const lockedSet = new Set(lockedSorted);

    const outcome = await withOrderedUserLocks(lockedSorted, async () => {
      const liveActive = await findActiveRunContextForUser(db, cleanId);
      if (liveActive?.participantIds?.some((id) => !lockedSet.has(id))) {
        return { __retryIds: [...new Set([cleanId, ...liveActive.participantIds])] };
      }
      let liveParty = null;
      if (!liveActive && includeParty) {
        liveParty = await fetchPartyForUser(db, cleanId);
        if (liveParty?.member_ids?.some((id) => !lockedSet.has(id))) {
          return { __retryIds: [...new Set([cleanId, ...liveParty.member_ids])] };
        }
      }
      return await fn({ activeCtx: liveActive, party: liveParty });
    });

    if (outcome && outcome.__retryIds) {
      candidateIds = outcome.__retryIds;
      continue;
    }
    return outcome;
  }
  return withOrderedUserLocks(candidateIds, async () => {
    const liveActive = await findActiveRunContextForUser(db, cleanId);
    const liveParty = !liveActive && includeParty ? await fetchPartyForUser(db, cleanId) : null;
    return fn({ activeCtx: liveActive, party: liveParty });
  });
}

// ============================================================================
// 100% VIRTUAL ISOLATION COMBAT COMPILERS (user_id = 'tourn_' + uid)
// ============================================================================

export async function compileTournamentVirtualParticipant(userId, rawParticipantJson = {}, opts = {}) {
  const cleanUid = String(userId || '').trim();
  const pJson = parseJsonSafe(rawParticipantJson, {});
  const rawPet = pJson.pet || {};
  const petType = rawPet.pet_type || 'bach_kim_ho_tu';
  const catPet = PET_BY_TYPE[petType] || {};
  const level = Math.max(1, Number(rawPet.level || 60));
  const star = Math.max(1, Number(rawPet.star || 6));
  const isEvolved = Boolean(rawPet.is_evolved);
  const isHonNguyen = Boolean(rawPet.is_hon_nguyen);
  const enchantGrade = String(rawPet.enchant_grade || 'B').toUpperCase();
  const isSuppressedFuyumi = petType === 'cuu_vi_hong_ho' && !isHonNguyen && Boolean(rawPet.suppress_fuyumi_supreme);

  const statSourceCat = isSuppressedFuyumi
    ? {
        ...catPet,
        ...TOURNAMENT_F1_HONG_HO_SUPPRESSED_STATS,
        rarity_key: 'mythic',
        is_unique: true,
        is_exclusive_fuyumi: false,
      }
    : catPet;

  const scaled = isSuppressedFuyumi
    ? computeScaledPetBaseStats(statSourceCat, level, star, false, false)
    : computeScaledPetBaseStats(statSourceCat, level, star, isEvolved, isHonNguyen);
  const suppressedEvoMult = (isSuppressedFuyumi && isEvolved) ? TOURNAMENT_SUPPRESSED_HONG_HO_EVO_STAT_MULT : null;
  const baseAtk = suppressedEvoMult ? Math.round(scaled.atk * suppressedEvoMult.atk) : scaled.atk;
  const baseDef = suppressedEvoMult ? Math.round(scaled.def * suppressedEvoMult.def) : scaled.def;
  const baseSpd = suppressedEvoMult ? Math.round(scaled.spd * suppressedEvoMult.spd) : scaled.spd;

  const equipRaw = pJson.equipment || {};
  const buildEquipPiece = (slot) => {
    const piece = equipRaw[slot];
    if (!piece?.item_id) return null;
    const cat = EQUIPMENT_BY_ID[piece.item_id];
    if (!cat) return null;
    const isSig = Boolean(cat.is_signature);
    return {
      ...cat,
      ...piece,
      slot,
      enchant_grade: String(piece.enchant_grade || 'B').toUpperCase(),
      is_evolved: (!isSig && (slot === 'weapon' || slot === 'gem' || slot === 'soul')) ? Boolean(piece.is_evolved) : false,
      ...(isSig
        ? {
            is_signature: true,
            signature_stage: Math.max(1, Math.min(3, Number(piece.signature_stage || 1))),
            signature_refine: Math.max(1, Math.min(5, Number(piece.signature_refine || 1))),
          }
        : {}),
    };
  };

  const rawDom = pJson.domain_loadout || {};
  const hydrateDomainPiece = (rawPiece, map, idKey) => {
    if (!rawPiece) return null;
    if (typeof rawPiece === 'string') return map[rawPiece] || null;
    const eid = rawPiece[idKey];
    if (!eid) return null;
    const cat = map[eid];
    if (!cat) return null;
    if (!cat.is_signature) return cat;
    return {
      ...cat,
      ...rawPiece,
      is_signature: true,
      is_signature_domain: true,
      enchant_grade: String(rawPiece.enchant_grade || 'S').toUpperCase(),
      signature_stage: Math.max(1, Math.min(3, Number(rawPiece.signature_stage || 1))),
      signature_refine: Math.max(1, Math.min(5, Number(rawPiece.signature_refine || 1))),
    };
  };
  const domainObj = hydrateDomainPiece(rawDom.domain, DOMAIN_BY_ID, 'domain_id');
  const senseObj = hydrateDomainPiece(rawDom.sense, DIVINE_SENSE_BY_ID, 'sense_id');
  const realmObj = hydrateDomainPiece(rawDom.realm, DIVINE_REALM_BY_ID, 'realm_id');

  const virtualUserId = `tourn_${cleanUid}`;
  const displayName = opts.displayName || pJson.username || `Tu Sĩ #${cleanUid.slice(-4)}`;

  const virtualProfile = {
    user_id: virtualUserId,
    ownerUserId: cleanUid,
    username: displayName,
    avatar_url: pJson.avatar_url || 'assets/default_avatar.png',
    avatar_frame: pJson.avatar_frame || 'default',
    level: Math.max(1, Number(pJson.user_level || level)),
    domain_loadout: {
      domain: domainObj || null,
      sense: senseObj || null,
      realm: realmObj || null,
    },
    pet: {
      pet_type: petType,
      pet_name: rawPet.pet_name || (isSuppressedFuyumi && isEvolved ? 'Hồng Mông Đế Nữ • Phong Ấn' : (catPet.pet_name || 'Linh Thú')),
      rarity: isSuppressedFuyumi
        ? (isEvolved ? 'Tối Thượng Chân Thần (Phong Ấn)' : 'Tối Thượng Độc Nhất')
        : (rawPet.rarity || catPet.rarity || 'Thần Thoại'),
      rarity_key: isSuppressedFuyumi
        ? (isEvolved ? 'evolved_supreme' : 'mythic')
        : (isHonNguyen
            ? (petType === 'cuu_vi_hong_ho' ? 'supreme' : 'hon_nguyen')
            : (rawPet.rarity_key || catPet.rarity_key || 'mythic')),
      is_unique: isSuppressedFuyumi ? true : Boolean(rawPet.is_unique ?? catPet.is_unique),
      is_exclusive_fuyumi: isSuppressedFuyumi ? false : Boolean(catPet.is_exclusive_fuyumi),
      suppress_fuyumi_supreme: isSuppressedFuyumi,
      custom_ultimate_def: (isSuppressedFuyumi && isEvolved) ? TOURNAMENT_SUPPRESSED_HONG_HO_ULTIMATE : null,
      element: rawPet.element || catPet.element || 'Kim',
      level,
      star,
      enchant_grade: enchantGrade,
      enchant_applied: false,
      is_evolved: isEvolved,
      evo_stats_applied: true,
      is_hon_nguyen: isHonNguyen,
      hn_stats_applied: true,
      ignoreDiscontent: true,
      base_atk: baseAtk,
      base_def: baseDef,
      base_spd: baseSpd,
      ...(suppressedEvoMult?.hp ? { combat_hp_mult: suppressedEvoMult.hp } : {}),
      hax_skill: isSuppressedFuyumi
        ? (rawPet.hax_skill && rawPet.hax_skill !== catPet.hax_skill
            ? rawPet.hax_skill
            : (isEvolved ? 'Hồng Hồ Phong Ấn (Chân Thần Ảo)' : 'Hồng Hồ Phong Ấn (Tới Ải 25)'))
        : (rawPet.hax_skill || catPet.hax_skill),
      hax_description: isSuppressedFuyumi
        ? (rawPet.hax_description && rawPet.hax_description !== catPet.hax_description
            ? rawPet.hax_description
            : 'Phong ấn Chí Tôn tạm thời trong Giải Đấu: +22% Xuyên DEF, +16% Xuyên Khiên, +12% Hút Máu, +10% Giảm ST, +4% Đốt (tắt Định Luật 2 & Bất Tử 3 đòn cho tới Ải 25).')
        : (rawPet.hax_description || catPet.hax_description),
      equipment: {
        weapon: buildEquipPiece('weapon'),
        gem: buildEquipPiece('gem'),
        soul: buildEquipPiece('soul'),
      },
    },
  };

  const unit = await compileCombatant(virtualProfile, 'attacker', {
    skipExplorerCheck: true,
    ignoreDiscontent: true,
  });

  unit.id = virtualUserId;
  unit.ownerUserId = cleanUid;
  unit.slotIndex = Number(opts.slotIndex ?? pJson.slot_index ?? 0);
  unit.suppressFuyumiSupreme = isSuppressedFuyumi;

  // Apply accumulated Roguelike Blessings & Stacking Mythic Seals
  const bl = { ...createEmptyTournamentBlessings(), ...(pJson.blessings || {}) };
  if (bl.atkPct > 0) {
    unit.atk = Math.max(10, Math.round(unit.atk * (1 + bl.atkPct / 100)));
    unit.baseAtk = unit.atk;
  }
  if (bl.defPct > 0) {
    unit.def = Math.max(10, Math.round(unit.def * (1 + bl.defPct / 100)));
    unit.baseDef = unit.def;
  }
  if (bl.spdPct > 0) {
    unit.spd = Math.max(10, Math.round(unit.spd * (1 + bl.spdPct / 100)));
    unit.baseSpd = unit.spd;
  }
  if (bl.hpPct > 0) {
    const hpMult = 1 + bl.hpPct / 100;
    unit.maxHp = Math.max(500, Math.round(unit.maxHp * hpMult));
    unit.initialMaxHp = unit.maxHp;
  }
  if (bl.critPct > 0) {
    unit.critRate = Math.min(1.0, Number(unit.critRate || 0.05) + bl.critPct / 100);
  }
  if (bl.lifestealPct > 0 || bl.trueDmgResistPct > 0) {
    unit.bossConfig = {
      ...(unit.bossConfig || {}),
      lifestealPct: Math.min(0.65, Number(unit.bossConfig?.lifestealPct || 0) + bl.lifestealPct / 100),
      trueDamageResistPct: Math.min(0.65, Number(unit.bossConfig?.trueDamageResistPct || 0) + bl.trueDmgResistPct / 100),
    };
  }

  // Start of EVERY stage heals 100% MaxHP (reviving downed allies from previous stage!)
  unit.currentHp = unit.maxHp;
  unit.shield = 0;
  unit.synergyBonuses = {
    startShieldPct: Math.min(80, Math.max(0, Number(bl.startShieldPct || 0))),
    defPiercePct: Math.min(60, Math.max(0, Number(bl.defPiercePct || 0))),
    haxBonusPct: Math.min(50, Math.max(0, Number(bl.haxBonusPct || 0))),
    label: 'Chúc Phúc Đấu Trường',
  };
  unit.powerScore = Math.max(
    100,
    Math.round(unit.atk * 3 + unit.def * 2 + unit.spd * 2 + level * 50),
  );

  return unit;
}

export async function compileTournamentEnemyWave(stage, partySize = 1) {
  const waveSpec = buildTournamentEnemyWaveSpecs(stage, partySize);
  const { scaling, is_boss: isBoss } = waveSpec;
  const enemyCount = waveSpec.units.length;
  const compiledUnits = [];

  for (let i = 0; i < enemyCount; i += 1) {
    const spec = waveSpec.units[i];
    const catPet = PET_BY_TYPE[spec.pet.pet_type] || {};
    const targetPower = spec.target_solo_power;

    const buildProfileAtScale = (scale) => ({
      user_id: spec.unit_id,
      username: spec.title,
      isNpc: true,
      isBoss: false,
      isTournamentEnemy: true,
      tournamentBoss: isBoss,
      level: spec.level,
      avatar_frame: spec.pet.is_hon_nguyen ? 'frame_van_thu_chi_ton' : 'default',
      domain_loadout: i === 0
        ? {
            domain: spec.domain ? DOMAIN_BY_ID[spec.domain.domain_id] : null,
            sense: spec.sense ? DIVINE_SENSE_BY_ID[spec.sense.sense_id] : null,
            realm: spec.realm ? DIVINE_REALM_BY_ID[spec.realm.realm_id] : null,
          }
        : { domain: null, sense: null, realm: null },
      pet: {
        pet_type: spec.pet.pet_type,
        pet_name: spec.pet.pet_name,
        rarity: spec.pet.rarity,
        rarity_key: spec.pet.rarity_key,
        element: spec.pet.element,
        level: spec.level,
        star: spec.star,
        enchant_grade: spec.enchant_grade,
        enchant_applied: true,
        is_evolved: spec.pet.is_evolved,
        evo_stats_applied: true,
        is_hon_nguyen: spec.pet.is_hon_nguyen,
        hn_stats_applied: true,
        ignoreDiscontent: true,
        base_atk: Math.max(25, Math.round((catPet.base_atk || 250) * scale)),
        base_def: Math.max(20, Math.round((catPet.base_def || 180) * scale)),
        base_spd: Math.max(20, Math.round((catPet.base_spd || 200) * scale)),
        hax_skill: spec.pet.hax_skill,
        hax_description: spec.pet.hax_description,
        equipment: {
          weapon: spec.weapon ? { ...EQUIPMENT_BY_ID[spec.weapon.item_id], ...spec.weapon, slot: 'weapon' } : null,
          gem: spec.gem ? { ...EQUIPMENT_BY_ID[spec.gem.item_id], ...spec.gem, slot: 'gem' } : null,
          soul: spec.soul ? { ...EQUIPMENT_BY_ID[spec.soul.item_id], ...spec.soul, slot: 'soul' } : null,
        },
      },
    });

    const approxBase = Math.max(1, Number(catPet.base_power || 3000));
    const probeScale = Math.max(0.5, targetPower / (approxBase * 1.6));
    const [baseline, probe] = await Promise.all([
      compileCombatant(buildProfileAtScale(0.05), 'defender', { skipExplorerCheck: true, ignoreDiscontent: true }),
      compileCombatant(buildProfileAtScale(probeScale), 'defender', { skipExplorerCheck: true, ignoreDiscontent: true }),
    ]);
    const slope = Math.max(1, probe.powerScore - baseline.powerScore);
    const calibratedScale = Math.max(0.05, probeScale * (Math.max(100, targetPower - baseline.powerScore) / slope));
    const unit = await compileCombatant(buildProfileAtScale(calibratedScale), 'defender', {
      skipExplorerCheck: true,
      ignoreDiscontent: true,
    });

    unit.id = spec.unit_id;
    unit.ownerUserId = spec.unit_id;
    unit.slotIndex = i;
    unit.isBoss = false;
    unit.isTournamentEnemy = true;
    unit.tournamentBoss = isBoss;

    // Apply Party Scaling:
    // Boss stage (1 unit): full hpMult (1.0 / 1.85 / 2.65) & atkMult (1.0 / 1.15 / 1.28) + AoE splash.
    // Multi-unit normal wave (2v2 / 3v3): smooth early ATK/AoE so 2p/3p do not get AoE-wiped in Ch. I-III!
    const bossHpFactor = isBoss ? (scaling.partySize === 1 ? 1.0 : 1.12) : 1.0;
    const soloEarlyMult = scaling.partySize === 1
      ? (stage <= 5
          ? 0.56
          : stage <= 10
            ? 0.62
            : stage <= 15
              ? 0.70
              : stage === 16
                ? 0.78
                : stage === 17
                  ? 0.85
                  : stage === 18
                    ? 0.92
                    : 1.0)
      : 1.0;
    const baseSoloHp = Math.round(unit.maxHp * bossHpFactor);
    const perUnitHpMult = scaling.hpMult / enemyCount;
    unit.maxHp = Math.max(500, Math.round(baseSoloHp * perUnitHpMult * soloEarlyMult));
    unit.initialMaxHp = unit.maxHp;
    unit.currentHp = unit.maxHp;

    const effAtkMult = isBoss
      ? scaling.atkMult * soloEarlyMult
      : (scaling.partySize === 1
          ? soloEarlyMult
          : (stage <= 15 ? 0.92 : (scaling.partySize === 3 ? 1.12 : 1.05)));
    unit.atk = Math.max(25, Math.round(unit.atk * effAtkMult));
    unit.baseAtk = unit.atk;

    const splash = isBoss
      ? (scaling.aoeSplashPct > 0 ? scaling.aoeSplashPct : (scaling.partySize >= 2 ? 0.20 : 0))
      : (scaling.partySize >= 2 && stage >= 16 ? (scaling.partySize === 3 ? 0.18 : 0.10) : 0);
    unit.aoeSplashPct = splash;
    unit.bossAoeSplashPct = splash;

    if (isBoss) {
      unit.critRate = Math.min(0.60, Math.max(Number(unit.critRate || 0.1), 0.14 + (stage / 30) * 0.18));
    }

    unit.powerScore = Math.max(
      100,
      Math.round(unit.atk * 3 + unit.def * 2 + unit.spd * 2 + spec.level * 50),
    );
    compiledUnits.push(unit);
  }

  return {
    ...waveSpec,
    units: compiledUnits,
    total_hp: compiledUnits.reduce((s, u) => s + u.maxHp, 0),
  };
}

function getDomainEntityRarityScore(entity, preferredPetElement = null) {
  if (!entity) return -1;
  let score = 0;
  const rk = String(entity.rarity_key || '').toLowerCase();
  if (rk === 'hon_nguyen') score += 600;
  else if (rk === 'evolved_supreme' || rk === 'unique_supreme' || rk === 'supreme') score += 500;
  else if (rk === 'mythic') score += 400;
  else if (rk === 'epic') score += 300;
  else if (rk === 'rare') score += 200;
  else if (rk === 'common') score += 100;
  if (entity.is_unique) score += 50;
  if (preferredPetElement && doesDomainMatchElement(entity, preferredPetElement)) score += 25;
  if (Number(entity.base_energy || 0) > 0) score += Math.min(20, Number(entity.base_energy));
  return score;
}

export function synthesizePartySharedDomainLoadout(compiledPartyUnits = []) {
  if (!Array.isArray(compiledPartyUnits) || compiledPartyUnits.length <= 1) {
    return compiledPartyUnits?.[0]?.domainLoadout || { domain: null, sense: null, realm: null };
  }
  const leader = compiledPartyUnits[0];
  if (!leader) return { domain: null, sense: null, realm: null };

  const leaderDom = leader.domainLoadout || { domain: null, sense: null, realm: null };
  const leaderElement = leader.pet?.element || leader.element || null;
  const pickBestSlot = (slotKey) => {
    if (leaderDom[slotKey]) return leaderDom[slotKey];
    let best = null;
    let bestScore = -1;
    for (let i = 1; i < compiledPartyUnits.length; i += 1) {
      const cand = compiledPartyUnits[i]?.domainLoadout?.[slotKey] || null;
      if (!cand) continue;
      const sc = getDomainEntityRarityScore(cand, slotKey === 'domain' ? leaderElement : null);
      if (sc > bestScore) {
        best = cand;
        bestScore = sc;
      }
    }
    return best;
  };

  const prevDomain = leaderDom.domain || null;
  const synthesized = {
    domain: pickBestSlot('domain'),
    sense: pickBestSlot('sense'),
    realm: pickBestSlot('realm'),
  };

  const upgradedAny = (
    (!prevDomain && Boolean(synthesized.domain))
    || (!leaderDom.sense && Boolean(synthesized.sense))
    || (!leaderDom.realm && Boolean(synthesized.realm))
  );
  if (upgradedAny) {
    leader.domainLoadout = synthesized;
    if (!prevDomain && synthesized.domain) {
      const oldPct = Number(leader.setBonus?.statBonusPct || 0);
      const nextSet = evaluateSetBonus({
        pet: {
          ...(leader.pet || {}),
          element: leaderElement,
          rarity_key: leader.petRarityKey || leader.pet?.rarity_key,
        },
        equipment: leader.equipment || {},
        domainLoadout: synthesized,
      });
      const newPct = Number(nextSet.statBonusPct || 0);
      if (newPct !== oldPct) {
        const scale = (1 + newPct / 100) / Math.max(0.01, 1 + oldPct / 100);
        leader.atk = Math.max(10, Math.round(Number(leader.atk || 0) * scale));
        leader.def = Math.max(10, Math.round(Number(leader.def || 0) * scale));
        leader.spd = Math.max(10, Math.round(Number(leader.spd || 0) * scale));
        leader.baseAtk = Math.max(10, Math.round(Number(leader.baseAtk || leader.atk) * scale));
        leader.baseDef = Math.max(10, Math.round(Number(leader.baseDef || leader.def) * scale));
        leader.baseSpd = Math.max(10, Math.round(Number(leader.baseSpd || leader.spd) * scale));
        const nextMaxHp = Math.max(500, Math.round(Number(leader.maxHp || 1000) * scale));
        leader.maxHp = nextMaxHp;
        leader.initialMaxHp = nextMaxHp;
        leader.currentHp = nextMaxHp;
        leader.powerScore = Math.max(100, Math.round(Number(leader.powerScore || 0) * scale));
      }
      const synDefPierce = leader._synergyDefPierceApplied
        ? Number(leader.synergyBonuses?.defPiercePct || 0)
        : 0;
      leader.setBonus = {
        ...nextSet,
        defPiercePct: Math.min(85, Number(nextSet.defPiercePct || 0) + synDefPierce),
      };
    }
  }
  return leader.domainLoadout || synthesized;
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractTeamBattleDamageByOwner(teamAUnits, battleRes) {
  const dmgByOwner = new Map();
  const idToOwner = new Map();
  for (const u of teamAUnits) {
    const owner = String(u.ownerUserId);
    dmgByOwner.set(owner, 0);
    if (u.id) idToOwner.set(String(u.id), owner);
  }

  const resTeamA = Array.isArray(battleRes?.teamA) ? battleRes.teamA : [];
  const hasEngineTrackedDmg = resTeamA.length > 0 && resTeamA.some((u) => typeof u?.totalDmgDealt === 'number');
  if (hasEngineTrackedDmg) {
    for (const u of resTeamA) {
      const owner = idToOwner.get(String(u.id || '')) || String(u.ownerUserId || u.id || '');
      if (!owner) continue;
      const dmg = Math.max(0, Math.round(Number(u.totalDmgDealt || 0)));
      dmgByOwner.set(owner, (dmgByOwner.get(owner) || 0) + dmg);
    }
  } else {
    const snaps = Array.isArray(battleRes?.turnSnapshots) ? battleRes.turnSnapshots : [];
    for (const snap of snaps) {
      for (const rawLine of (snap?.events || [])) {
        const line = String(rawLine || '');
        for (const u of teamAUnits) {
          const nameEsc = escapeRegExp(u.name);
          const hitMatch = line.match(new RegExp(`\\*\\*${nameEsc}\\*\\*\\s*→[\\s\\S]*?\\*\\*-(\\d[\\d.]*)\\s*ST\\*\\*`));
          if (hitMatch) {
            const hitDmg = Number(String(hitMatch[1]).replace(/\./g, '')) || 0;
            const shMatch = line.match(/khiên chặn\s*(\d[\d.]*)/);
            const shDmg = shMatch ? (Number(String(shMatch[1]).replace(/\./g, '')) || 0) : 0;
            const prev = dmgByOwner.get(String(u.ownerUserId)) || 0;
            dmgByOwner.set(String(u.ownerUserId), prev + hitDmg + shDmg);
          }
        }
      }
    }
  }

  const totalEnemyHpLost = (battleRes?.teamB || []).reduce(
    (sum, b) => sum + Math.max(0, Number(b.maxHp || 0) - Math.max(0, Number(b.currentHp || 0))),
    0,
  );
  const sumParsed = [...dmgByOwner.values()].reduce((a, b) => a + b, 0);
  if (totalEnemyHpLost > sumParsed && teamAUnits.length > 0) {
    const remainder = totalEnemyHpLost - sumParsed;
    const totalAtk = Math.max(1, teamAUnits.reduce((s, u) => s + Math.max(1, Number(u.atk || 1)), 0));
    let distributed = 0;
    teamAUnits.forEach((u, idx) => {
      const share = idx === teamAUnits.length - 1
        ? Math.max(0, remainder - distributed)
        : Math.floor((remainder * Math.max(1, Number(u.atk || 1))) / totalAtk);
      distributed += share;
      dmgByOwner.set(String(u.ownerUserId), (dmgByOwner.get(String(u.ownerUserId)) || 0) + share);
    });
  }

  return dmgByOwner;
}

// ============================================================================
// EMBED FORMATTERS (Zero Unicode emojis, flush • **...**, single-level ↳)
// ============================================================================

function formatParticipantLoadoutShort(pRow) {
  const pJson = parseJsonSafe(pRow?.participant_json, {});
  const pet = pJson.pet;
  if (!pet) return 'Chưa chọn Linh Thú khởi đầu';
  const pEm = petEmoji(pet.pet_type, em('su_pet_paw'), Boolean(pet.is_evolved), Boolean(pet.is_hon_nguyen));
  const tierTag = pet.is_hon_nguyen ? ' • Hồn Nguyên' : (pet.is_evolved ? ' • Chân Thần' : '');
  const eq = pJson.equipment || {};
  const eqParts = ['weapon', 'gem', 'soul']
    .map((sl) => eq[sl])
    .filter(Boolean)
    .map((it) => `${itemEmoji(it.item_id, em('su_crossed_swords'), Boolean(it.is_evolved))} ${it.item_name} (${it.enchant_grade || 'C'})`);
  const dom = pJson.domain_loadout?.domain;
  const domTxt = dom ? ` • Vực: ${domainEmoji(dom.domain_id, em('su_realm_star'))} ${dom.name}` : '';
  const bl = pJson.blessings || {};
  const sealTxt = Number(bl.mythicSealStacks || 0) > 0 ? ` • Ấn Thần Thoại ×${bl.mythicSealStacks}` : '';
  return `${pEm} **${pet.pet_name}** *(Lv.${pet.level} • ${pet.star} Sao • Ấn ${pet.enchant_grade || 'C'}${tierTag})*${eqParts.length ? ` | ${eqParts.join(', ')}` : ''}${domTxt}${sealTxt}`;
}

export function buildActiveHubPayload({ run, participants, callerId, runsUsedToday, bestStageToday, now, extraBannerLine = null, resetsUsedToday = 0, dailyLimit = TOURNAMENT_DAILY_RUNS + Math.max(0, Math.floor(Number(resetsUsedToday || 0))) }) {
  const crestEm = em('tourn_crest_emblem', em('su_arena'));
  const currentStage = Number(run.current_stage || 0);
  const nextStage = Math.min(TOURNAMENT_MAX_STAGE, currentStage + 1);
  const chapter = getTournamentChapter(nextStage);
  const stageSpec = resolveTournamentStageSpec(nextStage);
  const deadlineMs = run.stage_deadline_at ? Date.parse(run.stage_deadline_at) : (now.getTime() + TOURNAMENT_CARD_DEADLINE_MS);
  const deadlineUnix = Math.floor(deadlineMs / 1000);
  const remainingSec = Math.max(0, Math.ceil((deadlineMs - now.getTime()) / 1000));

  const unpickedIds = [];
  const memberLines = [];

  for (let i = 0; i < participants.length; i += 1) {
    const p = participants[i];
    const pJson = parseJsonSafe(p.participant_json, {});
    const isLeader = String(p.user_id) === String(run.leader_user_id);
    const picked = Boolean(pJson.pending_deck?.picked);
    if (!picked) unpickedIds.push(String(p.user_id));

    const statusBadge = picked
      ? `${uiEm('ui_check')} Đã chọn thẻ${pJson.pending_deck?.picked_auto ? ' *(Tự động)*' : ''}`
      : `${uiEm('ui_warn')} Đang chọn thẻ...`;
    const freezeNote = p.frozen_reward_stage !== null && p.frozen_reward_stage !== undefined
      ? ` • **Đóng băng thưởng tại Ải ${p.frozen_reward_stage} (AFK >= ${TOURNAMENT_AFK_FREEZE_STREAK})**`
      : (Number(p.auto_pick_streak || 0) > 0 ? ` • Auto-pick liên tiếp: ${p.auto_pick_streak}/${TOURNAMENT_AFK_FREEZE_STREAK}` : '');

    memberLines.push(
      `\u00A0\u00A0↳ ${isLeader ? `${uiEm('ui_crown_king')} ` : ''}<@${p.user_id}> — ${statusBadge} • Tổng ST: **${Number(p.total_damage_dealt || 0).toLocaleString('vi-VN')}**${freezeNote}`,
    );
    memberLines.push(
      `\u00A0\u00A0↳ Đội hình ảo: ${formatParticipantLoadoutShort(p)}`,
    );
  }

  const callerPart = participants.find((p) => String(p.user_id) === String(callerId)) || null;
  const callerJson = parseJsonSafe(callerPart?.participant_json, {});
  const callerPicked = Boolean(callerJson.pending_deck?.picked);
  const rerollUsed = Boolean(callerJson.chapter_reroll_used?.[String(chapter.chapter)]);
  const rerollAvailable = currentStage > 0 && !callerPicked && !rerollUsed;

  const deadlineLine = remainingSec === 0
    ? '• **Hạn Chọn Thẻ (90s):** Đã quá hạn 90s — có thể bấm Sang Ải Tiếp ngay'
    : `• **Hạn Chọn Thẻ (90s):** <t:${deadlineUnix}:R> *(còn ${remainingSec}s — quá hạn tự chọn Thẻ #1; AFK >= ${TOURNAMENT_AFK_FREEZE_STREAK} khóa thưởng)*`;

  const lines = [
    ...(extraBannerLine ? [`• **Vừa Xong:** ${extraBannerLine}`] : []),
    `• **Giải \`${run.run_id}\`:** ${run.party_size === 1 ? 'Đơn Đấu (Solo 1p)' : `Tổ Đội (${run.party_size} Người)`} • **Lượt Hôm Nay:** **${runsUsedToday}/${dailyLimit}**`,
    `• **Tiến Độ:** Đã vượt **Ải ${currentStage}/${TOURNAMENT_MAX_STAGE}** → **Ải ${nextStage}** *(Chương ${chapter.roman}: ${chapter.name}${stageSpec.is_boss ? ' — TRÙM CHƯƠNG' : ''})* • **Địch:** **${stageSpec.guardian_title}** *(Hệ ${stageSpec.primary_enemy.pet.element} • ~${stageSpec.target_power.toLocaleString('vi-VN')} Lực)*`,
    deadlineLine,
    '• **Đội Hình Ảo (Cô Lập 100%):**',
    ...memberLines,
  ];

  const title = `${crestEm} SẢNH ĐẤU TRƯỜNG VẠN GIỚI — ẢI ${nextStage}/${TOURNAMENT_MAX_STAGE}`;
  const desc = lines.join('\n');

  return formatEnvelope({
    success: true,
    has_active_run: true,
    run_id: run.run_id,
    status: run.status,
    is_leader: String(run.leader_user_id) === String(callerId),
    leader_user_id: run.leader_user_id,
    party_size: Number(run.party_size || 1),
    current_stage: currentStage,
    next_stage: nextStage,
    chapter: chapter.chapter,
    chapter_name: chapter.name,
    is_boss_stage: stageSpec.is_boss,
    stage_deadline_at: run.stage_deadline_at,
    remaining_seconds: remainingSec,
    all_picked: unpickedIds.length === 0,
    unpicked_user_ids: unpickedIds,
    caller_picked: callerPicked,
    reroll_available: rerollAvailable,
    runs_used_today: runsUsedToday,
    runs_remaining_today: Math.max(0, dailyLimit - runsUsedToday),
    daily_limit: dailyLimit,
    resets_used_today: Math.max(0, Math.floor(Number(resetsUsedToday || 0))),
    best_stage_today: bestStageToday,
    title,
    description: desc,
    message: desc,
    image_url: publicAssetUrl(TOURNAMENT_BANNER_FILE),
    thumbnail_url: publicAssetUrl(TOURNAMENT_CREST_FILE),
  }, title);
}

function buildIdleHubPayload({ callerId, party, runsUsedToday, bestStageToday, lastSummary = null, resetsUsedToday = 0, dailyLimit = TOURNAMENT_DAILY_RUNS + Math.max(0, Math.floor(Number(resetsUsedToday || 0))) }) {
  const crestEm = em('tourn_crest_emblem', em('su_arena'));
  const partySize = party?.member_ids?.length || 1;
  const isLeader = party ? String(party.leader_id) === String(callerId) : true;
  const scaling = getTournamentPartyScaling(partySize);

  const lines = [
    `• **Lượt Đi Giải Hôm Nay:** **${runsUsedToday}/${dailyLimit}** *(Còn lại: **${Math.max(0, dailyLimit - runsUsedToday)}** lượt • Reset **00:00 UTC+7**)*`,
    `• **Kỷ Lục Ải Cao Nhất Hôm Nay:** **Ải ${bestStageToday}/${TOURNAMENT_MAX_STAGE}** • **Trần Thưởng Tối Đa:** **${TOURNAMENT_REWARD_LT_HARD_CAP.toLocaleString('vi-VN')} LT/người/lượt**`,
    `• **Đội Hình Đăng Ký:** ${party ? `Tổ Đội \`/party\` **${partySize}/3 người** (Đội Trưởng: <@${party.leader_id}> • Hệ số địch: \`${scaling.hpMult}x HP, ${scaling.atkMult}x ATK\`)` : 'Đơn Đấu **Solo 1p** (`1.0x HP, 1.0x ATK` — có thể lập `/party` tối đa 3 người trước khi mở giải)'}`,
    '• **Quy Tắc Đấu Trường Đội Hình Ảo (30 Ải • 6 Chương):**',
    '\u00A0\u00A0↳ Khởi đầu rút **3 Linh Thú Tinh Anh (Lv.60 • 6 Sao • Ấn B)** chọn 1; lượt giải bị trừ ngay khi rút Pet đầu chống reroll.',
    '\u00A0\u00A0↳ Đầu mỗi ải tự hồi **100% MaxHP** toàn đội; qua mỗi ải mở **3 Thẻ Cơ Duyên** cá nhân (có **1 lần Đổi Lại Thẻ / Chương**).',
    '\u00A0\u00A0↳ Toàn bộ Pet, Pháp Bảo, Lãnh Địa, Chân Thần & Hồn Nguyên trong giải cô lập **100%**, không ảnh hưởng túi đồ thật.',
    ...(lastSummary?.headline ? [`• **Giải Gần Nhất:** ${lastSummary.headline}`] : []),
    `• ** Khai Chiến:** ${isLeader ? 'Bấm **[Bắt Đầu Giải Đấu Mới]** để rút 3 Linh Thú khởi đầu!' : `Chờ Đội Trưởng <@${party.leader_id}> bấm **[Bắt Đầu Giải Đấu Mới]**!`}`,
  ];

  const title = `${crestEm} VẠN GIỚI ĐẤU TRƯỜNG — ROGUELIKE 30 ẢI`;
  const desc = lines.join('\n').replace('• ** Khai Chiến:**', '• **Khai Chiến:**');

  return formatEnvelope({
    success: true,
    has_active_run: false,
    run_id: null,
    status: 'idle',
    is_leader: isLeader,
    leader_user_id: party ? party.leader_id : callerId,
    party_size: partySize,
    member_ids: party ? party.member_ids : [callerId],
    current_stage: 0,
    runs_used_today: runsUsedToday,
    runs_remaining_today: Math.max(0, dailyLimit - runsUsedToday),
    daily_limit: dailyLimit,
    resets_used_today: Math.max(0, Math.floor(Number(resetsUsedToday || 0))),
    best_stage_today: bestStageToday,
    title,
    description: desc,
    message: desc,
    image_url: publicAssetUrl(TOURNAMENT_BANNER_FILE),
    thumbnail_url: publicAssetUrl(TOURNAMENT_CREST_FILE),
  }, title);
}

// ============================================================================
// PAYOUT & SUMMARY ENGINE (Post-Buff 15,000 LT Cap + Pre-Ledger Claim Lock)
// ============================================================================

async function resolveAllSourceLtBoost(userId, baseLt, opts = {}) {
  const safeBase = Math.max(0, Math.round(Number(baseLt) || 0));
  if (safeBase <= 0) return { finalLt: 0, bonusLt: 0, bonusPct: 0 };

  if (typeof opts.ltBonusFn === 'function') {
    const custom = await opts.ltBonusFn(userId, safeBase);
    if (typeof custom === 'number') {
      return { finalLt: Math.round(custom), bonusLt: Math.max(0, Math.round(custom) - safeBase), bonusPct: 0 };
    }
    if (custom && typeof custom === 'object') {
      return {
        finalLt: Math.round(Number(custom.finalLt ?? safeBase)),
        bonusLt: Math.round(Number(custom.bonusLt ?? 0)),
        bonusPct: Number(custom.bonusPct ?? 0),
      };
    }
  }

  if (opts.allSourceLtBonusPct !== undefined && opts.allSourceLtBonusPct !== null) {
    const pct = typeof opts.allSourceLtBonusPct === 'object'
      ? Number(opts.allSourceLtBonusPct[userId] || 0)
      : Number(opts.allSourceLtBonusPct || 0);
    const bonusLt = pct > 0 ? Math.round(safeBase * (pct / 100)) : 0;
    return { finalLt: safeBase + bonusLt, bonusLt, bonusPct: pct };
  }

  return applyAllSourceLtBonus(userId, safeBase).catch(() => ({
    finalLt: safeBase,
    bonusLt: 0,
    bonusPct: 0,
  }));
}

async function grantTournamentInventoryItemSafe(db, userId, itemId, qty) {
  const safeQty = Math.max(0, Math.floor(Number(qty) || 0));
  if (!itemId || safeQty <= 0) return { ok: true, grantedQty: 0, capped: false, error: null };

  const meta = ALL_CONSUMABLE_BY_ID[itemId];
  const category = meta?.category || 'consumable';
  const maxStack = meta?.max_stack ?? null;

  let adj = await adjustInventoryQtyAtomic(userId, itemId, category, safeQty, maxStack, { client: db });
  if (!adj?.ok && adj?.error === 'EXCEEDS_MAX_STACK' && maxStack !== null) {
    const { data: curInv, error: readErr } = await db
      .from('user_inventory')
      .select('quantity')
      .eq('user_id', userId)
      .eq('item_id', itemId)
      .maybeSingle();
    if (readErr) {
      return { ok: false, grantedQty: 0, capped: false, error: readErr.message || 'INV_READ_ERROR' };
    }
    const room = Math.max(0, maxStack - Number(curInv?.quantity || 0));
    if (room > 0) {
      adj = await adjustInventoryQtyAtomic(userId, itemId, category, room, maxStack, { client: db });
      if (adj?.ok) return { ok: true, grantedQty: room, capped: true, error: null };
      return { ok: false, grantedQty: 0, capped: false, error: adj?.error || 'INV_GRANT_FAILED' };
    }
    return { ok: true, grantedQty: 0, capped: true, error: null };
  }
  if (adj?.ok) {
    return { ok: true, grantedQty: safeQty, capped: false, error: null };
  }
  return { ok: false, grantedQty: 0, capped: false, error: adj?.error || 'INV_GRANT_FAILED' };
}

const ITEM_DISPLAY_NAMES = Object.freeze({
  enchant_stone: 'Đá Khắc Ấn',
  pet_star_stone: 'Tinh Thạch Nâng Sao',
  chaos_essence_shard: 'Mảnh Tinh Hoa Hỗn Độn',
  chan_than_binh_manh: 'Mảnh Chân Thần Binh',
  enchant_stone_absolute: 'Thiên Đạo Tuyệt Ấn Thạch',
  unique_forge_reset_card: 'Thẻ Tẩy Trần Dung Luyện',
  team_tower_reset_card: RESET_CARD_NAMES.team_tower_reset_card,
  dungeon_reset_card: RESET_CARD_NAMES.dungeon_reset_card,
  tournament_reset_card: RESET_CARD_NAMES.tournament_reset_card,
});

async function settleTournamentRunAndBuildSummary({
  db,
  run,
  clearedStage,
  endReason, // 'victory' | 'wiped' | 'cashout'
  now,
  rng,
  opts = {},
  battleAttachment = null,
  expectedStage = null,
  finalParticipantUpdates = null,
  prevParticipantSnapshots = null,
}) {
  const nowIso = bumpTimestampIso(now, run.updated_at);
  const finalRunStatus = endReason === 'victory'
    ? 'completed'
    : endReason === 'wiped'
      ? 'wiped'
      : 'cashed_out';
  const prevRunState = parseJsonSafe(run.state_json, {});

  // STEP 0 (CROSS-NODE ATOMIC RUN CLAIM): Claim tournament_runs transition from active/drafting BEFORE mutating damage/rewards!
  let runClaimQuery = db
    .from('tournament_runs')
    .update({
      status: finalRunStatus,
      current_stage: clearedStage,
      stage_deadline_at: null,
      updated_at: nowIso,
    })
    .eq('run_id', run.run_id)
    .in('status', ACTIVE_RUN_STATUSES);
  if (expectedStage !== null && expectedStage !== undefined) {
    runClaimQuery = runClaimQuery.eq('current_stage', Number(expectedStage));
  }
  const { data: claimedRunRows, error: runClaimErr } = await runClaimQuery.select('run_id');
  if (runClaimErr) {
    throw new Error(`[Tournament:claimRunSettle] ${runClaimErr.message || 'DB_ERROR'}`);
  }
  if (!Array.isArray(claimedRunRows) || claimedRunRows.length === 0) {
    const desc = `Giải đấu \`${run.run_id}\` đã được chốt quà hoặc xử lý trên tiến trình khác!`;
    return formatEnvelope({
      success: false,
      status: 409,
      error: endReason === 'cashout' ? 'REWARDS_ALREADY_CLAIMED' : 'TOURNAMENT_STAGE_ALREADY_ADVANCED',
      already_claimed: endReason === 'cashout',
      advanced: false,
      run_id: run.run_id,
      title: `${uiEm('ui_warn')} TRẠNG THÁI GIẢI ĐẤU ĐÃ THAY ĐỔI`,
      description: desc,
      message: desc,
    });
  }

  const rollbackRunClaim = async () => {
    try {
      await db
        .from('tournament_runs')
        .update({
          status: run.status || 'drafting',
          current_stage: Number(run.current_stage || 0),
          stage_deadline_at: run.stage_deadline_at ?? null,
          state_json: prevRunState,
          updated_at: run.updated_at || nowIso,
        })
        .eq('run_id', run.run_id)
        .eq('status', finalRunStatus);
    } catch {
      // best-effort rollback
    }
  };

  // STEP 0b: Persist final stage participant damage/auto-pick ONLY AFTER winning run CAS claim
  if (Array.isArray(finalParticipantUpdates) && finalParticipantUpdates.length > 0) {
    const updatedPartIds = [];
    try {
      for (const wp of finalParticipantUpdates) {
        const uid = String(wp.user_id);
        const { error: dmgUpdErr } = await db
          .from('tournament_participants')
          .update({
            picked_pet_type: wp.picked_pet_type ?? null,
            auto_pick_streak: Number(wp.auto_pick_streak || 0),
            frozen_reward_stage: wp.frozen_reward_stage ?? null,
            total_damage_dealt: Math.max(0, Number(wp.total_damage_dealt || 0)),
            participant_json: wp.participant_json,
            updated_at: bumpTimestampIso(now, wp.updated_at),
          })
          .eq('run_id', run.run_id)
          .eq('user_id', uid);
        if (dmgUpdErr) {
          throw new Error(`[Tournament:updateDamage] ${dmgUpdErr.message || 'DB_ERROR'}`);
        }
        updatedPartIds.push(uid);
      }
    } catch (partWriteErr) {
      if (prevParticipantSnapshots instanceof Map) {
        for (const uid of updatedPartIds) {
          const snap = prevParticipantSnapshots.get(uid);
          if (!snap) continue;
          try {
            await db
              .from('tournament_participants')
              .update(snap)
              .eq('run_id', run.run_id)
              .eq('user_id', uid);
          } catch {
            // best-effort participant rollback
          }
        }
      }
      await rollbackRunClaim();
      throw partWriteErr;
    }
  }

  // Re-read fresh participant rows inside lock to block double-claim
  const { data: freshParts, error: partErr } = await db
    .from('tournament_participants')
    .select('*')
    .eq('run_id', run.run_id);
  if (partErr) {
    await rollbackRunClaim();
    throw new Error(`[Tournament:settleReadParts] ${partErr.message || 'DB_ERROR'}`);
  }

  const orderedParts = sortParticipantsBySlot(freshParts || [], run.leader_user_id);
  const playerSummaries = [];
  let partyTotalDamage = 0;
  let partyTotalLt = 0;

  for (const p of orderedParts) {
    const uid = String(p.user_id);
    const pJson = parseJsonSafe(p.participant_json, {});
    const totalDmg = Math.max(0, Number(p.total_damage_dealt || 0));
    partyTotalDamage += totalDmg;

    const frozenStage = p.frozen_reward_stage !== null && p.frozen_reward_stage !== undefined
      ? Math.max(0, Number(p.frozen_reward_stage))
      : null;
    const effectiveStage = frozenStage !== null ? Math.min(clearedStage, frozenStage) : clearedStage;

    if (Boolean(p.rewards_claimed)) {
      const existingPayout = pJson.final_payout || {
        user_id: uid,
        username: pJson.username || `Tu Sĩ #${uid.slice(-4)}`,
        picked_pet_type: p.picked_pet_type || pJson.pet?.pet_type || null,
        pet_name: pJson.pet?.pet_name || 'Chưa chọn Pet',
        loadout_summary: formatParticipantLoadoutShort(p),
        cleared_stage: clearedStage,
        frozen_reward_stage: frozenStage,
        effective_reward_stage: effectiveStage,
        total_damage_dealt: totalDmg,
        base_lt: 0,
        boosted_lt_uncapped: 0,
        bonus_lt_pct: 0,
        final_lt: 0,
        granted_items: {},
      };
      partyTotalLt += Number(existingPayout.final_lt || 0);
      playerSummaries.push(existingPayout);
      continue;
    }

    const rewardSpec = computeTournamentStageRewardSpec(effectiveStage);
    const boosted = await resolveAllSourceLtBoost(uid, rewardSpec.baseLt, opts);
    const uncappedBoostedLt = Math.max(0, Math.round(Number(boosted.finalLt) || 0));
    const finalLt = Math.min(TOURNAMENT_REWARD_LT_HARD_CAP, uncappedBoostedLt);

    const plannedItems = { ...(rewardSpec.items || {}) };
    for (const drop of (rewardSpec.chanceDrops || [])) {
      if (Number(drop.chance || 0) > 0 && rng() < Number(drop.chance)) {
        plannedItems[drop.item_id] = Number(plannedItems[drop.item_id] || 0) + Number(drop.qty || 1);
      }
    }
    const crossDropMode = effectiveStage >= 30
      ? 'tournament_30'
      : (effectiveStage >= 20 ? 'tournament_20_29' : null);
    if (crossDropMode) {
      const dropRng = typeof opts?.dropRng === 'function' ? opts.dropRng : rng;
      const crossCardId = rollCrossModeResetCard(crossDropMode, dropRng);
      if (crossCardId) {
        plannedItems[crossCardId] = Number(plannedItems[crossCardId] || 0) + 1;
      }
    }

    const preliminarySummary = {
      user_id: uid,
      username: pJson.username || `Tu Sĩ #${uid.slice(-4)}`,
      picked_pet_type: p.picked_pet_type || pJson.pet?.pet_type || null,
      pet_name: pJson.pet?.pet_name || 'Chưa chọn Pet',
      loadout_summary: formatParticipantLoadoutShort(p),
      cleared_stage: clearedStage,
      frozen_reward_stage: frozenStage,
      effective_reward_stage: effectiveStage,
      total_damage_dealt: totalDmg,
      base_lt: rewardSpec.baseLt,
      boosted_lt_uncapped: uncappedBoostedLt,
      bonus_lt_pct: Number(boosted.bonusPct || 0),
      final_lt: 0,
      granted_items: {},
    };

    // STEP 1 (STRICT FAIL-CLOSED DOUBLE-CLAIM GUARD): Atomic CAS rewards_claimed = false -> true BEFORE ledger grants!
    const nextPJson = {
      ...pJson,
      pending_deck: null,
      final_payout: preliminarySummary,
    };
    const { data: claimedRows, error: claimMarkErr } = await db
      .from('tournament_participants')
      .update({
        status: finalRunStatus,
        rewards_claimed: true,
        participant_json: nextPJson,
        updated_at: nowIso,
      })
      .eq('run_id', run.run_id)
      .eq('user_id', uid)
      .eq('rewards_claimed', false)
      .select('user_id');

    if (claimMarkErr) {
      await rollbackRunClaim();
      throw new Error(`[Tournament:markRewardsClaimed] ${claimMarkErr.message || 'DB_ERROR'}`);
    }
    if (!Array.isArray(claimedRows)) {
      await rollbackRunClaim();
      throw new Error('[Tournament:markRewardsClaimed] CAS_UNCONFIRMED_NULL_RESULT');
    }
    if (claimedRows.length === 0) {
      const { data: latestPart } = await db
        .from('tournament_participants')
        .select('participant_json')
        .eq('run_id', run.run_id)
        .eq('user_id', uid)
        .maybeSingle();
      const latestPJson = parseJsonSafe(latestPart?.participant_json, pJson);
      const existingPayout = latestPJson.final_payout || pJson.final_payout || preliminarySummary;
      partyTotalLt += Number(existingPayout.final_lt || 0);
      playerSummaries.push(existingPayout);
      continue;
    }

    // STEP 2: Atomic LT & Inventory payouts with FULL rollback of rewards_claimed & run status on ANY failure!
    const rollbackParticipantClaim = async (paidLt, paidItemsList) => {
      for (let i = paidItemsList.length - 1; i >= 0; i -= 1) {
        const entry = paidItemsList[i];
        await adjustInventoryQtyAtomic(uid, entry.itemId, entry.category, -entry.qty, null, { client: db }).catch(() => {});
      }
      if (paidItemsList.length > 0) {
        invalidateInventoryCache(uid);
      }
      if (paidLt > 0) {
        await adjustUserLinhThachAtomic(uid, -paidLt, { client: db }).catch(() => {});
      }
      try {
        await db
          .from('tournament_participants')
          .update({
            status: p.status || 'active',
            rewards_claimed: false,
            participant_json: pJson,
            updated_at: new Date().toISOString(),
          })
          .eq('run_id', run.run_id)
          .eq('user_id', uid);
      } catch {
        // best-effort participant rollback
      }
      await rollbackRunClaim();
    };

    let grantedLt = 0;
    const grantedItems = {};
    const grantedItemsLog = [];
    try {
      if (finalLt > 0) {
        const ltRes = await adjustUserLinhThachAtomic(uid, finalLt, { client: db });
        if (!ltRes?.ok) {
          throw new Error(`[Tournament:grantLt] ${ltRes?.error || 'ATOMIC_LT_FAILED'}`);
        }
        grantedLt = finalLt;
      }

      for (const [itemId, qty] of Object.entries(plannedItems)) {
        const meta = ALL_CONSUMABLE_BY_ID[itemId];
        const category = meta?.category || 'consumable';
        const itemRes = await grantTournamentInventoryItemSafe(db, uid, itemId, qty);
        if (!itemRes.ok) {
          throw new Error(`[Tournament:grantItem:${itemId}] ${itemRes.error || 'ATOMIC_INV_FAILED'}`);
        }
        if (itemRes.grantedQty > 0) {
          grantedItems[itemId] = itemRes.grantedQty;
          grantedItemsLog.push({ itemId, category, qty: itemRes.grantedQty });
        }
      }
    } catch (grantErr) {
      await rollbackParticipantClaim(grantedLt, grantedItemsLog);
      throw grantErr;
    }

    if (grantedLt > 0 || Object.keys(grantedItems).length > 0) {
      invalidateInventoryCache(uid);
    }

    // Update best_stage on run.started_date without altering runs_used
    const targetDateKey = String(run.started_date || getVnDateKey(now));
    const { data: dailyRow } = await db
      .from('user_tournament_daily')
      .select('*')
      .eq('user_id', uid)
      .eq('date_key', targetDateKey)
      .maybeSingle();
    const prevBest = Number(dailyRow?.best_stage || 0);
    if (dailyRow && clearedStage > prevBest) {
      await db
        .from('user_tournament_daily')
        .update({ best_stage: clearedStage, updated_at: nowIso })
        .eq('user_id', uid)
        .eq('date_key', targetDateKey);
    }

    const completedPlayerPayout = {
      ...preliminarySummary,
      final_lt: grantedLt,
      granted_items: grantedItems,
    };
    partyTotalLt += grantedLt;
    playerSummaries.push(completedPlayerPayout);

    await db
      .from('tournament_participants')
      .update({
        participant_json: {
          ...nextPJson,
          final_payout: completedPlayerPayout,
        },
        updated_at: nowIso,
      })
      .eq('run_id', run.run_id)
      .eq('user_id', uid);
  }

  const outcomeLabel = endReason === 'victory'
    ? 'PHÁ ĐẢO QUÁN QUÂN 30/30 ẢI!'
    : endReason === 'wiped'
      ? `DỪNG CHÂN TẠI ẢI ${Math.min(TOURNAMENT_MAX_STAGE, clearedStage + 1)} (ĐÃ VƯỢT ${clearedStage}/${TOURNAMENT_MAX_STAGE})`
      : `CHỦ ĐỘNG CHỐT QUÀ TẠI ẢI ${clearedStage}/${TOURNAMENT_MAX_STAGE}`;

  const summaryRecord = {
    run_id: run.run_id,
    status: finalRunStatus,
    end_reason: endReason,
    party_size: Number(run.party_size || 1),
    cleared_stage: clearedStage,
    party_total_damage: partyTotalDamage,
    party_total_lt: partyTotalLt,
    headline: `${outcomeLabel} • Tổng ST Đội: ${partyTotalDamage.toLocaleString('vi-VN')}`,
    players: playerSummaries,
    settled_at: nowIso,
  };

  const { error: runUpdErr } = await db
    .from('tournament_runs')
    .update({
      status: finalRunStatus,
      current_stage: clearedStage,
      stage_deadline_at: null,
      state_json: {
        ...prevRunState,
        settled: true,
        end_reason: endReason,
        cleared_stage: clearedStage,
      },
      last_summary_json: summaryRecord,
      updated_at: nowIso,
    })
    .eq('run_id', run.run_id);

  if (runUpdErr) {
    throw new Error(`[Tournament:updateRunSettled] ${runUpdErr.message || 'DB_ERROR'}`);
  }

  const chestEm = em('tourn_grand_chest', em('su_winner_trophy'));
  const playerLines = [];
  for (const ps of playerSummaries) {
    const itemParts = Object.entries(ps.granted_items || {}).map(
      ([iid, q]) => `${itemEmoji(iid, em('su_sparkle'))} **+${q} ${ITEM_DISPLAY_NAMES[iid] || ALL_CONSUMABLE_BY_ID[iid]?.name || iid}**`,
    );
    const freezeBadge = ps.frozen_reward_stage !== null && ps.frozen_reward_stage !== undefined
      ? ` *(Khóa AFK tại Ải ${ps.frozen_reward_stage} -> Tính thưởng Ải ${ps.effective_reward_stage})*`
      : ` *(Tính thưởng Ải ${ps.effective_reward_stage})*`;
    const capBadge = ps.boosted_lt_uncapped > TOURNAMENT_REWARD_LT_HARD_CAP
      ? ` *(Đạt trần cứng ${TOURNAMENT_REWARD_LT_HARD_CAP.toLocaleString('vi-VN')} LT sau buff)*`
      : (ps.bonus_lt_pct > 0 ? ` *(Đã gồm +${ps.bonus_lt_pct}% Thiện Cảm)*` : '');

    playerLines.push(
      `\u00A0\u00A0↳ <@${ps.user_id}> — Tổng ST: **${Number(ps.total_damage_dealt || 0).toLocaleString('vi-VN')}**${freezeBadge}`,
    );
    playerLines.push(
      `\u00A0\u00A0↳ Đội hình cuối: ${ps.loadout_summary}`,
    );
    playerLines.push(
      `\u00A0\u00A0↳ Nhận thưởng: ${em('su_linhthach')} **+${Number(ps.final_lt || 0).toLocaleString('vi-VN')} LT**${capBadge}${itemParts.length ? ` | ${itemParts.join(' • ')}` : ''}`,
    );
  }

  const summaryLines = [
    `• **Kết Quả Giải Đấu:** **${outcomeLabel}**`,
    `• **Mã Giải & Quy Mô:** \`${run.run_id}\` • ${run.party_size === 1 ? 'Đơn Đấu (Solo 1p)' : `Tổ Đội (${run.party_size} Người)`} • **Mốc Ải Vượt Qua:** **${clearedStage}/${TOURNAMENT_MAX_STAGE}**`,
    `• **Tổng Sát Thương Toàn Đội:** **${partyTotalDamage.toLocaleString('vi-VN')} ST** • **Tổng Linh Thạch Phát Thưởng:** **+${partyTotalLt.toLocaleString('vi-VN')} LT**`,
    ...(battleAttachment?.webLogUrl
      ? [`• **Chiến Báo Trận Cuối:** [Mở Nhật Ký Chi Tiết Trên Web](${battleAttachment.webLogUrl})`]
      : []),
    '• **Bảng Tổng Kết Vinh Danh Từng Thành Viên:**',
    ...playerLines,
  ];

  const title = endReason === 'victory'
    ? `${chestEm} VINH DANH QUÁN QUÂN VẠN GIỚI — PHÁ ĐẢO 30/30 ẢI!`
    : `${chestEm} BẢNG TỔNG KẾT ĐẤU TRƯỜNG VẠN GIỚI (${clearedStage}/${TOURNAMENT_MAX_STAGE} ẢI)`;
  const desc = summaryLines.join('\n');
  const heroImageUrl = battleAttachment?.battleImageUrl || publicAssetUrl(TOURNAMENT_BANNER_FILE);

  return formatEnvelope({
    success: true,
    settled: true,
    run_finished: true,
    end_reason: endReason,
    status: finalRunStatus,
    run_id: run.run_id,
    party_size: Number(run.party_size || 1),
    cleared_stage: clearedStage,
    party_total_damage: partyTotalDamage,
    party_total_lt: partyTotalLt,
    players: playerSummaries,
    summary: summaryRecord,
    battle_id: battleAttachment?.battleId || null,
    battle_image_url: battleAttachment?.battleImageUrl || '',
    battle_log_url: battleAttachment?.webLogUrl || '',
    web_log_url: battleAttachment?.webLogUrl || '',
    title,
    description: desc,
    message: desc,
    image_url: heroImageUrl,
    thumbnail_url: publicAssetUrl(TOURNAMENT_GRAND_CHEST_FILE),
  }, title);
}

// ============================================================================
// PUBLIC EXPORTED SERVICE FUNCTIONS
// ============================================================================

export async function getOrResumeTournamentHub(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;

  return withRunParticipantLocks(db, cleanId, { includeParty: true }, async ({ activeCtx, party }) => {
    await ensureTournamentUserRow(db, cleanId, opts, now.toISOString());

    const { data: dailyRow } = await db
      .from('user_tournament_daily')
      .select('*')
      .eq('user_id', cleanId)
      .eq('date_key', todayKey)
      .maybeSingle();

    const runsUsedToday = Number(dailyRow?.runs_used || 0);
    const bestStageToday = Number(dailyRow?.best_stage || 0);
    const resetsUsedToday = Math.max(0, Math.floor(Number(dailyRow?.resets_used || 0)));
    const dailyLimit = resolveTournamentDailyMaxRuns(dailyRow);

    if (activeCtx?.run) {
      return buildActiveHubPayload({
        run: activeCtx.run,
        participants: activeCtx.participants,
        callerId: cleanId,
        runsUsedToday,
        bestStageToday,
        resetsUsedToday,
        dailyLimit,
        now,
      });
    }

    const latestFinished = await findLatestFinishedRunContextForUser(db, cleanId);
    const lastSummary = parseJsonSafe(latestFinished?.run?.last_summary_json, null);

    return buildIdleHubPayload({
      callerId: cleanId,
      party,
      runsUsedToday,
      bestStageToday,
      resetsUsedToday,
      dailyLimit,
      lastSummary,
    });
  });
}

export async function startTournamentRun(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;
  const nowIso = now.toISOString();

  return withRunParticipantLocks(db, cleanId, { includeParty: true }, async ({ activeCtx, party }) => {
    if (activeCtx?.run) {
      const desc = `Bạn đang có giải đấu \`${activeCtx.run.run_id}\` chưa kết thúc (Ải **${activeCtx.run.current_stage}/${TOURNAMENT_MAX_STAGE}**). Hãy tiếp tục đánh hoặc chốt quà trước khi mở lượt mới!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'TOURNAMENT_ALREADY_ACTIVE',
        run_id: activeCtx.run.run_id,
        current_stage: Number(activeCtx.run.current_stage || 0),
        title: `${uiEm('ui_warn')} ĐANG CÓ GIẢI ĐẤU DỞ DANG`,
        description: desc,
        message: desc,
      });
    }

    if (party && String(party.leader_id) !== cleanId) {
      const desc = `Bạn đang ở trong Tổ Đội của <@${party.leader_id}>. Chỉ **Đội Trưởng** mới có quyền khai mạc lượt \`/tournament\` cho cả đội!`;
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_PARTY_LEADER',
        leader_user_id: party.leader_id,
        title: `${uiEm('ui_warn')} CHỈ ĐỘI TRƯỞNG MỚI ĐƯỢC MỞ GIẢI`,
        description: desc,
        message: desc,
      });
    }

    const memberIds = party?.member_ids?.length ? [...party.member_ids] : [cleanId];

    // Check none of the party members is already inside another active tournament run
    for (const mid of memberIds) {
      if (mid === cleanId) continue;
      const otherActive = await findActiveRunContextForUser(db, mid);
      if (otherActive?.run) {
        const desc = `Thành viên <@${mid}> đang bận trong một giải đấu \`/tournament\` khác (\`${otherActive.run.run_id}\`).`;
        return formatEnvelope({
          success: false,
          status: 400,
          error: 'PARTY_MEMBER_IN_ACTIVE_RUN',
          busy_user_id: mid,
          title: `${uiEm('ui_warn')} ĐỒNG ĐỘI ĐANG BẬN GIẢI KHÁC`,
          description: desc,
          message: desc,
        });
      }
    }

    // Ensure users rows exist for all party members (pure users table only!)
    const userMap = new Map();
    for (const mid of memberIds) {
      const uRow = await ensureTournamentUserRow(db, mid, mid === cleanId ? opts : {}, nowIso);
      userMap.set(mid, uRow);
    }

    // Check 2 runs/day limit across ALL party members BEFORE deducting
    const { data: dailyRows, error: dailyReadErr } = await db
      .from('user_tournament_daily')
      .select('*')
      .in('user_id', memberIds)
      .eq('date_key', todayKey);

    if (dailyReadErr) {
      throw new Error(`[Tournament:readDaily] ${dailyReadErr.message || 'DB_ERROR'}`);
    }

    const dailyMap = new Map((dailyRows || []).map((r) => [String(r.user_id), r]));
    const exhaustedIds = memberIds.filter((mid) => {
      const dRow = dailyMap.get(mid);
      return Number(dRow?.runs_used || 0) >= resolveTournamentDailyMaxRuns(dRow);
    });
    if (exhaustedIds.length > 0) {
      const firstExhaustedLimit = resolveTournamentDailyMaxRuns(dailyMap.get(exhaustedIds[0]));
      const mentions = exhaustedIds.map((id) => `<@${id}>`).join(', ');
      const desc = `Không thể mở giải đấu: ${mentions} đã dùng hết **${firstExhaustedLimit}/${firstExhaustedLimit}** lượt \`/tournament\` hôm nay *(hồi lại vào **00:00 UTC+7**)*!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'DAILY_RUN_LIMIT_REACHED',
        exhausted_user_ids: exhaustedIds,
        daily_limit: firstExhaustedLimit,
        title: `${uiEm('ui_warn')} HẾT LƯỢT ĐẤU TRƯỜNG HÔM NAY`,
        description: desc,
        message: desc,
      });
    }

    // ANTI-EXPLOIT: Deduct 1 daily run IMMEDIATELY for ALL party members upon drawing 3 starter pets!
    const deductedEntries = [];
    let createdRunId = null;
    const rollbackStartFailure = async (cleanupRunId = null) => {
      if (cleanupRunId) {
        try {
          await db.from('tournament_runs').delete().eq('run_id', cleanupRunId);
        } catch {
          // ignore cleanup failure
        }
      }
      for (const entry of deductedEntries) {
        try {
          await db
            .from('user_tournament_daily')
            .update({
              runs_used: entry.prev_runs_used,
              best_stage: entry.best_stage,
              resets_used: entry.resets_used,
              weekly_resets_used: entry.weekly_resets_used,
              weekly_reset_key: entry.weekly_reset_key,
              updated_at: nowIso,
            })
            .eq('user_id', entry.user_id)
            .eq('date_key', todayKey)
            .eq('runs_used', entry.next_runs_used);
        } catch {
          // ignore individual rollback failure so remaining party members still roll back
        }
      }
    };

    const runId = `tourn_${now.getTime().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const deadlineIso = new Date(now.getTime() + TOURNAMENT_CARD_DEADLINE_MS).toISOString();

    const runRow = {
      run_id: runId,
      leader_user_id: cleanId,
      party_size: memberIds.length,
      status: 'drafting',
      current_stage: 0,
      stage_deadline_at: deadlineIso,
      started_date: todayKey,
      state_json: {
        party_id: party?.party_id || null,
        member_ids: memberIds,
        cleared_stage: 0,
      },
      last_summary_json: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const participantRows = [];
    try {
      for (const mid of memberIds) {
        const prev = dailyMap.get(mid);
        const prevUsed = Number(prev?.runs_used || 0);
        const nextUsed = prevUsed + 1;
        const bestStage = Number(prev?.best_stage || 0);
        const resetsUsed = Math.max(0, Math.floor(Number(prev?.resets_used || 0)));
        const weeklyResetsUsed = Math.max(0, Math.floor(Number(prev?.weekly_resets_used || 0)));
        const weeklyResetKey = prev?.weekly_reset_key ?? null;

        if (prev) {
          // Optimistic DB CAS on runs_used prevents cross-node simultaneous starts from bypassing daily cap!
          const { data: claimedDaily, error: upDailyErr } = await db
            .from('user_tournament_daily')
            .update({
              runs_used: nextUsed,
              best_stage: bestStage,
              resets_used: resetsUsed,
              weekly_resets_used: weeklyResetsUsed,
              weekly_reset_key: weeklyResetKey,
              updated_at: nowIso,
            })
            .eq('user_id', mid)
            .eq('date_key', todayKey)
            .eq('runs_used', prevUsed)
            .select('user_id');
          if (upDailyErr) {
            throw new Error(`[Tournament:deductDaily] ${upDailyErr.message || 'DB_ERROR'}`);
          }
          if (!Array.isArray(claimedDaily) || claimedDaily.length === 0) {
            const casErr = new Error(`[Tournament:deductDaily] Lượt Đấu Trường của ${mid} vừa thay đổi ở tiến trình khác.`);
            casErr.code = 'TOURNAMENT_DAILY_CAS_CONFLICT';
            throw casErr;
          }
        } else {
          const { data: insertedDaily, error: insDailyErr } = await db
            .from('user_tournament_daily')
            .insert({
              user_id: mid,
              date_key: todayKey,
              runs_used: nextUsed,
              best_stage: bestStage,
              resets_used: resetsUsed,
              weekly_resets_used: weeklyResetsUsed,
              weekly_reset_key: weeklyResetKey,
              updated_at: nowIso,
            })
            .select('user_id');
          if (insDailyErr) {
            if (insDailyErr.code === '23505') {
              const casErr = new Error(`[Tournament:deductDaily] Lượt Đấu Trường của ${mid} vừa được mở ở tiến trình khác.`);
              casErr.code = 'TOURNAMENT_DAILY_CAS_CONFLICT';
              throw casErr;
            }
            throw new Error(`[Tournament:deductDaily] ${insDailyErr.message || 'DB_ERROR'}`);
          }
          if (!Array.isArray(insertedDaily) || insertedDaily.length === 0) {
            const casErr = new Error(`[Tournament:deductDaily] Không thể xác nhận trừ lượt của ${mid}.`);
            casErr.code = 'TOURNAMENT_DAILY_CAS_CONFLICT';
            throw casErr;
          }
        }

        deductedEntries.push({
          user_id: mid,
          prev_runs_used: prevUsed,
          next_runs_used: nextUsed,
          best_stage: bestStage,
          resets_used: resetsUsed,
          weekly_resets_used: weeklyResetsUsed,
          weekly_reset_key: weeklyResetKey,
        });
        dailyMap.set(mid, {
          user_id: mid,
          date_key: todayKey,
          runs_used: nextUsed,
          best_stage: bestStage,
          resets_used: resetsUsed,
          weekly_resets_used: weeklyResetsUsed,
          weekly_reset_key: weeklyResetKey,
        });
      }

      const { error: runInsErr } = await db.from('tournament_runs').insert(runRow);
      if (runInsErr) {
        throw new Error(`[Tournament:insertRun] ${runInsErr.message || 'DB_ERROR'}`);
      }
      createdRunId = runId;

      for (let idx = 0; idx < memberIds.length; idx += 1) {
        const mid = memberIds[idx];
        const uRow = userMap.get(mid) || {};
        const starterChoices = drawTournamentStarterChoices(rng);
        const pJson = {
          slot_index: idx,
          username: uRow.username || `Tu Sĩ #${mid.slice(-4)}`,
          avatar_url: uRow.avatar_url || 'assets/default_avatar.png',
          avatar_frame: uRow.avatar_frame || 'default',
          user_level: Math.max(1, Number(uRow.level || 1)),
          pet: null,
          equipment: { weapon: null, gem: null, soul: null },
          domain_loadout: { domain: null, sense: null, realm: null },
          blessings: createEmptyTournamentBlessings(),
          picked_cards: [],
          last_manual_stage: 0,
          chapter_reroll_used: {},
          pending_deck: {
            deck_kind: 'starter_pet',
            stage: 0,
            chapter: 1,
            picked: false,
            picked_index: null,
            picked_auto: false,
            choices: starterChoices,
          },
        };

        participantRows.push({
          run_id: runId,
          user_id: mid,
          status: 'active',
          picked_pet_type: null,
          auto_pick_streak: 0,
          frozen_reward_stage: null,
          total_damage_dealt: 0,
          rewards_claimed: false,
          participant_json: pJson,
          updated_at: nowIso,
        });
      }

      const { error: partInsErr } = await db.from('tournament_participants').insert(participantRows);
      if (partInsErr) {
        throw new Error(`[Tournament:insertParticipants] ${partInsErr.message || 'DB_ERROR'}`);
      }
    } catch (startErr) {
      await rollbackStartFailure(createdRunId);
      if (startErr?.code === 'TOURNAMENT_DAILY_CAS_CONFLICT') {
        const desc = 'Lượt Đấu Trường vừa thay đổi trên tiến trình khác. Hãy bấm mở lại Sảnh `/tournament`!';
        return formatEnvelope({
          success: false,
          status: 409,
          error: 'CONCURRENT_RUN_START',
          title: `${uiEm('ui_warn')} LƯỢT GIẢI ĐANG ĐƯỢC KHỞI TẠO`,
          description: desc,
          message: desc,
        });
      }
      throw startErr;
    }

    const callerDaily = dailyMap.get(cleanId);
    const hub = buildActiveHubPayload({
      run: runRow,
      participants: participantRows,
      callerId: cleanId,
      runsUsedToday: Number(callerDaily?.runs_used || 1),
      bestStageToday: Number(callerDaily?.best_stage || 0),
      resetsUsedToday: Math.max(0, Math.floor(Number(callerDaily?.resets_used || 0))),
      dailyLimit: resolveTournamentDailyMaxRuns(callerDaily),
      now,
      extraBannerLine: `Đã khai mạc giải đấu mới (đã trừ **1** lượt ngày) và phát **3 Linh Thú Khởi Đầu** riêng cho từng thành viên!`,
    });

    const callerDeck = participantRows[0]?.participant_json?.pending_deck?.choices || [];
    return {
      ...hub,
      started: true,
      starter_choices: callerDeck,
    };
  });
}

export async function openTournamentPersonalDeck(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now } = ctx;

  return withRunParticipantLocks(db, cleanId, { includeParty: false }, async ({ activeCtx }) => {
    if (!activeCtx?.run) {
      const desc = 'Bạn hiện không có giải đấu `/tournament` nào đang diễn ra. Hãy gõ `/tournament` để mở Sảnh và bắt đầu lượt mới!';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'NO_ACTIVE_TOURNAMENT_RUN',
        ephemeral: true,
        title: `${uiEm('ui_warn')} CHƯA CÓ GIẢI ĐẤU ĐANG MỞ`,
        description: desc,
        message: desc,
      });
    }

    const { run, participants } = activeCtx;
    const part = participants.find((p) => String(p.user_id) === cleanId);
    if (!part) {
      const desc = 'Bạn không thuộc danh sách tham chiến của giải đấu này.';
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_TOURNAMENT_PARTICIPANT',
        ephemeral: true,
        title: `${uiEm('ui_warn')} KHÔNG THUỘC TỔ ĐỘI GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const pJson = parseJsonSafe(part.participant_json, {});
    const deck = pJson.pending_deck;
    const currentStage = Number(run.current_stage || 0);
    const nextStage = Math.min(TOURNAMENT_MAX_STAGE, currentStage + 1);
    const chapter = getTournamentChapter(nextStage);
    const rerollUsed = Boolean(pJson.chapter_reroll_used?.[String(chapter.chapter)]);
    const picked = Boolean(deck?.picked);
    const rerollAvailable = currentStage > 0 && !picked && !rerollUsed;

    const choices = Array.isArray(deck?.choices) ? deck.choices : [];
    const deadlineMs = run.stage_deadline_at ? Date.parse(run.stage_deadline_at) : now.getTime();
    const remainingSec = Math.max(0, Math.ceil((deadlineMs - now.getTime()) / 1000));
    const deckStage = Number(deck?.stage ?? currentStage);
    const rev = buildTournamentDeckRevisionHash(choices, { picked, picked_index: deck?.picked_index ?? null });
    const deckImageUrl = choices.length > 0
      ? buildTournamentDeckCardUrl({ runId: run.run_id, userId: cleanId, stage: deckStage, rev })
      : '';

    if (opts.preRender !== false && choices.length > 0) {
      triggerTournamentDeckPreRender({
        runId: run.run_id,
        userId: cleanId,
        stage: deckStage,
        rev,
        deckPayload: {
          run_id: run.run_id,
          user_id: cleanId,
          username: pJson.username,
          current_stage: currentStage,
          next_stage: nextStage,
          deck_kind: deck?.deck_kind || (currentStage === 0 ? 'starter_pet' : 'co_duyen'),
          picked,
          picked_index: deck?.picked_index ?? null,
          pet: pJson.pet || null,
          choices,
        },
      });
    }

    const choiceLines = choices.map((c, idx) => {
      const iconEm = c.category === 'starter_pet'
        ? petEmoji(c.pet_type, em('tourn_crest_emblem', em('su_pet_paw')))
        : em(c.icon_key || 'tourn_card_blessing', em('su_sparkle'));
      const chosenTag = picked && Number(deck?.picked_index) === idx ? ` — ${uiEm('ui_check')} **ĐÃ CHỌN**` : '';
      return `• **#${idx + 1}** ${iconEm} **${c.title}** — *${c.subtitle}*${chosenTag}`;
    });

    const deadlineSummary = picked
      ? `${uiEm('ui_check')} Đã khóa Thẻ #${Number(deck.picked_index) + 1}`
      : (remainingSec === 0 ? 'Đã quá hạn 90s' : `Còn **${remainingSec}s**`);
    const rerollSummary = currentStage === 0
      ? 'Không áp dụng'
      : (rerollAvailable ? 'Còn 1/1' : 'Đã dùng 0/1');

    const lines = [
      `• **Ải ${nextStage}/${TOURNAMENT_MAX_STAGE}** *(Chương ${chapter.roman}: ${chapter.name})* • ${deadlineSummary} • Đổi Chương ${chapter.roman}: **${rerollSummary}**`,
      `• **Đội Hình Ảo:** ${formatParticipantLoadoutShort(part)}`,
      ...choiceLines,
    ];

    const title = currentStage === 0
      ? `${em('tourn_crest_emblem', em('su_pet_paw'))} CHỌN LINH THÚ KHỞI ĐẦU (CÁ NHÂN)`
      : `${em('tourn_card_blessing', em('su_sparkle'))} BỘ THẺ CƠ DUYÊN CÁ NHÂN — TRƯỚC ẢI ${nextStage}`;
    const desc = lines.join('\n');

    return formatEnvelope({
      success: true,
      ephemeral: true,
      run_id: run.run_id,
      user_id: cleanId,
      current_stage: currentStage,
      next_stage: nextStage,
      chapter: chapter.chapter,
      deck_kind: deck?.deck_kind || (currentStage === 0 ? 'starter_pet' : 'co_duyen'),
      picked,
      picked_index: deck?.picked_index ?? null,
      reroll_available: rerollAvailable,
      remaining_seconds: remainingSec,
      deck_revision: rev,
      deck_image_url: deckImageUrl,
      choices,
      title,
      description: desc,
      message: desc,
      image_url: deckImageUrl,
      thumbnail_url: publicAssetUrl(TOURNAMENT_CREST_FILE),
    }, title);
  });
}

export async function pickTournamentCard(userId, choiceInput = {}, opts = {}) {
  const actualOpts = (typeof choiceInput === 'object' && choiceInput !== null && ('supabase' in choiceInput || 'now' in choiceInput || 'rng' in choiceInput) && !('choiceIndex' in choiceInput) && !('choice_index' in choiceInput) && !('index' in choiceInput))
    ? choiceInput
    : opts;
  const ctx = validateTournamentContext(userId, actualOpts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now } = ctx;

  const preIndex = parseChoiceIndex(choiceInput);
  const hasDeferredCardLookup = preIndex === null
    && typeof choiceInput === 'object'
    && choiceInput !== null
    && Boolean(choiceInput.cardId || choiceInput.card_id || choiceInput.optionId || choiceInput.option_id || choiceInput.choice);
  if (preIndex === null && !hasDeferredCardLookup) {
    const desc = 'Vị trí thẻ lựa chọn không hợp lệ (chỉ nhận 0, 1 hoặc 2 tương ứng Thẻ #1, #2, #3).';
    return formatEnvelope({
      success: false,
      status: 400,
      error: 'INVALID_CHOICE_INDEX',
      ephemeral: true,
      title: `${uiEm('ui_warn')} LỰA CHỌN KHÔNG HỢP LỆ`,
      description: desc,
      message: desc,
    });
  }

  return withRunParticipantLocks(db, cleanId, { includeParty: false }, async ({ activeCtx }) => {
    if (!activeCtx?.run) {
      const desc = 'Không tìm thấy giải đấu `/tournament` đang hoạt động.';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'NO_ACTIVE_TOURNAMENT_RUN',
        ephemeral: true,
        title: `${uiEm('ui_warn')} CHƯA CÓ GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const { run, participants } = activeCtx;
    const part = participants.find((p) => String(p.user_id) === cleanId);
    if (!part) {
      const desc = 'Bạn không thuộc giải đấu này.';
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_TOURNAMENT_PARTICIPANT',
        ephemeral: true,
        title: `${uiEm('ui_warn')} KHÔNG THUỘC GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const pJson = parseJsonSafe(part.participant_json, {});
    const deck = pJson.pending_deck;
    if (!deck || !Array.isArray(deck.choices) || deck.choices.length === 0) {
      const desc = 'Hiện không có bộ thẻ chờ chọn ở ải này.';
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'NO_PENDING_DECK',
        ephemeral: true,
        title: `${uiEm('ui_warn')} KHÔNG CÓ THẺ CHỜ CHỌN`,
        description: desc,
        message: desc,
      });
    }

    if (deck.picked) {
      const desc = `Bạn đã khóa lựa chọn **Thẻ #${Number(deck.picked_index) + 1}** cho ải này rồi!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'ALREADY_PICKED_THIS_STAGE',
        ephemeral: true,
        picked_index: deck.picked_index,
        title: `${uiEm('ui_warn')} ĐÃ CHỌN THẺ Ở ẢI NÀY`,
        description: desc,
        message: desc,
      });
    }

    const choiceIndex = preIndex !== null ? preIndex : parseChoiceIndex(choiceInput, deck.choices);
    const chosenCard = choiceIndex !== null ? deck.choices[choiceIndex] : null;
    if (!chosenCard) {
      const desc = 'Thẻ lựa chọn không tồn tại trong bộ bài hiện tại.';
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'INVALID_CHOICE_INDEX',
        ephemeral: true,
        title: `${uiEm('ui_warn')} THẺ KHÔNG HỢP LỆ`,
        description: desc,
        message: desc,
      });
    }

    const updatedJson = applyTournamentCardChoice(pJson, chosenCard);
    const currentStage = Number(run.current_stage || 0);
    updatedJson.last_manual_stage = Math.max(Number(updatedJson.last_manual_stage || 0), currentStage);
    updatedJson.pending_deck = {
      ...deck,
      picked: true,
      picked_index: choiceIndex,
      picked_auto: false,
    };

    const nextPickedPetType = updatedJson.pet?.pet_type || part.picked_pet_type || null;
    // Manual pick resets auto_pick_streak = 0, while keeping frozen_reward_stage locked if already frozen!
    const preservedFrozenStage = part.frozen_reward_stage !== null && part.frozen_reward_stage !== undefined
      ? Number(part.frozen_reward_stage)
      : null;

    const nowIso = bumpTimestampIso(now, part.updated_at);
    let pickUpdQuery = db
      .from('tournament_participants')
      .update({
        picked_pet_type: nextPickedPetType,
        auto_pick_streak: 0,
        frozen_reward_stage: preservedFrozenStage,
        participant_json: updatedJson,
        updated_at: nowIso,
      })
      .eq('run_id', run.run_id)
      .eq('user_id', cleanId)
      .eq('status', 'active');
    if (part.updated_at) {
      pickUpdQuery = pickUpdQuery.eq('updated_at', part.updated_at);
    }
    const { data: pickedRows, error: updErr } = await pickUpdQuery.select('user_id');

    if (updErr) {
      throw new Error(`[Tournament:pickCard] ${updErr.message || 'DB_ERROR'}`);
    }
    if (!Array.isArray(pickedRows) || pickedRows.length === 0) {
      const desc = 'Trạng thái bộ thẻ vừa thay đổi trên tiến trình khác (có thể Đội Trưởng đã sang ải). Hãy mở lại bộ thẻ!';
      return formatEnvelope({
        success: false,
        status: 409,
        error: 'TOURNAMENT_STATE_CHANGED',
        ephemeral: true,
        title: `${uiEm('ui_warn')} TRẠNG THÁI THẺ ĐÃ THAY ĐỔI`,
        description: desc,
        message: desc,
      });
    }

    const unpickedOthers = participants
      .filter((p) => String(p.user_id) !== cleanId && !Boolean(parseJsonSafe(p.participant_json, {})?.pending_deck?.picked))
      .map((p) => String(p.user_id));

    const updatedPartObj = { ...part, picked_pet_type: nextPickedPetType, auto_pick_streak: 0, frozen_reward_stage: preservedFrozenStage, participant_json: updatedJson };
    const lines = [
      `• **Đã Chọn Thành Công:** **Thẻ #${choiceIndex + 1} — ${chosenCard.title}**`,
      `\u00A0\u00A0↳ *${chosenCard.subtitle}* — ${chosenCard.description}`,
      `• **Đội Hình Ảo Sau Cập Nhật:** ${formatParticipantLoadoutShort(updatedPartObj)}`,
      unpickedOthers.length === 0
        ? `• **Sẵn Sàng Xuất Chiến:** Toàn bộ thành viên đã chọn xong! Đội Trưởng <@${run.leader_user_id}> có thể bấm **[Sang Ải Tiếp]** ngay!`
        : `• **Đang Chờ Đồng Đội:** Còn ${unpickedOthers.map((id) => `<@${id}>`).join(', ')} chưa chọn thẻ.`,
    ];

    const title = `${uiEm('ui_check')} ĐÃ KHÓA LỰA CHỌN — THẺ #${choiceIndex + 1}`;
    const desc = lines.join('\n');

    return formatEnvelope({
      success: true,
      ephemeral: true,
      run_id: run.run_id,
      user_id: cleanId,
      choice_index: choiceIndex,
      picked_card: chosenCard,
      picked_pet_type: nextPickedPetType,
      auto_pick_streak: 0,
      frozen_reward_stage: preservedFrozenStage,
      all_picked: unpickedOthers.length === 0,
      unpicked_user_ids: unpickedOthers,
      reroll_available: false,
      title,
      description: desc,
      message: desc,
      image_url: '',
      thumbnail_url: publicAssetUrl(TOURNAMENT_CREST_FILE),
    }, title);
  });
}

export async function rerollTournamentDeck(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng } = ctx;

  return withRunParticipantLocks(db, cleanId, { includeParty: false }, async ({ activeCtx }) => {
    if (!activeCtx?.run) {
      const desc = 'Không tìm thấy giải đấu `/tournament` đang hoạt động.';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'NO_ACTIVE_TOURNAMENT_RUN',
        ephemeral: true,
        title: `${uiEm('ui_warn')} CHƯA CÓ GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const { run, participants } = activeCtx;
    const part = participants.find((p) => String(p.user_id) === cleanId);
    if (!part) {
      const desc = 'Bạn không thuộc giải đấu này.';
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_TOURNAMENT_PARTICIPANT',
        ephemeral: true,
        title: `${uiEm('ui_warn')} KHÔNG THUỘC GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const currentStage = Number(run.current_stage || 0);
    if (currentStage === 0) {
      const desc = 'Không thể đổi lại 3 Linh Thú Khởi Đầu ở Ải 0! Quyền Đổi Lại Thẻ (1 lần/Chương) áp dụng cho Thẻ Cơ Duyên từ Chương I–VI.';
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'STARTER_REROLL_FORBIDDEN',
        ephemeral: true,
        reroll_available: false,
        title: `${uiEm('ui_warn')} KHÔNG ĐỔI LẠI PET KHỞI ĐẦU`,
        description: desc,
        message: desc,
      });
    }

    const pJson = parseJsonSafe(part.participant_json, {});
    const deck = pJson.pending_deck;
    if (!deck || deck.picked) {
      const desc = 'Bạn đã chọn thẻ cho ải này rồi nên không thể đổi lại nữa.';
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'ALREADY_PICKED_THIS_STAGE',
        ephemeral: true,
        reroll_available: false,
        title: `${uiEm('ui_warn')} ĐÃ CHỌN THẺ`,
        description: desc,
        message: desc,
      });
    }

    const nextStage = Math.min(TOURNAMENT_MAX_STAGE, currentStage + 1);
    const chapter = getTournamentChapter(nextStage);
    const chKey = String(chapter.chapter);
    const rerollMap = { ...(pJson.chapter_reroll_used || {}) };

    if (rerollMap[chKey]) {
      const desc = `Bạn đã sử dụng hết **1/1** lượt Đổi Lại Thẻ của **Chương ${chapter.roman} (${chapter.name})**! Lượt đổi mới sẽ hồi khi bước sang Chương kế tiếp.`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'CHAPTER_REROLL_EXHAUSTED',
        ephemeral: true,
        chapter: chapter.chapter,
        reroll_available: false,
        title: `${uiEm('ui_warn')} HẾT LƯỢT ĐỔI THẺ TRONG CHƯƠNG ${chapter.roman}`,
        description: desc,
        message: desc,
      });
    }

    const prevCardIds = (deck.choices || []).map((c) => c.card_id).filter(Boolean);
    const freshChoices = drawTournamentCoDuyenDeck(nextStage, pJson, rng, { excludeCardIds: prevCardIds });
    rerollMap[chKey] = true;

    const nextPJson = {
      ...pJson,
      chapter_reroll_used: rerollMap,
      pending_deck: {
        ...deck,
        chapter: chapter.chapter,
        choices: freshChoices,
      },
    };

    const rerollTs = bumpTimestampIso(now, part.updated_at);
    let rerollUpdQuery = db
      .from('tournament_participants')
      .update({
        participant_json: nextPJson,
        updated_at: rerollTs,
      })
      .eq('run_id', run.run_id)
      .eq('user_id', cleanId)
      .eq('status', 'active');
    if (part.updated_at) {
      rerollUpdQuery = rerollUpdQuery.eq('updated_at', part.updated_at);
    }
    const { data: rerollRows, error: updErr } = await rerollUpdQuery.select('user_id');

    if (updErr) {
      throw new Error(`[Tournament:rerollDeck] ${updErr.message || 'DB_ERROR'}`);
    }
    if (!Array.isArray(rerollRows) || rerollRows.length === 0) {
      const desc = 'Trạng thái bộ thẻ vừa thay đổi trên tiến trình khác. Hãy mở lại bộ thẻ trước khi đổi!';
      return formatEnvelope({
        success: false,
        status: 409,
        error: 'TOURNAMENT_STATE_CHANGED',
        ephemeral: true,
        title: `${uiEm('ui_warn')} TRẠNG THÁI THẺ ĐÃ THAY ĐỔI`,
        description: desc,
        message: desc,
      });
    }

    const deckStage = Number(deck?.stage ?? currentStage);
    const rev = buildTournamentDeckRevisionHash(freshChoices, { picked: false, picked_index: null });
    const deckImageUrl = freshChoices.length > 0
      ? buildTournamentDeckCardUrl({ runId: run.run_id, userId: cleanId, stage: deckStage, rev })
      : '';

    if (opts.preRender !== false && freshChoices.length > 0) {
      triggerTournamentDeckPreRender({
        runId: run.run_id,
        userId: cleanId,
        stage: deckStage,
        rev,
        deckPayload: {
          run_id: run.run_id,
          user_id: cleanId,
          username: nextPJson.username,
          current_stage: currentStage,
          next_stage: nextStage,
          deck_kind: deck.deck_kind || 'co_duyen',
          picked: false,
          picked_index: null,
          pet: nextPJson.pet || null,
          choices: freshChoices,
        },
      });
    }

    const choiceLines = freshChoices.map((c, idx) => (
      `• **#${idx + 1}** ${em(c.icon_key || 'tourn_card_blessing', em('su_sparkle'))} **${c.title}** — *${c.subtitle}*`
    ));

    const lines = [
      `• **Đã Đổi Thẻ Chương ${chapter.roman}** *(Còn **0/1** lượt đổi)* • **Chuẩn Bị Ải ${nextStage}/${TOURNAMENT_MAX_STAGE}**`,
      `• **Đội Hình Ảo:** ${formatParticipantLoadoutShort({ ...part, participant_json: nextPJson })}`,
      ...choiceLines,
    ];
    const title = `${em('tourn_card_blessing', em('su_sparkle'))} ĐÃ LÀM MỚI 3 THẺ CƠ DUYÊN — TRƯỚC ẢI ${nextStage}`;
    const desc = lines.join('\n');

    return formatEnvelope({
      success: true,
      ephemeral: true,
      rerolled: true,
      run_id: run.run_id,
      user_id: cleanId,
      chapter: chapter.chapter,
      reroll_available: false,
      deck_revision: rev,
      deck_image_url: deckImageUrl,
      choices: freshChoices,
      title,
      description: desc,
      message: desc,
      image_url: deckImageUrl,
      thumbnail_url: publicAssetUrl(TOURNAMENT_CREST_FILE),
    }, title);
  });
}

export async function advanceTournamentStage(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng, todayKey } = ctx;
  const nowIso = now.toISOString();

  return withRunParticipantLocks(db, cleanId, { includeParty: false }, async ({ activeCtx }) => {
    if (!activeCtx?.run) {
      const desc = 'Không tìm thấy giải đấu `/tournament` đang diễn ra.';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'NO_ACTIVE_TOURNAMENT_RUN',
        title: `${uiEm('ui_warn')} CHƯA CÓ GIẢI ĐẤU`,
        description: desc,
        message: desc,
      });
    }

    const { run, participants } = activeCtx;
    if (String(run.leader_user_id) !== cleanId) {
      const desc = `Chỉ **Đội Trưởng** <@${run.leader_user_id}> mới có quyền bấm **[Sang Ải Tiếp]**!`;
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_TOURNAMENT_LEADER',
        leader_user_id: run.leader_user_id,
        title: `${uiEm('ui_warn')} CHỈ ĐỘI TRƯỞNG MỚI ĐƯỢC SANG ẢI`,
        description: desc,
        message: desc,
      });
    }

    const currentStage = Number(run.current_stage || 0);
    const targetStage = Math.min(TOURNAMENT_MAX_STAGE, currentStage + 1);
    const deadlineMs = run.stage_deadline_at ? Date.parse(run.stage_deadline_at) : 0;

    const unpickedParts = participants.filter(
      (p) => !Boolean(parseJsonSafe(p.participant_json, {})?.pending_deck?.picked),
    );

    // 1. 90s Deadline & Anti-AFK Freeze check
    if (unpickedParts.length > 0 && now.getTime() < deadlineMs) {
      const remainingMs = Math.max(0, deadlineMs - now.getTime());
      const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
      const waitingMentions = unpickedParts.map((p) => `<@${p.user_id}>`).join(', ');
      const desc = [
        `• **Chưa Thể Xuất Chiến Ải ${targetStage}:** Vẫn còn thành viên đang chọn thẻ trong thời hạn **90 giây**!`,
        `• **Đang Chờ Chọn Thẻ:** ${waitingMentions}`,
        `• **Thời Gian Chờ Còn Lại:** **${remainingSec} giây** *(nếu sau 90s vẫn chưa chọn, Đội Trưởng bấm lại sẽ tự chọn Thẻ #1 cho thành viên treo máy)*`,
      ].join('\n');

      return formatEnvelope({
        success: false,
        status: 400,
        error: 'WAITING_FOR_PARTY_PICKS',
        waiting: true,
        advanced: false,
        run_id: run.run_id,
        current_stage: currentStage,
        target_stage: targetStage,
        remaining_ms: remainingMs,
        remaining_seconds: remainingSec,
        unpicked_user_ids: unpickedParts.map((p) => String(p.user_id)),
        title: `${uiEm('ui_warn')} ĐANG CHỜ ĐỒNG ĐỘI CHỌN THẺ (${remainingSec}S)`,
        description: desc,
        message: desc,
        image_url: publicAssetUrl(TOURNAMENT_BANNER_FILE),
      });
    }

    // Auto-pick Option 0 (Card #1) IN MEMORY for any unpicked members once >= 90s past stage_deadline_at
    // (Persisted atomically ONLY AFTER winning tournament_runs CAS claim!)
    const autoPickedNotes = [];
    const workingParts = [];
    const prevParticipantSnapshots = new Map();

    for (const p of participants) {
      const uid = String(p.user_id);
      const origPJson = parseJsonSafe(p.participant_json, {});
      prevParticipantSnapshots.set(uid, {
        picked_pet_type: p.picked_pet_type ?? null,
        auto_pick_streak: Number(p.auto_pick_streak || 0),
        frozen_reward_stage: p.frozen_reward_stage ?? null,
        total_damage_dealt: Math.max(0, Number(p.total_damage_dealt || 0)),
        participant_json: structuredClone(origPJson),
        updated_at: p.updated_at || nowIso,
      });

      let pJson = structuredClone(origPJson);
      let nextStreak = Number(p.auto_pick_streak || 0);
      let nextFrozen = p.frozen_reward_stage !== null && p.frozen_reward_stage !== undefined
        ? Number(p.frozen_reward_stage)
        : null;
      let nextPetType = p.picked_pet_type || pJson.pet?.pet_type || null;

      if (!pJson.pending_deck?.picked) {
        const autoChoice = pJson.pending_deck?.choices?.[0] || null;
        if (autoChoice) {
          pJson = applyTournamentCardChoice(pJson, autoChoice);
          nextPetType = pJson.pet?.pet_type || nextPetType;
        }
        pJson.pending_deck = {
          ...(pJson.pending_deck || {}),
          picked: true,
          picked_index: 0,
          picked_auto: true,
        };
        nextStreak += 1;
        if (nextStreak >= TOURNAMENT_AFK_FREEZE_STREAK && nextFrozen === null) {
          nextFrozen = Math.max(0, Number(pJson.last_manual_stage ?? 0));
        }

        autoPickedNotes.push(
          `<@${uid}> tự chọn Thẻ #1 *(streak ${nextStreak}/${TOURNAMENT_AFK_FREEZE_STREAK}${nextFrozen !== null ? ` • KHÓA THƯỞNG ẢI ${nextFrozen}` : ''})*`,
        );
      }

      workingParts.push({
        ...p,
        picked_pet_type: nextPetType,
        auto_pick_streak: nextStreak,
        frozen_reward_stage: nextFrozen,
        participant_json: pJson,
      });
    }

    // 2. Compile 100% Virtual Party Combatants (healed to 100% MaxHP!) & Stage Enemy Wave
    const partySize = workingParts.length;
    const isBoss = isTournamentBossStage(targetStage);
    const chapter = getTournamentChapter(targetStage);

    const usedNames = new Set();
    const compiledPartyUnits = [];
    for (let i = 0; i < workingParts.length; i += 1) {
      const wp = workingParts[i];
      const baseName = wp.participant_json?.username || `Tu Sĩ #${String(wp.user_id).slice(-4)}`;
      const uniqueDisplayName = usedNames.has(baseName) ? `${baseName} (#${i + 1})` : baseName;
      usedNames.add(uniqueDisplayName);
      const unit = await compileTournamentVirtualParticipant(wp.user_id, wp.participant_json, {
        slotIndex: i,
        displayName: uniqueDisplayName,
      });
      compiledPartyUnits.push(unit);
    }

    const enemyWave = await compileTournamentEnemyWave(targetStage, partySize);

    // 3. Execute Stage Battle (Full final-frame Canvas + 1h Web Log across ALL 30/30 stages)
    let stageWon = false;
    let turnCount = 1;
    let battleId = null;
    let battleImageUrl = '';
    let webLogUrl = '';
    const stageDmgByUser = new Map();

    const stageBattleOpts = resolveTournamentStageBattleOptions(targetStage);

    if (partySize === 1) {
      const soloPlayer = compiledPartyUnits[0];
      const soloEnemy = enemyWave.units[0];

      const fullRes = await simulateBattle(soloPlayer, soloEnemy, {
        mode: 'tower',
        rng,
        maxTurns: stageBattleOpts.maxTurns,
        ...(stageBattleOpts.suddenDeathStartTurn ? { suddenDeathStartTurn: stageBattleOpts.suddenDeathStartTurn } : {}),
        ...(stageBattleOpts.symmetricSuddenDeath ? { symmetricSuddenDeath: true } : {}),
        defenderWinsOnTimeout: true,
        applyRewards: false,
        skipQuestTracking: true,
        skipClanWar: true,
        saveBattleLog: true,
        battleLogTtlMs: TOURNAMENT_BATTLE_LOG_TTL_MS,
        preRender: opts.preRender !== false,
        preRenderMode: 'final_only',
      });
      stageWon = fullRes.winnerRole === 'attacker';
      turnCount = Number(fullRes.turnCount || 1);
      battleId = fullRes.battleId;
      webLogUrl = fullRes.webLogUrl || `${PUBLIC_BASE_URL}/api/battle/logs/${encodeURIComponent(battleId)}/view`;
      battleImageUrl = fullRes.finalImageWebpUrl || `${PUBLIC_BASE_URL}/api/battle/report/${encodeURIComponent(battleId)}.webp`;

      const soloDmg = Number(soloPlayer.state?._totalDmgDealt || 0)
        || (fullRes.turns || [])
          .filter((t) => t.actor === 'attacker')
          .reduce((s, t) => s + Number(t.damage || 0) + Number(t.absorbedByShield || 0), 0)
        || Math.max(0, Number(fullRes.initialHp?.defender || 0) - Number(fullRes.finalHp?.defender || 0));
      stageDmgByUser.set(cleanId, Math.max(0, Math.round(soloDmg)));
    } else {
      synthesizePartySharedDomainLoadout(compiledPartyUnits);
      const teamRes = simulateTeamBattle(compiledPartyUnits, enemyWave.units, {
        mode: enemyWave.mode,
        maxTurns: stageBattleOpts.maxTurns,
        ...(stageBattleOpts.suddenDeathStartTurn ? { suddenDeathStartTurn: stageBattleOpts.suddenDeathStartTurn } : {}),
        ...(stageBattleOpts.symmetricSuddenDeath ? { symmetricSuddenDeath: true } : {}),
        defenderWinsOnTimeout: true,
        shareLeaderDomainForSetBonus: true,
        veinLabel: `Đấu Trường Vạn Giới — Ải ${targetStage}/${TOURNAMENT_MAX_STAGE}`,
        contextTitle: `Đấu Trường Vạn Giới — Ải ${targetStage} (${chapter.name})`,
        winText: `TỔ ĐỘI VƯỢT QUA ẢI ${targetStage}!`,
        loseText: `THỦ VỆ GIỮ VỮNG ẢI ${targetStage}!`,
        leftTitle: `Đội Thí Luyện (${partySize} Người)`,
        rightTitle: isBoss ? `TRÙM CHƯƠNG ${chapter.roman} (Ải ${targetStage})` : `Thủ Vệ Ải ${targetStage}`,
        bannerFile: TOURNAMENT_BANNER_FILE,
        saveBattleLog: true,
        battleLogTtlMs: TOURNAMENT_BATTLE_LOG_TTL_MS,
        rng,
      });

      stageWon = teamRes.winnerSide === 'A';
      turnCount = Number(teamRes.turnCount || 1);
      const parsedMap = extractTeamBattleDamageByOwner(compiledPartyUnits, teamRes);
      for (const [uid, dmg] of parsedMap.entries()) {
        stageDmgByUser.set(uid, Math.max(0, Math.round(dmg)));
      }

      battleId = teamRes.battleId;
      battleImageUrl = `${PUBLIC_BASE_URL}/api/vein/battle/${encodeURIComponent(battleId)}.webp`;
      webLogUrl = teamRes.webLogUrl || `${PUBLIC_BASE_URL}/api/vein/battle/${encodeURIComponent(battleId)}/view`;

      if (opts.preRender !== false && battleId) {
        void withCanvasRenderSlot(`vein:${battleId}:webp`, async () => {
          const hit = getCachedTurnBuffer(battleId, 'team_final');
          if (hit) return hit;
          const buf = await renderTeamBattleCard(teamRes, { format: 'webp', renderTarget: 'team_battle' });
          if (buf) setCachedTurnBuffer(battleId, 'team_final', buf, TOURNAMENT_BATTLE_LOG_TTL_MS);
          return buf;
        }).catch(() => null);
      }
    }

    // 4. Accumulate total_damage_dealt IN MEMORY (persisted ONLY AFTER winning tournament_runs CAS!)
    for (const wp of workingParts) {
      const uid = String(wp.user_id);
      const addDmg = Number(stageDmgByUser.get(uid) || 0);
      wp.total_damage_dealt = Math.max(0, Number(wp.total_damage_dealt || 0) + addDmg);

      const wasAutoPick = Boolean(wp.participant_json?.pending_deck?.picked_auto);
      if (stageWon && !wasAutoPick) {
        wp.participant_json.last_manual_stage = Math.max(
          Number(wp.participant_json.last_manual_stage || 0),
          targetStage,
        );
      }
    }

    // 5a. Wipe OR Stage 30 Victory -> Atomically claim run CAS, persist final damage & settle rewards!
    if (!stageWon || targetStage >= TOURNAMENT_MAX_STAGE) {
      const finalClearedStage = stageWon ? TOURNAMENT_MAX_STAGE : currentStage;
      const endReason = stageWon ? 'victory' : 'wiped';
      const summaryPayload = await settleTournamentRunAndBuildSummary({
        db,
        run,
        clearedStage: finalClearedStage,
        endReason,
        now,
        rng,
        opts,
        battleAttachment: battleId ? { battleId, battleImageUrl, webLogUrl } : null,
        expectedStage: currentStage,
        finalParticipantUpdates: workingParts,
        prevParticipantSnapshots,
      });

      if (!summaryPayload?.success) {
        return summaryPayload;
      }

      return {
        ...summaryPayload,
        advanced: true,
        stage_fought: targetStage,
        stage_won: stageWon,
        is_boss_stage: isBoss,
        turn_count: turnCount,
        auto_picked_notes: autoPickedNotes,
      };
    }

    // 5b. Stage 1..29 Cleared -> Prepare Stage N+1 decks in memory, claim tournament_runs CAS FIRST, then commit participants with rollback!
    const nextClearedStage = targetStage;
    const upcomingStage = nextClearedStage + 1;
    const upcomingChapter = getTournamentChapterNumber(upcomingStage);
    const nextDeadlineIso = new Date(now.getTime() + TOURNAMENT_CARD_DEADLINE_MS).toISOString();
    const runAdvTs = bumpTimestampIso(now, run.updated_at);

    for (const wp of workingParts) {
      const coDuyenChoices = drawTournamentCoDuyenDeck(upcomingStage, wp.participant_json, rng);
      wp.participant_json = {
        ...wp.participant_json,
        pending_deck: {
          deck_kind: 'co_duyen',
          stage: nextClearedStage,
          next_stage: upcomingStage,
          chapter: upcomingChapter,
          picked: false,
          picked_index: null,
          picked_auto: false,
          choices: coDuyenChoices,
        },
      };
    }

    const prevRunState = parseJsonSafe(run.state_json, {});
    const updatedRun = {
      ...run,
      status: 'drafting',
      current_stage: nextClearedStage,
      stage_deadline_at: nextDeadlineIso,
      state_json: {
        ...prevRunState,
        cleared_stage: nextClearedStage,
        last_battle: {
          stage: targetStage,
          is_boss: isBoss,
          turn_count: turnCount,
          battle_id: battleId,
          battle_image_url: battleImageUrl,
          web_log_url: webLogUrl,
        },
      },
      updated_at: runAdvTs,
    };

    // ATOMIC CAS ON tournament_runs FIRST (current_stage & active status guard)
    const { data: claimedRunRows, error: runAdvErr } = await db
      .from('tournament_runs')
      .update({
        status: 'drafting',
        current_stage: nextClearedStage,
        stage_deadline_at: nextDeadlineIso,
        state_json: updatedRun.state_json,
        updated_at: runAdvTs,
      })
      .eq('run_id', run.run_id)
      .eq('current_stage', currentStage)
      .in('status', ACTIVE_RUN_STATUSES)
      .select('run_id');

    if (runAdvErr) {
      throw new Error(`[Tournament:advanceRunUpdate] ${runAdvErr.message || 'DB_ERROR'}`);
    }
    if (!Array.isArray(claimedRunRows) || claimedRunRows.length === 0) {
      const desc = 'Ải Đấu Trường này vừa được xử lý hoặc kết thúc trên tiến trình khác. Hãy bấm làm mới Sảnh!';
      return formatEnvelope({
        success: false,
        status: 409,
        error: 'TOURNAMENT_STAGE_ALREADY_ADVANCED',
        advanced: false,
        run_id: run.run_id,
        current_stage: currentStage,
        title: `${uiEm('ui_warn')} TRẠNG THÁI ẢI ĐÃ THAY ĐỔI`,
        description: desc,
        message: desc,
      });
    }

    const updatedPartIds = [];
    try {
      for (const wp of workingParts) {
        const uid = String(wp.user_id);
        const nextPartTs = bumpTimestampIso(now, wp.updated_at);
        const { error: deckUpdErr } = await db
          .from('tournament_participants')
          .update({
            picked_pet_type: wp.picked_pet_type ?? null,
            auto_pick_streak: Number(wp.auto_pick_streak || 0),
            frozen_reward_stage: wp.frozen_reward_stage ?? null,
            total_damage_dealt: Math.max(0, Number(wp.total_damage_dealt || 0)),
            participant_json: wp.participant_json,
            updated_at: nextPartTs,
          })
          .eq('run_id', run.run_id)
          .eq('user_id', uid);

        if (deckUpdErr) {
          throw new Error(`[Tournament:drawNextDeck] ${deckUpdErr.message || 'DB_ERROR'}`);
        }
        wp.updated_at = nextPartTs;
        updatedPartIds.push(uid);
      }
    } catch (partCommitErr) {
      for (const uid of updatedPartIds) {
        const snap = prevParticipantSnapshots.get(uid);
        if (!snap) continue;
        try {
          await db
            .from('tournament_participants')
            .update(snap)
            .eq('run_id', run.run_id)
            .eq('user_id', uid);
        } catch {
          // best-effort participant rollback
        }
      }
      try {
        await db
          .from('tournament_runs')
          .update({
            status: run.status || 'drafting',
            current_stage: currentStage,
            stage_deadline_at: run.stage_deadline_at ?? null,
            state_json: prevRunState,
            updated_at: run.updated_at || nowIso,
          })
          .eq('run_id', run.run_id)
          .eq('current_stage', nextClearedStage);
      } catch {
        // best-effort run rollback
      }
      throw partCommitErr;
    }

    // Track live best_stage on run.started_date (best-effort after atomic stage commit)
    const startedDateKey = String(run.started_date || todayKey);
    for (const wp of workingParts) {
      const uid = String(wp.user_id);
      const { data: dRow } = await db
        .from('user_tournament_daily')
        .select('*')
        .eq('user_id', uid)
        .eq('date_key', startedDateKey)
        .maybeSingle();
      if (dRow && nextClearedStage > Number(dRow.best_stage || 0)) {
        await db
          .from('user_tournament_daily')
          .update({ best_stage: nextClearedStage, updated_at: runAdvTs })
          .eq('user_id', uid)
          .eq('date_key', startedDateKey);
      }
    }

    const { data: callerTodayRow } = await db
      .from('user_tournament_daily')
      .select('*')
      .eq('user_id', cleanId)
      .eq('date_key', todayKey)
      .maybeSingle();

    const stageLogNote = webLogUrl ? ` • [Xem Nhật Ký Ải ${targetStage}](${webLogUrl})` : '';
    const autoNote = autoPickedNotes.length > 0 ? ` • Tự động chọn quá hạn 90s: ${autoPickedNotes.join(', ')}` : '';
    const bannerSummary = `Vượt **Ải ${targetStage}/${TOURNAMENT_MAX_STAGE}** sau **${turnCount} hiệp** (toàn đội hồi **100% MaxHP** khi sang Ải ${upcomingStage})${stageLogNote}${autoNote}!`;

    const hubPayload = buildActiveHubPayload({
      run: updatedRun,
      participants: workingParts,
      callerId: cleanId,
      runsUsedToday: Number(callerTodayRow?.runs_used || 0),
      bestStageToday: Math.max(Number(callerTodayRow?.best_stage || 0), todayKey === run.started_date ? nextClearedStage : 0),
      resetsUsedToday: Math.max(0, Math.floor(Number(callerTodayRow?.resets_used || 0))),
      dailyLimit: resolveTournamentDailyMaxRuns(callerTodayRow),
      now,
      extraBannerLine: bannerSummary,
    });

    const stageImageUrl = battleImageUrl || publicAssetUrl(TOURNAMENT_BANNER_FILE);

    return formatEnvelope({
      ...hubPayload,
      advanced: true,
      run_finished: false,
      stage_fought: targetStage,
      stage_won: true,
      cleared_stage: nextClearedStage,
      is_boss_stage: isBoss,
      turn_count: turnCount,
      battle_id: battleId,
      battle_image_url: battleImageUrl,
      battle_log_url: webLogUrl,
      web_log_url: webLogUrl,
      auto_picked_notes: autoPickedNotes,
      image_url: stageImageUrl,
    }, hubPayload.title);
  });
}

export async function cashoutTournamentRun(userId, opts = {}) {
  const ctx = validateTournamentContext(userId, opts);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, rng } = ctx;

  return withRunParticipantLocks(db, cleanId, { includeParty: false }, async ({ activeCtx }) => {
    if (!activeCtx?.run) {
      const latestFinished = await findLatestFinishedRunContextForUser(db, cleanId);
      if (latestFinished?.run) {
        const callerPart = latestFinished.participants.find((p) => String(p.user_id) === cleanId);
        if (callerPart?.rewards_claimed) {
          const desc = `Giải đấu \`${latestFinished.run.run_id}\` đã được chốt quà và thanh toán hoàn tất trước đó rồi (chống nhận trùng 2 lần)!`;
          return formatEnvelope({
            success: false,
            status: 400,
            error: 'REWARDS_ALREADY_CLAIMED',
            already_claimed: true,
            run_id: latestFinished.run.run_id,
            summary: parseJsonSafe(latestFinished.run.last_summary_json, null),
            title: `${uiEm('ui_warn')} PHẦN THƯỞNG ĐÃ ĐƯỢC NHẬN`,
            description: desc,
            message: desc,
          });
        }
      }

      const desc = 'Bạn hiện không có giải đấu `/tournament` nào đang diễn ra để chốt quà.';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'NO_ACTIVE_TOURNAMENT_RUN',
        title: `${uiEm('ui_warn')} CHƯA CÓ GIẢI ĐẤU ĐANG MỞ`,
        description: desc,
        message: desc,
      });
    }

    const { run } = activeCtx;
    if (String(run.leader_user_id) !== cleanId) {
      const desc = `Chỉ **Đội Trưởng** <@${run.leader_user_id}> mới có quyền bấm **[Dừng Giải Chốt Quà]** cho cả đội!`;
      return formatEnvelope({
        success: false,
        status: 403,
        error: 'NOT_TOURNAMENT_LEADER',
        leader_user_id: run.leader_user_id,
        title: `${uiEm('ui_warn')} CHỈ ĐỘI TRƯỞNG MỚI ĐƯỢC DỪNG GIẢI`,
        description: desc,
        message: desc,
      });
    }

    const clearedStage = Math.max(0, Number(run.current_stage || 0));
    return settleTournamentRunAndBuildSummary({
      db,
      run,
      clearedStage,
      endReason: 'cashout',
      now,
      rng,
      opts,
      battleAttachment: null,
    });
  });
}

export async function getTournamentDeckCardImage({ runId, userId, stage, rev } = {}, opts = {}) {
  const cleanRunId = String(runId || '').trim();
  const cleanUserId = sanitizeUserId(userId);
  const stageNum = Math.max(0, Math.floor(Number(stage)));
  const cleanRev = String(rev || '').replace(/\.(webp|png)$/i, '').trim();

  if (!cleanRunId || !cleanUserId || !/^[0-9]{15,22}$/.test(cleanUserId) || !Number.isFinite(stageNum)) {
    return { ok: false, status: 404, error: 'DECK_CARD_NOT_FOUND', message: 'Không tìm thấy bộ thẻ Đấu Trường.' };
  }

  const cacheBucket = `deck:${cleanRunId}`;
  const cacheSubKey = `${cleanUserId}:${stageNum}:${cleanRev}`;
  if (cleanRev) {
    const cachedBuf = getCachedTurnBuffer(cacheBucket, cacheSubKey);
    if (cachedBuf) {
      return { ok: true, status: 200, buffer: cachedBuf, contentType: 'image/webp' };
    }
  }

  const db = resolveDb(opts);
  if (!db || typeof db.from !== 'function') {
    return { ok: false, status: 503, error: 'SUPABASE_NOT_CONFIGURED', message: 'Hệ thống cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const [{ data: runRow, error: runErr }, { data: partRow, error: partErr }] = await Promise.all([
    db.from('tournament_runs').select('*').eq('run_id', cleanRunId).maybeSingle(),
    db.from('tournament_participants').select('*').eq('run_id', cleanRunId).eq('user_id', cleanUserId).maybeSingle(),
  ]);

  if (runErr || partErr || !runRow || !partRow) {
    return { ok: false, status: 404, error: 'DECK_CARD_NOT_FOUND', message: 'Không tìm thấy bộ thẻ Đấu Trường.' };
  }

  const pJson = parseJsonSafe(partRow.participant_json, {});
  const deck = pJson.pending_deck;
  const choices = Array.isArray(deck?.choices) ? deck.choices : [];
  if (!deck || choices.length === 0) {
    return { ok: false, status: 404, error: 'DECK_CARD_NOT_FOUND', message: 'Chưa có bộ thẻ chờ chọn.' };
  }

  const runStage = Number(runRow.current_stage || 0);
  const deckStage = Number(deck.stage ?? runStage);
  if (stageNum !== runStage && stageNum !== deckStage) {
    return { ok: false, status: 404, error: 'DECK_CARD_NOT_FOUND', message: 'Bộ thẻ ở ải này đã hết hiệu lực.' };
  }

  const actualRev = buildTournamentDeckRevisionHash(choices, {
    picked: Boolean(deck.picked),
    picked_index: deck.picked_index ?? null,
  });
  if (cleanRev && cleanRev !== actualRev) {
    return {
      ok: false,
      status: 404,
      error: 'DECK_CARD_REVISION_MISMATCH',
      message: 'Bộ thẻ ở phiên bản này đã thay đổi hoặc hết hiệu lực.',
    };
  }
  const nextStage = Math.min(TOURNAMENT_MAX_STAGE, runStage + 1);
  const buf = await renderTournamentDeckCard({
    run_id: cleanRunId,
    user_id: cleanUserId,
    username: pJson.username,
    current_stage: runStage,
    next_stage: nextStage,
    deck_kind: deck.deck_kind || (runStage === 0 ? 'starter_pet' : 'co_duyen'),
    picked: Boolean(deck.picked),
    picked_index: deck.picked_index ?? null,
    pet: pJson.pet || null,
    choices,
  }, { ...opts, format: 'webp' });

  if (!buf) {
    return { ok: false, status: 500, error: 'DECK_CARD_RENDER_FAILED', message: 'Không thể kết xuất ảnh bộ thẻ.' };
  }

  setCachedTurnBuffer(cacheBucket, `${cleanUserId}:${stageNum}:${actualRev}`, buf, TOURNAMENT_DECK_CARD_TTL_MS);
  return { ok: true, status: 200, buffer: buf, contentType: 'image/webp' };
}

/**
 * Dùng 1 Thẻ Chiêu Chiến Vạn Giới (tournament_reset_card) để cộng +1 lượt Vạn Giới Đấu Trường cá nhân.
 * Anti-exploit:
 * - Yêu cầu đạt Lv.25+.
 * - Chặn khi đang có giải Đấu Trường ở trạng thái active/drafting.
 * - Giới hạn tối đa 1 thẻ/ngày (00:00 UTC+7) VÀ tối đa 2 thẻ/tuần (ISO/VN week).
 * - Chặn khi chưa đi lượt nào hôm nay (runs_used === 0).
 * - Bảo toàn 100% user_tournament_daily.best_stage.
 * - Trừ thẻ nguyên tử và hoàn lại 100% nếu ghi DB thất bại.
 */
export async function useTournamentResetCard(userId, opts = {}) {
  const cardIcon = em('tournament_reset_card');
  const ctx = validateTournamentContext(userId, opts, `${cardIcon} THẺ CHIÊU CHIẾN VẠN GIỚI`);
  if (!ctx.ok) return ctx.errorResponse;
  const { cleanId, db, now, todayKey } = ctx;
  const weekKey = getVnWeekKey(now);

  return withGlobalUserLock(cleanId, async () => {
    const { data: userRow, error: userErr } = await db
      .from('users')
      .select('user_id, username, level')
      .eq('user_id', cleanId)
      .maybeSingle();

    if (userErr) {
      const msg = 'Không thể kiểm tra hồ sơ tu sĩ lúc này.';
      return formatEnvelope({
        success: false,
        status: 500,
        error: 'DB_READ_FAILED',
        title: `${uiEm('ui_warn')} LỖI HỆ THỐNG`,
        description: msg,
        message: msg,
      });
    }
    if (!userRow) {
      const msg = 'Không tìm thấy hồ sơ tu sĩ.';
      return formatEnvelope({
        success: false,
        status: 404,
        error: 'USER_NOT_FOUND',
        title: `${uiEm('ui_warn')} KHÔNG TÌM THẤY HỒ SƠ`,
        description: msg,
        message: msg,
      });
    }

    const userLevel = Math.max(1, Math.floor(Number(userRow.level || 1)));
    if (userLevel < TOURNAMENT_RESET_MIN_LEVEL) {
      const msg = `${cardIcon} Cần đạt **Lv.${TOURNAMENT_RESET_MIN_LEVEL}+** mới có thể kích hoạt **Thẻ Chiêu Chiến Vạn Giới** *(hiện tại: **Lv.${userLevel}**, chưa tiêu hao thẻ)*!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'TOURNAMENT_LEVEL_TOO_LOW',
        level: userLevel,
        required_level: TOURNAMENT_RESET_MIN_LEVEL,
        title: `${cardIcon} CHƯA ĐỦ CẤP ĐỘ`,
        description: msg,
        message: msg,
      });
    }

    const activeCtx = await findActiveRunContextForUser(db, cleanId);
    if (activeCtx?.run) {
      const msg = `${cardIcon} Bạn đang có 1 giải **Vạn Giới Đấu Trường** (\`${activeCtx.run.run_id}\`) đang mở tại **Ải ${activeCtx.run.current_stage || 0}**! Hãy hoàn tất hoặc chốt quà trước khi dùng thẻ *(chưa tiêu hao thẻ)*.`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'TOURNAMENT_RUN_ACTIVE',
        active_run_id: activeCtx.run.run_id,
        title: `${cardIcon} ĐANG TRONG ĐẤU TRƯỜNG`,
        description: msg,
        message: msg,
      });
    }

    const [dailyRes, weekRes] = await Promise.all([
      db
        .from('user_tournament_daily')
        .select('*')
        .eq('user_id', cleanId)
        .eq('date_key', todayKey)
        .maybeSingle(),
      db
        .from('user_tournament_daily')
        .select('date_key, resets_used, weekly_resets_used, weekly_reset_key')
        .eq('user_id', cleanId)
        .eq('weekly_reset_key', weekKey),
    ]);

    if (dailyRes?.error || weekRes?.error) {
      const msg = 'Không thể kiểm tra lịch sử lượt Đấu Trường lúc này.';
      return formatEnvelope({
        success: false,
        status: 500,
        error: 'DB_READ_FAILED',
        title: `${uiEm('ui_warn')} LỖI HỆ THỐNG`,
        description: msg,
        message: msg,
      });
    }

    const dailyRow = dailyRes?.data || null;
    const runsUsedToday = Math.max(0, Math.floor(Number(dailyRow?.runs_used || 0)));
    const resetsUsedToday = Math.max(0, Math.floor(Number(dailyRow?.resets_used || 0)));
    const prevBestStage = Math.max(0, Math.floor(Number(dailyRow?.best_stage || 0)));

    let weekSum = 0;
    let weekMaxStored = 0;
    for (const r of (Array.isArray(weekRes?.data) ? weekRes.data : [])) {
      weekSum += Math.max(0, Math.floor(Number(r.resets_used || 0)));
      weekMaxStored = Math.max(weekMaxStored, Math.max(0, Math.floor(Number(r.weekly_resets_used || 0))));
    }
    const weeklyResetsUsed = Math.max(weekSum, weekMaxStored);

    if (resetsUsedToday >= TOURNAMENT_RESET_MAX_DAILY) {
      const msg = `${cardIcon} Hôm nay bạn đã dùng tối đa **${resetsUsedToday}/${TOURNAMENT_RESET_MAX_DAILY} Thẻ Chiêu Chiến Vạn Giới** rồi *(đặt lại lúc \`00:00 UTC+7\`, chưa tiêu hao thẻ)*!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'DAILY_RESET_LIMIT_REACHED',
        resets_used: resetsUsedToday,
        weekly_resets_used: weeklyResetsUsed,
        weekly_reset_key: weekKey,
        title: `${cardIcon} ĐẠT GIỚI HẠN NGÀY`,
        description: msg,
        message: msg,
      });
    }

    if (weeklyResetsUsed >= TOURNAMENT_RESET_MAX_WEEKLY) {
      const msg = `${cardIcon} Tuần này (\`${weekKey}\`) bạn đã dùng tối đa **${weeklyResetsUsed}/${TOURNAMENT_RESET_MAX_WEEKLY} Thẻ Chiêu Chiến Vạn Giới** rồi *(chưa tiêu hao thẻ)*!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'WEEKLY_RESET_LIMIT_REACHED',
        resets_used: resetsUsedToday,
        weekly_resets_used: weeklyResetsUsed,
        weekly_reset_key: weekKey,
        title: `${cardIcon} ĐẠT GIỚI HẠN TUẦN (2/TUẦN)`,
        description: msg,
        message: msg,
      });
    }

    if (runsUsedToday <= 0) {
      const curMax = resolveTournamentDailyMaxRuns(dailyRow);
      const msg = `${cardIcon} Hôm nay bạn chưa đi lượt **Vạn Giới Đấu Trường** nào (\`0/${curMax}\`), không cần dùng Thẻ Chiêu Chiến Vạn Giới *(chưa tiêu hao thẻ)*!`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'NO_RUNS_USED_TODAY',
        runs_used_today: 0,
        daily_limit: curMax,
        title: `${cardIcon} CHƯA ĐI ĐẤU TRƯỜNG HÔM NAY`,
        description: msg,
        message: msg,
      });
    }

    const cardDed = await adjustInventoryQtyAtomic(cleanId, 'tournament_reset_card', 'consumable', -1, null, { client: db });
    if (!cardDed.ok) {
      const isMissing = cardDed.error === 'INSUFFICIENT_QTY';
      const msg = isMissing
        ? `${cardIcon} Bạn chưa có **Thẻ Chiêu Chiến Vạn Giới** trong túi! Hãy săn rớt chéo từ \`/explorer\`, \`/cauca\`, \`/dungeon\`, Tháp Đơn F500+, Tam Thú Thần Tháp, Hợp Đồng Tuần hoặc Sinh Hoạt.`
        : 'Không thể kiểm tra Thẻ Chiêu Chiến Vạn Giới lúc này.';
      return formatEnvelope({
        success: false,
        status: isMissing ? 400 : 500,
        error: isMissing ? 'NO_RESET_CARD' : (cardDed.error || 'INVENTORY_ERROR'),
        title: `${cardIcon} CHƯA CÓ THẺ CHIÊU CHIẾN VẠN GIỚI`,
        description: msg,
        message: msg,
      });
    }

    const nextResetsUsed = resetsUsedToday + 1;
    const nextWeeklyResetsUsed = weeklyResetsUsed + 1;
    const nowIso = now.toISOString();
    const rawResetsUsed = dailyRow ? (dailyRow.resets_used ?? null) : null;
    let dbWriteErr = null;
    let casConflict = false;
    try {
      let updQuery = db
        .from('user_tournament_daily')
        .update({
          resets_used: nextResetsUsed,
          weekly_resets_used: nextWeeklyResetsUsed,
          weekly_reset_key: weekKey,
          best_stage: prevBestStage,
          updated_at: nowIso,
        })
        .eq('user_id', cleanId)
        .eq('date_key', todayKey);
      if (rawResetsUsed === null || rawResetsUsed === undefined) {
        if (typeof updQuery.is === 'function') updQuery = updQuery.is('resets_used', null);
      } else {
        updQuery = updQuery.eq('resets_used', Number(rawResetsUsed));
      }
      const updRes = await updQuery.select('user_id');
      dbWriteErr = updRes?.error || null;
      if (!dbWriteErr && (!Array.isArray(updRes?.data) || updRes.data.length === 0)) {
        casConflict = true;
      }
    } catch (ex) {
      dbWriteErr = ex;
    }

    if (casConflict) {
      await adjustInventoryQtyAtomic(cleanId, 'tournament_reset_card', 'consumable', 1, null, { client: db }).catch(() => {});
      const conflictMsg = `${cardIcon} Hôm nay bạn đã dùng tối đa **${TOURNAMENT_RESET_MAX_DAILY}/${TOURNAMENT_RESET_MAX_DAILY} Thẻ Chiêu Chiến Vạn Giới** trên tiến trình khác *(đã tự động hoàn lại **1× Thẻ Chiêu Chiến Vạn Giới**)*.`;
      return formatEnvelope({
        success: false,
        status: 400,
        error: 'DAILY_RESET_LIMIT_REACHED',
        rolled_back: true,
        title: `${cardIcon} ĐẠT GIỚI HẠN NGÀY`,
        description: conflictMsg,
        message: conflictMsg,
      });
    }

    if (dbWriteErr) {
      await adjustInventoryQtyAtomic(cleanId, 'tournament_reset_card', 'consumable', 1, null, { client: db }).catch(() => {});
      const errMsg = `${cardIcon} Không thể cộng lượt Đấu Trường lúc này *(đã tự động hoàn lại **1× Thẻ Chiêu Chiến Vạn Giới**)*.`;
      return formatEnvelope({
        success: false,
        status: 500,
        error: 'TOURNAMENT_RESET_FAILED',
        rolled_back: true,
        detail: dbWriteErr?.message || 'RESET_FAILED',
        title: `${uiEm('ui_warn')} LỖI RESET ĐẤU TRƯỜNG`,
        description: errMsg,
        message: errMsg,
      });
    }

    invalidateInventoryCache(cleanId);
    const newDailyLimit = TOURNAMENT_DAILY_RUNS + nextResetsUsed;
    const newRemaining = Math.max(0, newDailyLimit - runsUsedToday);
    const desc = [
      `• ${cardIcon} Đã tiêu hao **1× Thẻ Chiêu Chiến Vạn Giới**!`,
      `• ${em('tourn_crest', em('su_arena'))} Cộng ngay **+1 lượt** Vạn Giới Đấu Trường cá nhân hôm nay *(Còn lại: **${newRemaining}/${newDailyLimit}** lượt • Ngày \`${nextResetsUsed}/${TOURNAMENT_RESET_MAX_DAILY}\` • Tuần \`${nextWeeklyResetsUsed}/${TOURNAMENT_RESET_MAX_WEEKLY}\`)*.`,
      `• **Thẻ còn lại trong túi:** \`×${cardDed.newQty}\``,
    ].join('\n');

    return formatEnvelope({
      success: true,
      status: 200,
      item_id: 'tournament_reset_card',
      runs_used_today: runsUsedToday,
      daily_limit: newDailyLimit,
      runs_remaining_today: newRemaining,
      best_stage_today: prevBestStage,
      resets_used: nextResetsUsed,
      weekly_resets_used: nextWeeklyResetsUsed,
      weekly_reset_key: weekKey,
      remaining_cards: cardDed.newQty,
      title: `${cardIcon} KÍCH HOẠT THẺ CHIÊU CHIẾN THÀNH CÔNG!`,
      description: desc,
      message: desc,
      image_url: publicAssetUrl('assets/items/tournament_reset_card.webp'),
      color: '#10b981',
    });
  });
}
