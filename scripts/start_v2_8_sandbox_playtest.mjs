/**
 * scripts/start_v2_8_sandbox_playtest.mjs
 *
 * 100% Isolated Local Sandbox Server for Multi-Agent Playtest of « Vạn Giới Chinh Đồ » (Ver 2.8).
 * - Uses PostgreSQL schema `realm_sandbox.*` on local TUF PG with ZERO sync triggers
 *   (`0` rows ever enter `realm.realm_sync_log` or `public.sumi_sync_log`).
 * - Redirects all `public.users`, `public.user_pets`, `public.user_items` calls into
 *   `realm_sandbox.mock_*` tables (0% touch to live `public.*` or `realm.*`).
 * - Serves `sumi-realm/` static frontend + `/api/realm/*` + `/api/realm/sandbox/*` on `http://127.0.0.1:3888`.
 *
 * Usage:
 *   node scripts/start_v2_8_sandbox_playtest.mjs --reset
 *   node scripts/start_v2_8_sandbox_playtest.mjs --reset --smoke-test
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import pg from 'pg';
import 'dotenv/config';

import { buildV28RealmSchemaStatements } from './migrate_v2_8_realm_schema.mjs';
import { resolveRealmPgUrl } from '../src/services/realm/realmDbService.js';
import { mountRealmRoutes } from '../src/services/realm/realmGatewayMiddleware.js';
import { placeCitadel } from '../src/services/realm/realmCitadelService.js';
import { getSeasonAndDaylightState } from '../src/services/realm/realmLogisticsEngine.js';
import { unwrapPlayerMeta } from '../src/services/realm/realmBridgeAndShopService.js';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const REALM_STATIC_DIR = path.join(PROJECT_ROOT, 'sumi-realm');
const REALM_ASSETS_DIR = path.join(PROJECT_ROOT, 'assets', 'realm');

export const SANDBOX_SCHEMA = 'realm_sandbox';
export const DEFAULT_SANDBOX_PORT = 3888;

export const SANDBOX_AGENTS_MAP = Object.freeze({
  ong_1: Object.freeze({
    agentKey: 'ong_1',
    userId: '100000000000000001',
    username: 'ong_1_thuong_gia',
    globalName: 'Ong 1 • Thương Gia',
    role: 'player',
  }),
  ong_2: Object.freeze({
    agentKey: 'ong_2',
    userId: '100000000000000002',
    username: 'ong_2_ba_chu',
    globalName: 'Ong 2 • Bá Chủ',
    role: 'player',
  }),
  ong_3: Object.freeze({
    agentKey: 'ong_3',
    userId: '100000000000000003',
    username: 'ong_3_me_cung',
    globalName: 'Ong 3 • Mê Cung',
    role: 'player',
  }),
  ong_4: Object.freeze({
    agentKey: 'ong_4',
    userId: '100000000000000004',
    username: 'ong_4_than_thu',
    globalName: 'Ong 4 • Thần Thú',
    role: 'player',
  }),
  ong_5: Object.freeze({
    agentKey: 'ong_5',
    userId: '100000000000000005',
    username: 'ong_5_hau_can',
    globalName: 'Ong 5 • Hậu Cần',
    role: 'player',
  }),
  ong_6: Object.freeze({
    agentKey: 'ong_6',
    userId: '100000000000000006',
    username: 'ong_6_kham_pha',
    globalName: 'Ong 6 • Khám Phá',
    role: 'player',
  }),
  bot_1: Object.freeze({
    agentKey: 'bot_1',
    userId: '200000000000000001',
    username: 'bot_huyet_lang',
    globalName: 'Huyết Lang Vương',
    role: 'bot',
    seedCoords: { q: 268, r: 548 },
    seedLevel: 3,
    seedTl: 28000,
    seedArmy: { infantry: 50, cavalry: 30, archer: 20, worker: 20 },
  }),
  bot_2: Object.freeze({
    agentKey: 'bot_2',
    userId: '200000000000000002',
    username: 'bot_thiet_lo',
    globalName: 'Thiết Lô Bá Chủ',
    role: 'bot',
    seedCoords: { q: 342, r: 316 },
    seedLevel: 4,
    seedTl: 42000,
    seedArmy: { shield: 60, infantry: 50, archer: 30, worker: 30 },
  }),
  bot_3: Object.freeze({
    agentKey: 'bot_3',
    userId: '200000000000000003',
    username: 'bot_vinh_da',
    globalName: 'Vĩnh Dạ Ma Quân',
    role: 'bot',
    seedCoords: { q: 628, r: 705 },
    seedLevel: 5,
    seedTl: 65000,
    seedArmy: { cavalry: 70, mage: 50, shield: 50, archer: 30, worker: 30 },
  }),
});

export function rewriteSqlForSandbox(sql) {
  if (typeof sql !== 'string') return sql;
  const rewritten = sql
    .replace(/\brealm\./g, `${SANDBOX_SCHEMA}.`)
    .replace(/\bpublic\.users\b/g, `${SANDBOX_SCHEMA}.mock_users`)
    .replace(/\bpublic\.user_pets\b/g, `${SANDBOX_SCHEMA}.mock_user_pets`)
    .replace(/\bpublic\.user_items\b/g, `${SANDBOX_SCHEMA}.mock_user_items`);
  if (/\b(public|realm)\./.test(rewritten)) {
    const err = new Error(`SANDBOX_LIVE_SCHEMA_GUARD: forbidden live schema reference in query: ${rewritten.slice(0, 160)}`);
    err.code = 'SANDBOX_LIVE_SCHEMA_GUARD';
    throw err;
  }
  return rewritten;
}

export function createSandboxPgPool(rawPool) {
  const wrapClient = (client) => ({
    query(text, params) {
      return client.query(rewriteSqlForSandbox(text), params);
    },
    release() {
      return client.release();
    },
  });

  return {
    query(text, params) {
      return rawPool.query(rewriteSqlForSandbox(text), params);
    },
    async connect() {
      const client = await rawPool.connect();
      return wrapClient(client);
    },
    end() {
      return rawPool.end();
    },
  };
}

function buildSandboxSchemaDdl() {
  const baseStmts = buildV28RealmSchemaStatements('tuf');
  const filtered = [];
  for (const stmt of baseStmts) {
    // Strip sync triggers, sync log tables, and sync RPC functions so 0 sync rows ever fire
    if (/realm_sync|fn_realm_capture_sync_change|rpc_realm_/i.test(stmt)) continue;
    filtered.push(stmt.replace(/\brealm\./g, `${SANDBOX_SCHEMA}.`).replace(/CREATE SCHEMA IF NOT EXISTS realm;/i, `CREATE SCHEMA IF NOT EXISTS ${SANDBOX_SCHEMA};`));
  }

  filtered.push(
    `CREATE TABLE IF NOT EXISTS ${SANDBOX_SCHEMA}.mock_users (
      user_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      global_name TEXT,
      linh_thach BIGINT NOT NULL DEFAULT 100000 CHECK (linh_thach >= 0),
      level INTEGER NOT NULL DEFAULT 80,
      meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE TABLE IF NOT EXISTS ${SANDBOX_SCHEMA}.mock_user_pets (
      id BIGINT PRIMARY KEY,
      user_id TEXT NOT NULL,
      pet_type TEXT NOT NULL,
      nickname TEXT NOT NULL,
      rarity TEXT NOT NULL DEFAULT 'mythic',
      is_unique BOOLEAN NOT NULL DEFAULT FALSE,
      is_evolved BOOLEAN NOT NULL DEFAULT FALSE,
      is_hon_nguyen BOOLEAN NOT NULL DEFAULT FALSE,
      wallet_lt BIGINT NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 100,
      stars INTEGER NOT NULL DEFAULT 10,
      quantity INTEGER NOT NULL DEFAULT 1,
      is_active BOOLEAN NOT NULL DEFAULT FALSE
    );`,
    `CREATE TABLE IF NOT EXISTS ${SANDBOX_SCHEMA}.mock_user_items (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      name TEXT,
      category TEXT DEFAULT 'weapon',
      equipped_to_pet TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      is_unique BOOLEAN NOT NULL DEFAULT FALSE,
      is_signature BOOLEAN NOT NULL DEFAULT FALSE
    );`,
    `CREATE TABLE IF NOT EXISTS ${SANDBOX_SCHEMA}.sandbox_board (
      msg_id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      stage_label TEXT NOT NULL DEFAULT 'Stage 1',
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
  );

  return filtered;
}

export async function resetAndSeedSandboxSchema(rawPool) {
  const client = await rawPool.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS ${SANDBOX_SCHEMA} CASCADE;`);
    const stmts = buildSandboxSchemaDdl();
    for (const s of stmts) {
      await client.query(s);
    }

    // Seed mock users + 5 rich Pets each (Hồn Nguyên, Chân Thần, Tối Thượng, Thần Thoại) + Chân Thần & Cứu Cực items
    let petIdCounter = 9001;
    const petTemplates = [
      {
        pet_type: 'cuu_vi_hong_ho',
        nickname: 'Hồng Liên Hồ Đế',
        rarity: 'mythic',
        is_unique: true,
        is_evolved: true,
        is_hon_nguyen: true,
        wallet_lt: 45000,
        is_active: true,
        weaponId: 'weapon_chan_than_9',
        weaponName: 'Thiên Hỏa Kiếm (Chân Thần)',
        sigId: 'sig_cuu_vi_hong_ho_weapon',
        sigName: 'Hồng Liên Trấn (Cứu Cực)',
      },
      {
        pet_type: 'vinh_da_elf',
        nickname: 'Vĩnh Dạ Tinh Linh',
        rarity: 'mythic',
        is_unique: true,
        is_evolved: true,
        is_hon_nguyen: false,
        wallet_lt: 22000,
        is_active: false,
        weaponId: 'weapon_vinh_da_chan_than',
        weaponName: 'U Ảnh Nguyệt Đao (Chân Thần)',
        sigId: 'sig_vinh_da_elf_bow',
        sigName: 'Vĩnh Dạ Tinh Linh Ma Cung (Cứu Cực)',
      },
      {
        pet_type: 'hoang_tuyen_elf',
        nickname: 'Hoàng Tuyền Minh Hậu',
        rarity: 'mythic',
        is_unique: true,
        is_evolved: false,
        is_hon_nguyen: false,
        wallet_lt: 15000,
        is_active: false,
        weaponId: 'weapon_hoang_tuyen_chan_than',
        weaponName: 'Minh Hà Phán Quan Bút (Chân Thần)',
        sigId: 'sig_hoang_tuyen_elf_scythe',
        sigName: 'Hoàng Tuyền Đoạt Mệnh Đế Liêm (Cứu Cực)',
      },
      {
        pet_type: 'bach_trach',
        nickname: 'Bạch Trạch Thần Thú',
        rarity: 'mythic',
        is_unique: false,
        is_evolved: false,
        is_hon_nguyen: false,
        wallet_lt: 9000,
        is_active: false,
        weaponId: 'weapon_bach_trach_chan_than',
        weaponName: 'Thái Cổ Ngọc Giản (Chân Thần)',
        sigId: 'sig_bach_trach_tome',
        sigName: 'Bạch Trạch Thiên Cơ Đồ Giám (Cứu Cực)',
      },
      {
        pet_type: 'bang_phuong',
        nickname: 'Băng Phượng Linh Tôn',
        rarity: 'mythic',
        is_unique: false,
        is_evolved: false,
        is_hon_nguyen: false,
        wallet_lt: 6500,
        is_active: false,
        weaponId: 'weapon_bang_phuong_chan_than',
        weaponName: 'Hàn Băng Lưu Ly Trượng (Chân Thần)',
        sigId: 'sig_bang_phuong_plume',
        sigName: 'Băng Phượng Tuyệt Thế Hàn Vũ (Cứu Cực)',
      },
    ];

    for (const agent of Object.values(SANDBOX_AGENTS_MAP)) {
      await client.query(
        `INSERT INTO ${SANDBOX_SCHEMA}.mock_users (user_id, username, global_name, linh_thach, level)
         VALUES ($1, $2, $3, 100000, 85)
         ON CONFLICT (user_id) DO NOTHING;`,
        [agent.userId, agent.username, agent.globalName],
      );

      for (const tpl of petTemplates) {
        const pid = petIdCounter;
        petIdCounter += 1;
        await client.query(
          `INSERT INTO ${SANDBOX_SCHEMA}.mock_user_pets
             (id, user_id, pet_type, nickname, rarity, is_unique, is_evolved, is_hon_nguyen, wallet_lt, level, stars, quantity, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 100, 10, 1, $10);`,
          [pid, agent.userId, tpl.pet_type, tpl.nickname, tpl.rarity, tpl.is_unique, tpl.is_evolved, tpl.is_hon_nguyen, tpl.wallet_lt, tpl.is_active],
        );
        // Equip 1 unique Chan Than weapon (destroyed at death) + 1 unique Cuu Cuc signature relic (preserved safe at death)
        await client.query(
          `INSERT INTO ${SANDBOX_SCHEMA}.mock_user_items (user_id, item_id, name, category, equipped_to_pet, quantity, is_unique, is_signature)
           VALUES
             ($1, $3, $4, 'weapon', $2, 1, FALSE, FALSE),
             ($1, $5, $6, 'signature', $2, 1, TRUE, TRUE);`,
          [agent.userId, String(pid), tpl.weaponId, tpl.weaponName, tpl.sigId, tpl.sigName],
        );
      }
    }

    // Seed 3 Rival/Partner Bot Citadels so the 3 Playtest Agents immediately have live neighbors!
    const sandboxPool = createSandboxPgPool(rawPool);
    const botTx = await sandboxPool.connect();
    try {
      await botTx.query('BEGIN');
      for (const agent of Object.values(SANDBOX_AGENTS_MAP)) {
        if (agent.role !== 'bot') continue;
        const placed = await placeCitadel(botTx, agent.userId, agent.seedCoords.q, agent.seedCoords.r, {
          seasonId: 'season_1',
          name: agent.globalName,
          ownerName: agent.globalName,
        });
        const playerId = `season_1:${agent.userId}`;
        // Expire bot newbie shield so Ong 2 can test Stage 3 PvP siege & vassalage right away
        await botTx.query(
          `UPDATE realm.players
           SET tri_linh = $1, newbie_shield_until = NOW() - INTERVAL '1 day',
               meta = COALESCE(meta, '{}'::jsonb) || '{"discord_age_days":90,"bot_age_days":45,"active_days_this_week":6,"non_bridgeable_tl":0}'::jsonb
           WHERE player_id = $2;`,
          [agent.seedTl, playerId],
        );
        await botTx.query(
          `UPDATE realm.citadels SET level = $1, def_power = $2 WHERE citadel_id = $3;`,
          [agent.seedLevel, 300 + (agent.seedLevel - 1) * 75, placed.citadel_id],
        );
        for (const [ut, cnt] of Object.entries(agent.seedArmy)) {
          await botTx.query(
            `INSERT INTO realm.army_units (unit_stack_id, season_id, player_id, citadel_id, unit_type, count, wounded, train_level)
             VALUES ($1, 'season_1', $2, $3, $4, $5, 0, 1)
             ON CONFLICT (citadel_id, unit_type) DO UPDATE SET count = EXCLUDED.count;`,
            [`stack_${placed.citadel_id}_${ut}`, playerId, placed.citadel_id, ut, cnt],
          );
        }
      }
      // Also mark Ong 1..3 activity seal passed once they found citadels (via helper on first check)
      await botTx.query(
        `INSERT INTO ${SANDBOX_SCHEMA}.sandbox_board (msg_id, sender_id, sender_name, stage_label, text)
         VALUES
           ('seed_1', 'bot_1', 'Huyết Lang Vương', 'Stage 1', 'Lang Trại Thành đang thu mua Thịt Muối & Lương Khô giá 1.5x–1.7x. Hoan nghênh thương nhân!'),
           ('seed_2', 'bot_2', 'Thiết Lô Bá Chủ', 'Stage 1', 'Hoàng Thổ Cao Nguyên nhiều quặng sắt đồng — ai dám sang công thành ở Stage 3 cứ thử sức!');`,
      );
      await botTx.query('COMMIT');
    } catch (err) {
      await botTx.query('ROLLBACK');
      throw err;
    } finally {
      botTx.release();
    }
  } finally {
    client.release();
  }
}

export function createSandboxPublicDbAdapter(sandboxPool) {
  return {
    async fetchPetContext(deployRow, cleanUid) {
      const petRes = await sandboxPool.query(
        `SELECT * FROM realm_sandbox.mock_user_pets WHERE user_id = $1 AND id = $2 LIMIT 1;`,
        [cleanUid, Number(deployRow.pet_id)],
      );
      const livePetRow = petRes?.rows?.[0] || null;
      return {
        livePetRow,
        hasSurvivingSameSpecies: false,
        userLoadouts: [],
        phapTuongRows: [],
      };
    },
    async fetchEquippedItems(deployRow, cleanUid) {
      const res = await sandboxPool.query(
        `SELECT * FROM realm_sandbox.mock_user_items WHERE user_id = $1 AND equipped_to_pet = $2;`,
        [cleanUid, String(deployRow.pet_id)],
      );
      return res?.rows || [];
    },
    async fetchEquippedDomains() {
      return [];
    },
    async returnSignatureToInv(rowId) {
      await sandboxPool.query(
        `UPDATE realm_sandbox.mock_user_items SET equipped_to_pet = NULL WHERE id = $1;`,
        [rowId],
      );
    },
    async reEquipSignature(rowId, itemSnap) {
      await sandboxPool.query(
        `UPDATE realm_sandbox.mock_user_items SET equipped_to_pet = $2 WHERE id = $1;`,
        [rowId, itemSnap?.equipped_to_pet ?? null],
      );
    },
    async restoreItemRow(snap) {
      await sandboxPool.query(
        `INSERT INTO realm_sandbox.mock_user_items (id, user_id, item_id, name, category, equipped_to_pet, quantity, is_unique, is_signature)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET equipped_to_pet = EXCLUDED.equipped_to_pet, quantity = EXCLUDED.quantity;`,
        [snap.id, snap.user_id, snap.item_id, snap.name, snap.category, snap.equipped_to_pet, snap.quantity, snap.is_unique, snap.is_signature],
      );
    },
    async deleteOrReleaseItemRow(rowId) {
      await sandboxPool.query(
        `DELETE FROM realm_sandbox.mock_user_items WHERE id = $1;`,
        [rowId],
      );
    },
    async deletePetRow(petId, petSnapOrUid) {
      const uid = (petSnapOrUid && typeof petSnapOrUid === 'object')
        ? String(petSnapOrUid.user_id || '')
        : String(petSnapOrUid || '');
      if (uid) {
        await sandboxPool.query(
          `DELETE FROM realm_sandbox.mock_user_pets WHERE id = $1 AND user_id = $2;`,
          [Number(petId), uid],
        );
      } else {
        await sandboxPool.query(
          `DELETE FROM realm_sandbox.mock_user_pets WHERE id = $1;`,
          [Number(petId)],
        );
      }
    },
    async restorePetRow(snap) {
      await sandboxPool.query(
        `INSERT INTO realm_sandbox.mock_user_pets
           (id, user_id, pet_type, nickname, rarity, is_unique, is_evolved, is_hon_nguyen, wallet_lt, level, stars, quantity, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO NOTHING;`,
        [snap.id, snap.user_id, snap.pet_type, snap.nickname, snap.rarity, snap.is_unique, snap.is_evolved, snap.is_hon_nguyen, snap.wallet_lt, snap.level, snap.stars, snap.quantity, snap.is_active],
      );
    },
    async refundPetWalletLt(cleanUid, amount) {
      await sandboxPool.query(
        `UPDATE realm_sandbox.mock_users SET linh_thach = linh_thach + $1, updated_at = NOW() WHERE user_id = $2;`,
        [Math.max(0, Math.floor(Number(amount || 0))), cleanUid],
      );
      return { ok: true };
    },
    async reverseWalletRefund(cleanUid, amount) {
      await sandboxPool.query(
        `UPDATE realm_sandbox.mock_users SET linh_thach = GREATEST(0, linh_thach - $1), updated_at = NOW() WHERE user_id = $2;`,
        [Math.max(0, Math.floor(Number(amount || 0))), cleanUid],
      );
      return { ok: true };
    },
  };
}

function signSandboxEdgeHeaders(agent, secret) {
  const ts = String(Date.now());
  const payload = `${agent.userId}:${ts}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    'x-sumi-wiki-user-id': agent.userId,
    'x-sumi-wiki-username': agent.username,
    'x-sumi-wiki-global-name': encodeURIComponent(agent.globalName),
    'x-sumi-wiki-auth-ts': ts,
    'x-sumi-wiki-auth-sig': sig,
  };
}

export async function createSandboxApp({ rawPool, reset = false } = {}) {
  if (reset) {
    await resetAndSeedSandboxSchema(rawPool);
  }
  const sandboxPool = createSandboxPgPool(rawPool);
  const publicDbAdapter = createSandboxPublicDbAdapter(sandboxPool);
  const edgeSecret = crypto.randomBytes(24).toString('hex');

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const resolveAgentFromReq = (req) => {
    const rawKey = String(req.headers['x-sandbox-agent'] || req.query?.sandbox_agent || 'ong_1').trim().toLowerCase();
    return SANDBOX_AGENTS_MAP[rawKey] || SANDBOX_AGENTS_MAP.ong_1;
  };

  let cachedWorldOffsetMs = 0;
  const syncWorldOffsetFromDb = async () => {
    const r = await sandboxPool.query(`SELECT config_json FROM realm.seasons WHERE status = 'active' LIMIT 1;`);
    cachedWorldOffsetMs = Math.floor(Number(r?.rows?.[0]?.config_json?.sandbox_world_offset_ms || 0));
    return cachedWorldOffsetMs;
  };
  await syncWorldOffsetFromDb();

  // Mock Discord OAuth2 session endpoint (per-tab via X-Sandbox-Agent)
  app.get('/api/auth/discord/session', (req, res) => {
    const agent = resolveAgentFromReq(req);
    return res.status(200).json({
      ok: true,
      configured: true,
      authenticated: true,
      sandbox: true,
      user: {
        id: agent.userId,
        username: agent.username,
        global_name: agent.globalName,
        avatar: null,
      },
    });
  });

  app.post('/api/auth/discord/logout', (_req, res) => res.status(200).json({ ok: true }));

  // Auto-inject verified HMAC headers on /api/realm/* for the tab's sandbox agent
  app.use('/api/realm', (req, _res, next) => {
    const agent = resolveAgentFromReq(req);
    const signed = signSandboxEdgeHeaders(agent, edgeSecret);
    Object.assign(req.headers, signed);
    req.sandboxAgent = agent;
    next();
  });

  // Ensure player activity seal is passed in Sandbox so Ong 1 can test full Bridge caps
  app.use('/api/realm/bridge', async (req, _res, next) => {
    try {
      const agent = resolveAgentFromReq(req);
      await sandboxPool.query(
        `UPDATE realm.players
         SET econ_tier = CASE WHEN econ_tier = 'casual' THEN 'midgame' ELSE econ_tier END,
             meta = COALESCE(meta, '{}'::jsonb) || '{"discord_age_days":90,"bot_age_days":45,"active_days_this_week":6}'::jsonb
         WHERE user_id = $1;`,
        [agent.userId],
      );
    } catch {
      // Non-fatal
    }
    next();
  });

  // Sandbox Per-Agent Time-Warp (`POST /api/realm/sandbox/warp-self`)
  app.post('/api/realm/sandbox/warp-self', async (req, res) => {
    const agent = resolveAgentFromReq(req);
    const body = req.body || {};
    const finishAll = Boolean(body.finishAll);
    const minutes = Math.max(0, Math.min(10080, Number(body.minutes || 0)));
    const shiftMs = finishAll ? 24 * 3_600_000 : Math.round(minutes * 60_000);
    const clearCooldowns = Boolean(body.clearCooldowns);
    const clearShield = Boolean(body.clearShield);
    const playerId = `season_1:${agent.userId}`;
    const nowMs = Date.now() + cachedWorldOffsetMs;
    const pastIso = new Date(nowMs - 60_000).toISOString();

    const client = await sandboxPool.connect();
    try {
      await client.query('BEGIN');
      if (shiftMs > 0) {
        const shiftSec = Math.ceil(shiftMs / 1000);
        const activeMRes = await client.query(
          `SELECT march_id, started_at, eta_at, cargo_json
           FROM realm.marches
           WHERE player_id = $1 AND status IN ('marching', 'returning', 'retreating', 'camping')
           FOR UPDATE;`,
          [playerId],
        );
        for (const mRow of (activeMRes?.rows || [])) {
          const nextStartedIso = mRow.started_at
            ? new Date(Date.parse(mRow.started_at) - shiftMs).toISOString()
            : new Date(nowMs - shiftMs).toISOString();
          const nextEtaIso = mRow.eta_at
            ? new Date(Date.parse(mRow.eta_at) - shiftMs).toISOString()
            : new Date(nowMs - 1000).toISOString();
          const nextCargo = (mRow.cargo_json && typeof mRow.cargo_json === 'object') ? { ...mRow.cargo_json } : {};
          if (nextCargo.suppliesStartedAt && Number.isFinite(Date.parse(nextCargo.suppliesStartedAt))) {
            nextCargo.suppliesStartedAt = new Date(Date.parse(nextCargo.suppliesStartedAt) - shiftMs).toISOString();
          }
          if (nextCargo.lastSettledAt && Number.isFinite(Date.parse(nextCargo.lastSettledAt))) {
            nextCargo.lastSettledAt = new Date(Date.parse(nextCargo.lastSettledAt) - shiftMs).toISOString();
          }
          await client.query(
            `UPDATE realm.marches
             SET started_at = $1::timestamptz, eta_at = $2::timestamptz, cargo_json = $3::jsonb
             WHERE march_id = $4;`,
            [nextStartedIso, nextEtaIso, JSON.stringify(nextCargo), mRow.march_id],
          );
        }
        const cRes = await client.query(`SELECT citadel_id, buildings_json FROM realm.citadels WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [playerId]);
        const cit = cRes?.rows?.[0];
        if (cit) {
          const bj = (cit.buildings_json && typeof cit.buildings_json === 'object') ? { ...cit.buildings_json } : {};
          const shiftQueue = (arr) => (Array.isArray(arr) ? arr.map((j) => {
            const s = j?.startedAt ? Date.parse(j.startedAt) - shiftMs : nowMs - shiftMs;
            const e = j?.readyAt ? Date.parse(j.readyAt) - shiftMs : nowMs - 1000;
            return { ...j, startedAt: new Date(s).toISOString(), readyAt: new Date(e).toISOString() };
          }) : arr);
          if (Array.isArray(bj.recruit_queue)) bj.recruit_queue = shiftQueue(bj.recruit_queue);
          if (Array.isArray(bj.refine_queue)) bj.refine_queue = shiftQueue(bj.refine_queue);
          const prevAcc = bj.last_farm_accrual_at ? Date.parse(bj.last_farm_accrual_at) : nowMs;
          bj.last_farm_accrual_at = new Date(prevAcc - shiftMs).toISOString();
          await client.query(`UPDATE realm.citadels SET buildings_json = $1::jsonb WHERE citadel_id = $2;`, [JSON.stringify(bj), cit.citadel_id]);
        }
        await client.query(
          `UPDATE realm.labyrinths SET updated_at = updated_at - ($1::text || ' seconds')::interval WHERE player_id = $2;`,
          [String(shiftSec), playerId],
        );
        // Also shift player.meta.last_labyrinth_settled_at so Gate Town passive income accrues accurately
        const pShiftRes = await client.query(`SELECT meta FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [playerId]);
        const pShiftRow = pShiftRes?.rows?.[0];
        if (pShiftRow) {
          const sMeta = unwrapPlayerMeta(pShiftRow.meta);
          if (sMeta.last_labyrinth_settled_at && Number.isFinite(Date.parse(sMeta.last_labyrinth_settled_at))) {
            sMeta.last_labyrinth_settled_at = new Date(Date.parse(sMeta.last_labyrinth_settled_at) - shiftMs).toISOString();
            await client.query(
              `UPDATE realm.players SET meta = $1::jsonb WHERE player_id = $2;`,
              [JSON.stringify(sMeta), playerId],
            );
          }
        }
      }

      if (clearCooldowns || clearShield) {
        const pRes = await client.query(`SELECT meta FROM realm.players WHERE player_id = $1 LIMIT 1 FOR UPDATE;`, [playerId]);
        const meta = unwrapPlayerMeta(pRes?.rows?.[0]?.meta);
        if (clearCooldowns) {
          delete meta.last_harvest_at;
          delete meta.last_farm_harvest_at;
          delete meta.last_labyrinth_chest_at;
          delete meta.labyrinth_last_chest_at;
          delete meta.bridge_locked_until;
          if (meta.rebellion_eligible_at) meta.rebellion_eligible_at = pastIso;
        }
        if (clearShield) {
          meta.newbie_shield_broken = true;
        }
        await client.query(
          `UPDATE realm.players
           SET meta = $1::jsonb,
               newbie_shield_until = CASE WHEN $2::boolean THEN $3::timestamptz ELSE newbie_shield_until END
           WHERE player_id = $4;`,
          [JSON.stringify(meta), clearShield, pastIso, playerId],
        );
      }
      await client.query('COMMIT');
      const desc = finishAll
        ? `Đã tua hoàn tất toàn bộ quân & hàng đợi của ${agent.globalName}!`
        : clearCooldowns || clearShield
          ? `Đã xóa CD mỏ/rương/nông trại & tắt Khiên Tân Thủ của ${agent.globalName}!`
          : `Đã tua nhanh +${minutes} phút riêng cho ${agent.globalName}!`;
      return res.status(200).json({ ok: true, message: desc });
    } catch (err) {
      await client.query('ROLLBACK');
      return res.status(500).json({ ok: false, error: err?.message || 'WARP_SELF_FAILED' });
    } finally {
      client.release();
    }
  });

  // Sandbox Shared World Clock & Stage Time-Warp (`POST /api/realm/sandbox/warp-world`)
  app.post('/api/realm/sandbox/warp-world', async (req, res) => {
    const body = req.body || {};
    const client = await sandboxPool.connect();
    try {
      await client.query('BEGIN');
      const sRes = await client.query(`SELECT * FROM realm.seasons WHERE status = 'active' LIMIT 1 FOR UPDATE;`);
      const season = sRes?.rows?.[0];
      if (!season) throw new Error('NO_ACTIVE_SANDBOX_SEASON');
      const cfg = (season.config_json && typeof season.config_json === 'object') ? { ...season.config_json } : {};
      let offsetMs = Math.floor(Number(cfg.sandbox_world_offset_ms || 0));
      let nextStage = Number(season.current_stage || 1);
      let msg = 'Đã cập nhật thời gian thế giới Sandbox!';

      const seasonStartMs = Date.parse(season.starts_at);
      if (body.toggleDayNight) {
        offsetMs += 12 * 3_600_000;
        msg = 'Đã chuyển đổi Ngày ↔ Đêm (+12 giờ thế giới)!';
      }
      if (body.nextSeason) {
        const curClock = getSeasonAndDaylightState(Date.now() + offsetMs, { seasonStartedAt: seasonStartMs });
        const cd = curClock.cycleDay;
        const daysToAdd = cd <= 3 ? (4 - cd) : cd <= 7 ? (8 - cd) : cd <= 11 ? (12 - cd) : (15 - cd);
        offsetMs += daysToAdd * 86_400_000;
        msg = `Đã tua sang Mùa tiếp theo (+${daysToAdd} ngày thế giới)!`;
      }
      if (Number.isInteger(Number(body.addDays)) && Number(body.addDays) > 0) {
        const d = Math.min(30, Number(body.addDays));
        offsetMs += d * 86_400_000;
        if (d >= 7) {
          await client.query(`UPDATE realm.resource_nodes SET remaining_qty = 120000 WHERE is_permanent = TRUE;`);
        }
        msg = `Đã tua thế giới +${d} ngày (reset mỏ tuần & chu kỳ cầu LT)!`;
      }
      if (Number.isInteger(Number(body.setStage)) && Number(body.setStage) >= 1 && Number(body.setStage) <= 4) {
        nextStage = Number(body.setStage);
        if (nextStage === 1) {
          offsetMs = 0;
        } else {
          const minDays = (nextStage - 1) * 4;
          const curEffective = Date.now() + offsetMs;
          if (curEffective - seasonStartMs < minDays * 86_400_000) {
            offsetMs += (minDays * 86_400_000) - (curEffective - seasonStartMs) + 3_600_000;
          }
        }
        msg = `Đã chuyển toàn bộ Sandbox sang Stage ${nextStage}/4!`;
      }

      cfg.sandbox_world_offset_ms = offsetMs;
      cachedWorldOffsetMs = offsetMs;
      await client.query(
        `UPDATE realm.seasons SET current_stage = $1, config_json = $2::jsonb, updated_at = NOW() WHERE season_id = $3;`,
        [nextStage, JSON.stringify(cfg), season.season_id],
      );
      await client.query('COMMIT');
      const nextNowMs = Date.now() + offsetMs;
      const nextClock = getSeasonAndDaylightState(nextNowMs, { seasonStartedAt: seasonStartMs });
      return res.status(200).json({
        ok: true,
        currentStage: nextStage,
        worldOffsetMs: offsetMs,
        worldClock: {
          ...nextClock,
          timeOfDay: nextClock.daylightPhase,
          serverNowMs: nextNowMs,
        },
        message: msg,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      return res.status(500).json({ ok: false, error: err?.message || 'WARP_WORLD_FAILED' });
    } finally {
      client.release();
    }
  });

  // In-Game Diplomacy & War Board (`GET/POST /api/realm/sandbox/board`)
  app.get('/api/realm/sandbox/board', async (_req, res) => {
    const r = await sandboxPool.query(
      `SELECT msg_id AS id, sender_id AS "senderId", sender_name AS "senderName", stage_label AS "stageLabel", text, created_at AS "createdAt"
       FROM realm_sandbox.sandbox_board
       ORDER BY created_at DESC
       LIMIT 30;`,
    );
    return res.status(200).json({ ok: true, messages: (r?.rows || []).reverse() });
  });

  app.post('/api/realm/sandbox/board', async (req, res) => {
    const agent = resolveAgentFromReq(req);
    const text = String(req.body?.text || '').trim().slice(0, 280);
    if (!text) return res.status(400).json({ ok: false, message: 'Nội dung rỗng.' });
    const sRes = await sandboxPool.query(`SELECT current_stage FROM realm.seasons WHERE status = 'active' LIMIT 1;`);
    const stageLabel = `Stage ${sRes?.rows?.[0]?.current_stage || 1}`;
    const msgId = `msg_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    await sandboxPool.query(
      `INSERT INTO realm_sandbox.sandbox_board (msg_id, sender_id, sender_name, stage_label, text) VALUES ($1, $2, $3, $4, $5);`,
      [msgId, agent.agentKey, agent.globalName, stageLabel, text],
    );
    return res.status(200).json({ ok: true, msgId, message: 'Đã phát tin lên Bảng Truyền Âm Liên Thành!' });
  });

  const adjustSandboxUserLt = async (uid, delta) => {
    const cleanDelta = Math.trunc(Number(delta || 0));
    if (cleanDelta < 0) {
      const r = await sandboxPool.query(
        `UPDATE realm_sandbox.mock_users SET linh_thach = linh_thach + $1, updated_at = NOW()
         WHERE user_id = $2 AND linh_thach >= $3 RETURNING linh_thach;`,
        [cleanDelta, String(uid), Math.abs(cleanDelta)],
      );
      if (!r?.rows?.length) return { ok: false, error: 'INSUFFICIENT_LT' };
      return { ok: true, balance: Number(r.rows[0].linh_thach) };
    }
    const r = await sandboxPool.query(
      `UPDATE realm_sandbox.mock_users SET linh_thach = linh_thach + $1, updated_at = NOW()
       WHERE user_id = $2 RETURNING linh_thach;`,
      [cleanDelta, String(uid)],
    );
    if (!r?.rows?.length) return { ok: false, error: 'USER_NOT_FOUND' };
    return { ok: true, balance: Number(r.rows[0].linh_thach) };
  };

  const grantSandboxShopItem = async (uid, itemOrId, qty) => {
    const itemId = typeof itemOrId === 'object' && itemOrId !== null
      ? String(itemOrId.itemId || itemOrId.id || '')
      : String(itemOrId || '');
    const itemName = (typeof itemOrId === 'object' && itemOrId !== null && itemOrId.name)
      ? String(itemOrId.name)
      : itemId;
    const category = (typeof itemOrId === 'object' && itemOrId !== null && itemOrId.category)
      ? String(itemOrId.category)
      : 'web_shop';
    await sandboxPool.query(
      `INSERT INTO realm_sandbox.mock_user_items (user_id, item_id, name, category, quantity)
       VALUES ($1, $2, $3, $4, $5);`,
      [String(uid), itemId, itemName, category, Math.max(1, Math.floor(Number(qty || 1)))],
    );
    return { ok: true };
  };

  const refundSandboxShopItem = async (uid, itemOrId, qty) => {
    const itemId = typeof itemOrId === 'object' && itemOrId !== null
      ? String(itemOrId.itemId || itemOrId.id || '')
      : String(itemOrId || '');
    await sandboxPool.query(
      `DELETE FROM realm_sandbox.mock_user_items
       WHERE id IN (
         SELECT id FROM realm_sandbox.mock_user_items
         WHERE user_id = $1 AND item_id = $2 AND equipped_to_pet IS NULL
         ORDER BY id DESC LIMIT $3
       );`,
      [String(uid), itemId, Math.max(1, Math.floor(Number(qty || 1)))],
    );
    return { ok: true };
  };

  // Mount real Realm routes wired strictly to sandboxPool + sandboxPublicDbAdapter + sandbox LT wallet
  mountRealmRoutes(app, {
    env: { ...process.env, NODE_ROLE: 'tuf', EDGE_AUTH_SECRET: edgeSecret },
    edgeSecret,
    pool: sandboxPool,
    sandboxMode: true,
    getNowMs: () => Date.now() + cachedWorldOffsetMs,
    publicDbAdapter,
    bridgeExtraOpts: {
      adjustUserLinhThachAtomic: adjustSandboxUserLt,
      creditPublicLt: (uid, amount) => adjustSandboxUserLt(uid, Math.trunc(Number(amount || 0))),
      debitPublicLt: (uid, amount) => adjustSandboxUserLt(uid, -Math.trunc(Number(amount || 0))),
      refundPublicLt: (uid, amount) => adjustSandboxUserLt(uid, Math.trunc(Number(amount || 0))),
      grantShopItem: grantSandboxShopItem,
      grantPublicItem: grantSandboxShopItem,
      refundPublicItem: refundSandboxShopItem,
    },
  });

  // Serve local realm assets & static frontend
  if (fs.existsSync(REALM_ASSETS_DIR)) {
    app.use('/assets/realm', express.static(REALM_ASSETS_DIR));
  }
  app.use(express.static(REALM_STATIC_DIR, { etag: false, maxAge: 0 }));

  return { app, sandboxPool, edgeSecret };
}

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const smokeTest = args.includes('--smoke-test');
  const portArgIdx = args.indexOf('--port');
  const port = portArgIdx >= 0 && args[portArgIdx + 1]
    ? Number(args[portArgIdx + 1])
    : (smokeTest ? 0 : DEFAULT_SANDBOX_PORT);

  const { connectionString } = resolveRealmPgUrl('tuf', { env: process.env });
  const rawPool = new Pool({ connectionString, max: 12 });

  const liveBefore = await Promise.all([
    rawPool.query(`SELECT COUNT(*)::int AS cnt FROM realm.players;`).catch(() => ({ rows: [{ cnt: -1 }] })),
    rawPool.query(`SELECT COALESCE(MAX(seq), 0)::bigint AS seq FROM realm.realm_sync_log;`).catch(() => ({ rows: [{ seq: -1 }] })),
  ]);
  const livePlayersBefore = Number(liveBefore[0].rows[0].cnt);
  const liveSyncSeqBefore = Number(liveBefore[1].rows[0].seq);

  const { app } = await createSandboxApp({ rawPool, reset });
  const server = http.createServer(app);

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const actualPort = server.address().port;
  const baseUrl = `http://127.0.0.1:${actualPort}`;
  console.log(`[RealmSandbox] Ready at ${baseUrl}/?sandbox=1&sandbox_agent=ong_1&blind_icons=1`);

  if (smokeTest) {
    try {
      const htmlRes = await fetch(`${baseUrl}/?sandbox=1&sandbox_agent=ong_1&blind_icons=1`);
      if (htmlRes.status !== 200) throw new Error(`HTML status ${htmlRes.status}`);
      const sessRes = await fetch(`${baseUrl}/api/auth/discord/session`, { headers: { 'X-Sandbox-Agent': 'ong_1' } });
      const sessJson = await sessRes.json();
      if (!sessJson.authenticated || sessJson.user?.id !== SANDBOX_AGENTS_MAP.ong_1.userId) {
        throw new Error(`Session mismatch: ${JSON.stringify(sessJson)}`);
      }
      const stateRes = await fetch(`${baseUrl}/api/realm/state`, { headers: { 'X-Sandbox-Agent': 'ong_1' } });
      const stateJson = await stateRes.json();
      if (!stateJson.ok || stateJson.otherCitadels?.length !== 3 || stateJson.pets?.length !== 5) {
        throw new Error(`Unexpected sandbox state: citadels=${stateJson.otherCitadels?.length}, pets=${stateJson.pets?.length}`);
      }
      const warpRes = await fetch(`${baseUrl}/api/realm/sandbox/warp-world`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sandbox-Agent': 'ong_1' },
        body: JSON.stringify({ setStage: 2 }),
      });
      const warpJson = await warpRes.json();
      if (!warpJson.ok || warpJson.currentStage !== 2) throw new Error(`Warp failed: ${JSON.stringify(warpJson)}`);

      const boardRes = await fetch(`${baseUrl}/api/realm/sandbox/board`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sandbox-Agent': 'ong_1' },
        body: JSON.stringify({ text: 'Ong 1 kiểm tra truyền âm liên thành!' }),
      });
      const boardJson = await boardRes.json();
      if (!boardJson.ok) throw new Error(`Board post failed: ${JSON.stringify(boardJson)}`);

      // Restore Stage 1 cleanly for actual playtest later
      await fetch(`${baseUrl}/api/realm/sandbox/warp-world`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sandbox-Agent': 'ong_1' },
        body: JSON.stringify({ setStage: 1 }),
      });

      const liveAfter = await Promise.all([
        rawPool.query(`SELECT COUNT(*)::int AS cnt FROM realm.players;`).catch(() => ({ rows: [{ cnt: -1 }] })),
        rawPool.query(`SELECT COALESCE(MAX(seq), 0)::bigint AS seq FROM realm.realm_sync_log;`).catch(() => ({ rows: [{ seq: -1 }] })),
      ]);
      const livePlayersAfter = Number(liveAfter[0].rows[0].cnt);
      const liveSyncSeqAfter = Number(liveAfter[1].rows[0].seq);

      console.log(JSON.stringify({
        smokeTest: 'PASS',
        baseUrl,
        otherBotCitadels: stateJson.otherCitadels.length,
        ong1Pets: stateJson.pets.length,
        liveIsolation: {
          livePlayersBefore,
          livePlayersAfter,
          liveSyncSeqBefore,
          liveSyncSeqAfter,
          untouched: livePlayersBefore === livePlayersAfter && liveSyncSeqBefore === liveSyncSeqAfter,
        },
      }, null, 2));
    } finally {
      server.close();
      await rawPool.end();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[RealmSandbox] Fatal error:', err);
    process.exit(1);
  });
}
