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

import app, { backfillBotGhostErrorFields } from '../../src/server.js';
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
import { validateGraph } from '../../scripts/ga_builder_lib.mjs';
import {
  buildTournamentV22Command,
  buildUpdatesV22Command,
  patchInvAndLuyendanWhoCanPress,
  assertStrictBotGhostGraph,
} from '../../scripts/deploy_v2_2_wave5_botghost.mjs';
import {
  LATEST_VERSION,
  CURRENT_UPDATE_VERSION,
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
import { __setSupabaseMockForExplorer } from '../../src/services/explorerService.js';
import {
  handleRouterRequest,
  isBotGhostRouterApiPath,
  buildBotGhostSafeRouterErrorPayload,
  __resetRoutingModeCacheForTest,
} from '../../cloudflare/sumi-api-router/routerCore.js';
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
      this.filters.push((r) => Number(r?.[col] ?? 0) > Number(val));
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
      virtual_hn_stat_mult: { atk: 6, def: 6, spd: 6, hp: 10 },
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
      atkPct: 800,
      defPct: 2000,
      spdPct: 1500,
      hpPct: 25000,
      critPct: 100,
      lifestealPct: 65,
      startShieldPct: 200,
      defPiercePct: 85,
      dmgRedPct: 50,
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

  assert.equal(meta.tables.length, 67, `Expected 67 gameplay tables after Wave 5, got ${meta.tables.length}`);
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
    assert.equal(built.triggers.length, 67, `Expected 67 sync triggers on ${nodeName}`);
    assert.match(built.triggersSql, /ON public\."tournament_runs"/);
    assert.match(built.triggersSql, /ON public\."tournament_participants"/);
    assert.match(built.triggersSql, /ON public\."user_tournament_daily"/);
  }

  // Hotfix --target legacy TUF safety guard: refuses silent localhost fallback on NODE_ROLE=tuf
  assert.throws(
    () => resolveTargetPgCandidates('legacy', { env: { NODE_ROLE: 'tuf' }, apply: true }),
    /Refusing to apply --target legacy on NODE_ROLE=tuf/i,
  );
  await assert.rejects(
    () => runWave5Migration(['--target', 'legacy', '--apply'], { env: { NODE_ROLE: 'tuf' } }),
    /Refusing silent --target legacy/i,
  );

  // Explicit LOCAL_LEGACY_PG_URL or --dry-run succeeds cleanly
  const explicitLegacy = resolveTargetPgCandidates('legacy', {
    env: { NODE_ROLE: 'tuf', LOCAL_LEGACY_PG_URL: 'postgresql://postgres@192.168.1.50:5432/sumi' },
    apply: true,
  });
  assert.equal(explicitLegacy[0].connectionString, 'postgresql://postgres@192.168.1.50:5432/sumi');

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

  // Stage 15 matches Tower F500 (~200k-215k power)
  const stage15Power = getTournamentStageTargetPower(15);
  assert.ok(stage15Power >= 200_000 && stage15Power <= 220_000, `Stage 15 power (${stage15Power}) should match ~Tower F500`);

  // Stages 25-30 feature 100% Hon Nguyen + Evolved Weapon + Unique Domain/Sense/Realm
  for (let s = 25; s <= 30; s += 1) {
    const spec = TOURNAMENT_STAGE_SPECS[s - 1];
    assert.equal(spec.primary_enemy.pet.is_hon_nguyen, true, `Stage ${s} primary enemy must be Hon Nguyen`);
    assert.equal(spec.primary_enemy.weapon.is_evolved, true, `Stage ${s} weapon must be Evolved Chan Than`);
    assert.ok(spec.primary_enemy.domain?.domain_id, `Stage ${s} must equip Domain`);
    assert.ok(spec.primary_enemy.sense?.sense_id, `Stage ${s} must equip Sense`);
    assert.ok(spec.primary_enemy.realm?.realm_id, `Stage ${s} must equip Realm`);
  }

  // Strictly ZERO cuu_vi_hong_ho or Fuyumi exclusives across stages, starters & Co Duyen decks
  for (const spec of TOURNAMENT_STAGE_SPECS) {
    const raw = JSON.stringify(spec).toLowerCase();
    assert.equal(raw.includes('cuu_vi_hong_ho'), false, `Stage ${spec.stage} leaked cuu_vi_hong_ho`);
    assert.equal(raw.includes('fuyumi'), false, `Stage ${spec.stage} leaked Fuyumi exclusive`);
  }
  for (const p of TOURNAMENT_STARTER_PET_POOL) {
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
  // 7a. Unit check on backfillBotGhostErrorFields, updateGateService v2.2 envelope & +1.500 LT ack
  const gateSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'updateGateService.js'), 'utf8');
  for (const key of ['view_title', 'view_description', 'embed_title', 'error_title', 'f1_name', 'f6_value', 'web_log_url']) {
    assert.ok(gateSrc.includes(`${key}:`), `updateGateService.js UPDATE_ACK_REQUIRED payload missing ${key}`);
  }

  __resetUpdateGateTestStore({
    '900000000000000077': { linh_thach: 500, last_seen_update_version: '2.1' },
  });
  try {
    const standaloneGate = await checkUpdateGate('900000000000000077');
    assert.equal(standaloneGate.version, '2.2');
    const ackV22 = await acknowledgeUpdate('900000000000000077');
    assert.equal(ackV22.success, true);
    assert.equal(ackV22.granted_lt, 1500);
    assert.equal(ackV22.acknowledged_version, '2.2');
  } finally {
    __resetUpdateGateTestStore(null);
  }

  const enrichedErr = backfillBotGhostErrorFields({ success: false, error: 'TEST_ERR', message: 'Thử nghiệm lỗi' });
  for (const key of ['title', 'description', 'message', 'view_title', 'view_description', 'embed_title', 'embed', 'f1_name', 'f1_value', 'f6_name', 'f6_value']) {
    assert.ok(enrichedErr[key] !== undefined && String(enrichedErr[key]).length > 0, `backfillBotGhostErrorFields missing ${key}`);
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
  } finally {
    clearUpdateGateCache(uid);
    if (prevApiKey === undefined) delete process.env.BACKEND_API_KEY;
    else process.env.BACKEND_API_KEY = prevApiKey;
    await new Promise((resolve) => server.close(resolve));
  }
});

// ============================================================================
// TEST 8: /updates v2.2 Changelog & BotGhost Wave 5 + Hotfix Offline Graphs
// ============================================================================
test('8. /updates v2.2 Changelog, BotGhost Wave 5 (/tournament, /updates) & Hotfix patchInvAndLuyendanWhoCanPress validation', () => {
  // 8a. Changelog v2.2 integrity
  assert.equal(LATEST_VERSION, '2.2');
  assert.equal(CURRENT_UPDATE_VERSION, '2.2');
  assert.equal(CHANGELOGS[0].version, '2.2');
  assert.equal(V22_CHANGELOG.ack_reward_lt, 1500);

  const page1Payload = getChangelogPayload('2.2', 1);
  const page2Payload = getChangelogPayload('2.2', 2);
  assert.equal(page1Payload.success, true);
  assert.equal(page2Payload.success, true);
  assert.equal(page1Payload.total_pages, 2);
  assert.equal(page1Payload.ack_reward_lt, 1500);
  assert.ok(page1Payload.description.length < 3950, `Page 1 exceeds 3950 chars (${page1Payload.description.length})`);
  assert.ok(page2Payload.description.length < 3950, `Page 2 exceeds 3950 chars (${page2Payload.description.length})`);

  const allV22Text = [
    V22_CHANGELOG.title,
    V22_CHANGELOG.summary || '',
    page1Payload.title,
    page1Payload.description,
    page2Payload.title,
    page2Payload.description,
  ].join('\n');

  assert.equal(UNICODE_EMOJI_RE.test(allV22Text), false, 'v2.2 changelog must contain 0 Unicode pictograph emojis');
  assert.equal(WINRATE_LEAK_RE.test(allV22Text), false, 'v2.2 changelog must NEVER leak 45%/55% minigame rates');
  assert.equal(/\u00A0\u00A0\u00A0\u00A0↳/.test(allV22Text), false, 'v2.2 changelog must use single-level ↳ only');
  assert.match(allV22Text, /70/);
  assert.match(allV22Text, /\/tournament/);
  assert.match(allV22Text, /\/cauca/);
  assert.match(allV22Text, /15\.000 LT/);

  // 8b. /tournament & /updates BotGhost offline graph validation + LZString roundtrip
  const tournSpec = buildTournamentV22Command();
  assert.ok(tournSpec.elements.length < 220, `/tournament must stay < 220 elements, got ${tournSpec.elements.length}`);
  assertStrictBotGhostGraph(tournSpec, 'tournament');

  const tournLz = LZString.compressToBase64(JSON.stringify(tournSpec.elements));
  assert.deepEqual(validateGraph(JSON.parse(LZString.decompressFromBase64(tournLz))), []);

  const deckBtn = tournSpec.elements.find((e) => e.id === 'tn_btn_deck');
  assert.equal(deckBtn?.data?.data?.who_can_press, 'everyone', 'Party members must be allowed to press [Bốc Bộ Thẻ Cơ Duyên Cá Nhân]');
  const deckEph = tournSpec.elements.find((e) => e.id === 'tn_deck_eph_msg');
  assert.equal(deckEph?.data?.data?.ephemeral, true);
  assert.equal(deckEph?.data?.data?.target?.reply, true);
  for (const leaderBtnId of ['tn_btn_start', 'tn_btn_advance', 'tn_btn_cashout']) {
    const btn = tournSpec.elements.find((e) => e.id === leaderBtnId);
    assert.equal(btn?.data?.data?.who_can_press, 'user', `${leaderBtnId} should be locked to command user`);
  }

  const updSpec = buildUpdatesV22Command();
  assertStrictBotGhostGraph(updSpec, 'updates');
  const updLz = LZString.compressToBase64(JSON.stringify(updSpec.elements));
  assert.deepEqual(validateGraph(JSON.parse(LZString.decompressFromBase64(updLz))), []);

  // 8c. Hotfix patchInvAndLuyendanWhoCanPress on live backup /inv & /luyendan trees
  const wtBackup = path.join(ROOT, 'tmp', 'botghost_speed_sweep_pre_backup.json');
  const mainBackup = path.resolve(ROOT, '..', '..', 'tmp', 'botghost_speed_sweep_pre_backup.json');
  const backupPath = fs.existsSync(wtBackup) ? wtBackup : mainBackup;
  if (fs.existsSync(backupPath)) {
    const rawBackup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    const list = Array.isArray(rawBackup) ? rawBackup : Object.values(rawBackup.commands || rawBackup);
    for (const cmdName of ['inv', 'luyendan']) {
      const found = list.find((c) => c?.name === cmdName && c?.compressed_tree);
      assert.ok(found, `Expected ${cmdName} in backup`);
      const beforeEls = JSON.parse(LZString.decompressFromBase64(found.compressed_tree));
      const patchedCompressed = patchInvAndLuyendanWhoCanPress(found.compressed_tree);
      assert.equal(typeof patchedCompressed, 'string');
      const afterEls = JSON.parse(LZString.decompressFromBase64(patchedCompressed));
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
        if (el.type === 'advMessageButton' && String(inner.style || '').toUpperCase() === 'LINK') return false;
        return !inner.who_can_press;
      });
      assert.equal(unlockedRemaining.length, 0, `${cmdName} must have 0 unlocked interactive buttons/menus left`);
    }
  }
});

// ============================================================================
// TEST 9: Wiki Sync (70 Commands, #tournament, Read-Only /me & VM Rendering)
// ============================================================================
test('9. Wiki Sync: 70 commands, #tournament guide, wikiService, 100% read-only wikiMeService & /me/ VM rendering', async () => {
  // 9a. Built sumi-wiki JSONs, R2 manifest parity, 0 Unicode emojis & 0 secret leaks
  const commandsJson = JSON.parse(fs.readFileSync(path.join(WIKI_DATA_DIR, 'commands.json'), 'utf8'));
  const cmds = Array.isArray(commandsJson) ? commandsJson : commandsJson.commands;
  assert.equal(cmds.length, 70, `Expected 70 commands in sumi-wiki/data/commands.json, got ${cmds.length}`);
  const tournCmd = cmds.find((c) => (c.name || c.command) === '/tournament');
  assert.ok(tournCmd, 'Missing /tournament in commands.json');
  const updatesCmd = cmds.find((c) => (c.name || c.command) === '/updates');
  assert.match(JSON.stringify(updatesCmd), /v2\.2/);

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
  assert.equal(isBotGhostRouterApiPath('/api/auth/discord/login'), false);
  assert.equal(isBotGhostRouterApiPath('/api/admin/invalidate-cache'), false);

  const safePayload = buildBotGhostSafeRouterErrorPayload({ error: 'UPSTREAM_TIMEOUT_NO_RETRY', mode: 'TUF', node: 'tuf' });
  assert.equal(safePayload.ok, false);
  assert.equal(safePayload.success, false);
  assert.ok(safePayload.title && safePayload.description && safePayload.message && safePayload.view_description);
  assert.equal(safePayload.f1_name, '\u200b');
  assert.equal(safePayload.f6_value, '\u200b');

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
  assert.equal(postAttempts, 1, 'Timed-out non-idempotent POST must NEVER retry on secondary node');
  assert.ok(recordedTimeouts.includes(18000), `Expected 18000ms POST hop timeout, saw ${JSON.stringify(recordedTimeouts)}`);
  const postTimeoutJson = await postTimeoutRes.json();
  assert.equal(postTimeoutJson.error, 'UPSTREAM_TIMEOUT_NO_RETRY');
  assert.ok(postTimeoutJson.description && postTimeoutJson.view_description && postTimeoutJson.f1_name);

  // Light GET (/api/daily/123) -> 10,000ms on first hop, fails over to 2nd/last hop (14,000ms), converts upstream HTML 502 to BotGhost JSON!
  recordedTimeouts.length = 0;
  __resetRoutingModeCacheForTest();
  globalThis.fetch = async () => new Response('<html>502 Bad Gateway</html>', {
    status: 502,
    headers: { 'Content-Type': 'text/html' },
  });
  const getHtml502Res = await handleRouterRequest(
    new Request('https://api.thodong.com/api/daily/123456789012345678', { method: 'GET' }),
    { DEFAULT_MODE: 'LEGACY' }, // chain: ['legacy', 'render'] -> hop 0 = 10000ms, hop 1 (last) = 14000ms
  );
  assert.equal(getHtml502Res.status, 502);
  assert.ok(recordedTimeouts.includes(10000), 'Primary non-heavy GET hop must use 10,000ms timeout');
  assert.ok(recordedTimeouts.includes(14000), 'Final/heavy GET hop must use 14,000ms timeout');
  const get502Json = await getHtml502Res.json();
  assert.equal(get502Json.error, 'BAD_GATEWAY');
  assert.ok(get502Json.title && get502Json.description && get502Json.f1_name);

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

  const invAdj = await adjustInventoryQtyAtomic('910000000000000001', 'enchant_stone', 'consumable', 3, 999, { client: pgrstDb });
  assert.equal(invAdj.ok, true);
  assert.equal(invAdj.newQty, 8);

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
      chargeSurcharge: async () => ({ ok: true, newBalance: 49_000 }),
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
        users: [{ user_id: uid, username: 'LoadoutBatcher', level: 80, exp: 0, linh_thach: 5000, active_loadout_slot: 1, last_seen_update_version: '2.2' }],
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
      process.env.SUPABASE_URL = 'http://127.0.0.1:' + srv.address().port;
      process.env.SUPABASE_KEY = 'test_service_role_key';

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

  // 10e. postgrest_proxy.mjs: keepAlive:false & 1x socket-reset retry before headers sent
  assert.equal(UPSTREAM_AGENT_OPTIONS.keepAlive, false);
  assert.equal(isRetryableUpstreamSocketError({ code: 'ECONNRESET', message: 'read ECONNRESET' }), true);
  assert.equal(isRetryableUpstreamSocketError({ code: '', message: 'socket hang up' }), true);
  assert.equal(isRetryableUpstreamSocketError({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' }), false);

  let upstreamConns = 0;
  const tcpServer = net.createServer((socket) => {
    upstreamConns += 1;
    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const str = buf.toString('utf8');
      if (!str.includes('\r\n\r\n')) return;
      if (upstreamConns === 1) {
        // Simulate stale PostgREST socket reset BEFORE any response bytes!
        socket.destroy();
        return;
      }
      const bodyStr = str.split('\r\n\r\n')[1] || '';
      const respJson = JSON.stringify({ ok: true, echoed: bodyStr });
      socket.write(
        `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(respJson)}\r\nConnection: close\r\n\r\n${respJson}`,
      );
      socket.end();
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
        headers: { 'content-type': 'application/json' },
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
    const retryRes = await fetch(`http://127.0.0.1:${proxyPort}/users?user_id=eq.123`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hello: 'sumi_hotfix' }),
    });
    assert.equal(retryRes.status, 200);
    const retryJson = await retryRes.json();
    assert.equal(retryJson.ok, true);
    assert.match(retryJson.echoed, /sumi_hotfix/);
    assert.equal(upstreamConns, 2, 'Proxy must retry exactly once on upstream socket reset before headers sent');
  } finally {
    await new Promise((resolve) => proxyTestServer.close(resolve));
    await new Promise((resolve) => tcpServer.close(resolve));
  }
});
