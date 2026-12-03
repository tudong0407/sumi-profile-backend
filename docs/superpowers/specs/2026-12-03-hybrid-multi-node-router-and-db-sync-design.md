# Design Spec: Hybrid 3-Node Backend & DB Failover Control (`FuyumiAdmin` + `sumi-api-router` + `Legacy↔TUF↔Supa` Delta Sync)

**Date:** 2026-12-03  
**Approach Selected:** Cách 1 (Hybrid Control Plane trên Cloudflare SQLite Durable Object + Fast Local/LAN Data Path + Instant-Mirror & 30s Delta Sync + Startup Reconciliation)  
**Repos Involved:**
- `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\sumi-profile-backend` (Backend, Router Worker, DB Setup & Sync Engine)
- `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\fuyumi-admin` (Electron/Express Admin Studio UI & `.exe` build)

---

## 1. Intent & Why
Fuyumi muốn điều khiển **trực quan chỉ bằng 3 nút xanh/đỏ ngay trong `FuyumiAdmin.exe`** cho cả 2 tầng (**Backend/Render** và **Database/Supa**), có bảng kiểm tra phản hồi thực tế từng máy và cảnh báo ngay khi máy tắt (`LEGACY` hoặc `TUF`), tự động failover sang các nguồn còn lại không sập Bot, đồng thời vẫn giữ tốc độ LAN `~1–15ms` và **không bao giờ mất hay lệch dữ liệu người chơi** khi Legacy tắt rồi bật lại:

1. **Backend / Render (`TUF` – `LEGACY` – `RENDER`, ưu tiên `TUF → LEGACY → RENDER`)**
2. **Database / Supa (`LEGACY` – `TUF` – `SUPA`, ưu tiên `LEGACY → TUF → SUPA`)**

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Bảng 1 — Backend / Render (`3` nút + bảng check live):**
  - 3 nút: **`TUF`** (`tuf → legacy → render`), **`LEGACY`** (`legacy → render`), **`RENDER`** (`render`).
  - Nút đang chọn (hoặc đang gánh traffic sau failover) hiển thị trạng thái rõ ràng; mỗi node đều hiển thị ping `ms` và status. Khi node chính (hoặc `LEGACY`) tắt → hiện cảnh báo đỏ **"MÁY TẮT / KHÔNG PHẢN HỒI"** và tự chuyển luồng sang nguồn còn lại.
- **Bảng 2 — Database / Supa (`3` nút + bảng check live):**
  - 3 nút: **`LEGACY`** (`legacy → tuf → supa`), **`TUF`** (`tuf → supa`), **`SUPA`** (`supa`).
  - Cài PostgreSQL 16.6 + PostgREST v16.6 + Auth Proxy (`5435`, Windows Service `SuMi-PostgreSQL` + Task `SuMi-LocalSupa` 1m watchdog) + Cloudflare Tunnel **`tuf-supa.thodong.com → http://127.0.0.1:5435`** trên máy **TUF** (y hệt Legacy, hướng 1).
  - Cả 3 nguồn DB (`LEGACY`, `TUF`, `SUPA Cloud`) đều có health check response (`status`, `ms`, `active_writer`, `sync_lag_s`), cảnh báo đỏ khi máy tắt/không phản hồi và tự chuyển kết nối đọc/ghi cho **Legacy Backend**, **TUF Backend**, **Render Backend**, và **`FuyumiAdmin.exe`** mà **không cần restart** từng service.
- **Đồng bộ dữ liệu 2 chiều an toàn (`Legacy` là chính — Cách A + Hướng A):**
  - Khi **`LEGACY` ON** (hoặc **`TUF` ON** khi đang giữ `activeWriter`): trả lời Discord ngay (`1–6ms`), **bắn ngầm tức thì** thay đổi vừa ghi sang các nguồn còn lại (`~10ms` LAN TUF, `~300ms` SUPA Cloud) cộng thêm **vòng quét an toàn 30 giây** và nút **"Sync Ngay"** trước khi chủ động tắt máy.
  - Khi **`LEGACY` OFF**: hệ thống tự chuyển ghi sang **`TUF`** (nếu ON) hoặc **`SUPA` Cloud** (nếu cả 2 máy tắt) và cập nhật `active_writer` trong `SumiControlDO`.
  - Khi **`LEGACY` bật lại (hoặc bấm về `LEGACY`)**: **TRƯỚC KHI mở cổng `:5435` phục vụ Bot**, Legacy kiểm tra `TUF` & `SUPA`, phát hiện nguồn vừa giữ quyền ghi trong lúc Legacy vắng mặt, lấy nguồn vừa chạy thay làm chuẩn (Hướng A), **kéo toàn bộ delta phát sinh về Legacy + đồng bộ lại sequences (`setval`)**, xác minh xong mới mở cổng `:5435`, trả quyền `active_writer = legacy` và chuyển toàn bộ Bot/TUF/Render/FuyumiAdmin quay về **`LEGACY`**.

### Non-Goals
- Không chạy multi-master đồng thời (2 node nhận ghi cùng một millisecond từ 2 khu vực khác nhau không xảy ra ở mô hình Single-Active-Writer failover này; không triển khai Kafka/Debezium hay logical replication PG streaming qua NAT nhà mạng).
- Không sửa toàn bộ 35 service files hoặc 304 lệnh Supabase trong `fuyumi-admin` (tất cả tiếp tục dùng `@supabase/supabase-js` qua fetcher động trong `supabase.js` & `fuyumi-admin/src/index.cjs`).

### Anti-Goals
- **Không** đổ full SQL dump `34.5 MB` lên `SUPA` Cloud mỗi 30 giây (`battle_logs` `17.1 MB` + `bet_rounds` `11.4 MB` chiếm 83% tổng dung lượng).
- **Không** để Bot ghi đè trực tiếp vào `LEGACY` ngay lúc Legacy vừa boot trước khi quá trình kéo delta từ `TUF`/`SUPA` hoàn tất (chặn split-brain lúc vừa mở máy).
- **Không** lộ `SUPABASE_KEY` hay `ROUTER_ADMIN_SECRET` ra UI `FuyumiAdmin` frontend hoặc `/health` công khai.

---

## 3. Architectural Overview

### 3.1. Shared Control Plane trên `cloudflare/sumi-api-router/worker.js`
Mở rộng `sumi-api-router` (`https://api.thodong.com`):

- **[Engineering Call #1 — Linearizable State via SQLite Durable Object (`SumiControlDO`)]:** Vì Cloudflare KV ép `cacheTtl >= 30s` và eventual consistency tới ~60s giữa edge POP Mỹ (`Render`) và Việt Nam (`TUF`/`Legacy`), dùng KV làm kho chính cho `writerEpoch`/`syncLock` sẽ dễ gây split-brain. Dùng **Cloudflare SQLite Durable Object (`SumiControlDO`, `new_sqlite_classes`)** cho mọi thao tác đọc/cập nhật trạng thái điều khiển (`DB_CONTROL_STATE` + `ROUTING_MODE`), đảm bảo nhất quán tuyệt đối 100% ở mọi nơi trên thế giới.

1. **Backend Routing (`ROUTING_MODE`):**
   - **[Engineering Call #2 — All-Route Domestic Priority]:** Chuẩn hóa thành 3 mode chính cho 3 nút mới *(vẫn giữ `HYBRID` / `GAMING_MODE` / `LEGACY_ONLY` / `RENDER_ONLY` / `AUTO` cho backward-compat)* — với `TUF` và `LEGACY`, **toàn bộ request nặng lẫn nhẹ** đều đi thẳng qua máy ở Việt Nam (`~1–15ms`), không đẩy route nhẹ vòng qua Render US:
     - `TUF` → chain `['tuf', 'legacy', 'render']`
     - `LEGACY` → chain `['legacy', 'render']` *(nhường TUF khi chơi game)*
     - `RENDER` → chain `['render']`
   - Endpoint `GET /_router/health`: trả `{ ok, mode, activeNodeResolved, chain, nodes: { tuf, legacy, render } }` với lý do offline rõ ràng (`TIMEOUT`, `HTTP_530`, `HTTP_502`, v.v.) cho từng node.
   - Endpoint `POST /_router/mode`: chấp nhận `'TUF' | 'LEGACY' | 'RENDER'` (cộng backward-compat modes cũ), xác thực `Bearer ROUTER_ADMIN_SECRET`.

2. **Database Control State (`DB_CONTROL_STATE` trong `SumiControlDO`):**
   ```json
   {
     "selectedMode": "LEGACY",
     "effectiveSource": "legacy",
     "activeWriter": "legacy",
     "writerEpoch": 1,
     "syncLock": null,
     "syncEpochApplied": { "legacy": 100, "tuf": 100, "supa": 100 },
     "updatedAt": "2026-12-03T15:55:00.000Z"
   }
   ```
   - `selectedMode`: nút người dùng bấm trên `FuyumiAdmin` (`'LEGACY' | 'TUF' | 'SUPA'`).
   - `effectiveSource`: nguồn thực tế Backend đang dùng ngay lúc này (ví dụ `selectedMode = 'LEGACY'`, nhưng `legacy` tắt và `tuf` sống → `effectiveSource = 'tuf'`).
   - `activeWriter`: nguồn duy nhất đang được phép nhận **ghi (`POST`/`PATCH`/`PUT`/`DELETE`)** kèm `writerEpoch` tăng đơn điệu mỗi lần chuyển quyền.
   - `syncLock`: `{ owner: 'legacy', reason: 'CATCHUP_IN_PROGRESS', startedAt, expiresAt }` *(TTL tối đa 45s phòng crash giữa chừng)*. Khi `syncLock` đang active, toàn bộ client giữ nguyên nguồn tạm (`tuf`/`supa`) cho tới khi Legacy kéo sync xong và gỡ lock.
   - **Failover Policy (`[Engineering Call #1b]`):** Một mình `Render` (US) bị timeout tunnel **không được phép** tự hạ bệ `activeWriter = 'legacy'` toàn cục; chỉ Router health check / `TUF` (cùng LAN + tunnel check xác nhận `LEGACY` không phản hồi) mới được đề nghị chuyển `activeWriter` trong `SumiControlDO`.
   - **Endpoints mới trên `sumi-api-router`:**
     - `GET /_router/db-state`: public read-only (không chứa secret, không trả key), trả `{ selectedMode, effectiveSource, activeWriter, writerEpoch, syncLock, updatedAt }` — backend nodes (`src/config/supabase.js`) và `FuyumiAdmin` poll nhẹ mỗi **10 giây** (cộng force-refresh tức thì khi nhận fan-out từ `/_router/db-mode`).
     - `GET /_router/db-health`: kiểm tra song song 3 DB upstream công khai qua Tunnel/Cloud:
       - `legacy`: `https://supa.thodong.com/health` + probe REST `users?select=user_id&limit=1` (dùng secret `env.SUPABASE_HEALTH_APIKEY`, KHÔNG trả key ra ngoài)
       - `tuf`: `https://tuf-supa.thodong.com/health` + probe REST
       - `supa`: `https://lfvtysacdoadtvskqgkt.supabase.co/rest/v1/users?select=user_id&limit=1`
       Trả `{ ok, status, ms, warnReason }` cho từng nút (vd `"MÁY TẮT / KHÔNG PHẢN HỒI (HTTP 530)"` hoặc `"POSTGRES CHƯA CHẠY (HTTP 503)"`).
     - `POST /_router/db-mode`: xác thực `Bearer ROUTER_ADMIN_SECRET`, cho phép đổi `selectedMode` (`LEGACY` / `TUF` / `SUPA`), báo failover xác nhận (`reportFailover`), cắm/gỡ `syncLock`, hoặc trigger `db-catchup` online.

### 3.2. Fast Data Path & Write Fencing trên `TUF`, `Legacy`, `Render`, `FuyumiAdmin`
Giữ nguyên tốc độ **LAN `1–15ms`** bằng cách tách Control Plane và Data Path:
- **Mapping URL tại mỗi node** *(cấu hình qua `.env`, có mặc định an toàn)*:
  - **Trên Legacy:** `legacy` = `http://127.0.0.1:5435` *(1ms)*; `tuf` = `http://<TUF_LAN_IP>:5435` (fallback `https://tuf-supa.thodong.com`); `supa` = `https://lfvtysacdoadtvskqgkt.supabase.co`.
  - **Trên TUF:** `legacy` = `http://192.168.1.91:5435` *(6ms)* (fallback `https://supa.thodong.com`); `tuf` = `http://127.0.0.1:5435` *(1ms)*; `supa` = `https://lfvtysacdoadtvskqgkt.supabase.co`.
  - **Trên Render:** `legacy` = `https://supa.thodong.com`; `tuf` = `https://tuf-supa.thodong.com`; `supa` = `https://lfvtysacdoadtvskqgkt.supabase.co`.
  - **Trên `FuyumiAdmin.exe`:** Dùng dynamic `fetch` giống `createResilientSupabaseFetch` (trên TUF dùng `tuf=127.0.0.1:5435`, `legacy=192.168.1.91:5435` fallback `supa.thodong.com`, `supa=Cloud`). Bỏ giới hạn bắt buộc `https://` với URL LAN `192.168.*` ở UI.
- **Write Fencing ở `scripts/postgrest_proxy.mjs` (`[Engineering Call #1c]`):**
  - Cả Legacy `:5435` và TUF `:5435` giữ bản sao cache `db-state` (cập nhật mỗi 10s + push). Nếu có bất kỳ node lạc hậu nào gửi lệnh **GHI (`POST`/`PATCH`/`PUT`/`DELETE`)** vào máy đang KHÔNG giữ `activeWriter` (hoặc đang bật `MAINTENANCE_SYNCING`), `postgrest_proxy.mjs` từ chối ngay bằng **`HTTP 503 NOT_ACTIVE_WRITER`** *(trừ header bypass nội bộ của chính Sync Engine `x-sumi-sync-internal`)* → buộc client chuyển thẳng vào đúng `activeWriter` duy nhất, chặn split-brain triệt để.
- **Cách `createResilientSupabaseFetch` chuyển luồng tức thì không cần restart:**
  1. Đọc chuỗi ưu tiên từ `SumiControlDO` qua `selectedMode`: `LEGACY` → `['legacy', 'tuf', 'supa']`; `TUF` → `['tuf', 'supa']`; `SUPA` → `['supa']`. Luôn giữ ghim theo `activeWriter` khi `selectedMode === 'LEGACY'` trong lúc `syncLock` hoặc Legacy chưa hoàn tất catch-up.
  2. Gặp lỗi mạng / timeout (`2500ms`) / `502`/`503`/`52x`: chuyển ngay sang hop kế tiếp trong chuỗi; đồng thời nếu đang ở `TUF` hoặc Router health check xác nhận `LEGACY` offline, cập nhật `activeWriter` mới lên `SumiControlDO`.

### 3.3. Trigger-Based Instant-Mirror + 30s Delta Sync Engine (`LEGACY ↔ TUF ↔ SUPA`)
Qua kiểm tra thực tế cả 59 bảng trong `output/supabase_full_backup.sql`: **59/59 bảng đều có Primary Key** (49 PK đơn, 10 PK phức hợp, 31 FK cha→con không có chu trình, 16 `BIGSERIAL` sequences).

1. **Schema & Authoritative Policy (`Hướng A — User Confirmed`):**
   - Giữ nguyên toàn bộ 16 sequence `INCREMENT BY 1`.
   - Cài đặt trên cả 3 DB (`LEGACY`, `TUF`, `SUPA Cloud`): bảng `public.sumi_sync_state`, `public.sumi_sync_log`, trigger `fn_sumi_capture_sync_change()` (trên 59 bảng gameplay, bỏ qua khi `current_setting('sumi.sync_applying', true) = '1'`), cùng 2 RPC `rpc_sumi_sync_apply(p_changes jsonb, p_sequences jsonb)` *(chạy 1 transaction: `UPSERT` cha→con, `DELETE` con→cha, `setval(..., GREATEST(...))`)* và `rpc_sumi_sync_pull(p_after_seq, p_limit)`.
   - **Quy tắc xử lý đuôi lệch khi sập điện đột ngột (Hướng A):** Nếu Legacy tắt đột ngột giữa tích tắc chưa kịp đẩy ra ngoài mà `TUF`/`SUPA` đã lên làm `activeWriter` phát sinh giao dịch mới, khi Legacy bật lại, **nguồn vừa chạy thay (`TUF`/`SUPA`) là chuẩn tuyệt đối**: Legacy ghi nhận watermark cuối đã từng sync trước đó (`lastCleanSyncedSeq`), tạm gỡ/rollback các dòng Legacy tự phát sinh sau mốc đó nếu xung đột PK/unique trước khi áp dụng toàn bộ delta mới từ `TUF`/`SUPA`.

2. **Chế độ Instant-Mirror + Quét 30s (`Cách A — User Confirmed` & `[Engineering Call #3a]`):**
   - `dbSyncService.js` chạy nền trên **bất kỳ node nội bộ nào đang giữ `activeWriter`** (bình thường là **Legacy** đẩy `→ TUF & SUPA`; khi Legacy tắt và **TUF** lên `activeWriter`, **TUF** cũng chạy luôn để đẩy `→ SUPA` không bỏ trống phiên!).
   - **Instant Async Mirror (`0ms` chờ với Discord):** Ngay sau khi `postgrest_proxy.mjs` vừa hoàn tất 1 lệnh **GHI (`POST`/`PATCH`/`PUT`/`DELETE` thành công)** vào `activeWriter` local, nó kích hoạt `scheduleImmediateMirror()` (debounce gom nhẹ `50ms` để gộp chuỗi lệnh liên tiếp rồi bắn ngay qua LAN `~10ms` tới node kia & ngầm ra `SUPA Cloud` `~300ms` — **không block response của Discord**!).
   - **Vòng quét an toàn 30 giây:** Song song vẫn chạy bộ đếm 30s lấy mọi thay đổi `seq > syncedSeq[target]` chưa tới được đích (ví dụ lúc rớt mạng tạm thời), gộp trùng theo `(table_name, pk_json)` trong batch, cập nhật `sumi_sync_state`, và tự dọn log cũ quá `7 ngày` / `50.000` dòng.
   - **Nút `"Sync Ngay Lập Tức"` + Shutdown Hook:** Cung cấp API `POST /api/admin/db-sync-now` để Fuyumi bấm 1 nút trên `FuyumiAdmin` đẩy sạch 100% trước khi tắt máy có chủ đích → `0 giây` mất dữ liệu.

3. **Catch-up Gate khi Legacy Bật Lại HOẶC Chuyển Tay Về Legacy (`[Engineering Call #3b]`):**
   - Áp dụng thống nhất cả 2 tình huống: (a) Legacy vừa khởi động Windows (`postgrest_proxy.mjs` boot ở mode `MAINTENANCE_SYNCING` trả `503 LEGACY_SYNC_IN_PROGRESS`), và (b) Legacy đang bật sẵn nhưng người dùng bấm từ `TUF`/`SUPA` về `LEGACY` trên `FuyumiAdmin` (`POST /api/admin/db-catchup` tạm chuyển `postgrest_proxy.mjs` sang `MAINTENANCE_SYNCING`):
     1) Gọi `SumiControlDO` cắm `syncLock = LEGACY_CATCHUP` (các node khác tiếp tục đọc/ghi trên `activeWriter` hiện tại không gián đoạn!).
     2) Kiểm tra lịch sử ghi mới từ `TUF` (nếu online) & `SUPA Cloud` sau mốc cuối của Legacy, xử lý đuôi lệch (nếu từng sập điện đột ngột theo Hướng A), nạp sạch toàn bộ delta mới vào `LEGACY` qua `rpc_sumi_sync_apply` + `setval`.
     3) Đẩy watermark đồng bộ mới nhất ra lại `TUF`/`SUPA`, mở khóa `MAINTENANCE_SYNCING = false`, set `activeWriter = 'legacy'`, `effectiveSource = 'legacy'` trên `SumiControlDO`, và fan-out đánh thức `TUF` & `Render` chuyển hết lưu lượng quay lại **`LEGACY`**.

### 3.4. Giao diện Mới trong `FuyumiAdmin.exe` (Tab `Bảo Mật & Kết Nối`)
Thay 2 card cũ rời rạc bằng **2 Bảng Điều Khiển Đồng Nhất** đặt cạnh nhau/nối tiếp rõ ràng:

```text
+-------------------------------------------------------------------+
| 1. DIEU KHIEN BACKEND (RENDER ROUTER)        [Dang chon: TUF]     |
| ----------------------------------------------------------------- |
|  Uu tien: TUF -> LEGACY -> RENDER       [Lam moi ping]            |
|                                                                   |
|  ( XANH ) [ TUF (Nha) ]    ( Xam ) [ LEGACY i3 ]   ( Xam ) [RENDER]|
|                                                                   |
|  BANG CHECK PHAN HOI BACKEND:                                     |
|   * TUF (Nha)    : [OK 18ms]  sha=e3c6546  (Dang nhan traffic)    |
|   ! LEGACY (i3)  : [CANH BAO: MAY TAT / KHONG PHAN HOI - HTTP 530]|
|   * RENDER (US)  : [OK 240ms] (Du phong san sang)                 |
|  => Luong thuc te: TUF (Tu dong bo qua LEGACY bi tat)             |
+-------------------------------------------------------------------+

+-------------------------------------------------------------------+
| 2. DIEU KHIEN DATABASE (SUPA ROUTER & SYNC)   [Dang chon: LEGACY] |
| ----------------------------------------------------------------- |
|  Uu tien: LEGACY -> TUF -> SUPA   [Instant + 30s]  [Sync Ngay]    |
|                                                                   |
|  ( XANH ) [ LEGACY ]       ( Xam ) [ TUF DB ]      ( Xam ) [ SUPA ]|
|                                                                   |
|  BANG CHECK PHAN HOI DATABASE:                                    |
|   ! LEGACY DB    : [CANH BAO: MAY TAT / KHONG PHAN HOI - HTTP 530]|
|   * TUF DB       : [OK 12ms]  <-- DANG CHAY THAY LEGACY (Active)  |
|   * SUPA Cloud   : [OK 290ms] (Ban du phong - Sync epoch #104)    |
|  => Canh bao tu dong: Legacy khong phan hoi, he thong da tu       |
|     chuyen sang TUF DB va se tu sync nguoc khi Legacy bat lai!    |
+-------------------------------------------------------------------+
```
*(Kèm thanh giới hạn CPU/RAM TUF hiện tại giữ nguyên bên dưới và nút **`Sync Ngay`** để đẩy sạch dữ liệu ra cả TUF & SUPA trước khi chủ động tắt máy Legacy → `0 giây` mất dữ liệu.)*

- **Tự động Refresh & Phản hồi tức thì:** Mở tab `Bảo Mật & Kết Nối` tự poll `/api/admin/router-health` + `/api/admin/db-health` mỗi **5 giây** (khi đang mở tab đó) + ngay sau mỗi lần bấm nút, hiển thị chính xác node đang chọn (nút màu xanh lá), node thực tế đang gánh sau failover, ping `ms`, và banner cảnh báo đỏ nổi bật nếu bất kỳ máy nào tắt/không phản hồi.
- **Tích hợp ngay với toàn app `FuyumiAdmin.exe`:** Sửa `getSupabase()` trong `fuyumi-admin/src/index.cjs` để luôn dùng dynamic failover URL (`LEGACY → TUF → SUPA` theo nút đang chọn) giống Backend thay vì cố định 1 URL trong vault! (Các tính năng trong `FuyumiAdmin` tự nhảy nguồn theo nút bạn vừa bấm.)

---

## 4. What Is Left to the Builder
- Khảo sát và xử lý an toàn gộp trùng batch theo `(table_name, pk_json)` trong `sumi_sync_log`, đồng thời đặt `new_sqlite_classes = ["SumiControlDO"]` trong `cloudflare/sumi-api-router/wrangler.toml`.
- Tạo script `scripts/setup_tuf_local_supa.ps1` (hoặc tham số `-NodeRole TUF` tái sử dụng `setup_legacy_local_supa.ps1`) cài PostgreSQL 16.6 + PostgREST v16.6 + Windows Service `SuMi-PostgreSQL` + Task `SuMi-LocalSupa` lên TUF và hướng dẫn 1 bước thêm route `tuf-supa.thodong.com → http://127.0.0.1:5435` trên Tunnel `sumi-tuf`.
- Viết migration SQL `scripts/migrate_v2_2_sync_triggers.mjs` cài `sumi_sync_state`, `sumi_sync_log`, trigger 59 bảng, `rpc_sumi_sync_apply`, `rpc_sumi_sync_pull` lên cả 3 DB (`LEGACY`, `TUF`, `SUPA Cloud`).
- Tự động test toàn diện cả unit tests (failover, instant-mirror + 30s delta + delete + sequence bump + write fencing + startup lock + UI XSS/button states) lẫn build lại `dist/FuyumiAdmin.exe` sạch sẽ.
