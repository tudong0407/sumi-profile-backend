# SePay Auto-QR Payment System Design (SuMi Family)

**Date:** 2026-12-16
**Scope:** SuMi Family Discord (`1026096141273661450`), Bot `Nhiễm Nhiễm` (`916469360401453067`), `sumi-profile-backend` (`https://api.thodong.com`, Dual-Node `TUF` & `Legacy`), SePay (`my.sepay.vn` company `Le Van Kiet`).
**Standards:** Official `sepay` skill (`v1.0.4`), `botghost-builder`, SuMi Dual-Node & 3-Node PostgreSQL sync.

## Approved Requirements & Decisions

1. **Receiving Bank Account:** Default `MBBank ****9943` (configured via env `SEPAY_BANK_CODE`, `SEPAY_ACCOUNT_NUMBER`, `SEPAY_ACCOUNT_NAME`; full account number never printed in logs or replies — masked to last 4 digits).
2. **Payment Code Format:** Prefix `SDCK` + `16` digits (`NumberOnly`, e.g. `SDCK26121622458931`), generated with DB `UNIQUE` collision retry. Matches existing live SePay `PayCodeStructures` (`prefix: "SDCK", suffix_from: "15", suffix_to: "20", character_type: "NumberOnly"`) with zero changes to live pay-code configuration.
3. **Expiry Window:** 30 minutes (`expires_at = created_at + 30 min`). Auto-expiry sweeper runs on active writer using atomic conditional `UPDATE` and edits the original QR message to **⏰ MÃ QR ĐÃ HẾT HẠN (30 PHÚT)** while removing the QR image.
4. **Amount Parsing (`/qr so_tien`):** Accepts Vietnamese shorthand (`10k`, `20k`, `500k`, `1m`, `2m`, `1.5m`, `1,5m`, `1m5`, `1.5k`, `1k5`, `1tr`, `1tr2`, `2tr5`), formatted numbers (`50.000`, `500,000`), plain integers (`10000`), optional `đ`/`vnd` suffix. Normalized to strict integer VND within `[1,000, 499,999,999]` (NAPAS 247 cap).
5. **Amount Match Policy:** **Exact 100% match** (`transferAmount === expected_amount`). Any underpayment or overpayment does NOT mark the order `paid`, replies `200 {"success": false}` to SePay, edits the QR card with **⚠️ NHẬN LỆCH SỐ TIỀN**, and notifies both the `/qr` channel and accounting channel `1528273401938972744`.
6. **Late Payment Policy (after 30m):** Does NOT auto-mark `paid`; records `paid_late`, replies `200 {"success": false}` to SePay, edits the QR card to **⚠️ THANH TOÁN TRỄ (SAU 30P)**, and notifies Staff in both the `/qr` channel and accounting channel `1528273401938972744`.
7. **Discord Notification & Edit Mechanism:**
   - `/qr` creates order via `POST /api/sepay/orders?bg=1`, posts Components V2 QR card via BotGhost `api_action` (`POST https://discord.com/api/v10/channels/{target_channel}/messages` with `{TOKEN_SECRET}`), binds `{send_res.response.id}` via `PATCH /api/sepay/orders/:orderCode/message`, and replies ephemerally to Staff.
   - On payment / mismatch / late / expiry / duplicate payment: backend persists an outbox job in `public.sepay_discord_outbox` and triggers BotGhost Incoming Webhook Event (`SePay QR Sync`). BotGhost claims the job via `POST /api/sepay/discord-jobs/claim`, edits the original QR Components V2 message (`PATCH`), waits `1s`, posts the channel notification (skipped on expiry), waits `1s`, posts the accounting log to `1528273401938972744` (skipped on expiry), and acks via `POST /api/sepay/discord-jobs/:jobId/ack`.
8. **SePay Webhook Security & Verdict Contract:**
   - Raw body captured via `express.json({ verify })`.
   - `HMAC-SHA256("{X-SePay-Timestamp}.{raw_body}")` compared via `crypto.timingSafeEqual` against `X-SePay-Signature: sha256=<hex>`, rejecting timestamps `> 300s` old; optional API key mode (`Authorization: Apikey <key>`) via constant-time compare when configured; **fail-closed (`401`)** whenever secret is empty/missing.
   - Deduplicated on `sepay_tx_id` (`UNIQUE` insert; `23505` returns the exact first stored `verdict_success`).
   - Matching strictly by SePay-extracted `code` (case-insensitive) + expected receiving account + `transferType === 'in'`; **never** regex-parses `content` for matching; `transactionDate` parsed explicitly as `Asia/Ho_Chi_Minh` (`UTC+7`).
   - Raw payload stored only in `public.sepay_webhook_events`; application logs print identifiers + masked account `****9943` only (no memos, names, signatures, or secrets).
   - `/api/sepay/webhook` bypasses BotGhost error-field backfill middleware so SePay receives pure `{"success": true}` or `{"success": false}`.
9. **Rollout Safety:**
   - Phase 1 tests end-to-end in SePay **Test mode** (`Mô phỏng giao dịch`) without modifying any of the 3 existing live webhooks (`Bank Done Đơn`, `discord`, `ZYPAGE DONATE FOX`) or live `PayCodeStructures`.
   - Phase 2 creates 1 dedicated live webhook only after explicit user confirmation.
