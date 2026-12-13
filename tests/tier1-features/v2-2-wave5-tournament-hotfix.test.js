/**
 * tests/tier1-features/v2-2-wave5-tournament-hotfix.test.js
 * SuMi Ver 2.2 Wave 5 + Hotfix Wave Comprehensive Behavioral Test Suite:
 *  1. Wave 5 DDL (buildWave5Sql), GRANT service_role, --target legacy TUF guard & 67-table 3-node sync triggers
 *  2. /Tournament 30-Stage Catalog, Party Scaling (1p/2p/3p), 3-Tier Co Duyen Decks, R2 Parity & Zero Fuyumi / Zero Emoji
 *  3. /Tournament 2 runs/day immediate starter-draw deduction, anti-abandon reroll & 00:00 UTC+7 midnight rollover
 *  4. /Tournament 100% Virtual Isolation Spy (ZERO reads/writes on user_pets, user_pet_items, user_domains & "tourn_" + uid)
 *  5. /Tournament Party 2p/3p, 90s pick deadline, >= 5 auto-pick AFK reward freeze & 100% MaxHP stage heal / downed ally revive
 *  6. /Tournament Boss Stages (5..30) Canvas/WebLog, 15,000 LT/player/run POST-BUFF HARD CAP, 0.4%/1.0% Reset Card & idempotent rewards_claimed
 *  7. Express /api/tournament/* HTTP routes & server.js backfillBotGhostErrorFields multi-field BotGhost envelope
 *  8. /updates v2.2 Changelog, BotGhost Wave 5 (/tournament, /updates) & Hotfix patchInvAndLuyendanWhoCanPress offline validation
 *  9. Wiki Sync (70 commands, #tournament & tournament_showcase, wikiService, 100% read-only wikiMeService & /me/ VM rendering)
 * 10. Hotfix Wave Resilience (routerCore 18s/10s/14s + safe error payload, atomicLedger PGRST202 fallback, autoRollGacha wall-budget + abort, switchLoadout <= 10 batched writes & <= 4 RTT waves, postgrest_proxy socket-reset 1x retry)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import LZString from 'lz-string';

import app, { backfillBotGhostErrorFields, isBotGhostExpressApiPath } from '../../src/server.js';
import {
  ALL_PET_EVOLUTIONS,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
} from '../../src/data/catalog.js';
import { ALL_V20_HON_NGUYEN_BY_PET } from '../../src/data/v20ExpansionCatalog.js';
import { SEA_BOSSES, buildSeaBossCombatantProfile } from '../../src/data/v22FishingCatalog.js';
import { simulateBattle, simulateBattleFast } from '../../src/services/battleEngine/battleService.js';
import { simulateTeamBattle } from '../../src/services/battleEngine/teamBattleService.js';
import { compileCombatant } from '../../src/services/battleEngine/statsCompiler.js';
import { buildFixedTowerGuardian } from '../../src/services/questService.js';
import { buildTeamTowerGuardianUnits } from '../../src/services/teamTowerService.js';
import { startBrew, __setSupabaseMockForAlchemy } from '../../src/services/alchemyService.js';
import { buildWave3Sql } from '../../scripts/migrate_v2_2_wave3.mjs';
import { buildWave4Sql } from '../../scripts/migrate_v2_2_wave4.mjs';
import { buildWave5Sql, runMigration as runWave5Migration } from '../../scripts/migrate_v2_2_wave5.mjs';
import {
  parseSchemaMetaFromSql,
  computeTopologicalTableOrder,
  buildSyncSchemaSql,
  resolveTargetPgCandidates,
} from '../../scripts/migrate_v2_2_sync_triggers.mjs';
import { verifyWikiManifestParity } from '../../scripts/sync_discord_and_wiki.mjs';
import { validateGraph, validateRegexSafety } from '../../scripts/ga_builder_lib.mjs';
import {
  buildTournamentV22Command,
  buildUpdatesV22Command,
  patchInvAndLuyendanWhoCanPress,
  assertStrictBotGhostGraph,
} from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
  V23_CHANGELOG,
  V22_CHANGELOG,
  CHANGELOGS,
  getChangelogPayload,
} from '../../src/data/changelogs.js';
import {
  TOURNAMENT_DAILY_RUNS,
  TOURNAMENT_MAX_STAGE,
  TOURNAMENT_BOSS_STAGES,
  TOURNAMENT_CARD_DEADLINE_MS,
  TOURNAMENT_AFK_FREEZE_STREAK,
  TOURNAMENT_REWARD_LT_HARD_CAP,
  TOURNAMENT_BANNER_FILE,
  TOURNAMENT_CREST_FILE,
  TOURNAMENT_GRAND_CHEST_FILE,
  TOURNAMENT_CARD_ICONS,
  TOURNAMENT_PARTY_SCALING,
  TOURNAMENT_CHAPTERS,
  TOURNAMENT_STAGE_SPECS,
  TOURNAMENT_STARTER_PET_POOL,
  getTournamentPartyScaling,
  getTournamentStageTargetPower,
  buildTournamentEnemyWaveSpecs,
  createSeededTournamentRng,
  drawTournamentStarterChoices,
  drawTournamentCoDuyenDeck,
  applyTournamentCardChoice,
  computeTournamentStageRewardSpec,
} from '../../src/data/v22TournamentCatalog.js';
import {
  loadBattleLogRecord,
  clearBattleLogStoreMemory,
  setCachedTurnBuffer,
  getCachedTurnBuffer,
} from '../../src/services/battleEngine/battleLogStore.js';
import {
  renderInteractiveBattleLogPage,
  renderExpiredBattleLogHtml,
} from '../../src/services/battleEngine/webBattleLogHtml.js';
import { loadImage } from '@napi-rs/canvas';
import {
  compileTournamentVirtualParticipant,
  compileTournamentEnemyWave,
  getOrResumeTournamentHub,
  startTournamentRun,
  openTournamentPersonalDeck,
  pickTournamentCard,
  rerollTournamentDeck,
  advanceTournamentStage,
  cashoutTournamentRun,
} from '../../src/services/tournamentService.js';
import { getWikiData } from '../../src/services/wikiService.js';
import { getWikiMeSnapshot } from '../../src/services/wikiMeService.js';
import {
  checkUpdateGate,
  acknowledgeUpdate,
  __resetUpdateGateTestStore,
  markUserAckedInCache,
  clearUpdateGateCache,
} from '../../src/services/updateGateService.js';
import {
  adjustUserLinhThachAtomic,
  adjustInventoryQtyAtomic,
} from '../../src/utils/atomicLedger.js';
import { autoRollGacha } from '../../src/services/economyService.js';
import {
  switchLoadout,
  __setSupabaseMockForLoadout,
  __setQuanliHookForLoadoutTest,
} from '../../src/services/loadoutService.js';
import { __setSupabaseMockForInventory } from '../../src/services/inventoryService.js';
import { __setSupabaseMockForExplorer, selectExplorerPlanStep } from '../../src/services/explorerService.js';
import {
  handleRouterRequest,
  isBotGhostRouterApiPath,
  isEdgeCacheableImageRoute,
  buildBotGhostSafeRouterErrorPayload,
  buildInternalRouterErrorResponse,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
import { runFarmAutoProtectAndAutomation } from '../../src/services/farmService.js';
import {
  previewShopItem,
  buyShopItem,
  __setSupabaseMockForShop,
} from '../../src/services/shopService.js';
import {
  UPSTREAM_AGENT_OPTIONS,
  isRetryableUpstreamSocketError,
  forwardBufferedPostgrestRequest,
} from '../../scripts/postgrest_proxy.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const WIKI_DATA_DIR = path.join(WIKI_DIR, 'data');

const UNICODE_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/u;
const WINRATE_LEAK_RE = /\b(?:45\s*%\s*\/\s*55\s*%|55\s*%\s*\/\s*45\s*%|0\.45\s*\/\s*0\.55)\b/i;

/**
 * Stateful in-memory Supabase mock with full query/mutation spy tracking.
 */
function createSpiedTournamentSupabase(initialTables = {}) {
  const tables = new Map();
  for (const [name, rows] of Object.entries(initialTables)) {
    tables.set(name, (rows || []).map((r) => structuredClone(r)));
  }

  const spy = {
    fromCalls: [],
    readCalls: [],
    writeCalls: [],
    rpcCalls: [],
  };

  const defaultConflicts = {
    users: ['user_id'],
    tournament_runs: ['run_id'],
    tournament_participants: ['run_id', 'user_id'],
    user_tournament_daily: ['user_id', 'date_key'],
    user_inventory: ['user_id', 'item_id'],
    user_loadouts: ['user_id', 'slot_index'],
    parties: ['party_id'],
    party_members: ['party_id', 'user_id'],
  };

  const getRows = (tName) => {
    if (!tables.has(tName)) tables.set(tName, []);
    return tables.get(tName);
  };

  class QueryBuilder {
    constructor(tableName) {
      this.tableName = tableName;
      this.op = 'select';
      this.payload = null;
      this.upsertOpts = null;
      this.filters = [];
      this.orders = [];
      this.limitCount = null;
    }
    select() {
      return this;
    }
    insert(rowOrRows) {
      this.op = 'insert';
      this.payload = rowOrRows;
      return this;
    }
    update(patch) {
      this.op = 'update';
      this.payload = patch;
      return this;
    }
    upsert(rowOrRows, opts = {}) {
      this.op = 'upsert';
      this.payload = rowOrRows;
      this.upsertOpts = opts;
      return this;
    }
    delete() {
      this.op = 'delete';
      return this;
    }
    eq(col, val) {
      this.filters.push((r) => String(r?.[col] ?? '') === String(val ?? ''));
      return this;
    }
    neq(col, val) {
      this.filters.push((r) => String(r?.[col] ?? '') !== String(val ?? ''));
      return this;
    }
    in(col, vals = []) {
      const set = new Set((vals || []).map((v) => String(v)));
      this.filters.push((r) => set.has(String(r?.[col] ?? '')));
      return this;
    }
    gte(col, val) {
      this.filters.push((r) => Number(r?.[col] ?? 0) >= Number(val));
      return this;
    }
    gt(col, val) {
      this.filters.push((r) => {
        const rv = r?.[col];
        if (rv === null || rv === undefined) return false;
        if (typeof val === 'string' && Number.isNaN(Number(val))) {
          return String(rv) > val;
        }
        return Number(rv) > Number(val);
      });
      return this;
    }
    lte(col, val) {
      this.filters.push((r) => Number(r?.[col] ?? 0) <= Number(val));
      return this;
    }
    lt(col, val) {
      this.filters.push((r) => Number(r?.[col] ?? 0) < Number(val));
      return this;
    }
    order(col, { ascending = true } = {}) {
      this.orders.push({ col, ascending });
      return this;
    }
    limit(n) {
      this.limitCount = Number(n);
      return this;
    }
    _exec() {
      const rows = getRows(this.tableName);
      if (this.op === 'select') {
        spy.readCalls.push({ table: this.tableName });
        let out = rows.filter((r) => this.filters.every((fn) => fn(r))).map((r) => structuredClone(r));
        for (let i = this.orders.length - 1; i >= 0; i -= 1) {
          const { col, ascending } = this.orders[i];
          out.sort((a, b) => {
            const va = a?.[col];
            const vb = b?.[col];
            if (va === vb) return 0;
            if (typeof va === 'number' && typeof vb === 'number') {
              return ascending ? va - vb : vb - va;
            }
            return ascending
              ? String(va ?? '').localeCompare(String(vb ?? ''))
              : String(vb ?? '').localeCompare(String(va ?? ''));
          });
        }
        if (this.limitCount !== null) out = out.slice(0, this.limitCount);
        return { data: out, error: null };
      }

      spy.writeCalls.push({ table: this.tableName, op: this.op });

      if (this.op === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const inserted = list.map((x) => structuredClone(x));
        rows.push(...inserted);
        return { data: inserted.map((x) => structuredClone(x)), error: null };
      }

      if (this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        const conflictCols = this.upsertOpts?.onConflict
          ? String(this.upsertOpts.onConflict).split(',').map((s) => s.trim()).filter(Boolean)
          : (defaultConflicts[this.tableName] || []);
        const out = [];
        for (const item of list) {
          const copy = structuredClone(item);
          const idx = conflictCols.length > 0
            ? rows.findIndex((r) => conflictCols.every((c) => String(r?.[c] ?? '') === String(copy?.[c] ?? '')))
            : -1;
          if (idx >= 0) {
            if (!this.upsertOpts?.ignoreDuplicates) {
              rows[idx] = { ...rows[idx], ...copy };
            }
            out.push(structuredClone(rows[idx]));
          } else {
            rows.push(copy);
            out.push(structuredClone(copy));
          }
        }
        return { data: out, error: null };
      }

      if (this.op === 'update') {
        const matched = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (this.filters.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...structuredClone(this.payload) };
            matched.push(structuredClone(rows[i]));
          }
        }
        return { data: matched, error: null };
      }

      if (this.op === 'delete') {
        const kept = [];
        const removed = [];
        for (const r of rows) {
          if (this.filters.every((fn) => fn(r))) removed.push(r);
          else kept.push(r);
        }
        tables.set(this.tableName, kept);
        return { data: removed, error: null };
      }

      return { data: [], error: null };
    }
    async maybeSingle() {
      const { data, error } = this._exec();
      return { data: data?.[0] ?? null, error };
    }
    async single() {
      const { data, error } = this._exec();
      if (!data?.length) return { data: null, error: { message: 'Row not found' } };
      return { data: data[0], error };
    }
    then(resolve, reject) {
      return Promise.resolve(this._exec()).then(resolve, reject);
    }
  }

  return {
    tables,
    spy,
    from(tableName) {
      spy.fromCalls.push(tableName);
      return new QueryBuilder(tableName);
    },
  };
}

function makeDominantParticipantJson(petType = 'hong_mong_dao_lien_co', extra = {}) {
  return {
    slot_index: 0,
    username: 'DaiThienTon',
    avatar_url: 'assets/default_avatar.png',
    avatar_frame: 'default',
    user_level: 100,
    pet: {
      pet_type: petType,
      pet_name: 'Hồng Mông Đạo Liên Cô • Hồn Nguyên',
      base_pet_name: 'Hồng Mông Đạo Liên Cô',
      element: 'Mộc',
      rarity: 'Tối Thượng Hồn Nguyên',
      rarity_key: 'hon_nguyen',
      level: 100,
      star: 10,
      enchant_grade: 'S',
      is_evolved: true,
      is_hon_nguyen: true,
    },
    equipment: {
      weapon: { item_id: 'weapon_mythic_1', slot: 'weapon', enchant_grade: 'S', is_evolved: true },
      gem: { item_id: 'gem_unique_2', slot: 'gem', enchant_grade: 'S', is_evolved: false },
      soul: { item_id: 'soul_epic_3', slot: 'soul', enchant_grade: 'S', is_evolved: false },
    },
    domain_loadout: {
      domain: { domain_id: 'domain_mythic_1' },
      sense: { sense_id: 'sense_mythic_1' },
      realm: { realm_id: 'realm_mythic_1' },
    },
    blessings: {
      atkPct: 5000,
      defPct: 2000,
      spdPct: 1500,
      hpPct: 25000,
      critPct: 100,
      lifestealPct: 65,
      startShieldPct: 80,
      defPiercePct: 60,
      trueDmgResistPct: 65,
      haxBonusPct: 30,
      mythicSealStacks: 10,
    },
    picked_cards: [],
    last_manual_stage: 29,
    chapter_reroll_used: {},
    pending_deck: {
      deck_kind: 'co_duyen',
      stage: 29,
      next_stage: 30,
      chapter: 6,
      picked: true,
      picked_index: 0,
      picked_auto: false,
      choices: [],
    },
    ...extra,
  };
}

// ============================================================================
// TEST 1: Wave 5 DDL, GRANT service_role, 67-Table 3-Node Sync & TUF Guard
// ============================================================================
test('1. Wave 5 DDL (buildWave5Sql), GRANT service_role, --target legacy TUF safety guard & 67-table 3-node sync triggers', async () => {
  const sql5 = buildWave5Sql();
  assert.match(sql5, /CREATE TABLE IF NOT EXISTS public\.tournament_runs/i);
  assert.match(sql5, /CREATE TABLE IF NOT EXISTS public\.tournament_participants/i);
  assert.match(sql5, /CREATE TABLE IF NOT EXISTS public\.user_tournament_daily/i);
  assert.match(sql5, /PRIMARY KEY\s*\(\s*run_id\s*,\s*user_id\s*\)/i);
  assert.match(sql5, /PRIMARY KEY\s*\(\s*user_id\s*,\s*date_key\s*\)/i);
  assert.match(sql5, /REFERENCES public\.tournament_runs\(run_id\)\s+ON DELETE CASCADE/i);
  assert.match(sql5, /REFERENCES public\.users\(user_id\)\s+ON DELETE CASCADE/i);
  assert.match(sql5, /GRANT ALL PRIVILEGES ON TABLE public\.tournament_runs,\s*public\.tournament_participants,\s*public\.user_tournament_daily TO service_role/i);

  // Combine base schema (59) + Wave 3 (+2) + Wave 4 (+3) + Wave 5 (+3) => 67 synced tables!
  const worktreeBackupSql = path.join(ROOT, 'output', 'supabase_full_backup.sql');
  const mainRepoBackupSql = path.resolve(ROOT, '..', '..', 'output', 'supabase_full_backup.sql');
  const backupSqlPath = fs.existsSync(worktreeBackupSql) ? worktreeBackupSql : mainRepoBackupSql;
  const baseSql = fs.readFileSync(backupSqlPath, 'utf8');
  const combinedSql = [baseSql, buildWave3Sql(), buildWave4Sql(), sql5].join('\n\n');
  const meta = parseSchemaMetaFromSql(combinedSql);

  assert.ok(meta.tables.length >= 66, `Expected >= 66 gameplay tables after Wave 5, got ${meta.tables.length}`);
  for (const tbl of ['tournament_runs', 'tournament_participants', 'user_tournament_daily']) {
    assert.ok(meta.tables.includes(tbl), `Missing ${tbl} in parsed sync table list`);
  }

  const topo = computeTopologicalTableOrder(meta.tables, meta.fks);
  assert.ok(topo.upsertOrder.indexOf('users') < topo.upsertOrder.indexOf('tournament_runs'), 'users must precede tournament_runs');
  assert.ok(topo.upsertOrder.indexOf('users') < topo.upsertOrder.indexOf('user_tournament_daily'), 'users must precede user_tournament_daily');
  assert.ok(topo.upsertOrder.indexOf('tournament_runs') < topo.upsertOrder.indexOf('tournament_participants'), 'tournament_runs must precede tournament_participants');
  assert.ok(topo.deleteOrder.indexOf('tournament_participants') < topo.deleteOrder.indexOf('tournament_runs'), 'tournament_participants must delete before tournament_runs');

  for (const nodeName of ['legacy', 'tuf', 'supa']) {
    const built = buildSyncSchemaSql({
      nodeName,
      tableMetaList: meta.tableDetails,
      sequences: meta.sequences,
      fks: meta.fks,
    });
    assert.equal(built.triggers.length, meta.tables.length, `Expected ${meta.tables.length} sync triggers on ${nodeName}`);
    assert.match(built.triggersSql, /ON public\."tournament_runs"/);
    assert.match(built.triggersSql, /ON public\."tournament_participants"/);
    assert.match(built.triggersSql, /ON public\."user_tournament_daily"/);
  }

  // Hotfix --target legacy TUF safety guard & symmetric --target tuf Legacy safety guard
  assert.throws(
    () => resolveTargetPgCandidates('legacy', { env: { NODE_ROLE: 'tuf' }, apply: true }),
    /Refusing to apply --target legacy on NODE_ROLE=tuf/i,
  );
  assert.throws(
    () => resolveTargetPgCandidates('tuf', { env: { NODE_ROLE: 'legacy' }, apply: true }),
    /Refusing to apply --target tuf on NODE_ROLE=legacy/i,
  );
  await assert.rejects(
    () => runWave5Migration(['--target', 'legacy', '--apply'], { env: { NODE_ROLE: 'tuf' } }),
    /Refusing silent --target legacy/i,
  );

  // Explicit LOCAL_LEGACY_PG_URL / LOCAL_TUF_PG_URL or --dry-run succeeds cleanly
  const explicitLegacy = resolveTargetPgCandidates('legacy', {
    env: { NODE_ROLE: 'tuf', LOCAL_LEGACY_PG_URL: 'postgresql://postgres@192.168.1.50:5432/sumi' },
    apply: true,
  });
  assert.equal(explicitLegacy[0].connectionString, 'postgresql://postgres@192.168.1.50:5432/sumi');
  const explicitTuf = resolveTargetPgCandidates('tuf', {
    env: { NODE_ROLE: 'legacy', LOCAL_TUF_PG_URL: 'postgresql://postgres@192.168.1.60:5432/sumi' },
    apply: true,
  });
  assert.equal(explicitTuf[0].connectionString, 'postgresql://postgres@192.168.1.60:5432/sumi');

  const dryRes = await runWave5Migration(['--target', 'legacy', '--dry-run'], { env: { NODE_ROLE: 'tuf' } });
  assert.equal(dryRes.mode, 'dry-run');
  assert.ok(dryRes.bytes > 500);
});

// ============================================================================
// TEST 2: /Tournament 30-Stage Catalog, Party Scaling, R2 Parity & Zero Leaks
// ============================================================================
test('2. /Tournament 30-Stage Catalog, Party Scaling (1p/2p/3p), 3-Tier Decks, R2 Manifest & Zero Fuyumi / Zero Emoji', async () => {
  assert.equal(TOURNAMENT_DAILY_RUNS, 2);
  assert.equal(TOURNAMENT_MAX_STAGE, 30);
  assert.deepEqual(TOURNAMENT_BOSS_STAGES, [5, 10, 15, 20, 25, 30]);
  assert.equal(TOURNAMENT_CARD_DEADLINE_MS, 90_000);
  assert.equal(TOURNAMENT_AFK_FREEZE_STREAK, 5);
  assert.equal(TOURNAMENT_REWARD_LT_HARD_CAP, 15_000);
  assert.equal(TOURNAMENT_CHAPTERS.length, 6);
  assert.equal(TOURNAMENT_STAGE_SPECS.length, 30);

  // Plan 2.7C calibrated Stage 15 curve (~79k solo power) + zero rare/epic in starter pool
  const stage15Power = getTournamentStageTargetPower(15);
  assert.ok(stage15Power >= 75_000 && stage15Power <= 90_000, `Stage 15 power (${stage15Power}) should match Plan 2.7C calibrated Stage 15`);

  // Stages 25-30 feature 100% Hon Nguyen + Evolved Weapon + Unique Domain/Sense/Realm
  for (let s = 25; s <= 30; s += 1) {
    const spec = TOURNAMENT_STAGE_SPECS[s - 1];
    assert.equal(spec.primary_enemy.pet.is_hon_nguyen, true, `Stage ${s} primary enemy must be Hon Nguyen`);
    assert.equal(spec.primary_enemy.weapon.is_evolved, true, `Stage ${s} weapon must be Evolved Chan Than`);
    assert.ok(spec.primary_enemy.domain?.domain_id, `Stage ${s} must equip Domain`);
    assert.ok(spec.primary_enemy.sense?.sense_id, `Stage ${s} must equip Sense`);
    assert.ok(spec.primary_enemy.realm?.realm_id, `Stage ${s} must equip Realm`);
  }

  // Strictly ZERO cuu_vi_hong_ho or Fuyumi exclusives across enemy stages & starter pool (rare/epic removed in Plan 2.7C)
  for (const spec of TOURNAMENT_STAGE_SPECS) {
    const raw = JSON.stringify(spec).toLowerCase();
    assert.equal(raw.includes('cuu_vi_hong_ho'), false, `Stage ${spec.stage} leaked cuu_vi_hong_ho`);
    assert.equal(raw.includes('fuyumi'), false, `Stage ${spec.stage} leaked Fuyumi exclusive`);
  }
  for (const p of TOURNAMENT_STARTER_PET_POOL) {
    assert.equal(p.rarity_key, 'mythic');
    assert.notEqual(p.pet_type, 'cuu_vi_hong_ho');
    assert.equal(Boolean(p.is_exclusive_fuyumi), false);
  }
  const starterSample = drawTournamentStarterChoices(() => 0.37);
  assert.equal(starterSample.length, 3);
  const pState = applyTournamentCardChoice({}, starterSample[0]);
  for (const stg of [2, 12, 24]) {
    const deck = drawTournamentCoDuyenDeck(stg, pState, () => 0.42);
    assert.equal(deck.length, 3);
    const rawDeck = JSON.stringify(deck).toLowerCase();
    assert.equal(rawDeck.includes('cuu_vi_hong_ho'), false);
    assert.equal(rawDeck.includes('fuyumi'), false);
  }

  // Party Scaling: Solo 1p (1.0/1.0), Party 2p (1.85x HP, 1.15x ATK), Party 3p (2.65x HP, 1.28x ATK, 30% AoE)
  assert.equal(TOURNAMENT_PARTY_SCALING[1].hpMult, 1.0);
  assert.equal(TOURNAMENT_PARTY_SCALING[1].atkMult, 1.0);
  assert.equal(TOURNAMENT_PARTY_SCALING[2].hpMult, 1.85);
  assert.equal(TOURNAMENT_PARTY_SCALING[2].atkMult, 1.15);
  assert.equal(TOURNAMENT_PARTY_SCALING[3].hpMult, 2.65);
  assert.equal(TOURNAMENT_PARTY_SCALING[3].atkMult, 1.28);
  assert.equal(TOURNAMENT_PARTY_SCALING[3].aoeSplashPct, 0.30);
  assert.equal(getTournamentPartyScaling(3).aoeSplashPct, 0.30);

  const wave1p = await compileTournamentEnemyWave(5, 1);
  const wave2p = await compileTournamentEnemyWave(5, 2);
  const wave3p = await compileTournamentEnemyWave(5, 3);
  assert.equal(wave1p.mode, '1vBoss');
  assert.equal(wave2p.mode, '2vBoss');
  assert.equal(wave3p.mode, '3vBoss');
  assert.ok(wave2p.units[0].maxHp > wave1p.units[0].maxHp * 1.75, '2p Boss HP must scale ~1.85x');
  assert.ok(wave3p.units[0].maxHp > wave1p.units[0].maxHp * 2.50, '3p Boss HP must scale ~2.65x');
  assert.equal(wave3p.units[0].aoeSplashPct, 0.30, '3p Boss must carry 30% AoE splash');
  assert.equal(wave3p.units[0].bossAoeSplashPct, 0.30, '3p Boss bossAoeSplashPct must equal 0.30');

  const nonBoss3p = buildTournamentEnemyWaveSpecs(3, 3);
  assert.equal(nonBoss3p.mode, '3v3');
  assert.equal(nonBoss3p.units.length, 3);

  // R2 Manifest parity for all 6 Wave 5 Tournament assets + zero Unicode emojis in catalog & service
  const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
  for (const relFile of [
    TOURNAMENT_BANNER_FILE,
    TOURNAMENT_CREST_FILE,
    TOURNAMENT_GRAND_CHEST_FILE,
    TOURNAMENT_CARD_ICONS.weapon,
    TOURNAMENT_CARD_ICONS.blessing,
    TOURNAMENT_CARD_ICONS.ascension,
  ]) {
    assert.ok(r2Manifest[relFile], `Missing R2 manifest entry for ${relFile}`);
  }

  for (const srcRel of ['src/data/v22TournamentCatalog.js', 'src/services/tournamentService.js']) {
    const rawCode = fs.readFileSync(path.join(ROOT, srcRel), 'utf8');
    assert.equal(UNICODE_EMOJI_RE.test(rawCode), false, `Unicode pictograph emoji found in ${srcRel}`);
  }
});

// ============================================================================
// TEST 3: 2 Runs/Day Immediate Deduction & 00:00 UTC+7 Midnight Continuation
// ============================================================================
test('3. /Tournament 2 runs/day immediate starter-draw deduction, anti-abandon reroll & 00:00 UTC+7 midnight rollover continuation', async () => {
  const uid = '900000000000000001';
  const db = createSpiedTournamentSupabase({
    users: [{ user_id: uid, username: 'KiemKhachSolo', level: 65, linh_thach: 5000 }],
  });

  // 2026-12-07 23:54 UTC+7 = 2026-12-07T16:54:00.000Z
  const preMidnight1 = new Date('2026-12-07T16:54:00.000Z');

  // Start Run #1 -> deducts 1/2 IMMEDIATELY upon starter draw before picking any pet!
  const start1 = await startTournamentRun(uid, { supabase: db, now: preMidnight1, rng: () => 0.1 });
  assert.equal(start1.success, true);
  assert.equal(start1.started, true);
  assert.equal(start1.starter_choices.length, 3);
  const dailyAfterStart1 = db.tables.get('user_tournament_daily').find((r) => r.user_id === uid && r.date_key === '2026-12-07');
  assert.equal(dailyAfterStart1?.runs_used, 1, 'Daily run must be deducted immediately upon starter draw');

  // Cashout immediately at Stage 0 -> 0 LT granted, runs_used stays 1 (anti-abandon starter reroll!)
  const cash0 = await cashoutTournamentRun(uid, { supabase: db, now: preMidnight1, rng: () => 0.1 });
  assert.equal(cash0.success, true);
  assert.equal(cash0.cleared_stage, 0);
  assert.equal(cash0.party_total_lt, 0);
  assert.equal(
    db.tables.get('user_tournament_daily').find((r) => r.user_id === uid && r.date_key === '2026-12-07')?.runs_used,
    1,
    'Abandoning at Stage 0 must NOT refund the used daily run',
  );

  // Start Run #2 at 23:58 UTC+7 -> deducts 2/2!
  const preMidnight2 = new Date('2026-12-07T16:58:00.000Z');
  const start2 = await startTournamentRun(uid, { supabase: db, now: preMidnight2, rng: () => 0.25 });
  assert.equal(start2.success, true);
  assert.equal(
    db.tables.get('user_tournament_daily').find((r) => r.user_id === uid && r.date_key === '2026-12-07')?.runs_used,
    2,
  );

  // Pick starter pet before midnight
  const pickStarter = await pickTournamentCard(uid, { choiceIndex: 0 }, { supabase: db, now: preMidnight2 });
  assert.equal(pickStarter.success, true);

  // Cross midnight 00:00 UTC+7 -> 2026-12-08 00:04 UTC+7 (2026-12-07T17:04:00.000Z)
  // Run #2 continues seamlessly across midnight WITHOUT cutting off and WITHOUT charging 2026-12-08 runs!
  const postMidnight = new Date('2026-12-07T17:04:00.000Z');
  const adv1 = await advanceTournamentStage(uid, { supabase: db, now: postMidnight, rng: () => 0.2, preRender: false });
  assert.equal(adv1.success, true);
  assert.equal(adv1.advanced, true);
  assert.equal(adv1.stage_fought, 1);

  const newDayRow = db.tables.get('user_tournament_daily').find((r) => r.user_id === uid && r.date_key === '2026-12-08');
  assert.equal(Number(newDayRow?.runs_used || 0), 0, 'Continuing a pre-midnight run past 00:00 UTC+7 must NOT deduct new day runs');

  // Verify 3rd run on same day is blocked with DAILY_RUN_LIMIT_REACHED
  const uidExhausted = '900000000000000009';
  db.tables.get('users').push({ user_id: uidExhausted, username: 'HetLuot', level: 50, linh_thach: 1000 });
  db.tables.get('user_tournament_daily').push({ user_id: uidExhausted, date_key: '2026-12-07', runs_used: 2, best_stage: 12 });
  const startBlocked = await startTournamentRun(uidExhausted, { supabase: db, now: preMidnight2 });
  assert.equal(startBlocked.success, false);
  assert.equal(startBlocked.error, 'DAILY_RUN_LIMIT_REACHED');
});

// ============================================================================
// TEST 4: 100% Virtual Isolation Spy (ZERO Real Pet/Equip/Domain Touches)
// ============================================================================
test('4. /Tournament 100% Virtual Isolation: ZERO reads/writes on user_pets, user_pet_items, user_domains & virtual user_id="tourn_"+uid', async () => {
  const uid = '900000000000000002';
  const initialRealPets = [
    { pet_id: 777, user_id: uid, pet_type: 'hoa_thach_nham_nham', status: 'injured', discontent: 95, level: 1, star: 1, is_active: true },
  ];
  const initialRealItems = [
    { id: 888, user_id: uid, item_id: 'weapon_common_1', slot: 'weapon', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
  ];
  const initialRealDomains = [
    { id: 999, user_id: uid, entity_kind: 'domain', entity_id: 'domain_common_1', is_equipped: true, quantity: 1 },
  ];

  const db = createSpiedTournamentSupabase({
    users: [{ user_id: uid, username: 'CoLap100', level: 40, linh_thach: 1000 }],
    user_pets: initialRealPets,
    user_pet_items: initialRealItems,
    user_domains: initialRealDomains,
  });

  const now = new Date('2026-12-08T03:00:00.000Z');

  // Verify virtual participant compiler assigns user_id = "tourn_" + uid & ignores real pet injury/discontent
  const vUnit = await compileTournamentVirtualParticipant(uid, {
    username: 'CoLap100',
    pet: { pet_type: 'bach_kim_ho_tu', level: 50, star: 5, enchant_grade: 'C' },
  });
  assert.equal(vUnit.id, `tourn_${uid}`);
  assert.equal(vUnit.ownerUserId, uid);
  assert.equal(vUnit.currentHp, vUnit.maxHp);

  // Full lifecycle: hub -> start -> starter reroll forbidden -> pick starter -> advance Stage 1 -> deck -> chapter reroll (1/chapter) -> pick -> cashout
  const hub0 = await getOrResumeTournamentHub(uid, { supabase: db, now });
  assert.equal(hub0.success, true);

  const st = await startTournamentRun(uid, { supabase: db, now, rng: () => 0.15 });
  assert.equal(st.success, true);

  const starterReroll = await rerollTournamentDeck(uid, { supabase: db, now });
  assert.equal(starterReroll.success, false);
  assert.equal(starterReroll.error, 'STARTER_REROLL_FORBIDDEN');

  const deck0 = await openTournamentPersonalDeck(uid, { supabase: db, now });
  assert.equal(deck0.success, true);
  assert.equal(deck0.ephemeral, true);

  // Give virtual participant strong stats after starter pick so Stage 1 clears deterministically in 1 turn
  const pick0 = await pickTournamentCard(uid, { choiceIndex: 1 }, { supabase: db, now });
  assert.equal(pick0.success, true);
  db.tables.get('tournament_participants')[0].participant_json.blessings.atkPct = 300;
  db.tables.get('tournament_participants')[0].participant_json.blessings.hpPct = 300;

  const adv1 = await advanceTournamentStage(uid, { supabase: db, now, rng: () => 0.2, preRender: false });
  assert.equal(adv1.success, true);
  assert.equal(adv1.stage_won, true);
  assert.equal(adv1.cleared_stage, 1);

  // Chapter I reroll: 1st succeeds, 2nd in same chapter fails with CHAPTER_REROLL_EXHAUSTED
  const rr1 = await rerollTournamentDeck(uid, { supabase: db, now, rng: () => 0.65 });
  assert.equal(rr1.success, true);
  assert.equal(rr1.rerolled, true);

  const rr2 = await rerollTournamentDeck(uid, { supabase: db, now, rng: () => 0.85 });
  assert.equal(rr2.success, false);
  assert.equal(rr2.error, 'CHAPTER_REROLL_EXHAUSTED');

  const pick1 = await pickTournamentCard(uid, { choiceIndex: 0 }, { supabase: db, now });
  assert.equal(pick1.success, true);

  const cash = await cashoutTournamentRun(uid, { supabase: db, now, allSourceLtBonusPct: 0 });
  assert.equal(cash.success, true);
  assert.equal(cash.cleared_stage, 1);
  assert.equal(cash.party_total_lt, 300);

  // STRICT ISOLATION ASSERTIONS: ZERO .from() calls on real combat asset tables!
  for (const forbiddenTable of ['user_pets', 'user_pet_items', 'user_domains', 'explorer_expeditions', 'user_quanli_profiles']) {
    assert.equal(
      db.spy.fromCalls.includes(forbiddenTable),
      false,
      `Virtual /tournament MUST NEVER query or mutate ${forbiddenTable}, got calls: ${JSON.stringify(db.spy.fromCalls)}`,
    );
  }
  assert.deepEqual(db.tables.get('user_pets'), initialRealPets);
  assert.deepEqual(db.tables.get('user_pet_items'), initialRealItems);
  assert.deepEqual(db.tables.get('user_domains'), initialRealDomains);
});

// ============================================================================
// TEST 5: Party 3p, 90s Deadline, >= 5 Auto-Pick AFK Freeze & 100% MaxHP Revive
// ============================================================================
test('5. /Tournament Party 3p, 90s deadline, >= 5 auto-pick AFK reward freeze & 100% MaxHP stage heal / downed ally revive', async () => {
  const leader = '900000000000000011';
  const ally2 = '900000000000000012';
  const ally3Afk = '900000000000000013';

  const db = createSpiedTournamentSupabase({
    users: [
      { user_id: leader, username: 'DoiTruong', level: 80, linh_thach: 1000 },
      { user_id: ally2, username: 'DongDoi2', level: 75, linh_thach: 1000 },
      { user_id: ally3Afk, username: 'CloneTreoMay', level: 10, linh_thach: 1000 },
    ],
    parties: [{ party_id: 'pty_v22_test', leader_id: leader }],
    party_members: [
      { party_id: 'pty_v22_test', user_id: leader, joined_at: '2026-12-08T01:00:00.000Z' },
      { party_id: 'pty_v22_test', user_id: ally2, joined_at: '2026-12-08T01:01:00.000Z' },
      { party_id: 'pty_v22_test', user_id: ally3Afk, joined_at: '2026-12-08T01:02:00.000Z' },
    ],
  });

  let clockMs = Date.parse('2026-12-08T04:00:00.000Z');

  // Non-leader cannot start party tournament
  const nonLeaderStart = await startTournamentRun(ally2, { supabase: db, now: new Date(clockMs) });
  assert.equal(nonLeaderStart.success, false);
  assert.equal(nonLeaderStart.error, 'NOT_PARTY_LEADER');

  // Leader starts -> deducts 1/2 daily run for all 3 party members immediately
  const st = await startTournamentRun(leader, { supabase: db, now: new Date(clockMs), rng: () => 0.2 });
  assert.equal(st.success, true);
  assert.equal(db.tables.get('user_tournament_daily').length, 3);
  for (const r of db.tables.get('user_tournament_daily')) {
    assert.equal(r.runs_used, 1);
  }

  // Non-leader cannot advance or cashout
  const nonLeaderAdv = await advanceTournamentStage(ally2, { supabase: db, now: new Date(clockMs) });
  assert.equal(nonLeaderAdv.error, 'NOT_TOURNAMENT_LEADER');
  const nonLeaderCash = await cashoutTournamentRun(ally2, { supabase: db, now: new Date(clockMs) });
  assert.equal(nonLeaderCash.error, 'NOT_TOURNAMENT_LEADER');

  // Leader & ally2 pick manually, ally3Afk stays AFK
  await pickTournamentCard(leader, { choiceIndex: 0 }, { supabase: db, now: new Date(clockMs) });
  await pickTournamentCard(ally2, { choiceIndex: 1 }, { supabase: db, now: new Date(clockMs) });

  // Make leader powerhouse & make ally2 fragile (low HP/DEF) so ally2 can get knocked down in a stage yet revive at 100% MaxHP next stage!
  const boostLeader = () => {
    const lp = db.tables.get('tournament_participants').find((p) => p.user_id === leader);
    lp.participant_json = makeDominantParticipantJson('hong_mong_dao_lien_co', {
      slot_index: 0,
      username: 'DoiTruong',
      last_manual_stage: lp.participant_json.last_manual_stage || 0,
      pending_deck: lp.participant_json.pending_deck,
    });
  };
  boostLeader();

  // Within 90s (e.g. +30s), advance is blocked waiting for ally3Afk
  const waitRes = await advanceTournamentStage(leader, { supabase: db, now: new Date(clockMs + 30_000), preRender: false });
  assert.equal(waitRes.success, false);
  assert.equal(waitRes.error, 'WAITING_FOR_PARTY_PICKS');
  assert.deepEqual(waitRes.unpicked_user_ids, [ally3Afk]);

  // Run 5 stages where leader & ally2 manually pick while ally3Afk misses the 90s deadline 5 times in a row!
  for (let step = 1; step <= 5; step += 1) {
    clockMs += 91_000; // Past 90s deadline!
    const adv = await advanceTournamentStage(leader, {
      supabase: db,
      now: new Date(clockMs),
      rng: () => 0.25,
      preRender: false,
    });
    assert.equal(adv.success, true, `Stage ${step} advance failed: ${adv.message}`);
    assert.equal(adv.stage_won, true);
    assert.equal(adv.cleared_stage, step);

    const afkRow = db.tables.get('tournament_participants').find((p) => p.user_id === ally3Afk);
    assert.equal(afkRow.auto_pick_streak, step, `Expected auto_pick_streak=${step} at stage ${step}`);
    if (step < 5) {
      assert.equal(afkRow.frozen_reward_stage, null);
    } else {
      assert.equal(afkRow.frozen_reward_stage, 0, '5th consecutive auto-pick must freeze reward stage at last manual stage (0)');
    }

    if (step < 5) {
      await pickTournamentCard(leader, { choiceIndex: 0 }, { supabase: db, now: new Date(clockMs) });
      await pickTournamentCard(ally2, { choiceIndex: 0 }, { supabase: db, now: new Date(clockMs) });
      boostLeader();
    }
  }

  // Even if ally3Afk wakes up and manually picks before Stage 6, auto_pick_streak resets to 0 but frozen_reward_stage stays locked at 0!
  const wakePick = await pickTournamentCard(ally3Afk, { choiceIndex: 2 }, { supabase: db, now: new Date(clockMs) });
  assert.equal(wakePick.success, true);
  assert.equal(wakePick.auto_pick_streak, 0);
  assert.equal(wakePick.frozen_reward_stage, 0, 'Manual pick after freeze must NOT unfreeze frozen_reward_stage');

  // Verify downed ally revive: even if ally2 had 1 HP in a previous battle, compileTournamentVirtualParticipant restores 100% MaxHP!
  const ally2Row = db.tables.get('tournament_participants').find((p) => p.user_id === ally2);
  const revivedUnit = await compileTournamentVirtualParticipant(ally2, ally2Row.participant_json, { slotIndex: 1 });
  assert.equal(revivedUnit.currentHp, revivedUnit.maxHp);
  assert.ok(revivedUnit.maxHp > 500);

  // Cashout at Stage 5: Leader & ally2 earn Stage 5 LT (1,400 LT), while AFK-frozen ally3Afk earns Stage 0 LT (0 LT)!
  const cashParty = await cashoutTournamentRun(leader, {
    supabase: db,
    now: new Date(clockMs),
    allSourceLtBonusPct: 0,
  });
  assert.equal(cashParty.success, true);
  const pLeader = cashParty.players.find((p) => p.user_id === leader);
  const pAlly2 = cashParty.players.find((p) => p.user_id === ally2);
  const pAfk = cashParty.players.find((p) => p.user_id === ally3Afk);
  assert.equal(pLeader.final_lt, 1400);
  assert.equal(pAlly2.final_lt, 1400);
  assert.equal(pAfk.effective_reward_stage, 0);
  assert.equal(pAfk.final_lt, 0, 'AFK frozen clone at stage 0 must receive 0 LT');
});

// ============================================================================
// TEST 6: Boss Canvas/WebLog, 15,000 LT POST-BUFF HARD CAP, Reset Card & Idempotency
// ============================================================================
test('6. /Tournament Boss Stages Canvas/WebLog, 15,000 LT/player/run POST-BUFF HARD CAP, Stage 25 0.4% & Stage 30 1.0% Reset Card & idempotent rewards_claimed', async () => {
  // 6a. Reward schedule exact specs (Stage 25 = 0.4%, Stage 30 = 1.0% unique_forge_reset_card + 15% enchant_stone_absolute)
  const spec25 = computeTournamentStageRewardSpec(25);
  assert.equal(spec25.uniqueForgeResetCardChance, 0.004);
  const spec30 = computeTournamentStageRewardSpec(30);
  assert.equal(spec30.baseLt, 15_000);
  assert.equal(spec30.chaos_essence_shard, 2);
  assert.equal(spec30.chan_than_binh_manh, 1);
  assert.equal(spec30.enchantStoneAbsoluteChance, 0.15);
  assert.equal(spec30.uniqueForgeResetCardChance, 0.01);

  const uid25 = '900000000000000025';
  const uid30 = '900000000000000030';
  const now = new Date('2026-12-08T06:00:00.000Z');

  const db = createSpiedTournamentSupabase({
    users: [
      { user_id: uid25, username: 'Cap25Tester', level: 95, linh_thach: 1000 },
      { user_id: uid30, username: 'QuanQuan30', level: 100, linh_thach: 2000 },
    ],
    user_tournament_daily: [
      { user_id: uid25, date_key: '2026-12-08', runs_used: 1, best_stage: 25 },
      { user_id: uid30, date_key: '2026-12-08', runs_used: 1, best_stage: 29 },
    ],
    tournament_runs: [
      {
        run_id: 'tourn_cap25',
        leader_user_id: uid25,
        party_size: 1,
        status: 'drafting',
        current_stage: 25,
        stage_deadline_at: new Date(now.getTime() + 90_000).toISOString(),
        started_date: '2026-12-08',
        state_json: { member_ids: [uid25], cleared_stage: 25 },
        last_summary_json: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      },
      {
        run_id: 'tourn_boss30',
        leader_user_id: uid30,
        party_size: 1,
        status: 'drafting',
        current_stage: 29,
        stage_deadline_at: new Date(now.getTime() + 90_000).toISOString(),
        started_date: '2026-12-08',
        state_json: { member_ids: [uid30], cleared_stage: 29 },
        last_summary_json: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      },
    ],
    tournament_participants: [
      {
        run_id: 'tourn_cap25',
        user_id: uid25,
        status: 'active',
        picked_pet_type: 'bach_kim_ho_tu',
        auto_pick_streak: 0,
        frozen_reward_stage: null,
        total_damage_dealt: 1_250_000,
        rewards_claimed: false,
        participant_json: makeDominantParticipantJson('bach_kim_ho_tu', { last_manual_stage: 25 }),
        updated_at: now.toISOString(),
      },
      {
        run_id: 'tourn_boss30',
        user_id: uid30,
        status: 'active',
        picked_pet_type: 'hong_mong_dao_lien_co',
        auto_pick_streak: 0,
        frozen_reward_stage: null,
        total_damage_dealt: 3_500_000,
        rewards_claimed: false,
        participant_json: makeDominantParticipantJson('hong_mong_dao_lien_co', { last_manual_stage: 29 }),
        updated_at: now.toISOString(),
      },
    ],
  });

  // 6b. Stage 25 Cashout with +100% LT buff (10,100 * 2 = 20,200 uncapped -> clamped to 15,000 LT!) & rng=0.002 (< 0.004 -> drops unique_forge_reset_card!)
  const cash25 = await cashoutTournamentRun(uid25, {
    supabase: db,
    now,
    rng: () => 0.002,
    allSourceLtBonusPct: 100,
  });
  assert.equal(cash25.success, true);
  assert.equal(cash25.players[0].boosted_lt_uncapped, 20_200);
  assert.equal(cash25.players[0].final_lt, 15_000, 'POST-BUFF LT must NEVER exceed 15,000 LT hard cap');
  assert.equal(cash25.players[0].granted_items.unique_forge_reset_card, 1, 'Stage 25 rng < 0.004 must grant unique_forge_reset_card');
  assert.equal(db.tables.get('users').find((u) => u.user_id === uid25).linh_thach, 16_000);

  // Idempotent double-cashout check -> REWARDS_ALREADY_CLAIMED, 0 extra LT!
  const dupCash25 = await cashoutTournamentRun(uid25, {
    supabase: db,
    now,
    rng: () => 0.001,
    allSourceLtBonusPct: 100,
  });
  assert.equal(dupCash25.success, false);
  assert.equal(dupCash25.error, 'REWARDS_ALREADY_CLAIMED');
  assert.equal(dupCash25.already_claimed, true);
  assert.equal(db.tables.get('users').find((u) => u.user_id === uid25).linh_thach, 16_000, 'Double cashout must NEVER double-grant LT');

  // 6c. Boss Stage 30 Clear with +200% LT buff (15,000 * 3 = 45,000 uncapped -> clamped to 15,000 LT!), Canvas Battle Card + 6h Web Log & 1.0% Reset Card!
  // Switch RNG to 0.005 strictly AFTER stage damage is written (post-battle, right before settleTournamentRunAndBuildSummary drop rolls!)
  const combatRng = createSeededTournamentRng('seed_hong_mong_dao_lien_co');
  const writeCountBefore30 = db.spy.writeCalls.length;
  const win30 = await advanceTournamentStage(uid30, {
    supabase: db,
    now,
    rng: () => (db.spy.writeCalls.length > writeCountBefore30 ? 0.005 : combatRng()),
    allSourceLtBonusPct: 200,
    preRender: false,
  });
  assert.equal(win30.success, true);
  assert.equal(win30.is_boss_stage, true);
  assert.equal(win30.stage_fought, 30);
  assert.equal(win30.stage_won, true);
  assert.equal(win30.end_reason, 'victory');
  assert.equal(win30.status, 'completed');
  assert.match(win30.battle_image_url, /^https?:\/\/.+\.webp/i);
  assert.match(win30.web_log_url, /^https?:\/\/.+\/view/i);
  assert.equal(win30.players[0].boosted_lt_uncapped, 45_000);
  assert.equal(win30.players[0].final_lt, 15_000, 'Stage 30 victory POST-BUFF LT must strictly cap at 15,000 LT');
  assert.equal(win30.players[0].granted_items.chaos_essence_shard, 2);
  assert.equal(win30.players[0].granted_items.chan_than_binh_manh, 1);
  assert.equal(win30.players[0].granted_items.enchant_stone_absolute, 1);
  assert.equal(win30.players[0].granted_items.unique_forge_reset_card, 1);
  assert.equal(db.tables.get('users').find((u) => u.user_id === uid30).linh_thach, 17_000);
});

// ============================================================================
// TEST 7: Express /api/tournament/* Routes & BotGhost Multi-Field Error Envelope
// ============================================================================
test('7. Express /api/tournament/* HTTP routes & server.js / updateGateService multi-field BotGhost error envelope', async () => {
  // 7a. Unit check on backfillBotGhostErrorFields, updateGateService v2.3 envelope & +2.000 LT + 3× fish_feed_basic ack
  const gateSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'updateGateService.js'), 'utf8');
  for (const key of ['view_title', 'view_description', 'embed_title', 'error_title', 'f1_name', 'f6_value', 'battle_image_url', 'web_log_url']) {
    assert.ok(gateSrc.includes(`${key}:`), `updateGateService.js UPDATE_ACK_REQUIRED payload missing ${key}`);
  }

  __resetUpdateGateTestStore({
    '900000000000000077': { linh_thach: 500, last_seen_update_version: '2.6' },
  });
  try {
    const standaloneGate = await checkUpdateGate('900000000000000077');
    assert.equal(standaloneGate.version, '2.7');
    const ackV27 = await acknowledgeUpdate('900000000000000077');
    assert.equal(ackV27.success, true);
    assert.equal(ackV27.granted_lt, 0);
    assert.equal(ackV27.acknowledged_version, '2.7');
    assert.equal(ackV27.granted_items?.[0]?.item_id, 'wish_silk_ribbon');
    assert.equal(ackV27.granted_items?.[0]?.quantity, 2);
  } finally {
    __resetUpdateGateTestStore(null);
  }

  assert.equal(isBotGhostExpressApiPath('/api/quanli/live-meta'), false, '/api/quanli/live-meta must be excluded from BotGhost Express envelope');
  assert.equal(isBotGhostExpressApiPath('/api/tournament/start'), true);

  const enrichedErr = backfillBotGhostErrorFields({ success: false, error: 'TEST_ERR', message: 'Thử nghiệm lỗi' });
  for (const key of ['title', 'description', 'message', 'view_title', 'view_description', 'embed_title', 'embed', 'f1_name', 'f1_value', 'f6_name', 'f6_value']) {
    assert.ok(enrichedErr[key] !== undefined && String(enrichedErr[key]).length > 0, `backfillBotGhostErrorFields missing ${key}`);
  }
  assert.equal(enrichedErr.has_image, 'false');
  for (const imgKey of ['image_url', 'thumbnail_url', 'map_image_url', 'evolved_image_url', 'battle_image_url', 'banner_image_url', 'web_log_url']) {
    assert.equal(enrichedErr[imgKey], '', `backfillBotGhostErrorFields must default ${imgKey} to empty string`);
  }
  assert.equal(enrichedErr.description, 'Thử nghiệm lỗi');
  assert.equal(enrichedErr.view_description, 'Thử nghiệm lỗi');
  assert.equal(enrichedErr.f1_name, '\u200b');

  // 7b. Live HTTP contract against Express app
  const uid = '900000000000000078';
  const prevApiKey = process.env.BACKEND_API_KEY;
  process.env.BACKEND_API_KEY = 'wave5_test_api_key';
  clearUpdateGateCache(uid);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const authHeaders = {
    'Content-Type': 'application/json',
    'x-api-key': 'wave5_test_api_key',
  };

  try {
    const postRoutes = [
      '/api/tournament/start',
      '/api/tournament/deck',
      '/api/tournament/pick',
      '/api/tournament/reroll',
      '/api/tournament/advance',
      '/api/tournament/cashout',
    ];

    markUserAckedInCache(uid, CURRENT_UPDATE_VERSION);

    for (const route of postRoutes) {
      const noKeyRes = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: uid }),
      });
      assert.ok([401, 403].includes(noKeyRes.status), `Expected 401/403 without x-api-key on ${route}`);
      const noKeyJson = await noKeyRes.json();
      assert.ok(noKeyJson.title && noKeyJson.description && noKeyJson.view_description, `${route} 401 must carry BotGhost error fields`);

      const badUidRes = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ userId: '{user_id}' }),
      });
      assert.equal(badUidRes.status, 400, `Expected 400 on INVALID_USER_ID for ${route}`);
      const badJson = await badUidRes.json();
      assert.equal(badJson.error, 'INVALID_USER_ID');
      assert.ok(badJson.title && badJson.description && badJson.f1_name);
    }

    const badHub = await fetch(`${baseUrl}/api/tournament/hub/invalid_uid`);
    assert.equal(badHub.status, 400);

    const hubStandalone = await fetch(`${baseUrl}/api/tournament/hub/${uid}`);
    assert.ok([200, 503].includes(hubStandalone.status));
    const hubJson = await hubStandalone.json();
    assert.ok(hubJson.title && hubJson.description && hubJson.message);
    assert.equal(typeof hubJson.web_log_url, 'string');

    // Non-BotGhost route (/api/wiki/me) must NOT be polluted with f1_name..f6_value
    const wikiUnauth = await fetch(`${baseUrl}/api/wiki/me`);
    assert.equal(wikiUnauth.status, 401);
    const wikiJson = await wikiUnauth.json();
    assert.equal(wikiJson.f1_name, undefined, '/api/wiki/me must stay clean without BotGhost f1_name fields');

    // Malformed JSON -> 400 application/json (BotGhost-safe envelope on BotGhost routes, clean JSON on admin routes, NEVER text/html)
    const badJsonBotGhost = await fetch(`${baseUrl}/api/tournament/start`, {
      method: 'POST',
      headers: authHeaders,
      body: '{"broken_json":',
    });
    assert.equal(badJsonBotGhost.status, 400);
    assert.equal(badJsonBotGhost.headers.get('cache-control'), 'no-store');
    assert.match(String(badJsonBotGhost.headers.get('content-type') || ''), /application\/json/i);
    const badJsonBgPayload = await badJsonBotGhost.json();
    assert.equal(badJsonBgPayload.ok, false);
    assert.equal(badJsonBgPayload.error, 'INVALID_JSON');
    assert.ok(badJsonBgPayload.summary_text && badJsonBgPayload.summary_text.length > 0);
    assert.equal(badJsonBgPayload.webLogUrl, 'https://wiki.thodong.com/');
    assert.equal(badJsonBgPayload.f1_name, '\u200b');

    const badJsonAdmin = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
      method: 'POST',
      headers: authHeaders,
      body: '{"broken_json":',
    });
    assert.equal(badJsonAdmin.status, 400);
    assert.equal(badJsonAdmin.headers.get('cache-control'), 'no-store');
    assert.match(String(badJsonAdmin.headers.get('content-type') || ''), /application\/json/i);
    const badJsonAdminPayload = await badJsonAdmin.json();
    assert.equal(badJsonAdminPayload.ok, false);
    assert.equal(badJsonAdminPayload.error, 'INVALID_JSON');
    assert.equal(badJsonAdminPayload.f1_name, undefined);

    // /api/admin/invalidate-cache MUST fail closed (401) even when BACKEND_API_KEY is unset!
    const prevRouterSecret = process.env.ROUTER_ADMIN_SECRET;
    try {
      delete process.env.BACKEND_API_KEY;
      process.env.ROUTER_ADMIN_SECRET = 'wave5_router_secret_test';
      const invUnauth = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      assert.equal(invUnauth.status, 401, '/api/admin/invalidate-cache must fail closed 401 when BACKEND_API_KEY is unset');

      const invBearerOk = await fetch(`${baseUrl}/api/admin/invalidate-cache`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer wave5_router_secret_test',
        },
        body: '{}',
      });
      assert.equal(invBearerOk.status, 200, '/api/admin/invalidate-cache must accept valid Bearer ROUTER_ADMIN_SECRET');
    } finally {
      if (prevRouterSecret === undefined) delete process.env.ROUTER_ADMIN_SECRET;
      else process.env.ROUTER_ADMIN_SECRET = prevRouterSecret;
      process.env.BACKEND_API_KEY = 'wave5_test_api_key';
    }
  } finally {
    clearUpdateGateCache(uid);
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    await new Promise((resolve) => server.close(resolve));
  }
});

// ============================================================================
// TEST 8: /updates v2.3 & v2.2 Changelogs & BotGhost Wave 5 + Hotfix Offline Graphs
// ============================================================================
test('8. /updates v2.3 Changelog, BotGhost Wave 5 (/tournament, /updates) & Hotfix patchInvAndLuyendanWhoCanPress validation', () => {
  // 8a. Changelog v2.7 + historical v2.4/v2.3/v2.2 integrity
  assert.equal(LATEST_VERSION, '2.7');
  assert.equal(CURRENT_UPDATE_VERSION, '2.7');
  assert.equal(CHANGELOGS[0].version, '2.7');
  assert.equal(V23_CHANGELOG.ack_reward_lt, 2000);
  assert.equal(V22_CHANGELOG.ack_reward_lt, 1500);

  const v23Page1 = getChangelogPayload('2.3', 1);
  const v23Page2 = getChangelogPayload('2.3', 2);
  assert.equal(v23Page1.success, true);
  assert.equal(v23Page2.success, true);
  assert.equal(v23Page1.total_pages, 2);
  assert.equal(v23Page1.ack_reward_lt, 2000);
  assert.ok(v23Page1.description.length < 3950, `v2.3 Page 1 exceeds 3950 chars (${v23Page1.description.length})`);
  assert.ok(v23Page2.description.length < 3950, `v2.3 Page 2 exceeds 3950 chars (${v23Page2.description.length})`);

  const page1Payload = getChangelogPayload('2.2', 1);
  const page2Payload = getChangelogPayload('2.2', 2);
  assert.equal(page1Payload.success, true);
  assert.equal(page2Payload.success, true);
  assert.equal(page1Payload.total_pages, 2);
  assert.equal(page1Payload.ack_reward_lt, 1500);
  assert.ok(page1Payload.description.length < 3950, `Page 1 exceeds 3950 chars (${page1Payload.description.length})`);
  assert.ok(page2Payload.description.length < 3950, `Page 2 exceeds 3950 chars (${page2Payload.description.length})`);

  const allV22Text = [
    V23_CHANGELOG.title,
    V23_CHANGELOG.summary || '',
    v23Page1.title,
    v23Page1.description,
    v23Page2.title,
    v23Page2.description,
    V22_CHANGELOG.title,
    V22_CHANGELOG.summary || '',
    page1Payload.title,
    page1Payload.description,
    page2Payload.title,
    page2Payload.description,
  ].join('\n');

  assert.equal(UNICODE_EMOJI_RE.test(allV22Text), false, 'v2.2/v2.3 changelogs must contain 0 Unicode pictograph emojis');
  assert.equal(WINRATE_LEAK_RE.test(allV22Text), false, 'v2.2/v2.3 changelogs must NEVER leak 45%/55% minigame rates');
  assert.equal(/\u00A0\u00A0\u00A0\u00A0↳/.test(allV22Text), false, 'v2.2/v2.3 changelogs must use single-level ↳ only');
  assert.match(allV22Text, /Linh Ngư Trì/);
  assert.match(allV22Text, /\/tournament/);
  assert.match(allV22Text, /\/cauca/);
  assert.match(allV22Text, /15\.000 LT/);

  // 8b. /tournament & /updates BotGhost offline graph validation + LZString roundtrip
  const tournSpec = buildTournamentV22Command();
  assert.ok(tournSpec.elements.length <= 1800, `/tournament must stay <= 1800 elements, got ${tournSpec.elements.length}`);
  assertStrictBotGhostGraph(tournSpec, 'tournament');

  const tournLz = LZString.compressToBase64(JSON.stringify(tournSpec.elements));
  assert.deepEqual(validateGraph(JSON.parse(LZString.decompressFromBase64(tournLz))), []);

  const deckBtn = tournSpec.elements.find((e) => e.id === 'tn_btn_deck');
  assert.equal(deckBtn?.data?.data?.who_can_press, 'everyone', 'Party members must be allowed to press [Bốc 3 Thẻ Cơ Duyên]');
  const deckEph = tournSpec.elements.find((e) => e.id === 'tn_deck_eph_msg');
  assert.equal(deckEph?.data?.data?.ephemeral, true);
  assert.equal(deckEph?.data?.data?.target?.reply, true);
  for (const leaderBtnId of ['tn_btn_start', 'tn_btn_advance', 'tn_btn_cashout']) {
    const btn = tournSpec.elements.find((e) => e.id === leaderBtnId);
    assert.equal(btn?.data?.data?.who_can_press, 'user', `${leaderBtnId} should be locked to command user`);
  }

  const finishWeblogBtn = tournSpec.elements.find((e) => e.id === 'tn_btn_finish_weblog');
  assert.equal(finishWeblogBtn?.data?.data?.style, 'LINK');
  assert.equal(finishWeblogBtn?.data?.data?.showReplies, undefined, 'LINK button tn_btn_finish_weblog must not set showReplies');
  for (const linkEl of tournSpec.elements.filter((e) => e.type === 'advMessageButton' && e.data?.data?.style === 'LINK')) {
    assert.equal(linkEl.data.data.showReplies, undefined, `Tournament LINK button ${linkEl.id} must not set showReplies`);
  }

  const updSpec = buildUpdatesV22Command();
  assertStrictBotGhostGraph(updSpec, 'updates');
  for (const linkEl of updSpec.elements.filter((e) => e.type === 'advMessageButton' && e.data?.data?.style === 'LINK')) {
    assert.equal(linkEl.data.data.showReplies, undefined, `Updates LINK button ${linkEl.id} must not set showReplies`);
  }
  const updLz = LZString.compressToBase64(JSON.stringify(updSpec.elements));
  assert.deepEqual(validateGraph(JSON.parse(LZString.decompressFromBase64(updLz))), []);
  // Ensure edit messages (upds_p1_msg, upds_p2_msg, upds_hist_msg) do NOT attach a Wiki link button that would wipe upds_msg_0 components!
  for (const removedBtnId of ['upds_btn_wiki_1', 'upds_btn_wiki_2', 'upds_btn_wiki_hist']) {
    assert.equal(updSpec.elements.some((e) => e.id === removedBtnId), false, `${removedBtnId} must be removed so editing upds_msg_0 preserves Row 1/Row 2 components`);
  }
  assert.ok(updSpec.elements.some((e) => e.id === 'upds_btn_wiki_0'), 'upds_msg_0 must keep upds_btn_wiki_0');

  // 8c. Hotfix patchInvAndLuyendanWhoCanPress: deterministic unit test + live botghost_v2_2_pre_sweep_backup.json
  const syntheticTree = [
    { id: 'root', type: 'root', data: { title: 'inv', data: { command_type: 'slash', validated: true } } },
    { id: 'btn_open', type: 'advMessageButton', data: { node_options: {}, data: { type: 'button', style: 'PRIMARY', label: 'Bộ 1', validated: true } } },
    { id: 'btn_link', type: 'advMessageButton', data: { node_options: {}, data: { type: 'button', style: 'LINK', URL: 'https://wiki.thodong.com/', label: 'Wiki', validated: true } } },
    { id: 'sel_open', type: 'advMessageSelectMenu', data: { node_options: {}, data: { type: 'adv_select_menu', placeholder: 'Chọn', who_can_press: 'everyone', validated: true } } },
    {
      id: 'msg_v2',
      type: 'action',
      data: {
        node_options: {},
        data: {
          type: 'advanced_message',
          useComponentsV2: true,
          componentsV2Data: {
            components: [
              {
                type: 9,
                accessory: { type: 2, style: 'SECONDARY', label: 'Nút Accessory' },
                components: [
                  { type: 2, style: 'SUCCESS', label: 'Nút V2' },
                  { type: 2, style: 'LINK', url: 'https://wiki.thodong.com/', label: 'Link V2' },
                ],
              },
            ],
          },
        },
      },
    },
  ];
  const synthPatched = patchInvAndLuyendanWhoCanPress(LZString.compressToBase64(JSON.stringify(syntheticTree)));
  assert.equal(Array.isArray(synthPatched), true, 'patchInvAndLuyendanWhoCanPress must return an elements Array');
  assert.equal(typeof synthPatched.compressed_tree, 'string', 'patched result must expose compressed_tree string');
  assert.equal(synthPatched.patchedCount, 4, 'Expected 4 patched components (btn_open, sel_open, v2 accessory, v2 button)');
  assert.equal(synthPatched[1].data.data.who_can_press, 'user');
  assert.equal(synthPatched[2].data.data.who_can_press, undefined, 'LINK button must remain unlocked');
  assert.equal(synthPatched[3].data.data.who_can_press, 'user');
  const v2Section = synthPatched[4].data.data.componentsV2Data.components[0];
  assert.equal(v2Section.accessory.who_can_press, 'user', 'walkV2 must recurse comp.accessory');
  assert.equal(v2Section.components[0].who_can_press, 'user');
  assert.equal(v2Section.components[1].who_can_press, undefined, 'V2 LINK button must remain unlocked');

  const wtBackup = path.join(ROOT, 'tmp', 'botghost_v2_2_pre_sweep_backup.json');
  const mainBackup = path.resolve(ROOT, '..', '..', 'tmp', 'botghost_v2_2_pre_sweep_backup.json');
  const backupPath = fs.existsSync(wtBackup) ? wtBackup : mainBackup;
  if (fs.existsSync(backupPath)) {
    const rawBackup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    const list = Array.isArray(rawBackup?.slash)
      ? rawBackup.slash
      : (Array.isArray(rawBackup) ? rawBackup : Object.values(rawBackup.commands || rawBackup));
    for (const cmdName of ['inv', 'luyendan']) {
      const found = list.find((c) => c?.name === cmdName && c?.compressed_tree);
      assert.ok(found, `Expected ${cmdName} in backup ${backupPath}`);
      const beforeEls = JSON.parse(LZString.decompressFromBase64(found.compressed_tree));
      const patched = patchInvAndLuyendanWhoCanPress(found.compressed_tree);
      assert.equal(Array.isArray(patched), true, `${cmdName} patched result must be an Array`);
      assert.equal(typeof patched.compressed_tree, 'string', `${cmdName} patched.compressed_tree must be a string`);
      const afterEls = JSON.parse(LZString.decompressFromBase64(patched.compressed_tree));
      assert.equal(afterEls.length, beforeEls.length, `${cmdName} element count must not change`);
      assert.deepEqual(
        afterEls.map((e) => e.id),
        beforeEls.map((e) => e.id),
        `${cmdName} node/edge IDs must remain 100% identical`,
      );
      assert.deepEqual(validateGraph(afterEls), [], `${cmdName} patched tree must have 0 graph errors`);

      const unlockedRemaining = afterEls.filter((el) => {
        if (el?.type !== 'advMessageButton' && el?.type !== 'advMessageSelectMenu') return false;
        const inner = el?.data?.data;
        if (!inner) return false;
        if (el.type === 'advMessageButton' && (String(inner.style || '').toUpperCase() === 'LINK' || String(inner.style) === '5' || Boolean(inner.URL || inner.url))) return false;
        const cur = String(inner.who_can_press || '').trim().toLowerCase();
        return !cur || cur === 'everyone' || cur === 'any';
      });
      assert.equal(unlockedRemaining.length, 0, `${cmdName} must have 0 unlocked interactive buttons/menus left`);
    }
  }
});

// ============================================================================
// TEST 9: Wiki Sync (71 Commands, #tournament, Read-Only /me & VM Rendering)
// ============================================================================
test('9. Wiki Sync: 71 commands, #tournament guide, wikiService, 100% read-only wikiMeService & /me/ VM rendering', async () => {
  // 9a. Built sumi-wiki JSONs, R2 manifest parity, 0 Unicode emojis & 0 secret leaks
  const commandsJson = JSON.parse(fs.readFileSync(path.join(WIKI_DATA_DIR, 'commands.json'), 'utf8'));
  const cmds = Array.isArray(commandsJson) ? commandsJson : commandsJson.commands;
  assert.equal(cmds.length, 70, `Expected 70 commands in sumi-wiki/data/commands.json, got ${cmds.length}`);
  const tournCmd = cmds.find((c) => (c.name || c.command) === '/tournament');
  assert.ok(tournCmd, 'Missing /tournament in commands.json');
  const updatesCmd = cmds.find((c) => (c.name || c.command) === '/updates');
  assert.match(JSON.stringify(updatesCmd), /v2\.7/);

  const guidesJson = JSON.parse(fs.readFileSync(path.join(WIKI_DATA_DIR, 'guides.json'), 'utf8'));
  assert.equal(guidesJson.tournament_showcase?.stages?.length, 30);
  assert.equal(guidesJson.tournament_showcase?.chapters?.length, 6);
  const tournGuide = (guidesJson.categories || []).find((c) => c.id === 'tournament');
  assert.ok(tournGuide, 'Missing #tournament category in guides.json');
  assert.equal(tournGuide.chapters?.length, 6);

  const r2Manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'config', 'r2_manifest.json'), 'utf8'));
  const parity = verifyWikiManifestParity(r2Manifest);
  assert.equal(parity.ok, true, `Wiki R2 parity mismatch: ${JSON.stringify(parity.mismatches.slice(0, 3))}`);

  const walkWiki = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkWiki(full);
      else if (/\.(html|js|css|json)$/i.test(ent.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        assert.equal(UNICODE_EMOJI_RE.test(txt), false, `Unicode emoji found in ${full}`);
        assert.equal(WINRATE_LEAK_RE.test(txt), false, `Winrate leak found in ${full}`);
      }
    }
  };
  walkWiki(WIKI_DIR);

  // 9b. Discord /wiki service mentions /cauca & /tournament
  const battleTopic = getWikiData('tournament');
  assert.equal(battleTopic.category, 'battle');
  assert.match(JSON.stringify(battleTopic), /\/tournament/);
  const overviewTopic = getWikiData('overview');
  assert.match(JSON.stringify(overviewTopic), /\/cauca/);
  assert.match(JSON.stringify(overviewTopic), /\/tournament/);

  // 9c. 100% Read-Only wikiMeService tournament snapshot
  const uid = '900000000000000099';
  const now = new Date('2026-12-08T08:00:00.000Z');
  const meDb = createSpiedTournamentSupabase({
    users: [{ user_id: uid, username: 'TienPhuViewer', level: 88, linh_thach: 25_000 }],
    user_tournament_daily: [
      { user_id: uid, date_key: '2026-12-07', runs_used: 2, best_stage: 25 },
      { user_id: uid, date_key: '2026-12-08', runs_used: 1, best_stage: 14 },
    ],
    tournament_runs: [
      {
        run_id: 'tourn_live_14',
        leader_user_id: uid,
        party_size: 2,
        status: 'drafting',
        current_stage: 14,
        stage_deadline_at: new Date(now.getTime() + 60_000).toISOString(),
        started_date: '2026-12-08',
        updated_at: now.toISOString(),
      },
    ],
    tournament_participants: [
      {
        run_id: 'tourn_live_14',
        user_id: uid,
        status: 'active',
        picked_pet_type: 'bach_kim_ho_tu',
        auto_pick_streak: 1,
        frozen_reward_stage: null,
        total_damage_dealt: 420_000,
      },
    ],
  });

  const snap = await getWikiMeSnapshot(
    uid,
    { username: 'TienPhuViewer', globalName: 'Tiên Phủ Đạo Hữu', avatar: '' },
    { supabase: meDb, now },
  );
  assert.equal(snap.ok, true);
  assert.equal(meDb.spy.writeCalls.length, 0, 'getWikiMeSnapshot MUST execute ZERO DB write calls');
  assert.equal(snap.tournament.runs_used, 1);
  assert.equal(snap.tournament.runs_max, 2);
  assert.equal(snap.tournament.best_stage, 25);
  assert.equal(snap.tournament.active_run_stage, 14);
  assert.equal(snap.tournament.active_run?.run_id, 'tourn_live_14');

  // 9d. Execute built sumi-wiki/app.js in node:vm on /me/ to verify Tournament UI tab & summary
  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    className: '',
    style: {},
    dataset: {},
    attributes: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {},
    focus() {},
    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        beginPath() {},
        arc() {},
        fill() {},
        createRadialGradient() { return { addColorStop() {} }; },
      };
    },
  });

  const elements = new Map();
  const seedEl = (id) => {
    const el = makeEl(id);
    elements.set(id, el);
    return el;
  };
  const meRootEl = seedEl('me-root');
  seedEl('me-auth-notice');
  seedEl('wiki-auth-slot');

  const metaIcons = JSON.parse(fs.readFileSync(path.join(WIKI_DATA_DIR, 'meta_icons.json'), 'utf8'));
  const fishingJson = JSON.parse(fs.readFileSync(path.join(WIKI_DATA_DIR, 'fishing.json'), 'utf8'));

  const ctx = vm.createContext({
    console,
    URL,
    URLSearchParams,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 1,
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    matchMedia: (q) => ({ matches: String(q || '').includes('reduce'), addEventListener() {} }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    location: { pathname: '/me/', search: '', hash: '', href: 'https://wiki.thodong.com/me/', assign() {}, reload() {} },
    history: { replaceState() {}, pushState() {} },
    document: {
      body: {
        dataset: { portalPage: 'me' },
        getAttribute: (k) => (k === 'data-portal-page' ? 'me' : null),
        style: {},
        classList: { add() {}, remove() {}, toggle() {} },
        appendChild() {},
      },
      documentElement: { style: { setProperty() {} } },
      title: '',
      querySelector: (sel) => (sel === 'meta[name="sumi-wiki-v"]' ? { getAttribute: () => 'v22test' } : null),
      querySelectorAll: () => [],
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => makeEl(tag),
      addEventListener() {},
    },
    fetch: async (url) => {
      const u = String(url);
      if (u.includes('meta_icons.json')) return { ok: true, status: 200, json: async () => metaIcons };
      if (u.includes('fishing.json')) return { ok: true, status: 200, json: async () => fishingJson };
      if (u.includes('/api/auth/discord/session')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            configured: true,
            authenticated: true,
            user: { id: uid, username: 'TienPhuViewer', global_name: 'Tiên Phủ Đạo Hữu', avatar: '' },
          }),
        };
      }
      if (u.includes('/api/wiki/me')) return { ok: true, status: 200, json: async () => snap };
      return { ok: true, status: 200, json: async () => [] };
    },
  });
  ctx.window = ctx;

  const appJs = fs.readFileSync(path.join(WIKI_DIR, 'app.js'), 'utf8');
  vm.runInContext(appJs, ctx);
  await new Promise((r) => setTimeout(r, 30));

  const renderedMeHtml = meRootEl.innerHTML;
  assert.match(renderedMeHtml, /Giải Đấu \(\/tournament\)/);
  assert.match(renderedMeHtml, /1\/2 lượt/);
  assert.match(renderedMeHtml, /25\/30/);
  assert.match(renderedMeHtml, /14\/30/);
});

// ============================================================================
// TEST 10: Hotfix Wave Full Resilience Suite
// ============================================================================
test('10. Hotfix Wave Resilience: routerCore 18s/10s/14s + safe error payload, atomicLedger PGRST202 fallback, autoRollGacha wall-budget + abort, switchLoadout <= 10 batched writes & postgrest_proxy 1x socket-reset retry', async (t) => {
  // 10a. routerCore.js: BotGhost path detection & safe error payload on POST timeout (504) & HTML 502, while /api/wiki/me stays clean
  assert.equal(isBotGhostRouterApiPath('/api/roll/auto'), true);
  assert.equal(isBotGhostRouterApiPath('/api/inv/123456789012345678'), true);
  assert.equal(isBotGhostRouterApiPath('/api/tournament/start'), true);
  assert.equal(isBotGhostRouterApiPath('/api/wiki/me'), false);
  assert.equal(isBotGhostRouterApiPath('/api/quanli/live-meta'), false);
  assert.equal(isBotGhostRouterApiPath('/api/auth/discord/login'), false);
  assert.equal(isBotGhostRouterApiPath('/api/admin/invalidate-cache'), false);

  const safePayload = buildBotGhostSafeRouterErrorPayload({ error: 'UPSTREAM_TIMEOUT_NO_RETRY', mode: 'TUF', node: 'tuf' });
  assert.equal(safePayload.ok, false);
  assert.equal(safePayload.success, false);
  assert.ok(safePayload.title && safePayload.description && safePayload.message && safePayload.view_description);
  assert.ok(safePayload.summary_text && safePayload.summary_text.length > 0, 'routerCore BotGhost error payload must include non-empty summary_text');
  assert.equal(safePayload.webLogUrl, 'https://wiki.thodong.com/', 'routerCore BotGhost error payload must include valid HTTPS webLogUrl');
  assert.equal(safePayload.f1_name, '\u200b');
  assert.equal(safePayload.f6_value, '\u200b');

  // Verify server.js & updateGateService BotGhost error envelopes also expose summary_text + valid HTTPS webLogUrl
  const serverBackfillCheck = backfillBotGhostErrorFields({ success: false, error: 'ENV_CHECK', message: 'Lỗi đồng bộ' });
  assert.equal(serverBackfillCheck.summary_text, 'Lỗi đồng bộ');
  assert.equal(serverBackfillCheck.webLogUrl, 'https://wiki.thodong.com/');
  // Empty/null webLogUrl or summary_text from a service error MUST be coerced to safe values
  const serverEmptyCoerce = backfillBotGhostErrorFields({ success: false, error: 'EMPTY_URL', message: 'Lỗi mạng', webLogUrl: '', summary_text: '' });
  assert.equal(serverEmptyCoerce.webLogUrl, 'https://wiki.thodong.com/');
  assert.equal(serverEmptyCoerce.summary_text, 'Lỗi mạng');
  const serverNullCoerce = backfillBotGhostErrorFields({ success: false, error: 'NULL_URL', message: 'Lỗi null', webLogUrl: null });
  assert.equal(serverNullCoerce.webLogUrl, 'https://wiki.thodong.com/');
  const gateEnvelopeSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'updateGateService.js'), 'utf8');
  assert.match(gateEnvelopeSrc, /summary_text:\s*gateDesc/);
  assert.match(gateEnvelopeSrc, /webLogUrl:\s*'https:\/\/wiki\.thodong\.com\/'/);

  // Router 500 internal error on BotGhost path sets Cache-Control: no-store + summary_text + valid HTTPS webLogUrl
  const internalBgRes = buildInternalRouterErrorResponse(new Request('https://api.thodong.com/api/tournament/start', { method: 'POST' }));
  assert.equal(internalBgRes.status, 500);
  assert.equal(internalBgRes.headers.get('cache-control'), 'no-store');
  const internalBgJson = await internalBgRes.json();
  assert.ok(internalBgJson.summary_text && internalBgJson.summary_text.length > 0);
  assert.equal(internalBgJson.webLogUrl, 'https://wiki.thodong.com/');

  // Router /api/admin/invalidate-cache rejects non-Bearer Authorization (e.g. Basic) with 401 BEFORE fanning out
  const prevFetchInvCheck = globalThis.fetch;
  let invFanoutCalls = 0;
  globalThis.fetch = async () => {
    invFanoutCalls += 1;
    return new Response('{"ok":true}', { status: 200 });
  };
  try {
    const basicAuthInv = await handleRouterRequest(
      new Request('https://api.thodong.com/api/admin/invalidate-cache', {
        method: 'POST',
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
        body: '{}',
      }),
      { ROUTER_ADMIN_SECRET: 'adm-secret-check' },
    );
    assert.equal(basicAuthInv.status, 401);
    assert.equal(invFanoutCalls, 0, 'Invalid Authorization scheme must fail 401 BEFORE fanning out to nodes');
  } finally {
    globalThis.fetch = prevFetchInvCheck;
  }

  // Intercept globalThis.fetch + setTimeout inspect to verify 18,000ms POST, 14,000ms heavy GET, 10,000ms light GET & HTML 502 conversion
  const origFetch = globalThis.fetch;
  const origSetTimeout = globalThis.setTimeout;
  const recordedTimeouts = [];
  t.after(() => {
    globalThis.fetch = origFetch;
    globalThis.setTimeout = origSetTimeout;
    __resetRoutingModeCacheForTest();
  });

  globalThis.setTimeout = (fn, ms, ...rest) => {
    if (typeof ms === 'number' && [10000, 14000, 18000].includes(ms)) {
      recordedTimeouts.push(ms);
    }
    return origSetTimeout(fn, ms, ...rest);
  };

  // POST /api/roll/auto abort -> 18,000ms hop timeout, NO retry on non-idempotent POST, returns 504 BotGhost JSON!
  let postAttempts = 0;
  __resetRoutingModeCacheForTest();
  globalThis.fetch = async () => {
    postAttempts += 1;
    const err = new Error('The operation was aborted');
    err.name = 'AbortError';
    throw err;
  };
  const postTimeoutRes = await handleRouterRequest(
    new Request('https://api.thodong.com/api/roll/auto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: '123456789012345678' }),
    }),
    { DEFAULT_MODE: 'TUF' },
  );
  assert.equal(postTimeoutRes.status, 504);
  assert.equal(postTimeoutRes.headers.get('cache-control'), 'no-store', 'BotGhost router 504 fallback must set Cache-Control: no-store');
  assert.equal(postAttempts, 1, 'Timed-out non-idempotent POST must NEVER retry on secondary node');
  assert.ok(recordedTimeouts.includes(18000), `Expected 18000ms POST hop timeout, saw ${JSON.stringify(recordedTimeouts)}`);
  const postTimeoutJson = await postTimeoutRes.json();
  assert.equal(postTimeoutJson.error, 'UPSTREAM_TIMEOUT_NO_RETRY');
  assert.ok(postTimeoutJson.description && postTimeoutJson.view_description && postTimeoutJson.f1_name);
  assert.ok(postTimeoutJson.summary_text && postTimeoutJson.webLogUrl === 'https://wiki.thodong.com/');

  // Light GET (/api/daily/123) -> 10,000ms on first hop, fails over to 2nd/last hop (14,000ms), converts upstream gzip HTML 502 & 524 to clean BotGhost JSON (stripping Content-Encoding, Content-Length, ETag, CSP)!
  recordedTimeouts.length = 0;
  __resetRoutingModeCacheForTest();
  globalThis.fetch = async () => new Response('<html>502 Bad Gateway</html>', {
    status: 502,
    headers: {
      'Content-Type': 'text/html',
      'Content-Encoding': 'gzip',
      'Content-Length': '9999',
      'Transfer-Encoding': 'chunked',
      ETag: '"html-502"',
      'Content-Security-Policy': "default-src 'none'",
    },
  });
  const getHtml502Res = await handleRouterRequest(
    new Request('https://api.thodong.com/api/daily/123456789012345678', { method: 'GET' }),
    { DEFAULT_MODE: 'LEGACY' }, // chain: ['legacy', 'render'] -> hop 0 = 10000ms, hop 1 (last) = 14000ms
  );
  assert.equal(getHtml502Res.status, 502);
  assert.equal(getHtml502Res.headers.get('content-encoding'), null, 'Rewritten 502 JSON must strip upstream Content-Encoding');
  assert.equal(getHtml502Res.headers.get('content-length'), null, 'Rewritten 502 JSON must strip stale upstream Content-Length');
  assert.equal(getHtml502Res.headers.get('transfer-encoding'), null, 'Rewritten 502 JSON must strip Transfer-Encoding');
  assert.equal(getHtml502Res.headers.get('etag'), null, 'Rewritten 502 JSON must strip upstream ETag');
  assert.equal(getHtml502Res.headers.get('content-security-policy'), null, 'Rewritten 502 JSON must strip upstream CSP');
  assert.ok(recordedTimeouts.includes(10000), 'Primary non-heavy GET hop must use 10,000ms timeout');
  assert.ok(recordedTimeouts.includes(14000), 'Final/heavy GET hop must use 14,000ms timeout');
  const get502Json = await getHtml502Res.json();
  assert.equal(get502Json.error, 'BAD_GATEWAY');
  assert.ok(get502Json.title && get502Json.description && get502Json.f1_name);

  __resetRoutingModeCacheForTest();
  globalThis.fetch = async () => new Response('<html>524 A Timeout Occurred</html>', {
    status: 524,
    headers: {
      'Content-Type': 'text/html',
      'Content-Encoding': 'gzip',
      'Content-Length': '1234',
      ETag: '"cf-524"',
    },
  });
  const getHtml524Res = await handleRouterRequest(
    new Request('https://api.thodong.com/api/tournament/hub/123456789012345678', { method: 'GET' }),
    { DEFAULT_MODE: 'RENDER' },
  );
  assert.equal(getHtml524Res.status, 524);
  assert.equal(getHtml524Res.headers.get('content-encoding'), null, 'Rewritten 524 JSON must strip Content-Encoding: gzip');
  assert.equal(getHtml524Res.headers.get('etag'), null, 'Rewritten 524 JSON must strip ETag');
  const get524Json = await getHtml524Res.json();
  assert.equal(get524Json.error, 'UPSTREAM_GATEWAY_TIMEOUT');
  assert.ok(get524Json.title && get524Json.description && get524Json.f1_name);

  globalThis.fetch = origFetch;
  globalThis.setTimeout = origSetTimeout;

  // 10b. atomicLedger.js: PGRST202 / 42883 missing-RPC fallback
  const pgrstDb = createSpiedTournamentSupabase({
    users: [{ user_id: '910000000000000001', linh_thach: 1000 }],
    user_inventory: [{ user_id: '910000000000000001', item_id: 'enchant_stone', item_category: 'consumable', quantity: 5 }],
  });
  pgrstDb.rpc = async (fnName) => ({
    data: null,
    error: {
      code: 'PGRST202',
      message: `Could not find the function public.${fnName} in the schema cache`,
    },
  });

  const ltAdj = await adjustUserLinhThachAtomic('910000000000000001', 250, { client: pgrstDb });
  assert.equal(ltAdj.ok, true);
  assert.equal(ltAdj.newBalance, 1250);

  // Optimistic CAS conflict retry on adjustUserLinhThachAtomic fallback
  let casReadCount = 0;
  let casUpdateCalls = 0;
  const casDb = {
    from(tbl) {
      assert.equal(tbl, 'users');
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  casReadCount += 1;
                  return { data: { linh_thach: casReadCount === 1 ? 1000 : 1100 }, error: null };
                },
              };
            },
          };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq(_col, expectedLt) {
                  return {
                    async select() {
                      casUpdateCalls += 1;
                      if (casUpdateCalls === 1) {
                        assert.equal(expectedLt, 1000);
                        return { data: [], error: null }; // Simulated concurrent write CAS miss!
                      }
                      assert.equal(expectedLt, 1100);
                      return { data: [{ linh_thach: patch.linh_thach }], error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const casRes = await adjustUserLinhThachAtomic('910000000000000001', 50, { client: casDb });
  assert.equal(casRes.ok, true);
  assert.equal(casRes.newBalance, 1150);
  assert.equal(casUpdateCalls, 2, 'Optimistic CAS fallback must retry on empty update match');

  // Optimistic CAS on SQL NULL linh_thach MUST use .is('linh_thach', null) instead of .eq('linh_thach', 0)
  let nullCasUsedIs = false;
  const nullCasDb = {
    from(tbl) {
      assert.equal(tbl, 'users');
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: { linh_thach: null }, error: null };
                },
              };
            },
          };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq() {
                  throw new Error('SQL NULL CAS must NOT call .eq(linh_thach, 0)');
                },
                is(col, val) {
                  assert.equal(col, 'linh_thach');
                  assert.equal(val, null);
                  nullCasUsedIs = true;
                  return {
                    async select() {
                      return { data: [{ linh_thach: patch.linh_thach }], error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const nullCasRes = await adjustUserLinhThachAtomic('910000000000000002', 500, { client: nullCasDb });
  assert.equal(nullCasRes.ok, true, 'SQL NULL linh_thach CAS must succeed via .is(linh_thach, null)');
  assert.equal(nullCasRes.newBalance, 500);
  assert.equal(nullCasUsedIs, true);

  // CAS exhaustion after 4 consecutive concurrent misses returns CONCURRENT_BALANCE_MODIFICATION
  let exhaustedCalls = 0;
  const exhaustCasDb = {
    from() {
      return {
        select() {
          return { eq() { return { async maybeSingle() { return { data: { linh_thach: 1000 }, error: null }; } }; } };
        },
        update() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    async select() {
                      exhaustedCalls += 1;
                      return { data: [], error: null };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const exhaustRes = await adjustUserLinhThachAtomic('910000000000000003', 10, { client: exhaustCasDb });
  assert.equal(exhaustRes.ok, false);
  assert.equal(exhaustRes.error, 'CONCURRENT_BALANCE_MODIFICATION');
  assert.equal(exhaustedCalls, 4, 'CAS must attempt 1 initial + 3 retries before failing');

  const invAdj = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 3, 999, { client: pgrstDb });
  assert.equal(invAdj.ok, true);
  assert.equal(invAdj.newQty, 8);

  // Enforce INT32_MAX overflow guard in adjustInventoryQtyAtomic fallback
  pgrstDb.tables.get('user_inventory').push({
    user_id: '910000000000000001',
    item_id: 'overflow_test_item',
    item_category: 'consumable',
    quantity: 2147483640,
  });
  const invOverflow = await adjustInventoryQtyAtomic('910000000000000001', 'overflow_test_item', 'consumable', 100, null, { client: pgrstDb });
  assert.equal(invOverflow.ok, false);
  assert.equal(invOverflow.error, 'INT32_OVERFLOW');
  assert.equal(invOverflow.newQty, 2147483640);

  // Optimistic CAS conflict retry on adjustInventoryQtyAtomic fallback
  let invCasReads = 0;
  let invCasUpdates = 0;
  const invCasDb = {
    from(tbl) {
      assert.equal(tbl, 'user_inventory');
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      invCasReads += 1;
                      return { data: { quantity: invCasReads === 1 ? 5 : 7 }, error: null };
                    },
                  };
                },
              };
            },
          };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq() {
                  return {
                    eq(_col, expectedQty) {
                      return {
                        async select() {
                          invCasUpdates += 1;
                          if (invCasUpdates === 1) {
                            assert.equal(expectedQty, 5);
                            return { data: [], error: null };
                          }
                          assert.equal(expectedQty, 7);
                          return { data: [{ quantity: patch.quantity }], error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const invCasRes = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 2, 999, { client: invCasDb });
  assert.equal(invCasRes.ok, true);
  assert.equal(invCasRes.newQty, 9);
  assert.equal(invCasUpdates, 2, 'adjustInventoryQtyAtomic CAS fallback must retry on concurrent quantity mismatch');

  // Optimistic CAS fallback stress: delete CAS miss -> retry -> success; 4x exhaustion; null qty (.is); 23505 insert race
  let delCasReads = 0;
  let delCasDeletes = 0;
  const delCasDb = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      delCasReads += 1;
                      return { data: { quantity: delCasReads === 1 ? 1 : 2 }, error: null };
                    },
                  };
                },
              };
            },
          };
        },
        delete() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    eq(_col, expectedQty) {
                      return {
                        async select() {
                          delCasDeletes += 1;
                          assert.equal(expectedQty, 1);
                          return { data: [], error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq() {
                  return {
                    eq(_col, expectedQty) {
                      return {
                        async select() {
                          assert.equal(expectedQty, 2);
                          return { data: [{ quantity: patch.quantity }], error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const delCasRes = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', -1, null, { client: delCasDb });
  assert.equal(delCasRes.ok, true);
  assert.equal(delCasRes.newQty, 1);
  assert.equal(delCasDeletes, 1, 'Delete CAS miss must retry and transition cleanly to update');

  // 4 consecutive CAS misses -> CONCURRENT_INVENTORY_MODIFICATION
  let invExhaustAttempts = 0;
  const invExhaustCasDb = {
    from() {
      return {
        select() {
          return { eq() { return { eq() { return { async maybeSingle() { return { data: { quantity: 3 }, error: null }; } }; } }; } };
        },
        update() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    eq() {
                      return {
                        async select() {
                          invExhaustAttempts += 1;
                          return { data: [], error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const invExhaustRes = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 1, 999, { client: invExhaustCasDb });
  assert.equal(invExhaustRes.ok, false);
  assert.equal(invExhaustRes.error, 'CONCURRENT_INVENTORY_MODIFICATION');
  assert.equal(invExhaustAttempts, 4);

  // null SQL quantity -> uses .is('quantity', null)
  let invUsedIsNull = false;
  const invNullQtyDb = {
    from() {
      return {
        select() {
          return { eq() { return { eq() { return { async maybeSingle() { return { data: { quantity: null }, error: null }; } }; } }; } };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq() {
                  return {
                    is(col, val) {
                      assert.equal(col, 'quantity');
                      assert.equal(val, null);
                      invUsedIsNull = true;
                      return { async select() { return { data: [{ quantity: patch.quantity }], error: null }; } };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const invNullQtyRes = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 3, 999, { client: invNullQtyDb });
  assert.equal(invNullQtyRes.ok, true);
  assert.equal(invNullQtyRes.newQty, 3);
  assert.equal(invUsedIsNull, true);

  // insert 23505 race -> retries and updates newly inserted row
  let insRaceReads = 0;
  let insRaceInserts = 0;
  const insRaceDb = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      insRaceReads += 1;
                      return { data: insRaceReads === 1 ? null : { quantity: 4 }, error: null };
                    },
                  };
                },
              };
            },
          };
        },
        async insert() {
          insRaceInserts += 1;
          return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        },
        update(patch) {
          return {
            eq() {
              return {
                eq() {
                  return {
                    eq(_col, expectedQty) {
                      return {
                        async select() {
                          assert.equal(expectedQty, 4);
                          return { data: [{ quantity: patch.quantity }], error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const insRaceRes = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 2, 999, { client: insRaceDb });
  assert.equal(insRaceRes.ok, true);
  assert.equal(insRaceRes.newQty, 6);
  assert.equal(insRaceInserts, 1);

  // Alchemy postChargeOps partial-failure compensation (saveProfile succeeds, updateUserRow farm_essence fails -> batches_today & LT rolled back!)
  const alcUid = '910000000000000088';
  const alcDb = createSpiedTournamentSupabase({
    users: [{ user_id: alcUid, username: 'DanSu', level: 80, linh_thach: 5000, farm_essence: 100, last_seen_update_version: LATEST_VERSION }],
    user_alchemy_profiles: [{ user_id: alcUid, furnace_level: 5, slot2_unlocked: true, total_batches_completed: 20, daily_date: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), batches_today: 1 }],
    user_alchemy_furnaces: [
      { user_id: alcUid, slot_index: 1, status: 'idle' },
      { user_id: alcUid, slot_index: 2, status: 'idle' },
    ],
  });
  const origAlcFrom = alcDb.from.bind(alcDb);
  let injectedEssenceFailure = false;
  alcDb.from = (tbl) => {
    const qb = origAlcFrom(tbl);
    if (tbl === 'users') {
      const origUpdate = qb.update.bind(qb);
      qb.update = (patch) => {
        if (!injectedEssenceFailure && patch && Object.prototype.hasOwnProperty.call(patch, 'farm_essence')) {
          injectedEssenceFailure = true;
          return {
            eq() {
              return {
                select() {
                  return {
                    async single() {
                      return { data: null, error: { message: 'SIMULATED_ESSENCE_WRITE_FAIL' } };
                    },
                  };
                },
              };
            },
          };
        }
        return origUpdate(patch);
      };
    }
    return qb;
  };
  __setSupabaseMockForAlchemy(alcDb);
  try {
    await assert.rejects(
      () => startBrew(alcUid, 'pill_ess_1'),
      /SIMULATED_ESSENCE_WRITE_FAIL/,
    );
    const alcProfAfter = alcDb.tables.get('user_alchemy_profiles')[0];
    const alcSlotAfter = alcDb.tables.get('user_alchemy_furnaces').find((s) => s.slot_index === 1);
    const alcUserAfter = alcDb.tables.get('users').find((u) => u.user_id === alcUid);
    assert.equal(alcProfAfter.batches_today, 1, 'Alchemy partial failure must compensate batches_today back to previous value');
    assert.equal(alcSlotAfter.status, 'idle', 'Alchemy partial failure must unlock furnace slot back to idle');
    assert.equal(alcUserAfter.linh_thach, 5000, 'Alchemy partial failure must refund LT back to original balance');
  } finally {
    __setSupabaseMockForAlchemy(undefined);
  }

  // Alchemy reverse partial failure (saveProfile fails while updateUserRow farm_essence succeeds -> farm_essence & LT rolled back!)
  const alcRevUid = '910000000000000087';
  const alcRevDb = createSpiedTournamentSupabase({
    users: [{ user_id: alcRevUid, username: 'DanSuRev', level: 80, linh_thach: 5000, farm_essence: 100, last_seen_update_version: LATEST_VERSION }],
    user_alchemy_profiles: [{ user_id: alcRevUid, furnace_level: 5, slot2_unlocked: true, total_batches_completed: 20, daily_date: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), batches_today: 2 }],
    user_alchemy_furnaces: [
      { user_id: alcRevUid, slot_index: 1, status: 'idle' },
      { user_id: alcRevUid, slot_index: 2, status: 'idle' },
    ],
  });
  const origAlcRevFrom = alcRevDb.from.bind(alcRevDb);
  let injectedProfFailure = false;
  alcRevDb.from = (tbl) => {
    const qb = origAlcRevFrom(tbl);
    if (tbl === 'user_alchemy_profiles') {
      const origUpdate = qb.update.bind(qb);
      qb.update = (patch) => {
        if (!injectedProfFailure && patch && Object.prototype.hasOwnProperty.call(patch, 'batches_today')) {
          injectedProfFailure = true;
          return {
            eq() {
              return {
                select() {
                  return {
                    async single() {
                      return { data: null, error: { message: 'SIMULATED_PROFILE_WRITE_FAIL' } };
                    },
                  };
                },
              };
            },
          };
        }
        return origUpdate(patch);
      };
    }
    return qb;
  };
  __setSupabaseMockForAlchemy(alcRevDb);
  try {
    await assert.rejects(
      () => startBrew(alcRevUid, 'pill_ess_1'),
      /SIMULATED_PROFILE_WRITE_FAIL/,
    );
    const revUserAfter = alcRevDb.tables.get('users').find((u) => u.user_id === alcRevUid);
    const revSlotAfter = alcRevDb.tables.get('user_alchemy_furnaces').find((s) => s.slot_index === 1);
    assert.equal(revUserAfter.farm_essence, 100, 'Alchemy reverse partial failure must compensate farm_essence back to 100');
    assert.equal(revUserAfter.linh_thach, 5000, 'Alchemy reverse partial failure must refund LT back to 5000');
    assert.equal(revSlotAfter.status, 'idle', 'Alchemy reverse partial failure must unlock furnace slot back to idle');
  } finally {
    __setSupabaseMockForAlchemy(undefined);
  }

  // Explorer saveUiState: transient DB error MUST NOT flip uiTableSupportsPendingCol = false permanently!
  const expUid = '910000000000000089';
  const expUpsertPayloads = [];
  let expTransientInjected = false;
  const expDb = createSpiedTournamentSupabase({
    users: [{ user_id: expUid, username: 'KhamPhaGia', level: 50, linh_thach: 5000 }],
    user_inventory: [],
    explorer_ui_selections: [],
  });
  const origExpFrom = expDb.from.bind(expDb);
  expDb.from = (tbl) => {
    const qb = origExpFrom(tbl);
    if (tbl === 'explorer_ui_selections') {
      const origUpsert = qb.upsert.bind(qb);
      qb.upsert = (payload, opts) => {
        expUpsertPayloads.push(structuredClone(payload));
        if (!expTransientInjected) {
          expTransientInjected = true;
          return Promise.resolve({ data: null, error: { code: '57P01', message: 'temporary connection reset' } });
        }
        return origUpsert(payload, opts);
      };
    }
    return qb;
  };
  __setSupabaseMockForExplorer(expDb);
  try {
    await selectExplorerPlanStep(expUid, 'food', 'food_tier1');
    await selectExplorerPlanStep(expUid, 'food', 'food_tier1');
    assert.equal(expUpsertPayloads.length, 2, 'Transient error must NOT retry stripped payload or flip uiTableSupportsPendingCol');
    assert.equal(Object.prototype.hasOwnProperty.call(expUpsertPayloads[1], 'pending_food_id'), true, 'Subsequent upsert must still include pending_food_id after transient error');
  } finally {
    __setSupabaseMockForExplorer(undefined);
  }

  // Explorer saveUiState: missing-column error (42703) DOES flip uiTableSupportsPendingCol = false and retries stripped dbRow
  const expColPayloads = [];
  let expMissingColInjected = false;
  const expColDb = createSpiedTournamentSupabase({
    users: [{ user_id: expUid, username: 'KhamPhaGia', level: 50, linh_thach: 5000 }],
    user_inventory: [],
    explorer_ui_selections: [],
  });
  const origExpColFrom = expColDb.from.bind(expColDb);
  expColDb.from = (tbl) => {
    const qb = origExpColFrom(tbl);
    if (tbl === 'explorer_ui_selections') {
      const origUpsert = qb.upsert.bind(qb);
      qb.upsert = (payload, opts) => {
        expColPayloads.push(structuredClone(payload));
        if (!expMissingColInjected && Object.prototype.hasOwnProperty.call(payload, 'pending_food_id')) {
          expMissingColInjected = true;
          return Promise.resolve({ data: null, error: { code: '42703', message: 'column "pending_food_id" does not exist' } });
        }
        return origUpsert(payload, opts);
      };
    }
    return qb;
  };
  __setSupabaseMockForExplorer(expColDb);
  try {
    await selectExplorerPlanStep(expUid, 'food', 'food_tier1');
    assert.equal(expColPayloads.length, 2, '42703 missing column error must retry once without pending_food_id');
    assert.equal(Object.prototype.hasOwnProperty.call(expColPayloads[0], 'pending_food_id'), true);
    assert.equal(Object.prototype.hasOwnProperty.call(expColPayloads[1], 'pending_food_id'), false, 'Retry payload after 42703 must strip pending_food_id');
  } finally {
    __setSupabaseMockForExplorer(undefined);
  }

  // Loadout switchLoadout Wave 1 error inspection: must return success:false LOADOUT_SWITCH_FAILED instead of success:true
  const ldErrUid = '910000000000000090';
  const ldErrDb = createSpiedTournamentSupabase({
    users: [{ user_id: ldErrUid, username: 'LoadoutErr', level: 60, linh_thach: 2000, active_loadout_slot: 1 }],
    user_pets: [{ pet_id: 501, user_id: ldErrUid, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ Tử', is_active: true, status: 'ready', level: 60 }],
    user_pet_items: [],
    user_domains: [],
    user_loadouts: [],
  });
  const origLdFrom = ldErrDb.from.bind(ldErrDb);
  ldErrDb.from = (tbl) => {
    const qb = origLdFrom(tbl);
    if (tbl === 'users') {
      const origUpdate = qb.update.bind(qb);
      qb.update = (patch) => {
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'active_loadout_slot')) {
          return {
            eq() {
              return Promise.resolve({ data: null, error: { message: 'SIMULATED_WAVE1_USERS_FAIL' } });
            },
          };
        }
        return origUpdate(patch);
      };
    }
    return qb;
  };
  __setSupabaseMockForLoadout(ldErrDb);
  __setSupabaseMockForExplorer(ldErrDb);
  __setQuanliHookForLoadoutTest(async () => {});
  try {
    const ldFailRes = await switchLoadout(ldErrUid, 2);
    assert.equal(ldFailRes.success, false, 'switchLoadout must fail when Wave 1 returns { error }');
    assert.equal(ldFailRes.error, 'LOADOUT_SWITCH_FAILED');
  } finally {
    __setSupabaseMockForLoadout(undefined);
    __setSupabaseMockForExplorer(undefined);
    __setQuanliHookForLoadoutTest(null);
  }

  // Loadout switchLoadout Wave 1 user_loadouts.upsert thrown rejection must NOT be swallowed
  const ldUpsertRejDb = createSpiedTournamentSupabase({
    users: [{ user_id: ldErrUid, username: 'LoadoutUpsertRej', level: 60, linh_thach: 2000, active_loadout_slot: 1 }],
    user_pets: [{ pet_id: 501, user_id: ldErrUid, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ Tử', is_active: true, status: 'ready', level: 60 }],
    user_pet_items: [],
    user_domains: [],
    user_loadouts: [],
  });
  const origUpsertRejFrom = ldUpsertRejDb.from.bind(ldUpsertRejDb);
  ldUpsertRejDb.from = (tbl) => {
    const qb = origUpsertRejFrom(tbl);
    if (tbl === 'user_loadouts') {
      qb.upsert = () => Promise.reject(new Error('SIMULATED_UPSERT_REJECT'));
    }
    return qb;
  };
  __setSupabaseMockForLoadout(ldUpsertRejDb);
  __setSupabaseMockForExplorer(ldUpsertRejDb);
  __setQuanliHookForLoadoutTest(async () => {});
  try {
    const ldUpsertFailRes = await switchLoadout(ldErrUid, 2);
    assert.equal(ldUpsertFailRes.success, false, 'switchLoadout must fail when user_loadouts upsert rejects');
    assert.equal(ldUpsertFailRes.status, 500);
    assert.equal(ldUpsertFailRes.error, 'LOADOUT_SWITCH_FAILED');
    assert.match(ldUpsertFailRes.message, /SIMULATED_UPSERT_REJECT/);

    // Falsy rejection (Promise.reject()) must ALSO fail cleanly instead of being silently swallowed
    ldUpsertRejDb.tables.get('users')[0].active_loadout_slot = 1;
    ldUpsertRejDb.from = (tbl) => {
      const qb = origUpsertRejFrom(tbl);
      if (tbl === 'user_loadouts') {
        qb.upsert = () => Promise.reject(undefined);
      }
      return qb;
    };
    const ldFalsyRejRes = await switchLoadout(ldErrUid, 2);
    assert.equal(ldFalsyRejRes.success, false, 'switchLoadout must fail even on falsy rejection');
    assert.equal(ldFalsyRejRes.error, 'LOADOUT_SWITCH_FAILED');
  } finally {
    __setSupabaseMockForLoadout(undefined);
    __setSupabaseMockForExplorer(undefined);
    __setQuanliHookForLoadoutTest(null);
  }

  // Loadout switchLoadout Wave 2 error inspection: Wave 1 succeeds, Wave 2 equip fails -> must return LOADOUT_SWITCH_FAILED
  const ldW2Uid = '910000000000000091';
  const ldW2Db = createSpiedTournamentSupabase({
    users: [{ user_id: ldW2Uid, username: 'LoadoutW2Err', level: 60, linh_thach: 2000, active_loadout_slot: 1 }],
    user_pets: [
      { pet_id: 601, user_id: ldW2Uid, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ 1', is_active: true, status: 'ready', level: 60 },
      { pet_id: 602, user_id: ldW2Uid, pet_type: 'tieu_hoa_ho', pet_name: 'Hồ 2', is_active: false, status: 'ready', level: 60 },
    ],
    user_pet_items: [],
    user_domains: [],
    user_loadouts: [
      { user_id: ldW2Uid, slot_index: 2, is_initialized: true, pet_id: 602, pet_type: 'tieu_hoa_ho', weapon_id: null, gem_id: null, soul_id: null, domain_id: null, sense_id: null, realm_id: null },
    ],
  });
  const origLdW2From = ldW2Db.from.bind(ldW2Db);
  ldW2Db.from = (tbl) => {
    const qb = origLdW2From(tbl);
    if (tbl === 'user_pets') {
      const origUpdate = qb.update.bind(qb);
      qb.update = (patch) => {
        if (patch && patch.is_active === true) {
          return {
            eq() {
              return {
                eq() {
                  return Promise.resolve({ data: null, error: { message: 'SIMULATED_WAVE2_EQUIP_FAIL' } });
                },
              };
            },
          };
        }
        return origUpdate(patch);
      };
    }
    return qb;
  };
  __setSupabaseMockForLoadout(ldW2Db);
  __setSupabaseMockForExplorer(ldW2Db);
  __setQuanliHookForLoadoutTest(async () => {});
  try {
    const ldW2FailRes = await switchLoadout(ldW2Uid, 2);
    assert.equal(ldW2FailRes.success, false, 'switchLoadout must fail when Wave 2 returns { error }');
    assert.equal(ldW2FailRes.status, 500);
    assert.equal(ldW2FailRes.error, 'LOADOUT_SWITCH_FAILED');
    assert.match(ldW2FailRes.message, /SIMULATED_WAVE2_EQUIP_FAIL/);
  } finally {
    __setSupabaseMockForLoadout(undefined);
    __setSupabaseMockForExplorer(undefined);
    __setQuanliHookForLoadoutTest(null);
  }

  // 10c. economyService.autoRollGacha: maxWallMs wall-clock budget & client disconnect abort signal
  let fakeClock = 1_000_000;
  const wallRes = await autoRollGacha('910000000000000002', {
    pool: 'equipment',
    target: 'mythic',
    maxRolls: 100,
    skipCooldown: true,
    maxWallMs: 2000,
    clockMs: () => fakeClock,
    testCtx: {
      getBalance: async () => 50_000,
      deductFee: async (fee) => 50_000 - fee,
      runBatch: async (n) => {
        fakeClock += 1200; // 2nd batch crosses 2,000ms budget!
        return {
          success: true,
          paid_with: 'linh_thach',
          cost: 720,
          linh_thach: 48_000,
          results: Array.from({ length: n }, () => ({ kind: 'new_item', rarity_key: 'epic', item_id: 'weapon_epic_1', name: 'Kiếm Tiên' })),
        };
      },
    },
  });
  assert.equal(wallRes.success, true);
  assert.equal(wallRes.stopped_reason, 'time_budget');
  assert.equal(wallRes.partial_completion, true);
  assert.equal(wallRes.rolls_executed, 20);

  const abortCtrl = new AbortController();
  const abortRes = await autoRollGacha('910000000000000003', {
    pool: 'equipment',
    target: 'mythic',
    maxRolls: 100,
    skipCooldown: true,
    signal: abortCtrl.signal,
    testCtx: {
      getBalance: async () => 50_000,
      deductFee: async (fee) => 50_000 - fee,
      runBatch: async (n) => {
        abortCtrl.abort(); // Disconnect mid-flight after batch 1 commits!
        return {
          success: true,
          paid_with: 'linh_thach',
          cost: 720,
          linh_thach: 49_280,
          results: Array.from({ length: n }, () => ({ kind: 'new_item', rarity_key: 'rare', item_id: 'weapon_rare_1', name: 'Đao Linh' })),
        };
      },
    },
  });
  assert.equal(abortRes.success, true);
  assert.equal(abortRes.stopped_reason, 'aborted');
  assert.equal(abortRes.partial_completion, true);
  assert.equal(abortRes.rolls_executed, 10);

  // Global unique exhaustion copy: equipment clarifies server-wide exhaustion; role clarifies pool has no unique target
  const eqExhaust = await autoRollGacha('910000000000000004', {
    pool: 'equipment',
    target: 'unique',
    maxRolls: 10,
    skipCooldown: true,
    testCtx: { countUnownedUnique: async () => 0 },
  });
  assert.equal(eqExhaust.success, false);
  assert.match(eqExhaust.message, /toàn máy chủ|cạn suất toàn cục/i);
  assert.doesNotMatch(eqExhaust.message, /Bạn đã sở hữu toàn bộ/i);

  const roleExhaust = await autoRollGacha('910000000000000005', {
    pool: 'role',
    target: 'unique',
    maxRolls: 10,
    skipCooldown: true,
    testCtx: { countUnownedUnique: async () => 0 },
  });
  assert.equal(roleExhaust.success, false);
  assert.match(roleExhaust.message, /không có mục tiêu/i);

  // 10c-2. farmService Step 3 auto-replant: thrown/rejected DB promise on plot update is caught cleanly and triggers LT refund
  const farmThrowUid = '910000000000000095';
  const farmNow = new Date('2026-12-05T08:00:00.000Z');
  const farmPlanted = new Date(farmNow.getTime() - 25 * 3600_000).toISOString();
  const farmCared2hAgo = new Date(farmNow.getTime() - 2 * 3600_000).toISOString();
  const farmAutoUntil = new Date(farmNow.getTime() + 10 * 3600_000).toISOString();
  const farmThrowDb = createSpiedTournamentSupabase({
    users: [{
      user_id: farmThrowUid,
      username: 'FarmThrowUser',
      linh_thach: 100,
      farm_essence: 0,
      farm_slots_unlocked: 4,
      farm_auto_until: farmAutoUntil,
      autofarm_enabled: true,
      autofarm_seed_id: 'seed_than_moc',
      autofarm_egg_id: 'egg_than_thu',
    }],
    user_farm_plots: [
      { id: 901, user_id: farmThrowUid, slot_index: 1, plot_type: 'linh_dien', seed_id: 'seed_than_moc', status: 'growing', planted_at: farmPlanted, last_cared_at: farmCared2hAgo, care_count: 1, protected_this_cycle: false },
      { id: 902, user_id: farmThrowUid, slot_index: 3, plot_type: 'linh_cac', seed_id: 'egg_than_thu', status: 'growing', planted_at: farmPlanted, last_cared_at: farmCared2hAgo, care_count: 1, protected_this_cycle: false },
    ],
  });
  const origFarmFrom = farmThrowDb.from.bind(farmThrowDb);
  farmThrowDb.from = (tbl) => {
    const qb = origFarmFrom(tbl);
    if (tbl === 'user_farm_plots') {
      const origUpdate = qb.update.bind(qb);
      qb.update = (patch) => {
        const uq = origUpdate(patch);
        const origEq = uq.eq.bind(uq);
        uq.eq = (col, val) => {
          if (patch?.status === 'growing' && col === 'id' && val === 902) {
            return Promise.reject(new Error('SIMULATED_NETWORK_DROP_REPLANT'));
          }
          return origEq(col, val);
        };
        return uq;
      };
    }
    return qb;
  };
  const farmThrowReport = await runFarmAutoProtectAndAutomation({
    now: farmNow,
    userIds: [farmThrowUid],
    supabase: farmThrowDb,
  });
  assert.equal(farmThrowReport?.has_notification, true);
  // 100 + 2400 (harvest: 950 + 1450) - 760 (plot 901 replanted) + 0 net on plot 902 (1150 deducted then refunded!) = 1740
  assert.equal(farmThrowDb.tables.get('users')[0].linh_thach, 1740, 'Thrown plot update rejection must refund 1150 LT');
  assert.equal(farmThrowDb.tables.get('user_farm_plots').find((p) => p.id === 901).status, 'growing');
  assert.equal(farmThrowDb.tables.get('user_farm_plots').find((p) => p.id === 902).status, 'empty');

  // 10c-3. shopService: previewShopItem uses publicAssetUrl (R2 CDN parity) AND buyShopItem failure refunds use { client: supabase }
  const shopTestUid = '910000000000000096';
  const shopMockDb = createSpiedTournamentSupabase({
    users: [{ user_id: shopTestUid, username: 'ShopRefundTester', level: 50, linh_thach: 100_000 }],
    user_inventory: [],
    user_frames: [],
    user_pets: [{ pet_id: 999, user_id: shopTestUid, pet_type: 'bach_kim_ho_tu', pet_name: 'Starter', is_active: true, status: 'ready', level: 10 }],
    user_pet_items: [],
    user_roles: [],
  });
  const origShopFrom = shopMockDb.from.bind(shopMockDb);
  shopMockDb.from = (tbl) => {
    const qb = origShopFrom(tbl);
    if (tbl === 'user_frames') {
      qb.upsert = () => Promise.resolve({ error: { message: 'SIMULATED_FRAME_UPSERT_ERR' } });
    }
    if (tbl === 'user_pets') {
      qb.insert = () => Promise.resolve({ error: { message: 'SIMULATED_PET_INSERT_ERR' } });
    }
    if (tbl === 'user_pet_items') {
      qb.insert = () => Promise.resolve({ error: { message: 'SIMULATED_EQUIP_INSERT_ERR' } });
    }
    if (tbl === 'user_roles') {
      qb.insert = () => Promise.resolve({ error: { message: 'SIMULATED_ROLE_INSERT_ERR' } });
    }
    return qb;
  };
  __setSupabaseMockForShop(shopMockDb);
  try {
    const ringPrev = await previewShopItem(shopTestUid, 'rings', 'ring_common');
    const bgPrev = await previewShopItem(shopTestUid, 'backgrounds', 'bg_01_night_sakura.png');
    const consPrev = await previewShopItem(shopTestUid, 'consumables', 'gacha_ticket_equip');
    for (const [label, prev] of [['rings', ringPrev], ['backgrounds', bgPrev], ['consumables', consPrev]]) {
      assert.equal(prev.success, true, `previewShopItem(${label}) should succeed`);
      assert.match(String(prev.image_url || ''), /^https:\/\/cdn\.thodong\.com\//i, `previewShopItem(${label}) must use R2 CDN publicAssetUrl, got ${prev.image_url}`);
    }

    // Trigger DB failure refunds on frames, pets, equipment, roles (insert, update, read) -> balance MUST remain intact at 100,000 LT on mock DB!
    for (const [cat, itemId, extra] of [
      ['frames', 'frame_bamboo_ink', {}],
      ['pets', 'hoa_thach_nham_nham', {}],
      ['equipment', 'weapon_common_1', {}],
      ['roles', '1573186019858317422', { duration: '7d' }],
    ]) {
      await assert.rejects(
        () => buyShopItem(shopTestUid, { category: cat, itemId, quantity: 1, ...extra }),
        /thất bại/i,
        `Expected buyShopItem(${cat}, ${itemId}) to throw on injected DB error`,
      );
      assert.equal(
        shopMockDb.tables.get('users')[0].linh_thach,
        100_000,
        `buyShopItem(${cat}, ${itemId}) failure must refund LT via injected mock client`,
      );
    }

    // Roles update failure refund
    shopMockDb.tables.set('user_roles', [{ id: 777, user_id: shopTestUid, role_id: '1573186019858317422', expires_at: new Date(Date.now() + 86400_000).toISOString(), is_permanent: false }]);
    shopMockDb.from = (tbl) => {
      const qb = origShopFrom(tbl);
      if (tbl === 'user_roles') {
        qb.update = () => ({ eq: () => Promise.resolve({ error: { message: 'SIMULATED_ROLE_UPDATE_ERR' } }) });
      }
      return qb;
    };
    await assert.rejects(
      () => buyShopItem(shopTestUid, { category: 'roles', itemId: '1573186019858317422', duration: '7d' }),
      /Lưu Role thất bại/i,
    );
    assert.equal(shopMockDb.tables.get('users')[0].linh_thach, 100_000, 'Role update failure must refund LT via injected mock client');

    // Roles pre-check read failure fails closed BEFORE deducting LT (Ver 2.5 365d cap pre-read)
    let roleReadCalls = 0;
    shopMockDb.from = (tbl) => {
      const qb = origShopFrom(tbl);
      if (tbl === 'user_roles') {
        const origSel = qb.select.bind(qb);
        qb.select = (cols) => {
          roleReadCalls += 1;
          if (roleReadCalls >= 2) {
            return { eq: () => Promise.resolve({ data: null, error: { message: 'SIMULATED_ROLE_READ_ERR' } }) };
          }
          return origSel(cols);
        };
      }
      return qb;
    };
    await assert.rejects(
      () => buyShopItem(shopTestUid, { category: 'roles', itemId: '1573186019858317422', duration: '7d' }),
      /Kiểm tra kho Role thất bại|Đọc Role thất bại/i,
    );
    assert.equal(shopMockDb.tables.get('users')[0].linh_thach, 100_000, 'Role read failure must never deduct LT via injected mock client');
  } finally {
    __setSupabaseMockForShop(undefined);
  }

  // 10d. loadoutService.switchLoadout: batched DB HTTP mutations (<= 10 write RTTs across 3 items + 2 domains + pet swap!)
  const loadoutUid = '910000000000000004';
  const loadoutProbeOut = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
      import http from 'node:http';
      const uid = '${loadoutUid}';
      const state = {
        users: [{ user_id: uid, username: 'LoadoutBatcher', level: 80, exp: 0, linh_thach: 5000, active_loadout_slot: 1, last_seen_update_version: '2.4' }],
        user_pets: [
          { pet_id: 101, user_id: uid, pet_type: 'hoa_thach_nham_nham', pet_name: 'Nham Thú', is_active: true, status: 'ready', level: 50, star: 5, enchant_grade: 'C' },
          { pet_id: 102, user_id: uid, pet_type: 'bach_kim_ho_tu', pet_name: 'Hổ Tử', is_active: false, status: 'ready', level: 80, star: 8, enchant_grade: 'A' },
        ],
        user_pet_items: [
          { id: 201, user_id: uid, item_id: 'weapon_common_1', slot: 'weapon', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
          { id: 202, user_id: uid, item_id: 'gem_common_1', slot: 'gem', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
          { id: 203, user_id: uid, item_id: 'soul_common_1', slot: 'soul', equipped_to_pet: 'hoa_thach_nham_nham', quantity: 1 },
          { id: 204, user_id: uid, item_id: 'weapon_rare_1', slot: null, equipped_to_pet: null, quantity: 1 },
          { id: 205, user_id: uid, item_id: 'gem_rare_1', slot: null, equipped_to_pet: null, quantity: 1 },
        ],
        user_domains: [
          { id: 301, user_id: uid, entity_kind: 'domain', entity_id: 'domain_common_1', is_equipped: true, quantity: 1 },
          { id: 302, user_id: uid, entity_kind: 'sense', entity_id: 'sense_common_1', is_equipped: true, quantity: 1 },
          { id: 303, user_id: uid, entity_kind: 'domain', entity_id: 'domain_rare_1', is_equipped: false, quantity: 1 },
        ],
        user_loadouts: [
          { user_id: uid, slot_index: 2, is_initialized: true, pet_id: 102, pet_type: 'bach_kim_ho_tu', weapon_id: 'weapon_rare_1', gem_id: 'gem_rare_1', soul_id: null, domain_id: 'domain_rare_1', sense_id: null, realm_id: null },
        ],
      };

      const httpWrites = [];
      const srv = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const u = new URL(req.url, 'http://127.0.0.1');
          const table = u.pathname.replace(/^\\/rest\\/v1\\//, '');
          const rows = state[table] || (state[table] = []);
          const bodyStr = Buffer.concat(chunks).toString('utf8');
          const payload = bodyStr ? JSON.parse(bodyStr) : null;

          const matchRow = (r) => {
            for (const [k, rawV] of u.searchParams.entries()) {
              if (k === 'select' || k === 'order' || k === 'limit' || k === 'on_conflict') continue;
              if (rawV.startsWith('eq.')) {
                if (String(r[k]) !== rawV.slice(3)) return false;
              } else if (rawV.startsWith('in.(') && rawV.endsWith(')')) {
                const set = new Set(rawV.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, '')));
                if (!set.has(String(r[k]))) return false;
              }
            }
            return true;
          };

          let out = [];
          if (req.method === 'GET') {
            out = rows.filter(matchRow);
          } else {
            httpWrites.push({ method: req.method, table });
            if (req.method === 'PATCH') {
              for (const r of rows) {
                if (matchRow(r)) { Object.assign(r, payload); out.push(r); }
              }
            } else if (req.method === 'POST') {
              const list = Array.isArray(payload) ? payload : [payload];
              for (const item of list) { rows.push(item); out.push(item); }
            }
          }
          const accept = String(req.headers.accept || '');
          const isSingle = accept.includes('vnd.pgrst.object+json');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(isSingle ? (out[0] ?? null) : out));
        });
      });

      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const mockUrl = 'http://127.0.0.1:' + srv.address().port;
      process.env.SUPABASE_URL = mockUrl;
      process.env.SUPABASE_FALLBACK_URL = mockUrl;
      process.env.DB_URL_LEGACY = mockUrl;
      process.env.DB_URL_LEGACY_FALLBACK = mockUrl;
      process.env.DB_URL_TUF = mockUrl;
      process.env.DB_URL_TUF_FALLBACK = mockUrl;
      process.env.DB_URL_SUPA = mockUrl;
      process.env.SUPABASE_KEY = 'test_service_role_key';
      process.env.DISABLE_BG_SYNC = '1';
      process.env.DISABLE_DB_CONTROL_PLANE = '1';

      const { switchLoadout, __setQuanliHookForLoadoutTest } = await import('./src/services/loadoutService.js');
      __setQuanliHookForLoadoutTest(async () => {});
      const sw = await switchLoadout(uid, 2);
      srv.close();
      console.log('__LOADOUT_JSON__' + JSON.stringify({
        success: sw.success,
        writeCount: httpWrites.length,
        writes: httpWrites,
        activeSlot: state.users[0].active_loadout_slot,
        pet102Active: state.user_pets.find((p) => p.pet_id === 102)?.is_active,
        pet101Active: state.user_pets.find((p) => p.pet_id === 101)?.is_active,
        dom303Equipped: state.user_domains.find((d) => d.id === 303)?.is_equipped,
        dom301Equipped: state.user_domains.find((d) => d.id === 301)?.is_equipped,
      }));
      `,
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  const markerIdx = loadoutProbeOut.indexOf('__LOADOUT_JSON__');
  assert.ok(markerIdx >= 0, `Expected __LOADOUT_JSON__ marker, got: ${loadoutProbeOut}`);
  const swProbe = JSON.parse(loadoutProbeOut.slice(markerIdx + '__LOADOUT_JSON__'.length).trim());
  assert.equal(swProbe.success, true);
  assert.ok(
    swProbe.writeCount <= 10,
    `switchLoadout must batch HTTP DB mutations into <= 10 writes, got ${swProbe.writeCount}: ${JSON.stringify(swProbe.writes)}`,
  );
  assert.equal(swProbe.activeSlot, 2);
  assert.equal(swProbe.pet102Active, true);
  assert.equal(swProbe.pet101Active, false);
  assert.equal(swProbe.dom303Equipped, true);
  assert.equal(swProbe.dom301Equipped, false);

  // 10e. postgrest_proxy.mjs: keepAlive:false, 1x retry for GET, NEVER replay POST after bytes written, strip connection/transfer-encoding & set content-length:0 for empty writes
  assert.equal(UPSTREAM_AGENT_OPTIONS.keepAlive, false);
  assert.equal(isRetryableUpstreamSocketError({ code: 'ECONNRESET', message: 'read ECONNRESET' }), true);
  assert.equal(isRetryableUpstreamSocketError({ code: '', message: 'socket hang up' }), true);
  assert.equal(isRetryableUpstreamSocketError({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' }), false);

  let getConns = 0;
  let postConns = 0;
  let patchConns = 0;
  let deleteConns = 0;
  let lastEmptyPostRawHeaders = '';
  const tcpServer = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const str = buf.toString('utf8');
      if (!str.includes('\r\n\r\n')) return;
      const firstLine = str.split('\r\n')[0] || '';
      if (firstLine.startsWith('GET /mid_body_abort')) {
        socket.write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 200\r\nConnection: close\r\n\r\n{"partial":true');
        setTimeout(() => socket.destroy(), 15);
        return;
      }
      if (firstLine.startsWith('GET ')) {
        getConns += 1;
        if (getConns === 1) {
          // Simulate stale PostgREST socket reset BEFORE any response bytes!
          socket.destroy();
          return;
        }
        const respJson = JSON.stringify({ ok: true, method: 'GET', attempt: getConns });
        socket.write(
          `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(respJson)}\r\nConnection: close\r\n\r\n${respJson}`,
        );
        socket.end();
        return;
      }
      if (firstLine.startsWith('POST /rpc/empty_write')) {
        lastEmptyPostRawHeaders = str.split('\r\n\r\n')[0];
        const respJson = JSON.stringify({ ok: true, emptyWrite: true });
        socket.write(
          `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(respJson)}\r\nConnection: close\r\n\r\n${respJson}`,
        );
        socket.end();
        return;
      }
      if (firstLine.startsWith('POST /rpc/prewrite_ok')) {
        const respJson = JSON.stringify({ ok: true, preWriteRetried: true });
        socket.write(
          `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(respJson)}\r\nConnection: close\r\n\r\n${respJson}`,
        );
        socket.end();
        return;
      }
      if (firstLine.startsWith('POST ')) {
        postConns += 1;
        // Bytes WERE already flushed to upstream socket -> simulate mid-flight socket drop!
        socket.destroy();
        return;
      }
      if (firstLine.startsWith('PATCH ')) {
        patchConns += 1;
        socket.destroy();
        return;
      }
      if (firstLine.startsWith('DELETE ')) {
        deleteConns += 1;
        socket.destroy();
      }
    });
  });

  await new Promise((resolve) => tcpServer.listen(0, '127.0.0.1', resolve));
  const upstreamPort = tcpServer.address().port;

  const proxyTestServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      forwardBufferedPostgrestRequest({
        upstreamHost: '127.0.0.1',
        upstreamPort,
        upstreamPath: req.url,
        method: req.method,
        headers: {
          'content-type': 'application/json',
          connection: 'keep-alive',
          'transfer-encoding': 'chunked',
        },
        bodyBuffer: Buffer.concat(chunks),
        agent: false,
        maxRetries: 1,
        res,
      });
    });
  });
  await new Promise((resolve) => proxyTestServer.listen(0, '127.0.0.1', resolve));
  const proxyPort = proxyTestServer.address().port;

  try {
    // 1. Idempotent GET retries exactly once on upstream socket reset
    const getRetryRes = await fetch(`http://127.0.0.1:${proxyPort}/users?user_id=eq.123`, {
      method: 'GET',
    });
    assert.equal(getRetryRes.status, 200);
    const getRetryJson = await getRetryRes.json();
    assert.equal(getRetryJson.ok, true);
    assert.equal(getConns, 2, 'Idempotent GET must retry exactly once on upstream socket reset');

    // 2. Non-idempotent POST / PATCH / DELETE MUST NOT replay after request bytes were written to upstream socket!
    const postNoReplayRes = await fetch(`http://127.0.0.1:${proxyPort}/rpc/rpc_adjust_user_lt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user_id: '123', p_delta: -500 }),
    });
    assert.equal(postNoReplayRes.status, 502, 'Dropped POST after bytes written must return 502 without replaying');
    assert.equal(postConns, 1, 'Non-idempotent POST must NEVER be replayed after bytes flush to upstream');

    const patchNoReplayRes = await fetch(`http://127.0.0.1:${proxyPort}/users?user_id=eq.123`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linh_thach: 999 }),
    });
    assert.equal(patchNoReplayRes.status, 502, 'Dropped PATCH after bytes written must return 502 without replaying');
    assert.equal(patchConns, 1, 'Non-idempotent PATCH must NEVER be replayed after bytes flush to upstream');

    const deleteNoReplayRes = await fetch(`http://127.0.0.1:${proxyPort}/user_inventory?id=eq.1`, {
      method: 'DELETE',
    });
    assert.equal(deleteNoReplayRes.status, 502, 'Dropped DELETE after bytes written must return 502 without replaying');
    assert.equal(deleteConns, 1, 'Non-idempotent DELETE must NEVER be replayed after bytes flush to upstream');

    // 3. Empty POST sets Content-Length: 0 and strips Transfer-Encoding & incoming Connection
    const emptyPostRes = await fetch(`http://127.0.0.1:${proxyPort}/rpc/empty_write`, {
      method: 'POST',
    });
    assert.equal(emptyPostRes.status, 200);
    assert.match(lastEmptyPostRawHeaders, /content-length:\s*0/i, 'Empty write request must set content-length: 0');
    assert.equal(/transfer-encoding:/i.test(lastEmptyPostRawHeaders), false, 'transfer-encoding must be stripped');

    // 3b. Mid-body upstream socket abort must NOT crash proxy with unhandled proxyRes 'error'
    let midBodyErrCaught = false;
    try {
      const midRes = await fetch(`http://127.0.0.1:${proxyPort}/mid_body_abort`);
      await midRes.text();
    } catch {
      midBodyErrCaught = true;
    }
    assert.equal(midBodyErrCaught, true, 'Mid-body upstream socket abort must cleanly terminate client response without crashing proxy');

    // 4. POST failing BEFORE any bytes flush (bytesWritten === 0) IS safely retried once
    let preWriteCreateCount = 0;
    let observedPreWriteRetry = null;
    const preWriteAgent = new http.Agent({ keepAlive: false });
    preWriteAgent.createConnection = (opts, cb) => {
      preWriteCreateCount += 1;
      if (preWriteCreateCount === 1) {
        const deadSock = new net.Socket();
        process.nextTick(() => {
          deadSock.destroy(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
        });
        return deadSock;
      }
      return net.createConnection({ host: opts.host, port: opts.port }, cb);
    };
    const preWriteResult = await new Promise((resolve) => {
      let statusOut = 0;
      let bodyOut = '';
      const fakeRes = {
        headersSent: false,
        writeHead(st) {
          this.headersSent = true;
          statusOut = st;
        },
        write(chunk) {
          bodyOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
        },
        end(chunk) {
          if (chunk) bodyOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
          resolve({ status: statusOut, body: bodyOut });
        },
        on() {},
        once() {},
        emit() {},
        removeListener() {},
      };
      forwardBufferedPostgrestRequest({
        upstreamHost: '127.0.0.1',
        upstreamPort,
        upstreamPath: '/rpc/prewrite_ok',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        bodyBuffer: JSON.stringify({ label: 'Tiên Giới' }), // Also tests UTF-8 string normalization!
        agent: preWriteAgent,
        maxRetries: 1,
        res: fakeRes,
        isWriteRequest: true,
        onRetry: (info) => { observedPreWriteRetry = info; },
      });
    });
    assert.equal(preWriteResult.status, 200, 'POST failing at bytesWritten === 0 must safely retry and succeed');
    assert.equal(JSON.parse(preWriteResult.body).preWriteRetried, true);
    assert.equal(observedPreWriteRetry?.bytesWritten, 0, 'Pre-write POST retry must only trigger when bytesWritten === 0');
    preWriteAgent.destroy();
  } finally {
    await new Promise((resolve) => proxyTestServer.close(resolve));
    await new Promise((resolve) => tcpServer.close(resolve));
  }
});

// ============================================================================
// TEST 11: Exhaustive Live Combat HAX Execution Proof (All 5 Combat Modes)
// ============================================================================
test('11. Exhaustive Live Combat HAX Execution Proof: Solo 1v1 (full + fast), Party 2p/3p (full + fast), Solo Tower F501-F1000, Team Tower F1-F300 & Sea Boss 1v1', async () => {
  // Pick a starter pet that is NOT in ALL_PET_EVOLUTIONS or ALL_V20_HON_NGUYEN_BY_PET
  const nonEvoStarter = TOURNAMENT_STARTER_PET_POOL.find(
    (p) => !ALL_PET_EVOLUTIONS[p.pet_type] && !ALL_V20_HON_NGUYEN_BY_PET[p.pet_type],
  );
  assert.ok(nonEvoStarter, 'Expected a starter pet without native Chan Than / Hon Nguyen evolution');

  // --------------------------------------------------------------------------
  // (a) ascend_chan_than_pet transmutes starter pet into real ALL_PET_EVOLUTIONS
  //     species and fires its real Ultimate in live Solo 1v1 & Fast 1v1 combat!
  // --------------------------------------------------------------------------
  const baseParticipant = {
    username: 'ChanThanProver',
    user_level: 85,
    pet: {
      pet_type: nonEvoStarter.pet_type,
      pet_name: nonEvoStarter.pet_name,
      base_pet_name: nonEvoStarter.pet_name,
      element: nonEvoStarter.element,
      rarity: nonEvoStarter.rarity,
      rarity_key: nonEvoStarter.rarity_key,
      level: 60,
      star: 6,
      enchant_grade: 'A',
      is_evolved: false,
      is_hon_nguyen: false,
    },
    equipment: {
      weapon: { item_id: 'weapon_mythic_1', slot: 'weapon', enchant_grade: 'S', is_evolved: true },
      gem: { item_id: 'gem_mythic_1', slot: 'gem', enchant_grade: 'S' },
      soul: { item_id: 'soul_mythic_1', slot: 'soul', enchant_grade: 'S' },
    },
    domain_loadout: {
      domain: { domain_id: 'domain_mythic_1' },
      sense: { sense_id: 'sense_mythic_1' },
      realm: { realm_id: 'realm_mythic_1' },
    },
    blessings: {
      atkPct: 20,
      defPct: 120,
      spdPct: 20,
      hpPct: 500,
      startShieldPct: 30,
      defPiercePct: 20,
      haxBonusPct: 15,
    },
  };

  const chanThanState = applyTournamentCardChoice(baseParticipant, {
    card_id: 't2_asc_pet_evo:test',
    effect: { kind: 'ascend_chan_than_pet' },
  });
  assert.notEqual(chanThanState.pet.pet_type, nonEvoStarter.pet_type, 'ascend_chan_than_pet must transmute non-evo starter');
  assert.ok(ALL_PET_EVOLUTIONS[chanThanState.pet.pet_type], `Transmuted pet ${chanThanState.pet.pet_type} must exist in ALL_PET_EVOLUTIONS`);
  assert.equal(chanThanState.pet.is_evolved, true);
  assert.equal(chanThanState.pet.element, nonEvoStarter.element, 'Chan Than transmutation should preserve element when same-element evo exists');

  const ctUnitFull = await compileTournamentVirtualParticipant('920000000000000001', chanThanState);
  const ctDummyDef = await compileTournamentVirtualParticipant('920000000000000002', {
    ...chanThanState,
    username: 'ChanThanTarget',
    blessings: { atkPct: 0, defPct: 250, spdPct: 0, hpPct: 2000, startShieldPct: 0, defPiercePct: 0, haxBonusPct: 0 },
  });
  // Run Solo 1v1 Full (long enough to charge & fire real Ultimate!)
  const ctFullRes = await simulateBattle(ctUnitFull, ctDummyDef, {
    mode: 'tournament_solo',
    maxTurns: 25,
    applyRewards: false,
    enforceCooldown: false,
    skipExplorerPetCheck: true,
    skipExplorerCheck: true,
    ignoreDiscontent: true,
    skipQuestTracking: true,
    skipClanWar: true,
    preRender: false,
    rng: createSeededTournamentRng('test11_ct_full'),
  });
  assert.equal(ctFullRes.success, true);
  assert.ok(ctFullRes.combatants.attacker.ultCount >= 1, `Real Chan Than Ultimate must fire in Solo 1v1 (got ultCount=${ctFullRes.combatants.attacker.ultCount})`);

  // Run Solo 1v1 Fast on freshly compiled identical units
  const ctUnitFast = await compileTournamentVirtualParticipant('920000000000000001', chanThanState);
  const ctDummyFast = await compileTournamentVirtualParticipant('920000000000000002', {
    ...chanThanState,
    username: 'ChanThanTarget',
    blessings: { atkPct: 0, defPct: 250, spdPct: 0, hpPct: 2000, startShieldPct: 0, defPiercePct: 0, haxBonusPct: 0 },
  });
  const ctFastRes = simulateBattleFast(ctUnitFast, ctDummyFast, {
    mode: 'tournament_solo',
    maxTurns: 25,
    rng: createSeededTournamentRng('test11_ct_full'),
  });
  assert.ok(ctFastRes.turnCount >= 1);
  assert.ok(Number(ctUnitFast.state?.ultimate?.triggerCount || 0) >= 1, 'Real Chan Than Ultimate must fire in Solo 1v1 Fast');

  // --------------------------------------------------------------------------
  // (b) ascend_hon_nguyen_pet transmutes into real ALL_V20_HON_NGUYEN_BY_PET
  //     species with real 31-Skill Genesis Law firing & Law 1/Law 2 active on
  //     Boss Stages 25 & 30 (isBoss === false, tournamentBoss === true)!
  // --------------------------------------------------------------------------
  const hnState = applyTournamentCardChoice(baseParticipant, {
    card_id: 't3_asc_hon_nguyen:test',
    effect: { kind: 'ascend_hon_nguyen_pet' },
  });
  assert.ok(ALL_V20_HON_NGUYEN_BY_PET[hnState.pet.pet_type], `Transmuted pet ${hnState.pet.pet_type} must exist in ALL_V20_HON_NGUYEN_BY_PET`);
  assert.equal(hnState.pet.is_hon_nguyen, true);
  assert.equal(hnState.pet.virtual_hn_stat_mult, undefined, 'Real Hon Nguyen transmutation must remove virtual_hn_stat_mult');

  for (const bossStage of [25, 30]) {
    const waveBoss = await compileTournamentEnemyWave(bossStage, 1);
    assert.equal(waveBoss.units.length, 1);
    assert.equal(waveBoss.units[0].isBoss, false, `Tournament Boss Stage ${bossStage} must have isBoss===false so Genesis Law 1/2 run`);
    assert.equal(waveBoss.units[0].tournamentBoss, true, `Tournament Boss Stage ${bossStage} must carry tournamentBoss===true`);

    const hnAttacker = await compileTournamentVirtualParticipant('920000000000000003', {
      ...hnState,
      blessings: { atkPct: 250, defPct: 250, spdPct: 120, hpPct: 800, startShieldPct: 35, defPiercePct: 25, haxBonusPct: 20 },
    });
    const bossBattle = await simulateBattle(hnAttacker, waveBoss.units[0], {
      mode: 'tournament_solo',
      maxTurns: 30,
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipExplorerCheck: true,
      ignoreDiscontent: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: false,
      rng: createSeededTournamentRng(`test11_boss_${bossStage}`),
    });
    assert.equal(bossBattle.success, true);
    assert.equal(bossBattle.combatants.attacker.isHonNguyen, true);
    assert.ok(bossBattle.combatants.attacker.genesisSkill?.name, `Stage ${bossStage} Hon Nguyen attacker must expose real 31-skill Genesis metadata`);
    assert.equal(hnAttacker.state?.genesis?.initialized, true, `Stage ${bossStage} attacker Genesis state must initialize`);
    assert.equal(hnAttacker.state?.genesis?.exemptMode, false, `Stage ${bossStage} tournament_solo must NOT exempt Genesis Laws`);
    assert.ok((hnAttacker.state?.genesis?.skillIds || []).length >= 1, `Stage ${bossStage} attacker must load real 31-skill ID`);
    assert.equal(waveBoss.units[0].state?.genesis?.initialized, true, `Stage ${bossStage} Boss Genesis state must initialize`);
    assert.equal(waveBoss.units[0].state?.genesis?.exemptMode, false, `Stage ${bossStage} Boss must NOT be exempt (isBoss === false)`);
    const atkGenFired = Object.keys(hnAttacker.state?.genesis?.flags || {}).length > 0
      || Number(hnAttacker.state?.genesis?.trueDmgResistBonus || 0) > 0;
    const bossGenFired = Object.keys(waveBoss.units[0].state?.genesis?.flags || {}).length > 0
      || Number(waveBoss.units[0].state?.genesis?.deferredEarthPool || 0) > 0
      || Number(hnAttacker.state?.genesis?.haxProcPenalty || 0) > 0;
    assert.ok(atkGenFired && bossGenFired, `Stage ${bossStage} must execute real 31-Skill Genesis runtime effects on BOTH attacker & Boss`);

    // Prove Law 1 (heal/shield damping) & Law 2 (0%-loss protection) actively trigger on Boss Stage 25 & 30 against a Rank 4 Chan Than challenger!
    const waveBossLaw = await compileTournamentEnemyWave(bossStage, 1);
    const ctChallenger = await compileTournamentVirtualParticipant('920000000000000009', {
      ...chanThanState,
      blessings: { atkPct: 200, defPct: 200, spdPct: 100, hpPct: 600, startShieldPct: 30, defPiercePct: 20, haxBonusPct: 15 },
    });
    const lawBattle = await simulateBattle(ctChallenger, waveBossLaw.units[0], {
      mode: 'tournament_solo',
      maxTurns: 15,
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipExplorerCheck: true,
      ignoreDiscontent: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: false,
      rng: createSeededTournamentRng(`test11_law12_stage_${bossStage}`),
    });
    assert.equal(lawBattle.success, true);
    assert.equal(waveBossLaw.units[0].state?.genesis?.hasEnemyPeerOrHigher, false, `Stage ${bossStage} Boss (Rank 5) vs Chan Than (Rank 4) must detect tier advantage`);
    assert.equal(ctChallenger.state?.genesis?.hasLivingEnemyLaw2, true, `Stage ${bossStage} Boss must activate Law 2 against Rank 4 challenger (proving isBoss===false)`);
    assert.ok(
      Number(ctChallenger.state?.genesis?.lowerHealMult ?? 1) < 1 && Number(ctChallenger.state?.genesis?.lowerShieldMult ?? 1) < 1,
      `Stage ${bossStage} Boss must activate Law 1 heal/shield damping on Rank 4 challenger (got healMult=${ctChallenger.state?.genesis?.lowerHealMult}, shieldMult=${ctChallenger.state?.genesis?.lowerShieldMult})`,
    );
  }

  // --------------------------------------------------------------------------
  // (c) synergyBonuses (startShieldPct, defPiercePct percentage points
  //     preserving 5/5 Set Bonus, haxBonusPct) apply identically in Solo 1v1
  //     (full + fast) & Party 2p/3p with ZERO double-shield or 100x divide bug!
  // --------------------------------------------------------------------------
  const synFullState = {
    ...hnState,
    blessings: {
      atkPct: 0,
      defPct: 0,
      spdPct: 0,
      hpPct: 0,
      startShieldPct: 30,
      defPiercePct: 25,
      haxBonusPct: 20,
    },
  };
  const synUnit = await compileTournamentVirtualParticipant('920000000000000004', synFullState);
  // Pre-battle: shield MUST be 0 (never pre-added before engine!) and synergyBonuses must hold raw percentage points
  assert.equal(synUnit.shield, 0, 'compileTournamentVirtualParticipant must leave shield=0 so engine grants startShieldPct once');
  assert.equal(synUnit.synergyBonuses.startShieldPct, 30);
  assert.equal(synUnit.synergyBonuses.defPiercePct, 25);
  assert.equal(synUnit.synergyBonuses.haxBonusPct, 20);

  const preSetDefPierce = Number(synUnit.setBonus?.defPiercePct || 0);
  // 5/5 Set Bonus defPiercePct is stored in percentage points (e.g. 0 or 10..20, NEVER divided by 100!)
  assert.ok(preSetDefPierce === 0 || preSetDefPierce >= 1, `setBonus.defPiercePct must stay in percentage points, got ${preSetDefPierce}`);

  const synDummy1 = await compileTournamentVirtualParticipant('920000000000000005', {
    ...baseParticipant,
    blessings: { atkPct: 0, defPct: 0, spdPct: 0, hpPct: 300, startShieldPct: 0, defPiercePct: 0, haxBonusPct: 0 },
  });
  const synSoloFull = await simulateBattle(synUnit, synDummy1, {
    mode: 'tournament_solo',
    maxTurns: 5,
    applyRewards: false,
    enforceCooldown: false,
    skipExplorerPetCheck: true,
    skipExplorerCheck: true,
    ignoreDiscontent: true,
    skipQuestTracking: true,
    skipClanWar: true,
    preRender: false,
    rng: createSeededTournamentRng('test11_syn_parity'),
  });
  assert.equal(synSoloFull.success, true);
  assert.equal(
    Number(synUnit.setBonus?.defPiercePct || 0),
    Math.min(85, preSetDefPierce + 25),
    'Solo 1v1 Full must add synergyBonuses.defPiercePct in percentage points (no 100x divide bug)',
  );
  assert.ok(
    Number(synUnit.state?.genesis?.haxProcBonus || 0) >= 0.20,
    `Solo 1v1 Full must add haxBonusPct/100 (>=0.20) to genesis.haxProcBonus, got ${synUnit.state?.genesis?.haxProcBonus}`,
  );
  // Check start-shield log has EXACTLY 1 grant (strict zero double-shield!)
  const shieldGrantMatches = (synSoloFull.fullBattleLog || '').match(/Chúc Phúc Đấu Trường|Cộng Hưởng Chủng Tộc/g) || [];
  assert.equal(shieldGrantMatches.length, 1, `Solo 1v1 Full must log synergy start shield EXACTLY once (got ${shieldGrantMatches.length}, would indicate double-shield!)`);
  // Verify exact single-grant startShieldPct amount using a clean unit with no other start-shield source
  const expectedStartShield = Math.round(synUnit.maxHp * 0.30);
  const formattedShieldRegex = new RegExp(expectedStartShield.toLocaleString('vi-VN').replace(/\./g, '[.,]'));
  const doubleShieldVal = Math.round(synUnit.maxHp * 0.60);
  const doubleShieldRegex = new RegExp(doubleShieldVal.toLocaleString('vi-VN').replace(/\./g, '[.,]'));
  assert.match(synSoloFull.fullBattleLog || '', formattedShieldRegex, `Solo 1v1 Full must grant exact 30% startShield (${expectedStartShield})`);
  assert.doesNotMatch(synSoloFull.fullBattleLog || '', doubleShieldRegex, `Solo 1v1 Full must NEVER double-grant 60% startShield (${doubleShieldVal})`);

  // Verify Solo 1v1 Fast produces identical setBonus.defPiercePct & haxProcBonus & winner
  const synUnitFast = await compileTournamentVirtualParticipant('920000000000000004', synFullState);
  const synDummyFast = await compileTournamentVirtualParticipant('920000000000000005', {
    ...baseParticipant,
    blessings: { atkPct: 0, defPct: 0, spdPct: 0, hpPct: 300, startShieldPct: 0, defPiercePct: 0, haxBonusPct: 0 },
  });
  const synSoloFast = simulateBattleFast(synUnitFast, synDummyFast, {
    mode: 'tournament_solo',
    maxTurns: 5,
    rng: createSeededTournamentRng('test11_syn_parity'),
  });
  assert.equal(
    Number(synUnitFast.setBonus?.defPiercePct || 0),
    Number(synUnit.setBonus?.defPiercePct || 0),
    'Solo 1v1 Fast must apply identical defPiercePct as Solo 1v1 Full',
  );
  assert.ok(
    Number(synUnitFast.state?.genesis?.haxProcBonus || 0) >= 0.20,
    'Solo 1v1 Fast must apply identical haxBonusPct as Solo 1v1 Full',
  );
  assert.equal(
    synSoloFast.attackerWon,
    synSoloFull.winnerRole === 'attacker',
    'Solo 1v1 Fast and Full must agree on combat winner with identical RNG',
  );

  // Verify Party 2p & 3p (full + fastMode) apply synergyBonuses identically
  const p2UnitA = await compileTournamentVirtualParticipant('920000000000000011', synFullState, { slotIndex: 0 });
  const p2UnitB = await compileTournamentVirtualParticipant('920000000000000012', chanThanState, { slotIndex: 1 });
  const p2Enemy = await compileTournamentEnemyWave(10, 2);
  const party2Full = simulateTeamBattle([p2UnitA, p2UnitB], p2Enemy.units, {
    mode: 'tournament_party',
    maxTurns: 15,
    rng: createSeededTournamentRng('test11_p2_full'),
    shareLeaderDomainForSetBonus: true,
    preRender: false,
  });
  assert.equal(party2Full.teamA.length, 2);
  assert.equal(
    Number(party2Full.teamA[0].setBonus?.defPiercePct || 0),
    Math.min(85, preSetDefPierce + 25),
    'Party 2p must apply synergyBonuses.defPiercePct in percentage points',
  );
  assert.ok(party2Full.teamA[0].totalDmgDealt >= 0, 'Party 2p teamA must expose numeric totalDmgDealt');

  const p3Units = [
    await compileTournamentVirtualParticipant('920000000000000021', synFullState, { slotIndex: 0 }),
    await compileTournamentVirtualParticipant('920000000000000022', chanThanState, { slotIndex: 1 }),
    await compileTournamentVirtualParticipant('920000000000000023', hnState, { slotIndex: 2 }),
  ];
  const p3Enemy = await compileTournamentEnemyWave(15, 3);
  const party3Fast = simulateTeamBattle(p3Units, p3Enemy.units, {
    mode: 'tournament_party',
    maxTurns: 15,
    fastMode: true,
    rng: createSeededTournamentRng('test11_p3_fast'),
    shareLeaderDomainForSetBonus: true,
  });
  assert.equal(party3Fast.teamA.length, 3);
  assert.ok(party3Fast.turnCount >= 1);
  assert.equal(
    Number(party3Fast.teamA[0].setBonus?.defPiercePct || 0),
    Math.min(85, preSetDefPierce + 25),
    'Party 3p fastMode must apply identical defPiercePct percentage points',
  );

  // --------------------------------------------------------------------------
  // (d) Party Slot #2 Domain activates when Leader #1 has NO Domain!
  // --------------------------------------------------------------------------
  const leaderNoDomUid = '920000000000000031';
  const slot2DomUid = '920000000000000032';
  const nowDom = new Date('2026-12-08T10:00:00.000Z');
  const domDb = createSpiedTournamentSupabase({
    users: [
      { user_id: leaderNoDomUid, username: 'LeaderNoDom', level: 90, linh_thach: 1000 },
      { user_id: slot2DomUid, username: 'AllyWithDom', level: 90, linh_thach: 1000 },
    ],
    tournament_runs: [{
      run_id: 'tourn_dom_fallback',
      leader_user_id: leaderNoDomUid,
      party_size: 2,
      status: 'drafting',
      current_stage: 4,
      stage_deadline_at: new Date(nowDom.getTime() + 90_000).toISOString(),
      started_date: '2026-12-08',
      state_json: { member_ids: [leaderNoDomUid, slot2DomUid], cleared_stage: 4 },
      last_summary_json: null,
      created_at: nowDom.toISOString(),
      updated_at: nowDom.toISOString(),
    }],
    tournament_participants: [
      {
        run_id: 'tourn_dom_fallback',
        user_id: leaderNoDomUid,
        status: 'active',
        picked_pet_type: hnState.pet.pet_type,
        auto_pick_streak: 0,
        frozen_reward_stage: null,
        total_damage_dealt: 0,
        rewards_claimed: false,
        participant_json: {
          ...hnState,
          slot_index: 0,
          username: 'LeaderNoDom',
          domain_loadout: { domain: null, sense: null, realm: null },
          blessings: { atkPct: 50, defPct: 100, spdPct: 50, hpPct: 500, startShieldPct: 20, defPiercePct: 10, haxBonusPct: 10 },
          pending_deck: { deck_kind: 'co_duyen', stage: 4, next_stage: 5, chapter: 1, picked: true, picked_index: 0, picked_auto: false, choices: [] },
        },
        updated_at: nowDom.toISOString(),
      },
      {
        run_id: 'tourn_dom_fallback',
        user_id: slot2DomUid,
        status: 'active',
        picked_pet_type: chanThanState.pet.pet_type,
        auto_pick_streak: 0,
        frozen_reward_stage: null,
        total_damage_dealt: 0,
        rewards_claimed: false,
        participant_json: {
          ...chanThanState,
          slot_index: 1,
          username: 'AllyWithDom',
          domain_loadout: {
            domain: { domain_id: 'domain_mythic_1' },
            sense: { sense_id: 'sense_mythic_1' },
            realm: { realm_id: 'realm_mythic_1' },
          },
          blessings: { atkPct: 50, defPct: 100, spdPct: 50, hpPct: 500, startShieldPct: 20, defPiercePct: 10, haxBonusPct: 10 },
          pending_deck: { deck_kind: 'co_duyen', stage: 4, next_stage: 5, chapter: 1, picked: true, picked_index: 0, picked_auto: false, choices: [] },
        },
        updated_at: nowDom.toISOString(),
      },
    ],
  });

  // Also test teamBattleService directly when Leader #1 has no Domain: Slot #2 keeps its own Domain & Set Bonus!
  const directLeaderNoDom = await compileTournamentVirtualParticipant(leaderNoDomUid, domDb.tables.get('tournament_participants')[0].participant_json, { slotIndex: 0 });
  const directAllyWithDom = await compileTournamentVirtualParticipant(slot2DomUid, domDb.tables.get('tournament_participants')[1].participant_json, { slotIndex: 1 });
  const allySetBonusBefore = directAllyWithDom.setBonus ? { ...directAllyWithDom.setBonus } : null;
  assert.equal(directLeaderNoDom.domainLoadout?.domain || null, null);
  assert.ok(directAllyWithDom.domainLoadout?.domain?.domain_id, 'Slot #2 must have a compiled Domain');
  assert.ok(allySetBonusBefore, 'Slot #2 must have a compiled Set Bonus from its own Domain');
  const directDomEnemy = await compileTournamentEnemyWave(5, 2);
  const directDomBattle = simulateTeamBattle([directLeaderNoDom, directAllyWithDom], directDomEnemy.units, {
    mode: 'tournament_party',
    maxTurns: 10,
    rng: createSeededTournamentRng('test11_slot2_dom_direct'),
    shareLeaderDomainForSetBonus: true,
    preRender: false,
  });
  assert.ok(directDomBattle.teamA[1], 'Party battle must preserve Slot #2');
  assert.ok(
    directDomBattle.teamA[1].setBonus && directDomBattle.teamA[1].setBonus.tier === allySetBonusBefore.tier,
    'teamBattleService must preserve Slot #2 own Domain Set Bonus on simulated teamA[1] when Leader #1 has no Domain',
  );

  // End-to-end via advanceTournamentStage (Stage 5 Boss): Leader #1 has no Domain, Slot #2 owns domain_mythic_1 -> synthesized sharedDomainLoadout activates!
  const domAdvRes = await advanceTournamentStage(leaderNoDomUid, {
    supabase: domDb,
    now: nowDom,
    rng: createSeededTournamentRng('test11_slot2_dom_adv'),
    preRender: false,
  });
  assert.equal(domAdvRes.success, true, `Party advance with Slot #2 Domain failed: ${domAdvRes.message}`);
  assert.equal(domAdvRes.stage_fought, 5);
  assert.ok(domAdvRes.battle_id, 'Stage 5 Boss must generate a battle_id');
  const { loadTeamBattleReport } = await import('../../src/services/battleEngine/teamBattleService.js');
  const cachedDomReport = await loadTeamBattleReport(domAdvRes.battle_id);
  assert.ok(
    cachedDomReport?.leaderDomainA?.domain_id === 'domain_mythic_1',
    `Party Slot #2 Domain (domain_mythic_1) must activate as leaderDomainA when Leader #1 has no Domain, got: ${JSON.stringify(cachedDomReport?.leaderDomainA)}`,
  );

  // --------------------------------------------------------------------------
  // (e) Live HAX Runtime Proof across Solo Tower F501-F1000, Team Tower F1-F300
  //     and Sea Boss 1v1!
  // --------------------------------------------------------------------------
  // 1. Solo Tower F501 & F1000 live 1v1 HAX combat
  for (const floor of [501, 1000]) {
    const guardian = await buildFixedTowerGuardian(floor);
    assert.ok(guardian && guardian.maxHp > 0, `Solo Tower F${floor} guardian must compile cleanly`);
    const challenger = await compileTournamentVirtualParticipant(`92000000000000${floor}`, {
      ...hnState,
      blessings: { atkPct: 120, defPct: 120, spdPct: 60, hpPct: 600, startShieldPct: 25, defPiercePct: 15, haxBonusPct: 15 },
    });
    const towerRes = await simulateBattle(challenger, guardian, {
      mode: 'tower',
      maxTurns: 20,
      applyRewards: false,
      enforceCooldown: false,
      skipExplorerPetCheck: true,
      skipExplorerCheck: true,
      ignoreDiscontent: true,
      skipQuestTracking: true,
      skipClanWar: true,
      preRender: false,
      rng: createSeededTournamentRng(`test11_solo_tower_${floor}`),
    });
    assert.equal(towerRes.success, true, `Solo Tower F${floor} live battle must succeed`);
    assert.ok(towerRes.turnCount >= 1);
    assert.equal(challenger.state?.genesis?.initialized, true, `Solo Tower F${floor} must initialize Genesis state`);
    assert.ok(
      Number(challenger.state?._totalDmgDealt || 0) > 0 || Number(guardian.state?._totalDmgDealt || 0) > 0,
      `Solo Tower F${floor} must deal real combat damage`,
    );
    assert.ok(
      towerRes.combatants.attacker.ultCount >= 1
        || Object.keys(challenger.state?.genesis?.flags || {}).length > 0
        || /Khiên|Linh Vực|Chúc Phúc Đấu Trường|Thần Kiếm|Bạo Kích/i.test(towerRes.fullBattleLog || ''),
      `Solo Tower F${floor} must execute real Pet/Equip/Domain/Genesis HAX`,
    );
  }

  // 2. Team Tower F1 (3v3) & F300 (3vBoss) live HAX combat
  for (const tFloor of [1, 300]) {
    const guardianBundle = await buildTeamTowerGuardianUnits(tFloor);
    const guardians = guardianBundle?.units || [];
    const expectedEnemies = guardianBundle?.isBoss ? 1 : 3;
    assert.equal(guardians.length, expectedEnemies, `Team Tower F${tFloor} must compile ${expectedEnemies} guardian(s)`);
    const teamChallengers = [
      await compileTournamentVirtualParticipant('920000000000000101', hnState, { slotIndex: 0 }),
      await compileTournamentVirtualParticipant('920000000000000102', chanThanState, { slotIndex: 1 }),
      await compileTournamentVirtualParticipant('920000000000000103', synFullState, { slotIndex: 2 }),
    ];
    const ttRes = simulateTeamBattle(teamChallengers, guardians, {
      mode: 'team_tower',
      maxTurns: 18,
      rng: createSeededTournamentRng(`test11_team_tower_${tFloor}`),
      shareLeaderDomainForSetBonus: true,
      preRender: false,
    });
    assert.equal(ttRes.teamA.length, 3);
    assert.equal(ttRes.teamB.length, expectedEnemies);
    assert.ok(ttRes.turnCount >= 1);
    const totalTeamDmg = ttRes.teamA.reduce((s, u) => s + Number(u.totalDmgDealt || 0), 0);
    assert.ok(totalTeamDmg > 0, `Team Tower F${tFloor} teamA must deal positive totalDmgDealt (got ${totalTeamDmg})`);
    assert.equal(ttRes.teamA[0].isHonNguyen, true, `Team Tower F${tFloor} leader must preserve real Hon Nguyen state`);
    assert.ok(ttRes.teamA[0].genesisSkill?.name, `Team Tower F${tFloor} leader must expose real 31-skill Genesis metadata`);
    assert.ok(
      ttRes.teamA.some((u) => Number(u.ultCount || 0) >= 1)
        || /Khiên|Linh Vực|Chúc Phúc Đấu Trường|Thần Kiếm|Bạo Kích|Định Luật|Đạo Uy/i.test(ttRes.fullBattleLog || ''),
      `Team Tower F${tFloor} must execute real Team HAX mechanics`,
    );
  }

  // 3. Sea Boss 1v1 live HAX combat
  const seaBoss = SEA_BOSSES[SEA_BOSSES.length - 1];
  assert.ok(seaBoss, 'Expected at least 1 Sea Boss in SEA_BOSSES');
  const seaBossRaw = buildSeaBossCombatantProfile(seaBoss);
  const wrapSeaEquip = (rawId, slot) => {
    if (!rawId) return null;
    if (typeof rawId === 'object') return rawId;
    const cat = EQUIPMENT_BY_ID[rawId];
    return cat ? { ...cat, item_id: rawId, slot, enchant_grade: seaBossRaw.pet?.enchant_grade || 'A' } : { item_id: rawId, slot };
  };
  const seaBossUnit = await compileCombatant({
    ...seaBossRaw,
    isBoss: true,
    pet: {
      ...seaBossRaw.pet,
      ignoreDiscontent: true,
      equipment: {
        weapon: wrapSeaEquip(seaBossRaw.pet?.equipment?.weapon, 'weapon'),
        gem: wrapSeaEquip(seaBossRaw.pet?.equipment?.gem, 'gem'),
        soul: wrapSeaEquip(seaBossRaw.pet?.equipment?.soul, 'soul'),
      },
    },
  }, 'defender', { ignoreDiscontent: true, skipExplorerCheck: true });
  const fisherUnit = await compileTournamentVirtualParticipant('920000000000000201', {
    ...hnState,
    blessings: { atkPct: 80, defPct: 120, spdPct: 50, hpPct: 500, startShieldPct: 25, defPiercePct: 15, haxBonusPct: 15 },
  });
  const seaBattleRes = await simulateBattle(fisherUnit, seaBossUnit, {
    mode: 'sea_boss',
    maxTurns: 25,
    applyRewards: false,
    enforceCooldown: false,
    skipExplorerPetCheck: true,
    skipExplorerCheck: true,
    ignoreDiscontent: true,
    skipQuestTracking: true,
    skipClanWar: true,
    preRender: false,
    rng: createSeededTournamentRng('test11_sea_boss'),
  });
  assert.equal(seaBattleRes.success, true, 'Sea Boss 1v1 live battle must succeed');
  assert.ok(seaBattleRes.turnCount >= 1);
  assert.ok(Number(fisherUnit.state?._totalDmgDealt || 0) > 0, 'Sea Boss 1v1 fisher must deal positive damage');
  assert.ok(
    seaBattleRes.combatants.attacker.ultCount >= 1 || Object.keys(fisherUnit.state?.genesis?.flags || {}).length > 0,
    'Sea Boss 1v1 must actually fire attacker Ultimate or 31-Skill Genesis runtime state (not just pet title text)',
  );
});

// ============================================================================
// TEST 12 (TDD - Task 1): 1h Tournament Battle Log TTL, Stage 1-30 Cards & Clean Hub Copy
// ============================================================================
test('12. Wave 1A Task 1: 1h battle log TTL across Solo/Party stages 1-30, zero (1h)/(6h) labels, clean expired deadline & dynamic Web Log TTL', async () => {
  clearBattleLogStoreMemory();
  const tournSvc = await import('../../src/services/tournamentService.js');
  assert.equal(tournSvc.TOURNAMENT_BATTLE_LOG_TTL_MS, 3_600_000, 'TOURNAMENT_BATTLE_LOG_TTL_MS must equal 3,600,000 ms (1h)');

  const LABEL_LEAK_RE = /(\(1h\)|\(6h\)|1 giờ|6 giờ)/i;

  // 12a. battleLogStore.setCachedTurnBuffer honors custom ttlMs
  const bufSample = Buffer.from('RIFFtestWEBP');
  setCachedTurnBuffer('ttl_test_b1', 'frame:1', bufSample, 3_600_000);
  assert.deepEqual(getCachedTurnBuffer('ttl_test_b1', 'frame:1'), bufSample);

  // 12b. Solo 1p Stage 1 (normal non-boss stage) returns battle_id, /api/battle/report/*.webp, /api/battle/logs/*/view & 1h TTL
  const soloUid = '930000000000000001';
  const nowSolo = new Date('2026-12-09T04:00:00.000Z');
  const soloDb = createSpiedTournamentSupabase({
    users: [{ user_id: soloUid, username: 'SoloStage1User', level: 80, linh_thach: 5000 }],
  });

  const soloHubIdle = await getOrResumeTournamentHub(soloUid, { supabase: soloDb, now: nowSolo });
  assert.equal(LABEL_LEAK_RE.test(`${soloHubIdle.title}\n${soloHubIdle.description}`), false, 'Idle hub must contain zero 1h/6h labels');

  const soloStart = await startTournamentRun(soloUid, { supabase: soloDb, now: nowSolo, rng: () => 0.15 });
  assert.equal(soloStart.success, true);
  await pickTournamentCard(soloUid, { choiceIndex: 0 }, { supabase: soloDb, now: nowSolo });
  soloDb.tables.get('tournament_participants')[0].participant_json.blessings.atkPct = 400;
  soloDb.tables.get('tournament_participants')[0].participant_json.blessings.hpPct = 400;

  const soloAdv1 = await advanceTournamentStage(soloUid, {
    supabase: soloDb,
    now: nowSolo,
    rng: () => 0.25,
    preRender: false,
  });
  assert.equal(soloAdv1.success, true);
  assert.equal(soloAdv1.stage_fought, 1);
  assert.equal(soloAdv1.is_boss_stage, false);
  assert.ok(soloAdv1.battle_id, 'Solo Stage 1 must return non-empty battle_id');
  assert.match(soloAdv1.image_url, /\/api\/battle\/report\/.*\.webp/i, `Solo Stage 1 image_url must match /api/battle/report/*.webp, got ${soloAdv1.image_url}`);
  assert.match(soloAdv1.web_log_url, /\/api\/battle\/logs\/.+\/view/i, `Solo Stage 1 web_log_url must match /api/battle/logs/.+/view, got ${soloAdv1.web_log_url}`);
  assert.equal(LABEL_LEAK_RE.test(`${soloAdv1.title}\n${soloAdv1.description}`), false, 'Solo Stage 1 advance embed must contain zero 1h/6h labels');
  assert.equal(/Hướng Dẫn Thao Tác:/i.test(soloAdv1.description), false, 'Active hub must omit verbose Hướng Dẫn Thao Tác:');

  const soloStoredLog = await loadBattleLogRecord({ battleId: soloAdv1.battle_id, battleKind: '1v1' });
  assert.ok(soloStoredLog, 'Solo Stage 1 battle log must be saved in battleLogStore');
  assert.equal(soloStoredLog.expiresAtMs - soloStoredLog.createdAtMs, 3_600_000, 'Solo Stage 1 battle log TTL must be exact 3,600,000 ms (1h)');

  // 12c. Expired stage_deadline_at (8 hours ago) renders clean "Đã quá hạn 90s" (NOT "8 giờ trước (còn 0s)")
  const expiredHubCheck = await getOrResumeTournamentHub(soloUid, {
    supabase: soloDb,
    now: new Date(nowSolo.getTime() + 8 * 3600 * 1000),
  });
  assert.equal(expiredHubCheck.success, true);
  assert.match(expiredHubCheck.description, /Đã quá hạn 90s/i, `Expired hub must render Đã quá hạn 90s, got:\n${expiredHubCheck.description}`);
  assert.equal(/còn 0s/i.test(expiredHubCheck.description), false, 'Expired hub must NOT render ugly còn 0s');
  assert.equal(/Hướng Dẫn Thao Tác:/i.test(expiredHubCheck.description), false, 'Active hub must omit Hướng Dẫn Thao Tác:');
  assert.equal(LABEL_LEAK_RE.test(`${expiredHubCheck.title}\n${expiredHubCheck.description}`), false);

  const soloCash = await cashoutTournamentRun(soloUid, { supabase: soloDb, now: nowSolo, allSourceLtBonusPct: 0 });
  assert.equal(soloCash.success, true);
  assert.equal(LABEL_LEAK_RE.test(`${soloCash.title}\n${soloCash.description}`), false, 'Cashout embed must contain zero 1h/6h labels');

  // 12d. Party 2p Stage 1 (normal non-boss stage) returns battle_id, /api/vein/battle/*.webp, /api/vein/battle/*/view & 1h TTL
  const p2Lead = '930000000000000011';
  const p2Ally = '930000000000000012';
  const p2Db = createSpiedTournamentSupabase({
    users: [
      { user_id: p2Lead, username: 'PartyLead1', level: 80, linh_thach: 1000 },
      { user_id: p2Ally, username: 'PartyAlly2', level: 80, linh_thach: 1000 },
    ],
    parties: [{ party_id: 'pty_wave1a_1', leader_id: p2Lead }],
    party_members: [
      { party_id: 'pty_wave1a_1', user_id: p2Lead, joined_at: '2026-12-09T01:00:00.000Z' },
      { party_id: 'pty_wave1a_1', user_id: p2Ally, joined_at: '2026-12-09T01:01:00.000Z' },
    ],
  });
  await startTournamentRun(p2Lead, { supabase: p2Db, now: nowSolo, rng: () => 0.2 });
  await pickTournamentCard(p2Lead, { choiceIndex: 0 }, { supabase: p2Db, now: nowSolo });
  await pickTournamentCard(p2Ally, { choiceIndex: 0 }, { supabase: p2Db, now: nowSolo });
  p2Db.tables.get('tournament_participants')[0].participant_json.blessings.atkPct = 400;
  p2Db.tables.get('tournament_participants')[0].participant_json.blessings.hpPct = 400;

  const p2Adv1 = await advanceTournamentStage(p2Lead, {
    supabase: p2Db,
    now: nowSolo,
    rng: () => 0.25,
    preRender: false,
  });
  assert.equal(p2Adv1.success, true);
  assert.equal(p2Adv1.stage_fought, 1);
  assert.equal(p2Adv1.is_boss_stage, false);
  assert.ok(p2Adv1.battle_id, 'Party 2p Stage 1 must return non-empty battle_id');
  assert.match(p2Adv1.image_url, /\/api\/vein\/battle\/.*\.webp/i, `Party 2p Stage 1 image_url must match /api/vein/battle/*.webp, got ${p2Adv1.image_url}`);
  assert.match(p2Adv1.web_log_url, /\/api\/vein\/battle\/.+\/view/i, `Party 2p Stage 1 web_log_url must match /api/vein/battle/.+/view, got ${p2Adv1.web_log_url}`);
  assert.equal(LABEL_LEAK_RE.test(`${p2Adv1.title}\n${p2Adv1.description}`), false);

  const p2StoredLog = await loadBattleLogRecord({ battleId: p2Adv1.battle_id, battleKind: 'team' });
  assert.ok(p2StoredLog, 'Party 2p Stage 1 battle log must be saved in battleLogStore');
  assert.equal(p2StoredLog.expiresAtMs - p2StoredLog.createdAtMs, 3_600_000, 'Party 2p Stage 1 battle log TTL must be exact 3,600,000 ms (1h)');

  // 12e. Dynamic Web Log page & expired HTML never hardcode 6 Giờ / tối đa 6 giờ for 1h logs
  const createdMs = Date.now();
  const page1hHtml = renderInteractiveBattleLogPage({
    battleId: 'test_1h_log',
    title: 'Đấu Trường 1h',
    totalTurns: 3,
    createdAtMs: createdMs,
    expiresAtMs: createdMs + 3_600_000,
    renderAllUrl: '/api/battle/logs/test_1h_log/render-all',
    turnImageTemplate: '/api/battle/logs/test_1h_log/turn/{turn}.webp',
    snapshots: [],
  });
  assert.equal(/tối đa 6 giờ/i.test(page1hHtml), false, '1h web battle log HTML must NOT hardcode tối đa 6 giờ');

  const expiredHtml = renderExpiredBattleLogHtml('expired_test_123', false);
  assert.match(expiredHtml, /Đã Quá Hạn Lưu Trữ/);
  assert.equal(/6 Giờ|6 giờ/i.test(expiredHtml), false, 'Expired battle log HTML must NOT hardcode 6 Giờ');
});

// ============================================================================
// TEST 13 (TDD - Task 2): 3-Card Draft Board Canvas Renderer
// ============================================================================
test('13. Wave 1A Task 2: resolveTournamentCardVisual (all 5 groups) & renderTournamentDeckCard (1500x750 WebP)', async () => {
  const { resolveTournamentCardVisual, renderTournamentDeckCard } = await import('../../src/canvas/tournamentDeckRenderer.js');

  const assertDiskAssetExists = (relPath, label) => {
    assert.equal(typeof relPath, 'string', `${label} visual must resolve to a string path`);
    const abs = path.resolve(ROOT, relPath);
    assert.equal(fs.existsSync(abs), true, `${label} resolved asset does not exist on disk: ${relPath}`);
  };

  // Group 1: starter_pet
  const starterChoices = drawTournamentStarterChoices(() => 0.25);
  assert.equal(starterChoices.length, 3);
  const starterVis = resolveTournamentCardVisual(starterChoices[0]);
  assertDiskAssetExists(starterVis, 'starter_pet');
  assert.match(starterVis, /^assets\/pets\/.+\.webp$/);

  // Group 2: equip_item (normal & _evo)
  const normalEqVis = resolveTournamentCardVisual({
    card_id: 't1_eq:weapon_mythic_1',
    effect: { kind: 'equip_item', slot: 'weapon', item_id: 'weapon_mythic_1', enchant_grade: 'B', is_evolved: false },
  });
  assertDiskAssetExists(normalEqVis, 'equip_item normal');
  assert.equal(normalEqVis, 'assets/items/weapon_mythic_1.webp');

  const evoEqVis = resolveTournamentCardVisual({
    card_id: 't2_eq:weapon_mythic_1_evo',
    effect: { kind: 'equip_item', slot: 'weapon', item_id: 'weapon_mythic_1', enchant_grade: 'S', is_evolved: true },
  });
  assertDiskAssetExists(evoEqVis, 'equip_item _evo');
  assert.equal(evoEqVis, 'assets/items/weapon_mythic_1_evo.webp');

  // Group 3: equip_domain / equip_sense / equip_realm / equip_domain_triad
  const domVis = resolveTournamentCardVisual({ effect: { kind: 'equip_domain', domain_id: 'domain_mythic_1' } });
  assertDiskAssetExists(domVis, 'equip_domain');
  assert.equal(domVis, 'assets/domains/domain_mythic_1.webp');

  const senseVis = resolveTournamentCardVisual({ effect: { kind: 'equip_sense', sense_id: 'sense_unique_1' } });
  assertDiskAssetExists(senseVis, 'equip_sense');
  assert.equal(senseVis, 'assets/domains/sense_unique_1.webp');

  const realmVis = resolveTournamentCardVisual({ effect: { kind: 'equip_realm', realm_id: 'realm_unique_1' } });
  assertDiskAssetExists(realmVis, 'equip_realm');
  assert.equal(realmVis, 'assets/domains/realm_unique_1.webp');

  const triadVis = resolveTournamentCardVisual({
    effect: { kind: 'equip_domain_triad', domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1' },
  });
  assert.equal(Array.isArray(triadVis), true, 'equip_domain_triad visual must be an array of 3 paths');
  assert.equal(triadVis.length, 3);
  triadVis.forEach((p, idx) => assertDiskAssetExists(p, `equip_domain_triad[${idx}]`));

  // Group 4: ascend_chan_than_pet / ascend_hon_nguyen_pet / ascend_chan_than_weapon
  const ascCtPetVis = resolveTournamentCardVisual({
    effect: { kind: 'ascend_chan_than_pet', target_pet_type: 'bach_de_kiem_ho_quan' },
  });
  assertDiskAssetExists(ascCtPetVis, 'ascend_chan_than_pet');
  assert.equal(ascCtPetVis, 'assets/pets/bach_de_kiem_ho_quan_evo.webp');

  const ascHnPetVis = resolveTournamentCardVisual({
    effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'bach_de_kiem_ho_quan' },
  });
  assertDiskAssetExists(ascHnPetVis, 'ascend_hon_nguyen_pet');
  assert.equal(ascHnPetVis, 'assets/pets/bach_de_kiem_ho_quan_hon_nguyen.webp');

  const ascCtWeaponVis = resolveTournamentCardVisual({
    effect: { kind: 'ascend_chan_than_weapon', weapon_id: 'weapon_unique_1' },
  });
  assertDiskAssetExists(ascCtWeaponVis, 'ascend_chan_than_weapon');
  assert.equal(ascCtWeaponVis, 'assets/items/weapon_unique_1_evo.webp');

  // Group 5: blessing_stats / awaken_pet / upgrade_enchant_step / set_enchant_s / mythic_seal_stack
  for (const kind of ['blessing_stats', 'awaken_pet', 'upgrade_enchant_step', 'set_enchant_s', 'mythic_seal_stack']) {
    const bVis = resolveTournamentCardVisual({ effect: { kind } });
    assertDiskAssetExists(bVis, kind);
  }

  // Render Sample 1: 3-starter-pet draft
  const starterBuf = await renderTournamentDeckCard({
    run_id: 'tourn_sample_starter',
    user_id: '930000000000000001',
    username: 'LinhKhachTienGioi',
    current_stage: 0,
    next_stage: 1,
    deck_kind: 'starter_pet',
    choices: starterChoices,
  });
  assert.equal(Buffer.isBuffer(starterBuf), true);
  assert.equal(starterBuf.slice(0, 4).toString('ascii'), 'RIFF');
  assert.equal(starterBuf.slice(8, 12).toString('ascii'), 'WEBP');
  assert.ok(starterBuf.length > 15_000, `Expected starter deck WebP > 15KB, got ${starterBuf.length}`);
  const starterImg = await loadImage(starterBuf);
  assert.equal(starterImg.width, 1500);
  assert.equal(starterImg.height, 750);

  // Render Sample 2: Mixed draft with long (>140 char) names/descriptions, equip_domain_triad & _hon_nguyen
  const mixedBuf = await renderTournamentDeckCard({
    run_id: 'tourn_sample_mixed',
    user_id: '930000000000000001',
    username: 'DaiThienTon_KiemDao_SieudaiTen',
    current_stage: 24,
    next_stage: 25,
    deck_kind: 'co_duyen',
    pet: {
      pet_type: 'hong_mong_dao_lien_co',
      pet_name: 'Hồng Mông Đạo Liên Cô • Chân Thần',
      level: 95,
      star: 9,
      enchant_grade: 'A',
      is_evolved: true,
    },
    choices: [
      {
        card_id: 't3_dom_triad:domain_unique_1:realm_unique_1',
        tier_band: 'tier3',
        category: 'weapon',
        title: 'Tam Vị Lãnh Địa Độc Nhất Cực Đại: Vạn Kiếm Quy Tông & Thần Thức Thượng Cổ Hợp Bích',
        subtitle: 'Full Linh Vực + Thần Thức + Thần Cảnh Độc Nhất (Ảo)',
        description: 'Đồng bộ tức thì Linh Vực Vạn Kiếm Quy Tông Độc Nhất cùng Thần Thức Thái Cổ và Thần Cảnh Trấn Áp khiến toàn bộ kẻ địch chịu sát thương xuyên kháng cộng dồn cực mạnh xuyên suốt nhiều hiệp đấu!',
        effect: { kind: 'equip_domain_triad', domain_id: 'domain_unique_1', sense_id: 'sense_unique_1', realm_id: 'realm_unique_1' },
      },
      {
        card_id: 't3_asc_hon_nguyen:hong_mong_dao_lien_co',
        tier_band: 'tier3',
        category: 'ascension',
        title: 'Đột Phá Hồn Nguyên: Hồng Mông Đạo Liên Cô • Thái Sơ Đạo Liên Chi Chủ',
        subtitle: 'Thăng Cấp Hồn Nguyên Đỉnh Phong (Ảo • Lv.100 • 10 Sao • Ấn S)',
        description: 'Thức tỉnh cảnh giới Hồn Nguyên Đỉnh Phong cho Hồng Mông Đạo Liên Cô, mở khóa Định Luật Đạo Uy Hồn Nguyên vô hiệu hóa sát thương vượt bậc và tối đa Lv.100 • 10 Sao • Ấn S toàn diện!',
        effect: { kind: 'ascend_hon_nguyen_pet', target_pet_type: 'hong_mong_dao_lien_co' },
      },
      {
        card_id: 'blessing:t3_mythic_seal_chaos',
        tier_band: 'tier3',
        category: 'blessing',
        title: 'Ấn Thần Thoại: Hồng Mông Khai Thiên Phá Giới Đại Chúc Phúc',
        subtitle: 'Ấn Thần Thoại Cộng Dồn • Chương V–VI',
        description: 'Cộng dồn +1 Ấn Thần Thoại: +25% Toàn Chỉ Số (ATK/DEF/SPD/HP), +8% Xuyên Giáp, +8% Kháng ST Chuẩn, +10% Khiên Đầu Trận cho toàn bộ tiến trình Vạn Giới Đấu Trường không bị reset qua các ải!',
        effect: { kind: 'mythic_seal_stack', stacks: 1, atkPct: 25, defPct: 25, spdPct: 25, hpPct: 25 },
      },
    ],
  });
  assert.equal(Buffer.isBuffer(mixedBuf), true);
  assert.equal(mixedBuf.slice(0, 4).toString('ascii'), 'RIFF');
  assert.equal(mixedBuf.slice(8, 12).toString('ascii'), 'WEBP');
  assert.ok(mixedBuf.length > 15_000, `Expected mixed deck WebP > 15KB, got ${mixedBuf.length}`);
  const mixedImg = await loadImage(mixedBuf);
  assert.equal(mixedImg.width, 1500);
  assert.equal(mixedImg.height, 750);
});

// ============================================================================
// TEST 14 (TDD - Task 3): Stateless Deck Card Endpoint, Pre-Render, Concise Embed & Edge Cache
// ============================================================================
test('14. Wave 1A Task 3: openTournamentPersonalDeck & rerollTournamentDeck deck-card URLs, stateless DB render (200/404) & Edge cache', async () => {
  clearBattleLogStoreMemory();
  const tournSvc = await import('../../src/services/tournamentService.js');
  assert.equal(typeof tournSvc.getTournamentDeckCardImage, 'function', 'tournamentService must export getTournamentDeckCardImage');

  const uid = '930000000000000055';
  const now = new Date('2026-12-09T06:00:00.000Z');
  const db = createSpiedTournamentSupabase({
    users: [{ user_id: uid, username: 'DeckCardUser', level: 85, linh_thach: 5000 }],
  });

  const startRes = await startTournamentRun(uid, { supabase: db, now, rng: () => 0.12 });
  assert.equal(startRes.success, true);

  // Stage 0 personal deck returns /api/tournament/deck-card/*.webp & concise description
  const deck0 = await openTournamentPersonalDeck(uid, { supabase: db, now, preRender: false });
  assert.equal(deck0.success, true);
  assert.match(deck0.image_url, /\/api\/tournament\/deck-card\/.+\.webp/i, `Deck 0 image_url must match /api/tournament/deck-card/*.webp, got ${deck0.image_url}`);

  // Pick starter -> advance Stage 1 -> Stage 1 Co Duyen deck -> Reroll -> DIFFERENT :rev image_url
  await pickTournamentCard(uid, { choiceIndex: 0 }, { supabase: db, now });
  db.tables.get('tournament_participants')[0].participant_json.blessings.atkPct = 400;
  db.tables.get('tournament_participants')[0].participant_json.blessings.hpPct = 400;
  await advanceTournamentStage(uid, { supabase: db, now, rng: () => 0.2, preRender: false });

  const deck1 = await openTournamentPersonalDeck(uid, { supabase: db, now, preRender: false });
  assert.equal(deck1.success, true);
  assert.match(deck1.image_url, /\/api\/tournament\/deck-card\/.+\.webp/i);
  const deck1Lines = String(deck1.description || '').split('\n').filter(Boolean);
  assert.equal(deck1Lines.length, 5, `Concise deck description must be 2 header lines + 3 card lines (5 total), got ${deck1Lines.length}:\n${deck1.description}`);

  const reroll1 = await rerollTournamentDeck(uid, { supabase: db, now, rng: () => 0.77, preRender: false });
  assert.equal(reroll1.success, true);
  assert.match(reroll1.image_url, /\/api\/tournament\/deck-card\/.+\.webp/i);
  assert.notEqual(reroll1.image_url, deck1.image_url, 'Reroll MUST change :rev in deck-card image_url');

  // Parse params from reroll1.image_url and verify stateless DB fallback after clearBattleLogStoreMemory()
  const uPath = new URL(reroll1.image_url).pathname;
  const m = uPath.match(/^\/api\/tournament\/deck-card\/([^/]+)\/([^/]+)\/(\d+)\/([^/.]+)\.webp$/);
  assert.ok(m, `Expected deck-card path format, got ${uPath}`);
  const [, runId, userId, stageStr, rev] = m;

  clearBattleLogStoreMemory();
  const rendered = await tournSvc.getTournamentDeckCardImage({ runId, userId, stage: stageStr, rev }, { supabase: db });
  assert.equal(rendered.status, 200);
  assert.equal(rendered.ok, true);
  assert.equal(Buffer.isBuffer(rendered.buffer), true);
  assert.equal(rendered.buffer.slice(0, 4).toString('ascii'), 'RIFF');
  assert.equal(rendered.buffer.slice(8, 12).toString('ascii'), 'WEBP');

  // Wrong runId / userId / missing deck -> 404
  const wrongRun = await tournSvc.getTournamentDeckCardImage({ runId: 'nonexistent_run', userId, stage: stageStr, rev }, { supabase: db });
  assert.equal(wrongRun.status, 404);
  const wrongUser = await tournSvc.getTournamentDeckCardImage({ runId, userId: '930000000000000999', stage: stageStr, rev }, { supabase: db });
  assert.equal(wrongUser.status, 404);

  const missingDeckDb = createSpiedTournamentSupabase({
    tournament_runs: structuredClone(db.tables.get('tournament_runs')),
    tournament_participants: [{
      ...structuredClone(db.tables.get('tournament_participants')[0]),
      participant_json: { pet: null, pending_deck: null },
    }],
  });
  clearBattleLogStoreMemory();
  const missingDeck = await tournSvc.getTournamentDeckCardImage({ runId, userId, stage: stageStr, rev }, { supabase: missingDeckDb });
  assert.equal(missingDeck.status, 404);

  // Express route GET /api/tournament/deck-card/:runId/:userId/:stage/:rev.webp returns 404 on missing & 200 WebP when cached
  const srv = http.createServer(app);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  try {
    setCachedTurnBuffer(`deck:${runId}`, `${userId}:${stageStr}:${rev}`, rendered.buffer, 600_000);
    const hitRes = await fetch(`http://127.0.0.1:${port}/api/tournament/deck-card/${runId}/${userId}/${stageStr}/${rev}.webp`);
    assert.equal(hitRes.status, 200);
    assert.match(String(hitRes.headers.get('content-type') || ''), /^image\/webp/i);
    assert.match(String(hitRes.headers.get('cache-control') || ''), /public,\s*max-age=300/i);
    const hitBuf = Buffer.from(await hitRes.arrayBuffer());
    assert.equal(hitBuf.slice(0, 4).toString('ascii'), 'RIFF');

    clearBattleLogStoreMemory();
    const missRes = await fetch(`http://127.0.0.1:${port}/api/tournament/deck-card/tourn_missing_999/930000000000000999/1/deadbeef.webp`);
    assert.equal(missRes.status, 404);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }

  // routerCore.js Edge Cache & Prewarm check
  assert.equal(isEdgeCacheableImageRoute('/api/tournament/deck-card/run1/123/2/abcd1234.webp'), true, 'routerCore must mark /api/tournament/deck-card/*.webp as edge-cacheable');
  assert.equal(isEdgeCacheableImageRoute('/api/tournament/deck'), false, 'JSON /api/tournament/deck must NOT be cached as image route');
  const { appendRenderRevisionToUrl } = await import('../../src/server.js');
  assert.match(
    appendRenderRevisionToUrl('https://api.thodong.com/api/tournament/deck-card/run1/123/2/abcd1234.webp', 7),
    /\?rc=7$/,
    'appendRenderRevisionToUrl must attach ?rc=<rev> to /api/tournament/deck-card/*.webp',
  );

  // Verify getOrResumeTournamentHub banner URL follows R2 CDN pattern & contains 0 (1h)/(6h) labels
  const hubCheck = await getOrResumeTournamentHub(uid, { supabase: db, now });
  assert.equal(hubCheck.success, true);
  assert.match(hubCheck.image_url, /^https:\/\/.+\/banner_tournament_arena\.webp/i);
  assert.equal(/(\(1h\)|\(6h\)|1 giờ|6 giờ)/i.test(`${hubCheck.title}\n${hubCheck.description}`), false);

  // Verify routerCore US Edge Prewarm caches /api/tournament/deck image_url into edgeCache
  const { createInMemoryControlState } = await import('../../cloudflare/sumi-api-router/routerCore.js');
  const origFetch = globalThis.fetch;
  __resetRoutingModeCacheForTest();
  const control = createInMemoryControlState();
  await control.setRoutingMode('TUF');
  const edgeStore = new Map();
  const mockEdgeCache = {
    match: async (req) => edgeStore.get(typeof req === 'string' ? req : req.url)?.clone(),
    put: async (req, res) => { edgeStore.set(typeof req === 'string' ? req : req.url, res.clone()); },
  };
  const bgPromises = [];
  const deckPrewarmUrl = `https://api.thodong.com/api/tournament/deck-card/${runId}/${userId}/${stageStr}/${rev}.webp?rc=1`;
  let upstreamImgFetches = 0;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/tournament/deck-card/')) {
      upstreamImgFetches += 1;
      return new Response(rendered.buffer, {
        status: 200,
        headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=300' },
      });
    }
    return new Response(JSON.stringify({ success: true, image_url: deckPrewarmUrl }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  };
  try {
    const env = { CONTROL_STATE: control, __EDGE_CACHE: mockEdgeCache };
    const ctx = { waitUntil: (p) => bgPromises.push(p) };
    const postDeckRes = await handleRouterRequest(
      new Request('https://api.thodong.com/api/tournament/deck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      }),
      env,
      ctx,
    );
    assert.equal(postDeckRes.status, 200);
    await Promise.all(bgPromises);
    assert.equal(edgeStore.has(deckPrewarmUrl), true, 'US Edge prewarm must cache /api/tournament/deck-card/*.webp');
    const beforeHit = upstreamImgFetches;
    const hitImgRes = await handleRouterRequest(new Request(deckPrewarmUrl), env, ctx);
    assert.equal(hitImgRes.status, 200);
    assert.equal(hitImgRes.headers.get('X-Sumi-Edge-Cache'), 'HIT');
    assert.equal(upstreamImgFetches, beforeHit, 'Warmed deck-card GET must serve from Edge Cache with 0 origin fetches');
  } finally {
    await Promise.allSettled(bgPromises);
    __resetRoutingModeCacheForTest();
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// TEST 15 (TDD - Task 4): /tournament 31-Layer Converging BotGhost DAG
// ============================================================================
test('15. Wave 1B Task 4: /tournament 31-layer converging BotGhost DAG, button weights, safe LINK guards, zero 1h/6h & WAITING_FOR_PARTY_PICKS', () => {
  const cmd = buildTournamentV22Command();
  const els = cmd.elements;

  // 15a. Graph invariants, element cap <= 1800, 0 duplicate IDs/API names, regex safety, strict DAG (0 cycles)
  assert.deepEqual(validateGraph(els), [], 'validateGraph(els) must return 0 errors');
  assert.ok(els.length <= 1800, `Expected /tournament element count <= 1800, got ${els.length}`);
  assert.ok(els.length >= 1200, `Expected 31-layer converging DAG >= 1200 elements, got ${els.length}`);
  assertStrictBotGhostGraph(cmd, '/tournament');

  const nodes = new Map();
  const edges = [];
  const outEdges = new Map();
  const inEdges = new Map();
  for (const el of els) {
    if (el.source && el.target) {
      edges.push(el);
      if (!outEdges.has(el.source)) outEdges.set(el.source, []);
      outEdges.get(el.source).push(el);
      if (!inEdges.has(el.target)) inEdges.set(el.target, []);
      inEdges.get(el.target).push(el);
    } else {
      assert.equal(nodes.has(el.id), false, `Duplicate node id ${el.id}`);
      nodes.set(el.id, el);
    }
  }

  const rootNode = nodes.get('root');
  assert.ok(rootNode, 'Missing root node');
  assert.ok(
    String(rootNode.data?.description || '').length <= 100,
    `Slash description length ${String(rootNode.data?.description || '').length} exceeds 100 chars`,
  );

  // Regex safety across all matches_pattern / not_matches_pattern conditionChild nodes
  for (const n of nodes.values()) {
    if (n.type === 'conditionChild') {
      const cd = n.data?.data;
      if (cd && (cd.type === 'matches_pattern' || cd.type === 'not_matches_pattern')) {
        assert.deepEqual(validateRegexSafety(cd.comparison_value), [], `Unsafe regex on ${n.id}: ${cd.comparison_value}`);
      }
    }
  }

  // Unique api_action names (required by BotGhost CommandBuilder.validateSave -> findDuplicateNamedBlock)
  const apiNodes = [...nodes.values()].filter((n) => n.type === 'action' && n.data?.data?.type === 'api_action');
  const apiVarNames = apiNodes.map((n) => n.data.data.name);
  assert.equal(new Set(apiVarNames).size, apiVarNames.length, 'Every api_action must have a unique response variable name');

  // Strict cycle check (3-color DFS across all nodes) -> MUST be a true DAG!
  const color = new Map(); // 0/undef=unvisited, 1=visiting, 2=done
  const hasCycle = (id) => {
    color.set(id, 1);
    for (const e of (outEdges.get(id) || [])) {
      const st = color.get(e.target) || 0;
      if (st === 1) return true;
      if (st === 0 && hasCycle(e.target)) return true;
    }
    color.set(id, 2);
    return false;
  };
  for (const id of nodes.keys()) {
    if (!color.has(id)) {
      assert.equal(hasCycle(id), false, `Graph cycle detected involving node ${id}`);
    }
  }

  // Verify Ver 2.2B preservation: tn_hub_api & tn_ref_api query string, tn_u & ephemeral tn_dk_u gates
  const hubApi = nodes.get('tn_hub_api');
  const refApi = nodes.get('tn_ref_api');
  assert.equal(
    hubApi?.data?.data?.request_options?.url,
    'https://api.thodong.com/api/tournament/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}',
  );
  assert.equal(
    refApi?.data?.data?.request_options?.url,
    'https://api.thodong.com/api/tournament/hub/{user_id}?username={encode_text[{user_displayName}]}&avatar={encode_text[{user_icon}]}',
  );
  assert.ok(nodes.get('tn_u_gate'), 'Missing tn_u_gate on tn_hub_api');
  const dkUGate = nodes.get('tn_dk_u_gate');
  assert.ok(dkUGate, 'Missing tn_dk_u_gate on tn_deck_api');
  assert.equal(
    (outEdges.get('tn_deck_api') || []).some((e) => e.target === 'tn_dk_u_gate'),
    true,
    'tn_deck_api must route directly into tn_dk_u_gate',
  );
  assert.equal(nodes.get('tn_dk_u_gate_msg')?.data?.data?.ephemeral, true, 'tn_dk_u_gate_msg must be ephemeral');
  assert.equal(nodes.get('tn_dk_u_gate_done_msg')?.data?.data?.ephemeral, true, 'tn_dk_u_gate_done_msg must be ephemeral');
  assert.equal(nodes.get('tn_dk_u_gate_btn')?.data?.data?.who_can_press, 'everyone', 'tn_dk_u_gate_btn must allow party members (everyone)');

  // 15b. Exact 31-layer converging DAG (L0 tn_start_msg + tn_adv_api_L1..L30)
  const sharedIds = ['tn_deck_api', 'tn_cash_api', 'tn_ref_api', 'tn_adv_err_msg', 'tn_finish_msg'];
  for (const sid of sharedIds) {
    assert.ok(nodes.has(sid), `Missing single shared node ${sid}`);
    assert.equal(
      [...nodes.keys()].filter((id) => id === sid || id.startsWith(`${sid}_L`)).length,
      1,
      `Shared node ${sid} must not be duplicated per layer`,
    );
  }
  assert.ok(nodes.has('tn_start_msg'), 'Missing L0 tn_start_msg');

  const getAttachedButtons = (msgId) => (outEdges.get(msgId) || [])
    .filter((e) => e.sourceHandle === 'components_source')
    .map((e) => nodes.get(e.target))
    .filter((n) => n && n.type === 'advMessageButton');

  const getActionTargetId = (nodeId) => (outEdges.get(nodeId) || []).find((e) => e.sourceHandle === 'action')?.target || null;

  // Verify L0 (tn_start_msg) and tn_hub_active_msg wire into shared deck/cash/ref and tn_adv_api_L1
  for (const entryMsgId of ['tn_start_msg', 'tn_hub_active_msg']) {
    const btns = getAttachedButtons(entryMsgId);
    const byActionTarget = new Map(btns.map((b) => [getActionTargetId(b.id), b]));
    assert.ok(byActionTarget.has('tn_deck_api'), `${entryMsgId} must wire to tn_deck_api`);
    assert.ok(byActionTarget.has('tn_adv_api_L1'), `${entryMsgId} must wire to tn_adv_api_L1`);
    assert.ok(byActionTarget.has('tn_cash_api'), `${entryMsgId} must wire to tn_cash_api`);
    assert.ok(byActionTarget.has('tn_ref_api'), `${entryMsgId} must wire to tn_ref_api`);
  }

  // Verify L1..L30 nodes, convergence, and per-layer stage wiring
  for (let k = 1; k <= 30; k += 1) {
    const apiNode = nodes.get(`tn_adv_api_L${k}`);
    assert.ok(apiNode, `Missing tn_adv_api_L${k}`);
    assert.equal(apiNode.data?.data?.name, `tn_adv_res_L${k}`, `tn_adv_api_L${k} must write tn_adv_res_L${k}`);

    const cAdvOk = nodes.get(`tn_adv_ok_L${k}`);
    assert.ok(cAdvOk, `Missing tn_adv_ok_L${k}`);
    assert.equal(cAdvOk.data?.data?.base_value, `{tn_adv_res_L${k}.response.success}`);

    // Error branch converges to shared tn_adv_err_msg via set_unique_variable
    const errTitleSv = nodes.get(`tn_sv_err_title_L${k}`);
    const errDescSv = nodes.get(`tn_sv_err_desc_L${k}`);
    assert.ok(errTitleSv && errDescSv, `Layer ${k} missing set_unique_variable error nodes`);
    assert.equal(errTitleSv.data?.data?.reference, 'tn_adv_err_title');
    assert.equal(errTitleSv.data?.data?.value, `{tn_adv_res_L${k}.response.title}`);
    assert.equal(errDescSv.data?.data?.reference, 'tn_adv_err_desc');
    assert.equal(errDescSv.data?.data?.value, `{tn_adv_res_L${k}.response.description}`);
    assert.equal(getActionTargetId(`tn_adv_ok_L${k}_no`), errTitleSv.id);
    assert.equal(getActionTargetId(errTitleSv.id), errDescSv.id);
    assert.equal(getActionTargetId(errDescSv.id), 'tn_adv_err_msg');

    // Finish convergence nodes (L30 directly on cAdvOk.yes; L1..L29 on cFinish.yes)
    const finTitleSv = nodes.get(`tn_sv_fin_title_L${k}`);
    const finDescSv = nodes.get(`tn_sv_fin_desc_L${k}`);
    const finImgSv = nodes.get(`tn_sv_fin_img_L${k}`);
    const finLogSv = nodes.get(`tn_sv_fin_weblog_L${k}`);
    assert.ok(finTitleSv && finDescSv && finImgSv && finLogSv, `Layer ${k} missing set_unique_variable finish nodes`);
    assert.equal(finTitleSv.data?.data?.reference, 'tn_fin_title');
    assert.equal(finDescSv.data?.data?.reference, 'tn_fin_desc');
    assert.equal(finImgSv.data?.data?.reference, 'tn_fin_img');
    assert.equal(finLogSv.data?.data?.reference, 'tn_fin_weblog');
    assert.equal(getActionTargetId(finTitleSv.id), finDescSv.id);
    assert.equal(getActionTargetId(finDescSv.id), finImgSv.id);
    assert.equal(getActionTargetId(finImgSv.id), finLogSv.id);
    assert.equal(getActionTargetId(finLogSv.id), 'tn_finish_weblog_cond');

    if (k === 30) {
      assert.equal(getActionTargetId('tn_adv_ok_L30_yes'), finTitleSv.id, 'L30 success must converge directly into finish flow');
      assert.equal(nodes.has('tn_stage_msg_L30'), false, 'L30 must finish directly without spawning L31 stage buttons');
    } else {
      const cFin = nodes.get(`tn_adv_fin_L${k}`);
      assert.ok(cFin, `Missing tn_adv_fin_L${k}`);
      assert.equal(cFin.data?.data?.base_value, `{tn_adv_res_L${k}.response.run_finished}`);
      assert.equal(getActionTargetId(`tn_adv_ok_L${k}_yes`), cFin.id);
      assert.equal(getActionTargetId(`tn_adv_fin_L${k}_yes`), finTitleSv.id);

      const cLog = nodes.get(`tn_adv_log_L${k}`);
      assert.ok(cLog, `Missing tn_adv_log_L${k}`);
      assert.equal(cLog.data?.data?.base_value, `{tn_adv_res_L${k}.response.web_log_url}`);
      const cLogYes = nodes.get(`tn_adv_log_L${k}_yes`);
      assert.equal(cLogYes?.data?.data?.type, 'matches_pattern');
      assert.equal(cLogYes?.data?.data?.comparison_value, '^https://');
      assert.equal(getActionTargetId(`tn_adv_fin_L${k}_no`), cLog.id);
      assert.equal(getActionTargetId(`tn_adv_log_L${k}_yes`), `tn_stage_msg_L${k}`);
      assert.equal(getActionTargetId(`tn_adv_log_L${k}_no`), 'tn_stage_nolog_msg');

      const stgMsg = nodes.get(`tn_stage_msg_L${k}`);
      assert.ok(stgMsg, `Missing tn_stage_msg_L${k}`);
      const stgBtns = getAttachedButtons(`tn_stage_msg_L${k}`);
      assert.equal(stgBtns.length, 5, `tn_stage_msg_L${k} must have 5 buttons (4 stage actions + 1 LINK)`);
      const byTarget = new Map(stgBtns.filter((b) => b.data?.data?.style !== 'LINK').map((b) => [getActionTargetId(b.id), b]));
      assert.ok(byTarget.has('tn_deck_api'), `L${k} must wire to tn_deck_api`);
      assert.ok(byTarget.has(`tn_adv_api_L${k + 1}`), `L${k} must wire to tn_adv_api_L${k + 1}`);
      assert.ok(byTarget.has('tn_cash_api'), `L${k} must wire to tn_cash_api`);
      assert.ok(byTarget.has('tn_ref_api'), `L${k} must wire to tn_ref_api`);
    }
  }

  // 15c. Separated idle vs active Hub & ZERO tn_btn_wiki / Cẩm Nang / Web Wiki
  const activeCond = nodes.get('tn_hub_active_cond');
  assert.ok(activeCond, 'Missing tn_hub_active_cond');
  assert.equal(activeCond.data?.data?.base_value, '{tn_hub_res.response.has_active_run}');
  assert.equal(nodes.get('tn_hub_active_cond_yes')?.data?.data?.type, 'equal_to');
  assert.equal(nodes.get('tn_hub_active_cond_yes')?.data?.data?.comparison_value, 'true');
  assert.equal(getActionTargetId('tn_hub_active_cond_no'), 'tn_hub_idle_msg');
  assert.equal(getActionTargetId('tn_hub_active_cond_yes'), 'tn_hub_active_msg');

  const idleBtns = getAttachedButtons('tn_hub_idle_msg');
  assert.equal(idleBtns.length, 1, 'Idle hub must have ONLY [Khai Mở Giải Đấu (Solo / Party)]');
  assert.equal(idleBtns[0].id, 'tn_btn_start');

  const activeBtns = getAttachedButtons('tn_hub_active_msg');
  assert.equal(activeBtns.some((b) => b.id === 'tn_btn_start' || /Khai Mở/i.test(b.data?.data?.label || '')), false);
  assert.equal(activeBtns.length, 4, 'Active hub must have 4 action buttons and zero LINK/wiki buttons');

  for (const n of nodes.values()) {
    assert.notEqual(n.id, 'tn_btn_wiki', 'tn_btn_wiki must be removed');
    if (n.type === 'advMessageButton') {
      const lbl = String(n.data?.data?.label || '');
      assert.equal(/Cẩm Nang|Web Wiki/i.test(lbl), false, `Forbidden wiki label on button ${n.id}: ${lbl}`);
    }
  }

  // 15d. Left-to-Right weight ordering (higher weight = further left)
  const checkDeckWeights = (msgId) => {
    const btns = getAttachedButtons(msgId);
    const p1 = btns.find((b) => b.data?.data?.label === 'Chọn #1');
    const p2 = btns.find((b) => b.data?.data?.label === 'Chọn #2');
    const p3 = btns.find((b) => b.data?.data?.label === 'Chọn #3');
    assert.ok(p1 && p2 && p3, `${msgId} must have Chọn #1/#2/#3 buttons`);
    assert.equal(p1.data.data.weight, '3');
    assert.equal(p2.data.data.weight, '2');
    assert.equal(p3.data.data.weight, '1');
  };
  checkDeckWeights('tn_deck_eph_msg');
  checkDeckWeights('tn_reroll_deck_msg');

  const checkStageWeights = (msgId, expectLinkBtn) => {
    const btns = getAttachedButtons(msgId);
    const bDeck = btns.find((b) => /Bốc 3 Thẻ/i.test(b.data?.data?.label || ''));
    const bAdv = btns.find((b) => /Sang Ải Tiếp/i.test(b.data?.data?.label || ''));
    const bCash = btns.find((b) => /Dừng Giải Chốt Quà/i.test(b.data?.data?.label || ''));
    const bRef = btns.find((b) => /Làm Mới Sảnh/i.test(b.data?.data?.label || ''));
    assert.ok(bDeck && bAdv && bCash && bRef, `${msgId} missing stage buttons`);
    assert.equal(bDeck.data.data.row, '1');
    assert.equal(bAdv.data.data.row, '1');
    assert.equal(bCash.data.data.row, '1');
    assert.equal(bDeck.data.data.weight, '3');
    assert.equal(bAdv.data.data.weight, '2');
    assert.equal(bCash.data.data.weight, '1');
    assert.equal(bRef.data.data.row, '2');
    if (expectLinkBtn) {
      const bLink = btns.find((b) => b.data?.data?.style === 'LINK');
      assert.ok(bLink, `${msgId} missing LINK button`);
      assert.equal(bLink.data.data.row, '2');
      assert.ok(Number(bRef.data.data.weight) > Number(bLink.data.data.weight), `${msgId} Row 2 Làm Mới Sảnh weight must exceed LINK button`);
    }
  };
  checkStageWeights('tn_start_msg', false);
  checkStageWeights('tn_hub_active_msg', false);
  for (let k = 1; k <= 29; k += 1) {
    checkStageWeights(`tn_stage_msg_L${k}`, true);
  }

  // 15e. Zero 1h/6h text anywhere & Safe LINK Button Guard
  const DURATION_LEAK_RE = /(^|\W)(1h|6h|1 giờ|6 giờ)(\W|$)/i;
  for (const n of nodes.values()) {
    const dd = n.data?.data || {};
    if (n.type === 'root') {
      assert.equal(DURATION_LEAK_RE.test(String(n.data?.description || '')), false, 'Slash description leaked 1h/6h');
    }
    if (n.type === 'advMessageButton') {
      assert.equal(DURATION_LEAK_RE.test(String(dd.label || '')), false, `Button ${n.id} label leaked 1h/6h: ${dd.label}`);
    }
    if (n.type === 'action' && dd.type === 'advanced_message') {
      for (const emb of (dd.message?.embeds || [])) {
        const txt = `${emb.title || ''}\n${emb.description || ''}\n${emb.footer?.text || ''}`;
        assert.equal(DURATION_LEAK_RE.test(txt), false, `Message ${n.id} leaked 1h/6h: ${txt}`);
      }
    }
  }

  const forbiddenLinkMsgIds = [
    'tn_start_msg',
    'tn_hub_idle_msg',
    'tn_hub_active_msg',
    'tn_hub_err_msg',
    'tn_start_err_msg',
    'tn_adv_err_msg',
    'tn_deck_eph_msg',
    'tn_deck_err_msg',
    'tn_reroll_deck_msg',
    'tn_reroll_err_msg',
    'tn_cash_sum_msg',
    'tn_cash_err_msg',
    'tn_ref_msg',
    'tn_ref_err_msg',
    'tn_stage_nolog_msg',
    'tn_finish_nolog_msg',
  ];
  for (const msgId of forbiddenLinkMsgIds) {
    assert.ok(nodes.has(msgId), `Expected message node ${msgId}`);
    const links = getAttachedButtons(msgId).filter((b) => b.data?.data?.style === 'LINK');
    assert.equal(links.length, 0, `${msgId} must NEVER have a LINK button`);
  }

  const allLinkButtons = [...nodes.values()].filter((n) => n.type === 'advMessageButton' && n.data?.data?.style === 'LINK');
  assert.equal(allLinkButtons.length, 30, `Expected exactly 30 LINK buttons (29 on L1..L29 + 1 on tn_finish_msg), got ${allLinkButtons.length}`);
  for (const lb of allLinkButtons) {
    assert.equal(lb.data.data.label, 'Xem Nhật Ký Trận Đấu', `LINK button ${lb.id} must have exact label`);
    assert.equal(lb.data.data.showReplies, undefined, `LINK button ${lb.id} must omit showReplies`);
    assert.equal(lb.data.data.who_can_press, undefined, `LINK button ${lb.id} must omit who_can_press`);
    const parentMsgEdge = (inEdges.get(lb.id) || []).find((e) => e.sourceHandle === 'components_source');
    assert.ok(parentMsgEdge, `LINK button ${lb.id} missing parent message`);
    const msgInEdges = inEdges.get(parentMsgEdge.source) || [];
    assert.equal(msgInEdges.length, 1, `Message ${parentMsgEdge.source} with LINK button must be gated by single condition branch`);
    const branchNode = nodes.get(msgInEdges[0].source);
    assert.equal(branchNode?.type, 'conditionChild');
    assert.equal(branchNode?.data?.data?.type, 'matches_pattern');
    assert.equal(branchNode?.data?.data?.comparison_value, '^https://');
    const condId = (inEdges.get(branchNode.id) || [])[0]?.source;
    const condNode = nodes.get(condId);
    assert.equal(condNode?.type, 'condition');
    assert.ok(
      /(web_log|tn_fin_weblog)/i.test(String(condNode?.data?.data?.base_value || '')),
      `LINK guard condition ${condId} must test web_log_url / tn_fin_weblog`,
    );
  }

  // 15f. who_can_press policy across ALL interactive buttons
  for (const b of [...nodes.values()].filter((n) => n.type === 'advMessageButton' && n.data?.data?.style !== 'LINK')) {
    const lbl = String(b.data?.data?.label || '');
    const who = b.data?.data?.who_can_press;
    if (/(Bốc 3 Thẻ|Làm Mới|Chọn #[1-3]|Đổi Lại Thẻ)/i.test(lbl) || b.id === 'tn_dk_u_gate_btn') {
      assert.equal(who, 'everyone', `Button ${b.id} (${lbl}) must allow who_can_press='everyone'`);
    } else if (/(Khai Mở|Sang Ải Tiếp|Dừng Giải Chốt Quà)/i.test(lbl) || b.id === 'tn_u_gate_btn') {
      assert.equal(who, 'user', `Button ${b.id} (${lbl}) must enforce who_can_press='user'`);
    } else {
      assert.fail(`Unexpected non-LINK button ${b.id} (${lbl})`);
    }
  }

  // 15g. Review Focus #5 simulation: WAITING_FOR_PARTY_PICKS / advance error on any layer L1..L30
  // routes to shared tn_adv_err_msg (ephemeral: true) WITHOUT reaching tn_stage_msg_L{k} or tn_finish_msg
  const advErrMsg = nodes.get('tn_adv_err_msg');
  assert.equal(advErrMsg?.data?.data?.ephemeral, true);
  assert.equal(advErrMsg?.data?.data?.message?.embeds?.[0]?.title, '{tn_adv_err_title}');
  assert.equal(advErrMsg?.data?.data?.message?.embeds?.[0]?.description, '{tn_adv_err_desc}');

  const walkFromAdvance = (k, initialVars) => {
    const visited = [];
    let cur = `tn_adv_api_L${k}`;
    const vars = { ...initialVars };
    while (cur && visited.length < 30) {
      visited.push(cur);
      const n = nodes.get(cur);
      if (n.type === 'action' && n.data?.data?.type === 'set_unique_variable') {
        const rawVal = String(n.data.data.value || '').replace(/^\{|\}$/g, '');
        vars[n.data.data.reference] = vars[rawVal] ?? '';
      }
      if (n.type === 'condition') {
        const baseKey = String(n.data.data.base_value || '').replace(/^\{|\}$/g, '');
        const val = String(vars[baseKey] ?? '');
        const childEdges = outEdges.get(cur) || [];
        const matchChild = childEdges
          .map((e) => nodes.get(e.target))
          .find((c) => {
            const cd = c?.data?.data;
            if (!cd) return false;
            if (cd.type === 'equal_to') {
              return val.toLowerCase() === String(cd.comparison_value || '').toLowerCase();
            }
            if (cd.type === 'matches_pattern') {
              return new RegExp(String(cd.comparison_value || '').trim(), 'i').test(val);
            }
            return false;
          });
        const elseChild = childEdges
          .map((e) => nodes.get(e.target))
          .find((c) => c?.data?.data?.type === 'else');
        cur = (matchChild || elseChild)?.id || null;
        continue;
      }
      const nextEdge = (outEdges.get(cur) || []).find((e) => e.sourceHandle !== 'components_source');
      cur = nextEdge?.target || null;
    }
    return { visited, vars };
  };

  for (let k = 1; k <= 30; k += 1) {
    // Path 1: WAITING_FOR_PARTY_PICKS / advance error -> shared tn_adv_err_msg (ephemeral)
    const errWalk = walkFromAdvance(k, {
      [`tn_adv_res_L${k}.response.success`]: 'false',
      [`tn_adv_res_L${k}.response.title`]: 'ĐANG CHỜ ĐỒNG ĐỘI CHỌN THẺ (45S)',
      [`tn_adv_res_L${k}.response.description`]: 'WAITING_FOR_PARTY_PICKS',
    });
    assert.equal(errWalk.visited.at(-1), 'tn_adv_err_msg', `Layer ${k} error path must terminate at shared tn_adv_err_msg`);
    assert.equal(errWalk.visited.includes(`tn_stage_msg_L${k}`), false, `Layer ${k} error must NOT advance to tn_stage_msg_L${k}`);
    assert.equal(errWalk.visited.includes('tn_finish_msg'), false, `Layer ${k} error must NOT reach tn_finish_msg`);
    assert.equal(errWalk.vars.tn_adv_err_title, 'ĐANG CHỜ ĐỒNG ĐỘI CHỌN THẺ (45S)');
    assert.equal(errWalk.vars.tn_adv_err_desc, 'WAITING_FOR_PARTY_PICKS');

    // Path 2: Wipe (L1..L29) or Victory/Wipe (L30) with web_log_url -> shared tn_finish_msg (with LINK)
    const finWalk = walkFromAdvance(k, {
      [`tn_adv_res_L${k}.response.success`]: 'true',
      [`tn_adv_res_L${k}.response.run_finished`]: 'true',
      [`tn_adv_res_L${k}.response.title`]: `FIN_${k}`,
      [`tn_adv_res_L${k}.response.description`]: `SUMMARY_${k}`,
      [`tn_adv_res_L${k}.response.image_url`]: `https://api.thodong.com/api/battle/report/b_${k}.webp`,
      [`tn_adv_res_L${k}.response.web_log_url`]: `https://api.thodong.com/api/battle/logs/b_${k}/view`,
    });
    assert.equal(finWalk.visited.at(-1), 'tn_finish_msg', `Layer ${k} finish path with web_log_url must terminate at tn_finish_msg`);
    assert.equal(finWalk.vars.tn_fin_title, `FIN_${k}`);
    assert.equal(finWalk.vars.tn_fin_weblog, `https://api.thodong.com/api/battle/logs/b_${k}/view`);

    // Path 3: Finish without web_log_url -> tn_finish_nolog_msg (no LINK button!)
    const finNoLogWalk = walkFromAdvance(k, {
      [`tn_adv_res_L${k}.response.success`]: 'true',
      [`tn_adv_res_L${k}.response.run_finished`]: 'true',
      [`tn_adv_res_L${k}.response.title`]: `FIN_NOLOG_${k}`,
      [`tn_adv_res_L${k}.response.description`]: `SUMMARY_NOLOG_${k}`,
      [`tn_adv_res_L${k}.response.image_url`]: '',
      [`tn_adv_res_L${k}.response.web_log_url`]: '',
    });
    assert.equal(finNoLogWalk.visited.at(-1), 'tn_finish_nolog_msg', `Layer ${k} finish without web_log_url must route to tn_finish_nolog_msg`);

    if (k < 30) {
      // Path 4: Stage cleared with web_log_url -> tn_stage_msg_L{k}
      const stgWalk = walkFromAdvance(k, {
        [`tn_adv_res_L${k}.response.success`]: 'true',
        [`tn_adv_res_L${k}.response.run_finished`]: 'false',
        [`tn_adv_res_L${k}.response.web_log_url`]: `https://api.thodong.com/api/battle/logs/s_${k}/view`,
      });
      assert.equal(stgWalk.visited.at(-1), `tn_stage_msg_L${k}`);

      // Path 5: Stage cleared without web_log_url -> tn_stage_nolog_msg (safe fallback, zero LINK button!)
      const stgNoLogWalk = walkFromAdvance(k, {
        [`tn_adv_res_L${k}.response.success`]: 'true',
        [`tn_adv_res_L${k}.response.run_finished`]: 'false',
        [`tn_adv_res_L${k}.response.web_log_url`]: '',
      });
      assert.equal(stgNoLogWalk.visited.at(-1), 'tn_stage_nolog_msg');
    }
  }
});
