/**
 * scripts/generate_v2_2_prompts_pdf.mjs
 * Phase 0 Deliverable — Xuất trọn bộ PDF Prompt & Asset Roster cho SuMi Ver 2.2 (79 Assets):
 *   - Nhóm A (Đợt 3): 5 Assets (Thẻ Tẩy Trần Dung Luyện 2:3, Lò Dung Luyện Độc Nhất, Huy Hiệu Tam Thú Thần Tháp, Khung Vạn Thú Chí Tôn, Banner Tam Thú Thần Tháp)
 *   - Nhóm B (Đợt 4): 15 Assets (3 Ca Trực /quanli + 6 Cần Câu + 4 Mồi + Ngư Lung + Ngư Phù)
 *   - Nhóm C (Đợt 4): 28 Loài Linh Ngư (7 Ngư Trường × 4 Loài)
 *   - Nhóm D (Đợt 4): 25 Assets (12 Đặc Sản 4 Mùa + 5 Món Tiên Trù + 6 Thủy Quái Hải Vương Boss + Khung Hải Vương + Banner Ngư Trường)
 *   - Nhóm E (Đợt 5): 6 Assets (Đấu Trường Roguelike /Tournament 30 Ải)
 *
 * Tuân thủ chuẩn Mỹ thuật Tu Tiên Hiện Đại AAA (Handoff Section 0G.1–0G.10) & Hand Harmony Rule.
 * Kiểm tra 0 trùng khóa với src/config/custom_emojis.json và src/data/catalog.js (PET_BY_TYPE, EQUIPMENT_CATALOG, DOMAIN_CATALOG, AVATAR_FRAMES).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  DOMAIN_CATALOG,
  AVATAR_FRAMES,
} from '../src/data/catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const TMP_DIR = path.join(BACKEND_ROOT, 'tmp');
const HANDOFF_DOCS_DIR = path.resolve(BACKEND_ROOT, '..', 'handoff_docs');
const ARTIFACT_DIR = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9';
const EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const CARD_NEG_LOCK = 'Negative / Forbidden (Card): Zero vintage scroll painting, zero dull antique gouache, zero plastic 3D bevel, zero muddy AI oil-paint smear, zero misspelled Latin letters or random extra text beyond the exact specified ribbon title, zero watermark, zero corner fill outside the rounded vertical 2:3 card silhouette.';

const ICON_NEG_LOCK = 'Negative / Forbidden (Icon/Creature): Zero vintage scroll ink, zero dull antique gouache, zero flat cartoon vector, zero muddy AI oil smudge, zero plastic 3D CGI stiffness, zero text, zero numbers, zero letters, zero watermark, zero square box corner fill, zero baked card border.';

const FRAME_NEG_LOCK = 'Negative / Forbidden (Avatar Frame): Zero center obstruction (inner 70% circle diameter MUST remain pure empty #000000 with zero mist, zero veil, zero petals or jewels crossing the middle), zero square outer fill, zero baked portrait inside the ring, zero text, zero watermark.';

const HUMANOID_NEG_LOCK = 'Negative / Forbidden (Humanoid Boss QA): Zero mangled or extra hands, zero stiff splayed-finger stock pose, zero upward skyward-gazing raised-palm pose, zero fox/cat ears on non-mammal dragon/siren/jellyfish bosses, zero vintage scroll painting, zero plastic 3D CGI stiffness, zero text, zero watermark, zero square corner fill, zero baked card border.';

const BANNER_NEG_LOCK = 'Negative / Forbidden (16:9 Banner): Zero people or human silhouettes in frame, zero distorted tiny sprites, zero text, zero letters, zero UI overlays, zero watermarks, zero vintage flat scroll ink, zero muddy AI oil smudge, zero plastic 3D CGI stiffness.';

const PROMPT_GROUPS = [
  {
    group: 'NHÓM A — ĐỢT 3: DUNG LUYỆN ĐỘC NHẤT & TAM THÚ THẦN THÁP (5 ASSETS)',
    items: [
      {
        uid: 'unique_forge_reset_card',
        title: '1. Thẻ Tẩy Trần Dung Luyện (30.000 LT • Reset Hồi Chiêu 7 Ngày)',
        file: 'assets/items/unique_forge_reset_card.webp (Luxury Collector Card 2:3 • 1024x1536 • #000000 + Emoji)',
        usage: 'Vật phẩm Shop 30.000 LT (2/tuần) & rớt hiếm Tháp F500+/Hải Vương/Tour — xóa ngay hồi chiêu 7 ngày Dung Luyện Độc Nhất',
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact sovereign artifact card style), fine colored lineart. Vertical 2:3 tarot collector card with matte pearl-ivory and celestial obsidian body, intricate raised imperial-gold baroque filigree border, gothic pointed arch window revealing a glowing crimson-violet phoenix-alembic purification seal inside a starry night sky with ONE sharp diagonal prismatic rainbow holofoil refraction slash across the glass, and a crisp obsidian-gold scroll ribbon near the bottom bearing the EXACT clean uppercase Latin typography "UNIQUE FORGE RESET" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
      {
        uid: 'v22_unique_forge_cauldron',
        title: '2. Lò Dung Luyện Độc Nhất — Thái Cổ Hồng Mông Đỉnh',
        file: 'assets/cdn_webp/v22_unique_forge_cauldron.webp (1024x1024 • #000000 + Emoji)',
        usage: 'Biểu tượng chính của Tab « Dung Luyện Độc Nhất » trong /tienhoa & Web Wiki',
        prompt: `AAA modern anime-xianxia sovereign artifact icon (Honkai: Star Rail / Genshin Impact item render style), fine colored lineart, an ornate three-legged imperial obsidian-jade alchemy cauldron embossed with glowing molten gold phoenix-dragon reliefs, housing a swirling miniature crimson-violet cosmos nebula orb levitating cleanly above its rim surrounded by tiny floating mythic crystal motes, crisp dual gold-amethyst rim lighting, bold silhouette readable at 64px, centered floating medallion with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'v22_tri_beast_tower_crest',
        title: '3. Huy Hiệu Tam Thú Thần Tháp (Tháp 3 Linh Thú)',
        file: 'assets/cdn_webp/v22_tri_beast_tower_crest.webp (1024x1024 • #000000 + Emoji)',
        usage: 'Biểu tượng & thumbnail chế độ « Tam Thú Thần Tháp » F1–F300',
        prompt: `AAA modern anime-xianxia game emblem icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a sharp floating sovereign battle crest uniting three interwoven jade-gold-crimson spirit beast sigils (dragon fang, fox flame, crane wing) encircling a radiant three-tier celestial pagoda spire, crisp prismatic gold-cyan rim lighting, bold silhouette readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'frame_van_thu_chi_ton',
        title: '4. Khung Avatar « Vạn Thú Chí Tôn » (+52% EXP & LT • Đỉnh F300 Tam Thú Thần Tháp)',
        file: 'assets/frames/frame_van_thu_chi_ton.png (512x512 RGBA • Rỗng Tâm 70% • #000000)',
        usage: 'Khung viền độc quyền thưởng khi chinh phục F300 Tam Thú Thần Tháp (+52% EXP Chat/Voice & +52% LT /daily + /job)',
        prompt: `AAA modern anime-xianxia sovereign circular avatar border ring (Honkai: Star Rail / Genshin Impact frame art), fine colored lineart, circular gilded platinum-and-imperial-gold celestial halo ring occupying strictly the outer 72% to 90% ring band, adorned with delicate twin sculpted dragon-fox celestial crests at the left/right edges and radiant amethyst-turquoise crystal plumes orbiting gracefully along the outside rim. CRITICAL: The inner 70% circular center MUST remain 100% pure flat solid empty #000000 pitch-black hole with zero fog, zero sparkles, and zero ornaments crossing inside, with 10% clean #000000 margin outside the ring on all 4 sides. ${FRAME_NEG_LOCK}`,
      },
      {
        uid: 'banner_tri_beast_tower',
        title: '5. Banner Tam Thú Thần Tháp (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_tri_beast_tower.webp (16:9 • 1344x768 • R2 CDN)',
        usage: 'Ảnh header embed cho sảnh « Tam Thú Thần Tháp » & trang hướng dẫn Wiki',
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Honkai: Star Rail / Genshin Impact grand arena style), fine colored lineart, majestic twilight gold-indigo sky. A towering ancient three-tiered celestial stone colosseum carved atop floating mountain peaks, featuring three glowing elemental resonance runic circles (azure, crimson, gold) aligned along a wide white-jade battle bridge leading toward an illuminated colossal spirit-beast pagoda gate, swirling ethereal clouds and golden lantern sparks. Pure architectural environment only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM B — ĐỢT 4: CA TRỰC CHỦ ĐỘNG /quanli & DỤNG CỤ CÂU CÁ /cauca (15 ASSETS)',
    items: [
      {
        uid: 'ql_shift_chef',
        title: '6. Biểu Tượng Ca Trực « Đứng Bếp / Pha Chế » (/quanli)',
        file: 'assets/cdn_webp/ql_shift_chef.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon nút & thẻ tương tác [Đứng Bếp / Pha Chế] trong /quanli Chủ Động',
        prompt: `AAA modern anime-xianxia culinary craft icon (Genshin Impact / Honkai: Star Rail item render style), fine colored lineart, a delicate celadon-jade soup wok & gilded bronze teapot brimming with luminous golden spirit-herb broth, rising warm peach-amber steam curls, and a neat wooden ladle resting beside a star-anise flower, crisp warm gold-emerald rim lighting, readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'ql_shift_vip_tea',
        title: '7. Biểu Tượng Ca Trực « Tiếp Đón Khách Quý » (/quanli)',
        file: 'assets/cdn_webp/ql_shift_vip_tea.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon nút & thẻ tương tác [Tiếp Đón Khách Quý] trong /quanli Chủ Động',
        prompt: `AAA modern anime-xianxia luxury hospitality icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a lacquered vermilion-gold wooden serving tray holding a translucent white-jade teacup glowing with fragrant rose-gold tea, a folded silk guest invitation fan, and a warm amber seal token, crisp pearl-gold rim lighting, readable at 64px, centered floating icon with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'ql_shift_festival_drum',
        title: '8. Biểu Tượng Ca Trực « Quảng Bá Lễ Hội Phố » (/quanli)',
        file: 'assets/cdn_webp/ql_shift_festival_drum.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon nút & thẻ tương tác [Quảng Bá Lễ Hội Phố] trong /quanli Chủ Động',
        prompt: `AAA modern anime-xianxia festival market icon (Genshin Impact Liyue Lantern Rite / Honkai: Star Rail style), fine colored lineart, a festive crimson-and-gold celestial street lantern paired with an ornate miniature ceremonial silk drum and drifting golden confetti blossom petals, crisp warm ruby-gold rim lighting, readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t1_thanh_truc',
        title: '9. Cần Câu Bậc 1: Thanh Trúc Linh Điếu',
        file: 'assets/fishing/rod_t1_thanh_truc.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu khởi đầu Lv.1 trong /cauca & /wiki/cauca/',
        prompt: `AAA modern anime-xianxia game weapon/tool icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a slender emerald spirit-bamboo fishing rod wrapped neatly with ivory silk cord, delicate silver reel ring, and a tiny luminous cyan dewdrop bobber dangling from a fine silver thread along a clean diagonal silhouette, crisp jade-white rim lighting, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t2_han_thiet',
        title: '10. Cần Câu Bậc 2: Hàn Thiết Quyền Điếu',
        file: 'assets/fishing/rod_t2_han_thiet.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu nâng cấp Bậc 2 trong /cauca',
        prompt: `AAA modern anime-xianxia game tool icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a sleek forged cold-iron and brushed sapphire-steel fishing rod with engraved frost-wave brass guides, mechanical cerulean reel, and a glowing ice-blue crystal sinker along a dynamic diagonal angle, crisp icy-cyan rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t3_bich_ngoc',
        title: '11. Cần Câu Bậc 3: Bích Ngọc Giao Điếu',
        file: 'assets/fishing/rod_t3_bich_ngoc.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu nâng cấp Bậc 3 (mở khóa Xích Diễm Dung Giang) trong /cauca',
        prompt: `AAA modern anime-xianxia game tool icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an exquisite carved turquoise-jade and rose-gold fishing rod featuring a swirling lotus-fin reel guard and radiant emerald water-ribbon line tipped with a faceted jade pearl lure, crisp dual turquoise-gold rim lighting, diagonal composition with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t4_tu_loi',
        title: '12. Cần Câu Bậc 4: Tử Lôi Phá Hải Điếu',
        file: 'assets/fishing/rod_t4_tu_loi.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu nâng cấp Bậc 4 trong /cauca',
        prompt: `AAA modern anime-xianxia game tool icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a fierce violet-amethyst and blackened-gold storm fishing rod crackling with slender purple-gold lightning filaments along its gilded dragon-spine shaft and magnetized thunder-core reel, sharp dual violet-gold rim lighting, diagonal angle with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t5_giao_long',
        title: '13. Cần Câu Bậc 5: Giao Long Ngự Uyên Điếu',
        file: 'assets/fishing/rod_t5_giao_long.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu nâng cấp Bậc 5 trong /cauca',
        prompt: `AAA modern anime-xianxia SSR relic tool icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a regal sapphire-crimson sea-dragon fishing rod sculpted with flowing dragon scales along its imperial gold shaft, horned dragon-head reel housing a glowing abyssal pearl, and swirling cerulean tide-mist ribbons, dramatic dual sapphire-gold rim lighting, centered diagonally with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'rod_t6_hon_don',
        title: '14. Cần Câu Bậc 6 (Tối Thượng): Hỗn Độn Thần Điếu',
        file: 'assets/fishing/rod_t6_hon_don.webp (512x512 • #000000 + Emoji)',
        usage: 'Cần câu tối thượng Bậc 6 (chế từ Vảy Hải Vương) trong /cauca',
        prompt: `AAA modern anime-xianxia UR supreme sovereign artifact icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a transcendent celestial chaos fishing rod forged from iridescent starlight obsidian and radiant imperial gold, orbiting miniature astral rings around a prism-jade singularity reel and luminous stardust-gold cosmic silk fishing line with a tiny glowing sun-moon hook, crisp prismatic gold-violet rim lighting, centered diagonally with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'bait_linh_thao',
        title: '15. Mồi Câu #1: Mồi Trùn Linh Thảo (Miễn Phí 15/ngày)',
        file: 'assets/fishing/bait_linh_thao.webp (512x512 • #000000 + Emoji)',
        usage: 'Mồi câu miễn phí hằng ngày cho mọi ngư thủ /cauca',
        prompt: `AAA modern anime-xianxia game consumable icon (Genshin Impact style), fine colored lineart, a small braided bamboo-and-jade bait pouch tied with emerald silk cord overflowing with glowing fresh green spirit-herb leaves and luminous pale-mint essence pellets, soft dewdrop sparkles, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'bait_ngu_sac',
        title: '16. Mồi Câu #2: Mồi Linh Quả Ngũ Sắc (Đổi từ Linh Quả /farm)',
        file: 'assets/fishing/bait_ngu_sac.webp (512x512 • #000000 + Emoji)',
        usage: 'Mồi đổi từ Linh Quả /farm — tăng mạnh tỉ lệ cá Tiên/Thần Thoại',
        prompt: `AAA modern anime-xianxia game item icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a cluster of radiant five-element crystallized spirit fruit bait spheres nestled in a carved golden lotus dish, shimmering gently in emerald, azure, amber, ruby, and amethyst hues with crisp luminous rim lighting, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'bait_dan_huong',
        title: '17. Mồi Câu #3: Mồi Đan Hương Tinh Hoa (Liên Thông /luyendan)',
        file: 'assets/fishing/bait_dan_huong.webp (512x512 • #000000 + Emoji)',
        usage: 'Mồi thu hút cá mang Nội Đan cho /luyendan',
        prompt: `AAA modern anime-xianxia game item icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, three glossy marbled crimson-and-gold elixir incense bait orbs wrapped inside a filigree brass censer charm emitting delicate fragrant golden spirit wisps, crisp amber-cyan rim lighting, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'bait_huyet_long',
        title: '18. Mồi Câu #4: Mồi Huyết Long Nhử Quái (Tăng 25–35% Gặp Hải Vương)',
        file: 'assets/fishing/bait_huyet_long.webp (512x512 • #000000 + Emoji)',
        usage: 'Mồi hiếm (tối đa 2 viên/ngày) gọi Thủy Quái Hải Vương Boss',
        prompt: `AAA modern anime-xianxia rare monster-lure icon (Honkai: Star Rail / Onmyoji 2025 style), fine colored lineart, a fierce glowing ruby dragon-blood crystal bait pearl bound in dark obsidian talons with swirling scarlet-gold dragon aura filaments, dramatic dual crimson-gold rim lighting, bold silhouette readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_trap_ngu_lung',
        title: '19. Ngư Lung Bát Quái (Đặt Lờ Treo 6 Tiếng /cauca)',
        file: 'assets/fishing/fish_trap_ngu_lung.webp (512x512 • #000000 + Emoji)',
        usage: 'Lồng bắt cá tự động 6h (2 lượt/ngày) cho người chơi bận rộn',
        prompt: `AAA modern anime-xianxia game craft icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an intricate octagonal gilded spirit-bamboo and jade-mesh underwater fish trap lantern glowing warmly with soft turquoise rune seals along its ribs and rising water bubbles, crisp cyan-gold rim lighting, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_token_ngu_phu',
        title: '20. Ngọc Bài Ngư Phù (Tiền Tệ Đổi Mồi & Cần Câu)',
        file: 'assets/fishing/fish_token_ngu_phu.webp (512x512 • #000000 + Emoji)',
        usage: 'Tiền tệ nhận khi bán cá vượt trần 1.200 LT/ngày — dùng nâng Cần Câu & đổi Mồi',
        prompt: `AAA modern anime-xianxia currency medallion icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an octagonal turquoise-jade and brushed imperial-gold angler guild token embossed with a graceful leaping koi wave relief and tiny sapphire droplet center gem, sharp dual aqua-gold rim lighting, crisp at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM C — ĐỢT 4: 28 LOÀI LINH NGƯ THEO 7 NGƯ TRƯỜNG (7 × 4 ASSETS)',
    items: [
      {
        uid: 'fish_p1_nguyet_ly',
        title: '21. [Hồ I • Phàm] Lý Ngư Ánh Trăng',
        file: 'assets/fishing/fish_p1_nguyet_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường I (Nguyệt Ảnh Linh Trì — Lv.1)',
        prompt: `AAA modern anime-xianxia spirit fish illustration (Genshin Impact / Honkai: Star Rail creature icon style), fine colored lineart, a graceful silver-white and pale-moonlight spirit carp with translucent gossamer tail fins shimmering softly like moonbeams, calm luminous pearl eyes, centered side-angle silhouette with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p1_bang_ha',
        title: '22. [Hồ I • Phàm] Tôm Băng Ngọc',
        file: 'assets/fishing/fish_p1_bang_ha.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường I (Nguyệt Ảnh Linh Trì — Lv.1)',
        prompt: `AAA modern anime-xianxia spirit crustacean illustration (Genshin Impact / Honkai: Star Rail creature icon style), fine colored lineart, an elegant crystalline ice-jade spirit prawn with translucent pale-aqua shell, delicate long glowing whisker antennae curving gracefully inside the silhouette, soft cyan rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p1_ngan_lien_ngu',
        title: '23. [Hồ I • Linh] Ngân Liên Linh Ngư',
        file: 'assets/fishing/fish_p1_ngan_lien_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường I (Nguyệt Ảnh Linh Trì — Lv.1)',
        prompt: `AAA modern anime-xianxia spirit fish illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a refined lotus-inspired silver-and-mint angel fish with petal-shaped dorsal and tail fins accented by subtle gold rim sparkles and tranquil sapphire eyes, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p1_nguyet_anh_cam_ly',
        title: '24. [Hồ I • Tiên] Nguyệt Ảnh Cẩm Lý',
        file: 'assets/fishing/fish_p1_nguyet_anh_cam_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường I — Hiếm (Nguyệt Ảnh Linh Trì — Lv.1)',
        prompt: `AAA modern anime-xianxia rare spirit koi illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an ornate moonlit sapphire-gold and ivory brocade koi fish with flowing starlight silk ribbon fins and a tiny crescent-moon pearl crest on its forehead, crisp silver-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p2_thanh_giac_ngu',
        title: '25. [Hồ II • Phàm] Thanh Giác Khê Ngư',
        file: 'assets/fishing/fish_p2_thanh_giac_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường II (Thanh Trúc Hàn Đàm — Lv.20)',
        prompt: `AAA modern anime-xianxia spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a sleek bamboo-green and silver mountain-stream trout with translucent leaf-vein fins and delicate pale-jade horn buds, fresh aqua rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p2_luc_bao_quy',
        title: '26. [Hồ II • Linh] Rùa Mai Lục Bảo',
        file: 'assets/fishing/fish_p2_luc_bao_quy.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường II (Thanh Trúc Hàn Đàm — Lv.20)',
        prompt: `AAA modern anime-xianxia spirit turtle illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an adorable yet mystical swimming emerald-jade spirit pond turtle featuring a faceted hexagonal crystal moss-jade shell with faint golden bamboo-leaf line engravings and clean aqua rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p2_bich_truc_luon',
        title: '27. [Hồ II • Tiên] Bích Trúc Thần Mạn',
        file: 'assets/fishing/fish_p2_bich_truc_luon.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường II (Thanh Trúc Hàn Đàm — Lv.20)',
        prompt: `AAA modern anime-xianxia spirit eel illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a sinuous emerald-and-pearl bamboo spirit loach eel coiled in a clean S-curve, trailing translucent jade-green water-silk ribbon fins and sparkling dew spheres, dual emerald-gold rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p2_ngoc_dam_thien_quy',
        title: '28. [Hồ II • Thần Thoại] Ngọc Đàm Huyền Quy Vương',
        file: 'assets/fishing/fish_p2_ngoc_dam_thien_quy.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường II — Vương Giả (Thanh Trúc Hàn Đàm — Lv.20)',
        prompt: `AAA modern anime-xianxia Mythic spirit creature splash icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a majestic ancient jade-and-gold armored spirit dragon-turtle gracefully swimming forward, bearing miniature crystalline bamboo sprouts atop its luminous emerald pagoda shell, swirling cyan aura wisps, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p3_hoa_lan_ngu',
        title: '29. [Hồ III • Linh] Hỏa Lân Ngư',
        file: 'assets/fishing/fish_p3_hoa_lan_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường III (Xích Diễm Dung Giang — Lv.40)',
        prompt: `AAA modern anime-xianxia spirit fish illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a vibrant vermilion-orange flame-scale river fish whose spiky ruby dorsal fins shimmer like living ember ribbons with bright amber eyes, crisp orange-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p3_dung_nham_cua',
        title: '30. [Hồ III • Linh] Cua Dung Nham Giáp',
        file: 'assets/fishing/fish_p3_dung_nham_cua.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường III (Xích Diễm Dung Giang — Lv.40)',
        prompt: `AAA modern anime-xianxia spirit crab illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a fierce volcanic basalt-and-molten-gold armored spirit crab with glowing amber magma seams across its carapace and twin ornate ruby pincers, clean fiery rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p3_xich_kiem_ngu',
        title: '31. [Hồ III • Tiên] Xích Kiếm Xuyên Giang Ngư',
        file: 'assets/fishing/fish_p3_xich_kiem_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường III (Xích Diễm Dung Giang — Lv.40)',
        prompt: `AAA modern anime-xianxia spirit swordfish illustration (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a sharp streamlined crimson-and-gilded-bronze flame marlin whose elongated spear snout glows like a tempered solar blade trailing clean scarlet-gold fire ribbons, centered diagonally with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p3_phuong_vi_hoa_ly',
        title: '32. [Hồ III • Thần Thoại] Phượng Vĩ Hỏa Lý',
        file: 'assets/fishing/fish_p3_phuong_vi_hoa_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường III — Vương Giả (Xích Diễm Dung Giang — Lv.40)',
        prompt: `AAA modern anime-xianxia Mythic spirit koi splash icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a dazzling imperial crimson-and-sun-gold phoenix-tailed koi adorned with radiant layered fire-feather fins, glowing golden crown crest, and crisp swirling ember sparks, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p4_tuyet_tinh_ngu',
        title: '33. [Hồ IV • Linh] Băng Tinh Tuyết Ngư',
        file: 'assets/fishing/fish_p4_tuyet_tinh_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường IV (Bắc Hải Huyền Băng Uyên — Lv.60)',
        prompt: `AAA modern anime-xianxia spirit fish illustration (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a crystalline frost-diamond glacier fish with translucent ice-prism body revealing a tiny glowing cyan core and snowflake-edged tail fins, crisp ice-blue rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p4_huyen_bang_muc',
        title: '34. [Hồ IV • Tiên] Bạch Tuộc Huyền Minh',
        file: 'assets/fishing/fish_p4_huyen_bang_muc.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường IV (Bắc Hải Huyền Băng Uyên — Lv.60)',
        prompt: `AAA modern anime-xianxia spirit cephalopod icon (Honkai: Star Rail / Onmyoji 2025 style), fine colored lineart, an enchanting midnight-indigo and glowing silver-violet abyssal spirit octopus with translucent aurora-lit mantle and gracefully curled bioluminescent tentacles kept compactly within a round floating silhouette, dual violet-cyan rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p4_uc_nien_hai_sam',
        title: '35. [Hồ IV • Tiên] Ức Niên Huyền Băng Hải Sâm',
        file: 'assets/fishing/fish_p4_uc_nien_hai_sam.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường IV (Bắc Hải Huyền Băng Uyên — Lv.60 • Nguyên liệu canh giải Mệt Mỏi /linhmach)',
        prompt: `AAA modern anime-xianxia rare spirit sea-cucumber treasure icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an ancient translucent glacier-blue and silver-rimmed sea spirit ginseng-cucumber adorned with delicate ice-lotus crystal spines and glowing cyan frost pearls inside its crystalline body, crisp icy-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p4_bac_cuc_bang_kinh',
        title: '36. [Hồ IV • Thần Thoại] Bắc Cực Huyền Băng Kình',
        file: 'assets/fishing/fish_p4_bac_cuc_bang_kinh.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường IV — Vương Giả (Bắc Hải Huyền Băng Uyên — Lv.60)',
        prompt: `AAA modern anime-xianxia Mythic spirit whale icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a noble miniature celestial arctic narwhal-whale with pearlescent ice-sapphire armored plates, glowing spiral frost horn, and flowing aurora-borealis translucent tail ribbons, dual ice-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p5_dien_quang_ngu',
        title: '37. [Hồ V • Tiên] Điện Quang Tử Ngư',
        file: 'assets/fishing/fish_p5_dien_quang_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường V (Tử Tiêu Lôi Trạch — Lv.80)',
        prompt: `AAA modern anime-xianxia spirit fish illustration (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a sleek dark-obsidian and electric-violet thunder fish veined with crisp glowing magenta-gold plasma lightning lines along its agile fins, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p5_tu_loi_ca_duoi',
        title: '38. [Hồ V • Tiên] Cá Đuối Tử Kim Lôi',
        file: 'assets/fishing/fish_p5_tu_loi_ca_duoi.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường V (Tử Tiêu Lôi Trạch — Lv.80)',
        prompt: `AAA modern anime-xianxia spirit manta ray illustration (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a graceful gliding purple-and-imperial-gold thunder manta ray featuring celestial lightning glyph markings on its wide wings and crackling golden arc tail, crisp violet-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p5_loi_nha_giao',
        title: '39. [Hồ V • Thần Thoại] Lôi Nha Giao Ngư',
        file: 'assets/fishing/fish_p5_loi_nha_giao.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường V (Tử Tiêu Lôi Trạch — Lv.80)',
        prompt: `AAA modern anime-xianxia Mythic spirit creature icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a fierce armored storm-dragon pike fish with gilded thunder-fang jaws, violet crystalline spine crests, and sleek golden lightning filaments wrapping around its coils, crisp dual violet-gold rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p5_cuu_thien_loi_long_ngu',
        title: '40. [Hồ V • Vương Giả] Cửu Thiên Lôi Long Ngư',
        file: 'assets/fishing/fish_p5_cuu_thien_loi_long_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường V — Vương Giả (Tử Tiêu Lôi Trạch — Lv.80)',
        prompt: `AAA modern anime-xianxia SSR sovereign sea-dragon carp icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an exalted imperial-gold and amethyst thunder-dragon koi bearing twin branched lightning antlers, flowing storm-silk whiskers, and an orbiting thunder-orb halo crest, crisp dual gold-violet rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p6_tinh_tran_sua',
        title: '41. [Hồ VI • Tiên] Sứa Tinh Trần Ngân Hà',
        file: 'assets/fishing/fish_p6_tinh_tran_sua.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VI (Ngân Hà Tinh Hải — Lv.90)',
        prompt: `AAA modern anime-xianxia cosmic spirit jellyfish illustration (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a luminous translucent sapphire-and-rose-violet starry jellyfish whose glass dome houses a swirling miniature nebula and delicate trailing stardust-ribbon tentacles kept cleanly inside an organic floating silhouette, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p6_ngan_ha_hai_ma',
        title: '42. [Hồ VI • Tiên] Hải Mã Tinh Tế',
        file: 'assets/fishing/fish_p6_ngan_ha_hai_ma.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VI (Ngân Hà Tinh Hải — Lv.90)',
        prompt: `AAA modern anime-xianxia astral spirit seahorse illustration (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a regal celestial silver-gold and deep-indigo dragon-seahorse with faceted constellation crystal armor plates and luminous translucent galaxy mane fins, crisp gold-cyan rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p6_hu_khong_diep_ngu',
        title: '43. [Hồ VI • Thần Thoại] Hư Không Điệp Ngư',
        file: 'assets/fishing/fish_p6_hu_khong_diep_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VI (Ngân Hà Tinh Hải — Lv.90)',
        prompt: `AAA modern anime-xianxia Mythic cosmic butterfly-fish icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an ethereal void-violet and iridescent pearl butterfly-koi with expansive translucent stained-glass galaxy wing-fins dotted with glowing gold stars, crisp dual magenta-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p6_tinh_hai_huyen_con',
        title: '44. [Hồ VI • Vương Giả] Tinh Hải Huyền Côn',
        file: 'assets/fishing/fish_p6_tinh_hai_huyen_con.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VI — Vương Giả (Ngân Hà Tinh Hải — Lv.90)',
        prompt: `AAA modern anime-xianxia SSR mythic cosmic Kun-leviathan splash icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a majestic starry-ocean celestial whale-bird spirit leviathan with constellation gold filigree along its sapphire armor, cosmic nebula wing-fins, and trailing starry aurora streams, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p7_thai_so_anh_ngu',
        title: '45. [Hồ VII • Thần Thoại] Thái Sơ Ánh Ngư',
        file: 'assets/fishing/fish_p7_thai_so_anh_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VII (Hồng Mông Quy Khư — Lv.100)',
        prompt: `AAA modern anime-xianxia Mythic primordial light-fish icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a radiant iridescent white-gold and prismatic crystal dawn-spirit fish floating within subtle golden genesis light threads, luminous amethyst-gold eyes, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p7_hon_don_huyet_man',
        title: '46. [Hồ VII • Thần Thoại] Hỗn Độn Huyết Mạn',
        file: 'assets/fishing/fish_p7_hon_don_huyet_man.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VII (Hồng Mông Quy Khư — Lv.100)',
        prompt: `AAA modern anime-xianxia Mythic abyssal chaos-serpent eel icon (Honkai: Star Rail / Onmyoji 2025 style), fine colored lineart, a striking obsidian-crimson and molten-gold primordial abyssal dragon-eel coiled cleanly into a balanced crest shape, glowing void-scarlet rune fins, crisp dual crimson-gold rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p7_am_duong_song_ly',
        title: '47. [Hồ VII • Vương Giả] Âm Dương Song Lý Quy Khư',
        file: 'assets/fishing/fish_p7_am_duong_song_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VII (Hồng Mông Quy Khư — Lv.100)',
        prompt: `AAA modern anime-xianxia SSR twin Yin-Yang celestial koi crest (Honkai: Star Rail / Genshin Impact style), fine colored lineart, two harmonious ethereal koi circling cleanly in a refined taiji spiral — one luminous pearl-ivory & gold, the other starry obsidian-violet & cyan — weaving delicate stardust water ribbons together, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_p7_thai_co_con_bang_au',
        title: '48. [Hồ VII • Vương Giả Tối Thượng] Thái Cổ Côn Bằng Ấu Thể',
        file: 'assets/fishing/fish_p7_thai_co_con_bang_au.webp (512x512 • #000000 + Emoji)',
        usage: 'Ngư Trường VII — Cực Hiếm (Hồng Mông Quy Khư — Lv.100)',
        prompt: `AAA modern anime-xianxia UR supreme primordial Kun-Peng hatchling icon (Honkai: Star Rail / Genshin Impact sovereign spirit style), fine colored lineart, a breathtaking young celestial Kun-Peng leviathan transforming mid-swim between gilded starlight-gold roc wings and translucent rainbow-nebula abyssal whale fins, floating sacred chaos pearl beside its brow, crisp prismatic gold-violet rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM D — ĐỢT 4: 12 ĐẶC SẢN 4 MÙA + 5 MÓN TIÊN TRÙ + 6 THỦY QUÁI BOSS + KHUNG & BANNER (25 ASSETS)',
    items: [
      {
        uid: 'fish_s_xuan_dao_hoa',
        title: '49. [Mùa Xuân] Đào Hoa Xuân Ngư',
        file: 'assets/fishing/fish_s_xuan_dao_hoa.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Xuân (/cauca sync Mùa /quanli)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a charming sakura-pink and cream-ivory spring spirit carp with delicate cherry-blossom petal veil fins and faint golden pollen sparkles, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_xuan_bich_ngoc',
        title: '50. [Mùa Xuân] Thanh Diệp Điệp Ngư',
        file: 'assets/fishing/fish_s_xuan_bich_ngoc.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Xuân (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a graceful spring-jade and mint-turquoise mandarin angel fish shaped like budding emerald lotus leaves with soft warm morning-gold rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_xuan_bach_hoa_tien_ly',
        title: '51. [Mùa Xuân • Thần Thoại] Bách Hoa Tiên Lý',
        file: 'assets/fishing/fish_s_xuan_bach_hoa_tien_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá Vương Giả đặc sản Mùa Xuân (/cauca)',
        prompt: `AAA modern anime-xianxia SSR spring floral spirit koi icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a radiant rose-gold, jade, and pearl-white celestial flower koi with swirling translucent sakura-and-lotus silk fins crowned by a tiny glowing emerald blossom crest, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_ha_viem_duong',
        title: '52. [Mùa Hạ] Viêm Dương Xích Ngư',
        file: 'assets/fishing/fish_s_ha_viem_duong.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Hạ (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a vivid sun-amber and coral-crimson summer reef betta fish with flaring sunlit flame-silk fins and bright azure reef eyes, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_ha_san_ho_kim',
        title: '53. [Mùa Hạ] San Hô Kim Giáp Ngư',
        file: 'assets/fishing/fish_s_ha_san_ho_kim.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Hạ (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an ornate branched red-coral and imperial-gold summer lionfish with sculpted crystal reef spines and luminous seafoam highlights, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_ha_xich_nhat_hoang_ngu',
        title: '54. [Mùa Hạ • Thần Thoại] Xích Nhật Hoàng Ngư',
        file: 'assets/fishing/fish_s_ha_xich_nhat_hoang_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá Vương Giả đặc sản Mùa Hạ (/cauca)',
        prompt: `AAA modern anime-xianxia SSR summer solar sovereign koi icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a blazing golden-amber and pearl-crimson sun-god arowana-koi framed by a delicate radiant solar halo behind its dorsal fin, bright sunbeam rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_thu_nguyet_que',
        title: '55. [Mùa Thu] Nguyệt Quế Kim Ngư',
        file: 'assets/fishing/fish_s_thu_nguyet_que.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Thu (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a serene harvest-gold and ivory osmanthus fantail spirit goldfish trailing delicate golden-petal ribbon tails under crisp autumn moonlight highlights, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_thu_phong_diep',
        title: '56. [Mùa Thu] Hồng Phong Điệp Ngư',
        file: 'assets/fishing/fish_s_thu_phong_diep.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Thu (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an elegant crimson-amber autumn maple-leaf discus fish with sculpted maple-shaped tail plumes and warm twilight copper rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_thu_kim_nguyet_long_ly',
        title: '57. [Mùa Thu • Thần Thoại] Kim Nguyệt Long Lý',
        file: 'assets/fishing/fish_s_thu_kim_nguyet_long_ly.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá Vương Giả đặc sản Mùa Thu (/cauca)',
        prompt: `AAA modern anime-xianxia SSR autumn harvest-moon dragon koi icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a noble burnished-gold and maple-crimson dragon-whiskered koi carrying a luminous jade full-moon pearl above its crest surrounded by drifting gilded osmanthus sparks, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_dong_han_tuyet',
        title: '58. [Mùa Đông] Hàn Tuyết Ngân Ngư',
        file: 'assets/fishing/fish_s_dong_han_tuyet.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Đông (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a delicate snow-white and pale-glacial-silver frost ribbonfish with shimmering crystal-icicle fin spines and cool sapphire rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_dong_bang_lien',
        title: '59. [Mùa Đông] Tuyết Liên Băng Ngư',
        file: 'assets/fishing/fish_s_dong_bang_lien.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá đặc sản Mùa Đông (/cauca)',
        prompt: `AAA modern anime-xianxia seasonal spirit fish icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, a refined translucent ice-blue and lavender snow-lotus angel fish with crystalline lotus-petal fins softly glowing from within, crisp dual silver-violet rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_s_dong_huyen_bang_long_ngu',
        title: '60. [Mùa Đông • Thần Thoại] Huyền Băng Long Ngư',
        file: 'assets/fishing/fish_s_dong_huyen_bang_long_ngu.webp (512x512 • #000000 + Emoji)',
        usage: 'Cá Vương Giả đặc sản Mùa Đông (/cauca)',
        prompt: `AAA modern anime-xianxia SSR winter frost-dragon koi icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a regal crystalline frost-sapphire and silver dragon-horned koi adorned with faceted snow-lotus ice wings and floating diamond frost crystals, crisp icy-cyan rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dish_tien_ngu_supply_box',
        title: '61. [Tiên Trù #1] Hộp Tiếp Tế Tiên Ngư 24h (Nộp /quanli)',
        file: 'assets/items/dish_tien_ngu_supply_box.webp (512x512 • #000000 + Emoji)',
        usage: 'Mở Gói Tiếp Tế Hải Sản Tươi 24h (+25% LT & +25% VIP; +8% thêm cho quán ẩm thực)',
        prompt: `AAA modern anime-xianxia luxury culinary crate icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an ornate lacquered rosewood-and-jade bento supply chest packed with chilled crystal ice-pearls, fresh iridescent spirit-fish fillets, and a golden merchant seal ribbon, crisp aqua-gold rim light, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dish_linh_ngu_sashimi',
        title: '62. [Tiên Trù #2] Đĩa Sashimi Linh Ngư (-20% Độ Khó Chịu Pet)',
        file: 'assets/items/dish_linh_ngu_sashimi.webp (512x512 • #000000 + Emoji)',
        usage: 'Cho Pet Chính ăn 1 lần/ngày giảm ngay -20% Độ Khó Chịu & đỡ gánh Ví Bé',
        prompt: `AAA modern anime-xianxia gourmet dish icon (Genshin Impact signature dish style), fine colored lineart, a sculpted white-jade lotus platter showcasing translucent shimmering sapphire-and-salmon spirit-fish sashimi slices arranged like blooming rose petals atop crushed glowing ice crystals with delicate herb sprigs, crisp warm pearl rim lighting, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dish_hoang_kim_ca_nuong',
        title: '63. [Tiên Trù #3] Cá Nướng Hoàng Kim (Lương Thảo /explorer)',
        file: 'assets/items/dish_hoang_kim_ca_nuong.webp (512x512 • #000000 + Emoji)',
        usage: 'Mang đi /explorer tăng +6% Sống Sót & +12% LT chuyến thám hiểm',
        prompt: `AAA modern anime-xianxia gourmet food icon (Genshin Impact signature dish style), fine colored lineart, a mouth-watering glazed golden-crispy spirit fish roasted with luminous honeyed star-herbs on a carved obsidian platter garnished with glowing lemon-jade slices and warm golden steam wisps, crisp amber rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dish_tuyet_lien_hai_sam',
        title: '64. [Tiên Trù #4] Canh Hải Sâm Tuyết Liên (-20% Mệt Mỏi /linhmach)',
        file: 'assets/items/dish_tuyet_lien_hai_sam.webp (512x512 • #000000 + Emoji)',
        usage: 'Tiêu thụ qua /use giảm ngay -20% Mệt Mỏi để tranh đoạt Linh Mạch',
        prompt: `AAA modern anime-xianxia tonic soup icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an imperial-gold and white porcelain spirit bowl brimming with clear sapphire ginseng-sea-cucumber broth, whole translucent snow-lotus petals, and sparkling restorative mist droplets, crisp cyan-gold rim light, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'item_ngu_linh_chau',
        title: '65. [Tiên Trù #5] Ngư Linh Châu (+15% Đan Vân /luyendan)',
        file: 'assets/items/item_ngu_linh_chau.webp (512x512 • #000000 + Emoji)',
        usage: 'Mổ cá Hiếm lấy Nội Đan xúc tác cho /luyendan (+15% Thượng Phẩm / Đan Vân)',
        prompt: `AAA modern anime-xianxia alchemy catalyst icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a luminous flawless ocean-pearl core orbited by two slender spiraling water-and-gold spirit rings refracting prismatic cyan-violet light inside, crisp dual aqua-gold rim lighting, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_1_bich_thuy_giao_co',
        title: '66. [Thủy Quái Boss #1 • Nữ #1] Bích Thủy Giao Cơ (Hồ II–III)',
        file: 'assets/fishing/sea_boss_1_bich_thuy_giao_co.webp (1254x1254 RGBA • #000000)',
        usage: 'Boss Thủy Quái câu dính ở Hồ II–III (Đánh thắng có 0.6% rớt Thẻ Tẩy Trần)',
        prompt: `AAA modern anime-xianxia SSR female water-dragon demi-human boss splash art (Honkai: Star Rail / Genshin Impact / Pixiv top artist style), fine colored lineart, expressive sapphire eyes. Regal teal-haired azure sea-dragon princess with sleek crystalline coral dragon horns ONLY (zero furry fox/cat ears), attired in flowing aquamarine silk and gilded scale armor, poised dynamically in a sideways wave-glide wielding a gleaming jade sea-trident diagonally across her torso with balanced harmonious hands (one hand gripping the trident shaft, the other forming a delicate water-orb seal beside her hip; fingers naturally aligned and harmonious), translucent swirling sea-dragon water spirit arcing behind her. Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_2_xich_viem_hai_vuong',
        title: '67. [Thủy Quái Boss #2 • Nam #1] Xích Viêm Hải Vương — Viêm Giao (Hồ III–IV)',
        file: 'assets/fishing/sea_boss_2_xich_viem_hai_vuong.webp (1254x1254 RGBA • #000000)',
        usage: 'Boss Thủy Quái hệ Hỏa/Dung Nham ở Hồ III–IV',
        prompt: `AAA modern anime-xianxia SSR male volcanic sea-lord boss splash art (Honkai: Star Rail / Genshin Impact style), fine colored lineart, fierce blazing amber eyes. Commanding dark-crimson haired magma-trench sea-dragon sovereign wearing obsidian-and-brushed-gold sea armor, standing in a powerful low forward battle lunge staring directly forward while BOTH hands grip the heavy shaft of a glowing molten-coral war-glaive planted into a surge of crimson steam-waves (NO skyward gaze, NO raised open palm, naturally proportioned hands), crackling volcanic ember aura behind his cloak. Self-contained floating organic crest with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_3_huyen_bang_tuyet_nu',
        title: '68. [Thủy Quái Boss #3 • Nữ #2] Huyền Băng Tuyết Cơ — Tố Tâm (Hồ IV)',
        file: 'assets/fishing/sea_boss_3_huyen_bang_tuyet_nu.webp (1254x1254 RGBA • #000000)',
        usage: 'Boss Thủy Quái Bắc Hải Huyền Băng Uyên (Hồ IV)',
        prompt: `AAA modern anime-xianxia SSR glacial siren boss splash art (Honkai: Star Rail / Genshin Impact / Onmyoji 2025 style), fine colored lineart, cool pale-diamond eyes. Ethereal silver-blue haired frost siren queen with delicate translucent ice-fin ear ornaments (human face, zero animal ears) in layered frost-sapphire and pearl-white celestial robes, seated gracefully mid-air atop a crescent glacier crystal gently cradling and plucking an ornate crystalline jade sea-pipa lute cleanly with both natural hands while glowing ice ripples cascade around her hems. Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_4_tu_loi_cu_con',
        title: '69. [Thủy Quái Boss #4 • Quái Thú] Tử Lôi Hải Ngục Cự Côn (Hồ V)',
        file: 'assets/fishing/sea_boss_4_tu_loi_cu_con.webp (1254x1254 RGBA • #000000)',
        usage: 'Boss Đại Thủy Quái Tử Tiêu Lôi Trạch (Hồ V)',
        prompt: `AAA modern anime-xianxia UR colossal storm-leviathan beast splash art (Honkai: Star Rail / Genshin Impact sovereign beast style), fine colored lineart, blazing golden beast eyes. Monstrous yet sleek amethyst-and-obsidian armored abyssal thunder-whale leviathan surging through a spiraling ring of violet plasma storm waves, plated with engraved imperial-gold lightning runes and trailing crackling electric whisker tendrils cleanly tapered inside an organic circular crest silhouette, zero human limbs. 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_5_tinh_ha_nguyet_yeu',
        title: '70. [Thủy Quái Boss #5 • Nữ #3] Tinh Hà Hải Nguyệt Đế Cơ (Hồ VI)',
        file: 'assets/fishing/sea_boss_5_tinh_ha_nguyet_yeu.webp (1254x1254 RGBA • #000000)',
        usage: 'Boss Thủy Quái Ngân Hà Tinh Hải (Hồ VI)',
        prompt: `AAA modern anime-xianxia UR cosmic sea-empress splash art (Honkai: Star Rail / Genshin Impact / Pixiv top artist style), fine colored lineart, luminous starry-violet eyes. Mesmerizing midnight-indigo haired abyssal jellyfish spirit empress with translucent bioluminescent galaxy-ribbon veil and glowing coral pearl crown (human ears cleanly framed, zero furry ears), poised in a serene floating side-turn glance holding an illuminated starry pearl sea-lantern in her right hand by a delicate gold chain while her left hand gathers her flowing nebula silk sleeve naturally. Self-contained floating organic crest with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'sea_boss_6_quy_khu_long_de_nu',
        title: '71. [Thủy Quái Boss #6 • Nữ #4] Hồng Mông Quy Khư Long Đế Nữ (Hồ VII • Tối Thượng)',
        file: 'assets/fishing/sea_boss_6_quy_khu_long_de_nu.webp (1254x1254 RGBA • #000000)',
        usage: 'Đại Thủy Quái Mạnh Nhất tại Hồng Mông Quy Khư (0.6% Thẻ Tẩy Trần + Khung Hải Vương)',
        prompt: `AAA modern anime-xianxia UR primordial chaos sea-dragon empress splash art (Honkai: Star Rail / Genshin Impact sovereign character style), fine colored lineart, piercing prismatic gold-crimson eyes. Majestic snow-haired chaos dragon empress crowned with radiant obsidian-gold royal sea-dragon antlers (zero fox/wolf ears), clad in imperial black-gold-and-iridescent-teal deep-sea sovereign robes, poised in a commanding three-quarter combat turn drawing a glowing gilded abyssal sea-sword horizontally from a floating crystal-water scabbard with natural harmonious five-finger hands, while a colossal translucent prismatic sea-dragon spirit coils majestically behind her shoulders. Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'frame_hai_vuong_thuy_dieu',
        title: '72. Khung Avatar « Hải Vương Thùy Điếu » (+12% EXP & LT • Rơi Từ Thủy Quái)',
        file: 'assets/frames/frame_hai_vuong_thuy_dieu.png (512x512 RGBA • Rỗng Tâm 70% • #000000)',
        usage: 'Khung viền hiếm khi hạ Thủy Quái Hải Vương /cauca (+12% EXP Chat/Voice & +12% LT /daily + /job)',
        prompt: `AAA modern anime-xianxia celestial ocean avatar border ring (Genshin Impact / Honkai: Star Rail frame art), fine colored lineart, circular gilded sapphire-jade coral and sea-pearl halo ring occupying strictly the outer 72% to 90% ring band, embellished with sleek sculpted azure sea-dragon fins on the bottom corners and luminous tidal water-ribbons hugging the outside edge. CRITICAL: The inner 70% circular center MUST remain 100% pure flat solid empty #000000 pitch-black hole with zero mist, zero bubbles, and zero ornaments crossing inside, with 10% clean #000000 margin outside the ring on all 4 sides. ${FRAME_NEG_LOCK}`,
      },
      {
        uid: 'banner_fishing_sanctuary',
        title: '73. Banner Tiên Hồ Thùy Điếu /cauca (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_fishing_sanctuary.webp (16:9 • 1344x768 • R2 CDN)',
        usage: 'Ảnh header embed cho lệnh /cauca & trang Ngư Phổ wiki.thodong.com/cauca/',
        prompt: `AAA modern anime-xianxia wide 16:9 landscape illustration (Genshin Impact Chenyu Vale / Honkai: Star Rail dawn sanctuary style), fine colored lineart, soft jade-and-golden twilight sky. A tranquil misty celestial spirit-lake pier crafted from carved white marble and warm cedar wood extending into glassy turquoise water glowing faintly with underwater jade lotus lanterns, flanked by cascading waterfalls, ancient blossoming peach-and-bamboo cliffs, and one carved bamboo fishing stand resting peacefully by a warm glowing spirit lantern on the dock. Pure scenic landscape only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM E — ĐỢT 5: ĐẤU TRƯỜNG ROGUELIKE /Tournament 30 ẢI (6 ASSETS)',
    items: [
      {
        uid: 'tourn_crest_emblem',
        title: '74. Huy Hiệu Khai Mạc Đấu Trường /Tournament (Vạn Giới Thí Luyện)',
        file: 'assets/cdn_webp/tourn_crest_emblem.webp (512x512 • #000000 + Emoji)',
        usage: 'Huy hiệu chính của Sảnh /Tournament (Solo & Party 30 Ải)',
        prompt: `AAA modern anime-xianxia championship arena crest icon (Honkai: Star Rail Simulated Universe / Genshin Impact style), fine colored lineart, a regal winged imperial-gold and obsidian-violet celestial gauntlet shield cradling a glowing faceted diamond prism star at its center, flanked by twin crossed spirit blades and flowing astral silk banners, sharp dual gold-violet rim light, crisp at 64px, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'tourn_card_weapon',
        title: '75. Biểu Tượng Thẻ Cơ Duyên « Thần Binh & Lãnh Địa » (/Tournament)',
        file: 'assets/cdn_webp/tourn_card_weapon.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon thẻ pick trang bị/Lãnh Địa ảo sau mỗi ải /Tournament',
        prompt: `AAA modern anime-xianxia roguelike tarot-emblem icon (Honkai: Star Rail Simulated Universe Curio/Blessing icon style), fine colored lineart, a floating gilded crimson-and-gold celestial broadsword piercing cleanly through a miniature rotating jade-crystal domain compass disc, luminous prismatic sparks, bold silhouette readable at 64px, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'tourn_card_blessing',
        title: '76. Biểu Tượng Thẻ Cơ Duyên « Ấn Chúc Phúc » (/Tournament)',
        file: 'assets/cdn_webp/tourn_card_blessing.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon thẻ buff chỉ số/HAX cộng dồn xuyên suốt lượt /Tournament',
        prompt: `AAA modern anime-xianxia roguelike blessing icon (Honkai: Star Rail Simulated Universe Blessing icon style), fine colored lineart, an ornate radiant white-gold and emerald celestial lotus star-seal framed by symmetric gilded crescent filigree emitting upward floating luminous rune motes, crisp dual emerald-gold rim lighting, readable at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'tourn_card_ascension',
        title: '77. Biểu Tượng Thẻ Cơ Duyên « Đột Phá Chân Thần / Hồn Nguyên » (/Tournament)',
        file: 'assets/cdn_webp/tourn_card_ascension.webp (512x512 • #000000 + Emoji)',
        usage: 'Icon thẻ thăng cấp tạm thời Pet lên Chân Thần / Hồn Nguyên ở các ải sâu /Tournament',
        prompt: `AAA modern anime-xianxia transcendent ascension icon (Honkai: Star Rail / Genshin Impact UR icon style), fine colored lineart, a blazing rainbow-prismatic phoenix-crown crystal halo bursting cleanly above a gilded silver lotus pedestal, encircled by swirling magenta-gold-cyan cosmic ascension ribbons, high-contrast luminous rim light, crisp at 64px, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'tourn_grand_chest',
        title: '78. Bảo Rương Quán Quân Ải 30 (/Tournament 15.000 LT + Quà Quý)',
        file: 'assets/cdn_webp/tourn_grand_chest.webp (512x512 • #000000 + Emoji)',
        usage: 'Biểu tượng Bảng Tổng Kết Vinh Danh & Rương Chinh Phục Ải 30 /Tournament',
        prompt: `AAA modern anime-xianxia grand sovereign victory coffer icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an opulent imperial-gold and amethyst-crystal sovereign tournament trophy chest slightly ajar, radiating luminous golden spirit crystals, starlight pearls, and violet phoenix filigree aura wisps, sharp dual gold-amethyst rim light, crisp at 64px, centered with 12% empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'banner_tournament_arena',
        title: '79. Banner Sảnh Đấu Trường Roguelike /Tournament (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_tournament_arena.webp (16:9 • 1344x768 • R2 CDN)',
        usage: 'Ảnh header embed cho Sảnh /Tournament 30 Ải (Solo & Party)',
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Honkai: Star Rail Simulated Universe grand celestial citadel style), fine colored lineart, deep cosmic aurora indigo-and-rose sky. A breathtaking ascending celestial stairway of floating white-jade and gilded bronze amphitheater platforms leading through colossal holographic golden astrolabe rings toward a distant radiant thirty-step starlight sanctum spire, crisp stardust beams and glowing tournament braziers. Pure architectural environment only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
    ],
  },
];

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function findEdgeExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error(`Microsoft Edge executable not found at: ${candidates.join(' or ')}`);
}

function buildHtml({ docTitle, subtitle, rules, groups }) {
  const rulesHtml = rules
    .map((r) => `<div class="rule-item"><strong>${esc(r.code)}:</strong> ${esc(r.detail)}</div>`)
    .join('');

  const sectionsHtml = groups
    .map((g) => {
      const cards = g.items
        .map(
          (item) => `
          <div class="card">
            <div class="title">${esc(item.title)}</div>
            <div class="meta"><strong>Key / File:</strong> <code>${esc(item.uid)}</code> &bull; ${esc(item.file)}</div>
            <div class="stats"><strong>Dùng cho:</strong> ${esc(item.usage)}</div>
            <div class="prompt-box">${esc(item.prompt)}</div>
          </div>`,
        )
        .join('');
      return `<section class="group"><h2>${esc(g.group)}</h2>${cards}</section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>${esc(docTitle)}</title>
<style>
  @page { size: A4; margin: 10mm 11mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Arial, sans-serif;
    background: #0b0714;
    color: #f3e8ff;
    margin: 0;
    padding: 0;
    font-size: 9.8px;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .header {
    background: linear-gradient(135deg, #2e1065 0%, #4c1d95 45%, #831843 100%);
    border: 1.5px solid #f472b6;
    border-radius: 10px;
    padding: 12px 15px;
    margin-bottom: 10px;
  }
  .header h1 {
    margin: 0 0 4px 0;
    font-size: 16px;
    color: #fef08a;
    letter-spacing: 0.25px;
  }
  .header p { margin: 0; color: #fce7f3; font-size: 10.2px; }
  .rules-box {
    background: #140f24;
    border: 1px solid #f59e0b;
    border-radius: 8px;
    padding: 9px 12px;
    margin-bottom: 12px;
  }
  .rules-box h2 {
    margin: 0 0 5px 0;
    font-size: 11.4px;
    color: #fbbf24;
  }
  .rule-item { margin: 2.5px 0; color: #e2e8f0; }
  .neg-locks {
    margin-top: 6px;
    padding: 6px 8px;
    background: #2a0f18;
    border-left: 3px solid #fb7185;
    border-radius: 4px;
    color: #fecdd3;
    font-size: 8.8px;
  }
  .neg-locks div { margin: 2px 0; }
  .group { margin-bottom: 11px; }
  .group h2 {
    margin: 8px 0 6px 0;
    padding: 5px 10px;
    background: linear-gradient(90deg, rgba(236,72,153,0.28), rgba(168,85,247,0.12));
    border-left: 4px solid #ec4899;
    color: #fbcfe8;
    font-size: 11.8px;
    page-break-after: avoid;
  }
  .card {
    background: #161128;
    border: 1px solid #4c1d95;
    border-radius: 8px;
    padding: 7px 9.5px;
    margin-bottom: 7px;
    page-break-inside: avoid;
  }
  .title { font-weight: 700; font-size: 11px; color: #fcd34d; margin-bottom: 2px; }
  .meta { font-size: 9.2px; color: #cbd5e1; margin-bottom: 2px; }
  .stats { font-size: 9.2px; color: #67e8f9; margin-bottom: 4.5px; }
  code { background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 4px; color: #f5d0fe; }
  .prompt-box {
    background: #090612;
    border: 1px solid rgba(255,255,255,0.14);
    border-radius: 6px;
    padding: 5.5px 7.5px;
    font-family: Consolas, "Courier New", monospace;
    font-size: 8.7px;
    line-height: 1.34;
    color: #e2e8f0;
  }
  .footer { text-align: center; font-size: 8.8px; color: #94a3b8; margin-top: 8px; }
</style>
</head>
<body>
  <div class="header">
    <h1>${esc(docTitle)}</h1>
    <p>${esc(subtitle)}</p>
  </div>
  <div class="rules-box">
    <h2>QUY CHUẨN MỸ THUẬT VER 2.2 (HANDOFF SECTION 0G.1–0G.10 &amp; HAND HARMONY RULE)</h2>
    ${rulesHtml}
    <div class="neg-locks">
      <div><strong>CARD NEGATIVE:</strong> ${esc(CARD_NEG_LOCK)}</div>
      <div><strong>ICON / FISH NEGATIVE:</strong> ${esc(ICON_NEG_LOCK)}</div>
      <div><strong>FRAME NEGATIVE:</strong> ${esc(FRAME_NEG_LOCK)}</div>
      <div><strong>HUMANOID BOSS QA LOCK:</strong> ${esc(HUMANOID_NEG_LOCK)}</div>
      <div><strong>BANNER 16:9 NEGATIVE:</strong> ${esc(BANNER_NEG_LOCK)}</div>
    </div>
  </div>
  ${sectionsHtml}
  <div class="footer">SuMi Family Ver 2.2 (Phase 0) &bull; 79 Assets Master Prompt Roster &bull; Chuẩn AAA Tu Tiên Hiện Đại 0G &bull; 0 trùng custom_emojis.json &amp; catalog.js</div>
</body>
</html>`;
}

async function renderPdf(htmlContent, baseFilename) {
  const tmpHtml = path.join(TMP_DIR, `${baseFilename}.html`);
  const handoffPdf = path.join(HANDOFF_DOCS_DIR, `${baseFilename}.pdf`);
  const artifactPdf = path.join(ARTIFACT_DIR, `${baseFilename}.pdf`);

  await fs.promises.writeFile(tmpHtml, htmlContent, 'utf8');
  const edgeExe = findEdgeExecutable();
  const isolatedProfile = path.join(TMP_DIR, 'edge_pdf_profile');
  await fs.promises.mkdir(isolatedProfile, { recursive: true });
  execFileSync(edgeExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--user-data-dir=${isolatedProfile}`,
    '--no-pdf-header-footer',
    `--print-to-pdf=${handoffPdf}`,
    pathToFileURL(tmpHtml).href,
  ], { stdio: 'inherit' });

  const buf = await fs.promises.readFile(handoffPdf);
  await fs.promises.writeFile(artifactPdf, buf);
  console.log(`[generate_v2_2_prompts_pdf] Exported ${baseFilename}.pdf (${(buf.length / 1024).toFixed(1)} KB) -> handoff_docs & artifacts`);
}

async function main() {
  const existingEmojis = JSON.parse(await fs.promises.readFile(EMOJIS_PATH, 'utf8'));
  const allItems = PROMPT_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g.group })));
  const allIds = allItems.map((i) => i.uid);
  const uniqueIds = new Set(allIds);

  if (allIds.length !== 79) {
    throw new Error(`Expected exact 79 Ver 2.2 assets, got ${allIds.length}`);
  }
  if (uniqueIds.size !== allIds.length) {
    throw new Error(`Duplicate UID inside PROMPT_GROUPS (${allIds.length} vs ${uniqueIds.size})`);
  }

  const existingCatalogKeys = new Set([
    ...Object.keys(PET_BY_TYPE),
    ...EQUIPMENT_CATALOG.map((e) => e.item_id),
    ...DOMAIN_CATALOG.map((d) => d.id || d.domain_id),
    ...AVATAR_FRAMES.map((f) => f.id || f.frame_id),
  ]);

  const emojiCollisions = allIds.filter((id) => Object.hasOwn(existingEmojis, id));
  const catalogCollisions = allIds.filter((id) => existingCatalogKeys.has(id));
  if (emojiCollisions.length > 0 || catalogCollisions.length > 0) {
    throw new Error(
      `Collision detected! emojis=[${emojiCollisions.join(', ')}] catalog=[${catalogCollisions.join(', ')}]`,
    );
  }

  console.log(
    `[generate_v2_2_prompts_pdf] Verified 0 collisions (${allIds.length} assets vs ${Object.keys(existingEmojis).length} existing emojis & ${existingCatalogKeys.size} catalog keys).`,
  );

  await fs.promises.mkdir(TMP_DIR, { recursive: true });
  await fs.promises.mkdir(HANDOFF_DOCS_DIR, { recursive: true });
  await fs.promises.mkdir(ARTIFACT_DIR, { recursive: true });

  const rosterPath = path.join(HANDOFF_DOCS_DIR, 'SuMi_Ver_2_2_Asset_Roster.json');
  const rosterPayload = {
    version: '2.2',
    generated_at: new Date().toISOString(),
    total_assets: allItems.length,
    groups: PROMPT_GROUPS.map((g) => ({
      group: g.group,
      count: g.items.length,
      items: g.items,
    })),
  };
  await fs.promises.writeFile(rosterPath, JSON.stringify(rosterPayload, null, 2), 'utf8');
  console.log(`[generate_v2_2_prompts_pdf] Wrote ${rosterPath}`);

  const html = buildHtml({
    docTitle: 'SuMi Family Ver 2.2 (Phase 0) — Bộ Prompt 79 Assets Đồ Họa Chính Thức (AAA Tu Tiên Hiện Đại)',
    subtitle: `Đợt 3 (5) + Đợt 4 Dụng Cụ & Ca Trực (15) + 28 Linh Ngư 7 Hồ + 12 Đặc Sản 4 Mùa + 5 Tiên Trù + 6 Thủy Quái Boss + 2 Khung/Banner + Đợt 5 /Tournament (6) • 0 trùng ${Object.keys(existingEmojis).length} Emojis`,
    rules: [
      { code: 'Rule 0G.1 & 0G.4 (AAA + Cách Ly #000000)', detail: 'Honkai: Star Rail / Genshin Impact / Onmyoji 2025, fine colored lineart, rim-lighting cao cấp, chừa ít nhất 12% lề trống 4 cạnh trên nền #000000 (0 chạm khung vuông).' },
      { code: 'Rule 0G.5 (Thẻ 2:3 Baroque)', detail: 'Thẻ Tẩy Trần Dung Luyện (unique_forge_reset_card) giữ chuẩn thẻ dọc 2:3 ngà voi + vàng baroque + ruy-băng chữ Latin chuẩn "UNIQUE FORGE RESET" + vệt holofoil chéo.' },
      { code: 'Rule 0G.8 & Hand Harmony Lock', detail: '6 Thủy Quái Boss gồm 4 Nữ / 1 Nam / 1 Quái Thú, mỗi nhân vật 1 tư thế riêng (cấm nam ngửa mặt giơ tay & cấm lặp pose xòe tay), bàn tay hài hòa tự nhiên theo phối cảnh, cấm sai tai chủng loài.' },
      { code: 'Rule 0G.10 (Khung Viền Rỗng Tâm 70%)', detail: '2 Khung mới (frame_van_thu_chi_ton +52% & frame_hai_vuong_thuy_dieu +12%) bắt buộc rỗng tâm 70% màu #000000 đặc, chừa 10% lề ngoài.' },
    ],
    groups: PROMPT_GROUPS,
  });

  await renderPdf(html, 'SuMi_Ver_2_2_Master_Art_Prompts');

  // Cleanup temp HTML/Edge profile created inside backend tmp/
  await fs.promises.rm(path.join(TMP_DIR, 'SuMi_Ver_2_2_Master_Art_Prompts.html'), { force: true });
  await fs.promises.rm(path.join(TMP_DIR, 'edge_pdf_profile'), { recursive: true, force: true });
}

main().catch((err) => {
  console.error('[generate_v2_2_prompts_pdf] FAILED:', err);
  process.exit(1);
});
