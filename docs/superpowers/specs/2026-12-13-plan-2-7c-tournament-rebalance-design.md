# Thiết Kế Kỹ Thuật Plan 2.7C — Tái Cân Bằng Đấu Trường Roguelike `/tournament`

> **Trạng thái:** Đã duyệt bởi Tiểu thư Fuyumi — Triển khai Plan 2.7C  
> **Phạm vi:** `src/data/v22TournamentCatalog.js`, `src/services/tournamentService.js`, `src/canvas/tournamentDeckRenderer.js`, `tests/tier1-features/v2-2-wave5-tournament-hotfix.test.js`  
> **Quy tắc bất biến:** **KHÔNG** ghi nội dung cân bằng này vào `/updates` (`src/data/changelogs.js`); cô lập 100% dữ liệu ảo (`tourn_<uid>`), không rò rỉ Pet/Cứu Cực vào kho thật hoặc `unique-owners`.

---

## 1. Phân Tích Nút Thắt Hiện Tại (Verified Findings)

1. **Vòng chọn khởi đầu (`TOURNAMENT_STARTER_PET_POOL`) đang gãy ở cả `1p` lẫn `3p`:**
   - Hiện chỉ lọc `!is_unique` (`rare` Tiên Phẩm, `epic` Linh Phẩm, `mythic` Thần Thoại thường) ở mức `Lv.50 • 5* • C + đồ Rare`:
     - Tiên Phẩm (`rare`): `13,097` lực chiến (`60,780 HP • 1,447 ATK`)
     - Thần Thoại thường: `19,072` (`64,707 HP • 2,474 ATK`)
     - Tối Thượng Độc Nhất: `21,598` (`68,557 HP • 2,778 ATK`)
   - Trong khi quái **Ải 1** đã ở mức `24,034` (`79,212 HP • 3,290 ATK`), riêng tổ đội **`3p`** bị nhân `atkMult = 1.28` + `3` quái cùng lúc (`4,211 ATK/con` + `30% AoE`) khiến đội mới vào rất dễ thua ngay Ải 1.
2. **Hồn Nguyên hiện bị ép sẵn chứ chưa phải "lucky":**
   - `buildAscensionCandidates('tier3')` luôn nhét `ascend_hon_nguyen_pet` vào Slot 2 từ Ải 21 cho tới khi chọn.
3. **Chưa có Cứu Cực (`sig_*`) trong bộ bài `/tournament`:**
   - `159` Cứu Cực công khai (`53` chủ nhân × `3` ô trong `V26_SIGNATURE_RELICS`) + `3` món Hồng Hồ chưa hề nằm trong `tier2`/`tier3`, đồng thời `compileTournamentVirtualParticipant` đang khóa `is_evolved` chỉ cho `weapon` (chưa mở Bảo Ngọc Chân Thần).

---

## 2. Kiến Trúc Cân Bằng Mới — 5 Trụ Cột Plan 2.7C

### 2.1. Vòng Chọn Khởi Đầu (Stage 0 → Ải 1)
- **Loại bỏ 100% `rare` (Tiên Phẩm) & `epic` (Linh Phẩm):** Pool khởi đầu chỉ gồm **`100` Pet Thần Thoại thường** + **`133` Pet Tối Thượng Độc Nhất** + **tỉ lệ jackpot hiếm `cuu_vi_hong_ho` (dạng Tối Thượng)**.
- **Buff tỉ lệ ra Tối Thượng ở ngay F1 (mỗi lá bốc độc lập):**
  - **52%** Thần Thoại thường (`mythic`, `!is_unique`)
  - **46.5%** Tối Thượng Độc Nhất (`mythic`, `is_unique` — ưu tiên nhóm `53` Pet có nhánh Hồn Nguyên `60/40`)
  - **1.5%** Jackpot đặc biệt (tối đa `1` lần/phiên bốc): **« Cửu Vĩ Hồng Hồ » (dạng Tối Thượng Tournament ~36k, `suppress_fuyumi_supreme: true`)** — giữ nguyên `tierRank: 4` & không kích hoạt Định Luật 2 / Cửu Vĩ Hộ Thể ở F1–F24; chỉ khi người chơi vượt F24 chạm mốc **F25** mới biến thân toàn lực thành **« Hồng - Nguyên Sơ Thánh Nữ »** (`100%` thắng F30).
- **Nâng khởi điểm Pet & Vũ Khí để mượt F1 (`1p / 2p / 3p`):**
  - Pet khởi đầu: **`Lv.60 • 6* • Ấn B`**
  - Trang bị khởi đầu: **Vũ Khí Thần Thoại thường** + **Bảo Ngọc & Chiến Hồn Linh Phẩm (`epic`)** cùng hệ (`powerScore ~32,491` cho Thần Thoại và `~36,119` cho Tối Thượng).
  - Tinh chỉnh `compileTournamentEnemyWave`: giữ nguyên `TOURNAMENT_PARTY_SCALING` cho **Boss** (`1p: 1.0/1.0`, `2p: 1.85/1.15`, `3p: 2.65/1.28/0.30`), đồng thời giảm áp lực **quái thường nhiều quái (`2v2`/`3v3`)** ở Chương I–III (`atkMult 0.92`, `0%` AoE tới Ải 15) và thêm giảm nhẹ `soloEarlyMult = 0.88` ở Ải 1–15 cho `1p` để tỷ lệ vượt F5 đạt `~95–100%`.

### 2.2. Đường Cong Sức Mạnh & Vũ Khí Theo Hướng A RNG
Mục tiêu đo lường trực tiếp trên engine (`compileTournamentVirtualParticipant`):
- **Nhóm người chơi xui / bình thường** (không bốc được Hồn Nguyên + không có `1–2` món Cứu Cực, chỉ cầm Thần Thoại / Chân Thần thường + đồ Độc Nhất + `~80–120%` blessing): đạt **`~120k – 183k` lực chiến** ở giữa–cuối Chương III–IV.
- **Đường cong quái mục tiêu mới (`STAGE_TARGET_SOLO_POWERS`):**
  - Chương I (`Ải 1–5`): `11,500 → 20,500` (vượt mượt F1–F5 `~97–100%`)
  - Chương II (`Ải 6–10`): `23,500 → 39,000` (Linh Vực bắt đầu từ Boss F10)
  - Chương III (`Ải 11–15`): `45,000 → 79,000` (**Ải 15 = `79k`**, Thần Thức từ F15)
  - Chương IV (`Ải 16–20`): `110,000 → 285,000` (Chân Thần địch mở ở F16, Thần Cảnh ở F20 — trần dừng tự nhiên **`F15–F20`** cho build xui `0 HN & 0 Cứu Cực`)
  - Chương V (`Ải 21–25`): `325,000 → 525,000` (Vũ Khí Chân Thần từ F21; cần Hồn Nguyên sớm hoặc `1–2` Cứu Cực + buff tốt để chạm **F25**)
  - Chương VI (`Ải 26–30`): `585,000 → 880,000` (100% Hồn Nguyên + Vũ Khí Chân Thần + Tam Vị Lãnh Địa Độc Nhất; cần Hồn Nguyên + `1–2+` Cứu Cực hoặc **Hồng Hồ Hồn Nguyên** để thắng F30).
- **Cải thiện vũ khí / trang bị giữa run:**
  - Mở khóa `is_evolved: true` cho **Bảo Ngọc Chân Thần** trong `compileTournamentVirtualParticipant` (trước đây bị khóa chỉ `weapon`).
  - Nâng nhẹ chất lượng thẻ Vũ Khí / Bảo Ngọc / Chiến Hồn trong `tier1` (tỉ lệ ra `epic/mythic` cao hơn) và `tier2`/`tier3` (`mythic/unique` + Chân Thần).

### 2.3. Hệ Thẻ Cứu Cực (`sig_*`) Trong Bộ Bài Cơ Duyên (Hướng A RNG)
- Bổ sung 2 loại thẻ mới vào `drawTournamentCoDuyenDeck`:
  1. **Thẻ Pháp Bảo Cứu Cực (`Dạng 1`, `R1`)** *(từ Chương III / Ải 11+, xác suất ~`10%` ở Tier 2 và ~`22%` ở Tier 3)*:
     - Ưu tiên `~55%` bốc đúng Trấn của Pet đang cầm (nếu Pet có bộ Trấn trong `53` chủ nhân + Hồng Hồ), `~45%` ra Trấn ngẫu nhiên khác chủ (Khác Chủ Bậc 1 vẫn cực mạnh — đặc biệt Trấn Angel giữ `1.14×` & Set `2/3`).
  2. **Thẻ Thức Tỉnh Trấn Cứu Cực (`Dạng 2 / Dạng 3`, `+Refine`)** *(chỉ xuất hiện khi đang đeo ít nhất `1` món `sig_*` đúng chủ hoặc đạt mốc nâng cấp trong run)*:
     - Nâng cấp món Cứu Cực đang mặc từ **Dạng 1 → Dạng 2 (`R2`)** rồi **Dạng 2 → Dạng 3 (`R3–R4`)**, khai mở Tuyệt Kỹ Trấn Bảo & Thần Kỹ Sáng Thế ngay trong `/tournament`.

### 2.4. Hồn Nguyên RNG & Mốc Chốt Cứng F25 (100% Nhận Hồn Nguyên Kể Cả Hồng Hồ)
- **Từ Ải 16–24 (`tier2` muộn & `tier3`):** Bỏ hẳn logic cũ auto nhét `ascend_hon_nguyen_pet` mỗi lượt. Thay bằng **cơ hội RNG thuần (`~6%` ở Ải 16–20, `~14%` ở Ải 21–24)** để chỉ run may mắn mới biến Hồn Nguyên sớm vượt bức tường F20–F24.
- **Chốt Đỉnh F25 (`upcomingStage === 25` — khi người chơi vượt qua F24 để mở khóa F25; hoặc dự phòng tại `upcomingStage === 26` nếu chưa có Hồn Nguyên):**
  - Slot 2 của Bộ Thẻ Cơ Duyên **100% chắc chắn xuất hiện 1 lá Tiến Hóa / Giác Ngộ Hồn Nguyên**:
    - Nếu Pet hiện tại thuộc nhóm có Hồn Nguyên (`53` công khai hoặc `cuu_vi_hong_ho`) → tiến hóa trực tiếp thành form **Hồn Nguyên** tương ứng.
    - Nếu Pet hiện tại không có form Hồn Nguyên riêng → lá bài kích hoạt **« Thần Hồn Giáng Thế (Hồn Nguyên) »**: cho chuyển hóa thành `1` trong `54` Hồn Nguyên ngẫu nhiên (bảo toàn toàn bộ Level, Sao, Khắc Ấn, Đồ & Blessing đã tích lũy).
    - **Cơ hội Hồng Hồ Hồn Nguyên tại F25:** Ngay tại mốc F25 này có **tỉ lệ rõ rệt (~`10–15%`)** xuất hiện lá biến thân thành **« Hồng - Nguyên Sơ Thánh Nữ » (`cuu_vi_hong_ho` Hồn Nguyên)** — đạt **`36M–74M` lực chiến**, bảo đảm **`100%` thắng vượt F30**!
    - Những người pick được **Hồn Nguyên công khai + `1–2` món Cứu Cực (Dạng 2/3)** đạt `~575k–1.05M` đủ lực vượt Boss F25–F30 (`660k → 1.16M`) bằng thực lực build + HAX; ngược lại ai lên F25 với Hồn Nguyên muộn mà tay trắng `0` Cứu Cực vẫn có nguy cơ gãy tại F27–F30 trừ khi roll trúng Hồng Hồ!

---

## 3. Kế Hoạch Kiểm Chứng (Sau Khi Được Duyệt)
- Thêm Monte Carlo simulator trong test (`tests/tier1-features/v2-2-wave5-tournament-hotfix.test.js`):
  1. Kiểm tra `100%` starter draw không chứa `rare`/`epic`, chứa Tối Thượng & có tỉ lệ xuất hiện `cuu_vi_hong_ho`.
  2. Mô phỏng hàng trăm run với RNG thật:
     - Nhóm không Hồn Nguyên + `0` Cứu Cực: trung vị dừng tại **Ải 15–20**.
     - Nhóm reaching **Ải 25**: `100%` nhận được thẻ Hồn Nguyên (bao gồm cả trường hợp xuất hiện Hồng Hồ Hồn Nguyên -> winrate F30 = `100%`).
     - Nhóm Hồn Nguyên công khai + `1–2` Cứu Cực + blessing tốt: tỷ lệ phá đảo F30 hợp lý.
  3. Cô lập `100%` không ghi DB kho thật, không leak vào `V27_CHANGELOG` (`/updates`).
