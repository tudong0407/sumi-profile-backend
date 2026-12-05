/**
 * scripts/generate_v2_3_prompts_pdf.mjs
 * Phase 0 Deliverable — Xuất trọn bộ PDF Prompt & Asset Roster cho SuMi Ver 2.3 (10 Assets):
 *   - Nhóm A (Track 4): 3 Splash Làm Mới Từ Đầu cho `hong_mong_dao_lien_co` (Bản Gốc, Chân Thần, Hồn Nguyên — giữ nguyên khung/viền/icon)
 *   - Nhóm B (Track 4): 3 Thẻ Reset Chéo Chế Độ 2:3 Luxury Collector Card + Emoji (`team_tower_reset_card`, `dungeon_reset_card`, `tournament_reset_card`)
 *   - Nhóm C (Track 6): 4 Assets Hồ Nuôi Cá « Linh Ngư Trì » (`fish_feed_basic`, `fish_feed_spirit`, `fish_feed_mythic`, `banner_fish_pond`)
 *
 * Kiểm tra:
 *   - 0 trùng khóa (uid + emoji_key) cho 7 asset mới với `custom_emojis.json`, `catalog.js`, và `v22FishingCatalog.js`.
 *   - Xác thực 3 splash thay thế và toàn bộ `style_references` đã tồn tại thực tế trên đĩa.
 *   - Xuất bản sao đồng nhất sang cả `handoff_docs/` và thư mục artifact Ver 2.3, dọn sạch file tạm trong `tmp/`.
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
  SHOP_CONSUMABLES,
  SPECIAL_CONSUMABLES,
} from '../src/data/catalog.js';
import {
  FISH_BY_ID,
  FISHING_ROD_BY_ID,
  FISHING_BAIT_BY_ID,
  TIEN_TRU_DISH_BY_ID,
} from '../src/data/v22FishingCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const TMP_DIR = path.join(BACKEND_ROOT, 'tmp');
const HANDOFF_DOCS_DIR = path.resolve(SCRATCH_ROOT, 'handoff_docs');
const ARTIFACT_DIR = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9';
const EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const PDF_BASENAME = 'SuMi_Ver_2_3_Master_Art_Prompts';
const ROSTER_FILENAME = 'SuMi_Ver_2_3_Asset_Roster.json';

const SPLASH_NEG_LOCK = 'Negative / Forbidden (From-Scratch Splash): NEVER edit, patch, or trace any broken_originals/ file — generate 100% from scratch using ONLY the listed clean style_references. STRICTLY ZERO animal, fox, cat, wolf, or elf ears (normal human ears with carved jade lotus-petal ear ornaments and pearl drop earrings ONLY). Hand & Finger Harmony Rule: zero mangled digits, zero extra hands, zero unnatural 4-finger fully open palms (natural occlusion by sleeves, robes, props, or perspective is fine). Zero rigid straight-on symmetrical stand (for Evolved/Hon Nguyen), zero empty pitch-black hollow hole behind head inside deity or mandala halos, zero generic RPG elemental icon orbs inside astrolabe rings, zero high leg slit, zero washed-out pale muted pastel watercolor, zero vintage scroll painting, zero plastic 3D CGI stiffness, zero text, zero numbers, zero watermark, zero baked card border, zero cropped halo/hair/lotus edges (must preserve >= 14-15% solid #000000 empty margin on all 4 sides).';

const CARD_NEG_LOCK = 'Negative / Forbidden (Card): Zero vintage scroll painting, zero dull antique gouache, zero plastic 3D bevel, zero muddy AI oil-paint smear, zero misspelled Latin letters or random extra text beyond the exact specified ribbon title, zero watermark, zero corner fill outside the rounded vertical 2:3 card silhouette.';

const ICON_NEG_LOCK = 'Negative / Forbidden (Icon/Item): Zero vintage scroll ink, zero dull antique gouache, zero flat cartoon vector, zero muddy AI oil smudge, zero plastic 3D CGI stiffness, zero text, zero numbers, zero letters, zero watermark, zero square box corner fill, zero baked card border.';

const BANNER_NEG_LOCK = 'Negative / Forbidden (16:9 Banner): Zero people or human silhouettes in frame, zero distorted tiny sprites, zero text, zero letters, zero UI overlays, zero watermarks, zero vintage flat scroll ink, zero muddy AI oil smudge, zero plastic 3D CGI stiffness.';

const PROMPT_GROUPS = [
  {
    group: 'NHÓM A — TRACK 4: LÀM MỚI 3 SPLASH HỒNG MÔNG ĐẠO LIÊN CƠ (1:1, TẠO MỚI TỪ ĐẦU — GIỮ NGUYÊN KHUNG / VIỀN / ICON) (3 ASSETS)',
    items: [
      {
        uid: 'hong_mong_dao_lien_co',
        is_replacement: true,
        target_rel_path: 'assets/pets/hong_mong_dao_lien_co.webp',
        emoji_key: null,
        title: '1. Hồng Mông Đạo Liên Cơ — Bản Gốc (Tái Tạo Từ Đầu)',
        file: 'assets/pets/hong_mong_dao_lien_co.webp (1:1 • 1254x1254 RGBA • ~0.76 fill • #000000)',
        usage: 'Thay thế splash Bản Gốc trong assets/pets/ (giữ nguyên khung/viền/icon hiện có)',
        style_references: [
          'Ver2_1_Art_Fix_Pack/style_references/hong_mong_cuu_vy_tien_evo.webp',
          'Ver2_1_Art_Fix_Pack/style_references/xich_nhat_kim_o_nu.webp',
        ],
        prompt: `Generate a 100% brand-new AAA modern anime-xianxia 1:1 character splash illustration FROM SCRATCH using ONLY the listed clean style_references (NEVER edit, trace, or reference any broken_originals/ file). Rich high-contrast Honkai: Star Rail / Onmyoji 2025 cel-plus-watercolor luminous shading, fine colored lineart matched to local hues, vibrant porcelain skin and silk fabric depth (NOT washed-out pale muted pastel watercolor). Character: Primordial Dao-Lotus goddess maiden (Hồng Mông Đạo Liên Cơ — Base Form), featuring long wavy pearl-ivory and platinum-silver hair, luminous opalescent celadon-jade eyes, a delicate pearl-jade lotus forehead mark, and normal human ears adorned with translucent carved jade lotus-petal ear ornaments and pearl drop earrings (STRICTLY ZERO animal, fox, cat, or elf ears). Pose & Outfit: graceful dynamic three-quarter seated or hovering pose atop a blooming opalescent celadon-jade Dao-Lotus (subject filling ~70-72% center with >= 14% completely empty solid #000000 pitch-black margin on all 4 sides), wearing a closed-front layered Xianxia hanfu silk gown in opalescent celadon-jade, pure pearl-ivory, and imperial gold accents (no high leg slit), gracefully cradling a glowing primordial lotus bud with a subtle warm-gold core. Hand & Finger Harmony Rule: render natural, anatomically harmonious hands and wrists (fingers may naturally be occluded by sleeves, robes, lotus props, or perspective). Keep existing avatar frames/borders/icons untouched — splash art only on pure solid #000000 pitch-black background. ${SPLASH_NEG_LOCK}`,
      },
      {
        uid: 'hong_mong_dao_lien_co_evo',
        is_replacement: true,
        target_rel_path: 'assets/pets/hong_mong_dao_lien_co_evo.webp',
        emoji_key: null,
        title: '2. Hồng Mông Đạo Liên Cơ (Chân Thần) — Tái Tạo Từ Đầu',
        file: 'assets/pets/hong_mong_dao_lien_co_evo.webp (1:1 • 1254x1254 RGBA • ~0.76 fill • #000000)',
        usage: 'Thay thế splash Chân Thần trong assets/pets/ (giữ nguyên khung/viền/icon hiện có)',
        style_references: [
          'Ver2_1_Art_Fix_Pack/style_references/hong_mong_cuu_vy_tien_evo.webp',
          'Ver2_1_Art_Fix_Pack/style_references/xich_nhat_kim_o_nu.webp',
        ],
        prompt: `Generate a 100% brand-new AAA modern anime-xianxia 1:1 character splash illustration FROM SCRATCH using ONLY the listed clean style_references (NEVER edit, trace, or reference any broken_originals/ file). Rich high-contrast Honkai: Star Rail / Onmyoji 2025 cel-plus-watercolor luminous shading, fine colored lineart matched to local hues, vibrant porcelain skin and silk depth (NOT washed-out pale muted pastel watercolor). Wide zoomed-out 1:1 composition (~70% center fill, >= 15% completely empty solid #000000 pitch-black margin on all 4 sides), depicting the same Primordial Dao-Lotus goddess maiden in a distinct ascending three-quarter sovereign pose (NOT a rigid straight-on symmetrical stand). Identity Lock: long wavy pearl-ivory and platinum-silver hair, luminous opalescent celadon-jade eyes, pearl-jade lotus forehead mark, and normal human ears adorned with translucent carved jade lotus-petal ear ornaments and pearl drop earrings (STRICTLY ZERO animal, fox, cat, or elf ears). Elevated imperial celestial Xianxia regalia: imperial-gold filigree and celadon-lotus crown, gilded lotus shoulder ornaments, layered opalescent celadon-jade, pearl-ivory, and imperial-gold robes, and flowing luminous celadon-and-gold silk pibo ribbons. Standing gracefully over a grand 36-petal celadon-jade and imperial-gold Dao-Lotus dais, framed by a radiant blooming primordial Dao-Lotus emblem and a seamless glowing golden-jade deity halo behind her head and shoulders (CRITICAL: ZERO empty black hollow interior inside the halo). Hand & Finger Harmony Rule: render natural, anatomically harmonious hands and wrists (fingers may naturally be occluded by sleeves, robes, lotus props, or perspective). Keep existing avatar frames/borders/icons untouched — splash art only on pure solid #000000 pitch-black background. ${SPLASH_NEG_LOCK}`,
      },
      {
        uid: 'hong_mong_dao_lien_co_hon_nguyen',
        is_replacement: true,
        target_rel_path: 'assets/pets/hong_mong_dao_lien_co_hon_nguyen.webp',
        emoji_key: null,
        title: '3. Hồng Mông - Khai Nguyên Đạo Liên Thánh Mẫu (Hồn Nguyên) — Tái Tạo Từ Đầu',
        file: 'assets/pets/hong_mong_dao_lien_co_hon_nguyen.webp (1:1 • 1254x1254 RGBA • ~0.76 fill • #000000)',
        usage: 'Thay thế splash Hồn Nguyên trong assets/pets/ (giữ nguyên khung/viền/icon hiện có)',
        style_references: [
          'Ver2_0_Codex_Art_Pack/references/00_gold_standard_fuyumi_hn/cuu_vi_hong_ho_hon_nguyen.webp',
          'Ver2_1_Art_Fix_Pack/style_references/xich_diem_phuong_hoang_co_hon_nguyen.webp',
          'Ver2_1_Art_Fix_Pack/style_references/hong_mong_cuu_vy_tien_evo.webp',
        ],
        prompt: `Generate a 100% brand-new AAA modern anime-xianxia 1:1 Supreme Origin splash illustration FROM SCRATCH using ONLY the listed clean style_references (NEVER edit, trace, or reference any broken_originals/ file). Rich high-contrast Honkai: Star Rail / Onmyoji 2025 cel-plus-watercolor luminous shading, fine colored lineart matched to local hues, vibrant porcelain skin and silk depth (NOT washed-out pale muted pastel watercolor). DISTANT WIDE-SHOT 1:1 composition (~65-70% center fill, >= 15% completely empty solid #000000 pitch-black margin on all 4 sides), depicting the same Primordial Dao-Lotus goddess maiden in a serene poised three-quarter Supreme Origin Empress stance (NOT a rigid straight-on symmetrical stand). Identity Lock: long wavy pearl-ivory and platinum-silver hair, luminous opalescent celadon-jade eyes, pearl-jade lotus forehead mark, and normal human ears adorned with translucent carved jade lotus-petal ear ornaments and pearl drop earrings (STRICTLY ZERO animal, fox, cat, or elf ears). Supreme Origin Empress regalia: iridescent platinum white-gold, opalescent celadon-jade, imperial gold, and subtle mother-of-pearl shimmer robes, an ornate nine-petal sovereign lotus crown, a delicate five-hue primordial lotus crystal collarbone pendant, perched over a grand 36-petal luminous platinum-jade lotus throne. Framed by dual slender intersecting platinum celestial astrolabe orbit rings and a solidly illuminated seamless inner Primordial Dao-Lotus mandala halo behind her head and shoulders (CRITICAL: ZERO empty pitch-black hole behind head inside the halo, ZERO generic RPG elemental icon orbs inside rings), with delicate shimmering five-elemental protective lotus shield petals drifting organically. Hand & Finger Harmony Rule: render natural, anatomically harmonious hands and wrists (fingers may naturally be occluded by sleeves, robes, lotus props, or perspective). Keep existing avatar frames/borders/icons untouched — splash art only on pure solid #000000 pitch-black background. ${SPLASH_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM B — TRACK 4: 3 THẺ RESET CHÉO CHẾ ĐỘ (LUXURY COLLECTOR CARD 2:3 • 1024×1536 + DISCORD EMOJI) (3 ASSETS)',
    items: [
      {
        uid: 'team_tower_reset_card',
        is_replacement: false,
        target_rel_path: 'assets/items/team_tower_reset_card.webp',
        emoji_key: 'team_tower_reset_card',
        title: '4. Thẻ Tẩy Tủy Tam Thú Thần Tháp (Reset Tháp 3v3 • Không Bán Shop Thường)',
        file: 'assets/items/team_tower_reset_card.webp (Luxury Collector Card 2:3 • 1024x1536 • #000000 + Emoji)',
        usage: 'Rớt chéo chế độ (/explorer, /cauca, /tournament, /dungeon, Tháp Đơn F500+, Hợp Đồng Tuần, Sinh Hoạt) — hồi +5 lượt Tam Thú Thần Tháp (1/ngày)',
        style_references: [
          'assets/items/unique_forge_reset_card.webp',
        ],
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact sovereign artifact card style matching unique_forge_reset_card architecture), fine colored lineart. Vertical 2:3 tarot collector card with matte pearl-ivory and celestial obsidian card body, intricate raised imperial-gold baroque filigree border, gothic pointed arch window revealing three interwoven emerald-jade, crimson-gold, and azure spirit-beast sigils (dragon fang, fox flame, crane wing) encircling a radiant three-tier celestial pagoda spire inside a starry night sky with ONE sharp diagonal prismatic rainbow holofoil refraction slash across the glass, and a crisp obsidian-gold scroll ribbon near the bottom bearing the EXACT clean uppercase Latin typography "TRI-BEAST RESET" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
      {
        uid: 'dungeon_reset_card',
        is_replacement: false,
        target_rel_path: 'assets/items/dungeon_reset_card.webp',
        emoji_key: 'dungeon_reset_card',
        title: '5. Thẻ Khai Mở Bí Cảnh (Reset /dungeon • Không Bán Shop Thường)',
        file: 'assets/items/dungeon_reset_card.webp (Luxury Collector Card 2:3 • 1024x1536 • #000000 + Emoji)',
        usage: 'Rớt chéo chế độ (loại trừ /dungeon tự rơi) — cộng +1 lượt /dungeon trong ngày (tối đa 1 thẻ/ngày)',
        style_references: [
          'assets/items/unique_forge_reset_card.webp',
        ],
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact sovereign artifact card style matching unique_forge_reset_card architecture), fine colored lineart. Vertical 2:3 tarot collector card with matte pearl-ivory and celestial obsidian card body, intricate raised imperial-gold baroque filigree border, gothic pointed arch window revealing an illuminated ancient obsidian-and-amethyst runic labyrinth gateway opening into a glowing cyan-violet celestial portal vortex encircled by a golden hourglass-key sigil inside a starry night sky with ONE sharp diagonal prismatic rainbow holofoil refraction slash across the glass, and a crisp obsidian-gold scroll ribbon near the bottom bearing the EXACT clean uppercase Latin typography "DUNGEON RESET" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
      {
        uid: 'tournament_reset_card',
        is_replacement: false,
        target_rel_path: 'assets/items/tournament_reset_card.webp',
        emoji_key: 'tournament_reset_card',
        title: '6. Thẻ Chiêu Chiến Vạn Giới (Reset /tournament • Không Bán Shop Thường)',
        file: 'assets/items/tournament_reset_card.webp (Luxury Collector Card 2:3 • 1024x1536 • #000000 + Emoji)',
        usage: 'Rớt chéo chế độ (loại trừ /tournament tự rơi) — cộng +1 lượt cá nhân /tournament (Lv.25+, tối đa 1/ngày & 2/tuần)',
        style_references: [
          'assets/items/unique_forge_reset_card.webp',
        ],
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact sovereign artifact card style matching unique_forge_reset_card architecture), fine colored lineart. Vertical 2:3 tarot collector card with matte pearl-ivory and celestial obsidian card body, intricate raised imperial-gold baroque filigree border, gothic pointed arch window revealing a crossed imperial-gold celestial halberd and violet-starlight sword framed by a floating golden sovereign colosseum laurel crest and swirling nebula sparks inside a starry night sky with ONE sharp diagonal prismatic rainbow holofoil refraction slash across the glass, and a crisp obsidian-gold scroll ribbon near the bottom bearing the EXACT clean uppercase Latin typography "TOURNAMENT RESET" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM C — TRACK 6: HỒ NUÔI CÁ « LINH NGƯ TRÌ » (3 GÓI THỨC ĂN +35% & 1 BANNER 16:9) (4 ASSETS)',
    items: [
      {
        uid: 'fish_feed_basic',
        is_replacement: false,
        target_rel_path: 'assets/items/fish_feed_basic.webp',
        emoji_key: 'fish_feed_basic',
        title: '7. Cám Linh Thảo (165 LT / Túi / 24h / Ô • Shop Tiêu Hao)',
        file: 'assets/items/fish_feed_basic.webp (512x512 • #000000 + Emoji)',
        usage: 'Thức ăn Hồ Nuôi Cá bậc Phàm/Linh (Tiên 40% hiệu suất, 0% Thần Thoại/Vương Giả) — bán 165 LT tại /shop',
        style_references: [],
        prompt: `AAA modern anime-xianxia game item icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, ornate celadon-woven silk and bamboo pouch tied neatly with an emerald ribbon, slightly open revealing glowing jade-green spirit-herb fish pellets speckled with soft aquatic dew sparkles, crisp emerald-pearl rim lighting, bold silhouette readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_feed_spirit',
        is_replacement: false,
        target_rel_path: 'assets/items/fish_feed_spirit.webp',
        emoji_key: 'fish_feed_spirit',
        title: '8. Tiên Tảo Dưỡng Ngư (475 LT / Túi / 24h / Ô • Shop Tiêu Hao)',
        file: 'assets/items/fish_feed_spirit.webp (512x512 • #000000 + Emoji)',
        usage: 'Thức ăn Hồ Nuôi Cá bậc Phàm/Linh/Tiên (1.2x tốc độ + 8% Cá Ánh Kim, 70% Thần Thoại, 35% Vương Giả) — bán 475 LT tại /shop',
        style_references: [],
        prompt: `AAA modern anime-xianxia game item icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, translucent sapphire-glass and gilded silver lotus jar filled with luminous turquoise celestial sea-algae pearls and shimmering golden spirit essence motes, crisp cyan-gold rim lighting, bold silhouette readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'fish_feed_mythic',
        is_replacement: false,
        target_rel_path: 'assets/items/fish_feed_mythic.webp',
        emoji_key: 'fish_feed_mythic',
        title: '9. Hồng Mông Long Tủy Hoàn (950 LT / Túi / 24h / Ô • Shop Tiêu Hao)',
        file: 'assets/items/fish_feed_mythic.webp (512x512 • #000000 + Emoji)',
        usage: 'Thức ăn Hồ Nuôi Cá tối thượng cho mọi bậc kể cả Thần Thoại & Vương Giả (1.4x tốc độ + 18% Cá Ánh Kim) — bán 950 LT tại /shop',
        style_references: [],
        prompt: `AAA modern anime-xianxia sovereign alchemy item icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, imperial obsidian-and-gold carved dragon-scale lacquer casket opened gracefully to reveal three levitating iridescent golden-amethyst dragon-marrow elixir pearls radiating delicate aurora ripples and starlight dust, crisp molten-gold and violet rim lighting, bold silhouette readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'banner_fish_pond',
        is_replacement: false,
        target_rel_path: 'assets/cdn_webp/banner_fish_pond.webp',
        emoji_key: null,
        title: '10. Banner Hồ Nuôi Linh Ngư « Linh Ngư Trì » (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_fish_pond.webp (16:9 • 1344x768 • R2 CDN)',
        usage: 'Banner 16:9 hiển thị trên Web Wiki /cauca/ (mục Hồ Nuôi Cá 8 Ô) & header phụ trợ /cauca',
        style_references: [],
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Honkai: Star Rail / Genshin Impact celestial sanctuary style), fine colored lineart, serene twilight jade-and-gold celestial garden sanctuary featuring eight terraced white-jade and celadon lotus breeding pools connected by gently cascading luminous spring waterfalls, warm paper lanterns along carved wooden walkways, floating lotus petals, crystal-clear turquoise water shimmering with golden spiritual ripples, swirling ethereal mist in distant twilight peaks. Pure architectural and nature environment only, zero people, zero text, zero UI overlays. ${BANNER_NEG_LOCK}`,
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

function resolveReferenceDiskPath(refPath) {
  const raw = String(refPath || '').trim();
  if (!raw) return null;
  if (path.isAbsolute(raw) && fs.existsSync(raw)) return raw;
  const fromBackend = path.resolve(BACKEND_ROOT, raw);
  if (fs.existsSync(fromBackend)) return fromBackend;
  const fromScratch = path.resolve(SCRATCH_ROOT, raw);
  if (fs.existsSync(fromScratch)) return fromScratch;
  return null;
}

function buildHtml({ docTitle, subtitle, rules, groups }) {
  const rulesHtml = rules
    .map((r) => `<div class="rule-item"><strong>${esc(r.code)}:</strong> ${esc(r.detail)}</div>`)
    .join('');

  const sectionsHtml = groups
    .map((g) => {
      const cards = g.items
        .map((item) => {
          const refsHtml =
            Array.isArray(item.style_references) && item.style_references.length > 0
              ? `<div class="refs"><strong>Style Refs:</strong> ${item.style_references
                  .map((r) => `<code>${esc(r)}</code>`)
                  .join(' ')}</div>`
              : '';
          const badge = item.is_replacement
            ? '<span class="badge badge-replace">REPLACEMENT • FROM SCRATCH</span>'
            : '<span class="badge badge-new">NEW ASSET</span>';
          return `
          <div class="card">
            <div class="title">${esc(item.title)} ${badge}</div>
            <div class="meta"><strong>Key / File:</strong> <code>${esc(item.uid)}</code> &bull; ${esc(item.file)}</div>
            <div class="stats"><strong>Dùng cho:</strong> ${esc(item.usage)}</div>
            ${refsHtml}
            <div class="prompt-box">${esc(item.prompt)}</div>
          </div>`;
        })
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
  .badge {
    display: inline-block;
    font-size: 8px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    margin-left: 5px;
    vertical-align: middle;
  }
  .badge-replace { background: rgba(244,114,182,0.18); border: 1px solid #f472b6; color: #fbcfe8; }
  .badge-new { background: rgba(34,211,238,0.16); border: 1px solid #22d3ee; color: #a5f3fc; }
  .meta { font-size: 9.2px; color: #cbd5e1; margin-bottom: 2px; }
  .stats { font-size: 9.2px; color: #67e8f9; margin-bottom: 3px; }
  .refs { font-size: 8.8px; color: #a7f3d0; margin-bottom: 4.5px; word-break: break-word; }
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
    <h2>QUY CHUẨN MỸ THUẬT VER 2.3 (FROM-SCRATCH SPLASH + LUXURY 2:3 CARDS + LINH NGƯ TRÌ)</h2>
    ${rulesHtml}
    <div class="neg-locks">
      <div><strong>SPLASH FROM-SCRATCH LOCK:</strong> ${esc(SPLASH_NEG_LOCK)}</div>
      <div><strong>CARD NEGATIVE:</strong> ${esc(CARD_NEG_LOCK)}</div>
      <div><strong>ICON / FEED NEGATIVE:</strong> ${esc(ICON_NEG_LOCK)}</div>
      <div><strong>BANNER 16:9 NEGATIVE:</strong> ${esc(BANNER_NEG_LOCK)}</div>
    </div>
  </div>
  ${sectionsHtml}
  <div class="footer">SuMi Family Ver 2.3 (Phase 0) &bull; 10 Assets Master Prompt Roster &bull; Chuẩn AAA Tu Tiên Hiện Đại &bull; 0 trùng custom_emojis.json &amp; catalogs</div>
</body>
</html>`;
}

async function renderPdf(htmlContent, baseFilename) {
  const tmpHtml = path.join(TMP_DIR, `${baseFilename}.html`);
  const handoffPdf = path.join(HANDOFF_DOCS_DIR, `${baseFilename}.pdf`);
  const artifactPdf = path.join(ARTIFACT_DIR, `${baseFilename}.pdf`);
  const isolatedProfile = path.join(TMP_DIR, 'edge_pdf_profile');

  try {
    await fs.promises.writeFile(tmpHtml, htmlContent, 'utf8');
    const edgeExe = findEdgeExecutable();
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
    console.log(
      `[generate_v2_3_prompts_pdf] Exported ${baseFilename}.pdf (${buf.length} bytes / ${(buf.length / 1024).toFixed(1)} KB) -> handoff_docs & artifacts`,
    );
  } finally {
    await fs.promises.rm(tmpHtml, { force: true });
    await fs.promises.rm(isolatedProfile, { recursive: true, force: true });
  }
}

async function main() {
  const existingEmojis = JSON.parse(await fs.promises.readFile(EMOJIS_PATH, 'utf8'));
  const allItems = PROMPT_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g.group })));
  const allIds = allItems.map((i) => i.uid);
  const uniqueIds = new Set(allIds);

  if (allItems.length !== 10) {
    throw new Error(`Expected exact 10 Ver 2.3 assets, got ${allItems.length}`);
  }
  if (uniqueIds.size !== allIds.length) {
    throw new Error(`Duplicate UID inside PROMPT_GROUPS (${allIds.length} vs ${uniqueIds.size})`);
  }

  const existingCatalogKeys = new Set([
    ...Object.keys(PET_BY_TYPE),
    ...EQUIPMENT_CATALOG.map((e) => e.item_id).filter(Boolean),
    ...DOMAIN_CATALOG.map((d) => d.id || d.domain_id).filter(Boolean),
    ...AVATAR_FRAMES.map((f) => f.id || f.frame_id).filter(Boolean),
    ...SHOP_CONSUMABLES.map((c) => c.item_id).filter(Boolean),
    ...SPECIAL_CONSUMABLES.map((c) => c.item_id).filter(Boolean),
    ...Object.keys(FISH_BY_ID),
    ...Object.keys(FISHING_ROD_BY_ID),
    ...Object.keys(FISHING_BAIT_BY_ID),
    ...Object.keys(TIEN_TRU_DISH_BY_ID),
  ]);

  const newItems = allItems.filter((item) => !item.is_replacement);
  const replacementItems = allItems.filter((item) => item.is_replacement === true);

  if (newItems.length !== 7 || replacementItems.length !== 3) {
    throw new Error(
      `Expected 7 new items and 3 replacement items, got new=${newItems.length}, replacement=${replacementItems.length}`,
    );
  }

  const emojiCollisions = [];
  const catalogCollisions = [];
  for (const item of newItems) {
    const keysToCheck = [...new Set([item.uid, item.emoji_key].filter(Boolean))];
    for (const k of keysToCheck) {
      if (Object.hasOwn(existingEmojis, k)) emojiCollisions.push(k);
      if (existingCatalogKeys.has(k)) catalogCollisions.push(k);
    }
  }
  if (emojiCollisions.length > 0 || catalogCollisions.length > 0) {
    throw new Error(
      `Collision detected for new assets! emojis=[${emojiCollisions.join(', ')}] catalog=[${catalogCollisions.join(', ')}]`,
    );
  }

  for (const item of replacementItems) {
    const targetAbs = path.join(BACKEND_ROOT, item.target_rel_path);
    if (!fs.existsSync(targetAbs)) {
      throw new Error(`Replacement splash target missing on disk: ${targetAbs}`);
    }
  }

  for (const item of allItems) {
    const refs = Array.isArray(item.style_references) ? item.style_references : [];
    for (const ref of refs) {
      const resolved = resolveReferenceDiskPath(ref);
      if (!resolved) {
        throw new Error(`Missing style_reference on disk for ${item.uid}: ${ref}`);
      }
    }
  }

  console.log(
    `[generate_v2_3_prompts_pdf] Verified 0 collisions (${newItems.length} new assets checked against ${Object.keys(existingEmojis).length} existing emojis & ${existingCatalogKeys.size} catalog keys) + ${replacementItems.length}/3 existing replacement splash files verified on disk.`,
  );

  await fs.promises.mkdir(TMP_DIR, { recursive: true });
  await fs.promises.mkdir(HANDOFF_DOCS_DIR, { recursive: true });
  await fs.promises.mkdir(ARTIFACT_DIR, { recursive: true });

  const rosterPayload = {
    version: '2.3',
    generated_at: new Date().toISOString(),
    total_assets: allItems.length,
    new_assets_count: newItems.length,
    replacement_assets_count: replacementItems.length,
    groups: PROMPT_GROUPS.map((g) => ({
      group: g.group,
      count: g.items.length,
      items: g.items,
    })),
  };
  const rosterJson = JSON.stringify(rosterPayload, null, 2);
  const handoffRosterPath = path.join(HANDOFF_DOCS_DIR, ROSTER_FILENAME);
  const artifactRosterPath = path.join(ARTIFACT_DIR, ROSTER_FILENAME);
  await fs.promises.writeFile(handoffRosterPath, rosterJson, 'utf8');
  await fs.promises.writeFile(artifactRosterPath, rosterJson, 'utf8');
  console.log(
    `[generate_v2_3_prompts_pdf] Wrote ${ROSTER_FILENAME} (${Buffer.byteLength(rosterJson, 'utf8')} bytes) -> handoff_docs & artifacts`,
  );

  const html = buildHtml({
    docTitle: 'SuMi Family Ver 2.3 (Phase 0) — Bộ Prompt 10 Assets Đồ Họa Chính Thức',
    subtitle: `Nhóm A: 3 Splash Hồng Mông Đạo Liên Cơ (From Scratch) + Nhóm B: 3 Thẻ Reset 2:3 + Nhóm C: 4 Assets Hồ Nuôi Cá Linh Ngư Trì • 0 trùng ${Object.keys(existingEmojis).length} Emojis & ${existingCatalogKeys.size} Catalog Keys`,
    rules: [
      {
        code: 'From-Scratch Rule (Nhóm A)',
        detail: 'Tạo mới 100% từ đầu chỉ bằng style_references sạch (tuyệt đối KHÔNG edit/trace broken_originals/). Giữ nguyên khung, viền và icon hiện có; chỉ thay mới 3 splash 1:1 (1254x1254 RGBA, ~0.76 fill, >= 14–15% lề #000000).',
      },
      {
        code: 'Species & Hand Harmony Lock (Nhóm A)',
        detail: 'Tai người bình thường đeo hoa tai/khuyên ngọc cánh sen (CẤM tuyệt đối tai cáo/mèo/sói/elf); bàn tay hài hòa tự nhiên theo phối cảnh (cho phép ngón khuất tự nhiên sau tay áo/đài sen, cấm tay biến dạng/thừa tay); hào quang Chân Thần & Hồn Nguyên phải phát sáng đặc liền mạch (KHÔNG lỗ đen rỗng sau đầu).',
      },
      {
        code: 'Luxury Collector Card 2:3 (Nhóm B)',
        detail: '3 Thẻ Reset mới (TRI-BEAST RESET, DUNGEON RESET, TOURNAMENT RESET) giữ chuẩn Ver 2.2 unique_forge_reset_card: thẻ dọc 2:3 ngà voi + viền baroque vàng + vệt holofoil chéo + ruy-băng chữ Latin chính xác, lề #000000 12%.',
      },
      {
        code: 'Linh Ngư Trì Assets (Nhóm C)',
        detail: '3 gói thức ăn cá (512x512, lề #000000 12%, sắc nét ở 64px) và 1 banner 16:9 (1344x768) phong cảnh thuần túy không người, không chữ.',
      },
    ],
    groups: PROMPT_GROUPS,
  });

  await renderPdf(html, PDF_BASENAME);
}

main().catch((err) => {
  console.error('[generate_v2_3_prompts_pdf] FAILED:', err);
  process.exit(1);
});
