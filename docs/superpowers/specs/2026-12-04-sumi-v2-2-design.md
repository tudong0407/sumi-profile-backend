# Bản Thiết Kế Kỹ Thuật Toàn Diện — SuMi Ver 2.2

> **Trạng thái:** Bản thiết kế tổng thể (Master Design Spec) • Đã hoàn tất kiểm duyệt **Builder Check** • Tiến hành **Phase 0 (Xuất PDF Prompt Đồ Họa 79 Assets)** gửi Tiểu thư Fuyumi trước, sau đó chờ phê duyệt để lập kế hoạch (`writing-plans`) & triển khai lần lượt **5 Đợt (`subagent-driven-development`)**.
> **Kho mã nguồn chính:** `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\sumi-profile-backend` (`main` @ `4a77c26`)
> **Hệ thống liên quan:** Cloudflare Worker `sumi-api-router` (`api.thodong.com`), Web Wiki `sumi-wiki` (`wiki.thodong.com`), BotGhost (`Nhiễm Nhiễm` `916469360401453067`), 3-Way PostgreSQL (`Legacy` ↔ `TUF` ↔ `Cloud Supa`).

---

## 1. Mục Đích, Tầm Nhìn & Lý Do (Intent & Why)

Bản cập nhật **SuMi Ver 2.2** giải quyết triệt để **4 nút thắt thực chiến lớn nhất** sau khi chuyển hạ tầng về Local TUF & Legacy, đồng thời mở rộng chiều sâu gameplay trung-hậu kỳ:
1. **Hạ tầng & Tốc độ (`< 2.0s` toàn hệ thống):** Hiện nhiều lệnh chủ lực (`/battle`, `/bet`, `/profile`, `/dungeon`...) vẫn trễ `5–6s` do >40 lệnh BotGhost + `PUBLIC_BASE_URL` vẫn trỏ về Render Mỹ (`onrender.com`), Worker Router chưa cache RAM trạng thái `SumiControlDO`, `/bet` chạy đồng bộ tới `960` trận Monte Carlo đầu phiên mới, `/battle` gọi `17–23` chặng DB tuần tự kèm chuỗi `wait 2s`, TUF timeout mạng LAN `2.5s` mỗi `15s` khi mang ra ngoài, và đồng bộ `Legacy ↔ TUF/SUPA` kẹt lỗi `23505`.
2. **Bảo mật & Công bằng Kinh tế:** Khóa chặt `13` lỗ hổng/exploit thực chiến (đua song song `Double-Spend`, rửa đồ Shop Ngày/`/explorer`, tráo Pet `/quanli`, lách thuế Ví Bé `1 LT`, đánh vây `/bet` 2 nick, `/autoroll` không tự dừng, v.v.).
3. **Web Wiki `100%` & Kết nối Người chơi:** Biến `https://wiki.thodong.com` thành cẩm nang tra cứu chuẩn xác 100% mọi lệnh, từng nút bấm, từng bảng DB lưu trữ, sửa sai lệch 2 mùa ở `/quanli/`, và mở cổng **Đăng nhập Discord OAuth2 (100% Chỉ Đọc)** để mỗi người chơi soi kho, Đồ Giám `% Index`, tình trạng Farm/Lò/Quán & Bể Cá ngay trên Web.
4. **Mở rộng Endgame, Sưu tầm & Chủ động:** Đền bù công bằng cho người chơi cũ bằng lò **« Dung Luyện Độc Nhất »** (không dùng thanh Pity, hỗ trợ `Thẻ Tẩy Trần Dung Luyện` `30.000 LT`), kéo Tháp Đơn lên **`F1000`** (build cố định khắc chế), mở **« Tam Thú Thần Tháp »** (`F1–F300` đem cả 3 Linh Thú của bản thân đánh cùng lúc), nâng cấp **`/quanli` Chủ Động**, ra mắt **Câu Cá (`/cauca`)** liên thông kinh tế, và mở đấu trường Roguelike **30 Ải `/Tournament`** (Solo hoặc Party `1–3` người, đội hình ảo cô lập 100%).

---

## 2. Mục Tiêu, Phi Mục Tiêu & Cấm Kỵ (Goals, Non-Goals & Anti-Goals)

### 2.1. Mục Tiêu (Goals)
- **Tốc độ:** Mọi lệnh Discord chạy qua TUF và Legacy đạt thời gian phản hồi thực tế **`< 2.0s`** (`0.85s – 1.65s`).
- **Độ tin cậy Sync & An toàn dữ liệu:** `0` lỗi kẹt `23505` trên luồng đồng bộ 3 chiều `Legacy ↔ TUF ↔ Cloud Supa`; `0` lỗ hổng nhân đôi tiền/tài sản/lách thuế còn mở.
- **Độ phủ Wiki:** `100%` lệnh thực tế (`53+` lệnh) có Modal/Drawer chi tiết từng nút bấm, tham số, giới hạn và nơi lưu trữ; trang `/quanli/` đồng bộ chính xác `100%` mùa & xu hướng tuần của bot; `/me/` đăng nhập Discord ổn định, zero ghi DB.
- **Cấu trúc phát hành:** Bắt đầu bằng **Phase 0 (Xuất PDF Prompt Đồ Họa 79 Assets)** để tạo ảnh song song, sau đó tách rõ thành **5 Đợt nối tiếp** bằng quy trình `subagent-driven-development`, mỗi đợt xong có kiểm thử tự động, kiểm duyệt chéo và triển khai độc lập sạch sẽ.

### 2.2. Phi Mục Tiêu (Non-Goals)
- **KHÔNG** thay thế BotGhost Gateway bằng một bot `discord.js` độc lập để tránh xung đột đăng ký global slash command và đụng độ xử lý sự kiện kép (Option bot riêng được loại bỏ; tối ưu BotGhost + Worker + Backend đã đạt `0.85s – 1.65s`).
- **KHÔNG** tạo thanh Pity hay bộ đếm đảm bảo cho đồ Độc Nhất; giữ tỉ lệ rớt tự nhiên `0.03%` (chỉ vá lỗi Luck làm giảm EV Độc Nhất).
- **KHÔNG** cho phép người chơi tự chọn đích danh `Thần Thức` hay `Thần Cảnh` trong Dung Luyện Độc Nhất (chỉ cho chọn **Linh Thú** hoặc **Vạn Bảo Ngẫu Nhiên** gồm Pháp Bảo + Lãnh Địa/Thức/Cảnh).
- **KHÔNG** cho phép Web Wiki `/me/` thực hiện bất kỳ thao tác ghi/sửa/mua/thu hoạch nào (tuân thủ `100% Read-Only` để triệt tiêu nguy cơ lộ phiên hoặc CSRF).

### 2.3. Cấm Kỵ Tuyệt Đối (Anti-Goals — Coi như thất bại dù chạy được)
- Đồ ảo/tạm của `/Tournament` bị rò rỉ sang `/info`, `/inv`, `/linhthu`, `/phapbao`, `/linhvuc`, hoặc hiện danh hiệu sở hữu Độc Nhất toàn server.
- Phôi Thần Thoại mua rẻ từ Shop Ngày (`5.440–7.360 LT`) hoặc nhặt xác `/explorer` bị mang đi rửa thành đồ Độc Nhất 1-chủ qua Dung Luyện.
- Câu Cá (`/cauca`) trở thành máy in Linh Thạch mặt gây lạm phát kinh tế server.
- Tháp 3 Linh Thú làm hỏng hoặc ghi đè `Bộ 1/2/3` trong `/inv` & `/testbuild`, hoặc cho phép nhân bản Pet/Pháp Bảo Khắc Ấn `S` thông qua `quantity > 1`.
- Tiết lộ thông số bí mật `45%/55%` của Minigames lên Wiki, `/updates` hay `AI Mention`.
- Xuất hiện ký tự Unicode pictograph Emoji (`\u{1F300}-\u{1FAFF}`, `\u{2600}-\u{27BF}`) làm gãy `build_sumi_wiki.mjs` hoặc BotGhost V2.

---

## 3. Ràng Buộc Toàn Cục (Global Constraints)

1. **Đồng bộ PostgreSQL 3 Nút (v2.2 Trigger Sync):** Mọi bảng PostgreSQL mới sinh ra ở Đợt 1–5 **BẮT BUỘC** có `PRIMARY KEY` tường minh và phải chạy `node scripts/migrate_v2_2_sync_triggers.mjs --apply` lên đủ cả 3 nút (`legacy`, `tuf`, `supa`) để gắn `trg_sumi_sync_capture` và cập nhật thứ tự Kahn FK.
2. **Kiểm định Chiến đấu (`Combat Integrity`):** Mọi thay đổi liên quan `PET_CATALOG`, `EQUIPMENT_CATALOG`, `battleEngine/*` bắt buộc vượt qua **`node --test tests/tier1-features/hax-full-integrity.test.js` (0 lỗi)** trước khi commit/deploy.
3. **Đồng bộ Asset & Wiki Parity:** Mọi cập nhật ảnh hoặc file trong `sumi-wiki/` bắt buộc chạy `npm run sync:assets` (`scripts/sync_discord_and_wiki.mjs`) để đồng bộ R2 `cdn.thodong.com` + Pages `wiki.thodong.com` và kiểm tra HTTP `200`. (Chú ý sửa JS/CSS nguồn tại `scripts/wiki_templates/*`, không sửa tay trực tiếp file bị ghi đè trong `sumi-wiki/`).
4. **Ràng buộc BotGhost & Discord Embed:**
   - `matches_pattern <= 500` ký tự, không chứa `{m,n}`, hợp lệ `new RegExp(s.trim(), 'i')`, `setSelected(stringIdOrNull)`, `validateSave() === true`, `No problems`, `builderSaveRequired === false`, kiểm tra decompress `lz-string` sau khi lưu.
   - Bố cục Embed: các dòng chính nằm sát lề với `• **...**`, chỉ thụt 1 cấp `\u00A0\u00A0↳` cho chi tiết con trực thuộc.
   - Giới hạn Components V2: `<= 40` components/message, nhánh `ephemeral: true` luôn dùng `target: { reply: true }` (không gắn `editId`), nút mở Modal dùng `showReplies: 'show'`, nút cập nhật tại chỗ dùng `showReplies: 'hide'`.
5. **Nguyên tắc Hậu kiểm 2 Nút:** Sau mỗi đợt push `main`, luôn cập nhật Handoff (`Handoff_BotGhost_DiscordSuMi.md`) và kèm lệnh cập nhật/restart chuẩn cho cả **TUF** (`pm2 restart sumi-tuf`) và **Legacy**.

---

## 4. Các Phương Án Kiến Trúc Đã Cân Nhắc & Lựa Chọn (Approaches)

### 4.1. Tối ưu tốc độ `< 2.0s`
- **Phương án được chọn:** **Quét URL BotGhost sang `api.thodong.com` + Cache RAM `5s` ở Cloudflare Worker + Edge Image Cache (`caches.default`) + Rút gọn DB/CPU Backend.**
  - *Đánh đổi:* Vẫn chịu trễ vật lý 1 vòng `VN ↔ BotGhost US ↔ VN` (~`0.85s–1.65s`), nhưng giữ nguyên 100% hạ tầng BotGhost ổn định, không xung đột slash command và đạt chắc chắn `< 2.0s`.
- **Phương án bị loại:** Chạy thêm bot `discord.js` trực tiếp tại Việt Nam (`0.3s–0.6s`) — loại bỏ vì xung đột quyền sở hữu global slash schema với BotGhost và dễ gây kẹt double-response.

### 4.2. Cơ chế Độc Nhất cho người chơi cũ
- **Phương án được chọn:** **Dung Luyện Độc Nhất thuần túy (`20` phôi Thần Thoại Gacha + `25.000 LT`, hồi chiêu `7 ngày`, kèm `Thẻ Tẩy Trần Dung Luyện` `30.000 LT`), chia 2 cửa `[Dung Luyện Linh Thú]` vs `[Dung Luyện Vạn Bảo (Ngẫu Nhiên)]`.**
  - *Lý do & Đánh đổi:* Theo quyết định trực tiếp của bạn — không thêm thanh Pity để giữ giá trị sưu tầm gốc của đồ Độc Nhất, giải quyết ngay bài toán người cũ ôm nhiều phôi đen đủi, chặn triệt để nạn rửa đồ Shop Ngày và bảo vệ bể `Thần Thức` (`10`) / `Thần Cảnh` (`12`) đang khan hiếm.
- **Phương án bị loại:** Thanh Hard Pity `2.100` lượt hoặc cho phép đổi từ Đá Chân Thần (`evo_crystal` phát miễn phí trong Tháp).

### 4.3. Đội hình Tháp 3 Linh Thú
- **Phương án được chọn:** **Bảng đội hình độc lập `public.user_team_tower` (kèm nút 1-Click Tự Xếp Tối Ưu & Chép Từ Bộ 1•2•3).**
  - *Lý do & Đánh đổi:* Bảo toàn tính năng lưu 3 build khác nhau cho cùng 1 Pet Chính ở `/inv` và `/testbuild`, tránh kích hoạt nhầm logic đổi Pet Chính của `/quanli`, đồng thời siết chặt 3 `pet_type` + 9 `item_id` hoàn toàn khác nhau.
- **Phương án bị loại:** Ép `Bộ 1 + Bộ 2 + Bộ 3` của `/inv` làm 3 slot đánh Tháp.

### 4.4. Cơ chế Câu Cá `/cauca` & Tiến độ `/Tournament` 30 Ải
- **`/cauca`:** Chọn **2 bước đọc phao chiến thuật** (`[Quăng Cần]` → `[Giật Mạnh] / [Thả Dây] / [Thu Đều]`) + Ngư Lung 6h cho người bận + Mini-Battle Thủy Quái; loại bỏ mô hình kéo căng dây 4 nhịp mỗi con cá để tránh phình cây BotGhost (`> 500 els`) và mỏi tay khi câu `15` lượt/ngày.
- **`/Tournament` 30 Ải:** Chọn **Fast Simulation cho các ải thường (`*1..*4`, trả kết quả `< 0.4s` + mở ngay 3 Thẻ Cơ Duyên) và Full Canvas Battle Card + Web Log cho các ải Trùm Chương (`5, 10, 15, 20, 25, 30`)**; loại bỏ việc render 30 tấm ảnh tuần tự làm mỗi lần đi giải kéo dài 25–30 phút.

---

## 5. Thiết Kế Chi Tiết Theo Phase 0 & 5 Đợt Triển Khai

### ĐỢT 0 (PHASE 0) — Xuất Trọn Bộ Hồ Sơ & PDF Prompt Đồ Họa (`79` Assets)

- **Mục tiêu:** Xuất hoàn chỉnh bộ Prompt tạo ảnh Ver 2.2 cho Đợt 3, Đợt 4 và Đợt 5 **trước khi bắt đầu code Đợt 1**, giúp Tiểu thư Fuyumi chủ động sinh ảnh song song mà không làm nghẽn tiến độ lập trình.
- **Công cụ & Đầu ra (`scripts/generate_v2_2_prompts_pdf.mjs`):**
  1. Xuất `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\handoff_docs\SuMi_Ver_2_2_Master_Art_Prompts.pdf` (và bản sao trong thư mục Artifact hội thoại) qua Headless Edge (`--headless=new`), kèm file roster máy đọc được `C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\handoff_docs\SuMi_Ver_2_2_Asset_Roster.json`.
  2. Tự động kiểm tra **`0` trùng lặp khóa (`uid`)** với `src/config/custom_emojis.json` (`1.354` emoji hiện tại) và toàn bộ `PET_BY_TYPE`, `EQUIPMENT_CATALOG`, `DOMAIN_CATALOG`, `AVATAR_FRAMES` trong `src/data/catalog.js`.
  3. Toàn bộ **`79` Assets** tuân thủ tuyệt đối chuẩn **Tu Tiên Hiện Đại AAA (`Handoff 0G.1–0G.10`)**: nền `#000000` đặc kèm `12%` lề trống 4 cạnh, thẻ dọc `2:3` Baroque có ruy-băng `"UNIQUE FORGE RESET"` cho `unique_forge_reset_card`, 2 khung Avatar rỗng tâm `70%`, `4 Nữ / 2 Nam-Quái` tư thế độc lập + bàn tay hài hòa tự nhiên cho `6` Boss Thủy Quái, và `3` Banner `16:9` không người không chữ.
  4. **Cơ chế dự phòng tiến độ:** Nếu code Đợt 3–5 hoàn thành trước khi ảnh custom kịp nhập về, hệ thống dùng sẵn placeholder SVG/WebP sạch chuẩn kích thước để test tự động thông suốt, sau đó cài ảnh thật qua `npm run sync:assets` (cả R2 `cdn.thodong.com`, Discord App Emojis và `wiki.thodong.com`).

---

### ĐỢT 1 — Tốc Độ `< 2.0s`, Vá Đồng Bộ DB `23505` & Khóa 13 Lỗ Hổng Hệ Thống

#### 1.1. Tối ưu mạng, Cloudflare Worker & BotGhost (`Target < 2.0s`)
1. **BotGhost Global Sweep (`scripts/deploy_v2_2_speed_sweep.mjs`):**
   - Quét CDP trên toàn bộ ~45 lệnh/sự kiện BotGhost (`/battle`, `/bet`, `/profile`, `/rank`, `/dungeon`, `/roll`, `/pet`, `/explorer`, `/linhmach`, `/farm`, `/nhiemvu`, `/party`, `/shop`, `/upgrade`, `/enchant`, `/luyendan`, `/dothach`, v.v.): đổi mọi `https://sumi-profile-backend.onrender.com` $\rightarrow$ `https://api.thodong.com`.
   - Loại bỏ chuỗi `wait_action: 2s` × `2..5` khung hình trên `/battle` (hiển thị thẳng Thẻ Kết Quả Cuối kèm nút `[Xem Nhật Ký Trận Đấu]` chứa Web Battle Log); giữ 1 `ack` tức thì `< 300ms` ở `/battle` & chèn `ack` cho `/dungeon` (chặn rủi ro quá hạn token `3s`).
   - Điều chỉnh `/profile` & `/rank`: thay `&t={time_now_unix}` thành bucket theo `30s` hoặc `cardHash` để tận dụng Discord Media Proxy cache.
2. **Backend URLs & CDN Parity:**
   - Sửa `PUBLIC_BASE_URL` mặc định ở `src/data/catalog.js:99`, **xóa URL hardcode** trong `src/services/betService.js:32` và `src/services/dungeonService.js:34` để dùng chung `PUBLIC_BASE_URL` (`https://api.thodong.com`).
   - Đặt `ENABLE_R2_CDN=true` mặc định khi cấu hình hoặc bật trong `.env` TUF/Legacy/Render; thay các link tĩnh `lfvtysacdoadtvskqgkt.supabase.co/storage/v1/...` ở `src/server.js:4017`, `src/services/updateGateService.js:161-162`, `src/data/v19DungeonCatalog.js:3`, `src/services/teaHouseService.js:34-35` sang `https://cdn.thodong.com/...`.
3. **Cloudflare Worker (`cloudflare/sumi-api-router/routerCore.js`):**
   - **Isolate Mode Cache (`5.000ms` TTL):** Lưu cache `{ mode, explicit, expiresAt }` ngay trong module memory của Worker để `resolveCurrentRoutingMode` **không** gọi RPC sang `SumiControlDO` trên từng request thường (`0ms` thay vì `+170–540ms`); xóa cache ngay khi `POST /_router/mode`, luôn đọc fresh ở `/_router/health`.
   - **Edge Image Cache (`caches.default`):** Với `GET` ảnh động ổn định theo phiên/ID (`/api/bet/card/*`, `/api/battle/report/:battleId*.webp`, `/api/vein/battle/:battleId.webp`, `/api/dungeon/boss-preview/*`), đặt `Cache-Control: public, max-age=180` và cache trên Edge để Discord Media Proxy tải lại ở `< 30ms` thay vì xuyên Tunnel về VN thêm 1 lượt.
4. **Thông tuyến Local DB trên TUF & Legacy (`src/config/supabase.js`, `scripts/postgrest_proxy.mjs`, `scripts/setup_legacy_local_supa.ps1`):**
   - **Smart Subnet Check trên TUF:** Kiểm tra `os.networkInterfaces()` khi resolve `DB_URL_LEGACY` (`192.168.1.91:5435`). Nếu TUF không có IPv4 thuộc subnet `192.168.1.0/24` (VD đang cắm Wi-Fi ngoài `172.16.x.x`), bỏ qua luôn hop LAN trong `0ms` để đi thẳng fallback HTTPS `supa.thodong.com` (chấm dứt stall `2.500ms` mỗi `15s`!). Re-check khi có thay đổi interface mạng hoặc mỗi `60s`.
   - **Xóa Self-Hairpin trên Legacy:** Đặt `DB_URL_LEGACY_FALLBACK=''` (trống) trên node Legacy để không tự loop qua Cloudflare quay lại chính mình; đặt `DISABLE_PROXY_SYNC_LOOPS=1` cho tiến trình proxy khi `server.js` đang đảm nhận sync loop (chống chạy trùng 2 vòng sync trên cùng máy).
5. **Rút gọn Waterfall & Tiền xử lý (`/bet`, `/battle`, `/quanli`, `/profile`):**
   - **`/bet` (`src/services/betService.js`):** Dùng `simulateBattleFast()` (`battleService.js:2337`) thay cho full `simulateBattle()` trong `getBalancedBetMatchup`; chạy timer nền trước **15 giây** trước khi sang `epoch + 1` để tính trước `bet_rounds` và **render sẵn cả 2 ảnh WebP** (`betting` & `fighting`) vào RAM cache; bỏ `?t=${Math.floor(nowMs() / 10000)}` gây phá cache mỗi 10s (chỉ dùng `?p=${phase}`). Khi người chơi gọi `/api/bet/hub`, Backend trả về trong **`< 20ms`**.
   - **`/battle` (`src/services/battleEngine/battleService.js`):** Gộp chuỗi `17–23` RTT tuần tự thành **`2` chặng song song (`Promise.all`)**: Chặng 1 nạp đủ dữ liệu Attacker + Defender (kèm `explorer` busy check dùng chung từ 1 query, tái sử dụng cho `statsCompiler` không gọi `reconcileOrphanExploringPets` 2 lần); Chặng 2 áp thưởng/quest/bond bằng 1 RPC hoặc `Promise.all`; **await pre-render khung ảnh Final (`~40–70ms` local CPU)** ngay trước khi trả JSON để khi Discord Media Proxy chạm tới là có sẵn Buffer trong RAM.
   - **`/quanli` (`src/services/quanliService.js`):** Song song hóa `user_shops.update(...)` trong `settleUserShopsLazy` bằng `Promise.all` thay vì vòng `for await`.
   - **`/profile` (`canvas_render`):** Tinh chỉnh cấu hình mặc định/live target `profile` lên `scale: 1.5` (`1500×750`), `webpQuality: 82` (`~65 KB`, nét chuẩn trên Discord Desktop/Mobile, giảm `65%` thời gian nén & tải ảnh).

#### 1.2. Vá triệt để lỗi Sync 3 Chiều `23505` (`migrate_v2_2_sync_triggers.mjs` & `dbSyncService.js`)
1. Xóa index trùng trên DB thật: `DROP INDEX IF EXISTS public.uq_explorer_active_user;` (giữ `uq_explorer_active_per_user`).
2. Mở rộng `introspectSchemaMetaFromDb` thu thập toàn bộ ràng buộc `UNIQUE` phụ (`contype = 'u'`) và Partial Unique Index (`pg_index WHERE indisunique AND NOT indisprimary`) cho 59 bảng.
3. Nâng cấp khối `EXCEPTION WHEN unique_violation` trong `rpc_sumi_sync_apply` (bật cho **mọi bảng có unique phụ/partial**, không khóa sau điều kiện `v_has_table_deletes`):
   - *Bước 1:* Đẩy các lệnh `DELETE` chưa chạy trong cùng batch cho bảng đó.
   - *Bước 2:* Đẩy trước các lệnh `UPDATE` sau đó trong `v_changes` cho bảng đó (`ord > v_item_ord`, đánh dấu `v_applied_upsert_ords` để vòng lặp chính bỏ qua không chạy lại) — xử lý trọn vẹn các cặp đổi chỗ (`old -> claimed / is_equipped=false / equipped_slot=null / shop_type=...`).
   - *Bước 3:* Nếu vẫn còn `unique_violation` do bản ghi cũ lệch/squat trên DB đích (`pk <> v_pk`), trung hòa trạng thái partial (`status = 'claimed'`, `is_equipped = false`, `equipped_slot = NULL`) hoặc xóa dòng trùng khóa tự nhiên cũ có `pk <> v_pk` rồi thử upsert lại đúng 1 lần.
4. Sửa `deduplicateSyncChanges` (`src/services/dbSyncService.js`): không gộp `D -> I` cùng PK mà làm mất dấu `D` trung gian (`user_shop_staff`, `party_members`); giữ `sortSeq = firstVacateSeq` khi bản ghi nhả slot unique rồi bị update tiếp trong cùng batch.
5. Bảo toàn `created_at` gốc và danh tính `(origin_node, origin_seq)` khi `TUF → SUPA` ghi log (`p_record_log = true`) để độ trễ WAN hoặc lệch đồng hồ Windows không làm đảo thứ tự replay khi `Legacy` kéo bù.
6. Bổ sung đủ 5 bảng có Partial Unique Index (`explorer_expeditions`, `user_domains`, `user_roles`, `user_pets`, `user_pet_items`) vào `SECONDARY_UNIQUE_COLS_BY_TABLE`.

#### 1.3. Khóa sạch 13 Lỗ Hổng Bảo Mật & Kinh Tế
1. **Mutex người dùng toàn cục (`src/utils/userMutex.js`) + Atomic Balance/Inventory SQL RPCs:** Tạo `withGlobalUserLock(userId, fn)` (hỗ trợ khóa nhiều người theo thứ tự ID tăng dần cho `/tangqua`, PvP tránh deadlock) thay thế toàn bộ `13` lock map rời rạc; bổ sung `rpc_adjust_user_lt(p_user_id, p_delta)` và `rpc_adjust_inventory_qty(p_user_id, p_item_id, p_delta)` chống tuyệt đối Race Condition `Double-Spend`.
2. **Bọc khóa cho `/upgrade` & `/equip`:** Đưa `upgradePet`, `executePetUpgrade` và `equipTarget` (`title_rename_card`, `equipped_slot`) vào `withGlobalUserLock`.
3. **Sửa `rollGacha` & `autoRollGacha` (`economyService.js`):**
   - Gắn `rarity_key` và `is_unique` cho mọi phần tử `results[]` của `rollGacha`; `countLiveUnownedUnique` truy vấn quyền sở hữu **toàn server** (không lọc `.eq('user_id', cleanId)`); cập nhật `estBatchLt` theo giá `720/810 × 1.05` và trừ phụ phí 5% **bên trong lock**; map đúng các `autosellPreset` dạng chuỗi.
   - **Tách Độc Nhất khỏi Pity 350 reset sớm:** Đảm bảo buff `%Luck` chỉ tăng tỉ lệ Thần Thoại thường, **không** làm giảm xác suất Độc Nhất hiệu dụng mỗi lượt roll (`uniqueChance` đánh giá độc lập `0.03%`, cộng bù xác suất Pity cố định không bị reset mất bởi Luck).
   - **Chống mất đồ khi đụng `23505` Độc Nhất (`specialShopService.js` & `economyService.js`):** Thử lại tối đa 3 lần từ `availUniques` còn lại; nếu bể thật sự cạn, hoàn trả nguyên vẹn thẻ/tài nguyên (hoặc fallback theo luật `/roll` khi bể trống) thay vì trừ mất `unique_selector_card`!
4. **Khóa 3 lỗi `/quanli` (`quanliService.js`):**
   - Bổ sung cột `grace_free_lt` trên `user_pets`: nạp tiền chỉ mở miễn phí 10 phút cho đúng lượng vừa nạp (không mở khóa cho toàn bộ số dư cũ chỉ với `1 LT`).
   - Gọi `settleUserShopsLazy` **bên trong** `onActivePetOrPowerChanged` trước khi đổi Pet Chính (chặn trò treo Pet Phàm 23.9h rồi tráo Hồn Nguyên bấm Thu).
   - Thu hẹp `isNewbieShielded` thành `userLv < 15` (cấm user Lv.100 dùng Pet Phàm lách Đình Công); bọc `unassign_staff` trong `withGlobalUserLock` + settle trước.
5. **Khóa tách/hiến tế đồ đang bận `/explorer` (`inventoryService.js` & `evolutionService.js`):** Gọi `getUserBusyExplorationAssets` trong `dismantleTarget`, sửa sai tên trường `busyPetId` / `busyEquipIds` trong `evolutionService.js`, dọn stale ID trong `user_loadouts` và `invalidateInventoryCache` sau khi tách.
6. **Chặn đánh vây 2 nick trong `/bet` (`betService.js`):** Đặt hệ số thắng gốc thành **`1.95×`** (hoặc `5%` phí sàn arena) sao cho tổng kỳ vọng 2 nick đánh ngược cửa A & B luôn `< 0` dù có thưởng chuỗi thắng; bọc `settlePastWagers` của `getBetHistoryAndLeaderboard` vào `withGlobalUserLock`.
7. **Sửa `/doiqua` (`economyService.js` & `profileService.js`):** Khi `/doiqua` làm tụt `max_role_slots`, tự động gỡ các dòng `user_roles` có `equipped_slot > maxRoleSlots` (kèm danh sách Role Discord cần thu hồi) và lọc theo `equipped_slot <= maxRoleSlots` ở `computeRoleBuffTotals`.
8. **Chặn dồn acc clone `/tangqua` (`economyService.js`):** Bổ sung trần **nhận** mỗi ngày theo `receiver_id` (`15.000 LT/ngày`, `5 món/ngày`) và thuế tối thiểu `Math.max(1, Math.ceil(amount * 0.05))`.
9. **Sửa `useService.js`:** Đổi `{ target_id }` $\rightarrow$ `{ targetId }` khi gọi `equipTarget` và sửa `potion_luck_extreme` $\rightarrow$ `potion_luck_supreme` trong `USABLE_ITEM_IDS`.
10. **Chặn thoát phạt Tay Hắc Ám & đè phiên Minigame:** `chargeDarkHandForfeit` trừ `Math.min(bal, penalty)` (hoặc ký quỹ trước); `startBlackjack`/`startCrash` trả phiên đang chơi thay vì ghi đè trừ cược đôi.
11. **Kiểm tra số hữu hạn (`parsePositiveSafeInt`):** Chặn `"Infinity"` / `1e309` tại toàn bộ endpoint nhập số lượng / LT.

---

### ĐỢT 2 — Web Wiki `100%` Đầy Đủ, Đồng Bộ Mùa `/quanli` & Đăng Nhập Discord (`/me/`)

1. **Sửa 4 lỗi nền tảng trong `scripts/wiki_templates/app.js` & `scripts/build_sumi_wiki.mjs`:**
   - Sửa `dataBase()` dùng `Boolean(document.body?.dataset?.portalPage)` để mọi trang con (`/commands/`, `/guides/`, `/glossary/`, `/quanli/`, `/me/`) load đúng `../data/meta_icons.json`.
   - Gắn `?v=${window.__SUMI_DATA_V__}` trong `bootPortalExtras()` và gộp đủ 5 file JSON portal (`commands`, `guides`, `glossary`, `roles_cosmetics`, `changelogs`) vào mã băm `dataHash`.
   - Hiển thị đủ `sections[].bullets[]` ở phần Lịch sử Cập nhật và quét bỏ toàn bộ sai lệch tên/thông tin (`/alchemy` $\rightarrow$ `/luyendan`, `/clan` $\rightarrow$ `/giatoc`, `/quest` $\rightarrow$ `/nhiemvu`, bỏ câu *"tài xỉu, đoán số"*, sửa cú pháp `/dungeon` `0` tham số, `/equip` `1` tham số `ma_id`, `/enchant` bậc `D → S` cho cả Pet & Pháp Bảo, Web Battle Log TTL `6 giờ`).
2. **Nâng cấp Danh Bạ Lệnh `/commands/` lên `53+` lệnh & Command Detail Modal:**
   - Bổ sung đầy đủ các lệnh bị thiếu: `/rank`, `/job`, `/doiqua`, `/shop`, `/shop_dacbiet`, `/autosell`, `/tangqua`, `/use`, `/frames`, `/upgrade`, `/linhthu`, `/phapbao`, `/linhvuc`, `/roles`, `/unequip`, `/dismantle`, `/dothach`, `/gieoque`, `/thaplinhhuong`, `/thuongtra`, `/autofarm`, `/exchange`, `/divorce`, `/pet_role`, `/nhiemvu`, `/party`, `/top`, `/coinflip`, `/slots`, `/blackjack`, `/crash`, nhóm tiện ích (`/play`, `/music`, `/queue`, `/sound`, Giveaway, Sticky), cùng các lệnh v2.2 mới (cập nhật tiếp ở Đợt 3–5).
   - Bấm vào bất kỳ thẻ lệnh nào mở **Modal / Mobile Bottom-Sheet Chi Tiết** (`#cmd=<id>` hỗ trợ chia sẻ link trực tiếp & phím `←`/`→`/`Esc`), gồm **6 khối**: (1) Header + nút Copy nhanh; (2) 4 ô KPI (`Cooldown`, `Giới hạn ngày`, `Chi phí/Thuế`, `Điều kiện`); (3) Bảng Tham Số Slash; (4) **Bảng Từng Nút Bấm & Dropdown mô phỏng màu Discord + quyền bấm**; (5) Bảng định dạng nhập Form Modal + **"Lưu gì trong DB / RAM?"**; (6) Bẫy thường gặp & lệnh liên quan.
3. **Đồng bộ 100% Phố `/quanli/` trên Wiki (`sumi-wiki/quanli/index.html`):**
   - Dùng chung hàm `mondayEpochWeeks` với `src/data/v20ShopCatalog.js:337-352` để hiển thị chính xác tuyệt đối Mùa hiện tại (`Xuân / Hạ / Thu / Đông`), kèm endpoint nhẹ `GET /api/quanli/live-meta` (CORS công khai, đọc `seasonOverride` từ `runtimeConfigService`, thông tin Tuần Xu Hướng Hot & đồng hồ đếm ngược tới `00:00 Thứ Hai UTC+7`).
   - Dựng **Banner Mùa Hiện Tại & Xu Hướng Tuần (`+18% LT • +10% Khách • +3% VIP`)** ghim cố định phía trên; hiển thị thêm **Danh Hiệu Thương Nhân (`+2%→+10% Rep`)**, **3 Viền Thương Hội**, **5 Quà Lưu Niệm**, bảng phí mở 4 ô & nâng trục `54.000 LT`, Bảo Dưỡng 5 bậc, Ví Bé + 10p hoàn trả miễn phí, và sửa máy tính ROI bỏ hệ số `rankMult` ảo.
4. **Đăng nhập Discord OAuth2 (`identify` scope) & Trang Cá Nhân `wiki.thodong.com/me/`:**
   - **Kiến trúc Auth đặt tại biên Cloudflare (`100% Read-Only`, `0` ghi DB):** Toàn bộ luồng `/api/auth/discord/login`, `/api/auth/discord/callback`, `/api/auth/discord/logout` xử lý **trực tiếp ngay trên Worker `sumi-api-router` (`api.thodong.com`)**, sử dụng `DISCORD_CLIENT_ID` & `DISCORD_CLIENT_SECRET` lưu duy nhất trên Worker Secrets (của App Discord do Tiểu thư Fuyumi cung cấp trước khi deploy Đợt 2). Session cookie `HttpOnly; Secure; SameSite=Lax; Domain=.thodong.com` (TTL `7 ngày`) ký bằng `ROUTER_ADMIN_SECRET` đang đồng bộ sẵn trên cả 3 node (`TUF`, `LEGACY`, `RENDER`), Worker xác thực rồi truyền header nội bộ xuống `GET /api/wiki/me`. Khi người chơi đã đăng nhập:
     * **Trang `/me/` (Tiên Phủ Cá Nhân):**
       - *Thanh Cảnh Báo Nhanh (Action Alerts):* Báo đỏ/vàng ngay khi ô `/farm` sắp héo hoặc chín, lò `/luyendan` sắp nổ, quán `/quanli` sắp hết độ bền/hết hàng tiếp tế/hết dung lượng giờ chứa, hoặc Pet sắp Đình Công.
       - *Trung Tâm Theo Dõi Live:* Tab **Nông Trại 8 Ô** (tính live `computePlotSnapshot()`), **Thám Hiểm `/explorer`** (tiến độ %, lực & vật phẩm rớt), **Lò Luyện Đan**, **4 Quán `/quanli` + Nhân Viên + Sổ Khách Quý + Ví Bé + Khách Vừa Ghé** (gọi `simulateShopWindowDeterministic` với `persist: false`), và **Tủ Đồ / 3 Bộ Loadout**.
       - *Trợ Lý Soi Khắc Hệ Tháp:* Tự đối chiếu kho Pet & Vũ Khí người chơi đang có để gợi ý đội hình khắc chế các tầng Tháp `F501–F1000`.
     * **Đồng bộ trực tiếp lên Trang Chủ Codex `/` & Trang Câu Cá `/cauca/`:** Hiển thị thanh **`% Hoàn Thành Đồ Giám`** tổng & từng loại, gắn nhãn **`[Đã Sở Hữu]` / `[Chân Thần]` / `[Hồn Nguyên]` / `[Chưa Có]`** ngay trên từng thẻ Pet, Pháp Bảo, Lãnh Địa, Khung Viền và Cá!

---

### ĐỢT 3 — « Dung Luyện Độc Nhất », Tháp Đơn `F501–F1000` & « Tam Thú Thần Tháp » `F1–F300`

#### 3.1. Hệ thống « Dung Luyện Độc Nhất » (`uniqueForgeService.js`, tích hợp vào `/tienhoa` Tab mới & `/use`)
1. **Công thức & Hai Cửa Lựa Chọn:**
   - **Điều kiện nguyên liệu:** Hiến tế **`20` phôi Thần Thoại thường hợp lệ trộn tự do** (`Pet + Pháp Bảo + Lãnh Địa`, không cần đồng loạt 20 Pet — cả `[Dung Luyện Linh Thú]` lẫn `[Dung Luyện Vạn Bảo]` đều nhận hỗn hợp 20 phôi sạch; không đang xuất trận, không đi `/explorer`, không làm Nhân Viên `/quanli`, không khóa trong Tháp 3 Pet) **+ `25.000 LT`**. Chấp nhận cả phôi đã nâng cấp hoặc đã Khắc Ấn `D/C/B/A/S` (bật cảnh báo xác nhận 2 bước nếu có món `level > 1 || star > 1 || enchant_grade === 'S'`, và tự hoàn `100%` `wallet_lt` nếu phôi Pet có Ví Bé).
   - **Chặn rửa đồ Shop Ngày / Rớt đồ (`/explorer` salvage):** Bổ sung cột `non_gacha_qty INT DEFAULT 0` theo dõi riêng 2 nguồn giá rẻ/chuyển ngang là **`daily_shop`** và **`explorer_salvage`** (các dòng lịch sử đang mang `source IN ('daily_shop', 'explorer_salvage')` gán `non_gacha_qty = quantity`). Các phôi từ **`gacha`**, **`mythic_selector_card`** (`55 TT`), và **`stone_cutting`** (Hộp Cực Phẩm `0.01%–0.05%`) **được tính là phôi hợp lệ** (`usable = Math.max(0, quantity - non_gacha_qty)`).
   - **2 Cửa Dung Luyện:**
     * **`[Dung Luyện Linh Thú]`:** Trả **100% `1` Linh Thú Độc Nhất chưa ai sở hữu** (`availUniquePets`, loại trừ đồ độc tôn Fuyumi).
     * **`[Dung Luyện Vạn Bảo (Ngẫu Nhiên)]`:** Chọn ngẫu nhiên **1 món Độc Nhất chưa ai sở hữu trong bể gộp chung toàn bộ Pháp Bảo (`weapon/gem/soul`) + Lãnh Địa (`domain/sense/realm`)** — **KHÔNG** cho chọn lẻ `Vũ Khí`, `Thần Thức` hay `Thần Cảnh`.
   - **Xử lý tranh chấp `23505` & cạn bể:** Bọc trong giao dịch thử lại tới `3` lần trên `availUniques`; nếu bể Độc Nhất mục tiêu đã **hết sạch (`0` món trống)**, hủy bỏ giao dịch ngay từ đầu và **không trừ 20 phôi, không trừ `25.000 LT`, không kích hoạt hồi chiêu**.
2. **Hồi Chiêu `7 Ngày` & `Thẻ Tẩy Trần Dung Luyện` (`unique_forge_reset_card`):**
   - Lưu `users.unique_forge_next_at TIMESTAMPTZ` (cách lần dung luyện thành công `7 × 86400s`).
   - Thêm vật phẩm tiêu hao **`Thẻ Tẩy Trần Dung Luyện`** (`unique_forge_reset_card`, category `consumable`, trần túi `10`):
     * Bán tại **`/shop` (`consumables`)** giá **`30.000 LT`**, giới hạn mua **`2 thẻ / tuần / người`** (`shop_weekly_claims`, reset Thứ Hai `00:00 UTC+7`); thẻ nhặt từ rớt hiếm không bị giới hạn lượt dùng trong tuần.
     * Cho phép kích hoạt qua `/use` hoặc nút **`[Dùng Thẻ Tẩy Trần]`** trực tiếp ngay tại màn hình Dung Luyện `/tienhoa`.
     * **Tỉ lệ rớt hiếm chuẩn giá trị `30.000 LT`:**
       - Tháp Đơn `F501–F1000`: Rớt **`0.8%`** mỗi lần vượt các tầng Boss `*0` (`F510, F520... F1000`) + **Tặng chắc chắn `1×` tại mốc `F650` và `F900`**.
       - Tháp 3 Linh Thú (`F200–F300`): Rớt **`0.8%`** ở các tầng Đại Boss `*0`.
       - Câu Cá (`/cauca`): Rớt **`0.6%`** khi đánh bại **Thủy Quái Hải Vương**.
       - `/Tournament`: Rớt **`0.4%`** khi qua Ải `25` và **`1.0%`** khi phá đảo Ải `30`.

#### 3.2. Mở Rộng Tháp Thí Luyện Đơn `F501 → F1000` (`questService.js`)
1. **Build Cố Định Theo Tầng (`buildFixedTowerGuardian(floor)`):**
   - Từ `F501` đến `F1000`, thay thế hoàn toàn việc quay ngẫu nhiên bằng **10 Nhóm Chiến Thuật Cố Định xoay vòng & nâng dần (Deterministic Seeded Archetypes)** để người chơi soi thông tin tầng, đổi Pet/Vũ Khí/Lãnh Địa khắc hệ mà đánh:
     * *Mẫu 1 (Lôi Tốc Phá Trận)*, *Mẫu 2 (Thổ Kim Phản Đòn Giáp Dày)*, *Mẫu 3 (Hỏa Độc Thiêu Đốt Khóa Hồi Máu)*, *Mẫu 4 (Băng Thủy Khống Chế Đóng Băng)*, *Mẫu 5 (Quang Ám Bất Tử Thanh Tẩy)*, *Mẫu 6 (Hư Không Đoạt Tốc Xuyên Khiên)*, v.v.
   - Bổ sung xem trước **Gợi Ý Đội Hình Thủ Tháp** ngay trên tab Tháp của `/nhiemvu` (tên Boss/Linh Thú, Hệ, tên Linh Vực, và loại Vũ Khí để người chơi chuẩn bị đội hình).
2. **Độ Khó 4 Phân Đoạn (`F501 → F1000`):**
   - **`F501 – F750` (Kỷ Nguyên Chân Thần):** `100%` Pet **Chân Thần (`90` loài)** + Khắc Ấn **`S`** + Full `Linh Vực + Thần Thức + Thần Cảnh` Thần Thoại/Độc Nhất; **đúng mỗi 10 tầng thì tầng `*5` và `*0` (`F505, F510, F515... F750`) cầm `Vũ Khí Chân Thần` (`is_evolved = true`, trong bể `30` thần binh)**. Lực chiến leo mượt từ `~240k (F501)` $\rightarrow$ `~520k (F750)`.
   - **`F751 – F850` (Tuyệt Đỉnh Chân Thần):** `100%` tất cả các tầng đều là Pet Chân Thần + **`100%` Vũ Khí Chân Thần** + Full HAX khắc chế. Lực chiến `~530k → ~720k`.
   - **`F851 – F950` (Sơ Khai Hồn Nguyên):** Tầng thường là Chân Thần + Vũ Khí Chân Thần; các **tầng `*5` và `*0`** xuất hiện **Boss Hồn Nguyên (`30` Pet `ALL_V20_HON_NGUYEN_BY_PET` kích hoạt đầy đủ Genesis Laws + Vũ Khí Chân Thần)**. Lực chiến `~730k → ~950k`.
   - **`F951 – F1000` (Hồn Nguyên Chung Cực):** `100%` tầng là **Hồn Nguyên Thái Cổ + Vũ Khí Chân Thần + Lãnh Địa đỉnh cao**; riêng **`F1000`** là Đại Đế Thiên Đạo Boss với cơ chế tổng hợp cực gắt. Lực chiến `~960k → ~1.25M+`.
3. **Phần Thưởng Tầng & Đại Mốc (`F501 → F1000`):**
   - **Thưởng LT mỗi tầng tăng mạnh** so với F1–F500: gốc tầng `F501` khởi điểm `~1.500 LT` $\rightarrow$ `F1000` đạt `~4.500 LT` (áp cùng cơ chế nhân buff `%LT` từ `applyAllSourceLtBonus` / Cosmetic / Fortune như `F1–F500` để thực nhận đạt `~2.200 → 6.500+ LT`; tầng `*5` nhân `1.5×`, tầng `*0` nhân `2.0×`).
   - **Mốc cố định chuẩn theo yêu cầu:**
     * **Mỗi `50` tầng** (`550, 600, 650, ..., 1000`): **`+2 Mảnh Tinh Hoa Hỗn Độn` (`chaos_essence_shard`)** + `+25..60 Đá Khắc Ấn` + `+10..20 Vé Gacha`.
     * **Mỗi `100` tầng** (`600, 700, 800, 900, 1000`): **`+1 Hồng Mông Tiến Hóa Tinh` (`evo_crystal`)** + **`+2 Thẻ Tự Động Chăm Farm` (`farm_auto_card`)** + **`+1 Đá Khắc Ấn Tuyệt Đối` (`enchant_stone_absolute`)**.
     * **Mỗi `250` tầng (`F750`, `F1000`):** **`+1 Hồn Nguyên Đạo Tinh` (`hon_nguyen_dao_tinh`, khóa nhận 1 lần trong `v20_pity_claims`)** + `2× Đá Khắc Ấn Tuyệt Đối` + Danh hiệu đặc biệt (`F1000`: `« Thiên Đạo Vô Cực »`).
     * **Mốc đặc biệt & Bonus `*5 / *0`:** Mốc `F650` & `F900` tặng chắc chắn `1× unique_forge_reset_card`; các tầng `*5`/`*0` từ `F501+` thưởng thêm `chan_than_binh_manh` (`1` mảnh ở `*0`), `farm_auto_card` (`5%` ở `*0`), và `0.8%` `unique_forge_reset_card` ở `*0`.

#### 3.3. Chế Độ Mới: « Tam Thú Thần Tháp » — Tháp 3 Linh Thú (`F1 → F300`, `teamTowerService.js`)
1. **Bảng Đội Hình & Khóa Chống Trùng Tuyệt Đối (`public.user_team_tower`):**
   - Lưu riêng 3 slot (`slot1..slot3`: `pet_id`, `weapon_id`, `gem_id`, `soul_id`, kèm `domain_id`, `sense_id`, `realm_id` duy nhất ở **Slot #1 Đội Trưởng**) + `team_tower_floor`, `team_tower_attempts_today` (`5 lượt/ngày` miễn phí, tách riêng khỏi `tower_reset_card` Tháp 1v1).
   - **Kiểm tra bắt buộc trước khi lưu & lúc bấm đánh:**
     * Đủ **`3` `pet_id` và `3` `pet_type` hoàn toàn khác nhau** thuộc sở hữu live trong `user_pets` (chặn nhân bản `quantity > 1`).
     * Toàn bộ tối đa **`9` `item_id` Pháp Bảo** phải **khác nhau từng đôi một** và thuộc sở hữu live trong `user_pet_items` (chặn nhân bản Khắc Ấn `S` & chặn đè key HAX).
     * Kiểm tra `getUserBusyExplorationAssets` cho cả 3 Pet, 9 Pháp Bảo & 3 Lãnh Địa; kiểm tra `discontent` cho **từng Pet trong cả 3 con** (`100%` Đình Công thì chặn vào Tháp; tuyệt đối **không** tự rút Nhân Viên `/quanli` nếu trùng, mà cảnh báo rõ).
2. **Sửa Lỗi Engine Tổ Đội & Cộng Hưởng 3 Pet (`teamBattleService.js`, `genesisEngine.js`, `domainEngine.js`):**
   - Gán `unit.id = "${cleanId}#1"`, `"${cleanId}#2"`, `"${cleanId}#3"` (quái đặt `ttower_${floor}_${idx}`) và giữ trường **`ownerUserId: cleanId`** cho `battleLogStore`, `statsCompiler`, `teamBattleRenderer` (vá dứt điểm lỗi miễn nhiễm AoE/Lan Độc khi 3 unit chung `id`).
   - Toàn đội dùng chung 1 Linh Vực của Slot #1; `evaluateSetBonus` kiểm tra tương thích nguyên tố của Pet #2/#3 với **chính Linh Vực của Slot #1**.
   - Bổ sung `owner.currentHp > 0` tại `domainEngine.js:581, 596`; hết 30 hiệp nếu phe Thủ vẫn còn sống sẽ **xử THUA** (`winnerSide = 'B'`, chặn bài xếp 3 Tank câu giờ); tham số hóa nhãn Canvas/Log sang ngữ cảnh `Tam Thú Thần Tháp`.
   - **Cộng Hưởng Đội Hình (`+5% → +10%`):** Đồng Hệ (`+10% ATK, +8% Xuyên Giáp`), Tam Tài Tương Sinh / Tam Dị Tố (`+8% ATK/DEF/SPD, +10% HP`), Chủng Tộc (`2/3` cùng tộc `+5% SPD & Khiên`; `3/3` `+8% SPD, +10% Khiên, +5% HAX`).
3. **Nhịp Tháp `F1 → F300` & Thưởng Nuôi Team:**
   - Tầng thường (`f % 10 !== 0`): **`3v3`** Hộ Tháp; Tầng `*0` (`F10, F20... F300`): **`3vBoss`** Cổ Thần có `aoeSplashPct` (`25% → 55%`).
   - Quà nuôi chiều rộng đội hình: LT vừa phải (`35 + floor × 3`, Boss `×2`) + **Linh Quả (`farm_essence`)** để nâng Lv cho 3 Pet + **`+2đ Thiện Cảm` cho cả 3 Pet ra trận** (trong trần ngày); mỗi 5 tầng `+2 Đá Sao +2 Đá Khắc Ấn`; mỗi 10 tầng `+1 Vé Pet +1 Vé Pháp Bảo` + `chan_than_binh_manh` (`F100+`); các đại mốc `F50/100/150/200/250/300` tặng `chaos_essence_shard`, `evo_crystal`, `enchant_stone_absolute`, và **đỉnh `F300`: `+1 hon_nguyen_dao_tinh` + Khung Viền `« Vạn Thú Chí Tôn »` (`frame_van_thu_chi_ton`: `+52% EXP Chat/Voice & +52% LT /daily + /job`)**.
   - **Sửa ké 3 lỗi `buildTestService.js`:** Đọc `pet.equipment`, không bịa đồ ảo nếu `dismantle`, giữ đủ `married` & `role_pet_power_bonus_pct`.

---

### ĐỢT 4 — `/quanli` Tương Tác Chủ Động & Hệ Thống Câu Cá `/cauca` Liên Thông

#### 4.1. `/quanli` Tương Tác Chủ Động — « Ca Trực Vàng Chủ Quán » (`quanliService.js`)
- Tận dụng **Hàng Nút 3** đang trống hoàn toàn trên `ql_hub_msg` (3 nút Action `showReplies: 'hide'` mở thẻ tương tác tại chỗ):
  1. **`6` Lượt Ca Trực Chủ Động / ngày** (dùng chung cho cả 3 hành động, reset `00:00 UTC+7`, hồi chiêu cứng **`30 phút`** giữa 2 ca, khóa trong `withGlobalUserLock`, tính sẵn kết quả trên server không cho reload chọn lại):
     - **`[Đứng Bếp / Pha Chế]` (Miễn phí, tùy chọn dùng `1` Cá Tươi tăng `1.5×` thưởng nóng):** Hiển thị nhanh yêu cầu món hợp **Mùa hiện tại & Khách hàng** kèm 3 lựa chọn công thức/lửa $\rightarrow$ chọn chuẩn nhận ngay **`150–450 LT` (theo tổng Hạng quán)** + kích hoạt buff **`Nhiệt Huyết Bếp Trưởng` (`+30% LT/h` trong 3 giờ, cộng dồn tối đa 6h)**!
     - **`[Tiếp Đón Khách Quý]` (Miễn phí):** Khi gặp khách đặc biệt/Thú Nhân phàn nàn hoặc cần tư vấn $\rightarrow$ chọn đúng hướng xử lý nhận **Tiền Tip `200–600 LT` + `+20đ Thiện Cảm` cho Pet Nhân Viên + `2×` tỉ lệ mở khóa khách mới trong Sổ Khách Quý**.
     - **`[Quảng Bá Lễ Hội Phố]` (Miễn phí `1 lần/ngày`, từ lần 2 trở đi tốn `15 Linh Quả` `farm_essence`):** Bấm kích hoạt để gọi **Làn Sóng Khách Kéo Tới (`+35% Lượng Khách & +10% VIP` trong 3 giờ)**.
- Toàn bộ thưởng Ca Trực lưu trong `user_quanli_profiles` (thêm các cột `active_shifts_date`, `active_shifts_used`, `last_shift_at`, `active_boost_until`, `active_boost_lt_pct`, `active_boost_rep_pct` + đồng bộ trigger 3-node).

#### 4.2. Hệ Thống Câu Cá `/cauca` — « Tiên Hồ Thùy Điếu »
1. **Kiến trúc Vòng Lặp BotGhost (`slash:cauca`, `< 200` elements, Components V2):**
   - **Hub:** Chọn `7 Ngư Trường` theo Cảnh Giới (`Lv.1 → Lv.100`) với **Ngư Phổ `40` loài** (`7` Ngư Trường × `4` loài cố định = `28` + `4` Mùa `/quanli` × `3` loài đặc sản mùa = `12`), **Triều Cường Giờ Hoàng Đạo** (`11h, 17h, 21h UTC+7` $\rightarrow$ `+15% cân nặng, ×1.5 Thủy Quái`), Cần Câu (`6 cấp`), Mồi (`4 loại`), **Tinh Lực Câu (`15 lượt/ngày` + `2 lượt Đặt Ngư Lung 6h`)**.
   - **2 Bước Câu Tay Chiến Thuật:**
     * Bấm **`[Quăng Cần]`** (server cấp `cast_nonce` 1 lần TTL `60s`, roll sẵn loài cá & gửi tín hiệu phao/dây `85%` thật / `15%` nhử giả) $\rightarrow$
     * Chọn 1 trong 3 thế kéo: **`[Giật Mạnh]`** / **`[Thả Dây]`** / **`[Thu Đều]`** (đọc đúng thế cá nhận **`+15–25%` Cân Nặng** & tỉ lệ nổ **Biến Dị Hoàng Kim Vương Giả**; nếu Pet Thiện Cảm Bậc 5+ hoặc hệ Thủy/Rồng/Hồ đang xuất trận, khi lỡ tuột cá có `15–30%` lao xuống vớt lại!).
   - **Thủy Quái Hải Vương (`6` Boss, `3–8%`, lên tới `25–35%` với Mồi Huyết Long):** Chuyển màn cảnh báo đỏ với nút **`[Quyết Đấu Thuần Phục]`** gọi `simulateBattle` 1v1 (thua không bao giờ chết hay bị thương Pet!). Thắng rơi cá Vương Giả + Vảy nâng Cần Cuối + `0.6%` **`unique_forge_reset_card`** + cơ hội rơi Khung **`frame_hai_vuong_thuy_dieu`** (`+12% EXP & +12% LT /daily + /job`).
2. **Chống Lạm Phát & Liên Thông 6 Hệ Thống (Synergy):**
   - **Trần Chợ Cá `1.200 LT/ngày` (Post-Buff Hard Cap):** Mức **`1.200 LT/ngày`** là trần cứng tuyệt đối *sau khi đã nhân mọi buff `%LT`*; cá dư sau khi chạm trần tự quy đổi sang **`Ngư Phù`** (nâng Cần Câu, mua Mồi xịn) hoặc cất làm nguyên liệu Tiên Trù.
   - **Tiên Trù (5 Món Ăn từ Cá):** Nộp Giỏ Cá Tươi làm **Gói Tiếp Tế Tiên Ngư 24h** cho `/quanli` (`+25% LT & +25% VIP`), nấu **Sashimi Linh Ngư** giảm ngay **`-20%` Độ Khó Chịu Pet** (`1/ngày`), nấu lương thực `/explorer` & canh giải `-20% Mệt Mỏi` `/linhmach`, lấy **Ngư Linh Châu** cộng **`+15%` Đan Vân** cho 1 mẻ `/luyendan`, tặng cá hợp khẩu vị cho `/pet`, thả 6 ô **Bể Thủy Cung** (**TỔNG TRẦN 6 ô = `+6% EXP Chat/Voice • +6% Luck • +6% Quán Hải Sản`**, tức `+1%/ô`, cộng tuyến tính vào Tổng Luck, 0% chỉ số PvP), và đua **`/top loai:fishing`** + trang **`wiki.thodong.com/cauca/`**.
   - **Bảng DB mới (`user_fishing_profiles`, `user_fish_dex`, `server_fish_records`):** Đủ PK tường minh, đăng ký vào `migrate_v2_2_sync_triggers.mjs`.

---

### ĐỢT 5 — Đấu Trường Roguelike Đội Hình Ảo `/Tournament` (`30 Ải`) & `/updates v2.2`

1. **Quy tắc Lượt, Party & Cơ Chế BotGhost (`public.tournament_runs`):**
   - **Giới hạn:** **`2 lượt/ngày`** mỗi người (reset `00:00 UTC+7`). Lượt bị **trừ ngay khoảnh khắc rút 3 Pet khởi đầu** (chặn trò bỏ phòng reroll Pet đầu miễn phí). Nếu bắt đầu trước `00:00 UTC+7` và đánh qua nửa đêm, lượt đó vẫn chạy tiếp bình thường tới lúc kết thúc.
   - **Mô hình BotGhost (`Public Stage Hub + Personal Ephemeral Action Deck`):** Khắc phục triệt để giới hạn cây DAG và token 15 phút của BotGhost: tin nhắn công khai hiển thị **Sảnh Giải Đấu Toàn Đội**, từng thành viên bấm `[Chọn Pet / Thẻ Cơ Duyên]` mở **thẻ Ephemeral cá nhân (`target: { reply: true }`)** riêng biệt (không bao giờ đụng 40 component hay kẹt thao tác chéo). Gõ lại `/tournament` bất kỳ lúc nào sẽ khôi phục đúng ải đang dở từ DB.
   - **Quy tắc Chống AFK / Kéo Clone Trong Party (`1–3` người):** Mọi thành viên đều phải tự bấm chọn Pet từ Ải 1. Mỗi ải có **hạn chọn thẻ `90 giây`** — nếu quá 90s mà Đội Trưởng bấm `[Sang Ải Tiếp]`, hệ thống tự chọn Thẻ #1 cho thành viên chưa bấm; nếu một thành viên bị auto-pick **`>= 5` ải liên tiếp**, thưởng cá nhân của người đó bị đóng băng ở mốc ải cuối cùng có thao tác tay.
   - **Hồi Máu & Scaling Solo vs Party:** Đầu mỗi ải mới **hồi `100% MaxHP`** toàn đội (đồng đội gục ở ải vừa thắng được hồi sinh lại ở ải kế tiếp; chỉ kết thúc giải khi cả đội bị quét sạch). Solo (`1p`) đánh `1v1/1vBoss` qua `simulateBattle`; Party `2p` đánh `2v2/2vBoss` (`1.85× HP, 1.15× ATK`) & Party `3p` đánh `3v3/3vBoss` (`2.65× HP, 1.28× ATK` + sát thương lan) qua `simulateTeamBattle` để Ải `15–18` cân sức ngưỡng F500 cho cả đi lẻ lẫn tổ đội.
   - **Cô Lập `100%` Khỏi `/info`, `/inv` & Bảng Live Owners:** Toàn bộ Pet, Vũ Khí, Ngọc, Hồn, Lãnh Địa, Chân Thần & Hồn Nguyên nhặt trong `/Tournament` chỉ nằm trong cột `JSONB` của `tournament_runs` và biên dịch với `user_id: "tourn_" + uid`, **tuyệt đối KHÔNG chạm** tới `user_pets`, `user_pet_items`, `user_domains` hay `user_inventory`.
2. **Cấu Trúc `30 Ải` (`6 Chương × 5 Ải`) & Tăng Tiến Sức Mạnh:**
   - **Khởi đầu (Ải 0):** Mỗi người nhận ngẫu nhiên **3 Linh Thú hoàn toàn khác nhau** (khởi đầu tinh anh `Lv.50 • 5★ • Khắc Ấn C`, kèm bộ trang bị cơ bản) $\rightarrow$ chọn **1 trong 3 con** mang suốt giải.
   - **Qua mỗi ải (`Ải 1 → Ải 30`):** Mỗi người nhận **3 Thẻ Cơ Duyên Ngẫu Nhiên** chọn 1 (có `1 lần Đổi Lại Thẻ` mỗi Chương):
     * *Ải 1–10 (Chương I–II):* Trang bị Linh/Tiên/Thần Thoại thường, Linh Vực + Thần Thức, buff `%ATK/%DEF/%SPD/%HP/Hút Máu/Khiên Đầu Trận`, Đá Thức Tỉnh cộng cấp ảo (`+10 Lv`, `+1★`, nâng Ấn `C→B→A`).
     * *Ải 11–20 (Chương III–IV):* Tỉ lệ xuất hiện **Đồ Độc Nhất (ảo)**, Thần Cảnh, Khắc Ấn `S`, và thẻ **Đột Phá Chân Thần Tạm Thời** cho Pet & **Vũ Khí Chân Thần**.
     * *Ải 21–30 (Chương V–VI — Siêu Khó):* Cơ hội bốc **Hồn Nguyên Đỉnh Phong (ảo)** + Bộ Trang Bị Chân Thần Full Set + Ấn Thần Thoại cộng dồn, đối đầu các Tổ Hợp Quái/Boss 30 ải leo dốc gắt (Ải `15` tương đương ngưỡng F500, Ải `25–30` là thử thách Hồn Nguyên phối hợp HAX cực hạn).
   - **Nhịp hiển thị nhanh:** Các ải `*1..*4` chạy mô phỏng siêu nhanh trả Embed tóm tắt diễn biến + cập nhật Public Hub (`< 1.2s`); các **Ải Trùm Chương (`5, 10, 15, 20, 25, 30`)** render đầy đủ **Canvas Battle Card + link Web Battle Log 6h**.
3. **Thang Thưởng & Tổng Kết Vinh Danh (`15.000 LT / người / lượt` — Post-Buff Hard Cap):**
   - Thưởng cộng dồn theo mốc ải đạt được của lượt đó, **trần cứng tuyệt đối `15.000 LT / người / lượt` sau mọi buff `%LT`** (`Math.min(15000, ...)` — dù đi Solo hay Party 3 người thì **từng người vẫn có trần tối đa `15.000 LT` riêng** dựa trên tiến độ & sát thương/đóng góp thực tế):
     * Ải `1–14`: ~`300 → 3.800 LT`
     * **Ải `15–18` (Chuẩn người vượt Tháp F500 đánh khéo):** **`4.000 – 6.000 LT`** + Mảnh/Đá cơ bản
     * Ải `19–29`: `6.500 → 12.500 LT` + `chaos_essence_shard`, `chan_than_binh_manh`, `0.4%` `unique_forge_reset_card` tại Ải `25`
     * **Phá Đảo Ải `30` (Siêu Siêu Khó):** Đạt kịch trần **`15.000 LT`/người** + Hộp Quà Chinh Phục (`+2 chaos_essence_shard`, `+1 chan_than_binh_manh`, cơ hội rơi `enchant_stone_absolute` & `1.0%` `unique_forge_reset_card`).
   - **Bảng Tổng Kết Cuối Giải:** Dù thắng ở Ải `30`, gục giữa chừng hay bấm `[Dừng Giải Chốt Quà]`, hệ thống chốt hạ xuất **Bảng Tổng Kết Toàn Đội & Từng Người** (Tên, Pet đã chọn, Trang bị/HAX đạt được, Tổng Sát Thương gây ra, LT & Quà từng người nhận về).
4. **Cập nhật `/updates v2.2`:** Viết release notes Ver 2.2 (giữ bí mật 100% winrate minigame) và đồng bộ lên BotGhost `/updates` + Web Wiki `changelogs.json`.

---

## 6. Các Quyết Định Kỹ Thuật Mặc Định (Builder Calls — Đã Khóa Sau Builder Check)

Các điểm mở được kiểm duyệt viên `Builder Check` nêu ra đã được chốt dứt điểm dưới đây để bộ kế hoạch (`writing-plans`) và các subagent triển khai đồng nhất 100%:

1. **`/Tournament` 30 Ải (`Builder Check #1`):** Dùng **Public Stage Hub + Personal Ephemeral Action Deck** (gõ lại `/tournament` tự khôi phục từ `tournament_runs` không phụ thuộc token 15p); giới hạn chọn thẻ **`90s`** (quá giờ khi Chủ Phòng sang ải tự pick Thẻ #1; `>= 5` ải liên tiếp bị auto-pick sẽ đóng băng thưởng cá nhân chống AFK); **hồi `100% MaxHP` đầu mỗi ải**; scaling địch **Solo `1v1`** | **Party `2p` (`1.85× HP, 1.15× ATK`)** | **Party `3p` (`2.65× HP, 1.28× ATK`)**.
2. **« Dung Luyện Độc Nhất » (`Builder Check #2`):** Cả 2 cửa (`Linh Thú` & `Vạn Bảo`) nhận **bất kỳ `20` phôi Thần Thoại thường hợp lệ trộn tự do** (`Pet + Pháp Bảo + Lãnh Địa`); chỉ chặn nguồn **`daily_shop` & `explorer_salvage`** qua `non_gacha_qty` (cho phép `gacha`, `mythic_selector_card`, `stone_cutting`); chấp nhận phôi đã nâng cấp kèm cảnh báo 2 bước nếu `Lv > 1 || ★ > 1 || Ấn S` (+ hoàn `100%` `wallet_lt`); `Thẻ Tẩy Trần Dung Luyện` (`30.000 LT`) giới hạn mua **`2 thẻ / tuần`** tại `/shop`.
3. **Discord OAuth2 tại Biên Cloudflare (`Builder Check #3`):** Các route `/api/auth/discord/{login,callback,logout}` nằm trực tiếp trên `sumi-api-router` (`api.thodong.com`) với `DISCORD_CLIENT_ID` & `DISCORD_CLIENT_SECRET` trên Worker Secrets; cookie `.thodong.com` ký bằng `ROUTER_ADMIN_SECRET` sẵn có trên cả 3 node, truyền định danh xác thực xuống `GET /api/wiki/me`.
4. **Trần Kinh Tế & Ca Trực / Thủy Cung (`Builder Check #4`):** `15.000 LT/người/lượt` (`/Tournament`) và `1.200 LT/ngày` (`/cauca`) là **Post-Buff Hard Ceilings** (`Math.min` sau buff `%LT`); Tháp `F501–F1000` giữ nhân buff như `F1–F500` (gốc `1.500→4.500` $\rightarrow$ sau buff `~2.200→6.500+`); Ca Trực `/quanli` dùng chung `6 lượt/ngày` + cooldown `30 phút` (`[Quảng Bá]` miễn phí `1 lần/ngày`, từ lần 2 tốn `15 Linh Quả`); Bể Thủy Cung `6` ô có **tổng trần `+6% EXP / +6% Luck / +6% Quán Hải Sản`** (`+1%/ô`).
5. **Khung Mới & Ngư Phổ `40` Loài (`Builder Check #5`):** Khung `frame_van_thu_chi_ton` (`+52% EXP & LT`), khung `frame_hai_vuong_thuy_dieu` (`+12% EXP & LT`); Ngư Phổ chuẩn `40` loài (`28` Ngư Trường + `12` Đặc Sản Mùa) + `6` Cần + `4` Mồi + `6` Thủy Quái + `5` Món Tiên Trù.
6. **Rút ngắn `/battle` mặc định & Nhịp qua ngày `/Tournament`:** `/battle` bỏ chuỗi `wait 2s` trả thẳng Thẻ Cuối + Web Log; phiên `/Tournament` mở trước `00:00 UTC+7` vẫn chạy tiếp hết lượt không cắt ngang.

---

## 7. Tiêu Chí Nghiệm Thu Tổng Thể

- **Phase 0:** `node scripts/generate_v2_2_prompts_pdf.mjs` chạy PASS, `0` trùng `custom_emojis.json` / `catalog.js`, xuất đủ `SuMi_Ver_2_2_Master_Art_Prompts.pdf` (`79` assets) & `SuMi_Ver_2_2_Asset_Roster.json` vào `handoff_docs/` và gửi trước cho user.
- **Đợt 1:** Đo live qua BotGhost / Router thực tế đạt `< 2.0s` trên cả TUF & Legacy; `/health` `db_sync.lastError === null`, watermark 3 node khớp; `test` suite bảo mật + sync `100%` PASS.
- **Đợt 2:** `sumi-wiki` build `0` lỗi Unicode, `/commands/` đủ `53+` lệnh với Modal chi tiết từng nút, `/quanli/` hiển thị đúng mùa của Bot, `/me/` đăng nhập Discord đọc đủ dữ liệu & không ghi DB.
- **Đợt 3:** `hax-full-integrity.test.js` PASS; Dung Luyện Độc Nhất + `Thẻ Tẩy Trần` + Tháp Đơn `F1000` + Tam Thú Thần Tháp `F300` chạy chuẩn & đồng bộ 3-node.
- **Đợt 4:** `/quanli` Active Shifts + `/cauca` (BotGhost + Backend + `/top fishing` + `wiki.thodong.com/cauca/`) hoạt động khép kín, không lạm phát LT.
- **Đợt 5:** `/Tournament` 30 Ải (Solo & Party) chạy trơn tru, `0` rò rỉ dữ liệu vào `/info`/`/inv`, tổng kết chuẩn xác `15.000 LT` max/người.
