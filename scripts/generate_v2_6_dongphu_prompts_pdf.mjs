/**
 * scripts/generate_v2_6_dongphu_prompts_pdf.mjs
 *
 * Master Art Prompt Pack Generator (PDF + JSON) for SuMi Ver 2.6 — Động Phủ Tiên Khí (/dongphu) & Thú Triều (/thutrieu):
 *  - Exact 36 100%-From-Scratch Xianxia Art Prompts matching V26_PLACEHOLDER_EMOJI_FALLBACKS 1-to-1 verbatim:
 *      * Group A (6): Linh Dược Động Phủ (`potion_dp_*` -> `assets/items/<uid>.webp`)
 *      * Group B (8): Ấn Ký Động Phủ Tiên Khí (`dp_1_thanh_van` .. `dp_8_thai_hu` -> `assets/dong_phu/<uid>.webp`)
 *      * Group C (16): Tiểu Ấu Linh Sổ Ấu Linh (`au_linh_01` .. `au_linh_16` -> `assets/au_linh/<uid>.webp`, 0 pointed Elf ears!)
 *      * Group D (6): Biểu Tượng Hệ Thống `/thutrieu` & `/dongphu` (`assets/badges/<uid>.webp`, optional seamless GIF Start Frame = End Frame!)
 *  - Validates 0 duplicate UIDs, 0 collisions with existing `src/config/custom_emojis.json`, and `^[a-z0-9_]{2,32}$`.
 *  - Exports identical JSON + clean A4 headless Edge/Chrome PDF copies strictly to:
 *      * `scratch/Ver2_6_DongPhu_Art_Prompt_Pack/SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.{json,pdf}`
 *      * `scratch/handoff_docs/SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.{json,pdf}`
 *    (0 loose files in root `scratch/`, 0 untracked temp files in git worktree).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  DONG_PHU_POTION_BY_ID,
  DONG_PHU_BY_ID,
  AU_LINH_BY_ID,
  V26_PLACEHOLDER_EMOJI_FALLBACKS,
} from '../src/data/v26DongPhuCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const CUSTOM_EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

export const PACK_BASENAME = 'SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts';

export const V26_PROMPT_PACK_OUTPUT_PATHS = Object.freeze({
  packDir: path.join(SCRATCH_ROOT, 'Ver2_6_DongPhu_Art_Prompt_Pack'),
  handoffDir: path.join(SCRATCH_ROOT, 'handoff_docs'),
  packJsonPath: path.join(SCRATCH_ROOT, 'Ver2_6_DongPhu_Art_Prompt_Pack', `${PACK_BASENAME}.json`),
  packPdfPath: path.join(SCRATCH_ROOT, 'Ver2_6_DongPhu_Art_Prompt_Pack', `${PACK_BASENAME}.pdf`),
  handoffJsonPath: path.join(SCRATCH_ROOT, 'handoff_docs', `${PACK_BASENAME}.json`),
  handoffPdfPath: path.join(SCRATCH_ROOT, 'handoff_docs', `${PACK_BASENAME}.pdf`),
});

export const V26_EMOJI_VAULT_GUILDS = Object.freeze([
  Object.freeze({ order: 1, id: '1579920597146927127', name: 'Vault Emoji #1', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 2, id: '1579920964022440039', name: 'Vault Emoji #2', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 3, id: '1579921459680383099', name: 'Vault Emoji #3', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 4, id: '1580090823150796894', name: 'Emoji Vault #4', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 5, id: '1580261924652978308', name: 'Emoji Vault #5', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 6, id: '1580262222821855535', name: 'Emoji Vault #6', staticLimit: 50, animatedLimit: 50 }),
]);

const PRIMARY_VAULT = V26_EMOJI_VAULT_GUILDS[0];
const PRIMARY_VAULT_LABEL = `${PRIMARY_VAULT.name} (${PRIMARY_VAULT.id}) • Auto-Spillover #2..#6`;

const STD_CANVAS_SPEC =
  '1254×1254 RGBA WebP (~0.76 max fill = 953px centered on pure #000000, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128KB)';
const BADGE_CANVAS_SPEC =
  '1254×1254 RGBA WebP (~0.76 max fill = 953px centered on pure #000000) + 128×128 Vault Emoji PNG (<128KB) / Optional Seamless GIF (<256KB)';

const STYLE_PREFIX_ITEM =
  '100% from-scratch AAA modern high-fantasy Xianxia game item icon illustration (Honkai: Star Rail / Genshin Impact / Onmyoji 2025 luminous cel-plus-painterly rendering, fine colored lineart matched to local hues, sculpted metallic filigree, internal crystal refraction, high-contrast rim lighting readable at 128x128 and 64px Discord emoji scale). Single centered floating isolated object (~74-76% max fill / ~953px centered on 1254x1254 square canvas, >= 12% completely empty pure solid #000000 pitch-black margin on all 4 sides for clean exterior flood-cutout, crisp non-muddy silhouette edge). Zero text, zero letters, zero numbers, zero watermark, zero square card frame.';

const STYLE_PREFIX_CREST =
  '100% from-scratch AAA modern high-fantasy Xianxia cultivation sanctuary emblem crest (Honkai: Star Rail / Genshin Impact sovereign domain crest style, fine luminous colored lineart, layered carved jade and forged gold architectural relief, rich internal elemental glow, bold silhouette readable at 128x128 and 64px Discord emoji scale). Single centered floating isolated sanctuary emblem (~74-76% max fill / ~953px centered on 1254x1254 square canvas, >= 12% completely empty pure solid #000000 pitch-black margin on all 4 sides for clean exterior flood-cutout, zero smoke bleed to canvas edges). Zero text, zero letters, zero numbers, zero watermark, zero rectangular border.';

const STYLE_PREFIX_HATCHLING =
  '100% from-scratch AAA modern high-fantasy Xianxia sacred baby spirit-beast hatchling mascot illustration (Honkai: Star Rail / Onmyoji 2025 luminous cel-plus-painterly creature art, fine colored lineart, expressive luminous eyes, soft tactile fur/feathers/jade-scales, crisp high-contrast rim lighting readable at 128x128 and 64px Discord emoji scale). Pure non-humanoid sacred baby animal/spirit-beast form ONLY (STRICTLY ZERO pointed Elf ears, ZERO human ears, ZERO humanoid face or human hands/body). Single adorable full-body baby spirit beast centered on a pure solid #000000 pitch-black background (~74-76% max fill / ~953px centered on 1254x1254 square canvas, >= 12% completely empty #000000 margin on all 4 sides, crisp silhouette edge). Zero text, zero watermark, zero UI frame.';

const STYLE_PREFIX_BADGE =
  '100% from-scratch AAA modern high-fantasy Xianxia game mode heraldic badge icon (Honkai: Star Rail / Genshin Impact sovereign UI crest style, fine luminous colored lineart, high-contrast sculpted metallic and crystalline focal forms, bold unmistakable silhouette readable at 128x128 and 32px-64px Discord inline emoji scale). Centered floating isolated emblem (~74-76% max fill / ~953px centered on 1254x1254 square canvas, >= 12% completely empty pure solid #000000 pitch-black margin on all 4 sides for clean exterior flood-cutout, zero edge glow bleed). Zero text, zero letters, zero numbers, zero watermark, zero square box frame.';

const NEG_LOCK_POTION =
  'Negative / Forbidden (Linh Dược Icon): Zero text, zero letters, zero numbers, zero Chinese/Latin labels, zero watermark, zero square card border, zero table/shelf background props, zero human hands holding the bottle, zero muddy grey smoke touching canvas edges, zero flat 2D vector clip-art, zero vintage dull scroll ink, zero plastic 3D CGI render.';

const NEG_LOCK_CREST =
  'Negative / Forbidden (Động Phủ Sanctuary Crest): Zero text, zero calligraphy characters, zero numbers, zero watermark, zero full rectangular landscape crop, zero people or human figures, zero muddy background haze bleeding to the 4 outer corners, zero flat cartoon vector, zero dull antique wash, zero square frame border.';

const NEG_LOCK_HATCHLING =
  'Negative / Forbidden (Tiểu Ấu Linh Beast Hatchling): STRICTLY ZERO pointed elf ears, zero long horizontal elf ears, zero human ears, zero humanoid kemonomimi girl/boy body, zero human face, zero human hands or fingers, zero extra limbs or deformed paws, zero collar nametag text, zero letters, zero watermark, zero muddy grey smog halo, zero cropped tail/ears/wings, zero square card border.';

const NEG_LOCK_BADGE =
  'Negative / Forbidden (System Badge / Optional GIF): Zero text, zero letters, zero numbers, zero UI button chrome, zero square card border, zero watermark, zero human characters, zero outer glow/particles touching canvas edges, zero muddy dark-grey backdrop (exterior must remain pure solid #000000 for clean alpha cutout).';

function makePotionItem(order, uid, visualSubject) {
  const pot = DONG_PHU_POTION_BY_ID[uid];
  if (!pot) {
    throw new Error(`Missing DONG_PHU_POTION_BY_ID entry for '${uid}'`);
  }
  return {
    index: order,
    id: uid,
    uid,
    emoji_key: uid,
    name_vi: pot.name,
    group_code: 'A',
    category: 'Nhóm A — 6 Linh Dược Động Phủ (/shop Tab 8 & /use)',
    sub_category: 'dong_phu_potion',
    element: 'Linh Dược Tịnh Mạch',
    rarity: pot.rarity,
    target_rel_path: `assets/items/${uid}.webp`,
    target_asset_path: `assets/items/${uid}.webp`,
    placeholder_fallback_emoji: V26_PLACEHOLDER_EMOJI_FALLBACKS[uid],
    target_vault_guild_id: PRIMARY_VAULT.id,
    target_vault_label: PRIMARY_VAULT_LABEL,
    dimensions: STD_CANVAS_SPEC,
    supports_animated_gif: false,
    usage_vi: `Tab 8 Linh Dược (/shop • ${pot.price} LT • tối đa ${pot.daily_limit}/ngày), /use & menu Linh Dược /dongphu — ${pot.effect_desc}`,
    prompt_en: `${STYLE_PREFIX_ITEM} SUBJECT (${pot.name} — ${uid}): ${visualSubject}`,
    negative_lock: NEG_LOCK_POTION,
    gif_loop_prompt_note: null,
  };
}

function makeChamberItem(order, uid, visualSubject) {
  const ch = DONG_PHU_BY_ID[uid];
  if (!ch) {
    throw new Error(`Missing DONG_PHU_BY_ID entry for '${uid}'`);
  }
  const elemLabel = ch.elements.join(' • ');
  return {
    index: order,
    id: uid,
    uid,
    emoji_key: uid,
    name_vi: ch.name,
    group_code: 'B',
    category: 'Nhóm B — 8 Ấn Ký Động Phủ Tiên Khí (/dongphu)',
    sub_category: 'dong_phu_chamber_crest',
    element: elemLabel,
    rarity: ch.group === 'short' ? 'Tốc Tu (0–8h: 420 LT/h)' : 'Bế Quan (>8h: 400 LT/h)',
    target_rel_path: `assets/dong_phu/${uid}.webp`,
    target_asset_path: `assets/dong_phu/${uid}.webp`,
    placeholder_fallback_emoji: V26_PLACEHOLDER_EMOJI_FALLBACKS[uid],
    target_vault_guild_id: PRIMARY_VAULT.id,
    target_vault_label: PRIMARY_VAULT_LABEL,
    dimensions: STD_CANVAS_SPEC,
    supports_animated_gif: false,
    usage_vi: `Ấn ký đại diện phòng Voice Tu Luyện « ${ch.name} » (${elemLabel} • ${ch.groupLabel}) trên Hub /dongphu, Kỳ Ngộ Linh Triều & Web Wiki`,
    prompt_en: `${STYLE_PREFIX_CREST} SUBJECT (${ch.name} — ${elemLabel} Cultivation Sanctuary Crest, ${uid}): ${visualSubject}`,
    negative_lock: NEG_LOCK_CREST,
    gif_loop_prompt_note: null,
  };
}

function makeAuLinhItem(order, uid, visualSubject) {
  const sp = AU_LINH_BY_ID[uid];
  if (!sp) {
    throw new Error(`Missing AU_LINH_BY_ID entry for '${uid}'`);
  }
  return {
    index: order,
    id: uid,
    uid,
    emoji_key: uid,
    name_vi: sp.name,
    group_code: 'C',
    category: 'Nhóm C — 16 Tiểu Ấu Linh Sổ Ấu Linh (/thutrieu Ấp Trứng)',
    sub_category: 'au_linh_hatchling',
    element: sp.element,
    rarity: 'Sổ Ấu Linh (+0.5% LT Động Phủ)',
    target_rel_path: `assets/au_linh/${uid}.webp`,
    target_asset_path: `assets/au_linh/${uid}.webp`,
    placeholder_fallback_emoji: V26_PLACEHOLDER_EMOJI_FALLBACKS[uid],
    target_vault_guild_id: PRIMARY_VAULT.id,
    target_vault_label: PRIMARY_VAULT_LABEL,
    dimensions: STD_CANVAS_SPEC,
    supports_animated_gif: false,
    usage_vi: `Sổ Ấu Linh 16 Loài (Hệ ${sp.element}) mở khóa từ Ấp Trứng Ấu Linh (/thutrieu) — cộng vĩnh viễn +0.5% tốc độ Linh Thạch /dongphu (trần +5.0%)`,
    prompt_en: `${STYLE_PREFIX_HATCHLING} SUBJECT (${sp.name} — Element ${sp.element}, ${uid}): ${visualSubject} Authentic pure baby beast anatomy only — STRICTLY ZERO pointed Elf ears and ZERO humanoid traits.`,
    negative_lock: NEG_LOCK_HATCHLING,
    gif_loop_prompt_note: null,
  };
}

function makeSystemBadgeItem(order, uid, { nameVi, element, rarity, usageVi, visualSubject, gifLoopNote }) {
  return {
    index: order,
    id: uid,
    uid,
    emoji_key: uid,
    name_vi: nameVi,
    group_code: 'D',
    category: 'Nhóm D — 6 Biểu Tượng Hệ Thống /thutrieu & /dongphu (Hỗ Trợ GIF Loop)',
    sub_category: 'system_badge',
    element,
    rarity,
    target_rel_path: `assets/badges/${uid}.webp`,
    target_asset_path: `assets/badges/${uid}.webp`,
    placeholder_fallback_emoji: V26_PLACEHOLDER_EMOJI_FALLBACKS[uid],
    target_vault_guild_id: PRIMARY_VAULT.id,
    target_vault_label: PRIMARY_VAULT_LABEL,
    dimensions: BADGE_CANVAS_SPEC,
    supports_animated_gif: true,
    usage_vi: usageVi,
    prompt_en: `${STYLE_PREFIX_BADGE} SUBJECT (${nameVi} — ${uid}): ${visualSubject}`,
    negative_lock: NEG_LOCK_BADGE,
    gif_loop_prompt_note: gifLoopNote,
  };
}

export const V26_ART_PROMPT_GROUPS = Object.freeze([
  Object.freeze({
    code: 'A',
    title: 'NHÓM A — 6 LINH DƯỢC ĐỘNG PHỦ (potion_dp_* • assets/items/<uid>.webp • 1254×1254 + 128×128 VAULT EMOJI)',
    items: Object.freeze([
      makePotionItem(
        1,
        'potion_dp_calm_minor',
        'An elegant translucent celadon-jade porcelain apothecary sachet-flask stoppered with a carved white-jade lotus cork and braided mint-silk cord, swirling inside with soothing cool emerald-cyan calming herbal powder and delicate floating mint-jade spirit motes, crisp turquoise-jade rim lighting.',
      ),
      makePotionItem(
        2,
        'potion_dp_calm_major',
        'A museum-grade faceted aquamarine-and-moonstone celestial dew Amphora bottle wrapped in sculpted silver-gold lotus-petal filigree, filled with radiant sapphire-turquoise nectar dew glowing from a suspended crystalline water-lotus core, tiny purifying silver dew sparkles orbiting the neck.',
      ),
      makePotionItem(
        3,
        'potion_dp_nirvana',
        'An imperial nine-ringed golden-obsidian alchemy reliquary chalice cradling a levitating radiant golden-violet Nirvana soul-stabilizing elixir pill surrounded by two slender interlocking golden bagua halo rings and serene lotus-flame aurora wisps, supreme mythic luster.',
      ),
      makePotionItem(
        4,
        'potion_dp_slow_aura',
        'A serene hourglass-curved white-jade and burnished-bronze spirit flask encircled by a gentle orbiting teal-and-gold cyclical meridian ribbon, filled with luminous calm jade-amber essence and suspended slow-drifting golden sand-starlight droplets symbolizing tranquil meridian flow.',
      ),
      makePotionItem(
        5,
        'potion_dp_meridian_shield',
        'A sacred hexagonal crystal-gold elixir phial encased within floating translucent golden tortoiseshell-and-lotus protective barrier plates, glowing brightly inside with warm amber-jade guardian essence and a miniature radiant shield-heart core.',
      ),
      makePotionItem(
        6,
        'potion_dp_overdrive',
        'A dynamic crimson-gold dragon-furnace alchemy vial with sculpted winged flame-gold shoulders and a glowing ruby stopper, surging inside with incandescent molten-gold and scarlet-crimson spirit-qi vortex spirals and ascending golden lightning-ember sparks.',
      ),
    ]),
  }),

  Object.freeze({
    code: 'B',
    title: 'NHÓM B — 8 ẤN KÝ ĐỘNG PHỦ TIÊN KHÍ (dp_1..dp_8 • assets/dong_phu/<uid>.webp • 1254×1254 + 128×128 VAULT EMOJI)',
    items: Object.freeze([
      makeChamberItem(
        7,
        'dp_1_thanh_van',
        'Ornate circular-diamond Mộc • Thủy sanctuary crest carved from translucent emerald celadon jade and silver-gold filigree, depicting a floating misty azure spirit-spring waterfall pouring into a blooming jade lotus basin framed by curved willow-leaf jade boughs and swirling cyan cloud ribbons.',
      ),
      makeChamberItem(
        8,
        'dp_2_than_nong',
        'Rich Mộc • Thổ herbal valley sanctuary crest forged in warm imperial topaz-gold and living vibrant jade, showcasing a sacred terraced medicine cauldron-pavilion flanked by glowing golden-ear spirit grain stalks, luminous ginseng-leaf sprouts, and amber earth-vein crystal roots.',
      ),
      makeChamberItem(
        9,
        'dp_3_tu_tieu',
        'Majestic Lôi • Kim celestial thunder-pool crest crafted from burnished platinum-gold and violet-amethyst thunder-jade, centering a sacred lightning-struck sword-forging chalice-pool crackling with crisp electric-violet and white-gold thunder arcs framed by sharp metallic blade-wings.',
      ),
      makeChamberItem(
        10,
        'dp_4_luu_ly',
        'Luminous Quang • Hư Không starlight observatory crest sculpted in iridescent sapphire-glaze crystal and champagne gold, featuring an elevated celestial astrolabe pavilion above a swirling indigo-cyan nebula river speckled with diamond star-constellations and prismatic light rays.',
      ),
      makeChamberItem(
        11,
        'dp_5_xich_diem',
        'Powerful Hỏa • Thổ earth-core alchemy cavern crest forged from dark volcanic basalt-obsidian, molten bronze-gold, and ruby magma crystal, centering a blazing crimson-gold pill-fire furnace archway over glowing lava-vein geodes and rising phoenix-flame filigree.',
      ),
      makeChamberItem(
        12,
        'dp_6_huyen_bang',
        'Regal Thủy • Quang glacial pagoda palace crest sculpted from diamond-clear arctic ice crystal, pale sapphire, and silver-gold filigree, centering a multi-tiered frost-spire sanctuary radiating pristine aurora-cyan halo facets and symmetrical crystalline snowflake wings.',
      ),
      makeChamberItem(
        13,
        'dp_7_u_minh',
        'Mystical Ám • Hỏa blood-moon abyss sanctuary crest wrought in dark obsidian-silver and crimson-garnet gold, featuring a dramatic glowing scarlet crescent-full blood moon suspended above jagged shadow-jade ravine peaks and curling violet-crimson ghost-fire wisps.',
      ),
      makeChamberItem(
        14,
        'dp_8_thai_hu',
        'Supreme Hư Không • Ám • Hỗn Độn primordial void temple crest forged in cosmic obsidian, iridescent platinum-gold, and deep violet-magenta singularity crystal, centering a floating grand Thái Hư palace silhouette inside dual intersecting golden-void dimensional rings and swirling primordial galaxy stardust.',
      ),
    ]),
  }),

  Object.freeze({
    code: 'C',
    title: 'NHÓM C — 16 TIỂU ẤU LINH SỔ ẤU LINH (au_linh_01..16 • assets/au_linh/<uid>.webp • 0 POINTED ELF EARS!)',
    items: Object.freeze([
      makeAuLinhItem(
        15,
        'au_linh_01',
        'Chubby adorable baby White Tiger cub (Ấu Linh Bạch Hổ Con — Kim) with fluffy snow-white fur, pale champagne-gold tiger stripes, rounded fuzzy tiger cub ears, bright sky-amber eyes, and tiny pink paw pads, playfully biting a miniature glowing silver-gold sword-qi talisman charm.',
      ),
      makeAuLinhItem(
        16,
        'au_linh_02',
        'Plump noble baby Golden-Winged Peng / Roc fledgling chick (Ấu Linh Kim Sí Chim Non — Kim) with gleaming sun-gold and ivory downy feathers, a tiny crown-tuft of three golden crest plumes on its head, bright amber bird eyes, and spread miniature metallic-gold wingtips sparkling with sword-light motes.',
      ),
      makeAuLinhItem(
        17,
        'au_linh_03',
        'Sweet baby Celadon-Jade Spirit Fawn (Ấu Linh Thanh Lộc Non — Mộc) with soft mint-emerald and cream spotted coat, natural rounded fawn deer ears, tiny translucent jade budding antlers sprouting two glowing spring leaves, and a gentle emerald-dew collar bell, seated gracefully.',
      ),
      makeAuLinhItem(
        18,
        'au_linh_04',
        'Fluffy baby Peach-Blossom Spirit Fox kit (Ấu Linh Đào Hoa Hồ — Mộc) with soft cream-pink and rose-peach fur, large fluffy triangular upright fox ears with white inner fluff, big sparkling emerald-jade eyes, and a plump fluffy fox tail dusted with glowing pink peach-blossom petals and fresh green leaves.',
      ),
      makeAuLinhItem(
        19,
        'au_linh_05',
        'Adorable baby Mystic Azure-Jade Spirit Turtle hatchling (Ấu Linh Huyền Quy Nhỏ — Thủy) with smooth seafoam-blue skin, big gentle sapphire eyes, and an ornate translucent aquamarine-and-silver hexagonal jade carapace carrying a floating luminous celestial spring-water droplet above its back.',
      ),
      makeAuLinhItem(
        20,
        'au_linh_06',
        'Cuddly baby Frost-Jade Snow Rabbit (Ấu Linh Băng Tuyết Thỏ — Thủy) with plush pearl-white and pale ice-blue fur, long soft upright bunny ears tipped with frost shimmer, bright ruby-ice eyes, happily hugging a glowing faceted turquoise-crystal snowflake between its tiny furry paws.',
      ),
      makeAuLinhItem(
        21,
        'au_linh_07',
        'Radiant baby Vermilion Phoenix chick (Ấu Linh Chu Tước Non — Hỏa) with fluffy scarlet-crimson and warm tangerine-gold plumage, three curled flame-crest head feathers, bright golden eyes, and trailing miniature warm pill-fire tail ribbons glowing with gentle golden embers.',
      ),
      makeAuLinhItem(
        22,
        'au_linh_08',
        'Proud baby Crimson-Flame Lion cub (Ấu Linh Xích Viêm Sư — Hỏa) with warm russet-red fur, rounded fuzzy lion cub ears, a puff of luminous golden-orange flame-cloud mane around its neck, a golden forehead flame mark, and a tufted tail flickering with bright ruby sparks.',
      ),
      makeAuLinhItem(
        23,
        'au_linh_09',
        'Auspicious baby Imperial Yellow-Jade Qilin hatchling (Ấu Linh Hoàng Ngọc Lân — Thổ) with luminous warm topaz-gold scales and cream cloud-fur tufts, a tiny smooth amber-jade central horn bud, deer-like Qilin hooves, and floating golden earth-crystal motes swirling gently around its shoulders.',
      ),
      makeAuLinhItem(
        24,
        'au_linh_10',
        'Gentle chubby baby Mountain-Jade Bear cub (Ấu Linh Sơn Nhạc Hùng — Thổ) with warm bronze-brown and amber-stone fur, round fluffy bear ears, a glowing golden dragon-vein rune on its chest, sitting happily while hugging a sparkling faceted citrine earth-vein crystal cluster.',
      ),
      makeAuLinhItem(
        25,
        'au_linh_11',
        'Playful baby Violet-Thunder Spirit Fox kit (Ấu Linh Tử Điện Hồ — Lôi) with sleek lavender-violet and silver-white fur, large fluffy upright fox ears, bright electric-cyan eyes, and two fluffy violet tails crackling with cute glowing purple-gold lightning sparks.',
      ),
      makeAuLinhItem(
        26,
        'au_linh_12',
        'Cute baby Thunder Flood-Dragon hatchling (Ấu Linh Kinh Lôi Giao — Lôi) with serpentine indigo-azure dragon body, lustrous violet-silver scales, tiny glowing golden electric dragon horns, four little clawed dragon paws, coiled playfully inside miniature silver-violet thunderclouds.',
      ),
      makeAuLinhItem(
        27,
        'au_linh_13',
        'Luminous baby Crystal-Glaze Spirit Butterfly (Ấu Linh Lưu Ly Điệp — Quang) with plump fuzzy white-gold thorax, delicate curled golden antennae, and four large stained-glass translucent opalescent gold-and-cyan wings scattering shimmering prismatic starlight dust.',
      ),
      makeAuLinhItem(
        28,
        'au_linh_14',
        'Pure adorable baby Holy-Light Spirit Kitten (Ấu Linh Thánh Quang Miêu — Quang) with snowy pearl-ivory fur, soft triangular furry cat ears, heterochromatic golden-and-sky-blue eyes, a tiny floating sun-halo ring above its head, and a gleaming golden solar bell on a silk collar.',
      ),
      makeAuLinhItem(
        29,
        'au_linh_15',
        'Noble baby Night-Moon Wolf pup (Ấu Linh Dạ Nguyệt Lang — Ám) with fluffy moonlit silver-charcoal fur, upright furry wolf pup ears, luminous pale-violet eyes, a silver crescent mark on its forehead, seated in profile-three-quarter pose gazing at a tiny floating silver-indigo crescent moon wisp.',
      ),
      makeAuLinhItem(
        30,
        'au_linh_16',
        'Charming baby Mystic Obsidian-Jade Serpent hatchling (Ấu Linh U Minh Xà — Ám) with glossy midnight-jade and amethyst iridescent scales, cute oversized expressive golden-violet eyes, a tiny silver hood crest, coiled gracefully around a levitating dark-violet night-mist spirit pearl.',
      ),
    ]),
  }),

  Object.freeze({
    code: 'D',
    title: 'NHÓM D — 6 BIỂU TƯỢNG HỆ THỐNG /thutrieu & /dongphu (assets/badges/<uid>.webp • OPTIONAL SEAMLESS GIF START = END)',
    items: Object.freeze([
      makeSystemBadgeItem(31, 'thutrieu_wave', {
        nameVi: 'Ấn Ký Càn Quét Thú Triều',
        element: 'Chiến Đấu Thú Triều',
        rarity: 'Chế Độ 1 (/thutrieu)',
        usageVi: 'Icon đại diện Chế Độ 1 « Càn Quét Thú Triều » (Wave 5..30), cảnh báo PET_BUSY_THUTRIEU, Changelog Ver 2.6 & Web Wiki',
        visualSubject:
          'A fierce sovereign crossed golden beast-claw crest and blazing crimson-violet thunder-halberd emblem rising over stylized crashing elemental spirit-tide waves, framed by an octagonal obsidian-and-gold battle medallion rim with high-contrast lightning sparks.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.0s @ 15fps = 30 frames, Start Frame = End Frame): Keep the central golden beast-claw and halberd crest rock-steady while a cyclical crimson-gold thunder pulse and surging wave-crest shimmer travel smoothly 360° around the rim and return to the EXACT state of Frame 0 on Frame 30 (Start Frame = End Frame, 0 jump cut, pure #000000 / alpha == 0 exterior).',
      }),
      makeSystemBadgeItem(32, 'thutrieu_egg', {
        nameVi: 'Linh Đản Ấp Trứng Ấu Linh',
        element: 'Sinh Cơ Ấu Linh',
        rarity: 'Chế Độ 2 (/thutrieu)',
        usageVi: 'Icon đại diện Chế Độ 2 « Ấp Trứng Ấu Linh » (5 chặng nở + mở khóa Sổ Ấu Linh 16 loài) trên /thutrieu & Web Wiki',
        visualSubject:
          'A radiant sacred Xianxia spirit-beast egg crafted of luminous pearl-jade shell inlaid with glowing golden primordial runes, nestled snugly inside a floating gilded lotus-petal and warm spirit-flame incubator cradle with gentle emerald-gold vitality motes.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.4s @ 15fps = 36 frames, Start Frame = End Frame): Gentle sinusoidal warm-gold breathing glow inside the egg runes paired with a subtle ±2° cradle bobbing cycle that completes one full cosine wave so Frame 36 matches Frame 0 identically (Start Frame = End Frame, 0 pop, alpha == 0 corners).',
      }),
      makeSystemBadgeItem(33, 'thutrieu_vandu', {
        nameVi: 'La Bàn Vân Du Tầm Bảo',
        element: 'Kỳ Ngộ Huyết Mạch',
        rarity: 'Chế Độ 3 (/thutrieu)',
        usageVi: 'Icon đại diện Chế Độ 3 « Vân Du Tầm Bảo » (18 Kỳ Ngộ Huyết Mạch 11 Tộc Thú + Nữ Vương Elf) trên /thutrieu & Web Wiki',
        visualSubject:
          'An intricate celestial Feng-Shui treasure-hunting astrolabe compass forged in imperial burnished gold and translucent turquoise jade, featuring a floating glowing cyan-gold pointer needle over swirling auspicious cloud-scroll wings and starlight waypoints.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.4s @ 15fps = 36 frames, Start Frame = End Frame): Rotate the outer rune ring a full 360° (or symmetrical 120°/180° repeating motif) while the glowing cyan-gold compass needle performs one smooth harmonic sway and settles back to the exact angle of Frame 0 (Start Frame = End Frame, < 256 KB).',
      }),
      makeSystemBadgeItem(34, 'thutrieu_hodao', {
        nameVi: 'Linh Mạch Hộ Đạo Khai Khoáng',
        element: 'Linh Mạch Hộ Pháp',
        rarity: 'Chế Độ 4 (/thutrieu)',
        usageVi: 'Icon đại diện Chế Độ 4 « Hộ Đạo Khai Khoáng » (25 phút Linh Thú trấn thủ mạch mỏ Linh Thạch) trên /thutrieu & Web Wiki',
        visualSubject:
          'A dazzling cluster of faceted cyan-and-gold raw Spirit Stones (Linh Thạch) erupting from a carved jade pedestal, encircled by three orbiting golden protective guardian formation talismans casting a translucent golden barrier dome.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.0s @ 15fps = 30 frames, Start Frame = End Frame): Orbit the 3 identical golden guardian talismans by exact 120° across the 30-frame loop accompanied by a periodic crystal glint across the central Spirit Stone facets so Frame 30 is pixel-identical to Frame 0 (Start Frame = End Frame).',
      }),
      makeSystemBadgeItem(35, 'dp_troc_khi', {
        nameVi: 'Ấn Cảnh Báo Trọc Khí Tâm Ma',
        element: 'Trọc Khí • Phản Phệ',
        rarity: 'Chỉ Số /dongphu',
        usageVi: 'Icon thanh đo Trọc Khí (0%–100%), cảnh báo Tẩu Hỏa Nhập Ma / Phản Phệ -15% Luck & Truyền Công Tịnh Mạch trên /dongphu',
        visualSubject:
          'A dramatic swirling dark-crimson and deep-amethyst impure-qi (Trọc Khí) miasma vortex core tightly bound inside a glowing cracked imperial-gold octagonal Bagua suppression seal with sharp scarlet warning embers.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.0s @ 15fps = 30 frames, Start Frame = End Frame): Swirl the inner crimson-violet miasma vortex through one full 360° phase cycle while the golden Bagua seal pulses once smoothly from bright gold to warning ruby-gold and back to exact Frame 0 luminance (Start Frame = End Frame).',
      }),
      makeSystemBadgeItem(36, 'dp_linh_trieu', {
        nameVi: 'Ấn Kỳ Ngộ Linh Triều Dâng Trào',
        element: 'Linh Triều ×1.25 LT',
        rarity: 'Kỳ Ngộ 4 Giờ /dongphu',
        usageVi: 'Icon trạng thái « Kỳ Ngộ Linh Triều » xoay vòng mỗi 4 giờ UTC+7 (×1.25 tốc độ LT & rút mốc rơi đặc sản 120p -> 80p) trên /dongphu',
        visualSubject:
          'A soaring luminous turquoise-sapphire and champagne-gold spiritual tide wave curling into a sacred crescent halo around a levitating radiant eight-pointed golden star-pearl, sparkling with ascending celestial water-light motes.',
        gifLoopNote:
          'Optional Animated GIF Seamless Loop (128×128, < 256 KB, 2.0s @ 15fps = 30 frames, Start Frame = End Frame): Shimmering golden-cyan light ribbon flows smoothly up the cresting wave into a gentle star-pearl flare and completes a full periodic cycle back to exact Frame 0 particle positions (Start Frame = End Frame, alpha == 0 corners).',
      }),
    ]),
  }),
]);

export function buildV26ArtPromptManifest({ generatedAt = new Date().toISOString() } = {}) {
  const items = V26_ART_PROMPT_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item })));
  return {
    version: '2.6',
    title_vi: 'SuMi Ver 2.6 — Master Art Prompt Pack: Động Phủ Tiên Khí (/dongphu) & Thú Triều (/thutrieu) (36 Assets)',
    generated_at: generatedAt,
    total_assets: items.length,
    vault_guilds: V26_EMOJI_VAULT_GUILDS.map((g) => ({ ...g })),
    groups: V26_ART_PROMPT_GROUPS.map((g) => ({
      code: g.code,
      group: g.title,
      count: g.items.length,
      items: g.items.map((item) => ({ ...item })),
    })),
    items,
  };
}

export function validateV26ArtPromptManifest(
  manifest,
  { customEmojisPath = CUSTOM_EMOJIS_PATH, allowExistingVaultEmojis = false } = {},
) {
  const items = Array.isArray(manifest?.items) ? manifest.items : [];
  if (items.length !== 36) {
    throw new Error(`Expected exact 36 Ver 2.6 prompt entries, got ${items.length}`);
  }

  const expectedKeys = Object.keys(V26_PLACEHOLDER_EMOJI_FALLBACKS);
  const seenUids = new Set();
  const seenEmojiKeys = new Set();

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const uid = String(item?.uid || '').trim();
    const emojiKey = String(item?.emoji_key || '').trim();

    if (!/^[a-z0-9_]{2,32}$/.test(uid)) {
      throw new Error(`Invalid uid '${uid}' at index ${i}: must match ^[a-z0-9_]{2,32}$`);
    }
    if (!/^[a-z0-9_]{2,32}$/.test(emojiKey) || emojiKey.length > 32) {
      throw new Error(`Invalid emoji_key '${emojiKey}' at index ${i}: must match ^[a-z0-9_]{2,32}$ (<=32 chars)`);
    }
    if (uid !== emojiKey) {
      throw new Error(`UID/emoji_key mismatch at index ${i}: uid='${uid}' vs emoji_key='${emojiKey}'`);
    }
    if (seenUids.has(uid)) {
      throw new Error(`Duplicate UID '${uid}' in V26 prompt manifest`);
    }
    if (seenEmojiKeys.has(emojiKey)) {
      throw new Error(`Duplicate emoji_key '${emojiKey}' in V26 prompt manifest`);
    }
    seenUids.add(uid);
    seenEmojiKeys.add(emojiKey);

    if (uid !== expectedKeys[i]) {
      throw new Error(
        `V26_PLACEHOLDER_EMOJI_FALLBACKS order/key mismatch at #${i + 1}: manifest='${uid}' vs catalog='${expectedKeys[i]}'`,
      );
    }

    if (item.group_code === 'C') {
      if (!/ZERO pointed [Ee]lf ears/i.test(item.prompt_en) || !/pointed elf ears/i.test(item.negative_lock)) {
        throw new Error(`Group C beast hatchling '${uid}' missing mandatory 0-pointed-Elf-ears lock`);
      }
    }
    if (item.group_code === 'D') {
      if (!item.gif_loop_prompt_note || !/Start Frame\s*=\s*End Frame/i.test(item.gif_loop_prompt_note)) {
        throw new Error(`Group D system badge '${uid}' missing Start Frame = End Frame seamless GIF note`);
      }
    }
  }

  const vaultIds = new Set(V26_EMOJI_VAULT_GUILDS.map((g) => g.id));
  if (customEmojisPath && fs.existsSync(customEmojisPath)) {
    const existingEmojis = JSON.parse(fs.readFileSync(customEmojisPath, 'utf8'));
    const collisions = [];
    for (const item of items) {
      if (Object.hasOwn(existingEmojis, item.emoji_key)) {
        const existingRec = existingEmojis[item.emoji_key];
        const isAlreadyVaultUploaded = allowExistingVaultEmojis && vaultIds.has(String(existingRec?.guild_id || ''));
        if (!isAlreadyVaultUploaded) {
          collisions.push(item.emoji_key);
        }
      }
    }
    if (collisions.length > 0) {
      throw new Error(`Emoji key collision(s) with existing custom_emojis.json: [${collisions.join(', ')}]`);
    }
  }

  return {
    ok: true,
    totalAssets: items.length,
    uniqueUids: seenUids.size,
  };
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findHeadlessBrowserExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error(`Headless Edge/Chrome executable not found. Checked: ${candidates.join(', ')}`);
}

export function buildV26PromptsHtml(manifest) {
  const vaultRowsHtml = manifest.vault_guilds
    .map(
      (g) => `
      <tr>
        <td class="col-center"><strong>#${g.order}</strong></td>
        <td><strong>${esc(g.name)}</strong></td>
        <td><code>${esc(g.id)}</code></td>
        <td class="col-center">${g.staticLimit} Tĩnh (PNG)</td>
        <td class="col-center">${g.animatedLimit} Động (GIF)</td>
        <td>${
          g.order === 1
            ? 'Ưu tiên mặc định (#1) cho toàn bộ 36 Emoji Ver 2.6'
            : `Tự động tràn sang (Auto-Spillover #${g.order}) khi bể Tĩnh/GIF trước đầy 50/50`
        }</td>
      </tr>`,
    )
    .join('');

  const summaryRowsHtml = manifest.items
    .map(
      (item) => `
      <tr>
        <td class="col-center"><strong>${item.index}</strong></td>
        <td><code>${esc(item.uid)}</code></td>
        <td><strong>${esc(item.name_vi)}</strong></td>
        <td><span class="pill pill-${esc(item.group_code.toLowerCase())}">Nhóm ${esc(item.group_code)}</span> ${esc(item.element)}</td>
        <td><code>${esc(item.target_rel_path)}</code></td>
        <td><code>${esc(item.target_vault_guild_id)}</code> <span class="muted">(fb: <code>${esc(item.placeholder_fallback_emoji)}</code>)</span></td>
        <td>${item.supports_animated_gif ? '1254² WebP + 128² PNG / GIF Loop' : '1254² WebP (~0.76) + 128² PNG'}</td>
      </tr>`,
    )
    .join('');

  const groupsHtml = manifest.groups
    .map((group) => {
      const cardsHtml = group.items
        .map((item) => {
          const gifBadge = item.supports_animated_gif
            ? '<span class="badge badge-gif">OPTIONAL ANIMATED GIF • START = END</span>'
            : '<span class="badge badge-static">FROM-SCRATCH • 1254×1254 + 128×128</span>';
          const gifNoteBox = item.gif_loop_prompt_note
            ? `<div class="gif-box"><strong>ANIMATED GIF SEAMLESS LOOP NOTE (START FRAME = END FRAME):</strong> ${esc(item.gif_loop_prompt_note)}</div>`
            : '';
          return `
          <div class="card">
            <div class="card-header">
              <div class="title">#${item.index}. ${esc(item.name_vi)} <span class="badge badge-elem">${esc(item.element)} • ${esc(item.rarity)}</span> ${gifBadge}</div>
            </div>
            <div class="meta-grid">
              <div><strong>UID / Emoji Key:</strong> <code>${esc(item.uid)}</code> (Fallback hiện tại: <code>${esc(item.placeholder_fallback_emoji)}</code>)</div>
              <div><strong>Target Asset Path:</strong> <code>${esc(item.target_rel_path)}</code></div>
              <div><strong>Target Emoji Vault:</strong> <code>${esc(item.target_vault_label)}</code></div>
              <div><strong>Chuẩn Kích Thước:</strong> ${esc(item.dimensions)}</div>
            </div>
            <div class="usage-line"><strong>Công dụng In-Game:</strong> ${esc(item.usage_vi)}</div>
            <div class="prompt-label">COPY-READY ENGLISH GENERATION PROMPT (100% FROM SCRATCH):</div>
            <div class="prompt-box">${esc(item.prompt_en)}</div>
            <div class="neg-box"><strong>NEGATIVE / FORBIDDEN LOCK:</strong> ${esc(item.negative_lock)}</div>
            ${gifNoteBox}
          </div>`;
        })
        .join('');

      return `
      <section class="group-section">
        <h2 class="group-heading">${esc(group.group)}</h2>
        ${cardsHtml}
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<title>${esc(manifest.title_vi)}</title>
<style>
  @page { size: A4; margin: 9.5mm 10.5mm; }
  * { box-sizing: border-box; }
  body {
    font-family: "Segoe UI", Arial, sans-serif;
    background: #0b0816;
    color: #f1f5f9;
    margin: 0;
    padding: 0;
    font-size: 9.4px;
    line-height: 1.38;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .header {
    background: linear-gradient(135deg, #1e1b4b 0%, #3b0764 52%, #701a75 100%);
    border: 1.5px solid #38bdf8;
    border-radius: 9px;
    padding: 11px 14px;
    margin-bottom: 9px;
  }
  .header h1 {
    margin: 0 0 4px 0;
    font-size: 15.2px;
    color: #fde047;
    letter-spacing: 0.2px;
  }
  .header p {
    margin: 0;
    color: #e0f2fe;
    font-size: 9.8px;
  }
  .rules-panel {
    background: #131026;
    border: 1px solid #f59e0b;
    border-radius: 8px;
    padding: 8px 11px;
    margin-bottom: 9px;
  }
  .rules-panel h2 {
    margin: 0 0 5px 0;
    font-size: 11px;
    color: #fbbf24;
  }
  .rules-list {
    margin: 0;
    padding-left: 16px;
  }
  .rules-list li {
    margin: 2px 0;
    color: #e2e8f0;
  }
  .table-wrap {
    margin-bottom: 10px;
  }
  .section-title {
    margin: 7px 0 5px 0;
    padding: 4.5px 9px;
    background: linear-gradient(90deg, rgba(56, 189, 248, 0.24), rgba(168, 85, 247, 0.10));
    border-left: 3.5px solid #38bdf8;
    color: #bae6fd;
    font-size: 11px;
    font-weight: 700;
    page-break-after: avoid;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 8.3px;
    background: #120e24;
  }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th, td {
    border: 1px solid #2e2559;
    padding: 3.5px 5px;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #1e183a;
    color: #fde047;
    font-weight: 700;
  }
  .col-center { text-align: center; }
  .muted { color: #94a3b8; font-size: 7.8px; }
  .pill {
    display: inline-block;
    padding: 0.5px 4px;
    border-radius: 3px;
    font-weight: 700;
    font-size: 7.6px;
  }
  .pill-a { background: rgba(52, 211, 153, 0.2); color: #6ee7b7; border: 1px solid #10b981; }
  .pill-b { background: rgba(56, 189, 248, 0.2); color: #7dd3fc; border: 1px solid #0ea5e9; }
  .pill-c { background: rgba(251, 191, 36, 0.2); color: #fde68a; border: 1px solid #f59e0b; }
  .pill-d { background: rgba(244, 114, 182, 0.2); color: #fbcfe8; border: 1px solid #ec4899; }
  .group-section { margin-top: 10px; }
  .group-heading {
    margin: 9px 0 6px 0;
    padding: 5px 10px;
    background: linear-gradient(90deg, rgba(236, 72, 153, 0.28), rgba(99, 102, 241, 0.14));
    border-left: 4px solid #f472b6;
    color: #fce7f3;
    font-size: 11.2px;
    page-break-after: avoid;
  }
  .card {
    background: #151129;
    border: 1px solid #4338ca;
    border-radius: 7px;
    padding: 6.5px 9px;
    margin-bottom: 6.5px;
    page-break-inside: avoid;
  }
  .title {
    font-weight: 700;
    font-size: 10.4px;
    color: #fde047;
    margin-bottom: 3px;
  }
  .badge {
    display: inline-block;
    font-size: 7.5px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    margin-left: 4px;
    vertical-align: middle;
  }
  .badge-elem { background: rgba(56, 189, 248, 0.16); border: 1px solid #38bdf8; color: #bae6fd; }
  .badge-static { background: rgba(167, 139, 250, 0.16); border: 1px solid #a78bfa; color: #ddd6fe; }
  .badge-gif { background: rgba(244, 114, 182, 0.2); border: 1px solid #f472b6; color: #fbcfe8; }
  .meta-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 10px;
    font-size: 8.6px;
    color: #cbd5e1;
    margin-bottom: 3px;
  }
  .usage-line {
    font-size: 8.6px;
    color: #67e8f9;
    margin-bottom: 3.5px;
  }
  .prompt-label {
    font-size: 7.9px;
    font-weight: 700;
    color: #a5b4fc;
    margin-bottom: 2px;
  }
  code {
    background: rgba(255, 255, 255, 0.08);
    padding: 0.5px 3.5px;
    border-radius: 3px;
    color: #f5d0fe;
    font-family: Consolas, "Courier New", monospace;
  }
  .prompt-box {
    background: #090713;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 5px;
    padding: 5px 7px;
    font-family: Consolas, "Courier New", monospace;
    font-size: 8.3px;
    line-height: 1.33;
    color: #f1f5f9;
    margin-bottom: 3.5px;
  }
  .neg-box {
    background: #241019;
    border-left: 3px solid #fb7185;
    border-radius: 4px;
    padding: 3.5px 6.5px;
    font-size: 8px;
    color: #fecdd3;
  }
  .gif-box {
    margin-top: 3.5px;
    background: #0f222d;
    border-left: 3px solid #22d3ee;
    border-radius: 4px;
    padding: 3.5px 6.5px;
    font-size: 8px;
    color: #bae6fd;
  }
  .footer {
    text-align: center;
    font-size: 8.3px;
    color: #94a3b8;
    margin-top: 8px;
    padding-top: 5px;
    border-top: 1px solid #1e1b4b;
  }
</style>
</head>
<body>
  <div class="header">
    <h1>${esc(manifest.title_vi)}</h1>
    <p>6 Linh Dược Động Phủ + 8 Ấn Ký Động Phủ Tiên Khí + 16 Tiểu Ấu Linh + 6 Biểu Tượng Hệ Thống (/thutrieu &amp; /dongphu) &bull; Khớp 1-1 V26_PLACEHOLDER_EMOJI_FALLBACKS &bull; Sẵn sàng nạp qua scripts/ingest_v2_6_dongphu_assets.mjs</p>
  </div>

  <div class="rules-panel">
    <h2>QUY CHUẨN MỸ THUẬT &amp; KỸ THUẬT CHUẨN HÓA VER 2.6 (100% FROM-SCRATCH XIANXIA)</h2>
    <ul class="rules-list">
      <li><strong>Chuẩn Khung &amp; Cutout (1254×1254 RGBA WebP):</strong> Toàn bộ 36 asset vẽ mới 100% từ đầu trên nền đen đặc <code>#000000</code>, chủ thể chiếm <code>~74–76%</code> tâm khung (chuẩn hóa tự động về <code>953px</code> giữa khung <code>1254×1254</code>, flood-cutout khử nền đen ngoài rìa, kẹp <code>alpha &lt;= 2 -&gt; 0</code>, 4 góc <code>alpha == 0</code>), đồng thời sinh bản <code>128×128 PNG (&lt; 128 KB)</code> sắc nét cho Discord Vault Emoji.</li>
      <li><strong>Khóa Chủng Tộc Tiểu Ấu Linh (Nhóm C — 16 Loài):</strong> 100% hình thái linh thú non / ấu thú tu tiên thuần chủng (2 loài × 8 hệ Kim, Mộc, Thủy, Hỏa, Thổ, Lôi, Quang, Ám) — <strong>TUYỆT ĐỐI 0 TAI ELF NHỌN (0 pointed Elf ears)</strong>, 0 mặt/thân hình người.</li>
      <li><strong>Hỗ Trợ GIF Động Liền Mạch (Nhóm D — 6 Biểu Tượng Hệ Thống):</strong> Tùy chọn xuất bản GIF động <code>128×128 (&lt; 256 KB)</code> tuân thủ nghiêm ngặt quy tắc vòng lặp khép kín <strong><code>Start Frame = End Frame</code></strong> để nạp thẳng vào bể <code>50</code> ô GIF của 6 Server Emoji Vault (tự động ghi <code>&lt;a:name:id&gt;</code> vào <code>custom_emojis.json</code>).</li>
    </ul>
  </div>

  <div class="table-wrap">
    <div class="section-title">BẢNG 1 — CẤU HÌNH 6 SERVER EMOJI VAULT (300 Ô TĨNH + 300 Ô GIF ĐỘNG • AUTO-SPILLOVER)</div>
    <table>
      <thead>
        <tr>
          <th style="width:6%">Thứ Tự</th>
          <th style="width:18%">Tên Server Vault</th>
          <th style="width:18%">Discord Guild ID</th>
          <th style="width:13%">Bể Tĩnh</th>
          <th style="width:13%">Bể GIF Động</th>
          <th>Cơ Chế Nạp Tự Động (ingest_v2_6_dongphu_assets.mjs)</th>
        </tr>
      </thead>
      <tbody>
        ${vaultRowsHtml}
      </tbody>
    </table>
  </div>

  <div class="table-wrap">
    <div class="section-title">BẢNG 2 — DANH MỤC TỔNG HỢP 36 ASSETS VER 2.6 (1-TO-1 V26_PLACEHOLDER_EMOJI_FALLBACKS)</div>
    <table>
      <thead>
        <tr>
          <th style="width:4%">#</th>
          <th style="width:17%">UID / Emoji Key</th>
          <th style="width:18%">Tên Tiếng Việt</th>
          <th style="width:15%">Nhóm &amp; Ngũ Hành</th>
          <th style="width:19%">Target Asset Path</th>
          <th style="width:15%">Vault &amp; Fallback</th>
          <th style="width:12%">Định Dạng</th>
        </tr>
      </thead>
      <tbody>
        ${summaryRowsHtml}
      </tbody>
    </table>
  </div>

  ${groupsHtml}

  <div class="footer">
    SuMi Family Ver 2.6 Master Art Prompt Pack &bull; 36 Assets (0 Duplicate UIDs • 0 Collisions) &bull; Nạp 1 lệnh qua <code>node scripts/ingest_v2_6_dongphu_assets.mjs --source &lt;dir&gt; --apply --upload-vault-emojis</code>
  </div>
</body>
</html>`;
}

export async function renderHtmlToPdfBuffer(htmlContent) {
  const tempWorkDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sumi-v26-prompts-pdf-'));
  const tmpHtmlPath = path.join(tempWorkDir, `${PACK_BASENAME}.html`);
  const tmpPdfPath = path.join(tempWorkDir, `${PACK_BASENAME}.pdf`);
  const isolatedProfileDir = path.join(tempWorkDir, 'browser_profile');

  try {
    await fs.promises.writeFile(tmpHtmlPath, htmlContent, 'utf8');
    await fs.promises.mkdir(isolatedProfileDir, { recursive: true });
    const browserExe = findHeadlessBrowserExecutable();

    execFileSync(
      browserExe,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        `--user-data-dir=${isolatedProfileDir}`,
        '--no-pdf-header-footer',
        `--print-to-pdf=${tmpPdfPath}`,
        pathToFileURL(tmpHtmlPath).href,
      ],
      { stdio: 'pipe' },
    );

    const pdfBuf = await fs.promises.readFile(tmpPdfPath);
    if (pdfBuf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error(`Rendered PDF missing %PDF- header (${pdfBuf.length} bytes)`);
    }
    return pdfBuf;
  } finally {
    await fs.promises.rm(tempWorkDir, { recursive: true, force: true });
  }
}

export async function exportV26ArtPromptPack({
  outputPaths = V26_PROMPT_PACK_OUTPUT_PATHS,
  allowExistingVaultEmojis = false,
  silent = false,
} = {}) {
  const manifest = buildV26ArtPromptManifest();
  validateV26ArtPromptManifest(manifest, { allowExistingVaultEmojis });

  await fs.promises.mkdir(outputPaths.packDir, { recursive: true });
  await fs.promises.mkdir(outputPaths.handoffDir, { recursive: true });

  const jsonPayload = `${JSON.stringify(manifest, null, 2)}\n`;
  const jsonBytes = Buffer.byteLength(jsonPayload, 'utf8');
  await fs.promises.writeFile(outputPaths.packJsonPath, jsonPayload, 'utf8');
  await fs.promises.writeFile(outputPaths.handoffJsonPath, jsonPayload, 'utf8');

  const html = buildV26PromptsHtml(manifest);
  const pdfBuf = await renderHtmlToPdfBuffer(html);
  await fs.promises.writeFile(outputPaths.packPdfPath, pdfBuf);
  await fs.promises.writeFile(outputPaths.handoffPdfPath, pdfBuf);

  const summary = {
    totalAssets: manifest.total_assets,
    jsonBytes,
    pdfBytes: pdfBuf.length,
    outputs: [
      outputPaths.packJsonPath,
      outputPaths.packPdfPath,
      outputPaths.handoffJsonPath,
      outputPaths.handoffPdfPath,
    ],
  };

  if (!silent) {
    console.log(
      `[generate_v2_6_dongphu_prompts_pdf] Exported 36 Ver 2.6 prompts -> JSON (${jsonBytes} bytes) & PDF (${pdfBuf.length} bytes / ${(pdfBuf.length / 1024).toFixed(1)} KB) to Ver2_6_DongPhu_Art_Prompt_Pack & handoff_docs.`,
    );
  }
  return summary;
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  exportV26ArtPromptPack().catch((err) => {
    console.error('[generate_v2_6_dongphu_prompts_pdf] FAILED:', err?.message || err);
    process.exit(1);
  });
}
