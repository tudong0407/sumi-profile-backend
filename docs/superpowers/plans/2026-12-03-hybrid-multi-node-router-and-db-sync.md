# Hybrid 3-Node Backend & DB Failover Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a dual 3-button live control & failover system in `FuyumiAdmin.exe` (**Backend:** `TUF - LEGACY - RENDER`; **Database:** `LEGACY - TUF - SUPA`) backed by Cloudflare SQLite Durable Object coordination, PostgREST write fencing, full local PostgreSQL 16 + PostgREST on TUF, and trigger-based Instant-Mirror + 30s delta replication with safe startup reconciliation back to Legacy.

**Architecture:** `cloudflare/sumi-api-router` (`SumiControlDO`) holds strongly consistent active mode, writer epoch, and `syncLock`, while actual DB reads/writes stay on direct LAN paths (`1–15ms`) via dynamic URL resolution in `src/config/supabase.js` and `fuyumi-admin/src/index.cjs`. Both `Legacy` and `TUF` run PostgreSQL 16.6 + PostgREST v16.6 behind `scripts/postgrest_proxy.mjs` (write-fenced by `activeWriter`), capturing all 59-table mutations into `sumi_sync_log` triggers that mirror immediately (debounced async) and sweep every 30s via topological RPC `rpc_sumi_sync_apply`, with reverse catch-up before Legacy reopens port `5435`.

**Tech Stack:** Cloudflare Workers + SQLite Durable Objects (`wrangler`), Node.js >=22 ES Modules & CommonJS (`node --test`), PostgreSQL 16.6 (`pg`, PL/pgSQL triggers & RPCs), PostgREST v16.6, Express 4 + `pkg` (`dist/FuyumiAdmin.exe`), PowerShell Windows Service / Task Scheduler.

**Spec:** [`docs/superpowers/specs/2026-12-03-hybrid-multi-node-router-and-db-sync-design.md`](../specs/2026-12-03-hybrid-multi-node-router-and-db-sync-design.md)

## Global Constraints
- Preserve `INCREMENT BY 1` across all 16 `BIGSERIAL` sequences (Hướng A: failover writer authoritative over un-synced Legacy crash tail).
- All writes hit the active DB at LAN/local speed without waiting synchronously for `SUPA Cloud` (Cách A: instant non-blocking mirror + 30s sweep + manual `Sync Ngay`).
- Never expose `SUPABASE_KEY` or `ROUTER_ADMIN_SECRET` to browser/UI responses or `/health`.
- Maintain strict UTF-8 without BOM for all `.conf`, `.ps1`, and `.env` files on Windows PowerShell 5.1.
- Enforce zero Unicode emoji (`\p{Extended_Pictographic}|[\u23FB\u23F3\u2600-\u27BF\u2B1C]`) across `fuyumi-admin/public/**` and `fuyumi-admin/src/index.cjs` (`scripts/verify_zero_unicode.mjs`); preserve all existing `security.js` IDs tested by `tests/task11RenderStudioAndSecurity.test.cjs`.
- New Backend modes `TUF` (`['tuf','legacy','render']`), `LEGACY` (`['legacy','render']`), `RENDER` (`['render']`) route ALL requests (heavy and light) through that chain in Vietnam; preserve `HYBRID`, `AUTO`, `GAMING_MODE`, `LEGACY_ONLY`, `RENDER_ONLY` for backward compatibility.
- Mandatory regression gate before final push: `node --test tests/tier1-features/hax-full-integrity.test.js` (`0` failures).

## Review Focus
1. **Abrupt Legacy crash pre-sync tail collision (`BIGSERIAL` + `UNIQUE` slots):** If Legacy dies un-synced during the `<0.3s` instant-mirror gap and `TUF`/`SUPA` allocates overlapping `pet_id`s or modifies a player's `user_inventory(user_id, item_id)` slot, catch-up MUST discard/revert Legacy's un-synced conflicting local rows (`seq > lastCleanSyncedSeq`) before replaying remote deltas — pinned in **Task 3**.
2. **Composite Primary Keys & Multi-Table Foreign Key Deletes:** 10 of 59 tables have composite PKs and 31 FKs link child rows (`user_shop_staff` -> `user_pets` & `user_shops`, `users` -> `clans`); `rpc_sumi_sync_apply` MUST match full composite PKs and execute `UPSERT` parent-first and `DELETE` child-first — pinned in **Task 2**.
3. **Asymmetric Render-US Tunnel Hiccup Demoting Healthy LAN Legacy:** A single timeout from `Render` (US) to `supa.thodong.com` MUST NOT trigger global `activeWriter` demotion in `SumiControlDO` while `TUF`/Router probe confirms `LEGACY` is healthy — pinned in **Task 1**.
4. **Non-Active Node Receiving Stale Write (`Split-Brain`) or Booting Un-Synced Legacy Receiving Direct Traffic:** `postgrest_proxy.mjs` MUST reject writes with `HTTP 503` whenever `MAINTENANCE_SYNCING` is active or `nodeRole !== activeWriter` (unless `x-sumi-sync-internal` + valid `SUPABASE_KEY` is presented) — pinned in **Task 3**.
5. **`FuyumiAdmin` LAN `http://192.168.*` Save Validation vs Existing Security Route Regression:** UI & backend must accept LAN `http://192.168.*:5435` Supabase URLs for DB mode/config without breaking `INVALID_BACKEND_URL` tests in `task11RenderStudioAndSecurity.test.cjs` — pinned in **Task 5**.

---

### Task 1: Cloudflare Control Plane (`SumiControlDO` + `sumi-api-router`)

**Files:**
- Modify: `cloudflare/sumi-api-router/wrangler.toml:1-10`
- Modify: `cloudflare/sumi-api-router/worker.js:1-157`
- Test: `tests/tier1-features/router-control-plane.test.js`

**Interfaces:**
- Produces HTTP API on `https://api.thodong.com`:
  - `GET /_router/health` -> `{ ok, mode, activeNodeResolved, chain, nodes: { tuf, legacy, render } }`
  - `POST /_router/mode` (Bearer `ROUTER_ADMIN_SECRET`, `{ mode }`) -> accepts `'TUF' | 'LEGACY' | 'RENDER' | 'HYBRID' | 'AUTO' | 'GAMING_MODE' | 'LEGACY_ONLY' | 'RENDER_ONLY'`
  - `GET /_router/db-state` -> `{ selectedMode, effectiveSource, activeWriter, writerEpoch, syncLock, syncWatermarks, updatedAt }`
  - `GET /_router/db-health` -> `{ ok, state, sources: { legacy, tuf, supa } }` (`{ ok, status, ms, warnReason }`)
  - `POST /_router/db-mode` (Bearer `ROUTER_ADMIN_SECRET`, actions: `'setMode' | 'reportFailover' | 'acquireLock' | 'releaseLock' | 'updateWatermarks'`) -> `{ ok, state }`

- [ ] **Step 1: Write the failing test in `tests/tier1-features/router-control-plane.test.js`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRouteChain, handleRouterRequest, createInMemoryControlState } from '../../cloudflare/sumi-api-router/worker.js';

test('resolveRouteChain routes both heavy & light traffic locally for TUF/LEGACY/RENDER modes', () => {
  assert.deepEqual(resolveRouteChain('TUF', '/api/profile/1'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('TUF', '/api/daily'), ['tuf', 'legacy', 'render']);
  assert.deepEqual(resolveRouteChain('LEGACY', '/api/daily'), ['legacy', 'render']);
  assert.deepEqual(resolveRouteChain('RENDER', '/api/profile/1'), ['render']);
  assert.deepEqual(resolveRouteChain('HYBRID', '/api/daily'), ['render', 'tuf', 'legacy']);
});

test('Control state rejects lone Render failover report when primary probe succeeds (Review Focus #3)', async () => {
  const store = createInMemoryControlState();
  const state1 = await store.reportFailover({ reporter: 'render', failedSource: 'legacy', probeOk: true });
  assert.equal(state1.activeWriter, 'legacy');
  const state2 = await store.reportFailover({ reporter: 'tuf', failedSource: 'legacy', probeOk: false });
  assert.equal(state2.activeWriter, 'tuf');
  assert.equal(state2.writerEpoch, 2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/tier1-features/router-control-plane.test.js`  
Expected: FAIL (`createInMemoryControlState` not exported / `resolveRouteChain('TUF', '/api/daily')` falls back to `HYBRID`).

- [ ] **Step 3: Implement `SumiControlDO`, `createInMemoryControlState`, and new routes in `cloudflare/sumi-api-router/worker.js` + configure `wrangler.toml`**

1. In `wrangler.toml`, add SQLite Durable Object binding & migration:
   - `[[durable_objects.bindings]]` -> `name = "SUMI_CONTROL_DO"`, `class_name = "SumiControlDO"`
   - `[[migrations]]` -> `tag = "v1"`, `new_sqlite_classes = ["SumiControlDO"]`
2. In `worker.js`:
   - Export `SumiControlDO` (`extends DurableObject`) backed by `ctx.storage.sql` table `control_state (id TEXT PRIMARY KEY, json_val TEXT NOT NULL)` + extract shared pure state-transition logic into `createControlStateEngine(storageAdapter)` so both `SumiControlDO` and unit tests (`createInMemoryControlState()`) run the exact same state machine.
   - Guard DO availability cleanly: if `env.SUMI_CONTROL_DO` is bound, use `env.SUMI_CONTROL_DO.get(env.SUMI_CONTROL_DO.idFromName('global'))`; fallback to KV/memory only if unbound in legacy tests.
   - Update `MODE_CHAINS` to include `TUF: ['tuf', 'legacy', 'render']`, `LEGACY: ['legacy', 'render']`, `RENDER: ['render']`; update `resolveRouteChain` so `TUF`, `LEGACY`, `RENDER` return all-route chains without `isHeavyHomeRoute` diversion to `render`.
   - Implement `GET /_router/db-state`, `GET /_router/db-health` (parallel `1800ms` probes to `https://supa.thodong.com/health` + REST using `env.SUPABASE_HEALTH_APIKEY`, `https://tuf-supa.thodong.com/health` + REST, and `https://lfvtysacdoadtvskqgkt.supabase.co/rest/v1/users?select=user_id&limit=1`, setting `warnReason: 'MAY_TAT_KHONG_PHAN_HOI'` on timeout/530/502 or `'POSTGRES_OFF'` on 503), and `POST /_router/db-mode` (Bearer `ROUTER_ADMIN_SECRET`, handling `setMode`, `reportFailover`, `acquireLock` with 45s TTL, `releaseLock`, `updateWatermarks`, plus non-blocking fan-out POST to `/api/admin/db-state-refresh` across `NODES`).
   - Protect `POST /_router/db-failover` with Bearer `ROUTER_ADMIN_SECRET`; before switching `activeWriter` away from `legacy` when `reporter === 'render'`, verify `legacy` health probe fails from Cloudflare edge first (`!legacyProbe.ok`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/tier1-features/router-control-plane.test.js`  
Expected: PASS (`0` failures).

- [ ] **Step 5: Commit**

```bash
git add cloudflare/sumi-api-router/wrangler.toml cloudflare/sumi-api-router/worker.js tests/tier1-features/router-control-plane.test.js
git commit -m "feat(router): add SumiControlDO, TUF/LEGACY/RENDER modes, and /_router/db-* control plane"
```

---

### Task 2: 59-Table Trigger Delta Sync Schema & Topological RPCs

**Files:**
- Create: `scripts/migrate_v2_2_sync_triggers.mjs`
- Test: `tests/tier1-features/sync-sql-schema.test.js`

**Interfaces:**
- Produces SQL generator helpers exported from `scripts/migrate_v2_2_sync_triggers.mjs`:
  - `buildSyncSchemaSql({ nodeName, tableMetaList })` -> `{ ddlSql, functionsSql, triggersSql }`
  - `computeTopologicalTableOrder(tableNames, fkEdges)` -> `{ upsertOrder: string[], deleteOrder: string[] }`
- Produces DB objects on `LEGACY`, `TUF`, and `SUPA Cloud`:
  - Tables: `public.sumi_sync_state`, `public.sumi_sync_log`
  - Trigger fn: `public.fn_sumi_capture_sync_change()` attached to all 59 gameplay tables
  - RPCs: `public.rpc_sumi_sync_apply(p_changes jsonb, p_sequences jsonb)` & `public.rpc_sumi_sync_pull(p_after_seq bigint, p_limit integer)`

- [ ] **Step 1: Write the failing test in `tests/tier1-features/sync-sql-schema.test.js`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeTopologicalTableOrder, parseSchemaMetaFromSql, buildSyncSchemaSql } from '../../scripts/migrate_v2_2_sync_triggers.mjs';

test('computeTopologicalTableOrder places parents before children for UPSERT & reverse for DELETE (Review Focus #2)', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  assert.equal(meta.tables.length, 59);
  const { upsertOrder, deleteOrder } = computeTopologicalTableOrder(meta.tables, meta.fks);
  assert.ok(upsertOrder.indexOf('clans') < upsertOrder.indexOf('users'));
  assert.ok(upsertOrder.indexOf('users') < upsertOrder.indexOf('user_pets'));
  assert.ok(upsertOrder.indexOf('user_shops') < upsertOrder.indexOf('user_shop_staff'));
  assert.deepEqual(deleteOrder, [...upsertOrder].reverse());
});

test('buildSyncSchemaSql handles composite PKs, sumi.sync_applying guard, and GREATEST sequence bump', () => {
  const sql = fs.readFileSync('output/supabase_full_backup.sql', 'utf8');
  const meta = parseSchemaMetaFromSql(sql);
  const built = buildSyncSchemaSql({ nodeName: 'legacy', tableMetaList: meta.tableDetails, sequences: meta.sequences });
  assert.match(built.functionsSql, /current_setting\('sumi\.sync_applying', true\) = '1'/);
  assert.match(built.functionsSql, /ON CONFLICT \("shop_id", "slot_pos"\)/);
  assert.match(built.functionsSql, /setval\(/);
  assert.equal(built.triggers.length, 59);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/tier1-features/sync-sql-schema.test.js`  
Expected: FAIL (`Cannot find module '.../migrate_v2_2_sync_triggers.mjs'`).

- [ ] **Step 3: Implement `scripts/migrate_v2_2_sync_triggers.mjs`**

1. Export `parseSchemaMetaFromSql(sql)` / live catalog introspector (`pg_constraint`, `pg_attribute`, `pg_class` sequences) extracting exact column names, types (`jsonb`, arrays, `timestamptz`), composite PK column arrays, and FK edges across all 59 tables (`'sumi_sync_log'` & `'sumi_sync_state'` excluded from triggers).
2. Implement Kahn's topological sort in `computeTopologicalTableOrder(tableNames, fkEdges)` (`upsertOrder` parents-first, `deleteOrder` reversed).
3. Implement `buildSyncSchemaSql`:
   - `sumi_sync_state (id TEXT PRIMARY KEY, node_name TEXT, writer_epoch BIGINT, last_push_seq JSONB, last_synced_at TIMESTAMPTZ, meta JSONB)`
   - `sumi_sync_log (seq BIGSERIAL PRIMARY KEY, table_name TEXT NOT NULL, op CHAR(1) NOT NULL, pk_json JSONB NOT NULL, row_json JSONB, origin_node TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())` + index on `(created_at)`.
   - Trigger `fn_sumi_capture_sync_change()` reading `TG_ARGV[0]` (PK JSON keys or comma-separated PK cols) & `TG_ARGV[1]` (default `origin_node`), guarding with `current_setting('sumi.sync_applying', true) = '1'`.
   - `rpc_sumi_sync_apply(p_changes jsonb, p_sequences jsonb)`: sets `set_config('sumi.sync_applying', '1', true)`, iterates `upsertOrder` (`INSERT INTO public."..." SELECT ... FROM jsonb_populate_record(NULL::public."...", v_row) ON CONFLICT (...) DO UPDATE SET ...`), iterates `deleteOrder` (`DELETE FROM public."..." WHERE ...` matching every composite PK column), bumps each sequence in `p_sequences` with `GREATEST(curr, remoteVal)`, then `GRANT EXECUTE TO postgres, service_role`.
   - `rpc_sumi_sync_pull(p_after_seq bigint DEFAULT 0, p_limit integer DEFAULT 500)`: returns `{ rows, maxSeq, sequences, state }` as JSONB.
4. CLI runner supports `--target legacy|tuf|supa --apply` (or `--dry-run`) using `pg` against local Postgres or `supabase_credentials.json`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/tier1-features/sync-sql-schema.test.js`  
Expected: PASS (`0` failures).

- [ ] **Step 5: Commit**

```bash
git add scripts/migrate_v2_2_sync_triggers.mjs tests/tier1-features/sync-sql-schema.test.js
git commit -m "feat(db): add 59-table trigger changelog and topological sync RPC migration"
```

---

### Task 3: Fast Dynamic Failover, Write-Fencing Proxy & Instant-Mirror + Startup Sync Engine

**Files:**
- Modify: `src/config/supabase.js:1-130`
- Modify: `scripts/postgrest_proxy.mjs:1-113`
- Create: `src/services/dbSyncService.js`
- Modify: `src/server.js:308-320,705-720,4200-4295`
- Modify: `tests/tier1-features/local-supa-migration.test.js`
- Create: `tests/tier1-features/db-sync-engine.test.js`

**Interfaces:**
- Consumes: Task 1 `/_router/db-state`, `/_router/db-mode`; Task 2 `sumi_sync_log`, `rpc_sumi_sync_apply`, `rpc_sumi_sync_pull`.
- Produces:
  - `src/config/supabase.js`: `refreshDbControlState(force?: boolean)`, `getDbEndpointChain(state, nodeUrlMap)`
  - `scripts/postgrest_proxy.mjs`: write-fencing (`setMaintenanceMode(bool)`, `shouldAllowWriteRequest(method, headers, runtimeState, nodeRole)`) + `onWriteCommitted` callback triggering `scheduleImmediateMirror()`
  - `src/services/dbSyncService.js`: `deduplicateSyncChanges(changes)`, `runInstantOrPeriodicSync()`, `runLegacyStartupCatchup({ localPgUrl, targets })`, `pruneOldSyncLogs()`
  - `src/server.js`: `POST /api/admin/db-state-refresh`, `POST /api/admin/db-sync-now`, `POST /api/admin/db-catchup` (auth: `x-sync-key` / `BACKEND_API_KEY` or `ROUTER_ADMIN_SECRET`)

- [ ] **Step 1: Write the failing tests in `tests/tier1-features/db-sync-engine.test.js`**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldAllowWriteRequest } from '../../scripts/postgrest_proxy.mjs';
import { deduplicateSyncChanges, planCrashTailRevertAndReplay } from '../../src/services/dbSyncService.js';

test('postgrest_proxy write-fencing blocks non-internal writes during syncLock or wrong activeWriter (Review Focus #4)', () => {
  assert.equal(shouldAllowWriteRequest('GET', {}, { activeWriter: 'tuf', maintenanceSyncing: false }, 'legacy'), true);
  assert.equal(shouldAllowWriteRequest('POST', {}, { activeWriter: 'tuf', maintenanceSyncing: false }, 'legacy'), false);
  assert.equal(shouldAllowWriteRequest('PATCH', {}, { activeWriter: 'legacy', maintenanceSyncing: true }, 'legacy'), false);
  assert.equal(shouldAllowWriteRequest('POST', { 'x-sumi-sync-internal': '1' }, { activeWriter: 'tuf', maintenanceSyncing: true }, 'legacy'), true);
});

test('deduplicateSyncChanges compacts repeated updates on same PK and preserves later DELETE', () => {
  const out = deduplicateSyncChanges([
    { seq: 1, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 10 } },
    { seq: 2, table_name: 'users', op: 'U', pk_json: { user_id: '1' }, row_json: { exp: 20 } },
    { seq: 3, table_name: 'user_inventory', op: 'I', pk_json: { user_id: '1', item_id: 'a' }, row_json: { qty: 1 } },
    { seq: 4, table_name: 'user_inventory', op: 'D', pk_json: { user_id: '1', item_id: 'a' }, row_json: null },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].row_json.exp, 20);
  assert.equal(out[1].op, 'D');
});

test('planCrashTailRevertAndReplay identifies un-synced Legacy crash tail rows to revert before replay (Review Focus #1)', () => {
  const plan = planCrashTailRevertAndReplay({
    legacyTailChanges: [{ seq: 105, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 } }],
    remoteChanges: [{ seq: 88, table_name: 'user_pets', op: 'I', pk_json: { pet_id: 1900 }, row_json: { user_id: '2', pet_id: 1900 } }],
  });
  assert.deepEqual(plan.revertLocalTailPks, [{ table_name: 'user_pets', pk_json: { pet_id: 1900 }, op: 'I' }]);
  assert.equal(plan.applyRemoteChanges.length, 1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/tier1-features/db-sync-engine.test.js`  
Expected: FAIL (`shouldAllowWriteRequest` & `dbSyncService.js` not implemented).

- [ ] **Step 3: Implement `supabase.js`, `postgrest_proxy.mjs`, `dbSyncService.js`, and wire endpoints in `src/server.js`**

1. **`src/config/supabase.js`:** Add `getDbEndpointChain(state, nodeMap)` mapping `selectedMode` (`LEGACY -> ['legacy','tuf','supa']`, `TUF -> ['tuf','supa']`, `SUPA -> ['supa']`), filtering out `'legacy'` when `state.syncLock?.owner === 'legacy'`, and routing via per-node env map (`DB_URL_LEGACY`, `DB_URL_LEGACY_FALLBACK`, `DB_URL_TUF`, `DB_URL_TUF_FALLBACK`, `DB_URL_SUPA`). Poll `/_router/db-state` every `10_000ms` (with `refreshDbControlState(true)` exported for `/api/admin/db-state-refresh` & `/api/admin/invalidate-cache`), report local failover only via `POST /_router/db-mode` (`reportFailover`, debounced 3s, only if `NODE_ROLE !== 'render'`).
2. **`scripts/postgrest_proxy.mjs`:** Export `shouldAllowWriteRequest(method, headers, runtimeState, nodeRole)` and enforce write fencing (`503 NOT_ACTIVE_WRITER` / `503 LEGACY_SYNC_IN_PROGRESS`); accept optional `POST /_sync/control` (authenticated via `SUPABASE_KEY`) to flip `maintenanceSyncing` & force reload `db-state`; on successful local write (`POST/PATCH/PUT/DELETE` `2xx`), invoke `dbSyncService.scheduleImmediateMirror()` (`50ms` debounce). On Legacy startup, boot with `maintenanceSyncing: true` -> run `runLegacyStartupCatchup()` -> set `maintenanceSyncing: false`.
3. **`src/services/dbSyncService.js`:** Implement `deduplicateSyncChanges`, `planCrashTailRevertAndReplay` (discarding local tail `seq > lastCleanSyncedSeq` whose `op='I'` or conflicting PK before applying remote delta in 1 transaction with `set_config('sumi.sync_applying','1',true)`), 30s sweep timer (`activeWriter === localNodeRole`), `runImmediateMirror` (`LEGACY -> TUF` LAN + `SUPA` Cloud; `TUF -> SUPA` Cloud when `activeWriter === 'tuf'`), `runLegacyStartupCatchup` (merges changes from both `TUF` and `SUPA` chronologically since Legacy went offline), and 7-day/`50_000`-row log pruning.
4. **`src/server.js`:** Mount `POST /api/admin/db-state-refresh`, `POST /api/admin/db-sync-now`, `POST /api/admin/db-catchup` (verified by `verifySyncToken` / `requireBackendApiKey`), start background 30s sync loop cleanly when `!process.env.VERCEL && !process.env.DISABLE_BG_SYNC`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/tier1-features/db-sync-engine.test.js tests/tier1-features/local-supa-migration.test.js tests/tier1-features/hax-full-integrity.test.js`  
Expected: PASS (`0` failures across all tests).

- [ ] **Step 5: Commit**

```bash
git add src/config/supabase.js scripts/postgrest_proxy.mjs src/services/dbSyncService.js src/server.js tests/tier1-features/local-supa-migration.test.js tests/tier1-features/db-sync-engine.test.js
git commit -m "feat(db): add dynamic control-plane failover, write fencing & instant+30s delta sync engine"
```

---

### Task 4: TUF Local PostgreSQL 16 + PostgREST v16.6 + Watchdog Installer

**Files:**
- Modify: `scripts/setup_legacy_local_supa.ps1:1-263`
- Create: `scripts/setup_tuf_local_supa.ps1`

**Interfaces:**
- Produces parameterized PowerShell setup (`-NodeRole Legacy|TUF`, `-RepairServicesOnly`) preserving UTF-8 no-BOM across `.conf`/`.ps1`/`.env` and installing `SuMi-PostgreSQL` Windows Service + `SuMi-LocalSupa` Session-0 Task (`1m` watchdog).

- [ ] **Step 1: Inspect & parameterize `scripts/setup_legacy_local_supa.ps1` with `[ValidateSet('Legacy','TUF')][string]$NodeRole = 'Legacy'` and `$BaseDir` (`D:\sumi-server` on Legacy; `$env:SUMI_DB_DIR` or `C:\sumi-local-supa` on TUF)**

Ensure Steps `[3-4/7]` seed TUF from active Legacy LAN (`http://192.168.1.91:5435`) or Cloud + run `node scripts\migrate_v2_2_sync_triggers.mjs --target ($NodeRole.ToLower()) --apply`, configure `NODE_ROLE` & `DB_URL_*` vars in `.env` (preserving `SUPABASE_KEY` & `ROUTER_ADMIN_SECRET`), register `SuMi-PostgreSQL` + `SuMi-LocalSupa`, and configure TUF `.env` (`DB_URL_LEGACY=http://192.168.1.91:5435`, `DB_URL_LEGACY_FALLBACK=https://supa.thodong.com`, `DB_URL_TUF=http://127.0.0.1:5435`, `DB_URL_SUPA=https://lfvtysacdoadtvskqgkt.supabase.co`, `NODE_ROLE=tuf`). Create thin wrapper `scripts/setup_tuf_local_supa.ps1` forwarding `-NodeRole TUF` cleanly.

- [ ] **Step 2: Validate PowerShell AST syntax for both `.ps1` scripts**

Run: `[System.Management.Automation.Language.Parser]::ParseFile(...)` on `setup_legacy_local_supa.ps1` and `setup_tuf_local_supa.ps1`  
Expected: `0` parse errors on both files.

- [ ] **Step 3: Commit**

```bash
git add scripts/setup_legacy_local_supa.ps1 scripts/setup_tuf_local_supa.ps1
git commit -m "feat(db): support TUF PostgreSQL 16 + PostgREST Windows Service setup"
```

---

### Task 5: `FuyumiAdmin.exe` Dual-3-Button Control UI & Dynamic Failover + Build

**Files:**
- Modify: `fuyumi-admin/src/index.cjs:185-200,665-705,830-905`
- Modify: `fuyumi-admin/public/js/tabs/security.js:1-165,305-425`
- Modify: `fuyumi-admin/tests/task11RenderStudioAndSecurity.test.cjs`
- Build output: `fuyumi-admin/dist/FuyumiAdmin.exe`

**Interfaces:**
- Consumes: Task 1 `/_router/health`, `/_router/mode`, `/_router/db-health`, `/_router/db-state`, `/_router/db-mode`; Task 3 `NODE/api/admin/db-sync-now` & `db-catchup`.
- Produces in `fuyumi-admin`:
  - `GET /api/admin/db-health` (proxied `/_router/db-health` + local TUF/LAN check latency)
  - `POST /api/admin/db-mode` (CSRF-checked, calls `/_router/db-mode` `setMode`, clears cached `supabaseClient`)
  - `POST /api/admin/db-sync-now` (CSRF-checked, calls active node `/api/admin/db-sync-now`)
  - Dynamic `getSupabase()` obeying `DB_CONTROL_STATE` with LAN-first failover (`tuf` `127.0.0.1:5435`, `legacy` `192.168.1.91:5435` -> `supa.thodong.com`, `supa`)

- [ ] **Step 1: Write failing tests in `fuyumi-admin/tests/task11RenderStudioAndSecurity.test.cjs`**

Add assertions testing:
1. Both control cards render inside `#sec_router_card` and `#sec_db_router_card`:
   - Card 1 buttons: `[data-tuf-router-mode="TUF"]`, `[data-tuf-router-mode="LEGACY"]`, `[data-tuf-router-mode="RENDER"]` (`active` green class `.btn-emerald` or `.ready` on selected mode + offline warning badge `MÁY TẮT / KHÔNG PHẢN HỒI` when `legacy.ok === false`).
   - Card 2 buttons: `[data-db-mode="LEGACY"]`, `[data-db-mode="TUF"]`, `[data-db-mode="SUPA"]` + `#sec_db_sync_now_btn` + warning banner when Legacy DB `ok === false` showing active fallback target (`Đang tự chuyển sang TUF`).
2. `POST /api/admin/settings/security` still returns `400 INVALID_BACKEND_URL` for `http://example.com` (Review Focus #5), while accepting LAN `http://192.168.1.91:5435` for `supabaseUrl`.
3. `verify_zero_unicode.mjs` returns `0` violations.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd ../fuyumi-admin; node --test tests/task11RenderStudioAndSecurity.test.cjs`  
Expected: FAIL (`[data-db-mode="LEGACY"]` not found).

- [ ] **Step 3: Implement backend routes + dynamic Supabase client in `fuyumi-admin/src/index.cjs` and Dual-3-Button UI in `fuyumi-admin/public/js/tabs/security.js`**

1. In `fuyumi-admin/src/index.cjs`: add `getDynamicDbFetch()` polling `https://api.thodong.com/_router/db-state` (`10s` TTL, instant refresh on `/api/admin/db-mode`), attach to `getSupabase()`, expose `/api/admin/db-health`, `/api/admin/db-mode`, `/api/admin/db-sync-now`, and relax `supabaseUrl` LAN check cleanly while keeping `backendUrl` HTTPS check intact.
2. In `fuyumi-admin/public/js/tabs/security.js`: keep ALL existing IDs (`#sec_pin`, `#sec_burl`, `#sec_sb_url`, `#sec_shutdown_btn`, TUF sliders) intact; replace legacy 5-button clutter in `renderRouterControlCardHtml` with Card 1 (`Backend: TUF / LEGACY / RENDER`) and add Card 2 (`Database: LEGACY / TUF / SUPA` + `Sync Ngay`), green highlight on active selection, per-node ping + explicit offline alert banner (`uiIcon('alert-triangle', ...)` — zero Unicode emojis!), and clean `5s` visible-tab auto-poll interval cleared on tab switch.

- [ ] **Step 4: Run tests, verify zero unicode, and rebuild `dist/FuyumiAdmin.exe`**

Run:
1. `cd fuyumi-admin; node --test tests/adminOps.test.cjs tests/task11RenderStudioAndSecurity.test.cjs`
2. `node scripts/verify_zero_unicode.mjs --strict`
3. `npm run build` (`dist/FuyumiAdmin.exe` generated cleanly)
Expected: PASS (`0` failures, `0` Unicode violations, `dist/FuyumiAdmin.exe` built).

- [ ] **Step 5: Final cross-repo verification & commit**

```bash
cd ../sumi-profile-backend && node --test tests/tier1-features/*.test.js
cd ../fuyumi-admin && git add src/index.cjs public/js/tabs/security.js tests/task11RenderStudioAndSecurity.test.cjs dist/FuyumiAdmin.exe && git commit -m "feat(admin): add Dual 3-button Backend & Supa failover controls + Sync Ngay"
```

---

## Self-Review Results
- **Spec coverage:** Every section in `2026-12-03-hybrid-multi-node-router-and-db-sync-design.md` maps directly to Tasks 1–5 (`SumiControlDO` & all-route chains → Task 1; 59-table triggers & topological RPC → Task 2; dynamic `supabase.js`, write fencing, instant-mirror + 30s sweep & startup gate → Task 3; TUF PostgreSQL + Tunnel setup → Task 4; `FuyumiAdmin.exe` Dual 3-button UI + build → Task 5).
- **Type consistency:** Function names (`resolveRouteChain`, `shouldAllowWriteRequest`, `deduplicateSyncChanges`, `planCrashTailRevertAndReplay`, `refreshDbControlState`, `parseSchemaMetaFromSql`) and endpoints (`/_router/db-state`, `/_router/db-health`, `/_router/db-mode`, `/api/admin/db-sync-now`) match identically across tasks.
- **Review Focus coverage:** All 5 failure modes have explicit assertions pinned in Tasks 1, 2, 3, and 5.
