/**
 * scripts/generate_v3_1_to_4_0_master_prompts_pdf.mjs
 *
 * Unified Master Codex Art Prompt Pack Generator for SuMi Ver 3.1 -> Ver 4.0:
 *  - 10 Versioned Batches (JSON + Headless Edge/Chrome A4 PDF, %PDF- verified)
 *  - Master_Manifest_v3_1_to_4_0.json (501 Total Assets / 197 New Discord emoji_keys <= 492 capacity)
 *  - Codex_Execution_Instructions.md (embedding sumi_codex_prompt_pdf_master_rules.md verbatim)
 *  - Atomic Resumable Ledger (_progress_ledger.json) + Append-Only Audit Log (_review_log.jsonl)
 *  - Self-contained _references/ mirrored to BOTH scratch pack & Codex destination root
 *
 * Batch Breakdown (501 Assets / 197 New Emojis / 101 Disjoint S2 Domains):
 *  - Batch 01 — Ver 3.1 (47 assets, 14 emojis): 33 missing HN BGs + 10 Alpha Ma Vương + 4 /santhu items
 *  - Batch 02 — Ver 3.2 (14 assets,  9 emojis): 5 World Bosses + 4 UI + 5 Boss Banners (1280x420 R2)
 *  - Batch 03 — Ver 3.3 (80 assets, 30 emojis): ★ Long Tộc (5 HN × 7 = 35) + 15 PB Long Ấn × 3 (45)
 *  - Batch 04 — Ver 3.4 (39 assets,  9 emojis): 4 EX Bosses + 3 Song Tu + 2 Clan War UI + 30 Wave-1 S2 Domains
 *  - Batch 05 — Ver 3.5 (13 assets, 13 emojis): phoi_dao_qua + 5 Đạo Quả Runes + 3 Slot Crests + 4 Vô Tận Icons
 *  - Batch 06 — Ver 3.6 (89 assets, 39 emojis): ★ Ma Tộc Pháp Luân (5 HN × 7 = 35) + 15 PB × 3 (45) + 9 /phoban
 *  - Batch 07 — Ver 3.7 (41 assets,  6 emojis): 6 Workshop/Forge Icons + 35 Wave-2 S2 Domains
 *  - Batch 08 — Ver 3.8 (14 assets, 10 emojis): 5 Rank Badges + 3 Rift Bosses + 2 Arena UI + 4 Safe-Rift Outposts
 *  - Batch 09 — Ver 3.9 (153 assets, 59 emojis): ★ Tinh Linh Thời Không (35+45=80) + 10 Awakened Beasts × 2 (20)
 *                                                + 9 Sanctuary UI + 8 Sanctuary Themes (1000x520) + 36 Wave-3 S2 Domains
 *  - Batch 10 — Ver 4.0 (11 assets,  8 emojis): 3 Crisis Mega Bosses + 5 7-Race Resonance Emblems + 3 Safe Crisis Strongholds
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  BACKGROUND_BY_ID,
  DIVINE_REALM_BY_ID,
  DIVINE_SENSE_BY_ID,
  DOMAIN_BY_ID,
  PET_BY_TYPE,
  PET_CATALOG,
} from '../src/data/catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const CUSTOM_EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

export const V31_40_EMOJI_VAULT_CAPACITY = 492;
export const EXPECTED_TOTAL_NEW_EMOJIS = 197;
export const EXPECTED_MISSING_HN_BGS = 33;
export const EXPECTED_TOTAL_S2_DOMAINS = 101;

export const OUTPUT_PACK_DIR = path.join(SCRATCH_ROOT, 'Ver3_1_to_4_0_Master_Art_Prompt_Pack');
export const CODEX_OUTPUT_ROOT = 'D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_3_1_to_4_0';
export const V30_REFERENCES_SOURCE_DIR = path.join(SCRATCH_ROOT, 'Ver3_0_Mega_Art_Prompt_Pack', '_references');
export const GLOBAL_REFS_SOURCE_DIR = path.join(os.homedir(), '.gemini', 'config', 'references');
export const MASTER_RULES_PATH = path.join(GLOBAL_REFS_SOURCE_DIR, 'sumi_codex_prompt_pdf_master_rules.md');
export const FRAMES_SOURCE_DIR = path.join(BACKEND_ROOT, 'assets', 'frames');

export const FRAME_REF_FILENAMES = Object.freeze([
  'frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png',
  'frame_bond_huyet_nguyet_thien_lang_nu.png',
]);

export const HN_MEDALLION_REF_FILENAMES = Object.freeze([
  'hn_medallion_ref_1_vinh_da_elf.jpg',
  'hn_medallion_ref_2_tu_nguc_elf.jpg',
  'hn_medallion_ref_3_hoang_tuyen_elf.jpg',
]);

export const EMOJI_VAULT_GUILDS = Object.freeze([
  Object.freeze({ order: 1, id: '1579920597146927127', name: 'Vault Emoji #1', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 2, id: '1579920964022440039', name: 'Vault Emoji #2', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 3, id: '1579921459680383099', name: 'Vault Emoji #3', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 4, id: '1580090823150796894', name: 'Emoji Vault #4', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 5, id: '1580261924652978308', name: 'Emoji Vault #5', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 6, id: '1580262222821855535', name: 'Emoji Vault #6', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 7, id: '1580889748841693196', name: 'Vault Emoji #7', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 8, id: '1581540497149923370', name: 'Vault Emoji #8', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 9, id: '1581540751421210666', name: 'Vault Emoji #9', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 10, id: '1581556765735133235', name: 'Vault Emoji #10', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 11, id: '1582786365068943533', name: 'Vault Emoji #11', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 12, id: '1582786877444980738', name: 'Vault Emoji #12', staticLimit: 50, animatedLimit: 50 }),
]);

// =========================================================================
// CANONICAL CANVAS SPECS & REUSABLE STYLE / ANATOMY / NEGATIVE LOCKS
// =========================================================================
const STD_CANVAS_1254_WITH_EMOJI =
  '1254×1254 RGBA WebP (~76% fill = ~953px centered on pure #000000, alpha 0..2 -> 0, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128 KB)';
const STD_CANVAS_1254_NO_EMOJI =
  '1254×1254 RGBA WebP (~76% fill = ~953px centered on pure #000000, alpha 0..2 -> 0, 4 corners alpha == 0 — web/card asset only, 0 Discord emoji)';
const MEDALLION_CANVAS_512 =
  '512×512 RGBA WebP (circular 3D frame-breaking medallion portrait, 90–94% fill on pure #000000 exterior, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128 KB)';
const FRAME_CANVAS_1000 =
  '1000×1000 RGBA PNG (early-Kemonomimi ornate organic sculpted border ~13–17% band with flowing silk ribbons & hanging gem chains, ~70–72% transparent center alpha == 0, 0 outer haze, 4 corners alpha == 0, 0 Discord emoji)';
const HN_BG_CANVAS_1280x640 =
  '1280×640 RGB WebP (wide 2:1 full-bleed atmospheric Xianxia profile sanctuary background, ZERO characters, ZERO text, ZERO watermark — 0 Discord emoji)';
const BOSS_BANNER_CANVAS_1280x420 =
  '1280×420 RGB WebP (ultra-wide cinematic World Boss battle header banner for Discord Embed / R2 Web Hub, ZERO text, ZERO UI bars, ZERO watermark — 0 Discord emoji)';
const SANCTUARY_THEME_CANVAS_1000x520 =
  '1000×520 RGB WebP (wide Celestial Sanctuary 5-Pet showcase stage backdrop with clean luminous foreground platform shelf for 5 Pet pedestals, ZERO characters, ZERO text, ZERO watermark — 0 Discord emoji)';
const REALM_OUTPOST_CANVAS_1024 =
  '1024×1024 RGBA WebP (uniform isometric camera ~799px / ~78% fill on pure #000000, alpha 0..2 -> 0, 4 corners alpha == 0, ZERO text/people/UI badges — R2 web map asset, 0 Discord emoji)';

const ISOLATED_SPRITE_PREFIX =
  'FROM-SCRATCH AAA XIANXIA GAME ASSET ILLUSTRATION (Honkai: Star Rail / Genshin Impact / Onmyoji 2026 luminous painterly-cel rendering, crisp colored lineart matched to local hues, jewel-grade specular rim highlights, translucent crystal refraction, instant readability at 128x128 Discord icon scale). Single isolated centered subject occupying ~76% max fill (~953px on 1254x1254 square canvas) over pure solid #000000 pitch-black background with >=12% empty pitch-black margin on all 4 sides (4 corners alpha == 0, alpha 0..2 clamped to 0). Zero text, zero letters, zero numbers, zero watermark, zero card frame.';

const FULL_BODY_CHARACTER_LOCK =
  'Strictly 100% FEMALE full-body character (~76% fill / ~953px centered on 1254x1254 pure solid #000000 background, >=12% empty black margin all 4 sides, 4 corners alpha == 0). ANATOMY & HEIGHT MASTER LOCK: True hair-to-heel height matched at equal canvas scale (tuck crowns, halos, dharma wheels, armillary rings, and aura props close behind shoulders so overhead props never shrink silhouette); balanced slender legs with natural thigh/calf curvature, readable knees and tapered ankles; natural center of gravity aligned hips -> knee -> planted foot on a shared ground plane with synchronized shoulders/torso/hips/feet rotation (NEVER tip-toe stance, NEVER toes pointing straight at camera, NEVER forced long lunges, NEVER vertically stacked shoes under skirts); natural seated neck with role-matched expression (NO forced smile/scowl or wrist-holding-over-stomach); harmonious human hands (1 thumb + 4 fingers on open palms, clean natural occlusion by fabric/props acceptable; zero extra limbs/hands/mangled digits). Zero text, zero watermark.';

const NEG_ITEM_COMMON =
  'text, letters, numbers, Chinese characters, watermark, signature, logo, human character, humanoid face, hands, fingers holding item, pedestal, square border, card frame, grey smog reaching canvas edges, blurry low-res, muddy alpha, cropped tip';

const NEG_BG_COMMON =
  'character, person, human, anime girl, silhouette figure, animal, monster, text, letters, numbers, Chinese characters, logo, watermark, signature, UI frame, border, split screen, blurry low-res, muddy artifacts';

const NEG_FRAME_COMMON =
  'stiff plain double metal rail, generic flat double metallic ring, thin wire hoop, minimalist plain band, white glow haze, misty outer halo, grey matte fringe, background rectangle, character inside center hole, anime face, text, letters, numbers, watermark, cropped crown or ribbon, stretched oval';

const NEG_OUTPOST_COMMON =
  'text, letters, numbers, watermark, UI frame, UI badge, health bar, square ground tile border, human characters, soldiers, people, top-down flat map, side-scroller elevation, blurry low-res, grey smog reaching corners, cropped roof';

const NEG_DRAGON_CHAR =
  'male, boy, pointed elf ears, long horizontal elf ears, fox ears, cat ears, bunny ears, feathered angel wings, bat wings, tip-toe stance, toes pointing straight at camera, stick-thin legs, extra limbs, extra hands, mangled fingers, wrist-holding-over-stomach, text, watermark, square border, grey smog edges, cropped feet or crown';

const NEG_DRAGON_MEDALLION =
  'male, boy, pointed elf ears, long horizontal elf ears, fox ears, cat ears, feathered angel wings, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border';

const NEG_MATOC_CHAR =
  'male, boy, pointed elf ears, long horizontal elf ears, animal ears, fox ears, cat ears, feathered angel wings, sci-fi mecha, neon cyberpunk, tip-toe stance, toes pointing straight at camera, stick-thin legs, extra limbs, extra hands, mangled fingers, wrist-holding-over-stomach, text, watermark, square border, grey smog edges, cropped feet or wheel';

const NEG_MATOC_MEDALLION =
  'male, boy, pointed elf ears, long horizontal elf ears, animal ears, fox ears, cat ears, feathered angel wings, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border';

const NEG_CHRONO_CHAR =
  'male, boy, feathered angel wings, bird wings, bat wings, butterfly wings, pointed elf ears, long horizontal elf ears, animal ears, fox ears, cat ears, horns, sci-fi spaceship, neon cyberpunk, tip-toe stance, toes pointing straight at camera, stick-thin legs, extra limbs, extra hands, mangled fingers, wrist-holding-over-stomach, text, watermark, square border, grey smog edges, cropped feet or armillary ring';

const NEG_CHRONO_MEDALLION =
  'male, boy, feathered angel wings, bird wings, bat wings, pointed elf ears, long horizontal elf ears, animal ears, horns, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border';

const NEG_BEAST_AWAKENED =
  'male, boy, pointed elf ears, long horizontal elf ears, anti-hero scowl, cruel sneer, feathered angel wings on non-bird species, tip-toe stance, toes pointing straight at camera, stick-thin legs, extra limbs, extra hands, mangled fingers, double sets of ears, text, watermark, square border, grey smog edges, cropped feet or crown';

const NEG_BEAST_MEDALLION =
  'male, boy, pointed elf ears, long horizontal elf ears, anti-hero scowl, downward sneer, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, double ears, text, watermark, square border';

// =========================================================================
// ELEMENTAL PALETTE HELPERS FOR BACKGROUNDS & AWAKENED DOMAINS
// =========================================================================
const ELEMENT_ENV_MAP = Object.freeze({
  Kim: 'gleaming white-gold cathedral blade-courtyard, mirror-platinum monoliths, sunlit champagne-gold mist and floating forged sword-petals',
  Mộc: 'lush emerald-jade celestial spirit forest, ancient glowing sakura-jade world-tree boughs, drifting spring pollen and carved jade sanctuary arches',
  Thủy: 'mirror-still sapphire moonlit star-ocean shrine, cascading translucent crystal waterfalls, opalescent lotus lanterns and pearlescent mist',
  Hỏa: 'incandescent crimson-gold solar phoenix terrace, floating gilded ember-lotus braziers, radiant dawn-vermilion cloud banks and carved basalt temple arches',
  Thổ: 'majestic Kunlun imperial amber-gold & nephrite mountain sanctuary, terraced golden stone stairways, hovering tectonic rune-pillars and warm sunbeams',
  Lôi: 'towering royal-indigo storm-peak immortal pavilion, suspended platinum thunder-drums, crisp violet-gold sky-lightning arcs framing dark-jade spires',
  Quang: 'resplendent sunlit cathedral-ivory & spun-gold celestial dome, sweeping luminous dawn rays, white-jade colonnades and drifting golden feather-light motes',
  Ám: 'aristocratic midnight-obsidian nocturnal eclipse sanctuary, carved dark-silver Gothic-Xianxia rose arches, glowing ruby-plum lanterns and calm shadow-mirror pools',
  'Hư Không': 'breathtaking deep-indigo astral observatory terrace floating in a swirling silver-violet starlight galaxy nebula with delicate golden armillary rings',
  'Hỗn Độn': 'transcendent primordial liquid-gold & iridescent nebula Genesis sky-citadel suspended above swirling creation clouds and ancient golden Bagua constellations',
});

const HN_BG_CUSTOM_SCENES = Object.freeze({
  ngoc_ho_tien_co: 'serene moonlit white-jade Fox-Immortal pavilion overlooking a glassy aquamarine spirit-lotus lake, draped in pale-cyan silk banners and drifting pearl mist',
  huyen_ung_nu_de: 'high-altitude obsidian-and-platinum Thunder-Eagle imperial aerie perched among jagged storm cliffs lit by crisp violet-gold celestial lightning arcs',
  bich_loc_thanh_nu: 'tranquil luminous spring-emerald Sacred Deer glade with crystal forest brooks, mossy jade torii shrine arches and floating sunlit blossom pollen',
  xich_long_nu_vuong: 'grand volcanic imperial Crimson-Dragon jade palace terrace framed by carved scarlet-gold dragon pillars, glowing magma-amber waterfalls and dawn fire-clouds',
  ngan_lang_vuong_co: 'cold aristocratic moonlit Silver-Wolf white-platinum mountain fortress courtyard dusted with crisp frost-silver snow and gleaming sword-ice spires',
  han_suong_elf: 'regal frost-sapphire High-Elf winter crystal cathedral terrace framed by razor-cut glacial ice colonnades and pale aurora reflections on mirror ice',
  tram_nguyet_elf: 'brooding nocturnal obsidian-and-silver High-Elf sunken-moon sanctuary arched with thorny black-metal rose pillars overlooking an ink-black eclipse pool',
  tinh_hai_elf: 'imperial deep-indigo Star-Ocean High-Elf astronomical terrace where silver starlight tides lap against dark marble arches beneath a colossal spiral nebula',
  thanh_linh_angel: 'radiant white-marble & liquid-gold Heaven-Light Seraph cathedral nave bathed in warm dawn sunbeams streaming through soaring stained-glass golden arches',
  loi_phat_angel: 'majestic storm-crowned platinum-and-gold Heavenly Judgment Angel sky-bastion surrounded by hovering gilded lightning-scales and crisp cobalt thunder-clouds',
  doa_lac_angel: 'dramatic twilight obsidian-and-crimson Fallen-Wing Seraph ruined basilica illuminated by dark-ruby stained glass and drifting scarlet ash-embers',
  thanh_thu_angel: 'fortified sunlit imperial-gold & white-nephrite Guardian Seraph citadel bastion featuring monumental winged marble shields and towering golden bastion pillars',
  tinh_khong_angel: 'transcendent ivory-silver & deep-cosmos Astral Judgment Angel observatory sanctuary ringed by floating golden halo-arches overlooking endless starfields',
  canh_kim_than_su_angel: 'gleaming mirror-platinum & champagne-gold Sword-Seraph sanctuary terrace lined with ceremonial white-gold sword statues and radiant geometric light arches',
  thanh_moc_sinh_menh_angel: 'luminous Eden-ivory & spring-emerald Life-Seraph botanical conservatory dome wrapped in gilded flowering olive vines and pure crystal healing fountains',
  hai_trieu_thien_su_angel: 'ethereal pearl-white & deep-sapphire Milky-Way Ocean Seraph temple balcony overlooking luminous starlight-water cascades and floating pearl astrolabes',
  thien_hoa_chuc_phuc_angel: 'blazing sunlit white-gold & vermilion Dawn-Flame Seraph sun-altar temple encircled by soaring gilded fire-wing arches and radiant morning clouds',
  hon_don_so_nguyen_angel: 'primordial cathedral-ivory, starlight-obsidian & liquid-gold Genesis Archangel creation sanctuary centered beneath monumental rotating golden armillary rings',
  canh_kim_tinh_linh_elf: 'cold aristocratic forged-platinum & midnight-slate High-Elf Sword-Prison courtyard bristling with geometric silver execution-blade monoliths and frost mist',
  co_moc_u_lam_elf: 'mysterious nocturnal deep-pine & antique-gold Ancient-Forest High-Elf thorny sanctuary hall entwined with bioluminescent emerald spirit roots',
  tan_hoa_tro_tan_elf: 'smoldering charcoal-obsidian & ember-vermilion Cinder-Flame High-Elf imperial ruined throne terrace lit by swirling golden-scarlet ash currents',
  hoang_tho_thach_vuong_elf: 'monumental dark-basalt & gilded-topaz Stone-Abyss High-Elf subterranean imperial hall lined with towering carved amber-veined monolith columns',
  thien_quang_doa_lac_elf: 'haunting eclipsed pale-gold & twilight-obsidian Fallen-Sun High-Elf celestial amphitheater beneath a fractured golden solar corona halo',
  quang_minh_linh_loc_co: 'sun-dappled ivory-and-gold Sacred-Light Spirit Deer sanctuary meadow with shimmering white-jade bridge arches and floating dawn-blossom petals',
  vinh_da_huyen_mieu_co: 'enchanting midnight-velvet & gold-lantern Nocturnal Spirit-Cat moonlit rooftop courtyard adorned with dangling ruby-amethyst bells and starlit mist',
  hu_khong_ngan_diep_co: 'dreamlike iridescent silver-lavender Void Spirit-Butterfly crystal conservatory floating inside a calm pastel-indigo galaxy reflection pond',
  hon_don_thai_co_long_co: 'primordial emerald-gold & cosmic-violet Ancient Dragon-Maiden floating sky-altar ringed by carved jade cloud-pillars and swirling Genesis mist',
  cuu_thien_loi_ung_co: 'soaring azure-indigo & burnished-gold Nine-Heavens Thunder-Hawk cloud-peak sanctuary temple framed by crackling golden-violet sky spires',
  huyet_to_nu_so_vampire: 'opulent Gothic-Xianxia polished-obsidian & burnished-gold First Progenitor Blood Cathedral nave illuminated by warm crimson rose-windows and draped gold chains (STRICTLY ZERO purple/cyan neon)',
  huyet_nguyet_ba_tuoc_vampire: 'aristocratic moonlit obsidian castle balcony overlooking a calm scarlet blood-mirror lake beneath a glowing crimson full moon and thorny dark-rose arches (STRICTLY ZERO purple/cyan neon)',
  ngan_huyet_thanh_vuong_vampire: 'razor-sleek cold-silver, obsidian & blood-crimson Blood-Sword Queen Gothic sanctuary colonnade hung with gilded blade-chandeliers and crimson velvet drapery (STRICTLY ZERO purple/cyan neon)',
  xich_hong_cong_chua_vampire: 'solemn cathedral-obsidian & scarlet-ruby Sacred-Blood Nun Abbey sanctuary lit by glowing crimson altar tapers beneath pointed bat-wing Gothic arches (STRICTLY ZERO purple/cyan neon)',
  u_huyet_co_nuong_vampire: 'haunting midnight-obsidian Victorian-Xianxia pavilion garden carpeted in glowing blood-crimson spider-lilies (Bỉ Ngạn Hoa) and hanging burnished-gold ruby lanterns (STRICTLY ZERO purple/cyan neon)',
});

// =========================================================================
// BATCH 1 SPEC: 33 MISSING HN BGs (DYNAMIC) + 10 ALPHA + 4 /santhu ITEMS = 47
// =========================================================================
export function resolveMissingHonNguyenBackgrounds() {
  const bgDir = path.join(BACKEND_ROOT, 'assets', 'backgrounds');
  const existingDiskFiles = new Set(fs.existsSync(bgDir) ? fs.readdirSync(bgDir) : []);

  // Dynamically scan PET_CATALOG + BACKGROUND_BY_ID in canonical order
  const bgByPet = new Map();
  for (const bg of Object.values(BACKGROUND_BY_ID)) {
    if (bg && (bg.is_hon_nguyen_exclusive || String(bg.bg_id || '').startsWith('bg_hon_nguyen_')) && bg.pet_type) {
      bgByPet.set(bg.pet_type, bg);
    }
  }

  const missing = [];
  for (const pet of PET_CATALOG) {
    const bg = bgByPet.get(pet.pet_type);
    if (!bg) continue;
    const expectedFilename = `bg_hon_nguyen_${pet.pet_type}.webp`;
    if (existingDiskFiles.has(expectedFilename)) continue;
    missing.push({
      pet_type: pet.pet_type,
      pet_name: pet.pet_name,
      element: pet.element || 'Hỗn Độn',
      bg_id: `bg_hon_nguyen_${pet.pet_type}`,
      bg_name: bg.name || `Thánh Cảnh Hồn Nguyên • ${pet.pet_name}`,
      target_asset_path: `assets/backgrounds/${expectedFilename}`,
      identity_pet_path: `assets/pets/${pet.pet_type}_hon_nguyen.webp`,
    });
  }

  if (missing.length !== EXPECTED_MISSING_HN_BGS) {
    throw new Error(
      `Expected exactly ${EXPECTED_MISSING_HN_BGS} missing HN profile backgrounds on disk, resolved ${missing.length}`,
    );
  }
  return missing;
}

const V31_ALPHA_BOSSES_10 = [
  { id: 'alpha_kim', el: 'Kim', name: 'Alpha Bạch Kim Kiếm Sư Vương', desc: 'Ferocious sculpted white-platinum & forged-gold Armored Celestial Sword-Lion Alpha Beast bust/crest bristling with metallic mane-blades and razor diamond aura' },
  { id: 'alpha_moc', el: 'Mộc', name: 'Alpha Cổ Mộc Độc Đằng Vương', desc: 'Ancient gnarled emerald-jade & amber Thorn-Stag Forest Sovereign Alpha Beast with glowing mossy antler-crown and coiling luminous emerald spirit-vines' },
  { id: 'alpha_tho', el: 'Thổ', name: 'Alpha Côn Lôn Thạch Giáp Cự Thú', desc: 'Colossal carved dark-basalt & molten-amber Mountain Behemoth Alpha Beast plated in imperial golden tectonic armor ridges and glowing topaz fissure-eyes' },
  { id: 'alpha_thuy', el: 'Thủy', name: 'Alpha Thương Hải Huyền Giao Vương', desc: 'Regal abyssal-sapphire & frost-silver Sea-Serpent Sovereign Alpha Beast with crystalline wave-crest fins and luminous aquamarine pearl mane' },
  { id: 'alpha_hoa', el: 'Hỏa', name: 'Alpha Xích Diễm Phần Thiên Hống', desc: 'Blazing obsidian-basalt & molten-vermilion Solar Flame-Hound Alpha Beast wreathed in sculpted golden fire-mane coils and ruby ember fangs' },
  { id: 'alpha_loi', el: 'Lôi', name: 'Alpha Cửu Tiêu Lôi Đình Ưng Vương', desc: 'Imperious royal-indigo & burnished-gold Storm-Roc Alpha Beast with razor-edged electric amethyst pinion feathers and crackling lightning-crown crest' },
  { id: 'alpha_am', el: 'Ám', name: 'Alpha Cửu U Thệ Hồn Ma Lang', desc: 'Menacing obsidian-silver & blood-crimson Underworld Dire-Wolf Alpha Beast adorned with dark-gold spirit chains and piercing glowing ruby fangs' },
  { id: 'alpha_quang', el: 'Quang', name: 'Alpha Thái Dương Kim Dực Kỳ Lân', desc: 'Radiant ivory-gold & sunlit-diamond Solar Winged-Qilin Alpha Beast crowned by a sharp geometric sunburst halo and pearlescent sacred scales' },
  { id: 'alpha_hu_khong', el: 'Hư Không', name: 'Alpha Tinh Khung Liệt Ảnh Yêu Hổ', desc: 'Ethereal midnight-indigo & starlight-silver Astral Rift-Tiger Alpha Beast with translucent galaxy-crystal stripes and floating spatial shard-rings' },
  { id: 'alpha_hon_don', el: 'Hỗn Độn', name: 'Alpha Hồng Mông Hỗn Độn Hung Thú', desc: 'Primordial liquid-gold & iridescent cosmic-violet Chaos Chimera Sovereign Alpha Beast encircled by a fractured ancient golden Taiji-rune ring' },
];

const V31_SANTHU_ITEMS_4 = [
  { id: 'ma_hon_tinh', el: 'Săn Thú', rarity: 'Nguyên Liệu', name: 'Ma Hồn Tinh', desc: 'Multifaceted luminous dark-crimson & molten-gold Demonic Soul-Crystal gem cluster suspended cleanly inside a delicate sculpted obsidian-gold spirit prism halo' },
  { id: 'santhu_lure', el: 'Săn Thú', rarity: 'Tiêu Hao', name: 'Hương Dụ Ma Thú', desc: 'Ornate carved nephrite-jade & burnished-gold Xianxia spirit-lure incense censer emitting a tightly curled graceful ribbon of glowing golden-amber lure smoke (bounded cleanly inside margin)' },
  { id: 'santhu_bounty', el: 'Săn Thú', rarity: 'Nhiệm Vụ', name: 'Lệnh Truy Nã Ma Vương', desc: 'Imperial crimson-lacquer & forged-gold hexagonal Xianxia Hunter Bounty Warrant Seal-Token embossed with a golden beast-claw crest and crimson silk tassel' },
  { id: 'santhu_omen', el: 'Săn Thú', rarity: 'Cảnh Báo', name: 'Điềm Báo Đột Kích Alpha', desc: 'Dramatic razor-crisp glowing scarlet-and-molten-gold Hunter Warning Fang-Eye talisman crest radiating sharp symmetrical crimson-gold danger arcs' },
];

// =========================================================================
// BATCH 2 SPEC: VER 3.2 WORLD BOSSES (5 BOSS + 4 UI + 5 BANNERS = 14)
// =========================================================================
const V32_WORLD_BOSSES_5 = [
  {
    id: 'wb_kim_tho_ma_vuong',
    bannerId: 'wb_banner_kim_tho',
    el: 'Kim • Thổ',
    name: 'Kim Thổ Hoàng Kim Ma Vương',
    desc: 'Colossal sovereign Xianxia Armored Golden-Basalt Demon Titan bust & upper torso forged from white-platinum bastion plates, glowing molten-topaz tectonic cracks, sweeping obsidian-gold bull-dragon crown and floating fortress monolith shields',
    bannerScene: 'colossal fractured golden-basalt canyon fortress splitting under towering platinum monoliths and glowing amber tectonic magma rifts, dramatic epic wide boss arena lighting',
  },
  {
    id: 'wb_thuy_loi_hai_de',
    bannerId: 'wb_banner_thuy_loi',
    el: 'Thủy • Lôi',
    name: 'Thủy Lôi Thương Hải Đế Vương',
    desc: 'Majestic abyssal-sapphire & electric-violet Ocean-Storm Leviathan Emperor wearing a jagged coral-platinum storm crown, crackling violet-gold thunder arcs coiling around crystalline glacial scales and trident-crest halo',
    bannerScene: 'raging midnight-sapphire immortal abyssal ocean maelstrom illuminated by towering violet-gold sky-lightning pillars and ancient sunken jade storm-gates',
  },
  {
    id: 'wb_hoa_moc_yeu_ton',
    bannerId: 'wb_banner_hoa_moc',
    el: 'Hỏa • Mộc',
    name: 'Hỏa Mộc Phần Lâm Yêu Tôn',
    desc: 'Awesome ancient scarlet-ember & bioluminescent-emerald Burning World-Tree Demon Sovereign crowned with charred golden-jade antlers wreathed in crisp molten phoenix-flames and emerald spirit blossoms',
    bannerScene: 'monumental ancient celestial cedar-jade forest cathedral ablaze with controlled golden-vermilion spirit fire and drifting luminous emerald ash-petals',
  },
  {
    id: 'wb_quang_am_song_thanh',
    bannerId: 'wb_banner_quang_am',
    el: 'Quang • Ám',
    name: 'Quang Ám Nhật Nguyệt Song Thánh',
    desc: 'Symmetrical dual-aspect Celestial Eclipse Sovereign emblem-titan combining pure sunlit white-gold solar crown on the left half and dark-obsidian crimson-moon eclipse armor on the right half around a balanced Yin-Yang crystal core',
    bannerScene: 'split celestial temple horizon where a blazing sunlit white-gold sky cathedral meets a brooding obsidian-crimson eclipse citadel over a mirror-glass terrace',
  },
  {
    id: 'wb_hu_khong_hon_don_de',
    bannerId: 'wb_banner_hu_khong_hon_don',
    el: 'Hư Không • Hỗn Độn',
    name: 'Hư Không Hỗn Độn Thái Cổ Đế',
    desc: 'Transcendent Primordial Void-Chaos Cosmic Sovereign Entity clad in liquid-gold armillary regalia and starlight-obsidian nebula armor framing an incandescent eight-pointed Genesis void-eye core',
    bannerScene: 'shattered primordial cosmic observatory islands drifting around a monumental liquid-gold & starlight-violet Genesis spatial vortex in deep space',
  },
];

const V32_WORLDBOSS_UI_4 = [
  { id: 'an_ky_boss', el: 'World Boss', rarity: 'Tiền Tệ Boss', name: 'Ấn Ký Boss Thế Giới', desc: 'Heavy imperial hexagonal forged burnished-gold & crimson-ruby Boss Sovereign Medallion Token inlaid with an embossed celestial dragon-seal relief and faceted sapphire compass points' },
  { id: 'wb_break_shield', el: 'World Boss', rarity: 'Cơ Chế', name: 'Biểu Tượng Phá Kiên Cố (Break Bar)', desc: 'Crisp high-contrast golden-amber & platinum armored war-shield emblem dramatically cleaved down the center by a clean luminous diamond impact shockwave (instant 128px readability)' },
  { id: 'wb_resonance_mark', el: 'World Boss', rarity: 'Cơ Chế', name: 'Ấn Ký Cộng Hưởng Đồng Đội', desc: 'Three interlocking luminous aquamarine, molten-gold, and crimson Xianxia spirit-rune rings converging onto a radiant six-pointed Co-op Resonance crystal star' },
  { id: 'wb_golden_edict', el: 'World Boss', rarity: 'Lệnh Bài', name: 'Lệnh Boss Hoàng Kim', desc: 'Resplendent imperial solid-gold & white-jade Celestial Summoning Edict Tablet crowned with sculpted cloud-dragon relief and twin crimson-gold silk tassels' },
];

// =========================================================================
// BATCH 3 SPEC: VER 3.3 ★ LONG TỘC (5 HN PETS × 7 = 35 + 15 PB × 3 = 45 = 80)
// =========================================================================
const V33_LONG_TOC_PETS = [
  {
    id: 'hoang_long_tran_nhac_dragon',
    slug: 'hoang_long',
    el: 'Thổ',
    baseName: 'Hoàng Long - Trấn Nhạc Long Cơ',
    evoName: 'Hoàng Long - Trấn Nhạc Long Cơ (Chân Thần)',
    hnName: '« Trấn Nhạc - Hoàng Long Thánh Đế Cơ »',
    hairEyes: 'warm amber-gold slit dragon eyes, cascading dark-chestnut hair streaked with spun imperial gold',
    hornsScales: 'sculpted imperial golden-jade curving dragon horns tucked cleanly above brow, subtle golden-amber dragon-scale pauldrons & sleek gilded jade-amber dragon tail curving low behind calves (human ears ONLY — ZERO pointed Elf ears)',
    basePose: 'grounded three-quarter front imperial stance with weight evenly anchored hips -> knee -> planted right foot, left hand calmly resting atop a sculpted nephrite-jade dragon-seal tablet at hip level, right sleeve flowing naturally downward, composed regal earth-sovereign gaze',
    evoPose: 'authoritative angled 3/4 counter-turn facing slightly left (shoulders, torso, hips and both feet turned cleanly together on shared ground plane), right forearm raised holding a hovering golden Kunlun mountain-seal orb, left hand guiding a sculpted jade ribbon sash, serene commanding gaze',
    hnPose: 'majestic slightly elevated sovereign hovering poise (relaxed natural feet above floating nephrite cloud-stone wisps, tucked golden tectonic dragon halo close behind shoulders), both arms poised gracefully outward orchestrating twin glowing amber-gold Long Ấn earth seals',
    baseVisual: 'refined imperial ochre-gold, deep-obsidian and celadon-nephrite Dragon-Clan martial silk gown adorned with embossed scale-brocade obi and carved amber-jade waist pendants',
    evoVisual: 'ascended True God Earth-Dragon Sovereign wearing a sculpted golden-nephrite dragon-crest coronet tucked close to hair, layered amber-scale imperial shoulder mantle and orbiting golden Kunlun rune rings',
    hnVisual: 'supreme Hồn Nguyên Imperial Yellow-Dragon Empress in ceremonial liquid-gold, dark-basalt brocade and glowing nephrite dragon-scale regalia framed by a tight sculpted golden tectonic halo and twin ethereal golden earth-dragon ribbons',
    medallionVibe: 'calm unshakable imperial Earth-Dragon Empress dignity at natural eye-level portrait angle with warm golden slit eyes and sculpted golden-jade dragon horns overlapping inner bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted miniature Kunlun mountain-dragon reliefs, gilded nephrite scale-clasps & faceted imperial-topaz compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic flowing imperial-amber & ochre-gold silk ribbons sweeping beyond the rim, sculpted golden dragon scales & nephrite cloud scrolls, fine gold chains with faceted topaz drops, and a carved Imperial Yellow-Dragon horn crest at 12 o’clock',
    bgScene: 'monumental Kunlun imperial amber-gold & nephrite mountain-dragon throne terrace framed by carved golden scale-pillars, sunlit mountain clouds and floating earth-seal plinths',
    sig: {
      wName: '« Hoàng Long Trấn Nhạc Long Ấn Chùy »', wDesc: 'Monumental imperial hammered-gold & nephrite-jade Dragon-Seal War-Scepter Mace wrapped in a sculpted golden earth-dragon coil around a glowing hexagonal topaz mountain core',
      gName: '« Hoàng Long Côn Lôn Long Lân Châu »', gDesc: 'Faceted warm amber-topaz Dragon-Scale Sovereign Orb cradled cleanly inside sculpted gilded nephrite dragon claws and earth-seal rings',
      sName: '« Hoàng Long Trấn Nhạc Long Ấn Hồn »', sDesc: 'Imperial golden-amber coiled Yellow-Dragon sovereign seal emblem radiating crisp octagonal Kunlun earth-shatter rune crests',
    },
  },
  {
    id: 'thuong_hai_ngao_long_dragon',
    slug: 'thuong_hai_long',
    el: 'Thủy',
    baseName: 'Thương Hải - Ngao Long Thần Nữ',
    evoName: 'Thương Hải - Ngao Long Thần Nữ (Chân Thần)',
    hnName: '« Ngao Long - Thương Hải Thủy Đế Cơ »',
    hairEyes: 'luminous aquamarine slit dragon eyes, flowing moonlight-silver hair with deep sapphire-teal inner locks',
    hornsScales: 'translucent crystal-sapphire branching coral-dragon horns, pearlescent teal-silver dragon-scale sleeves & graceful luminous azure-silver dragon tail curving smoothly near ankles (human ears ONLY — ZERO pointed Elf ears)',
    basePose: 'graceful poised standing contrapposto angled slightly right with weight planted firmly through hips -> left knee -> left foot, right hand delicately lifting a shimmering sea-pearl silk ribbon, left arm relaxed beside pleated wave-hem skirt, tranquil noble ocean-princess expression',
    evoPose: 'dynamic balanced martial guard turned 3/4 right with synchronized torso/hips/feet on a shared ground plane, left hand channeling a crisp translucent sapphire water-dragon swirl forward while right hand holds a crystal coral-jade seal at shoulder height',
    hnPose: 'ethereal floating Celestial Sea-Dragon Sovereign posture with gracefully arched back and relaxed trailing toes amid sculpted liquid-pearl tidal ribbons, arms sweeping smoothly to command an intimate tucked sapphire-pearl tidal halo behind shoulders',
    baseVisual: 'layered translucent aquamarine, deep-ocean sapphire and pearl-silver Dragon-Clan Xianxia silk robes trimmed with sculpted sea-pearl tassels and shimmering dragon-scale bodice filigree',
    evoVisual: 'ascended True God Sea-Dragon Maiden crowned with an ornate silver-coral & sapphire dragon diadem, billowing translucent ocean-silk cape edged with crystalline wave scales and floating pearl tide-rings',
    hnVisual: 'supreme Hồn Nguyên Abyssal-Ocean Dragon Empress clad in haute liquid-silver, deep-sapphire velvet and opalescent pearl-scale ceremonial vestments framed by a tight sculpted tidal-pearl dragon halo',
    medallionVibe: 'serene aristocratic Sea-Dragon Princess luminosity at natural eye-level angle with glowing aquamarine slit eyes and crystal-sapphire dragon horns subtly crossing inner bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted silver sea-dragon fins, translucent pearl shells & faceted deep-sapphire compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping translucent sapphire & pearl-silver tidal silk ribbons breaking the edge, sculpted coral-crystal dragon fins, sea-lotus blooms, hanging pearl-sapphire chains, and a Sea-Dragon Pearl Diadem crest at 12 o’clock',
    bgScene: 'opulent abyssal-sapphire & pearl-jade Underwater Dragon Palace courtyard framed by glowing coral-crystal columns, suspended luminous water-mirrors and shimmering sea-pearl chandeliers',
    sig: {
      wName: '« Thương Hải Ngao Long Phá Lãng Kích »', wDesc: 'Aristocratic deep-sapphire crystal & moon-silver Sea-Dragon Halberd-Trident entwined with sculpted silver water-dragon coils and luminous sea-pearl prongs',
      gName: '« Thương Hải Long Cung Trân Châu »', gDesc: 'Radiant iridescent aquamarine Dragon-Pearl heart suspended inside interlocking silver wave-crest dragon fins and coral filigree',
      sName: '« Thương Hải Ngao Long Thủy Ấn Hồn »', sDesc: 'Graceful coiled sapphire-and-silver Celestial Water-Dragon crest encircling a luminous faceted sea-pearl Long Ấn sigil',
    },
  },
  {
    id: 'bach_kim_kiem_long_dragon',
    slug: 'bach_kim_long',
    el: 'Kim',
    baseName: 'Bạch Kim - Kiếm Long Thánh Nữ',
    evoName: 'Bạch Kim - Kiếm Long Thánh Nữ (Chân Thần)',
    hnName: '« Kiếm Long - Bạch Kim Đế Long Cơ »',
    hairEyes: 'razor-bright liquid-silver dragon slit eyes, sleek pure-platinum waist-length hair with champagne-gold pins',
    hornsScales: 'sleek razor-forged mirror-platinum blade-curved dragon horns, sculpted white-gold dragon-scale corsetry & articulated silver-platinum bladed dragon tail sweeping cleanly behind (human ears ONLY — ZERO pointed Elf ears)',
    basePose: 'poised upright sword-duelist stance with planted balanced feet angled slightly left, right hand poised crisply at hip resting on a gilded dragon-sword pommel, left arm hanging straight with poised aristocratic composure, cool sharp noble expression',
    evoPose: 'composed 3/4 sword-commanding stance turned right with torso/hips/knees/feet unified on ground plane, two slender fingers of right hand raised in a Daoist sword-seal gesture summoning four neat platinum spirit blades fanned tightly behind shoulders',
    hnPose: 'sovereign mid-air levitating Sword-Dragon Empress poise with straight stately posture, left hand resting near collarbone crystal seal and right arm extended diagonally downward commanding a tight octagonal mirror-platinum blade-scale halo tucked behind shoulders',
    baseVisual: 'razor-tailored cathedral-ivory, forged-platinum and champagne-gold Dragon-Clan martial gown with metallic dragon-scale shoulder epaulets, clean pleated thigh-slit skirt and armored silk shin-guards',
    evoVisual: 'ascended True God Platinum Sword-Dragon wearing a sculpted mirror-platinum blade-horn coronet tucked close, white-gold scale-armored mantle lined in silver silk and crisp orbiting spirit-blade seals',
    hnVisual: 'supreme Hồn Nguyên White-Platinum Sword-Dragon Empress in haute imperial mirror-platinum scale armor and billowing snow-gold ceremonial train framed by a tight radiant geometric sword-dragon halo',
    medallionVibe: 'sharp poised imperial Platinum Sword-Dragon Empress confidence at eye-level angle with luminous silver slit eyes and forged platinum dragon horns overlapping inner rim (ZERO Elf ears)',
    medallionCrest: 'sculpted platinum dragon-scale blades, crossed miniature sword-hilts & faceted white-diamond compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping white-gold & mirror-platinum battle-silk ribbons breaking the border, sculpted blade-edged dragon scales, metallic white-jade roses, fine platinum chains with diamond drops, and a Sword-Dragon Crown crest at 12 o’clock',
    bgScene: 'razor-clean mirror-platinum & champagne-gold Dragon-Sword Imperial Sanctuary terrace lined with towering forged blade-pillars and warm sunlit white-gold clouds',
    sig: {
      wName: '« Bạch Kim Kiếm Long Trảm Đạo Kiếm »', wDesc: 'Supreme forged mirror-platinum & liquid-gold Dragon-Fang Imperial Greatsword featuring sculpted platinum dragon-jaw crossguard and razor diamond blade core',
      gName: '« Bạch Kim Long Tâm Kim Cương Ấn »', gDesc: 'Octagonal mirror-white diamond Dragon-Heart locked tightly inside sculpted forged-platinum blade-scales and champagne-gold rings',
      sName: '« Bạch Kim Kiếm Long Kim Ấn Hồn »', sDesc: 'Sharp mirror-platinum & white-gold Winged Sword-Dragon crest framing a blazing central imperial dragon-blade Long Ấn seal',
    },
  },
  {
    id: 'cuu_tieu_loi_long_dragon',
    slug: 'cuu_tieu_long',
    el: 'Lôi',
    baseName: 'Cửu Tiêu - Lôi Long Nữ Vương',
    evoName: 'Cửu Tiêu - Lôi Long Nữ Vương (Chân Thần)',
    hnName: '« Cửu Tiêu - Lôi Đình Long Hoàng Cơ »',
    hairEyes: 'electrifying violet-gold dragon slit eyes, dynamic dark-indigo layered hair tipped with crisp electric-lavender lightning sheen',
    hornsScales: 'jagged translucent amethyst-and-gold storm-dragon horns crackling subtly, iridescent royal-indigo & burnished-gold dragon-scale bracers & sleek storm-dragon tail arcing cleanly behind knees (human ears ONLY — ZERO pointed Elf ears)',
    basePose: 'confident grounded warrior-empress stance with feet planted cleanly shoulder-width on shared ground plane, torso slightly angled left, right hand casually resting on hip while left hand cradles a crisp miniature sphere of violet-gold thunder sparks, fierce charismatic half-smile',
    evoPose: 'dynamic balanced forward-angled 3/4 stance turned right (shoulders, hips and knees aligned naturally — zero awkward twist), right arm raised holding a forged storm-gold thunder-drum seal while crisp lightning ribbons loop tightly behind her shoulders',
    hnPose: 'commanding airborne Storm-Dragon Empress hover with one knee naturally bent in effortless flight and feet relaxed, both hands weaving glowing violet-gold thunder-seal mudras in front of a tight sculpted nine-drum storm-dragon halo tucked behind shoulders',
    baseVisual: 'sleek royal-indigo, dark-obsidian and hammered-gold Dragon-Clan storm-martial silk attire with layered scale-armor skirt panels, electric-amethyst sash and gilded thunder-cloud embroidery',
    evoVisual: 'ascended True God Storm-Dragon Queen crowned with a sharp burnished-gold & amethyst lightning-dragon tiara tucked low, sweeping storm-indigo cape stitched with golden thunder-runes and six miniature floating thunder-drums',
    hnVisual: 'supreme Hồn Nguyên Nine-Heavens Thunder-Dragon Empress in royal-indigo velvet, liquid-gold scale couture and shimmering electric-violet thunder-silk train framed by a tight sculpted storm-dragon ring',
    medallionVibe: 'fierce charismatic Nine-Heavens Thunder-Dragon Queen energy with piercing violet-gold slit eyes and amethyst-gold storm horns crossing the inner bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted miniature golden thunder-drums, amethyst storm-dragon scales & faceted electric-amethyst compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping storm-indigo & molten-gold silk ribbons breaking the edge, sculpted thunder-cloud dragon coils, amethyst storm-lotus blossoms, hanging gold chains with violet crystal drops, and a Nine-Heavens Storm-Dragon Crown at 12 o’clock',
    bgScene: 'dramatic Nine-Heavens royal-indigo & hammered-gold Thunder-Dragon imperial sky-citadel suspended among crackling violet-gold storm clouds and gilded dragon-drum pillars',
    sig: {
      wName: '« Cửu Tiêu Lôi Long Thiên Phạt Thương »', wDesc: 'High-voltage forged obsidian-gold & electric-amethyst Thunder-Dragon Imperial Spear with twin storm-horn prongs and crackling violet-gold dragon coils',
      gName: '« Cửu Tiêu Lôi Đình Long Hạch Châu »', gDesc: 'Crackling faceted electric-amethyst Storm-Dragon Core suspended cleanly inside hammered-gold thunder-drum filigree rings',
      sName: '« Cửu Tiêu Lôi Long Lôi Ấn Hồn »', sDesc: 'Fierce coiled indigo-and-gold Nine-Heavens Thunder-Dragon crest encircled by crisp symmetrical storm-drum Long Ấn seals',
    },
  },
  {
    id: 'thai_co_hon_don_long_dragon',
    slug: 'thai_co_long',
    el: 'Hỗn Độn',
    baseName: 'Thái Cổ - Hỗn Độn Tổ Long Cơ',
    evoName: 'Thái Cổ - Hỗn Độn Tổ Long Cơ (Chân Thần)',
    hnName: '« Thái Cổ - Hồng Mông Tổ Long Đế Cơ »',
    hairEyes: 'mesmerizing heterochromic liquid-gold & cosmic-violet primordial dragon slit eyes, luminous pearl-silver hair flowing into iridescent midnight-nebula tips',
    hornsScales: 'majestic ancient carved white-jade & liquid-gold Ancestral Dragon horns, iridescent dark-gold & pearl dragon-scale ceremonial pauldrons & flowing primordial cosmic-gold dragon tail sweeping low (human ears ONLY — ZERO pointed Elf ears)',
    basePose: 'stately front-3/4 Ancestral Dragon Empress stance grounded cleanly on shared plane, left hand poised gracefully near waist-level holding a glowing miniature primordial jade-gold Dragon Orb, right arm relaxed along draped ceremonial sleeve, timeless calm sovereign gaze',
    evoPose: 'regal poised counter-angle turned slightly left with unified shoulder-torso-hip alignment, both forearms raised asymmetrically framing a rotating translucent golden primordial Taiji-Dragon seal over her palms',
    hnPose: 'transcendent hovering Primordial Ancestral Dragon Sovereign poise with relaxed poised legs draped in sweeping cosmic-gold brocade, right hand lifted serenely toward a glowing Genesis star-orb while a tight sculpted primordial twin-dragon halo rests cleanly behind shoulders',
    baseVisual: 'opulent midnight-obsidian, pearl-ivory and liquid-gold Primordial Dragon-Clan Xianxia ceremonial robe inlaid with iridescent cosmic dragon-scale lattice and golden nebula ribbon sashes',
    evoVisual: 'ascended True God Primordial Dragon Sovereign wearing a carved imperial white-jade & liquid-gold Ancestral Dragon coronet tucked cleanly, layered iridescent nebula-gold scale cape and floating twin chaos-seal rings',
    hnVisual: 'supreme Hồn Nguyên Primordial Ancestral Dragon Empress in transcendent liquid-gold, iridescent obsidian-nebula and white-jade dragon-scale imperial vestments framed by a tight cosmic Genesis dragon halo',
    medallionVibe: 'transcendent serene Primordial Ancestral Dragon Empress majesty with heterochromic gold-violet slit eyes and ancient white-jade/gold dragon horns breaking the inner rim (ZERO Elf ears)',
    medallionCrest: 'sculpted twin ancestral dragon reliefs, primordial Taiji filigree & iridescent opal-gold compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping liquid-gold & cosmic-obsidian silk ribbons breaking the circular rim, sculpted ancestral dragon coils, luminous jade-gold genesis lotuses, fine gold astrolabe chains with opal drops, and a Primordial Ancestral Dragon Crown at 12 o’clock',
    bgScene: 'transcendent Primordial Ancestral Dragon sky-palace floating amidst liquid-gold creation clouds, carved white-jade dragon causeways and glowing iridescent cosmic constellations',
    sig: {
      wName: '« Thái Cổ Hỗn Độn Tổ Long Thiên Kích »', wDesc: 'Transcendent liquid-gold, white-jade & iridescent nebula-obsidian Ancestral Dragon Sovereign Halberd combining crescent chaos blade, golden dragon-jaw guard and floating primordial core',
      gName: '« Thái Cổ Hồng Mông Tổ Long Châu »', gDesc: 'Iridescent swirling primordial gold-and-nebula Ancestral Dragon-Origin Pearl cradled inside twin interlocking liquid-gold dragon coils',
      sName: '« Thái Cổ Hỗn Độn Tổ Long Ấn Hồn »', sDesc: 'Supreme primordial twin liquid-gold & cosmic-violet Ancestral Dragons encircling an incandescent Genesis Chaos Long Ấn seal',
    },
  },
];

// =========================================================================
// BATCH 4 SPEC: VER 3.4 (4 EX BOSS + 3 SONG TU + 2 CLAN UI + 30 WAVE-1 S2 = 39)
// =========================================================================
const V34_CLAN_AND_SONGTU_9 = [
  { id: 'ex_boss_thuong_hai_long', subCat: 'ex_boss', el: 'EX Boss • Thủy', rarity: 'Boss EX', name: 'EX Thương Hải Huyền Long Thần', desc: 'Colossal Abyssal Sapphire-and-Platinum Sea-Dragon EX Boss Sovereign bust crowned with coral-crystal horns and swirling translucent ocean-maelstrom runes' },
  { id: 'ex_boss_cang_khon_kiem', subCat: 'ex_boss', el: 'EX Boss • Kim', rarity: 'Boss EX', name: 'EX Càn Khôn Vạn Kiếm Thần Tôn', desc: 'Monumental forged-platinum & molten-gold Armored Sword-Deity EX Boss Sovereign framed by a symmetrical fan of twelve floating razor spirit greatswords' },
  { id: 'ex_boss_u_minh_huyet_vuong', subCat: 'ex_boss', el: 'EX Boss • Ám', rarity: 'Boss EX', name: 'EX U Minh Huyết Dạ Ma Vương', desc: 'Dread Gothic-Xianxia obsidian & blood-crimson Underworld Blood-Emperor EX Boss crowned with jagged thorny obsidian-gold horns and draped ruby soul-chains' },
  { id: 'ex_boss_thai_co_linh_than', subCat: 'ex_boss', el: 'EX Boss • Hỗn Độn', rarity: 'Boss EX', name: 'EX Thái Cổ Hồng Mông Linh Thần', desc: 'Transcendent liquid-gold & starlight-amethyst Primordial Spirit-Deity EX Boss encircled by rotating carved white-jade Bagua seal monoliths' },
  { id: 'song_tu_dong_tam_an', subCat: 'song_tu_ui', el: 'Song Tu', rarity: 'Đồng Tâm Kỹ', name: 'Ấn Ký Đồng Tâm Song Tu', desc: 'Luminous intertwining rose-gold & aquamarine-jade twin phoenix-and-lotus heart-seal emblem radiating harmonious golden-pink couple resonance arcs' },
  { id: 'song_tu_uyen_uong_kiem', subCat: 'song_tu_ui', el: 'Song Tu', rarity: 'Luận Kiếm 2v2', name: 'Uyên Ương Song Kiếm Huy Hiệu', desc: 'Matched crossed pair of radiant rose-gold and moon-silver Xianxia twin immortal swords bound at the hilts by an ornate crimson-gold silk love-knot ribbon' },
  { id: 'song_tu_tuan_le_ruong', subCat: 'song_tu_ui', el: 'Song Tu', rarity: 'Rương Tuần', name: 'Rương Đồng Tâm Song Tu Tuần', desc: 'Exquisite crimson-lacquer, pearl-jade and spun-gold Xianxia Couple Treasure Coffer clasped by twin sculpted golden mandarin-duck reliefs glowing softly with rose-gold light' },
  { id: 'clan_war_drum', subCat: 'clan_war_ui', el: 'Gia Tộc', rarity: 'Chiến Cổ', name: 'Chiến Cổ Xuất Chinh Gia Tộc', desc: 'Majestic imperial crimson-lacquer & hammered-gold Xianxia Clan War-Drum mounted in carved dark-jade dragon brackets, radiating crisp golden acoustic shock-rings' },
  { id: 'clan_expedition_crest', subCat: 'clan_war_ui', el: 'Gia Tộc', rarity: 'Bí Cảnh', name: 'Huy Hiệu Bí Cảnh Gia Tộc', desc: 'Regal gilded-jade & sapphire-gold Xianxia Clan Expedition Shield-Banner Crest inlaid with four compass stars and crossed golden halberd-spears' },
];

// =========================================================================
// BATCH 5 SPEC: VER 3.5 VÔ TẬN THÍ LUYỆN & ĐẠO QUẢ ẤN KÝ (13 ASSETS / 13 EMOJIS)
// =========================================================================
const V35_VOTAN_DAOQUA_13 = [
  { id: 'phoi_dao_qua', subCat: 'dao_qua_mat', el: 'Đạo Quả', rarity: 'Nguyên Liệu', name: 'Phôi Đạo Quả Nguyên Sơ', desc: 'Luminous carved translucent white-jade & liquid-gold uncarved Dao-Fruit Seed Prism suspended inside delicate floating golden cultivation-rune rings' },
  { id: 'dao_qua_pha_giap', subCat: 'dao_qua_rune', el: 'Đạo Quả • Phá Giáp', rarity: 'Ấn Ký I–V', name: 'Đạo Quả • Phá Giáp Long Ấn', desc: 'Angular hammered-gold & volcanic-amber Armor-Shattering Dao-Fruit Rune Stone carved with a razor sword-cleave crest and faceted orange-gold crystal core' },
  { id: 'dao_qua_phan_ung', subCat: 'dao_qua_rune', el: 'Đạo Quả • Phản Ứng', rarity: 'Ấn Ký I–V', name: 'Đạo Quả • Phản Ứng Nguyên Tố', desc: 'Prismatic dual-tone sapphire-and-vermilion Elemental-Reaction Dao-Fruit Rune Stone surrounded by crisp interlocking elemental spark-orbits' },
  { id: 'dao_qua_ho_the', subCat: 'dao_qua_rune', el: 'Đạo Quả • Hộ Thể', rarity: 'Ấn Ký I–V', name: 'Đạo Quả • Hộ Thể Kim Cương', desc: 'Fortified octagonal emerald-jade & burnished-gold Aegis-Shield Dao-Fruit Rune Stone framed by clean protective lotus-bastion filigree' },
  { id: 'dao_qua_tinh_huyet', subCat: 'dao_qua_rune', el: 'Đạo Quả • Tinh Huyết', rarity: 'Ấn Ký I–V', name: 'Đạo Quả • Tinh Huyết Trường Sinh', desc: 'Rich faceted blood-ruby & champagne-gold Vitality-Essence Dao-Fruit Rune Stone nested inside warm glowing crimson-gold lotus petals' },
  { id: 'dao_qua_toc_van', subCat: 'dao_qua_rune', el: 'Đạo Quả • Tốc Vận', rarity: 'Ấn Ký I–V', name: 'Đạo Quả • Tốc Vận Phong Lôi', desc: 'Sleek aerodynamic celadon-silver & electric-gold Gale-Swiftness Dao-Fruit Rune Stone flanked by twin swept wind-wing silver fins' },
  { id: 'slot_thien', subCat: 'dao_qua_slot', el: 'Ô Đạo Quả', rarity: 'Thiên Vị', name: 'Huy Hiệu Ô Đạo Quả • Thiên', desc: 'Circular cathedral-gold & sunlit-sapphire Heaven-Position Socket Crest embossed with crisp radiant solar-cloud filigree around a hollow faceted gem bezel' },
  { id: 'slot_dia', subCat: 'dao_qua_slot', el: 'Ô Đạo Quả', rarity: 'Địa Vị', name: 'Huy Hiệu Ô Đạo Quả • Địa', desc: 'Square-framed bronze-gold & nephrite-jade Earth-Position Socket Crest engraved with crisp mountain-tectonic corners around a hollow faceted gem bezel' },
  { id: 'slot_nhan', subCat: 'dao_qua_slot', el: 'Ô Đạo Quả', rarity: 'Nhân Vị', name: 'Huy Hiệu Ô Đạo Quả • Nhân', desc: 'Hexagonal rose-gold & pearl-ivory Mortal-Spirit Socket Crest woven with graceful blooming lotus scrolls around a hollow faceted gem bezel' },
  { id: 'votan_aug_cuong_cong', subCat: 'votan_augment', el: 'Vô Tận', rarity: 'Ấn Chiến Thuật', name: 'Ấn Vô Tận • Cuồng Công Phá Trận', desc: 'Blazing crimson-gold & platinum Roguelike Offensive Augment Talisman Medallion displaying crossed flaring battle-blades over an incandescent ruby star' },
  { id: 'votan_aug_ho_giap', subCat: 'votan_augment', el: 'Vô Tận', rarity: 'Ấn Chiến Thuật', name: 'Ấn Vô Tận • Bất Hoại Hộ Giáp', desc: 'Luminous emerald-jade & spun-gold Roguelike Defensive Augment Talisman Medallion showing a pristine faceted diamond-aegis dome within golden rune arcs' },
  { id: 'votan_aug_linh_hoat', subCat: 'votan_augment', el: 'Vô Tận', rarity: 'Ấn Chiến Thuật', name: 'Ấn Vô Tận • Linh Hoạt Luân Chuyển', desc: 'Dynamic aquamarine-silver & champagne-gold Roguelike Relay-Tempo Augment Talisman Medallion showing three sweeping elemental cycle arrows around a star core' },
  { id: 'votan_thien_kiep_seal', subCat: 'votan_tribulation', el: 'Thiên Kiếp Tuần', rarity: 'Biến Số Tuần', name: 'Ấn Thiên Kiếp Nguyên Tố Tuần', desc: 'Dramatic obsidian-gold & electric-violet Weekly Elemental Tribulation Seal Crest combining lightning-cloud arches, glowing amber core and rotating elemental wedges' },
];

// =========================================================================
// BATCH 6 SPEC: VER 3.6 ★ MA TỘC PHÁP LUÂN (35+45=80) + 9 /phoban = 89
// =========================================================================
const V36_MA_TOC_PETS = [
  {
    id: 'pha_luan_hoa_ma_ton',
    slug: 'hoa_ma',
    el: 'Hỏa',
    baseName: 'Pháp Luân - Hỏa Ma Tôn Cơ',
    evoName: 'Pháp Luân - Hỏa Ma Tôn Cơ (Chân Thần)',
    hnName: '« Pháp Luân - Phần Diệm Hỏa Ma Tôn »',
    hairEyes: 'blazing molten-amber & scarlet demon-sovereign eyes, flowing obsidian-black hair transitioning into glowing vermilion-ember tips',
    hornsWheel: 'sculpted curved crimson-obsidian Asura Demon horns tucked gracefully into hair, signature ornate 8-spoke hammered-gold & obsidian Adaptive Dharma Wheel (Pháp Luân Thích Nghi) with glowing ember notches floating cleanly tucked close behind shoulders (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears, ZERO angel wings)',
    basePose: 'grounded commanding Demon-Empress stance angled slightly left with planted boots on shared ground plane, left hand poised open releasing a tight ring of vermilion sparks, right arm dropped confidently at side holding a dark-gold ember sash, fearless composed gaze',
    evoPose: 'dynamic balanced martial turn facing 3/4 right (shoulders, torso, hips and knees rotating cleanly in unison), right forearm raised spinning a miniature glowing scarlet-gold adaptation seal beside her cheek while the ornate 8-spoke Dharma Wheel rotates tightly behind her shoulders',
    hnPose: 'sovereign mid-air levitating Asura Flame-Empress posture with one knee subtly bent and trailing crimson silk train, arms gracefully parted as golden-obsidian flame rings lock onto the monumental yet tightly tucked 8-spoke golden Adaptive Dharma Wheel behind her shoulders',
    baseVisual: 'sleek charred-obsidian, crimson-vermilion velvet and burnished-gold Demon-Clan Xianxia martial dress with structured armor-corset, high-slit silk panels and glowing flame-lotus embroidery',
    evoVisual: 'ascended True God Adaptive Flame-Demon Sovereign wearing a sculpted obsidian-and-molten-gold Asura crown tucked low, dramatic crimson-gold layered pauldrons and glowing 8-spoke flame Dharma Wheel with 4 gilded rotation notches',
    hnVisual: 'supreme Hồn Nguyên Flame-Wheel Demon Empress in haute obsidian-brocade, molten-gold armor filigree and billowing scarlet-velvet ceremonial mantle before an opulent glowing 8-spoke liquid-gold Adaptive Dharma Wheel',
    medallionVibe: 'commanding fierce Flame-Demon Empress poise at natural eye-level angle with molten-amber eyes, sculpted curved Asura horns and ornate 8-spoke golden Dharma Wheel spokes framing the upper inner bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted 8-spoke mini Dharma-Wheel gears, blazing obsidian-gold fire lotuses & faceted scarlet-ruby compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping crimson-vermilion & molten-gold silk battle-ribbons breaking the rim, sculpted obsidian-gold 8-spoke Dharma-Wheel corner segments, thorny fire-lotuses, hanging gold chains with ruby drops, and an Asura Flame-Wheel Crown at 12 o’clock',
    bgScene: 'dramatic obsidian-and-molten-gold Asura Flame-Wheel Imperial Sanctum terraced above calm glowing magma-mirror channels beneath a colossal carved stone 8-spoke Dharma Wheel arch',
    sig: {
      wName: '« Pháp Luân Hỏa Ma Phần Thiên Luân Đao »', wDesc: 'Lethal forged obsidian-and-molten-gold 8-Spoke Adaptive Flame-Chakram War-Blade ringing a blazing faceted crimson solar-ruby core',
      gName: '« Pháp Luân Xích Diệm Thích Nghi Châu »', gDesc: 'Incandescent scarlet-amber Adaptive Demon-Core encased tightly inside a miniature sculpted 8-spoke golden-obsidian rotating Dharma ring',
      sName: '« Pháp Luân Hỏa Ma Thích Nghi Hồn »', sDesc: 'Blazing molten-gold & obsidian 8-spoke Flame Dharma-Wheel crest framing an ancient vermilion Asura adaptation seal',
    },
  },
  {
    id: 'pha_luan_am_ma_hau',
    slug: 'am_ma',
    el: 'Ám',
    baseName: 'Pháp Luân - Ám Ma Hậu Cơ',
    evoName: 'Pháp Luân - Ám Ma Hậu Cơ (Chân Thần)',
    hnName: '« Pháp Luân - Vĩnh Ám Ma Hậu Tôn »',
    hairEyes: 'piercing luminous plum-crimson sovereign eyes, silky lacquer-black waist-length hair with cold antique-gold hairpins',
    hornsWheel: 'sleek curved matte-obsidian & antique-gold Demon-Queen horns, signature ornate 8-spoke dark-gold & obsidian-velvet Adaptive Dharma Wheel inlaid with glowing amethyst-ruby adaptation beads tucked tightly behind shoulders (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    basePose: 'aristocratic upright Demon-Queen stance angled 3/4 right with balanced planted feet, right hand lightly fingering a draped antique-gold ritual bead chain near collarbone, left arm resting smoothly along pleated dark-silk skirt, cool enigmatic sovereign composure',
    evoPose: 'poised counter-turn facing 3/4 left with synchronized shoulders/hips/feet on shared ground plane, left hand extended gracefully downward casting a clean shadow-gold adaptation array while right arm frames her ornate rotating 8-spoke obsidian-gold Dharma Wheel',
    hnPose: 'imperial hovering Nocturnal Demon-Queen throne-in-air posture with gracefully crossed ankles floating above dark lotus wisps, palms poised symmetrically guiding twin dark-gold adaptation chains radiating from her tightly tucked 8-spoke Sovereign Dharma Wheel',
    baseVisual: 'regal midnight-obsidian silk, deep-plum brocade and antique-gold Demon-Clan high-collared imperial gown accented with ornate golden shoulder filigree and translucent charcoal veil ribbons',
    evoVisual: 'ascended True God Shadow-Wheel Demon Queen crowned with a sharp obsidian-and-antique-gold crescent-horn diadem, billowing midnight-velvet cape stitched with gold adaptation glyphs and crisp 8-spoke obsidian-gold Dharma Wheel',
    hnVisual: 'supreme Hồn Nguyên Eternal-Darkness Dharma-Wheel Empress clad in haute jet-black velvet, liquid-gold filigree corsetry and cascading deep-plum silk train framed by an opulent glowing 8-spoke obsidian-gold Adaptive Dharma Wheel',
    medallionVibe: 'cool aristocratic Eternal-Darkness Demon Empress poise with luminous plum-crimson eyes, curved obsidian-gold Asura horns and 8-spoke Dharma Wheel filigree framing the inner bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted obsidian-gold Dharma-Wheel spokes, dark nocturnal roses & faceted deep-amethyst compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping midnight-plum & antique-gold silk ribbons breaking the edge, sculpted dark-gold 8-spoke wheel filigree arcs, nocturnal obsidian peonies, hanging gold-amethyst chains, and a Dark-Wheel Empress Crown at 12 o’clock',
    bgScene: 'solemn obsidian-and-antique-gold Eternal-Night Demon Empress Hall lined with tall dark-velvet banners, glowing plum-gold censer braziers and a monumental carved golden Dharma-Wheel rose-arch',
    sig: {
      wName: '« Pháp Luân Ám Ma Đoạn Hồn Liên Đao »', wDesc: 'Sinister aristocratic blackened-obsidian & antique-gold Crescent Demon-Scythe with an integrated miniature 8-spoke golden Dharma-Wheel hub at the blade junction',
      gName: '« Pháp Luân U Minh Thích Nghi Ngọc »', gDesc: 'Deep faceted nocturnal-amethyst & ruby Adaptive Demon-Orb locked inside an intricate rotating 8-spoke blackened-gold bezel',
      sName: '« Pháp Luân Ám Ma Thích Nghi Hồn »', sDesc: 'Imperious obsidian-and-antique-gold 8-spoke Shadow Dharma-Wheel emblem centering a glowing plum-crimson sovereign eye-rune',
    },
  },
  {
    id: 'pha_luan_kim_ma_de',
    slug: 'kim_ma',
    el: 'Kim',
    baseName: 'Pháp Luân - Kim Ma Đế Cơ',
    evoName: 'Pháp Luân - Kim Ma Đế Cơ (Chân Thần)',
    hnName: '« Pháp Luân - Vạn Kiếp Kim Ma Đế »',
    hairEyes: 'razor-sharp forged-gold sovereign eyes, sleek ash-platinum hair braided cleanly with gunmetal-gold metallic cords',
    hornsWheel: 'angular forged gunmetal-platinum & liquid-gold Demon-Emperor horns, signature ornate 8-spoke mirror-platinum & burnished-gold Adaptive Dharma Wheel tipped with crisp metallic blade-spokes tucked close behind shoulders (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    basePose: 'formidable squared-shoulder martial stance with planted balanced boots slightly angled left, right arm bent holding a gilded iron-gold adaptation gauntlet forward at mid-chest, left hand braced smoothly at armored waist, calm ruthless warrior focus',
    evoPose: 'authoritative 3/4 turn facing right with unified torso-hip-foot alignment on ground plane, both arms opening cleanly in an angled defensive-counter parrying stance as eight glowing metallic adaptation glyphs ignite along the tucked 8-spoke Dharma Wheel',
    hnPose: 'levitating Armored Metal-Demon Sovereign poise floating cleanly upright with feet naturally staggered in air, right hand raised pointing two gilded fingers upward in judgment as her ornate 8-spoke platinum-gold Adaptive Dharma Wheel gleams directly behind shoulders',
    baseVisual: 'razor-sharp gunmetal-obsidian, mirror-platinum and hammered-gold Demon-Clan war-empress armor dress combining sculpted metallic faulds, sleek crimson-lined black silk cape and precision gold filigree',
    evoVisual: 'ascended True God Metal-Wheel Demon Sovereign wearing a forged platinum-and-gold armored Asura crown tucked cleanly, expanded winged-steel pauldrons and razor-crisp 8-spoke metallic Adaptive Dharma Wheel',
    hnVisual: 'supreme Hồn Nguyên Gilded-Steel Dharma-Wheel Empress clad in haute liquid-gold & obsidian-platinum imperial war-couture with sweeping metallic-edged ceremonial train before a dazzling 8-spoke forged-gold Adaptive Dharma Wheel',
    medallionVibe: 'steely fearless Metal-Wheel Demon Empress resolve with piercing forged-gold eyes, angular platinum-gold Asura horns and metallic 8-spoke Dharma Wheel rims (ZERO Elf ears)',
    medallionCrest: 'sculpted metallic blade-wheel spokes, forged platinum armor-scrolls & faceted champagne-diamond compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping gunmetal-silver & burnished-gold silk battle-ribbons breaking the rim, sculpted interlocking 8-spoke golden wheel-blades, metallic ivory camellias, fine platinum chains with diamond drops, and a Metal-Demon Sovereign Crown at 12 o’clock',
    bgScene: 'austere forged-obsidian, mirror-platinum & hammered-gold Demon-Forge Imperial Citadel courtyard flanked by colossal interlocking gilded 8-spoke Dharma-Wheel monuments',
    sig: {
      wName: '« Pháp Luân Kim Ma Phá Giáp Trọng Kiếm »', wDesc: 'Monumental gunmetal-obsidian & hammered-gold Armored Demon Greatsword featuring a spinning 8-spoke golden Dharma-Wheel crossguard and diamond-sharp fuller',
      gName: '« Pháp Luân Bạch Kim Thích Nghi Ấn »', gDesc: 'Sharp octagonal champagne-diamond Metal-Adaptation Core framed cleanly inside an 8-spoke mirror-platinum & gold Dharma Wheel ring',
      sName: '« Pháp Luân Kim Ma Thích Nghi Hồn »', sDesc: 'Razor-crisp forged-platinum & liquid-gold 8-spoke Blade Dharma-Wheel crest locking around an imperial armored diamond seal',
    },
  },
  {
    id: 'pha_luan_loi_ma_vuong',
    slug: 'loi_ma',
    el: 'Lôi',
    baseName: 'Pháp Luân - Lôi Ma Vương Cơ',
    evoName: 'Pháp Luân - Lôi Ma Vương Cơ (Chân Thần)',
    hnName: '« Pháp Luân - Thiên Lôi Ma Vương Tôn »',
    hairEyes: 'crackling electric-violet & gold demon-sovereign eyes, wild sleek storm-violet & jet-black high-tied hair',
    hornsWheel: 'curved crackling obsidian-and-electric-gold Asura storm horns, signature ornate 8-spoke dark-gold & obsidian Adaptive Dharma Wheel pulsing with crisp violet-gold lightning nodes tucked tightly behind shoulders (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    basePose: 'agile grounded Demon-King warrior poise with balanced wide-planted stance angled right (hips aligned cleanly over planted legs, zero awkward lunge), right arm relaxed downward with crackling violet-gold fingertips, left hand resting smoothly atop golden sash belt, confident intense smirk',
    evoPose: 'energetic 3/4 counter-pivot angled left with synchronized shoulders/torso/hips/feet on shared ground plane, right hand snapped upward snapping electric-gold adaptation sparks while the tucked 8-spoke Storm Dharma Wheel flashes behind shoulders',
    hnPose: 'airborne Storm-Wheel Demon Sovereign hover with dynamic poised legs floating naturally amid swirling dark-indigo thunder silk, arms spread gracefully in a commanding conducting arc before her glowing 8-spoke golden-obsidian Storm Dharma Wheel',
    baseVisual: 'sleek deep-indigo, obsidian-black and burnished-gold Demon-Clan thunder-martial attire trimmed with crisp electric-violet braided cords, scale-patterned obi and gold-cuffed gauntlets',
    evoVisual: 'ascended True God Thunder-Wheel Demon Sovereign wearing a sharp gilded-obsidian lightning-horn tiara tucked low, sweeping dark-indigo storm-mantle with glowing violet-gold trim and rotating 8-spoke Thunder Dharma Wheel',
    hnVisual: 'supreme Hồn Nguyên Sky-Thunder Dharma-Wheel Empress in royal-obsidian velvet, liquid-gold lightning filigree and billowing electric-indigo silk train framed by an incandescent 8-spoke golden-obsidian Adaptive Dharma Wheel',
    medallionVibe: 'bold electrifying Thunder-Wheel Demon Sovereign charisma with glowing violet-gold eyes, sleek curved obsidian-gold storm horns and crackling 8-spoke wheel spokes (ZERO Elf ears)',
    medallionCrest: 'sculpted storm-wheel spokes, gilded lightning-knot reliefs & faceted electric-amethyst compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping storm-indigo & molten-gold silk ribbons breaking the edge, sculpted 8-spoke thunder-wheel arcs, electric-amethyst demon lotuses, hanging gold chains with violet crystal drops, and a Storm-Demon Wheel Crown at 12 o’clock',
    bgScene: 'towering obsidian-and-gilded-bronze Thunder-Wheel Demon Summit shrine split by crisp violet-gold sky-lightning beneath a monumental hovering 8-spoke golden storm-wheel monolith',
    sig: {
      wName: '« Pháp Luân Lôi Ma Chấn Thiên Kích »', wDesc: 'High-voltage obsidian-gold & electric-violet Asura Thunder-Halberd centered on a spinning 8-spoke golden Dharma-Wheel hub discharging crisp lightning arcs',
      gName: '« Pháp Luân Tử Điện Thích Nghi Châu »', gDesc: 'Crackling faceted electric-amethyst Thunder-Adaptation Orb nested cleanly inside an 8-spoke dark-gold & obsidian Dharma ring',
      sName: '« Pháp Luân Lôi Ma Thích Nghi Hồn »', sDesc: 'Dynamic obsidian-and-molten-gold 8-spoke Thunder Dharma-Wheel emblem framing a sharp incandescent violet-gold lightning seal',
    },
  },
  {
    id: 'pha_luan_tho_ma_thanh',
    slug: 'tho_ma',
    el: 'Thổ',
    baseName: 'Pháp Luân - Thổ Ma Thánh Cơ',
    evoName: 'Pháp Luân - Thổ Ma Thánh Cơ (Chân Thần)',
    hnName: '« Pháp Luân - Bất Động Thổ Ma Thánh »',
    hairEyes: 'steady luminous topaz-amber sovereign eyes, rich dark-espresso & bronze-gold braided royal hair',
    hornsWheel: 'stately carved dark-bronze & amber-jade curving Asura horns, signature ornate 8-spoke hammered-gold & dark-basalt Adaptive Dharma Wheel set with glowing topaz bastion stones tucked tightly behind shoulders (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    basePose: 'immovable dignified front-3/4 Demon-Saint stance grounded squarely hips -> knees -> planted feet on shared plane, hands calmly clasped loosely in front of waist holding a sculpted obsidian-gold adaptation seal tablet (natural relaxed wrists — never stiff wrist-over-stomach), tranquil indomitable expression',
    evoPose: 'stately angled 3/4 stance facing left with unified shoulder/torso/hip alignment, left palm pressed gracefully outward projecting a crisp octagonal amber-gold adaptation ward while right hand steadies her ornate sweeping gilded shawl',
    hnPose: 'monumental hovering Earth-Bastion Demon-Saint levitation with poised upright silhouette above floating carved basalt-gold lotus plinths, both palms calmly angled outward resonating with her tucked monumental 8-spoke bronze-gold Adaptive Dharma Wheel',
    baseVisual: 'stately dark-basalt obsidian, imperial bronze-gold and warm ochre-amber Demon-Clan ceremonial armor-gown with geometric stone-relief embroidery and heavy gilded jade tassels',
    evoVisual: 'ascended True God Earth-Wheel Demon Saint wearing a carved bronze-gold & topaz bastion coronet tucked cleanly, layered obsidian-amber armored mantle and ornate 8-spoke golden-basalt Dharma Wheel',
    hnVisual: 'supreme Hồn Nguyên Immovable Earth-Wheel Demon Empress in ceremonial hammered-gold, dark-basalt velvet and glowing amber-jade bastion couture framed by a grand tucked 8-spoke golden Adaptive Dharma Wheel',
    medallionVibe: 'serene immovable Earth-Wheel Demon Saint gravitas with warm topaz-amber eyes, sculpted bronze-jade Asura horns and heavy hammered-gold 8-spoke wheel bezel (ZERO Elf ears)',
    medallionCrest: 'sculpted bastion Dharma-Wheel gears, amber-gold mountain-lotus reliefs & faceted imperial-topaz compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping warm-amber & antique-bronze silk ribbons breaking the border, sculpted 8-spoke basalt-gold wheel segments, gilded stone peonies, hanging bronze-gold chains with topaz drops, and an Earth-Demon Bastion Wheel Crown at 12 o’clock',
    bgScene: 'monumental carved dark-basalt & hammered-gold Demon-Bastion Canyon Temple illuminated by warm amber sunbeams passing through a towering sculpted 8-spoke golden Dharma-Wheel portal',
    sig: {
      wName: '« Pháp Luân Thổ Ma Trấn Uyên Trọng Phủ »', wDesc: 'Imposing dark-basalt & hammered-gold Demon Bastion Great-Axe centered on a massive carved 8-spoke golden Dharma-Wheel axle glowing with imperial topaz runes',
      gName: '« Pháp Luân Hoàng Thổ Thích Nghi Bàn »', gDesc: 'Heavy octagonal amber-topaz Earth-Bastion Adaptation Core locked inside a solid carved 8-spoke hammered-gold & obsidian Dharma ring',
      sName: '« Pháp Luân Thổ Ma Thích Nghi Hồn »', sDesc: 'Unshakable hammered-gold & dark-basalt 8-spoke Earth-Bastion Dharma-Wheel crest surrounding a glowing hexagonal topaz sanctuary seal',
    },
  },
];

const V36_PHOBAN_ITEMS_9 = [
  { id: 'phoban_boss_pha_tran', subCat: 'phoban_boss', el: 'Phó Bản • Phá Trận', rarity: 'Boss Cánh 1', name: 'Trấn Phá Ma Khôi Tướng Quân', desc: 'Formidable armored dark-bronze & crimson-gold Xianxia Wing-1 Guardian Boss bust plated in interlocking jade-bastion shields and glowing molten fissure runes' },
  { id: 'phoban_boss_chu_cong', subCat: 'phoban_boss', el: 'Phó Bản • Chủ Công', rarity: 'Boss Cánh 2', name: 'Huyết Nhận Tu La Chiến Tướng', desc: 'Fierce obsidian-silver & scarlet-gold Xianxia Wing-2 Executioner Boss bust framed by crossed burning war-glaives and glowing crimson battle-crest' },
  { id: 'phoban_boss_ho_tran', subCat: 'phoban_boss', el: 'Phó Bản • Hộ Trận', rarity: 'Boss Cánh 3', name: 'Thiên Cơ Cấm Vệ Đại Tôn', desc: 'Regal porcelain-ivory, indigo & spun-gold Xianxia Wing-3 Sovereign Boss bust ringed by concentric rotating golden ward-seal runes and crystal barrier prism' },
  { id: 'ban_ve_co_than', subCat: 'phoban_item', el: 'Phó Bản • Xưởng Đúc', rarity: 'Nguyên Liệu Chung', name: 'Bản Vẽ Cổ Thần', desc: 'Unfurled glowing imperial-gold & deep-sapphire Ancient Divine Forging Blueprint Scroll mounted on carved white-jade rollers displaying crisp luminous golden relic geometry (zero readable text)' },
  { id: 'ma_hon_core', subCat: 'phoban_item', el: 'Phó Bản • Khai Quang', rarity: 'Lõi Khai Quang', name: 'Ma Hồn Lõi Cổ Thần', desc: 'Radiant multifaceted crimson-gold & obsidian Ancient Demon-Soul Reactor Core orb enclosed cleanly inside twin interlocking gilded celestial rings' },
  { id: 'phoban_ghost_seal', subCat: 'phoban_ui', el: 'Phó Bản • Mượn Bóng', rarity: 'Hỗ Trợ Tổ Đội', name: 'Linh Ảnh Tín Vật Đạo Hữu', desc: 'Ethereal translucent aquamarine-and-silver Spirit-Shadow Ally Summoning Jade Pendant tied with a refined champagne-gold silk tassel' },
  { id: 'phoban_combo_sigil', subCat: 'phoban_ui', el: 'Phó Bản • Hợp Kích', rarity: 'Hợp Kích 3 Vai', name: 'Ấn Hợp Kích Tam Vị Tổ Đội', desc: 'Dynamic tri-color crimson, platinum-gold and emerald-jade three-role Co-op Finisher Triangle Crest converging on a blazing faceted diamond burst' },
  { id: 'khai_quang_elixir', subCat: 'phoban_item', el: 'Xưởng Khai Quang', rarity: 'Chiến Dược PvE', name: 'Khai Quang Chiến Dược Đan', desc: 'Exquisite faceted crystal-and-gold Xianxia gourd potion phial glowing inside with swirling liquid golden-ruby enhancement elixir stoppered by a jade lotus cork' },
  { id: 'khai_quang_prism', subCat: 'phoban_item', el: 'Xưởng Khai Quang', rarity: 'Khai Quang 15 Trận', name: 'Lăng Kính Khai Quang Phôi', desc: 'Prismatic faceted diamond-gold & sapphire Xianxia Awakening Refinement Prism radiating crisp clean rainbow-gold light refraction inside a sculpted golden cradle' },
];

// =========================================================================
// BATCH 7 SPEC: VER 3.7 (6 WORKSHOP ICONS + 35 WAVE-2 S2 DOMAINS = 41)
// =========================================================================
const V37_WORKSHOP_ICONS_6 = [
  { id: 'workshop_anvil', el: 'Xưởng Đúc', rarity: 'Xưởng Chế Tác', name: 'Thiên Công Thần Đỉnh Đúc Lò', desc: 'Majestic carved dark-obsidian & molten-gold Xianxia Celestial Forging Anvil-Crucible with a gleaming golden forging hammer resting diagonally across glowing spirit-fire embers' },
  { id: 'craft_blueprint_weapon', el: 'Xưởng Đúc', rarity: 'Bản Vẽ Pháp Bảo', name: 'Bản Vẽ Đúc Pháp Bảo', desc: 'Crisp imperial crimson-and-gold rolled Xianxia Weapon-Forging Blueprint Scroll stamped with a glowing golden sword-emblem wax seal and carved jade scroll rods (zero text)' },
  { id: 'craft_blueprint_domain', el: 'Xưởng Đúc', rarity: 'Bản Vẽ Lãnh Địa', name: 'Bản Vẽ Khắc Lãnh Địa', desc: 'Crisp midnight-sapphire & champagne-gold rolled Xianxia Domain-Carving Blueprint Scroll stamped with a glowing golden Bagua sanctuary seal and pearl scroll rods (zero text)' },
  { id: 'craft_mastery_crest', el: 'Xưởng Đúc', rarity: 'Tay Nghề Lv I–V', name: 'Huy Chương Tay Nghề Đúc Sư', desc: 'Aristocratic forged-gold & emerald-jade Master Artificer Guild Medallion depicting crossed celestial forging calipers and hammer crowned by five small diamond mastery stars' },
  { id: 'craft_refining_jade', el: 'Xưởng Đúc', rarity: 'Tinh Luyện ≥B/A', name: 'Linh Ngọc Tinh Luyện Đúc Sư', desc: 'Luminous teardrop imperial emerald-jade & spun-gold Refinement Spirit-Jade Stone glowing with internal crystalline star-veins inside delicate gold wirework' },
  { id: 'craft_blueprint_insurance', el: 'Xưởng Đúc', rarity: 'Bảo Hiểm Bản Vẽ', name: 'Phù Bảo Hiểm Định Hướng Bản Vẽ', desc: 'Protective gilded-ivory & sapphire-gold Xianxia Artificer Focus-Ward Shield Talisman inlaid with an ornate golden compass rose and protective crystal halo' },
];

// =========================================================================
// BATCH 8 SPEC: VER 3.8 (5 RANK + 3 RIFT BOSS + 2 ARENA UI + 4 OUTPOSTS = 14)
// =========================================================================
const V38_RANK_AND_ARENA_10 = [
  { id: 'rank_dong', subCat: 'rank_badge', el: 'Lôi Đài • Đồng', rarity: 'Bậc Đồng', name: 'Huy Hiệu Lôi Đài • Đồng', desc: 'Crisp sculpted burnished-bronze & warm-copper Xianxia Ranked Arena Shield-Crest featuring clean carved cloud scrolls and a polished amber center gem (clear silhouette at 128px)' },
  { id: 'rank_bac', subCat: 'rank_badge', el: 'Lôi Đài • Bạc', rarity: 'Bậc Bạc', name: 'Huy Hiệu Lôi Đài • Bạc', desc: 'Refined mirror-silver & pale-ice-blue Xianxia Ranked Arena Crest flanked by twin swept silver crescent-blades around a faceted aquamarine center jewel' },
  { id: 'rank_vang', subCat: 'rank_badge', el: 'Lôi Đài • Vàng', rarity: 'Bậc Vàng', name: 'Huy Hiệu Lôi Đài • Vàng', desc: 'Regal imperial spun-gold & ruby-crimson Xianxia Ranked Arena Sovereign Shield crowned with sculpted golden dragon-plumes and a blazing topaz heart' },
  { id: 'rank_huyen_ton', subCat: 'rank_badge', el: 'Lôi Đài • Huyền Tôn', rarity: 'Bậc Huyền Tôn', name: 'Huy Hiệu Lôi Đài • Huyền Tôn', desc: 'Opulent royal-amethyst, platinum-silver & liquid-gold Grandmaster Arena Emblem crowned with twin spiked sovereign wings and a radiant violet star-diamond' },
  { id: 'rank_thai_so', subCat: 'rank_badge', el: 'Lôi Đài • Thái Sơ', rarity: 'Bậc Tối Cao', name: 'Huy Hiệu Lôi Đài • Thái Sơ Chí Tôn', desc: 'Supreme iridescent liquid-gold, starlight-obsidian & faceted prism-diamond Apex Ranked Arena Crest crowned by a rotating primordial astrolabe halo and imperial laurel wings' },
  { id: 'rift_boss_hu_khong_de', subCat: 'rift_boss', el: 'Liệt Phùng • Hư Không', rarity: 'Rift Boss', name: 'Hư Không Liệt Phùng Đế Tôn', desc: 'Imposing midnight-indigo & starlight-silver Spatial-Rift Sovereign Boss bust wreathed in fractured crystal mirror-shards and glowing astral crown spires' },
  { id: 'rift_boss_liet_phung_vuong', subCat: 'rift_boss', el: 'Liệt Phùng • Lôi Ám', rarity: 'Rift Boss', name: 'Liệt Phùng Phá Giới Ma Vương', desc: 'Fierce obsidian-and-electric-amethyst Rift-Breaker Demon Boss bust crowned with jagged dimensional crystal horns and crackling golden-violet fault-lines' },
  { id: 'rift_boss_tinh_ha_ma_than', subCat: 'rift_boss', el: 'Liệt Phùng • Hỗn Độn', rarity: 'Rift Boss', name: 'Tinh Hà Thôn Phệ Ma Thần', desc: 'Awesome cosmic-violet & molten-gold Galaxy-Devourer Rift Boss bust framing an incandescent swirling miniature nebula vortex inside sculpted gilded jaw-plates' },
  { id: 'loidai_rank_shield', subCat: 'arena_ui', el: 'Lôi Đài', rarity: 'Bảo Hiểm Hạng', name: 'Khiên Bảo Hiểm Xếp Hạng', desc: 'Luminous translucent sapphire-crystal & champagne-gold Protective Rank-Insurance Kite Shield embossed with a serene golden lotus seal' },
  { id: 'loidai_glory_ticket', subCat: 'arena_ui', el: 'Lôi Đài', rarity: 'Cược Vinh Quang', name: 'Vé Cược Vinh Quang Liên Thắng', desc: 'Opulent imperial crimson-velvet & solid-gold Xianxia Arena Glory-Streak Pass Ticket inlaid with five glowing diamond victory pips and golden laurel edging (zero text)' },
];

const V38_SAFE_RIFT_OUTPOSTS_4 = [
  { id: 'vg_rift_sanctuary_gate', name: 'Cổng Rạn Nứt An Toàn', el: 'Vạn Giới S2 • An Toàn 100%', rarity: 'Ô Bản Đồ R2', desc: 'Isometric miniature Xianxia Safe-Rift Astral Sanctuary Gateway featuring carved white-jade & gold twin portal arches cradling a calm glowing emerald-sapphire protective ward crystal and stone steps' },
  { id: 'vg_rift_rally_beacon', name: 'Cọc Triệu Tập Liên Minh', el: 'Vạn Giới S2 • An Toàn 100%', rarity: 'Ô Bản Đồ R2', desc: 'Isometric miniature Xianxia Alliance Rally Beacon Tower crafted from sculpted dark-jade and hammered gold topped with a blazing warm-gold signal brazier and four crisp teal silk rally flags' },
  { id: 'vg_rift_safe_spire', name: 'Cổ Tháp Hộ Mệnh Liệt Phùng', el: 'Vạn Giới S2 • An Toàn 100%', rarity: 'Ô Bản Đồ R2', desc: 'Isometric miniature Xianxia multi-tiered octagonal White-Jade & Aquamarine Protective Rift Pagoda encircled at mid-height by a clean translucent golden sanctuary ring' },
  { id: 'vg_rift_healing_altar', name: 'Linh Đàn Dưỡng Thương An Toàn', el: 'Vạn Giới S2 • An Toàn 100%', rarity: 'Ô Bản Đồ R2', desc: 'Isometric miniature Xianxia circular Emerald-Jade & Pearl-Gold Spirit-Spring Recovery Altar featuring a glowing teal healing lotus basin ringed by four low lantern plinths' },
];

// =========================================================================
// BATCH 9 SPEC: VER 3.9 ★ TINH LINH THỜI KHÔNG (80) + 10 AWAKENED BEASTS (20)
//               + 9 SANCTUARY UI + 8 THEMES + 36 WAVE-3 S2 DOMAINS = 153
// =========================================================================
const V39_CHRONO_SPIRIT_PETS = [
  {
    id: 'hu_khong_thoi_luan_tinh_linh',
    slug: 'hu_khong_tl',
    evoEmojiKey: 'hu_khong_thoi_luan_tinh_linh_evo',
    hnEmojiKey: 'hu_khong_thoi_luan_tinh_linh_hn',
    el: 'Hư Không',
    baseName: 'Hư Không - Thời Luân Tinh Linh',
    evoName: 'Hư Không - Thời Luân Tinh Linh (Chân Thần)',
    hnName: '« Thời Luân - Hư Không Tinh Quỹ Sứ »',
    hairEyes: 'luminous silver-indigo starry eyes with tiny golden clock-hand pupils, cascading midnight-sapphire & starlight-silver hair',
    chronoVisualLock: 'celestial star-chart silk sashes and sculpted bronze-gold 12-zodiac Armillary Sphere rings (Hỗn Thiên Nghi) orbiting cleanly tucked close behind shoulders (human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO bat wings, ZERO Elf ears, ZERO animal ears)',
    basePose: 'serene poised upright standing stance angled 3/4 right with balanced planted feet on shared ground plane, left hand delicately holding an antique bronze-gold pocket hourglass at chest height, right hand lightly guiding a flowing star-chart silk ribbon, tranquil timeless expression',
    evoPose: 'graceful counter-angled 3/4 stance facing left (shoulders, torso, hips and knees turned harmoniously together), right arm extended gently sweeping an index finger along a hovering miniature golden zodiac orbit ring while her tucked bronze-gold armillary rings align behind shoulders',
    hnPose: 'ethereal hovering Time-Wheel Sovereign poise floating effortlessly with natural relaxed feet amidst cascading starry silk ribbons, both palms poised symmetrically framing a luminous swirling silver-gold temporal-hourglass core before her tightly tucked 12-zodiac bronze-gold Armillary Sphere',
    baseVisual: 'refined midnight-indigo, translucent starlight-silver and antique bronze-gold Xianxia celestial astronomer silk gown patterned with delicate gold constellation embroidery and hourglass waist charms',
    evoVisual: 'ascended True God Void-Time Spirit wearing a sculpted bronze-gold astrolabe crescent coronet tucked cleanly, layered galaxy-chiffon mantle stitched with golden zodiac arcs and twin interlocking bronze-gold armillary rings behind shoulders',
    hnVisual: 'supreme Hồn Nguyên Void-Chronos Empress clad in haute starlight-obsidian velvet, spun bronze-gold zodiac filigree and flowing celestial star-chart silk train framed by an opulent tucked 12-zodiac bronze-gold Armillary Sphere halo',
    medallionVibe: 'serene omniscient Void-Time Spirit elegance at natural eye-level angle with starry silver-indigo eyes and antique bronze-gold zodiac armillary arcs framing the inner rim (human ears ONLY — ZERO wings, ZERO Elf ears)',
    medallionCrest: 'sculpted miniature bronze-gold hourglasses, zodiac astrolabe pointers & faceted star-sapphire compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping midnight-indigo & spun bronze-gold star-chart silk ribbons breaking the edge, sculpted bronze-gold 12-zodiac armillary arcs, celestial star-lilies, hanging gold chains with sapphire-diamond drops, and a Chronos Hourglass-Astrolabe Crown at 12 o’clock',
    bgScene: 'breathtaking deep-indigo & antique bronze-gold Celestial Chronos Observatory Terrace floating inside a calm silver starlight nebula surrounded by colossal carved bronze-gold zodiac armillary rings',
    sig: {
      wName: '« Hư Không Thời Luân Hỗn Thiên Quyền Trượng »', wDesc: 'Precision-crafted antique bronze-gold & deep-sapphire Celestial Armillary Chronos Scepter crowned by interlocking rotating 12-zodiac rings cradling a glowing starlight hourglass',
      gName: '« Hư Không Tinh Quỹ Thời Sa Châu »', gDesc: 'Translucent faceted midnight-starlight Chronos Orb filled with shimmering golden time-sand nested inside sculpted bronze-gold astrolabe rings',
      sName: '« Hư Không Thời Luân Tinh Quỹ Hồn »', sDesc: 'Intricate bronze-gold & starlight-silver 12-zodiac Armillary Sphere emblem framing a radiant glowing hourglass-star core',
    },
  },
  {
    id: 'quang_thoi_nhat_nguyet_tinh_linh',
    slug: 'quang_thoi_tl',
    evoEmojiKey: 'quang_thoi_nhat_nguyet_tl_evo',
    hnEmojiKey: 'quang_thoi_nhat_nguyet_tl_hn',
    el: 'Quang',
    baseName: 'Quang Thời - Nhật Nguyệt Tinh Linh',
    evoName: 'Quang Thời - Nhật Nguyệt Tinh Linh (Chân Thần)',
    hnName: '« Nhật Nguyệt - Quang Thời Đế Sứ »',
    hairEyes: 'radiant warm champagne-gold & pale-pearl heterochromic eyes, flowing sunlit ivory-blonde hair woven with thin gold sun-moon filaments',
    chronoVisualLock: 'sunlit ivory star-chart silk drapes and sculpted bronze-gold Solar-Lunar Armillary Astrolabe rings tucked cleanly behind shoulders (human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO bat wings, ZERO Elf ears, ZERO animal ears)',
    basePose: 'graceful grounded front-3/4 Dawn-Chronos stance with feet evenly planted on shared ground plane, right hand serenely lifted cupping a tiny luminous golden sun-disc and silver crescent moon, left arm draped naturally along pleated ivory star-silk skirt, warm radiant serenity',
    evoPose: 'regal poised 3/4 stance facing right with unified shoulders/torso/hips/feet, both arms forming an elegant open diagonal balance guiding golden sunlight threads between floating bronze-gold sundial rings tucked closely behind shoulders',
    hnPose: 'transcendent levitating Sun-Moon Chronos Sovereign posture hovering cleanly with gracefully relaxed toes above luminous ivory cloud-chart ribbons, arms raised smoothly framing an intricate tucked bronze-gold Sun-and-Moon Eclipse Armillary Halo',
    baseVisual: 'luminous cathedral-ivory, pale champagne-gold and antique-bronze Xianxia celestial sundial silk dress detailed with delicate gold eclipse motifs and flowing translucent stardust sleeves',
    evoVisual: 'ascended True God Solar-Lunar Time Spirit wearing a crisp bronze-gold sun-and-crescent astrolabe tiara tucked cleanly, layered sunlit ivory-gold star-chart shawl and rotating dual sun-moon bronze armillary arcs',
    hnVisual: 'supreme Hồn Nguyên Sun-Moon Chronos Empress clad in haute ivory-brocade, liquid champagne-gold sundial filigree and sweeping luminous star-chart train framed by a tight radiant bronze-gold Solar-Lunar Armillary Halo',
    medallionVibe: 'warm luminous Solar-Lunar Chronos Empress grace at natural eye-level portrait angle with radiant gold-pearl eyes and bronze-gold sun-moon astrolabe arcs inside bezel (human ears ONLY — ZERO wings, ZERO Elf ears)',
    medallionCrest: 'sculpted miniature golden sun-and-crescent dials, bronze-gold sundial needles & faceted dawn-diamond compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping ivory-gold & champagne-bronze star-chart silk ribbons breaking the rim, sculpted sun-moon armillary arcs, golden dawn-lotuses, hanging gold chains with sun-diamond drops, and a Solar-Lunar Sundial Crown at 12 o’clock',
    bgScene: 'resplendent sunlit ivory-marble & antique bronze-gold Celestial Sundial Pavilion floating between golden dawn clouds and a luminous silver crescent moon reflected on calm glass-water',
    sig: {
      wName: '« Quang Thời Nhật Nguyệt Nhật Quỹ Kiếm »', wDesc: 'Elegant spun champagne-gold & antique-bronze Celestial Sundial Longsword featuring a sculpted rotating sun-and-crescent armillary crossguard and radiant diamond blade',
      gName: '« Quang Thời Nhật Nguyệt Tinh Quỹ Ngọc »', gDesc: 'Luminous dual-tone dawn-gold & moon-pearl Chronos Jewel encased cleanly inside twin intersecting bronze-gold solar-lunar meridian rings',
      sName: '« Quang Thời Nhật Nguyệt Tinh Quỹ Hồn »', sDesc: 'Radiant champagne-gold & bronze Sundial Armillary crest uniting an incandescent golden sun-disc and crisp silver crescent moon',
    },
  },
  {
    id: 'thuy_nguyet_hoi_luu_tinh_linh',
    slug: 'thuy_nguyet_tl',
    evoEmojiKey: 'thuy_nguyet_hoi_luu_tl_evo',
    hnEmojiKey: 'thuy_nguyet_hoi_luu_tl_hn',
    el: 'Thủy',
    baseName: 'Thủy Nguyệt - Hồi Lưu Tinh Linh',
    evoName: 'Thủy Nguyệt - Hồi Lưu Tinh Linh (Chân Thần)',
    hnName: '« Hồi Lưu - Thủy Nguyệt Thời Quang Sứ »',
    hairEyes: 'clear reflective aquamarine-silver eyes, wavy translucent moon-silver & pale-cerulean waist-length hair',
    chronoVisualLock: 'flowing liquid-silver star-chart silk sashes and sculpted bronze-gold & aquamarine Water-Clock Armillary rings (Thủy Quỹ) tucked cleanly behind shoulders (human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO Elf ears, ZERO animal ears)',
    basePose: 'delicate balanced standing stance angled slightly left with weight settled cleanly through hips -> knee -> planted foot, right hand poised gently touching the edge of a floating circular mirror-water time ripple at waist height, left hand softly trailing silk hem, serene wistful grace',
    evoPose: 'fluid poised 3/4 turn facing right with synchronized shoulders/hips/feet on shared ground plane, arms gracefully arched in a reverse-tide circular motion turning glowing aquamarine water-clock ripples around her tucked bronze-gold meridian rings',
    hnPose: 'dreamlike floating Reverse-Tide Time Sovereign posture suspended effortlessly over a circular glassy moon-water mirror disc, left hand resting near chest crystal clepsydra and right arm sweeping gracefully across her tightly tucked bronze-gold & aquamarine Armillary Halo',
    baseVisual: 'translucent pearl-aquamarine, deep moon-cerulean and antique bronze-gold Xianxia water-clock silk gown accented with shimmering liquid-silver star-constellation hems and pearl hourglass pendants',
    evoVisual: 'ascended True God Reverse-Tide Time Spirit wearing a delicate bronze-gold & aquamarine crescent-droplet astrolabe diadem, flowing translucent moonlit-water star-silk sleeves and orbiting bronze-gold clepsydra rings',
    hnVisual: 'supreme Hồn Nguyên Moon-Water Chronos Empress clad in haute liquid-silver, deep-cerulean silk and antique bronze-gold zodiac filigree framed by a tight luminous water-clock Armillary Sphere halo',
    medallionVibe: 'tranquil luminous Moon-Water Chronos Maiden elegance at natural eye-level portrait angle with reflective aquamarine eyes and bronze-gold water-clock arcs inside bezel (human ears ONLY — ZERO wings, ZERO Elf ears)',
    medallionCrest: 'sculpted bronze-gold water-clock droplets, silver crescent ripples & faceted aquamarine compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping aquamarine-silver & antique bronze-gold star-chart silk ribbons breaking the edge, sculpted water-clock armillary rings, moonlit crystal lotuses, hanging pearl-gold chains with aquamarine drops, and a Reverse-Tide Clepsydra Crown at 12 o’clock',
    bgScene: 'tranquil moonlit mirror-lake Celestial Water-Clock Pavilion framed by glowing aquamarine cascading reverse-waterfalls and antique bronze-gold submerged astrolabe arches',
    sig: {
      wName: '« Thủy Nguyệt Hồi Lưu Tinh Kính Phiến »', wDesc: 'Exquisite antique bronze-gold & translucent aquamarine Celestial Mirror-Clock War-Fan inlaid with a rotating silver star-chart dial and reverse-flowing liquid-pearl ribbons',
      gName: '« Thủy Nguyệt Hồi Lưu Thủy Lậu Châu »', gDesc: 'Clear shimmering aquamarine Clepsydra Time-Droplet Pearl suspended inside twin sculpted bronze-gold & silver meridian rings',
      sName: '« Thủy Nguyệt Hồi Lưu Tinh Quỹ Hồn »', sDesc: 'Graceful bronze-gold & aquamarine Reverse-Tide Armillary Clockwork crest framing a luminous silver full-moon mirror reflection',
    },
  },
  {
    id: 'moc_nien_vinh_hang_tinh_linh',
    slug: 'moc_nien_tl',
    evoEmojiKey: 'moc_nien_vinh_hang_tinh_linh_evo',
    hnEmojiKey: 'moc_nien_vinh_hang_tinh_linh_hn',
    el: 'Mộc',
    baseName: 'Mộc Niên - Vĩnh Hằng Tinh Linh',
    evoName: 'Mộc Niên - Vĩnh Hằng Tinh Linh (Chân Thần)',
    hnName: '« Vĩnh Hằng - Mộc Niên Tuế Nguyệt Sứ »',
    hairEyes: 'warm timeless spring-emerald eyes with subtle golden ring pupils, flowing celadon-ivory braided hair accented with tiny golden seasonal blossoms',
    chronoVisualLock: 'emerald-ivory seasonal star-chart silk ribbons and sculpted antique bronze-gold Four-Seasons Armillary rings entwined with fine golden botanical filigree tucked close behind shoulders (human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO Elf ears, ZERO animal ears)',
    basePose: 'graceful grounded standing stance angled slightly right with planted balanced feet on shared ground plane, both hands lightly cradling an antique bronze-gold & emerald Seasonal Astrolabe Lantern at mid-waist height (relaxed natural wrists), gentle serene expression',
    evoPose: 'poised 3/4 turn facing left with unified shoulder-torso-hip alignment, left hand raised gently letting tiny luminous emerald-and-gold four-season petals drift around her tucked bronze-gold botanical armillary rings while right sleeve flows calmly downward',
    hnPose: 'serene floating Eternal-Epoch Spirit Sovereign poise hovering gracefully above blooming crystalline tree-ring ripples, arms parted smoothly in a gentle blessing gesture before her tightly tucked 12-zodiac bronze-gold & emerald-jade Seasonal Armillary Halo',
    baseVisual: 'refined celadon-emerald, warm ivory and antique bronze-gold Xianxia seasonal-cycle silk robe embroidered with delicate golden tree-ring constellations and jade-blossom sashes',
    evoVisual: 'ascended True God Eternal-Epoch Time Spirit wearing a sculpted antique bronze-gold botanical astrolabe tiara tucked cleanly, layered spring-emerald & pale-gold star-silk cape and orbiting seasonal meridian rings',
    hnVisual: 'supreme Hồn Nguyên Eternal-Epoch Chronos Empress clad in haute spring-emerald velvet, spun bronze-gold zodiac-vine filigree and flowing star-chart silk train framed by an ornate tucked bronze-gold Four-Seasons Armillary Halo',
    medallionVibe: 'warm timeless Eternal-Seasons Chronos Empress gentleness at natural eye-level angle with luminous spring-emerald eyes and bronze-gold botanical armillary rims (human ears ONLY — ZERO wings, ZERO Elf ears)',
    medallionCrest: 'sculpted bronze-gold four-season blossom dials, emerald tree-ring filigree & faceted spring-emerald compass jewels at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping celadon-emerald & antique bronze-gold star-chart silk ribbons breaking the border, sculpted seasonal armillary arcs woven with golden sakura-olive twigs, hanging gold chains with emerald drops, and an Eternal-Epoch Botanical Astrolabe Crown at 12 o’clock',
    bgScene: 'timeless luminous emerald-jade & antique bronze-gold Eternal-Seasons Celestial Conservatory suspended around a glowing crystalline World-Tree stump ringed by carved bronze-gold epoch-dials',
    sig: {
      wName: '« Mộc Niên Vĩnh Hằng Tuế Nguyệt Trượng »', wDesc: 'Graceful carved antique bronze-gold & emerald-jade Epoch-Cycle Scepter crowned by a rotating four-season botanical armillary sphere cradling a blooming crystal World-Seed',
      gName: '« Mộc Niên Vĩnh Hằng Niên Luân Ngọc »', gDesc: 'Luminous translucent spring-emerald Growth-Ring Time-Crystal framed cleanly inside sculpted bronze-gold seasonal zodiac rings',
      sName: '« Mộc Niên Vĩnh Hằng Tinh Quỹ Hồn »', sDesc: 'Harmonious bronze-gold & emerald-jade Four-Seasons Armillary Sphere emblem surrounding a glowing golden immortal tree-ring seal',
    },
  },
  {
    id: 'hon_don_thai_thoi_tinh_linh',
    slug: 'hon_don_tl',
    evoEmojiKey: 'hon_don_thai_thoi_tinh_linh_evo',
    hnEmojiKey: 'hon_don_thai_thoi_tinh_linh_hn',
    el: 'Hỗn Độn',
    baseName: 'Hỗn Độn - Thái Thời Tinh Linh',
    evoName: 'Hỗn Độn - Thái Thời Tinh Linh (Chân Thần)',
    hnName: '« Thái Thời - Hỗn Độn Thời Không Đế »',
    hairEyes: 'mesmerizing cosmic champagne-gold & iridescent astral-violet eyes, waist-length pearl-white hair shimmering into deep nebula-gold ends',
    chronoVisualLock: 'transcendent iridescent star-chart silk vestments and grand sculpted liquid-bronze-gold 12-Zodiac Primordial Armillary Sphere rings tucked cleanly close behind shoulders (human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO bat wings, ZERO Elf ears, ZERO animal ears)',
    basePose: 'stately upright front-3/4 Sovereign-of-Time stance grounded firmly on shared plane, right hand gently raised at shoulder height balancing a tiny floating golden Genesis hourglass-crystal, left arm resting poised along cascading cosmic star-chart robe, calm transcendent gaze',
    evoPose: 'commanding 3/4 counter-pivot angled right with synchronized shoulders/torso/hips/feet on shared ground plane, left hand poised palm-up suspending a miniature swirling primordial galaxy dial while right hand aligns the tucked interlocking bronze-gold meridian rings',
    hnPose: 'supreme hovering Primordial Time-Space Empress levitation with poised stately legs draped in sweeping liquid-gold nebula star-charts, both arms spread serenely commanding twin concentric Genesis hourglass-glyphs before her tightly tucked 12-zodiac bronze-gold Armillary Sphere',
    baseVisual: 'opulent pearl-ivory, deep cosmic-obsidian and antique bronze-gold Xianxia Primordial Time-Space couture patterned with shimmering golden star-charts and iridescent prism sashes',
    evoVisual: 'ascended True God Primordial Chronos Sovereign wearing a sculpted liquid-bronze-gold primordial armillary coronet tucked cleanly, layered iridescent nebula-gold star-chart mantle and interlocking golden 12-zodiac rings',
    hnVisual: 'supreme Hồn Nguyên Primordial Space-Time Empress clad in haute liquid-gold, starlight-obsidian velvet and iridescent crystal star-chart ceremonial train framed by a monumental yet tightly tucked 12-zodiac bronze-gold Armillary Sphere halo',
    medallionVibe: 'transcendent serene Primordial Space-Time Sovereign majesty with luminous gold-violet cosmic eyes and intricate 12-zodiac bronze-gold armillary filigree inside bezel (human ears ONLY — ZERO wings, ZERO Elf ears)',
    medallionCrest: 'sculpted primordial zodiac astrolabe pointers, twin bronze-gold hourglass reliefs & iridescent opal-diamond compass gems at 8 / 6 / 4 o’clock',
    frameMotif: 'organic sweeping iridescent champagne-gold & cosmic-indigo star-chart silk ribbons breaking the rim, sculpted 12-zodiac bronze-gold armillary arcs, prism star-lotuses, hanging gold chains with opal drops, and a Primordial Chronos Armillary Crown at 12 o’clock',
    bgScene: 'transcendent Primordial Space-Time Celestial Citadel floating at the nexus of liquid-gold creation nebulas and colossal intersecting antique bronze-gold 12-zodiac armillary spheres',
    sig: {
      wName: '« Hỗn Độn Thái Thời Tinh Quỹ Đế Trượng »', wDesc: 'Supreme antique bronze-gold, liquid-platinum & iridescent nebula-crystal Primordial Chronos Halberd-Scepter crowned with a rotating 12-zodiac armillary sphere around a blazing Genesis hourglass orb',
      gName: '« Hỗn Độn Thái Thời Sáng Thế Sa Châu »', gDesc: 'Iridescent swirling primordial gold-and-nebula Genesis Time-Core locked tightly inside triple intersecting bronze-gold armillary rings',
      sName: '« Hỗn Độn Thái Thời Tinh Quỹ Hồn »', sDesc: 'Transcendent liquid-bronze-gold & iridescent cosmic 12-zodiac Primordial Armillary emblem enshrining an incandescent eight-point Genesis Chronos star',
    },
  },
];

const V39_AWAKENED_PURE_BEASTS_10 = [
  {
    id: 'van_kiem_de_ton_ho',
    awkEmojiKey: 'van_kiem_de_ton_ho_awakened',
    iconEmojiKey: 'van_kiem_de_ton_ho_awakened_icon',
    el: 'Kim',
    speciesLock: 'fluffy snow-white & platinum striped Sacred White-Tiger kemonomimi ears atop sleek silver-white hair with subtle black-gold tiger streaks and a plush white-gold tiger tail curving behind (STRICTLY ZERO pointed Elf ears)',
    pose: 'grounded commanding White-Tiger Sword-Emperor maiden stance angled 3/4 left with balanced planted boots on shared ground plane, right hand resting naturally on a hovering platinum spirit-sword hilt at waist while left arm drapes proudly at side, fierce noble golden tiger gaze',
    visual: 'haute mirror-platinum, snow-white silk and champagne-gold Sacred White-Tiger armored Xianxia robe flanked by six neat hovering spirit-swords tucked cleanly behind shoulders',
    medallionCrest: 'sculpted platinum tiger-claw clasps, miniature white-gold sword hilts & faceted white-diamond compass jewels at 8 / 6 / 4 o’clock',
  },
  {
    id: 'thanh_de_van_co_long',
    awkEmojiKey: 'thanh_de_van_co_long_awakened',
    iconEmojiKey: 'thanh_de_van_co_long_awk_icon',
    el: 'Mộc',
    speciesLock: 'sculpted luminous spring-emerald jade Azure-Dragon horns rising cleanly through flowing teal-emerald hair and an articulated emerald-gold wood-dragon tail accented with tiny glowing blossoms (human ears ONLY — STRICTLY ZERO pointed Elf ears)',
    pose: 'serene regal standing stance angled slightly right with evenly planted feet on shared ground plane, left palm lifted cradling a sprouting golden-emerald ancient world-bough, right sleeve sweeping softly along jade brocade skirt, timeless benevolent Azure-Dragon expression',
    visual: 'imperial spring-emerald, celadon-jade and spun-gold Azure-Dragon Xianxia ceremonial silk robe framed by a tucked living jade-blossom dragon halo',
    medallionCrest: 'sculpted emerald dragon scales, golden spring-blossom boughs & faceted imperial-emerald compass gems at 8 / 6 / 4 o’clock',
  },
  {
    id: 'bac_hai_huyen_vu_de',
    awkEmojiKey: 'bac_hai_huyen_vu_de_awakened',
    iconEmojiKey: 'bac_hai_huyen_vu_de_awk_icon',
    el: 'Thủy',
    speciesLock: 'regal sculpted dark-sapphire & silver-jade Black-Tortoise sovereign carapace-crest hairpin and twin ethereal aquamarine frost-serpent spirit ribbons coiling gracefully near her shoulders (human ears ONLY — STRICTLY ZERO pointed Elf ears)',
    pose: 'immovable dignified front-3/4 Northern-Sea Empress stance anchored solidly hips -> knees -> planted feet on shared plane, right hand calmly extended palm-forward projecting a crisp hexagonal sapphire glacial-bastion rune, left hand holding an antique silver sea-jade fan relaxed at hip',
    visual: 'opulent deep-sapphire velvet, glacial-silver and dark-nephrite Xuanwu armored ceremonial gown with sculpted hexagonal tortoise-shell gold brocade and frost-crystal aura halo',
    medallionCrest: 'sculpted hexagonal Xuanwu bastion crests, silver water-serpent coils & faceted deep-sapphire compass jewels at 8 / 6 / 4 o’clock',
  },
  {
    id: 'thai_so_cuu_phuong_hoang',
    awkEmojiKey: 'thai_so_cuu_phuong_hoang_awk',
    iconEmojiKey: 'thai_so_cuu_phuong_awk_icon',
    el: 'Hỏa',
    speciesLock: 'resplendent sculpted vermilion-and-molten-gold Nine-Plume Immortal Phoenix hair-crest plumes rising seamlessly behind her forehead and cascading radiant crimson-gold phoenix tail-feather silk streamers tucked close behind body (human ears ONLY — STRICTLY ZERO pointed Elf ears)',
    pose: 'graceful airborne Nine-Phoenix Empress levitation with poised natural legs drifting above glowing golden lotus-embers, arms opening gracefully in a refined dancer-sovereign arc framing her tucked molten-gold phoenix solar halo, warm noble incandescent gaze',
    visual: 'imperial vermilion-scarlet silk, molten-gold feather embroidery and dawn-amber ceremonial Phoenix-Empress vestments radiating crisp gilded fire-plume ribbons',
    medallionCrest: 'sculpted molten-gold phoenix tail-plumes, blazing scarlet lotus reliefs & faceted solar-ruby compass gems at 8 / 6 / 4 o’clock',
  },
  {
    id: 'hoang_thien_ban_co_lan',
    awkEmojiKey: 'hoang_thien_ban_co_lan_awakened',
    iconEmojiKey: 'hoang_thien_ban_co_lan_awk_icon',
    el: 'Thổ',
    speciesLock: 'majestic carved imperial-gold & warm-amber Qilin branching antlers set smoothly amidst honey-chestnut hair, delicate golden Qilin ear-fluffs and luminous amber-jade scale accents (STRICTLY ZERO pointed Elf ears)',
    pose: 'stately balanced standing stance angled 3/4 left with unified shoulder/torso/hip/foot rotation on shared ground plane, left hand poised atop a floating octagonal golden Kunlun earth-compass while right hand sweeps gracefully over her gilded ochre silk sash, serene majestic gaze',
    visual: 'imperial ochre-gold, nephrite-jade and dark-bronze Sovereign Qilin ceremonial martial gown accented with glowing golden cloud-scale motifs and tucked amber earth-seal ring',
    medallionCrest: 'sculpted golden Qilin cloud-antlers, carved nephrite bastion-scrolls & faceted imperial-topaz compass gems at 8 / 6 / 4 o’clock',
  },
  {
    id: 'cuu_thien_loi_de_ho',
    awkEmojiKey: 'cuu_thien_loi_de_ho_awakened',
    iconEmojiKey: 'cuu_thien_loi_de_ho_awk_icon',
    el: 'Lôi',
    speciesLock: 'fluffy snow-lavender & electric-violet Nine-Heavens Thunder-Fox ears atop flowing indigo-silver hair and lush billowing luminous violet-gold spirit-fox tails fanning neatly inside safe margin (STRICTLY ZERO pointed Elf ears)',
    pose: 'confident agile 3/4 stance angled right with balanced planted feet on shared plane, right arm raised effortlessly beckoning a crisp ribbon of violet-gold sky-lightning across her fingertips while left hand rests playfully against her gilded thunder-sash, bright charismatic smile',
    visual: 'sleek royal-indigo, pearlescent-violet and hammered-gold Thunder-Fox Sovereign silk dress trimmed with glowing lightning-cloud embroidery and miniature floating golden thunder-beads',
    medallionCrest: 'sculpted electric-violet fox-tail scrolls, miniature golden thunder-drums & faceted amethyst compass jewels at 8 / 6 / 4 o’clock',
  },
  {
    id: 'thai_cuc_thanh_quang_thu',
    awkEmojiKey: 'thai_cuc_thanh_quang_thu_awk',
    iconEmojiKey: 'thai_cuc_thanh_quang_awk_icon',
    el: 'Quang',
    speciesLock: 'graceful luminous pearl-ivory & spun-gold Sacred Taiji-Beast antlers and soft white-gold spirit ear-tufts seamlessly nestled into sunlit pearl-white hair (STRICTLY ZERO pointed Elf ears)',
    pose: 'harmonious poised upright front-3/4 stance grounded evenly hips -> knees -> planted feet on shared plane, hands poised asymmetrically in a calm Taiji circular flow framing a floating pearl-gold Yin-Yang light seal, pure tranquil radiant expression',
    visual: 'pure cathedral-ivory, liquid white-gold and sunlit-pearl Sacred Taiji-Sovereign ceremonial robes framed by a tucked concentric golden Yin-Yang light halo',
    medallionCrest: 'sculpted white-gold Taiji light-swirls, sacred pearl lotuses & faceted sunlit-diamond compass jewels at 8 / 6 / 4 o’clock',
  },
  {
    id: 'cuu_u_do_than_diem_lang',
    awkEmojiKey: 'cuu_u_do_than_diem_lang_awakened',
    iconEmojiKey: 'cuu_u_do_than_diem_awk_icon',
    el: 'Ám',
    speciesLock: 'sleek obsidian-black & glowing crimson-tipped Underworld Flame-Wolf ears atop flowing charcoal-crimson hair and a dramatic plush black-and-ruby wolf tail sweeping cleanly behind (STRICTLY ZERO pointed Elf ears)',
    pose: 'fierce poised martial 3/4 stance angled left with unified shoulder/torso/hip/foot alignment on shared ground plane, right arm angled diagonally downward wreathed in crisp scarlet-obsidian wolf-fire while left hand grips a gilded chain-clasp at shoulder, piercing intense wolf-sovereign gaze',
    visual: 'aristocratic obsidian-velvet, dark-silver and blood-crimson Underworld Wolf-Empress martial couture adorned with draped burnished-gold chains and glowing ember-wolf shoulder plates',
    medallionCrest: 'sculpted obsidian-gold wolf-fang crests, thorny crimson flame-roses & faceted blood-ruby compass gems at 8 / 6 / 4 o’clock',
  },
  {
    id: 'thoi_khong_than_tinh_ho',
    awkEmojiKey: 'thoi_khong_than_tinh_ho_awakened',
    iconEmojiKey: 'thoi_khong_than_tinh_awk_icon',
    el: 'Hư Không',
    speciesLock: 'fluffy deep-indigo & starlight-silver Cosmic Astral-Fox ears atop waist-length starry silver-violet hair and shimmering translucent galaxy-mist spirit-fox tails curling cleanly inside canvas (STRICTLY ZERO pointed Elf ears)',
    pose: 'enchanting floating Space-Time Star-Fox levitation with gracefully relaxed feet hovering above swirling silver stardust ripples, left hand delicately holding a miniature spinning golden star-compass orb while right sleeve trails smoothly, serene mystical smile',
    visual: 'ethereal midnight-indigo, iridescent starlight-silver and champagne-gold Cosmic Fox-Sovereign celestial gown patterned with shimmering constellations and tucked astral meridian arcs',
    medallionCrest: 'sculpted starry silver fox-tail filigree, miniature bronze-gold star-compasses & faceted galaxy-sapphire compass gems at 8 / 6 / 4 o’clock',
  },
  {
    id: 'hon_don_chi_to_long',
    awkEmojiKey: 'hon_don_chi_to_long_awakened',
    iconEmojiKey: 'hon_don_chi_to_long_awk_icon',
    el: 'Hỗn Độn',
    speciesLock: 'monumental ancient white-jade & liquid-gold Primordial Chaos Ancestral Dragon horns rising seamlessly through flowing pearl-and-cosmic-violet hair with a majestic iridescent golden-obsidian dragon tail curving smoothly behind (human ears ONLY — STRICTLY ZERO pointed Elf ears)',
    pose: 'supreme hovering Primordial Chaos-Dragon Sovereign poise floating upright with dignified balanced posture above swirling liquid-gold Genesis wisps, right hand elevated commanding a blazing primordial chaos-pearl while a tightly tucked golden Bagua-Dragon halo glows behind shoulders',
    visual: 'transcendent liquid-gold, iridescent obsidian-nebula and white-jade Primordial Ancestral Dragon-Empress ceremonial regalia layered with cosmic dragon-scale gold embroidery',
    medallionCrest: 'sculpted primordial dragon-claw reliefs, liquid-gold Genesis Taiji crests & iridescent opal-diamond compass jewels at 8 / 6 / 4 o’clock',
  },
];

const V39_SANCTUARY_UI_9 = [
  { id: 'tienphu_pedestal_t1', el: 'Tiên Phủ', rarity: 'Bệ T1–T2', name: 'Bệ Trưng Bày Tiên Phủ • Ngọc Đài', desc: 'Refined carved white-jade & pale-gold circular Xianxia Spirit-Pet Display Pedestal adorned with glowing teal lotus-petal trim and soft floating cloud wisps' },
  { id: 'tienphu_pedestal_t3', el: 'Tiên Phủ', rarity: 'Bệ T3–T4', name: 'Bệ Trưng Bày Tiên Phủ • Kim Long Đài', desc: 'Opulent imperial spun-gold & sapphire-jade tiered Xianxia 5-Pet Display Dais encircled by sculpted golden cloud-dragon balustrades and glowing starlight crystal pillars' },
  { id: 'tienphu_pedestal_t5', el: 'Tiên Phủ', rarity: 'Bệ T5 Chí Tôn', name: 'Bệ Trưng Bày Tiên Phủ • Hồng Mông Đế Đài', desc: 'Supreme transcendent liquid-gold, white-jade & iridescent nebula Celestial Sovereign Showcase Throne-Pedestal floating inside rotating golden primordial astrolabe rings' },
  { id: 'tienphu_tea_blessing', el: 'Tiên Phủ', rarity: 'Trà Đạo Chúc Phúc', name: 'Chén Trà Đạo Chúc Phúc Tiên Phủ', desc: 'Exquisite translucent celadon-porcelain & spun-gold Xianxia Immortal Tea Cup on a carved lotus saucer rising with a delicate luminous golden-peach blessing fragrance swirl' },
  { id: 'tienphu_banner_crest', el: 'Tiên Phủ', rarity: 'Banner Xuất Trận T3', name: 'Kỳ Hiệu Xuất Trận Tiên Phủ', desc: 'Regal crimson-gold & white-jade embroidered Xianxia Ceremonial Showcase Battle-Banner draped cleanly from a sculpted golden dragon-head crossbar with silk tassels' },
  { id: 'tienphu_clan_hall', el: 'Tiên Phủ', rarity: 'Đại Điện Gia Tộc', name: 'Đại Điện Tiên Phủ Gia Tộc', desc: 'Grand circular miniature white-jade, crimson-gold & emerald-tiled Xianxia Clan Grand Sanctuary Pavilion Crest glowing warmly from open golden temple doors' },
  { id: 'tienphu_beast_trial', el: 'Tiên Phủ', rarity: 'Thí Luyện Hóa Hình', name: 'Ấn Thí Luyện Thú Thần Hóa Hình', desc: 'Radiant forged-gold & iridescent crystal Sacred-Beast Awakening Ascension Seal displaying twin stylized beast-spirit wings rising around a blazing primordial lotus flame' },
  { id: 'tienphu_aura_halo', el: 'Tiên Phủ', rarity: 'Hào Quang Hóa Hình', name: 'Hào Quang Thú Thần Trợ Chiến', desc: 'Pure concentric liquid-gold, aquamarine & rose-gold Xianxia Sacred Awakening Halo Ring inlaid with eight glowing elemental spirit-star facets' },
  { id: 'tienphu_preset_jade', el: 'Tiên Phủ', rarity: 'Gắn Nhanh Preset', name: 'Ngọc Bội Chuyển Đội Tiên Phủ', desc: 'Sleek octagonal carved imperial-jade & champagne-gold Xianxia Quick-Loadout Swap Jade Pendant featuring three glowing elemental crystal inlays and a crimson silk knot' },
];

const V39_SANCTUARY_THEMES_8 = [
  { id: 'sanctuary_theme_van_hai', name: 'Vân Hải Tiên Đỉnh', el: 'Tiên Phủ • Chủ Đề 1', scene: 'wide serene Xianxia Cloud-Sea Immortal Summit Pavilion courtyard with a clean wide white-jade & gold foreground terrace shelf ready to hold 5 Pet pedestals, overlooking endless sunlit golden-ivory cloud oceans and distant floating jade peaks' },
  { id: 'sanctuary_theme_nguyet_tri', name: 'Dao Trì Minh Nguyệt', el: 'Tiên Phủ • Chủ Đề 2', scene: 'wide tranquil Moonlit Jade-Pool Celestial Sanctuary with a spacious polished moon-silver & aquamarine mirror-terrace stage in foreground, blooming luminous crystal lotuses, arched jade bridges and a grand radiant full moon reflected in glassy spirit water' },
  { id: 'sanctuary_theme_anh_dao', name: 'Anh Đào Lạc Tuyết', el: 'Tiên Phủ • Chủ Đề 3', scene: 'wide poetic Immortal Blossom-Snow Courtyard Sanctuary with a clean carved rose-jade & champagne-gold showcase terrace in foreground framed by ancient luminous pink-white sakura boughs, drifting petals and soft lantern glow' },
  { id: 'sanctuary_theme_huyet_dien', name: 'Vĩnh Dạ Huyết Điện', el: 'Tiên Phủ • Chủ Đề 4', scene: 'wide aristocratic Gothic-Xianxia Obsidian & Burnished-Gold Eternal-Night Blood Palace grand balcony with a spacious dark-marble & crimson-carpeted foreground dais, towering crimson stained-glass arches and draped gold chains (STRICTLY ZERO purple/cyan neon)' },
  { id: 'sanctuary_theme_long_cung', name: 'Thương Hải Long Cung', el: 'Tiên Phủ • Chủ Đề 5', scene: 'wide opulent Sapphire & Pearl-Jade Undersea Imperial Dragon Palace ceremonial hall with a clean luminous coral-jade & gold foreground stage, shimmering water-light caustics, sculpted dragon columns and giant glowing sea-pearls' },
  { id: 'sanctuary_theme_thanh_quang', name: 'Cửu Thiên Thánh Điện', el: 'Tiên Phủ • Chủ Đề 6', scene: 'wide resplendent Nine-Heavens White-Marble & Liquid-Gold Seraph Cathedral Sanctuary terrace with a pristine sunlit golden-ivory foreground showcase stage, soaring feather-carved columns and radiant dawn sunbeams' },
  { id: 'sanctuary_theme_tinh_ha', name: 'Tinh Hà Hỗn Thiên Đài', el: 'Tiên Phủ • Chủ Đề 7', scene: 'wide breathtaking deep-indigo & antique bronze-gold Star-River Chronos Observatory Deck with a clean polished obsidian-and-gold constellation showcase terrace in foreground beneath sweeping bronze-gold 12-zodiac armillary arches and calm silver nebulas' },
  { id: 'sanctuary_theme_hon_mong', name: 'Hồng Mông Thái Sơ Giới', el: 'Tiên Phủ • Chủ Đề 8', scene: 'wide transcendent Primordial Genesis Sky-Sanctuary with an imperial white-jade & liquid-gold celestial showcase platform in foreground suspended amidst luminous golden creation clouds, glowing Bagua constellations and soft iridescent auroras' },
];

// =========================================================================
// BATCH 10 SPEC: VER 4.0 VẠN GIỚI LIÊN MINH (3 BOSS + 5 RESONANCE + 3 TILES = 11)
// =========================================================================
const V40_CRISIS_BOSSES_3 = [
  { id: 'crisis_boss_hon_mang_cu_thu', el: 'Siêu Boss 4.0 • Hỗn Độn', rarity: 'Siêu Boss 5 Người', name: 'Siêu Boss • Hỗn Mãng Cự Thú', desc: 'Colossal apocalyptic Primordial Chaos Leviathan-Behemoth Mega Boss bust forged from volcanic obsidian plates, incandescent liquid-gold creation fissures, towering jagged chaos-horns and swirling miniature nebula jaws' },
  { id: 'crisis_boss_thien_co_than_de', el: 'Siêu Boss 4.0 • Thiên Cơ', rarity: 'Siêu Boss 5 Người', name: 'Siêu Boss • Thiên Cơ Thần Đế', desc: 'Monumental radiant porcelain-ivory, indigo & spun-bronze-gold Celestial Mechanism God-Emperor Mega Boss bust framed by concentric rotating 12-zodiac armillary halos and piercing diamond all-seeing celestial eyes' },
  { id: 'crisis_boss_u_minh_huyet_long', el: 'Siêu Boss 4.0 • Huyết Minh', rarity: 'Siêu Boss 5 Người', name: 'Siêu Boss • U Minh Huyết Long', desc: 'Dread imperial obsidian-scale & blazing blood-crimson Abyssal Blood-Dragon Sovereign Mega Boss bust crowned with thorny obsidian-gold dragon horns, glowing ruby-slit eyes and draped burnished-gold soul-chains (ZERO purple/cyan neon)' },
];

const V40_RESONANCE_EMBLEMS_5 = [
  { id: 'res_tu_toc_dong_minh', el: 'Cộng Hưởng 7 Tộc', rarity: 'Thái Cổ Cộng Hưởng', name: 'Đại Trận • Tứ Tộc Đồng Minh', desc: 'Majestic symmetrical four-quadrant Alliance Resonance Medallion uniting sunlit Angel gold, emerald Elf filigree, crimson Vampire rose-gold and pearl Kemonomimi jade around a blazing central sovereign diamond' },
  { id: 'res_thai_co_pha_tran', el: 'Cộng Hưởng Long + Ma', rarity: 'Thái Cổ Cộng Hưởng', name: 'Đại Trận • Thái Cổ Phá Trận', desc: 'Fierce imperial Resonance Emblem fusing a coiled golden-jade Long Tộc Dragon Seal with an ornate 8-spoke obsidian-gold Ma Tộc Adaptive Dharma Wheel around a shattering topaz-crimson core' },
  { id: 'res_tinh_huyet_luan_hoi', el: 'Cộng Hưởng Vampire + Elf', rarity: 'Thái Cổ Cộng Hưởng', name: 'Đại Trận • Tinh Huyết Luân Hồi', desc: 'Aristocratic Gothic-Xianxia Resonance Emblem intertwining blood-crimson Vampire thorny roses and burnished-gold chains with nocturnal emerald-silver High-Elf crescent blades around a radiant ruby-emerald lotus' },
  { id: 'res_thoi_khong_thien_su', el: 'Cộng Hưởng Angel + Thời Không', rarity: 'Thái Cổ Cộng Hưởng', name: 'Đại Trận • Thời Không Thiên Sứ', desc: 'Resplendent celestial Resonance Emblem uniting sculpted white-gold Angel sanctuary wing-tips with an antique bronze-gold 12-zodiac Chrono Armillary Sphere around an incandescent dawn hourglass-star' },
  { id: 'res_van_thu_quy_tong', el: 'Cộng Hưởng Thú Nhân + Hóa Hình', rarity: 'Thái Cổ Cộng Hưởng', name: 'Đại Trận • Vạn Thú Quy Tông', desc: 'Harmonious iridescent-gold & emerald-jade Ten-Element Sacred-Beast Convergence Emblem showcasing ten faceted elemental spirit-stars orbiting a glowing golden Primordial Beast-King Lotus Crest' },
];

const V40_CRISIS_STRONGHOLDS_3 = [
  { id: 'vg_crisis_citadel_east', name: 'Thành Trì Thiên Kiếp • Đông Vực', el: 'Vạn Giới 4.0 • An Toàn Pha 2', rarity: 'Thành Trì An Toàn', desc: 'Isometric miniature Xianxia Eastern Celestial-Crisis Safe Stronghold Fortress featuring tiered emerald-jade & burnished-gold dragon-crested bastion walls, glowing azure protective shield beacon and ornate courtyard banner pole' },
  { id: 'vg_crisis_citadel_west', name: 'Thành Trì Thiên Kiếp • Tây Vực', el: 'Vạn Giới 4.0 • An Toàn Pha 2', rarity: 'Thành Trì An Toàn', desc: 'Isometric miniature Xianxia Western Celestial-Crisis Safe Stronghold Citadel built of white-platinum & amber-gold geometric bastion ramparts, twin watch-spires and a radiant sunlit golden safe-ward crystal core' },
  { id: 'vg_crisis_citadel_apex', name: 'Thái Cổ Liên Minh Đế Thành', el: 'Vạn Giới 4.0 • Đỉnh Cao Pha 3', rarity: 'Đế Thành An Toàn', desc: 'Isometric miniature Xianxia Grand Alliance Apex Stronghold Citadel uniting soaring cathedral-ivory & liquid-gold multi-tiered celestial palace spires ringed by a hovering golden protective sanctuary ring above stepped jade causeways' },
];

// =========================================================================
// 101 DISJOINT S2 AWAKENED DOMAINS (WAVE 1: 30, WAVE 2: 35, WAVE 3: 36)
// =========================================================================
const V30_DOMAIN_DESC_LOOKUP = Object.freeze({
  domain_v30_u_1: 'monumental circular mirror-platinum sanctuary ringed by sixteen floating golden spirit swords converging toward a blazing sovereign sword-throne',
  domain_v30_u_2: 'crackling indigo-and-gold celestial sword-gate formation framed by four hovering supreme lightning-forged immortal execution blades',
  domain_v30_u_3: 'glacial sapphire crystalline sword-cathedral spire surrounded by frozen razor-ice rapiers and frosty silver moonlight ribbons',
  domain_v30_u_4: 'molten-gold and vermilion blazing volcanic forge-altar pierced by fiery giant solar greatswords within a spinning bronze sword-wheel',
  domain_v30_u_5: 'starlight-silver cosmic void astrolabe array ringed by crystalline galaxy-blades cleaving miniature glowing spatial rifts',
  domain_v30_u_6: 'multi-layered rotating imperial gold-and-jade Bagua palace formation studded with eight glowing compass obelisks and celestial star-lines',
  domain_v30_u_7: 'imposing gilded amber-and-nephrite fortress octagon guarded by four monumental carved golden mountain-bastion pillars',
  domain_v30_u_8: 'flourishing translucent emerald-jade sacred lotus sanctuary grove encircled by glowing golden botanical rune arches',
  domain_v30_u_9: 'grand midnight-sapphire and champagne-gold astronomical celestial constellation array with hovering crystalline planet-seals',
  domain_v30_u_10: 'solemn obsidian and ghostly crimson-gold Six-Paths Underworld gate arch rising above glowing scarlet spider-lilies and spectral soul-lanterns',
  domain_v30_u_11: 'dramatic dark-silver and deep-plum lunar eclipse nocturnal cathedral ring flanked by razor crescent-blades and obsidian thorn pillars',
  domain_v30_u_12: 'ferocious crimson-obsidian Asura war-altar emblem ringed by jagged dark-gold battle-banners and glowing scarlet judgment seals',
  domain_v30_u_13: 'haunting ebony-and-silver river-of-oblivion stone bridge medallion illuminated by crimson-gold floating spirit censers',
  domain_v30_u_14: 'ethereal crystalline silver-and-aquamarine mirror-palace halo suspending inverted moonlit lotus pavilions and prismatic light refractions',
  domain_v30_u_15: 'iridescent silver-lavender cosmic clockwork butterfly-mirror labyrinth medallion sparkling with drifting prism stardust',
  domain_v30_u_16: 'enchanting rose-gold and ivory peach-blossom illusion pavilion framed by translucent luminous spirit-fox silk ribbons',
  domain_v30_u_17: 'mirage pearl-sapphire celestial ocean-palace floating inside a luminous iridescent bubble-prism ringed by silver tidal crests',
  domain_v30_u_18: 'soaring white-gold celestial cathedral sanctuary dome framed by six sculpted feathered marble seraph wings and radiant sun-columns',
  domain_v30_u_19: 'transcendent liquid-gold and iridescent pearl Genesis temple halo enshrining a blazing primordial Creation lotus-star',
  domain_v30_u_20: 'warm sunlit ivory-and-champagne-gold celestial sun-harp amphitheater crowned with an incandescent golden dawn halo',
  domain_v30_u_21: 'majestic golden-ivory walled celestial citadel medallion guarded by towering winged golden sanctuary shields and radiant light arches',
  sense_v30_u_1: 'razor-crisp platinum-gold ocular sword-star psychic sigil radiating concentric crystalline sword-qi ripples inside a forged steel-gold mind halo',
  sense_v30_u_2: 'piercing silver-indigo twin-crossed mind-blade iris emblem framed by floating shard feathers and electric sword-light arcs',
  sense_v30_u_3: 'imperial white-gold crowned sword-eye sovereign psychic crest encircled by eight miniature levitating spirit swords',
  sense_v30_u_4: 'luminous champagne-gold divine-eye astrolabe mind sigil nested inside rotating translucent jade Bagua calculation rings',
  sense_v30_u_5: 'unshakable golden-amber and nephrite-jade geometric fortress-mind seal radiating steady octagonal earth-ward ripples',
  sense_v30_u_6: 'chilling obsidian-and-crimson sovereign underworld slit-eye psychic seal wrapped in thorny dark-silver chains and scarlet wisps',
  sense_v30_u_7: 'regal deep-plum and antique-gold Six-Paths judgment mind-mandala centered on an incandescent dark-ruby soul-mirror',
  sense_v30_u_8: 'iridescent silver-lavender prism-eye psychic sigil winged by crystalline star-butterflies and mirrored optical halo arcs',
  sense_v30_u_9: 'mesmerizing rose-gold and pearl-amethyst blooming spirit-lotus eye sigil framed by delicate drifting illusion-silk ribbons',
  sense_v30_u_10: 'transcendent white-gold winged Seraph all-seeing celestial eye sigil crowned with a radiant faceted diamond dawn halo',
  sense_v30_u_11: 'primordial liquid-gold and iridescent starlight Dao-heart eye emblem ringed by miniature floating Creation astrolabe arcs',
  realm_v30_u_1: 'floating panoramic miniature mountain-peak sword-sanctuary island bristling with monumental gleaming white-gold immortal blades beneath a golden sword-ring sky',
  realm_v30_u_2: 'levitating royal-indigo storm-peak sword citadel struck by crisp golden-violet lightning arcs within an ornate platinum astrolabe frame',
  realm_v30_u_3: 'grand floating imperial jade-and-gold Daoist palace archipelago suspended inside colossal rotating golden Bagua rings',
  realm_v30_u_4: 'majestic levitating golden-veined emerald mountain-range bastion island fortified by luminous jade ley-line towers',
  realm_v30_u_5: 'dramatic floating obsidian underworld imperial city straddling a glowing crimson-silver river of souls framed by red spider-lily banks',
  realm_v30_u_6: 'towering Gothic-Xianxia obsidian-and-dark-gold moonlit citadel spire perched beneath a glowing crimson eclipse moon halo',
  realm_v30_u_7: 'breathtaking floating translucent crystal-glass palace suspended in a miniature silver-indigo galaxy nebula surrounded by glowing star-butterflies',
  realm_v30_u_8: 'mirage pearl-and-aquamarine floating coral-jade immortal island waterfall suspended inside shimmering rainbow-mist crystal rings',
  realm_v30_u_9: 'resplendent floating cathedral-white and spun-gold celestial Heaven-Palace island embraced by sculpted ivory-gold seraph wings and radiant sun-arches',
  realm_v30_u_10: 'transcendent primordial liquid-gold and iridescent starlight cosmic World-Tree citadel floating atop a glowing Genesis lotus nebula',
});

export const WAVE_1_S2_DOMAIN_IDS = Object.freeze([
  ...Array.from({ length: 15 }, (_, i) => `domain_unique_${i + 1}`),
  ...Array.from({ length: 8 }, (_, i) => `sense_unique_${i + 1}`),
  ...Array.from({ length: 7 }, (_, i) => `realm_unique_${i + 1}`),
]);

export const WAVE_2_S2_DOMAIN_IDS = Object.freeze([
  ...Array.from({ length: 20 }, (_, i) => `domain_unique_${i + 16}`),
  ...Array.from({ length: 4 }, (_, i) => `sense_unique_${i + 9}`),
  ...Array.from({ length: 4 }, (_, i) => `sense_v30_u_${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `realm_unique_${i + 8}`),
  ...Array.from({ length: 2 }, (_, i) => `realm_v30_u_${i + 1}`),
]);

export const WAVE_3_S2_DOMAIN_IDS = Object.freeze([
  ...Array.from({ length: 21 }, (_, i) => `domain_v30_u_${i + 1}`),
  ...Array.from({ length: 7 }, (_, i) => `sense_v30_u_${i + 5}`),
  ...Array.from({ length: 8 }, (_, i) => `realm_v30_u_${i + 3}`),
]);

function buildS2DomainItems(ids, batchNumber, versionTag, waveLabel) {
  const allById = { ...DOMAIN_BY_ID, ...DIVINE_SENSE_BY_ID, ...DIVINE_REALM_BY_ID };
  return ids.map((origId) => {
    const src = allById[origId];
    if (!src) {
      throw new Error(`Wave S2 Domain '${origId}' not found in catalog.js`);
    }
    const isDomain = origId.startsWith('domain_');
    const isSense = origId.startsWith('sense_');
    const kindLabelVi = isDomain ? 'Linh Vực Thức Tỉnh S2' : isSense ? 'Thần Thức Thức Tỉnh S2' : 'Thần Cảnh Thức Tỉnh S2';
    const subCat = isDomain ? 'domain_awakened_s2' : isSense ? 'sense_awakened_s2' : 'realm_awakened_s2';
    const structureLock = isDomain
      ? 'STRICT LINH VỰC STRUCTURAL LOCK (Architecture / Formation Array Focal Core): preserve exact architectural gateway, temple, or geometric formation-array silhouette & elemental palette from the S1 identity reference while ascending to Awakened Stage 2 (S2) with an expanded outer sovereign gilded architectural ring, layered luminous rune pillars, and heightened crystal specular craft — NEVER turn a Linh Vực into an eye sigil or floating island!'
      : isSense
        ? 'STRICT THẦN THỨC STRUCTURAL LOCK (Sigil / Eye / Mirror Focal Core): preserve exact psychic ocular, sigil, or mirror focal identity & color palette from the S1 identity reference while ascending to Awakened Stage 2 (S2) with concentric refractive crystal mind-rings, twin sculpted celestial compass pointers, and razor-crisp radiant iris/mirror clarity — NEVER turn a Thần Thức into a building or floating island!'
        : 'STRICT THẦN CẢNH STRUCTURAL LOCK (Floating Island Mass & Miniature Realm Space Focal Core): preserve exact floating island diorama silhouette, landmark architecture & elemental palette from the S1 identity reference while ascending to Awakened Stage 2 (S2) with terraced floating crystal sub-islets, luminous cascading spirit ley-lines, and a grand sculpted horizon astrolabe ring — NEVER flatten a Thần Cảnh into a flat sigil!';

    const sceneDesc = src.scene || V30_DOMAIN_DESC_LOOKUP[origId] || `authentic unique ${src.element || kindLabelVi} sovereign manifestation of ${src.name}`;
    const cleanName = String(src.name || origId).replace(/[«»]/g, '').trim();
    const uid = `${origId}_s2`;

    return {
      batch: batchNumber,
      version_tag: versionTag,
      id: uid,
      uid,
      emoji_key: null,
      source_domain_id: origId,
      depends_on: [],
      name_vi: `« Thức Tỉnh S2 • ${cleanName} »`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — ${waveLabel} (${kindLabelVi})`,
      sub_category: subCat,
      element: src.element || (isSense ? 'Thần Thức' : 'Thần Cảnh'),
      rarity: 'Độc Nhất Thức Tỉnh S2',
      stage: 'Thức Tỉnh Lãnh Địa (S2)',
      target_rel_path: `assets/domains/${uid}.webp`,
      target_asset_path: `assets/domains/${uid}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'Web/Card S2 Awakening Asset (0 Discord Emoji — dùng Emoji S1 gốc)',
      canvas_spec: STD_CANVAS_1254_NO_EMOJI,
      style_references: isSense ? ['domain_ref.webp', 'gem_unique_ref.webp'] : ['domain_ref.webp'],
      identity_references: [`assets/domains/${origId}.webp`],
      usage_vi: `Dạng Thức Tỉnh S2 của ${src.name} (${waveLabel}, R2 + Battle/Profile Card, 0 Emoji mới).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} STAGE 2 AWAKENED UNIQUE ${isDomain ? 'LINH VỰC (DOMAIN)' : isSense ? 'THẦN THỨC (DIVINE SENSE)' : 'THẦN CẢNH (DIVINE REALM)'} derived strictly from ${origId}.webp identity reference. ${structureLock} SUBJECT (${cleanName} — Awakened S2): ${sceneDesc}, visibly elevated beyond S1 with richer multi-layered sculpted gold/jade filigree, crisp floating crystal facets and sovereign awakening radiance bounded cleanly within ~76% fill (0 outer smoke bleed to canvas edges).`,
      negative_constraints: NEG_ITEM_COMMON,
    };
  });
}

// =========================================================================
// SHARED HELPER FOR 5-PET NEW RACE PACKS (35 PET/FRAME/BG + 45 RELICS = 80)
// =========================================================================
function buildRacePack80({
  pets,
  batchNumber,
  versionTag,
  raceNameVi,
  raceTagEn,
  speciesLockText,
  negChar,
  negMedallion,
  relicGroupLabelVi,
  relicCategoryEn,
}) {
  const out = [];

  for (const p of pets) {
    const baseId = p.id;
    const evoId = `${p.id}_evo`;
    const hnId = `${p.id}_hon_nguyen`;
    const medId = `${p.id}_hn`;
    const bondFrameId = `frame_bond_${p.id}`;
    const hnFrameId = `frame_hon_nguyen_${p.id}`;
    const bgId = `bg_hon_nguyen_${p.id}`;

    const evoEmoji = p.evoEmojiKey || evoId;
    const hnEmoji = p.hnEmojiKey || medId;
    const traitLock = p.hornsScales || p.hornsWheel || p.chronoVisualLock;

    // 1. Base Pet (DAG root)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: baseId,
      uid: baseId,
      emoji_key: baseId,
      owner_pet_id: baseId,
      depends_on: [],
      name_vi: `${p.baseName} — Bản Gốc`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — ${raceNameVi} (Bản Gốc)`,
      sub_category: 'pet_base',
      element: p.el,
      rarity: 'Tối Thượng',
      stage: 'Bản Gốc (Base)',
      gender: 'female',
      target_rel_path: `assets/pets/${baseId}.webp`,
      target_asset_path: `assets/pets/${baseId}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['kemo_base_ref_lac_anh.webp'],
      identity_references: [],
      usage_vi: `Linh Thú mới ${raceNameVi} hệ ${p.el} — Bản Gốc (bậc đầu DAG trước Chân Thần & Hồn Nguyên).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly character illustration matching SuMi luxury rendering quality of style_references (NEVER copy fox ears or unrelated motifs from style ref!). ${FULL_BODY_CHARACTER_LOCK} ${speciesLockText} IDENTITY TRAITS (${p.baseName}, ${p.el}): ${p.hairEyes}; ${traitLock}. LOCKED TIER-1 BASE POSE (distinct from Evo & Hồn Nguyên): ${p.basePose}. OUTFIT & DETAILS: ${p.baseVisual}.`,
      negative_constraints: negChar,
    });

    // 2. Chân Thần Pet (depends on Base)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: evoId,
      uid: evoId,
      emoji_key: evoEmoji,
      owner_pet_id: baseId,
      depends_on: [baseId],
      name_vi: p.evoName,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — ${raceNameVi} (Chân Thần)`,
      sub_category: 'pet_evo',
      element: p.el,
      rarity: 'Tối Thượng Chân Thần',
      stage: 'Chân Thần (Evo)',
      gender: 'female',
      target_rel_path: `assets/pets/${evoId}.webp`,
      target_asset_path: `assets/pets/${evoId}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['kemo_evo_ref_lac_anh.webp', 'kemo_base_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${baseId}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần của ${p.baseName} (đổi dáng rõ rệt so với Bản Gốc, duyệt cạnh nhau).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly character illustration maintaining 100% face, hair color, eye color, and species trait continuity with ${baseId}.webp while ascending dramatically to Chân Thần tier. ${FULL_BODY_CHARACTER_LOCK} ${speciesLockText} IDENTITY TRAITS: ${p.hairEyes}; ${traitLock}. LOCKED TIER-2 CHÂN THẦN POSE (MUST differ unmistakably from Base & Hồn Nguyên when reviewed side-by-side): ${p.evoPose}. ASCENDED OUTFIT: ${p.evoVisual}.`,
      negative_constraints: negChar,
    });

    // 3. Hồn Nguyên Splash (depends on Base + Evo, 0 emoji)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: hnId,
      uid: hnId,
      emoji_key: null,
      owner_pet_id: baseId,
      depends_on: [baseId, evoId],
      name_vi: `${p.hnName} — Hồn Nguyên Splash`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — ${raceNameVi} (Hồn Nguyên Splash)`,
      sub_category: 'pet_hon_nguyen',
      element: p.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Hồn Nguyên (Splash)',
      gender: 'female',
      target_rel_path: `assets/pets/${hnId}.webp`,
      target_asset_path: `assets/pets/${hnId}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'Full Splash Asset (0 Discord Emoji — dùng *_hn Medallion)',
      canvas_spec: STD_CANVAS_1254_NO_EMOJI,
      style_references: ['kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${baseId}.webp`, `assets/pets/${evoId}.webp`],
      usage_vi: `Ảnh toàn thân Hồn Nguyên của ${p.hnName} (đổi dáng rõ so với Base & Chân Thần; dùng /profile, Battle Card & Wiki).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly full-body Hồn Nguyên sovereign illustration maintaining 100% facial, hair, eye, and species trait continuity with ${evoId}.webp while ascending to supreme Hồn Nguyên majesty. ${FULL_BODY_CHARACTER_LOCK} ${speciesLockText} IDENTITY TRAITS: ${p.hairEyes}; ${traitLock}. LOCKED TIER-3 HỒN NGUYÊN POSE (MUST differ unmistakably from Base & Chân Thần when reviewed side-by-side): ${p.hnPose}. SUPREME REGALIA: ${p.hnVisual}.`,
      negative_constraints: negChar,
    });

    // 4. Bond Frame 10/10 (depends on Evo, 0 emoji)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: bondFrameId,
      uid: bondFrameId,
      emoji_key: null,
      owner_pet_id: baseId,
      depends_on: [evoId],
      name_vi: `Khung Chân Thần • ${p.baseName}`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — Khung Chân Thần 10/10 ${raceNameVi}`,
      sub_category: 'bond_avatar_frame',
      element: p.el,
      rarity: 'Chân Thần',
      stage: 'Khung Chân Thần 10/10',
      gender: 'none',
      target_rel_path: `assets/frames/${bondFrameId}.png`,
      target_asset_path: `assets/frames/${bondFrameId}.png`,
      target_vault_guild_id: null,
      target_vault_label: 'Avatar Frame PNG (0 Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${evoId}.webp`],
      usage_vi: `Khung Avatar Chân Thần (Thiện Cảm 10/10) của ${p.baseName} theo chuẩn Khung Hữu Cơ Đời Đầu.`,
      prompt_en: `Create one luxury SuMi Xianxia circular Discord Avatar Portrait Frame from scratch strictly honoring the early-Kemonomimi ornate organic sculpted craft of frame_bond_huyet_nguyet_thien_lang_nu.png and frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty transparent center circle diameter ~70–72% (pure alpha == 0 inside), organic sculpted filigree band ~13–15% radial width with graceful dynamic ribbons & gem-chain drops staying cleanly inside ~95%, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${p.baseName} Chân Thần — ${raceTagEn}, ${p.el}): ${p.frameMotif}. STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });

    // 5. Hồn Nguyên Medallion (*_hn.webp — depends on Hồn Nguyên Splash!)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: medId,
      uid: medId,
      emoji_key: hnEmoji,
      owner_pet_id: baseId,
      depends_on: [hnId],
      name_vi: `Huy Hiệu Medallion Hồn Nguyên • ${p.hnName}`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — Medallion Hồn Nguyên ${raceNameVi}`,
      sub_category: 'hon_nguyen_portrait_crest',
      element: p.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Hồn Nguyên Medallion (512×512)',
      gender: 'female',
      target_rel_path: `assets/hon_nguyen_icons/${medId}.webp`,
      target_asset_path: `assets/hon_nguyen_icons/${medId}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: MEDALLION_CANVAS_512,
      style_references: [...HN_MEDALLION_REF_FILENAMES],
      identity_references: [`assets/pets/${hnId}.webp`],
      usage_vi: `Huy hiệu tròn Medallion Hồn Nguyên hiển thị /profile, Wiki & Discord Emoji của ${p.hnName}.`,
      prompt_en: `FROM-SCRATCH ultra-detailed semi-realistic fantasy/Xianxia CG painting matching the luminous porcelain-jade skin subsurface glow, micro-rendered individual hair strands, sculpted metallic collar & crown filigree, gemstone refraction, and 3D circular filigree medallion architecture of hn_medallion_ref_1_vinh_da_elf.jpg..3 (NEVER flat 2D cel anime, NEVER chibi). CRITICAL STYLE-VS-IDENTITY LOCK: Use hn_medallion_ref_*.jpg STRICTLY ONLY for CG rendering quality and circular 3D bezel framing — NEVER copy Elf ears or anti-hero scowls! Take 100% character identity, hair, eyes, species traits, crown, and mood from ${hnId}.webp: ${p.medallionVibe}. ${speciesLockText} MEDALLION COMPOSITION: Tight head, neck & upper-shoulder bust centered inside ornate circular filigree bezel filling 90–94% on pure #000000 exterior (4 corners alpha == 0); crown spire breaks gently above 12 o’clock rim; faceted compass jewels at 12/9/6/3 o’clock; ${p.medallionCrest}; rich dark-velvet elemental backdrop strictly INSIDE circle (0 outer glow/smoke bleed, 0 text).`,
      negative_constraints: negMedallion,
    });

    // 6. Hồn Nguyên Avatar Frame (depends on Hồn Nguyên Splash + Bond Frame, 0 emoji)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: hnFrameId,
      uid: hnFrameId,
      emoji_key: null,
      owner_pet_id: baseId,
      depends_on: [hnId, bondFrameId],
      name_vi: `Khung Hồn Nguyên • ${p.hnName}`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — Khung Hồn Nguyên ${raceNameVi}`,
      sub_category: 'hon_nguyen_avatar_frame',
      element: p.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Khung Hồn Nguyên',
      gender: 'none',
      target_rel_path: `assets/frames/${hnFrameId}.png`,
      target_asset_path: `assets/frames/${hnFrameId}.png`,
      target_vault_guild_id: null,
      target_vault_label: 'Avatar Frame PNG (0 Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${hnId}.webp`, `assets/frames/${bondFrameId}.png`],
      usage_vi: `Khung Avatar tối cao Hồn Nguyên của ${p.hnName} nâng cấp trực tiếp từ ${bondFrameId}.png.`,
      prompt_en: `Create one supreme Hồn Nguyên luxury SuMi Xianxia circular Discord Avatar Portrait Frame ascending beyond ${bondFrameId}.png and strictly honoring the opulent early-Kemonomimi ornate organic sculpted craft of frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png and frame_bond_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty transparent center circle diameter ~70–72% (pure alpha == 0 inside), lush multi-layered organic filigree band ~15–17% radial width with towering 12 o’clock sovereign crown spire, flowing silk ribbons and suspended gem-chain drops staying cleanly inside ~95%, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${p.hnName} — ${raceTagEn}, ${p.el}): ${p.frameMotif}, elevated to supreme Hồn Nguyên majesty (${p.medallionCrest}). STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });

    // 7. Hồn Nguyên Profile Background 1280×640 (depends on Hồn Nguyên Splash, 0 emoji)
    out.push({
      batch: batchNumber,
      version_tag: versionTag,
      id: bgId,
      uid: bgId,
      emoji_key: null,
      owner_pet_id: baseId,
      depends_on: [hnId],
      name_vi: `Thánh Cảnh Hồn Nguyên • ${p.baseName}`,
      category: `Batch ${String(batchNumber).padStart(2, '0')} — Ảnh Nền Hồn Nguyên ${raceNameVi} (1280×640)`,
      sub_category: 'hon_nguyen_profile_bg',
      element: p.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Ảnh Nền Hồn Nguyên (1280×640)',
      gender: 'none',
      target_rel_path: `assets/backgrounds/${bgId}.webp`,
      target_asset_path: `assets/backgrounds/${bgId}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'Profile Background 1280×640 WebP (0 Discord Emoji)',
      canvas_spec: HN_BG_CANVAS_1280x640,
      style_references: ['bg_hn_ref.webp'],
      identity_references: [`assets/pets/${hnId}.webp`],
      usage_vi: `Ảnh nền /profile độc quyền khi đột phá Hồn Nguyên ${p.hnName} (1280×640 WebP, không chữ/nhân vật, 0 Emoji).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia atmospheric panoramic environment painting (1280x640 wide 2:1 landscape) matching the refined luxury depth, rich color harmony and clean foreground breathing room of bg_hn_ref.webp, keyed specifically to the color palette and sanctuary theme of ${hnId}.webp (${p.hnName}, ${raceTagEn}, ${p.el} element). SCENE: ${p.bgScene}. Subtle atmospheric depth keeping left/center slightly softer so Discord profile avatar & stats overlay crisply. STRICTLY ZERO characters, ZERO figures, ZERO animals, ZERO text, ZERO watermarks.`,
      negative_constraints: NEG_BG_COMMON,
    });
  }

  // 15 Signature Relics × 3 stages = 45 assets (15 emojis on _s3 ONLY; _s2 & _s3 strictly depend on _s1!)
  const stages = [
    {
      code: 's1',
      label: 'Dạng 1: Nguyên Bản',
      stageVi: 'Dạng 1 — Nguyên Bản Cứu Cực',
      refsBySlot: { weapon: ['weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      tierDesc: 'Stage 1 Ultimate Signature Relic base form: razor-clean iconic silhouette, masterful sculpted metal-jade-crystal craftsmanship, concentrated single-core elemental luminescence crisp even at 128px icon scale',
    },
    {
      code: 's2',
      label: 'Dạng 2: Thức Tỉnh',
      stageVi: 'Dạng 2 — Thức Tỉnh Chân Thần',
      refsBySlot: { weapon: ['weapon_evo_ref.webp', 'weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      tierDesc: 'Stage 2 Chân Thần Awakened form visibly ascending from approved Stage 1 identity: expanded sculpted imperial wing-flanges/bezel extensions, 1–2 delicate orbiting concentric gold celestial rings, suspended glowing crystal shards strictly inside safe margin',
    },
    {
      code: 's3',
      label: 'Dạng 3: Hồn Nguyên',
      stageVi: 'Dạng 3 — Đỉnh Cao Hồn Nguyên',
      refsBySlot: { weapon: ['weapon_evo_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      tierDesc: 'Stage 3 Peak Hồn Nguyên Sovereign pinnacle derived cleanly from approved Stage 1 core silhouette: monumental sculpted multi-layered imperial halo behind artifact, iridescent starlight energy ribbons, crisp sparkling stardust motes completely unclipped inside ~76% fill',
    },
  ];

  for (const p of pets) {
    const slots = [
      { slot: 'weapon', subCat: 'sig_weapon', kindVi: 'Vũ Khí Chuyên Vũ', uidBase: `sig_weapon_${p.slug}`, nameVi: p.sig.wName, desc: p.sig.wDesc },
      { slot: 'gem', subCat: 'sig_gem', kindVi: 'Bảo Ngọc Chuyên Vũ', uidBase: `sig_gem_${p.slug}`, nameVi: p.sig.gName, desc: p.sig.gDesc },
      { slot: 'soul', subCat: 'sig_soul', kindVi: 'Chiến Hồn Chuyên Vũ', uidBase: `sig_soul_${p.slug}`, nameVi: p.sig.sName, desc: p.sig.sDesc },
    ];
    for (const sl of slots) {
      for (const st of stages) {
        const uid = `${sl.uidBase}_${st.code}`;
        const hasEmoji = st.code === 's3';
        const s1Id = `${sl.uidBase}_s1`;
        out.push({
          batch: batchNumber,
          version_tag: versionTag,
          id: uid,
          uid,
          emoji_key: hasEmoji ? uid : null,
          owner_pet_id: p.id,
          depends_on: st.code === 's1' ? [] : [s1Id],
          name_vi: `${sl.nameVi} — ${st.label}`,
          category: `Batch ${String(batchNumber).padStart(2, '0')} — 15 ${relicGroupLabelVi} (${sl.kindVi})`,
          sub_category: sl.subCat,
          element: p.el,
          rarity: 'Cứu Cực',
          stage: st.stageVi,
          stage_code: st.code,
          target_rel_path: `assets/items/signatures/${uid}.webp`,
          target_asset_path: `assets/items/signatures/${uid}.webp`,
          target_vault_guild_id: hasEmoji ? EMOJI_VAULT_GUILDS[0].id : null,
          target_vault_label: hasEmoji ? 'Vault Emoji #1..#12 Auto-Spillover (L2 _s3 Consolidation)' : 'Web/Card Stage Asset (Dùng Emoji _s3)',
          canvas_spec: hasEmoji ? STD_CANVAS_1254_WITH_EMOJI : STD_CANVAS_1254_NO_EMOJI,
          style_references: st.refsBySlot[sl.slot],
          identity_references: st.code === 's1' ? [] : [`assets/items/signatures/${s1Id}.webp`],
          usage_vi: `${relicGroupLabelVi} cho ${p.baseName} (${st.label}) — ${st.code === 's1' ? 'duyệt S1 trước rồi suy ra S2 & S3' : `kế thừa silhouette chuẩn từ ${s1Id}.webp`}.`,
          prompt_en: `${ISOLATED_SPRITE_PREFIX} ${relicCategoryEn} for ${p.hnName} (${p.el} element). ${st.code === 's1' ? '' : `STRICT STAGE CONTINUITY: preserve core shape, angle, and silhouette of ${s1Id}.webp while ascending cleanly without glow obscuring core details. `}SUBJECT (${sl.nameVi} — ${st.label}): ${sl.desc}. EVOLUTION TIER: ${st.tierDesc}. Poised completely isolated in mid-air with ZERO hands or characters.`,
          negative_constraints: NEG_ITEM_COMMON,
        });
      }
    }
  }

  return out;
}

// =========================================================================
// 10 VERSIONED BATCH BUILDERS (TOTAL 501 ASSETS / 197 NEW EMOJIS)
// =========================================================================
function numberBatchItems(items) {
  return items.map((item, idx) => ({ index: idx + 1, ...item }));
}

function buildBatch01Items() {
  const out = [];

  // 1. Exact 33 missing HN Profile Backgrounds (dynamically resolved)
  const missingBgs = resolveMissingHonNguyenBackgrounds();
  for (const bg of missingBgs) {
    const customScene = HN_BG_CUSTOM_SCENES[bg.pet_type] || ELEMENT_ENV_MAP[bg.element] || ELEMENT_ENV_MAP['Hỗn Độn'];
    const isVampire = bg.pet_type.endsWith('_vampire');
    const vampirePaletteLock = isVampire
      ? ' STRICT VAMPIRE PALETTE LOCK: Pure Blood-Crimson, Polished Obsidian & Burnished-Gold ONLY — STRICTLY ZERO purple/cyan neon!'
      : '';
    out.push({
      batch: 1,
      version_tag: '3.1',
      id: bg.bg_id,
      uid: bg.bg_id,
      emoji_key: null,
      owner_pet_id: bg.pet_type,
      depends_on: [],
      name_vi: bg.bg_name,
      category: 'Batch 01 — 33 Ảnh Nền Hồn Nguyên Thiếu (74/74 Backfill)',
      sub_category: 'hon_nguyen_profile_bg',
      element: bg.element,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Ảnh Nền Hồn Nguyên (1280×640)',
      target_rel_path: bg.target_asset_path,
      target_asset_path: bg.target_asset_path,
      target_vault_guild_id: null,
      target_vault_label: 'Profile Background 1280×640 WebP (0 Discord Emoji)',
      canvas_spec: HN_BG_CANVAS_1280x640,
      style_references: ['bg_hn_ref.webp'],
      identity_references: [bg.identity_pet_path],
      usage_vi: `Ảnh nền /profile Hồn Nguyên còn thiếu cho ${bg.pet_name} (Hệ ${bg.element}) — hoàn tất 74/74 Nền HN & Backfill Ver 3.1.`,
      prompt_en: `FROM-SCRATCH AAA Xianxia atmospheric panoramic environment painting (1280x640 wide 2:1 landscape) matching the refined luxury depth, lush brushwork, and balanced UI readability of bg_hn_ref.webp, harmonizing directly with the exact color palette and sacred realm aesthetic of ${path.basename(bg.identity_pet_path)} (${bg.pet_name}, ${bg.element} element).${vampirePaletteLock} SCENE: ${customScene}. Soft luminous depth in left/center so /profile avatar & stats remain crisp. STRICTLY ZERO characters, ZERO humanoids, ZERO animals, ZERO text, ZERO watermarks.`,
      negative_constraints: isVampire ? `${NEG_BG_COMMON}, purple neon, violet neon, cyan neon, cyberpunk glow` : NEG_BG_COMMON,
    });
  }

  // 2. 10 Alpha Ma Vương (10 emojis)
  for (const a of V31_ALPHA_BOSSES_10) {
    out.push({
      batch: 1,
      version_tag: '3.1',
      id: a.id,
      uid: a.id,
      emoji_key: a.id,
      depends_on: [],
      name_vi: a.name,
      category: 'Batch 01 — 10 Alpha Ma Vương (/santhu)',
      sub_category: 'santhu_alpha_boss',
      element: a.el,
      rarity: 'Alpha Ma Vương',
      stage: 'Đột Kích Alpha (/santhu)',
      target_rel_path: `assets/items/${a.id}.webp`,
      target_asset_path: `assets/items/${a.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['soul_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng Alpha Ma Vương hệ ${a.el} xuất hiện đột kích chống macro trong /santhu (Ver 3.1).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} Dramatic Xianxia Mythic Alpha Demon-Beast Boss Icon Crest (${a.el} element). SUBJECT (${a.name}): ${a.desc}. Bold high-contrast mythical beast head/bust silhouette tuned for unmistakable legibility at 128x128 Discord emoji scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  // 3. 4 /santhu items (4 emojis)
  for (const it of V31_SANTHU_ITEMS_4) {
    out.push({
      batch: 1,
      version_tag: '3.1',
      id: it.id,
      uid: it.id,
      emoji_key: it.id,
      depends_on: [],
      name_vi: it.name,
      category: 'Batch 01 — 4 Vật Phẩm /santhu',
      sub_category: 'santhu_item',
      element: it.el,
      rarity: it.rarity,
      stage: 'Vật Phẩm /santhu',
      target_rel_path: `assets/items/${it.id}.webp`,
      target_asset_path: `assets/items/${it.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['consumable_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Vật phẩm/biểu tượng cốt lõi của chế độ Săn Ma Thú 24/7 /santhu (${it.name}, Ver 3.1).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${it.name} — /santhu): ${it.desc}. Clean bold silhouette readable instantly at 128x128 Discord emoji size.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  return numberBatchItems(out);
}

function buildBatch02Items() {
  const out = [];

  // 1. 5 World Bosses (5 emojis)
  for (const wb of V32_WORLD_BOSSES_5) {
    out.push({
      batch: 2,
      version_tag: '3.2',
      id: wb.id,
      uid: wb.id,
      emoji_key: wb.id,
      depends_on: [],
      name_vi: wb.name,
      category: 'Batch 02 — 5 Boss Thế Giới Co-op (/worldboss)',
      sub_category: 'world_boss_portrait',
      element: wb.el,
      rarity: 'Boss Thế Giới',
      stage: 'Boss Xoay 4h (/worldboss)',
      target_rel_path: `assets/worldboss/${wb.id}.webp`,
      target_asset_path: `assets/worldboss/${wb.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['soul_unique_ref.webp', 'domain_ref.webp'],
      identity_references: [],
      usage_vi: `Chân dung/huy hiệu Boss Thế Giới xoay vòng mỗi 4h trong /worldboss (${wb.name}, Ver 3.2).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} Epic AAA Xianxia Co-op World Boss Sovereign Emblem/Bust (${wb.el}). SUBJECT (${wb.name}): ${wb.desc}. Monumental dramatic silhouette with jewel-sharp rim lighting legible at 128x128 Discord icon scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  // 2. 4 World Boss UI icons (4 emojis)
  for (const ui of V32_WORLDBOSS_UI_4) {
    out.push({
      batch: 2,
      version_tag: '3.2',
      id: ui.id,
      uid: ui.id,
      emoji_key: ui.id,
      depends_on: [],
      name_vi: ui.name,
      category: 'Batch 02 — 4 Icon Cơ Chế & Tiền Tệ /worldboss',
      sub_category: 'world_boss_ui',
      element: ui.el,
      rarity: ui.rarity,
      stage: 'UI / Tiền Tệ /worldboss',
      target_rel_path: `assets/items/${ui.id}.webp`,
      target_asset_path: `assets/items/${ui.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['consumable_ref.webp', 'role_emblem_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng tiền tệ/cơ chế /worldboss (${ui.name}, Ver 3.2).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${ui.name} — /worldboss UI): ${ui.desc}. Unmistakable high-contrast icon silhouette at 128x128 scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  // 3. 5 Boss Banners 1280×420 R2 (0 emoji; depends on corresponding World Boss!)
  for (const wb of V32_WORLD_BOSSES_5) {
    out.push({
      batch: 2,
      version_tag: '3.2',
      id: wb.bannerId,
      uid: wb.bannerId,
      emoji_key: null,
      depends_on: [wb.id],
      name_vi: `Banner Đấu Trường • ${wb.name}`,
      category: 'Batch 02 — 5 Banner Boss Thế Giới (1280×420 R2)',
      sub_category: 'world_boss_banner',
      element: wb.el,
      rarity: 'Boss Thế Giới',
      stage: 'Banner R2 (1280×420)',
      target_rel_path: `assets/worldboss/banners/${wb.bannerId}.webp`,
      target_asset_path: `assets/worldboss/banners/${wb.bannerId}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'R2 Embed/Web Banner 1280×420 WebP (0 Discord Emoji)',
      canvas_spec: BOSS_BANNER_CANVAS_1280x420,
      style_references: ['bg_hn_ref.webp'],
      identity_references: [`assets/worldboss/${wb.id}.webp`],
      usage_vi: `Banner đấu trường Boss Thế Giới cho Discord Embed & Web Hub (${wb.name}, 1280×420 R2, 0 Emoji).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia cinematic ultra-wide battle arena environment banner (1280x420 panoramic landscape) matching the painterly splendor of bg_hn_ref.webp and harmonized with the elemental palette of ${wb.id}.webp (${wb.name}, ${wb.el}). ARENA SCENE: ${wb.bannerScene}. Dramatic rim-lit sky and atmospheric battlefield depth with clean center focus. STRICTLY ZERO text, ZERO UI bars, ZERO watermark, ZERO characters/figures.`,
      negative_constraints: NEG_BG_COMMON,
    });
  }

  return numberBatchItems(out);
}

function buildBatch03Items() {
  return numberBatchItems(
    buildRacePack80({
      pets: V33_LONG_TOC_PETS,
      batchNumber: 3,
      versionTag: '3.3',
      raceNameVi: '★ Long Tộc',
      raceTagEn: 'Imperial Dragon Clan (Long Tộc)',
      speciesLockText:
        'STRICT LONG TỘC (DRAGON CLAN) SPECIES LOCK: 100% FEMALE Imperial Xianxia Dragon-Clan Sovereign with sculpted translucent jade/obsidian dragon horns, refined imperial dragon-scale couture and articulated draconic tail; human ears ONLY (STRICTLY ZERO pointed Elf ears, ZERO fox/cat ears, ZERO feathered angel wings).',
      negChar: NEG_DRAGON_CHAR,
      negMedallion: NEG_DRAGON_MEDALLION,
      relicGroupLabelVi: 'PB Long Ấn Cứu Cực',
      relicCategoryEn: 'Long Tộc Ultimate Dragon-Seal Signature Relic (PB Long Ấn)',
    }),
  );
}

function buildBatch04Items() {
  const out = [];

  for (const it of V34_CLAN_AND_SONGTU_9) {
    const isBoss = it.subCat === 'ex_boss';
    out.push({
      batch: 4,
      version_tag: '3.4',
      id: it.id,
      uid: it.id,
      emoji_key: it.id,
      depends_on: [],
      name_vi: it.name,
      category: `Batch 04 — ${isBoss ? '4 Boss EX Toàn Server' : it.subCat === 'song_tu_ui' ? '3 Icon Song Tu (/marry)' : '2 Icon Chiến Cổ & Bí Cảnh Gia Tộc'}`,
      sub_category: it.subCat,
      element: it.el,
      rarity: it.rarity,
      stage: 'Ver 3.4 Co-op',
      target_rel_path: `assets/items/${it.id}.webp`,
      target_asset_path: `assets/items/${it.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: isBoss ? ['soul_unique_ref.webp', 'domain_ref.webp'] : ['consumable_ref.webp', 'role_emblem_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng Co-op Ver 3.4 (${it.name} — /giatoc & /marry Song Tu).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${it.name}, ${it.el}): ${it.desc}. Bold iconic silhouette tuned for instant 128x128 Discord emoji legibility.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  out.push(...buildS2DomainItems(WAVE_1_S2_DOMAIN_IDS, 4, '3.4', '30 Lãnh Địa Thức Tỉnh Đợt 1 (Wave 1)'));
  return numberBatchItems(out);
}

function buildBatch05Items() {
  const out = V35_VOTAN_DAOQUA_13.map((it) => {
    const styleRefs =
      it.subCat === 'dao_qua_slot'
        ? ['role_emblem_ref.webp', 'gem_unique_ref.webp']
        : it.subCat === 'votan_augment' || it.subCat === 'votan_tribulation'
          ? ['role_emblem_ref.webp', 'soul_unique_ref.webp']
          : ['gem_unique_ref.webp', 'consumable_ref.webp'];
    return {
      batch: 5,
      version_tag: '3.5',
      id: it.id,
      uid: it.id,
      emoji_key: it.id,
      depends_on: [],
      name_vi: it.name,
      category: `Batch 05 — Vô Tận Thí Luyện & Đạo Quả Ấn Ký (${it.el})`,
      sub_category: it.subCat,
      element: it.el,
      rarity: it.rarity,
      stage: 'Ver 3.5 /votan & Đạo Quả',
      target_rel_path: `assets/items/${it.id}.webp`,
      target_asset_path: `assets/items/${it.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: styleRefs,
      identity_references: [],
      usage_vi: `Vật phẩm/Ấn Ký cốt lõi của /votan & Đạo Quả Ấn Ký (${it.name}, Ver 3.5).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${it.name} — ${it.el}): ${it.desc}. Distinct geometric icon silhouette and color separation unmistakable at 128x128 Discord emoji size.`,
      negative_constraints: NEG_ITEM_COMMON,
    };
  });
  return numberBatchItems(out);
}

function buildBatch06Items() {
  const out = buildRacePack80({
    pets: V36_MA_TOC_PETS,
    batchNumber: 6,
    versionTag: '3.6',
    raceNameVi: '★ Ma Tộc • Pháp Luân Thích Nghi',
    raceTagEn: 'Adaptive Dharma-Wheel Demon Clan (Ma Tộc • Pháp Luân Thích Nghi)',
    speciesLockText:
      'STRICT MA TỘC (ADAPTIVE DHARMA-WHEEL DEMON CLAN) SPECIES LOCK: 100% FEMALE regal Xianxia Asura Demon Sovereign with sculpted curved Asura horns AND the mandatory signature ornate 8-spoke golden/obsidian Adaptive Dharma Wheel (Pháp Luân Thích Nghi) floating tucked closely behind her shoulders; human ears ONLY (STRICTLY ZERO pointed Elf ears, ZERO animal ears, ZERO feathered angel wings).',
    negChar: NEG_MATOC_CHAR,
    negMedallion: NEG_MATOC_MEDALLION,
    relicGroupLabelVi: 'PB Pháp Luân Cứu Cực',
    relicCategoryEn: 'Ma Tộc Adaptive 8-Spoke Dharma-Wheel Signature Relic (PB Pháp Luân)',
  });

  for (const pb of V36_PHOBAN_ITEMS_9) {
    const isBoss = pb.subCat === 'phoban_boss';
    out.push({
      batch: 6,
      version_tag: '3.6',
      id: pb.id,
      uid: pb.id,
      emoji_key: pb.id,
      depends_on: [],
      name_vi: pb.name,
      category: `Batch 06 — 9 Biểu Tượng Phó Bản 3-Người (/phoban)`,
      sub_category: pb.subCat,
      element: pb.el,
      rarity: pb.rarity,
      stage: 'Ver 3.6 /phoban',
      target_rel_path: `assets/items/${pb.id}.webp`,
      target_asset_path: `assets/items/${pb.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: isBoss ? ['soul_unique_ref.webp', 'domain_ref.webp'] : ['consumable_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Boss/Nguyên liệu/UI cốt lõi của /phoban 3-Người & Xưởng Khai Quang (${pb.name}, Ver 3.6).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${pb.name} — /phoban): ${pb.desc}. Bold high-contrast Xianxia icon instantly legible at 128x128 scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  return numberBatchItems(out);
}

function buildBatch07Items() {
  const out = [];

  for (const w of V37_WORKSHOP_ICONS_6) {
    out.push({
      batch: 7,
      version_tag: '3.7',
      id: w.id,
      uid: w.id,
      emoji_key: w.id,
      depends_on: [],
      name_vi: w.name,
      category: 'Batch 07 — 6 Icon Xưởng Đúc Anti-RNG (Ver 3.7)',
      sub_category: 'workshop_ui',
      element: w.el,
      rarity: w.rarity,
      stage: 'Xưởng Đúc (/exchange Tab 3)',
      target_rel_path: `assets/items/${w.id}.webp`,
      target_asset_path: `assets/items/${w.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['consumable_ref.webp', 'weapon_unique_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng Xưởng Chế Tác Định Hướng Anti-RNG 317 món Thần Thoại Thường (${w.name}, Ver 3.7).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${w.name} — Workshop Forge): ${w.desc}. Ultra-crisp functional silhouette instantly recognizable at 128x128 Discord emoji scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  out.push(...buildS2DomainItems(WAVE_2_S2_DOMAIN_IDS, 7, '3.7', '35 Lãnh Địa Thức Tỉnh Đợt 2 (Wave 2)'));
  return numberBatchItems(out);
}

function buildBatch08Items() {
  const out = [];

  for (const it of V38_RANK_AND_ARENA_10) {
    const isBoss = it.subCat === 'rift_boss';
    const isBadge = it.subCat === 'rank_badge';
    out.push({
      batch: 8,
      version_tag: '3.8',
      id: it.id,
      uid: it.id,
      emoji_key: it.id,
      depends_on: [],
      name_vi: it.name,
      category: `Batch 08 — ${isBadge ? '5 Huy Hiệu Bậc Lôi Đài (/loidai)' : isBoss ? '3 Rift Boss Liệt Phùng An Toàn' : '2 Icon UI Lôi Đài'}`,
      sub_category: it.subCat,
      element: it.el,
      rarity: it.rarity,
      stage: 'Ver 3.8 /loidai & Vạn Giới S2',
      target_rel_path: `assets/items/${it.id}.webp`,
      target_asset_path: `assets/items/${it.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: isBoss ? ['soul_unique_ref.webp', 'domain_ref.webp'] : ['role_emblem_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng /loidai Xếp Hạng & Vạn Giới S2 Rạn Nứt An Toàn (${it.name}, Ver 3.8).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${it.name}, ${it.el}): ${it.desc}. Crisp luxury silhouette with clear tier progression legible at 128x128 Discord emoji size.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const o of V38_SAFE_RIFT_OUTPOSTS_4) {
    out.push({
      batch: 8,
      version_tag: '3.8',
      id: o.id,
      uid: o.id,
      emoji_key: null,
      depends_on: [],
      name_vi: o.name,
      category: 'Batch 08 — 4 Công Trình Bản Đồ Rạn Nứt An Toàn (1024×1024 R2)',
      sub_category: 'realm_outpost_building',
      element: o.el,
      rarity: o.rarity,
      stage: 'Vạn Giới S2 Map Outpost',
      target_rel_path: `assets/realm/buildings/${o.id}.webp`,
      target_asset_path: `assets/realm/buildings/${o.id}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'R2 Web Map Outpost 1024×1024 WebP (0 Discord Emoji)',
      canvas_spec: REALM_OUTPOST_CANVAS_1024,
      style_references: ['domain_ref.webp'],
      identity_references: [],
      usage_vi: `Công trình ô bản đồ Rạn Nứt An Toàn 100% trên realm.thodong.com (${o.name}, Ver 3.8).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia Isometric Strategy-Map Building Sprite (STRICT UNIFORM ISOMETRIC 30-DEGREE CAMERA ANGLE matching SuMi Vạn Giới Chinh Đồ map architecture, crisp painterly stonework & jade tiles, warm lantern lighting, centered ~78% fill / ~799px on 1024x1024 pure solid #000000 pitch-black background, alpha 0..2 -> 0, 4 corners alpha == 0, ZERO text, ZERO human figures, ZERO UI badges, clearly distinct at 96px-256px map zoom). SUBJECT (${o.name}): ${o.desc}.`,
      negative_constraints: NEG_OUTPOST_COMMON,
    });
  }

  return numberBatchItems(out);
}

function buildBatch09Items() {
  const out = buildRacePack80({
    pets: V39_CHRONO_SPIRIT_PETS,
    batchNumber: 9,
    versionTag: '3.9',
    raceNameVi: '★ Tinh Linh Thời Không',
    raceTagEn: 'Celestial Chrono-Space Spirit Clan (Tinh Linh Thời Không)',
    speciesLockText:
      'STRICT TINH LINH THỜI KHÔNG (CHRONO SPIRIT) SPECIES LOCK: 100% FEMALE ethereal Xianxia Time-Space Spirit Sovereign clad in celestial star-chart silk sashes and sculpted antique bronze-gold 12-zodiac Armillary Sphere rings (Hỗn Thiên Nghi) tucked closely behind shoulders; human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO bat wings, ZERO Elf ears, ZERO animal ears or horns (100% visually distinct from Angels & Elves!).',
    negChar: NEG_CHRONO_CHAR,
    negMedallion: NEG_CHRONO_MEDALLION,
    relicGroupLabelVi: 'PB Tinh Quỹ Cứu Cực',
    relicCategoryEn: 'Tinh Linh Thời Không Celestial Armillary Signature Relic (PB Tinh Quỹ)',
  });

  // 10 Awakened Pure Beasts × 2 (Splash + Medallion = 20 assets, 20 emojis)
  for (const b of V39_AWAKENED_PURE_BEASTS_10) {
    const srcPet = PET_BY_TYPE[b.id];
    if (!srcPet) {
      throw new Error(`Awakened Pure Beast '${b.id}' not found in PET_BY_TYPE`);
    }
    const cleanPetName = String(srcPet.pet_name || b.id).replace(/[«»]/g, '').trim();
    const splashId = `${b.id}_awakened`;
    const iconId = `${b.id}_awakened_icon`;

    // Splash
    out.push({
      batch: 9,
      version_tag: '3.9',
      id: splashId,
      uid: splashId,
      emoji_key: b.awkEmojiKey,
      owner_pet_id: b.id,
      depends_on: [],
      name_vi: `« Thú Thần Hóa Hình • ${cleanPetName} »`,
      category: 'Batch 09 — 10 Thú Thần Hóa Hình (Awakened Splash)',
      sub_category: 'beast_awakened_splash',
      element: b.el,
      rarity: 'Thú Thần Hóa Hình',
      stage: 'Hóa Hình Toàn Thân (Ver 3.9)',
      gender: 'female',
      target_rel_path: `assets/pets/${splashId}.webp`,
      target_asset_path: `assets/pets/${splashId}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${b.id}.webp`],
      usage_vi: `Dạng Thú Thần Hóa Hình của Thuần Linh Thú Độc Nhất ${srcPet.pet_name} (Hệ ${b.el} — Ô Trợ Chiến 2,0× PvE, Ver 3.9).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly full-body Sacred-Beast Spirit Awakening (Thú Thần Hóa Hình) illustration directly inheriting species motif, color palette, markings, and sacred spirit aura from ${b.id}.webp (${cleanPetName}, ${b.el} element). ${FULL_BODY_CHARACTER_LOCK} STRICT KEMONOMIMI / SACRED BEAST-SPIRIT LOCK: Authentic noble beast-spirit charm with natural eye-level portrait framing and species-accurate traits: ${b.speciesLock}. LOCKED POSE: ${b.pose}. REGALIA: ${b.visual}.`,
      negative_constraints: NEG_BEAST_AWAKENED,
    });

    // Medallion Icon (depends on Splash!)
    out.push({
      batch: 9,
      version_tag: '3.9',
      id: iconId,
      uid: iconId,
      emoji_key: b.iconEmojiKey,
      owner_pet_id: b.id,
      depends_on: [splashId],
      name_vi: `Huy Hiệu Hóa Hình • ${cleanPetName}`,
      category: 'Batch 09 — 10 Thú Thần Hóa Hình (Medallion Icon)',
      sub_category: 'beast_awakened_medallion',
      element: b.el,
      rarity: 'Thú Thần Hóa Hình',
      stage: 'Medallion Hóa Hình (512×512)',
      gender: 'female',
      target_rel_path: `assets/hon_nguyen_icons/${iconId}.webp`,
      target_asset_path: `assets/hon_nguyen_icons/${iconId}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: MEDALLION_CANVAS_512,
      style_references: [...HN_MEDALLION_REF_FILENAMES],
      identity_references: [`assets/pets/${splashId}.webp`, `assets/pets/${b.id}.webp`],
      usage_vi: `Huy hiệu tròn Medallion đại diện cho Thú Thần Hóa Hình ${srcPet.pet_name} trên Ô Trợ Chiến, Tiên Phủ & Discord Emoji.`,
      prompt_en: `FROM-SCRATCH ultra-detailed semi-realistic fantasy/Xianxia CG painting matching the luminous skin glow, micro-rendered hair strands, sculpted filigree collar/crown, gemstone refraction, and 3D circular filigree medallion architecture of hn_medallion_ref_1_vinh_da_elf.jpg..3 (NEVER flat 2D cel anime, NEVER chibi). CRITICAL STYLE-VS-IDENTITY LOCK: Use hn_medallion_ref_*.jpg STRICTLY ONLY for CG rendering quality and circular 3D medallion framing — NEVER copy Elf ears or anti-hero scowls! Take 100% identity, hair, eyes, expression, and species traits from ${splashId}.webp (${cleanPetName}, ${b.el}): ${b.speciesLock}. MEDALLION COMPOSITION: Tight head, neck & upper-shoulder bust at natural flattering portrait angle centered inside ornate circular filigree bezel filling 90–94% on pure #000000 exterior (4 corners alpha == 0); crown/horns/ears break gently across inner rim; faceted compass jewels at 12/9/6/3 o’clock; ${b.medallionCrest}; rich dark-velvet elemental backdrop strictly INSIDE circle (0 outer glow bleed, 0 text).`,
      negative_constraints: NEG_BEAST_MEDALLION,
    });
  }

  // 9 Sanctuary UI Icons (9 emojis)
  for (const ui of V39_SANCTUARY_UI_9) {
    out.push({
      batch: 9,
      version_tag: '3.9',
      id: ui.id,
      uid: ui.id,
      emoji_key: ui.id,
      depends_on: [],
      name_vi: ui.name,
      category: 'Batch 09 — 9 Icon Tiên Phủ Động Thiên (/tienphu)',
      sub_category: 'sanctuary_ui',
      element: ui.el,
      rarity: ui.rarity,
      stage: 'Ver 3.9 /tienphu',
      target_rel_path: `assets/items/${ui.id}.webp`,
      target_asset_path: `assets/items/${ui.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['consumable_ref.webp', 'role_emblem_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng UI của Tiên Phủ Động Thiên 5 Pet (/tienphu, Ver 3.9).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} SUBJECT (${ui.name} — /tienphu Sanctuary): ${ui.desc}. Luxurious crisp silhouette immediately recognizable at 128x128 Discord icon scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  // 8 Celestial Sanctuary Themes (1000×520 WebP R2, 0 emoji)
  for (const th of V39_SANCTUARY_THEMES_8) {
    const isBlood = th.id === 'sanctuary_theme_huyet_dien';
    out.push({
      batch: 9,
      version_tag: '3.9',
      id: th.id,
      uid: th.id,
      emoji_key: null,
      depends_on: [],
      name_vi: `Thiên Cảnh Tiên Phủ • ${th.name}`,
      category: 'Batch 09 — 8 Nền Thiên Cảnh Tiên Phủ 5 Pet (1000×520 R2)',
      sub_category: 'sanctuary_theme_bg',
      element: th.el,
      rarity: 'Tiên Phủ T1–T5',
      stage: 'Nền Tiên Phủ (1000×520)',
      target_rel_path: `assets/sanctuary/themes/${th.id}.webp`,
      target_asset_path: `assets/sanctuary/themes/${th.id}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'Sanctuary Showcase Backdrop 1000×520 WebP (0 Discord Emoji)',
      canvas_spec: SANCTUARY_THEME_CANVAS_1000x520,
      style_references: ['bg_hn_ref.webp'],
      identity_references: [],
      usage_vi: `Chủ đề cảnh nền cho Thẻ Trưng Bày 5 Pet Tiên Phủ Động Thiên (${th.name}, 1000×520 R2, 0 Emoji).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia panoramic celestial showcase stage backdrop (1000x520 wide landscape) matching the refined luxury depth and atmospheric glow of bg_hn_ref.webp. STAGE COMPOSITION: ${th.scene}. Provide a clear, balanced horizontal foreground terrace floor (~lower 35% of frame) so 3 to 5 Spirit Pet sprites stand harmoniously without visual clutter. STRICTLY ZERO characters, ZERO pets, ZERO figures, ZERO text, ZERO watermarks.`,
      negative_constraints: isBlood ? `${NEG_BG_COMMON}, purple neon, violet neon, cyan neon, cyberpunk glow` : NEG_BG_COMMON,
    });
  }

  // 36 Wave-3 S2 Domains (completing 101/101!)
  out.push(...buildS2DomainItems(WAVE_3_S2_DOMAIN_IDS, 9, '3.9', '36 Lãnh Địa Thức Tỉnh Đợt 3 (Wave 3 — 101/101)'));
  return numberBatchItems(out);
}

function buildBatch10Items() {
  const out = [];

  for (const b of V40_CRISIS_BOSSES_3) {
    out.push({
      batch: 10,
      version_tag: '4.0',
      id: b.id,
      uid: b.id,
      emoji_key: b.id,
      depends_on: [],
      name_vi: b.name,
      category: 'Batch 10 — 3 Siêu Boss Thiên Kiếp 5-Người (/daichien)',
      sub_category: 'crisis_mega_boss',
      element: b.el,
      rarity: b.rarity,
      stage: 'Ver 4.0 Pha 3 Live HUD',
      target_rel_path: `assets/worldboss/${b.id}.webp`,
      target_asset_path: `assets/worldboss/${b.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['soul_unique_ref.webp', 'domain_ref.webp'],
      identity_references: [],
      usage_vi: `Siêu Boss 5-Người Live HUD của Chiến Dịch Kỷ Nguyên 4.0 /daichien (${b.name}).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} Apocalyptic AAA Xianxia Era-4.0 5-Player Raid Mega Boss Sovereign Portrait/Bust (${b.el}). SUBJECT (${b.name}): ${b.desc}. Monumental unforgettable silhouette crisp at 128x128 scale.`,
      negative_constraints: b.id === 'crisis_boss_u_minh_huyet_long' ? `${NEG_ITEM_COMMON}, purple neon, violet neon, cyan neon` : NEG_ITEM_COMMON,
    });
  }

  for (const r of V40_RESONANCE_EMBLEMS_5) {
    out.push({
      batch: 10,
      version_tag: '4.0',
      id: r.id,
      uid: r.id,
      emoji_key: r.id,
      depends_on: [],
      name_vi: r.name,
      category: 'Batch 10 — 5 Huy Hiệu Thái Cổ Cộng Hưởng 7 Chủng Tộc',
      sub_category: 'seven_race_resonance',
      element: r.el,
      rarity: r.rarity,
      stage: 'Ver 4.0 Thái Cổ Cộng Hưởng',
      target_rel_path: `assets/items/${r.id}.webp`,
      target_asset_path: `assets/items/${r.id}.webp`,
      target_vault_guild_id: EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['role_emblem_ref.webp', 'domain_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng Đại Trận Thái Cổ Cộng Hưởng 3 Pet kết nối 7 Chủng Tộc (${r.name}, Ver 4.0).`,
      prompt_en: `${ISOLATED_SPRITE_PREFIX} Supreme Era-4.0 7-Race Squad Resonance Crest Emblem (${r.el}). SUBJECT (${r.name}): ${r.desc}. Razor-crisp multi-faction heraldry instantly distinguishable at 128x128 Discord icon scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const s of V40_CRISIS_STRONGHOLDS_3) {
    out.push({
      batch: 10,
      version_tag: '4.0',
      id: s.id,
      uid: s.id,
      emoji_key: null,
      depends_on: [],
      name_vi: s.name,
      category: 'Batch 10 — 3 Thành Trì Thiên Kiếp An Toàn (1024×1024 R2)',
      sub_category: 'realm_outpost_building',
      element: s.el,
      rarity: s.rarity,
      stage: 'Ver 4.0 Vạn Giới Liên Minh Map',
      target_rel_path: `assets/realm/buildings/${s.id}.webp`,
      target_asset_path: `assets/realm/buildings/${s.id}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'R2 Web Map Stronghold 1024×1024 WebP (0 Discord Emoji)',
      canvas_spec: REALM_OUTPOST_CANVAS_1024,
      style_references: ['domain_ref.webp'],
      identity_references: [],
      usage_vi: `Ô Thành Trì Thiên Kiếp An Toàn trên bản đồ Web realm.thodong.com Kỷ Nguyên 4.0 (${s.name}).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia Isometric Strategy-Map Fortress Stronghold Sprite (STRICT UNIFORM ISOMETRIC 30-DEGREE CAMERA ANGLE matching SuMi Vạn Giới Chinh Đồ map sprites, crisp architectural depth, warm sanctuary glow, centered ~78% fill / ~799px on 1024x1024 pure solid #000000 pitch-black background, alpha 0..2 -> 0, 4 corners alpha == 0, ZERO text, ZERO human figures, ZERO UI badges, clearly readable at map zoom scale). SUBJECT (${s.name}): ${s.desc}.`,
      negative_constraints: NEG_OUTPOST_COMMON,
    });
  }

  return numberBatchItems(out);
}

// =========================================================================
// 10 VERSIONED BATCH DEFINITIONS
// =========================================================================
export const V31_TO_40_BATCH_DEFINITIONS = Object.freeze([
  Object.freeze({
    batchNumber: 1,
    versionTag: '3.1',
    slug: 'Batch_01_Ver3_1_HN_BGs_And_Santhu',
    title_vi: 'SuMi Ver 3.1 — Batch 01: 33 Ảnh Nền Hồn Nguyên Thiếu (74/74) + 10 Alpha Ma Vương + 4 Vật Phẩm /santhu = 47 Ảnh',
    buildItems: buildBatch01Items,
    expectedCount: 47,
    expectedEmojiCount: 14,
  }),
  Object.freeze({
    batchNumber: 2,
    versionTag: '3.2',
    slug: 'Batch_02_Ver3_2_WorldBoss',
    title_vi: 'SuMi Ver 3.2 — Batch 02: 5 Boss Thế Giới Co-op + 4 Icon UI/Ấn Ký + 5 Banner R2 (1280×420) = 14 Ảnh',
    buildItems: buildBatch02Items,
    expectedCount: 14,
    expectedEmojiCount: 9,
  }),
  Object.freeze({
    batchNumber: 3,
    versionTag: '3.3',
    slug: 'Batch_03_Ver3_3_LongToc',
    title_vi: 'SuMi Ver 3.3 — Batch 03: ★ Long Tộc (5 HN × 7 = 35) + 15 PB Long Ấn × 3 Bậc (45) = 80 Ảnh',
    buildItems: buildBatch03Items,
    expectedCount: 80,
    expectedEmojiCount: 30,
  }),
  Object.freeze({
    batchNumber: 4,
    versionTag: '3.4',
    slug: 'Batch_04_Ver3_4_Clan_SongTu_DomainsW1',
    title_vi: 'SuMi Ver 3.4 — Batch 04: 4 Boss EX + 3 Song Tu + 2 Chiến Cổ/Bí Cảnh + 30 Lãnh Địa S2 Đợt 1 = 39 Ảnh',
    buildItems: buildBatch04Items,
    expectedCount: 39,
    expectedEmojiCount: 9,
  }),
  Object.freeze({
    batchNumber: 5,
    versionTag: '3.5',
    slug: 'Batch_05_Ver3_5_VoTan_DaoQua',
    title_vi: 'SuMi Ver 3.5 — Batch 05: Phôi Đạo Quả + 5 Nhánh Ấn Ký + 3 Ô Thiên/Địa/Nhân + 4 Ấn Vô Tận/Thiên Kiếp = 13 Ảnh',
    buildItems: buildBatch05Items,
    expectedCount: 13,
    expectedEmojiCount: 13,
  }),
  Object.freeze({
    batchNumber: 6,
    versionTag: '3.6',
    slug: 'Batch_06_Ver3_6_MaToc_And_PhoBan',
    title_vi: 'SuMi Ver 3.6 — Batch 06: ★ Ma Tộc Pháp Luân Thích Nghi (35+45=80) + 9 Biểu Tượng /phoban = 89 Ảnh',
    buildItems: buildBatch06Items,
    expectedCount: 89,
    expectedEmojiCount: 39,
  }),
  Object.freeze({
    batchNumber: 7,
    versionTag: '3.7',
    slug: 'Batch_07_Ver3_7_Workshop_DomainsW2',
    title_vi: 'SuMi Ver 3.7 — Batch 07: 6 Icon Xưởng Đúc Anti-RNG + 35 Lãnh Địa S2 Đợt 2 (65/101) = 41 Ảnh',
    buildItems: buildBatch07Items,
    expectedCount: 41,
    expectedEmojiCount: 6,
  }),
  Object.freeze({
    batchNumber: 8,
    versionTag: '3.8',
    slug: 'Batch_08_Ver3_8_LoiDai_And_SafeRift',
    title_vi: 'SuMi Ver 3.8 — Batch 08: 5 Huy Hiệu Lôi Đài + 3 Rift Boss + 2 UI + 4 Tiền Đồn Rạn Nứt An Toàn = 14 Ảnh',
    buildItems: buildBatch08Items,
    expectedCount: 14,
    expectedEmojiCount: 10,
  }),
  Object.freeze({
    batchNumber: 9,
    versionTag: '3.9',
    slug: 'Batch_09_Ver3_9_TinhLinh_Awakened_TienPhu_DomainsW3',
    title_vi: 'SuMi Ver 3.9 — Batch 09: ★ Tinh Linh Thời Không (80) + 10 Hóa Hình (20) + 9 UI + 8 Nền Tiên Phủ + 36 LĐ Đợt 3 = 153 Ảnh',
    buildItems: buildBatch09Items,
    expectedCount: 153,
    expectedEmojiCount: 59,
  }),
  Object.freeze({
    batchNumber: 10,
    versionTag: '4.0',
    slug: 'Batch_10_Ver4_0_VanGioi_LienMinh',
    title_vi: 'SuMi Ver 4.0 — Batch 10: 3 Siêu Boss Thiên Kiếp + 5 Thái Cổ Cộng Hưởng 7 Tộc + 3 Thành Trì An Toàn = 11 Ảnh',
    buildItems: buildBatch10Items,
    expectedCount: 11,
    expectedEmojiCount: 8,
  }),
]);

export function buildV31To40Batches() {
  return V31_TO_40_BATCH_DEFINITIONS.map((def) => ({
    ...def,
    items: def.buildItems(),
  }));
}

// =========================================================================
// STRICT INTEGRITY, DAG, DISJOINT-DOMAIN & DISK VALIDATOR
// =========================================================================
export function validateV31To40Batches(batches, options = {}) {
  const {
    existingEmojis = fs.existsSync(CUSTOM_EMOJIS_PATH)
      ? JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'))
      : {},
    checkStyleRefFilesOnDisk = false,
    referencesDir = null,
    checkExistingIdentityRefsOnDisk = true,
  } = options;

  const seenIds = new Set();
  const seenPaths = new Set();
  const seenEmojiKeys = new Set();
  const seenS2Domains = new Set();
  const emojiCollisions = [];
  const invalidEmojiKeys = [];
  const missingStyleRefs = [];
  const missingIdentityRefs = [];
  const dagViolations = [];

  for (const b of batches) {
    if (b.items.length !== b.expectedCount) {
      throw new Error(`Batch ${b.batchNumber} (${b.slug}) expected ${b.expectedCount} items, got ${b.items.length}`);
    }
    const batchEmojiCount = b.items.filter((it) => it.emoji_key !== null).length;
    if (batchEmojiCount !== b.expectedEmojiCount) {
      throw new Error(`Batch ${b.batchNumber} (${b.slug}) expected ${b.expectedEmojiCount} emoji_keys, got ${batchEmojiCount}`);
    }

    for (const item of b.items) {
      if (seenIds.has(item.id)) throw new Error(`Duplicate id: ${item.id}`);
      if (seenPaths.has(item.target_asset_path)) throw new Error(`Duplicate target_asset_path: ${item.target_asset_path}`);

      // Verify strict topological DAG ordering for depends_on
      for (const dep of item.depends_on || []) {
        if (!seenIds.has(dep)) {
          dagViolations.push(`${item.id} depends_on '${dep}' which is missing or appears later`);
        }
      }

      // Verify emoji_key rules
      if (item.emoji_key !== null) {
        if (!/^[a-z0-9_]{2,32}$/.test(item.emoji_key)) {
          invalidEmojiKeys.push(item.emoji_key);
        }
        if (seenEmojiKeys.has(item.emoji_key)) throw new Error(`Duplicate emoji_key: ${item.emoji_key}`);
        seenEmojiKeys.add(item.emoji_key);
        if (Object.hasOwn(existingEmojis, item.emoji_key)) {
          emojiCollisions.push(item.emoji_key);
        }
      }

      // Verify disjoint S2 domains
      if (item.source_domain_id) {
        if (seenS2Domains.has(item.source_domain_id)) {
          throw new Error(`Duplicate S2 domain awakening for source_domain_id: ${item.source_domain_id}`);
        }
        seenS2Domains.add(item.source_domain_id);
      }

      // Verify style_references exist on disk inside _references/
      if (!Array.isArray(item.style_references) || item.style_references.length === 0) {
        throw new Error(`Item '${item.id}' must define at least one style_reference`);
      }
      if (checkStyleRefFilesOnDisk && referencesDir) {
        for (const refName of item.style_references) {
          const refPath = path.join(referencesDir, refName);
          if (!fs.existsSync(refPath)) {
            missingStyleRefs.push(`${item.id} -> ${refName}`);
          }
        }
      }

      // Verify identity_references are separated and either exist on disk OR are generated earlier in this pack
      for (const idRef of item.identity_references || []) {
        if (!idRef.startsWith('assets/')) {
          throw new Error(`Identity reference '${idRef}' on '${item.id}' must point to an asset path ('assets/...'), not a style ref`);
        }
        if (checkExistingIdentityRefsOnDisk) {
          const isGeneratedEarlier = seenPaths.has(idRef);
          const existsInRepo = fs.existsSync(path.join(BACKEND_ROOT, idRef));
          if (!isGeneratedEarlier && !existsInRepo) {
            missingIdentityRefs.push(`${item.id} -> ${idRef}`);
          }
        }
      }

      seenIds.add(item.id);
      seenPaths.add(item.target_asset_path);
    }
  }

  if (dagViolations.length > 0) {
    throw new Error(`DAG dependency violations (${dagViolations.length}): ${dagViolations.slice(0, 10).join('; ')}`);
  }
  if (invalidEmojiKeys.length > 0) {
    throw new Error(`Invalid emoji_keys (must match ^[a-z0-9_]{2,32}$): ${invalidEmojiKeys.join(', ')}`);
  }
  if (emojiCollisions.length > 0) {
    throw new Error(`Collisions with existing custom_emojis.json: ${emojiCollisions.join(', ')}`);
  }
  if (missingStyleRefs.length > 0) {
    throw new Error(`Missing style references on disk: ${missingStyleRefs.slice(0, 10).join(', ')}`);
  }
  if (missingIdentityRefs.length > 0) {
    throw new Error(`Missing identity references on disk/prior-DAG: ${missingIdentityRefs.slice(0, 10).join(', ')}`);
  }
  if (seenEmojiKeys.size !== EXPECTED_TOTAL_NEW_EMOJIS) {
    throw new Error(`Total new emoji_keys (${seenEmojiKeys.size}) !== expected (${EXPECTED_TOTAL_NEW_EMOJIS})`);
  }
  if (seenEmojiKeys.size > V31_40_EMOJI_VAULT_CAPACITY) {
    throw new Error(`New emoji_keys (${seenEmojiKeys.size}) exceed capacity (${V31_40_EMOJI_VAULT_CAPACITY})`);
  }
  if (seenS2Domains.size !== EXPECTED_TOTAL_S2_DOMAINS) {
    throw new Error(`Total disjoint S2 domains (${seenS2Domains.size}) !== expected (${EXPECTED_TOTAL_S2_DOMAINS})`);
  }

  return {
    totalBatches: batches.length,
    totalAssets: seenIds.size,
    totalEmojiKeys: seenEmojiKeys.size,
    vaultCapacity: V31_40_EMOJI_VAULT_CAPACITY,
    remainingVaultHeadroom: V31_40_EMOJI_VAULT_CAPACITY - seenEmojiKeys.size,
    totalS2Domains: seenS2Domains.size,
    missingHnBgsInBatch1: EXPECTED_MISSING_HN_BGS,
    duplicateIds: 0,
    duplicatePaths: 0,
    duplicateEmojiKeys: 0,
    existingEmojiCollisions: 0,
    invalidEmojiKeys: 0,
    dagViolations: 0,
  };
}

export function loadMasterRulesVerbatim() {
  if (!fs.existsSync(MASTER_RULES_PATH)) {
    throw new Error(`Authoritative master rules file missing: ${MASTER_RULES_PATH}`);
  }
  return fs.readFileSync(MASTER_RULES_PATH, 'utf8').trim();
}

export function buildProgressLedger(masterManifest, options = {}) {
  const timestamp = options.initializedAt || masterManifest.generated_at || new Date().toISOString();
  const assets = {};
  for (const item of masterManifest.items) {
    assets[item.id] = {
      batch: item.batch,
      version_tag: item.version_tag,
      id: item.id,
      target_asset_path: item.target_asset_path,
      depends_on: item.depends_on || [],
      status: 'pending',
      output_file: null,
      sha256: null,
      generated_at: null,
      reviewed_at: null,
      approved: false,
      attempts: 0,
      reviewer_note: '',
    };
  }
  const totalAssets = Object.keys(assets).length;
  return {
    version: '3.1-4.0',
    total_assets: totalAssets,
    total_emoji_keys: masterManifest.totalEmojiKeys,
    review_log_file: '_review_log.jsonl',
    initialized_at: timestamp,
    updated_at: timestamp,
    summary: {
      pending: totalAssets,
      generated_unreviewed: 0,
      approved: 0,
      rejected: 0,
    },
    assets,
  };
}

// =========================================================================
// CODEX EXECUTION INSTRUCTIONS (EMBEDDING MASTER RULES VERBATIM)
// =========================================================================
export function buildCodexExecutionInstructions(masterManifest, masterRulesVerbatim) {
  const batchTable = masterManifest.batches
    .map(
      (b) =>
        `| Batch ${String(b.batch).padStart(2, '0')} | Ver ${b.versionTag} | \`${b.slug}.json\` / \`.pdf\` | **${b.count}** | **${b.emoji_count}** | ${b.title_vi} |`,
    )
    .join('\n');

  const outputRoot = String(masterManifest.output_ai_gen_root || CODEX_OUTPUT_ROOT).replace(/[\\/]+$/, '');

  return `# SuMi Ver 3.1 → Ver 4.0 Master Art Prompt Pack — Codex Execution Instructions

**Target Workspace / Output Root:** \`${outputRoot}\\\`  
**Master Manifest:** \`_prompts/Master_Manifest_v3_1_to_4_0.json\` (**${masterManifest.totalAssets}** Assets • **${masterManifest.totalEmojiKeys} / ${masterManifest.vaultCapacity}** New Discord \`emoji_key\`s • **${masterManifest.totalS2Domains}** Disjoint S2 Domains • \`0\` Collisions)  
**Persistent Progress Ledger:** \`_progress_ledger.json\` (**${masterManifest.totalAssets}** entries indexed by \`id\`, with \`output_file\`, \`sha256\`, \`depends_on\`, \`attempts\`)  
**Append-Only Audit Trail:** \`_review_log.jsonl\` (one JSON line appended on every generation & every QA review)  
**References Folder:** \`_references/\` (100% self-contained clean style references + \`hn_medallion_ref_1..3\` + early-Kemonomimi ornate frame refs)

---

## A. 10 Versioned Batches Overview (Batch 01 → Batch 10)

| Batch | Ver | Pack Files (\`_prompts/\`) | Assets | New Emojis | Scope |
| :---: | :---: | :--- | :---: | :---: | :--- |
${batchTable}
| **TOTAL** | **3.1–4.0** | \`Master_Manifest_v3_1_to_4_0.json\` | **${masterManifest.totalAssets}** | **${masterManifest.totalEmojiKeys}** | **10 Versioned Batches • Fits inside ${masterManifest.vaultCapacity} Vault slots (+${masterManifest.remainingVaultHeadroom} headroom) • ${masterManifest.totalS2Domains}/101 S2 Domains** |

---

## B. Extended Ver 3.1–4.0 Canvas Specs (Supplementing Canonical Table Below)

| Extended Asset Kind | Master File Spec | Framing / Layout Target | Alpha & Backdrop | Discord Emoji |
| :--- | :--- | :--- | :--- | :--- |
| Hồn Nguyên Profile Background (\`bg_hon_nguyen_*\`) | WebP RGB \`1280 × 640\` | Wide 2:1 full-bleed atmospheric Xianxia sanctuary; soft breathing room left/center | Full-bleed RGB, \`0\` text, \`0\` characters/figures, \`0\` watermark | None (\`0\` emoji) |
| World Boss Battle Banner (\`wb_banner_*\`) | WebP RGB \`1280 × 420\` | Ultra-wide cinematic boss arena header banner for Embed / R2 Web Hub | Full-bleed RGB, \`0\` text, \`0\` UI bars, \`0\` characters | None (\`0\` emoji) |
| Celestial Sanctuary Showcase Theme (\`sanctuary_theme_*\`) | WebP RGB \`1000 × 520\` | Wide 5-Pet showcase backdrop with clean lower-35% terrace stage shelf | Full-bleed RGB, \`0\` text, \`0\` characters/pets | None (\`0\` emoji) |

---

## C. Ver 3.1–4.0 Faction Visual Identity Locks (Zero Cross-Contamination)

1. **Batch 03 — \`★ Long Tộc\` (5 HN + 15 PB Long Ấn):** Sculpted translucent jade/obsidian dragon horns + imperial dragon-scale couture + articulated draconic tail; **human ears ONLY (ZERO pointed Elf ears, ZERO fox/cat ears, ZERO angel wings)**. Strict 3-tier pose differentiation across \`Base / Chân Thần / Hồn Nguyên\`.
2. **Batch 06 — \`★ Ma Tộc • Pháp Luân Thích Nghi\` (5 HN + 15 PB Pháp Luân):** Sculpted curved Asura Demon horns + **mandatory signature ornate 8-spoke golden/obsidian Adaptive Dharma Wheel (Pháp Luân Thích Nghi)** tucked tightly behind shoulders; **human ears ONLY (ZERO pointed Elf ears, ZERO animal ears, ZERO angel wings)**.
3. **Batch 09 — \`★ Tinh Linh Thời Không\` (5 HN + 15 PB Tinh Quỹ):** Celestial star-chart silk sashes + sculpted antique bronze-gold 12-zodiac Armillary Sphere rings (\`Hỗn Thiên Nghi\`) tucked tightly behind shoulders; **human ears ONLY — STRICTLY ZERO feathered angel wings, ZERO bat wings, ZERO Elf ears, ZERO animal ears**.
4. **Batch 09 — 10 Thú Thần Hóa Hình (\`*_awakened\` & \`*_awakened_icon\`):** Inherit authentic species traits and palette from each Pure Beast \`assets/pets/<id>.webp\` with natural flattering portrait angle (**STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl**).
5. **Batches 04 / 07 / 09 — 101 Awakened S2 Domains (\`30 + 35 + 36 = 101\`):** Derive strictly from approved S1 \`assets/domains/<orig_id>.webp\`; preserve strict 3-tier structural split (**Linh Vực** = architecture/formation, **Thần Thức** = sigil/eye/mirror, **Thần Cảnh** = floating island diorama).

---

## D. Quick Resumable Progress Check (PowerShell — Batches 1..10)

\`\`\`powershell
$root = "${outputRoot}"
$ledger = Get-Content (Join-Path $root "_progress_ledger.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$entries = @($ledger.assets.PSObject.Properties | ForEach-Object { $_.Value })
1..10 | ForEach-Object {
  $b = $_
  $items = @($entries | Where-Object { $_.batch -eq $b })
  $approved = @($items | Where-Object {
    $_.status -eq "approved" -and (
      ((Test-Path (Join-Path $root $_.target_asset_path)) -and (Get-Item (Join-Path $root $_.target_asset_path)).Length -gt 10240) -or
      ((Test-Path ([System.IO.Path]::ChangeExtension((Join-Path $root $_.target_asset_path), ".png"))) -and (Get-Item ([System.IO.Path]::ChangeExtension((Join-Path $root $_.target_asset_path), ".png"))).Length -gt 10240)
    )
  }).Count
  $unrev = @($items | Where-Object { $_.status -eq "generated_unreviewed" }).Count
  $rej = @($items | Where-Object { $_.status -eq "rejected" }).Count
  $pend = @($items | Where-Object { $_.status -eq "pending" }).Count
  Write-Host ("Batch {0,2}: approved={1,3} | unreviewed={2,3} | rejected={3,2} | pending={4,3} / {5,3}" -f $b, $approved, $unrev, $rej, $pend, $items.Count)
}
Write-Host ("TOTAL LEDGER ENTRIES: {0}" -f $entries.Count)
\`\`\`

---

## E. AUTHORITATIVE MASTER RULES (EMBEDDED VERBATIM FROM \`sumi_codex_prompt_pdf_master_rules.md\`)

${masterRulesVerbatim}
`;
}

// =========================================================================
// HTML -> HEADLESS EDGE/CHROME PDF RENDERER (REUSING PROVEN VER 3.0 PIPELINE)
// =========================================================================
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(text) {
  let s = esc(text);
  const codeSpans = [];
  s = s.replace(/`([^`]+)`/g, (_, inner) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${inner}</code>`);
    return `\uE000CODE${idx}\uE001`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\uE000CODE(\d+)\uE001/g, (_, idx) => codeSpans[Number(idx)]);
  return s;
}

function renderMarkdownVerbatimToHtml(mdText) {
  const lines = String(mdText || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let inUl = false;
  let inOl = false;
  let inTable = false;
  let tableHeaderDone = false;

  const closeLists = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      html.push('</tbody></table>');
      inTable = false;
      tableHeaderDone = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed || trimmed === '---') {
      closeLists();
      closeTable();
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      closeLists();
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) {
        continue;
      }
      if (!inTable) {
        inTable = true;
        tableHeaderDone = false;
        html.push('<table class="rules-tbl"><thead><tr>');
        for (const c of cells) html.push(`<th>${renderInlineMarkdown(c)}</th>`);
        html.push('</tr></thead><tbody>');
        tableHeaderDone = true;
      } else {
        html.push('<tr>');
        for (const c of cells) html.push(`<td>${renderInlineMarkdown(c)}</td>`);
        html.push('</tr>');
      }
      continue;
    }

    closeTable();

    if (trimmed.startsWith('## ')) {
      closeLists();
      html.push(`<h3>${renderInlineMarkdown(trimmed.slice(3))}</h3>`);
    } else if (trimmed.startsWith('# ')) {
      closeLists();
      html.push(`<h2>${renderInlineMarkdown(trimmed.slice(2))}</h2>`);
    } else if (trimmed.startsWith('> ')) {
      closeLists();
      html.push(`<blockquote>${renderInlineMarkdown(trimmed.slice(2))}</blockquote>`);
    } else if (/^\d+\.\s+/.test(trimmed)) {
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push(`<li>${renderInlineMarkdown(trimmed.replace(/^\d+\.\s+/, ''))}</li>`);
    } else if (/^[-*]\s+/.test(trimmed)) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push(`<li>${renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ''))}</li>`);
    } else {
      closeLists();
      html.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
    }
  }

  closeLists();
  closeTable();
  return html.join('\n');
}

export function findHeadlessBrowserExecutable() {
  const candidates = [
    process.env.SUMI_PDF_BROWSER_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error('Headless Edge/Chrome executable not found.');
}

export function buildBatchHtml(manifest, masterRulesVerbatim) {
  const rulesHtml = renderMarkdownVerbatimToHtml(masterRulesVerbatim);

  const summaryRows = manifest.items
    .map(
      (it) => `<tr>
        <td class="c">${it.index}</td>
        <td><code>${esc(it.uid)}</code></td>
        <td><strong>${esc(it.name_vi)}</strong></td>
        <td>${esc(it.element)} • ${esc(it.rarity)}</td>
        <td>${it.emoji_key ? `<code>${esc(it.emoji_key)}</code>` : '<span class="muted">— (0)</span>'}</td>
        <td><code>${esc(it.target_asset_path)}</code></td>
        <td>${(it.depends_on || []).length ? `<code>${esc(it.depends_on.join(', '))}</code>` : '<span class="muted">root</span>'}</td>
        <td>${(it.identity_references || []).length ? `<code>${esc(it.identity_references.join(', '))}</code>` : '<span class="muted">[]</span>'}</td>
        <td><code>${esc((it.style_references || []).join(', '))}</code></td>
      </tr>`,
    )
    .join('');

  const cardsHtml = manifest.items
    .map(
      (it) => `<div class="card">
        <div class="title">#${it.index}. ${esc(it.name_vi)} <span class="badge">Ver ${esc(it.version_tag)}</span> <span class="badge">${esc(it.element)} • ${esc(it.rarity)}</span> <span class="badge badge-sub">${esc(it.sub_category)}</span></div>
        <div class="meta">
          <div><strong>ID / Emoji Key:</strong> <code>${esc(it.uid)}</code> ${it.emoji_key ? `(emoji: <code>${esc(it.emoji_key)}</code>)` : '(0 Discord emoji)'}</div>
          <div><strong>Target Asset Path:</strong> <code>${esc(it.target_asset_path)}</code></div>
          <div><strong>DAG Depends On:</strong> ${(it.depends_on || []).length ? `<code>${esc(it.depends_on.join(', '))}</code>` : '<span class="muted">[] (DAG root)</span>'}</div>
          <div><strong>Identity References:</strong> ${(it.identity_references || []).length ? `<code>${esc(it.identity_references.join(', '))}</code>` : '<span class="muted">[] (Brand-new / Stage 1)</span>'}</div>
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
  @page { size: A4; margin: 8.5mm 9.5mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Arial, sans-serif; background: #0c0910; color: #f5f1f2; margin: 0; font-size: 8.4px; line-height: 1.33; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hdr { background: linear-gradient(135deg, #2a0612 0%, #4c0519 52%, #1c1018 100%); border: 1.5px solid #d4af37; border-radius: 8px; padding: 9px 12px; margin-bottom: 7px; }
  .hdr h1 { margin: 0 0 3px 0; font-size: 13px; color: #fde68a; }
  .hdr p { margin: 0; color: #ffe4e6; font-size: 8.6px; }
  .rules { background: #160c14; border: 1px solid #be123c; border-radius: 7px; padding: 7px 10px; margin-bottom: 8px; font-size: 7.7px; }
  .rules h2 { margin: 0 0 4px 0; font-size: 9.8px; color: #fde68a; border-bottom: 1px solid rgba(212,175,55,0.35); padding-bottom: 2px; }
  .rules h3 { margin: 5px 0 2px 0; font-size: 8.6px; color: #fbbf24; }
  .rules p { margin: 2px 0; }
  .rules ul, .rules ol { margin: 2px 0 4px 0; padding-left: 15px; }
  .rules li { margin-bottom: 1.5px; }
  .rules blockquote { margin: 4px 0; padding: 4px 7px; background: #26101b; border-left: 3px solid #d4af37; color: #fef3c7; border-radius: 3px; }
  .rules-tbl { width: 100%; border-collapse: collapse; font-size: 7.2px; margin: 4px 0; background: #120910; }
  .rules-tbl th, .rules-tbl td { border: 1px solid #451a2b; padding: 2.2px 4px; text-align: left; }
  .rules-tbl th { background: #2c1220; color: #fde68a; }
  table.summary { width: 100%; border-collapse: collapse; font-size: 7.1px; background: #140c12; margin-bottom: 9px; table-layout: fixed; word-wrap: break-word; }
  table.summary th, table.summary td { border: 1px solid #451a2b; padding: 2.4px 3.5px; text-align: left; vertical-align: top; }
  table.summary th { background: #26101b; color: #fde68a; }
  .c { text-align: center; }
  .muted { color: #9ca3af; }
  .card { background: #170e15; border: 1px solid #881337; border-radius: 6px; padding: 5.5px 7.5px; margin-bottom: 5.5px; page-break-inside: avoid; }
  .title { font-weight: 700; font-size: 9.3px; color: #fde68a; margin-bottom: 2.5px; }
  .badge { font-size: 7px; padding: 1px 4px; border-radius: 3px; background: rgba(212,175,55,0.16); border: 1px solid #d4af37; color: #fef3c7; margin-left: 3px; }
  .badge-sub { background: rgba(225,29,72,0.16); border-color: #fb7185; color: #ffe4e6; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 1.8px 8px; font-size: 7.6px; color: #e2d8dc; margin-bottom: 2.5px; }
  .usage { font-size: 7.7px; color: #fcd34d; margin-bottom: 2.8px; }
  code { background: rgba(255,255,255,0.08); padding: 0.4px 2.8px; border-radius: 3px; color: #fecdd3; font-family: Consolas, monospace; font-size: 7.2px; }
  .p-box { background: #0a0609; border: 1px solid rgba(255,255,255,0.14); border-radius: 4px; padding: 4px 6px; font-family: Consolas, monospace; font-size: 7.4px; color: #f8fafc; margin-bottom: 2.8px; }
  .n-box { background: #280d16; border-left: 3px solid #f43f5e; border-radius: 3px; padding: 2.8px 5.5px; font-size: 7.3px; color: #fecdd3; }
</style></head><body>
  <div class="hdr">
    <h1>${esc(manifest.title_vi)}</h1>
    <p>Batch ${String(manifest.batch_number).padStart(2, '0')}/10 • Ver ${esc(manifest.version_tag)} (${manifest.total_assets} Assets • ${manifest.total_emoji_keys} New Discord Emojis) • 100% From-Scratch • Resumable Codex Root: <code>${esc(manifest.output_ai_gen_root)}</code></p>
  </div>
  <div class="rules">
    ${rulesHtml}
    <h3>Extended Ver 3.1–4.0 Wide Canvas Specs (BGs, Boss Banners, Sanctuary Themes)</h3>
    <table class="rules-tbl">
      <thead><tr><th>Extended Kind</th><th>Master Spec</th><th>Framing / Safety</th><th>Alpha &amp; Backdrop</th><th>Discord Emoji</th></tr></thead>
      <tbody>
        <tr><td>Hồn Nguyên Profile BG (<code>bg_hon_nguyen_*</code>)</td><td>WebP RGB <code>1280 × 640</code></td><td>2:1 landscape; soft left/center UI zone</td><td>Full-bleed RGB, 0 text/characters/watermarks</td><td>None (0 emoji)</td></tr>
        <tr><td>World Boss Banner (<code>wb_banner_*</code>)</td><td>WebP RGB <code>1280 × 420</code></td><td>Ultra-wide cinematic arena header</td><td>Full-bleed RGB, 0 text/UI/characters</td><td>None (0 emoji)</td></tr>
        <tr><td>Sanctuary 5-Pet Theme (<code>sanctuary_theme_*</code>)</td><td>WebP RGB <code>1000 × 520</code></td><td>Clean lower-35% foreground stage shelf</td><td>Full-bleed RGB, 0 text/characters/pets</td><td>None (0 emoji)</td></tr>
      </tbody>
    </table>
  </div>
  <table class="summary">
    <thead>
      <tr>
        <th style="width:3%">#</th>
        <th style="width:14%">ID</th>
        <th style="width:14%">Tên Tiếng Việt</th>
        <th style="width:9%">Hệ / Phẩm</th>
        <th style="width:12%">Emoji Key</th>
        <th style="width:15%">Target Path</th>
        <th style="width:10%">DAG Depends</th>
        <th style="width:12%">Identity Refs</th>
        <th style="width:11%">Style Refs</th>
      </tr>
    </thead>
    <tbody>${summaryRows}</tbody>
  </table>
  ${cardsHtml}
</body></html>`;
}

export async function renderHtmlToPdfBuffer(htmlContent, baseName) {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sumi-v31-40-pdf-'));
  const htmlPath = path.join(tempDir, `${baseName}.html`);
  const pdfPath = path.join(tempDir, `${baseName}.pdf`);
  const profileDir = path.join(tempDir, 'profile');
  try {
    await fs.promises.writeFile(htmlPath, htmlContent, 'utf8');
    await fs.promises.mkdir(profileDir, { recursive: true });
    execFileSync(
      findHeadlessBrowserExecutable(),
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        `--user-data-dir=${profileDir}`,
        '--no-pdf-header-footer',
        `--print-to-pdf=${pdfPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { stdio: 'pipe', timeout: 180_000 },
    );
    const buf = await fs.promises.readFile(pdfPath);
    if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error(`Missing %PDF- magic header for ${baseName}`);
    }
    return buf;
  } finally {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
  }
}

// =========================================================================
// CLEAN REFERENCES COPIER (MIRRORED TO PACK + CODEX ROOT)
// =========================================================================
async function copyAllReferencesInto(targetDirs, options = {}) {
  const {
    v30RefsDir = V30_REFERENCES_SOURCE_DIR,
    globalRefsDir = GLOBAL_REFS_SOURCE_DIR,
    framesSourceDir = FRAMES_SOURCE_DIR,
  } = options;

  const copiedFiles = new Set();
  const missingSources = [];

  for (const dir of targetDirs) {
    await fs.promises.mkdir(dir, { recursive: true });
  }

  async function copyOne(srcPath, targetName) {
    if (!fs.existsSync(srcPath)) {
      missingSources.push({ targetName, srcPath });
      return;
    }
    for (const dir of targetDirs) {
      await fs.promises.copyFile(srcPath, path.join(dir, targetName));
    }
    copiedFiles.add(targetName);
  }

  // 1. Copy clean references from Ver3_0_Mega_Art_Prompt_Pack/_references
  if (fs.existsSync(v30RefsDir)) {
    const entries = await fs.promises.readdir(v30RefsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      await copyOne(path.join(v30RefsDir, entry.name), entry.name);
    }
  } else {
    missingSources.push({ targetName: 'Ver3_0_Mega_Art_Prompt_Pack/_references', srcPath: v30RefsDir });
  }

  // 2. Ensure authoritative hn_medallion_ref_1..3 from ~/.gemini/config/references/
  for (const hnRef of HN_MEDALLION_REF_FILENAMES) {
    const primary = path.join(globalRefsDir, hnRef);
    const fallback = path.join(v30RefsDir, hnRef);
    await copyOne(fs.existsSync(primary) ? primary : fallback, hnRef);
  }

  // 3. Ensure authoritative ornate early-Kemonomimi frames from assets/frames/
  for (const frameRef of FRAME_REF_FILENAMES) {
    const primary = path.join(framesSourceDir, frameRef);
    const fallback = path.join(v30RefsDir, frameRef);
    await copyOne(fs.existsSync(primary) ? primary : fallback, frameRef);
  }

  return { copiedFiles: Array.from(copiedFiles).sort(), missingSources };
}

// =========================================================================
// MAIN EXPORTER
// =========================================================================
export async function exportV31To40MasterPromptPacks(options = {}) {
  const {
    packDir = OUTPUT_PACK_DIR,
    codexRootDir = CODEX_OUTPUT_ROOT,
    copyReferences = true,
    checkStyleRefFilesOnDisk = copyReferences,
    renderPdfs = true,
    preserveExistingCodexLedger = true,
    silent = false,
  } = options;

  const generatedAt = new Date().toISOString();
  const masterRulesVerbatim = loadMasterRulesVerbatim();
  const builtBatches = buildV31To40Batches();

  const codexPromptsDir = path.join(codexRootDir, '_prompts');
  const codexRefsDir = path.join(codexRootDir, '_references');
  const packRefsDir = path.join(packDir, '_references');

  await fs.promises.mkdir(packDir, { recursive: true });
  await fs.promises.mkdir(codexPromptsDir, { recursive: true });

  let refCopyReport = { copiedFiles: [], missingSources: [] };
  if (copyReferences) {
    refCopyReport = await copyAllReferencesInto([packRefsDir, codexRefsDir], options);
    if (refCopyReport.missingSources.length > 0) {
      throw new Error(
        `Missing reference source files: ${refCopyReport.missingSources.map((m) => `${m.targetName} (${m.srcPath})`).join(', ')}`,
      );
    }
  }

  const validation = validateV31To40Batches(builtBatches, {
    checkStyleRefFilesOnDisk,
    referencesDir: copyReferences ? codexRefsDir : null,
    checkExistingIdentityRefsOnDisk: true,
  });

  const exported = [];
  const allMasterItems = [];

  for (const b of builtBatches) {
    const emojiCount = b.items.filter((it) => it.emoji_key !== null).length;
    const manifest = {
      version: '3.1-4.0',
      version_tag: b.versionTag,
      batch_number: b.batchNumber,
      pack_name: b.slug,
      title_vi: b.title_vi,
      generated_at: generatedAt,
      total_assets: b.items.length,
      total_emoji_keys: emojiCount,
      references_dir: codexRefsDir,
      output_ai_gen_root: codexRootDir,
      vault_guilds: EMOJI_VAULT_GUILDS,
      items: b.items,
    };
    allMasterItems.push(...b.items);

    const jsonStr = `${JSON.stringify(manifest, null, 2)}\n`;
    const pdfBuf = renderPdfs ? await renderHtmlToPdfBuffer(buildBatchHtml(manifest, masterRulesVerbatim), b.slug) : null;

    for (const dir of [packDir, codexPromptsDir]) {
      await fs.promises.writeFile(path.join(dir, `${b.slug}.json`), jsonStr, 'utf8');
      if (pdfBuf) {
        await fs.promises.writeFile(path.join(dir, `${b.slug}.pdf`), pdfBuf);
      }
    }

    exported.push({
      batch: b.batchNumber,
      versionTag: b.versionTag,
      slug: b.slug,
      title_vi: b.title_vi,
      count: b.items.length,
      emoji_count: emojiCount,
      jsonBytes: Buffer.byteLength(jsonStr, 'utf8'),
      pdfBytes: pdfBuf ? pdfBuf.length : 0,
      pdfHeaderOk: pdfBuf ? pdfBuf.subarray(0, 5).toString('ascii') === '%PDF-' : false,
    });
  }

  const masterObj = {
    version: '3.1-4.0',
    pack_title: `SuMi Ver 3.1 → Ver 4.0 Master Art Prompt Pack (${validation.totalAssets} Assets / ${validation.totalEmojiKeys} New Emojis / 10 Versioned Batches)`,
    generated_at: generatedAt,
    output_ai_gen_root: codexRootDir,
    references_dir: codexRefsDir,
    master_rules_source: MASTER_RULES_PATH,
    vault_guilds: EMOJI_VAULT_GUILDS,
    ...validation,
    batches: exported,
    items: allMasterItems,
  };

  const masterPayload = `${JSON.stringify(masterObj, null, 2)}\n`;
  const instructionsMd = buildCodexExecutionInstructions(masterObj, masterRulesVerbatim);
  const ledgerPayload = `${JSON.stringify(buildProgressLedger(masterObj, { initializedAt: generatedAt }), null, 2)}\n`;

  for (const dir of [packDir, codexPromptsDir]) {
    await fs.promises.writeFile(path.join(dir, 'Master_Manifest_v3_1_to_4_0.json'), masterPayload, 'utf8');
    await fs.promises.writeFile(path.join(dir, 'Codex_Execution_Instructions.md'), instructionsMd, 'utf8');
    await fs.promises.writeFile(path.join(dir, 'sumi_codex_prompt_pdf_master_rules.md'), `${masterRulesVerbatim}\n`, 'utf8');
  }

  // Clean template ledger & review log placeholder in packDir
  const packLedgerPath = path.join(packDir, '_progress_ledger.json');
  const packReviewLogPath = path.join(packDir, '_review_log.jsonl');
  await fs.promises.writeFile(packLedgerPath, ledgerPayload, 'utf8');
  await fs.promises.writeFile(packReviewLogPath, '', 'utf8');

  // Persistent ledger & append-only review log in codexRootDir (preserve existing!)
  const codexLedgerPath = path.join(codexRootDir, '_progress_ledger.json');
  const codexReviewLogPath = path.join(codexRootDir, '_review_log.jsonl');
  let codexLedgerPreserved = false;
  if (preserveExistingCodexLedger && fs.existsSync(codexLedgerPath)) {
    codexLedgerPreserved = true;
  } else {
    await fs.promises.writeFile(codexLedgerPath, ledgerPayload, 'utf8');
  }
  let codexReviewLogPreserved = false;
  if (preserveExistingCodexLedger && fs.existsSync(codexReviewLogPath)) {
    codexReviewLogPreserved = true;
  } else {
    await fs.promises.writeFile(codexReviewLogPath, '', 'utf8');
  }

  const summary = {
    ok: true,
    validation,
    exported,
    packDir,
    codexRootDir,
    codexPromptsDir,
    codexRefsDir: copyReferences ? codexRefsDir : null,
    packLedgerPath,
    codexLedgerPath,
    codexReviewLogPath,
    codexLedgerPreserved,
    codexReviewLogPreserved,
    copiedReferenceCount: refCopyReport.copiedFiles.length,
    masterJsonBytes: Buffer.byteLength(masterPayload, 'utf8'),
    instructionsBytes: Buffer.byteLength(instructionsMd, 'utf8'),
    ledgerBytes: Buffer.byteLength(ledgerPayload, 'utf8'),
  };
  if (!silent) {
    console.log(JSON.stringify(summary, null, 2));
  }
  return summary;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase();
if (isCli) {
  exportV31To40MasterPromptPacks().catch((err) => {
    console.error('[generate_v3_1_to_4_0_master_prompts_pdf] FAILED:', err?.message || err);
    process.exit(1);
  });
}
