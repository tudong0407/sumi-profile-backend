/**
 * src/services/realm/realmLabyrinthService.js
 * Tempest Slime Labyrinth (Stage 2+ Day 5 unlock):
 * - Mandatory Vong Tay Hoi Sinh (`reviveBraceletActive = true`, `permanentLossCount = 0`).
 * - PvE Dungeon raid with 7-day big chest cooldown awarding pure Tri Linh (`tri_linh`).
 * - Gate Town passive attraction allowing idle non-exploring Pets to guard floors and
 *   idempotently accrue passive Tri Linh revenue from NPC & player adventurers.
 */

import crypto from 'node:crypto';
import pg from 'pg';
import { supabase as defaultSupabase } from '../../config/supabase.js';
import {
  LABYRINTH_BOSS_PRESETS,
  LABYRINTH_PRESET_BY_ID,
} from '../../data/v28RealmCatalog.js';
import { getSeasonStageState } from './realmCitadelService.js';
import { unwrapPlayerMeta } from './realmBridgeAndShopService.js';
import {
  makeRealmError,
  toEpochMs,
} from './realmLogisticsEngine.js';

export const LABYRINTH_UNLOCK_STAGE = 2;
export const LABYRINTH_CHEST_COOLDOWN_MS = 7 * 86_400_000;
export const MAX_ENTRANCE_FEE_TL = 5_000;
export const MAX_OFFLINE_SETTLE_HOURS = 168;

function isPgPoolLike(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj instanceof pg.Pool) return true;
  if (obj instanceof pg.Client) return false;
  if (typeof obj.release === 'function') return false;
  return typeof obj.connect === 'function' && (
    typeof obj.totalCount === 'number'
    || typeof obj.idleCount === 'number'
    || typeof obj.waitingCount === 'number'
    || typeof obj.release !== 'function'
  );
}

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function' && !isPgPoolLike(tx));
}

function assertNotPoolPassedAsTx(tx) {
  if (isPgPoolLike(tx)) {
    throw makeRealmError('REALM_POOL_PASSED_AS_TX', 'pg.Pool cannot be passed as tx; pass a transaction client');
  }
}

function findMockPlayer(tx, userId) {
  const uid = String(userId);
  if (tx?.player && String(tx.player.user_id) === uid) return tx.player;
  if (Array.isArray(tx?.players)) {
    return tx.players.find((p) => p && (String(p.user_id) === uid || String(p.player_id) === uid)) || null;
  }
  return null;
}

function findMockCitadel(tx, userId) {
  const uid = String(userId);
  if (tx?.citadel && String(tx.citadel.user_id) === uid) return tx.citadel;
  if (Array.isArray(tx?.citadels)) {
    return tx.citadels.find((c) => c && String(c.user_id) === uid) || null;
  }
  return null;
}

function findMockLabyrinth(tx, userId) {
  const uid = String(userId);
  if (tx?.labyrinth) return tx.labyrinth;
  if (Array.isArray(tx?.labyrinths)) {
    return tx.labyrinths.find((l) => l && (String(l.user_id) === uid || String(l.player_id) === `${l.season_id || 'season_1'}:${uid}`)) || null;
  }
  return null;
}

async function assertLabyrinthUnlocked(tx, opts = {}, nowMs = Date.now()) {
  if (opts.labyrinthUnlocked === true || tx?.labyrinthUnlocked === true) {
    return 2;
  }
  if (opts.labyrinthUnlocked === false || tx?.labyrinthUnlocked === false) {
    throw makeRealmError('STAGE_LOCKED_FOR_LABYRINTH', 'Tempest Labyrinth unlocks in Stage 2 (Day 5+)');
  }

  let stage = null;
  if (opts.seasonStage !== undefined && opts.seasonStage !== null) {
    stage = Math.floor(Number(opts.seasonStage));
  } else if (opts.currentStage !== undefined && opts.currentStage !== null) {
    stage = Math.floor(Number(opts.currentStage));
  } else if (opts.seasonStartedAt !== undefined && opts.seasonStartedAt !== null) {
    stage = getSeasonStageState(opts.seasonStartedAt, nowMs).stage;
  } else if (tx?.seasonStage !== undefined && tx?.seasonStage !== null) {
    stage = Math.floor(Number(tx.seasonStage));
  } else if (opts.season || tx?.season) {
    const s = opts.season || tx.season;
    const exp = s.current_stage != null ? Math.floor(Number(s.current_stage)) : 1;
    const elp = s.starts_at != null ? getSeasonStageState(s.starts_at, nowMs).stage : 1;
    stage = Math.max(exp, elp);
  } else if (isPgTx(tx)) {
    const sRes = opts.seasonId
      ? await tx.query(`SELECT current_stage, starts_at FROM realm.seasons WHERE season_id = $1 LIMIT 1;`, [String(opts.seasonId)])
      : await tx.query(`SELECT current_stage, starts_at FROM realm.seasons WHERE status = 'active' ORDER BY starts_at DESC LIMIT 1;`);
    const sRow = sRes?.rows?.[0];
    if (sRow) {
      const exp = sRow.current_stage != null ? Math.floor(Number(sRow.current_stage)) : 1;
      const elp = sRow.starts_at != null ? getSeasonStageState(sRow.starts_at, nowMs).stage : 1;
      stage = Math.max(exp, elp);
    }
  }

  if (stage === null || stage < LABYRINTH_UNLOCK_STAGE) {
    throw makeRealmError(
      'STAGE_LOCKED_FOR_LABYRINTH',
      `Tempest Labyrinth requires Stage ${LABYRINTH_UNLOCK_STAGE} (current Stage ${stage ?? 1})`,
    );
  }
  return stage;
}

async function resolvePlayerPg(tx, uid, opts = {}, { forUpdate = true } = {}) {
  const lockSql = forUpdate ? ' FOR UPDATE' : '';
  const res = opts.seasonId
    ? await tx.query(
        `SELECT * FROM realm.players WHERE season_id = $1 AND user_id = $2 LIMIT 1${lockSql};`,
        [String(opts.seasonId), uid],
      )
    : await tx.query(
        `SELECT * FROM realm.players WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1${lockSql};`,
        [uid],
      );
  const row = res?.rows?.[0] || null;
  if (!row) {
    throw makeRealmError('PLAYER_NOT_FOUND', `player for user '${uid}' not found`);
  }
  return row;
}

async function assertPetIdleForGateTown(tx, uid, petId, seasonId, opts = {}) {
  const petKey = String(petId);

  if (tx?.freePet === false || opts.freePet === false || tx?.petBusy === true || opts.petBusy === true) {
    throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is currently busy`);
  }
  if (tx?.isExploring === true || opts.isExploring === true) {
    throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is currently on /explorer expedition`);
  }

  const busyPools = [tx?.busyPetIds, opts.busyPetIds, tx?.exploringPetIds, opts.exploringPetIds];
  for (const pool of busyPools) {
    if (!pool) continue;
    const hasMatch = pool instanceof Set
      ? (pool.has(petKey) || pool.has(Number(petId)))
      : (Array.isArray(pool) && pool.some((id) => String(id) === petKey));
    if (hasMatch) {
      throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is locked in another expedition`);
    }
  }

  if (typeof opts.getBusyExplorationAssets === 'function') {
    const busyAssets = await opts.getBusyExplorationAssets(uid);
    if (busyAssets?.busyPetId && String(busyAssets.busyPetId) === petKey) {
      throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is exploring in /explorer`);
    }
  }

  const mockDeployments = [
    ...(Array.isArray(tx?.petDeployments) ? tx.petDeployments : []),
    ...(Array.isArray(tx?.pet_deployments) ? tx.pet_deployments : []),
  ];
  for (const dep of mockDeployments) {
    if (!dep || String(dep.pet_id) !== petKey) continue;
    if (dep.status === 'dead') {
      throw makeRealmError('PET_DEAD_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is dead`);
    }
    if (!dep.status || dep.status === 'active' || dep.status === 'retreating') {
      throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is deployed on the world map`);
    }
  }

  if (isPgTx(tx)) {
    const depRes = await tx.query(
      `SELECT status FROM realm.pet_deployments WHERE season_id = $1 AND pet_id = $2 LIMIT 1;`,
      [seasonId, Number(petId)],
    );
    const depStatus = depRes?.rows?.[0]?.status;
    if (depStatus === 'dead') {
      throw makeRealmError('PET_DEAD_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is dead`);
    }
    if (depStatus === 'active' || depStatus === 'retreating') {
      throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is deployed on the world map`);
    }
  }

  const skipPublicExplorer = opts.checkPublicExplorer === false || opts.skipExplorerCheck === true;

  if (opts.publicDbAdapter && typeof opts.publicDbAdapter.fetchPetContext === 'function') {
    const petCtx = await opts.publicDbAdapter.fetchPetContext({ pet_id: Number(petId) }, uid);
    if (!petCtx?.livePetRow) {
      throw makeRealmError('PET_NOT_OWNED_FOR_LABYRINTH', `Linh Thú #${petKey} không thuộc sở hữu của bạn.`);
    }
    const rowStatus = petCtx.livePetRow.status;
    if (rowStatus && rowStatus !== 'ready' && rowStatus !== 'idle') {
      throw makeRealmError(
        'PET_BUSY_CANNOT_GUARD_LABYRINTH',
        `Linh Thú #${petKey} hiện đang bận (${rowStatus}), chưa thể trấn giữ Mê Cung.`,
      );
    }
    return;
  }

  if (skipPublicExplorer) {
    return;
  }

  const publicSupabase = opts.supabase !== undefined
    ? opts.supabase
    : (isPgTx(tx) && !skipPublicExplorer && opts.freePet === undefined ? defaultSupabase : null);

  if (publicSupabase) {
    const { data: expRow, error: expErr } = await publicSupabase
      .from('explorer_expeditions')
      .select('pet_id')
      .eq('user_id', uid)
      .eq('status', 'active')
      .eq('pet_id', Number(petId))
      .maybeSingle();
    if (expErr) {
      throw makeRealmError('EXPLORER_CHECK_FAILED', `cannot verify /explorer status for pet '${petKey}': ${expErr.message || expErr}`);
    }
    if (expRow) {
      throw makeRealmError('PET_BUSY_CANNOT_GUARD_LABYRINTH', `pet '${petKey}' is active in /explorer`);
    }
    let { data: petRow, error: petErr } = await publicSupabase
      .from('user_pets')
      .select('pet_id, user_id, status')
      .eq('user_id', uid)
      .eq('pet_id', Number(petId))
      .maybeSingle();
    if (petErr && /column .* does not exist|pet_id|status/i.test(String(petErr.message || petErr))) {
      const fallback = await publicSupabase
        .from('user_pets')
        .select('id, user_id')
        .eq('user_id', uid)
        .eq('id', Number(petId))
        .maybeSingle();
      petRow = fallback.data;
      petErr = fallback.error;
    }
    if (petErr) {
      throw makeRealmError('PET_OWNERSHIP_CHECK_FAILED', `cannot verify ownership for pet '${petKey}': ${petErr.message || petErr}`);
    }
    if (!petRow) {
      throw makeRealmError('PET_NOT_OWNED_FOR_LABYRINTH', `pet '${petKey}' is not owned by user '${uid}'`);
    }
    if (petRow.status && petRow.status !== 'ready' && petRow.status !== 'idle') {
      throw makeRealmError(
        'PET_BUSY_CANNOT_GUARD_LABYRINTH',
        `pet '${petKey}' has status '${petRow.status}' and cannot guard labyrinth`,
      );
    }
  }
}

/**
 * Raids the Tempest Slime Labyrinth (Stage 2+ unlock).
 * Vong Tay Hoi Sinh guarantees `permanentLossCount === 0` even upon defeat.
 * Enforces the 7-day big chest cooldown and credits pure Tri Linh (`tri_linh`).
 */
export async function raidTempestLabyrinth(tx, userId, partyLoadout = {}, nowMs = Date.now(), opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }

  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  await assertLabyrinthUnlocked(tx, opts, now);

  const presetId = String(opts.presetId || partyLoadout?.presetId || LABYRINTH_BOSS_PRESETS[0].id).trim();
  const preset = Object.hasOwn(LABYRINTH_PRESET_BY_ID, presetId) ? LABYRINTH_PRESET_BY_ID[presetId] : null;
  if (!preset) {
    throw makeRealmError('UNKNOWN_LABYRINTH_PRESET', `presetId '${presetId}' does not exist`);
  }

  const petIds = Array.isArray(partyLoadout?.petIds) ? [...partyLoadout.petIds] : [];
  let victory;
  if (typeof partyLoadout?.simulatedLoss === 'boolean') {
    victory = !partyLoadout.simulatedLoss;
  } else if (partyLoadout?.partyPower != null || partyLoadout?.power != null) {
    const power = Number(partyLoadout.partyPower ?? partyLoadout.power);
    victory = Number.isFinite(power) && power >= preset.recommendedPower;
  } else {
    victory = true;
  }

  let player = null;
  let seasonId = String(opts.seasonId || 'season_1');
  if (isPgTx(tx)) {
    player = await resolvePlayerPg(tx, cleanUid, opts, { forUpdate: true });
    seasonId = String(player.season_id || seasonId);
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (player?.season_id) seasonId = String(player.season_id);
  }

  const cleanPlayerMeta = unwrapPlayerMeta(player?.meta);
  const lastChestMs = toEpochMs(
    opts.lastBigChestAt ?? tx?.lastBigChestAt ?? cleanPlayerMeta.last_labyrinth_chest_at ?? cleanPlayerMeta.labyrinth_last_chest_at,
    null,
  );
  const chestOnCooldown = Boolean(
    victory && lastChestMs !== null && (now - lastChestMs) < LABYRINTH_CHEST_COOLDOWN_MS,
  );
  const chestEligible = victory && !chestOnCooldown;

  const bigChestTl = Math.floor(preset.recommendedPower * 0.45) + preset.floorDepth * 250;
  const pureTlReward = chestEligible ? bigChestTl : 0;
  const nextChestAvailableAt = chestEligible
    ? new Date(now + LABYRINTH_CHEST_COOLDOWN_MS).toISOString()
    : (lastChestMs !== null ? new Date(lastChestMs + LABYRINTH_CHEST_COOLDOWN_MS).toISOString() : null);

  if (pureTlReward > 0) {
    if (isPgTx(tx)) {
      const nextMeta = {
        ...unwrapPlayerMeta(player.meta),
        ...(chestEligible ? { last_labyrinth_chest_at: nowIso } : {}),
      };
      await tx.query(
        `UPDATE realm.players
         SET tri_linh = tri_linh + $1,
             meta = $2::jsonb,
             updated_at = $3::timestamptz
         WHERE player_id = $4;`,
        [pureTlReward, JSON.stringify(nextMeta), nowIso, player.player_id],
      );
      await tx.query(
        `INSERT INTO realm.economy_ledger (
           ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
         )
         VALUES ($1, $2, $3, 'labyrinth_raid', $4, 0, FALSE, $5::jsonb, $6::timestamptz);`,
        [
          `lab_raid_${seasonId}_${player.player_id}_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          pureTlReward,
          JSON.stringify({ presetId: preset.id, chestOpened: chestEligible }),
          nowIso,
        ],
      );
    } else {
      if (player) {
        player.tri_linh = Number(player.tri_linh || 0) + pureTlReward;
        player.meta = {
          ...unwrapPlayerMeta(player.meta),
          ...(chestEligible ? { last_labyrinth_chest_at: nowIso } : {}),
        };
        player.updated_at = nowIso;
      }
      if (tx && typeof tx === 'object' && chestEligible) {
        tx.lastBigChestAt = nowIso;
      }
    }
  }

  return {
    ok: true,
    userId: cleanUid,
    presetId: preset.id,
    floorDepth: preset.floorDepth,
    victory,
    reviveBraceletActive: true,
    permanentLossCount: 0,
    revivedByBracelet: !victory,
    revivedPetIds: victory ? [] : petIds,
    chestOpened: chestEligible,
    chestOnCooldown,
    pureTlReward,
    tlBucket: 'tri_linh',
    nextChestAvailableAt,
  };
}

async function settleOpenLabyrinthInternal(tx, cleanUid, player, labyrinth, seasonId, now, opts = {}) {
  const nowIso = new Date(now).toISOString();
  const lastSettledMs = toEpochMs(
    opts.lastSettledAt ?? tx?.lastSettledAt ?? player?.meta?.last_labyrinth_settled_at ?? labyrinth.updated_at,
    now,
  );
  const pendingPlayerVisitors = Math.max(0, Math.floor(Number(opts.playerVisitors ?? tx?.pendingPlayerVisitors ?? 0)));

  if (now <= lastSettledMs && pendingPlayerVisitors === 0) {
    return {
      ok: true,
      settled: false,
      alreadySettled: true,
      userId: cleanUid,
      labyrinthId: labyrinth.labyrinth_id,
      presetId: labyrinth.preset_id,
      elapsedHours: 0,
      npcVisitors: 0,
      playerVisitors: 0,
      totalVisitorsAdded: 0,
      pureTlEarned: 0,
      tlBucket: 'tri_linh',
      totalVisitors: Number(labyrinth.total_visitors || 0),
      revenueTl: Number(labyrinth.revenue_tl || 0),
    };
  }

  const elapsedHours = Math.min(MAX_OFFLINE_SETTLE_HOURS, Math.max(0, (now - lastSettledMs) / 3_600_000));
  const preset = Object.hasOwn(LABYRINTH_PRESET_BY_ID, labyrinth.preset_id)
    ? LABYRINTH_PRESET_BY_ID[labyrinth.preset_id]
    : LABYRINTH_BOSS_PRESETS[0];
  const floorDepth = Math.max(1, Math.floor(Number(labyrinth.floor_depth ?? preset.floorDepth ?? 1)));
  const entryFeeTl = Math.max(0, Math.floor(Number(labyrinth.entry_fee_tl ?? preset.defaultEntryFeeTl ?? 0)));

  const npcVisitors = Math.floor(preset.npcVisitorsPerHour * elapsedHours * (1 + (floorDepth - 1) * 0.05));
  const totalVisitorsAdded = npcVisitors + pendingPlayerVisitors;
  const pureTlEarned = Math.floor(totalVisitorsAdded * entryFeeTl);

  let totalVisitors;
  let revenueTl;

  if (isPgTx(tx)) {
    const updLab = await tx.query(
      `UPDATE realm.labyrinths
       SET total_visitors = total_visitors + $1,
           revenue_tl = revenue_tl + $2,
           updated_at = $3::timestamptz
       WHERE labyrinth_id = $4
       RETURNING total_visitors, revenue_tl;`,
      [totalVisitorsAdded, pureTlEarned, nowIso, labyrinth.labyrinth_id],
    );
    totalVisitors = Number(updLab?.rows?.[0]?.total_visitors ?? (Number(labyrinth.total_visitors || 0) + totalVisitorsAdded));
    revenueTl = Number(updLab?.rows?.[0]?.revenue_tl ?? (Number(labyrinth.revenue_tl || 0) + pureTlEarned));

    const nextMeta = { ...unwrapPlayerMeta(player.meta), last_labyrinth_settled_at: nowIso };
    player.meta = nextMeta;
    await tx.query(
      `UPDATE realm.players
       SET tri_linh = tri_linh + $1,
           meta = $2::jsonb,
           updated_at = $3::timestamptz
       WHERE player_id = $4;`,
      [pureTlEarned, JSON.stringify(nextMeta), nowIso, player.player_id],
    );

    if (pureTlEarned > 0) {
      await tx.query(
        `INSERT INTO realm.economy_ledger (
           ledger_id, season_id, player_id, tx_type, tl_delta, lt_delta, is_pvp_spoils, meta, created_at
         )
         VALUES ($1, $2, $3, 'labyrinth_gate_revenue', $4, 0, FALSE, $5::jsonb, $6::timestamptz);`,
        [
          `lab_gate_${seasonId}_${player.player_id}_${crypto.randomUUID()}`,
          seasonId,
          player.player_id,
          pureTlEarned,
          JSON.stringify({ labyrinthId: labyrinth.labyrinth_id, npcVisitors, playerVisitors: pendingPlayerVisitors }),
          nowIso,
        ],
      );
    }
  } else {
    labyrinth.total_visitors = Number(labyrinth.total_visitors || 0) + totalVisitorsAdded;
    labyrinth.revenue_tl = Number(labyrinth.revenue_tl || 0) + pureTlEarned;
    labyrinth.updated_at = nowIso;
    totalVisitors = labyrinth.total_visitors;
    revenueTl = labyrinth.revenue_tl;

    if (player) {
      player.tri_linh = Number(player.tri_linh || 0) + pureTlEarned;
      player.meta = { ...(player.meta || {}), last_labyrinth_settled_at: nowIso };
      player.updated_at = nowIso;
    }
    if (tx && typeof tx === 'object') {
      tx.lastSettledAt = nowIso;
      if (tx.pendingPlayerVisitors !== undefined) tx.pendingPlayerVisitors = 0;
    }
  }

  return {
    ok: true,
    settled: true,
    alreadySettled: false,
    userId: cleanUid,
    labyrinthId: labyrinth.labyrinth_id,
    presetId: preset.id,
    elapsedHours,
    npcVisitors,
    playerVisitors: pendingPlayerVisitors,
    totalVisitorsAdded,
    pureTlEarned,
    tlBucket: 'tri_linh',
    totalVisitors,
    revenueTl,
    lastSettledAt: nowIso,
  };
}

/**
 * Configures a Gate Town Tempest Labyrinth boss using an idle Pet (not in `/explorer` or field)
 * with mandatory Vong Tay Hoi Sinh (`revive_bracelet_active = TRUE`).
 * If an open labyrinth already exists with accrued revenue, settles it at the OLD fee/preset first.
 */
export async function configureGateTownBoss(tx, userId, petId, entranceFeeTl, opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }

  const numericPetId = Number(petId);
  if (petId === null || petId === undefined || petId === '' || !Number.isSafeInteger(numericPetId) || numericPetId <= 0) {
    throw makeRealmError('INVALID_PET_ID', `petId '${petId}' must be a positive safe integer`);
  }

  const isValidFeeType = typeof entranceFeeTl === 'number' || (typeof entranceFeeTl === 'string' && entranceFeeTl.trim() !== '');
  const rawFee = isValidFeeType ? Number(entranceFeeTl) : NaN;
  if (!Number.isFinite(rawFee) || rawFee < 0) {
    throw makeRealmError('INVALID_ENTRANCE_FEE_TL', `entranceFeeTl '${entranceFeeTl}' must be >= 0`);
  }
  const clampedFee = Math.min(MAX_ENTRANCE_FEE_TL, Math.floor(rawFee));

  const now = toEpochMs(opts.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  await assertLabyrinthUnlocked(tx, opts, now);

  const presetId = String(opts.presetId || LABYRINTH_BOSS_PRESETS[0].id).trim();
  const preset = Object.hasOwn(LABYRINTH_PRESET_BY_ID, presetId) ? LABYRINTH_PRESET_BY_ID[presetId] : null;
  if (!preset) {
    throw makeRealmError('UNKNOWN_LABYRINTH_PRESET', `presetId '${presetId}' does not exist`);
  }

  let player = null;
  let seasonId = String(opts.seasonId || 'season_1');
  if (isPgTx(tx)) {
    player = await resolvePlayerPg(tx, cleanUid, opts, { forUpdate: true });
    seasonId = String(player.season_id || seasonId);
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (player?.season_id) seasonId = String(player.season_id);
  }

  await assertPetIdleForGateTown(tx, cleanUid, numericPetId, seasonId, opts);

  const floorDepth = Math.max(1, Math.min(10, Math.floor(Number(opts.floorDepth ?? preset.floorDepth))));
  let labyrinthRow;
  let priorSettlement = null;

  if (isPgTx(tx)) {
    const citRes = opts.citadelId
      ? await tx.query(
          `SELECT citadel_id FROM realm.citadels WHERE citadel_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
          [String(opts.citadelId), cleanUid],
        )
      : await tx.query(
          `SELECT citadel_id FROM realm.citadels WHERE season_id = $1 AND user_id = $2 LIMIT 1 FOR UPDATE;`,
          [seasonId, cleanUid],
        );
    const citId = citRes?.rows?.[0]?.citadel_id;
    if (!citId) {
      throw makeRealmError('CITADEL_NOT_FOUND', `no citadel found for user '${cleanUid}'`);
    }

    const existingLabRes = await tx.query(
      `SELECT * FROM realm.labyrinths WHERE citadel_id = $1 LIMIT 1 FOR UPDATE;`,
      [citId],
    );
    const existingLab = existingLabRes?.rows?.[0] || null;
    if (existingLab && existingLab.is_open === true) {
      priorSettlement = await settleOpenLabyrinthInternal(tx, cleanUid, player, existingLab, seasonId, now, {});
    }

    const priorSettledMs = toEpochMs(player?.meta?.last_labyrinth_settled_at ?? existingLab?.updated_at, now) ?? now;
    const effectiveSettledMs = Math.max(now, priorSettledMs);
    const effectiveSettledIso = new Date(effectiveSettledMs).toISOString();

    const nextMeta = { ...unwrapPlayerMeta(player.meta), last_labyrinth_settled_at: effectiveSettledIso };
    player.meta = nextMeta;
    await tx.query(
      `UPDATE realm.players
       SET meta = $1::jsonb,
           updated_at = $2::timestamptz
       WHERE player_id = $3;`,
      [JSON.stringify(nextMeta), nowIso, player.player_id],
    );

    const labyrinthId = String(opts.labyrinthId || existingLab?.labyrinth_id || `lab_${citId}`);
    const upsertRes = await tx.query(
      `INSERT INTO realm.labyrinths (
         labyrinth_id, season_id, player_id, citadel_id, preset_id, boss_pet_id,
         revive_bracelet_active, entry_fee_tl, floor_depth, total_visitors, revenue_tl, is_open, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, 0, 0, TRUE, $9::timestamptz)
       ON CONFLICT (citadel_id) DO UPDATE SET
         preset_id = EXCLUDED.preset_id,
         boss_pet_id = EXCLUDED.boss_pet_id,
         revive_bracelet_active = TRUE,
         entry_fee_tl = EXCLUDED.entry_fee_tl,
         floor_depth = EXCLUDED.floor_depth,
         is_open = TRUE,
         updated_at = EXCLUDED.updated_at
       RETURNING *;`,
      [labyrinthId, seasonId, player.player_id, citId, preset.id, numericPetId, clampedFee, floorDepth, nowIso],
    );
    labyrinthRow = upsertRes?.rows?.[0] || {
      labyrinth_id: labyrinthId,
      season_id: seasonId,
      player_id: player.player_id,
      citadel_id: citId,
      preset_id: preset.id,
      boss_pet_id: numericPetId,
      revive_bracelet_active: true,
      entry_fee_tl: clampedFee,
      floor_depth: floorDepth,
      total_visitors: priorSettlement?.totalVisitors ?? Number(existingLab?.total_visitors || 0),
      revenue_tl: priorSettlement?.revenueTl ?? Number(existingLab?.revenue_tl || 0),
      is_open: true,
      updated_at: nowIso,
    };
  } else {
    const cit = findMockCitadel(tx, cleanUid);
    const citId = String(opts.citadelId || cit?.citadel_id || `cit_${seasonId}_${cleanUid}`);
    const existing = findMockLabyrinth(tx, cleanUid);
    if (existing && existing.is_open === true) {
      priorSettlement = await settleOpenLabyrinthInternal(tx, cleanUid, player, existing, seasonId, now, {});
    }

    const priorSettledMs = toEpochMs(tx?.lastSettledAt ?? player?.meta?.last_labyrinth_settled_at ?? existing?.updated_at, now) ?? now;
    const effectiveSettledIso = new Date(Math.max(now, priorSettledMs)).toISOString();

    labyrinthRow = existing || {
      labyrinth_id: String(opts.labyrinthId || `lab_${citId}`),
      season_id: seasonId,
      player_id: player?.player_id || `${seasonId}:${cleanUid}`,
      citadel_id: citId,
      total_visitors: 0,
      revenue_tl: 0,
    };
    labyrinthRow.preset_id = preset.id;
    labyrinthRow.boss_pet_id = numericPetId;
    labyrinthRow.revive_bracelet_active = true;
    labyrinthRow.entry_fee_tl = clampedFee;
    labyrinthRow.floor_depth = floorDepth;
    labyrinthRow.is_open = true;
    labyrinthRow.updated_at = nowIso;

    if (tx && typeof tx === 'object') {
      if (Array.isArray(tx.labyrinths) && !existing) tx.labyrinths.push(labyrinthRow);
      else tx.labyrinth = labyrinthRow;
      tx.lastSettledAt = effectiveSettledIso;
      if (player) {
        player.meta = { ...(player.meta || {}), last_labyrinth_settled_at: effectiveSettledIso };
      }
    }
  }

  return {
    ok: true,
    labyrinthId: labyrinthRow.labyrinth_id,
    userId: cleanUid,
    presetId: preset.id,
    floorDepth,
    bossPetId: numericPetId,
    entranceFeeTl: clampedFee,
    reviveBraceletActive: true,
    isOpen: true,
    priorSettlement,
    labyrinth: labyrinthRow,
  };
}

/**
 * Settles passive Gate Town Tri Linh revenue from NPC & player adventurers idempotently.
 */
export async function settleGateTownRevenue(tx, userId, nowMs = Date.now(), opts = {}) {
  assertNotPoolPassedAsTx(tx);
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid) {
    throw makeRealmError('INVALID_USER_ID', 'userId is required');
  }

  const now = toEpochMs(nowMs, Date.now());
  await assertLabyrinthUnlocked(tx, opts, now);

  let player = null;
  let labyrinth = null;
  let seasonId = String(opts.seasonId || 'season_1');

  if (isPgTx(tx)) {
    player = await resolvePlayerPg(tx, cleanUid, opts, { forUpdate: true });
    seasonId = String(player.season_id || seasonId);
    const labRes = await tx.query(
      `SELECT * FROM realm.labyrinths WHERE player_id = $1 LIMIT 1 FOR UPDATE;`,
      [player.player_id],
    );
    labyrinth = labRes?.rows?.[0] || null;
  } else {
    player = findMockPlayer(tx, cleanUid);
    if (player?.season_id) seasonId = String(player.season_id);
    labyrinth = findMockLabyrinth(tx, cleanUid);
  }

  if (!labyrinth || labyrinth.is_open !== true) {
    throw makeRealmError('LABYRINTH_NOT_OPEN', `Gate Town labyrinth is not open for user '${cleanUid}'`);
  }

  return settleOpenLabyrinthInternal(tx, cleanUid, player, labyrinth, seasonId, now, opts);
}
