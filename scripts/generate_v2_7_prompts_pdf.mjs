/**
 * scripts/generate_v2_7_prompts_pdf.mjs
 *
 * Master Art Prompt Pack Generator (5 Batch PDF + JSON Packs + Master JSON = 307 Assets)
 * for SuMi Ver 2.7 Mega-Expansion:
 *  - Batch 1 (12):  /uocnguyen — Linh Thụ Ước Nguyện & Hoa Đăng (`wish_*`, `frame_hoa_dang_linh_thu`, `bg_linh_thu_uoc_nguyen`)
 *  - Batch 2 (40):  20 Pet Tối Thượng Độc Nhất mới × 2 (Base + Chân Thần `_evo`, thuần linh thú không hình người)
 *  - Batch 3 (78):  13 Pet Hồn Nguyên mới (5 Thú Nhân + 3 Elf + 5 Angel) × 6 (Base, Evo, Hồn Nguyên, *_hn Medallion, Frame Chân Thần, Frame Hồn Nguyên)
 *  - Batch 4 (117): 13 Bộ Chuyên Vũ Cứu Cực mới × 3 Ô (weapon/gem/soul) × 3 Dạng (s1/s2/s3) = 117 ảnh
 *  - Batch 5 (60):  30 Pháp Bảo Độc Nhất (10 Vũ Khí + 10 Ngọc + 10 Chiến Hồn) + 20 Tiến Hóa Chân Thần (10 Vũ Khí + 10 Ngọc) + 10 Linh Vực Độc Nhất
 *
 * Rules enforced:
 *  - 100% from-scratch using ONLY clean `Ver2_5_Expansion_Art_Prompt_Pack/style_references/`.
 *  - Strict species/vibe isolation: ZERO Elf ears on Beasts/Kemo/Angels; ZERO anti-hero scowls on Kemo or Gentle Support Angel.
 *  - Every `emoji_key` matches `^[a-z0-9_]{2,32}$` with 0 duplicates and 0 collisions against catalog/custom_emojis.json.
 *  - Outputs saved to `scratch/Ver2_7_Mega_Art_Prompt_Pack/`, `scratch/handoff_docs/`, and conversation scratch.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const CUSTOM_EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

export const STYLE_REFERENCES_DIR = path.join(SCRATCH_ROOT, 'Ver2_5_Expansion_Art_Prompt_Pack', 'style_references');
export const OUTPUT_PACK_DIR = path.join(SCRATCH_ROOT, 'Ver2_7_Mega_Art_Prompt_Pack');
export const OUTPUT_HANDOFF_DIR = path.join(SCRATCH_ROOT, 'handoff_docs');

export const V26_EMOJI_VAULT_GUILDS = Object.freeze([
  Object.freeze({ order: 1, id: '1579920597146927127', name: 'Vault Emoji #1', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 2, id: '1579920964022440039', name: 'Vault Emoji #2', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 3, id: '1579921459680383099', name: 'Vault Emoji #3', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 4, id: '1580090823150796894', name: 'Emoji Vault #4', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 5, id: '1580261924652978308', name: 'Emoji Vault #5', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 6, id: '1580262222821855535', name: 'Emoji Vault #6', staticLimit: 50, animatedLimit: 50 }),
]);

const STD_CANVAS_1254 =
  '1254×1254 RGBA WebP (~0.76 max fill = 953px centered on pure #000000, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128KB)';
const MEDALLION_CANVAS_512 =
  '512×512 RGBA WebP (circular 3D frame-breaking medallion portrait, ~90–94% fill on pure #000000 exterior, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128KB)';
const FRAME_CANVAS_1000 =
  '1000×1000 RGBA PNG (thick 13–17% sculpted luxury ring, ~70–72% empty circular center opening alpha == 0, 0 outer haze, 4 corners alpha == 0)';
const BG_CANVAS_1600 =
  '1600×800 RGBA PNG/WebP (2:1 panoramic landscape, dark atmospheric vignette matching profile card text contrast, zero characters, zero text)';

// =========================================================================
// COMMON STYLE & NEGATIVE TEMPLATES
// =========================================================================
const ISOLATED_RELIC_PREFIX =
  'FROM-SCRATCH AAA XIANXIA GAME ASSET ILLUSTRATION (Honkai: Star Rail / Genshin Impact / Onmyoji 2025 luminous cel-plus-painterly rendering, fine colored lineart matched to local hues, jewel-grade specular rim highlights, translucent crystal refraction, instant readability at 128x128 Discord emoji scale). Single isolated centered object occupying ~74-76% max fill (~953px on 1254x1254 square canvas) over pure solid #000000 pitch-black background with >=12% completely empty pitch-black margin on all 4 sides (4 corners alpha == 0 after flood-cutout). Zero text, zero letters, zero numbers, zero watermark, zero card frame.';

const NEG_ITEM_COMMON =
  'text, letters, numbers, Chinese characters, watermark, signature, logo, human character, humanoid face, hands, fingers holding item, pedestal, square border, card frame, grey smog reaching canvas edges, blurry low-res, muddy alpha, cropped tip';

const NEG_BEAST_COMMON =
  'humanoid face, human body, anime girl, human hands, human feet, pointed elf ears, horizontal elf ears, extra legs, extra heads, extra wings, mangled claws, collar text, nametag, watermark, square border, grey background haze bleeding to corners, cropped tail or horns';

const NEG_FRAME_COMMON =
  'thin wire hoop, skinny 6% band, minimalist plain ring, white glow haze, misty outer halo, grey matte fringe, background rectangle, character inside center hole, anime face, text, letters, numbers, watermark, cropped crown or tassel, stretched oval';

// =========================================================================
// BATCH 1 SPEC: /uocnguyen (12 ASSETS)
// =========================================================================
const BATCH_1_UOCNGUYEN_SPECS = [
  {
    id: 'wish_silk_ribbon',
    name_vi: 'Dải Lụa Cầu Phúc',
    sub_category: 'wish_offering',
    element: 'Ước Nguyện • Nấc 1',
    rarity: 'Linh Phẩm',
    target_asset_path: 'assets/items/wish_silk_ribbon.webp',
    style_references: ['consumable_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: '/uocnguyen — Lễ vật Nấc 1 (2.000 LT, 5/ngày): nhận quà tiêu hao lẻ, +1 Phúc Duyên, +6 Thiện Cảm Pet & +1 điểm Linh Thụ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Dải Lụa Cầu Phúc): Twin gracefully billowing Xianxia vermilion-rose and champagne-gold embroidered wish silk ribbons tied neatly to a carved translucent pale-jade cloud plaque ring, embellished with tiny pearl knots and delicate drifting sakura-gold blessing sparks hugging the silhouette.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_sky_lantern',
    name_vi: 'Hoa Đăng Tiên Giới',
    sub_category: 'wish_offering',
    element: 'Ước Nguyện • Nấc 2',
    rarity: 'Tiên Phẩm',
    target_asset_path: 'assets/items/wish_sky_lantern.webp',
    style_references: ['consumable_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: '/uocnguyen — Lễ vật Nấc 2 (6.000 LT, 3/ngày): nhận quà nấc cao, 1 Phúc Lợi sinh hoạt 3 giờ, +3 Phúc Duyên & +3 điểm Linh Thụ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Hoa Đăng Tiên Giới): An ornate floating Xianxia eight-petaled blossoming coral-pink and translucent ivory lotus sky lantern mounted on sculpted filigree gold ribs, cradling a warm glowing golden-amber spirit flame inside the petal heart with a delicate hanging golden jade tassel below.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_celestial_lantern',
    name_vi: 'Đèn Thiên Hà Chí Tôn',
    sub_category: 'wish_offering',
    element: 'Ước Nguyện • Nấc 3',
    rarity: 'Thần Thoại',
    target_asset_path: 'assets/items/wish_celestial_lantern.webp',
    style_references: ['consumable_ref.webp', 'weapon_unique_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: '/uocnguyen — Lễ vật Nấc 3 (18.000 LT, 1/ngày): mở 3 gói quà Hoa Đăng + Phúc Lợi 6 giờ + +10 Phúc Duyên + +10 điểm Linh Thụ & Bảng Công Đức.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Đèn Thiên Hà Chí Tôn): A regal multi-tiered celestial palace hexagonal glass-and-liquid-gold lantern enclosing a swirling miniature starlight galaxy nebula core in violet-sapphire and champagne-gold, ringed by a crisp sculpted astrolabe halo and three trailing pearl-silk imperial tassels.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_blessing_point',
    name_vi: 'Ấn Ký Phúc Duyên',
    sub_category: 'wish_currency',
    element: 'Tiền Tệ /uocnguyen',
    rarity: 'Phúc Duyên',
    target_asset_path: 'assets/badges/wish_blessing_point.webp',
    style_references: ['gem_unique_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Đơn vị điểm tích lũy dài hạn của /uocnguyen — đổi Trang Trí độc quyền (Danh hiệu, Đạo Cảnh, Khung Avatar) & 5 vật phẩm tiện ích tuần.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Điểm Phúc Duyên): A radiant star-petal faceted peach-gold and translucent aurora-jade celestial blessing token medallion shaped like a stylized four-petal plum blossom set in burnished filigree gold, glowing warmly from an inner amber starlight heart.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_buff_exp',
    name_vi: 'Hương Hoa Tĩnh Tâm',
    sub_category: 'wish_buff_badge',
    element: 'Phúc Lợi EXP',
    rarity: 'Buff Sinh Hoạt',
    target_asset_path: 'assets/badges/wish_buff_exp.webp',
    style_references: ['consumable_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Phúc Lợi /uocnguyen: +10% EXP Chat & Voice trong suốt 3–6 giờ (tối đa cộng dồn 12 giờ).',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Hương Hoa Tĩnh Tâm): A floating carved golden lotus incense censer orb blooming with soft luminous pastel-pink peach-blossom petals and a crisp golden ascending spirit-scroll aura, crisp turquoise-gold rim light.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_buff_explorer',
    name_vi: 'Thuận Phong Tầm Bảo',
    sub_category: 'wish_buff_badge',
    element: 'Phúc Lợi Thám Hiểm',
    rarity: 'Buff Sinh Hoạt',
    target_asset_path: 'assets/badges/wish_buff_explorer.webp',
    style_references: ['gem_unique_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Phúc Lợi /uocnguyen: Rút ngắn -12% thời gian chuyến /explorer mới khởi hành trong 3–6 giờ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Thuận Phong Tầm Bảo): A gleaming emerald-jade and champagne-gold Xianxia celestial wind-compass amulet flanked by twin crisp sculpted translucent turquoise wind-wings, needle pointing diagonally toward a sparkling star jewel.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_buff_fishing',
    name_vi: 'Ngư Thủy Đồng Điệu',
    sub_category: 'wish_buff_badge',
    element: 'Phúc Lợi Câu Cá',
    rarity: 'Buff Sinh Hoạt',
    target_asset_path: 'assets/badges/wish_buff_fishing.webp',
    style_references: ['gem_unique_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Phúc Lợi /uocnguyen: +12% tỉ lệ bắt cá Hiếm & Thần Thoại khi /cauca trong 3–6 giờ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Ngư Thủy Đồng Điệu): Twin graceful stylized iridescent sapphire-and-gold koi carp cresting smoothly around a luminous aquamarine sea-pearl jewel orb, sculpted like a high-craft heraldic jade-and-gold tidal emblem.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_buff_dongphu',
    name_vi: 'Thanh Khí Dưỡng Thần',
    sub_category: 'wish_buff_badge',
    element: 'Phúc Lợi Động Phủ',
    rarity: 'Buff Sinh Hoạt',
    target_asset_path: 'assets/badges/wish_buff_dongphu.webp',
    style_references: ['gem_unique_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Phúc Lợi /uocnguyen: Xả ngay -18% Trọc Khí & giảm -12% tốc độ tích Trọc Khí Động Phủ trong 3–6 giờ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Thanh Khí Dưỡng Thần): A serene crystalline celadon-jade sacred gourd bottle-crest encircled by a pure glowing white-gold lotus halo and crisp spiral ribbons of azure spirit-mist, symbolizing clean meridian purification.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_tree_idle',
    name_vi: 'Linh Thụ Ước Nguyện (Tích Điểm)',
    sub_category: 'wish_tree_badge',
    element: 'Cây Server 0–49',
    rarity: 'Cây Linh Thụ',
    target_asset_path: 'assets/badges/wish_tree_idle.webp',
    style_references: ['domain_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Icon Cây Linh Thụ toàn server khi đang tích lũy điểm 0 -> 49 mỗi ngày (/uocnguyen).',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Linh Thụ Ước Nguyện — Idle): A majestic floating miniature ancient sacred silver-bark Xianxia spirit sakura-peach tree rooted on a sculpted jade-and-gold cloud island medallion, branches adorned with budding coral-pink blossoms and three tiny glowing red-gold wish ribbons hanging cleanly within the branches.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'wish_tree_bloom',
    name_vi: 'Mưa Hoa Tiên Giới (Nở Hoa 50/50)',
    sub_category: 'wish_tree_badge',
    element: 'Cây Server 50/50',
    rarity: 'Mưa Hoa 2 Giờ',
    target_asset_path: 'assets/badges/wish_tree_bloom.webp',
    style_references: ['domain_ref.webp'],
    canvas_spec: STD_CANVAS_1254,
    usage_vi: 'Icon Cây Linh Thụ khi chạm mốc 50/50 — kích hoạt Mưa Hoa Tiên Giới 2 giờ (+12% EXP & -15% Trọc Khí) + Hái Lộc Linh Thụ.',
    prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (Mưa Hoa Tiên Giới — Full Bloom): The ancient celestial wish tree in breathtaking full iridescent golden-sakura radiance, crowned by a luminous celestial halo arch, five miniature glowing lotus lanterns nestled along its flourishing canopy and bright shimmering pink-gold petals orbiting cleanly inside the safe margin.`,
    negative_constraints: NEG_ITEM_COMMON,
  },
  {
    id: 'frame_hoa_dang_linh_thu',
    name_vi: 'Khung Hoa Đăng Linh Thụ',
    sub_category: 'wish_avatar_frame',
    element: 'Trang Trí /uocnguyen',
    rarity: 'Độc Quyền (140 Điểm)',
    target_asset_path: 'assets/frames/frame_hoa_dang_linh_thu.png',
    emoji_key: null,
    style_references: ['frame_hn_ref.png'],
    canvas_spec: FRAME_CANVAS_1000,
    usage_vi: 'Khung Avatar Độc Quyền đổi tại Quầy Phúc Duyên (140 điểm) — hiển thị trên /profile.',
    prompt_en:
      'Use case: stylized-concept. Create one brand-new luxury SuMi Xianxia circular Discord Avatar Portrait Frame from scratch matching the thick 14–16% sculpted proportions of frame_hn_ref.png. CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on a 1000x1000 canvas, empty center circle diameter ~70–72% (100% pure alpha == 0 transparent inside with zero inward intrusion), sculpted thick ornamental band (~14–16% radial thickness) with crisp contour and ZERO outer mist or glow bleeding to corners. BRIEF (Khung Hoa Đăng Linh Thụ): Warm rose-gold, ivory-jade, and sakura-blossom filigree lattice wrapping the circular bezel; at 12 o’clock a sculpted 3D golden celestial sakura-crown cradling an incandescent peach-amber lotus lantern crest; at 9 & 3 o’clock delicate glowing miniature sky-lantern clasps with flowing vermilion-gold silk wish ribbon tassels dangling cleanly inside the 94% safe margin; at 6 o’clock a carved jade blossom keystone anchored by a faceted rose-quartz crystal drop. STRICTLY ZERO character, face, or text.',
    negative_constraints: NEG_FRAME_COMMON,
  },
  {
    id: 'bg_linh_thu_uoc_nguyen',
    name_vi: 'Linh Thụ Hoa Đăng Dạ Cảnh',
    sub_category: 'wish_background',
    element: 'Đạo Cảnh /uocnguyen',
    rarity: 'Độc Quyền (90 Điểm)',
    target_asset_path: 'assets/backgrounds/bg_linh_thu_uoc_nguyen.png',
    emoji_key: null,
    style_references: ['bg_hn_ref.webp'],
    canvas_spec: BG_CANVAS_1600,
    usage_vi: 'Đạo Cảnh Ảnh Nền /profile Độc Quyền đổi tại Quầy Phúc Duyên (90 điểm).',
    prompt_en:
      'AAA Xianxia fantasy digital environment background illustration (2:1 panoramic 1600x800 aspect ratio, Honkai: Star Rail / Genshin Impact luminous night-sanctuary painterly quality, matching dark readable vignette framing of bg_hn_ref.webp so overlaid white profile UI text remains razor-legible). SCENE (Linh Thụ Hoa Đăng Dạ Cảnh): An ethereal moonlit celestial courtyard cliff overlooking a mirror-still misty indigo spirit lake. On the right third rises an ancient colossal glowing silver-sakura Wish Tree draped in crimson-gold blessing silk ribbons and warm floating lotus sky-lanterns, while a winding lantern-lit carved white-jade bridge arches gently across the tranquil water reflecting starry violet-indigo skies and drifting golden flower petals. Left and center zones hold deeper calm twilight-indigo atmosphere for profile card readability. STRICTLY ZERO people, ZERO anime characters, ZERO beasts, ZERO text, ZERO UI borders.',
    negative_constraints:
      'character, person, anime girl, animals, pets, bright washed-out white sky, text, watermark, signature, frame border, low-res blur',
  },
];

// =========================================================================
// BATCH 2 SPEC: 20 PURE BEAST SUPREME PETS × 2 (BASE + CHÂN THẦN EVO = 40)
// =========================================================================
const BATCH_2_SUPREME_BEASTS = [
  { id: 'thai_cuc_kim_tiem', name: 'Thái Cực Kim Thiềm', el: 'Kim', species: 'Three-legged Celestial Golden Fortune Toad', baseDesc: 'regal armored mythic golden-ivory spirit toad studded with gleaming bronze-gold coin scales, jade crown gem, balanced Taiji pearl between front paws', evoDesc: 'ascended True God Sovereign of the Golden Toad wearing sculpted white-gold Taiji shoulder plates, levitating atop a luminous rotating Bagua coin-jade halo with glowing amber-gold spirit ribbons' },
  { id: 'bach_luyen_kiem_duong', name: 'Bạch Luyện Kiếm Dương', el: 'Kim', species: 'Divine Metallic-Horned Celestial Sword Ram', baseDesc: 'proud snow-white and burnished-gold mountain spirit ram with sweeping spiraled Damascus-steel sword-horns and gleaming silver-plated fleece', evoDesc: 'ascended True God Sword-Horned Ram clad in imperial platinum chest-barding with crystalline golden sword-blades orbiting cleanly behind its sweeping golden steel horns' },
  { id: 'thanh_long_van_moc', name: 'Thanh Long Vạn Mộc', el: 'Mộc', species: 'Primordial Verdant World-Wood Dragon', baseDesc: 'lithe sinuous emerald-jade Eastern spirit dragon with carved living cedar-wood antlers sprouting glowing spring blossoms and luminous teal-gold dragon scales', evoDesc: 'ascended True God World-Tree Dragon crowned with blooming golden-emerald canopy antlers, radiant translucent jade wing-fronds and orbiting emerald spirit-pearls' },
  { id: 'ngoc_diep_linh_tuan', name: 'Ngọc Điệp Linh Tuần', el: 'Mộc', species: 'Jade-Antlered Blossom Spirit Stag', baseDesc: 'graceful snow-emerald sacred forest stag with translucent crystal-jade branching antlers carrying hovering iridescent teal-gold spirit butterflies', evoDesc: 'ascended True God Emerald Stag wearing sculpted champagne-gold botanical barding, luminous crystal-butterfly halo behind towering blossom-crowned antlers' },
  { id: 'huyen_hai_giao_long', name: 'Huyền Hải Giao Long', el: 'Thủy', species: 'Deep-Abyss Sapphire Flood-Dragon Serpent', baseDesc: 'sleek deep-sapphire and moon-silver aquatic flood-dragon with translucent turquoise fin-crests, swirling abyssal water pearls and pearl-barbel whiskers', evoDesc: 'ascended True God Abyssal Sea-Dragon crowned with a sculpted silver-sapphire trident crest, flowing luminescent cyan tidal ribbons and rotating pearl-water ring' },
  { id: 'huyen_suong_tuyet_cau', name: 'Huyền Sương Tuyết Cầu', el: 'Thủy', species: 'Frost-Crystal Sacred Arctic Celestial Hound', baseDesc: 'noble pure beast-form snow-white arctic celestial hound with translucent frost-sapphire ice-crystal crest, five swirling frosted vapor-fur tails, calm ice-blue eyes and rounded furry wolfhound ears', evoDesc: 'ascended True God Glacial Celestial Hound crowned with a sculpted frost-silver diamond diadem, armored sapphire-crystal shoulder plates and rotating delicate snowflake crystal halo' },
  { id: 'xich_huyet_tam_tuc_o', name: 'Xích Huyết Tam Túc Ô', el: 'Hỏa', species: 'Scarlet Three-Legged Solar Raven', baseDesc: 'fierce majestic crimson-obsidian celestial solar crow perched mid-flight with blazing vermilion-gold solar plumage and glowing golden eye-markings (3 talons clearly balanced)', evoDesc: 'ascended True God Solar Sun-Crow enveloped in forged gold solar-wheel corona rings, blinding molten-gold wing-tip feathers and crisp radiant amber-flame trails' },
  { id: 'phan_thien_diem_ky_lan', name: 'Phần Thiên Diễm Kỳ Lân', el: 'Hỏa', species: 'Heaven-Burning Flame Qilin', baseDesc: 'noble scarlet-gold scaled Xianxia Fire Qilin with blazing golden lion-mane flames, sculpted jade-crimson dragon antlers and fiery hoof sparks', evoDesc: 'ascended True God Imperial Flame Qilin armored in sculpted molten-gold and ruby-crimson neck plates, crowned by a towering blazing solar Qilin halo' },
  { id: 'con_lon_huyen_qui', name: 'Côn Lôn Huyền Quy', el: 'Thổ', species: 'Kunlun Profound Jade-Mountain Tortoise', baseDesc: 'ancient imposing obsidian-basalt and imperial gold-veined divine tortoise with a miniature floating jade mountain spire sculpted upon its hexagonal carapace', evoDesc: 'ascended True God Kunlun Bastion Tortoise bearing an illuminated golden Bagua citadel shell encircled by four floating monolithic earth-seal pillars' },
  { id: 'hau_tho_kim_su_vuong', name: 'Hậu Thổ Kim Sư Vương', el: 'Thổ', species: 'Sovereign Earth-Gold Guardian Lion', baseDesc: 'powerful amber-gold and warm-obsidian Xianxia temple guardian lion with sculpted spiral stone-gold mane curls and glowing topaz third-eye rune', evoDesc: 'ascended True God Imperial Bastion Lion clad in heavy forged bronze-gold lion armor pauldrons with an imposing geometric earth-crest solar shield halo' },
  { id: 'tu_dien_loi_ung_vuong', name: 'Tử Điện Lôi Ưng Vương', el: 'Lôi', species: 'Violet-Lightning Sovereign Thunder Hawk', baseDesc: 'razor-sharp amethyst-silver and obsidian storm-hawk with crackling electric-violet wingtip primaries and fierce golden lightning-bolt brow crests', evoDesc: 'ascended True God Storm-King Eagle framed by a rotating ring of six glowing miniature violet thunder-drums and razor-crisp golden-cyan plasma wing armor' },
  { id: 'cuu_thien_loi_giao', name: 'Cửu Thiên Lôi Giao', el: 'Lôi', species: 'Nine-Heavens Indigo Thunder Wyrm', baseDesc: 'serpentine royal-indigo and platinum-silver sky thunder-wyrm coiled around a levitating violet storm pearl with electric-blue mane spines', evoDesc: 'ascended True God Empyrean Thunder Wyrm wearing sculpted silver-gold cloud-armor collars, framed by crisp interlocking violet lightning haloes' },
  { id: 'nhat_nguyet_thien_hac', name: 'Nhật Nguyệt Thiên Hạc', el: 'Quang', species: 'Sun-Moon Celestial White-Gold Crane', baseDesc: 'poised snow-white immortal spirit crane with sun-gold & silver crescent plumage markings, crimson-ruby crown jewel and twin pure-light tail plumes', evoDesc: 'ascended True God Sun-Moon Crane suspended before an intricate interlocking gold sun and silver crescent-moon celestial astrolabe ring' },
  { id: 'thanh_quang_bach_ma', name: 'Thánh Quang Bạch Mã', el: 'Quang', species: 'Sacred Radiance Celestial Pegasus-Steed', baseDesc: 'noble pure ivory-white celestial winged stallion with crystalline golden horn, pearlescent feathered wings and flowing sunlit white-gold mane', evoDesc: 'ascended True God Radiant Pegasus armored in sculpted champagne-gold unicorn breastplate and radiant arched cathedral-gold halo behind wings' },
  { id: 'u_minh_huyen_bao', name: 'U Minh Huyền Báo', el: 'Ám', species: 'Netherworld Shadow Celestial Panther', baseDesc: 'lithe midnight-obsidian spirit panther marked with glowing violet-crimson shadow runes, ghostly twin shadow-wisp ribbons and fierce amethyst eyes', evoDesc: 'ascended True God Nether Panther clad in razor-edged dark-silver eclipse armor blades, crowned by a cold violet shadow-crescent halo' },
  { id: 'da_sat_minh_vuong_lang', name: 'Dạ Sát Minh Vương Lang', el: 'Ám', species: 'Night-Slayer UnderworldDire Wolf', baseDesc: 'imposing charcoal-black and silver-scarlet hellhound wolf sovereign with bone-silver shoulder spines, blazing crimson eyes and ghostly dark-plum tail mist', evoDesc: 'ascended True God Abyssal Wolf Lord wearing sculpted obsidian-crimson underworld collar armor with glowing scarlet moon-blades orbiting behind' },
  { id: 'hu_khong_tinh_kinh', name: 'Hư Không Tinh Kình', el: 'Hư Không', species: 'Void-Space Astral Sky Whale', baseDesc: 'majestic translucent indigo-crystal celestial sky whale filled inside with swirling miniature nebula stars, silver-edged pectoral fins and glowing aurora trails', evoDesc: 'ascended True God Astral Leviathan Whale adorned with sculpted silver-starlight astrolabe rings encircling its body and faceted void-diamond crown crest' },
  { id: 'thoi_khong_huyen_diep', name: 'Thời Không Huyễn Điệp', el: 'Hư Không', species: 'Space-Time Phantom Celestial Butterfly', baseDesc: 'ethereal crystalline oversized monarch spirit-butterfly with stained-glass iridescent silver-violet clockwork wing filigree and glowing starlight antennae', evoDesc: 'ascended True God Chrono-Phantom Butterfly bearing golden-silver celestial clock-gear astrolabe halos symmetrically framing its radiant prismatic wings' },
  { id: 'hon_nguyen_thai_to_xa', name: 'Hỗn Nguyên Thái Tổ Xà', el: 'Hỗn Độn', species: 'Primordial Chaos Ancestral Winged Serpent', baseDesc: 'mysterious ancient cosmic-violet and molten-gold feathered dragon-serpent coiled gracefully around a swirling primordial chaos-jade core orb', evoDesc: 'ascended True God Primordial Chaos Serpent wearing an imperial dark-gold crown crest, radiant iridescent chaos-plume halo and orbiting rune-tablets' },
  { id: 'van_co_tinh_ha_phuong', name: 'Vạn Cổ Tinh Hà Phượng', el: 'Hỗn Độn', species: 'Eternal Star-River Cosmic Phoenix', baseDesc: 'magnificent iridescent rose-gold and nebula-violet cosmic phoenix with sweeping five-plume starlight tail feathers and sparkling stardust crest', evoDesc: 'ascended True God Eternal Star-Phoenix crowned with a blazing champagne-gold solar tiara and grand concentric cosmic star-ring halo behind crystal wings' },
];

// =========================================================================
// BATCH 3 + 4 SPEC: 13 HON NGUYEN PETS (5 KEMO + 3 ELF + 5 ANGEL) & 13 SIGNATURE SETS
// =========================================================================
const BATCH_3_HON_NGUYEN_LINES = [
  // ---- 5 NEW KEMONOMIMI ----
  {
    id: 'ngoc_ho_tien_co',
    group: 'Kemonomimi',
    el: 'Thủy',
    baseName: 'Ngọc Hồ Tiên Cơ',
    evoName: 'Ngọc Hồ Tiên Cơ (Chân Thần)',
    hnName: '« Băng Ngọc - Cửu Thiên Hồ Hậu »',
    speciesNote: 'Snow-blue aquatic ice-jade nine-tailed fox maiden with tall lush fluffy frost-white fox ears adorned with sapphire-pearl ear-chains (ZERO pointed Elf ears)',
    baseVisual: 'translucent frost-blue and ivory silk Xianxia robes, silver-jade fox hairpin, serene ice-blue eyes, three luminous frost-jade fox tails curving gracefully behind',
    evoVisual: 'crowned with a sculpted silver-sapphire ice-lotus fox diadem, six radiant crystalline frost-fox tails, floating ice-petal crescent halo and shimmering turquoise silk ribbons',
    hnVisual: 'sovereign Winter Ice-Fox Queen wearing a towering forged platinum and aquamarine nine-tail imperial crown, nine ethereal diamond-frost fox tails fanning symmetrically behind embroidered midnight-sapphire & white fur-trimmed celestial robes',
    medallionVibe: 'gentle alluring serene icy-grace celestial fox-goddess smile (matching authentic Kemo beast-spirit charm, ZERO scowl, ZERO pointed Elf ears)',
    medallionCrest: 'sculpted frost-lotus, sapphire fox-tail crest & icy pearl clasps at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_ngoc_ho_tien_co', wName: '« Băng Ngọc Cửu Vĩ Huyền Phiến »', wDesc: 'Ornate forged silver-and-translucent-sapphire folding war fan shaped like unfurling crystal fox-tails cradling a glowing frost pearl heart',
      gId: 'sig_gem_ngoc_ho_tien_co', gName: '« Huyền Băng Hồ Tâm Thần Ngọc »', gDesc: 'Heart-cut glacial aquamarine crystal orb suspended inside a sculpted platinum nine-tail fox cradle halo',
      sId: 'sig_soul_ngoc_ho_tien_co', sName: '« Cửu Thiên Băng Hồ Pháp Hồn »', sDesc: 'Luminous translucent sapphire spirit nine-tailed fox silhouette crest coiled gracefully inside an icy silver Bagua lotus ring',
    },
  },
  {
    id: 'huyen_ung_nu_de',
    group: 'Kemonomimi',
    el: 'Lôi',
    baseName: 'Huyền Ưng Nữ Đế',
    evoName: 'Huyền Ưng Nữ Đế (Chân Thần)',
    hnName: '« Cửu Tiêu - Lôi Ưng Thần Đế »',
    speciesNote: 'Thunder-hawk imperial avian maiden with sleek indigo-gold feathered hawk wing-ear cuffs at human temples & twin symmetrical storm-indigo wings (strictly normal slender human hands and human feet in heels — ZERO bird claws, ZERO talons, ZERO pointed Elf ears)',
    baseVisual: 'sharp amber-violet storm eyes, windswept midnight-indigo & silver-streaked hair, sleek navy-gold martial Xianxia silks with crackling feather brocade',
    evoVisual: 'forged violet-gold hawk-crest imperial crown, expanded multi-layered lightning-edged hawk wings, arcing electric-violet plasma feather halo',
    hnVisual: 'supreme Thunder-Hawk Empress levitating with radiant twin indigo-platinum celestial storm wings, gilded storm-eagle sovereign diadem, floating lightning-feather storm halo behind imperial indigo-and-gold brocade battle robes',
    medallionVibe: 'fierce, noble, composed thunder-empress pride looking forward at natural portrait angle (ZERO downward Elf sneer, ZERO pointed Elf ears)',
    medallionCrest: 'sculpted storm-hawk crest, lightning talon filigree & amethyst feather clasps at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_huyen_ung_nu_de', wName: '« Cửu Tiêu Lôi Dực Thần Kích »', wDesc: 'Sleek violet-obsidian and burnished-gold thunder-hawk crescent halberd featuring twin swept metallic hawk-wing crossguards and crackling lightning spear tip',
      gId: 'sig_gem_huyen_ung_nu_de', gName: '« Lôi Phạt Ưng Nhãn Đạo Châu »', gDesc: 'Faceted slit-iris imperial storm-amethyst hawk-eye gemstone gripped cleanly inside twin forged gold falcon-wing clasps',
      sId: 'sig_soul_huyen_ung_nu_de', sName: '« Cửu Tiêu Lôi Ưng Chiến Hồn »', sDesc: 'Radiant electric-violet spirit storm-eagle crest with spread wings crackling cleanly inside a silver thunder-drum halo',
    },
  },
  {
    id: 'bich_loc_thanh_nu',
    group: 'Kemonomimi',
    el: 'Mộc',
    baseName: 'Bích Lộc Thánh Nữ',
    evoName: 'Bích Lộc Thánh Nữ (Chân Thần)',
    hnName: '« Vạn Sinh - Bích Lộc Thần Hậu »',
    speciesNote: 'Sacred emerald wood-deer spirit maiden with graceful rounded doe ears and branching carved jade-blossom deer antlers (ZERO pointed Elf ears)',
    baseVisual: 'warm emerald-hazel doe eyes, flowing mint-green & champagne-ivory hair braided with tiny white blossoms, layered celadon-emerald flowing goddess silks',
    evoVisual: 'branching glowing translucent emerald antlers crowned in golden spring flowers, luminous botanical aura ring, carved gold-jade floral staff',
    hnVisual: 'supreme World-Forest Jade Deer Goddess crowned with towering gilded emerald-coral World-Tree antlers teeming with iridescent spirit blossoms and glowing jade-gold sanctuary robes',
    medallionVibe: 'serene spring-meadow warmth & gentle forest-goddess grace with rounded doe ears and jade antlers cleanly breaking the rim (ZERO scowl, ZERO Elf ears)',
    medallionCrest: 'sculpted emerald lotus blossoms, curving jade antler scrollwork & dewdrop pearl clasps at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_bich_loc_thanh_nu', wName: '« Vạn Sinh Bích Lộc Thần Trượng »', wDesc: 'Slender carved white-jade and champagne-gold botanical scepter crowned by intertwined miniature deer-antler arches holding a glowing emerald World-Seed gem',
      gId: 'sig_gem_bich_loc_thanh_nu', gName: '« Bích Thủy Sinh Cơ Đạo Ngọc »', gDesc: 'Cabochon vivid spring-emerald crystal gem encircled by golden carved antlers and blossoming white-jade spirit flowers',
      sId: 'sig_soul_bich_loc_thanh_nu', sName: '« Vạn Sinh Linh Lộc Pháp Hồn »', sDesc: 'Ethereal luminous mint-jade spirit stag silhouette emblem leaping cleanly inside a golden leaf-wreath spirit seal',
    },
  },
  {
    id: 'xich_long_nu_vuong',
    group: 'Kemonomimi',
    el: 'Hỏa',
    baseName: 'Xích Long Nữ Vương',
    evoName: 'Xích Long Nữ Vương (Chân Thần)',
    hnName: '« Phần Diệm - Xích Long Đế Hậu »',
    speciesNote: 'Crimson flame dragon queen with sculpted ruby-gold curving imperial dragon horns, subtle shimmering crimson temple scales and dragon tail (ZERO pointed Elf ears)',
    baseVisual: 'blazing molten-amber dragon eyes, cascading scarlet-vermilion hair with golden dragon hairpins, rich ruby-crimson and obsidian Xianxia dragon-scale silk gown',
    evoVisual: 'forged solar-gold dragon-horn diadem, roaring swirling vermilion-gold flame dragon spirit ribbon behind her back, radiant imperial flame armor sleeves',
    hnVisual: 'supreme Vermilion Dragon Empress crowned with blazing crimson-crystal branching dragon horns, translucent scarlet dragon-scale cloak, towering solar-flame halo orb behind gilded vermilion robes',
    medallionVibe: 'charismatic fiery dragon-queen majesty & proud sovereign warmth (authentic dragon horns overlapping inner bezel, ZERO Elf ears)',
    medallionCrest: 'sculpted crimson flame-dragon crests, blazing ruby scales & golden dragon-claw clasps at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_xich_long_nu_vuong', wName: '« Phần Diệm Xích Long Thần Thương »', wDesc: 'Imperial scarlet-crimson and liquid-gold dragon-lance whose blazing blade emerges cleanly from sculpted gilded ruby dragon jaws',
      gId: 'sig_gem_xich_long_nu_vuong', gName: '« Viêm Hoàng Long Châu Đạo Bích »', gDesc: 'Blazing fiery-ruby Dragon-Pearl core suspended cleanly inside a coiled forged molten-gold imperial flame-dragon ring',
      sId: 'sig_soul_xich_long_nu_vuong', sName: '« Phần Thiên Xích Long Chiến Hồn »', sDesc: 'Radiant translucent vermilion flame-dragon coiled silhouette crest glowing inside a sculpted gold solar-flame seal',
    },
  },
  {
    id: 'ngan_lang_vuong_co',
    group: 'Kemonomimi',
    el: 'Kim',
    baseName: 'Ngân Lang Vương Cơ',
    evoName: 'Ngân Lang Vương Cơ (Chân Thần)',
    hnName: '« Phá Quân - Ngân Lang Kiếm Hậu »',
    speciesNote: 'Silver-blade celestial wolf maiden with tall fluffy silver-platinum wolf ears with white inner fur & silver ear-rings, plus bushy silver wolf tail (ZERO pointed Elf ears)',
    baseVisual: 'cool sharp ice-silver & pale-gold wolf eyes, sleek waist-length moonlight-silver hair in a high martial ponytail, fitted ivory-platinum & slate swordswoman Xianxia silk armor',
    evoVisual: 'platinum crescent-sword wolf crown, floating crescent ring of six luminous white-gold flying spirit daggers framing her shoulders, billowing silver cloak',
    hnVisual: 'supreme Silver-Wolf Sword Queen clad in forged white-gold & moonlight-platinum imperial blade-silk robes, crowned with radiant wolf-crest sword tiara and twin silver sword-halos',
    medallionVibe: 'calm, razor-sharp, proud noble silver-wolf sword-maiden composure with crisp fluffy wolf ears (ZERO downward Elf sneer, ZERO pointed Elf ears)',
    medallionCrest: 'sculpted silver wolf emblem, crossed miniature sword-hilts & icy-diamond clasps at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_ngan_lang_vuong_co', wName: '« Phá Quân Ngân Lang Tuyệt Kiếm »', wDesc: 'Sleek mirror-silver and pale-gold broad celestial longsword with sculpted snarling silver wolf-head crossguard and moonlight tassel',
      gId: 'sig_gem_ngan_lang_vuong_co', gName: '« Bạch Ngân Lang Ấn Kiếm Bích »', gDesc: 'Octagonal icy-diamond and platinum wolf-fang shield-medallion housing a blazing silver sword-star core',
      sId: 'sig_soul_ngan_lang_vuong_co', sName: '« Phá Quân Ngân Lang Kiếm Hồn »', sDesc: 'Luminous translucent silver-platinum spirit wolf silhouette howling calmly before crossed spirit-sword crests',
    },
  },
  // ---- 3 NEW ANTI-HERO FEMALE ELVES ----
  {
    id: 'han_suong_elf',
    group: 'Elf',
    el: 'Thủy',
    baseName: 'Hàn Sương Tinh Linh Nữ Đế',
    evoName: 'Hàn Sương Tinh Linh Nữ Đế (Chân Thần)',
    hnName: '« Vĩnh Đông - Hàn Sương Nữ Đế »',
    speciesNote: 'Anti-hero icy female High Elf Empress strictly anchoring on elf_female_antihero_ref.jpg with long sleek horizontal pointed Elf ears (ZERO animal ears), frost-silver eyelashes & cold arrogant slay gaze',
    baseVisual: 'icy pale-blue cascading elf hair, piercing arctic-cyan eyes looking down imperiously, dark sapphire-obsidian & frost-lace high-collared Gothic-Xianxia gown',
    evoVisual: 'jagged platinum ice-crown, translucent frozen-crystal veil & floating sapphire frost-spear array behind her slender figure',
    hnVisual: 'Eternal Winter Elf Sovereign wearing a towering forged platinum-and-diamond glacier crown, frosted sapphire-velvet sovereign cape with sharp crystalline ice-petal halo',
    medallionVibe: 'slight low-angle upward camera + cold, arrogant, ruthless "slay" downward sovereign Elf Empress gaze + long horizontal pointed Elf ears (strictly matching hn_medallion_ref_1..3 aesthetic)',
    medallionCrest: 'sculpted frost-rose thorns, sharp crystal icicles & deep-sapphire compass gems at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_han_suong_elf', wName: '« Vĩnh Đông Hàn Sương Đế Kích »', wDesc: 'Cold aristocratic Gothic-Xianxia silver glacier-ice polearm halberd with translucent pale-cyan crystal blade and frost-crown filigree collar',
      gId: 'sig_gem_han_suong_elf', gName: '« Tuyệt Sương Băng Ngục Đạo Tâm »', gDesc: 'Sharp hexagonal deep-sapphire crystal cage forged in cold platinum frost-thorns encasing a frozen pale-cyan star diamond',
      sId: 'sig_soul_han_suong_elf', sName: '« Vĩnh Đông Hàn Sương Linh Hồn »', sDesc: 'Icy luminous platinum-blue snowflake crest enclosing a regal ghostly-sapphire Elven winter crown emblem',
    },
  },
  {
    id: 'tram_nguyet_elf',
    group: 'Elf',
    el: 'Ám',
    baseName: 'Trầm Nguyệt Tinh Linh Nữ Hoàng',
    evoName: 'Trầm Nguyệt Tinh Linh Nữ Hoàng (Chân Thần)',
    hnName: '« Nguyệt Thực - Trầm Nguyệt Đế Hậu »',
    speciesNote: 'Anti-hero dark-moon female Elf Queen strictly anchoring on elf_female_antihero_ref.jpg with long sleek horizontal pointed Elf ears (ZERO animal ears) & cold moon-eclipse sovereign gaze',
    baseVisual: 'waist-length obsidian-violet hair with silver moonlight sheen, glowing crimson-violet crescent eyes, dark velvet plum-black & silver moon-lace high-slit royal gown',
    evoVisual: 'silver-and-obsidian crescent moon tiara, twin orbiting silver eclipse moon-rings framing her silhouette with dark indigo-violet moonlight ribbons',
    hnVisual: 'Eclipse Sovereign Dark Elf Empress clad in opulent dark-indigo, silver and blood-amethyst royal vestments with a towering crescent-eclipse moon crown & fractured dark-moon ring halo',
    medallionVibe: 'slight low-angle upward camera + cold, arrogant, ruthless "slay" downward sovereign Elf Queen gaze + long horizontal pointed Elf ears',
    medallionCrest: 'sculpted black-rose blooms, crescent eclipse blades & deep-amethyst compass gems at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_tram_nguyet_elf', wName: '« Nguyệt Thực Trầm Nguyệt Ma Liêm »', wDesc: 'Graceful lethal silver-obsidian moon-eclipse scythe whose curved double crescent blade glows with violet eclipse moonlight and dangling dark pearl chains',
      gId: 'sig_gem_tram_nguyet_elf', gName: '« Ám Nguyệt Thực Tâm Thần Ngọc »', gDesc: 'Iridescent black-amethyst eclipse moonstone suspended inside interlocking silver crescent bezels and thorny gothic filigree',
      sId: 'sig_soul_tram_nguyet_elf', sName: '« Nguyệt Thực Ám Nguyệt Đế Hồn »', sDesc: 'Eerie violet-silver lunar eclipse crown seal encircled by razor-crisp dark-moon crescent runes',
    },
  },
  {
    id: 'tinh_hai_elf',
    group: 'Elf',
    el: 'Hư Không',
    baseName: 'Tinh Hải Tinh Linh Nữ Vương',
    evoName: 'Tinh Hải Tinh Linh Nữ Vương (Chân Thần)',
    hnName: '« Vô Tận - Tinh Hải Tinh Linh Đế »',
    speciesNote: 'Anti-hero cosmic-void female Elf Queen strictly anchoring on elf_female_antihero_ref.jpg with long sleek horizontal pointed Elf ears (ZERO animal ears) & cool cosmic sovereign poise',
    baseVisual: 'iridescent starlight-lavender & midnight-blue hair filled with micro-sparkles, luminous silver-violet eyes, dark astral-silk gown trimmed in forged champagne-silver filigree',
    evoVisual: 'sculpted silver cosmic-starlight diadem, floating holographic silver-violet planetary astrolabe halo circling her shoulders',
    hnVisual: 'Infinite Star-Sea Elf Sovereign wearing an imperial platinum cosmic crown, starry nebula-silk high-collared mantle and radiant multi-ring void astrolabe halo',
    medallionVibe: 'slight low-angle upward camera + cold, arrogant, ruthless "slay" downward cosmic Elf Queen gaze + long horizontal pointed Elf ears',
    medallionCrest: 'sculpted void-star compasses, silvery nebula-thorns & iridescent amethyst-opal compass gems at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_tinh_hai_elf', wName: '« Vô Tận Tinh Hải Hư Kiếm »', wDesc: 'Slender astral-silver Void Estoc Rapier forged with a deep cosmic nebula crystal core along the blade and ornate silver planetary-ring basket guard',
      gId: 'sig_gem_tinh_hai_elf', gName: '« Tinh Hải Hư Vô Thiên La Ngọc »', gDesc: 'Multi-ringed platinum cosmic armillary sphere cradling a faceted swirling indigo-silver galaxy starstone',
      sId: 'sig_soul_tinh_hai_elf', sName: '« Vô Tận Tinh Hải Đế Hồn »', sDesc: 'Luminous silvery-violet eight-pointed astral star crest ringed by suspended crystalline space-time astrolabe arcs',
    },
  },
  // ---- 5 NEW RACE: ANGELS (is_angel: true • ALL HIGH SPD • SUPPORT / SHOCK DPS / REFLECT FALLEN / DEFENDER / HYBRID) ----
  {
    id: 'thanh_linh_angel',
    group: 'Angel',
    el: 'Quang',
    roleArchetype: 'Support Heal • Thánh Khiết Hiền Hòa',
    baseName: 'Thánh Linh Dục Quang Thiên Sứ',
    evoName: 'Thánh Linh Dục Quang Thiên Sứ (Chân Thần)',
    hnName: '« Thánh Ca - Dục Quang Thiên Hậu »',
    speciesNote: '100% FEMALE pure radiant Xianxia-Celestial Seraph Angel (human ears ONLY — ZERO Elf ears, ZERO beast ears), twin symmetrical luminous snow-white & warm champagne-gold feathered angel wings (2 wings only), anatomically harmonious slender human hands',
    baseVisual: 'warm gentle luminous amber-gold eyes with soft serene compassionate smile, flowing sunlit ivory-blonde hair, floating slender golden halo, pure layered ivory-silk & warm gold Seraph healer gown adorned with pearl lilies',
    evoVisual: 'tall sculpted sun-gold lily-seraph diadem, radiant double-layered white-gold feathered wings glowing with healing sunlight motes, hovering golden healing-hymn harp crest',
    hnVisual: 'Supreme Celestial Healing Seraph Empress clad in cathedral-ivory, pearl & luminous white-gold sanctuary vestments, expansive sun-feathered angel wings, radiant golden lotus-crown and sacred sunlit Sanctuary halo',
    medallionVibe: 'natural eye-level portrait brimming with warm, pure, gentle celestial Seraph compassion & serene angel grace (warm kind smile, soft radiant halo, human ears ONLY — ZERO scowl, ZERO Elf/animal ears)',
    medallionCrest: 'sculpted ivory-gold celestial lilies, soft feathered wing-tips & sunlit golden-amber compass diamonds at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_thanh_linh_angel', wName: '« Thánh Ca Dục Quang Thánh Cầm »', wDesc: 'Universal Angel Relic (strong on any owner): Ornate forged ivory-gold Seraph Celestial Harp framed by twin sculpted dove-gold angel wings with radiant golden light strings',
      gId: 'sig_gem_thanh_linh_angel', gName: '« Dục Quang Thánh Tâm Bảo Châu »', gDesc: 'Universal Angel Relic: Warm luminous golden sun-diamond orb cushioned cleanly in twin upturned ivory-gold sculpted angel wings',
      sId: 'sig_soul_thanh_linh_angel', sName: '« Thánh Ca Quang Dực Chi Hồn »', sDesc: 'Universal Angel Relic: Radiant ivory-and-gold symmetrical seraph-wing halo enclosing a luminous golden sacred healing chalice emblem',
    },
  },
  {
    id: 'loi_phat_angel',
    group: 'Angel',
    el: 'Lôi',
    roleArchetype: 'DPS Shock • Slay Vương Quyền',
    baseName: 'Lôi Phạt Thiên Giới Nữ Thần',
    evoName: 'Lôi Phạt Thiên Giới Nữ Thần (Chân Thần)',
    hnName: '« Cửu Thiên - Lôi Phạt Thần Sứ »',
    speciesNote: '100% FEMALE regal commanding Thunder Archangel Queen (human ears ONLY — ZERO Elf ears, ZERO beast ears), twin symmetrical metallic-gold & electric-indigo storm-feathered angel wings (2 wings only), anatomically harmonious slender human hands',
    baseVisual: 'piercing electric-violet and gold eyes with bold commanding "slay" queen confidence, flowing platinum-silver hair tipped in electric violet, crisp white-gold & royal-indigo high-collared Archangel battle silks with spiked lightning halo',
    evoVisual: 'forged sharp lightning-archangel crown, dazzling violet-gold plasma-edged feathered wings, orbiting crackling golden thunder-spear emblems',
    hnVisual: 'Supreme Celestial Lightning Archangel Sovereign armored in sculpted white-gold and electric-amethyst battle-silks, blazing golden-violet jagged thunder halo & triumphant outstretched storm wings',
    medallionVibe: 'commanding fierce regal "slay" Archangel Queen confidence looking boldly forward (sharp charismatic royal pride, jagged golden storm halo, human ears ONLY — ZERO Elf/animal ears)',
    medallionCrest: 'sculpted golden thunderbolts, sharp gilded wing-pinions & vivid electric-amethyst compass gems at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_loi_phat_angel', wName: '« Cửu Thiên Lôi Phạt Thần Thương »', wDesc: 'Universal Angel Relic (strong on any owner): Sleek high-speed white-gold and electric-violet Archangel Lightning Lance featuring twin swept angel-wing crossguards and crackling plasma-spear tip',
      gId: 'sig_gem_loi_phat_angel', gName: '« Lôi Đế Thiên Dực Tốc Ngọc »', gDesc: 'Universal Angel Relic: Faceted electric-violet storm diamond ringed by razor-crisp golden wing-blade arcs',
      sId: 'sig_soul_loi_phat_angel', sName: '« Cửu Thiên Lôi Dực Chi Hồn »', sDesc: 'Universal Angel Relic: High-contrast gold and indigo storm-seraph wing crest flashing cleanly inside a lightning-ring seal',
    },
  },
  {
    id: 'doa_lac_angel',
    group: 'Angel',
    el: 'Ám',
    roleArchetype: 'DPS Phản Đòn • Phản Anh Hùng Fallen Angel',
    baseName: 'Đọa Lạc Huyết Dực Thiên Sứ',
    evoName: 'Đọa Lạc Huyết Dực Thiên Sứ (Chân Thần)',
    hnName: '« Đọa Thiên - Huyết Dực Ma Sứ »',
    speciesNote: '100% FEMALE cold anti-hero Fallen Seraph Angel (human ears ONLY — ZERO Elf ears, ZERO beast ears), twin symmetrical obsidian-black feathered angel wings veined in glowing crimson-ruby (2 wings only), anatomically harmonious slender human hands',
    baseVisual: 'cold ruthless crimson-ruby eyes with sharp anti-hero poise, cascading jet-black hair with blood-red highlights, shattered dark-gold halo, crimson-obsidian corseted Xianxia-Gothic fallen archangel gown',
    evoVisual: 'obsidian-and-crimson thorny crown, sweeping black-feathered archangel wings dripping with luminous ruby light filaments, floating dark-mirror shield fragments',
    hnVisual: 'Supreme Fallen Seraph Empress clad in sculpted obsidian, liquid-platinum and crimson-silk sovereign vestments, shattered radiant blood-gold halo and expansive obsidian-ruby wings',
    medallionVibe: 'slight low-angle upward cold ruthless anti-hero Fallen Angel "slay" gaze + shattered obsidian-ruby crown filigree overlapping rim (human ears ONLY — ZERO Elf/animal ears)',
    medallionCrest: 'sculpted obsidian-crimson wing-thorns, shattered mirror-crests & blood-ruby compass jewels at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_doa_lac_angel', wName: '« Đọa Thiên Huyết Dực Ma Kiếm »', wDesc: 'Universal Angel Relic (strong on any owner): Deadly obsidian-silver and blood-ruby Fallen Seraph Greatsword with asymmetrical crimson-tipped angel-wing crossguard',
      gId: 'sig_gem_doa_lac_angel', gName: '« Huyết Dực Phản Kính Thần Ngọc »', gDesc: 'Universal Angel Relic: Mirror-polished faceted blood-ruby reflection mirror framed by black-platinum thorny fallen angel wings',
      sId: 'sig_soul_doa_lac_angel', sName: '« Đọa Thiên Huyết Dực Chiến Hồn »', sDesc: 'Universal Angel Relic: Dramatic obsidian-and-crimson fallen seraph wings framing a glowing shattered eclipse halo emblem',
    },
  },
  {
    id: 'thanh_thu_angel',
    group: 'Angel',
    el: 'Thổ',
    roleArchetype: 'Defender • Hộ Vệ Thánh Thành',
    baseName: 'Thánh Thủ Kim Giáp Thiên Sứ',
    evoName: 'Thánh Thủ Kim Giáp Thiên Sứ (Chân Thần)',
    hnName: '« Bất Diệt - Thánh Thành Thủ Hộ Sứ »',
    speciesNote: '100% FEMALE dignified Golden-Bastion Guardian Angel Knight (human ears ONLY — ZERO Elf ears, ZERO beast ears), twin symmetrical armored burnished-gold & ivory feathered wings (2 wings only), anatomically harmonious slender human hands',
    baseVisual: 'calm resolute amber-emerald eyes with noble bastion-knight dignity, braided champagne-gold hair, ivory-and-forged-gold armored paladin dress with emerald-jade shield clasps',
    evoVisual: 'sculpted imperial gold fortress-crest circlet, heavy gilded armored wing-shields layered neatly behind snow-ivory feathers, octagonal golden Sanctuary ring',
    hnVisual: 'Supreme Bastion Guardian Archangel clad in royal white-gold and emerald-enamel paladin ceremonial armor-silks, grand armored sun-gold angel wings & fortress crown',
    medallionVibe: 'dignified, resolute, unyielding Sanctuary Guardian Archangel nobility with calm protective poise (human ears ONLY — ZERO scowl, ZERO Elf/animal ears)',
    medallionCrest: 'sculpted golden bastion shields, layered fortress-feather armor plates & faceted emerald-topaz compass jewels at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_thanh_thu_angel', wName: '« Bất Diệt Thánh Thành Thần Thuẫn Kích »', wDesc: 'Universal Angel Relic (strong on any owner): Majestic gilded gold-and-emerald Angelic Bastion Shield-Halberd blending a sculpted winged kite-shield guard with a gleaming golden lance head',
      gId: 'sig_gem_thanh_thu_angel', gName: '« Thánh Thành Kim Dực Hộ Tâm Ngọc »', gDesc: 'Universal Angel Relic: Faceted golden-emerald fortress-octagon crystal guarded by twin interlocking sculpted gold armored angel wings',
      sId: 'sig_soul_thanh_thu_angel', sName: '« Thánh Thành Kim Dực Thủ Hộ Hồn »', sDesc: 'Universal Angel Relic: Imposing golden-ivory fortress shield crest supported by crisp armored angel wings',
    },
  },
  {
    id: 'tinh_khong_angel',
    group: 'Angel',
    el: 'Hư Không',
    roleArchetype: 'Hybrid • Phản Anh Hùng Tinh Không Thẩm Phán',
    baseName: 'Tinh Không Đoạn Tội Thiên Sứ',
    evoName: 'Tinh Không Đoạn Tội Thiên Sứ (Chân Thần)',
    hnName: '« Thẩm Phán - Tinh Không Đế Sứ »',
    speciesNote: '100% FEMALE aloof cosmic-judgment anti-hero Angel Sovereign (human ears ONLY — ZERO Elf ears, ZERO beast ears), twin symmetrical prismatic starlight-silver & void-violet feathered angel wings (2 wings only), anatomically harmonious slender human hands',
    baseVisual: 'aloof penetrating silver-amethyst eyes, long shimmering pale-silver & midnight-cosmos hair, sleek obsidian-white & platinum celestial judge gown with rotating miniature halo scales',
    evoVisual: 'floating platinum cosmic balance-scale tiara, iridescent star-nebula feathered wings flecked with silver stars, twin cosmic astrolabe judgment rings',
    hnVisual: 'Supreme Cosmic Judgment Archangel Empress in celestial midnight-indigo, platinum & prism-crystal sovereign robes with radiant starry seraph wings & grand cosmic judgment astrolabe halo',
    medallionVibe: 'aloof, superior, icy-regal anti-hero Celestial Judgment Angel "slay" poise (prismatic halo & winged astrolabe crown filigree breaking 12 o’clock, human ears ONLY — ZERO Elf/animal ears)',
    medallionCrest: 'sculpted judgment scales, starry platinum wing-pinions & iridescent void-amethyst compass gems at 8 / 6 / 4 o’clock',
    sig: {
      wId: 'sig_weapon_tinh_khong_angel', wName: '« Thẩm Phán Tinh Không Thiên Cân Kiếm »', wDesc: 'Universal Angel Relic (strong on any owner): Slender prismatic platinum-and-cosmos Seraph Judgment Greatsword whose crossguard forms twin cosmic balance-wings around a starry void orb',
      gId: 'sig_gem_tinh_khong_angel', gName: '« Tinh Không Đoạn Tội Thời Không Ngọc »', gDesc: 'Universal Angel Relic: Floating silver armillary prism enclosing a void-purple cosmic diamond flanked by iridescent starry angel feathers',
      sId: 'sig_soul_tinh_khong_angel', sName: '« Thẩm Phán Tinh Không Thiên Sứ Hồn »', sDesc: 'Universal Angel Relic: Aloof prismatic cosmic judgment-scale emblem framed by luminous silver star-seraph wings',
    },
  },
];

// =========================================================================
// BATCH 5 SPEC: 30 NEW UNIQUE RELICS + 20 CHAN THAN EVO (WEAPON + GEM) + 10 DOMAINS = 60
// =========================================================================
const BATCH_5_WEAPONS_10 = [
  { id: 'weapon_v27_u_1', name: '« Thái Sơ Vô Thượng Tru Thần Kiếm »', el: 'Hỗn Độn', desc: 'Supreme Chaos Divine Sword forged of dark-purple starlight jade and liquid primordial gold, twin dragon-phoenix wing crossguard cradling a crimson void star-core' },
  { id: 'weapon_v27_u_2', name: '« Thánh Dực Quang Minh Phán Quyết Thương »', el: 'Quang', desc: 'Radiant Archangelic White-Gold Judgment Lance crowned with four sculpted ivory-gold sun-wings and a blinding faceted diamond spearpoint' },
  { id: 'weapon_v27_u_3', name: '« Cửu U Thệ Hồn Huyết Ngục Liêm »', el: 'Ám', desc: 'Cruel obsidian-and-blood-ruby Netherworld Sovereign Scythe with twin curved crescent blades and glowing scarlet soul-lantern chains' },
  { id: 'weapon_v27_u_4', name: '« Tử Tiêu Thiên Phạt Cửu Lôi Kích »', el: 'Lôi', desc: 'Crackling violet-indigo Nine-Heavens Thunder Halberd arcing plasma between a sculpted silver thunder-dragon axe-crescent and spearhead' },
  { id: 'weapon_v27_u_5', name: '« Bắc Hải Huyền Băng Trấn Hồn Đao »', el: 'Thủy', desc: 'Sleek translucent glacial sapphire Dragon-Sabre veined with silver frost crystals and liquid ocean-pearl tassel knots' },
  { id: 'weapon_v27_u_6', name: '« Kiến Mộc Vạn Sinh Linh Tán »', el: 'Mộc', desc: 'Imperial emerald-jade and spun-gold Celestial Canopy Parasol blooming with luminous white-jade lotus ribs and hanging dewdrop spirit pearls' },
  { id: 'weapon_v27_u_7', name: '« Phần Thiên Cửu Diễm Kim Ô Cung »', el: 'Hỏa', desc: 'Blazing molten-gold and vermilion-ruby Sun-Crow Divine Longbow notched with a hovering crystalline solar flame arrow' },
  { id: 'weapon_v27_u_8', name: '« Bàn Cổ Khai Sơn Huyền Hoàng Phủ »', el: 'Thổ', desc: 'Monumental forged amber-gold and dark-basalt Giant Battle-Axe etched with sacred mountain ridges and glowing golden tectonic veins' },
  { id: 'weapon_v27_u_9', name: '« Thái Bạch Canh Kim Đoạn Không Kiếm »', el: 'Kim', desc: 'Razor-clean mirror-platinum and pale-gold Space-Cleaving Divine Blade surrounded by three tiny crisp orbiting golden sword-shards' },
  { id: 'weapon_v27_u_10', name: '« Hư Vô Tinh Khung Vạn Pháp Luân »', el: 'Hư Không', desc: 'Precision-forged silver-violet Astral Void Chakram-Wheel ringed by eight celestial blade teeth around a swirling cosmic galaxy center' },
];

const BATCH_5_GEMS_10 = [
  { id: 'gem_v27_u_1', name: '« Thái Sơ Vô Cực Hỗn Độn Tâm Châu »', el: 'Hỗn Độn', desc: 'Iridescent magenta-gold and void-violet Primordial Chaos Heart-Orb nested inside interlocking liquid-gold Bagua filigree rings' },
  { id: 'gem_v27_u_2', name: '« Thánh Thành Bất Diệt Quang Thuẫn Ngọc »', el: 'Quang', desc: 'Hexagonal faceted pure white-gold Sanctuary Diamond Shield-Gem embraced by twin gleaming sculpted seraph feathers' },
  { id: 'gem_v27_u_3', name: '« Vĩnh Dạ Huyết Nguyệt Phản Kính Bích »', el: 'Ám', desc: 'Mirror-smooth obsidian and blood-ruby Eclipse Reflection Gem framed by thorny dark-silver batwing filigree' },
  { id: 'gem_v27_u_4', name: '« Cửu Tiêu Chấn Thế Lôi Tâm Bảo Châu »', el: 'Lôi', desc: 'High-voltage amethyst-blue Storm-Core Sphere held tightly inside three curved silver thunder-claws' },
  { id: 'gem_v27_u_5', name: '« Thương Minh Bất Hủ Hải Hoàng Ấn »', el: 'Thủy', desc: 'Crowned deep-sapphire Sea-Emperor Square Jade Seal topped with a carved silver coiled sea-dragon finial' },
  { id: 'gem_v27_u_6', name: '« Vạn Hoa Thanh Tâm Trường Sinh Ngọc »', el: 'Mộc', desc: 'Tear-cut translucent spring-emerald Longevity Jade cradling a blooming miniature golden peach-blossom inside' },
  { id: 'gem_v27_u_7', name: '« Niết Bàn Trọng Sinh Phượng Huyết Châu »', el: 'Hỏa', desc: 'Blazing vermilion-amber Phoenix-Blood Rebirth Orb cradled cleanly by curving molten-gold phoenix tail feathers' },
  { id: 'gem_v27_u_8', name: '« Côn Lôn Hậu Thổ Bất Động Sơn Ấn »', el: 'Thổ', desc: 'Heavy imperial golden-amber and nephrite-jade Mountain Bastion Seal engraved with carved fortress battlements' },
  { id: 'gem_v27_u_9', name: '« Bạch Đế Vạn Kiếm Hộ Thể Kim Bích »', el: 'Kim', desc: 'Faceted champagne-gold & platinum Tiger-Fang Shield-Medallion crossed cleanly behind by two miniature silver sword guards' },
  { id: 'gem_v27_u_10', name: '« Vạn Giới Thời Không Tinh La Bích »', el: 'Hư Không', desc: 'Star-cut silver-indigo Cosmic Armillary Gem orbited by dual crisp platinum temporal-gear astrolabe halos' },
];

const BATCH_5_SOULS_10 = [
  { id: 'soul_v27_u_1', name: '« Hỗn Nguyên Vạn Pháp Chiến Đế Hồn »', el: 'Hỗn Độn', desc: 'Luminous cosmic-violet and molten-gold Imperial Dragon-Phoenix dual-spirit emblem spiraling harmoniously inside a primordial rune ring' },
  { id: 'soul_v27_u_2', name: '« Thánh Dực Tốc Ảnh Thiên Sứ Hồn »', el: 'Quang', desc: 'Radiant champagne-gold twin angelic speed-wing crest glowing around an eight-pointed dawn star core' },
  { id: 'soul_v27_u_3', name: '« U Minh Tịch Diệt Huyết Ma Hồn »', el: 'Ám', desc: 'Dramatic dark-crimson and midnight-violet spectral Abyssal Phantom Mask & twin blade-ribbons inside a silver shadow ring' },
  { id: 'soul_v27_u_4', name: '« Thiên Phạt Thần Lôi Đế Ưng Hồn »', el: 'Lôi', desc: 'Crackling electric-indigo storm-hawk spirit crest crowned with three radiant miniature golden lightning bolts' },
  { id: 'soul_v27_u_5', name: '« Bắc Hải Huyền Vũ Băng Lân Hồn »', el: 'Thủy', desc: 'Transcendent frost-sapphire Black-Tortoise & Serpent interlocking guardian spirit crest on a crystal ice seal' },
  { id: 'soul_v27_u_6', name: '« Thanh Đế Trường Xuân Tiên Hạc Hồn »', el: 'Mộc', desc: 'Graceful spring-emerald celestial Spirit Crane emblem soaring through a sculpted jade cloud-lotus ring' },
  { id: 'soul_v27_u_7', name: '« Phần Thiên Chu Tước Niết Bàn Hồn »', el: 'Hỏa', desc: 'Blazing vermilion-gold Vermilion Bird rebirth silhouette rising inside a crisp ringed solar ember halo' },
  { id: 'soul_v27_u_8', name: '« Hoàng Thiên Hậu Thổ Kỳ Lân Hồn »', el: 'Thổ', desc: 'Majestic imperial-gold armored Earth Qilin head emblem set cleanly inside a heavy golden octagonal fortress seal' },
  { id: 'soul_v27_u_9', name: '« Canh Kim Sát Phạt Bạch Hổ Hồn »', el: 'Kim', desc: 'Fierce razor-sharp platinum-gold White Tiger warrior crest backed by gleaming twin golden sabre hilts' },
  { id: 'soul_v27_u_10', name: '« Hư Không Thời Luân Tinh Điệp Hồn »', el: 'Hư Không', desc: 'Iridescent silver-indigo Phantom Butterfly & Celestial Clockwork Dial emblem shimmering cleanly inside a crisp void halo' },
];

const BATCH_5_DOMAINS_10 = [
  { id: 'domain_unique_26', name: '« Thái Sơ Vạn Pháp Thiên Đạo Vực »', el: 'Thánh Vực', desc: 'rotating multi-layered champagne-gold celestial Daoist astrolabe sanctuary housing a blazing white-gold sun-lotus pillar & twelve luminous rune obelisks' },
  { id: 'domain_unique_27', name: '« Cửu Thiên Thánh Dực Quang Minh Điện »', el: 'Thánh Vực', desc: 'soaring ivory-gold Angelic Cathedral Halo Temple framed by six sculpted luminous feathered marble wings and sun-beam crystal arches' },
  { id: 'domain_unique_28', name: '« Huyết Ngục Đọa Thiên Luân Hồi Trận »', el: 'Minh Vực', desc: 'dark-crimson and obsidian Fallen-Seraph octagonal ritual array ringed by shattered blood-ruby wings and cold ghostly violet soul-lanterns' },
  { id: 'domain_unique_29', name: '« Vạn Kiếm Quy Tông Tử Tiêu Vực »', el: 'Kiếm Vực', desc: 'floating ring of twelve radiant silver-indigo immortal spirit swords encircling a crackling golden lightning mountain-peak seal' },
  { id: 'domain_unique_30', name: '« Thương Minh Hải Hoàng Băng Ngục Giới »', el: 'Huyễn Vực', desc: 'crystalline deep-sapphire abyssal ice-palace dome wrapped by swirling luminous turquoise tidal currents and frozen sea-lotus spires' },
  { id: 'domain_unique_31', name: '« Thanh Đế Vạn Mộc Trường Sinh Vực »', el: 'Trận Vực', desc: 'flourishing emerald-jade ancient World-Tree sanctuary grove encircled by floating golden pollen rings and glowing lotus-dew fountains' },
  { id: 'domain_unique_32', name: '« Phần Thiên Thái Dương Chu Tước Trận »', el: 'Trận Vực', desc: 'blazing molten-gold and scarlet Vermilion-Bird solar magma altar crowned with rotating fiery bronze Bagua rings' },
  { id: 'domain_unique_33', name: '« Côn Lôn Hậu Thổ Trấn Nhạc Điện »', el: 'Trận Vực', desc: 'monumental imperial gold-and-nephrite jade celestial fortress citadel floating atop sculpted bronze cloud-mountains' },
  { id: 'domain_unique_34', name: '« Thời Không Hư Vô Tinh La Giới »', el: 'Huyễn Vực', desc: 'iridescent silver-violet cosmic clockwork void sanctuary framed by interlocking planetary time-gears and twinkling nebula stars' },
  { id: 'domain_unique_35', name: '« Hồng Mông Nguyên Sơ Hỗn Độn Hải »', el: 'Hỗn Độn Vực', desc: 'swirling magenta-crimson and cosmic-gold primordial chaos lotus nebula resting inside a sculpted dark-gold imperial sovereign halo' },
];

// =========================================================================
// BUILDERS FOR BATCHES 1..5 (307 ASSETS TOTAL)
// =========================================================================
function buildBatch1Items() {
  return BATCH_1_UOCNGUYEN_SPECS.map((s, idx) => ({
    index: idx + 1,
    batch: 1,
    id: s.id,
    uid: s.id,
    emoji_key: s.emoji_key === undefined ? s.id : s.emoji_key,
    name_vi: s.name_vi,
    category: 'Batch 1 — 12 Tài Nguyên /uocnguyen (Linh Thụ Ước Nguyện)',
    sub_category: s.sub_category,
    element: s.element,
    rarity: s.rarity,
    target_rel_path: s.target_asset_path,
    target_asset_path: s.target_asset_path,
    target_vault_guild_id: s.emoji_key === null ? null : V26_EMOJI_VAULT_GUILDS[0].id,
    target_vault_label: s.emoji_key === null ? 'Asset Overlay (Không nạp Emoji)' : 'Vault Emoji #1..#6 Auto-Spillover',
    canvas_spec: s.canvas_spec,
    style_references: s.style_references,
    identity_references: [],
    usage_vi: s.usage_vi,
    prompt_en: s.prompt_en,
    negative_constraints: s.negative_constraints,
  }));
}

function buildBatch2Items() {
  const out = [];
  for (let i = 0; i < BATCH_2_SUPREME_BEASTS.length; i += 1) {
    const b = BATCH_2_SUPREME_BEASTS[i];
    out.push({
      index: out.length + 1,
      batch: 2,
      id: b.id,
      uid: b.id,
      emoji_key: b.id,
      name_vi: `${b.name} — Bản Gốc`,
      owner_pet_id: b.id,
      category: 'Batch 2 — 20 Linh Thú Tối Thượng Mới (Thuần Linh Thú)',
      sub_category: 'pet_base',
      element: b.el,
      rarity: 'Tối Thượng',
      stage: 'Bản Gốc (Độc Nhất)',
      target_rel_path: `assets/pets/${b.id}.webp`,
      target_asset_path: `assets/pets/${b.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254,
      style_references: ['kemo_base_ref_lac_anh.webp'],
      identity_references: [],
      usage_vi: `Linh Thú Tối Thượng Độc Nhất mới hệ ${b.el} — Gacha /roll & Đột phá Chân Thần.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Pure sacred non-humanoid spirit-beast character illustration (STRICTLY ZERO humanoid face, ZERO human body, ZERO pointed Elf ears). SUBJECT (${b.name} Base — ${b.species}, ${b.el} Element): Full-body majestic sacred ${b.desc}, crisp silhouette edge, luminous elemental highlights, harmonious natural beast anatomy.`,
      negative_constraints: NEG_BEAST_COMMON,
    });
    out.push({
      index: out.length + 1,
      batch: 2,
      id: `${b.id}_evo`,
      uid: `${b.id}_evo`,
      emoji_key: `${b.id}_evo`,
      name_vi: `${b.name} — Chân Thần`,
      owner_pet_id: b.id,
      category: 'Batch 2 — 20 Linh Thú Tối Thượng Mới (Chân Thần Evo)',
      sub_category: 'pet_evo',
      element: b.el,
      rarity: 'Tối Thượng Chân Thần',
      stage: 'Chân Thần (_evo)',
      target_rel_path: `assets/pets/${b.id}_evo.webp`,
      target_asset_path: `assets/pets/${b.id}_evo.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254,
      style_references: ['kemo_evo_ref_lac_anh.webp', 'kemo_base_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${b.id}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần (+5% chỉ số so với Chân Thần hiện tại) của ${b.name}.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Pure sacred non-humanoid spirit-beast Chân Thần evolution (STRICTLY ZERO humanoid face, ZERO pointed Elf ears; maintain 100% species & palette continuity with ${b.id}.webp). SUBJECT (${b.name} Chân Thần — ${b.species}, ${b.el} Element): Elevated ${b.evoDesc}, luminous True God halo & forged gold spirit barding cleanly bounded inside ~76% fill.`,
      negative_constraints: NEG_BEAST_COMMON,
    });
  }
  return out;
}

function buildBatch3Items() {
  const out = [];
  for (const p of BATCH_3_HON_NGUYEN_LINES) {
    const isElf = p.group === 'Elf';
    const isAngel = p.group === 'Angel';
    const isKemo = p.group === 'Kemonomimi';
    const commonHumanLock =
      'Strictly 100% FEMALE full-body character (~74-76% fill / ~953px centered on 1254x1254 pure solid #000000 background, >=12% empty black margin all 4 sides, 4 corners alpha == 0). Anatomically harmonious slender human hands (fingers may naturally curve or be partially occluded by sleeves or props; strictly zero extra limbs, zero extra hands, zero mangled digits). Zero text, zero watermark.';
    const speciesLock = isElf
      ? 'Strictly anchor facial structure & cold sovereign Elf Empress aura on elf_female_antihero_ref.jpg with sleek horizontal pointed Elf ears (ZERO animal ears).'
      : isAngel
        ? 'Strictly normal human ears ONLY (ZERO pointed Elf ears, ZERO furry animal ears), strictly 2 symmetrical luminous feathered angel wings (ZERO 4-wing clutter, ZERO bird claws on human legs/heels).'
        : 'Strictly species-accurate Kemonomimi ears/horns/wings matching beast heritage — STRICTLY ZERO pointed Elf ears.';

    const baseRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_base_ref_lac_anh.webp'] : ['kemo_base_ref_lac_anh.webp'];
    const evoRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_evo_ref_lac_anh.webp'] : ['kemo_evo_ref_lac_anh.webp', 'kemo_base_ref_lac_anh.webp'];
    const hnRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'] : ['kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'];

    const negChar = isElf
      ? 'male, boy, animal ears, fox ears, cat ears, extra limbs, extra hands, mangled fingers, text, watermark, square border, grey smog edges, cropped feet or crown'
      : 'male, boy, pointed elf ears, horizontal elf ears, animal claws on human feet, extra limbs, extra hands, mangled fingers, double ears, 4 wings, text, watermark, square border, grey smog edges, cropped feet or crown';

    // 1. Base
    out.push({
      index: out.length + 1, batch: 3, id: p.id, uid: p.id, emoji_key: p.id,
      name_vi: `${p.baseName} — Bản Gốc`, owner_pet_id: p.id,
      category: `Batch 3 — ${p.group} Mới (${p.roleArchetype || 'Tối Thượng -> Hồn Nguyên'})`,
      sub_category: 'pet_base', element: p.el, rarity: 'Tối Thượng', stage: 'Bản Gốc (Base)', gender: 'female',
      target_rel_path: `assets/pets/${p.id}.webp`, target_asset_path: `assets/pets/${p.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: baseRefs, identity_references: [],
      usage_vi: `Linh Thú ${p.group} mới hệ ${p.el}${p.roleArchetype ? ` (${p.roleArchetype})` : ''}.`,
      prompt_en: `From-scratch AAA Xianxia painterly character illustration matching SuMi style_references. ${commonHumanLock} ${speciesLock} SUBJECT (${p.baseName} Base, ${p.el}): ${p.speciesNote}. ${p.baseVisual}.`,
      negative_constraints: negChar,
    });

    // 2. Evo (Chân Thần)
    out.push({
      index: out.length + 1, batch: 3, id: `${p.id}_evo`, uid: `${p.id}_evo`, emoji_key: `${p.id}_evo`,
      name_vi: `${p.evoName}`, owner_pet_id: p.id,
      category: `Batch 3 — ${p.group} Mới (Chân Thần)`,
      sub_category: 'pet_evo', element: p.el, rarity: 'Tối Thượng Chân Thần', stage: 'Chân Thần (Evo)', gender: 'female',
      target_rel_path: `assets/pets/${p.id}_evo.webp`, target_asset_path: `assets/pets/${p.id}_evo.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: evoRefs, identity_references: [`assets/pets/${p.id}.webp`],
      usage_vi: `Chân Thần (+5% chỉ số) của ${p.baseName}.`,
      prompt_en: `From-scratch AAA Xianxia painterly character illustration maintaining strict facial, hair, and ear continuity with ${p.id}.webp while ascending to Chân Thần tier. ${commonHumanLock} ${speciesLock} SUBJECT (${p.evoName}, ${p.el}): ${p.evoVisual}.`,
      negative_constraints: negChar,
    });

    // 3. Hồn Nguyên Full Body
    out.push({
      index: out.length + 1, batch: 3, id: `${p.id}_hon_nguyen`, uid: `${p.id}_hon_nguyen`, emoji_key: `${p.id}_hon_nguyen`,
      name_vi: `${p.hnName} — Hồn Nguyên`, owner_pet_id: p.id,
      category: `Batch 3 — ${p.group} Mới (Hồn Nguyên)`,
      sub_category: 'pet_hon_nguyen', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Hồn Nguyên', gender: 'female',
      target_rel_path: `assets/pets/${p.id}_hon_nguyen.webp`, target_asset_path: `assets/pets/${p.id}_hon_nguyen.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: hnRefs, identity_references: [`assets/pets/${p.id}.webp`, `assets/pets/${p.id}_evo.webp`],
      usage_vi: `Cảnh giới Tối Thượng Hồn Nguyên (+2–3% so với 40 Hồn Nguyên công khai hiện tại) của ${p.baseName}.`,
      prompt_en: `From-scratch AAA Xianxia painterly character illustration maintaining strict identity continuity with ${p.id}_evo.webp while ascending to supreme Hồn Nguyên sovereign majesty. ${commonHumanLock} ${speciesLock} SUBJECT (${p.hnName} — Hồn Nguyên, ${p.el}): ${p.hnVisual}.`,
      negative_constraints: negChar,
    });

    // 4. Hồn Nguyên Circular Filigree Medallion (*_hn.webp — 512x512)
    out.push({
      index: out.length + 1, batch: 3, id: `${p.id}_hn`, uid: `${p.id}_hn`, emoji_key: `${p.id}_hn`,
      name_vi: `Huy Hiệu Medallion Hồn Nguyên • ${p.hnName}`, owner_pet_id: p.id,
      category: `Batch 3 — Huy Hiệu Medallion Hồn Nguyên (${p.group})`,
      sub_category: 'hon_nguyen_portrait_crest', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Hồn Nguyên Medallion (512×512)', gender: 'female',
      target_rel_path: `assets/hon_nguyen_icons/${p.id}_hn.webp`, target_asset_path: `assets/hon_nguyen_icons/${p.id}_hn.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: MEDALLION_CANVAS_512,
      style_references: ['hn_medallion_ref_1_vinh_da_elf.jpg', 'hn_medallion_ref_2_tu_nguc_elf.jpg', 'hn_medallion_ref_3_hoang_tuyen_elf.jpg'],
      identity_references: [`assets/pets/${p.id}_hon_nguyen.webp`],
      usage_vi: `Huy hiệu tròn Medallion hiển thị trên /profile, Wiki & BotGhost cho ${p.hnName}.`,
      prompt_en:
        `From-scratch ultra-detailed semi-realistic fantasy/Xianxia CG painting matching the luminous porcelain-jade skin subsurface glow, micro-rendered hair strands, sculpted collar & crown filigree, gemstone refraction, and 3D circular filigree medallion architecture of hn_medallion_ref_1_vinh_da_elf.jpg..3 (NEVER flat 2D cel anime, NEVER chibi). CRITICAL STYLE-VS-IDENTITY SEPARATION: Use hn_medallion_ref_*.jpg STRICTLY ONLY for CG rendering quality and circular filigree framing; take 100% character identity, hair, eyes, species ears/wings/horns, crown, and exact temperament from ${p.id}_hon_nguyen.webp: ${p.medallionVibe}. ${speciesLock} MEDALLION COMPOSITION: Tight head, neck & upper-shoulder bust centered inside ornate circular filigree bezel filling ~90-94% on pure #000000 exterior (4 corners alpha == 0); crown spire breaks gently over 12 o'clock rim; faceted compass jewels at 12/9/6/3 o'clock; ${p.medallionCrest}; rich dark-velvet elemental backdrop strictly INSIDE circle (0 outer smoke bleed, 0 text).`,
      negative_constraints: isElf
        ? 'male, animal ears, fox ears, flat 2D anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border'
        : 'male, pointed elf ears, horizontal elf ears, long elf ears, flat 2D anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border, double ears',
    });

    // 5. Khung Chân Thần 10/10 (frame_bond_<id>.png)
    out.push({
      index: out.length + 1, batch: 3, id: `frame_bond_${p.id}`, uid: `frame_bond_${p.id}`, emoji_key: null,
      name_vi: `Khung Chân Thần • ${p.baseName}`, owner_pet_id: p.id,
      category: `Batch 3 — Khung Chân Thần 10/10 (${p.group})`,
      sub_category: 'bond_avatar_frame', element: p.el, rarity: 'Chân Thần', stage: 'Khung Chân Thần 10/10', gender: 'none',
      target_rel_path: `assets/frames/frame_bond_${p.id}.png`, target_asset_path: `assets/frames/frame_bond_${p.id}.png`,
      target_vault_guild_id: null, target_vault_label: 'Avatar Frame PNG (Không nạp Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: ['frame_hn_ref.png'],
      identity_references: [`assets/pets/${p.id}_evo.webp`],
      usage_vi: `Khung Avatar Chân Thần mở khóa khi đạt Thiện Cảm Bậc 10/10 với ${p.baseName}.`,
      prompt_en:
        `Create one luxury SuMi Xianxia circular Discord Avatar Portrait Frame from scratch matching the thick 13–15% ring proportions of frame_hn_ref.png. CRITICAL GEOMETRY: Direct front-facing symmetrical ring on 1000x1000 canvas, empty center circle diameter ~70–72% (pure alpha == 0 transparent inside), sculpted band ~13–15% width reaching cleanly inside ~94% without clipping, ZERO outer haze/mist. BRIEF (${p.baseName} Chân Thần — ${p.el}): ${isAngel ? 'Celestial white-gold angelic wing filigree and cathedral halo jewel arch at 12 o’clock, symmetrical wing-blade clasps with silk tassels at 9 & 3 o’clock' : isElf ? 'Cold silver-obsidian gothic-elven filigree arch at 12 o’clock, crystalline thorns & moonlight chains at 9 & 3 o’clock' : 'Imperial gold-jade beast-crest arch at 12 o’clock matching species motifs, silk tassels & carved jade clasps at 9 & 3 o’clock'}. Palette harmonized with ${p.el} element (${p.medallionCrest}). STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });

    // 6. Khung Hồn Nguyên (frame_hon_nguyen_<id>.png)
    out.push({
      index: out.length + 1, batch: 3, id: `frame_hon_nguyen_${p.id}`, uid: `frame_hon_nguyen_${p.id}`, emoji_key: null,
      name_vi: `Khung Hồn Nguyên • ${p.hnName}`, owner_pet_id: p.id,
      category: `Batch 3 — Khung Hồn Nguyên (${p.group})`,
      sub_category: 'hon_nguyen_avatar_frame', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Khung Hồn Nguyên', gender: 'none',
      target_rel_path: `assets/frames/frame_hon_nguyen_${p.id}.png`, target_asset_path: `assets/frames/frame_hon_nguyen_${p.id}.png`,
      target_vault_guild_id: null, target_vault_label: 'Avatar Frame PNG (Không nạp Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: ['frame_hn_ref.png'],
      identity_references: [`assets/pets/${p.id}_hon_nguyen.webp`, `assets/frames/frame_bond_${p.id}.png`],
      usage_vi: `Khung Avatar tối cao mở khóa khi đột phá ${p.hnName} lên Hồn Nguyên.`,
      prompt_en:
        `Create one supreme Hồn Nguyên luxury circular Discord Avatar Portrait Frame ascending beyond frame_bond_${p.id}.png and matching the grand ~15–17% multi-layered ring thickness of frame_hn_ref.png. CRITICAL GEOMETRY: Direct front-facing symmetrical ring on 1000x1000 canvas, empty center circle diameter ~70–72% (pure alpha == 0 transparent inside), thick ornate multi-layered sovereign band with prominent 12 o’clock crown spire, sculpted 9 & 3 o’clock silk-and-pearl tassels, and 6 o’clock keystone finial cleanly within ~95%, ZERO outer haze/mist. BRIEF (${p.hnName} — ${p.el}): Towering sovereign crown filigree & iridescent ${p.el} crystalline inlays featuring ${p.medallionCrest}. STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });
  }
  return out;
}

function buildBatch4Items() {
  const out = [];
  const stageMeta = [
    {
      code: 's1', label: 'Dạng 1: Nguyên Bản', stage: 'Dạng 1 — Nguyên Bản Cứu Cực',
      refsBySlot: { weapon: ['weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'Refined Stage 1 Ultimate Artifact base form: razor-clean iconic silhouette, masterful sculpted metal-jade-crystal craftsmanship, concentrated single-core elemental luminescence so geometry stays crisp even at 128px Discord icon size',
    },
    {
      code: 's2', label: 'Dạng 2: Thức Tỉnh', stage: 'Dạng 2 — Thức Tỉnh Chân Thần',
      refsBySlot: { weapon: ['weapon_evo_ref.webp', 'weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'True God Awakened Stage 2 form visibly ascending beyond Stage 1: expanded ornate imperial wing-flanges/bezel extensions, 1–2 delicate orbiting concentric gold celestial rings, suspended glowing crystal shards and richer double-layered aura strictly inside safe margin',
    },
    {
      code: 's3', label: 'Dạng 3: Hồn Nguyên', stage: 'Dạng 3 — Đỉnh Cao Hồn Nguyên (Sáng Thế)',
      refsBySlot: { weapon: ['weapon_evo_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'Peak Hồn Nguyên Genesis Stage 3 divine pinnacle: monumental sculpted multi-layered imperial halo/crown behind the artifact, iridescent starlight nebula light ribbons, sparkling stardust motes and radiant prismatic three-axis luminescence completely unclipped inside ~76% fill',
    },
  ];

  for (const p of BATCH_3_HON_NGUYEN_LINES) {
    const universalTag = p.group === 'Angel' ? 'Universal Angel Signature Relic (1.14x & versatile even Off-Owner)' : 'Hồn Nguyên Chuyên Vũ Cứu Cực';
    const slots = [
      { slot: 'weapon', kindVi: 'Vũ Khí Chuyên Vũ', uidBase: p.sig.wId, nameVi: p.sig.wName, coreDesc: p.sig.wDesc },
      { slot: 'gem', kindVi: 'Bảo Ngọc Chuyên Vũ', uidBase: p.sig.gId, nameVi: p.sig.gName, coreDesc: p.sig.gDesc },
      { slot: 'soul', kindVi: 'Chiến Hồn Chuyên Vũ', uidBase: p.sig.sId, nameVi: p.sig.sName, coreDesc: p.sig.sDesc },
    ];
    for (const sl of slots) {
      for (const st of stageMeta) {
        const uid = `${sl.uidBase}_${st.code}`;
        out.push({
          index: out.length + 1, batch: 4, id: uid, uid, emoji_key: uid,
          name_vi: `${sl.nameVi} — ${st.label}`, owner_pet_id: p.id, owner_group: p.group,
          category: `Batch 4 — Cứu Cực ${p.group} (${sl.kindVi})`,
          sub_category: sl.slot, element: p.el, rarity: 'Cứu Cực', stage: st.stage, stage_code: st.code,
          target_rel_path: `assets/items/signatures/${uid}.webp`,
          target_asset_path: `assets/items/signatures/${uid}.webp`,
          target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
          canvas_spec: STD_CANVAS_1254,
          style_references: st.refsBySlot[sl.slot],
          identity_references: st.code === 's1' ? [] : [`assets/items/signatures/${sl.uidBase}_s1.webp`],
          usage_vi: `${universalTag} cho ${p.baseName} (${st.label}).`,
          prompt_en: `${ISOLATED_RELIC_PREFIX} ${universalTag} for ${p.hnName} (${p.el} element). SUBJECT (${sl.nameVi} — ${st.label}): ${sl.coreDesc}. EVOLUTION TIER: ${st.visualTier}. Poised completely isolated in mid-air with ZERO hands or characters.`,
          negative_constraints: NEG_ITEM_COMMON,
        });
      }
    }
  }
  return out;
}

function buildBatch5Items() {
  const out = [];
  for (const w of BATCH_5_WEAPONS_10) {
    out.push({
      index: out.length + 1, batch: 5, id: w.id, uid: w.id, emoji_key: w.id,
      name_vi: w.name, category: 'Batch 5 — 10 Vũ Khí Độc Nhất Mới', sub_category: 'weapon_unique',
      element: w.el, rarity: 'Tối Thượng', stage: 'Độc Nhất (Base)',
      target_rel_path: `assets/items/${w.id}.webp`, target_asset_path: `assets/items/${w.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['weapon_unique_ref.webp'], identity_references: [],
      usage_vi: `Vũ Khí Tối Thượng Độc Nhất mới hệ ${w.el} — có thể tiến hóa lên Chân Thần.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (${w.name}, ${w.el} Unique Weapon): ${w.desc}, displayed diagonally at clean heroic 40-degree showcase angle.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
    out.push({
      index: out.length + 1, batch: 5, id: `${w.id}_evo`, uid: `${w.id}_evo`, emoji_key: `${w.id}_evo`,
      name_vi: `« Chân Thần • ${w.name.replace(/[«»]/g, '').trim()} »`, category: 'Batch 5 — 10 Vũ Khí Chân Thần Mới', sub_category: 'weapon_evo',
      element: w.el, rarity: 'Chân Thần', stage: 'Chân Thần (Evo)',
      target_rel_path: `assets/items/${w.id}_evo.webp`, target_asset_path: `assets/items/${w.id}_evo.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['weapon_evo_ref.webp', 'weapon_unique_ref.webp'], identity_references: [`assets/items/${w.id}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần của Vũ Khí ${w.name}.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Maintain core silhouette of ${w.id}.webp while ascending to Chân Thần tier with expanded forged gold-and-${w.el} celestial wing-flanges, orbiting rune rings and crystalline radiance. SUBJECT (${w.name} — Chân Thần): ${w.desc}.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const g of BATCH_5_GEMS_10) {
    out.push({
      index: out.length + 1, batch: 5, id: g.id, uid: g.id, emoji_key: g.id,
      name_vi: g.name, category: 'Batch 5 — 10 Bảo Ngọc Độc Nhất Mới', sub_category: 'gem_unique',
      element: g.el, rarity: 'Tối Thượng', stage: 'Độc Nhất (Base)',
      target_rel_path: `assets/items/${g.id}.webp`, target_asset_path: `assets/items/${g.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['gem_unique_ref.webp'], identity_references: [],
      usage_vi: `Bảo Ngọc Tối Thượng Độc Nhất mới hệ ${g.el} — có thể tiến hóa lên Chân Thần.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (${g.name}, ${g.el} Unique Gem): ${g.desc}, crisp crystalline internal light refraction.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
    out.push({
      index: out.length + 1, batch: 5, id: `${g.id}_evo`, uid: `${g.id}_evo`, emoji_key: `${g.id}_evo`,
      name_vi: `« Chân Thần • ${g.name.replace(/[«»]/g, '').trim()} »`, category: 'Batch 5 — 10 Bảo Ngọc Chân Thần Mới', sub_category: 'gem_evo',
      element: g.el, rarity: 'Chân Thần', stage: 'Chân Thần (Evo)',
      target_rel_path: `assets/items/${g.id}_evo.webp`, target_asset_path: `assets/items/${g.id}_evo.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['gem_unique_ref.webp'], identity_references: [`assets/items/${g.id}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần của Bảo Ngọc ${g.name}.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Maintain core jewel silhouette of ${g.id}.webp while ascending to Chân Thần tier surrounded by ornate concentric gilded astrolabe filigree bezel & floating faceted shards. SUBJECT (${g.name} — Chân Thần): ${g.desc}.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const s of BATCH_5_SOULS_10) {
    out.push({
      index: out.length + 1, batch: 5, id: s.id, uid: s.id, emoji_key: s.id,
      name_vi: s.name, category: 'Batch 5 — 10 Chiến Hồn Độc Nhất Mới', sub_category: 'soul_unique',
      element: s.el, rarity: 'Tối Thượng', stage: 'Độc Nhất',
      target_rel_path: `assets/items/${s.id}.webp`, target_asset_path: `assets/items/${s.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['soul_unique_ref.webp'], identity_references: [],
      usage_vi: `Chiến Hồn Tối Thượng Độc Nhất mới hệ ${s.el}.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (${s.name}, ${s.el} Unique Spirit Soul): ${s.desc}, luminous translucent spirit-energy relief inside crisp metallic-jade crest border.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const d of BATCH_5_DOMAINS_10) {
    out.push({
      index: out.length + 1, batch: 5, id: d.id, uid: d.id, emoji_key: d.id,
      name_vi: d.name, category: 'Batch 5 — 10 Linh Vực Độc Nhất Mới', sub_category: 'domain_unique',
      element: d.el, rarity: 'Tối Thượng', stage: 'Độc Nhất',
      target_rel_path: `assets/domains/${d.id}.webp`, target_asset_path: `assets/domains/${d.id}.webp`,
      target_vault_guild_id: V26_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#6 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254, style_references: ['domain_ref.webp'], identity_references: [],
      usage_vi: `Linh Vực Tối Thượng Độc Nhất mới (${d.el}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} High-craft Xianxia sovereign Domain Crest (Linh Vực) architectural medallion: ${d.desc}. Isolated centered emblem cleanly bounded within ~76% fill, zero outer smoke bleed to canvas edges.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }
  return out;
}

export const BATCH_DEFINITIONS = [
  {
    batchNumber: 1,
    slug: 'SuMi_Ver2_7_Batch1_UocNguyen_12_Prompts',
    title_vi: 'SuMi Ver 2.7 — Batch 1: 12 Tài Nguyên /uocnguyen (Linh Thụ, Hoa Đăng, Phúc Lợi, Khung & Đạo Cảnh)',
    buildItems: buildBatch1Items,
    expectedCount: 12,
  },
  {
    batchNumber: 2,
    slug: 'SuMi_Ver2_7_Batch2_20_Supreme_Pets_40_Prompts',
    title_vi: 'SuMi Ver 2.7 — Batch 2: 20 Linh Thú Tối Thượng Mới × 2 Dạng (40 Ảnh • Base + Chân Thần)',
    buildItems: buildBatch2Items,
    expectedCount: 40,
  },
  {
    batchNumber: 3,
    slug: 'SuMi_Ver2_7_Batch3_13_HonNguyen_Kemo_Elf_Angel_78_Prompts',
    title_vi: 'SuMi Ver 2.7 — Batch 3: 13 Linh Thú Hồn Nguyên Mới (5 Thú Nhân + 3 Elf + 5 Angel × 6 = 78 Ảnh)',
    buildItems: buildBatch3Items,
    expectedCount: 78,
  },
  {
    batchNumber: 4,
    slug: 'SuMi_Ver2_7_Batch4_13_Signature_Sets_117_Prompts',
    title_vi: 'SuMi Ver 2.7 — Batch 4: 13 Bộ Chuyên Vũ Cứu Cực Mới × 3 Ô × 3 Dạng (117 Ảnh)',
    buildItems: buildBatch4Items,
    expectedCount: 117,
  },
  {
    batchNumber: 5,
    slug: 'SuMi_Ver2_7_Batch5_30_Relics_20_Evo_10_Domains_60_Prompts',
    title_vi: 'SuMi Ver 2.7 — Batch 5: 30 Pháp Bảo Độc Nhất + 20 Tiến Hóa Chân Thần + 10 Linh Vực (60 Ảnh)',
    buildItems: buildBatch5Items,
    expectedCount: 60,
  },
];

// =========================================================================
// VALIDATION & PDF RENDERING
// =========================================================================
function validateAllBatches(batches) {
  const seenIds = new Set();
  const seenEmojiKeys = new Set();
  const seenPaths = new Set();
  const existingEmojis = fs.existsSync(CUSTOM_EMOJIS_PATH) ? JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8')) : {};
  const emojiCollisions = [];

  for (const b of batches) {
    if (b.items.length !== b.expectedCount) {
      throw new Error(`Batch ${b.batchNumber} (${b.slug}) expected ${b.expectedCount} items, got ${b.items.length}`);
    }
    for (const item of b.items) {
      if (seenIds.has(item.uid)) throw new Error(`Duplicate uid: ${item.uid}`);
      seenIds.add(item.uid);

      if (seenPaths.has(item.target_rel_path)) throw new Error(`Duplicate path: ${item.target_rel_path}`);
      seenPaths.add(item.target_rel_path);

      if (item.emoji_key !== null) {
        if (!/^[a-z0-9_]{2,32}$/.test(item.emoji_key)) {
          throw new Error(`Invalid emoji_key '${item.emoji_key}' (>32 chars or bad chars)`);
        }
        if (seenEmojiKeys.has(item.emoji_key)) throw new Error(`Duplicate emoji_key: ${item.emoji_key}`);
        seenEmojiKeys.add(item.emoji_key);
        if (Object.hasOwn(existingEmojis, item.emoji_key)) {
          emojiCollisions.push(item.emoji_key);
        }
      }

      for (const refName of item.style_references || []) {
        const refPath = path.join(STYLE_REFERENCES_DIR, refName);
        if (!fs.existsSync(refPath)) {
          throw new Error(`Missing style reference '${refName}' in ${STYLE_REFERENCES_DIR}`);
        }
      }
    }
  }
  if (emojiCollisions.length > 0) {
    throw new Error(`Collisions with existing custom_emojis.json: ${emojiCollisions.join(', ')}`);
  }
  return {
    totalAssets: seenIds.size,
    totalEmojiKeys: seenEmojiKeys.size,
    duplicateIds: 0,
    existingEmojiCollisions: 0,
    invalidEmojiKeys: 0,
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
  throw new Error('Headless Edge/Chrome executable not found.');
}

function buildBatchHtml(manifest) {
  const summaryRows = manifest.items
    .map(
      (it) => `<tr>
        <td class="c">${it.index}</td>
        <td><code>${esc(it.uid)}</code></td>
        <td><strong>${esc(it.name_vi)}</strong></td>
        <td>${esc(it.element)} • ${esc(it.rarity)}</td>
        <td><code>${esc(it.target_rel_path)}</code></td>
        <td>${esc((it.style_references || []).join(', '))}</td>
      </tr>`,
    )
    .join('');

  const cardsHtml = manifest.items
    .map(
      (it) => `<div class="card">
        <div class="title">#${it.index}. ${esc(it.name_vi)} <span class="badge">${esc(it.element)} • ${esc(it.rarity)}</span> <span class="badge badge-sub">${esc(it.sub_category)}</span></div>
        <div class="meta">
          <div><strong>UID / Emoji Key:</strong> <code>${esc(it.uid)}</code> ${it.emoji_key ? `(emoji: <code>${esc(it.emoji_key)}</code>)` : '(Overlay — không tạo emoji)'}</div>
          <div><strong>Target Asset Path:</strong> <code>${esc(it.target_rel_path)}</code></div>
          <div><strong>Style References:</strong> <code>${esc((it.style_references || []).join(', '))}</code></div>
          <div><strong>Canvas Spec:</strong> ${esc(it.canvas_spec)}</div>
        </div>
        <div class="usage"><strong>Công dụng:</strong> ${esc(it.usage_vi)}</div>
        <div class="p-box">${esc(it.prompt_en)}</div>
        <div class="n-box"><strong>NEGATIVE LOCK:</strong> ${esc(it.negative_constraints)}</div>
      </div>`,
    )
    .join('');

  return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8" /><title>${esc(manifest.title_vi)}</title>
<style>
  @page { size: A4; margin: 9mm 10mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; background: #0b0816; color: #f1f5f9; margin: 0; font-size: 9px; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hdr { background: linear-gradient(135deg, #1e1b4b 0%, #3b0764 55%, #701a75 100%); border: 1.5px solid #38bdf8; border-radius: 8px; padding: 10px 13px; margin-bottom: 8px; }
  .hdr h1 { margin: 0 0 4px 0; font-size: 14px; color: #fde047; }
  .hdr p { margin: 0; color: #e0f2fe; font-size: 9.2px; }
  .rules { background: #131026; border: 1px solid #f59e0b; border-radius: 7px; padding: 7px 10px; margin-bottom: 8px; }
  .rules h2 { margin: 0 0 4px 0; font-size: 10.5px; color: #fbbf24; }
  .rules ul { margin: 0; padding-left: 15px; }
  table { width: 100%; border-collapse: collapse; font-size: 8px; background: #120e24; margin-bottom: 10px; }
  th, td { border: 1px solid #2e2559; padding: 3px 4.5px; text-align: left; vertical-align: top; }
  th { background: #1e183a; color: #fde047; }
  .c { text-align: center; }
  .card { background: #151129; border: 1px solid #4338ca; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; page-break-inside: avoid; }
  .title { font-weight: 700; font-size: 10px; color: #fde047; margin-bottom: 2.5px; }
  .badge { font-size: 7.4px; padding: 1px 4px; border-radius: 3px; background: rgba(56,189,248,0.16); border: 1px solid #38bdf8; color: #bae6fd; margin-left: 4px; }
  .badge-sub { background: rgba(167,139,250,0.16); border-color: #a78bfa; color: #ddd6fe; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 8.2px; color: #cbd5e1; margin-bottom: 2.5px; }
  .usage { font-size: 8.2px; color: #67e8f9; margin-bottom: 3px; }
  code { background: rgba(255,255,255,0.08); padding: 0.5px 3px; border-radius: 3px; color: #f5d0fe; font-family: Consolas, monospace; }
  .p-box { background: #090713; border: 1px solid rgba(255,255,255,0.14); border-radius: 4px; padding: 4.5px 6px; font-family: Consolas, monospace; font-size: 8px; color: #f1f5f9; margin-bottom: 3px; }
  .n-box { background: #241019; border-left: 3px solid #fb7185; border-radius: 3px; padding: 3px 6px; font-size: 7.8px; color: #fecdd3; }
</style></head><body>
  <div class="hdr">
    <h1>${esc(manifest.title_vi)}</h1>
    <p>Batch ${manifest.batch_number}/5 (${manifest.total_assets} Assets) • 100% From-Scratch • Output Root: <code>D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_2_7_Mega</code> • Style Refs: <code>${esc(STYLE_REFERENCES_DIR)}</code></p>
  </div>
  <div class="rules">
    <h2>QUY CHUẨN KỸ THUẬT BẮT BUỘC VER 2.7</h2>
    <ul>
      <li><strong>Khung & Nền Sạch:</strong> Icon/Pet/Relic/Domain = <code>1254×1254 RGBA WebP</code> (~76% tâm khung = 953px trên nền <code>#000000</code>, 4 góc <code>alpha == 0</code>) + <code>128×128 PNG</code> (&lt;128KB) cho mọi item có <code>emoji_key</code>.</li>
      <li><strong>Medallion <code>*_hn.webp</code>:</strong> <code>512×512 RGBA WebP</code> (~90–94% hình tròn filigree trên nền <code>#000000</code>). Tham chiếu <code>hn_medallion_ref_1..3.jpg</code> CHỈ lấy chất liệu CG & khung tròn 3D; Thú Nhân giữ vibe linh thú + 0 tai Elf; Angel giữ tai người + đúng vibe từng thiên sứ + 0 tai thú/Elf; Elf giữ vibe phản anh hùng slay + tai Elf dài ngang.</li>
      <li><strong>Khung Avatar <code>frame_*.png</code>:</strong> <code>1000×1000 RGBA PNG</code>, lỗ tròn giữa ~70–72% hoàn toàn trong suốt, viền dày 13–17%, 0 haze mờ tỏa ra mép ngoài.</li>
    </ul>
  </div>
  <table><thead><tr><th>#</th><th>UID</th><th>Tên Tiếng Việt</th><th>Hệ / Phẩm</th><th>Target Asset Path</th><th>Style References</th></tr></thead><tbody>${summaryRows}</tbody></table>
  ${cardsHtml}
</body></html>`;
}

async function renderHtmlToPdfBuffer(htmlContent, baseName) {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sumi-v27-pdf-'));
  const htmlPath = path.join(tempDir, `${baseName}.html`);
  const pdfPath = path.join(tempDir, `${baseName}.pdf`);
  const profileDir = path.join(tempDir, 'profile');
  try {
    await fs.promises.writeFile(htmlPath, htmlContent, 'utf8');
    await fs.promises.mkdir(profileDir, { recursive: true });
    execFileSync(
      findHeadlessBrowserExecutable(),
      ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profileDir}`, '--no-pdf-header-footer', `--print-to-pdf=${pdfPath}`, pathToFileURL(htmlPath).href],
      { stdio: 'pipe' },
    );
    const buf = await fs.promises.readFile(pdfPath);
    if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('Missing %PDF- header');
    return buf;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}

export async function exportV27PromptPacks() {
  const generatedAt = new Date().toISOString();
  const builtBatches = BATCH_DEFINITIONS.map((def) => ({
    ...def,
    items: def.buildItems(),
  }));

  const validation = validateAllBatches(builtBatches);
  await fs.promises.mkdir(OUTPUT_PACK_DIR, { recursive: true });
  await fs.promises.mkdir(OUTPUT_HANDOFF_DIR, { recursive: true });

  const exported = [];
  const allMasterItems = [];

  for (const b of builtBatches) {
    const manifest = {
      version: '2.7',
      batch_number: b.batchNumber,
      pack_name: b.slug,
      title_vi: b.title_vi,
      generated_at: generatedAt,
      total_assets: b.items.length,
      style_references_dir: STYLE_REFERENCES_DIR,
      output_ai_gen_root: 'D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_2_7_Mega',
      vault_guilds: V26_EMOJI_VAULT_GUILDS,
      items: b.items,
    };
    allMasterItems.push(...b.items);

    const jsonStr = `${JSON.stringify(manifest, null, 2)}\n`;
    const pdfBuf = await renderHtmlToPdfBuffer(buildBatchHtml(manifest), b.slug);

    for (const dir of [OUTPUT_PACK_DIR, OUTPUT_HANDOFF_DIR]) {
      await fs.promises.writeFile(path.join(dir, `${b.slug}.json`), jsonStr, 'utf8');
      await fs.promises.writeFile(path.join(dir, `${b.slug}.pdf`), pdfBuf);
    }

    exported.push({
      batch: b.batchNumber,
      slug: b.slug,
      count: b.items.length,
      jsonBytes: Buffer.byteLength(jsonStr, 'utf8'),
      pdfBytes: pdfBuf.length,
    });
  }

  const masterPayload = `${JSON.stringify({
    version: '2.7',
    generated_at: generatedAt,
    ...validation,
    batches: exported,
    items: allMasterItems,
  }, null, 2)}\n`;

  for (const dir of [OUTPUT_PACK_DIR, OUTPUT_HANDOFF_DIR]) {
    await fs.promises.writeFile(path.join(dir, 'SuMi_Ver2_7_All_307_Prompts_Master.json'), masterPayload, 'utf8');
  }

  console.log(JSON.stringify({ ok: true, validation, exported, packDir: OUTPUT_PACK_DIR, handoffDir: OUTPUT_HANDOFF_DIR }, null, 2));
  return { ok: true, validation, exported };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase();
if (isCli) {
  exportV27PromptPacks().catch((err) => {
    console.error('[generate_v2_7_prompts_pdf] FAILED:', err?.message || err);
    process.exit(1);
  });
}
