/**
 * scripts/backfill_v2_0_tower_milestones.mjs
 *
 * Idempotent retroactive compensation for Ver 2.0 Tower Milestone upgrades:
 * - +1 chaos_essence_shard (Tinh Hoa Hỗn Độn) for each cleared 100F milestone in [100, 200, 300, 400, 500]
 * - +1 evo_crystal (Hồng Mông Tiến Hóa Tinh) for users who already cleared F400 (tower_floor >= 400)
 *
 * Default: --dry-run (read-only audit). Pass --apply to execute DB transaction + markers.
 */

import pg from 'pg';
import 'dotenv/config';
import { supabase } from '../src/config/supabase.js';

const { Client } = pg;
export const TOWER_CHAOS_MILESTONES = [100, 200, 300, 400, 500];
export const TOWER_EVO_MILESTONE = 400;

function resolveConnectionCandidates() {
  if (process.env.DATABASE_URL) return [process.env.DATABASE_URL];
  if (process.env.SUPABASE_DB_PASSWORD && process.env.SUPABASE_PROJECT_REF) {
    const pw = encodeURIComponent(process.env.SUPABASE_DB_PASSWORD);
    const ref = process.env.SUPABASE_PROJECT_REF;
    return [
      `postgresql://postgres.${ref}:${pw}@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres`,
      `postgresql://postgres:${pw}@db.${ref}.supabase.co:5432/postgres`,
    ];
  }
  return [];
}

async function connectPgOrNull() {
  const urls = resolveConnectionCandidates();
  if (urls.length === 0) return null;
  for (const url of urls) {
    const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    try {
      await client.connect();
      return client;
    } catch {
      try { await client.end(); } catch {}
    }
  }
  return null;
}

function buildPlan(users, markerKeys) {
  const markerSet = new Set(markerKeys);
  const plan = [];
  let totalChaosToGrant = 0;
  let totalEvoToGrant = 0;

  for (const row of users) {
    const floor = Number(row.tower_floor || 0);
    const pendingChaosFloors = TOWER_CHAOS_MILESTONES.filter(
      (m) => floor >= m && !markerSet.has(`v20_tower_backfill_chaos:${row.user_id}:F${m}`),
    );
    const pendingEvo = floor >= TOWER_EVO_MILESTONE && !markerSet.has(`v20_tower_backfill_evo:${row.user_id}:F400`) ? 1 : 0;
    if (pendingChaosFloors.length > 0 || pendingEvo > 0) {
      totalChaosToGrant += pendingChaosFloors.length;
      totalEvoToGrant += pendingEvo;
      plan.push({
        user_id: row.user_id,
        username: row.username || row.user_id,
        tower_floor: floor,
        chaos_shards_delta: pendingChaosFloors.length,
        evo_crystals_delta: pendingEvo,
        chaos_floors: pendingChaosFloors,
      });
    }
  }
  return { plan, totalChaosToGrant, totalEvoToGrant };
}

async function runViaSupabaseRest(apply) {
  if (!supabase) {
    throw new Error('Missing both DATABASE_URL/PG env and Supabase REST client');
  }
  const { data: qRows, error: qErr } = await supabase
    .from('user_quests')
    .select('user_id, tower_floor')
    .gte('tower_floor', 100)
    .order('tower_floor', { ascending: false });
  if (qErr) throw new Error(`user_quests query failed: ${qErr.message}`);

  const uids = (qRows || []).map((r) => r.user_id);
  const nameMap = new Map();
  if (uids.length > 0) {
    const { data: uRows } = await supabase.from('users').select('user_id, username').in('user_id', uids);
    for (const u of uRows || []) nameMap.set(u.user_id, u.username || u.user_id);
  }
  const users = (qRows || []).map((r) => ({
    user_id: r.user_id,
    username: nameMap.get(r.user_id) || r.user_id,
    tower_floor: Number(r.tower_floor || 0),
  }));

  const { data: mRows, error: mErr } = await supabase
    .from('v17_migration_markers')
    .select('marker_key')
    .like('marker_key', 'v20_tower_backfill_%');
  if (mErr) throw new Error(`v17_migration_markers query failed: ${mErr.message}`);

  const { plan, totalChaosToGrant, totalEvoToGrant } = buildPlan(users, (mRows || []).map((r) => r.marker_key));
  if (!apply) {
    return {
      mode: 'dry-run',
      transport: 'supabase-rest',
      eligibleUsersTotal: users.length,
      pendingUsers: plan.length,
      totalChaosToGrant,
      totalEvoToGrant,
      plan,
    };
  }

  let appliedUsers = 0;
  let appliedChaos = 0;
  let appliedEvo = 0;
  const nowIso = new Date().toISOString();

  for (const item of plan) {
    let userChaos = 0;
    for (const m of item.chaos_floors) {
      const mk = `v20_tower_backfill_chaos:${item.user_id}:F${m}`;
      const { error } = await supabase
        .from('v17_migration_markers')
        .insert({ marker_key: mk, note: `Ver 2.0 Tower F${m} +1 chaos_essence_shard backfill (floor=${item.tower_floor})` });
      if (!error) userChaos += 1;
    }
    let userEvo = 0;
    if (item.evo_crystals_delta > 0) {
      const mkEvo = `v20_tower_backfill_evo:${item.user_id}:F400`;
      const { error } = await supabase
        .from('v17_migration_markers')
        .insert({ marker_key: mkEvo, note: `Ver 2.0 Tower F400 +1 evo_crystal backfill (floor=${item.tower_floor})` });
      if (!error) userEvo = 1;
    }
    const grantItem = async (itemId, delta) => {
      if (delta <= 0) return;
      const { data: cur } = await supabase
        .from('user_inventory')
        .select('quantity')
        .eq('user_id', item.user_id)
        .eq('item_id', itemId)
        .maybeSingle();
      const nextQty = Number(cur?.quantity || 0) + delta;
      const { error: uErr } = await supabase
        .from('user_inventory')
        .upsert(
          { user_id: item.user_id, item_id: itemId, item_category: 'consumable', quantity: nextQty, updated_at: nowIso },
          { onConflict: 'user_id,item_id' },
        );
      if (uErr) throw new Error(`user_inventory upsert ${itemId} for ${item.user_id} failed: ${uErr.message}`);
    };
    await grantItem('chaos_essence_shard', userChaos);
    await grantItem('evo_crystal', userEvo);
    if (userChaos > 0 || userEvo > 0) {
      appliedUsers += 1;
      appliedChaos += userChaos;
      appliedEvo += userEvo;
    }
  }

  return {
    mode: 'apply',
    transport: 'supabase-rest',
    eligibleUsersTotal: users.length,
    appliedUsers,
    totalChaosGranted: appliedChaos,
    totalEvoGranted: appliedEvo,
  };
}

export async function runTowerBackfill({ apply = false } = {}) {
  const client = await connectPgOrNull();
  if (!client) {
    return runViaSupabaseRest(apply);
  }
  try {
    const { rows: users } = await client.query(`
      SELECT q.user_id, COALESCE(u.username, q.user_id) AS username, q.tower_floor
      FROM public.user_quests q
      LEFT JOIN public.users u ON u.user_id = q.user_id
      WHERE q.tower_floor >= 100
      ORDER BY q.tower_floor DESC, q.user_id ASC
    `);
    const { rows: existingMarkers } = await client.query(`
      SELECT marker_key FROM public.v17_migration_markers
      WHERE marker_key LIKE 'v20_tower_backfill_%'
    `);
    const { plan, totalChaosToGrant, totalEvoToGrant } = buildPlan(users, existingMarkers.map((r) => r.marker_key));

    if (!apply) {
      return {
        mode: 'dry-run',
        transport: 'pg',
        eligibleUsersTotal: users.length,
        pendingUsers: plan.length,
        totalChaosToGrant,
        totalEvoToGrant,
        plan,
      };
    }

    let appliedUsers = 0;
    let appliedChaos = 0;
    let appliedEvo = 0;
    await client.query('BEGIN');
    try {
      for (const item of plan) {
        let userChaos = 0;
        for (const m of item.chaos_floors) {
          const mk = `v20_tower_backfill_chaos:${item.user_id}:F${m}`;
          const res = await client.query(
            `INSERT INTO public.v17_migration_markers (marker_key, note)
             VALUES ($1, $2) ON CONFLICT (marker_key) DO NOTHING RETURNING marker_key`,
            [mk, `Ver 2.0 Tower F${m} +1 chaos_essence_shard backfill (floor=${item.tower_floor})`],
          );
          if (res.rowCount > 0) userChaos += 1;
        }
        let userEvo = 0;
        if (item.evo_crystals_delta > 0) {
          const mkEvo = `v20_tower_backfill_evo:${item.user_id}:F400`;
          const resEvo = await client.query(
            `INSERT INTO public.v17_migration_markers (marker_key, note)
             VALUES ($1, $2) ON CONFLICT (marker_key) DO NOTHING RETURNING marker_key`,
            [mkEvo, `Ver 2.0 Tower F400 +1 evo_crystal backfill (floor=${item.tower_floor})`],
          );
          if (resEvo.rowCount > 0) userEvo = 1;
        }
        if (userChaos > 0) {
          await client.query(
            `INSERT INTO public.user_inventory (user_id, item_id, item_category, quantity, updated_at)
             VALUES ($1, 'chaos_essence_shard', 'consumable', $2, NOW())
             ON CONFLICT (user_id, item_id)
             DO UPDATE SET quantity = public.user_inventory.quantity + EXCLUDED.quantity, updated_at = NOW()`,
            [item.user_id, userChaos],
          );
        }
        if (userEvo > 0) {
          await client.query(
            `INSERT INTO public.user_inventory (user_id, item_id, item_category, quantity, updated_at)
             VALUES ($1, 'evo_crystal', 'consumable', $2, NOW())
             ON CONFLICT (user_id, item_id)
             DO UPDATE SET quantity = public.user_inventory.quantity + EXCLUDED.quantity, updated_at = NOW()`,
            [item.user_id, userEvo],
          );
        }
        if (userChaos > 0 || userEvo > 0) {
          appliedUsers += 1;
          appliedChaos += userChaos;
          appliedEvo += userEvo;
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }

    return {
      mode: 'apply',
      transport: 'pg',
      eligibleUsersTotal: users.length,
      appliedUsers,
      totalChaosGranted: appliedChaos,
      totalEvoGranted: appliedEvo,
    };
  } finally {
    await client.end();
  }
}

const isCli = process.argv[1] && process.argv[1].endsWith('backfill_v2_0_tower_milestones.mjs');
if (isCli) {
  const apply = process.argv.includes('--apply');
  runTowerBackfill({ apply })
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('[backfill_v2_0_tower_milestones] Failed:', err?.message || err);
      process.exit(1);
    });
}
