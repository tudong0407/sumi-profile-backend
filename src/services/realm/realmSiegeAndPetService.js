/**
 * src/services/realm/realmSiegeAndPetService.js
 * 120-144 hex Citadel Radar & DM Outbox alerting, Citadel Auto-Defense Policy & Vassalage,
 * Pet <= 25% HP 1-hex Auto-Retreat (2.05 -> 1.845 min/hex, Sea avoidance), and
 * Real Pet Permadeath across `public.*` and `realm.*` with idempotency + compensating rollback stack.
 *
 * Rules:
 * - Zero top-level emojiHelper or raw Unicode pictograph emojis.
 * - Real Pet Permadeath ALWAYS runs inside `withGlobalUserLock`, preserves ONLY `isSignatureRelicItem`
 *   + `Ví Bé LT` (0% tax, never `locked_pet_wallet_lt`), releases 1/1 Uniques + invalidates cache,
 *   and rolls back every `public.*` / wallet change if any downstream step fails.
 */

import crypto from 'node:crypto';
import { supabase as defaultSupabase } from '../../config/supabase.js';
import {
  DIVINE_REALM_BY_ID,
  DIVINE_SENSE_BY_ID,
  DOMAIN_BY_ID,
  EQUIPMENT_BY_ID,
  PET_BY_TYPE,
  isSignatureRelicItem,
} from '../../data/catalog.js';
import { CITADEL_LEVELS } from '../../data/v28RealmCatalog.js';
import { invalidateInventoryCache } from '../inventoryService.js';
import { invalidateUniqueOwnersMapCache } from '../wikiService.js';
import { adjustUserLinhThachAtomic } from '../../utils/atomicLedger.js';
import { withGlobalUserLock } from '../../utils/userMutex.js';
import {
  applyEliteTrainingLv10,
  makeRealmError,
  resolveWorldContext,
  toEpochMs,
} from './realmLogisticsEngine.js';
import { breakNewbieShieldOnPvp } from './realmCitadelService.js';
import {
  cubeToOddR,
  getTile,
  hexDistance,
  oddRToCube,
} from './realmWorldEngine.js';

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;
const MIN_RADAR_HEXES = 120;
const MAX_RADAR_HEXES = 144;
const DEFAULT_AUTO_RETREAT_PCT = 25;
const DEFAULT_BURST_LEAD_HEXES = 2.5;
const VASSAL_REBELLION_LOCK_DAYS = 5;

const GARRISON_RECALL_PRIORITY = Object.freeze({
  shield: 0,
  archer: 1,
  infantry: 2,
  mage: 3,
  beast_tamer: 4,
  cavalry: 5,
  scout: 6,
  siege: 7,
});

const CUBE_NEIGHBOR_DIRS = Object.freeze([
  Object.freeze([1, -1, 0]),
  Object.freeze([1, 0, -1]),
  Object.freeze([0, 1, -1]),
  Object.freeze([-1, 1, 0]),
  Object.freeze([-1, 0, 1]),
  Object.freeze([0, -1, 1]),
]);

function isPgTx(tx) {
  return Boolean(tx && typeof tx.query === 'function');
}

function clampRadarRadius(rawRadius) {
  const n = Number(rawRadius);
  if (!Number.isFinite(n)) return MIN_RADAR_HEXES;
  return Math.max(MIN_RADAR_HEXES, Math.min(MAX_RADAR_HEXES, Math.floor(n)));
}

function computeBearingDirection(fromQ, fromR, toQ, toR) {
  const dq = toQ - fromQ;
  const dr = toR - fromR;
  if (dq === 0 && dr === 0) return 'CENTER';
  const deg = (Math.atan2(dr, dq) * 180) / Math.PI;
  if (deg >= -22.5 && deg < 22.5) return 'E';
  if (deg >= 22.5 && deg < 67.5) return 'SE';
  if (deg >= 67.5 && deg < 112.5) return 'S';
  if (deg >= 112.5 && deg < 157.5) return 'SW';
  if (deg >= 157.5 || deg < -157.5) return 'W';
  if (deg >= -157.5 && deg < -112.5) return 'NW';
  if (deg >= -112.5 && deg < -67.5) return 'N';
  return 'NE';
}

function countMarchUnits(marchRow) {
  if (marchRow?.enemyCount != null) return Math.max(0, Math.floor(Number(marchRow.enemyCount) || 0));
  if (marchRow?.unit_count != null) return Math.max(0, Math.floor(Number(marchRow.unit_count) || 0));
  const stacks = marchRow?.units_json?.stacks;
  if (Array.isArray(stacks)) {
    return stacks.reduce((sum, s) => sum + Math.max(0, Math.floor(Number(s?.count || 0) || 0)), 0);
  }
  return 0;
}

/**
 * Scans an incoming hostile march against a target Citadel's 120-144 hex radar.
 * Deduplicates by `early_warned_at`, persists an alert in `realm.dm_outbox`,
 * and optionally broadcasts a live WS event to `user:<user_id>`.
 */
export async function scanRadarAndEnqueueDm(tx, marchRow, targetCitadel, nowMs = Date.now(), opts = {}) {
  const now = toEpochMs(nowMs, Date.now());
  const nowIso = new Date(now).toISOString();
  const radarRadius = clampRadarRadius(targetCitadel?.radar_radius ?? opts?.radarRadius ?? MIN_RADAR_HEXES);

  const curQ = Number(marchRow?.cur_q ?? marchRow?.from_q ?? 0);
  const curR = Number(marchRow?.cur_r ?? marchRow?.from_r ?? 0);
  const citQ = Number(targetCitadel?.center_q ?? 0);
  const citR = Number(targetCitadel?.center_r ?? 0);

  const distHexes = marchRow?.distHexes != null
    ? Number(marchRow.distHexes)
    : hexDistance(curQ, curR, citQ, citR);

  if (!Number.isFinite(distHexes) || distHexes < 0 || distHexes > radarRadius) {
    return {
      alertQueued: false,
      outOfRange: true,
      invalidDistance: !Number.isFinite(distHexes) || distHexes < 0,
      distHexes,
      radarRadius,
    };
  }

  if (marchRow?.early_warned_at && !opts?.force) {
    return {
      alertQueued: false,
      alreadyWarned: true,
      distHexes,
      radarRadius,
    };
  }

  const paceRaw = Number(marchRow?.paceMinPerHex ?? marchRow?.pace_min_per_hex ?? 3.0);
  const paceMinPerHex = Number.isFinite(paceRaw) && paceRaw > 0 ? paceRaw : 3.0;
  const etaMinutes = Number((distHexes * paceMinPerHex).toFixed(2));
  const etaAt = new Date(now + etaMinutes * MS_PER_MINUTE).toISOString();
  const seasonId = String(marchRow?.season_id || targetCitadel?.season_id || opts?.seasonId || 'season_1');
  const targetUserId = String(targetCitadel?.user_id || opts?.targetUserId || '');
  const attackerId = String(marchRow?.attackerId ?? marchRow?.user_id ?? marchRow?.player_id ?? 'unknown');
  const enemyCount = countMarchUnits(marchRow);
  const direction = marchRow?.cur_q != null && targetCitadel?.center_q != null
    ? computeBearingDirection(citQ, citR, curQ, curR)
    : String(opts?.direction || 'INBOUND');

  const payload = {
    citadelId: targetCitadel?.citadel_id || null,
    marchId: marchRow?.march_id || null,
    attackerId,
    enemyCount,
    distHexes,
    radarRadius,
    paceMinPerHex,
    etaMinutes,
    etaAt,
    direction,
  };

  const outboxId = String(
    opts?.outboxId
    || (marchRow?.march_id
      ? (opts?.force ? `dm_radar_${seasonId}_${marchRow.march_id}_${now}` : `dm_radar_${seasonId}_${marchRow.march_id}`)
      : `dm_radar_${seasonId}_${crypto.randomUUID()}`),
  );

  if (isPgTx(tx)) {
    if (marchRow?.march_id) {
      const updRes = await tx.query(
        `UPDATE realm.marches
         SET early_warned_at = COALESCE(early_warned_at, $1::timestamptz),
             updated_at = $1::timestamptz
         WHERE march_id = $2
           AND (early_warned_at IS NULL OR $3::boolean)
         RETURNING *;`,
        [nowIso, String(marchRow.march_id), Boolean(opts?.force)],
      );
      if (!updRes?.rows?.length && !opts?.force) {
        return {
          alertQueued: false,
          alreadyWarned: true,
          distHexes,
          radarRadius,
        };
      }
    }

    const conflictClause = opts?.force
      ? `ON CONFLICT (outbox_id) DO UPDATE SET
           payload = EXCLUDED.payload,
           status = 'pending',
           updated_at = EXCLUDED.updated_at`
      : `ON CONFLICT (outbox_id) DO NOTHING`;

    await tx.query(
      `INSERT INTO realm.dm_outbox (
         outbox_id, season_id, user_id, event_type, payload, status, attempts, created_at, updated_at
       )
       VALUES ($1, $2, $3, 'radar_hostile_march', $4::jsonb, 'pending', 0, $5::timestamptz, $5::timestamptz)
       ${conflictClause};`,
      [outboxId, seasonId, targetUserId, JSON.stringify(payload), nowIso],
    );
  } else {
    if (marchRow && typeof marchRow === 'object') {
      marchRow.early_warned_at = nowIso;
    }
    const outboxList = Array.isArray(tx?.dmOutbox)
      ? tx.dmOutbox
      : (Array.isArray(tx?.dm_outbox) ? tx.dm_outbox : null);
    if (outboxList) {
      outboxList.push({
        outbox_id: outboxId,
        season_id: seasonId,
        user_id: targetUserId,
        event_type: 'radar_hostile_march',
        payload,
        status: 'pending',
        attempts: 0,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  if (typeof opts?.publishHubEvent === 'function' && targetUserId) {
    await opts.publishHubEvent(`user:${targetUserId}`, {
      type: 'radar_hostile_march',
      outboxId,
      ...payload,
    });
  }

  return {
    alertQueued: true,
    outboxId,
    userId: targetUserId,
    distHexes,
    radarRadius,
    etaMinutes,
    etaAt,
    payload,
  };
}

function findMatchingPetDeployments(tx, userId, seasonId, opts) {
  if (Array.isArray(opts?.deployedPets)) return opts.deployedPets;
  const list = Array.isArray(tx?.petDeployments)
    ? tx.petDeployments
    : (Array.isArray(tx?.pet_deployments) ? tx.pet_deployments : []);
  return list.filter(
    (p) => p && String(p.user_id) === String(userId)
      && (!seasonId || !p.season_id || String(p.season_id) === String(seasonId))
      && (!p.status || p.status === 'active'),
  );
}

/**
 * Executes Citadel Auto-Defense Policy: closes Citadel gates, recalls nearby garrison stacks
 * prioritizing `shield -> archer -> infantry` up to Citadel garrison cap, evacuates deployed
 * Pets unless `auto_evacuate_pets === false`, and breaks attacker Newbie Shield when PvP is confirmed.
 */
export async function executeAutoDefensePolicy(tx, citadel, enemyMarch, opts = {}) {
  const now = toEpochMs(opts?.nowMs, Date.now());
  const nowIso = new Date(now).toISOString();

  if (citadel?.auto_defend === false && opts?.force !== true) {
    return {
      activated: false,
      reason: 'AUTO_DEFEND_DISABLED',
      gatesClosed: false,
      recalledCount: 0,
      recalledStacks: [],
      evacuatedPets: [],
      attackerShieldBroken: false,
    };
  }

  const level = Math.max(1, Math.min(8, Math.floor(Number(citadel?.level || 1))));
  const lvMeta = CITADEL_LEVELS[level];
  const garrisonCap = Number(citadel?.garrison_cap ?? lvMeta.garrison);
  const currentGarrison = Math.max(0, Math.floor(Number(citadel?.garrison_count ?? 0) || 0));
  let remainingCap = Math.max(0, garrisonCap - currentGarrison);

  const citQ = Math.trunc(Number(citadel?.center_q ?? 0));
  const citR = Math.trunc(Number(citadel?.center_r ?? 0));
  const recallRadius = Math.max(1, Math.floor(Number(opts?.recallRadius ?? citadel?.aura_radius ?? lvMeta.aura ?? 12)));
  const seasonId = String(citadel?.season_id || opts?.seasonId || 'season_1');
  const defenderUserId = String(citadel?.user_id || '');

  if (citadel && typeof citadel === 'object') {
    citadel.gates_closed = true;
    citadel.updated_at = nowIso;
  }

  let rawNearby;
  if (Array.isArray(opts?.nearbyStacks)) {
    rawNearby = opts.nearbyStacks;
  } else if (isPgTx(tx) && citadel?.citadel_id) {
    const armyRes = await tx.query(
      `SELECT unit_stack_id, unit_type, count, train_level
       FROM realm.army_units
       WHERE citadel_id = $1 AND count > 0;`,
      [String(citadel.citadel_id)],
    );
    rawNearby = (armyRes?.rows || []).map((row) => ({
      stackId: row.unit_stack_id,
      unitType: row.unit_type,
      count: row.count,
      trainLevel: row.train_level,
      q: citQ,
      r: citR,
    }));
  } else {
    rawNearby = Array.isArray(tx?.friendlyStacks) ? tx.friendlyStacks : [];
  }

  const candidates = rawNearby
    .map((st, idx) => {
      const unitType = String(st?.unitType ?? st?.unit_type ?? st?.type ?? '').trim().toLowerCase();
      const count = Math.max(0, Math.floor(Number(st?.count ?? 0) || 0));
      const sq = Number(st?.q ?? st?.cur_q ?? citQ);
      const sr = Number(st?.r ?? st?.cur_r ?? citR);
      const dist = hexDistance(citQ, citR, sq, sr);
      const prio = Object.hasOwn(GARRISON_RECALL_PRIORITY, unitType) ? GARRISON_RECALL_PRIORITY[unitType] : 99;
      return { raw: st, idx, unitType, count, dist, prio };
    })
    .filter((c) => c.count > 0 && c.unitType !== 'worker' && c.dist <= recallRadius)
    .sort((a, b) => (a.prio - b.prio) || (a.dist - b.dist) || (a.idx - b.idx));

  const recalledStacks = [];
  let recalledCount = 0;
  for (const c of candidates) {
    if (remainingCap <= 0) break;
    const take = Math.min(c.count, remainingCap);
    remainingCap -= take;
    recalledCount += take;
    recalledStacks.push({
      stackId: c.raw.stackId ?? c.raw.stack_id ?? `stack_${c.idx}`,
      unitType: c.unitType,
      count: take,
      distFromCitadel: c.dist,
      status: 'recalled_garrison',
    });
  }

  if (isPgTx(tx) && citadel?.citadel_id) {
    await tx.query(
      `UPDATE realm.citadels
       SET buildings_json = COALESCE(buildings_json, '{}'::jsonb) || jsonb_build_object(
             'gates_closed', true,
             'recalled_garrison_count', $3::integer,
             'last_auto_defense_at', $1::text
           ),
           updated_at = $1::timestamptz
       WHERE citadel_id = $2;`,
      [nowIso, String(citadel.citadel_id), recalledCount],
    );
  }

  const shouldEvacuatePets = (
    citadel?.auto_evacuate_pets !== false
    && citadel?.buildings_json?.auto_evacuate_pets !== false
    && opts?.autoEvacuatePets !== false
  );
  const evacuatedPets = [];
  if (shouldEvacuatePets && defenderUserId) {
    if (isPgTx(tx)) {
      const petRes = await tx.query(
        `UPDATE realm.pet_deployments
         SET status = 'evacuated',
             cur_q = $1,
             cur_r = $2,
             updated_at = $3::timestamptz
         WHERE season_id = $4 AND user_id = $5 AND status = 'active'
         RETURNING *;`,
        [citQ, citR, nowIso, seasonId, defenderUserId],
      );
      for (const row of petRes?.rows || []) {
        evacuatedPets.push(row);
      }
    } else {
      for (const petDep of findMatchingPetDeployments(tx, defenderUserId, seasonId, opts)) {
        petDep.status = 'evacuated';
        petDep.cur_q = citQ;
        petDep.cur_r = citR;
        petDep.updated_at = nowIso;
        evacuatedPets.push(petDep);
      }
    }
  }

  let attackerShieldBroken = false;
  let attackerShieldResult = null;
  let attackerUserId = enemyMarch?.attackerUserId ?? enemyMarch?.user_id ?? enemyMarch?.attackerId ?? null;
  if (!attackerUserId && enemyMarch?.player_id && opts?.breakAttackerShield === true) {
    const pid = String(enemyMarch.player_id);
    if (isPgTx(tx)) {
      const pRes = await tx.query(
        `SELECT user_id FROM realm.players WHERE player_id = $1 LIMIT 1;`,
        [pid],
      );
      attackerUserId = pRes?.rows?.[0]?.user_id || pid;
    } else {
      const matched = Array.isArray(tx?.players)
        ? tx.players.find((p) => p && String(p.player_id) === pid)
        : null;
      attackerUserId = matched?.user_id || pid;
    }
  }
  if (opts?.breakAttackerShield === true && attackerUserId) {
    attackerShieldResult = await breakNewbieShieldOnPvp(tx, String(attackerUserId), {
      confirmed: true,
      nowMs: now,
      seasonId,
    });
    attackerShieldBroken = Boolean(attackerShieldResult?.brokenEarly);
  }

  return {
    activated: true,
    gatesClosed: true,
    citadelId: citadel?.citadel_id || null,
    garrisonCap,
    recallRadius,
    recalledCount,
    recalledStacks,
    evacuatedPets,
    attackerShieldBroken,
    attackerShieldResult,
  };
}

/**
 * Applies Vassalage after Citadel conquest: sets `vassal_lord_id`, clamps tribute to [15%, 20%],
 * and locks rebellion eligibility for 5 days (`nowMs + 5 * 86_400_000`).
 */
export async function applyVassalageConquest(tx, victorPlayerId, defeatedPlayerId, opts = {}) {
  const victorId = String(victorPlayerId ?? '').trim();
  const defeatedId = String(defeatedPlayerId ?? '').trim();
  if (!victorId || !defeatedId) {
    throw makeRealmError('INVALID_VASSALAGE_PARTIES', 'victorPlayerId and defeatedPlayerId are required');
  }
  if (victorId === defeatedId) {
    throw makeRealmError('SELF_VASSALAGE_FORBIDDEN', 'player cannot vassalize themselves');
  }

  const now = toEpochMs(opts?.nowMs, Date.now());
  const rebellionEligibleAtMs = now + VASSAL_REBELLION_LOCK_DAYS * MS_PER_DAY;
  const vassalizedAt = new Date(now).toISOString();
  const rebellionEligibleAt = new Date(rebellionEligibleAtMs).toISOString();

  const rawTribute = opts?.tributePct ?? 15;
  const tributePct = Number.isFinite(Number(rawTribute))
    ? Math.max(15, Math.min(20, Number(rawTribute)))
    : 15;

  let player = null;
  if (isPgTx(tx)) {
    const seasonId = opts?.seasonId ? String(opts.seasonId) : null;
    const res = seasonId
      ? await tx.query(
          `UPDATE realm.players
           SET vassal_lord_id = $1,
               meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object(
                 'tribute_pct', $2::numeric,
                 'vassalized_at', $3::text,
                 'rebellion_eligible_at', $4::text
               ),
               updated_at = $3::timestamptz
           WHERE (player_id = $5 OR (season_id = $6 AND user_id = $5))
           RETURNING *;`,
          [victorId, tributePct, vassalizedAt, rebellionEligibleAt, defeatedId, seasonId],
        )
      : await tx.query(
          `UPDATE realm.players
           SET vassal_lord_id = $1,
               meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object(
                 'tribute_pct', $2::numeric,
                 'vassalized_at', $3::text,
                 'rebellion_eligible_at', $4::text
               ),
               updated_at = $3::timestamptz
           WHERE player_id = $5
           RETURNING *;`,
          [victorId, tributePct, vassalizedAt, rebellionEligibleAt, defeatedId],
        );
    player = res?.rows?.[0] || null;
    if (!player) {
      throw makeRealmError('PLAYER_NOT_FOUND', `defeated player '${defeatedId}' not found`);
    }
  } else {
    const list = Array.isArray(tx?.players) ? tx.players : [];
    player = list.find(
      (p) => p && (String(p.player_id) === defeatedId || String(p.user_id) === defeatedId),
    ) || null;
    if (!player) {
      player = { player_id: defeatedId, user_id: defeatedId, meta: {} };
      if (Array.isArray(tx?.players)) tx.players.push(player);
    }
    player.vassal_lord_id = victorId;
    player.tribute_pct = tributePct;
    player.vassalized_at = vassalizedAt;
    player.rebellion_eligible_at = rebellionEligibleAt;
    player.meta = {
      ...(player.meta || {}),
      tribute_pct: tributePct,
      vassalized_at: vassalizedAt,
      rebellion_eligible_at: rebellionEligibleAt,
    };
    player.updated_at = vassalizedAt;
  }

  return {
    victorPlayerId: victorId,
    defeatedPlayerId: defeatedId,
    vassal_lord_id: victorId,
    tributePct,
    vassalizedAt,
    vassalizedAtMs: now,
    rebellionEligibleAt,
    rebellionEligibleAtMs,
    player,
  };
}

function chooseSafeDisengageHex(curQ, curR, homeQ, homeR, opts = {}) {
  if (curQ === homeQ && curR === homeR) {
    return { q: curQ, r: curR };
  }
  const { gridSize, seasonSeed, cfg } = resolveWorldContext(opts);
  const [cx, , cz] = oddRToCube(curQ, curR);
  let best = null;

  for (const [dx, , dz] of CUBE_NEIGHBOR_DIRS) {
    const [nq, nr] = cubeToOddR(cx + dx, cz + dz);
    if (nq < 0 || nq >= gridSize || nr < 0 || nr >= gridSize) continue;
    if (typeof opts?.isBlockedHex === 'function' && opts.isBlockedHex(nq, nr)) continue;

    const tile = typeof opts?.getTile === 'function'
      ? opts.getTile(nq, nr)
      : getTile(nq, nr, seasonSeed, cfg);
    if (tile?.water === 'sea') continue;

    const dist = hexDistance(nq, nr, homeQ, homeR);
    const waterPenalty = tile?.water ? 0.5 : 0;
    const score = dist + waterPenalty;
    if (!best || score < best.score) {
      best = { q: nq, r: nr, score };
    }
  }

  return best ? { q: best.q, r: best.r } : { q: curQ, r: curR };
}

/**
 * Evaluates and triggers a deployed Pet's <= 25% HP 1-hex instant Auto-Retreat
 * (`2.05 min/hex` at Lv.0 -> `1.845 min/hex` at Lv.10), strictly avoiding Sea tiles
 * and computing Cavalry pursuit catch-up distance from the 3-minute burst head start.
 */
export function triggerPetAutoRetreat(petDeployRow, nowMs = Date.now(), opts = {}) {
  const now = toEpochMs(nowMs, Date.now());
  const hpPct = Number(petDeployRow?.current_hp_pct ?? petDeployRow?.hp_pct ?? 100);
  const autoRetreatPct = Math.max(
    0,
    Math.min(95, Number(petDeployRow?.auto_retreat_pct ?? DEFAULT_AUTO_RETREAT_PCT)),
  );
  if (hpPct <= 0 || petDeployRow?.status === 'dead') {
    return {
      retreating: false,
      isDead: true,
      hpPct,
      autoRetreatPct,
    };
  }
  const shouldRetreat = opts?.manual === true || hpPct <= autoRetreatPct;

  if (!shouldRetreat) {
    return {
      retreating: false,
      hpPct,
      autoRetreatPct,
    };
  }

  const petTrainLv = Number(petDeployRow?.pet_train_lv ?? petDeployRow?.train_lv ?? 0);
  const paceMinPerHex = applyEliteTrainingLv10('pet', petTrainLv).paceMinPerHex;
  const curQ = Math.trunc(Number(petDeployRow?.current_q ?? petDeployRow?.cur_q ?? 0));
  const curR = Math.trunc(Number(petDeployRow?.current_r ?? petDeployRow?.cur_r ?? 0));
  const homeQ = Math.trunc(Number(petDeployRow?.home_q ?? curQ));
  const homeR = Math.trunc(Number(petDeployRow?.home_r ?? curR));

  const disengageHex = chooseSafeDisengageHex(curQ, curR, homeQ, homeR, opts);
  const remainingDistHexes = hexDistance(disengageHex.q, disengageHex.r, homeQ, homeR);
  const etaMinutes = Number((remainingDistHexes * paceMinPerHex).toFixed(2));
  const etaAt = new Date(now + etaMinutes * MS_PER_MINUTE).toISOString();

  const burstLeadHexes = Math.max(0.5, Number(opts?.burstLeadHexes ?? DEFAULT_BURST_LEAD_HEXES));
  const pursuerCavalryLv = Number(opts?.pursuerCavalryLv ?? 0);
  const pursuerCavalryPace = applyEliteTrainingLv10('cavalry', pursuerCavalryLv).paceMinPerHex;
  const speedGapMinPerHex = Number((paceMinPerHex - pursuerCavalryPace).toFixed(4));
  const catchupPossible = pursuerCavalryPace < paceMinPerHex;
  const cavalryCatchupHexes = catchupPossible
    ? Math.round(burstLeadHexes / (1 - pursuerCavalryPace / paceMinPerHex))
    : null;

  return {
    retreating: true,
    hpPct,
    autoRetreatPct,
    disengageHex,
    paceMinPerHex,
    burstLeadHexes,
    remainingDistHexes,
    etaMinutes,
    etaAt,
    catchupPossible,
    cavalryCatchupHexes,
    speedGapMinPerHex,
    pursuerCavalryPace,
  };
}

function isMissingOptionalTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').trim().toUpperCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = String(err.message || err || '');
  return /relation .* does not exist|could not find the table .* in the schema cache|no such table/i.test(msg);
}

function extractDomainIdsFromObject(obj, targetSet, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 2) return;
  for (const key of [
    'domain_id', 'sense_id', 'realm_id',
    'domainId', 'senseId', 'realmId',
    'entity_id', 'domain', 'sense', 'realm',
  ]) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      targetSet.add(val.trim());
    } else if (val && typeof val === 'object') {
      const nested = val.entity_id || val.domain_id || val.sense_id || val.realm_id || val.id;
      if (typeof nested === 'string' && nested.trim()) targetSet.add(nested.trim());
    }
  }
  for (const nestedKey of ['domainLoadout', 'domain_loadout']) {
    if (obj[nestedKey] && typeof obj[nestedKey] === 'object') {
      extractDomainIdsFromObject(obj[nestedKey], targetSet, depth + 1);
    }
  }
  if (Array.isArray(obj.domains)) {
    for (const entry of obj.domains) {
      if (typeof entry === 'string' && entry.trim()) {
        targetSet.add(entry.trim());
      } else if (entry && typeof entry === 'object') {
        const nested = entry.entity_id || entry.domain_id || entry.sense_id || entry.realm_id || entry.id;
        if (typeof nested === 'string' && nested.trim()) targetSet.add(nested.trim());
      }
    }
  }
}

function extractItemRefsFromObject(obj, targetItemIds, targetRowIds, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 2) return;
  for (const key of ['weapon_id', 'gem_id', 'soul_id', 'weaponId', 'gemId', 'soulId', 'item_id', 'itemId']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) targetItemIds.add(val.trim());
  }
  for (const key of ['weapon', 'gem', 'soul']) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      targetItemIds.add(val.trim());
    } else if (val && typeof val === 'object') {
      if (val.id != null) targetRowIds.add(String(val.id));
      const nested = val.item_id || val.itemId;
      if (typeof nested === 'string' && nested.trim()) targetItemIds.add(nested.trim());
    }
  }
  for (const nestedKey of ['equipment', 'equip']) {
    if (obj[nestedKey] && typeof obj[nestedKey] === 'object') {
      extractItemRefsFromObject(obj[nestedKey], targetItemIds, targetRowIds, depth + 1);
    }
  }
  if (Array.isArray(obj.items)) {
    for (const entry of obj.items) {
      if (typeof entry === 'string' && entry.trim()) {
        targetItemIds.add(entry.trim());
      } else if (entry && typeof entry === 'object') {
        if (entry.id != null) targetRowIds.add(String(entry.id));
        const nested = entry.item_id || entry.itemId;
        if (typeof nested === 'string' && nested.trim()) targetItemIds.add(nested.trim());
      }
    }
  }
}

function resolveCatalogItemUnique(item) {
  const itemId = String(item?.item_id || '').trim();
  const meta = itemId ? EQUIPMENT_BY_ID[itemId] : null;
  return Boolean(item?.is_unique || meta?.is_unique);
}

function resolveCatalogDomainUnique(dom) {
  const domId = String(dom?.entity_id ?? dom?.domain_id ?? dom?.sense_id ?? dom?.realm_id ?? dom?.id ?? '').trim();
  const meta = domId
    ? (DOMAIN_BY_ID[domId] || DIVINE_SENSE_BY_ID[domId] || DIVINE_REALM_BY_ID[domId] || null)
    : null;
  return Boolean(dom?.is_unique || meta?.is_unique);
}

function collectMatchedItemsForPet(allItems, deployRow, petCtx) {
  const petIdStr = String(deployRow?.pet_id ?? '');
  const petTypeStr = String(petCtx?.livePetRow?.pet_type ?? deployRow?.pet_type ?? '');
  const hasSurvivingSameSpecies = Boolean(petCtx?.hasSurvivingSameSpecies);
  const livePetActive = petCtx?.livePetRow
    ? Boolean(petCtx.livePetRow.is_active)
    : Boolean(deployRow?.is_active);
  const allowSpeciesMatch = livePetActive || !hasSurvivingSameSpecies;
  const survivingActivePetTypes = petCtx?.survivingActivePetTypes instanceof Set
    ? petCtx.survivingActivePetTypes
    : new Set(
        (petCtx?.allPets || [])
          .filter((p) => p && p.is_active === true && String(p.pet_id) !== petIdStr && p.pet_type)
          .map((p) => String(p.pet_type)),
      );

  const snap = deployRow?.loadout_snapshot;
  const targetItemIds = new Set();
  const targetRowIds = new Set();
  extractItemRefsFromObject(snap, targetItemIds, targetRowIds);

  const hasExplicitSnapshotItems = Boolean(
    snap
    && typeof snap === 'object'
    && (
      targetItemIds.size > 0
      || targetRowIds.size > 0
      || [
        'weapon_id', 'gem_id', 'soul_id',
        'weaponId', 'gemId', 'soulId',
        'weapon', 'gem', 'soul',
        'equipment', 'equip', 'items',
      ].some((k) => Object.prototype.hasOwnProperty.call(snap, k))
    ),
  );

  if (!hasExplicitSnapshotItems) {
    for (const lo of petCtx?.userLoadouts || []) {
      if (!lo || lo.is_initialized === false) continue;
      const matchesPetId = lo.pet_id != null && String(lo.pet_id) === petIdStr;
      const matchesPetType = lo.pet_id == null && allowSpeciesMatch && petTypeStr && lo.pet_type && String(lo.pet_type) === petTypeStr;
      if (matchesPetId || matchesPetType) {
        extractItemRefsFromObject(lo, targetItemIds, targetRowIds);
      }
    }
  }

  const seenKeys = new Set();
  const matched = [];
  for (const it of allItems || []) {
    if (!it) continue;
    const eq = it.equipped_to_pet != null ? String(it.equipped_to_pet) : '';
    const isPinnedToOtherNumericPetId = Boolean(eq && /^\d+$/.test(eq) && eq !== petIdStr);
    const qty = Math.max(1, Math.floor(Number(it.quantity ?? 1) || 1));

    // Never destroy a surviving Active Pet's sole (quantity <= 1) equipped item when an inactive pet dies
    if (!livePetActive && qty <= 1 && eq && (survivingActivePetTypes.has(eq) || isPinnedToOtherNumericPetId)) {
      continue;
    }

    const matchesRowRef = it.id != null && targetRowIds.has(String(it.id));
    const matchesEquippedPetId = Boolean(eq && eq === petIdStr);
    const matchesEquippedSpecies = Boolean(allowSpeciesMatch && eq && petTypeStr && eq === petTypeStr);
    const matchesItemRef = Boolean(
      it.item_id
      && targetItemIds.has(String(it.item_id))
      && !isPinnedToOtherNumericPetId,
    );

    if (matchesRowRef || matchesEquippedPetId || matchesEquippedSpecies || matchesItemRef) {
      const dedupeKey = it.id != null ? `id:${it.id}` : `item:${it.item_id || matched.length}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        matched.push(it);
      }
    }
  }
  return matched;
}

function collectMatchedDomainsForPet(allDomains, deployRow, petCtx) {
  const petIdStr = String(deployRow?.pet_id ?? '');
  const petTypeStr = String(petCtx?.livePetRow?.pet_type ?? deployRow?.pet_type ?? '');
  const hasSurvivingSameSpecies = Boolean(petCtx?.hasSurvivingSameSpecies);
  const livePetActive = petCtx?.livePetRow
    ? Boolean(petCtx.livePetRow.is_active)
    : Boolean(deployRow?.is_active);
  const allowSpeciesMatch = livePetActive || !hasSurvivingSameSpecies;
  const survivingActivePetTypes = petCtx?.survivingActivePetTypes instanceof Set
    ? petCtx.survivingActivePetTypes
    : new Set(
        (petCtx?.allPets || [])
          .filter((p) => p && p.is_active === true && String(p.pet_id) !== petIdStr && p.pet_type)
          .map((p) => String(p.pet_type)),
      );
  const hasSurvivingActivePet = Boolean(
    petCtx?.hasSurvivingActivePet
    || survivingActivePetTypes.size > 0
    || (petCtx?.allPets || []).some((p) => p && p.is_active === true && String(p.pet_id) !== petIdStr),
  );

  const snap = deployRow?.loadout_snapshot;
  const targetedIds = new Set();
  extractDomainIdsFromObject(snap, targetedIds);

  const hasExplicitSnapshotDomains = Boolean(
    snap
    && typeof snap === 'object'
    && (
      targetedIds.size > 0
      || [
        'domain_id', 'sense_id', 'realm_id',
        'domainId', 'senseId', 'realmId',
        'entity_id', 'domain', 'sense', 'realm',
        'domains', 'domainLoadout', 'domain_loadout',
      ].some((k) => Object.prototype.hasOwnProperty.call(snap, k))
    ),
  );

  if (!hasExplicitSnapshotDomains) {
    for (const lo of petCtx?.userLoadouts || []) {
      if (!lo || lo.is_initialized === false) continue;
      const matchesPetId = lo.pet_id != null && String(lo.pet_id) === petIdStr;
      const matchesPetType = lo.pet_id == null && allowSpeciesMatch && petTypeStr && lo.pet_type && String(lo.pet_type) === petTypeStr;
      if (matchesPetId || matchesPetType) {
        extractDomainIdsFromObject(lo, targetedIds);
      }
    }
  }

  const seenRowIds = new Set();
  const matched = [];
  for (const dm of allDomains || []) {
    if (!dm) continue;
    const entityId = String(dm.entity_id ?? dm.domain_id ?? dm.sense_id ?? dm.realm_id ?? dm.id ?? '').trim();
    const legacyEq = dm.equipped_to_pet != null ? String(dm.equipped_to_pet) : '';
    const isPinnedToOtherNumericPetId = Boolean(legacyEq && /^\d+$/.test(legacyEq) && legacyEq !== petIdStr);
    const qty = Math.max(1, Math.floor(Number(dm.quantity ?? 1) || 1));

    // Never destroy a surviving Active Pet's sole (quantity <= 1) equipped domain/sense/realm
    // or another numeric pet_id's pinned sole domain when an inactive pet dies
    if (!livePetActive && qty <= 1) {
      if (isPinnedToOtherNumericPetId) continue;
      if (legacyEq && survivingActivePetTypes.has(legacyEq)) continue;
      if (dm.is_equipped === true && hasSurvivingActivePet && legacyEq !== petIdStr) continue;
    }

    const matchesLegacyEquipped = Boolean(
      dm.is_equipped
      && legacyEq
      && (legacyEq === petIdStr || (allowSpeciesMatch && petTypeStr && legacyEq === petTypeStr)),
    );
    const matchesTarget = Boolean(
      entityId
      && targetedIds.has(entityId)
      && !isPinnedToOtherNumericPetId,
    );
    const matchesActiveEquipped = Boolean(
      livePetActive
      && dm.is_equipped === true
      && !isPinnedToOtherNumericPetId,
    );

    if (matchesTarget || matchesActiveEquipped || matchesLegacyEquipped) {
      const dedupeKey = dm.id != null ? `id:${dm.id}` : `entity:${dm.entity_kind || 'domain'}:${entityId}`;
      if (!seenRowIds.has(dedupeKey)) {
        seenRowIds.add(dedupeKey);
        matched.push(dm);
      }
    }
  }
  return matched;
}

function buildDefaultPublicDbAdapter(client, cleanUid) {
  if (!client) {
    throw makeRealmError('PUBLIC_DB_UNAVAILABLE', 'Supabase public client unavailable for Pet permadeath');
  }

  return {
    async fetchPetContext(deployRow) {
      const petIdStr = String(deployRow?.pet_id ?? '');
      const [petsRes, loadoutsRes, ptRes] = await Promise.all([
        client.from('user_pets').select('*').eq('user_id', cleanUid),
        client.from('user_loadouts').select('*').eq('user_id', cleanUid),
        client.from('user_pet_phap_tuong').select('*').eq('user_id', cleanUid).eq('pet_id', Number(deployRow?.pet_id)),
      ]);

      if (petsRes?.error) throw new Error(`fetchPetContext user_pets failed: ${petsRes.error.message}`);
      if (loadoutsRes?.error && !isMissingOptionalTableError(loadoutsRes.error)) {
        throw new Error(`fetchPetContext user_loadouts failed: ${loadoutsRes.error.message}`);
      }
      if (ptRes?.error && !isMissingOptionalTableError(ptRes.error)) {
        throw new Error(`fetchPetContext user_pet_phap_tuong failed: ${ptRes.error.message}`);
      }

      const allPets = petsRes?.data || [];
      const livePetRow = allPets.find((p) => String(p.pet_id) === petIdStr) || null;
      const petTypeStr = String(livePetRow?.pet_type ?? deployRow?.pet_type ?? '');
      const hasSurvivingSameSpecies = Boolean(
        Number(livePetRow?.quantity || 1) > 1
        || (petTypeStr && allPets.some((p) => String(p.pet_id) !== petIdStr && String(p.pet_type) === petTypeStr)),
      );
      const survivingActivePets = allPets.filter(
        (p) => p && p.is_active === true && String(p.pet_id) !== petIdStr,
      );
      const survivingActivePetTypes = new Set(
        survivingActivePets
          .filter((p) => p.pet_type)
          .map((p) => String(p.pet_type)),
      );
      const hasSurvivingActivePet = survivingActivePets.length > 0;

      return {
        livePetRow,
        allPets,
        hasSurvivingSameSpecies,
        hasSurvivingActivePet,
        survivingActivePetTypes,
        userLoadouts: loadoutsRes?.data || [],
        phapTuongRows: ptRes?.data || [],
      };
    },
    async fetchEquippedItems(deployRow, _uid, petCtx) {
      const { data, error } = await client
        .from('user_pet_items')
        .select('*')
        .eq('user_id', cleanUid);
      if (error) throw new Error(`fetchEquippedItems failed: ${error.message}`);
      return collectMatchedItemsForPet(data || [], deployRow, petCtx);
    },
    async fetchEquippedDomains(deployRow, _uid, petCtx) {
      const { data, error } = await client
        .from('user_domains')
        .select('*')
        .eq('user_id', cleanUid);
      if (error) throw new Error(`fetchEquippedDomains failed: ${error.message}`);
      return collectMatchedDomainsForPet(data || [], deployRow, petCtx);
    },
    async returnSignatureToInv(itemRowId, itemRow, context = {}) {
      const qty = Math.max(1, Math.floor(Number(itemRow?.quantity ?? 1) || 1));
      const livePetActive = Boolean(context?.livePetActive ?? context?.isActivePet);
      const eq = itemRow?.equipped_to_pet != null ? String(itemRow.equipped_to_pet) : '';
      const petIdStr = String(context?.petId ?? '');
      const survivingActiveTypes = context?.survivingActivePetTypes instanceof Set
        ? context.survivingActivePetTypes
        : new Set(
            (context?.allPets || [])
              .filter((p) => p && p.is_active === true && String(p.pet_id) !== petIdStr && p.pet_type)
              .map((p) => String(p.pet_type)),
          );
      const eqBelongsToSurvivingActive = Boolean(
        eq
        && eq !== petIdStr
        && (
          survivingActiveTypes.has(eq)
          || (context?.allPets || []).some((p) => p && p.is_active === true && String(p.pet_id) !== petIdStr && String(p.pet_id) === eq)
        ),
      );
      if (qty > 1 && !livePetActive && eqBelongsToSurvivingActive) {
        return;
      }
      const { error } = await client
        .from('user_pet_items')
        .update({ equipped_to_pet: null, slot: null })
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
      if (error) throw new Error(`returnSignatureToInv failed: ${error.message}`);
    },
    async reEquipSignature(itemRowId, itemRow) {
      const { error } = await client
        .from('user_pet_items')
        .update({ equipped_to_pet: itemRow?.equipped_to_pet ?? null, slot: itemRow?.slot ?? null })
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
      if (error) throw new Error(`reEquipSignature failed: ${error.message}`);
    },
    async deleteOrReleaseItemRow(itemRowId, _mode, itemRow, context = {}) {
      const qty = Math.max(1, Math.floor(Number(itemRow?.quantity || 1) || 1));
      if (qty > 1) {
        const nextQty = qty - 1;
        const eq = itemRow?.equipped_to_pet != null ? String(itemRow.equipped_to_pet) : '';
        const dyingIsActive = Boolean(context?.livePetActive ?? context?.isActivePet);
        const eqBelongsToDyingPet = Boolean(
          eq && (eq === String(context?.petId ?? '') || dyingIsActive),
        );
        const shouldClearEquipped = !eq || eqBelongsToDyingPet;
        const patch = {
          quantity: nextQty,
          ...(shouldClearEquipped ? { equipped_to_pet: null, slot: null } : {}),
          ...(itemRow?.non_gacha_qty !== undefined && Number(itemRow.non_gacha_qty) > nextQty
            ? { non_gacha_qty: nextQty }
            : {}),
        };
        const { error } = await client
          .from('user_pet_items')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('id', itemRowId);
        if (error) throw new Error(`decrementItemRow failed: ${error.message}`);
        return;
      }
      const { error } = await client
        .from('user_pet_items')
        .delete()
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
      if (error) throw new Error(`deleteOrReleaseItemRow failed: ${error.message}`);
    },
    async restoreItemRow(itemRow) {
      const qty = Math.max(1, Math.floor(Number(itemRow?.quantity || 1) || 1));
      if (qty > 1) {
        const patch = {
          quantity: qty,
          equipped_to_pet: itemRow?.equipped_to_pet ?? null,
          slot: itemRow?.slot ?? null,
          ...(itemRow?.non_gacha_qty !== undefined ? { non_gacha_qty: itemRow.non_gacha_qty } : {}),
        };
        const { error } = await client
          .from('user_pet_items')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('id', itemRow.id);
        if (error) throw new Error(`restoreItemRow quantity failed: ${error.message}`);
        return;
      }
      const { error } = await client.from('user_pet_items').insert(itemRow);
      if (error) throw new Error(`restoreItemRow insert failed: ${error.message}`);
    },
    async deleteOrReleaseDomainRow(domRowId, _mode, domRow, context = {}) {
      const qty = Math.max(1, Math.floor(Number(domRow?.quantity || 1) || 1));
      const nowIso = new Date().toISOString();
      if (qty > 1) {
        const nextQty = qty - 1;
        const dyingIsActive = Boolean(context?.livePetActive ?? context?.isActivePet);
        const legacyEq = domRow?.equipped_to_pet != null ? String(domRow.equipped_to_pet) : '';
        const eqBelongsToDyingPet = Boolean(
          dyingIsActive || (legacyEq && legacyEq === String(context?.petId ?? '')),
        );
        const patch = {
          quantity: nextQty,
          ...(eqBelongsToDyingPet ? { is_equipped: false } : {}),
          updated_at: nowIso,
          ...(domRow?.non_gacha_qty !== undefined && Number(domRow.non_gacha_qty) > nextQty
            ? { non_gacha_qty: nextQty }
            : {}),
        };
        const { error } = await client
          .from('user_domains')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('id', domRowId);
        if (error) throw new Error(`decrementDomainRow failed: ${error.message}`);
        return;
      }
      const { error } = await client
        .from('user_domains')
        .delete()
        .eq('user_id', cleanUid)
        .eq('id', domRowId);
      if (error) throw new Error(`deleteOrReleaseDomainRow failed: ${error.message}`);
    },
    async restoreDomainRow(domRow) {
      const qty = Math.max(1, Math.floor(Number(domRow?.quantity || 1) || 1));
      if (qty > 1) {
        const patch = {
          quantity: qty,
          is_equipped: Boolean(domRow?.is_equipped),
          updated_at: domRow?.updated_at || new Date().toISOString(),
          ...(domRow?.non_gacha_qty !== undefined ? { non_gacha_qty: domRow.non_gacha_qty } : {}),
        };
        const { error } = await client
          .from('user_domains')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('id', domRow.id);
        if (error) throw new Error(`restoreDomainRow quantity failed: ${error.message}`);
        return;
      }
      const { error } = await client.from('user_domains').insert(domRow);
      if (error) throw new Error(`restoreDomainRow insert failed: ${error.message}`);
    },
    async cleanupPetRelations({
      petId,
      destroyedItemIds,
      destroyedDomainIds,
      exhaustedItemIds,
      exhaustedDomainIds,
      isLastCopy,
      petCtx,
    }) {
      const localRollbacks = [];
      const phapTuongSnapshot = [];
      const loadoutRestores = [];
      const petIdStr = String(petId);
      const petTypeStr = String(petCtx?.livePetRow?.pet_type ?? '');
      const allowSpeciesSlotMatch = Boolean(petCtx?.livePetRow?.is_active) || !petCtx?.hasSurvivingSameSpecies;
      const deadItemSet = new Set((destroyedItemIds || []).map(String));
      const deadDomSet = new Set((destroyedDomainIds || []).map(String));
      const exItemSet = new Set((exhaustedItemIds ?? destroyedItemIds ?? []).map(String));
      const exDomSet = new Set((exhaustedDomainIds ?? destroyedDomainIds ?? []).map(String));
      const nowIso = new Date().toISOString();

      try {
        if (isLastCopy && Array.isArray(petCtx?.phapTuongRows) && petCtx.phapTuongRows.length > 0) {
          const { error: ptErr } = await client
            .from('user_pet_phap_tuong')
            .delete()
            .eq('user_id', cleanUid)
            .eq('pet_id', Number(petId));
          if (ptErr && !isMissingOptionalTableError(ptErr)) {
            throw new Error(`cleanupPetRelations phap_tuong failed: ${ptErr.message}`);
          }
          for (const r of petCtx.phapTuongRows) phapTuongSnapshot.push({ ...r });
          localRollbacks.push({
            label: `localRestorePhapTuong:${petId}`,
            fn: () => client.from('user_pet_phap_tuong').insert(phapTuongSnapshot),
          });
        }

        for (const lo of petCtx?.userLoadouts || []) {
          if (!lo) continue;
          const isOwnSlot = Boolean(
            isLastCopy
            && ((lo.pet_id != null && String(lo.pet_id) === petIdStr)
              || (lo.pet_id == null && allowSpeciesSlotMatch && petTypeStr && lo.pet_type && String(lo.pet_type) === petTypeStr)),
          );
          const itemCheckSet = isOwnSlot ? deadItemSet : exItemSet;
          const domCheckSet = isOwnSlot ? deadDomSet : exDomSet;
          const patch = {};
          const prior = {};

          if (isOwnSlot) {
            if (lo.pet_id !== null && lo.pet_id !== undefined) {
              prior.pet_id = lo.pet_id;
              patch.pet_id = null;
            }
            if (lo.pet_type !== null && lo.pet_type !== undefined) {
              prior.pet_type = lo.pet_type;
              patch.pet_type = null;
            }
          }
          for (const col of ['weapon_id', 'gem_id', 'soul_id']) {
            if (lo[col] && itemCheckSet.has(String(lo[col]))) {
              prior[col] = lo[col];
              patch[col] = null;
            }
          }
          for (const col of ['domain_id', 'sense_id', 'realm_id']) {
            if (lo[col] && domCheckSet.has(String(lo[col]))) {
              prior[col] = lo[col];
              patch[col] = null;
            }
          }
          if (Object.keys(patch).length > 0) {
            prior.updated_at = lo.updated_at || nowIso;
            patch.updated_at = nowIso;
            const { error: loErr } = await client
              .from('user_loadouts')
              .update(patch)
              .eq('user_id', cleanUid)
              .eq('slot_index', lo.slot_index);
            if (loErr && !isMissingOptionalTableError(loErr)) {
              throw new Error(`cleanupPetRelations user_loadouts failed: ${loErr.message}`);
            }
            const lr = { user_id: cleanUid, slot_index: lo.slot_index, fields: prior };
            loadoutRestores.push(lr);
            localRollbacks.push({
              label: `localRestoreLoadout:${lo.slot_index}`,
              fn: () => client
                .from('user_loadouts')
                .update(lr.fields)
                .eq('user_id', lr.user_id)
                .eq('slot_index', lr.slot_index),
            });
          }
        }
      } catch (err) {
        const rollbackErrors = [];
        for (let i = localRollbacks.length - 1; i >= 0; i -= 1) {
          await execCheckedRollback(localRollbacks[i].label, localRollbacks[i].fn, rollbackErrors);
        }
        if (rollbackErrors.length > 0 && err && typeof err === 'object') {
          err.rollbackErrors = rollbackErrors;
        }
        throw err;
      }

      return { phapTuongSnapshot, loadoutRestores };
    },
    async restorePetRelations(relSnap) {
      if (!relSnap) return;
      if (Array.isArray(relSnap.phapTuongSnapshot) && relSnap.phapTuongSnapshot.length > 0) {
        const { error: ptErr } = await client
          .from('user_pet_phap_tuong')
          .insert(relSnap.phapTuongSnapshot);
        if (ptErr) throw new Error(`restorePetRelations phap_tuong failed: ${ptErr.message}`);
      }
      for (const lr of relSnap.loadoutRestores || []) {
        const { error: loErr } = await client
          .from('user_loadouts')
          .update(lr.fields)
          .eq('user_id', lr.user_id)
          .eq('slot_index', lr.slot_index);
        if (loErr) throw new Error(`restorePetRelations user_loadouts failed: ${loErr.message}`);
      }
    },
    async deletePetRow(petId, petSnapshot) {
      const qty = Math.max(1, Math.floor(Number(petSnapshot?.quantity || 1) || 1));
      if (qty > 1) {
        const nextQty = qty - 1;
        const patch = {
          quantity: nextQty,
          is_active: false,
          ...(petSnapshot?.non_gacha_qty !== undefined && Number(petSnapshot.non_gacha_qty) > nextQty
            ? { non_gacha_qty: nextQty }
            : {}),
        };
        const { error } = await client
          .from('user_pets')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('pet_id', Number(petId));
        if (error) throw new Error(`decrementPetRow failed: ${error.message}`);
        return;
      }
      const { error } = await client
        .from('user_pets')
        .delete()
        .eq('user_id', cleanUid)
        .eq('pet_id', Number(petId));
      if (error) throw new Error(`deletePetRow failed: ${error.message}`);
    },
    async restorePetRow(petRow) {
      const qty = Math.max(1, Math.floor(Number(petRow?.quantity || 1) || 1));
      if (qty > 1) {
        const patch = {
          quantity: qty,
          is_active: Boolean(petRow?.is_active),
          ...(petRow?.non_gacha_qty !== undefined ? { non_gacha_qty: petRow.non_gacha_qty } : {}),
        };
        const { error } = await client
          .from('user_pets')
          .update(patch)
          .eq('user_id', cleanUid)
          .eq('pet_id', Number(petRow.pet_id));
        if (error) throw new Error(`restorePetRow quantity failed: ${error.message}`);
        return;
      }
      const { error } = await client.from('user_pets').insert(petRow);
      if (error) throw new Error(`restorePetRow insert failed: ${error.message}`);
    },
    async refundPetWalletLt(uid, amount) {
      const res = await adjustUserLinhThachAtomic(uid, amount, { client });
      if (!res?.ok) throw new Error(`refundPetWalletLt failed: ${res?.error || 'UNKNOWN'}`);
    },
    async reverseWalletRefund(uid, amount) {
      const res = await adjustUserLinhThachAtomic(uid, -amount, { client });
      if (!res?.ok) throw new Error(`reverseWalletRefund failed: ${res?.error || 'UNKNOWN'}`);
    },
  };
}

async function applyRealmPermadeathPg(tx, { userId, seasonId, petDeployRow, killerInfo, destroyedItemIds, preservedSignatureIds, refundedWalletLt }) {
  const nowIso = new Date().toISOString();
  const petId = Number(petDeployRow?.pet_id);
  const curQ = Math.trunc(Number(petDeployRow?.cur_q ?? petDeployRow?.current_q ?? 0));
  const curR = Math.trunc(Number(petDeployRow?.cur_r ?? petDeployRow?.current_r ?? 0));

  const updRes = await tx.query(
    `UPDATE realm.pet_deployments
     SET status = 'dead',
         hp_pct = 0,
         confirmed_permadeath = true,
         updated_at = $1::timestamptz
     WHERE season_id = $2 AND pet_id = $3 AND status <> 'dead'
     RETURNING pet_id;`,
    [nowIso, seasonId, petId],
  );
  const updatedCount = Array.isArray(updRes?.rows)
    ? updRes.rows.length
    : Number(updRes?.rowCount ?? 0);
  if (updatedCount === 0) {
    const checkRes = await tx.query(
      `SELECT status FROM realm.pet_deployments WHERE season_id = $1 AND pet_id = $2 LIMIT 1;`,
      [seasonId, petId],
    );
    if (checkRes?.rows?.[0]?.status === 'dead') {
      throw makeRealmError('PERMADEATH_ALREADY_APPLIED', `pet ${petId} in season ${seasonId} already marked dead`);
    }
    throw makeRealmError('PET_DEPLOYMENT_NOT_FOUND', `pet ${petId} deployment missing in season ${seasonId}`);
  }

  const shrineNodeId = `shrine_${seasonId}_${petId}`;
  await tx.query(
    `INSERT INTO realm.resource_nodes (
       node_id, season_id, q, r, biome_id, node_kind, raw_id,
       remaining_qty, owner_player_id, is_permanent, updated_at
     )
     VALUES ($1, $2, $3, $4, 0, 'hero_shrine', $5, 0, $6, TRUE, $7::timestamptz)
     ON CONFLICT (season_id, q, r) DO UPDATE SET
       node_kind = 'hero_shrine',
       raw_id = EXCLUDED.raw_id,
       is_permanent = TRUE,
       updated_at = EXCLUDED.updated_at;`,
    [
      shrineNodeId,
      seasonId,
      curQ,
      curR,
      String(petDeployRow?.pet_type || 'pet'),
      petDeployRow?.player_id ? String(petDeployRow.player_id) : null,
      nowIso,
    ],
  );

  const outboxId = `dm_permadeath_${seasonId}_${petId}`;
  const dmPayload = {
    petId,
    petType: petDeployRow?.pet_type || null,
    killerId: killerInfo?.killerId || null,
    destroyedItemIds,
    preservedSignatureIds,
    refundedWalletLt,
    shrineCoords: { q: curQ, r: curR },
  };
  await tx.query(
    `INSERT INTO realm.dm_outbox (
       outbox_id, season_id, user_id, event_type, payload, status, attempts, created_at, updated_at
     )
     VALUES ($1, $2, $3, 'pet_permadeath', $4::jsonb, 'pending', 0, $5::timestamptz, $5::timestamptz)
     ON CONFLICT (outbox_id) DO NOTHING;`,
    [outboxId, seasonId, userId, JSON.stringify(dmPayload), nowIso],
  );

  return { shrineNodeId, outboxId, q: curQ, r: curR };
}

async function checkIdempotencySeen(store, key) {
  if (!store) return false;
  if (typeof store.has === 'function') return Boolean(await store.has(key));
  if (typeof store.get === 'function') return Boolean(await store.get(key));
  return false;
}

async function commitIdempotencyKey(store, key) {
  if (!store) return;
  if (typeof store.add === 'function') {
    await store.add(key);
  } else if (typeof store.set === 'function') {
    await store.set(key, true);
  }
}

async function execCheckedRollback(label, fn, rollbackErrors) {
  try {
    const res = await fn();
    if (res && typeof res === 'object' && res.error) {
      const msg = res.error.message || String(res.error);
      rollbackErrors.push({ step: label, message: msg });
      console.error(`[RealmPermadeath] Rollback error (${label}): ${msg}`);
    } else if (res && typeof res === 'object' && res.ok === false) {
      const msg = res.error || 'ROLLBACK_FAILED';
      rollbackErrors.push({ step: label, message: msg });
      console.error(`[RealmPermadeath] Rollback failed (${label}): ${msg}`);
    }
  } catch (rbErr) {
    const msg = rbErr?.message || String(rbErr);
    rollbackErrors.push({ step: label, message: msg });
    console.error(`[RealmPermadeath] Rollback exception (${label}): ${msg}`);
  }
}

/**
 * Executes real cross-schema Pet Permadeath inside `withGlobalUserLock`:
 * - Idempotent via `idempotencyKey` (`idempotencyStore`, `status === 'dead'`, and PG `realm.pet_deployments`).
 * - Preserves ONLY `isSignatureRelicItem` relics + `Ví Bé LT` (`0%` tax, never `locked_pet_wallet_lt`).
 * - Destroys/decrements non-signature items & domains (releasing `1/1` Uniques back to `/roll` pool).
 * - Cleans up `public.user_pet_phap_tuong` & `public.user_loadouts` and deletes/decrements `public.user_pets`.
 * - Constructs `Đài Anh Linh` in `realm.*` and rolls back every public change (checking `{ error }`) on failure.
 */
export async function executeRealPetPermadeath(userId, petDeployRow, killerInfo = {}, deps = {}) {
  const cleanUid = String(userId ?? '').trim();
  if (!cleanUid || !petDeployRow || petDeployRow.pet_id == null) {
    throw makeRealmError('INVALID_PERMADEATH_INPUT', 'userId and petDeployRow.pet_id are required');
  }

  const lockFn = deps?.withGlobalUserLock || withGlobalUserLock;
  return lockFn(cleanUid, async () => {
    const seasonId = String(petDeployRow.season_id || deps?.seasonId || 's1');
    const petId = petDeployRow.pet_id;
    const idempotencyKey = String(deps?.idempotencyKey || `permadeath:${seasonId}:${petId}`);
    const idempotencyStore = deps?.idempotencyStore || null;

    if (petDeployRow.status === 'dead' || (await checkIdempotencySeen(idempotencyStore, idempotencyKey))) {
      return {
        alreadyProcessed: true,
        idempotencyKey,
        userId: cleanUid,
        petId,
        destroyedItemIds: [],
        destroyedDomainIds: [],
        preservedSignatureIds: [],
        refundedWalletLt: 0,
      };
    }

    if (isPgTx(deps?.realmTx)) {
      const dbStatusRes = await deps.realmTx.query(
        `SELECT status FROM realm.pet_deployments WHERE season_id = $1 AND pet_id = $2 LIMIT 1;`,
        [seasonId, Number(petId)],
      );
      if (dbStatusRes?.rows?.[0]?.status === 'dead') {
        return {
          alreadyProcessed: true,
          idempotencyKey,
          userId: cleanUid,
          petId,
          destroyedItemIds: [],
          destroyedDomainIds: [],
          preservedSignatureIds: [],
          refundedWalletLt: 0,
        };
      }
    }

    const publicDb = deps?.publicDb || buildDefaultPublicDbAdapter(deps?.supabase || defaultSupabase, cleanUid);
    const hasPetLookup = typeof publicDb.fetchPetContext === 'function' || typeof publicDb.fetchPetRow === 'function';
    let petCtx = { livePetRow: null, hasSurvivingSameSpecies: false, userLoadouts: [], phapTuongRows: [] };
    if (typeof publicDb.fetchPetContext === 'function') {
      petCtx = (await publicDb.fetchPetContext(petDeployRow, cleanUid)) || petCtx;
    } else if (typeof publicDb.fetchPetRow === 'function') {
      const livePetRow = await publicDb.fetchPetRow(petId, petDeployRow, cleanUid);
      petCtx = { ...petCtx, livePetRow };
    }

    const livePetRow = petCtx?.livePetRow || null;
    const missingLivePet = hasPetLookup && !livePetRow;
    const shouldDeletePetRow = !missingLivePet;
    const isLastPetCopy = !missingLivePet && Number(livePetRow?.quantity ?? 1) <= 1;
    const petSnapshotForRollback = livePetRow ? { ...livePetRow } : { ...petDeployRow };
    const petTypeStr = String(livePetRow?.pet_type ?? petDeployRow.pet_type ?? '');
    const isActivePet = livePetRow ? Boolean(livePetRow.is_active) : Boolean(petDeployRow.is_active);
    const allowSpeciesMatch = isActivePet || !petCtx?.hasSurvivingSameSpecies;

    const usingDefaultAdapter = !deps?.publicDb;
    const rawEquippedItems = typeof publicDb.fetchEquippedItems === 'function'
      ? (await publicDb.fetchEquippedItems(petDeployRow, cleanUid, petCtx)) || []
      : [];
    const equippedItems = (allowSpeciesMatch || usingDefaultAdapter)
      ? rawEquippedItems
      : rawEquippedItems.filter((it) => {
          if (Number(it?.quantity ?? 1) > 1) return true;
          const eq = it?.equipped_to_pet != null ? String(it.equipped_to_pet) : '';
          return eq === String(petId) || (eq !== petTypeStr);
        });

    const equippedDomains = typeof publicDb.fetchEquippedDomains === 'function'
      ? (await publicDb.fetchEquippedDomains(petDeployRow, cleanUid, petCtx)) || []
      : [];

    const walletLt = missingLivePet || !isLastPetCopy
      ? 0
      : Math.max(0, Math.floor(Number(
          hasPetLookup
            ? (livePetRow?.wallet_lt ?? livePetRow?.pet_wallet_lt ?? 0)
            : (petDeployRow.pet_wallet_lt ?? petDeployRow.wallet_lt ?? 0),
        ) || 0));

    const destroyedItemIds = [];
    const exhaustedItemIds = [];
    const destroyedDomainIds = [];
    const exhaustedDomainIds = [];
    const preservedSignatureIds = [];
    let anyUniqueReleased = Boolean(
      isLastPetCopy
      && (livePetRow?.is_unique || petDeployRow.is_unique || PET_BY_TYPE[petTypeStr]?.is_unique),
    );

    const rollbacks = [];
    let shrineResult = null;

    try {
      for (const item of equippedItems) {
        if (!item) continue;
        const itemId = item.item_id ?? item.id;
        const itemSnapshot = { ...item };
        const itemQty = Math.max(1, Math.floor(Number(item.quantity || 1) || 1));
        const isSig = Boolean(item.is_signature || isSignatureRelicItem(item.item_id || item));
        const isItemUnique = resolveCatalogItemUnique(item);
        if (isSig) {
          if (typeof publicDb.returnSignatureToInv === 'function') {
            await publicDb.returnSignatureToInv(item.id, itemSnapshot, {
              petId,
              isActivePet,
              livePetActive: isActivePet,
              survivingActivePetTypes: petCtx?.survivingActivePetTypes,
              allPets: petCtx?.allPets,
            });
            if (typeof publicDb.reEquipSignature === 'function') {
              rollbacks.push({
                label: `reEquipSignature:${item.id}`,
                fn: () => publicDb.reEquipSignature(item.id, itemSnapshot),
              });
            }
          }
          preservedSignatureIds.push(itemId);
        } else {
          const isLastItemCopy = itemQty <= 1;
          const mode = isItemUnique && isLastItemCopy ? 'release_unique' : 'destroy';
          if (isItemUnique && isLastItemCopy) anyUniqueReleased = true;
          if (typeof publicDb.deleteOrReleaseItemRow === 'function') {
            await publicDb.deleteOrReleaseItemRow(item.id, mode, itemSnapshot, {
              petId,
              isActivePet,
              livePetActive: isActivePet,
            });
            if (typeof publicDb.restoreItemRow === 'function') {
              rollbacks.push({
                label: `restoreItemRow:${item.id}`,
                fn: () => publicDb.restoreItemRow(itemSnapshot),
              });
            }
          }
          destroyedItemIds.push(itemId);
          if (isLastItemCopy) exhaustedItemIds.push(itemId);
        }
      }

      for (const dom of equippedDomains) {
        if (!dom) continue;
        const domId = dom.entity_id ?? dom.domain_id ?? dom.sense_id ?? dom.realm_id ?? dom.id;
        const domSnapshot = { ...dom };
        const domQty = Math.max(1, Math.floor(Number(dom.quantity || 1) || 1));
        const isLastDomCopy = domQty <= 1;
        const isDomUnique = resolveCatalogDomainUnique(dom);
        const mode = isDomUnique && isLastDomCopy ? 'release_unique' : 'destroy';
        if (isDomUnique && isLastDomCopy) anyUniqueReleased = true;
        if (typeof publicDb.deleteOrReleaseDomainRow === 'function') {
          await publicDb.deleteOrReleaseDomainRow(dom.id, mode, domSnapshot, {
            petId,
            isActivePet,
            livePetActive: isActivePet,
          });
          if (typeof publicDb.restoreDomainRow === 'function') {
            rollbacks.push({
              label: `restoreDomainRow:${dom.id}`,
              fn: () => publicDb.restoreDomainRow(domSnapshot),
            });
          }
        } else if (typeof publicDb.deleteOrReleaseItemRow === 'function') {
          await publicDb.deleteOrReleaseItemRow(dom.id, mode, domSnapshot, {
            petId,
            isActivePet,
            livePetActive: isActivePet,
          });
          if (typeof publicDb.restoreItemRow === 'function') {
            rollbacks.push({
              label: `restoreDomainAsItem:${dom.id}`,
              fn: () => publicDb.restoreItemRow(domSnapshot),
            });
          }
        }
        destroyedDomainIds.push(domId);
        if (isLastDomCopy) exhaustedDomainIds.push(domId);
      }

      if (typeof publicDb.cleanupPetRelations === 'function') {
        const relSnapshot = await publicDb.cleanupPetRelations({
          petId,
          destroyedItemIds,
          destroyedDomainIds,
          exhaustedItemIds,
          exhaustedDomainIds,
          isLastCopy: missingLivePet ? true : isLastPetCopy,
          petCtx,
        });
        if (relSnapshot && typeof publicDb.restorePetRelations === 'function') {
          rollbacks.push({
            label: `restorePetRelations:${petId}`,
            fn: () => publicDb.restorePetRelations(relSnapshot),
          });
        }
      }

      if (shouldDeletePetRow && typeof publicDb.deletePetRow === 'function') {
        await publicDb.deletePetRow(petId, petSnapshotForRollback);
        if (typeof publicDb.restorePetRow === 'function') {
          rollbacks.push({
            label: `restorePetRow:${petId}`,
            fn: () => publicDb.restorePetRow(petSnapshotForRollback),
          });
        }
      }

      if (walletLt > 0) {
        if (typeof publicDb.refundPetWalletLt === 'function') {
          await publicDb.refundPetWalletLt(cleanUid, walletLt, petSnapshotForRollback);
          if (typeof publicDb.reverseWalletRefund === 'function') {
            rollbacks.push({
              label: `reverseWalletRefund:${cleanUid}`,
              fn: () => publicDb.reverseWalletRefund(cleanUid, walletLt, petSnapshotForRollback),
            });
          }
        } else if (deps?.supabase || (!deps?.publicDb && defaultSupabase)) {
          const sb = deps?.supabase || defaultSupabase;
          const ltRes = await adjustUserLinhThachAtomic(cleanUid, walletLt, { client: sb });
          if (!ltRes?.ok) {
            throw new Error(`refundPetWalletLt failed: ${ltRes?.error || 'UNKNOWN'}`);
          }
          rollbacks.push({
            label: `reverseWalletAtomic:${cleanUid}`,
            fn: () => adjustUserLinhThachAtomic(cleanUid, -walletLt, { client: sb }),
          });
        }
      }

      if (deps?.realmTx) {
        if (typeof deps.realmTx.markHeroShrine === 'function') {
          shrineResult = await deps.realmTx.markHeroShrine({
            userId: cleanUid,
            seasonId,
            petDeployRow,
            killerInfo,
            destroyedItemIds,
            destroyedDomainIds,
            preservedSignatureIds,
            refundedWalletLt: walletLt,
          });
        } else if (isPgTx(deps.realmTx)) {
          shrineResult = await applyRealmPermadeathPg(deps.realmTx, {
            userId: cleanUid,
            seasonId,
            petDeployRow,
            killerInfo,
            destroyedItemIds,
            preservedSignatureIds,
            refundedWalletLt: walletLt,
          });
        }
      }
    } catch (err) {
      const rollbackErrors = [];
      for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
        await execCheckedRollback(rollbacks[i].label, rollbacks[i].fn, rollbackErrors);
      }
      if (rollbackErrors.length > 0 && err && typeof err === 'object') {
        err.rollbackErrors = [
          ...(Array.isArray(err.rollbackErrors) ? err.rollbackErrors : []),
          ...rollbackErrors,
        ];
      }
      throw err;
    }

    await commitIdempotencyKey(idempotencyStore, idempotencyKey);

    try {
      const invalidateInvFn = deps?.invalidateInventoryCache || invalidateInventoryCache;
      await invalidateInvFn(cleanUid);
    } catch {
      // Safe no-op if inventory cache is uninitialized in isolated tests
    }

    if (anyUniqueReleased) {
      try {
        const invalidateFn = deps?.invalidateUniqueOwnersMapCache || invalidateUniqueOwnersMapCache;
        invalidateFn();
      } catch {
        // Safe no-op if wiki cache is uninitialized in isolated tests
      }
    }

    return {
      alreadyProcessed: false,
      idempotencyKey,
      userId: cleanUid,
      petId,
      petType: petTypeStr || null,
      destroyedItemIds,
      destroyedDomainIds,
      preservedSignatureIds,
      refundedWalletLt: walletLt,
      uniqueReleased: anyUniqueReleased,
      shrineResult,
    };
  });
}
