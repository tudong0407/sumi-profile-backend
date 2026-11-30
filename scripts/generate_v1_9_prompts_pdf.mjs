/**
 * scripts/generate_v1_9_prompts_pdf.mjs
 * Xuất 1 file PDF Prompt duy nhất (20 ảnh) chuẩn AAA Tu Tiên Hiện Đại (Handoff Section 0G.1–0G.9) cho Ver 1.9:
 *   - SuMi_Ver_1_9_Master_Art_Prompts.pdf (20 Assets: 2 Thẻ 2:3 + 3 Icon Hệ thống + 4 Icon Phòng /dungeon + 7 Mini-Boss & Boss /dungeon + 4 Banner 16:9 WebP CDN)
 *   - Tỉ lệ nhân vật người: 6 Nữ / 2 Nam (75% Nữ / 25% Nam, sát chuẩn ~70/30 Rule 0G.8)
 *   - 8 tư thế hoàn toàn khác nhau + Khóa QA Giải Phẫu Đúng 5 Ngón Tay
 *   - Kiểm tra 0 trùng khóa với src/config/custom_emojis.json
 *
 * Output vào CẢ HAI thư mục:
 *   - C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\scratch\handoff_docs\
 *   - C:\Users\Fuyumi-ASUSF16\.gemini\antigravity\brain\6c4e030b-fb59-4575-8414-9779337f61d9\
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const TMP_DIR = path.join(BACKEND_ROOT, 'tmp');
const HANDOFF_DOCS_DIR = path.resolve(BACKEND_ROOT, '..', 'handoff_docs');
const ARTIFACT_DIR = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9';
const EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

const CARD_NEG_LOCK = 'Negative / Forbidden (Card): Zero vintage scroll painting, zero dull antique gouache, zero plastic 3D bevel, zero muddy AI oil-paint smear, zero misspelled Latin letters or extra random text beyond the exact specified ribbon title, zero watermark, zero square corner fill outside the rounded vertical 2:3 collector card silhouette.';

const ICON_NEG_LOCK = 'Negative / Forbidden (Icon): Zero vintage scroll ink, zero dull antique gouache, zero flat cartoon vector, zero muddy AI oil smudge, zero plastic 3D stiffness, zero extra digits or malformed hands, zero text, zero numbers, zero letters, zero watermark, zero square corner fill, zero outer box or card border.';

const HUMANOID_NEG_LOCK = 'Negative / Forbidden (Humanoid QA Lock): Zero extra fingers, zero 6 fingers, zero 4 fingers, zero fused or melted fingers, zero malformed extra limbs, zero upward skyward-gazing pose with raised open hand, zero repeated sideways open-palm stock pose, zero vintage scroll painting, zero plastic 3D CGI stiffness, zero text, zero watermark, zero square box corner fill, zero baked card border.';

const BANNER_NEG_LOCK = 'Negative / Forbidden (16:9 Banner): Zero people or human figures in scene, zero distorted tiny silhouettes, zero text, zero letters, zero UI overlays, zero watermarks, zero vintage flat scroll ink, zero muddy AI oil smudge, zero plastic 3D CGI stiffness.';

const PROMPT_GROUPS = [
  {
    group: 'NHÓM A — 5 VẬT PHẨM & BIỂU TƯỢNG HỆ THỐNG (/use • /bet • /roll • /dungeon)',
    items: [
      {
        uid: 'unique_selector_card',
        title: '1. Thẻ Chọn Độc Nhất (Admin-Only • /use)',
        file: 'unique_selector_card (Luxury Collector Card 2:3 • #000000 • Emoji + CDN Preview)',
        usage: 'Vật phẩm đặc quyền Admin cấp qua FuyumiAdmin — mở bằng /use chọn 1/7 nhóm ra 100% Độc Nhất chưa có chủ',
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact sovereign artifact card style), fine colored lineart. Vertical 2:3 tarot collector card with matte obsidian-ivory body, intricate raised imperial-gold and platinum baroque filigree border, gothic pointed arch window revealing a deep cosmic twilight starfield ink-line celestial dragon-phoenix crest with ONE sharp diagonal prismatic rainbow holofoil refraction slash across the glass, and a crisp obsidian-black & gold scroll ribbon near the bottom bearing the EXACT clean uppercase Latin typography "UNIQUE SELECTOR" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
      {
        uid: 'pet_bond_card',
        title: '2. Thẻ Tâm Giao Linh Thú (+250đ Thiện Cảm • /bet Chip Shop)',
        file: 'pet_bond_card (Luxury Collector Card 2:3 • #000000 • Emoji + CDN Preview)',
        usage: 'Mua trong Shop Chip /bet (3.500 Chip, max 1/ngày) — dùng qua /use cộng +250đ Thiện Cảm không tính trần ngày',
        prompt: `AAA modern anime-xianxia Luxury Collector Card render (Honkai: Star Rail / Genshin Impact collector card style), fine colored lineart. Vertical 2:3 collector card with matte pearl-ivory and rose-gold body, ornate baroque imperial-gold and sakura-ruby filigree border, gothic arch window framing a luminous faceted rose-quartz lotus heart-crest entwined with twin warm golden spirit ribbons and ONE crisp diagonal rainbow holofoil refraction slash, plus a deep crimson-gold ribbon near the bottom bearing the EXACT clean uppercase Latin typography "SOUL BOND CARD" with zero typos. Centered floating vertical 2:3 card with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${CARD_NEG_LOCK}`,
      },
      {
        uid: 'bet_chip',
        title: '3. Đồng Chip Đấu Trường (/bet)',
        file: 'bet_chip (Discord Emoji & UI Icon • 1:1 • #000000)',
        usage: 'Đơn vị cược & đổi quà trong hệ thống Đấu Trường Bot 5 phút /bet',
        prompt: `AAA modern anime-xianxia game currency icon (Honkai: Star Rail / Genshin Impact item render style), fine colored lineart, an opulent octagonal obsidian-black and brushed imperial-gold cultivation arena token chip featuring an embossed swirling twin dragon-phoenix relief around a glowing faceted crimson-amber jade center gem, subtle gold stardust rim-lighting, bold silhouette readable at 64px Discord emoji size, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dark_hand_curse',
        title: '4. Tay Hắc Ám Ma Vật (/roll Anti-Spam)',
        file: 'dark_hand_curse (Discord Emoji & Button Icon • 1:1 • #000000)',
        usage: 'Triệu hồi khi spam /roll trong 3s (35% → 60%) & gắn lên nút đỏ [Đánh Bật Tay Hắc Ám!]',
        prompt: `AAA modern anime-xianxia dark spirit curse emblem (Honkai: Star Rail / Onmyoji 2025 style), fine colored lineart, a dramatic spectral obsidian-violet and crimson-glowing shadow claw hand emerging cleanly from a compact swirling void rift, anatomically accurate clawed hand with exactly five distinct well-proportioned sharp fingers/claws (thumb plus four fingers, zero extra digits), crisp crimson-magenta plasma rim-lighting around dark spirit smoke tapered smoothly inside an organic floating silhouette, readable at 64px, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dungeon_portal',
        title: '5. Huy Hiệu Cổng Bí Cảnh (/dungeon)',
        file: 'dungeon_portal (Discord Emoji & Hub Icon • 1:1 • #000000)',
        usage: 'Biểu tượng chính của hệ thống Bí Cảnh Thí Luyện 12 Tầng (/dungeon)',
        prompt: `AAA modern anime-xianxia game emblem icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, an ancient floating celestial sanctum portal ring crafted from carved azure jade and gilded bronze, housing a swirling luminous turquoise-amethyst vortex orbited by four tiny glowing rune crystal shards, crisp dual cyan-gold rim lighting, bold silhouette readable at 64px, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${ICON_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM B — 4 BIỂU TƯỢNG PHÒNG BÍ CẢNH (/dungeon Tầng 1–11)',
    items: [
      {
        uid: 'dungeon_chest_buff',
        title: '6. Bảo Rương Linh Tuyền (Rương LT + Buff & Hồi 15–25% HP)',
        file: 'dungeon_chest_buff (Discord Emoji & CDN Thumbnail • 1:1 • #000000)',
        usage: 'Hiển thị khi mở Rương Suối Linh — nguồn hồi HP & buff duy nhất trong /dungeon',
        prompt: `AAA modern anime-xianxia game item icon (Genshin Impact / Honkai: Star Rail style), fine colored lineart, an ornate half-open imperial-gold and white-jade treasure coffer overflowing with luminous turquoise healing spring mist, glowing cyan spirit droplets, and sparkling golden crystal shards, crisp bioluminescent cyan-gold rim lighting, centered floating isolated icon with 12% clean empty margin on all 4 sides on pure solid #000000 background, sharp at 64px. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dungeon_trap',
        title: '7. Cổ Trận Cạm Bẫy (Bẫy Debuff Lớn)',
        file: 'dungeon_trap (Discord Emoji & CDN Thumbnail • 1:1 • #000000)',
        usage: 'Hiển thị khi kích hoạt Cạm Bẫy Cổ Trận gây mất máu / debuff nặng trong /dungeon',
        prompt: `AAA modern anime-xianxia dark arcane trap icon (Honkai: Star Rail / Onmyoji 2025 style), fine colored lineart, a sharp floating circular cursed crimson-violet thorn formation seal bound with crossed obsidian spirit chains and crackling dark-scarlet warning sparks tapered cleanly into an organic medallion silhouette, high-contrast dual violet-crimson rim lighting, centered with 12% clean empty margin on all 4 sides on pure solid #000000 background, readable at 64px. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dungeon_miniboss_sigil',
        title: '8. Huyết Ấn Thủ Vệ (Cảnh Báo Mini-Boss)',
        file: 'dungeon_miniboss_sigil (Discord Emoji • 1:1 • #000000)',
        usage: 'Biểu tượng cảnh báo chạm trán Mini-Boss kiếm LT cao + Đá Sao/Khắc Ấn trong /dungeon',
        prompt: `AAA modern anime-xianxia combat war-crest icon (Honkai: Star Rail / Genshin Impact style), fine colored lineart, a fierce floating amber-crimson guardian crest featuring crossed glowing spirit sabers framed by gilded beast-fang filigree and swirling fiery spirit ribbons, sharp dual gold-crimson rim lighting, centered floating isolated emblem with 12% clean empty margin on all 4 sides on pure solid #000000 background, crisp at 64px. ${ICON_NEG_LOCK}`,
      },
      {
        uid: 'dungeon_merchant_npc',
        title: '9. Ẩn Sĩ Bí Cảnh [Nữ #1] (NPC LT Cao + Debuff Nhẹ)',
        file: 'dungeon_merchant_npc (Supabase WebP CDN + Emoji • 1:1 • #000000)',
        usage: 'Chân dung NPC Tiên Nữ Ẩn Sĩ xuất hiện trong các tầng kỳ ngộ /dungeon',
        prompt: `AAA modern anime-xianxia character portrait medallion (Honkai: Star Rail / Genshin Impact / Pixiv top artist style), fine colored lineart, expressive luminous jade eyes. Graceful young female xianxia hermit sage in flowing emerald-jade and ivory silk robes with delicate gold hairpin ornaments, serene slight three-quarter turn, calmly cradling a glowing lotus jade spirit lantern with BOTH hands at waist level (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic circular aura crest with 12% clean empty margin on all 4 sides on pure solid #000000 pitch-black background. ${HUMANOID_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM C — 7 MINI-BOSS & ĐẠI BOSS /dungeon (5 NỮ / 2 NAM • 7 TƯ THẾ RIÊNG • KHÓA 5 NGÓN)',
    items: [
      {
        uid: 'dg_miniboss_1',
        title: '10. Mini-Boss #1: Huyết Ảnh Kiếm Cơ [Nữ #2 • Hệ Hỏa/Ám]',
        file: 'dg_miniboss_1 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Mini-Boss tầng 3–11 trong /dungeon (WebP embed khi vào trận)',
        prompt: `AAA modern anime-xianxia SSR character splash crest (Honkai: Star Rail / Genshin Impact / Onmyoji 2025 style), fine colored lineart, crimson-gold eyes. Agile female dark-crimson and obsidian swordswoman in modern tailored xianxia battle attire mid-diagonal downward lunge slash, right hand gripping a glowing crimson-flame jian sword slicing through luminous scarlet petals while her left hand forms a crisp two-finger sword-seal behind her waist (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic crest medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_miniboss_2',
        title: '11. Mini-Boss #2: Băng Phách Cầm Sư [Nữ #3 • Hệ Thủy/Băng]',
        file: 'dg_miniboss_2 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Mini-Boss tầng 3–11 trong /dungeon (WebP embed khi vào trận)',
        prompt: `AAA modern anime-xianxia SSR character splash crest (Honkai: Star Rail / Genshin Impact style), fine colored lineart, serene icy-sapphire eyes. Elegant silver-haired female frost musician in translucent ice-blue and pearl-white layered xianxia gown, seated gracefully sideways atop a floating crescent frost-lotus, head tilted softly downward gazing at the glowing crystalline jade guqin across her lap as both hands delicately pluck luminous frost strings (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_miniboss_3',
        title: '12. Mini-Boss #3: Lôi Ngục Chiến Tướng [Nam #1 • Hệ Lôi/Kim]',
        file: 'dg_miniboss_3 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Mini-Boss tầng 3–11 trong /dungeon (WebP embed khi vào trận)',
        prompt: `AAA modern anime-xianxia SSR male warrior splash crest (Honkai: Star Rail / Genshin Impact style), fine colored lineart, sharp piercing amber-gold eyes. Commanding male thunder war-general in sleek obsidian-and-imperial-gold xianxia lamellar armor, crouched in a low forward-leaning combat stance staring fiercely straight ahead at the viewer, BOTH hands gripping the shaft of a crackling violet-gold lightning halberd planted firmly into floating storm stone (NO skyward gaze, NO raised open palm; anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_miniboss_4',
        title: '13. Mini-Boss #4: Mị Ảnh Hồ Cơ [Nữ #4 • Hệ Hư Không]',
        file: 'dg_miniboss_4 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Mini-Boss tầng 3–11 trong /dungeon (WebP embed khi vào trận)',
        prompt: `AAA modern anime-xianxia SSR kemonomimi splash crest (Honkai: Star Rail / Onmyoji 2025 / Pixiv top artist style), fine colored lineart, alluring violet-cyan fox eyes. Silver-blue fox-eared demi-human enchantress with three flowing translucent sapphire spirit-fox tails, poised in an elegant over-the-shoulder back-turn glance while holding a gilded pearl-jade folding fan partially across her lower cheek with one hand and resting the other lightly on her silk sash (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_boss_1',
        title: '14. Đại Boss T12 #1: Cửu U Ma Hậu — Dạ Lan [Nữ #5 • Hệ Ám/Luân Hồi]',
        file: 'dg_boss_1 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Đại Boss Tầng 12 trong /dungeon (UR sovereign splash)',
        prompt: `AAA modern anime-xianxia UR sovereign boss splash crest (Honkai: Star Rail / Genshin Impact / Onmyoji 2025 style), fine colored lineart, glowing amethyst eyes. Regal silver-haired dark empress wearing an obsidian-crystal crown and flowing midnight-purple and crimson imperial robes, hovering slightly angled in a dynamic twin-palm arcane strike launching violet samsara energy ribbons framed behind by a rotating gilded underworld halo ring (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_boss_2',
        title: '15. Đại Boss T12 #2: Thái Sơ Tinh Linh Đế — Lưu Ly [Nữ #6 • Hệ Quang/Hỗn Độn]',
        file: 'dg_boss_2 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Đại Boss Tầng 12 trong /dungeon (UR sovereign splash)',
        prompt: `AAA modern anime-xianxia UR celestial goddess boss splash crest (Honkai: Star Rail / Genshin Impact style), fine colored lineart, luminous prismatic gold-azure eyes. Ethereal celestial empress in iridescent pearl-white and starlight-sapphire silk robes levitating serenely forward, calmly holding a radiant golden-azure Sun-Moon Celestial Astral Ring cleanly with BOTH hands in front of her chest, subtle starry wings and stardust mist (anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
      {
        uid: 'dg_boss_3',
        title: '16. Đại Boss T12 #3: Hỗn Độn Cổ Long Tôn — Huyền Thương [Nam #2 • Hệ Hỗn Độn]',
        file: 'dg_boss_3 (Supabase WebP CDN + App Emoji • 1:1 • #000000)',
        usage: 'Đại Boss Tầng 12 trong /dungeon (UR sovereign splash)',
        prompt: `AAA modern anime-xianxia UR male dragon sovereign boss splash crest (Honkai: Star Rail / Genshin Impact style), fine colored lineart, intense golden vertical-slit dragon eyes. Imperial black-haired dragon-horned male sovereign in flowing black-and-gold brocade dragon robes with a luminous translucent golden chaos dragon spirit coiled majestically behind his shoulders, calm heroic side-profile stance unsheathing a heavy gilded chaos greatsword horizontally across his waist (right hand gripping sword hilt, left hand holding ornate scabbard; NO skyward gaze, NO raised open palm; anatomically accurate hands with exactly five well-proportioned natural fingers per hand). Self-contained floating organic medallion with 12% clean empty margin on all 4 sides on pure solid #000000 background. ${HUMANOID_NEG_LOCK}`,
      },
    ],
  },
  {
    group: 'NHÓM D — 4 BANNER MINH HOẠ 16:9 WEBP CDN (0% TẢI RENDER)',
    items: [
      {
        uid: 'banner_bet_arena',
        title: '17. Banner Đấu Trường /bet (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_bet_arena.webp (16:9 • Supabase Public CDN)',
        usage: 'Ảnh header embed cho lệnh /bet Đấu Trường Bot 5 Phút',
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Honkai: Star Rail / Genshin Impact background splash art style), fine colored lineart, rich twilight purple-indigo sky. Grand floating xianxia spirit-beast colosseum featuring twin luminous white-jade and obsidian dueling platforms facing each other across a glowing golden formation bridge, surrounded by warm amber floating lanterns, swirling violet-gold spirit barriers, and crisp glowing stardust particles. Pure architectural environment only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
      {
        uid: 'banner_dungeon_hall',
        title: '18. Banner Sảnh Bí Cảnh /dungeon (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_dungeon_hall.webp (16:9 • Supabase Public CDN)',
        usage: 'Ảnh header embed cho sảnh vào & chọn ngã rẽ /dungeon 12 tầng',
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Genshin Impact / Honkai: Star Rail sanctum domain style), fine colored lineart. Monumental ancient celestial sanctum crossroads inside a crystalline cavern, showcasing three towering carved jade stone archways side by side — left archway glowing serene emerald-turquoise mist, center archway burning bright crimson-gold guardian embers, right archway pulsing mysterious amethyst-violet arcane runes — floating stone steps and gentle stardust rays. Pure architectural environment only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
      {
        uid: 'banner_use_vault',
        title: '19. Banner Bảo Khố Vật Phẩm /use (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_use_vault.webp (16:9 • Supabase Public CDN)',
        usage: 'Ảnh header embed cho kho dùng vật phẩm tiêu hao & mở thẻ /use',
        prompt: `AAA modern anime-xianxia wide 16:9 still-life illustration (Genshin Impact / Honkai: Star Rail treasure chamber style), fine colored lineart. Ornate carved dark-mahogany and imperial-gold cultivation treasure table inside a serene starry pavilion, neatly displaying glowing crystal luck elixirs in faceted glass vials, gilded collector tarot cards, rolled golden jade talisman scrolls, and luminous spirit pills radiating soft warm amber-cyan rim lighting. Pure still-life only, zero people, zero text. ${BANNER_NEG_LOCK}`,
      },
      {
        uid: 'banner_autofarm_garden',
        title: '20. Banner Tiên Viên Tự Động /autofarm (16:9 WebP CDN)',
        file: 'assets/cdn_webp/banner_autofarm_garden.webp (16:9 • Supabase Public CDN)',
        usage: 'Ảnh header embed cho lệnh cài đặt Tự Trồng Lại /autofarm',
        prompt: `AAA modern anime-xianxia wide 16:9 environment illustration (Genshin Impact Serenitea Pot / Honkai: Star Rail dawn sanctuary style), fine colored lineart. Enchanted terraced spirit-herb garden and beast incubator pavilion at golden sunrise, where levitating translucent cyan spirit-spring streams automatically water glowing emerald-jade herbs and iridescent lotus sprouts beside crystal-domed spirit-egg nests floating above carved stone pedestals, soft morning mist and golden sunbeams. Pure landscape only, zero people, zero text. ${BANNER_NEG_LOCK}`,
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
  @page { size: A4; margin: 11mm 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Arial, sans-serif;
    background: #0b0714;
    color: #f3e8ff;
    margin: 0;
    padding: 0;
    font-size: 10.2px;
    line-height: 1.42;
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
    font-size: 16.5px;
    color: #fef08a;
    letter-spacing: 0.25px;
  }
  .header p { margin: 0; color: #fce7f3; font-size: 10.6px; }
  .rules-box {
    background: #140f24;
    border: 1px solid #f59e0b;
    border-radius: 8px;
    padding: 9px 12px;
    margin-bottom: 12px;
  }
  .rules-box h2 {
    margin: 0 0 5px 0;
    font-size: 11.8px;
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
    font-size: 9.2px;
  }
  .neg-locks div { margin: 2px 0; }
  .group { margin-bottom: 12px; }
  .group h2 {
    margin: 8px 0 6px 0;
    padding: 5px 10px;
    background: linear-gradient(90deg, rgba(236,72,153,0.28), rgba(168,85,247,0.12));
    border-left: 4px solid #ec4899;
    color: #fbcfe8;
    font-size: 12.2px;
    page-break-after: avoid;
  }
  .card {
    background: #161128;
    border: 1px solid #4c1d95;
    border-radius: 8px;
    padding: 8px 10px;
    margin-bottom: 7.5px;
    page-break-inside: avoid;
  }
  .title { font-weight: 700; font-size: 11.6px; color: #fcd34d; margin-bottom: 2px; }
  .meta { font-size: 9.6px; color: #cbd5e1; margin-bottom: 2px; }
  .stats { font-size: 9.6px; color: #67e8f9; margin-bottom: 5px; }
  code { background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 4px; color: #f5d0fe; }
  .prompt-box {
    background: #090612;
    border: 1px solid rgba(255,255,255,0.14);
    border-radius: 6px;
    padding: 6px 8px;
    font-family: Consolas, "Courier New", monospace;
    font-size: 9px;
    line-height: 1.36;
    color: #e2e8f0;
  }
  .footer { text-align: center; font-size: 9px; color: #94a3b8; margin-top: 8px; }
</style>
</head>
<body>
  <div class="header">
    <h1>${esc(docTitle)}</h1>
    <p>${esc(subtitle)}</p>
  </div>
  <div class="rules-box">
    <h2>QUY CHUẨN MỸ THUẬT VER 1.9 (HANDOFF SECTION 0G.1–0G.9)</h2>
    ${rulesHtml}
    <div class="neg-locks">
      <div><strong>CARD NEGATIVE:</strong> ${esc(CARD_NEG_LOCK)}</div>
      <div><strong>ICON NEGATIVE:</strong> ${esc(ICON_NEG_LOCK)}</div>
      <div><strong>HUMANOID QA LOCK:</strong> ${esc(HUMANOID_NEG_LOCK)}</div>
      <div><strong>BANNER 16:9 NEGATIVE:</strong> ${esc(BANNER_NEG_LOCK)}</div>
    </div>
  </div>
  ${sectionsHtml}
  <div class="footer">SuMi Family Ver 1.9 &bull; 20 Assets Master Prompt Roster &bull; Chuẩn AAA Tu Tiên Hiện Đại 0G &bull; 0 trùng custom_emojis.json</div>
</body>
</html>`;
}

async function renderPdf(htmlContent, baseFilename) {
  const tmpHtml = path.join(TMP_DIR, `${baseFilename}.html`);
  const handoffPdf = path.join(HANDOFF_DOCS_DIR, `${baseFilename}.pdf`);
  const artifactPdf = path.join(ARTIFACT_DIR, `${baseFilename}.pdf`);

  await fs.promises.writeFile(tmpHtml, htmlContent, 'utf8');
  const edgeExe = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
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
  console.log(`[generate_v1_9_prompts_pdf] Exported ${baseFilename}.pdf (${(buf.length / 1024).toFixed(1)} KB) -> handoff_docs & artifacts`);
}

async function main() {
  const existingEmojis = JSON.parse(await fs.promises.readFile(EMOJIS_PATH, 'utf8'));
  const allIds = PROMPT_GROUPS.flatMap((g) => g.items.map((i) => i.uid));
  const uniqueIds = new Set(allIds);
  if (uniqueIds.size !== allIds.length) {
    throw new Error(`Duplicate UID inside PROMPT_GROUPS (${allIds.length} vs ${uniqueIds.size})`);
  }
  const collisions = allIds.filter((id) => Object.hasOwn(existingEmojis, id));
  if (collisions.length > 0) {
    throw new Error(`Emoji key collision detected with custom_emojis.json: ${collisions.join(', ')}`);
  }
  console.log(`[generate_v1_9_prompts_pdf] Verified 0 collisions (${allIds.length} assets vs ${Object.keys(existingEmojis).length} existing emojis).`);

  await fs.promises.mkdir(TMP_DIR, { recursive: true });
  await fs.promises.mkdir(HANDOFF_DOCS_DIR, { recursive: true });
  await fs.promises.mkdir(ARTIFACT_DIR, { recursive: true });

  const html = buildHtml({
    docTitle: 'SuMi Family Ver 1.9 — Bộ Prompt Duy Nhất 20 Ảnh Chính Thức (AAA Tu Tiên Hiện Đại)',
    subtitle: '5 Vật phẩm/Biểu tượng (/use, /bet, /roll, /dungeon) + 4 Phòng /dungeon + 7 Mini-Boss & Đại Boss (6 Nữ / 2 Nam) + 4 Banner 16:9 WebP CDN • 0 trùng 1.042 Emojis',
    rules: [
      { code: 'Rule 0G.1 & 0G.4 (AAA + Cách Ly #000000)', detail: 'Honkai: Star Rail / Genshin Impact / Onmyoji 2025, fine colored lineart, rim-lighting cao cấp, chừa ít nhất 12% lề trống ở cả 4 cạnh trên nền #000000 (0 chạm khung vuông).' },
      { code: 'Rule 0G.5 (Thẻ 2:3 Baroque)', detail: 'Chỉ Thẻ #1 (UNIQUE SELECTOR) & Thẻ #2 (SOUL BOND CARD) giữ khung thẻ dọc 2:3, holofoil cầu vồng chéo & chữ Latin chuẩn trên ruy-băng.' },
      { code: 'Rule 0G.8 (70/30 Nữ-Nam • Không Lặp Pose • Khóa 5 Ngón)', detail: '8 nhân vật người gồm 6 Nữ / 2 Nam (75%/25%), mỗi nhân vật 1 tư thế hành động/tĩnh riêng (cấm nam ngửa mặt giơ tay & cấm lặp pose xòe tay), khóa anatomically accurate hands with exactly 5 fingers per hand.' },
      { code: 'Rule 0G.9 (Render-Light CDN)', detail: 'Toàn bộ 20 ảnh nén WebP lên Supabase Storage CDN + Discord App Emojis, 0% tải RAM/CPU Render.' },
    ],
    groups: PROMPT_GROUPS,
  });

  await renderPdf(html, 'SuMi_Ver_1_9_Master_Art_Prompts');
}

main().catch((err) => {
  console.error('[generate_v1_9_prompts_pdf] FAILED:', err);
  process.exit(1);
});
