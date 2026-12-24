/**
 * src/data/changelogs.js
 * Nhật ký cập nhật chính thức (/updates) — kiến trúc mở rộng cho v1.1 -> v1.2, v1.3...
 */

import { em, gradeEmoji } from '../config/emojiHelper.js';

export const LATEST_VERSION = '3.1';
export const CURRENT_UPDATE_VERSION = LATEST_VERSION;
export const DEFAULT_UPDATE_ACK_REWARD_LT = 800;
export const BIG_UPDATE_ACK_REWARD_LT = 3000;

/**
 * Đại Cập Nhật Ver 3.1 — « Hồn Nguyên Viên Mãn, Màu C1 & Khởi Nguyên Săn Thú »:
 */
export const V31_CHANGELOG = {
  version: '3.1',
  title: 'ĐẠI CẬP NHẬT v3.1 × NOEL 2026 — « HỒN NGUYÊN VIÊN MÃN, MÀU C1 & KHỞI NGUYÊN /SANTHU »',
  released_at: '2026-12-24',
  color: '#a855f7',
  is_big_update: true,
  ack_reward_lt: 30000,
  ack_reward_bundle: {
    linh_thach: 30000,
    locked_pet_wallet_lt: 30000,
    signature_tickets: 15,
    santhu_ma_hon_tinh: 30,
    santhu_lure_count: 2,
    santhu_lure_charges: 40,
    red_gold_crystals: 0,
    items: [
      {
        item_id: 'potion_luck_supreme',
        item_category: 'consumable',
        quantity: 1,
        ignore_cap: true,
        label: 'Hồng Mông Khí Vận Dịch',
      },
      {
        item_id: 'tower_reset_card',
        item_category: 'consumable',
        quantity: 3,
        ignore_cap: true,
        label: 'Thẻ Tẩy Tủy Tháp Thí Luyện',
      },
      {
        item_id: 'team_tower_reset_card',
        item_category: 'consumable',
        quantity: 3,
        ignore_cap: true,
        label: 'Thẻ Tẩy Tủy Tam Thú',
      },
      {
        item_id: 'dungeon_reset_card',
        item_category: 'consumable',
        quantity: 1,
        ignore_cap: true,
        label: 'Thẻ Reset Bí Cảnh',
      },
      {
        item_id: 'tournament_reset_card',
        item_category: 'consumable',
        quantity: 1,
        ignore_cap: true,
        label: 'Thẻ Chiêu Chiến Vạn Giới',
      },
      {
        item_id: 'wish_silk_ribbon',
        item_category: 'consumable',
        quantity: 2,
        ignore_cap: true,
        label: 'Dải Lụa Cầu Phúc Miễn Phí',
      },
      {
        item_id: 'frost_crystal',
        item_category: 'avatar_frame',
        quantity: 1,
        ignore_cap: true,
        label: 'Khung Hàn Băng Lưu Ly',
      },
    ],
  },
  ack_reward_summary:
    '+30.000 LT + 30.000 LT Ví Pet Khóa + 15× Vé Cầu Trận + 2× Hương Dụ (40 lượt) + 30× Ma Hồn Tinh + 1× Hồng Mông Khí Vận Dịch + 3× Tháp Đơn + 3× Tháp 3 + 1× Bí Cảnh + 1× Tournament + 2× Dải Lụa Cầu Phúc + Khung Hàn Băng Lưu Ly',
  summary:
    'Ver 3.1 ra mắt chế độ Săn Thú 24/7 (/santhu — 10 Khu Nguyên Tố x 3 Tầng 100/130/150 LT, Đồ Giám Ma Thú +1%..+15% PvE, Alpha Đột Kích chống macro, Lò Hồn Tinh, Soft-Decay 100/60/30/15%), biểu giá /quaytran PA B2 (225 / 2.000 / 3.375 LT, Auto 2.200 LT, khóa mua LT 15 Vé/ngày), nâng cấp màu C1 Silky Velvet + thanh HP /battle Phương án A trên 7 bộ Canvas & Huyết Vực Vampire, hoàn thiện 33 Ảnh Nền HN (74/74) + Backfill và dọn lệnh Tier-1 (71/100 ON)!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/3 — Chế Độ Săn Thú 24/7 (/santhu), Đồ Giám Ma Thú, Alpha Đột Kích & Lò Hồn Tinh',
      sections: [
        {
          heading: `${em('su_crossed_swords', em('su_sparkle'))} 1. Chế Độ Pet PvE 24/7 — /santhu, Soft-Decay & Đồ Giám Ma Thú`,
          bullets: [
            '**`10` Khu Nguyên Tố × `3` Tầng (`100 / 130 / 150 LT` nền) & Địa Mạch `4h`:** Tách riêng `10` hệ (`Hư Không` độc lập `Hỗn Độn`), xoay vòng Địa Mạch mỗi `4` giờ cộng **`+25% Ma Hồn Tinh`**.\n\u00A0\u00A0↳ **Đường Cong Soft-Decay `4` Bậc (`0%` Role `%LT`, reset `00:00 UTC+7`):** Trận `1..20` nhận **`100%`**, `21..50` nhận **`60%`**, `51..100` nhận **`30%`**, và `101+` giữ sàn vĩnh viễn **`15%`** *(không bao giờ khóa cứng lượt ngày)*.',
            '**Đồ Giám Ma Thú (`+1% → +15%` hiệu suất PvE, `0%` PvP) & Alpha Đột Kích:** Tích điểm theo từng khu mở mốc hiệu suất PvE + Danh Hiệu độc quyền; mỗi `12–15` trận *(`6–8` khi đốt **Hương Dụ `1.500 LT`**)* xuất hiện **Alpha Đột Kích** (`Phá Chiêu / Phản Kích / Né Tránh` thưởng `1.5× LT + 2× Ma Hồn Tinh + 3 Thiện Cảm`, trần Thiện Cảm `+25/ngày` hoặc `+40/ngày` khi có Hương Dụ).',
            '**Lò Hồn Tinh & Lệnh Truy Nã (`3.500 / 7.500 LT`, `<= 3/ngày`):** Đổi **Ma Hồn Tinh** lấy Thẻ Reset Tháp (`3/tuần`), Linh Nguyên thường (`1/tuần`) & Vé Cầu Trấn (`5/tuần`) *(khóa cứng **không** đổi `linh_nguyen_hon_nguyen`)*.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/3 — /quaytran PA B2 (225 / 2.000 / 3.375 LT), Màu C1 Silky Velvet & 33 Nền HN (74/74)',
      sections: [
        {
          heading: `${em('ve_cau_tran', em('su_gacha_dice'))} 2. Biểu Giá /quaytran PA B2 & Hạn Mức 15 Vé/Ngày Bằng LT`,
          bullets: [
            '**Biểu Giá PA B2 Tròn Số:** **`1` Vé = `225 LT`** • **`10×` (`9` Vé) = `2.000 LT`** • **Gói `15` Vé = `3.375 LT`** • **Auto-Roll `10×` (`+10%` LT) = `2.200 LT`** *(`0%` phụ phí khi tiêu Vé Cầu Trấn có sẵn)*.\n\u00A0\u00A0↳ **Hạn Mức Mua Vé Bằng LT:** Khóa trần nguyên tử **`15 Vé/ngày`** (reset `00:00 UTC+7`); quy đổi từ Tinh Thạch **`3 TT = 15 Vé`** giữ nguyên **không giới hạn ngày**.',
          ],
        },
        {
          heading: `${em('su_realm_star', em('su_sparkle'))} 3. Bảng Màu C1 Silky Velvet, Thanh HP Phương Án A & 33 Nền Hồn Nguyên (74/74)`,
          bullets: [
            '**C1 Silky Velvet & Thanh HP `/battle` Phương án A (`7` Bộ Canvas):** Thay toàn bộ viền/nền Hồn Nguyên & Cứu Cực bằng lớp nhung mượt cosine 9 điểm theo đúng Set *(Vampire Đỏ Huyết Ngọc, Thiên Thần Champagne, Fuyumi Hoàng Kim Hồng, Elf Lục Bảo & đủ 10 Hệ)*, vá khung Cứu Cực cho `3` **Huyết Vực Vampire** trên `/profile`, và đồng bộ thanh HP `/battle` theo **Phương án A**.',
            '**Hoàn Thiện `33` Ảnh Nền Hồn Nguyên (`41 → 74/74`) & Backfill Chủ Nhân:** Bổ sung trọn bộ `33` Ảnh Nền Hồn Nguyên cho `13` Pet v2.7 + `15` Gen-2 + `5` Vampire kèm công cụ **Backfill tự động** *(chỉ cấp cho Pet `is_hon_nguyen = true`, `quantity = 1`, `0` hoàn LT/TT)* & `14` Emoji `/santhu`.',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/3 — Dọn Lệnh BotGhost Tier-1 (71/100 ON) & Bản Đồ Chuyển Đổi 7 Nhóm Lệnh',
      sections: [
        {
          heading: `${em('su_wiki_scroll', em('su_sparkle'))} 4. Dọn Lệnh Tier-1 (-8 OFF, -11 Gộp + /santhu = 71/100 ON)`,
          bullets: [
            '**Bản Đồ Chuyển Đổi `7` Nhóm Lệnh Gộp (nhanh, gọn, không mất tính năng):**\n\u00A0\u00A0↳ `/giveaway_list` + `/giveaway_check` + `/giveaway_end` + `/giveaway_cancel` + `/reroll` → **`/giveaway`** *(giữ nguyên `/giveaway_create`)*',
            '**Âm Nhạc & Tin Ghim:** `/queue` + `/sound` → **`/music`** *(giữ nguyên `/play`)* • `/sticky-set` + `/sticky-off` → **`/sticky`**.',
            '**Sinh Hoạt, Hồ Sơ & Kinh Tế:** `/autofarm` → nút trong **`/farm`** • `/autosell` → nút trong **`/roll`** • `/rank` → chế độ xem Thẻ Cấp Độ (`2000×410`) trong **`/profile`** • `/doiqua` → Tab *Phế Tu Vi* trong **`/exchange`**.',
            '**Gỡ Hẳn `8` Lệnh OFF Cũ & Bảo Toàn `9` Lệnh Trọng Yếu:** Xóa `/blackjack`, `/crash`, `/slots`, `/divorce`, `/exp`, `/thaplinhhuong`, `/dothach`, `/pet_role`; giữ nguyên 100% `/qr`, `/lendon`, `/delticket`, `/ticket`, `/getorder`, `/banggia`, `/dongphu`, `/play`, `/giveaway_create` → tổng roster gọn sạch **`71/100`** ON.',
          ],
        },
      ],
    },
  ],
};

/**
 * Siêu Đại Cập Nhật Ver 3.0 — « Kỷ Nguyên Tiến Hóa Toàn Diện, 90 Bảo Vật Mới, 34 Chiến Hồn Chân Thần & Kinh Tế Đầu Tư Tiên Giới »:
 */
export const V30_CHANGELOG = {
  version: '3.0',
  title: 'SIÊU ĐẠI CẬP NHẬT v3.0 — « HUYẾT TỘC VAMPIRE, 15 GEN-2, 90 BẢO VẬT +20%, 34 CHIẾN HỒN & TIỀN ĐỒN 3.0B »',
  released_at: '2026-12-17',
  color: '#f59e0b',
  is_big_update: true,
  ack_reward_lt: 50000,
  ack_reward_bundle: {
    linh_thach: 50000,
    red_gold_crystals: 0,
    items: [
      {
        item_id: 'tower_reset_card',
        item_category: 'consumable',
        quantity: 5,
        ignore_cap: true,
        label: 'Thẻ Tẩy Tủy Tháp Thí Luyện',
      },
      {
        item_id: 'team_tower_reset_card',
        item_category: 'consumable',
        quantity: 5,
        ignore_cap: true,
        label: 'Thẻ Tẩy Tủy Tam Thú',
      },
      {
        item_id: 'tournament_reset_card',
        item_category: 'consumable',
        quantity: 1,
        ignore_cap: true,
        label: 'Thẻ Chiêu Chiến Vạn Giới',
      },
    ],
  },
  ack_reward_summary: '+50.000 LT + 5× Thẻ Reset Tháp Đơn + 5× Thẻ Reset Tháp 3 + 1× Thẻ Reset Tournament',
  summary:
    'Siêu mở rộng Ver 3.0: ra mắt 5 Huyết Tộc Vampire Mắt Đỏ + 15 Huyết Vực Cứu Cực (Luật 6-Cứu-Cực) & 15 Linh Thú Gen-2 Apex (Top #1 Công Khai Hỗn Độn - Sơ Nguyên Thiên Sứ), nâng cấp /quaytran thành Bể Tổng Roll Toàn Bộ (881 món công khai: 219 Cứu Cực + 391 Pháp Bảo + 271 Lãnh Địa), mở khóa 34/34 Chiến Hồn Chân Thần, thêm 90 Vũ Khí & Lãnh Địa +20% (70/30), 4 chế độ kinh tế (/truytinh, /batdiep, /thuongdoan Lv.45+, /tulong Lv.75+), Vạn Giới 3.0A/3.0B Tiền Đồn & gói quà +50.000 LT + 11 Thẻ Reset!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/3 — 5 Vampire Mắt Đỏ + 15 Huyết Vực, 15 Pet Gen-2 Apex (#1 Hỗn Độn Angel) & /quaytran Bể Tổng Roll (881 Món)',
      sections: [
        {
          heading: `${em('su_realm_star', em('su_sparkle'))} 1. Tộc Vampire Mắt Đỏ (5 Bé), 15 Huyết Vực Cứu Cực & Luật 6-Cứu-Cực`,
          bullets: [
            '**`5` Linh Thú Huyết Tộc (Vampire Mắt Đỏ) & `15` Huyết Vực Cứu Cực:** Sở hữu bộ `3/3` **Huyết Vực Cứu Cực** riêng (`Linh Vực / Thần Thức / Thần Cảnh` Dạng `1–3`, Tinh Luyện `R1–R5`, Khắc Ấn `D–S`), cơ chế **Bào Mạch → Mode Shock Vĩnh Viễn** & **Huyết Thuế Phệ Dưỡng** khắc chế đội hình Sustain.\n\u00A0\u00A0↳ **Luật `6-Cứu-Cực` Độc Bản Huyết Tộc:** Giữ **`100%`** sức mạnh bộ `3/3` Huyết Vực Cứu Cực và hưởng **`70%`** chỉ số/HAX Bậc 1 khi đeo kèm `3` Pháp Bảo Cứu Cực *(`0%` Set Pháp Bảo)*.',
            '**`15` Linh Thú Gen-2 Hồn Nguyên & `45` Chuyên Vũ Cứu Cực:** Gồm **`5` Thiên Thần (Angel)** *(dẫn đầu bảng tổng sắp 4 tộc với Top `#1` Công Khai là **« Sơ Nguyên - Hỗn Độn Sáng Thế Sứ »**)*, **`5` Tinh Linh (Elf)** và **`5` Thú Nhân (Kemonomimi)** cân bằng ngang hàng cùng **Huyết Tộc Vampire** *(cả 4 tộc mới đều có đại diện góp mặt trong Top `5`, tổng mặt bằng `Angel > Vampire ≈ Thú Nhân ≈ Elf`)*, nâng tổng kho server lên **`294` Linh Thú**.\n\u00A0\u00A0↳ **Đài Quay Trấn (`/quaytran`) — Bể Tổng Roll Toàn Bộ (`881` Món Công Khai):** Gồm **`219` Trấn & Huyết Vực Cứu Cực** (`73` Pet Hồn Nguyên, `0.0065%` miễn Luck, Hard Pity `9.580`, trọng số `4:1:0`) cùng trọn bộ **`391` Pháp Bảo** (`50%`) + **`271` Lãnh Địa** (`50%`: `125` Linh Vực • `73` Thần Thức • `73` Thần Cảnh gồm đủ `60` Lãnh Địa Ver 3.0) ở các bậc Phàm → Thần Thoại Độc Nhất *(vẫn giữ nguyên các bể lẻ tại `/roll`)*.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/3 — 34/34 Chiến Hồn Chân Thần & 90 Vũ Khí • Linh Vực +20% (70% Độc Nhất / 30% Thường)',
      sections: [
        {
          heading: `${em('su_crossed_swords', em('su_sparkle'))} 2. 34/34 Chiến Hồn Chân Thần & 30 Vũ Khí Độc Nhất (3 × 10 Hệ)`,
          bullets: [
            '**Mở Khóa Ô Thứ 3 — `34/34` Chiến Hồn Chân Thần (`/tienhoa` & `/tournament`):** Toàn bộ `34` Chiến Hồn Độc Nhất đột phá **Chân Thần** với Khắc Ấn `B+`, `2` **Chân Thần Binh Tinh**, `1` Chiến Hồn Thần Thoại thường & `20.000 LT` (`100%` thành công).',
            '**`30` Vũ Khí Độc Nhất Thuần Chân Thần (`3 × 10` Hệ):** Phân bổ đều `3` Vũ Khí mỗi hệ, nâng tổng Pháp Bảo Tiến Hóa Chân Thần lên **`144`** món *(Chuyên Vũ **Cứu Cực Dạng 3** giữ lợi thế `>= +35%` so với trần Vũ Khí Chân Thần)*.',
          ],
        },
        {
          heading: `${em('su_el_hondon', em('su_realm_star'))} 3. 60 Linh Vực • Thần Thức • Thần Cảnh +20% (70/30) & Trần Xuyên Vực`,
          bullets: [
            '**`30` Linh Vực (`21U + 9N` • `6 × 5` Hệ Công Khai) + `15` Thần Thức (`11U + 4N`) + `15` Thần Cảnh (`10U + 5N`):** Tổ hợp hiệu ứng độc nhất tăng **`+20%`** sức mạnh so với chuẩn cũ *(không phát hành Hỗn Độn Vực công khai)*.\n\u00A0\u00A0↳ **Trần Xuyên Giáp / Xuyên Khiên Lãnh Địa:** Nâng lên **`52% DEF / 48% Khiên`** cho Lãnh Địa V3.0 và **`55% / 52%`** cho **Huyết Vực Cứu Cực** *(giữ nguyên đỉnh `60% / 60%` độc quyền Fuyumi)*.',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/3 — 4 Chế Độ Kinh Tế Mới, Vạn Giới 3.0A/3.0B Tiền Đồn & Gói Quà Ver 3.0',
      sections: [
        {
          heading: `${em('su_linhthach', em('su_sparkle'))} 4. Bốn Chế Độ Kinh Tế Mới & Vạn Giới Chinh Đồ 3.0A / 3.0B Tiền Đồn`,
          bullets: [
            '**Kinh Tế Hằng Ngày (`0 LT` Vốn • Trần `1.350x`) — `/truytinh` & `/batdiep` (`Lv.1+`):** Đọc Thiên Tượng mở `28` Tinh Tú / bắt nhịp cánh `40` Linh Điệp (`8` lượt/ngày), thu Bình Lưu Ly (`12h`) & `2` Chuông Gió (`6h`), nâng Kính/Vợt Bậc `1–5` (`0%` buff Role `%LT`).',
            '**Kinh Tế Đầu Tư An Toàn `100%` Gốc (Trần `1.250x`) — `/thuongdoan` (`Lv.45+`) & `/tulong` (`Lv.75+`):** Đóng Tiên Chu đi hải trình & khai mở Long Mạch Tụ Linh Private PvE; không bao giờ mất gốc hay bị cướp phá (`0%` Role `%LT`).',
            '**Vạn Giới Chinh Đồ Ver `3.0A / 3.0B` (`realm.thodong.com`):** Bổ sung lộ trình đếm ngược Stage `1–4`, xây dựng **Tiền Đồn (Outposts)** `3` chuyên nhánh & tuyến **Tiếp Tế Hậu Cần** *(Supply Convoy & Auto-Convoy Chặng 2+ giữ sàn an toàn `25%`)*.',
          ],
        },
        {
          heading: `${em('su_gift', em('su_sparkle'))} 5. Quà Xác Nhận Siêu Đại Cập Nhật v3.0`,
          bullets: [
            '**Xác Nhận Đọc Bản Cập Nhật v3.0 Nhận Ngay Trọn Gói *(bỏ qua giới hạn trần túi)*:**\n\u00A0\u00A0↳ **`+50.000 Linh Thạch`** • **`+5× Thẻ Tẩy Tủy Tháp Thí Luyện`** *(Tháp Đơn)* • **`+5× Thẻ Tẩy Tủy Tam Thú`** *(Tháp 3)* • **`+1× Thẻ Chiêu Chiến Vạn Giới`** *(Tournament)* *(chống clone `Lv >= 15 + Discord >= 30d + hoạt động <= 14d`)*.',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.8 — « Vạn Giới Chinh Đồ (realm.thodong.com), /chinhdo & Kinh Tế Tri Linh »:
 */
export const V28_CHANGELOG = {
  version: '2.8',
  title: 'ĐẠI CẬP NHẬT v2.8 — « VẠN GIỚI CHINH ĐỒ (realm.thodong.com) & /chinhdo »',
  released_at: '2026-12-15',
  color: '#0ea5e9',
  is_big_update: true,
  ack_reward_lt: 25000,
  ack_reward_bundle: {
    linh_thach: 25000,
    realm_starter_tl: 10000,
    red_gold_crystals: 0,
    items: [],
  },
  ack_reward_summary: '+25.000 LT + 10.000 Tri Linh Vạn Giới',
  summary:
    'Khai mở Cổng Chiến Lược Web Vạn Giới Chinh Đồ (https://realm.thodong.com) & lệnh Discord /chinhdo: bản đồ lục giác 900×900 (20 vùng), Đế Đô 169 ô, lõi cấm 250×250, chu kỳ 4 Chặng 4 ngày, Khiên Tân Thủ 5 ngày, hậu cần 3 khoang & Radar DM 2 phút, 5 Pet Sinh Tử Thật, Mê Cung Slime (Vòng Tay Hồi Sinh), 22→44 Đặc Sản, +10.000 Tri Linh Khai Quốc, Nạp 1 chiều 10k LT → 2k TL & Cầu Đổi Tri Linh → LT lũy tiến!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/4 — Cổng Chiến Lược Web realm.thodong.com, /chinhdo & Bản Đồ 900×900',
      sections: [
        {
          heading: `${em('explorer_world_map_v14', em('su_realm_star'))} 1. Cổng Chiến Lược Web realm.thodong.com & Lệnh /chinhdo`,
          bullets: [
            '**Bản Đồ Lục Giác `900×900` (`20` Vùng Sinh Thái) & Đế Đô `169` Ô:** Đóng quân, xây công trình & điều hành chiến trường thời gian thực tại **https://realm.thodong.com** hoặc xem nhanh qua **`/chinhdo`** trên Discord *(vận hành độc lập trên cụm **LEGACY <-> TUF**)*.\n\u00A0\u00A0↳ **Lõi Cấm `250×250` (No-Base Core) & Giãn Cách `>= 12` Ô:** Cấm cắm Thành Chính trong vùng lõi trung tâm quanh Vạn Giới Thiên Đô (kiểm tra cả vành ngoài Lv.8 `19` ô) và bắt buộc cách Thành khác tối thiểu `12` ô.',
            '**Chu Kỳ Mùa Giải `4` Chặng (`4 ngày/chặng`) & Khiên Tân Thủ `5` Ngày:**\n\u00A0\u00A0↳ **Lộ Trình Chặng:** Chặng 1 (Thành Lv.1–3) • Chặng 2 (Lv.4–5 & Mê Cung Slime) • Chặng 3 (Lv.6–7 & `5` Pet Sinh Tử) • Chặng 4 (Lv.8 & Đế Đô). Khiên Tân Thủ `5` ngày tự gỡ sớm nếu chủ động đánh người khác.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/4 — Hậu Cần 3 Khoang, Linh Chu & Radar Trinh Sát DM 2 Phút',
      sections: [
        {
          heading: `${em('su_crossed_swords', em('su_sparkle'))} 2. Hậu Cần 3 Khoang, Quan Đạo, Linh Chu & Radar DM 2 Phút`,
          bullets: [
            '**Hậu Cần `3` Khoang & Hành Quân Chiến Thuật:** Tách riêng khoang **Lương Thực / Nước Sạch / Hàng Thương Mại**, hỗ trợ **Quan Đạo** (`-35%` thời gian đi), **Linh Chu** vượt Sông/Biển (`×2` tốc, `×5` tải), **Huấn Luyện Tinh Nhuệ Lv.1–10** (`±10%`) và bảo hộ lạc rừng khi có Trinh Sát / Pháp Sư.',
            '**Radar Trinh Sát `120–144` Ô & DM Cảnh Báo `2` Phút:**\n\u00A0\u00A0↳ **Cảnh Báo Tự Động:** Tháp Canh quét hành quân địch từ xa và đẩy cảnh báo chi tiết ETA + tọa độ trực tiếp về Discord DM mỗi `2` phút (`sumirealmalert2m`).',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/4 — 5 Pet Sinh Tử Thật & Mê Cung Slime (Vòng Tay Hồi Sinh)',
      sections: [
        {
          heading: `${em('su_shield_def', em('su_realm_star'))} 3. 5 Pet Sinh Tử Thật & Mê Cung Slime Chặng 2+`,
          bullets: [
            '**`5` Pet Sinh Tử Thật (`200–800` Quân & Rút Lui Tự Động):** Mở khóa từ Chặng 3; tử trận ngoài bản đồ xóa bản thể thật khỏi Discord *(để lại Đài Anh Linh)*.\n\u00A0\u00A0↳ **Bảo Toàn Tuyệt Đối:** Giữ nguyên **`100%` Trấn Cứu Cực** (`Signature`) và hoàn **`100%` Ví Bé Linh Thạch** về túi chủ nhân (`0%` thuế rút).',
            '**Mê Cung Slime (Chặng 2+):** Kích hoạt **Vòng Tay Hồi Sinh** (`0%` chết thật), Rương Lớn hồi chiêu `7` ngày và **Thị Trấn Cổng Mê Cung** cho phép đặt Pet rảnh làm Boss thu phí.',
          ],
        },
      ],
    },
    {
      page: 4,
      subtitle: 'Trang 4/4 — Kinh Tế 22→44 Đặc Sản, Cầu Đổi Tri Linh → LT & Quà v2.8',
      sections: [
        {
          heading: `${em('su_linhthach')} 4. Kinh Tế Thương Mại 44 Đặc Sản, Cầu Đổi Tri Linh → LT & Quà v2.8`,
          bullets: [
            '**`22` Nguyên Liệu Thô → `44` Đặc Sản (`1.4×–1.7×` Nhu Cầu Vùng):** Tinh luyện tại Thành Chính, đặt Auto-Trade theo biên độ giá hoặc ký Minh Ước Thành Thị nhận Tri Linh Sạch (`tri_linh`).',
            '**Cầu Đổi Lũy Tiến `Tri Linh → LT`, Nạp Vốn 1 Chiều & Shop Web:** Áp dụng trần tuần theo bậc (`60k / 120k / 180k / 225k LT`, tỉ lệ lũy tiến `1.25 → 2.50`), **Ngưỡng Vận Hành `70%`** và **Ấn Tín Hoạt Động** (`-65%`).\n\u00A0\u00A0↳ **Nạp Vốn `LT → Tri Linh` (1 Chiều):** Tỉ lệ **`10.000 LT = 2.000 TL`** (trần **`2.000 TL/ngày`**, **`10.000 TL/tuần`**); khóa nội bộ, không rút ngược sang LT.\n\u00A0\u00A0↳ **Chiến Lợi Phẩm PvP:** Đốt `60%`, không đổi được sang Linh Thạch và chỉ dùng tại **Shop Web** *(tuyệt đối không bán Đạo Tinh / Hồng Mông / Thần Thạch / Cứu Cực)*.',
            '**Quà Xác Nhận `/updates` v2.8:** Tặng **`+25.000 Linh Thạch`** *(áp dụng điều kiện chống clone `Lv >= 15 + Discord >= 30d + active <= 14d`)* + **`+10.000 Tri Linh Khai Quốc`** (`Vạn Giới Chinh Đồ`, khóa nội bộ) ngay khi xác nhận!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.7 — « Linh Thụ Ước Nguyện (/uocnguyen), Chủng Tộc Thiên Thần (Angel), 33 Linh Thú & Cân Bằng Kinh Tế 2.7B »:
 */
export const V27_CHANGELOG = {
  version: '2.7',
  title: 'ĐẠI CẬP NHẬT v2.7 — « LINH THỤ ƯỚC NGUYỆN (/uocnguyen), CHỦNG TỘC THIÊN THẦN & KINH TẾ 2.7B »',
  released_at: '2026-12-13',
  color: '#f472b6',
  is_big_update: true,
  ack_reward_lt: 0,
  ack_reward_bundle: {
    linh_thach: 0,
    red_gold_crystals: 0,
    items: [
      {
        item_id: 'wish_silk_ribbon',
        item_category: 'consumable',
        quantity: 2,
        ignore_cap: true,
        label: 'Dải Lụa Cầu Phúc Miễn Phí',
      },
    ],
  },
  ack_reward_summary: '+2× Dải Lụa Cầu Phúc Miễn Phí',
  summary:
    'Khai mở Linh Thụ Ước Nguyện (/uocnguyen — 3 nấc 2.000/6.000/18.000 LT, Mưa Hoa Tiên Giới 50/50 & Quầy Phúc Duyên), nâng kho lên 274 Linh Thú (Chủng tộc Thiên Thần 5 bé + 20 Tối Thượng + 8 Kemo/Elf), 526 Pháp Bảo / 162 Cứu Cực, 96 Linh Vực, /autoroll Cứu Cực, cân bằng Gacha/Kinh tế 2.7B, Lá Chắn Chống Clone 4 lớp & Gỡ/Gộp 6 lệnh!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/4 — Linh Thụ Ước Nguyện (/uocnguyen), Cây Server 50/50 & Quầy Đổi Phúc Duyên (0% PvP)',
      sections: [
        {
          heading: `${em('wish_tree_bloom', em('su_sparkle'))} 1. Linh Thụ Ước Nguyện & Thả Hoa Đăng (/uocnguyen — 0% PvP)`,
          bullets: [
            '**`3` Nấc Dâng Lễ Hàng Ngày (Reset `00:00` UTC+7 • Trần `46.000 LT/ngày`):** Nhận quà tiêu hao sinh hoạt, điểm **Phúc Duyên**, điểm **Cây Linh Thụ** và **Thiện Cảm Pet** *(tuyệt đối `0%` sức mạnh PvP & `0%` Đạo Tinh / Linh Nguyên HN)*:\n\u00A0\u00A0↳ **Nấc 1 — Treo Dải Lụa (`2.000 LT` hoặc `1` Phiếu Miễn Phí • `5/ngày`):** Quà sinh hoạt + `+1` Phúc Duyên + `+6` Thiện Cảm Pet + `+1` điểm Linh Thụ.\n\u00A0\u00A0↳ **Nấc 2 — Thả Hoa Đăng (`6.000 LT` • `3/ngày`):** Quà nấc cao + `1` Phúc Lợi sinh hoạt **`3 giờ`** + `+3` Phúc Duyên + `+3` điểm Linh Thụ.\n\u00A0\u00A0↳ **Nấc 3 — Dâng Đèn Thiên Hà (`18.000 LT` • `1/ngày`):** `3` gói quà Hoa Đăng + Phúc Lợi **`6 giờ`** *(chọn `1` hoặc Toàn Diện cả `4`)* + `+10` Phúc Duyên + `+10` điểm Linh Thụ & ghi danh **Bảng Công Đức**.',
            '**`4` Phúc Lợi Sinh Hoạt (Tối Đa `12g`) & Rương Mốc Server `50/50`:** Hương Hoa Tĩnh Tâm (`+10% EXP` Chat/Voice) • Thuận Phong Tầm Bảo (`-12%` thời gian `/explorer`) • Ngư Thủy Đồng Điệu (`+12%` cá Hiếm/Thần Thoại) • Thanh Khí Dưỡng Thần (xả ngay `-18%` & giảm `-12%` tốc Trọc Khí). Khi **Cây Server chạm `50/50`**, kích hoạt **Mưa Hoa Tiên Giới `2 giờ`** (`+12% EXP` & `-15%` Trọc Khí toàn server) và mở **[Hái Lộc Linh Thụ]** (`1/ngày` cho người đã đóng góp).',
            '**Quầy Đổi Phúc Duyên & Danh Hiệu:** Đổi `3` Danh hiệu độc quyền (`25 / 60 / 120` điểm), Đạo Cảnh **Linh Thụ Hoa Đăng Dạ Cảnh** (`90` điểm), Khung **Hoa Đăng Linh Thụ** (`140` điểm • `+12% EXP & LT`) và `5` vật phẩm tiện ích tuần (`1/tuần`).',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/4 — 274 Linh Thú (Chủng Tộc Thiên Thần), 526 Pháp Bảo / 162 Cứu Cực, 96 Linh Vực & /autoroll Cứu Cực',
      sections: [
        {
          heading: `${em('su_realm_star')} 2. Siêu Mở Rộng: 274 Linh Thú, 526 Pháp Bảo, 96 Linh Vực & Chủng Tộc Thiên Thần`,
          bullets: [
            '**Mở Rộng `274` Linh Thú (+`33` Loài Độc Nhất Mới):** Bổ sung **`20` Linh Thú Tối Thượng Thuần Thú**, **`5` Nữ Thú Nhân**, **`3` Nữ Tinh Linh (Elf)** và khai sinh chủng tộc mới **Thiên Thần (Angel `5` bé)** tốc độ cao (`690–770 SPD` & HAX nhân theo SPD), nâng tổng số nhánh tiến hóa **Hồn Nguyên** lên **`54`**!\n\u00A0\u00A0↳ **Đặc Quyền Cứu Cực Thiên Thần Đa Dụng:** Vũ khí / Bảo Ngọc / Chiến Hồn của Thiên Thần khi đeo cho **bất kỳ Pet khác chủ** vẫn giữ **`1.14×`** chỉ số cơ bản và kích hoạt **Set `2/3` Thiên Sứ Vạn Tương** (**`+8% SPD & +6% Toàn Chỉ Số`**)!',
            '**`526` Pháp Bảo (`162` Cứu Cực) & `96` Linh Vực:** Thêm **`30` Pháp Bảo Độc Nhất** (`10` Vũ Khí + `10` Bảo Ngọc + `10` Chiến Hồn), **`20` Tiến Hóa Chân Thần** (`10` Vũ Khí + `10` Bảo Ngọc), **`39` Cứu Cực** mới cho `13` Pet Hồn Nguyên mới & **`10` Linh Vực Độc Nhất** mới.',
          ],
        },
        {
          heading: `${em('ve_cau_tran', em('su_gacha_dice'))} 3. /autoroll Cứu Cực (Phí 10%) & Cân Bằng Gacha / Đài Quay Trấn`,
          bullets: [
            '**`/autoroll` Bể Cứu Cực (`/quaytran`):** Hỗ trợ chọn `loai:signature` (`cuu_cuc` / `quaytran`) dừng khi trúng Cứu Cực hoặc hết giới hạn lượt/LT giữ lại; phụ phí nền **`10%`** *(0% khi ưu tiên dùng Vé)*.',
            '**Biểu Giá Gacha & Phân Tầng Độc Nhất:** `/roll` Đồ/Pet **`135 / 1.200 LT`**, Linh Vực **`150 / 1.350 LT`**; **Đài Quay Trấn (`/quaytran`)** **`200 LT/Vé • 1.800 LT/10× • 3.000 LT/15 Vé`** & **`3 TT = 15 Vé`**; **Thức Tỉnh Trấn Cứu Cực** nâng lên Dạng 2 (**`80 TT + 80.000 LT`**) & Dạng 3 (**`160 TT + 180.000 LT`**). Nổ Độc Nhất Pet ưu tiên Tối Thượng thường trước nhánh Hồn Nguyên (`15%`); Pity Độc Nhất **`450`** lượt ở mốc **`2.5%`** *(tỉ lệ tự nhiên `0.015%`)*.',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/4 — Cân Bằng Kinh Tế 2.7B: Lò Dung Luyện, Đột Phá, Bí Cảnh Pity 36, Tháp Solo & /bet',
      sections: [
        {
          heading: `${em('su_linhthach')} 4. Kinh Tế Đột Phá, Shop Chủ Nhật, Bí Cảnh F12 (Pity 36) & Tháp Solo`,
          bullets: [
            '**Lò Dung Luyện Độc Nhất & Đột Phá:** Lò yêu cầu **`35` phôi + `120.000 LT`**, tỉ lệ **`65%`**, CD **`14` ngày** *(thất bại đốt `10` phôi giữ `25`, hoàn `100%` ví Pet, CD `3` ngày)*; **Thẻ Tẩy Trần Dung Luyện** **`95.000 LT`** (`1/tuần`). Tiến hóa **Chân Thần** Pet **`5.000–30.000 LT`**, đột phá **Hồn Nguyên** **`60.000 LT`**.\n\u00A0\u00A0↳ **Shop Chủ Nhật (`/shop_dacbiet`) & Bí Cảnh F12:** Quy đổi **`1.200 LT = 1 TT`**; **Hồn Nguyên Đạo Tinh** **`280 TT`** (`1/14 ngày`, Lv.80+), **Hồng Mông Tiến Hóa Tinh** **`160 TT`**. Bí Cảnh **F12** rớt tự nhiên Đạo Tinh **`0.2%–0.5%`** theo Trùm kèm **bảo hiểm cứng `36` lượt**!',
            '**Điều Chỉnh Nhẹ LT Sinh Hoạt (`-5%`) & Tháp Solo / `/bet`:** Điều chỉnh `-5%` sản lượng LT cho Động Phủ, Thú Triều, Câu Cá, Linh Ngư Trì, Nông Trại *(giữ lãi dương)*, Thám Hiểm, Bí Cảnh, Linh Mạch, Luyện Đan & `/quanli`. **Tháp Solo** giảm **`-10%` LT từ F600–F1000**; **Thẻ Reset Tháp** giá **`5.000 LT`** (`/shop`) / **`4.000 LT`** (`/shop_ngay`) / **`2.000 Chip`** (`/bet`) / **`650 Tinh Hoa`** (`/exchange`), giới hạn **`15 thẻ/ngày`**. **`/bet`** trần cược **`2.000 Chip`** & thuế rút **`15%`**.',
          ],
        },
      ],
    },
    {
      page: 4,
      subtitle: 'Trang 4/4 — Lá Chắn Chống Clone 4 Lớp, Gỡ/Gộp 6 Lệnh & Quà Xác Nhận v2.7',
      sections: [
        {
          heading: `${em('su_sparkle')} 5. Lá Chắn Chống Clone 4 Lớp & Gỡ / Gộp 6 Lệnh Gọn Gàng`,
          bullets: [
            '**Lá Chắn Chống Clone 4 Lớp (`/tangqua` & `/updates`):** `/tangqua` áp trần phẳng **`10.000 LT/ngày`**, **`50.000 LT/tuần`** *(nhận)*, **`15.000 LT/cặp/tuần`**, thuế **`15%`**, khóa chuyển tiếp **`24h`**, điều kiện Lv≥30 + Discord ≥30d + Bot ≥14d + hoạt động ≤7d, tự động đóng băng `/tangqua` cụm rủi ro cao. Quà `/updates` yêu cầu **Lv ≥ 15 + Discord ≥ 30 ngày + hoạt động ≤ 14 ngày** *(không đủ điều kiện vẫn mở khóa gameplay bình thường)*.',
            '**Gỡ & Gộp `6` Lệnh Cũ Gọn Khoang Lệnh:** Gỡ `/dothach`, `/blackjack`, `/slots`, `/crash` *(giữ nguyên **`/coinflip`**, `/bet`, `/thutrieu` cho nhiệm vụ Minigame)*; gộp `/thaplinhhuong` thành nút **[Thắp Linh Hương]** trong **`/gieoque`** và gộp `/divorce` thành nút **[Ly Hôn]** xác nhận `2` bước trong **`/marry`**.',
          ],
        },
        {
          heading: `${em('su_gift', em('su_sparkle'))} 6. Quà Xác Nhận Đại Cập Nhật v2.7 (+2× Dải Lụa Cầu Phúc Miễn Phí)`,
          bullets: [
            '**Xác Nhận Đọc Bản Cập Nhật v2.7 Nhận Ngay:** **`+2× Dải Lụa Cầu Phúc Miễn Phí`** *(trị giá `4.000 LT`, dùng trực tiếp tại `/uocnguyen` hoặc `/use` cho tài khoản đủ điều kiện)*!',
          ],
        },
      ],
    },
  ],
};

/**
 * Cập Nhật Ver 2.6 — « Động Phủ Tiên Khí (/dongphu), Tổ Hợp 4 Minigame Linh Thú (/thutrieu) & Shop Linh Dược »:
 */
export const V26_CHANGELOG = {
  version: '2.6',
  title: 'CẬP NHẬT v2.6 — « ĐỘNG PHỦ TIÊN KHÍ (/dongphu), TỔ HỢP 4 MINIGAME LINH THÚ (/thutrieu) & SHOP LINH DƯỢC »',
  released_at: '2026-12-10',
  color: '#38bdf8',
  is_big_update: false,
  ack_reward_lt: 2000,
  ack_reward_bundle: {
    linh_thach: 2000,
    red_gold_crystals: 0,
    items: [],
  },
  ack_reward_summary: '+2.000 LT',
  summary: 'Khai mở 8 Động Phủ Tiên Khí song song (/dongphu — 18.000 LT/7d, thanh Trọc Khí 3h–12h theo bậc Pet rảnh & 5 cơ chế cộng hưởng), tách Tab 8 « Linh Dược & Đan Lộ » trên /shop (3 bình Luck + 6 bình Linh Dược mới), ra mắt Tổ Hợp 4 Minigame Linh Thú (/thutrieu — 10 lượt/ngày CD 90p, Wave Vô Tận + BXH Tuần, Ấp Linh Đản + 16 Sổ Ấu Linh, Vân Du, Hộ Đạo 25p) và quà xác nhận +2.000 LT!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — 8 Động Phủ Tiên Khí (/dongphu), Thanh Trọc Khí (3h–12h), 5 Cộng Hưởng & Tab 8 /shop Linh Dược',
      sections: [
        {
          heading: `${em('dp_1_thanh_van', em('su_sparkle'))} 1. 8 Động Phủ Tiên Khí (/dongphu) & Tụ Bảo Bồn Treo Voice`,
          bullets: [
            '**Thuê Đa Phòng Song Song (`18.000 LT / 7 ngày`, tích tối đa `28 ngày`) & Đổi Phòng Giữ `100%` Hạn:** Khai mở `8` kênh thoại **Động Phủ Tiên Khí** theo cặp nguyên tố *(Tốc Tu 0–8h / Bế Quan >8h)* — treo Voice tích **Tụ Bảo Bồn** *(trần `25.000 LT` & `30` đặc sản, ân hạn rớt mạng `15 phút`)*.\n\u00A0\u00A0↳ **Thanh Trọc Khí (`3h–12h` theo Pet rảnh) & Tách Cứng Pet Đi `/explorer`:** Sức chịu đựng kinh mạch tỉ lệ theo bậc Pet Chính đang rảnh *(`3h` không Pet, `4h` Phàm -> `12h` Hồn Nguyên; rời Voice tự xả `-20%/giờ`)*; Pet đang bận thám hiểm `/explorer` được **tách cứng** khỏi hộ pháp Động Phủ *(không bị cộng Khó Chịu khi chủ nhân quá tải)*; chạm `100%` nổ **Tẩu Hỏa Nhập Ma** *(`-25%` két LT chưa thu, `-15%` Luck `2h`, khóa `30 phút`)*.',
            '**`5` Cơ Chế Cộng Hưởng Tu Luyện Trong Động Phủ:** **Cộng Hưởng Hợp Hệ Pet** *(`+10% LT` & `-15%` tốc Trọc Khí)* • **Tụ Linh Đồng Đạo** *(`+3%/người`, trần `+12% LT`)* • **Truyền Công Đồng Đạo** *(xả `-10%` Trọc Khí cho bạn & thưởng `+80 LT + 15 Thiện Cảm`)* • **Giờ Linh Triều** *(`×1.25` LT & `80p/đặc sản`)* • **Sổ Ấu Linh & Minigame** *(`+5% LT` vĩnh viễn + `+10% LT` `2h`)*.',
          ],
        },
        {
          heading: `${em('potion_dp_calm_minor', em('su_linhthach'))} 2. Tách Tab 8 « Linh Dược & Đan Lộ » Trên /shop (9 Món Linh Dược)`,
          bullets: [
            '**Quy Hoạch Gọn `/shop` (`potions` — `3` Bình Luck + `6` Linh Dược Động Phủ `/use`):** Tách `3` bình Luck sang Tab 8 **Linh Dược & Đan Lộ** cùng `6` Linh Dược mới:\n\u00A0\u00A0↳ **Nhóm Tịnh Hóa & Hộ Mạch:** **Thanh Tâm Tán** *(`450 LT` • `-25%` Trọc Khí)* • **Tịnh Thế Ngọc Lộ** *(`950 LT` • `-55%` Trọc Khí)* • **Cửu Chuyển Định Thần Đan** *(`2.200 LT` • xóa `100%` Trọc Khí + gỡ ngay Phản Phệ & Khóa `30p`)* • **Quy Nguyên Bảo Dịch** *(`850 LT` • `-30%` tốc tăng `4h`)* • **Hộ Mạch Linh Dịch** *(`1.400 LT` • khiên chặn `1` lần nổ về `75%`)* • **Tụ Linh Bạo Khí Đan** *(`1.100 LT` • `+20% LT` / `+25%` tốc Trọc `3h`)*.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — Tổ Hợp 4 Minigame Linh Thú (/thutrieu), 16 Sổ Ấu Linh, BXH Tuần & Quà Xác Nhận +2.000 LT',
      sections: [
        {
          heading: `${em('thutrieu_wave', em('su_crossed_swords'))} 3. Tổ Hợp 4 Minigame Linh Thú (/thutrieu — 10 Lượt/Ngày • CD 90 Phút)`,
          bullets: [
            '**`4` Chế Độ Giải Trí Đa Phong Cách (`10` Lượt/Ngày • Cooldown `90 Phút`):** Mỗi lượt hoàn tất tự động **tịnh hóa `-18%` Trọc Khí**, cấp **`+10% LT` Động Phủ trong `2 giờ`** và cộng **`+12` Thiện Cảm** (`-3%` Khó Chịu):\n\u00A0\u00A0↳ **(1) Thú Triều Sinh Tồn & BXH Tuần:** Vượt Wave vô tận với `4` thẻ chiến thuật (`Xung Kích`, `Hộ Thể`, `Bạo Phát`, `Thu Quân`) săn thưởng mốc Wave, Đá Sao, Đá Khắc Ấn, Linh Dược, Vé Cầu Trấn và đua BXH Tuần.\n\u00A0\u00A0↳ **(2) Ấp Linh Đản & `16` Sổ Ấu Linh + (3) Vân Du + (4) Hộ Đạo `25p`:** Tích `5/5` điểm ấp nở `16` loài **Tiểu Ấu Linh** `8` Hệ *(sưu tầm đủ `16/16` nhận **`+5% LT` Động Phủ vĩnh viễn** kèm tỉ lệ rớt Linh Nguyên Độc Nhất / Chân Thần)*; **Vân Du Tầm Bảo** `3` bước kỳ ngộ hoặc **Hộ Đạo Trấn Mạch** `25 phút` nhàn nhã!',
          ],
        },
        {
          heading: `${em('su_gift', em('su_sparkle'))} 4. Quà Xác Nhận Bản Cập Nhật v2.6 (+2.000 LT)`,
          bullets: [
            '**Xác Nhận Đã Đọc Bản Cập Nhật v2.6 Nhận Ngay:** **`+2.000 LT`** trực tiếp vào túi qua nút xác nhận trên `/updates` hoặc bất kỳ lệnh gameplay nào!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.5 — « Siêu Mở Rộng Nhất Thể Hóa: Kinh Tế • Câu Cá • 123 Trấn Cứu Cực • Pháp Tướng Thái Sơ & 10 Hồn Nguyên Mới »:
 */
export const V25_CHANGELOG = {
  version: '2.5',
  title: 'ĐẠI CẬP NHẬT v2.5 — « 123 TRẤN CỨU CỰC, PHÁP TƯỚNG THÁI SƠ 400%, 10 HỒN NGUYÊN MỚI & CÂN BẰNG TOÀN DIỆN »',
  released_at: '2026-12-08',
  color: '#f59e0b',
  is_big_update: true,
  ack_reward_lt: 4000,
  ack_reward_bundle: {
    linh_thach: 4000,
    red_gold_crystals: 15,
    items: [
      { item_id: 'dungeon_reset_card', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Thẻ Reset Bí Cảnh (/dungeon)' },
      { item_id: 'team_tower_reset_card', item_category: 'consumable', quantity: 2, ignore_cap: true, label: 'Thẻ Reset Tam Thú Thần Tháp' },
      { item_id: 'tournament_reset_card', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Thẻ Reset Đấu Trường (/tournament)' },
    ],
  },
  ack_reward_summary: '+4.000 LT • +15 TT • +1× Thẻ Reset Bí Cảnh • +2× Thẻ Reset Tháp 3v3 • +1× Thẻ Reset Đấu Trường',
  summary: 'Siêu cập nhật v2.5 hợp nhất Giai Đoạn 1 (QoL Câu Cá /exchange, 3 Quy Tắc Role 75/60/60 & 365 ngày, 7 nguồn LT, /quanli Sức Chứa PA A, Xuyên Giáp/Khiên, 41 Huy Hiệu Hồn Nguyên) & Giai Đoạn 2 (123 Bộ Trấn Cứu Cực & Đài Quay Trấn, Pháp Tướng Thức Tỉnh & Thái Sơ 3/3 300%->400%, 25 Bảo Ngọc Chân Thần, 30 Pháp Bảo mới, 5 Thú Nhân + 5 Nữ Elf Hồn Nguyên)!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/3 — Giai Đoạn 1: QoL Câu Cá, 7 Nguồn LT, /quanli PA A, 3 Quy Tắc Role & Xuyên Giáp/Khiên',
      sections: [
        {
          heading: `${em('bait_huyet_long', em('su_sparkle'))} 1. QoL Câu Cá (/exchange & /cauca), Vá Bug & 41 Huy Hiệu Hồn Nguyên`,
          bullets: [
            '**Mở Đổi `3` Mồi Đặc Biệt Bằng Linh Quả (`/exchange`):** **Mồi Linh Quả Ngũ Sắc** *(`8` LQ)* • **Mồi Đan Hương Tinh Hoa** *(`12` LQ)* • **Mồi Huyết Long Nhử Quái** *(`25` LQ • dùng chung trần `2/ngày`)*; ghim mồi khi `0` viên và tự đổi từ Linh Quả *(bảo toàn Ngư Phù)*.\n\u00A0\u00A0↳ **Vá Lỗi & Tỏa Sáng `41` Huy Hiệu Tròn Hồn Nguyên:** `@Nhiễm Nhiễm` chỉ trả lời khi tag trực tiếp; hiện đủ khung **THẦN KỸ SÁNG THẾ** trên `/info` & `/wiki`; đồng bộ `41` huy hiệu chân dung tròn Hồn Nguyên từ Discord đến Web Wiki `/me/`.',
          ],
        },
        {
          heading: `${em('su_linhthach', em('su_sparkle'))} 2. Cân Bằng 7 Nguồn LT, Trục Sức Chứa /quanli PA A, 3 Quy Tắc Role & Pierce`,
          bullets: [
            '**Tối Ưu `7` Nguồn LT & Trục Sức Chứa `C` `/quanli` (PA A):** Daily `~1.000 LT`, Weekly `8.500 LT`, Tháp 3v3 `621.000 LT`, giảm hao mòn quán `-40%` *(`25% -> 15%/ngày`)*, bỏ phụ phí đổi quán theo `C`, cộng mạnh Tip VIP, tỉ lệ VIP & EXP/Thiện Cảm Pet phụ.\n\u00A0\u00A0↳ **`3` Quy Tắc Role & Cân Bằng Chiến Đấu:** Trần buff kinh tế **`75 / 60 / 60`** (`farm/quanli/explorer`), `/exchange` gói LT cố định **`500 LT`**, trần cộng dồn Role **`365 ngày`**; **Xuyên Giáp** nhân giảm dần trần **`72%`** & **Xuyên Khiên** trần **`65%`** *(Tru Tiên `75%`)*.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/3 — Giai Đoạn 2: 123 Trấn Cứu Cực & Đài Quay Trấn, 25 Bảo Ngọc Chân Thần, 30 Pháp Bảo & 10 Hồn Nguyên Mới',
      sections: [
        {
          heading: `${em('ve_cau_tran', em('su_gacha_dice'))} 3. 123 Bộ Trấn Cứu Cực (3 Dạng Thức Tỉnh) & Đài Quay Trấn`,
          bullets: [
            '**123 Cứu Cực Chuyên Vũ (`41` Linh Thú × `3` Ô Vũ Khí/Bảo Ngọc/Chiến Hồn):** Thức tỉnh `3` dạng (*Nguyên Bản -> Chân Thần 20 TT -> Hồn Nguyên 40 TT*), **Tinh Luyện `R1 → R5`** (*+0% → +25% chỉ số & +0% → +4% Crit, khóa rơi `0%` khi đạt `R5`*); đeo khác chủ giữ **100% Chỉ Số & HAX Dạng 1** (*khóa Dạng 2/3, Tuyệt Kỹ Trấn, Sáng Thế & Set Chuyên Vũ cho đúng chủ nhân*) và tử trận `/explorer` tự về túi như Pháp Bảo Độc Nhất *(không rơi)*.\n\u00A0\u00A0↳ **Đài Quay Trấn — Bể Mở Toàn Server:** Ai cũng quay được, chọn **Pet Tâm Nguyện** (`40` Kemo/Elf), bảo hiểm cứng **`9.580`** & cận Pity **`8.500+`**, **Ấn Định Mệnh** bảo lưu, trọng số ưu tiên món mới **`4:1:0`**; quy đổi `2 TT = 15 Vé Cầu Trấn` hoặc trả thẳng LT `116 LT/Vé` *(10× = 9 Vé = 1.044 LT)*, Cứu Cực `0.0065%` miễn nhiễm buff Luck & Thần Thoại nâng `1.00%`.',
          ],
        },
        {
          heading: `${em('cuu_vi_hong_ho_hn', em('su_realm_star'))} 4. 5 Thú Nhân + 5 Nữ Tinh Linh Hồn Nguyên, 25 Bảo Ngọc Chân Thần & 30 Pháp Bảo Mới`,
          bullets: [
            '**Mở Rộng `31 -> 41` Hồn Nguyên Độc Bản:** Khai mở thêm **`5` Nữ Thú Nhân** và **`5` Nữ Tinh Linh Thuần Bền Bỉ** với `41/41` **Thần Kỹ Sáng Thế 1-of-1** độc bản cùng cơ chế chống cộng dồn hào quang trong 3v3.\n\u00A0\u00A0↳ **Kho Trang Bị Mở Rộng (`+30` Pháp Bảo & `25` Bảo Ngọc Chân Thần):** Thêm `30` Vũ Khí / Bảo Ngọc / Chiến Hồn bậc Thần Thoại & Độc Nhất mới, đồng thời mở khóa tiến hóa **Chân Thần** cho **`25` Bảo Ngọc Độc Nhất** *(tổng `60` Pháp Bảo Chân Thần)*!',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/3 — Pháp Tướng Thức Tỉnh, Linh Nguyên, Thái Sơ 3/3 (300% -> 400%) & Đại Lễ Xác Nhận v2.5',
      sections: [
        {
          heading: `${em('linh_nguyen_hon_nguyen', em('evo_crystal'))} 5. Pháp Tướng Thức Tỉnh, 7 Bậc Linh Nguyên & Thái Sơ Pháp Tướng (300% -> 400% MAX)`,
          bullets: [
            '**`30` Nhánh Pháp Tướng Nhân Tỉ Lệ (`10` Hệ × `3` Nhánh Không Trùng Lặp):** Dùng `1` **Linh Nguyên** đúng bậc để thức tỉnh & **khóa vĩnh viễn** `1/3` nhánh ở **`100%`**, cường hóa `10` bậc lên **`200%`**; tinh luyện Linh Nguyên `5:1` (+1 bậc) / `25:1` (+2 bậc), **khóa cứng Linh Nguyên Hồn Nguyên** không ghép từ bậc thấp.\n\u00A0\u00A0↳ **Thăng Hoa « Thái Sơ Pháp Tướng » (`300% -> 400% MAX`):** Đạt `200%` dùng `5` Linh Nguyên + `2` phôi cùng bậc *(bậc Độc Nhất / Chân Thần / Hồn Nguyên dùng `2` Thần Thoại thường + Đá Tiến Hóa + TT để bảo vệ tuyệt đối Pet 1-of-1)* kích hoạt cùng lúc **cả `3/3` nhánh**, tích hợp đầy đủ `4` lớp chống gian lận (Ví >= 10p, Snapshot UTC+7, Khóa Phôi + Hoàn 100% Ví 0% thuế, Trần Chỉ Số Pre-Cap).',
          ],
        },
        {
          heading: `${em('su_gift', em('su_sparkle'))} 6. Gói Quà Đại Cập Nhật v2.5 (Không Giới Hạn Trần Túi)`,
          bullets: [
            '**Xác Nhận Bản Cập Nhật v2.5 Nhận Ngay:** **`+4.000 LT` • `+15 TT` • `+1× Thẻ Reset Bí Cảnh (/dungeon)` • `+2× Thẻ Reset Tam Thú Thần Tháp` • `+1× Thẻ Reset Đấu Trường (/tournament)`** *(bỏ qua trần 10/10 trong túi)*!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.4 — « Đại Cải Tổ 65 Role Quyền Năng, 5 Role Chí Tôn & Chiết Hạn 2:1 »:
 */
export const V24_CHANGELOG = {
  version: '2.4',
  title: 'ĐẠI CẬP NHẬT v2.4 — « ĐẠI CẢI TỔ 65 ROLE QUYỀN NĂNG, 5 ROLE CHÍ TÔN & CHIẾT HẠN 2:1 »',
  released_at: '2026-12-07',
  color: '#f43f5e',
  is_big_update: true,
  ack_reward_lt: 2000,
  ack_reward_bundle: {
    linh_thach: 2000,
    items: [],
  },
  ack_reward_summary: '+2.000 LT',
  summary: 'Mở rộng 40 → 65 Role Quyền Năng với 65 Icon Role & App Emoji độc bản, dải màu Gradient 2 màu phân cấp (13 Role Hoist đỉnh bảng), nâng mạnh buff thực chiến cho 65/65 Role (LT /farm, /quanli, /explorer & Chiến Lực Pet tới +42%), khai mở 5 Role Chí Tôn (0.03% /roll + Hộp Role Chí Tôn 30 Ngày tại /shop_dacbiet) và ra mắt Chiết Hạn Đổi Role Cùng Cấp 2 : 1 ngay trong Hub /roles!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — 65 Role Quyền Năng, 65 Icon Độc Bản, Gradient 2 Màu & Buff Kinh Tế / Chiến Lực',
      sections: [
        {
          heading: `${em('role_icon_01_hong_mong_chi_ton', em('su_medal_role'))} 1. Mở Rộng 40 → 65 Role Quyền Năng, 65 Icon Độc Bản & Gradient 2 Màu`,
          bullets: [
            '**65 Role Quyền Năng Phân 5 Phẩm Cấp *(giữ nguyên 100% Role & hạn cũ)*:** `24` Phàm Phẩm *(bán lẻ trọn bộ 24 gói trong `/shop`)* • `16` Linh Phẩm • `12` Tiên Phẩm • `8` Thần Thoại • `5` **Chí Tôn**, phối tổ hợp quyền Discord sáng tạo & an toàn tuyệt đối.\n\u00A0\u00A0↳ **65 Biểu Tượng Role (`role.icon`) & 65 App Emoji Riêng:** Đã gắn trực tiếp từng huy hiệu riêng bên cạnh tên thành viên trên Discord, trong menu `/roles`, `/shop`, tra cứu `/info` *(kèm ảnh `512×512`)* và Web Wiki `wiki.thodong.com/#roles`.\n\u00A0\u00A0↳ **Bảng Màu Gradient 2 Màu Không Đụng Hàng:** `24` Phàm Phẩm dùng tông ngọc/bạc hài hòa, tăng độ rực dần lên **`13` Role `Hoist` Đỉnh Bảng** *(`5` Chí Tôn + `8` Thần Thoại)* tách khung nổi bật trên danh sách thành viên.',
          ],
        },
        {
          heading: `${em('role_icon_05_cuu_thien_than_nong', em('su_sparkle'))} 2. Buff Thực Chiến 65/65 Role — Tăng Mạnh Linh Thạch & Chiến Lực`,
          bullets: [
            '**Xóa Sạch Role `0%` Buff — Thêm 3 Nhánh Kinh Tế LT Thực Chiến:**\n\u00A0\u00A0↳ **Buff Nông Trại (`farmLtPct`, trần `+120%`):** Cộng thẳng vào thu hoạch `/farm` và đổi gói Linh Thạch tại `/exchange`.\n\u00A0\u00A0↳ **Buff Phố Thương Nghiệp (`quanliLtPct`, trần `+100%`) & Thám Hiểm (`explorerLtPct`, trần `+100%`):** Tăng trực tiếp doanh thu chốt sổ `/quanli` và thưởng nhận về từ `/explorer`.\n\u00A0\u00A0↳ **Chiến Lực Linh Thú (`petPowerPct` tới `+42%`):** Nâng trần sức mạnh Pet cho các bậc cao và hiển thị đầy đủ từng dòng cộng dồn tại `/buff` & Tiên Phủ `/me/`.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — 5 Role Chí Tôn (0.03%), Hộp Chí Tôn /shop_dacbiet & Chiết Hạn Đổi Cùng Cấp 2 : 1',
      sections: [
        {
          heading: `${em('supreme_role_box_30d', em('su_sparkle'))} 3. Ngũ Đại Chí Tôn (0.03% Gacha) & Hộp Role Chí Tôn (/shop_dacbiet)`,
          bullets: [
            '**5 Role Chí Tôn Siêu Hiếm (`/roll loai:role` & `/autoroll`):** Xuất hiện ở tỉ lệ cố định **`0.03%`**, bỏ hoàn toàn mốc `7 ngày` *(chỉ ra `30 ngày` / `60 ngày` / `90 ngày` / `Vĩnh Viễn`)*, không bao giờ bị tự bán `/autosell`, được bảo vệ khỏi rã hàng loạt và hoàn **`600 LT + 5 Đá Sao`** nếu trùng Vĩnh Viễn.',
            '**« Hộp Role Chí Tôn (30 Ngày) » (`supreme_role_box_30d`):** Mở bán tại `/shop_dacbiet` giá **`120 Tinh Thạch`** *(giới hạn `1/tuần`, tự chặn mua nếu đã đủ `5/5` Vĩnh Viễn)*; mở qua `/use` ưu tiên cộng `+30 ngày` vào Role Chí Tôn chưa sở hữu.',
          ],
        },
        {
          heading: `${em('su_gacha_dice', em('su_sparkle'))} 4. Role Hub /roles & Chiết Hạn Đổi Role Cùng Cấp (2 : 1)`,
          bullets: [
            '**Đeo / Tháo Nhanh & Chiết Hạn Đổi Role Cùng Cấp (`2 : 1`):**\n\u00A0\u00A0↳ **Đeo / Tháo 1 Chạm:** Chọn trực tiếp Role bạn sở hữu ngay trên trang 1 `/roles` để đeo/tháo đồng bộ Discord tức thì.\n\u00A0\u00A0↳ **Chiết Hạn `2 : 1` Chính Xác Từng Giờ:** Cắt `D` ngày từ Role có hạn từ **`14 ngày` trở lên** *(không áp dụng Vĩnh Viễn)* để chuyển nhận **`D / 2` ngày** sang bất kỳ Role **cùng phẩm cấp** nào bạn chọn — hỗ trợ mốc nhanh `30d / 60d / 90d / 50% / Chuyển Hẳn 100%` *(tự bàn giao ô đeo Discord)* và hộp nhập ngày tùy chỉnh. Xác nhận bản cập nhật v2.4 nhận ngay **`+2.000 LT`**!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.3 — « Linh Ngư Trì, Thẻ Reset Đa Chế Độ & Nhiễm Nhiễm AI »:
 */
export const V23_CHANGELOG = {
  version: '2.3',
  title: 'ĐẠI CẬP NHẬT v2.3 — « LINH NGƯ TRÌ, THẺ RESET ĐA CHẾ ĐỘ & NHIỄM NHIỄM AI »',
  released_at: '2026-12-06',
  color: '#06b6d4',
  is_big_update: true,
  ack_reward_lt: 2000,
  ack_reward_bundle: {
    linh_thach: 2000,
    items: [
      { item_id: 'fish_feed_basic', item_category: 'consumable', quantity: 3, ignore_cap: true, label: 'Cám Linh Thảo' },
    ],
  },
  ack_reward_summary: '+2.000 LT • +3× Cám Linh Thảo',
  summary: 'Khai mở Hồ Nuôi Cá Linh Ngư Trì 8 Ô (/cauca + /exchange fish 17.800 LT & 120 Ngư Phù/ngày), tăng thưởng Tháp Đơn F500+ (+15% LT) & Tháp 3v3 (+20% LT) kèm Ảnh Đội Hình + Nhãn Bộ 1/2/3, ra mắt 3 Thẻ Reset Đa Chế Độ (Ma Trận Rơi 10 Nguồn), hoàn thiện /tournament 30/30 Battle Card, nâng cấp AI Mention Nhiễm Nhiễm 3 tầng ký ức và tối ưu Web Wiki / /quanli!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — Linh Ngư Trì 8 Ô, /exchange fish, Tăng Thưởng Tháp & 3 Thẻ Reset',
      sections: [
        {
          heading: `${em('fish_feed_basic', em('su_sparkle'))} 1. Hồ Nuôi Cá Linh Ngư Trì (8 Ô • /cauca & /exchange fish)`,
          bullets: [
            '**Hệ Sinh Thái Nhân Giống `8 Ô × 8 Con`:** Mở tối đa `8` ô loài riêng biệt *(`2` ô đầu miễn phí • trần `2` cá giống + `6` cá con/ô, cách ly Bể Thủy Cung)*. Thuần hóa tăng `40% → 70% → 100%`; dùng `3` loại thức ăn mới trong `/shop` *(`165 / 475 / 950 LT` khớp tier)* và nhận ảnh trạng thái **Canvas `1600×900`** trực tiếp trong `/cauca` *(bỏ đói `>48h` tụt `-25%/ngày` về `0%` chết ô, không đóng băng Nghỉ Phép)*.',
            '**Quầy Thu Mua `/exchange fish` (`17.800 LT` & `120 Ngư Phù`/Ngày):** Bán cá nuôi thu hoạch sang **Linh Thạch** hoặc **Ngư Phù** theo trần ngày riêng biệt *(ổn định trung–khá và mở khóa slot thụ động)*.',
          ],
        },
        {
          heading: `${em('team_tower_reset_card', em('su_sparkle'))} 2. Tăng Thưởng Tháp, Nhãn Bộ 1/2/3 & 3 Thẻ Reset Đa Chế Độ`,
          bullets: [
            '**Tăng Thưởng Tháp & Đội Hình 3v3 (`+15%` / `+20% LT`):**\n\u00A0\u00A0↳ **Tháp Thí Luyện Đơn `F500+`:** Tăng `+15% Linh Thạch` toàn tuyến `F500–F1000` *(gồm mốc `F500` & thưởng tầng)*.\n\u00A0\u00A0↳ **Tam Thú Thần Tháp `3v3`:** Tăng `+20% LT` xuyên suốt `F1–F300`, xuất **Ảnh Đội Hình `1600×800`**, thêm nút `[Tháo Đội Hình]` trên `/nhiemvu` và vá `6` lỗi tương tác/đồng bộ tháp.',
            '**Bộ Trang Bị `/inv` & 3 Thẻ Reset Đa Chế Độ (`/use`):**\n\u00A0\u00A0↳ **Chuyển Nhanh `Bộ 1/2/3` & Nhãn Trang Bị:** Bố cục `[Bộ 1] [Bộ 2] [Bộ 3]` từ trái sang phải trên `/inv`, đồng bộ nhãn `(Đang trang bị: Bộ X)` xuyên suốt `/inv`, `/phapbao`, `/linhthu`, `/linhvuc` & `/equip`.\n\u00A0\u00A0↳ **3 Thẻ Reset Mới *(trần túi `10`, không bán `/shop`)*:** **Thẻ Reset Tháp 3v3**, **Thẻ Reset Bí Cảnh** và **Thẻ Reset Đấu Trường** *(`Lv.25+` • `1/ngày` • `2/tuần`)* rơi chéo trong **Ma Trận `10` Chế Độ** *(0% tự rơi để chống vòng lặp vô hạn)* kèm chống khai thác ở `/use`.',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — /tournament 30/30 Card, Nhiễm Nhiễm AI Mention & Web Wiki / /quanli',
      sections: [
        {
          heading: `${em('tourn_crest_emblem', em('su_sparkle'))} 3. Đấu Trường /tournament 30/30 Battle Card & Ảnh Nháp`,
          bullets: [
            '**Đủ `30/30` Battle Cards & DAG `31` Tầng Hội Tụ:** Mọi ải `1..30` trên `/tournament` đều xuất chiến báo trực quan và Web Battle Log chi tiết, kèm **Canvas Nháp `3` Thẻ `1500×750`** ở màn hình chọn Linh Thú/Cơ Duyên.',
          ],
        },
        {
          heading: `${em('su_sparkle')} 4. Nhiễm Nhiễm AI Mention, Artwork Mới & Cổng Wiki`,
          bullets: [
            '**Nâng Cấp Não Bộ AI Mention (`3` Tầng Ký Ức):** Tối ưu trí nhớ ngữ cảnh đa tầng, cơ chế **Dynamic Thinking**, phân tách phong cách **Thanh Lãnh Slay** *(với người ngoài)* và **Trung Thành Dịu Nhẹ** *(riêng Tiểu thư Fuyumi)*, kiểm soát gọn `1–2` emote.',
            '**Mỹ Thuật Mới, `/quanli` & Web Wiki:**\n\u00A0\u00A0↳ **Vẽ Mới `3` Dạng « Hồng Mông Đạo Liên Cơ »:** Thay toàn bộ splash Bản Gốc, Chân Thần & Hồn Nguyên sắc nét chuẩn `1254×1254`.\n\u00A0\u00A0↳ **`/quanli` & `wiki.thodong.com`:** Báo rõ trạng thái tạm dừng mua sắm khi Pet nghỉ phép/bận/bị thương; dọn nút Wiki dư trên lệnh phụ; cân lưới không ô trống (`/cauca/`, `/quanli/`, `/glossary/`), phóng to ảnh `/guides/` & thêm mục **Linh Ngư Trì**. Xác nhận v2.3 nhận **`+2.000 LT • +3× Cám Linh Thảo`**!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.2 — « Vạn Giới Thí Luyện & Tiên Hồ Thùy Điếu »:
 */
export const V22_CHANGELOG = {
  version: '2.2',
  title: 'ĐẠI CẬP NHẬT v2.2 — « VẠN GIỚI THÍ LUYỆN & TIÊN HỒ THÙY ĐIẾU »',
  released_at: '2026-12-04',
  color: '#f59e0b',
  is_big_update: true,
  ack_reward_lt: 1500,
  ack_reward_summary: '+1.500 LT',
  summary: 'Tối ưu tốc độ phản hồi < 2s & đồng bộ 3-Node, nâng cấp Wiki /me (OAuth2 Read-Only) & 70 lệnh, mở Độc Bản Luyện Đỉnh (/tienhoa Tab 5 + Thẻ Tẩy Trần), Tháp Đơn F501–F1000, Tam Thú Thần Tháp F1–F300, Ca Trực Vàng /quanli, Tiên Hồ Thùy Điếu /cauca 40 loài cá và Đấu Trường Roguelike /tournament 30 Ải!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — Hạ Tầng < 2s, Wiki /me, Luyện Đỉnh Độc Nhất & Tháp F1000 / Tam Thú F300',
      sections: [
        {
          heading: `${em('su_thunder_hax', em('su_sparkle'))} 1. Tối Ưu Tốc Độ < 2s, Đồng Bộ 3-Node & Bảo Mật Toàn Diện`,
          bullets: [
            '**Tốc Độ Phản Hồi `< 2s` & Đồng Bộ 3-Node:** Nâng cấp định tuyến biên Cloudflare, bộ nhớ đệm ảnh R2 CDN và đồng bộ 3 chiều `Legacy <-> TUF <-> Cloud` không độ trễ, rút gọn toàn diện thời gian xử lý `/battle`, `/bet`, `/profile`, `/inv`, `/explorer` và `/luyendan`.',
            '**Vá Bảo Mật & Chống Kẹt Toàn Diện:** Khóa giao dịch nguyên tử toàn cục chống trùng lặp tài nguyên, tự động bảo vệ hiển thị khi đường truyền bận và siết quyền bấm nút chính chủ trên `/inv` & `/luyendan`.',
          ],
        },
        {
          heading: `${em('su_wiki_scroll', em('su_sparkle'))} 2. Cổng Web Wiki Nâng Cấp (wiki.thodong.com & /me)`,
          bullets: [
            '**Tiên Phủ Cá Nhân `/me` (Discord OAuth2 Chỉ Đọc):** Đăng nhập an toàn `100% Read-Only` để theo dõi Nông Trại, Luyện Đan, Thám Hiểm, Phố `/quanli`, Câu Cá `/cauca`, Giải Đấu `/tournament`, `% Hoàn Thành Đồ Giám` trực tiếp trên từng thẻ Codex và Cố Vấn Tháp.',
            '**Danh Bạ `70` Lệnh & Giao Diện Vàng Kim:** Bổ sung Modal chi tiết 6 khối cho đủ **70 lệnh**, mở chuyên trang Ngư Phổ `/cauca/`, hợp nhất thẻ Bốn Mùa & Xu Hướng Tuần tại `/quanli/` cùng thanh cuộn vàng kim đồng bộ.',
          ],
        },
        {
          heading: `${em('v22_unique_forge_cauldron', em('evo_crystal'))} 3. Độc Bản Luyện Đỉnh (/tienhoa Tab 5), Tháp Đơn F1000 & Tam Thú Thần Tháp`,
          bullets: [
            '**Độc Bản Luyện Đỉnh (`/tienhoa` Tab 5 + Thẻ Tẩy Trần):** Hiến `20` phôi Thần Thoại thường hợp lệ + `25.000 LT` tại cửa **Linh Thú** hoặc **Vạn Bảo** để luyện `1` món Độc Nhất chưa có chủ *(hồi chiêu `7 ngày`, xóa ngay bằng `Thẻ Tẩy Trần Dung Luyện` mua ở `/shop` hoặc săn Boss hiếm)*!',
            '**Tháp Đơn `F501–F1000` & Tam Thú Thần Tháp `F1–F300`:**\n\u00A0\u00A0↳ **Tháp Thí Luyện Đơn `F501–F1000`:** Xoay vòng `10` Hệ Thủ Tháp cố định có xem trước khắc hệ, thưởng `Hồn Nguyên Đạo Tinh` (`F750/F1000`), `Thẻ Tẩy Trần` (`F650/F900`) & danh hiệu **« Thiên Đạo Vô Cực »** tại `F1000`.\n\u00A0\u00A0↳ **Tam Thú Thần Tháp `F1–F300`:** Xuất trận cùng lúc `3` Linh Thú khác loài + `9` Pháp Bảo riêng (`5 lượt/ngày`), nuôi `+2đ Thiện Cảm` cả đội và mở khóa khung **« Vạn Thú Chí Tôn »** (`+52% EXP & +52% LT`) tại `F300`!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — Ca Trực Vàng /quanli, Tiên Hồ Thùy Điếu /cauca & Đấu Trường /tournament',
      sections: [
        {
          heading: `${em('rod_t6_hon_don', em('ql_shift_chef'))} 4. Ca Trực Vàng (/quanli) & Tiên Hồ Thùy Điếu (/cauca)`,
          bullets: [
            '**Ca Trực Vàng Chủ Quán (`/quanli` `6 ca/ngày`):** Trực tiếp điều hành **Đứng Bếp Điều Vị** *(`+30% LT/h` • dùng kèm Cá Tươi nhân `1.5x` thưởng nóng)*, **Tiếp Đón Khách Quý** *(`+20đ Thiện Cảm` Nhân Viên & `2x` Sổ Khách Quý)* và **Quảng Bá Lễ Hội** *(`+35% Lượng Khách & +10% VIP`, hồi chiêu `30p/ca`)*.',
            '**Tiên Hồ Thùy Điếu (`/cauca` — `40` Loài Cá & Bể Thủy Cung `6` Ô):**\n\u00A0\u00A0↳ Khám phá `7` Ngư Trường, `40` loài cá (`28` theo hồ + `12` đặc sản Bốn Mùa), `6` bậc Cần Câu, `4` loại Mồi, `2` lồng Ngư Lung `6h` và Chợ Cá *(trần cứng `1.200 LT/ngày`, phần dư đổi sang `Ngư Phù`)*.\n\u00A0\u00A0↳ Quyết đấu `6` **Thủy Quái Hải Vương** săn khung **« Hải Vương Thùy Điếu »** (`+12% EXP & +12% LT`), chế `5` món **Tiên Trù** liên thông và thả **Bể Thủy Cung `6` ô** nhận tối đa `+6% EXP • +6% Luck • +6% Quán Hải Sản`.',
          ],
        },
        {
          heading: `${em('tourn_crest_emblem', em('su_arena'))} 5. Đấu Trường Roguelike Đội Hình Ảo (/tournament — 30 Ải)`,
          bullets: [
            '**Chinh Phục `30 Ải` Solo & Party `1–3` Người (`2 lượt/ngày`):** Khởi đầu rút `1/3` Linh Thú tinh anh ảo (`Lv.50 • 5 Sao • Ấn C`), qua mỗi ải mở **Bộ Thẻ Cơ Duyên Cá Nhân** *(`1 lần Đổi Lại Thẻ/Chương`, hạn chọn `90s`, đầu mỗi ải hồi `100% MaxHP`)* để ghép trang bị, Lãnh Địa, Chân Thần & Hồn Nguyên ảo **cô lập `100%`** khỏi túi đồ thật.',
            '**Trùm Chương & Trần Thưởng `15.000 LT/người/lượt`:** Các ải Trùm (`5, 10, 15, 20, 25, 30`) xuất thẻ chiến báo Canvas + Web Battle Log `6h`; tổng kết trao tối đa **`15.000 LT/người/lượt`** *(trần cứng sau mọi buff)* kèm `Mảnh Hỗn Độn`, `Mảnh Chân Thần Binh` và cơ hội rơi `Thẻ Tẩy Trần Dung Luyện` (`0.4%` Ải `25` • `1.0%` Ải `30`). Xác nhận bản cập nhật v2.2 nhận ngay **`+1.500 LT`**!',
          ],
        },
      ],
    },
  ],
};

/**
 * Cập Nhật Ver 2.1 — Đại Tu /tienhoa & /quanli Tiếng Việt, Bảo Dưỡng Quán, /testbuild, /autoroll & Web Wiki 5 Trang:
 */
export const V21_CHANGELOG = {
  version: '2.1',
  title: 'CẬP NHẬT v2.1 — /TIENHOA & /QUANLI VIỆT HÓA, BẢO DƯỠNG QUÁN, /TESTBUILD, /AUTOROLL & WEB WIKI TOÀN DIỆN',
  released_at: '2026-12-03',
  color: '#a855f7',
  is_big_update: false,
  ack_reward_lt: 1500,
  ack_reward_summary: '+1.500 LT',
  summary: 'Đại tu /tienhoa 4 tab tiếng Việt dễ hiểu, Việt hóa 100% /quanli + Bảo Dưỡng Quán (25%/ngày), ra mắt /testbuild so kèo Bộ 1/2/3, /autoroll tự quay (+5% phí), chia nút form /info và Web Wiki 5 trang tại wiki.thodong.com.',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — /tienhoa, /info, /quanli Việt Hóa & Bảo Dưỡng Quán',
      sections: [
        {
          heading: `${em('evo_crystal', em('su_sparkle'))} 1. Đại Tu /tienhoa & Nút Form /info`,
          bullets: [
            '**/tienhoa 4 Tab Tiếng Việt:** Chia rõ `Tiến Hóa Pet`, `Vũ Khí Chân Thần`, `Đột Phá Hồn Nguyên`, và `Chế Tạo Đá`; hiển thị đủ 6 loại đá & công thức trực quan, form modal hoàn toàn tiếng Việt.',
            '**/info Chia Nút Trực Tiếp:** Mọi Linh Thú & Vũ Khí có dạng `Chân Thần` hoặc `Hồn Nguyên` đều có nút chuyển form trực tiếp `[Bản Gốc]`, `[Chân Thần]`, `[Hồn Nguyên]`, đồng bộ 100% ảnh Discord & Web Wiki.',
          ],
        },
        {
          heading: `${em('shop_milk_tea', em('su_sparkle'))} 2. /quanli Việt Hóa & Bảo Dưỡng Quán`,
          bullets: [
            '**Việt Hóa 100% Menu `/quanli`:** Đổi toàn bộ nhãn sang tiếng Việt (`Nâng cấp quán`, `Mở quán mới`, `Xếp nhân viên`, `Bảo dưỡng quán`, `Tự động bảo dưỡng`, v.v.).',
            '**Hệ Thống Bảo Dưỡng Quán:** Quán hao mòn **25% độ bền/ngày** *(đóng băng khi bật Nghỉ Phép)*. Phí bảo dưỡng từ **5% đến 10%** doanh thu ngày theo cấp quán; giữ **100% độ bền** nhận thưởng **`+3% LT` & `+5% Khách Quý`**!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — /testbuild, /autoroll & Web Wiki Portal 5 Trang',
      sections: [
        {
          heading: `${em('su_crossed_swords')} 3. Đấu Thử Bộ Trang Bị (/testbuild) & Auto-Roll (/autoroll)`,
          bullets: [
            '**/testbuild:** So kèo giữa **Bộ 1 / Bộ 2 / Bộ 3** với 2 chế độ **1 Trận** *(Battle Card + Web Log)* hoặc **10 Trận** *(thống kê tỷ lệ thắng cân bằng lượt đi trước)* — không tốn thể lực hay LT.',
            '**/autoroll:** Tự động quay liên tiếp theo mục tiêu (*Tiên Phẩm+*, *Thần Thoại+*, *Độc Nhất*, *Role Vĩnh Viễn*) với phụ phí tiện ích **+5%**, hỗ trợ giới hạn lượt & giữ lại LT.',
          ],
        },
        {
          heading: `${em('su_wiki_scroll')} 4. Web Wiki Toàn Diện (wiki.thodong.com)`,
          bullets: [
            '**5 Chuyên Trang Đầy Đủ:** Từ Điển Codex (Pet, Pháp Bảo, Lãnh Địa, **Roles & Khung Viền**), **Cẩm Nang Chơi** (`/guides/`), **Thuật Ngữ & Ngũ Hành** (`/glossary/`), **Danh Bạ Lệnh** (`/commands/`) và **Phố /quanli** (`/quanli/`).',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật Ver 2.0 — Khai Nguyên Hồn Nguyên, Phố Thương Mại /quanli, Vũ Khí Chân Thần & Tái Cân Bằng Meta:
 */
export const V20_CHANGELOG = {
  version: '2.0',
  title: 'ĐẠI CẬP NHẬT v2.0 — KHAI NGUYÊN HỒN NGUYÊN, PHỐ /QUANLI & VŨ KHÍ CHÂN THẦN',
  released_at: '2026-12-02',
  color: '#f43f5e',
  is_big_update: true,
  ack_reward_lt: 5000,
  ack_reward_bundle: {
    linh_thach: 5000,
    locked_pet_wallet_lt: 30000,
    red_gold_crystals: 20,
    farm_essence: 200,
    items: [
      { item_id: 'mythic_selector_card', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Thẻ Chọn Thần Thoại' },
    ],
  },
  ack_reward_summary: '+5.000 LT • +30.000 LT Quỹ Ví Pet (Khóa V2.0) • +20 TT • +200 Linh Quả • +1 Thẻ Chọn Thần Thoại',
  summary: 'Khai mở tầng tối cao Hồn Nguyên (30 Thú Nhân + 1 Độc Tôn Fuyumi), Hệ sinh thái Phố Thương Mại /quanli 12 Quán & Ví Tiêu Vặt Pet (231 khẩu vị), Vũ Khí Chân Thần (+30 vũ khí tiến hóa), 50 Pet Độc Nhất & 40 Linh Vực mới!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — Khai Nguyên Hồn Nguyên, Vũ Khí Chân Thần & Kho V2.0',
      sections: [
        {
          heading: `${em('su_realm_star')} 1. Đột Phá Hồn Nguyên (30 Thú Nhân + 1 Fuyumi)`,
          bullets: [
            '**Tầng Cao Nhất Tiên Giới:** Khi **30 Thú Nhân** *(10 V1.7 + 20 Nữ Thú Nhân V2.0)* hoặc **Cửu Vĩ Hồng Hồ** đạt Chân Thần `Lv.100` (`10★ • Bậc 9`), dùng **`1× Hồn Nguyên Đạo Tinh` + `5× Hồng Mông Tinh`** để đột phá với **31 Kỹ Năng Genesis Độc Bản** & **Đạo Uy Hồn Nguyên**!',
            '**3 Nguồn Kiếm Hồn Nguyên Đạo Tinh:** Rớt tại **Bí Cảnh Tầng 12** *(Pity 15 lượt >= 3 Tinh Anh, tối đa 1 viên/tuần)*, **Tháp Tầng 500** *(có nhận bù 1 lần cho kỳ cựu)*, và **Shop Đặc Biệt Chủ Nhật (`180 TT` • Lv.80+ • chu kỳ 14 ngày)**.',
          ],
        },
        {
          heading: `${em('su_crossed_swords')} 2. Vũ Khí Chân Thần & 200+ Thực Thể Ver 2.0`,
          bullets: [
            '**Tiến Hóa Vũ Khí Chân Thần:** **20 Vũ Khí Độc Nhất cũ** & **10 Vũ Khí Chân Thần mới** tiến hóa bằng **`Chân Thần Binh Tinh`** *(ghép từ Mảnh tại `/explorer` & Bí Cảnh)* kèm **50 Pet Độc Nhất mới**, **30 Pet Thần Thoại**, **30 Vũ Khí Thần Thoại**, và **40 Linh Vực • Thần Thức • Thần Cảnh** mới!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — Hệ Sinh Thái /quanli, Ví Tiêu Vặt Pet & Quà Mở Bản Ver 2.0',
      sections: [
        {
          heading: `${em('shop_milk_tea', em('su_sparkle'))} 3. Phố Thương Mại /quanli — 12 Quán & 231 Khẩu Vị`,
          bullets: [
            '**Phố Thương Mại 4 Ô Quán & 4 Mùa (7 ngày/mùa):** Mở quán từ `Lv.5/20/45/70`, nâng 3 trục **Hiệu Suất / Danh Tiếng / Sức Chứa** đạt **5 Hạng Quán** *(đã tăng **`+10%` toàn bộ sản lượng LT `/quanli`**)*, xếp Pet dư làm **Nhân Viên**, tiếp tế **`/farm` & `/luyendan`**, và sưu tầm **Sổ Khách Quý** mở **3 Khung Avatar & Danh Hiệu Thương Hội**!',
            '**Ví Tiêu Vặt & Độ Khó Chịu Pet Chính:** Nhận ngay **30.000 LT Quỹ Ví Pet Khóa** để bé tự dạo phố hằng ngày *(không rút được về ví chính; ví nạp riêng hoàn lại nếu phân rã/tử nạn)*. Cho ăn đủ Max nhận **`+300..+600` Thiện Cảm/ngày + Hoàn 12–20% LT + 5 Quà Mang Về Non-P2W**! Tháp mỗi **100 tầng** tăng lên **`+2 Tinh Hoa Hỗn Độn`**, mốc **Tầng 400** tặng thêm **`+1 Hồng Mông Tiến Hóa Tinh`** *(có bù người chơi cũ)*.',
          ],
        },
        {
          heading: `${em('su_gift')} 4. Gói Quà Mở Bản Ver 2.0 & Web Codex Chính Thức`,
          bullets: [
            '**Quà Xác Nhận v2.0:** Nhận ngay **`+5.000 LT`**, **`+30.000 LT Quỹ Ví Pet (Khóa V2.0)`**, **`+20 TT`**, **`+200 Linh Quả`** và **`+1 Thẻ Chọn Thần Thoại`** *(bỏ qua giới hạn trần túi)*!',
            '**Web Codex Ver 2.0:** Tra cứu full Pet Hồn Nguyên, Pháp Bảo, Lãnh Địa & ROI `/quanli` tại **[wiki.thodong.com](https://wiki.thodong.com/)** • **[wiki.thodong.com/quanli](https://wiki.thodong.com/quanli/)**.',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật v1.9 — Đấu Trường Cá Cược (/bet), Bí Cảnh Cổ Mộ (/dungeon), /use, /autofarm & Tối Ưu Toàn Diện:
 */
export const V19_CHANGELOG = {
  version: '1.9',
  title: 'ĐẠI CẬP NHẬT v1.9 — CÁ CƯỢC /BET, BÍ CẢNH /DUNGEON, /USE, /AUTOFARM & TỐI ƯU TOÀN DIỆN',
  released_at: '2026-11-30',
  color: '#8b5cf6',
  is_big_update: true,
  ack_reward_lt: 1500,
  ack_reward_bundle: {
    linh_thach: 1500,
    red_gold_crystals: 5,
    farm_essence: 200,
    items: [],
  },
  ack_reward_summary: '+1.500 LT • +200 Linh Quả • +5 Tinh Thạch Hồng Kim',
  summary: 'Ra mắt Đấu Trường Cá Cược (/bet), Bí Cảnh Cổ Mộ 12 Tầng (/dungeon), Lệnh /use & Thẻ Độc Nhất, /autofarm Trồng Nhanh & Tự Gieo Lại, cùng cân bằng kinh tế PvP/Battle, /doiqua, /job, /nhiemvu, /dothach & Tay Hắc Ám chống spam /roll!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — Tính Năng Mới: /bet, /dungeon, /use & /autofarm',
      sections: [
        {
          heading: `${em('bet_chip', em('su_coin'))} 1. Đấu Trường Cá Cược Huyền Vũ (/bet)`,
          bullets: [
            '**Phiên Đấu Bot Tự Động Mỗi 3 Phút (+30s Công Bố Kết Quả):** Đổi **LT ↔ Chip** *(vào 1:1, rút thuế 5%)* rồi đặt cược `50–5.000 Chip` vào **Cửa A** hoặc **Cửa B** *(100% kèo cân sức • giới hạn nhận tối đa `5.000 Chip`/ngày)*. Thắng nhận **x2 Chip** kèm **Thưởng Chuỗi Thắng** *(tối đa +25%)*!',
            '**Quầy Đổi Chip (-10%) & Thẻ Thiện Cảm:** Dùng Chip đổi **Tinh Thạch Nâng Sao**, **Đá Khắc Ấn**, **Vé Gacha**, **Thức Ăn Khám Phá** & **Thẻ Reset Tháp** rẻ hơn **10%** so với Shop LT, cùng **`Thẻ Thiện Cảm Linh Thú`** (`+250đ` không trần ngày, tối đa `1 thẻ/ngày`)!',
          ],
        },
        {
          heading: `${em('dungeon_portal', em('su_portal'))} 2. Bí Cảnh Cổ Mộ 12 Tầng (/dungeon)`,
          bullets: [
            '**2 Lượt/Ngày • Scale 1.000–4.000 LT theo Lực Chiến:** Tầng `1–11` chọn **1 trong 3 cánh cửa** dựa trên **>2.800 câu manh mối thần thức** *(90% chuẩn • 5% nhiễu • 5% bẫy lừa)* dẫn tới Rương Buff, Tinh Anh, Lữ Khách hoặc Bẫy Độc; Tầng `12` đối đầu **Trùm Cuối**!',
            '**Luật Khắc Nghiệt & Chiến Thuật:** Vô hiệu hóa toàn bộ **Hax Hồi Máu / Hồi Sinh / Bất Tử**, **Khiên giảm 50%**, máu mang xuyên suốt các tầng *(chỉ Rương Buff mới hồi 15–25% HP)*. Muốn chạm trần `3.600–4.000 LT` phải hạ **3–4 Tinh Anh** *(né giao tranh tối đa `2.000 LT`)*. Rút lui giữ **100%**, bại trận giữ **50% LT & 100% Đá** *(tỉ lệ rơi Đá Sao/Khắc Ấn dễ hơn)*!',
          ],
        },
        {
          heading: `${em('unique_selector_card', em('su_chest'))} 3. Lệnh /use, Thẻ Triệu Hồi Độc Nhất & /autofarm`,
          bullets: [
            '**Lệnh `/use` & `Thẻ Triệu Hồi Độc Nhất`:** Kho tiêu hao chuyên dụng cho **Thẻ Triệu Hồi Độc Nhất** *(Admin phát — chọn 1/7 nhóm nhận ngẫu nhiên 1 Độc Nhất chưa có chủ)*, **Thẻ Thiện Cảm Linh Thú**, đan dược & thuốc tăng lực *(vẫn tương thích `/equip`)*.',
            '**/farm Gọn Đẹp & `/autofarm`:** Shop Giống/Trứng xếp 1 dòng gọn gàng, Dropdown **Trồng Nhanh Toàn Bộ Ô Trống** (`plantAll`), và lệnh **`/autofarm`** cài đặt tự mua & gieo lại đúng loại giống/trứng sau thu hoạch khi đang bật **Thẻ Tự Động 24h**!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — Cân Bằng Kinh Tế, Tay Hắc Ám & Sửa Lỗi Tốc Độ',
      sections: [
        {
          heading: `${em('su_linhthach')} 4. Cân Bằng Kinh Tế, PvP/Battle & Nhiệm Vụ`,
          bullets: [
            '**PvP / PvE Battle (`/battle`):** Thưởng thắng tăng từ `10` lên **`40–50 LT/trận`**; người **bị thách đấu (Defender)** thua **không bị trừ LT** *(chỉ người chủ động đánh thua mới trừ `-5 LT`)*.',
            '**/doiqua, /job & /nhiemvu:** Phế tu vi **`1.000 EXP → 100 LT`** *(gấp 10 lần)*; **`/job`** tăng **`+15%`** LT làm tròn bội số `10 LT`; **`/nhiemvu`** mở rộng lên **7 Nhiệm Vụ Ngày** & **4 Hợp Đồng Tuần** *(thêm Hợp Đồng Bí Cảnh/Thám Hiểm)*.',
            '**/dothach & /roll:** Đổ Thạch giảm **-10%** tỉ lệ Đá Rỗng và tăng **+30%** tỉ lệ nổ Đá Khắc Ấn! Giá **`/roll`** điều chỉnh thành **`80 LT`** *(Đồ/Pet)* & **`90 LT`** *(Linh Vực)*, kèm cơ chế **`Tay Hắc Ám`** chống spam roll dưới `3 giây` *(35% → 60%, bấm nút đỏ trong `7s` để giữ đồ)*.',
          ],
        },
        {
          heading: `${em('su_sparkle')} 5. Sửa Lỗi & Tối Ưu Tốc Độ (/inv, /explorer, /wiki)`,
          bullets: [
            '**`/inv` & `/explorer`:** Tối ưu **Bộ 1/2/3** nhanh gấp nhiều lần, giữ nguyên thanh nút bấm khi chuyển bộ liên tiếp, sửa lỗi mất biến `{ex_food_res}` khi mua thức ăn tại `/explorer`, cập nhật mốc lực **3.5k–112k** và sửa lỗi chuyển trang `/wiki` công khai.',
            '**Quà Mở Bản v1.9:** Bấm **[Nhận Quà Cập Nhật]** nhận ngay **`+1.500 LT • +200 Linh Quả • +5 Tinh Thạch Hồng Kim`**!',
          ],
        },
      ],
    },
  ],
};

/**
 * Đại Cập Nhật v1.8 — Thiện Cảm Linh Thú (/pet), AI Tâm Tình, 41 Viền Chân Thần, Thanh EXP & /upgrade:
 */
export const V18_CHANGELOG = {
  version: '1.8',
  title: 'ĐẠI CẬP NHẬT v1.8 — THIỆN CẢM /PET, AI TÂM TÌNH, 41 VIỀN CHÂN THẦN & /UPGRADE',
  released_at: '2026-11-28',
  color: '#ec4899',
  is_big_update: true,
  ack_reward_lt: 1500,
  ack_reward_bundle: {
    linh_thach: 1500,
    red_gold_crystals: 0,
    farm_essence: 200,
    items: [
      { item_id: 'pill_ess_1', item_category: 'consumable', quantity: 3, ignore_cap: true, label: 'Linh Quả Thanh Tâm Đan' },
      { item_id: 'pill_ess_2', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Hồng Mông Tạo Hóa Đan' },
    ],
  },
  ack_reward_summary: '+1.500 LT • +200 Linh Quả • +3 Thanh Tâm Đan • +1 Tạo Hóa Đan',
  summary: 'Ra mắt Thiện Cảm & Tâm Tình AI (/pet), Tự Thu Hoạch Farm, 41 Khung Avatar Chân Thần, Thanh EXP & /upgrade 4 phương án, Modal nhập số lượng Shop và đồng bộ 2 chiều Loadout ↔ /explorer!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/2 — Hệ Thống Thiện Cảm /pet, AI Tâm Tình, Tự Thu Hoạch Farm & 41 Viền Chân Thần',
      sections: [
        {
          heading: `${em('pet_act_hug', em('su_pet_paw'))} 1. Thiện Cảm & Tâm Tình AI (/pet) • Role Pet (/pet_role)`,
          bullets: [
            '**Hub `/pet` Mới (lệnh chọn role Pet đổi thành `/pet_role`):** Gồm **6 nút chăm sóc** *(Xoa Đầu, Ôm Ấp, Cho Ăn, Chải Lông, Chơi Đùa, Ngủ Cùng — `+15đ/lần`, tối đa `8 lần/ngày`, hồi `30s`)*, nút **Tặng Quà** *(Linh Quả, 2 Đan Tinh Hoa, TT, Mảnh Hỗn Độn, Hồng Mông)* & **Trò Chuyện** *(kho `>2.800` câu theo `10` loài + AI Chat cho Thần Thoại `5/ngày` & Độc Nhất/Chân Thần `10/ngày`)*!',
            '**5 Thang Bậc & 5 Buff Tuyến Tính:** `Phàm 3` • `Linh 5` • `Tiên 7` • `Thần Thoại 8` • `Độc Nhất/Chân Thần 10` *(Tiến Hóa `/tienhoa` cộng thẳng `+1.800đ`)*. Mỗi bậc cộng **`+4%` Lực Pet** *(max `+40%`)*, **`+3%` EXP `/upgrade`** *(max `+30%`)*, **`+1.5%` Sống `/explorer`** *(max `+15%`)*, **`+5%` EXP Tu Sĩ** *(max `+50%`)* & **`+1.5%` LT** *(max `+15%`)*!',
            '**Quà Đồng Hành, Tự Chăm & Thu Farm & 41 Viền Chân Thần:** Bậc `4+` lượt chăm sóc đầu ngày rơi **Quà Đồng Hành** *(LT, TT, Đá Khắc Ấn Tuyệt Đối 5%, Mảnh Hỗn Độn 4%, Hồng Mông 0.5%)*; Bậc `5–9` **`25%→75%`** & **Chân Thần `10/10` `100%`** tự chăm sóc, tưới nước `-30p` chống héo và tự thu hoạch `/farm`! Tiến Hóa Chân Thần & chạm **Bậc `10/10`** mở khóa vĩnh viễn **Khung Avatar Chân Thần riêng**!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/2 — Thanh EXP Linh Thú, /upgrade, Modal Shop & Đồng Bộ /explorer',
      sections: [
        {
          heading: `${em('upgrade_exp_orb', em('su_level_up'))} 2. Thanh EXP Linh Thú, Lệnh /upgrade & 2 Đan Tinh Hoa`,
          bullets: [
            '**Thanh EXP `Lv.1 → Lv.100` & `/upgrade`:** Tách nâng Cấp/Sao khỏi `/linhthu` sang **`/upgrade`** với **4 phương án**: `Linh Thạch` *(giảm giá theo `% EXP` sẵn có)*, `Linh Quả` (`8 EXP/quả`), **`Thanh Tâm Đan`** (`+1.200 EXP`) & **`Hồng Mông Tạo Hóa Đan`** (`+3.000 EXP`) — thu khi luyện đan `/luyendan`!',
          ],
        },
        {
          heading: `${em('su_sparkle')} 3. QoL Modal Số Lượng Shop, Đồng Bộ /explorer & Quà Mở Bản v1.8`,
          bullets: [
            '**Modal Nhập Số Lượng & An Toàn Kho:** `/shop`, `/shop_dacbiet`, `/exchange` hỗ trợ nhập số lượng trực tiếp *(tới `50×/lần`)*; `/dismantle all dup` khóa bảo vệ **Pet Thần Thoại trở lên**!',
            '**Đồng Bộ 2 Chiều `Bộ 1/2/3` ↔ `/explorer`:** Cho phép chuyển Bộ & đổi Pet `/linhthu` mượt mà khi đang thám hiểm, bảo toàn trọn vẹn snapshot Bộ đang `/explorer`.',
            '**Quà Xác Nhận v1.8:** Nhận ngay **`+1.500 LT` • `+200 Linh Quả` • `+3 Thanh Tâm Đan` • `+1 Tạo Hóa Đan`** để trải nghiệm `/upgrade` & `/pet`!',
          ],
        },
      ],
    },
  ],
};

/**
 * Bản cập nhật Mini v1.7.1 (+800 LT):
 * - Giữ nguyên tăng sức mạnh Tháp (+15% LT/tầng) + thưởng thêm +10% LT tại các tầng Boss chia hết cho 10
 * - Gacha Thần Thoại+ về 0.60% (0.03% Độc Nhất + 0.57% × Luck) & làm gọn kết quả AutoSell [+x LT]
 * - /explorer đại tu giao diện dọc, nút Bộ 1/2/3 (vá đồng bộ bộ trang bị), thanh tiến độ & vá kẹt Pet
 * - /linhmach tăng 4 mỏ/đợt, +5% sức mạnh F→S+, mở SS | SS+ | SSS | SSS+, vá cộng dồn Mệt Mỏi trần 90%
 * - /daily x2 LT gốc (110–160 LT) + chuỗi 10 ngày (+5% LT, max 200%) & 7 ngày (+2% Luck, max 40%)
 * - Mới: /thuongtra (3 ấm/ngày + Ké Chén nhận LT theo %Luck) & Giờ Hoàng Đạo (+10% Luck server) & /thaplinhhuong (600–800 LT → +5..15% Luck) + Sync Tổng Luck 5 nguồn
 */
export const V171_CHANGELOG = {
  version: '1.7.1',
  title: 'CẬP NHẬT MINI v1.7.1 — TRÀ ĐẠO QUÁN, GIỜ HOÀNG ĐẠO, LINH MẠCH SS–SSS+ & ĐẠI TU KHÁM PHÁ',
  released_at: '2026-11-28',
  color: '#f59e0b',
  is_big_update: false,
  ack_reward_lt: 800,
  ack_reward_summary: '+800 LT',
  summary: 'Cập nhật v1.7.1 (+800 LT): Tháp +15% LT & Boss tầng 10 (+10%), Gacha 0.60%, /explorer UI dọc + Bộ 1/2/3 + thanh tiến độ, /linhmach 4 mỏ + SS..SSS+ (Mệt Mỏi 90%), /daily x2, /thuongtra, Giờ Hoàng Đạo & /thaplinhhuong!',
  sections: [
    {
      heading: `${em('su_crossed_swords')} 1. Tháp Tu Luyện, Gacha 0.60% & /explorer Mới`,
      bullets: [
        '**Tháp Tu Luyện (`/nhiemvu`):** Tăng thêm **`+15% LT/tầng`** đồng bộ đợt cân bằng quái Tháp mới, đồng thời các **tầng Boss chia hết cho 10 (`T10, T20, ..., T500`)** nhận thêm **`+10% LT`**!',
        '**Gacha `/roll` & Hiển Thị Gọn:** Tỉ lệ **Thần Thoại+** điều chỉnh về **`0.60%`** *(`0.03%` Độc Nhất cố định + `0.57% × Luck` Thần Thoại thường)*; bỏ chữ `AutoSell` ở dòng kết quả thành **`[+x LT]`**.',
        '**`/explorer` Trực Quan Hơn:** Pháp Bảo & Lương Thảo hiển thị xuống dòng rõ ràng, bổ sung **thanh tiến độ tô đậm `▓▓▓░░░ %`**, nút đổi nhanh **Bộ 1 / Bộ 2 / Bộ 3** *(vá lỗi đồng bộ giữa 3 bộ)* & tự sửa kẹt trạng thái *Đang Khám Phá*.',
        '**Tiến Hóa Chân Thần (`/tienhoa`):** Giảm số lượng yêu cầu tiến hóa từ **`3`** xuống còn **`2 Hồng Mông Tiến Hóa Tinh`**!',
      ],
    },
    {
      heading: `${em('vein_mine_sssp', em('vein_mine_sp'))} 2. Linh Mạch 4 Mỏ/Giờ & Cấp SS | SS+ | SSS | SSS+`,
      bullets: [
        '**Nâng Sức Mạnh & 4 Mỏ/Đợt:** Tăng **`+5%`** sức mạnh toàn bộ Boss **`F → S+`**, mỗi Khung Giờ Vàng nay xuất hiện **4 Mỏ Linh Mạch**.',
        '**Mở Khóa 4 Cấp Mới:** **`SS`** *(`240k Lực` • `68 LT/p`)*, **`SS+`** *(`380k Lực` • `82 LT/p`)*, **`SSS`** *(`560k Lực` • `100 LT/p`)* và **`SSS+`** *(`850k Lực` • `125 LT/p`, tỉ lệ xuất hiện `1%`)* kèm Linh Vực / Thần Thức / Thần Cảnh hộ thể riêng!',
        '**Sửa Lỗi Độ Mệt Mỏi & Cướp Mỏ:** Chiếm mỗi mỏ cộng chuẩn **`+25%` Mệt Mỏi** *(trần **`90%`**)*; khi **bị cướp mất mỏ**, đội cũ được hồi **`-15%` Mệt Mỏi** *(còn `10%`)*; vào **`/explorer`** trong lúc giữ mỏ sẽ hủy giữ mỏ nhưng vẫn giữ nguyên Mệt Mỏi.',
      ],
    },
    {
      heading: `${em('tea_ceremony_pot', em('su_linhthach'))} 3. /daily x2, Trà Đạo Quán (/thuongtra), Giờ Hoàng Đạo & /thaplinhhuong`,
      bullets: [
        '**`/daily` Gấp Đôi & Thưởng Chuỗi:** LT gốc tăng lên **`110–160 LT/ngày`**; cứ **10 ngày chuỗi cộng `+5% LT`** *(tối đa `+200%`)*; cứ **7 ngày chuỗi cộng `+2% Luck`** *(tối đa `+40%`, đứt chuỗi về `0%`)*.',
        '**Trà Đạo Quán (`/thuongtra`):** Mỗi ngày có **3 Điểm Thưởng Trà** (*Pha ấm hoặc Ké Chén đều trừ `-1 điểm`*): pha nhận ngay **`200–300 LT`**; mời **1–2 khách bấm `[Ké Chén]`** trong **2 phút** để cả chủ ấm lẫn khách nhận thêm **`200–300 LT + (%Luck × 5 LT)`**.',
        '**Giờ Hoàng Đạo & `/thaplinhhuong`:** Vào **`11h • 17h • 21h`** *(UTC+7, 60p/khung)* toàn server nhận **`+10% Luck`**; dùng **`/thaplinhhuong`** *(`600–800 LT` theo Luck)* để thắp hương cộng **`+5% → +15% Luck`** trong ngày & đồng bộ **Tổng Luck 5 nguồn** trên toàn bộ lệnh!\n> *Xác nhận bản cập nhật `v1.7.1` để nhận ngay **`+800 LT`** vào ví!*',
      ],
    },
  ],
};

/**
 * Bản cập nhật LỚN v1.7 — Quà Mở Bản:
 * +3.000 LT + 5 Xích Kim Tinh Thạch (TT) + 5 Thẻ Reset Tháp (vượt trần vẫn nhận đủ) + 300 Linh Quả + 1 Thiên Đạo Tuyệt Ấn Thạch
 * Chia 3 trang gọn, dễ đọc (Trang Trước / Trang Sau). TUYỆT ĐỐI KHÔNG đưa dữ liệu Meta lên /updates!
 */
export const V17_CHANGELOG = {
  version: '1.7',
  title: 'ĐẠI CẬP NHẬT v1.7 — TIẾN HÓA CHÂN THẦN (/TIENHOA), +260 MÓN MỚI & SHOP ĐẶC BIỆT',
  released_at: '2026-11-27',
  color: '#f43f5e',
  is_big_update: true,
  ack_reward_lt: 3000,
  ack_reward_bundle: {
    linh_thach: 3000,
    red_gold_crystals: 5,
    farm_essence: 300,
    items: [
      { item_id: 'tower_reset_card', item_category: 'consumable', quantity: 5, ignore_cap: true, label: 'Thẻ Reset Tháp' },
      { item_id: 'enchant_stone_absolute', item_category: 'consumable', quantity: 1, ignore_cap: true, label: 'Ấn Khắc Tuyệt Đối' },
    ],
  },
  ack_reward_summary: '+3.000 LT • +5 TT • +5 Thẻ Reset Tháp • +300 Linh Quả • +1 Ấn Khắc Tuyệt Đối',
  summary: 'Mở Tiến Hóa Chân Thần (/tienhoa) & 40 Ultimate, thêm +260 món mới + 9 Khung Viền, Shop Đặc Biệt Chủ Nhật (/shop_dacbiet), Gacha 0.65% & gói quà lớn v1.7!',
  pages: [
    {
      page: 1,
      subtitle: 'Trang 1/3 — Tiến Hóa Chân Thần (/tienhoa), +260 Món Mới & Quà Mở Bản 1.7',
      sections: [
        {
          heading: `${em('su_tier_toithuong')} 1. Tiến Hóa Chân Thần (/tienhoa) & 40 Skill Ultimate`,
          bullets: [
            '**Tiến Hóa 40 Pet Độc Nhất:** Đạt **`Lv.40 & 8★`** + **`1 Hồng Mông Tiến Hóa Tinh`** + Linh Thạch để tiến hóa thành **Tối Thượng Chân Thần**, đổi ảnh mới, tăng mạnh chỉ số & mở khóa **Skill Ultimate tái kích hoạt** trong `/battle` & `/linhmach` *(thất bại không mất Hồng Mông)*.',
            '**Chế Tạo Hồng Mông (Tab 2 `/tienhoa`):** Ghép từ **`3 Mảnh Tinh Hoa Hỗn Độn + 1 Đồ Thần Thoại thường`** *(Pet / Pháp Bảo / Linh Vực / Thần Thức / Thần Cảnh)* **`+ 2.500 LT`** *(xác nhận 2 bước an toàn)*.',
          ],
        },
        {
          heading: `${em('su_sparkle')} 2. Mở Rộng +260 Món Mới, 9 Khung Viền & Gói Quà v1.7`,
          bullets: [
            '**Kho Mới Siêu Lớn:** **`+60 Linh Thú`** *(30 Tối Thượng Độc Nhất & 30 Thần Thoại)*, **`+99 Pháp Bảo`**, **`+101 Lãnh Địa`** *(Linh Vực • Thần Thức • Thần Cảnh)* và **9 Khung Avatar mới** *(đã phân trang trong `/shop` & `/wiki`)*.',
            '**Quà Mở Bản v1.7 Khi Xác Nhận:** Tặng ngay **`+3.000 LT`** • **`+5 Xích Kim Tinh Thạch (TT)`** • **`+5 Thẻ Reset Tháp`** *(nhận đủ kể cả khi túi đang đầy 15 thẻ)* • **`+300 Linh Quả`** • **`+1 Ấn Khắc Tuyệt Đối`**!',
          ],
        },
      ],
    },
    {
      page: 2,
      subtitle: 'Trang 2/3 — Shop Đặc Biệt Chủ Nhật (/shop_dacbiet), Gacha 0.65% & Kinh Tế',
      sections: [
        {
          heading: `${em('su_linhthach')} 3. Shop Đặc Biệt Chủ Nhật (/shop_dacbiet)`,
          bullets: [
            '**Mở Cửa Chủ Nhật (`08:00–24:00` UTC+7):** Đổi **`750 LT = 1 Xích Kim Tinh Thạch (TT)`** *(tối thiểu `5 TT`, tối đa `200 TT/tuần`)*.',
            '**Vật Phẩm Hiếm:** Bán **Hồng Mông Tiến Hóa Tinh**, **Thẻ Chọn Thần Thoại** *(chọn 7 nhóm, ưu tiên món chưa sở hữu)*, **Mảnh Tinh Hoa Hỗn Độn**, **Bùa Tuyệt Ấn**, **Thẻ Auto Farm 24h**, **Bùa Bảo Vệ Farm/Luyện Đan** & 5 Khung Đặc Biệt.',
          ],
        },
        {
          heading: `${em('su_gacha_dice')} 4. Tăng Gacha 0.65%, Đổ Thạch & Thưởng Hằng Ngày`,
          bullets: [
            '**Gacha `/roll` `0.65%`:** Nâng tỉ lệ Thần Thoại+ lên **`0.65%`** *(tách cố định `0.0325%` Độc Nhất, Pity 350 ra `5%` Độc Nhất)*.',
            '**`/dothach` Dễ Trúng Hơn:** Giảm **`-10%`** tỉ lệ xịt đá ở cả 4 sạp & đổi tên **Hộp Thần Thoại Cực Phẩm**.',
            '**Tăng Thu Nhập Toàn Server:** `/daily` tăng lên **`55–80 LT`**; `/job` & `/nhiemvu` tăng **`+30%`** *(5/5 ngày: `170 LT`, Tuần: `450–700 LT`)*; **Tháp mốc T100/200/300/400/500** thưởng thêm **`+1 Mảnh Hỗn Độn`**!',
          ],
        },
      ],
    },
    {
      page: 3,
      subtitle: 'Trang 3/3 — Nâng Cấp /farm, /luyendan, /explorer & Tối Ưu Chiến Báo /battle',
      sections: [
        {
          heading: `${em('su_sprout')} 5. Tiện Ích /farm, /luyendan & /explorer`,
          bullets: [
            '**`/farm` & `/luyendan`:** Tưới nước / cho ăn nay rút ngắn **`-30 phút`** chín; bổ sung **Thẻ Tự Động Chăm Farm 24h**, **Bùa Bảo Vệ +2h** *(tự cứu trước khi héo/cháy)*, **Thuốc Tốc Độ (-25% giờ)** & **Bột Sản Lượng (+30% Linh Quả)**.',
            '**`/explorer` Đồng Bộ Bộ 1/2/3:** Chuyển nhanh bộ trang bị ngay trong `/explorer`; cập nhật bảng rơi đồ mới *(Bùa Tuyệt Ấn nâng cơ hội Đá Tuyệt Ấn lên `25%`, thêm tỉ lệ rơi `0.5%` Mảnh Hỗn Độn & gói nông trại)*.',
          ],
        },
        {
          heading: `${em('su_crossed_swords')} 6. Chuẩn Hóa Chiến Đấu & Chiến Báo Rõ Ràng Hơn`,
          bullets: [
            '**Log `/battle` & Web Dễ Đọc Hơn:** Tách riêng pha **`[Đầu lượt]`** *(Độc / Thiêu Đốt / Hồi Máu)* khỏi dòng tấn công để tránh nhìn nhầm, bổ sung thẻ **Skill Ultimate** trên Web Battle Log.',
            '**Sửa Triệt Để Cơ Chế HAX:** Cho phép **cộng dồn Độc / Thiêu Đốt / Debuff** từ nhiều nguồn khác nhau, sửa **Bất Tử** bảo vệ trọn hiệp, đồng bộ kháng DoT lên Thần Cảnh & miễn nhiễm khống chế không chặn nhầm giảm hồi máu.',
          ],
        },
      ],
    },
  ],
  sections: [
    {
      heading: `${em('su_tier_toithuong')} Tiến Hóa Chân Thần (/tienhoa) & +260 Món Mới`,
      bullets: [
        '**Tiến Hóa 40 Pet Độc Nhất (`/tienhoa`):** Đạt **`Lv.40 & 8★`** + **`1 Hồng Mông Tiến Hóa Tinh`** để lên **Tối Thượng Chân Thần** & mở **40 Skill Ultimate tái kích hoạt**.',
        '**+260 Món Mới & 9 Khung Viền:** **`+60 Pet`** *(30 Tối Thượng Độc Nhất & 30 Thần Thoại)*, **`+99 Pháp Bảo`**, **`+101 Lãnh Địa`**, 9 Khung mới.',
      ],
    },
    {
      heading: `${em('su_sparkle')} Shop Đặc Biệt, Kinh Tế & Quà Mở Bản v1.7`,
      bullets: [
        '**`/shop_dacbiet` (Chủ Nhật `08:00–24:00`):** Đổi `750 LT = 1 TT` *(max `200 TT/tuần`)* mua Hồng Mông, Thẻ Chọn Thần Thoại & vật phẩm hiếm.',
        '**Gacha `0.65%` & Kinh Tế:** `/dothach` `-10%` xịt, `/daily` `55–80 LT`, `/job` & `/nhiemvu` `+30%`, Tháp T100..500 `+1 Mảnh Hỗn Độn`, `/farm` tưới `-30p`.',
        '**Quà Xác Nhận v1.7:** **`+3.000 LT + 5 TT + 5 Thẻ Reset Tháp + 300 Linh Quả + 1 Ấn Khắc Tuyệt Đối`**!',
      ],
    },
  ],
};

/**
 * Bản cập nhật v1.6.1 (+1.000 LT):
 * - Ra mắt Lò Luyện Đan (/luyendan): tối đa 5 mẻ/ngày trên 2 Lò song song (Lò #2 mở tại Lv.45 hoặc 2.500 LT)
 * - Nâng cấp Lò Lv.1 -> Lv.5 (+% LT, giảm thời gian, tăng ân hạn 20p->60p, tăng tỉ lệ Thượng Phẩm/Đan Vân)
 * - 6 công thức gồm 4 bậc thường + 2 công thức Tinh Hoa dùng 20–40 Linh Quả từ /farm
 * - Quá ân hạn cháy đan thu 30 LT + nổ khóa lò 4h (Sửa nhanh 300 LT), DM nhắc khi chín & trước nổ 10p
 * Tuyệt đối KHÔNG nhắc đến thay đổi quyền Role Level, KHÔNG thông báo buff Viền/Ảnh Nền, và KHÔNG dùng emoji Unicode Windows.
 */
export const V161_CHANGELOG = {
  version: '1.6.1',
  title: 'CẬP NHẬT v1.6.1 — LÒ LUYỆN ĐAN (/LUYENDAN), FARM 8 Ô & LOADOUT /INV',
  released_at: '2026-11-25',
  color: '#ec4899',
  is_big_update: false,
  ack_reward_lt: 1500,
  summary: 'Ra mắt Lò Luyện Đan (/luyendan) UI ngang 2 Lò song song (6 mẻ/ngày), mở rộng /farm lên 8 ô (+1 Linh Điền, +1 Linh Các), giao diện /inv ngang 2×3 + 3 Loadout tự động lưu (Bộ 1/2/3), phân trang bằng nút bấm & quà xác nhận +1.500 LT!',
  sections: [
    {
      heading: `${em('su_el_hoa')} Hệ Thống Lò Luyện Đan (/luyendan — Tối Đa 6 Mẻ/Ngày)`,
      bullets: [
        '**2 Lò Song Song Ngang & 5 Cấp Lò (`Lv.1 → Lv.5`):** **Lò #1** mở sẵn; **Lò #2** tự mở miễn phí tại **`Lv.45`** *(hoặc mở sớm `2.500 LT`)*. Mỗi Lò có Dropdown chọn đan riêng; nâng cấp Lò giúp **`+6%..+25% LT`**, **giảm `5%..20%` thời gian nấu**, mở rộng **ân hạn `20p → 60p`** và tăng tỉ lệ **Thượng Phẩm (`×1.25`) / Đan Vân (`×1.50`)**!',
        '**6 Công Thức (Bậc 1–4 + 2 Công Thức Tinh Hoa `/farm`):** Vốn `14–84 LT` *(+40%)* nấu trong `48–120 phút` thu về `160–625 LT/mẻ` *(hoặc tới `675–750+ LT/mẻ` khi kết hợp `28–56 Linh Quả` từ `/farm`)* kèm EXP tu luyện; quá ân hạn cháy còn `30 LT` + nổ khóa `4 giờ` *(Sửa nhanh `300 LT`, DM nhắc chín & trước nổ 10p)*!',
      ],
    },
    {
      heading: `${em('su_sparkle')} /farm 8 Ô, /inv Ngang 3 Loadout & Quà +1.500 LT`,
      bullets: [
        '**Mở Rộng `/farm` Lên 8 Ô (`4 Linh Điền + 4 Linh Các`):** Thêm 1 ô Linh Điền & 1 ô Linh Các mới mở khóa tại `/exchange` (`300 Linh Quả/ô`) để tăng nguồn Linh Quả; giá hạt giống & trứng tăng nhẹ `+10%` (`88–825 LT`).',
        '**`/inv` Ngang 2×3 + 3 Loadout Tự Lưu (`Bộ 1 / 2 / 3`) & Quà `+1.500 LT`:** Bấm nút **`Bộ 1 / Bộ 2 / Bộ 3`** để chuyển nhanh cả **Linh Thú + 3 Pháp Bảo + Linh Vực/Thần Thức/Thần Cảnh** *(mọi `/equip`, `/pet`, `/linhvuc` tự động lưu)*. Phân trang `/linhvuc`, `/phapbao`, `/roles` bằng nút **Trang Trước / Trang Sau** & tặng ngay **`+1.500 Linh Thạch`** khi xác nhận!',
      ],
    },
  ],
};

/**
 * Bản cập nhật v1.6 (+1.000 LT):
 * - Cải tiến /nhiemvu giao diện OwO (3 tab Ngày / Tuần / Tháp 500 tầng + Xuất Bản Ảnh WebP)
 * - 3 Lọ Luck Potion trong /shop (tính theo lượt cho /roll & /dothach)
 * - Sửa triệt để lỗi mua nhầm Viền & Ảnh Nền khi preview nhiều lần trong /shop
 * - Ra mắt Phường Đổ Thạch (/dothach) với 20 Nguyên Thạch & 105 manh mối mơ hồ
 * - Ra mắt Gieo Quẻ Đầu Ngày (/gieoque) 6 bậc Khí Vận + Cầu An Giải Hạn
 * Tuyệt đối KHÔNG nhắc đến thay đổi quyền Role Level, KHÔNG thông báo buff Viền/Ảnh Nền, và KHÔNG dùng emoji Unicode Windows.
 */
export const V16_CHANGELOG = {
  version: '1.6',
  title: 'CẬP NHẬT v1.6 — ĐỔ THẠCH, GIEO QUẺ, LUCK POTION & NHIỆM VỤ OWO',
  released_at: '2026-11-24',
  color: '#ec4899',
  is_big_update: false,
  ack_reward_lt: 1000,
  summary: 'Ra mắt Phường Đổ Thạch (/dothach, 20 Nguyên Thạch), Gieo Quẻ Đầu Ngày (/gieoque, 6 bậc Khí Vận), 3 Lọ Luck Potion trong /shop, giao diện /nhiemvu mới tinh gọn (gộp Ngày + Tuần + Tháp 500 tầng), sửa lỗi mua nhầm Viền/Nền khi preview nhiều lần & tặng +1.000 LT!',
  sections: [
    {
      heading: `${em('su_sparkle')} Phường Đổ Thạch (/dothach) & 3 Lọ Luck Potion (/shop)`,
      bullets: [
        '**Phường Đổ Thạch (`/dothach`):** Tách biệt hoàn toàn với `/roll` *(không Pity 350)*. Chọn sạp **4 phân khúc** *(Phàm / Linh / Tiên / Thần Thoại • 20 loài Nguyên Thạch)* kèm **manh mối mơ hồ** để giám định & cắt đá *(Thiết Thạch)*. Săn **Tối Thượng Cực Phẩm** để chọn **Thần Thoại không Độc Nhất** thuộc `7 nhóm` *(Linh Thú, 3 loại Pháp Bảo, Linh Vực, Thần Thức, Thần Cảnh)*!',
        '**3 Lọ Luck Potion (`/shop` • Quầy Tiêu Hao):** Mở bán **Tiểu Vận Linh Lộ** (`+20% Luck` • 40 lượt • `1.200 LT`), **Thiên Cơ Thụy Lộ** (`+40% Luck` • 60 lượt • `3.200 LT`) và **Hồng Mông Khí Vận Dịch** (`+60% Luck` • 80 lượt • `6.800 LT`). Dùng `/equip` để uống, áp dụng cho cả `/roll` & `/dothach` *(cộng dồn với `/gieoque`)*!',
        '**Sửa Triệt Để Lỗi Mua Nhầm Viền & Ảnh Nền `/shop`:** Mỗi tin nhắn xem trước trong `/shop` nay lưu mã riêng theo `message_id` — bấm **Mua Ngay** ở tin nào sẽ mua chính xác món của tin đó!',
      ],
    },
    {
      heading: `${em('su_quest_scroll')} Gieo Quẻ Đầu Ngày (/gieoque) & Cải Tiến /nhiemvu`,
      bullets: [
        '**Gieo Quẻ Ứng Nghiệm (`/gieoque`):** Mỗi ngày `1 lần` *(UTC+7)* lắc ống xăm nhận **6 bậc Khí Vận** *(Đại Hung → Đại Cát)* kèm thẻ thơ riêng, tăng/giảm nhẹ `% EXP`, `% LT` & `% Luck`. Gặp quẻ **Hung / Đại Hung** có thể bấm **Cầu An Giải Hạn (`250 LT`)** để gieo lại!',
        '**Bảng `/nhiemvu` Mới Tinh Gọn (Embed Discord):** Gộp gọn **Nhiệm Vụ Hàng Ngày & Hợp Đồng Tuần**, hiển thị rõ `▸ Thưởng` & `▸ Tiến độ` kèm bảng **Tháp 500 Tầng** & quà xác nhận **`+1.000 Linh Thạch`**!',
      ],
    },
  ],
};

/**
 * Bản cập nhật v1.5.2 (+500 LT):
 * - Nâng cấp /farm tách Linh Điền & Linh Các + DM nhắc tưới / sắp héo 1h, 30p, 15p
 * - Chuẩn hóa 100% thuật ngữ chiến đấu (1 thuật ngữ = 1 hiệu ứng duy nhất)
 * - Mở rộng /wiki lên 10 chuyên mục (thêm domains 60 món & glossary 4 trang)
 * - Cân bằng EXP lên cấp +30% (78 * Level^1.45, trần 500.000 EXP)
 * Tuyệt đối KHÔNG nhắc đến thay đổi quyền Role Level, KHÔNG thông báo buff Viền/Ảnh Nền, và KHÔNG dùng emoji Unicode Windows.
 */
export const V152_CHANGELOG = {
  version: '1.5.2',
  title: 'CẬP NHẬT v1.5.2 — CHUẨN HÓA THUẬT NGỮ, /WIKI LINH VỰC & TỪ ĐIỂN, /FARM DM & CÂN BẰNG EXP',
  released_at: '2026-11-24',
  color: '#ec4899',
  is_big_update: false,
  ack_reward_lt: 500,
  summary: 'Tách riêng Linh Điền & Linh Các kèm DM nhắc tưới/sắp héo; chuẩn hóa đồng bộ toàn bộ thuật ngữ chiến đấu; mở rộng /wiki lên 10 chuyên mục (Linh Vực • Thần Thức • Thần Cảnh & Từ Điển Thuật Ngữ 4 trang); cân bằng +30% EXP lên cấp & tặng +500 LT!',
  sections: [
    {
      heading: `${em('su_wiki_scroll')} Chuẩn Hóa Thuật Ngữ & Mở Rộng /wiki (10 Chuyên Mục)`,
      bullets: [
        '**Đồng Bộ 100% Thuật Ngữ (`1 thuật ngữ = 1 hiệu ứng duy nhất`):** Hợp nhất toàn bộ mô tả trong Linh Vực, Thần Thức, Thần Cảnh, Pháp Bảo, Linh Thú và chiến báo (`Cường Hóa Buff Vực`, `Cường Hóa Debuff Vực`, `Kháng Trừ Linh Mạch Khắc Vực`, `Xuyên DEF` vs `Giảm DEF`, `Xuyên Kháng Vực`, `Bào Mòn Khiên`, `Giảm Khiên Tạo Mới`, `Cắt Trần HP`...).',
        '**`/wiki` Thêm 2 Chuyên Mục Mới (`domains` & `glossary`):** Bổ sung kho tra cứu **Linh Vực • Thần Thức • Thần Cảnh** *(đủ 60 món công khai kèm ảnh & chủ Độc Nhất)* và **Từ Điển Thuật Ngữ Chiến Đấu** *(4 trang giải thích chi tiết từng cơ chế)*.',
      ],
    },
    {
      heading: `${em('su_farm_seed')} Nâng Cấp /farm (Tách Ô & DM Nhắc Tự Động) + Cân Bằng EXP`,
      bullets: [
        '**`/farm` Tách Rành Mạch Linh Điền & Linh Các:** Phân tách 2 khu vực riêng biệt trên giao diện để dễ theo dõi khi mua thêm ô, kèm bot **Nhiễm Nhiễm** tự động **DM nhắc đúng giờ tưới** *(1 lần)* và **cảnh báo sắp héo trước 1 giờ, 30 phút, 15 phút**.',
        '**Nút Xem Nhật Ký Web Cố Định (`/battle` & `/linhmach`):** Luôn giữ nguyên phần kết quả & gắn nút **Xem Chi Tiết Trên Web** cố định ngay dưới chiến báo để bấm chuyển thẳng lên web dù trận kéo dài.',
        '**Cân Bằng Tiến Độ Tu Luyện (`+30%` EXP Lên Cấp) & Quà `+500 LT`:** Điều chỉnh công thức EXP lên cấp từ `60 × Level^1.45` sang **`78 × Level^1.45`** *(giữ nguyên trần `500.000 EXP` tại Lv.100)*. Bấm nút xác nhận bên dưới để nhận ngay **`+500 Linh Thạch`**!',
      ],
    },
  ],
};

/**
 * Hotfix v1.5.1 (+1.000 LT đền bù sự cố Role Gacha & phân trang Kho Đồ).
 * Tuyệt đối KHÔNG nhắc đến thay đổi quyền Role Level & KHÔNG dùng emoji Unicode Windows.
 */
export const V151_HOTFIX_CHANGELOG = {
  version: '1.5.1',
  title: 'HOTFIX v1.5.1 — SỬA LỖI LƯU ROLE GACHA, PHÂN TRANG KHO ĐỒ & ĐỀN BÙ +1.000 LT',
  released_at: '2026-11-24',
  color: '#ec4899',
  is_big_update: false,
  ack_reward_lt: 1000,
  summary: 'Khắc phục triệt để lỗi lưu Role Quyền Năng Linh Phẩm / Tiên Phẩm khi /roll, mở rộng phân trang Trang 1/2/3 cho /roles, /phapbao, /linhvuc, /inv, cập nhật /wiki Roles & Đền bù +1.000 LT toàn server!',
  sections: [
    {
      heading: `${em('su_medal_role')} Sửa Nóng Lỗi Lưu Role Gacha & Bù Role Tiên Phẩm`,
      bullets: [
        '**Khắc Phục Lỗi Mất Role Khi `/roll loai:role`:** Sửa lỗi giới hạn độ dài khiến 13 Role **Linh Phẩm & Tiên Phẩm** *(như Bát Hoang Chiến Thần, Lôi Vũ Hộ Pháp, Huyễn Ảnh Linh Tôn...)* bị rớt khi lưu vào túi. Đã cấp bù đầy đủ Role & hoàn Linh Thạch cho các tu sĩ bị ảnh hưởng.',
        '**Đền Bù Toàn Server `+1.000 LT`:** Xác nhận bản cập nhật Hotfix v1.5.1 nhận ngay **`+1.000 Linh Thạch`**!',
      ],
    },
    {
      heading: `${em('su_wiki_scroll')} Phân Trang Kho Đồ Trang 1/2/3+ & Cập Nhật /wiki`,
      bullets: [
        '**Phân Trang Đầy Đủ (`/roles`, `/phapbao`, `/linhvuc`, `/inv`):** Bổ sung tham số `trang` và menu chuyển **Trang 1 / Trang 2 / Trang 3+** ngay trên bảng để xem trọn vẹn kho đồ dài mà không bị cắt dòng.',
        '**Minh Bạch `/wiki` & Cơ Chế Bỏ Qua Khiên:** Thêm mục `Roles Quyền Năng & Discord` trong `/wiki` và ghi chú rõ các hiệu ứng **Phản Đòn / Đốt HP / Nổ Khiên (thẳng máu, bỏ qua khiên)**.',
      ],
    },
  ],
};

/**
 * Bản nháp Chính Thức cho Ver 1.5 Big Update (+2.000 LT quà /updates).
 * Tuyệt đối KHÔNG nhắc đến thay đổi quyền Role Level & KHÔNG dùng emoji Unicode Windows.
 */
export const V15_DRAFT_CHANGELOG = {
  version: '1.5',
  title: 'BIG UPDATE v1.5 — CÂN BẰNG PVE, SET BUFF, PITY 350, 20 VIỀN AVATAR & TOP NGÀY',
  released_at: '2026-11-24',
  color: '#ec4899',
  is_big_update: true,
  ack_reward_lt: 2000,
  summary: 'Tăng +550% chỉ số Pet Lv.100 & Khắc Ấn D→S (+0/+8/+18/+32/+50%), cân bằng /explorer (3.5k→112k, +5% LT & Thuận Hệ Địa Hình), /linhmach (8k→135k & Dư Chấn AoE 35%), Tháp 500 tầng (+15% LT mỗi tầng & truy lĩnh), Buff SET, Pity 350, 20 Viền Avatar khít 100%, Top Chat/Voice ngày & +2.000 LT xác nhận!',
  sections: [
    {
      heading: `${em('su_sparkle')} Tính Năng Mới & Nâng Chỉ Số Toàn Diện`,
      bullets: [
        '**Tăng Trần Sức Mạnh & Khắc Ấn Mới:** Linh Thú `Lv.1 → Lv.100` tăng lên **`+550%`** *(kèm `10★` đạt **`7.85×`** chỉ số gốc)*; hệ số Khắc Ấn `/enchant` tăng thành **`D +0% • C +8% • B +18% • A +32% • S +50%`** *(đã tự động cập nhật lại chỉ số Pet toàn server)*.',
        '**Hệ Thống Buff SET (2 Tầng Không Cộng Dồn):** Full Hệ Thường `4/4` (**+8%**) • `5/5` (**+12%**); Set Thần Thoại cùng hệ `2/3/4/5` (**+6% / +12% / +18% / +25%** toàn chỉ số, mốc `5/5` thêm **+10% Xuyên Giáp** & **+1 Linh Mạch đầu trận**).',
        '**Pity Thần Thoại (`350` Lượt) & Top Chat/Voice Ngày (`00:00`):** Pity 350 tách riêng 3 bể `Linh Thú`, `Pháp Bảo`, `Linh Vực` *(98% Thường / 2% Độc Nhất)*. `/top loai:chat|voice` tự trao **500 / 400 / 300 LT** mỗi ngày tại `#bot-cmds`.',
      ],
    },
    {
      heading: `${em('explorer_world_map_v14')} Cân Bằng /explorer, /linhmach & Tháp 500 Tầng`,
      bullets: [
        '**`/explorer` Dễ Thở Hơn (+5% LT & Thuận Hệ Địa Hình):** Cân 12 Map về **`3.5k → 112k`**; tăng `+5%` LT cơ bản (**`210–315 LT/giờ × hệ số`**). Cơ chế **Thuận Hệ Địa Hình**: khi **Pet hoặc Linh Vực** mang đi khớp **Hệ của Map** *(xem trong bảng chọn Map hoặc `/wiki`)* sẽ được cộng ngay **`+6%` Tỉ Lệ Sống Sót** và **`+10%` Linh Thạch**!',
        '**`/linhmach` (`8k → 135k`) & Tháp (`1k → 125k`, +15% LT):** Boss S+ cân bằng về `135.000` *(một người `~80k` + 2 đồng đội gánh đủ thắng)*, riêng Boss `A / S / S+` tung **Dư Chấn AoE `35%`** quét cả hậu phương. Tháp 500 tầng tăng mượt & **tăng `+15%` LT mỗi tầng** *(đã cấp bù truy lĩnh cho người đã leo)*.',
      ],
    },
    {
      heading: `${em('frame_unlock_token', em('su_sparkle'))} 20 Viền Avatar, Shop/Inv Gọn Đẹp & Quà +2.000 LT`,
      bullets: [
        '**20 Viền Avatar Khít 100% & Đổi Ngay Trong `/shop`:** Mua Viền & Background trong `/shop`; ảnh nền/viền được ẩn khỏi `/inv` cho gọn, hiển thị `[Đã sở hữu]` / `[Đang trang bị]` trong `/shop` & bấm **Mua Ngay** trên đồ đã có sẽ **tự động Equip (`0 LT`)**.',
        '**Tiện Ích & Quà Đền Bù `+2.000 LT`:** `/linhthu` `muc_dich` nâng thẳng Lv/Sao, `/dismantle` & `/linhvuc` `all_dup/common/rare/epic`, HAX & Web Logs 48h `/linhmach` chuẩn hóa, đồng bộ **100% Emoji SuMi** & nâng quà `/updates` v1.5 lên **`+2.000 LT`** *(đã bù `+500 LT` cho ai đã nhận `1.500 LT`)*.',
      ],
    },
  ],
};

export const CHANGELOGS = [
  V31_CHANGELOG,
  V30_CHANGELOG,
  V28_CHANGELOG,
  V27_CHANGELOG,
  V26_CHANGELOG,
  V25_CHANGELOG,
  V24_CHANGELOG,
  V23_CHANGELOG,
  V22_CHANGELOG,
  V21_CHANGELOG,
  V20_CHANGELOG,
  V19_CHANGELOG,
  V18_CHANGELOG,
  V171_CHANGELOG,
  V17_CHANGELOG,
  V161_CHANGELOG,
  V16_CHANGELOG,
  V152_CHANGELOG,
  V151_HOTFIX_CHANGELOG,
  V15_DRAFT_CHANGELOG,
  {
    version: '1.4.7',
    title: 'CẬP NHẬT v1.4.7 — /AUTOSELL, THÁP 500 TẦNG, WEB LOGS & CÂN BẰNG',
    released_at: '2026-11-23',
    color: '#ec4899',
    is_big_update: false,
    ack_reward_lt: 800,
    summary: 'Ra mắt /autosell cho /roll; tăng tốc render /battle & xem lại từng hiệp trên Web Logs (48h); nâng Tháp Thí Luyện lên 500 tầng (+Linh Vực từ F70); xoay vòng Daily Quest (+10% LT), Chat EXP +15% & thưởng +800 LT khi xác nhận bản cập nhật mới.',
    sections: [
      {
        heading: `${em('su_gacha_dice')} Lệnh Mới /autosell & Tối Ưu /battle + Web Logs`,
        bullets: [
          '**`/autosell [pham_pham] [linh_pham] [tien_pham] [giu_mon_moi]`:** Tự động bán Pháp Bảo, Linh Thú, Linh Vực & Role trùng phẩm chất ngay khi `/roll` *(tự kế thừa Khắc Ấn cao hơn trước khi bán; không bao giờ bán Thần Thoại)*.',
          '**`/battle` Nhanh Hơn & Web Logs Theo Từng Hiệp (48h):** Giảm nhẹ `-10%` chất lượng để tăng tốc render; Discord hiển thị mốc **Hiệp `1 / 5 / 10 / 15 / 20` & Kết**; bấm **Xem Nhật Ký Trận Đấu** để render từng hiệp, theo dõi tụt HP & tua lại lượt trên web *(lưu 48 giờ)*.',
        ],
      },
      {
        heading: `${em('su_tower_boss')} Tháp 500 Tầng, Daily Quest Xoay Vòng & Chat EXP +15%`,
        bullets: [
          '**Tháp Thí Luyện 500 Tầng:** Buff nền **+10%**, random chiến lực **±12%/trận**, tăng giới hạn mua Thẻ Reset Tháp lên **5 lần/ngày** *(tối đa 15 thẻ)*; NPC bật **Linh Vực từ F70** *(+Thần Thức F150, +Thần Cảnh F250)*, tỉ lệ Thần Thoại tăng dần tới **100% từ F100+** & phân bậc Khắc Ấn `D → S`.',
          '**Nhiệm Vụ Ngày Mới (+10% LT) & Chat EXP +15%:** 2 nhiệm vụ cố định + 3 nhiệm vụ xoay vòng từ 10 hoạt động *(mốc 5/5: `+130 LT` + quà)*; Chat EXP gốc tăng lên **23–35 EXP/tin**. Xác nhận bản cập nhật mới nhận ngay **+800 LT**!',
        ],
      },
      {
        heading: `${em('su_wiki_scroll')} Gọn Hơn Cho /wiki, /updates & Gỡ Footer Thừa`,
        bullets: [
          'Rút gọn toàn bộ `/wiki` & `/updates` súc tích, đồng bộ **165 Pháp Bảo** *(3 dropdown mỗi loại)* và **90 Linh Thú** *(5 dropdown trực tiếp)*, bổ sung các lệnh còn thiếu & gỡ toàn bộ footer không cần thiết.',
        ],
      },
    ],
  },
  {
    version: '1.4.5',
    title: 'THỐNG KÊ /EXP, GRADIENT ROLE & HOÀN THIỆN HỆ THỐNG v1.4.5',
    released_at: '2026-11-22',
    color: '#ec4899',
    ack_reward_lt: 800,
    summary: 'Ra mắt /exp xem % Boost Chat/Voice, nâng cấp Gradient 2 màu cho Role cao cấp, tối giản /equip còn 1 tham số ma_id & tự phục hồi Level Role.',
    sections: [
      {
        heading: `${em('su_level_up')} Lệnh /exp, Gradient Role & /equip 1 Chạm`,
        bullets: [
          '**`/exp [user]` & Gradient Role:** Xem tổng % Boost Chat/Voice từ Level, Role, Tiên Lữ, Gia Tộc; cấp Gradient 2 màu cho Role Linh / Tiên / Thần Thoại.',
          '**`/equip <ma_id>` & Đồng Bộ Tài Sản:** Tự nhận diện Pháp Bảo, Linh Vực, Pet, Ảnh Nền, Khung, Role qua 1 mã UID/Emoji; tự cấp bù Level Roles & đồng bộ Nhật Ký Web `/linhmach`.',
        ],
      },
    ],
  },
  {
    version: '1.4',
    title: 'ĐẠO ÁP CỬU CHÂU, CHIẾM LINH MẠCH & KHÁM PHÁ v1.4',
    released_at: '2026-11-22',
    color: '#ec4899',
    ack_reward_lt: 800,
    summary: 'Mở Đạo Áp Cấp 2 cho Linh Vực Thần Thoại, Shop Ngày giảm giá 15–40%, Tổ Đội Chiếm Linh Mạch (/party, /linhmach) & Khám Phá 12 địa danh (/explorer).',
    sections: [
      {
        heading: `${em('dao_ap_crest')} Đạo Áp, Shop Ngày, Linh Mạch & Khám Phá`,
        bullets: [
          '**Đạo Áp & Shop Ngày:** Linh Vực Thần Thoại kích hoạt Đạo Áp khi phá Vực địch (`+20%–30%` hiệu lực); Shop Ngày reset `00:00` với 10 ô giảm `15%–40%`.',
          '**`/party`, `/linhmach` & `/explorer`:** Lập tổ đội 3 người tranh mỏ Linh Mạch theo 6 khung giờ vàng; khám phá 12 địa danh (`2/3/6/12h`) săn Đá Khắc Ấn Tuyệt Đối `0.5%` & nhặt đồ rơi `60%`.',
          '**Top Tuần & Minigame UI:** Tự tổng kết Top 10 Lực Chiến `19:00` Chủ Nhật; `/slots`, `/crash`, `/blackjack`, `/giatoc` cập nhật tại chỗ.',
        ],
      },
    ],
  },
  {
    version: '1.3.1',
    title: 'HIỂN THỊ LINH VỰC & SƠ ĐỒ NGŨ VỰC v1.3.1',
    released_at: '2026-11-22',
    color: '#ec4899',
    ack_reward_lt: 800,
    summary: 'Hiển thị biểu tượng Linh Vực • Thần Thức • Thần Cảnh trên /profile & /battle, nâng cấp sơ đồ Ngũ Vực trên /wiki.',
    sections: [
      {
        heading: `${em('su_realm_star')} Giao Diện Linh Vực & Bách Khoa`,
        bullets: [
          'Hiển thị huy hiệu Linh Vực • Thần Thức • Thần Cảnh trên thẻ `/profile`, `/battle`, `/inv`, `/linhthu` và sơ đồ 5 Hệ Vực trên `/wiki`.',
        ],
      },
    ],
  },
  {
    version: '1.3',
    title: 'LÃNH ĐỊA LINH VỰC, NÔNG TRẠI & BÁCH KHOA v1.3',
    released_at: '2026-11-22',
    color: '#ec4899',
    ack_reward_lt: 800,
    summary: 'Ra mắt Linh Vực (/linhvuc), 90 Linh Thú & 165 Pháp Bảo cân bằng <=15%, Nông Trại (/farm, /exchange) và 4 Minigame Linh Thạch.',
    sections: [
      {
        heading: `${em('su_realm_star')} Linh Vực, Nông Trại & 4 Minigame`,
        bullets: [
          '**`/linhvuc` & Mở Rộng Kho:** 30 Linh Vực, 15 Thần Thức, 15 Thần Cảnh vào trận từ Hiệp 2; mở rộng lên **90 Pet** & **165 Pháp Bảo** *(chuẩn hóa Emoji UID)*.',
          '**`/farm`, `/exchange` & Minigame:** Trồng trọt/ấp trứng (`6h/12h/24h`) lấy Linh Quả đổi quà; ra mắt `/coinflip`, `/blackjack`, `/slots`, `/crash`; tăng `/job` lên `8 ca/ngày`.',
        ],
      },
    ],
  },
  {
    version: '1.2',
    title: 'KHẮC ẤN D→S & KINH TẾ TU TIÊN v1.2',
    released_at: '2026-11-22',
    color: '#a855f7',
    ack_reward_lt: 800,
    summary: 'Mở Khắc Ấn D→S (/enchant), Tháp 200 tầng, 6 Nghề /job, Hợp Đồng Tuần & cộng dồn /inv.',
    sections: [
      {
        heading: `${gradeEmoji('S')} Khắc Ấn D→S, Nghề & Cộng Dồn /inv`,
        bullets: [
          '**`/enchant` & Hợp Đồng Tuần:** Cường hóa `D → S` (`+0%..+40%`, Pity `+5%`, dùng Đá Khắc Ấn); thêm 6 Nghề `/job` & 3 Hợp Đồng Tuần.',
          '**`/inv` & Gacha `0.5%`:** Tự cộng dồn & giữ tư chất cao nhất khi `/roll` trùng; chốt tỉ lệ Thần Thoại `0.5%` và chống farm `/dismantle`.',
        ],
      },
    ],
  },
  {
    version: '1.1',
    title: 'HỆ THỐNG HAX, ĐẤU TRƯỜNG PVE & LỆNH TRA CỨU v1.1',
    released_at: '2026-11-21',
    color: '#ec4899',
    ack_reward_lt: 800,
    summary: 'Kích hoạt HAX Engine, bổ sung PvE Tự Do, Thẻ Reset Tháp, Voice EXP +20% và bộ lệnh /info, /phapbao, /linhthu.',
    sections: [
      {
        heading: `${em('su_sparkle')} HAX Engine, PvE Tự Do & Tra Cứu`,
        bullets: [
          'Kích hoạt HAX cho toàn bộ Pháp Bảo & Linh Thú; thêm PvE Tự Do (`/battle` trống), thưởng lên cấp (`+50..+400 LT`) và tăng Voice EXP (`85–135 / 5p`).',
          'Ra mắt `/info`, `/phapbao`, `/linhthu`, `/dismantle` hàng loạt & `/updates`.',
        ],
      },
    ],
  },
];

export const CHANGELOG_LIST = CHANGELOGS;
export const CHANGELOG_BY_VERSION = Object.fromEntries(CHANGELOGS.map((c) => [c.version, c]));

export function getChangelogByVersion(rawVersion = LATEST_VERSION) {
  const cleaned = String(rawVersion || LATEST_VERSION).trim().toLowerCase().replace(/^v/, '');
  return CHANGELOG_BY_VERSION[cleaned] || null;
}

export function getUpdateAckReward(version = LATEST_VERSION) {
  const entry = CHANGELOG_BY_VERSION[String(version || LATEST_VERSION).trim().toLowerCase().replace(/^v/, '')];
  if (entry && Number.isFinite(Number(entry.ack_reward_lt))) {
    return Math.max(0, Math.round(Number(entry.ack_reward_lt)));
  }
  return entry?.is_big_update ? BIG_UPDATE_ACK_REWARD_LT : DEFAULT_UPDATE_ACK_REWARD_LT;
}

export function getUpdateAckBundle(version = LATEST_VERSION) {
  const entry = CHANGELOG_BY_VERSION[String(version || LATEST_VERSION).trim().toLowerCase().replace(/^v/, '')];
  const lt = getUpdateAckReward(version);
  if (entry?.ack_reward_bundle) {
    return {
      linh_thach: Number(entry.ack_reward_bundle.linh_thach ?? lt),
      locked_pet_wallet_lt: Number(entry.ack_reward_bundle.locked_pet_wallet_lt || 0),
      realm_starter_tl: Number(entry.ack_reward_bundle.realm_starter_tl || 0),
      signature_tickets: Number(entry.ack_reward_bundle.signature_tickets || 0),
      santhu_ma_hon_tinh: Number(entry.ack_reward_bundle.santhu_ma_hon_tinh || 0),
      santhu_lure_count: Number(entry.ack_reward_bundle.santhu_lure_count || 0),
      santhu_lure_charges: Number(entry.ack_reward_bundle.santhu_lure_charges || 0),
      red_gold_crystals: Number(entry.ack_reward_bundle.red_gold_crystals || 0),
      farm_essence: Number(entry.ack_reward_bundle.farm_essence || 0),
      items: Array.isArray(entry.ack_reward_bundle.items) ? entry.ack_reward_bundle.items : [],
      summary: entry.ack_reward_summary || `+${lt.toLocaleString('vi-VN')} LT`,
    };
  }
  return {
    linh_thach: lt,
    locked_pet_wallet_lt: 0,
    realm_starter_tl: 0,
    signature_tickets: 0,
    santhu_ma_hon_tinh: 0,
    santhu_lure_count: 0,
    santhu_lure_charges: 0,
    red_gold_crystals: 0,
    farm_essence: 0,
    items: [],
    summary: `+${lt.toLocaleString('vi-VN')} LT`,
  };
}

export function getChangelogPayload(rawVersion = '', rawPage = 1) {
  const cleaned = String(rawVersion || '').trim().toLowerCase().replace(/^v/, '');
  const version = cleaned || LATEST_VERSION;
  const entry = CHANGELOG_BY_VERSION[version];

  if (!entry) {
    const available = CHANGELOGS.map((c) => `\`v${c.version}\``).join(', ');
    return {
      success: false,
      status: 404,
      error: 'VERSION_NOT_FOUND',
      version,
      latest_version: LATEST_VERSION,
      available_versions: CHANGELOGS.map((c) => c.version),
      page: 1,
      total_pages: 1,
      prev_page: 1,
      next_page: 1,
      has_pagination: 'false',
      title: `${em('su_wiki_scroll')} Không tìm thấy phiên bản v${version}`,
      description: `Phiên bản \`${version}\` chưa tồn tại trong nhật ký.\n• Các phiên bản hiện có: ${available}\n• Dùng \`/updates\` để xem bản mới nhất **v${LATEST_VERSION}**.`,
      color: '#f43f5e',
      footer: '',
    };
  }

  const hasPages = Array.isArray(entry.pages) && entry.pages.length > 1;
  const totalPages = hasPages ? entry.pages.length : 1;
  const parsedPage = Number.parseInt(String(rawPage || 1), 10);
  const currentPage = hasPages
    ? Math.min(Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1), totalPages)
    : 1;
  const activePageObj = hasPages ? entry.pages[currentPage - 1] : null;
  const activeSections = activePageObj ? activePageObj.sections : entry.sections;

  const descriptionLines = [
    activePageObj
      ? `*Ngày phát hành: \`${entry.released_at}\` • ${activePageObj.subtitle}*`
      : `*Ngày phát hành: \`${entry.released_at}\` • ${entry.summary}*`,
    '',
    ...activeSections.flatMap((sec) => [
      `**${sec.heading}**`,
      ...sec.bullets.map((b) => `• ${b}`),
      '',
    ]),
  ];

  let description = descriptionLines.join('\n').trim();
  if (description.length > 3950) {
    description = description.slice(0, 3940) + '\n…';
  }

  const prevPage = currentPage > 1 ? currentPage - 1 : totalPages;
  const nextPage = currentPage < totalPages ? currentPage + 1 : 1;
  const bundle = getUpdateAckBundle(entry.version);

  return {
    success: true,
    version: entry.version,
    latest_version: LATEST_VERSION,
    available_versions: CHANGELOGS.map((c) => c.version),
    page: currentPage,
    total_pages: totalPages,
    prev_page: prevPage,
    next_page: nextPage,
    has_pagination: hasPages ? 'true' : 'false',
    ack_reward_lt: bundle.linh_thach,
    ack_reward_bundle: bundle,
    ack_reward_summary: bundle.summary,
    is_big_update: Boolean(entry.is_big_update),
    title: hasPages
      ? `${em('su_level_up')} ${entry.title} (Trang ${currentPage}/${totalPages})`
      : `${em('su_level_up')} ${entry.title}`,
    description,
    color: entry.color,
    footer: '',
  };
}
