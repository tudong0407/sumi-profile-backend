# SuMi Ver 2.2 — Wave 1 Implementation Plan (`feat/v2-2-wave1`)

> **Scope:** Execute **Wave 1 ONLY** (Speed `< 2.0s`, 3-Way DB Sync `23505` Fix, 13 Security/Economy Fixes) and pause cleanly before Wave 2.

## Tasks
1. **Task 1 — Cloudflare Worker Cache, Edge Image Cache & R2/URL Parity:**
   - Isolate 5s routing mode cache + `/_router/health` bypass + `/_router/mode` invalidation + Edge Image Cache (`caches.default`) in `cloudflare/sumi-api-router/routerCore.js`.
   - Default `PUBLIC_BASE_URL = 'https://api.thodong.com'` and `ENABLE_R2_CDN = true` in `src/data/catalog.js`; remove hardcoded Render URLs in `betService.js` and `dungeonService.js`.
   - Sync `v1_9/*` (20 WebP) and `v1_7_1_mini/*` (4 WebP) objects into R2 `sumi-static-assets` (`cdn.thodong.com`) and point `server.js`, `updateGateService.js`, `v19DungeonCatalog.js`, `teaHouseService.js` to `https://cdn.thodong.com/...` after verifying HTTP 200.
2. **Task 2 — Smart Subnet DB Routing, Single Sync Loop Owner & Permanent 59-Table `23505` Fix:**
   - Smart subnet detection in `src/config/supabase.js`; remove Legacy self-hairpin fallback; `DISABLE_PROXY_SYNC_LOOPS=1` guard in `scripts/postgrest_proxy.mjs` & `scripts/setup_legacy_local_supa.ps1`.
   - Full secondary unique + partial unique index introspection across 59 tables and conflict neutralization/re-ordering in `scripts/migrate_v2_2_sync_triggers.mjs` & `src/services/dbSyncService.js`.
3. **Task 3 — Global Re-entrant Mutex, Atomic SQL RPCs & All 13 Security/Economy Fixes:**
   - `AsyncLocalStorage`-backed `withGlobalUserLock` + `parsePositiveSafeInt` in `src/utils/userMutex.js`; atomic `rpc_adjust_user_lt` & `rpc_adjust_inventory_qty` + `user_pets.grace_free_lt` + `/tangqua` receiver cap columns in `scripts/migrate_v2_2_wave1_security.mjs`.
   - Consolidate all fragmented lock maps and apply all 13 security/economy fixes (`economyService`, `specialShopService`, `quanliService`, `inventoryService`, `evolutionService`, `betService`, `profileService`, `useService`, `minigameService`, `runtimeConfigService`, `server`).
4. **Task 4 — Backend Speed Optimizations (`/bet`, `/battle`, `/quanli`, `/profile`):**
   - `simulateBattleFast` + 15s background pre-warmer + stable `?p=${phase}` image URL in `betService.js`.
   - 2-stage parallel DB load/persist + shared explorer reconciliation + Final frame pre-render in `battleService.js`.
   - Parallel shop updates in `quanliService.js`; `profile` default `scale: 1.5, webpQuality: 82` in `runtimeConfigService.js`.
5. **Task 5 — BotGhost Global Speed Sweep (`scripts/deploy_v2_2_speed_sweep.mjs`), Whole-Branch Review, Merge & Live Verification.**
