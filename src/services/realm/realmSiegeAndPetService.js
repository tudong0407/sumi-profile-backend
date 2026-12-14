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
import { PET_BY_TYPE, isSignatureRelicItem } from '../../data/catalog.js';
import { CITADEL_LEVELS } from '../../data/v28RealmCatalog.js';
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

  if (!Number.isFinite(distHexes) || distHexes > radarRadius) {
    return {
      alertQueued: false,
      outOfRange: true,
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
      ? `dm_radar_${seasonId}_${marchRow.march_id}`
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

    await tx.query(
      `INSERT INTO realm.dm_outbox (
         outbox_id, season_id, user_id, event_type, payload, status, attempts, created_at, updated_at
       )
       VALUES ($1, $2, $3, 'radar_hostile_march', $4::jsonb, 'pending', 0, $5::timestamptz, $5::timestamptz)
       ON CONFLICT (outbox_id) DO NOTHING;`,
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

  if (isPgTx(tx) && citadel?.citadel_id) {
    await tx.query(
      `UPDATE realm.citadels
       SET buildings_json = COALESCE(buildings_json, '{}'::jsonb) || jsonb_build_object('gates_closed', true),
           updated_at = $1::timestamptz
       WHERE citadel_id = $2;`,
      [nowIso, String(citadel.citadel_id)],
    );
  }

  const rawNearby = Array.isArray(opts?.nearbyStacks)
    ? opts.nearbyStacks
    : (Array.isArray(tx?.friendlyStacks) ? tx.friendlyStacks : []);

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

  const shouldEvacuatePets = citadel?.auto_evacuate_pets !== false && opts?.autoEvacuatePets !== false;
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

function buildDefaultPublicDbAdapter(client, cleanUid) {
  if (!client) {
    throw makeRealmError('PUBLIC_DB_UNAVAILABLE', 'Supabase public client unavailable for Pet permadeath');
  }

  return {
    async fetchEquippedItems(deployRow) {
      const { data, error } = await client
        .from('user_pet_items')
        .select('*')
        .eq('user_id', cleanUid);
      if (error) throw new Error(`fetchEquippedItems failed: ${error.message}`);
      const petIdStr = String(deployRow?.pet_id ?? '');
      const petTypeStr = String(deployRow?.pet_type ?? '');
      return (data || []).filter((it) => {
        const eq = it?.equipped_to_pet != null ? String(it.equipped_to_pet) : '';
        return Boolean(eq && (eq === petIdStr || (petTypeStr && eq === petTypeStr)));
      });
    },
    async fetchEquippedDomains(deployRow) {
      const { data, error } = await client
        .from('user_domains')
        .select('*')
        .eq('user_id', cleanUid);
      if (error) throw new Error(`fetchEquippedDomains failed: ${error.message}`);
      const petIdStr = String(deployRow?.pet_id ?? '');
      const petTypeStr = String(deployRow?.pet_type ?? '');
      return (data || []).filter((dm) => {
        const eq = dm?.equipped_to_pet != null ? String(dm.equipped_to_pet) : '';
        return Boolean(dm?.is_equipped && eq && (eq === petIdStr || (petTypeStr && eq === petTypeStr)));
      });
    },
    async returnSignatureToInv(itemRowId) {
      const { error } = await client
        .from('user_pet_items')
        .update({ equipped_to_pet: null, slot: null })
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
      if (error) throw new Error(`returnSignatureToInv failed: ${error.message}`);
    },
    async reEquipSignature(itemRowId, itemRow) {
      await client
        .from('user_pet_items')
        .update({ equipped_to_pet: itemRow?.equipped_to_pet ?? null, slot: itemRow?.slot ?? null })
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
    },
    async deleteOrReleaseItemRow(itemRowId) {
      const { error } = await client
        .from('user_pet_items')
        .delete()
        .eq('user_id', cleanUid)
        .eq('id', itemRowId);
      if (error) throw new Error(`deleteOrReleaseItemRow failed: ${error.message}`);
    },
    async restoreItemRow(itemRow) {
      await client.from('user_pet_items').insert(itemRow);
    },
    async deleteOrReleaseDomainRow(domRowId) {
      const { error } = await client
        .from('user_domains')
        .delete()
        .eq('user_id', cleanUid)
        .eq('id', domRowId);
      if (error) throw new Error(`deleteOrReleaseDomainRow failed: ${error.message}`);
    },
    async restoreDomainRow(domRow) {
      await client.from('user_domains').insert(domRow);
    },
    async deletePetRow(petId) {
      const { error } = await client
        .from('user_pets')
        .delete()
        .eq('user_id', cleanUid)
        .eq('pet_id', Number(petId));
      if (error) throw new Error(`deletePetRow failed: ${error.message}`);
    },
    async restorePetRow(petRow) {
      await client.from('user_pets').insert(petRow);
    },
    async refundPetWalletLt(uid, amount) {
      const res = await adjustUserLinhThachAtomic(uid, amount, { client });
      if (!res?.ok) throw new Error(`refundPetWalletLt failed: ${res?.error || 'UNKNOWN'}`);
    },
    async reverseWalletRefund(uid, amount) {
      await adjustUserLinhThachAtomic(uid, -amount, { client });
    },
  };
}

async function applyRealmPermadeathPg(tx, { userId, seasonId, petDeployRow, killerInfo, destroyedItemIds, preservedSignatureIds, refundedWalletLt }) {
  const nowIso = new Date().toISOString();
  const petId = Number(petDeployRow?.pet_id);
  const curQ = Math.trunc(Number(petDeployRow?.cur_q ?? petDeployRow?.current_q ?? 0));
  const curR = Math.trunc(Number(petDeployRow?.cur_r ?? petDeployRow?.current_r ?? 0));

  await tx.query(
    `UPDATE realm.pet_deployments
     SET status = 'dead',
         hp_pct = 0,
         confirmed_permadeath = true,
         updated_at = $1::timestamptz
     WHERE season_id = $2 AND pet_id = $3;`,
    [nowIso, seasonId, petId],
  );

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

/**
 * Executes real cross-schema Pet Permadeath inside `withGlobalUserLock`:
 * - Idempotent via `idempotencyKey` (`idempotencyStore` / `status === 'dead'`).
 * - Preserves ONLY `isSignatureRelicItem` relics + `Ví Bé LT` (`0%` tax, never `locked_pet_wallet_lt`).
 * - Destroys all non-signature items & domains (releasing `1/1` Uniques back to `/roll` pool).
 * - Permanently deletes `public.user_pets` row and constructs `Đài Anh Linh` in `realm.*`.
 * - Runs compensating rollbacks in reverse order if ANY downstream mutation throws.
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

    const publicDb = deps?.publicDb || buildDefaultPublicDbAdapter(deps?.supabase || defaultSupabase, cleanUid);
    const equippedItems = typeof publicDb.fetchEquippedItems === 'function'
      ? (await publicDb.fetchEquippedItems(petDeployRow, cleanUid)) || []
      : [];
    const equippedDomains = typeof publicDb.fetchEquippedDomains === 'function'
      ? (await publicDb.fetchEquippedDomains(petDeployRow, cleanUid)) || []
      : [];

    const walletLt = Math.max(0, Math.floor(Number(petDeployRow.pet_wallet_lt ?? petDeployRow.wallet_lt ?? 0) || 0));
    const destroyedItemIds = [];
    const destroyedDomainIds = [];
    const preservedSignatureIds = [];
    let anyUniqueReleased = Boolean(
      petDeployRow.is_unique || PET_BY_TYPE[petDeployRow.pet_type]?.is_unique,
    );

    const rollbacks = [];
    let shrineResult = null;

    try {
      for (const item of equippedItems) {
        if (!item) continue;
        const itemId = item.item_id ?? item.id;
        const isSig = Boolean(item.is_signature || isSignatureRelicItem(item.item_id || item));
        if (isSig) {
          if (typeof publicDb.returnSignatureToInv === 'function') {
            await publicDb.returnSignatureToInv(item.id, item);
            if (typeof publicDb.reEquipSignature === 'function') {
              rollbacks.push(() => publicDb.reEquipSignature(item.id, item));
            }
          }
          preservedSignatureIds.push(itemId);
        } else {
          const mode = item.is_unique ? 'release_unique' : 'destroy';
          if (item.is_unique) anyUniqueReleased = true;
          if (typeof publicDb.deleteOrReleaseItemRow === 'function') {
            await publicDb.deleteOrReleaseItemRow(item.id, mode, item);
            if (typeof publicDb.restoreItemRow === 'function') {
              rollbacks.push(() => publicDb.restoreItemRow(item));
            }
          }
          destroyedItemIds.push(itemId);
        }
      }

      for (const dom of equippedDomains) {
        if (!dom) continue;
        const domId = dom.entity_id ?? dom.domain_id ?? dom.id;
        const mode = dom.is_unique ? 'release_unique' : 'destroy';
        if (dom.is_unique) anyUniqueReleased = true;
        if (typeof publicDb.deleteOrReleaseDomainRow === 'function') {
          await publicDb.deleteOrReleaseDomainRow(dom.id, mode, dom);
          if (typeof publicDb.restoreDomainRow === 'function') {
            rollbacks.push(() => publicDb.restoreDomainRow(dom));
          }
        } else if (typeof publicDb.deleteOrReleaseItemRow === 'function') {
          await publicDb.deleteOrReleaseItemRow(dom.id, mode, dom);
          if (typeof publicDb.restoreItemRow === 'function') {
            rollbacks.push(() => publicDb.restoreItemRow(dom));
          }
        }
        destroyedDomainIds.push(domId);
      }

      if (typeof publicDb.deletePetRow === 'function') {
        await publicDb.deletePetRow(petId, petDeployRow);
        if (typeof publicDb.restorePetRow === 'function') {
          rollbacks.push(() => publicDb.restorePetRow(petDeployRow));
        }
      }

      if (walletLt > 0) {
        if (typeof publicDb.refundPetWalletLt === 'function') {
          await publicDb.refundPetWalletLt(cleanUid, walletLt, petDeployRow);
          if (typeof publicDb.reverseWalletRefund === 'function') {
            rollbacks.push(() => publicDb.reverseWalletRefund(cleanUid, walletLt, petDeployRow));
          }
        } else if (deps?.supabase || defaultSupabase) {
          const sb = deps?.supabase || defaultSupabase;
          const ltRes = await adjustUserLinhThachAtomic(cleanUid, walletLt, { client: sb });
          if (!ltRes?.ok) {
            throw new Error(`refundPetWalletLt failed: ${ltRes?.error || 'UNKNOWN'}`);
          }
          rollbacks.push(() => adjustUserLinhThachAtomic(cleanUid, -walletLt, { client: sb }));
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
      for (let i = rollbacks.length - 1; i >= 0; i -= 1) {
        try {
          await rollbacks[i]();
        } catch {
          // Continue unwinding remaining compensating actions
        }
      }
      throw err;
    }

    await commitIdempotencyKey(idempotencyStore, idempotencyKey);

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
      petType: petDeployRow.pet_type || null,
      destroyedItemIds,
      destroyedDomainIds,
      preservedSignatureIds,
      refundedWalletLt: walletLt,
      uniqueReleased: anyUniqueReleased,
      shrineResult,
    };
  });
}
