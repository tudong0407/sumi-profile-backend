# SePay Auto-QR Payment System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an end-to-end automated VietQR (`/qr`) payment system for SuMi Family Discord (`Nhiễm Nhiễm` BotGhost + `sumi-profile-backend` Dual-Node + SePay Webhooks) with unique 30-minute `SDCK` + 16-digit orders, shorthand VND input (`10k`, `500k`, `1m`, `1m5`, `1tr2`), HMAC-SHA256 webhook verification, atomic exact-amount/expiry/late matching, automatic BotGhost message editing (`Edited`), and dual-channel notifications (origin channel + accounting channel `1528273401938972744`).

**Architecture:** Three PostgreSQL tables (`sepay_qr_orders`, `sepay_webhook_events`, `sepay_discord_outbox`) synced across TUF/Legacy/Supa back a focused service (`sepayQrService.js` + `sepayQrDiscordPayloads.js`) exposed through Express routes in `src/server.js`. BotGhost `/qr` creates orders and posts Components V2 QR cards via Discord REST API (`{TOKEN_SECRET}`) to capture `message_id`, while a BotGhost Incoming Webhook Event (`SePay QR Sync`) claims outbox jobs from the backend to `PATCH` edit the original QR message and post notifications with 1s pacing.

**Tech Stack:** Node.js ESM (`>=20`), Express, PostgreSQL (`pg` + `@supabase/supabase-js` failover client), Node built-in `node:test` + `node:crypto`, BotGhost Builder (`ga_builder_lib.mjs` / CDP `9222`), SePay Webhooks v2 (`HMAC-SHA256`) & VietQR (`https://vietqr.app/img`).

**Spec:** `docs/superpowers/specs/2026-12-16-sepay-auto-qr-design.md`

## Global Constraints

- Exact payment code format: prefix `SDCK` + `16` numeric digits (`^SDCK[0-9]{16}$`), matching existing live SePay `PayCodeStructures` (`prefix: "SDCK", suffix_from: "15", suffix_to: "20", character_type: "NumberOnly"`), enforced with `UNIQUE` constraint and collision retry.
- Exact accounting channel ID: `1528273401938972744` (configurable override via `SEPAY_ACCOUNTING_CHANNEL_ID`, defaulting to `'1528273401938972744'`).
- Exact expiry TTL: `30` minutes (`1800` seconds) from order creation (`expires_at`), configurable via `SEPAY_QR_TTL_MINUTES` defaulting to `30`.
- Exact VND shorthand bounds: strict integer VND in `[1000, 499999999]`; supports `10k`, `20k`, `500k`, `1m`, `2m`, `1.5m`, `1,5m`, `1m5`, `1.5k`, `1k5`, `1tr`, `1tr2`, `2tr5`, `50.000`, `500,000`, `10000`, optional `đ`/`vnd`; rejects non-integer, negative, zero, or out-of-range inputs.
- Exact SePay webhook security: `HMAC-SHA256("{X-SePay-Timestamp}.{rawBody}")` compared via `crypto.timingSafeEqual` against `X-SePay-Signature: sha256=<hex>` using exact raw request bytes (`req.rawBody`), rejecting timestamps older/newer than `300` seconds; fail-closed (`401`) if secret is empty/missing.
- Exact SePay verdict contract: `200 {"success": true}` ONLY when a new event transitions a matching `pending` order to `paid` (exact `transferAmount === expected_amount`, `txTime <= expires_at`, `transferType === 'in'`, expected receiving account); `200 {"success": false}` for unmatched, wrong account, wrong amount, expired/late, or second payment on already-paid order; replay of same `sepay_tx_id` returns the exact first stored `verdict_success`; DB failure before insert returns `500`.
- Exact matching rule: match ONLY on SePay-extracted `code` (case-insensitive) + expected receiving account; NEVER regex-parse `content` to guess order codes; parse `transactionDate` (`YYYY-MM-DD HH:mm:ss`) explicitly as `Asia/Ho_Chi_Minh` (`+07:00`).
- Exact privacy/security rule: NEVER log transfer memos (`content`/`description`), sender names, full bank account numbers, signatures, tokens, or secrets in application logs (mask accounts to last 4 digits `****9943`); store raw payloads only in `public.sepay_webhook_events`.
- Exact Express rule: `/api/sepay/webhook` MUST bypass `backfillBotGhostErrorFields` in `src/server.js` so SePay receives pure `{"success": true}` or `{"success": false}`.
- Exact BotGhost rules: zero `{m,n}` braces in any regex, regex `<= 500` chars, valid `new RegExp(s.trim(), 'i')`, explicit `validated: true`, `Wait 1s` pacing between consecutive Discord mutations/API writes, preserve existing `/qr` `allowed_roles`.

## Review Focus

1. **Raw-body JSON byte preservation on HMAC verification:** Express `express.json({ verify })` must store the exact raw `Buffer` before parsing; tampered spacing or key-reordered bytes with an old signature must return `401` on `/api/sepay/webhook`, and empty/malformed bodies must not crash with `500`.
2. **Webhook arriving before `/qr` binds `message_id` (race condition):** If a customer pays within 1–2 seconds before `PATCH /api/sepay/orders/:code/message` completes, the order must still transition to `paid` and store `outbox` with `message_id: null` (or update pending outbox when `bindSePayOrderMessage` runs seconds later so the QR card STILL gets edited!).
3. **Vietnam timezone (`UTC+7`) boundary on `transactionDate` vs `expires_at`:** `transactionDate` arrives as naive `"2026-12-16 22:59:59"` without offset; parsing it as local server timezone or UTC would wrongly mark valid transfers late by 7 hours. Must explicitly attach `+07:00`.
4. **Parallel duplicate transactions for the same order & replay of same `sepay_tx_id`:** Two different `sepay_tx_id` payloads racing for one pending order must yield exactly ONE `paid` (`success: true`) and ONE `duplicate_payment` (`success: false`); replaying the winning `sepay_tx_id` must still reply `{"success": true}` without dispatching duplicate Discord edits.
5. **Shorthand VND parsing traps (`1.500` vs `1.5k` vs `1m5` vs `1.2345k`):** Vietnamese thousands dot (`50.000` -> `50000`, `1.200.000` -> `1200000`) vs decimal multiplier (`1.5m` -> `1500000`, `1.5k` -> `1500`) must never be confused, and fractional VND (`1.2345k` = `1234.5`) must be rejected cleanly.

---

### Task 1: Database Schema & 3-Node Sync Migration

**Files:**
- Create: `scripts/migrate_sepay_qr.mjs`
- Modify: `scripts/migrate_v2_2_sync_triggers.mjs` (register `SEPAY_QR_SYNC_TABLES` so sync triggers include the 3 tables)
- Test: `tests/tier1-features/sepay-qr-migration.test.js`

**Interfaces:**
- Consumes: `resolveTargetPgCandidates` from `scripts/migrate_v2_2_sync_triggers.mjs`
- Produces:
  - `SEPAY_QR_TABLES`: frozen array `[{ tableName: 'sepay_qr_orders', pkColumn: 'order_code' }, { tableName: 'sepay_webhook_events', pkColumn: 'sepay_tx_id' }, { tableName: 'sepay_discord_outbox', pkColumn: 'job_id' }]`
  - `buildSepayQrMigrationStatements(nodeName = 'tuf')`: returns `string[]` of idempotent SQL DDL statements (tables, indexes, PostgREST grants to `anon`, `authenticated`, `service_role`, and `trg_sumi_sync_capture` triggers)
  - CLI: `node scripts/migrate_sepay_qr.mjs --dry-run` / `--target <tuf|legacy|supa|all> --apply`

- [ ] **Step 1: Write the failing test `tests/tier1-features/sepay-qr-migration.test.js`**
  Assert:
  - `SEPAY_QR_TABLES` defines exact PKs `order_code`, `sepay_tx_id`, `job_id`.
  - `buildSepayQrMigrationStatements('tuf')` generates `CREATE TABLE IF NOT EXISTS` for `public.sepay_qr_orders`, `public.sepay_webhook_events`, `public.sepay_discord_outbox`, includes `CHECK` constraints (`expected_amount > 0`, `status IN (...)`), `GRANT ALL ON TABLE` for `anon, authenticated, service_role`, indexes on `(status, expires_at)` and `(status, next_retry_at)`, and `trg_sumi_sync_capture` triggers.
  - Running `node scripts/migrate_sepay_qr.mjs --dry-run` exits `0` and prints SQL plan without connecting to DB.
  - `migrate_v2_2_sync_triggers.mjs` includes all 3 tables in its table registration / supplemental schema.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/tier1-features/sepay-qr-migration.test.js`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `scripts/migrate_sepay_qr.mjs` and register tables in `scripts/migrate_v2_2_sync_triggers.mjs`**
  Mirror the exact structure and CLI argument parser of `scripts/migrate_v2_7_mega.mjs`. Table columns:
  - `public.sepay_qr_orders`: `order_code TEXT PRIMARY KEY`, `guild_id TEXT NOT NULL`, `channel_id TEXT NOT NULL`, `message_id TEXT`, `staff_id TEXT NOT NULL`, `staff_name TEXT`, `note TEXT`, `bank_code TEXT NOT NULL`, `account_number TEXT NOT NULL`, `account_name TEXT NOT NULL`, `expected_amount BIGINT NOT NULL CHECK (expected_amount > 0)`, `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired','paid_late','amount_mismatch'))`, `qr_url TEXT NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `paid_at TIMESTAMPTZ`, `paid_amount BIGINT`, `sepay_tx_id TEXT`, `reference_code TEXT`, `metadata JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - `public.sepay_webhook_events`: `sepay_tx_id TEXT PRIMARY KEY`, `order_code TEXT`, `gateway TEXT`, `account_last4 TEXT`, `transfer_type TEXT`, `transfer_amount BIGINT`, `reference_code TEXT`, `transaction_date_utc TIMESTAMPTZ`, `verdict_success BOOLEAN NOT NULL`, `outcome TEXT NOT NULL`, `raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - `public.sepay_discord_outbox`: `job_id TEXT PRIMARY KEY`, `order_code TEXT NOT NULL`, `event_type TEXT NOT NULL CHECK (event_type IN ('paid','amount_mismatch','paid_late','expired','duplicate_payment'))`, `channel_id TEXT NOT NULL`, `message_id TEXT`, `accounting_channel_id TEXT NOT NULL`, `edit_payload JSONB`, `channel_notice_payload JSONB`, `accounting_payload JSONB`, `status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','done','failed'))`, `attempts INTEGER NOT NULL DEFAULT 0`, `last_error TEXT`, `next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test tests/tier1-features/sepay-qr-migration.test.js`
  Expected: PASS (0 failures, pristine output).

- [ ] **Step 5: Commit**
  `git add scripts/migrate_sepay_qr.mjs scripts/migrate_v2_2_sync_triggers.mjs tests/tier1-features/sepay-qr-migration.test.js`
  `git commit -m "feat(sepay): add PostgreSQL schema and 3-node sync migration for SePay auto-QR"`

---

### Task 2: SePay QR Core Service & Discord Components V2 Payload Builders

**Files:**
- Create: `src/services/sepayQrDiscordPayloads.js`
- Create: `src/services/sepayQrService.js`
- Test: `tests/tier1-features/sepay-qr-webhook.test.js`

**Interfaces:**
- Consumes: `supabase` and `getDbControlStateSnapshot` from `src/config/supabase.js` (injectable via optional `deps` parameter for clean isolated unit tests)
- Produces (`src/services/sepayQrDiscordPayloads.js`):
  - `maskAccountLast4(accountNumber): string` (`****9943`)
  - `formatVnd(amount): string` (`100.000 VND`)
  - `escapeDiscordText(raw, maxLen): string` (prevents mention/markdown injection from bank memos or notes)
  - `buildPendingQrMessagePayload(order): object` (Discord API v10 Components V2 `flags: 32768`, matching SuMi `/qr` styling + `<t:UNIX:R>` expiry + VietQR image)
  - `buildEditedOrderMessagePayload(order, eventMeta): object` (Discord API v10 Components V2 `flags: 32768` WITHOUT QR image; green `#22c55e` for `paid`, amber `#f59e0b` for `amount_mismatch` / `paid_late`, red `#ef4444` for `expired`)
  - `buildChannelNoticePayload(order, eventMeta): object | null` (channel message pinging staff & showing amount/order/reference/status; `null` for `expired`)
  - `buildAccountingLogPayload(order, eventMeta): object | null` (rich Embed/Components V2 reconciliation card for `1528273401938972744` with masked `****9943`, amount, order_code, `referenceCode`, Vietnam time, verdict; `null` for `expired`)
- Produces (`src/services/sepayQrService.js`):
  - `DEFAULT_ACCOUNTING_CHANNEL_ID = '1528273401938972744'`
  - `SEPAY_MIN_VND = 1000`, `SEPAY_MAX_VND = 499999999`
  - `parseVndAmountInput(raw): { ok: true, amount: number } | { ok: false, error: string, message: string }`
  - `generateOrderCode(nowDate?): string` (`^SDCK[0-9]{16}$`)
  - `buildVietQrUrl({ bankCode, accountNumber, amount, orderCode, template? }): string`
  - `parseVietnamTransactionDate(dateStr): Date | null`
  - `verifySePayWebhookAuth({ headers, rawBody, config?, nowMs? }): { ok: boolean, error?: string, mode?: 'hmac'|'apikey' }`
  - `getSepayConfig(env?): object`
  - `createSePayQrOrder(input, deps?): Promise<object>` (sanitizes unresolved BotGhost template placeholders like `"{option_channel}"` / `"{option_ghi_chu}"`, falls back `target_channel_id` to `channel_id` when `option_channel` is blank/unresolved; returns flat BotGhost-friendly fields including `ok`, `success`, `order_code`, `amount`, `amount_formatted`, `qr_url`, `target_channel_id`, `expires_at`, `expires_at_unix`, `discord_message_payload`, and stringified `discord_message_payload_json`)
  - `bindSePayOrderMessage(orderCode, { channelId, messageId }, deps?): Promise<object>` (also backfills `message_id` onto any pending/un-edited outbox job for `orderCode` and re-triggers BotGhost webhook if payment already arrived before bind!)
  - `getSePayOrderPublicStatus(orderCode, deps?): Promise<object>` (status + amount due + expires_at only, zero PII)
  - `processSePayWebhook({ headers, rawBody, body }, deps?): Promise<{ httpStatus: number, body: object }>`
  - `claimNextDiscordOutboxJob({ jobId? }, deps?): Promise<object>` (returns flat BotGhost-friendly strings: `ok`, `has_job: "true"|"false"`, `job_id`, `order_code`, `event_type`, `channel_id`, `message_id`, `accounting_channel_id`, `has_edit: "true"|"false"`, `has_channel_notice: "true"|"false"`, `has_accounting_log: "true"|"false"`, `edit_payload`, `edit_payload_json`, `channel_notice_payload`, `channel_notice_payload_json`, `accounting_payload`, `accounting_payload_json`)
  - `ackDiscordOutboxJob(jobId, { ok, error? }, deps?): Promise<object>`
  - `sweepExpiredSePayOrders(deps?): Promise<{ expiredCount: number, jobsCreated: number }>`
  - `retryPendingOutboxJobs(deps?): Promise<{ retriedCount: number }>`
  - `startSePayQrBackgroundLoops(deps?)` / `stopSePayQrBackgroundLoops()`

- [ ] **Step 1: Write comprehensive TDD tests in `tests/tier1-features/sepay-qr-webhook.test.js`**
  Must cover:
  1. `parseVndAmountInput`: `10k` -> `10000`, `20K` -> `20000`, `500k` -> `500000`, `1m` -> `1000000`, `2M` -> `2000000`, `1.5m` -> `1500000`, `1,5m` -> `1500000`, `1m5` -> `1500000`, `1k5` -> `1500`, `1tr2` -> `1200000`, `2tr` -> `2000000`, `50.000` -> `50000`, `1.200.000` -> `1200000`, `500,000` -> `500000`, `25000đ` -> `25000`, `100k vnd` -> `100000`; rejects `0`, `-10k`, `500`, `500000000`, `1.2345k`, `abc`, `""`, `10k20k`.
  2. `generateOrderCode`: always matches `/^SDCK\d{16}$/`, unique across 100 calls, collision retry on DB `23505`.
  3. `buildVietQrUrl`: produces `https://vietqr.app/img?...` with `des` starting with `SDCK...`, `bank=MBBank`, integer `amount`, `template=qronly`.
  4. `parseVietnamTransactionDate`: `"2026-12-16 22:30:00"` -> exact UTC instant `2026-12-16T15:30:00.000Z` (UTC+7).
  5. `verifySePayWebhookAuth`: valid HMAC passes; tampered raw body byte fails `401`; missing/empty secret fails closed (`401`); timestamp > 300s old or > 300s future fails `401`; valid `Apikey` passes only when `authMode='apikey'`, wrong key fails `401`.
  6. `processSePayWebhook` full matrix (with realistic stateful in-memory DB adapter implementing atomic conditional update + `23505` PK conflicts):
     - Exact match inside 30m -> `200 {"success": true}`, order `paid`, `referenceCode` stored, outbox job created with edited QR (NO `vietqr.app` URL in edited card!), channel notice, and accounting log for `1528273401938972744` with masked `****9943`.
     - Replay same `sepay_tx_id` -> `200 {"success": true}` (repeats first verdict!), ZERO new outbox jobs!
     - Two different `sepay_tx_id` racing in parallel (`Promise.all`) for same order -> exactly ONE `{"success": true}` and ONE `{"success": false}` (`duplicate_payment`), order paid once.
     - Underpayment (`80000` for `100000`) & Overpayment (`120000` for `100000`) -> `200 {"success": false}`, order stays `pending`, outbox job `amount_mismatch` created.
     - Late payment (`transactionDate` after `expires_at` or order already `expired`) -> `200 {"success": false}`, order `paid_late`, outbox job `paid_late` created.
     - Unmatched code / empty `code` even if `content` contains `"SDCK..."` -> NEVER regex-parsed from `content`, stored `unmatched`, returns `200 {"success": false}`.
     - Wrong receiving account or `transferType: "out"` -> `200 {"success": false}`, order untouched.
     - DB error before storing event -> `500` so SePay retries.
  7. Race condition test: webhook pays order BEFORE `bindSePayOrderMessage` runs -> `bindSePayOrderMessage` backfills `message_id` onto the outbox job and triggers BotGhost so QR STILL gets edited!
  8. `sweepExpiredSePayOrders`: atomically transitions expired `pending` orders to `expired` and creates `expired` outbox jobs (edited QR card without QR image, `channel_notice_payload: null`, `accounting_payload: null`).

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/tier1-features/sepay-qr-webhook.test.js`
  Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/services/sepayQrDiscordPayloads.js` and `src/services/sepayQrService.js`**
  Ensure zero PII/secret logging, clean decomposition, and strict compliance with all Global Constraints.

- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test tests/tier1-features/sepay-qr-webhook.test.js`
  Expected: PASS (0 failures, pristine output).

- [ ] **Step 5: Commit**
  `git add src/services/sepayQrDiscordPayloads.js src/services/sepayQrService.js tests/tier1-features/sepay-qr-webhook.test.js`
  `git commit -m "feat(sepay): implement core SePay auto-QR service, VND shorthand parser, HMAC verifier, and Discord Components V2 payloads"`

---

### Task 3: Backend Express Routes, RawBody Capture, Admin Env Sync & `.env.example`

**Files:**
- Modify: `src/server.js` (rawBody verify hook, bypass `isBotGhostExpressApiPath` for `/api/sepay/webhook`, mount `/api/sepay/*` routes + `POST /api/admin/sync-sepay-env`, wire `migrate_sepay_qr.mjs` into `POST /api/admin/migrate-local-db`, start/stop `startSePayQrBackgroundLoops`)
- Modify: `.env.example` (add `SEPAY_*` variable names with empty values, zero secrets)
- Test: `tests/tier1-features/sepay-qr-routes.test.js`

**Interfaces:**
- Consumes: exports from `src/services/sepayQrService.js`
- Produces HTTP endpoints:
  - `POST /api/sepay/orders` (`requireBackendApiKey`) -> creates QR order, returns `{ ok, success, order_code, amount, amount_formatted, qr_url, target_channel_id, expires_at, expires_at_unix, discord_message_payload, ... }`
  - `PATCH /api/sepay/orders/:orderCode/message` (`requireBackendApiKey`) -> binds `{ channel_id, message_id }`
  - `GET /api/sepay/orders/:orderCode` (`requireBackendApiKey`) -> status & amount due only
  - `POST /api/sepay/webhook` (public, authenticated ONLY by `verifySePayWebhookAuth`, bypasses BotGhost backfill middleware) -> returns pure `{"success": true}` or `{"success": false}` (or `401`/`500`)
  - `POST /api/sepay/discord-jobs/claim` (`requireBackendApiKey`) -> claims pending outbox job (optional `job_id`)
  - `POST /api/sepay/discord-jobs/:jobId/ack` (`requireBackendApiKey`) -> marks job `done` or reschedules retry
  - `POST /api/admin/sync-sepay-env` (`verifySyncToken`, allowlist `SEPAY_BANK_CODE`, `SEPAY_ACCOUNT_NUMBER`, `SEPAY_ACCOUNT_NAME`, `SEPAY_WEBHOOK_SECRET`, `SEPAY_WEBHOOK_API_KEY`, `SEPAY_WEBHOOK_AUTH_MODE`, `SEPAY_ACCOUNTING_CHANNEL_ID`, `SEPAY_QR_TTL_MINUTES`, `SEPAY_BOTGHOST_WEBHOOK_URL`, `SEPAY_BOTGHOST_WEBHOOK_KEY`, `SEPAY_MODE`)

- [ ] **Step 1: Write failing HTTP integration tests in `tests/tier1-features/sepay-qr-routes.test.js`**
  Spin up Express `app` on ephemeral port `0` (`http.createServer(app)`) with `NODE_ENV=test` and mock DB injection helper (or test seam `setSepayServiceDepsForTest`):
  - `POST /api/sepay/webhook` with valid `HMAC-SHA256` signature over raw JSON bytes -> `200` with exact pure `{"success": true}` (assert `Object.keys(body)` is strictly `['success']` — NO BotGhost backfill keys!).
  - `POST /api/sepay/webhook` with invalid/missing signature -> `401` with `{"success": false, ...}` (no BotGhost keys, no stack trace).
  - `POST /api/sepay/webhook` with valid signature over unformatted JSON vs re-serialized bytes -> verifies exact raw bytes!
  - `POST /api/sepay/orders` without `x-api-key` (when `BACKEND_API_KEY` set) -> `401`/`403`; with `x-api-key` and `so_tien: "500k"` -> `200`, `amount: 500000`, `order_code` matches `/^SDCK\d{16}$/`.
  - `POST /api/sepay/orders` with invalid `so_tien: "abc"` -> `400` with friendly Vietnamese error message.
  - `POST /api/admin/sync-sepay-env` rejects disallowed keys (`SUPABASE_KEY`), rejects wrong `x-sync-key` (`403`).

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/tier1-features/sepay-qr-routes.test.js`
  Expected: FAIL (404 / routes not mounted).

- [ ] **Step 3: Wire routes, `rawBody`, `isBotGhostExpressApiPath` exclusion, `migrate-local-db`, background loop lifecycle, and `.env.example`**
  Keep changes in `src/server.js` tightly scoped (delegate route registration to a clean helper `mountSepayQrRoutes(app, { requireBackendApiKey, verifySyncToken, projectRoot })` in `src/routes/sepayQrRoutes.js` so `src/server.js` grows by only ~15 lines!).

- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test tests/tier1-features/sepay-qr-routes.test.js`
  Expected: PASS (0 failures, pristine output).

- [ ] **Step 5: Commit**
  `git add src/routes/sepayQrRoutes.js src/server.js .env.example tests/tier1-features/sepay-qr-routes.test.js`
  `git commit -m "feat(sepay): mount SePay QR routes, rawBody HMAC hook, admin env sync, and migration runner"`

---

### Task 4: BotGhost `/qr` & `SePay QR Sync` Webhook Event Deployer

**Files:**
- Create: `scripts/deploy_sepay_qr_botghost.mjs`
- Test: `tests/tier1-features/sepay-qr-botghost.test.js`

**Interfaces:**
- Consumes: `GraphBuilder`, `validateGraph`, `validateRegexSafety` from `scripts/ga_builder_lib.mjs`; `assertStrictBotGhostGraph` from `scripts/deploy_v2_2_wave5_botghost.mjs`; `deployItemViaHardenedCDP`, `scanBotGhostInventory` from `scripts/deploy_v2_6_release_botghost.mjs`; live `/qr` `allowed_roles` list.
- Produces:
  - `QR_ALLOWED_ROLES`: exact 8 roles preserved from existing live `/qr` (`1468632899971584234`, `1495111239125438526`, `1487300505603407942`, `1487172968105640069`, `1468649836856344689`, `1519354498412314785`, `1521913861660344320`, `1027173664069795921`).
  - `SEPAY_WEBHOOK_ID = 'v9tnaip4tvv6dbqhpx6sm'`
  - `buildQrAutoCommand()`: builds BotGhost `/qr` slash command graph:
    - Options: `so_tien` (string, required: true, desc mentioning `10k, 20k, 500k, 1m, 2m, 50000`), `channel` (channel, required: false), `ghi_chu` (string, required: false).
    - Flow: immediate ephemeral ack or `POST https://api.thodong.com/api/sepay/orders?bg=1` (header `x-api-key: {SECRET_BACKEND_KEY}`) -> checks `{qr_ord.response.ok} == "true"` -> on error replies ephemeral with `{qr_ord.response.message}` -> on ok calls `api_action` `POST https://discord.com/api/v10/channels/{qr_ord.response.target_channel_id}/messages` (header `Authorization: Bot {TOKEN_SECRET}`, body `{qr_ord.response.discord_message_payload_json}` raw JSON!) -> `Wait 1s` -> `api_action` `PATCH https://api.thodong.com/api/sepay/orders/{qr_ord.response.order_code}/message` passing `channel_id` & `message_id: "{qr_send.response.id}"` -> replies ephemeral to staff confirming QR created (`SDCK...`).
  - `buildSepayQrSyncWebhookEvent()`: builds BotGhost Webhook Custom Event (`type: "webhook"`, linked to webhook `SePay` / `v9tnaip4tvv6dbqhpx6sm`, `guild_id: "1026096141273661450"`):
    - Flow: `POST https://api.thodong.com/api/sepay/discord-jobs/claim` (`x-api-key: {SECRET_BACKEND_KEY}`, optional `job_id`) -> if `has_job == "true"`:
      1. If `has_edit == "true"`: `PATCH https://discord.com/api/v10/channels/{job.channel_id}/messages/{job.message_id}` (`Authorization: Bot {TOKEN_SECRET}`, raw JSON `{job.edit_payload_json}`)
      2. `Wait 1s` -> If `has_channel_notice == "true"`: `POST https://discord.com/api/v10/channels/{job.channel_id}/messages` (`Authorization: Bot {TOKEN_SECRET}`, raw JSON `{job.channel_notice_payload_json}`)
      3. `Wait 1s` -> If `has_accounting_log == "true"`: `POST https://discord.com/api/v10/channels/{job.accounting_channel_id}/messages` (`Authorization: Bot {TOKEN_SECRET}`, raw JSON `{job.accounting_payload_json}`)
      4. `Wait 1s` -> `POST https://api.thodong.com/api/sepay/discord-jobs/{job.job_id}/ack` (`ok: true`)
  - CLI modes: `--offline-dry-run`, `--dry-run`, `--apply` (auto backup before apply + enable `webhooks.enabled = true` + post-save LZ `decompressFromBase64` cloud audit).

- [ ] **Step 1: Write failing tests in `tests/tier1-features/sepay-qr-botghost.test.js`**
  Assert:
  - Both `buildQrAutoCommand()` and `buildSepayQrSyncWebhookEvent()` pass `validateGraph()`, `assertStrictBotGhostGraph()`, and `validateRegexSafety()` (`0` errors, `0` `{m,n}` braces, every regex `<= 500` chars).
  - `/qr` preserves all 8 `QR_ALLOWED_ROLES`, has `so_tien` required and `channel` + `ghi_chu` optional, uses `{SECRET_BACKEND_KEY}` and `{TOKEN_SECRET}` (never hardcoded secrets), and has `Wait` pacing between consecutive API writes.
  - `SePay QR Sync` event has `Wait 1s` blocks between `PATCH` edit, `POST` channel notice, `POST` accounting log, and `POST` ack.
  - Running `node scripts/deploy_sepay_qr_botghost.mjs --offline-dry-run` exits `0`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `node --test tests/tier1-features/sepay-qr-botghost.test.js`
  Expected: FAIL (script not found).

- [ ] **Step 3: Implement `scripts/deploy_sepay_qr_botghost.mjs`**
  Notice one key BotGhost `api_action` detail to verify carefully before coding: when sending raw JSON objects built by backend (like Components V2 `discord_message_payload_json`), check how BotGhost `api_action` handles `body` with `{variable}` (`jsonSafeVariables: false` so JSON quotes aren't double-escaped when the entire body is `{qr_ord.response.discord_message_payload_json}`!). Also verify `sepayQrService.js` exposes stringified `*_json` fields (`discord_message_payload_json`, `edit_payload_json`, `channel_notice_payload_json`, `accounting_payload_json`) for BotGhost!

- [ ] **Step 4: Run test to verify it passes**
  Run: `node --test tests/tier1-features/sepay-qr-botghost.test.js`
  Expected: PASS (0 failures, pristine output).

- [ ] **Step 5: Commit**
  `git add scripts/deploy_sepay_qr_botghost.mjs tests/tier1-features/sepay-qr-botghost.test.js`
  `git commit -m "feat(sepay): add BotGhost /qr and SePay QR Sync webhook event deployer with offline validation"`
