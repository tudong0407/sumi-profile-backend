/**
 * scripts/generate_v3_0_prompts_pdf.mjs
 *
 * Master Codex Art Prompt Pack Generator (6 Batch JSON + PDF Packs + Master_Manifest_482.json
 * + Resumable Multi-Account Codex_Execution_Instructions.md = 482 Assets / 298 New Discord emoji_keys)
 * for SuMi Ver 3.0 Mega Expansion:
 *  - Batch 1 (75):  5 Glowing-Red-Eyed Vampires × 6 (30) + 15 Huyết Vực Cứu Cực × 3 stages (45)  [30 emojis]
 *  - Batch 2 (225): 15 Gen-2 Humanoid Pets × 6 (90) + 45 Gen-2 Cứu Cực Relics × 3 stages (135)   [90 emojis]
 *  - Batch 3 (34):  34 Evolved Chân Thần Chiến Hồn (`<id>_evo.webp`) matching EQUIPMENT_BY_ID     [34 emojis]
 *  - Batch 4 (60):  30 New Unique Weapons + 30 Chân Thần Weapons (3 × 10 Elements)               [60 emojis]
 *  - Batch 5 (60):  30 Linh Vực (21U+9N) + 15 Thần Thức (11U+4N) + 15 Thần Cảnh (10U+5N)         [60 emojis]
 *  - Batch 6 (28):  24 Economy Mode Icons (/truytinh,/batdiep,/thuongdoan,/tulong) + 4 Realm 3.0B [24 emojis]
 *
 * Total: 482 assets, 298 unique new Discord emoji_keys (<= 735 freed vault capacity, 0 collisions).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { EQUIPMENT_BY_ID } from '../src/data/catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const CUSTOM_EMOJIS_PATH = path.join(BACKEND_ROOT, 'src', 'config', 'custom_emojis.json');

export const V30_FREED_VAULT_CAPACITY = 735;

export const OUTPUT_PACK_DIR = path.join(SCRATCH_ROOT, 'Ver3_0_Mega_Art_Prompt_Pack');
export const CODEX_OUTPUT_ROOT = 'D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_3_0_Mega';
export const STYLE_REFERENCES_SOURCE_DIR = path.join(SCRATCH_ROOT, 'Ver2_5_Expansion_Art_Prompt_Pack', 'style_references');
export const GLOBAL_HN_REFS_SOURCE_DIR = path.join(os.homedir(), '.gemini', 'config', 'references');
export const FRAMES_SOURCE_DIR = path.join(BACKEND_ROOT, 'assets', 'frames');
export const VAMPIRE_UPLOADS_SOURCE_DIR = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'brain',
  '6c4e030b-fb59-4575-8414-9779337f61d9',
  '.user_uploaded',
);

export const V30_VAMPIRE_REF_SOURCES = Object.freeze([
  Object.freeze({ target: 'vampire_ref_1_6657aa95.jpg', source: 'media_1797434991607_6657aa95.jpg', note: 'Image 1 — Snow-White Nun Veil + Bat Wings (Xích Hồng Đế Cơ)' }),
  Object.freeze({ target: 'vampire_ref_2_e4e2cf32.jpg', source: 'media_1797434998582_e4e2cf32.jpg', note: 'Image 2 — Jet-Black Hime-Cut + Star Earrings (Huyết Nguyệt Nữ Bá Tước)' }),
  Object.freeze({ target: 'vampire_ref_3_f6f88202.jpg', source: 'media_1797435002178_f6f88202.jpg', note: 'Image 3 — Dutch-Tilt -15° Over-Shoulder Bare-Clavicle (Ngân Huyết Nữ Vương)' }),
  Object.freeze({ target: 'vampire_ref_4_950d61c8.jpg', source: 'media_1797435005424_950d61c8.jpg', note: 'Image 4 — +20° Head-Tilt Double-Fang Playful Smirk (U Huyết Huyết Cơ)' }),
  Object.freeze({ target: 'vampire_ref_5_40b6a35f.jpg', source: 'media_1797435008427_40b6a35f.jpg', note: 'Image 5 — Macro Side-Crop Blood-Diamond Earrings & Rose-Lace Choker (Huyết Nguyệt Nữ Bá Tước)' }),
  Object.freeze({ target: 'vampire_ref_6_8b206331.jpg', source: 'media_1797435098497_8b206331.jpg', note: 'Image 6 — Platinum-Silver Wolf-Cut + Black Satin Halter & Gold Multi-Chain Lattice (Huyết Tổ Nữ Sơ)' }),
]);

export const V30_VAMPIRE_REF_FILENAMES = Object.freeze(V30_VAMPIRE_REF_SOURCES.map((r) => r.target));

export const V30_FRAME_REF_FILENAMES = Object.freeze([
  'frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png',
  'frame_bond_huyet_nguyet_thien_lang_nu.png',
]);

export const V30_EMOJI_VAULT_GUILDS = Object.freeze([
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

const STD_CANVAS_1254_WITH_EMOJI =
  '1254×1254 RGBA WebP (~0.76 max fill = 953px centered on pure #000000, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128KB)';
const STD_CANVAS_1254_NO_EMOJI =
  '1254×1254 RGBA WebP (~0.76 max fill = 953px centered on pure #000000, 4 corners alpha == 0 — web/card asset only, 0 Discord emoji)';
const MEDALLION_CANVAS_512 =
  '512×512 RGBA WebP (circular 3D frame-breaking medallion portrait, ~90–94% fill on pure #000000 exterior, 4 corners alpha == 0) + 128×128 Vault Emoji PNG (<128KB)';
const FRAME_CANVAS_1000 =
  '1000×1000 RGBA PNG (early-Kemonomimi ornate organic sculpted border ~13–17% band with flowing silk ribbons & hanging gem chains, ~70–72% empty transparent center alpha == 0, 0 outer haze, 4 corners alpha == 0)';
const REALM_OUTPOST_CANVAS =
  '1024×1024 RGBA WebP (~0.78 max fill centered isometric architectural outpost icon on pure #000000, 4 corners alpha == 0 — R2 web map asset, 0 Discord emoji)';

// =========================================================================
// COMMON STYLE & NEGATIVE LOCKS
// =========================================================================
const ISOLATED_RELIC_PREFIX =
  'FROM-SCRATCH AAA XIANXIA GAME ASSET ILLUSTRATION (Honkai: Star Rail / Genshin Impact / Onmyoji 2026 luminous cel-plus-painterly rendering, fine colored lineart matched to local hues, jewel-grade specular rim highlights, translucent crystal refraction, instant readability at 128x128 Discord icon scale). Single isolated centered object occupying ~74-76% max fill (~953px on 1254x1254 square canvas) over pure solid #000000 pitch-black background with >=12% completely empty pitch-black margin on all 4 sides (4 corners alpha == 0 after flood-cutout). Zero text, zero letters, zero numbers, zero watermark, zero card frame.';

const COMMON_HUMAN_LOCK =
  'Strictly 100% FEMALE full-body character (~74-76% fill / ~953px centered on 1254x1254 pure solid #000000 background, >=12% empty black margin all 4 sides, 4 corners alpha == 0). Anatomically harmonious slender human hands (fingers may naturally curve or be partially occluded by sleeves, chains, gowns, or props; strictly zero extra limbs, zero extra hands, zero mangled digits). Zero text, zero letters, zero watermark.';

const NEG_ITEM_COMMON =
  'text, letters, numbers, Chinese characters, watermark, signature, logo, human character, humanoid face, hands, fingers holding item, pedestal, square border, card frame, grey smog reaching canvas edges, blurry low-res, muddy alpha, cropped tip';

const NEG_HUYET_VUC_COMMON =
  'purple neon, violet neon, cyan neon, blue neon, magenta neon, cyberpunk glow, pastel pink haze, text, letters, numbers, watermark, human character, humanoid face, hands, square border, card frame, grey smog reaching canvas edges, cropped spire';

const NEG_FRAME_COMMON =
  'stiff plain double metal rail, generic flat double metallic ring, thin wire hoop, minimalist plain band, white glow haze, misty outer halo, grey matte fringe, background rectangle, character inside center hole, anime face, text, letters, numbers, watermark, cropped crown or ribbon, stretched oval';

const NEG_VAMPIRE_COMMON =
  'male, boy, red hair, crimson hair, scarlet hair, orange hair, burgundy full hair, long horizontal elf ears, giant elf ears, animal ears, fox ears, cat ears, wolf ears, furry ears, dull lifeless eyes, blue eyes, green eyes, yellow eyes, extra limbs, extra hands, mangled fingers, text, watermark, square border, grey smog edges, cropped feet or crown';

const NEG_VAMPIRE_MEDALLION =
  'male, boy, red hair, crimson hair, scarlet hair, long horizontal elf ears, giant elf ears, animal ears, fox ears, cat ears, dull eyes, blue eyes, green eyes, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border';

// =========================================================================
// BATCH 1 SPEC: 5 GLOWING-RED-EYED VAMPIRES + 15 HUYẾT VỰC CỨU CỰC (75)
// =========================================================================
const V30_VAMPIRE_LINES = [
  {
    id: 'huyet_to_nu_so_vampire',
    slug: 'nu_so',
    evoEmojiKey: 'huyet_to_nu_so_vampire_evo',
    hnEmojiKey: 'huyet_to_nu_so_vampire_hn',
    el: 'Hỗn Độn',
    domainElement: 'Thánh Vực',
    baseName: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng',
    evoName: 'Huyết Tổ - Nữ Sơ Chân Tổ Hoàng (Chân Thần)',
    hnName: '« Chân Tổ - Huyết Tổ Nữ Sơ Hoàng »',
    refImages: ['vampire_ref_6_8b206331.jpg'],
    hairSpec:
      'Platinum-Silver Porcelain White layered wolf-cut hair (#FFFFFF -> #DFE5F0) with whisper-fine moonlight strands framing her porcelain jaw (strictly matching vampire_ref_6_8b206331.jpg)',
    eyeSpec:
      'Self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang — piercing ruby-crimson vertical slit irises radiating a clear internal crimson glow against pale porcelain skin)',
    poseSpec:
      'low 3/4 +18° sovereign upward-camera tilt gazing down with cool aristocratic Progenitor authority, subtle twin white vampire fangs gleaming at parted lips',
    baseVisual:
      'sleek black silk-satin halter high-slit Gothic gown draped with layered burnished-gold multi-chain bodice lattice, sheer charcoal-mesh thigh stocking, elbow-length black leather opera gloves accented with sculpted gold cuff bracelets, delicate gold chain lightly draped across one gloved finger (strictly matching vampire_ref_6_8b206331.jpg)',
    evoVisual:
      'ascended True God Blood Progenitor wearing a sculpted obsidian-and-gold thorn halo crown floating behind her Platinum-Silver Porcelain White wolf-cut hair, billowing dark-satin sovereign train stitched with liquid-gold chains and floating ruby-seal rosary links, draped crimson-gold cathedral chains orbiting cleanly inside safe margin',
    hnVisual:
      'supreme Hồn Nguyên First Vampire Empress enthroned mid-air in haute Gothic-Xianxia black velvet and gold-chain ceremonial regalia, towering sculpted gold-and-blood-ruby Sovereign Chalice Crown, sweeping crimson-velvet cape lined with obsidian-gold filigree lattice and twin orbiting ancient Blood-Seal astrolabe rings',
    medallionPose:
      'tight head, neck & bare-collarbone bust at low 3/4 +18° sovereign tilt mirroring vampire_ref_6_8b206331.jpg, gloved fingertips gently brushing a golden chain beside her choker, Platinum-Silver Porcelain White wolf-cut strands overlapping the inner rim, sculpted Sovereign Progenitor crown spire breaking 12 o’clock',
    medallionCrest:
      'sculpted obsidian-gold thorny blood roses, delicate draped gold lattice chains & faceted ruby tear-drop clasps at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing wine-crimson silk ribbons sweeping dynamically beyond the border, sculpted thorny blood roses, delicate interlocking burnished-gold multi-chain garlands with suspended faceted ruby tear drops, and an ancient crimson Blood-Progenitor chalice-moon crest at 12 o’clock',
    huyetVuc: {
      domainName: '« Huyết Tổ - Chân Tổ Thánh Huyết Vực »',
      domainDesc:
        'Grand Gothic-Xianxia circular Blood-Progenitor Cathedral Sanctuary emblem carved from polished obsidian spires, a hovering glowing Blood-Crimson chalice altar at center, entwined with draped burnished-gold multi-chains and thorny blood-rose arches',
      senseName: '« Huyết Tổ - Hồng Mông Huyết Đồng Thức »',
      senseDesc:
        'Imperious Blood-Crimson sovereign slit-eye mind sigil encased in an obsidian Gothic rosace filigree mandala wrapped in gleaming burnished-gold lattice chains and ruby tear-drop pendants',
      realmName: '« Huyết Tổ - Sơ Nguyên Huyết Điện Cảnh »',
      realmDesc:
        'Floating miniature Gothic obsidian-and-gold Progenitor Blood Cathedral island suspended beneath a glowing crimson blood-moon arch and concentric burnished-gold chain rings',
    },
  },
  {
    id: 'huyet_nguyet_ba_tuoc_vampire',
    slug: 'ba_tuoc',
    evoEmojiKey: 'huyet_nguyet_ba_tuoc_vampire_evo',
    hnEmojiKey: 'huyet_nguyet_ba_tuoc_vampire_hn',
    el: 'Ám',
    domainElement: 'Minh Vực',
    baseName: 'Huyết Nguyệt - Vĩnh Dạ Nữ Bá Tước',
    evoName: 'Huyết Nguyệt - Vĩnh Dạ Nữ Bá Tước (Chân Thần)',
    hnName: '« Vĩnh Dạ - Huyết Nguyệt Nữ Bá Tước »',
    refImages: ['vampire_ref_2_e4e2cf32.jpg', 'vampire_ref_5_40b6a35f.jpg'],
    hairSpec:
      'Glossy Lacquer Jet-Black straight royal Hime-cut hair (#06060A -> #181824) with razor-clean blunt bangs and cheek-skimming sidelocks (strictly matching vampire_ref_2_e4e2cf32.jpg and vampire_ref_5_40b6a35f.jpg)',
    eyeSpec:
      'Self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang — faceted blood-diamond crimson slit eyes shining like cut rubies in nocturnal shadow)',
    poseSpec:
      'aristocratic nocturnal Countess poise with subtle knowing double-fang smirk and commanding side-glance',
    baseVisual:
      'opulent black rose-lace choker clasped with a faceted blood-diamond centerpiece, gold-bezel hanging blood-diamond earrings, structured obsidian velvet corset ballgown with crimson silk lining, sheer black lace sleeves and floating blood-moon filigree brooch (matching vampire_ref_2_e4e2cf32.jpg & vampire_ref_5_40b6a35f.jpg)',
    evoVisual:
      'ascended True God Eternal-Night Countess crowned with an asymmetric obsidian-silver blood-moon crescent tiara, dramatic tiered velvet-and-black-lace nocturnal mantle edged with gold-mounted blood-diamonds and orbiting crimson eclipse crescents',
    hnVisual:
      'supreme Hồn Nguyên Crimson-Moon Arch-Countess floating before an ornate Gothic rose-window blood-eclipse halo, grand high-collared jet-black brocade and blood-velvet sovereign gown draped in gilded rose-thorn chains and faceted ruby prism drops',
    medallionPose:
      'dramatic asymmetrical macro side-crop icon pose directly inspired by vampire_ref_5_40b6a35f.jpg — gleaming faceted blood-diamond earring dangling from her short 35-degree pointed Vampire ear, black rose-lace choker with blood-diamond center, razor-crisp Glossy Lacquer Jet-Black Hime-cut bangs framing luminous crimson slit eyes and delicate twin vampire fangs',
    medallionCrest:
      'sculpted black-lace rose reliefs, sharp faceted blood-diamond clasps & burnished gold crescent-moon chains at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing wine-crimson velvet ribbons & black-lace vine scrollwork breaking the circular edge, lush dark blood roses, faceted blood-diamond drop chains hanging at 9 & 3 o’clock, and a glowing crimson Blood-Moon Countess diadem at 12 o’clock',
    huyetVuc: {
      domainName: '« Huyết Nguyệt - Vĩnh Dạ Minh Huyết Vực »',
      domainDesc:
        'Circular nocturnal obsidian Gothic rose-window sanctuary cradling a glowing crimson blood-eclipse moon, bound by thorny black-iron vines, burnished-gold chains and faceted blood-diamond pillars',
      senseName: '« Huyết Nguyệt - Huyết Toản Nhiếp Hồn Thức »',
      senseDesc:
        'Faceted blood-diamond crimson psychic crest ringed by interlocking obsidian crescent blades, delicate black-lace gold-chain loops and glowing scarlet soul-motes',
      realmName: '« Huyết Nguyệt - Vĩnh Dạ Bá Tước Bảo Cảnh »',
      realmDesc:
        'Miniature nocturnal Gothic obsidian castle spire perched over a mirror-still crimson blood lake beneath a giant glowing blood-crimson full moon wrapped in gold chains',
    },
  },
  {
    id: 'ngan_huyet_thanh_vuong_vampire',
    slug: 'thanh_vuong',
    evoEmojiKey: 'ngan_huyet_thanh_vuong_vamp_evo',
    hnEmojiKey: 'ngan_huyet_thanh_vuong_vamp_hn',
    el: 'Lôi',
    domainElement: 'Kiếm Vực',
    baseName: 'Ngân Huyết - Đoạn Mạch Nữ Vương',
    evoName: 'Ngân Huyết - Đoạn Mạch Nữ Vương (Chân Thần)',
    hnName: '« Đoạn Mạch - Ngân Huyết Thánh Vương »',
    refImages: ['vampire_ref_3_f6f88202.jpg'],
    hairSpec:
      'Obsidian-Black high side-ponytail hair laced with cold silver and crimson streaks (#0B080D) sweeping dynamically over one bare shoulder (strictly matching vampire_ref_3_f6f88202.jpg)',
    eyeSpec:
      'Self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang — razor-sharp vermilion-crimson eclipse slit eyes radiating lethal lightning-blood intensity)',
    poseSpec:
      'dynamic Dutch-tilt -15° over-shoulder bare-clavicle sovereign glance with fierce confident half-smile showing crisp white fangs (matching vampire_ref_3_f6f88202.jpg)',
    baseVisual:
      'crimson 4-point star drop earrings, sculpted black lace ribbon choker with gold-mounted ruby pendant resting above bare collarbone, razor-tailored obsidian-and-cold-silver duelist Vampire corset coat with metallic crimson blade-edging and glowing ruby-veined rapier-sabre aura',
    evoVisual:
      'ascended True God Blood-Vein Sword Queen wearing a forged cold-silver and crimson star-spike crown, flanked by six floating obsidian-gold blood-lightning spirit rapiers arranged cleanly in a crescent fan behind her shoulders',
    hnVisual:
      'supreme Hồn Nguyên Silver-Blood Sovereign Queen clad in sculpted obsidian-platinum martial Gothic couture with crimson satin mantle, towering four-pointed crimson star-blade halo and orbiting gold-chained blood-swords',
    medallionPose:
      'iconic Dutch-tilt -15° over-shoulder bare-clavicle close-up directly honoring vampire_ref_3_f6f88202.jpg — crimson 4-point star earring catching rim-light below her short 35-degree pointed Vampire ear, black lace choker & ruby pendant, Obsidian-Black hair with cold silver & crimson streaks sweeping across the inner bezel',
    medallionCrest:
      'sculpted 4-point crimson star crests, crossed obsidian-gold rapier hilts & taut burnished-gold chains at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing wine-crimson silk battle-ribbons breaking outward, thorny obsidian-silver sword-vines, crimson 4-point star pendants on delicate burnished-gold chains, and crossed Gothic Blood-Queen rapier crown crest at 12 o’clock',
    huyetVuc: {
      domainName: '« Ngân Huyết - Đoạn Mạch Huyết Kiếm Vực »',
      domainDesc:
        'Circular Gothic obsidian Sword-Sanctuary emblem ringed by twelve floating crimson-edged dark-gold execution blades linked by taut burnished-gold chains around a blazing blood-crimson 4-point star core',
      senseName: '« Ngân Huyết - Đoạn Mạch Kiếm Đồng Thức »',
      senseDesc:
        'Sharp crimson 4-point star ocular sword-sigil radiating crimson-gold vein arcs inside an obsidian blade-ring locked with burnished-gold chains',
      realmName: '« Ngân Huyết - Huyết Kiếm Thánh Điện Cảnh »',
      realmDesc:
        'Colossal floating obsidian sword-throne shrine pierced by monumental blood-crimson greatswords and draped in swaying burnished-gold chains under a red eclipse',
    },
  },
  {
    id: 'xich_hong_cong_chua_vampire',
    slug: 'cong_chua',
    evoEmojiKey: 'xich_hong_cong_chua_vampire_evo',
    hnEmojiKey: 'xich_hong_cong_chua_vampire_hn',
    el: 'Hỏa',
    domainElement: 'Trận Vực',
    baseName: 'Xích Hồng - Tinh Huyết Đế Cơ',
    evoName: 'Xích Hồng - Tinh Huyết Đế Cơ (Chân Thần)',
    hnName: '« Tinh Huyết - Xích Hồng Đế Cơ »',
    refImages: ['vampire_ref_1_6657aa95.jpg'],
    hairSpec:
      'Moonlit Snow-White outer hair with a deep blood-wine underlayer (#F8FAFF outer snow-white cascades with concealed dark wine inner locks) under a Gothic black Nun veil & sculpted bat-wing hair ornaments (strictly matching vampire_ref_1_6657aa95.jpg)',
    eyeSpec:
      'Self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang — hypnotic triple-ring concentric crimson eyes glowing warmly beneath blunt snow-white bangs)',
    poseSpec:
      'alluring ethereal upward gaze under blunt bangs, head gently tilted, slender fingers with crimson-lacquered nails poised delicately near her silver Gothic cross pendant (matching vampire_ref_1_6657aa95.jpg)',
    baseVisual:
      'sleek form-fitting black satin Gothic Nun-Empress habit with white-trimmed wimple, crisp black veil adorned with twin crimson-rimmed miniature bat-wing hair ornaments and small dark bat wings fanning behind her shoulders, silver Gothic cross necklace and thigh-slit garter hem (strictly honoring vampire_ref_1_6657aa95.jpg)',
    evoVisual:
      'ascended True God Crimson-Blood Princess wearing a sculpted gold-and-obsidian thorny nun-coronet over her black veil, expanded gilded crimson-membrane bat-wing cathedral halo and hovering sacred blood-ruby ritual censer seals',
    hnVisual:
      'supreme Hồn Nguyên Sacred-Blood Imperial Princess floating in regal black-satin and gold-embroidered Gothic cathedral vestments, majestic ornate obsidian-gold bat-wing tiara breaking upward above her flowing veil and blazing blood-crimson hexagram ritual halo',
    medallionPose:
      'alluring upward close-up bust directly honoring vampire_ref_1_6657aa95.jpg — Moonlit Snow-White blunt bangs with dark blood-wine inner shadow framing Self-Luminous Triple-Ring Concentric Crimson Eyes beneath her Gothic black Nun veil, twin sculpted crimson-edged bat-wing ornaments dramatically breaking the circular medallion rim at 10 o’clock and 2 o’clock',
    medallionCrest:
      'sculpted gothic bat-wing filigree, thorny crimson sanctuary roses & hanging burnished-gold cross-ruby chains at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing wine-crimson ceremonial ribbons & sheer black veil drapery breaking border edges, sculpted crimson-edged bat wings clasping 10h/2h, thorny blood roses and delicate gold chains with faceted ruby tear drops below a Gothic Nun-Crown keystone at 12 o’clock',
    huyetVuc: {
      domainName: '« Xích Hồng - Tinh Huyết Thánh Trận Vực »',
      domainDesc:
        'Intricate circular obsidian-and-burnished-gold Blood-Cathedral hexagram ritual array framed by sculpted crimson bat-wing arches, thorny blood roses and glowing blood-crimson altar candles',
      senseName: '« Xích Hồng - Tam Hoàn Huyết Ấn Thức »',
      senseDesc:
        'Hypnotic triple-ring concentric blood-crimson sacred eye emblem framed by twin obsidian bat wings and draped burnished-gold chain rosaries',
      realmName: '« Xích Hồng - Tinh Huyết Tu Viện Cảnh »',
      realmDesc:
        'Floating Gothic obsidian blood-abbey cathedral crowned with crimson stained-glass arches, bat-wing gargoyle spires and circling burnished-gold ritual chains',
    },
  },
  {
    id: 'u_huyet_co_nuong_vampire',
    slug: 'co_nuong',
    evoEmojiKey: 'u_huyet_co_nuong_vampire_evo',
    hnEmojiKey: 'u_huyet_co_nuong_vampire_hn',
    el: 'Hư Không',
    domainElement: 'Huyễn Vực',
    baseName: 'U Huyết - Bỉ Ngạn Huyết Cơ',
    evoName: 'U Huyết - Bỉ Ngạn Huyết Cơ (Chân Thần)',
    hnName: '« Bỉ Ngạn - U Huyết Thần Cơ »',
    refImages: ['vampire_ref_4_950d61c8.jpg'],
    hairSpec:
      'Dark Midnight-Wine Black Victorian cascading curls (#16050B -> #520B20) adorned with sculpted obsidian-crimson spider-lily and butterfly hairpins (strictly matching vampire_ref_4_950d61c8.jpg)',
    eyeSpec:
      'Self-luminous glowing crimson-red eyes (Mắt Đỏ Phát Quang — enchanting pomegranate-crimson star-sparkle eyes shimmering with mischievous allure)',
    poseSpec:
      '+20° playful head-tilt double-fang teasing smirk, rosy translucent blush on porcelain cheeks, gazing directly at viewer with hypnotic charm (matching vampire_ref_4_950d61c8.jpg)',
    baseVisual:
      'delicate black rose-lace Gothic choker, antique gold chain necklace with cabochon blood-ruby pendant, fitted black rose-brocade Victorian bodice & layered lace-trimmed Gothic-Xianxia skirt accented with floating glowing crimson spider-lily petals (matching vampire_ref_4_950d61c8.jpg)',
    evoVisual:
      'ascended True God Spider-Lily Blood Maiden crowned with a sculpted obsidian-gold butterfly-and-higanbana diadem, drifting ribbon of luminous blood-crimson spider-lilies and delicate ruby-glass illusion mirrors orbiting behind her curls',
    hnVisual:
      'supreme Hồn Nguyên Higanbana Blood Phantasm Goddess floating amidst an ornate gilded obsidian spider-lily bower halo, opulent midnight-black velvet and crimson-lace sovereign Victorian-Xianxia ballgown draped in burnished-gold butterfly chains',
    medallionPose:
      'enchanting +20° head-tilt close-up portrait directly honoring vampire_ref_4_950d61c8.jpg — playful double-fang smirk, glowing pomegranate-red star-sparkle eyes, short 35-degree pointed Vampire ears with crimson star studs, black lace choker & gold ruby necklace, Dark Midnight-Wine Black Victorian curls & crimson butterfly pin overlapping inner rim',
    medallionCrest:
      'sculpted crimson spider-lily blooms (Bỉ Ngạn Hoa), obsidian-gold butterfly clasps & ruby tear-drop chains at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing wine-crimson silk ribbons & twisting spider-lily tendrils breaking the border, sculpted blooming crimson higanbana & thorny blood roses, delicate burnished-gold chains holding faceted ruby drops, and an obsidian-gold Blood Butterfly crest at 12 o’clock',
    huyetVuc: {
      domainName: '« U Huyết - Bỉ Ngạn Huyễn Huyết Vực »',
      domainDesc:
        'Circular obsidian illusion-mirror Blood Sanctuary overgrown with luminous blood-crimson spider-lilies (Bỉ Ngạn Hoa), sculpted obsidian butterflies and suspended burnished-gold memory chains',
      senseName: '« U Huyết - Bỉ Ngạn Mị Huyễn Thức »',
      senseDesc:
        'Enchanting pomegranate-crimson star-sparkle mind-butterfly sigil encircled by thorny obsidian spider-lily petals and gleaming burnished-gold chain loops',
      realmName: '« U Huyết - Bỉ Ngạn Huyết Hoa Cảnh »',
      realmDesc:
        'Ethereal floating obsidian pavilion island carpeted in glowing blood-crimson spider-lilies beneath a red-lit Gothic archway bound in delicate burnished-gold chains',
    },
  },
];

// =========================================================================
// BATCH 2 SPEC: 15 GEN-2 HUMANOID PETS (5 ANGEL + 5 ELF + 5 KEMO) + 45 RELICS (225)
// =========================================================================
const V30_GEN2_PETS = [
  // ---- 5 ANGEL GEN-2 (Kim, Mộc, Thủy, Hỏa, Hỗn Độn) ----
  {
    id: 'canh_kim_than_su_angel',
    slug: 'canh_kim_angel',
    group: 'Angel',
    el: 'Kim',
    baseName: 'Canh Kim - Thánh Kiếm Thiên Sứ',
    evoName: 'Canh Kim - Thánh Kiếm Thiên Sứ (Chân Thần)',
    hnName: '« Thánh Kiếm - Canh Kim Đế Sứ »',
    speciesNote:
      '100% FEMALE sacred radiant Gilded-Sword Seraph Angel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears) and twin symmetrical snow-platinum & burnished-gold blade-feathered angel wings',
    baseVisual:
      'crisp molten-gold eyes with righteous Valkyrie poise, sleek platinum-blonde hair tied in a celestial ribbon, ivory-and-mirror-platinum sacred armor silks accented with golden sword-wing filigree and hovering pale-gold blade halo',
    evoVisual:
      'tall sculpted champagne-gold Seraph sword-crown, double-layered razor-crisp platinum-gold feathered angel wings, ring of six luminous sacred golden spirit blades orbiting behind her shoulders',
    hnVisual:
      'Supreme Celestial Sword-Seraph Empress clad in cathedral-white and liquid-gold imperial armor vestments, towering radiant multi-wing sacred sanctuary pinions and grand octagonal gilded halo of judgment swords',
    medallionVibe:
      'radiant noble Seraph Sword-Angel poise at natural eye-level portrait angle with calm majestic confidence (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    medallionCrest:
      'sculpted miniature golden sword-hilts, platinum seraph wing-tips & pale-diamond compass jewels at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing white-gold silk sanctuary ribbons breaking the circular rim, sculpted platinum sword-feathers, ivory-gold celadon roses, and delicate champagne-gold chains holding diamond tear drops below a Sacred Sword-Wing Halo crest at 12 o’clock',
    sig: {
      wName: '« Canh Kim Thánh Kiếm Thiên Sứ Kiếm »', wDesc: 'Radiant mirror-platinum and liquid-gold Seraph Greatsword featuring swept angel-wing crossguard and diamond-bright celestial blade',
      gName: '« Canh Kim Thánh Dực Bạch Kim Châu »', gDesc: 'Octagonal faceted pure white-gold diamond heart nestled inside interlocking platinum sword-feather clasps',
      sName: '« Canh Kim Thánh Kiếm Thiên Sứ Hồn »', sDesc: 'Luminous platinum-gold winged celestial sword crest radiant inside a sculpted sacred sanctuary ring',
    },
  },
  {
    id: 'thanh_moc_sinh_menh_angel',
    slug: 'thanh_moc_angel',
    group: 'Angel',
    el: 'Mộc',
    baseName: 'Thanh Mộc - Sinh Mệnh Thiên Sứ',
    evoName: 'Thanh Mộc - Sinh Mệnh Thiên Sứ (Chân Thần)',
    hnName: '« Sinh Mệnh - Thanh Mộc Thánh Hậu »',
    speciesNote:
      '100% FEMALE serene sacred World-Life Seraph Angel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears) and twin symmetrical luminous ivory-and-emerald feathered angel wings woven with golden olive-blossom vines',
    baseVisual:
      'warm compassionate emerald-gold eyes and gentle healing smile, flowing honey-ivory hair braided with tiny white-jade blossoms, layered celadon-ivory flowing Seraph robes trimmed in spun gold',
    evoVisual:
      'sculpted golden botanical-lily Seraph diadem, radiant emerald-tipped white-gold multi-layered angel wings glowing with drifting spring life-pollen and hovering sacred World-Seed halo',
    hnVisual:
      'Supreme Celestial Goddess of Life clad in cathedral-ivory, spring-emerald & champagne-gold sanctuary vestments, expansive radiant sun-and-leaf feathered angel wings and blooming golden Eden halo',
    medallionVibe:
      'warm pure compassionate Life-Angel grace with gentle luminous smile at natural eye-level portrait angle (human ears ONLY — ZERO scowl, ZERO pointed Elf ears, ZERO animal ears)',
    medallionCrest:
      'sculpted ivory-emerald Eden blossoms, golden olive-wing fronds & cabochon spring-emerald compass jewels at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing celadon-and-gold silk ribbons breaking border edges, sculpted blooming white lilies and living emerald vines, delicate gold dewdrop chains and a radiant Sacred Eden Wing Crown at 12 o’clock',
    sig: {
      wName: '« Thanh Mộc Sinh Mệnh Thánh Trượng »', wDesc: 'Carved ivory-gold botanical Seraph Scepter crowned by twin gilded angel wings cradling a blooming luminous emerald World-Seed',
      gName: '« Thanh Mộc Vạn Sinh Bảo Ngọc »', gDesc: 'Translucent teardrop spring-emerald Life-Crystal embraced by sculpted white-gold feathered wings and tiny pearl lilies',
      sName: '« Thanh Mộc Sinh Mệnh Thánh Hồn »', sDesc: 'Radiant emerald-and-ivory feathered angel wing crest encircling a glowing golden Tree-of-Life chalice emblem',
    },
  },
  {
    id: 'hai_trieu_thien_su_angel',
    slug: 'hai_trieu_angel',
    group: 'Angel',
    el: 'Thủy',
    baseName: 'Hải Triều - Ngân Hà Thiên Sứ',
    evoName: 'Hải Triều - Ngân Hà Thiên Sứ (Chân Thần)',
    hnName: '« Ngân Hà - Hải Triều Thần Sứ »',
    speciesNote:
      '100% FEMALE ethereal Celestial-Ocean Seraph Angel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears) and twin symmetrical opalescent pearl-white & sapphire-azure feathered angel wings shimmering with liquid starlight',
    baseVisual:
      'serene luminous aquamarine-sapphire eyes, cascading silver-aqua wavy hair woven with sea-pearls, translucent pearl-ivory and ocean-sapphire celestial robes draped with shimmering star-tide silk sashes',
    evoVisual:
      'sculpted silver-sapphire tidal-crescent Seraph tiara, expanded multi-layered azure-pearl angel wings trailing crisp liquid-crystal tidal ribbons and a rotating golden-silver Star-Ocean astrolabe halo',
    hnVisual:
      'Supreme Astral-Tide Seraph Empress floating in cathedral-pearl, deep-sapphire and liquid-silver celestial vestments, expansive luminous starlight-water feathered wings and grand concentric Milky-Way halo',
    medallionVibe:
      'serene ethereal Astral-Ocean Angel elegance with poised tranquil luminosity at eye-level portrait angle (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    medallionCrest:
      'sculpted sea-pearl shells, opalescent sapphire wing-tips & faceted aquamarine compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing translucent sapphire-and-pearl silk ribbons breaking the circular rim, sculpted tidal wave-feathers, silver sea-lotus blooms, delicate pearl-and-aquamarine drop chains and a Star-Tide Seraph Crown at 12 o’clock',
    sig: {
      wName: '« Hải Triều Ngân Hà Thánh Thương »', wDesc: 'Graceful silver-pearl and glowing sapphire Celestial-Tide Trident-Lance flanked by sculpted opalescent angel wings',
      gName: '« Hải Triều Tinh Hải Trân Châu »', gDesc: 'Luminous abyssal-aquamarine Star-Ocean Pearl suspended inside twin curving silver-gold feathered wings and tidal rings',
      sName: '« Hải Triều Ngân Hà Thiên Sứ Hồn »', sDesc: 'Shimmering sapphire-and-pearl feathered seraph wing halo enclosing a radiant swirling silver tidal star emblem',
    },
  },
  {
    id: 'thien_hoa_chuc_phuc_angel',
    slug: 'thien_hoa_angel',
    group: 'Angel',
    el: 'Hỏa',
    baseName: 'Thiên Hỏa - Xích Dực Thiên Sứ',
    evoName: 'Thiên Hỏa - Xích Dực Thiên Sứ (Chân Thần)',
    hnName: '« Xích Dực - Thiên Hỏa Thánh Hoàng »',
    speciesNote:
      '100% FEMALE blazing Dawn-Flame Seraph Angel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears) and twin symmetrical sunlit ivory-gold & vermilion-amber fire-feathered angel wings',
    baseVisual:
      'bright radiant solar-amber eyes with noble fearless warmth, flowing golden-apricot hair tipped with sunfire glow, ivory-gold and vermilion-crimson sacred Seraph robes etched with gilded sun-rays',
    evoVisual:
      'forged molten-gold solar-flame Seraph coronet, dazzling multi-layered crimson-and-gold sunlit feathered wings radiating clean dawn-corona arcs and a floating golden sun-wheel halo',
    hnVisual:
      'Supreme Solar-Flame Seraph Sovereign clad in imperial white-gold and blazing vermilion-silk cathedral regalia, grand radiant six-plume sunfire angel wings and monumental solar-corona halo',
    medallionVibe:
      'noble incandescent Dawn-Flame Seraph radiance with fearless charismatic warmth at natural portrait angle (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    medallionCrest:
      'sculpted molten-gold sun-flares, vermilion feathered wing-tips & faceted solar-ruby compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing dawn-vermilion and spun-gold silk ribbons breaking border edges, sculpted sunlit laurel-roses and blazing gilded wing-plumes, delicate gold chains with faceted amber-ruby drops and a Solar-Flame Seraph Crown at 12 o’clock',
    sig: {
      wName: '« Thiên Hỏa Xích Dực Thánh Cung »', wDesc: 'Resplendent forged white-gold and sunlit-vermilion Seraph Solar Longbow shaped like twin unfurled fire-angel wings notched with a crystal dawn arrow',
      gName: '« Thiên Hỏa Chúc Phúc Thái Dương Ngọc »', gDesc: 'Faceted blazing amber-ruby Dawn Sunstone cradled cleanly inside golden flame-tipped angel wings',
      sName: '« Thiên Hỏa Xích Dực Thiên Sứ Hồn »', sDesc: 'Incandescent crimson-and-gold symmetrical fire-seraph wings framing a radiant sacred solar-flame seal',
    },
  },
  {
    id: 'hon_don_so_nguyen_angel',
    slug: 'hon_don_angel',
    group: 'Angel',
    el: 'Hỗn Độn',
    baseName: 'Hỗn Độn - Sơ Nguyên Thiên Sứ',
    evoName: 'Hỗn Độn - Sơ Nguyên Thiên Sứ (Chân Thần)',
    hnName: '« Sơ Nguyên - Hỗn Độn Sáng Thế Sứ »',
    speciesNote:
      '100% FEMALE transcendent Genesis-Chaos Archangel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears) and twin symmetrical iridescent pearlescent-obsidian & liquid-gold cosmic-feathered angel wings',
    baseVisual:
      'mesmerizing heterochromic champagne-gold and starlight-amethyst eyes, waist-length iridescent silver-white hair with prism sheen, transcendent ivory-obsidian and liquid-gold Genesis Seraph gown ringed by delicate floating gold astrolabe arcs',
    evoVisual:
      'forged liquid-gold Genesis armillary crown, radiant multi-layered prism-feathered angel wings merging obsidian-starlight and pure cathedral gold, hovering twin primordial Taiji-Star rings',
    hnVisual:
      'Supreme Primordial Genesis Seraph Sovereign floating in transcendent white-gold, starlight-obsidian and prism-crystal ceremonial vestments, expansive cosmic-feathered multi-wings and majestic Creation astrolabe halo',
    medallionVibe:
      'transcendent serene Genesis Archangel majesty radiating primordial cosmic sovereignty (human ears ONLY — ZERO pointed Elf ears, ZERO animal ears)',
    medallionCrest:
      'sculpted primordial armillary arcs, dual gold-and-obsidian wing-tips & iridescent opal-diamond compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing iridescent champagne-gold and starry midnight-silk ribbons breaking the border, sculpted celestial lilies and feathered genesis scrollwork, delicate gold astrolabe chains holding prism crystal drops and a Primordial Creation Crown at 12 o’clock',
    sig: {
      wName: '« Hỗn Độn Sơ Nguyên Sáng Thế Quyền Trượng »', wDesc: 'Transcendent liquid-gold and starlight-obsidian Genesis Archangel Halberd-Scepter uniting twin feathered prism wings around a miniature primordial chaos orb',
      gName: '« Hỗn Độn Sơ Nguyên Thiên Tâm Châu »', gDesc: 'Iridescent swirling primordial gold-and-nebula Genesis Core nested inside interlocking liquid-gold seraph wings',
      sName: '« Hỗn Độn Sơ Nguyên Thiên Sứ Hồn »', sDesc: 'Majestic dual-tone gold and cosmic-obsidian seraph wing halo enshrining a blazing eight-point Genesis Creation star',
    },
  },

  // ---- 5 ELF GEN-2 (Kim, Mộc, Hỏa, Thổ, Quang) ----
  {
    id: 'canh_kim_tinh_linh_elf',
    slug: 'canh_kim_elf',
    group: 'Elf',
    el: 'Kim',
    baseName: 'Canh Kim - Kiếm Ngục Tinh Linh',
    evoName: 'Canh Kim - Kiếm Ngục Tinh Linh (Chân Thần)',
    hnName: '« Kiếm Ngục - Canh Kim Tinh Linh Đế »',
    speciesNote:
      '100% FEMALE anti-hero Steel-Sword High Elf Empress anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears) and cold ruthless slay downward sovereign gaze',
    baseVisual:
      'sharp mercury-silver eyes gazing imperiously downward, sleek razor-straight silver-white Elven hair with obsidian hairline accents, cold forged-platinum and midnight-slate Gothic-Xianxia high-slit sword-empress gown',
    evoVisual:
      'jagged forged-platinum blade-thorn Elf crown, orbiting cage of eight floating mirror-silver execution daggers and cold white-gold metallic ribbon halo',
    hnVisual:
      'Supreme Sword-Prison High Elf Sovereign clad in sculpted obsidian-platinum and liquid-silver ceremonial couture, towering spiked sword-spire tiara and intersecting metallic guillotine-halo rings',
    medallionVibe:
      'slight low-angle upward camera + cold, arrogant, ruthless anti-hero "slay" downward Elf Empress gaze + long horizontal pointed Elf ears piercing past inner rim (ZERO animal ears)',
    medallionCrest:
      'sculpted silver sword-thorns, dark metallic rose-blades & cold faceted white-diamond compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic sweeping platinum-silver silk ribbons and razor-edged metallic thorn vines breaking the circular rim, forged dark-silver roses, fine silver blade-chains with faceted diamond tear drops and a jagged Sword-Prison Elf Crown at 12 o’clock',
    sig: {
      wName: '« Canh Kim Kiếm Ngục Tinh Linh Kiếm »', wDesc: 'Cold aristocratic Gothic-Elven mirror-platinum Execution Rapier with barbed silver-thorn basket hilt and floating shard rings',
      gName: '« Canh Kim Kiếm Ngục Bạch Kim Ấn »', gDesc: 'Sharp hexagonal mirror-diamond caged inside interlocking cold-platinum Elf-thorn blade rings',
      sName: '« Canh Kim Kiếm Ngục Tinh Linh Hồn »', sDesc: 'Icy platinum-silver Elven crown-of-blades crest suspended cleanly inside a barbed metallic sword-prison seal',
    },
  },
  {
    id: 'co_moc_u_lam_elf',
    slug: 'co_moc_elf',
    group: 'Elf',
    el: 'Mộc',
    baseName: 'Cổ Mộc - U Lâm Tinh Linh',
    evoName: 'Cổ Mộc - U Lâm Tinh Linh (Chân Thần)',
    hnName: '« U Lâm - Cổ Mộc Tinh Linh Hậu »',
    speciesNote:
      '100% FEMALE anti-hero Dark-Forest Ancient-Wood High Elf Queen anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears) and cold haughty nocturnal forest-sovereign gaze',
    baseVisual:
      'piercing glowing venom-emerald eyes looking down with aristocratic disdain, long cascading deep pine-black & luminescent jade-streaked hair, dark-velvet forest-obsidian and antique-gold thorny Gothic-Elven gown',
    evoVisual:
      'sculpted dark-bronze and glowing-emerald thorny briar Elf crown, writhing luminous jade-thorn vines blooming with poisonous dark-emerald orchids cleanly framing her shoulders',
    hnVisual:
      'Supreme Dark-Forest Ancient Wood Elf Empress clad in opulent dark-emerald velvet, black-iron briar lace & antique-gold sovereign regalia, towering thorny World-Briar tiara and glowing emerald eclipse halo',
    medallionVibe:
      'slight low-angle upward camera + cold, haughty, ruthless anti-hero Dark-Forest Elf Queen downward gaze + long horizontal pointed Elf ears adorned with emerald thorn-cuffs (ZERO animal ears)',
    medallionCrest:
      'sculpted thorny briar vines, dark-emerald nocturnal roses & faceted deep-emerald compass jewels at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing dark-emerald silk ribbons and ancient thorny briar branches breaking the border, sculpted nocturnal emerald roses, antique-gold chains dangling faceted emerald tear drops and a Dark-Wood Briar Elf Crown at 12 o’clock',
    sig: {
      wName: '« Cổ Mộc U Lâm Kinh Cức Trượng »', wDesc: 'Aristocratic dark-iron and antique-gold Elven Briar-Thorn Staff twisting around a glowing dark-emerald venom orchid crystal',
      gName: '« Cổ Mộc U Lâm Độc Linh Ngọc »', gDesc: 'Faceted deep forest-emerald crystal locked inside thorny black-gold briar claws and tiny luminous jade spores',
      sName: '« Cổ Mộc U Lâm Tinh Linh Hồn »', sDesc: 'Eerie luminous dark-emerald briar-crown spirit emblem coiled cleanly inside a thorny antique-gold forest seal',
    },
  },
  {
    id: 'tan_hoa_tro_tan_elf',
    slug: 'tan_hoa_elf',
    group: 'Elf',
    el: 'Hỏa',
    baseName: 'Tàn Hỏa - Tro Tàn Tinh Linh',
    evoName: 'Tàn Hỏa - Tro Tàn Tinh Linh (Chân Thần)',
    hnName: '« Tro Tàn - Tàn Hỏa Diệt Thế Đế »',
    speciesNote:
      '100% FEMALE anti-hero Cinder-Ash Flame High Elf Queen anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears) and cold smoldering merciless downward gaze',
    baseVisual:
      'smoldering glowing molten-orange-crimson eyes looking down imperiously, waist-length ash-silver hair glowing with dying cinder-ember tips, scorched-obsidian and burnished-copper Gothic-Elven gown veined with glowing magma filigree',
    evoVisual:
      'jagged blackened-gold and ember-ruby cinder crown, swirling ring of sculpted glowing volcanic-ash petals and molten-gold firebrands floating cleanly around her silhouette',
    hnVisual:
      'Supreme Cinder-Flame High Elf Sovereign clad in dark charred-velvet, hammered rose-gold and glowing magma-silk royal vestments, towering ember-spire tiara and blazing volcanic-eclipse halo',
    medallionVibe:
      'slight low-angle upward camera + cold, ruthless, smoldering anti-hero Cinder Elf Empress downward gaze + long horizontal pointed Elf ears (ZERO animal ears)',
    medallionCrest:
      'sculpted charred obsidian roses, glowing molten-gold cinder thorns & faceted fire-garnet compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing smoldering ember-crimson & charcoal silk ribbons breaking border edges, sculpted charred-gold fire roses, delicate copper-gold chains with glowing garnet tear drops and a Cinder-Flame Elf Coronet at 12 o’clock',
    sig: {
      wName: '« Tàn Hỏa Tro Tàn Diệt Thế Liêm »', wDesc: 'Lethal blackened-gold and glowing-ember Elven Cinder Glaive-Scythe radiating crisp molten magma fractures along its curved obsidian blade',
      gName: '« Tàn Hỏa Dư Nhiệt Hỏa Tâm Châu »', gDesc: 'Cracked volcanic obsidian orb glowing fiercely from within with molten amber-crimson fire, clasped by thorny black-gold filigree',
      sName: '« Tàn Hỏa Tro Tàn Tinh Linh Hồn »', sDesc: 'Smoldering ember-gold and obsidian phoenix-ash crown emblem glowing sharply inside a scorched gothic rune ring',
    },
  },
  {
    id: 'hoang_tho_thach_vuong_elf',
    slug: 'hoang_tho_elf',
    group: 'Elf',
    el: 'Thổ',
    baseName: 'Hoàng Thổ - Thạch Uyên Tinh Linh',
    evoName: 'Hoàng Thổ - Thạch Uyên Tinh Linh (Chân Thần)',
    hnName: '« Thạch Uyên - Hoàng Thổ Tinh Linh Hoàng »',
    speciesNote:
      '100% FEMALE anti-hero Abyssal-Stone Imperial High Elf Sovereign anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears) and cold unyielding downward gaze',
    baseVisual:
      'imperious faceted topaz-gold eyes looking down from above, sleek champagne-bronze and dark-umber Elven hair, sculpted obsidian-basalt and imperial hammered-gold high-collared Gothic-Xianxia gown studded with geometric amber crystals',
    evoVisual:
      'monolithic forged-gold and smoky-quartz geometric spire crown, levitating octagonal obsidian-gold tectonic crystal plates orbiting calmly behind her shoulders',
    hnVisual:
      'Supreme Stone-Abyss High Elf Sovereign clad in regal dark-basalt brocade and liquid-amber imperial armor couture, towering gilded monolith crown and grand octagonal golden earth-rune halo',
    medallionVibe:
      'slight low-angle upward camera + cold, unyielding, haughty anti-hero Stone-Empress Elf downward gaze + long horizontal pointed Elf ears (ZERO animal ears)',
    medallionCrest:
      'sculpted obsidian monolith crystals, antique-gold tectonic scrollwork & faceted imperial-topaz compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing antique-amber and bronze-gold silk ribbons breaking the circular rim, sculpted gilded crystal-roses and geometric gold lattice chains suspending faceted topaz tear drops below a Stone-Abyss Elf Crown at 12 o’clock',
    sig: {
      wName: '« Hoàng Thổ Thạch Uyên Đế Kích »', wDesc: 'Imposing Gothic-Elven obsidian-basalt and hammered-gold Monolith Halberd inlaid with glowing imperial topaz tectonic veins',
      gName: '« Hoàng Thổ Địa Tâm Hổ Phách Ấn »', gDesc: 'Heavy octagonal smoky-topaz and imperial gold tectonic crystal seal framed by sharp gilded Elven pillars',
      sName: '« Hoàng Thổ Thạch Uyên Tinh Linh Hồn »', sDesc: 'Regal obsidian-and-amber monolithic Elf crown crest sealed inside a crisp octagonal golden tectonic fortress ring',
    },
  },
  {
    id: 'thien_quang_doa_lac_elf',
    slug: 'thien_quang_elf',
    group: 'Elf',
    el: 'Quang',
    baseName: 'Thiên Quang - Đọa Nhật Tinh Linh',
    evoName: 'Thiên Quang - Đọa Nhật Tinh Linh (Chân Thần)',
    hnName: '« Đọa Nhật - Thiên Quang Phán Quyết Đế »',
    speciesNote:
      '100% FEMALE anti-hero Fallen-Sun High Elf Empress anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears) and cold blindingly arrogant "slay" downward judgment gaze',
    baseVisual:
      'blinding pale-gold slit-iris eyes radiating cold sovereign judgment, cascading sunlit pale-platinum hair shadowed in dark obsidian-gold, aristocratic ivory-obsidian and burnished-gold high-slit Fallen-Sun Elven gown',
    evoVisual:
      'shattered gilded sunburst-eclipse Elf tiara, hovering fractured golden solar-disc fragments and razor-crisp radiant light-spear ribbons behind her slender form',
    hnVisual:
      'Supreme Fallen-Sun High Elf Sovereign clad in opulent white-gold, black-satin and liquid-sunlight sovereign regalia, towering spiked solar-eclipse crown and grand shattered golden cathedral halo',
    medallionVibe:
      'slight low-angle upward camera + cold, blindingly arrogant, ruthless anti-hero Fallen-Sun Elf downward gaze + long horizontal pointed Elf ears (ZERO animal ears)',
    medallionCrest:
      'sculpted shattered sun-rays, ivory-gold thorny roses & faceted champagne-diamond compass jewels at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing sunlit champagne-gold and obsidian-lined silk ribbons breaking border edges, sculpted gilded sun-roses, fine sun-ray chains holding white-gold diamond tear drops and a Shattered Solar-Eclipse Elf Crown at 12 o’clock',
    sig: {
      wName: '« Thiên Quang Đọa Nhật Phán Kiếm »', wDesc: 'Aristocratic white-gold and black-obsidian Fallen-Sun Elven Greatsword whose blade splits around a levitating blinding golden solar-eclipse diamond',
      gName: '« Thiên Quang Đọa Nhật Nhật Thực Châu »', gDesc: 'Black-obsidian solar eclipse core ringed by blinding white-gold corona spikes and thorny Elven filigree',
      sName: '« Thiên Quang Đọa Nhật Tinh Linh Hồn »', sDesc: 'Imperious shattered white-gold solar-eclipse Elven crown emblem shining inside a sharp golden ray ring',
    },
  },

  // ---- 5 THÚ NHÂN (KEMONOMIMI) GEN-2 (Quang, Ám, Hư Không, Hỗn Độn, Lôi) ----
  {
    id: 'quang_minh_linh_loc_co',
    slug: 'linh_loc_co',
    group: 'Kemonomimi',
    el: 'Quang',
    baseName: 'Quang Minh - Thánh Lộc Linh Cơ',
    evoName: 'Quang Minh - Thánh Lộc Linh Cơ (Chân Thần)',
    hnName: '« Thánh Lộc - Quang Minh Linh Hậu »',
    speciesNote:
      '100% FEMALE sacred celestial-deer Kemonomimi maiden with branching luminous jade-gold crystal deer antlers and soft rounded fawn-white doe ears decorated with tiny pearl ear-chains (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    baseVisual:
      'gentle luminous sunlit-amber doe eyes brimming with sacred serene warmth, flowing ivory-champagne hair braided with golden blossoms, layered pearl-white and warm sun-gold Xianxia spirit-deer silks',
    evoVisual:
      'towering branching translucent jade-and-gold sunlit antlers blooming with glowing golden spirit-flowers, floating sun-petal silk halo and sculpted white-jade bell ornaments',
    hnVisual:
      'Supreme Radiant Sacred-Deer Goddess crowned with monumental crystalline champagne-gold celestial antlers, draped in pearlescent ivory-and-gold ceremonial sanctuary robes with a luminous sunlit lotus-antler halo',
    medallionVibe:
      'authentic sacred deer-spirit serene warmth and graceful gentle luminosity at flattering natural eye-level portrait angle — soft rounded doe ears and jade-gold antlers gently overlapping inner rim (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    medallionCrest:
      'sculpted miniature jade-gold antlers, ivory celestial blossoms & warm sunlit-topaz compass jewels at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing sunlit champagne-gold and pearl-white silk ribbons breaking the border, sculpted golden-jade deer-antler branches blooming with luminous peach-white blossoms, delicate gold chains holding amber-pearl tear drops and a Radiant Sacred-Deer Antler Crest at 12 o’clock',
    sig: {
      wName: '« Quang Minh Thánh Lộc Thần Trượng »', wDesc: 'Graceful carved ivory-jade and spun-gold Celestial Deer Scepter topped with branching sunlit crystal antlers cradling a glowing dawn pearl',
      gName: '« Quang Minh Thánh Lộc Linh Châu »', gDesc: 'Warm luminous golden-white Dawn Pearl encircled by delicate carved jade-gold deer antlers and pearl blossoms',
      sName: '« Quang Minh Thánh Lộc Linh Hồn »', sDesc: 'Radiant snow-white and sun-gold spirit sacred stag leaping gracefully inside a glowing golden blossom halo',
    },
  },
  {
    id: 'vinh_da_huyen_mieu_co',
    slug: 'huyen_mieu_co',
    group: 'Kemonomimi',
    el: 'Ám',
    baseName: 'Vĩnh Dạ - Huyền Miêu Linh Cơ',
    evoName: 'Vĩnh Dạ - Huyền Miêu Linh Cơ (Chân Thần)',
    hnName: '« Huyền Miêu - Vĩnh Dạ Linh Cơ »',
    speciesNote:
      '100% FEMALE alluring moonlit midnight-cat Kemonomimi maiden with sleek glossy black velvet cat ears pierced with tiny silver crescent charms and gracefully curving twin shadow-black feline tails (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    baseVisual:
      'playful enchanting luminous moonlight-gold & amethyst cat-slit eyes with charming feline smile, silky midnight-black bob-and-long twin-layered hair, dark indigo-black and silver-embroidered agile Xianxia night-cat silks with jingling silver bell ribbons',
    evoVisual:
      'sculpted silver crescent-moon cat-bell tiara nestled cleanly between her sleek black cat ears, twin glowing midnight-indigo feline spirit tails trailing starlight sparks and hovering silver moon-bell ornaments',
    hnVisual:
      'Supreme Moonlit Shadow-Cat Spirit Queen floating gracefully in midnight-velvet, liquid-silver and deep-amethyst Xianxia ceremonial silks, twin luminous astral-black feline tails fanning cleanly behind an ornate silver crescent-moon lantern halo',
    medallionVibe:
      'playful, alluring, elegant moonlit feline charm with charismatic sly kitten-spirit warmth at flattering natural portrait angle — sleek midnight cat ears clearly rising above inner rim (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    medallionCrest:
      'sculpted silver crescent moons, jingling feline bell filigree & faceted nocturnal-amethyst compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing midnight-velvet and moon-silver silk ribbons breaking border edges, sculpted moonlit night-roses and curling feline tail scrollwork, delicate silver chains suspending amethyst-bell tear drops and a Silver Crescent Cat-Spirit Crest at 12 o’clock',
    sig: {
      wName: '« Vĩnh Dạ Huyền Miêu Nguyệt Trảo »', wDesc: 'Sleek mirror-silver and midnight-obsidian Moon-Cat twin crescent claw-daggers linked by a delicate jingling silver lantern chain',
      gName: '« Vĩnh Dạ Huyền Miêu Linh Linh Châu »', gDesc: 'Glowing golden-amethyst slit-iris Cat-Eye Moonstone nestled inside a sculpted silver crescent bell cradle',
      sName: '« Vĩnh Dạ Huyền Miêu Linh Hồn »', sDesc: 'Graceful twin-tailed midnight spirit cat silhouette arched cleanly before a glowing silver crescent moon ring',
    },
  },
  {
    id: 'hu_khong_ngan_diep_co',
    slug: 'ngan_diep_co',
    group: 'Kemonomimi',
    el: 'Hư Không',
    baseName: 'Hư Không - Ngân Điệp Linh Cơ',
    evoName: 'Hư Không - Ngân Điệp Linh Cơ (Chân Thần)',
    hnName: '« Ngân Điệp - Hư Không Tinh Hậu »',
    speciesNote:
      '100% FEMALE dreamy astral star-moth/butterfly Kemonomimi spirit maiden with delicate luminous crystalline silver-lavender butterfly antennae ornaments emerging from her hair & translucent iridescent stained-glass starlight silk butterfly wings (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    baseVisual:
      'dreamy starry iridescent silver-periwinkle eyes with serene ethereal grace, flowing starlight-silver and twilight-blue hair sparkling with micro-stardust, gossamer translucent silk Xianxia fairy-butterfly gown patterned with silver wing-vein embroidery',
    evoVisual:
      'delicate forged-silver butterfly-crown diadem, expanded iridescent prismatic star-moth silk wings glowing with constellations and floating silver star-compass rings',
    hnVisual:
      'Supreme Star-Butterfly Void Spirit Queen suspended in weightless cosmic elegance, grand stained-glass translucent nebula-silver butterfly wings, gossamer celestial silk train and concentric platinum constellation halo',
    medallionVibe:
      'dreamy ethereal starlight butterfly-spirit grace and serene cosmic wonder at flattering natural portrait angle — luminous butterfly antennae and translucent silk wing-tips overlapping inner rim (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    medallionCrest:
      'sculpted silver star-butterflies, gossamer wing filigree & iridescent opal-sapphire compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing iridescent silver-indigo gossamer ribbons breaking border edges, sculpted starlight-crystal butterflies perched on silver vines, delicate platinum chains holding faceted opal-star tear drops and an Astral Butterfly Crown at 12 o’clock',
    sig: {
      wName: '« Hư Không Ngân Điệp Tinh Phiến »', wDesc: 'Exquisite translucent stained-glass silver-and-starlight Butterfly-Wing Celestial War Fan edged in sculpted platinum constellation filigree',
      gName: '« Hư Không Ngân Điệp Tinh La Ngọc »', gDesc: 'Iridescent star-nebula opal prism framed symmetrically by delicate crystalline silver butterfly wings',
      sName: '« Hư Không Ngân Điệp Linh Hồn »', sDesc: 'Ethereal luminous silver-indigo giant star-butterfly emblem gliding cleanly inside a crisp platinum constellation astrolabe ring',
    },
  },
  {
    id: 'hon_don_thai_co_long_co',
    slug: 'thai_co_long_co',
    group: 'Kemonomimi',
    el: 'Hỗn Độn',
    baseName: 'Hỗn Độn - Thái Cổ Long Cơ',
    evoName: 'Hỗn Độn - Thái Cổ Long Cơ (Chân Thần)',
    hnName: '« Thái Cổ - Hỗn Độn Long Đế Cơ »',
    speciesNote:
      '100% FEMALE majestic primordial crystalline-dragon Kemonomimi maiden with imperial curving translucent gold-and-amethyst crystal dragon horns, delicate iridescent temple dragon-scales and a sweeping pearl-scaled celestial dragon tail (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    baseVisual:
      'noble bright imperial amber-gold dragon eyes filled with regal primordial warmth, waist-length glossy deep-indigo and liquid-gold-streaked hair, opulent royal Xianxia dragon-brocade silks with floating golden cloud-scarf',
    evoVisual:
      'crowned with glowing primordial crystal-gold branching dragon horns & imperial jade-gold dragon diadem, shimmering translucent primordial chaos-dragon spirit ribbon coiling gracefully behind her',
    hnVisual:
      'Supreme Primordial Ancestral Dragon Empress floating in majestic iridescent cosmic-gold and imperial-jade dragon regalia, grand branching crystalline dragon horns and monumental carved Taiji-Dragon sovereign halo',
    medallionVibe:
      'noble imperial primordial dragon-princess dignity and radiant sovereign poise at flattering natural portrait angle — crystalline dragon horns cleanly breaking inner bezel (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    medallionCrest:
      'sculpted miniature imperial dragon crests, golden cloud-scrolls & iridescent primordial chaos-jade compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing imperial molten-gold and primordial-magenta silk cloud ribbons breaking border edges, sculpted coiling golden dragon reliefs, delicate jade-gold chains with faceted prism-gem tear drops and an Imperial Dragon-Pearl Crown at 12 o’clock',
    sig: {
      wName: '« Hỗn Độn Thái Cổ Long Đế Thương »', wDesc: 'Imperial primordial-gold and cosmic-jade Ancestral Dragon Halberd-Spear whose crystalline spearhead erupts from sculpted gilded dragon jaws',
      gName: '« Hỗn Độn Thái Cổ Tổ Long Châu »', gDesc: 'Swirling iridescent primordial chaos-gold Dragon Pearl gripped cleanly by twin coiled crystalline golden spirit dragons',
      sName: '« Hỗn Độn Thái Cổ Long Đế Hồn »', sDesc: 'Majestic luminous molten-gold and cosmic-violet ancestral Eastern dragon coiled around a glowing primordial rune seal',
    },
  },
  {
    id: 'cuu_thien_loi_ung_co',
    slug: 'loi_ung_co',
    group: 'Kemonomimi',
    el: 'Lôi',
    baseName: 'Cửu Thiên - Lôi Ưng Linh Cơ',
    evoName: 'Cửu Thiên - Lôi Ưng Linh Cơ (Chân Thần)',
    hnName: '« Cửu Thiên - Lôi Ưng Thần Cơ »',
    speciesNote:
      '100% FEMALE proud celestial thunder-roc/hawk Kemonomimi maiden with sleek sculpted golden-thunder feathered ear-plumes framing her human temples & twin symmetrical gleaming royal-indigo and gold lightning hawk wings (strictly normal slender human hands and human feet in heels — ZERO bird claws, STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    baseVisual:
      'bright fearless golden-lightning eyes with proud heroic eagle-maiden spirit, windswept silver-gold and stormy-navy hair, crisp high-mobility Xianxia sky-warrior silks trimmed in forged gold feather plates',
    evoVisual:
      'forged golden storm-hawk circlet nestled beside her luminous golden-thunder feathered ear-plumes, expanded lightning-edged indigo-gold falcon wings and hovering ring of crisp golden thunder-drum seals',
    hnVisual:
      'Supreme Nine-Heavens Thunder-Hawk Spirit Empress soaring amidst radiant golden-and-cobalt lightning-feather wings, imperial sky-sovereign gilded feather mantle and grand crackling celestial thunder-wheel halo',
    medallionVibe:
      'proud, noble, fearless sky-sovereign thunder-hawk maiden spirit looking boldly forward at flattering natural portrait angle — golden-thunder feathered ear-plumes breaking inner bezel (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl)',
    medallionCrest:
      'sculpted golden thunder-hawk wings, crackling lightning-bolt filigree & faceted storm-sapphire compass gems at 8 / 6 / 4 o’clock',
    frameMotif:
      'organic flowing storm-indigo and electric-gold silk ribbons breaking border edges, sculpted sweeping thunder-hawk wing pinions and lightning-laurel scrollwork, delicate gold chains with faceted sapphire-lightning drops and a Nine-Heavens Hawk Crown at 12 o’clock',
    sig: {
      wName: '« Cửu Thiên Lôi Ưng Thần Kích »', wDesc: 'Sleek forged-gold and royal-indigo Thunder-Hawk Twin-Wing Halberd arcing crisp golden-blue plasma along its swept feather-blade crescent',
      gName: '« Cửu Thiên Lôi Ưng Phong Lôi Châu »', gDesc: 'Faceted radiant storm-sapphire and electric-gold Thunder-Eye Gem held inside twin swept golden falcon-wing clasps',
      sName: '« Cửu Thiên Lôi Ưng Linh Hồn »', sDesc: 'Fierce radiant indigo-and-gold spirit thunder-hawk soaring cleanly inside a crackling celestial storm-wheel halo',
    },
  },
];

// =========================================================================
// BATCH 3 SPEC: EXACT 34 EVOLVED CHÂN THẦN CHIẾN HỒN (MATCHING EQUIPMENT_BY_ID)
// =========================================================================
const V30_34_SOUL_EVO_SPECS = [
  { id: 'soul_mythic_1', visual: 'ascended True God Nine-Tailed Celestial Fox Spirit Soul crowned with a blazing molten-gold primordial halo, nine translucent iridescent chaos-pearl fox tails fanning symmetrically inside an ornate imperial lotus-seal ring' },
  { id: 'soul_mythic_2', visual: 'ascended True God Primordial Space-Time Demon-God Soul featuring a glowing liquid-silver hourglass prism suspended inside three interlocking golden-indigo celestial clockwork astrolabe rings' },
  { id: 'soul_mythic_3', visual: 'ascended True God Eternal Samsara Reincarnation Soul displaying dual yin-yang crimson-gold and jade-white life-rebirth lotus wheels rotating harmoniously inside a forged imperial Six-Paths halo' },
  { id: 'soul_unique_1', visual: 'ascended True God Primordial Ancestral Dragon Emperor Soul — coiled golden-violet celestial Eastern dragon head erupting with primordial starlight framed by a massive forged gold imperial dragon-gate halo' },
  { id: 'soul_unique_2', visual: 'ascended True God Immortal Divine Phoenix Soul — radiant reborn vermilion-gold solar phoenix crest rising from crystalline flames inside a double-layered molten-gold sun-corona ring' },
  { id: 'soul_unique_3', visual: 'ascended True God Ancient White-Emperor Sword Soul — fierce mirror-platinum White Tiger sword-spirit emblem backed by six crossed gleaming white-gold divine swords and metallic sword-halo' },
  { id: 'soul_unique_4', visual: 'ascended True God Space-Time Sovereign King Soul — faceted void-sapphire chrono-crown emblem encircled by hovering platinum time-gears and crystalline spatial rift shards' },
  { id: 'soul_unique_5', visual: 'ascended True God Profound-Abyss Black-Tortoise Soul — monumental frost-sapphire armored tortoise and coiled water-serpent guardian crest enshrined inside a sculpted silver ice-bastion hexagon' },
  { id: 'soul_unique_6', visual: 'ascended True God Nine-Heavens Thunder Emperor Soul — majestic crowned indigo-gold thunder-sovereign crest surrounded by nine miniature crackling violet-gold thunder drums in perfect orbit' },
  { id: 'soul_unique_7', visual: 'ascended True God Peerless Celestial Fox Charm Soul — radiant white-gold sunlit celestial fox spirit silhouette adorned with floating golden peach-blossom petals and dazzling dawn-prism halo' },
  { id: 'soul_unique_8', visual: 'ascended True God Endless Netherworld Sovereign Soul — regal obsidian-and-blood-ruby underworld emperor crown & twin spectral execution scythes framed by glowing scarlet-violet soul-lanterns' },
  { id: 'soul_unique_9', visual: 'ascended True God Azure-Emperor Taiyi Wood Soul — flourishing translucent emerald-jade World-Tree lotus canopy rising from a golden longevity seal studded with glowing spring dewdrops' },
  { id: 'soul_unique_10', visual: 'ascended True God Pangu Sky-Cleaving Earth Soul — imposing forged amber-gold and nephrite-jade giant celestial axe & mountain-seal bastion crest radiating monumental golden tectonic veins' },
  { id: 'soul_unique_11', visual: 'ascended True God Grandmist Primordial Origin Soul — swirling magenta-gold primordial lotus nebula core embraced by sculpted dark-gold Daoist creation tablets and radiant star-rings' },
  { id: 'soul_unique_12', visual: 'ascended True God Torch-Dragon Sky-Burning Soul — roaring vermilion-and-molten-gold Zhulong solar dragon crest holding a blazing crimson sun-orb inside an imperial flame-scale ring' },
  { id: 'soul_unique_13', visual: 'ascended True God Myriad-Swords Celestial Sovereign Soul — radiant white-gold sovereign sword-crest ringed by a dazzling circular fan of twelve floating miniature platinum spirit swords' },
  { id: 'soul_unique_14', visual: 'ascended True God Northern-Abyss Ice Emperor Soul — frozen diamond-sapphire imperial dragon-crown crest encased in razor-crisp glacial crystal petals and shimmering aurora-ice ribbons' },
  { id: 'soul_unique_15', visual: 'ascended True God Starry-Sky Overlord Soul — sovereign platinum-indigo cosmic crown suspending a miniature swirling spiral galaxy orb ringed by precision starlight astrolabe arcs' },
  { id: 'soul_unique_16', visual: 'ascended True God Eternal-Night Blood Emperor Soul — dramatic obsidian-and-crimson sovereign vampire-demon crown encircled by thorny dark-gold chains and blazing blood-ruby eclipse crescents' },
  { id: 'soul_v25_u_1', visual: 'ascended True God Nine-Heavens Primordial Ancestral Phoenix Soul — transcendent iridescent gold-and-amethyst nine-plume ancestral phoenix crest crowned with a sovereign chaos-jade halo' },
  { id: 'soul_v25_u_2', visual: 'ascended True God White-Emperor Geng-Metal Sword-Saint Soul — razor-crisp platinum-gold winged sword-saint emblem projecting radiant crescent sword-qi arcs inside an octagonal steel-gold halo' },
  { id: 'soul_v25_u_3', visual: 'ascended True God Northern-Sea Kunpeng Abyss Soul — colossal luminous sapphire-silver celestial Kunpeng whale-roc with sweeping tidal-feather wings circling a glowing ocean-pearl core' },
  { id: 'soul_v25_u_4', visual: 'ascended True God Primordial Sun-Crow Emperor Soul — majestic blazing scarlet-and-gold Three-Legged Golden Crow crest framed by an incandescent forged-gold solar chariot wheel' },
  { id: 'soul_v25_u_5', visual: 'ascended True God Myriad-Realms Astral Dragon Soul — sinuous translucent starlight-silver and void-violet celestial wandering dragon weaving through twin floating cosmic portal rings' },
  { id: 'soul_v27_u_1', visual: 'ascended True God Primordial Myriad-Laws War-Emperor Soul — harmonious cosmic-violet and molten-gold Dragon-Phoenix sovereign emblem amplified with rotating imperial Bagua shield plates' },
  { id: 'soul_v27_u_2', visual: 'ascended True God Sacred-Wing Swift-Shadow Seraph Soul — resplendent champagne-gold six-wing Seraph crest radiating pure sunlit speed trails around a blazing faceted dawn star' },
  { id: 'soul_v27_u_3', visual: 'ascended True God Netherworld Annihilation Blood-Demon Soul — lethal dark-crimson and midnight-silver spectral war-mask flanked by twin curved abyssal shadow-blades and scarlet chains' },
  { id: 'soul_v27_u_4', visual: 'ascended True God Heavenly-Punishment Thunder-Hawk Emperor Soul — triumphant electric-indigo and gold storm-eagle sovereign crest crowned with blazing plasma lightning antlers' },
  { id: 'soul_v27_u_5', visual: 'ascended True God Northern-Sea Xuanwu Frost-Scale Soul — crystal-armored sapphire Black-Tortoise and frost-serpent citadel emblem ringed by hovering glacial reflection shields' },
  { id: 'soul_v27_u_6', visual: 'ascended True God Azure-Emperor Eternal-Spring Crane Soul — luminous spring-emerald immortal crane soaring through blooming golden peach-blossom clouds and translucent jade healing halo' },
  { id: 'soul_v27_u_7', visual: 'ascended True God Sky-Burning Vermilion-Bird Nirvana Soul — incandescent vermilion-gold Vermilion Bird spreading blazing crystal-flame wings across a radiant solar rebirth seal' },
  { id: 'soul_v27_u_8', visual: 'ascended True God Sovereign-Earth Imperial Qilin Soul — heavily gilded amber-gold and nephrite-jade armored Earth Qilin head crest fortified by an octagonal golden mountain-bastion halo' },
  { id: 'soul_v27_u_9', visual: 'ascended True God Geng-Metal Slaughter White-Tiger Soul — ferocious mirror-platinum and pale-gold celestial White Tiger warrior crest flanked by twin razor-sharp golden sabre-claws' },
  { id: 'soul_v27_u_10', visual: 'ascended True God Void Time-Wheel Star-Butterfly Soul — iridescent silver-indigo giant phantom star-butterfly merging with a golden-platinum cosmic clockwork dial and trailing starlight dust' },
];

// =========================================================================
// BATCH 4 SPEC: 30 NEW UNIQUE WEAPONS + 30 CHÂN THẦN WEAPONS (3 × 10 ELEMENTS = 60)
// =========================================================================
const V30_NEW_WEAPONS_30 = [
  // Kim (3)
  { id: 'weapon_v30_u_1', el: 'Kim', name: '« Thái Bạch Đoạn Tinh Trảm Mã Đao »', desc: 'Razor-clean mirror-platinum and pale-gold imperial Xianxia heavy Dao sabre with sculpted gilded tiger-ring pommel and luminous white-gold bevel edge' },
  { id: 'weapon_v30_u_2', el: 'Kim', name: '« Canh Kim Lưu Quang Song Luân »', desc: 'Interlocking pair of sculpted platinum-and-champagne-gold celestial wind-fire chakram war-rings notched with crisp crescent blade fins' },
  { id: 'weapon_v30_u_3', el: 'Kim', name: '« Bạch Đế Lăng Tiêu Ngân Thương »', desc: 'Aristocratic forged-platinum and pale-gold celestial dragon-spear with openwork metallic sword-wing collar and diamond spearpoint' },
  // Mộc (3)
  { id: 'weapon_v30_u_4', el: 'Mộc', name: '« Thanh Đế Vạn Hoa Ngọc Địch »', desc: 'Carved translucent spring-emerald jade immortal battle-flute entwined with sculpted spun-gold blossom vines and glowing jade spirit tassels' },
  { id: 'weapon_v30_u_5', el: 'Mộc', name: '« Kiến Mộc Sinh Cơ Linh Tiễn Cung »', desc: 'Living carved cedar-jade and champagne-gold botanical recurve longbow blooming with tiny luminous peach blossoms and holding a crystalline emerald energy arrow' },
  { id: 'weapon_v30_u_6', el: 'Mộc', name: '« Trường Xuân Bích Diệp Lưu Ly Phiến »', desc: 'Exquisite emerald-glass and filigree-gold folding spirit war-fan shaped like layered glowing spring lotus leaves tipped with pearlescent dewdrops' },
  // Thủy (3)
  { id: 'weapon_v30_u_7', el: 'Thủy', name: '« Thương Minh Băng Long Tam Xoa Kích »', desc: 'Majestic deep-sapphire glacial crystal and moon-silver Sea-Emperor trident wrapped in sculpted silver water-dragon coils' },
  { id: 'weapon_v30_u_8', el: 'Thủy', name: '« Bắc Hải Tuyết Lãng Huyền Cầm »', desc: 'Ornate translucent frost-sapphire and silver celestial guzheng-harp strung with glowing aquamarine water-silk chords and pearl scrollwork' },
  { id: 'weapon_v30_u_9', el: 'Thủy', name: '« Huyền Thủy Phá Lãng Ngọc Kiếm »', desc: 'Slender crystalline aquamarine-and-silver tide-splitting immortal longsword with wave-crest silver guard and luminous sea-pearl pommel' },
  // Hỏa (3)
  { id: 'weapon_v30_u_10', el: 'Hỏa', name: '« Chúc Dung Phần Nhật Kim Ô Kích »', desc: 'Blazing molten-gold and scarlet-obsidian Solar-Crow halberd featuring twin flame-feathered crescent blades and burning ruby core' },
  { id: 'weapon_v30_u_11', el: 'Hỏa', name: '« Chu Tước Niết Bàn Hồng Liên Đèn »', desc: 'Floating forged-gold and glowing vermilion-ruby sacred war-censer lantern shaped like an eight-petaled burning lotus suspended from golden phoenix arcs' },
  { id: 'weapon_v30_u_12', el: 'Hỏa', name: '« Phần Thiên Xích Diệm Long Tiên »', desc: 'Coiled articulated scarlet-steel and molten-gold flame dragon battle-whip tipped with a blazing faceted solar-amber barb' },
  // Thổ (3)
  { id: 'weapon_v30_u_13', el: 'Thổ', name: '« Hậu Thổ Trấn Nhạc Bàn Long Chùy »', desc: 'Monumental hexagonal forged bronze-gold and nephrite-jade mountain-breaking imperial war-mace inlaid with glowing golden tectonic runes' },
  { id: 'weapon_v30_u_14', el: 'Thổ', name: '« Côn Lôn Hoàng Kim Sơn Hà Thuẫn »', desc: 'Imposing sculpted amber-gold and dark-basalt kite-bastion war-shield carved with golden cloud-mountain reliefs and topaz fortress core' },
  { id: 'weapon_v30_u_15', el: 'Thổ', name: '« Bàn Cổ Khai Địa Huyền Thạch Đao »', desc: 'Heavy obsidian-granite and imperial hammered-gold colossal broadsword cleaved with glowing golden amber vein fissures' },
  // Quang (3)
  { id: 'weapon_v30_u_16', el: 'Quang', name: '« Thánh Quang Dục Nhật Phán Quyết Trượng »', desc: 'Resplendent cathedral-ivory and sunlit white-gold Archangel Judgment Scepter crowned with a rotating diamond sunburst halo' },
  { id: 'weapon_v30_u_17', el: 'Quang', name: '« Hi Hòa Thần Quang Bạch Kim Kiếm »', desc: 'Pure sunlit white-gold and translucent dawn-diamond celestial greatsword flanked by twin sculpted feathered ivory-gold wing guards' },
  { id: 'weapon_v30_u_18', el: 'Quang', name: '« Nhật Nguyệt Minh Kính Thiên Tán »', desc: 'Regal white-gold and pearlescent ivory solar-mirror celestial canopy parasol edged with hanging faceted sun-diamond tassels' },
  // Ám (3)
  { id: 'weapon_v30_u_19', el: 'Ám', name: '« Vĩnh Dạ Huyết Nguyệt Ma Liêm »', desc: 'Wicked obsidian-silver and blood-crimson curved crescent battle-scythe draped in fine dark-gold chains and glowing ruby tear-drop charms' },
  { id: 'weapon_v30_u_20', el: 'Ám', name: '« Cửu U U Minh Phệ Hồn Tiêu »', desc: 'Aristocratic blackened-silver and deep-amethyst Gothic-Xianxia soul-reaping war-flute/dagger wrapped in thorny rose-iron filigree' },
  { id: 'weapon_v30_u_21', el: 'Ám', name: '« Hoàng Tuyền Dạ Sát Song Đoản Kiếm »', desc: 'Matched crossed pair of razor-sleek obsidian and glowing blood-ruby assassin short-blades linked at the pommels by a dark metallic chain' },
  // Lôi (3)
  { id: 'weapon_v30_u_22', el: 'Lôi', name: '« Cửu Tiêu Tử Điện Lôi Công Phủ »', desc: 'High-voltage forged platinum-silver and electric-amethyst twin-bit thunder battle-axe crackling cleanly with crisp violet-gold lightning arcs' },
  { id: 'weapon_v30_u_23', el: 'Lôi', name: '« Thiên Phạt Lôi Đình Tốc Ảnh Thương »', desc: 'Aerodynamic indigo-obsidian and burnished-gold lightning-lance shaped with swept thunder-hawk wing prongs and blazing plasma spear tip' },
  { id: 'weapon_v30_u_24', el: 'Lôi', name: '« Lôi Đế Chấn Thiên Cửu Cổ Chùy »', desc: 'Ceremonial electric-violet and hammered-gold thunder-drum twin battle-mace ringed by floating glowing storm-rune shards' },
  // Hư Không (3)
  { id: 'weapon_v30_u_25', el: 'Hư Không', name: '« Hư Vô Tinh Khung Trảm Giới Kiếm »', desc: 'Ethereal translucent galaxy-crystal and platinum space-cleaving longsword enclosing swirling miniature starlight constellations inside its blade' },
  { id: 'weapon_v30_u_26', el: 'Hư Không', name: '« Thời Không Tinh La Hư Vô Bàn »', desc: 'Precision-crafted silver-violet cosmic armillary war-disc surrounded by eight floating crystalline spatial-blade needles' },
  { id: 'weapon_v30_u_27', el: 'Hư Không', name: '« Vạn Giới Mộng Điệp Tinh Không Trượng »', desc: 'Slender platinum-and-nebula astral staff crowned with sculpted iridescent stained-glass star-butterfly wings framing a void diamond' },
  // Hỗn Độn (3)
  { id: 'weapon_v30_u_28', el: 'Hỗn Độn', name: '« Hồng Mông Khai Thiên Hỗn Độn Kiếm »', desc: 'Supreme primordial cosmic-violet and liquid-gold Creation Greatsword forged with intertwining golden dragon-and-phoenix hilt scrollwork around a blazing chaos core' },
  { id: 'weapon_v30_u_29', el: 'Hỗn Độn', name: '« Thái Sơ Vạn Pháp Thiên Đạo Kích »', desc: 'Transcendent dark-gold and iridescent nebula-jade imperial sovereign halberd uniting crescent moon-blade, spear spire and rotating primordial Taiji seal' },
  { id: 'weapon_v30_u_30', el: 'Hỗn Độn', name: '« Vô Cực Sáng Thế Hỗn Nguyên Bút »', desc: 'Mythic carved primordial-jade and molten-gold Celestial Reality-Brushing War-Brush dripping luminous magenta-gold starlight ink within a floating Bagua ring' },
];

// =========================================================================
// BATCH 5 SPEC: 30 LINH VỰC + 15 THẦN THỨC + 15 THẦN CẢNH (60 ASSETS)
// 70% Unique / 30% Normal: 21U+9N Domains, 11U+4N Senses, 10U+5N Realms
// =========================================================================
const V30_DOMAINS_30 = [
  // Kiếm Vực: 5U + 1N = 6
  { id: 'domain_v30_u_1', el: 'Kiếm Vực', isUnique: true, name: '« Thái Cổ Vạn Kiếm Quy Nhất Vực »', desc: 'monumental circular mirror-platinum sanctuary ringed by sixteen floating golden spirit swords converging toward a blazing sovereign sword-throne' },
  { id: 'domain_v30_u_2', el: 'Kiếm Vực', isUnique: true, name: '« Tru Tiên Tử Tiêu Kiếm Trận Vực »', desc: 'crackling indigo-and-gold celestial sword-gate formation framed by four hovering supreme lightning-forged immortal execution blades' },
  { id: 'domain_v30_u_3', el: 'Kiếm Vực', isUnique: true, name: '« Băng Phong Tuyết Ảnh Kiếm Ngục Vực »', desc: 'glacial sapphire crystalline sword-cathedral spire surrounded by frozen razor-ice rapiers and frosty silver moonlight ribbons' },
  { id: 'domain_v30_u_4', el: 'Kiếm Vực', isUnique: true, name: '« Xích Diễm Phần Thiên Kiếm Hỏa Vực »', desc: 'molten-gold and vermilion blazing volcanic forge-altar pierced by fiery giant solar greatswords within a spinning bronze sword-wheel' },
  { id: 'domain_v30_u_5', el: 'Kiếm Vực', isUnique: true, name: '« Hư Không Trảm Giới Tinh Kiếm Vực »', desc: 'starlight-silver cosmic void astrolabe array ringed by crystalline galaxy-blades cleaving miniature glowing spatial rifts' },
  { id: 'domain_v30_n_1', el: 'Kiếm Vực', isUnique: false, name: '« Thanh Phong Kiếm Ý Vực »', desc: 'clean refined celadon-silver circular jade sword-pavilion medallion flanked by four crisp hovering steel-jade immortal swords' },
  // Trận Vực: 4U + 2N = 6
  { id: 'domain_v30_u_6', el: 'Trận Vực', isUnique: true, name: '« Bát Quái Cửu Cung Thiên Đạo Vực »', desc: 'multi-layered rotating imperial gold-and-jade Bagua palace formation studded with eight glowing compass obelisks and celestial star-lines' },
  { id: 'domain_v30_u_7', el: 'Trận Vực', isUnique: true, name: '« Côn Lôn Bất Động Kim Cương Trận »', desc: 'imposing gilded amber-and-nephrite fortress octagon guarded by four monumental carved golden mountain-bastion pillars' },
  { id: 'domain_v30_u_8', el: 'Trận Vực', isUnique: true, name: '« Kiến Mộc Vạn Sinh Thanh Liên Trận »', desc: 'flourishing translucent emerald-jade sacred lotus sanctuary grove encircled by glowing golden botanical rune arches' },
  { id: 'domain_v30_u_9', el: 'Trận Vực', isUnique: true, name: '« Chu Thiên Tinh Đẩu Đại Trận Vực »', desc: 'grand midnight-sapphire and champagne-gold astronomical celestial constellation array with hovering crystalline planet-seals' },
  { id: 'domain_v30_n_2', el: 'Trận Vực', isUnique: false, name: '« Ngũ Hành Tụ Linh Trận Vực »', desc: 'balanced five-element jade-and-bronze geometric Daoist pentagram array medallion glowing softly at five corner nodes' },
  { id: 'domain_v30_n_3', el: 'Trận Vực', isUnique: false, name: '« Thạch Bích Hộ Thành Trận Vực »', desc: 'sturdy carved sandstone-gold hexagonal fortress-wall emblem fortified with warm amber defensive ward runes' },
  // Minh Vực: 4U + 2N = 6
  { id: 'domain_v30_u_10', el: 'Minh Vực', isUnique: true, name: '« Cửu U Hoàng Tuyền Lục Đạo Vực »', desc: 'solemn obsidian and ghostly crimson-gold Six-Paths Underworld gate arch rising above glowing scarlet spider-lilies and spectral soul-lanterns' },
  { id: 'domain_v30_u_11', el: 'Minh Vực', isUnique: true, name: '« Vĩnh Dạ Thực Nguyệt U Minh Vực »', desc: 'dramatic dark-silver and deep-plum lunar eclipse nocturnal cathedral ring flanked by razor crescent-blades and obsidian thorn pillars' },
  { id: 'domain_v30_u_12', el: 'Minh Vực', isUnique: true, name: '« Tu La Huyết Hải Sát Phạt Vực »', desc: 'ferocious crimson-obsidian Asura war-altar emblem ringed by jagged dark-gold battle-banners and glowing scarlet judgment seals' },
  { id: 'domain_v30_u_13', el: 'Minh Vực', isUnique: true, name: '« Tịch Diệt Bỉ Ngạn U Hồn Vực »', desc: 'haunting ebony-and-silver river-of-oblivion stone bridge medallion illuminated by crimson-gold floating spirit censers' },
  { id: 'domain_v30_n_4', el: 'Minh Vực', isUnique: false, name: '« U Ám Dạ Ảnh Minh Vực »', desc: 'sleek charcoal-silver nocturnal crescent shadow-gate medallion framed by twin crisp obsidian lantern posts' },
  { id: 'domain_v30_n_5', el: 'Minh Vực', isUnique: false, name: '« Hàn Đàm Quỷ Hỏa Minh Vực »', desc: 'moody dark-slate and pale-teal spirit-pool stone seal surrounded by four neat hovering underworld lantern wisps' },
  // Huyễn Vực: 4U + 2N = 6
  { id: 'domain_v30_u_14', el: 'Huyễn Vực', isUnique: true, name: '« Kính Hoa Thủy Nguyệt Vạn Tượng Vực »', desc: 'ethereal crystalline silver-and-aquamarine mirror-palace halo suspending inverted moonlit lotus pavilions and prismatic light refractions' },
  { id: 'domain_v30_u_15', el: 'Huyễn Vực', isUnique: true, name: '« Thời Không Mộng Điệp Mê Cung Vực »', desc: 'iridescent silver-lavender cosmic clockwork butterfly-mirror labyrinth medallion sparkling with drifting prism stardust' },
  { id: 'domain_v30_u_16', el: 'Huyễn Vực', isUnique: true, name: '« Cửu Vĩ Mị Ảnh Hồng Trần Vực »', desc: 'enchanting rose-gold and ivory peach-blossom illusion pavilion framed by translucent luminous spirit-fox silk ribbons' },
  { id: 'domain_v30_u_17', el: 'Huyễn Vực', isUnique: true, name: '« Hải Thị Thận Lâu Thương Hải Vực »', desc: 'mirage pearl-sapphire celestial ocean-palace floating inside a luminous iridescent bubble-prism ringed by silver tidal crests' },
  { id: 'domain_v30_n_6', el: 'Huyễn Vực', isUnique: false, name: '« Vụ Ảo Thanh Lam Huyễn Vực »', desc: 'graceful misty-jade and silver circular mirror-pond emblem encircled by delicate curling cloud-scroll filigree' },
  { id: 'domain_v30_n_7', el: 'Huyễn Vực', isUnique: false, name: '« Mộng Ảnh Hoa Vũ Huyễn Vực »', desc: 'refined pastel-ivory and champagne-gold illusion lantern ring accented with drifting stylized blossom petals' },
  // Thánh Vực: 4U + 2N = 6
  { id: 'domain_v30_u_18', el: 'Thánh Vực', isUnique: true, name: '« Cửu Thiên Thánh Quang Đế Điện Vực »', desc: 'soaring white-gold celestial cathedral sanctuary dome framed by six sculpted feathered marble seraph wings and radiant sun-columns' },
  { id: 'domain_v30_u_19', el: 'Thánh Vực', isUnique: true, name: '« Hồng Mông Sáng Thế Thánh Đạo Vực »', desc: 'transcendent liquid-gold and iridescent pearl Genesis temple halo enshrining a blazing primordial Creation lotus-star' },
  { id: 'domain_v30_u_20', el: 'Thánh Vực', isUnique: true, name: '« Thái Dương Thánh Ca Chúc Phúc Vực »', desc: 'warm sunlit ivory-and-champagne-gold celestial sun-harp amphitheater crowned with an incandescent golden dawn halo' },
  { id: 'domain_v30_u_21', el: 'Thánh Vực', isUnique: true, name: '« Bất Diệt Thánh Thành Thủ Hộ Vực »', desc: 'majestic golden-ivory walled celestial citadel medallion guarded by towering winged golden sanctuary shields and radiant light arches' },
  { id: 'domain_v30_n_8', el: 'Thánh Vực', isUnique: false, name: '« Thanh Tịnh Bạch Liên Thánh Vực »', desc: 'pure sculpted white-jade and soft-gold sacred lotus shrine medallion radiating clean gentle dawn light' },
  { id: 'domain_v30_n_9', el: 'Thánh Vực', isUnique: false, name: '« Quang Minh Hiểu Nhật Thánh Vực »', desc: 'crisp ivory-and-gold circular dawn-sun temple archway emblem framed by balanced golden laurel wreaths' },
];

const V30_SENSES_15 = [
  // Kiếm Vực: 3U + 0N = 3
  { id: 'sense_v30_u_1', el: 'Kiếm Vực', isUnique: true, name: '« Kiếm Tâm Thông Minh Thần Thức »', desc: 'razor-crisp platinum-gold ocular sword-star psychic sigil radiating concentric crystalline sword-qi ripples inside a forged steel-gold mind halo' },
  { id: 'sense_v30_u_2', el: 'Kiếm Vực', isUnique: true, name: '« Trảm Hồn Đoạn Niệm Kiếm Thức »', desc: 'piercing silver-indigo twin-crossed mind-blade iris emblem framed by floating shard feathers and electric sword-light arcs' },
  { id: 'sense_v30_u_3', el: 'Kiếm Vực', isUnique: true, name: '« Vô Thượng Kiếm Đế Uy Áp Thức »', desc: 'imperial white-gold crowned sword-eye sovereign psychic crest encircled by eight miniature levitating spirit swords' },
  // Trận Vực: 2U + 1N = 3
  { id: 'sense_v30_u_4', el: 'Trận Vực', isUnique: true, name: '« Thiên Cơ Diễn Toán Bát Quái Thức »', desc: 'luminous champagne-gold divine-eye astrolabe mind sigil nested inside rotating translucent jade Bagua calculation rings' },
  { id: 'sense_v30_u_5', el: 'Trận Vực', isUnique: true, name: '« Côn Lôn Bất Động Tâm Ấn Thức »', desc: 'unshakable golden-amber and nephrite-jade geometric fortress-mind seal radiating steady octagonal earth-ward ripples' },
  { id: 'sense_v30_n_1', el: 'Trận Vực', isUnique: false, name: '« Ngưng Thần Định Trận Linh Thức »', desc: 'clean carved celadon-jade and bronze circular meditation compass mind-emblem with crisp inner geometric focus ring' },
  // Minh Vực: 2U + 1N = 3
  { id: 'sense_v30_u_6', el: 'Minh Vực', isUnique: true, name: '« U Minh Nhiếp Hồn Tịch Diệt Thức »', desc: 'chilling obsidian-and-crimson sovereign underworld slit-eye psychic seal wrapped in thorny dark-silver chains and scarlet wisps' },
  { id: 'sense_v30_u_7', el: 'Minh Vực', isUnique: true, name: '« Luân Hồi Minh Vương Phán Thức »', desc: 'regal deep-plum and antique-gold Six-Paths judgment mind-mandala centered on an incandescent dark-ruby soul-mirror' },
  { id: 'sense_v30_n_2', el: 'Minh Vực', isUnique: false, name: '« Dạ Mục Dò Hồn Minh Thức »', desc: 'sleek charcoal-silver nocturnal crescent eye-sigil surrounded by a subtle dark-crimson spirit focus ring' },
  // Huyễn Vực: 2U + 1N = 3
  { id: 'sense_v30_u_8', el: 'Huyễn Vực', isUnique: true, name: '« Mộng Điệp Xuyên Không Huyễn Thức »', desc: 'iridescent silver-lavender prism-eye psychic sigil winged by crystalline star-butterflies and mirrored optical halo arcs' },
  { id: 'sense_v30_u_9', el: 'Huyễn Vực', isUnique: true, name: '« Cửu Vĩ Huyễn Tâm Mị Hoặc Thức »', desc: 'mesmerizing rose-gold and pearl-amethyst blooming spirit-lotus eye sigil framed by delicate drifting illusion-silk ribbons' },
  { id: 'sense_v30_n_3', el: 'Huyễn Vực', isUnique: false, name: '« Thủy Kính Ánh Nguyệt Huyễn Thức »', desc: 'serene aquamarine-and-silver ripple-mirror crescent psychic emblem with gentle luminous refraction' },
  // Thánh Vực: 2U + 1N = 3
  { id: 'sense_v30_u_10', el: 'Thánh Vực', isUnique: true, name: '« Thánh Quang Toàn Tri Thiên Mục Thức »', desc: 'transcendent white-gold winged Seraph all-seeing celestial eye sigil crowned with a radiant faceted diamond dawn halo' },
  { id: 'sense_v30_u_11', el: 'Thánh Vực', isUnique: true, name: '« Hồng Mông Đạo Tâm Sáng Thế Thức »', desc: 'primordial liquid-gold and iridescent starlight Dao-heart eye emblem ringed by miniature floating Creation astrolabe arcs' },
  { id: 'sense_v30_n_4', el: 'Thánh Vực', isUnique: false, name: '« Minh Tâm Tịnh Niệm Thánh Thức »', desc: 'pure ivory-jade and soft-gold sacred lotus-eye meditation seal radiating balanced sunlit clarity' },
];

const V30_REALMS_15 = [
  // Kiếm Vực: 2U + 1N = 3
  { id: 'realm_v30_u_1', el: 'Kiếm Vực', isUnique: true, name: '« Kiếm Trủng Cửu Thiên Thần Cảnh »', desc: 'floating panoramic miniature mountain-peak sword-sanctuary island bristling with monumental gleaming white-gold immortal blades beneath a golden sword-ring sky' },
  { id: 'realm_v30_u_2', el: 'Kiếm Vực', isUnique: true, name: '« Tử Tiêu Lôi Kiếm Đế Cảnh »', desc: 'levitating royal-indigo storm-peak sword citadel struck by crisp golden-violet lightning arcs within an ornate platinum astrolabe frame' },
  { id: 'realm_v30_n_1', el: 'Kiếm Vực', isUnique: false, name: '« Thanh Phong Kiếm Cốc Thần Cảnh »', desc: 'serene miniature jade-cliff sword-valley diorama island crowned with three neat gleaming steel-silver spirit blades' },
  // Trận Vực: 2U + 1N = 3
  { id: 'realm_v30_u_3', el: 'Trận Vực', isUnique: true, name: '« Thiên Đạo Bát Quái Đế Cung Cảnh »', desc: 'grand floating imperial jade-and-gold Daoist palace archipelago suspended inside colossal rotating golden Bagua rings' },
  { id: 'realm_v30_u_4', el: 'Trận Vực', isUnique: true, name: '« Côn Lôn Tổ Mạch Long Sơn Cảnh »', desc: 'majestic levitating golden-veined emerald mountain-range bastion island fortified by luminous jade ley-line towers' },
  { id: 'realm_v30_n_2', el: 'Trận Vực', isUnique: false, name: '« Linh Tuyền Tụ Khí Trận Cảnh »', desc: 'harmonious floating jade terraced courtyard island centered on a glowing golden-teal spirit spring fountain' },
  // Minh Vực: 2U + 1N = 3
  { id: 'realm_v30_u_5', el: 'Minh Vực', isUnique: true, name: '« Hoàng Tuyền U Đô Minh Đế Cảnh »', desc: 'dramatic floating obsidian underworld imperial city straddling a glowing crimson-silver river of souls framed by red spider-lily banks' },
  { id: 'realm_v30_u_6', el: 'Minh Vực', isUnique: true, name: '« Vĩnh Dạ Huyết Nguyệt Cổ Thành Cảnh »', desc: 'towering Gothic-Xianxia obsidian-and-dark-gold moonlit citadel spire perched beneath a glowing crimson eclipse moon halo' },
  { id: 'realm_v30_n_3', el: 'Minh Vực', isUnique: false, name: '« U Cốc Dạ Đăng Minh Cảnh »', desc: 'atmospheric dark-stone ravine pavilion island illuminated by warm crimson-and-silver floating spirit lanterns' },
  // Huyễn Vực: 2U + 1N = 3
  { id: 'realm_v30_u_7', el: 'Huyễn Vực', isUnique: true, name: '« Tinh Hải Mộng Điệp Hư Vô Cảnh »', desc: 'breathtaking floating translucent crystal-glass palace suspended in a miniature silver-indigo galaxy nebula surrounded by glowing star-butterflies' },
  { id: 'realm_v30_u_8', el: 'Huyễn Vực', isUnique: true, name: '« Thương Minh Bồng Lai Tiên Đảo Cảnh »', desc: 'mirage pearl-and-aquamarine floating coral-jade immortal island waterfall suspended inside shimmering rainbow-mist crystal rings' },
  { id: 'realm_v30_n_4', el: 'Huyễn Vực', isUnique: false, name: '« Nguyệt Ảnh Hoa Lâm Huyễn Cảnh »', desc: 'dreamy floating moonlit blossom-grove pavilion island reflected cleanly in a circular silver mirror-water disc' },
  // Thánh Vực: 2U + 1N = 3
  { id: 'realm_v30_u_9', el: 'Thánh Vực', isUnique: true, name: '« Cửu Thiên Thánh Giới Thiên Cung Cảnh »', desc: 'resplendent floating cathedral-white and spun-gold celestial Heaven-Palace island embraced by sculpted ivory-gold seraph wings and radiant sun-arches' },
  { id: 'realm_v30_u_10', el: 'Thánh Vực', isUnique: true, name: '« Hồng Mông Thái Sơ Sáng Thế Cảnh »', desc: 'transcendent primordial liquid-gold and iridescent starlight cosmic World-Tree citadel floating atop a glowing Genesis lotus nebula' },
  { id: 'realm_v30_n_5', el: 'Thánh Vực', isUnique: false, name: '« Bạch Ngọc Tiên Đàn Thánh Cảnh »', desc: 'pure white-jade and warm-gold floating celestial cloud-altar island bathed in clean gentle morning sunbeams' },
];

// =========================================================================
// BATCH 6 SPEC: 24 ECONOMY MODE ICONS + 4 REALM 3.0B OUTPOST ICONS (28)
// =========================================================================
const V30_BATCH6_ECONOMY_24 = [
  // /truytinh (6)
  { id: 'tt_kinh_tinh_ban', mode: '/truytinh', name: 'Kính Tinh Bàn Chiêm Tinh', el: 'Truy Tinh', rarity: 'Công Cụ', desc: 'Ornate antique-gold and midnight-sapphire Xianxia celestial brass astrolabe spyglass-disc inlaid with glowing star-chart runes and crystal lens' },
  { id: 'tt_binh_luu_ly', mode: '/truytinh', name: 'Bình Lưu Ly Thu Tinh', el: 'Truy Tinh', rarity: 'Linh Khí', desc: 'Faceted translucent indigo-crystal Xianxia starlight-catching bottle stoppered in filigree gold, trapping swirling golden-silver shooting-star motes inside' },
  { id: 'tt_tinh_huy', mode: '/truytinh', name: 'Tinh Huy Toái Phiến', el: 'Truy Tinh', rarity: 'Tinh Khí', desc: 'Radiant multifaceted silver-gold starlight crystal shard-cluster glowing cleanly with sharp four-point celestial sparkle highlights' },
  { id: 'tt_sao_bang', mode: '/truytinh', name: 'Lưu Tinh Sao Băng Hạch', el: 'Truy Tinh', rarity: 'Hiếm', desc: 'Dynamic diagonal incandescent sapphire-and-champagne-gold shooting-star meteorite gem trailing a crisp sculpted ribbon of stardust sparks' },
  { id: 'tt_nguyet_hoa', mode: '/truytinh', name: 'Nguyệt Hoa Ngọc Liên', el: 'Truy Tinh', rarity: 'Tiên Phẩm', desc: 'Luminous pearlescent moon-silver blossoming crystal flower cradling a glowing crescent moonstone pearl in sculpted silver petals' },
  { id: 'tt_tinh_van', mode: '/truytinh', name: 'Tinh Vân Thần Châu', el: 'Truy Tinh', rarity: 'Thần Thoại', desc: 'Breathtaking translucent spherical cosmic nebula orb swirling inside with rose-gold, sapphire and violet miniature galaxies ringed by a slim gold astrolabe' },
  // /batdiep (6)
  { id: 'bd_vot_to_tien', mode: '/batdiep', name: 'Vợt Tơ Tiên Bắt Điệp', el: 'Bắt Điệp', rarity: 'Công Cụ', desc: 'Graceful carved pale-jade and champagne-gold Xianxia butterfly-catching net with shimmering gossamer iridescent silk mesh and tiny gold bell tassel' },
  { id: 'bd_chuong_gio', mode: '/batdiep', name: 'Chuông Gió Dẫn Điệp', el: 'Bắt Điệp', rarity: 'Phụ Trợ', desc: 'Delicate translucent celadon-glass and spun-gold floral wind-chime bell hung with glowing silk wish-ribbons and tiny porcelain butterfly charms' },
  { id: 'bd_phan_tien', mode: '/batdiep', name: 'Phấn Tiên Hương Điệp', el: 'Bắt Điệp', rarity: 'Mồi Dụ', desc: 'Exquisite lotus-shaped carved rose-jade cosmetic-style spirit-pollen jar overflowing gently with shimmering pastel-gold and pink luminous fairy pollen' },
  { id: 'bd_diep_xuan_ha', mode: '/batdiep', name: 'Linh Điệp Xuân Hạ', el: 'Bắt Điệp', rarity: 'Linh Điệp', desc: 'Radiant oversized Xianxia spring-summer spirit butterfly with vibrant sakura-gold, emerald-jade and sunlit-amber stained-glass wings' },
  { id: 'bd_diep_thu_dong', mode: '/batdiep', name: 'Huyền Điệp Thu Đông', el: 'Bắt Điệp', rarity: 'Thần Điệp', desc: 'Ethereal autumn-winter celestial spirit butterfly combining frost-sapphire crystal and maple-crimson liquid-gold wing filigree' },
  { id: 'bd_linh_mat', mode: '/batdiep', name: 'Linh Mật Bách Hoa', el: 'Bắt Điệp', rarity: 'Đặc Sản', desc: 'Chubby faceted crystal nectar vial filled with glowing liquid amber-gold celestial flower honey sealed by a carved golden bee-and-blossom cork' },
  // /thuongdoan (6)
  { id: 'td_phi_thuyen_t1', mode: '/thuongdoan', name: 'Linh Chu Thương Đoàn (Cấp 1)', el: 'Thương Đoàn', rarity: 'Linh Chu T1', desc: 'Charming sculpted carved-cedar and jade-trimmed Xianxia flying merchant sky-skiff with billowing ivory silk sails and glowing teal spirit-lift lantern below' },
  { id: 'td_phi_thuyen_t4', mode: '/thuongdoan', name: 'Hoàng Kim Thiên Chu Chí Tôn (Cấp 4)', el: 'Thương Đoàn', rarity: 'Thiên Chu T4', desc: 'Majestic multi-deck gilded imperial golden-jade Xianxia sky-galleon flagship adorned with carved golden dragon-prow, crimson-gold silk sails and glowing formation ring' },
  { id: 'td_kien_hang_si', mode: '/thuongdoan', name: 'Kiện Hàng Linh Bảo Thương Hội', el: 'Thương Đoàn', rarity: 'Hàng Hóa', desc: 'Opulent ironwood-and-gold-banded Xianxia merchant treasure crate tied in crimson imperial seal-ribbons overflowing subtly with glowing jade ingots and silk scrolls' },
  { id: 'td_hai_do_cuu_chau', mode: '/thuongdoan', name: 'Hải Đồ Cửu Châu Thương Lộ', el: 'Thương Đoàn', rarity: 'Hải Đồ', desc: 'Unfurled glowing golden-parchment Xianxia aerial trade-route scroll mounted on carved white-jade rollers displaying crisp luminous compass stars and island peaks' },
  { id: 'td_bao_linh_khi', mode: '/thuongdoan', name: 'Bão Linh Khí Hải Vực', el: 'Thương Đoàn', rarity: 'Sự Kiện', desc: 'Dramatic stylized swirling sapphire-indigo and crackling golden spirit-typhoon vortex crest framing a tiny glowing warning compass needle' },
  { id: 'td_an_thuong_hoi', mode: '/thuongdoan', name: 'Kim Ấn Thương Hội Cửu Châu', el: 'Thương Đoàn', rarity: 'Tín Vật', desc: 'Heavy imperial sculpted burnished-gold square Merchant Guild Seal topped with a carved jade fortune-pixiu finial and crimson silk tassel' },
  // /tulong (6)
  { id: 'tl_tran_ban_bat_quai', mode: '/tulong', name: 'Trận Bàn Bát Quái Tầm Long', el: 'Tụ Long', rarity: 'Công Cụ', desc: 'Intricate carved bronze-gold and nephrite-jade Feng-Shui Dragon-Vein Luopan compass disc with rotating concentric golden Bagua rings and luminous magnetic needle' },
  { id: 'tl_linh_thach_moi', mode: '/tulong', name: 'Linh Thạch Mồi Khai Mạch', el: 'Tụ Long', rarity: 'Vật Liệu', desc: 'Glowing cluster of faceted cyan-gold spirit-stone crystal prisms bound cleanly by a golden Daoist talisman cord to attract underground dragon-vein qi' },
  { id: 'tl_tran_ky', mode: '/tulong', name: 'Tụ Long Trận Kỳ', el: 'Tụ Long', rarity: 'Trận Kỳ', desc: 'Crisp diagonal imperial vermilion-and-gold embroidered triangular Daoist array banner mounted on a carved obsidian-jade spear-pole radiating golden seal light' },
  { id: 'tl_dia_hoa_xung', mode: '/tulong', name: 'Địa Hỏa Xung Mạch', el: 'Tụ Long', rarity: 'Hiểm Họa', desc: 'Dramatic cracked dark-basalt earth medallion erupting cleanly upward with crisp molten-orange-gold magma flame fissures (strictly bounded inside safe margin)' },
  { id: 'tl_nguyen_khoi_cuc_pham', mode: '/tulong', name: 'Nguyên Khối Long Tinh Cực Phẩm', el: 'Tụ Long', rarity: 'Cực Phẩm', desc: 'Raw majestic cracked dark-jade dragon-vein geode revealing a blindingly lustrous imperial gold-and-emerald crystalline dragon-heart cluster inside' },
  { id: 'tl_long_mach_cuc', mode: '/tulong', name: 'Long Mạch Cực Phẩm Đế Ấn', el: 'Tụ Long', rarity: 'Thần Thoại', desc: 'Transcendent golden dragon-vein ley-line nexus emblem showing twin luminous liquid-gold earth-dragons swirling around a floating imperial jade mountain-crystal' },
];

const V30_BATCH6_OUTPOSTS_4 = [
  { id: 'vg_bld_don_dien', name: 'Đồn Điền Khai Hoang', el: 'Vạn Giới 3.0B • Kinh Tế Tiền Đồn', rarity: 'Tiền Đồn', desc: 'Isometric miniature Xianxia frontier reclamation farmstead outpost featuring terraced golden-grain spirit paddies, bamboo irrigation waterwheel, timber watch-granary with teal-tiled roof and glowing jade boundary lanterns' },
  { id: 'vg_bld_tien_don_quan', name: 'Quân Trại Tiền Tuyến', el: 'Vạn Giới 3.0B • Quân Sự Tiền Đồn', rarity: 'Tiền Đồn', desc: 'Isometric miniature Xianxia fortified forward military war-camp outpost enclosed by iron-bound timber palisades, crimson-gold war-banners, armored command tent, ballista watchtower and glowing golden formation brazier' },
  { id: 'vg_bld_tram_khoang', name: 'Trạm Khai Khoáng', el: 'Vạn Giới 3.0B • Tài Nguyên Tiền Đồn', rarity: 'Tiền Đồn', desc: 'Isometric miniature Xianxia spirit-ore mining outpost built into a crystalline basalt cliffside with wooden timber mine-shaft arch, pulley hoist crane, glowing cyan-gold crystal ore carts and smelting chimney' },
  { id: 'vg_bld_phe_tich', name: 'Phế Tích Tiền Đồn', el: 'Vạn Giới 3.0B • Thám Hiểm Tiền Đồn', rarity: 'Tiền Đồn', desc: 'Isometric miniature ancient weathered Xianxia frontier outpost ruin featuring fractured carved white-jade archways, moss-draped broken pagoda pillars, dormant cracked golden teleport-formation slab and mysterious glowing amber rune fragments' },
];

// =========================================================================
// BATCH BUILDERS (482 TOTAL ASSETS / 298 NEW EMOJI KEYS)
// =========================================================================
function buildBatch1Items() {
  const out = [];

  for (const v of V30_VAMPIRE_LINES) {
    const vampSpeciesLock =
      `STRICT VAMPIRE FACTION RULES: 100% FEMALE Gothic-Xianxia Vampire Progenitor. EYES: ${v.eyeSpec} (MANDATORY 100% glowing crimson eyes). EARS: Short 35-degree sleek pointed Vampire ears (~1/2 Elf ear length; strictly ZERO long horizontal Elf ears, ZERO animal/beast ears). HAIR: ${v.hairSpec} (strictly preserve this exact authentic Gothic hair palette from reference).`;

    // 1. Base (emoji_key = v.id)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: v.id,
      uid: v.id,
      emoji_key: v.id,
      owner_pet_id: v.id,
      name_vi: `${v.baseName} — Bản Gốc`,
      category: 'Batch 1 — Tộc Vampire Huyết Tộc (Bản Gốc)',
      sub_category: 'pet_base',
      element: v.el,
      rarity: 'Tối Thượng',
      stage: 'Bản Gốc (Base)',
      gender: 'female',
      target_rel_path: `assets/pets/${v.id}.webp`,
      target_asset_path: `assets/pets/${v.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: [...v.refImages, 'kemo_base_ref_lac_anh.webp'],
      identity_references: [...v.refImages],
      usage_vi: `Linh Thú Tộc Vampire mới hệ ${v.el} (${v.domainElement}) — Gacha /roll & Đột phá Chân Thần / Hồn Nguyên.`,
      prompt_en: `FROM-SCRATCH AAA Gothic-Xianxia painterly character illustration matching SuMi luxury rendering quality and directly honoring ${v.refImages.join(' + ')}. ${COMMON_HUMAN_LOCK} ${vampSpeciesLock} POSE & EXPRESSION: ${v.poseSpec}. SUBJECT (${v.baseName} Base, ${v.el}): ${v.baseVisual}.`,
      negative_constraints: NEG_VAMPIRE_COMMON,
    });

    // 2. Evo (Chân Thần — emoji_key <= 32 chars)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: `${v.id}_evo`,
      uid: `${v.id}_evo`,
      emoji_key: v.evoEmojiKey,
      owner_pet_id: v.id,
      name_vi: v.evoName,
      category: 'Batch 1 — Tộc Vampire Huyết Tộc (Chân Thần)',
      sub_category: 'pet_evo',
      element: v.el,
      rarity: 'Tối Thượng Chân Thần',
      stage: 'Chân Thần (Evo)',
      gender: 'female',
      target_rel_path: `assets/pets/${v.id}_evo.webp`,
      target_asset_path: `assets/pets/${v.id}_evo.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: [...v.refImages, 'kemo_evo_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${v.id}.webp`, ...v.refImages],
      usage_vi: `Dạng Tiến Hóa Chân Thần của ${v.baseName}.`,
      prompt_en: `FROM-SCRATCH AAA Gothic-Xianxia painterly character illustration maintaining 100% face, authentic Gothic hair palette, short 35-degree Vampire ears, and glowing red eye continuity with ${v.id}.webp while ascending to Chân Thần tier. ${COMMON_HUMAN_LOCK} ${vampSpeciesLock} POSE & EXPRESSION: ${v.poseSpec}. SUBJECT (${v.evoName}, ${v.el}): ${v.evoVisual}.`,
      negative_constraints: NEG_VAMPIRE_COMMON,
    });

    // 3. Hồn Nguyên Full Splash (emoji_key: null — 0 Discord emoji per economy rule!)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: `${v.id}_hon_nguyen`,
      uid: `${v.id}_hon_nguyen`,
      emoji_key: null,
      owner_pet_id: v.id,
      name_vi: `${v.hnName} — Hồn Nguyên Splash`,
      category: 'Batch 1 — Tộc Vampire Huyết Tộc (Hồn Nguyên Splash)',
      sub_category: 'pet_hon_nguyen',
      element: v.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Hồn Nguyên (Splash)',
      gender: 'female',
      target_rel_path: `assets/pets/${v.id}_hon_nguyen.webp`,
      target_asset_path: `assets/pets/${v.id}_hon_nguyen.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'Full Splash Asset (Không nạp Discord Emoji — dùng *_hn Medallion)',
      canvas_spec: STD_CANVAS_1254_NO_EMOJI,
      style_references: [...v.refImages, 'kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'],
      identity_references: [`assets/pets/${v.id}.webp`, `assets/pets/${v.id}_evo.webp`],
      usage_vi: `Ảnh toàn thân Hồn Nguyên của ${v.hnName} dùng trên /profile, Battle Card & Wiki (không tốn slot Emoji Vault).`,
      prompt_en: `FROM-SCRATCH AAA Gothic-Xianxia painterly full-body Hồn Nguyên sovereign illustration maintaining 100% facial, authentic Gothic hair palette, short 35-degree Vampire ear, and glowing red eye continuity with ${v.id}_evo.webp. ${COMMON_HUMAN_LOCK} ${vampSpeciesLock} POSE & EXPRESSION: ${v.poseSpec}. SUBJECT (${v.hnName} — Hồn Nguyên, ${v.el}): ${v.hnVisual}.`,
      negative_constraints: NEG_VAMPIRE_COMMON,
    });

    // 4. Hồn Nguyên Circular Filigree Medallion (*_hn.webp — emoji_key <= 32 chars)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: `${v.id}_hn`,
      uid: `${v.id}_hn`,
      emoji_key: v.hnEmojiKey,
      owner_pet_id: v.id,
      name_vi: `Huy Hiệu Medallion Hồn Nguyên • ${v.hnName}`,
      category: 'Batch 1 — Medallion Hồn Nguyên Vampire',
      sub_category: 'hon_nguyen_portrait_crest',
      element: v.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Hồn Nguyên Medallion (512×512)',
      gender: 'female',
      target_rel_path: `assets/hon_nguyen_icons/${v.id}_hn.webp`,
      target_asset_path: `assets/hon_nguyen_icons/${v.id}_hn.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: MEDALLION_CANVAS_512,
      style_references: [
        'hn_medallion_ref_1_vinh_da_elf.jpg',
        'hn_medallion_ref_2_tu_nguc_elf.jpg',
        'hn_medallion_ref_3_hoang_tuyen_elf.jpg',
        ...v.refImages,
      ],
      identity_references: [`assets/pets/${v.id}_hon_nguyen.webp`, ...v.refImages],
      usage_vi: `Huy hiệu tròn Medallion Hồn Nguyên đại diện của ${v.hnName} trên /profile, Wiki & Discord Emoji.`,
      prompt_en:
        `FROM-SCRATCH ultra-detailed semi-realistic Gothic-Xianxia CG painting matching the luminous porcelain-jade skin subsurface glow, micro-rendered individual hair strands, sculpted obsidian-and-gold filigree collar/crown, gemstone refraction, and 3D circular filigree medallion architecture of hn_medallion_ref_1_vinh_da_elf.jpg..3 (NEVER flat 2D cel anime, NEVER chibi). CRITICAL STYLE-VS-IDENTITY LOCK: Use hn_medallion_ref_*.jpg STRICTLY ONLY for CG rendering quality and circular 3D medallion framing — NEVER copy long horizontal Elf ears! ${vampSpeciesLock} MEDALLION COMPOSITION: ${v.medallionPose}. Tight bust centered inside an ornate blood-obsidian & burnished-gold circular filigree bezel filling ~90-94% on pure #000000 pitch-black exterior (4 corners alpha == 0); crown spire breaks subtly above 12 o’clock rim; faceted crimson-ruby compass jewels at 12/9/6/3 o’clock; ${v.medallionCrest}; rich dark-velvet blood-obsidian backdrop strictly INSIDE medallion circle (0 outer smoke bleed, 0 text).`,
      negative_constraints: NEG_VAMPIRE_MEDALLION,
    });

    // 5. Frame Chân Thần 10/10 (emoji_key: null)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: `frame_bond_${v.id}`,
      uid: `frame_bond_${v.id}`,
      emoji_key: null,
      owner_pet_id: v.id,
      name_vi: `Khung Chân Thần • ${v.baseName}`,
      category: 'Batch 1 — Khung Chân Thần 10/10 Vampire',
      sub_category: 'bond_avatar_frame',
      element: v.el,
      rarity: 'Chân Thần',
      stage: 'Khung Chân Thần 10/10',
      gender: 'none',
      target_rel_path: `assets/frames/frame_bond_${v.id}.png`,
      target_asset_path: `assets/frames/frame_bond_${v.id}.png`,
      target_vault_guild_id: null,
      target_vault_label: 'Avatar Frame PNG (Không nạp Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...V30_FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${v.id}_evo.webp`],
      usage_vi: `Khung Avatar Chân Thần (Thiện Cảm 10/10) của ${v.baseName} theo chuẩn Khung Hữu Cơ Đời Đầu.`,
      prompt_en:
        `Create one luxury SuMi Gothic-Xianxia circular Discord Avatar Portrait Frame from scratch strictly honoring the early-Kemonomimi ornate organic frame craft of frame_bond_huyet_nguyet_thien_lang_nu.png and frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty center circle diameter ~70–72% (100% pure alpha == 0 transparent inside with zero inward intrusion), organic sculpted filigree band ~13–15% width with graceful dynamic ribbon tails staying inside ~95% safe canvas, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${v.baseName} Chân Thần — ${v.el}): ${v.frameMotif}. Pure Blood-Crimson, obsidian-silver & burnished-gold palette. STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });

    // 6. Frame Hồn Nguyên (emoji_key: null)
    out.push({
      index: out.length + 1,
      batch: 1,
      id: `frame_hon_nguyen_${v.id}`,
      uid: `frame_hon_nguyen_${v.id}`,
      emoji_key: null,
      owner_pet_id: v.id,
      name_vi: `Khung Hồn Nguyên • ${v.hnName}`,
      category: 'Batch 1 — Khung Hồn Nguyên Vampire',
      sub_category: 'hon_nguyen_avatar_frame',
      element: v.el,
      rarity: 'Tối Thượng Hồn Nguyên',
      stage: 'Khung Hồn Nguyên',
      gender: 'none',
      target_rel_path: `assets/frames/frame_hon_nguyen_${v.id}.png`,
      target_asset_path: `assets/frames/frame_hon_nguyen_${v.id}.png`,
      target_vault_guild_id: null,
      target_vault_label: 'Avatar Frame PNG (Không nạp Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...V30_FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${v.id}_hon_nguyen.webp`, `assets/frames/frame_bond_${v.id}.png`],
      usage_vi: `Khung Avatar tối cao Hồn Nguyên của ${v.hnName} theo chuẩn Khung Hữu Cơ Đời Đầu.`,
      prompt_en:
        `Create one supreme Hồn Nguyên luxury SuMi Gothic-Xianxia circular Discord Avatar Portrait Frame ascending dramatically beyond frame_bond_${v.id}.png and strictly honoring the opulent early-Kemonomimi ornate organic craft of frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png and frame_bond_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty center circle diameter ~70–72% (pure alpha == 0 transparent inside), lush multi-layered organic filigree band ~15–17% radial thickness with towering 12 o’clock sovereign crown spire, flowing wine-crimson silk ribbons and suspended gold-chain ruby drops at 9/6/3 o’clock cleanly inside ~95%, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${v.hnName} — ${v.el}): ${v.frameMotif}, crowned with monumental Progenitor Vampire regalia. STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });
  }

  // 15 Huyết Vực Cứu Cực × 3 stages = 45 assets (15 emoji_keys on _s3 only!)
  const hvStages = [
    {
      code: 's1',
      label: 'Dạng 1: Nguyên Bản',
      tierText:
        'Stage 1 Ultimate Huyết Vực base form: razor-clean iconic Gothic-Xianxia silhouette carved in polished Obsidian, glowing Blood-Crimson crystal heart, and draped Burnished-Gold-Chain clasps',
    },
    {
      code: 's2',
      label: 'Dạng 2: Thức Tỉnh',
      tierText:
        'Stage 2 Chân Thần Awakened Huyết Vực visibly ascending beyond Stage 1: expanded Gothic blood-rose cathedral spires, twin interlocking concentric Burnished-Gold-Chain rings, suspended faceted crimson ruby drops strictly inside safe margin',
    },
    {
      code: 's3',
      label: 'Dạng 3: Hồn Nguyên',
      tierText:
        'Stage 3 Peak Hồn Nguyên Sovereign Huyết Vực pinnacle: monumental sculpted Blood-Crimson & Obsidian sovereign eclipse crown halo, luminous floating golden chain-mandala rings, glowing ruby dust motes completely unclipped inside ~76% fill',
    },
  ];

  for (const v of V30_VAMPIRE_LINES) {
    const slots = [
      { kind: 'sig_domain', subCat: 'huyet_vuc_domain', labelVi: 'Huyết Vực (Linh Vực Cứu Cực)', nameVi: v.huyetVuc.domainName, desc: v.huyetVuc.domainDesc },
      { kind: 'sig_sense', subCat: 'huyet_vuc_sense', labelVi: 'Huyết Thức (Thần Thức Cứu Cực)', nameVi: v.huyetVuc.senseName, desc: v.huyetVuc.senseDesc },
      { kind: 'sig_realm', subCat: 'huyet_vuc_realm', labelVi: 'Huyết Cảnh (Thần Cảnh Cứu Cực)', nameVi: v.huyetVuc.realmName, desc: v.huyetVuc.realmDesc },
    ];
    for (const sl of slots) {
      for (const st of hvStages) {
        const uid = `${sl.kind}_${v.slug}_${st.code}`;
        const hasEmoji = st.code === 's3';
        out.push({
          index: out.length + 1,
          batch: 1,
          id: uid,
          uid,
          emoji_key: hasEmoji ? uid : null,
          owner_pet_id: v.id,
          category: `Batch 1 — 15 Huyết Vực Cứu Cực (${sl.labelVi})`,
          sub_category: sl.subCat,
          element: v.domainElement,
          rarity: 'Cứu Cực',
          stage: st.label,
          stage_code: st.code,
          name_vi: `${sl.nameVi} — ${st.label}`,
          target_rel_path: `assets/domains/${uid}.webp`,
          target_asset_path: `assets/domains/${uid}.webp`,
          target_vault_guild_id: hasEmoji ? V30_EMOJI_VAULT_GUILDS[0].id : null,
          target_vault_label: hasEmoji ? 'Vault Emoji #1..#12 Auto-Spillover (L2 _s3 Consolidation)' : 'Web/Card Stage Asset (Dùng Emoji _s3)',
          canvas_spec: hasEmoji ? STD_CANVAS_1254_WITH_EMOJI : STD_CANVAS_1254_NO_EMOJI,
          style_references: ['domain_ref.webp'],
          identity_references: st.code === 's1' ? [] : [`assets/domains/${sl.kind}_${v.slug}_s1.webp`],
          usage_vi: `${sl.labelVi} độc quyền cho ${v.baseName} (${st.label}) — Thuần Huyết Sắc / Hắc Diệu Thạch / Xích Vàng.`,
          prompt_en: `${ISOLATED_RELIC_PREFIX} STRICT HUYẾT VỰC PALETTE LOCK: Pure Blood-Crimson (#9B0A1E -> #E11D48), Polished Obsidian (#09060A), and Burnished-Gold-Chain (#D4AF37) ONLY — STRICTLY ZERO purple/cyan neon, ZERO magenta cyberpunk glow. SUBJECT (${sl.nameVi} — ${st.label}, ${v.domainElement} for ${v.hnName}): ${sl.desc}. EVOLUTION TIER: ${st.tierText}. Isolated centered circular emblem cleanly bounded inside ~76% fill with 0 outer smoke bleed to canvas edges.`,
          negative_constraints: NEG_HUYET_VUC_COMMON,
        });
      }
    }
  }

  return out;
}

function buildBatch2Items() {
  const out = [];

  for (const p of V30_GEN2_PETS) {
    const isElf = p.group === 'Elf';
    const isAngel = p.group === 'Angel';
    const isKemo = p.group === 'Kemonomimi';

    const speciesLock = isElf
      ? 'STRICT ELF SPECIES LOCK: Anti-hero high-aristocracy Female High Elf strictly anchoring on elf_female_antihero_ref.jpg with long horizontal pointed Elf ears (ZERO animal ears), slight low-angle upward camera and cold arrogant "slay" downward sovereign gaze.'
      : isAngel
        ? 'STRICT ANGEL SPECIES LOCK: Radiant multi-wing sacred Angel with human ears ONLY (ZERO pointed Elf ears, ZERO animal ears), strictly harmonious symmetrical feathered angel wings and slender human hands.'
        : 'STRICT KEMONOMIMI SPECIES LOCK: Authentic sacred beast/spirit Kemonomimi maiden with natural flattering eye-level portrait angle and genuine spirit warmth (STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl).';

    const baseRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_base_ref_lac_anh.webp'] : ['kemo_base_ref_lac_anh.webp'];
    const evoRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_evo_ref_lac_anh.webp'] : ['kemo_evo_ref_lac_anh.webp', 'kemo_base_ref_lac_anh.webp'];
    const hnRefs = isElf ? ['elf_female_antihero_ref.jpg', 'kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'] : ['kemo_hn_ref_hong_mong.webp', 'kemo_hn_ref_lac_anh.webp'];

    const negChar = isElf
      ? 'male, boy, animal ears, fox ears, cat ears, deer antlers, dragon horns, extra limbs, extra hands, mangled fingers, text, watermark, square border, grey smog edges, cropped feet or crown'
      : isAngel
        ? 'male, boy, pointed elf ears, horizontal elf ears, animal ears, fox ears, cat ears, bird claws on human legs, extra limbs, extra hands, mangled fingers, text, watermark, square border, grey smog edges, cropped feet or crown'
        : 'male, boy, pointed elf ears, horizontal elf ears, long elf ears, anti-hero scowl, sneer, cruel frown, animal claws on human feet, extra limbs, extra hands, mangled fingers, double ears, text, watermark, square border, grey smog edges, cropped feet or crown';

    const negMedallion = isElf
      ? 'male, boy, animal ears, fox ears, cat ears, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border'
      : isAngel
        ? 'male, boy, pointed elf ears, horizontal elf ears, animal ears, fox ears, cat ears, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border'
        : 'male, boy, pointed elf ears, horizontal elf ears, long elf ears, anti-hero scowl, downward sneer, flat 2D cel anime, chibi, outer glow bleeding into black background, full body, text, watermark, square border, double ears';

    // 1. Base (emoji_key = p.id)
    out.push({
      index: out.length + 1, batch: 2, id: p.id, uid: p.id, emoji_key: p.id, owner_pet_id: p.id,
      name_vi: `${p.baseName} — Bản Gốc`,
      category: `Batch 2 — Gen-2 ${p.group} Mới (Bản Gốc)`,
      sub_category: 'pet_base', element: p.el, rarity: 'Tối Thượng', stage: 'Bản Gốc (Base)', gender: 'female',
      target_rel_path: `assets/pets/${p.id}.webp`, target_asset_path: `assets/pets/${p.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI, style_references: baseRefs, identity_references: [],
      usage_vi: `Linh Thú Gen-2 ${p.group} mới hệ ${p.el} — Gacha /roll & Đột phá Chân Thần / Hồn Nguyên.`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly character illustration matching SuMi style_references. ${COMMON_HUMAN_LOCK} ${speciesLock} SUBJECT (${p.baseName} Base, ${p.el}): ${p.speciesNote}. ${p.baseVisual}.`,
      negative_constraints: negChar,
    });

    // 2. Evo (Chân Thần — emoji_key = p.id + '_evo')
    out.push({
      index: out.length + 1, batch: 2, id: `${p.id}_evo`, uid: `${p.id}_evo`, emoji_key: `${p.id}_evo`, owner_pet_id: p.id,
      name_vi: p.evoName,
      category: `Batch 2 — Gen-2 ${p.group} Mới (Chân Thần)`,
      sub_category: 'pet_evo', element: p.el, rarity: 'Tối Thượng Chân Thần', stage: 'Chân Thần (Evo)', gender: 'female',
      target_rel_path: `assets/pets/${p.id}_evo.webp`, target_asset_path: `assets/pets/${p.id}_evo.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI, style_references: evoRefs, identity_references: [`assets/pets/${p.id}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần của ${p.baseName}.`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly character illustration maintaining 100% face, hair, and species ear/horn/wing continuity with ${p.id}.webp while ascending to Chân Thần tier. ${COMMON_HUMAN_LOCK} ${speciesLock} SUBJECT (${p.evoName}, ${p.el}): ${p.evoVisual}.`,
      negative_constraints: negChar,
    });

    // 3. Hồn Nguyên Full Splash (emoji_key: null)
    out.push({
      index: out.length + 1, batch: 2, id: `${p.id}_hon_nguyen`, uid: `${p.id}_hon_nguyen`, emoji_key: null, owner_pet_id: p.id,
      name_vi: `${p.hnName} — Hồn Nguyên Splash`,
      category: `Batch 2 — Gen-2 ${p.group} Mới (Hồn Nguyên Splash)`,
      sub_category: 'pet_hon_nguyen', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Hồn Nguyên (Splash)', gender: 'female',
      target_rel_path: `assets/pets/${p.id}_hon_nguyen.webp`, target_asset_path: `assets/pets/${p.id}_hon_nguyen.webp`,
      target_vault_guild_id: null, target_vault_label: 'Full Splash Asset (Không nạp Discord Emoji — dùng *_hn Medallion)',
      canvas_spec: STD_CANVAS_1254_NO_EMOJI, style_references: hnRefs, identity_references: [`assets/pets/${p.id}.webp`, `assets/pets/${p.id}_evo.webp`],
      usage_vi: `Ảnh toàn thân Hồn Nguyên của ${p.hnName} (hiển thị /profile, Battle Card & Wiki).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia painterly character illustration maintaining 100% identity continuity with ${p.id}_evo.webp while ascending to supreme Hồn Nguyên sovereign majesty. ${COMMON_HUMAN_LOCK} ${speciesLock} SUBJECT (${p.hnName} — Hồn Nguyên, ${p.el}): ${p.hnVisual}.`,
      negative_constraints: negChar,
    });

    // 4. Hồn Nguyên Medallion (*_hn.webp — emoji_key = p.id + '_hn')
    out.push({
      index: out.length + 1, batch: 2, id: `${p.id}_hn`, uid: `${p.id}_hn`, emoji_key: `${p.id}_hn`, owner_pet_id: p.id,
      name_vi: `Huy Hiệu Medallion Hồn Nguyên • ${p.hnName}`,
      category: `Batch 2 — Medallion Hồn Nguyên Gen-2 (${p.group})`,
      sub_category: 'hon_nguyen_portrait_crest', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Hồn Nguyên Medallion (512×512)', gender: 'female',
      target_rel_path: `assets/hon_nguyen_icons/${p.id}_hn.webp`, target_asset_path: `assets/hon_nguyen_icons/${p.id}_hn.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id, target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: MEDALLION_CANVAS_512,
      style_references: ['hn_medallion_ref_1_vinh_da_elf.jpg', 'hn_medallion_ref_2_tu_nguc_elf.jpg', 'hn_medallion_ref_3_hoang_tuyen_elf.jpg'],
      identity_references: [`assets/pets/${p.id}_hon_nguyen.webp`],
      usage_vi: `Huy hiệu tròn Medallion Hồn Nguyên hiển thị trên /profile, Wiki & Discord Emoji cho ${p.hnName}.`,
      prompt_en:
        `FROM-SCRATCH ultra-detailed semi-realistic fantasy/Xianxia CG painting matching the luminous porcelain-jade skin subsurface glow, micro-rendered individual hair strands, sculpted metallic collar & crown filigree, gemstone refraction, and 3D circular filigree medallion architecture of hn_medallion_ref_1_vinh_da_elf.jpg..3 (NEVER flat 2D cel anime, NEVER chibi). CRITICAL STYLE-VS-IDENTITY SEPARATION: Use hn_medallion_ref_*.jpg STRICTLY ONLY for CG rendering quality and circular 3D medallion framing; take 100% character identity, hair, eyes, species traits, crown, and exact temperament from ${p.id}_hon_nguyen.webp: ${p.medallionVibe}. ${speciesLock} MEDALLION COMPOSITION: Tight head, neck & upper-shoulder bust centered inside ornate circular filigree bezel filling ~90-94% on pure #000000 exterior (4 corners alpha == 0); crown spire breaks gently over 12 o’clock rim; faceted compass jewels at 12/9/6/3 o’clock; ${p.medallionCrest}; rich dark-velvet elemental backdrop strictly INSIDE circle (0 outer smoke bleed, 0 text).`,
      negative_constraints: negMedallion,
    });

    // 5. Khung Chân Thần 10/10 (Early-Kemonomimi Ornate Organic Frame Renaissance, emoji_key: null)
    out.push({
      index: out.length + 1, batch: 2, id: `frame_bond_${p.id}`, uid: `frame_bond_${p.id}`, emoji_key: null, owner_pet_id: p.id,
      name_vi: `Khung Chân Thần • ${p.baseName}`,
      category: `Batch 2 — Khung Chân Thần 10/10 Gen-2 (${p.group})`,
      sub_category: 'bond_avatar_frame', element: p.el, rarity: 'Chân Thần', stage: 'Khung Chân Thần 10/10', gender: 'none',
      target_rel_path: `assets/frames/frame_bond_${p.id}.png`, target_asset_path: `assets/frames/frame_bond_${p.id}.png`,
      target_vault_guild_id: null, target_vault_label: 'Avatar Frame PNG (Không nạp Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...V30_FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${p.id}_evo.webp`],
      usage_vi: `Khung Avatar Chân Thần (Thiện Cảm 10/10) của ${p.baseName} theo chuẩn Khung Hữu Cơ Đời Đầu.`,
      prompt_en:
        `Create one luxury SuMi Xianxia circular Discord Avatar Portrait Frame from scratch strictly honoring the early-Kemonomimi ornate organic sculpted craft of frame_bond_huyet_nguyet_thien_lang_nu.png and frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty center circle diameter ~70–72% (100% pure alpha == 0 transparent inside), organic sculpted filigree band ~13–15% width with graceful dynamic silk ribbons & hanging gem-chain drops staying cleanly inside ~95%, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${p.baseName} Chân Thần — ${p.el}, ${p.group}): ${p.frameMotif}. STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });

    // 6. Khung Hồn Nguyên (Early-Kemonomimi Ornate Organic Frame Renaissance, emoji_key: null)
    out.push({
      index: out.length + 1, batch: 2, id: `frame_hon_nguyen_${p.id}`, uid: `frame_hon_nguyen_${p.id}`, emoji_key: null, owner_pet_id: p.id,
      name_vi: `Khung Hồn Nguyên • ${p.hnName}`,
      category: `Batch 2 — Khung Hồn Nguyên Gen-2 (${p.group})`,
      sub_category: 'hon_nguyen_avatar_frame', element: p.el, rarity: 'Tối Thượng Hồn Nguyên', stage: 'Khung Hồn Nguyên', gender: 'none',
      target_rel_path: `assets/frames/frame_hon_nguyen_${p.id}.png`, target_asset_path: `assets/frames/frame_hon_nguyen_${p.id}.png`,
      target_vault_guild_id: null, target_vault_label: 'Avatar Frame PNG (Không nạp Discord Emoji)',
      canvas_spec: FRAME_CANVAS_1000,
      style_references: [...V30_FRAME_REF_FILENAMES],
      identity_references: [`assets/pets/${p.id}_hon_nguyen.webp`, `assets/frames/frame_bond_${p.id}.png`],
      usage_vi: `Khung Avatar tối cao Hồn Nguyên của ${p.hnName} theo chuẩn Khung Hữu Cơ Đời Đầu.`,
      prompt_en:
        `Create one supreme Hồn Nguyên luxury SuMi Xianxia circular Discord Avatar Portrait Frame ascending beyond frame_bond_${p.id}.png and strictly honoring the opulent early-Kemonomimi ornate organic craft of frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png and frame_bond_huyet_nguyet_thien_lang_nu.png (STRICTLY ZERO stiff plain double metal rail!). CRITICAL GEOMETRY: Direct front-facing symmetrical circular ring on 1000x1000 canvas, empty center circle diameter ~70–72% (pure alpha == 0 transparent inside), lush multi-layered organic band ~15–17% thickness with prominent 12 o’clock sovereign crown spire, flowing silk ribbons, botanical/elemental reliefs and suspended gem-chain tassels cleanly inside ~95%, ZERO outer mist/haze, 4 corners alpha == 0. BRIEF (${p.hnName} — ${p.el}, ${p.group}): ${p.frameMotif}, elevated to supreme Hồn Nguyên majesty (${p.medallionCrest}). STRICTLY ZERO character inside circle, ZERO text.`,
      negative_constraints: NEG_FRAME_COMMON,
    });
  }

  // 45 Gen-2 Cứu Cực Relics × 3 stages = 135 files (45 emoji_keys on _s3 only!)
  const relicStageMeta = [
    {
      code: 's1', label: 'Dạng 1: Nguyên Bản', stage: 'Dạng 1 — Nguyên Bản Cứu Cực',
      refsBySlot: { weapon: ['weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'Stage 1 Ultimate Artifact base form: razor-clean iconic silhouette, masterful sculpted metal-jade-crystal craftsmanship, concentrated single-core elemental luminescence crisp even at 128px Discord icon size',
    },
    {
      code: 's2', label: 'Dạng 2: Thức Tỉnh', stage: 'Dạng 2 — Thức Tỉnh Chân Thần',
      refsBySlot: { weapon: ['weapon_evo_ref.webp', 'weapon_unique_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'Stage 2 Chân Thần Awakened form visibly ascending beyond Stage 1: expanded ornate imperial wing-flanges/bezel extensions, 1–2 delicate orbiting concentric gold celestial rings, suspended glowing crystal shards strictly inside safe margin',
    },
    {
      code: 's3', label: 'Dạng 3: Hồn Nguyên', stage: 'Dạng 3 — Đỉnh Cao Hồn Nguyên (Sáng Thế)',
      refsBySlot: { weapon: ['weapon_evo_ref.webp'], gem: ['gem_unique_ref.webp'], soul: ['soul_unique_ref.webp'] },
      visualTier: 'Stage 3 Peak Hồn Nguyên Genesis pinnacle: monumental sculpted multi-layered imperial halo/crown behind the artifact, iridescent starlight nebula light ribbons, sparkling stardust motes completely unclipped inside ~76% fill',
    },
  ];

  for (const p of V30_GEN2_PETS) {
    const universalTag = p.group === 'Angel' ? 'Universal Angel Signature Relic (1.14x off-owner)' : 'Gen-2 Hồn Nguyên Chuyên Vũ Cứu Cực';
    const slots = [
      { slot: 'weapon', subCat: 'sig_weapon', kindVi: 'Vũ Khí Chuyên Vũ', uidBase: `sig_weapon_${p.slug}`, nameVi: p.sig.wName, coreDesc: p.sig.wDesc },
      { slot: 'gem', subCat: 'sig_gem', kindVi: 'Bảo Ngọc Chuyên Vũ', uidBase: `sig_gem_${p.slug}`, nameVi: p.sig.gName, coreDesc: p.sig.gDesc },
      { slot: 'soul', subCat: 'sig_soul', kindVi: 'Chiến Hồn Chuyên Vũ', uidBase: `sig_soul_${p.slug}`, nameVi: p.sig.sName, coreDesc: p.sig.sDesc },
    ];
    for (const sl of slots) {
      for (const st of relicStageMeta) {
        const uid = `${sl.uidBase}_${st.code}`;
        const hasEmoji = st.code === 's3';
        out.push({
          index: out.length + 1,
          batch: 2,
          id: uid,
          uid,
          emoji_key: hasEmoji ? uid : null,
          owner_pet_id: p.id,
          owner_group: p.group,
          name_vi: `${sl.nameVi} — ${st.label}`,
          category: `Batch 2 — Gen-2 Cứu Cực ${p.group} (${sl.kindVi})`,
          sub_category: sl.subCat,
          element: p.el,
          rarity: 'Cứu Cực',
          stage: st.stage,
          stage_code: st.code,
          target_rel_path: `assets/items/signatures/${uid}.webp`,
          target_asset_path: `assets/items/signatures/${uid}.webp`,
          target_vault_guild_id: hasEmoji ? V30_EMOJI_VAULT_GUILDS[0].id : null,
          target_vault_label: hasEmoji ? 'Vault Emoji #1..#12 Auto-Spillover (L2 _s3 Consolidation)' : 'Web/Card Stage Asset (Dùng Emoji _s3)',
          canvas_spec: hasEmoji ? STD_CANVAS_1254_WITH_EMOJI : STD_CANVAS_1254_NO_EMOJI,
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

function buildBatch3Items() {
  return V30_34_SOUL_EVO_SPECS.map((spec, idx) => {
    const src = EQUIPMENT_BY_ID[spec.id];
    if (!src) {
      throw new Error(`Batch 3 source Chiến Hồn '${spec.id}' not found in EQUIPMENT_BY_ID`);
    }
    const cleanName = String(src.item_name || spec.id).replace(/[«»]/g, '').trim();
    const uid = `${spec.id}_evo`;
    const webpRel = `assets/items/${spec.id}.webp`;
    const fallbackRel = src.file ? `assets/${src.file}` : webpRel;
    const resolvedIdentityRef = fs.existsSync(path.join(BACKEND_ROOT, webpRel)) ? webpRel : fallbackRel;
    return {
      index: idx + 1,
      batch: 3,
      id: uid,
      uid,
      emoji_key: uid,
      source_item_id: spec.id,
      name_vi: `« Chân Thần • ${cleanName} »`,
      category: 'Batch 3 — 34 Chiến Hồn Tiến Hóa Chân Thần',
      sub_category: 'soul_evo',
      element: src.element || 'Hỗn Độn',
      rarity: 'Chân Thần',
      stage: 'Chân Thần (_evo)',
      target_rel_path: `assets/items/${uid}.webp`,
      target_asset_path: `assets/items/${uid}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['soul_unique_ref.webp'],
      identity_references: [resolvedIdentityRef],
      usage_vi: `Dạng Tiến Hóa Chân Thần của Chiến Hồn ${src.item_name} (Hệ ${src.element} • Kỹ năng gốc: ${src.hax_skill || 'Đặc Biệt'}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Chân Thần True-God Evolution of Spirit Soul ${src.item_name} (${src.element} element; maintain recognizable mythic silhouette from ${spec.id} while elevating dramatically with forged imperial gold filigree rings, translucent spirit-aura halos, and faceted crystal crown inlays). SUBJECT (${cleanName} — Chân Thần): ${spec.visual}. Luminous translucent spirit-energy relief inside crisp metallic-jade sovereign crest cleanly bounded within ~76% fill.`,
      negative_constraints: NEG_ITEM_COMMON,
    };
  });
}

function buildBatch4Items() {
  const out = [];
  for (const w of V30_NEW_WEAPONS_30) {
    const cleanName = w.name.replace(/[«»]/g, '').trim();
    out.push({
      index: out.length + 1,
      batch: 4,
      id: w.id,
      uid: w.id,
      emoji_key: w.id,
      name_vi: w.name,
      category: 'Batch 4 — 30 Vũ Khí Độc Nhất Mới (Base)',
      sub_category: 'weapon_unique',
      element: w.el,
      rarity: 'Tối Thượng',
      stage: 'Độc Nhất (Base)',
      target_rel_path: `assets/items/${w.id}.webp`,
      target_asset_path: `assets/items/${w.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['weapon_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Vũ Khí Tối Thượng Độc Nhất mới Ver 3.0 hệ ${w.el} — có thể tiến hóa lên Chân Thần.`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (${w.name}, ${w.el} Unique Weapon): ${w.desc}, displayed diagonally at clean heroic 40-degree showcase angle with crisp metallic specular reflections and elemental energy edge highlights.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
    out.push({
      index: out.length + 1,
      batch: 4,
      id: `${w.id}_evo`,
      uid: `${w.id}_evo`,
      emoji_key: `${w.id}_evo`,
      source_item_id: w.id,
      name_vi: `« Chân Thần • ${cleanName} »`,
      category: 'Batch 4 — 30 Vũ Khí Chân Thần Mới (Evo)',
      sub_category: 'weapon_evo',
      element: w.el,
      rarity: 'Chân Thần',
      stage: 'Chân Thần (Evo)',
      target_rel_path: `assets/items/${w.id}_evo.webp`,
      target_asset_path: `assets/items/${w.id}_evo.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['weapon_evo_ref.webp', 'weapon_unique_ref.webp'],
      identity_references: [`assets/items/${w.id}.webp`],
      usage_vi: `Dạng Tiến Hóa Chân Thần của Vũ Khí ${w.name} (Hệ ${w.el}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} Maintain core iconic silhouette of ${w.id}.webp while ascending dramatically to Chân Thần tier with expanded forged-gold & ${w.el} sovereign wing-flanges, hovering concentric celestial rune rings, suspended faceted crystal shards and incandescent divine radiance. SUBJECT (${cleanName} — Chân Thần): ${w.desc}, displayed diagonally at heroic 40-degree showcase angle.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }
  return out;
}

function buildBatch5Items() {
  const out = [];

  for (const d of V30_DOMAINS_30) {
    const tierNote = d.isUnique
      ? 'Supreme Unique Domain Crest (Linh Vực Độc Nhất): monumental multi-layered sovereign gilded filigree ring, grand architectural centerpiece and radiant floating runes'
      : 'Refined Normal Domain Crest (Linh Vực Thường): crisp balanced circular jade-and-metal architectural sanctuary medallion with clean elemental clarity';
    out.push({
      index: out.length + 1,
      batch: 5,
      id: d.id,
      uid: d.id,
      emoji_key: d.id,
      name_vi: d.name,
      category: d.isUnique ? 'Batch 5 — 21 Linh Vực Độc Nhất Mới' : 'Batch 5 — 9 Linh Vực Thường Mới',
      sub_category: d.isUnique ? 'domain_unique' : 'domain_normal',
      element: d.el,
      rarity: d.isUnique ? 'Tối Thượng' : 'Thần Thoại',
      stage: d.isUnique ? 'Độc Nhất (Unique)' : 'Thường (Normal)',
      target_rel_path: `assets/domains/${d.id}.webp`,
      target_asset_path: `assets/domains/${d.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['domain_ref.webp'],
      identity_references: [],
      usage_vi: `Linh Vực ${d.isUnique ? 'Độc Nhất' : 'Thường'} mới Ver 3.0 (${d.el}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} ${tierNote}. SUBJECT (${d.name}, ${d.el}): ${d.desc}. Centered circular architectural emblem cleanly bounded inside ~76% fill with 0 outer smoke bleed to canvas edges.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const s of V30_SENSES_15) {
    const tierNote = s.isUnique
      ? 'Supreme Unique Divine-Sense Sigil (Thần Thức Độc Nhất): sovereign ornate psychic ocular/mind-seal emblem with multi-axis floating astral rings and intense crystal luminescence'
      : 'Refined Normal Divine-Sense Sigil (Thần Thức Thường): crisp meditative circular psychic eye-rune medallion with clean readable linework';
    out.push({
      index: out.length + 1,
      batch: 5,
      id: s.id,
      uid: s.id,
      emoji_key: s.id,
      name_vi: s.name,
      category: s.isUnique ? 'Batch 5 — 11 Thần Thức Độc Nhất Mới' : 'Batch 5 — 4 Thần Thức Thường Mới',
      sub_category: s.isUnique ? 'sense_unique' : 'sense_normal',
      element: s.el,
      rarity: s.isUnique ? 'Tối Thượng' : 'Thần Thoại',
      stage: s.isUnique ? 'Độc Nhất (Unique)' : 'Thường (Normal)',
      target_rel_path: `assets/domains/${s.id}.webp`,
      target_asset_path: `assets/domains/${s.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['domain_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Thần Thức ${s.isUnique ? 'Độc Nhất' : 'Thường'} mới Ver 3.0 (${s.el}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} ${tierNote}. SUBJECT (${s.name}, ${s.el}): ${s.desc}. Centered psychic sovereign mind-emblem cleanly bounded inside ~76% fill with 0 outer smoke bleed to canvas edges.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const r of V30_REALMS_15) {
    const tierNote = r.isUnique
      ? 'Supreme Unique Divine-Realm Pocket-World Medallion (Thần Cảnh Độc Nhất): breathtaking floating miniature Xianxia celestial citadel-island framed inside a grand sovereign gilded astrolabe ring'
      : 'Refined Normal Divine-Realm Pocket-World Medallion (Thần Cảnh Thường): crisp floating miniature elemental sanctuary island framed cleanly in a sculpted circular jade-metal halo';
    out.push({
      index: out.length + 1,
      batch: 5,
      id: r.id,
      uid: r.id,
      emoji_key: r.id,
      name_vi: r.name,
      category: r.isUnique ? 'Batch 5 — 10 Thần Cảnh Độc Nhất Mới' : 'Batch 5 — 5 Thần Cảnh Thường Mới',
      sub_category: r.isUnique ? 'realm_unique' : 'realm_normal',
      element: r.el,
      rarity: r.isUnique ? 'Tối Thượng' : 'Thần Thoại',
      stage: r.isUnique ? 'Độc Nhất (Unique)' : 'Thường (Normal)',
      target_rel_path: `assets/domains/${r.id}.webp`,
      target_asset_path: `assets/domains/${r.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['domain_ref.webp'],
      identity_references: [],
      usage_vi: `Thần Cảnh ${r.isUnique ? 'Độc Nhất' : 'Thường'} mới Ver 3.0 (${r.el}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} ${tierNote}. SUBJECT (${r.name}, ${r.el}): ${r.desc}. Isolated floating miniature realm diorama cleanly bounded inside ~76% fill with 0 outer smoke bleed to canvas edges.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  return out;
}

function buildBatch6Items() {
  const out = [];

  for (const e of V30_BATCH6_ECONOMY_24) {
    out.push({
      index: out.length + 1,
      batch: 6,
      id: e.id,
      uid: e.id,
      emoji_key: e.id,
      name_vi: e.name,
      category: `Batch 6 — 24 Icon Chế Độ Kinh Tế (${e.mode})`,
      sub_category: `economy_${e.mode.replace('/', '')}`,
      element: e.el,
      rarity: e.rarity,
      stage: `Chế Độ ${e.mode}`,
      target_rel_path: `assets/items/${e.id}.webp`,
      target_asset_path: `assets/items/${e.id}.webp`,
      target_vault_guild_id: V30_EMOJI_VAULT_GUILDS[0].id,
      target_vault_label: 'Vault Emoji #1..#12 Auto-Spillover',
      canvas_spec: STD_CANVAS_1254_WITH_EMOJI,
      style_references: ['consumable_ref.webp', 'gem_unique_ref.webp'],
      identity_references: [],
      usage_vi: `Vật phẩm / biểu tượng cốt lõi cho lệnh kinh tế mới ${e.mode} (${e.name}).`,
      prompt_en: `${ISOLATED_RELIC_PREFIX} SUBJECT (${e.name} — ${e.mode}): ${e.desc}. Ultra-crisp high-contrast silhouette tuned for instant legibility at 128x128 Discord emoji scale.`,
      negative_constraints: NEG_ITEM_COMMON,
    });
  }

  for (const o of V30_BATCH6_OUTPOSTS_4) {
    out.push({
      index: out.length + 1,
      batch: 6,
      id: o.id,
      uid: o.id,
      emoji_key: null,
      name_vi: o.name,
      category: 'Batch 6 — 4 Công Trình Tiền Đồn Vạn Giới 3.0B',
      sub_category: 'realm_outpost_building',
      element: o.el,
      rarity: o.rarity,
      stage: 'Vạn Giới 3.0B Web Map Icon',
      target_rel_path: `assets/realm/buildings/${o.id}.webp`,
      target_asset_path: `assets/realm/buildings/${o.id}.webp`,
      target_vault_guild_id: null,
      target_vault_label: 'R2 Web Map Building Icon (Không nạp Discord Emoji)',
      canvas_spec: REALM_OUTPOST_CANVAS,
      style_references: ['domain_ref.webp'],
      identity_references: [],
      usage_vi: `Biểu tượng công trình Tiền Đồn trên bản đồ Web « Vạn Giới Chinh Đồ » Phase 3.0B (${o.name}).`,
      prompt_en: `FROM-SCRATCH AAA Xianxia Isometric Strategy-Map Building Icon (matching existing SuMi Vạn Giới Chinh Đồ building sprites — clean crisp painterly architecture, warm lantern lighting, high readability at 96px-256px map zoom, centered ~78% fill on pure solid #000000 pitch-black background, 4 corners alpha == 0, ZERO text, ZERO UI badges, ZERO people). SUBJECT (${o.name}): ${o.desc}.`,
      negative_constraints:
        'text, letters, numbers, watermark, UI frame, square ground tile border, human characters, soldiers, blurry low-res, grey smog reaching corners, cropped roof',
    });
  }

  return out;
}

export const V30_BATCH_DEFINITIONS = Object.freeze([
  Object.freeze({
    batchNumber: 1,
    slug: 'Batch_1_Vampire_Faction_75',
    title_vi: 'SuMi Ver 3.0 — Batch 1: Tộc Vampire Mắt Đỏ Phát Quang (5×6=30) + 15 Huyết Vực Cứu Cực × 3 (45) = 75 Ảnh',
    buildItems: buildBatch1Items,
    expectedCount: 75,
    expectedEmojiCount: 30,
  }),
  Object.freeze({
    batchNumber: 2,
    slug: 'Batch_2_Gen2_Pets_And_Relics_225',
    title_vi: 'SuMi Ver 3.0 — Batch 2: 15 Linh Thú Gen-2 (5 Angel + 5 Elf + 5 Thú Nhân × 6 = 90) + 45 Chuyên Vũ × 3 (135) = 225 Ảnh',
    buildItems: buildBatch2Items,
    expectedCount: 225,
    expectedEmojiCount: 90,
  }),
  Object.freeze({
    batchNumber: 3,
    slug: 'Batch_3_Chien_Hon_Chan_Than_34',
    title_vi: 'SuMi Ver 3.0 — Batch 3: 34 Chiến Hồn Tiến Hóa Chân Thần (_evo) Chuẩn EQUIPMENT_BY_ID = 34 Ảnh',
    buildItems: buildBatch3Items,
    expectedCount: 34,
    expectedEmojiCount: 34,
  }),
  Object.freeze({
    batchNumber: 4,
    slug: 'Batch_4_New_Weapons_30x2_60',
    title_vi: 'SuMi Ver 3.0 — Batch 4: 30 Vũ Khí Độc Nhất Mới + 30 Vũ Khí Chân Thần (3 × 10 Hệ) = 60 Ảnh',
    buildItems: buildBatch4Items,
    expectedCount: 60,
    expectedEmojiCount: 60,
  }),
  Object.freeze({
    batchNumber: 5,
    slug: 'Batch_5_New_Domains_Senses_Realms_60',
    title_vi: 'SuMi Ver 3.0 — Batch 5: 30 Linh Vực (21U+9N) + 15 Thần Thức (11U+4N) + 15 Thần Cảnh (10U+5N) = 60 Ảnh',
    buildItems: buildBatch5Items,
    expectedCount: 60,
    expectedEmojiCount: 60,
  }),
  Object.freeze({
    batchNumber: 6,
    slug: 'Batch_6_Economy_And_Realm_Outposts_28',
    title_vi: 'SuMi Ver 3.0 — Batch 6: 24 Icon Chế Độ Kinh Tế (/truytinh,/batdiep,/thuongdoan,/tulong) + 4 Tiền Đồn 3.0B = 28 Ảnh',
    buildItems: buildBatch6Items,
    expectedCount: 28,
    expectedEmojiCount: 24,
  }),
]);

export function buildV30Batches() {
  return V30_BATCH_DEFINITIONS.map((def) => ({
    ...def,
    items: def.buildItems(),
  }));
}

export function validateV30Batches(batches, options = {}) {
  const {
    existingEmojis = fs.existsSync(CUSTOM_EMOJIS_PATH)
      ? JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'))
      : {},
    checkStyleRefFilesOnDisk = false,
    referencesDir = null,
  } = options;

  const seenIds = new Set();
  const seenPaths = new Set();
  const seenEmojiKeys = new Set();
  const emojiCollisions = [];
  const invalidEmojiKeys = [];

  for (const b of batches) {
    if (b.items.length !== b.expectedCount) {
      throw new Error(`Batch ${b.batchNumber} (${b.slug}) expected ${b.expectedCount} items, got ${b.items.length}`);
    }
    const batchEmojiCount = b.items.filter((it) => it.emoji_key !== null).length;
    if (typeof b.expectedEmojiCount === 'number' && batchEmojiCount !== b.expectedEmojiCount) {
      throw new Error(`Batch ${b.batchNumber} (${b.slug}) expected ${b.expectedEmojiCount} emoji_keys, got ${batchEmojiCount}`);
    }

    for (const item of b.items) {
      if (seenIds.has(item.id)) throw new Error(`Duplicate id: ${item.id}`);
      seenIds.add(item.id);

      if (seenPaths.has(item.target_asset_path)) throw new Error(`Duplicate target_asset_path: ${item.target_asset_path}`);
      seenPaths.add(item.target_asset_path);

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

      if (checkStyleRefFilesOnDisk && referencesDir) {
        for (const refName of item.style_references || []) {
          const refPath = path.join(referencesDir, refName);
          if (!fs.existsSync(refPath)) {
            throw new Error(`Missing style reference '${refName}' in ${referencesDir}`);
          }
        }
      }
    }
  }

  if (invalidEmojiKeys.length > 0) {
    throw new Error(`Invalid emoji_keys (must match ^[a-z0-9_]{2,32}$): ${invalidEmojiKeys.join(', ')}`);
  }
  if (emojiCollisions.length > 0) {
    throw new Error(`Collisions with existing custom_emojis.json: ${emojiCollisions.join(', ')}`);
  }
  if (seenEmojiKeys.size > V30_FREED_VAULT_CAPACITY) {
    throw new Error(`New emoji_keys (${seenEmojiKeys.size}) exceed freed vault capacity (${V30_FREED_VAULT_CAPACITY})`);
  }

  return {
    totalAssets: seenIds.size,
    totalEmojiKeys: seenEmojiKeys.size,
    freedVaultCapacity: V30_FREED_VAULT_CAPACITY,
    remainingVaultHeadroom: V30_FREED_VAULT_CAPACITY - seenEmojiKeys.size,
    duplicateIds: 0,
    duplicatePaths: 0,
    existingEmojiCollisions: 0,
    invalidEmojiKeys: 0,
  };
}

export function buildV30MasterManifest(options = {}) {
  const generatedAt = options.generatedAt || new Date().toISOString();
  const batches = buildV30Batches();
  const validation = validateV30Batches(batches, options);
  const allItems = batches.flatMap((b) => b.items);
  return {
    version: '3.0',
    pack_title: 'SuMi Ver 3.0 Mega Expansion — Master Art Prompt Pack (482 Assets / 6 Batches)',
    generated_at: generatedAt,
    output_ai_gen_root: CODEX_OUTPUT_ROOT,
    vault_guilds: V30_EMOJI_VAULT_GUILDS,
    ...validation,
    batches: batches.map((b) => ({
      batch: b.batchNumber,
      slug: b.slug,
      title_vi: b.title_vi,
      count: b.items.length,
      emoji_count: b.items.filter((it) => it.emoji_key !== null).length,
    })),
    items: allItems,
  };
}

export function buildProgressLedger(masterManifest, options = {}) {
  const timestamp = options.initializedAt || masterManifest.generated_at || new Date().toISOString();
  const assets = {};
  for (const item of masterManifest.items) {
    assets[item.id] = {
      batch: item.batch,
      id: item.id,
      target_asset_path: item.target_asset_path,
      status: 'pending',
      generated_at: null,
      reviewed_at: null,
      approved: false,
      attempts: 0,
      reviewer_note: '',
    };
  }
  const totalAssets = Object.keys(assets).length;
  return {
    version: '3.0',
    total_assets: totalAssets,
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
// RESUMABLE MULTI-ACCOUNT CODEX EXECUTION INSTRUCTIONS
// =========================================================================
export function buildCodexExecutionInstructions(masterManifest) {
  const batchTable = masterManifest.batches
    .map(
      (b) =>
        `| Batch ${b.batch} | \`${b.slug}.json\` / \`.pdf\` | **${b.count}** | **${b.emoji_count}** | ${b.title_vi} |`,
    )
    .join('\n');

  const vampRefList = V30_VAMPIRE_REF_SOURCES.map((r) => `- \`_references/${r.target}\` — ${r.note}`).join('\n');
  const outputRoot = String(masterManifest.output_ai_gen_root || CODEX_OUTPUT_ROOT).replace(/[\\/]+$/, '');

  return `# SuMi Ver 3.0 Mega — Resumable Multi-Account Codex Execution Instructions

**Target Workspace / Output Root:** \`${outputRoot}\\\`  
**Master Manifest:** \`_prompts/Master_Manifest_482.json\` (**${masterManifest.totalAssets}** Assets • **${masterManifest.totalEmojiKeys}** New Discord \`emoji_key\`s • \`0\` Collisions)  
**Persistent Progress Ledger:** \`_progress_ledger.json\` (**${masterManifest.totalAssets}** entries indexed by \`id\`)  
**Append-Only Audit Trail:** \`_review_log.jsonl\` (one JSON line appended per generated or reviewed asset)  
**References Folder:** \`_references/\` (100% self-contained: 6 Vampire refs + \`hn_medallion_ref_1..3\` + early-Kemonomimi ornate frames + clean SuMi style references)

---

## 1. Batch Execution Order (Batch 1 -> Batch 6)

| Batch | Pack Files (\`_prompts/\`) | Assets | New Discord Emojis | Scope |
| :--- | :--- | :---: | :---: | :--- |
${batchTable}
| **TOTAL** | \`Master_Manifest_482.json\` | **${masterManifest.totalAssets}** | **${masterManifest.totalEmojiKeys}** | **6 Batches • Fits inside ${masterManifest.freedVaultCapacity} freed Vault slots (+${masterManifest.remainingVaultHeadroom} headroom)** |

---

## 2. QUOTA-PROOF RESUME & PER-ASSET CHECKPOINT PROTOCOL (Đổi Tài Khoản Bất Kỳ Lúc Nào — 0 Mất Tiến Độ)

Fuyumi may rotate / switch Codex accounts at any moment mid-run (including sudden quota exhaustion or session disconnects). **Every Codex session MUST obey this strict per-asset save-and-resume protocol:**

1. **Session Start / Resume Reconciliation (ALWAYS FIRST):**
   - Read \`${outputRoot}\\_progress_ledger.json\` AND scan existing output files on disk FIRST before generating any image.
   - Process strictly from **Batch 1 -> Batch 6** in manifest order.
   - **SKIP Rule (Zero Duplicate Spend):** Skip every asset whose ledger entry has \`status === "approved"\` **AND** whose target file exists on disk (\`${outputRoot}\\<target_asset_path>\` or valid same-stem \`.png\` master) with size \`> 10 KB\` and valid PNG/WebP magic header.
   - **Resume Unreviewed / Rejected Work First:**
     - If an asset has \`status === "generated_unreviewed"\` (or a valid file already exists on disk while ledger still says \`"pending"\`), **run QA review on that existing file first** instead of regenerating blindly.
     - If an asset has \`status === "rejected"\`, read its \`reviewer_note\` and **regenerate FROM SCRATCH** using ONLY clean \`_references/\` (NEVER trace or patch a broken rejected image!).
2. **Immediate Atomic Per-Asset Save After EVERY Generation:**
   - **NEVER wait until the end of a batch to save progress!**
   - Immediately after **generating** each single asset:
     1. Atomically update \`_progress_ledger.json\` (write \`_progress_ledger.json.tmp\` -> rename over \`_progress_ledger.json\`) setting:
        \`status: "generated_unreviewed"\`, \`generated_at: "<ISO-8601 UTC>"\`, \`attempts: attempts + 1\`, \`approved: false\`, and recompute \`summary\` counts + \`updated_at\`.
     2. Append a single JSON line to \`_review_log.jsonl\`:
        \`{"ts":"<ISO>","event":"generated","batch":1,"id":"<id>","target_asset_path":"<path>","attempts":1,"status":"generated_unreviewed"}\`.
3. **Immediate Atomic Per-Asset Save After EVERY Visual QA Review:**
   - Immediately after **reviewing/QA-checking** each single asset against ALL guardrails (anatomy harmony, **100% self-luminous glowing crimson-red eyes on Vampires**, authentic Gothic hair / ZERO forced red hair, exact species ears — \`35°\` Vampire vs human Angel vs long Elf vs beast Kemo, pure \`#000000\` solid background with 4 corners \`alpha == 0\`, proper fill ratio \`~76%\` / \`~90–94%\` medallion / \`~70–72%\` hollow frame center, pure crimson/obsidian/gold Huyết Vực with \`0%\` purple/cyan neon):
     - **If PASS:** Atomically update \`_progress_ledger.json\` with \`status: "approved"\`, \`approved: true\`, \`reviewed_at: "<ISO-8601 UTC>"\`, \`reviewer_note: "PASS: ..."\`, and append a \`"reviewed_approved"\` JSON line to \`_review_log.jsonl\`.
     - **If FAIL:** Atomically update \`_progress_ledger.json\` with \`status: "rejected"\`, \`approved: false\`, \`reviewed_at: "<ISO-8601 UTC>"\`, and a specific \`reviewer_note\` explaining the exact defect so the next pass (or next Codex account) regenerates **FROM SCRATCH** cleanly; append a \`"reviewed_rejected"\` JSON line to \`_review_log.jsonl\`.
   - Because BOTH \`_progress_ledger.json\` and \`_review_log.jsonl\` are persisted after **every single generated image and every single reviewed image**, sudden quota cutoffs or account swaps lose **ZERO** progress!
4. **Parallel Subagents (Batch Sharding with Dependency Locks):**
   - Spawn parallel worker subagents (recommended: \`4–6\` workers simultaneously, \`8–12\` independent items per shard) ONLY on items whose dependency is already \`approved\` on disk:
     - **Pet dependency chain (Batch 1 & Batch 2):** Generate & approve \`pet_base\` FIRST -> then \`pet_evo\` -> then (\`pet_hon_nguyen\` & \`frame_bond_*\` in parallel) -> then (\`hon_nguyen_portrait_crest\` \`*_hn.webp\` & \`frame_hon_nguyen_*\` in parallel).
     - **3-Stage Signature / Huyết Vực chain (Batch 1 & Batch 2):** Generate & approve \`_s1\` FIRST -> then \`_s2\` & \`_s3\` referencing \`_s1\` for 100% silhouette continuity.
     - **Weapon Evolution chain (Batch 4):** Generate & approve \`weapon_v30_u_<N>\` FIRST -> then \`weapon_v30_u_<N>_evo\`.
     - **Fully parallel immediately:** All \`34\` items in Batch 3, all \`60\` items in Batch 5, and all \`28\` items in Batch 6 have zero intra-batch dependencies!
   - When multiple parallel workers run, route ledger updates through the coordinator (or a simple file lock) so \`_progress_ledger.json\` atomic renames never race.

---

## 3. Non-Negotiable Visual & Anatomy Guardrails

### A. Batch 1 — Vampire Faction (\`5\` Vampires + \`15\` Huyết Vực × 3 = \`75\` Assets)
- **100% MẮT ĐỎ PHÁT QUANG:** Every Vampire Base, Evo, Hồn Nguyên Splash, and \`*_hn\` Medallion MUST feature unmistakable **self-luminous glowing crimson-red eyes**.
- **ZERO Forced Red Hair:** Strictly preserve each Vampire's exact Gothic hair color from the 6 reference images in \`_references/\`:
${vampRefList}
- **Short \`35-degree\` Pointed Vampire Ears:** Sleek short pointed Vampire ears (\`~1/2\` Elf ear length). Strictly **ZERO** long horizontal Elf ears and **ZERO** animal/beast ears.
- **Early-Kemonomimi Ornate Organic Frames:** ALL Vampire AND Gen-2 \`frame_bond_*\` & \`frame_hon_nguyen_*\` MUST reference \`_references/frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png\` and \`_references/frame_bond_huyet_nguyet_thien_lang_nu.png\` — flowing wine-crimson/elemental silk ribbons breaking the rim, thorny roses, fine gold/silver chains with suspended gem drops (**STRICTLY ZERO stiff plain double metal rail!**).
- **Pure Blood-Crimson / Obsidian / Burnished-Gold-Chain Huyết Vực:** All \`45\` Huyết Vực files (\`sig_domain_*\`, \`sig_sense_*\`, \`sig_realm_*\`) MUST stay pure Blood-Crimson + Polished Obsidian + Burnished-Gold-Chain (**STRICTLY ZERO purple/cyan neon**).

### B. Batch 2 — Gen-2 Species Isolation (\`15\` Pets + \`45\` Relics × 3 = \`225\` Assets)
- **5 Angel Gen-2 (\`*_angel\`):** Radiant multi-wing sacred aesthetics + **human ears ONLY** (ZERO Elf ears, ZERO animal ears).
- **5 Elf Gen-2 (\`*_elf\`):** Anti-hero low-angle upward sovereign "slay" gaze + **long horizontal pointed Elf ears** (ZERO animal ears).
- **5 Thú Nhân / Kemonomimi Gen-2 (\`*_co\`):** Authentic sacred beast/spirit charm & flattering eye-level portrait angle — **STRICTLY ZERO pointed Elf ears, ZERO anti-hero scowl**.

### C. Canvas, Transparency & Normalization Specs
- **Standard Sprites (Pets Base/Evo/HN Splash, Weapons, Souls, Relics, Domains, Senses, Realms, Economy Icons):** \`1254×1254\` RGBA WebP (\`~0.76\` max fill = \`953px\` centered on pure \`#000000\`, \`alpha <= 2\` clamped to \`0\`, all 4 corners \`alpha == 0\`).
- **Hồn Nguyên Medallions (\`assets/hon_nguyen_icons/*_hn.webp\`):** \`512×512\` RGBA WebP, circular 3D filigree bezel (\`~90–94%\` fill on pure \`#000000\` exterior, 4 corners \`alpha == 0\`, \`0\` outer glow bleed).
- **Avatar Frames (\`assets/frames/frame_*.png\`):** \`1000×1000\` RGBA PNG, empty transparent center circle \`~70–72%\` (\`alpha == 0\`), ornate organic band \`~13–17%\`, \`0\` outer haze, 4 corners \`alpha == 0\`.
- **Realm 3.0B Outposts (\`assets/realm/buildings/vg_bld_*.webp\`):** \`1024×1024\` RGBA WebP isometric strategy-map buildings (\`~0.78\` max fill, 4 corners \`alpha == 0\`).

---

## 4. Quick Resumable Progress Check (PowerShell)

Run this anytime (especially right after swapping Codex accounts) to inspect \`_progress_ledger.json\` AND verify files on disk per batch:

\`\`\`powershell
$root = "${outputRoot}"
$ledger = Get-Content (Join-Path $root "_progress_ledger.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$entries = @($ledger.assets.PSObject.Properties | ForEach-Object { $_.Value })
1..6 | ForEach-Object {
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
  Write-Host ("Batch {0}: approved={1,3} | unreviewed={2,3} | rejected={3,2} | pending={4,3} / {5,3}" -f $b, $approved, $unrev, $rej, $pend, $items.Count)
}
Write-Host ("TOTAL LEDGER ENTRIES: {0}" -f $entries.Count)
\`\`\`
`;
}

// =========================================================================
// HTML -> HEADLESS EDGE/CHROME PDF RENDERER (REUSING PROVEN VER 2.7 PIPELINE)
// =========================================================================
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

export function buildBatchHtml(manifest) {
  const summaryRows = manifest.items
    .map(
      (it) => `<tr>
        <td class="c">${it.index}</td>
        <td><code>${esc(it.uid)}</code></td>
        <td><strong>${esc(it.name_vi)}</strong></td>
        <td>${esc(it.element)} • ${esc(it.rarity)}</td>
        <td>${it.emoji_key ? `<code>${esc(it.emoji_key)}</code>` : '<span class="muted">— (0 emoji)</span>'}</td>
        <td><code>${esc(it.target_asset_path)}</code></td>
        <td>${esc((it.style_references || []).join(', '))}</td>
      </tr>`,
    )
    .join('');

  const cardsHtml = manifest.items
    .map(
      (it) => `<div class="card">
        <div class="title">#${it.index}. ${esc(it.name_vi)} <span class="badge">${esc(it.element)} • ${esc(it.rarity)}</span> <span class="badge badge-sub">${esc(it.sub_category)}</span></div>
        <div class="meta">
          <div><strong>ID / Emoji Key:</strong> <code>${esc(it.uid)}</code> ${it.emoji_key ? `(emoji: <code>${esc(it.emoji_key)}</code>)` : '(Asset Overlay / L2 Consolidated — 0 Discord emoji)'}</div>
          <div><strong>Target Asset Path:</strong> <code>${esc(it.target_asset_path)}</code></div>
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
  body { font-family: "Segoe UI", Arial, sans-serif; background: #0c0910; color: #f5f1f2; margin: 0; font-size: 8.8px; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hdr { background: linear-gradient(135deg, #2a0612 0%, #4c0519 52%, #1c1018 100%); border: 1.5px solid #d4af37; border-radius: 8px; padding: 10px 13px; margin-bottom: 8px; }
  .hdr h1 { margin: 0 0 4px 0; font-size: 13.5px; color: #fde68a; }
  .hdr p { margin: 0; color: #ffe4e6; font-size: 9px; }
  .rules { background: #160c14; border: 1px solid #be123c; border-radius: 7px; padding: 7px 10px; margin-bottom: 8px; }
  .rules h2 { margin: 0 0 4px 0; font-size: 10px; color: #fbbf24; }
  .rules ul { margin: 0; padding-left: 15px; }
  table { width: 100%; border-collapse: collapse; font-size: 7.7px; background: #140c12; margin-bottom: 10px; }
  th, td { border: 1px solid #451a2b; padding: 2.8px 4px; text-align: left; vertical-align: top; }
  th { background: #26101b; color: #fde68a; }
  .c { text-align: center; }
  .muted { color: #9ca3af; }
  .card { background: #170e15; border: 1px solid #881337; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; page-break-inside: avoid; }
  .title { font-weight: 700; font-size: 9.8px; color: #fde68a; margin-bottom: 2.5px; }
  .badge { font-size: 7.2px; padding: 1px 4px; border-radius: 3px; background: rgba(212,175,55,0.16); border: 1px solid #d4af37; color: #fef3c7; margin-left: 4px; }
  .badge-sub { background: rgba(225,29,72,0.16); border-color: #fb7185; color: #ffe4e6; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 8px; color: #e2d8dc; margin-bottom: 2.5px; }
  .usage { font-size: 8px; color: #fcd34d; margin-bottom: 3px; }
  code { background: rgba(255,255,255,0.08); padding: 0.5px 3px; border-radius: 3px; color: #fecdd3; font-family: Consolas, monospace; }
  .p-box { background: #0a0609; border: 1px solid rgba(255,255,255,0.14); border-radius: 4px; padding: 4.5px 6px; font-family: Consolas, monospace; font-size: 7.8px; color: #f8fafc; margin-bottom: 3px; }
  .n-box { background: #280d16; border-left: 3px solid #f43f5e; border-radius: 3px; padding: 3px 6px; font-size: 7.6px; color: #fecdd3; }
</style></head><body>
  <div class="hdr">
    <h1>${esc(manifest.title_vi)}</h1>
    <p>Batch ${manifest.batch_number}/6 (${manifest.total_assets} Assets • ${manifest.total_emoji_keys} New Discord Emojis) • 100% From-Scratch • Resumable Multi-Account Codex Root: <code>${esc(manifest.output_ai_gen_root)}</code></p>
  </div>
  <div class="rules">
    <h2>QUY CHUẨN KỸ THUẬT BẮT BUỘC VER 3.0 MEGA</h2>
    <ul>
      <li><strong>Tộc Vampire (Batch 1):</strong> 100% <strong>Mắt Đỏ Phát Quang</strong> (self-luminous glowing crimson-red eyes), <strong>0% ép tóc đỏ</strong> (giữ đúng 5 bảng màu tóc Gothic từ 6 ảnh mẫu), tai Vampire nhọn ngắn <code>35°</code> (0 tai Elf dài ngang, 0 tai thú), Huyết Vực thuần <strong>Huyết Sắc / Hắc Diệu Thạch / Xích Vàng</strong> (0% neon tím/cyan).</li>
      <li><strong>Khung Hữu Cơ Đời Đầu (Early-Kemonomimi Renaissance):</strong> Toàn bộ Khung Avatar Vampire &amp; Gen-2 tham chiếu <code>frame_hon_nguyen_huyet_nguyet_thien_lang_nu.png</code> &amp; <code>frame_bond_huyet_nguyet_thien_lang_nu.png</code> (dải lụa phá khung, hoa hồng gai, dây xích đá quý — <strong>0 thanh kim loại đôi cứng nhắc</strong>).</li>
      <li><strong>Tách Chủng Tộc Gen-2 &amp; Canvas:</strong> Thú Nhân giữ 0 tai Elf + 0 vẻ cau có phản anh hùng; Angel giữ tai người; Elf giữ vibe slay + tai Elf dài ngang. Sprite = <code>1254×1254 WebP (~76% tâm)</code>, Medallion = <code>512×512 WebP (~90–94%)</code>, Khung = <code>1000×1000 PNG</code>, Tiền Đồn 3.0B = <code>1024×1024 WebP</code>.</li>
    </ul>
  </div>
  <table><thead><tr><th>#</th><th>ID</th><th>Tên Tiếng Việt</th><th>Hệ / Phẩm</th><th>Discord Emoji Key</th><th>Target Asset Path</th><th>Style References</th></tr></thead><tbody>${summaryRows}</tbody></table>
  ${cardsHtml}
</body></html>`;
}

export async function renderHtmlToPdfBuffer(htmlContent, baseName) {
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sumi-v30-pdf-'));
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
      { stdio: 'pipe', timeout: 120_000 },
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

async function copyAllReferencesInto(targetDirs, options = {}) {
  const {
    vampireUploadsDir = VAMPIRE_UPLOADS_SOURCE_DIR,
    globalHnRefsDir = GLOBAL_HN_REFS_SOURCE_DIR,
    framesSourceDir = FRAMES_SOURCE_DIR,
    styleRefsSourceDir = STYLE_REFERENCES_SOURCE_DIR,
  } = options;

  const copiedFiles = [];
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
    copiedFiles.push(targetName);
  }

  // 1. 6 Vampire reference images
  for (const vr of V30_VAMPIRE_REF_SOURCES) {
    await copyOne(path.join(vampireUploadsDir, vr.source), vr.target);
  }

  // 2. Global hn_medallion_ref_1..3
  for (const hnRef of [
    'hn_medallion_ref_1_vinh_da_elf.jpg',
    'hn_medallion_ref_2_tu_nguc_elf.jpg',
    'hn_medallion_ref_3_hoang_tuyen_elf.jpg',
  ]) {
    const primary = path.join(globalHnRefsDir, hnRef);
    const fallback = path.join(styleRefsSourceDir, hnRef);
    await copyOne(fs.existsSync(primary) ? primary : fallback, hnRef);
  }

  // 3. Early-Kemonomimi ornate frame references
  for (const frameRef of V30_FRAME_REF_FILENAMES) {
    await copyOne(path.join(framesSourceDir, frameRef), frameRef);
  }

  // 4. Clean Ver 2.5 style_references/
  if (fs.existsSync(styleRefsSourceDir)) {
    const entries = await fs.promises.readdir(styleRefsSourceDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (copiedFiles.includes(entry.name)) continue;
      await copyOne(path.join(styleRefsSourceDir, entry.name), entry.name);
    }
  }

  return { copiedFiles: Array.from(new Set(copiedFiles)), missingSources };
}

export async function exportV30PromptPacks(options = {}) {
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
  const builtBatches = buildV30Batches();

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

  const validation = validateV30Batches(builtBatches, {
    checkStyleRefFilesOnDisk,
    referencesDir: copyReferences ? codexRefsDir : null,
  });

  const exported = [];
  const allMasterItems = [];

  for (const b of builtBatches) {
    const emojiCount = b.items.filter((it) => it.emoji_key !== null).length;
    const manifest = {
      version: '3.0',
      batch_number: b.batchNumber,
      pack_name: b.slug,
      title_vi: b.title_vi,
      generated_at: generatedAt,
      total_assets: b.items.length,
      total_emoji_keys: emojiCount,
      references_dir: codexRefsDir,
      output_ai_gen_root: codexRootDir,
      vault_guilds: V30_EMOJI_VAULT_GUILDS,
      items: b.items,
    };
    allMasterItems.push(...b.items);

    const jsonStr = `${JSON.stringify(manifest, null, 2)}\n`;
    const pdfBuf = renderPdfs ? await renderHtmlToPdfBuffer(buildBatchHtml(manifest), b.slug) : null;

    for (const dir of [packDir, codexPromptsDir]) {
      await fs.promises.writeFile(path.join(dir, `${b.slug}.json`), jsonStr, 'utf8');
      if (pdfBuf) {
        await fs.promises.writeFile(path.join(dir, `${b.slug}.pdf`), pdfBuf);
      }
    }

    exported.push({
      batch: b.batchNumber,
      slug: b.slug,
      title_vi: b.title_vi,
      count: b.items.length,
      emoji_count: emojiCount,
      jsonBytes: Buffer.byteLength(jsonStr, 'utf8'),
      pdfBytes: pdfBuf ? pdfBuf.length : 0,
    });
  }

  const masterObj = {
    version: '3.0',
    pack_title: 'SuMi Ver 3.0 Mega Expansion — Master Art Prompt Pack (482 Assets / 6 Batches)',
    generated_at: generatedAt,
    output_ai_gen_root: codexRootDir,
    references_dir: codexRefsDir,
    vault_guilds: V30_EMOJI_VAULT_GUILDS,
    ...validation,
    batches: exported,
    items: allMasterItems,
  };
  const masterPayload = `${JSON.stringify(masterObj, null, 2)}\n`;
  const instructionsMd = buildCodexExecutionInstructions(masterObj);
  const ledgerPayload = `${JSON.stringify(buildProgressLedger(masterObj, { initializedAt: generatedAt }), null, 2)}\n`;

  for (const dir of [packDir, codexPromptsDir]) {
    await fs.promises.writeFile(path.join(dir, 'Master_Manifest_482.json'), masterPayload, 'utf8');
    await fs.promises.writeFile(path.join(dir, 'Codex_Execution_Instructions.md'), instructionsMd, 'utf8');
  }

  // Always write clean template ledger into packDir/_progress_ledger.json
  const packLedgerPath = path.join(packDir, '_progress_ledger.json');
  await fs.promises.writeFile(packLedgerPath, ledgerPayload, 'utf8');

  // Initialize persistent checkpoint ledger at codexRootDir/_progress_ledger.json
  // without clobbering already-tracked live progress on re-runs unless explicitly requested
  const codexLedgerPath = path.join(codexRootDir, '_progress_ledger.json');
  let codexLedgerPreserved = false;
  if (preserveExistingCodexLedger && fs.existsSync(codexLedgerPath)) {
    codexLedgerPreserved = true;
  } else {
    await fs.promises.writeFile(codexLedgerPath, ledgerPayload, 'utf8');
  }

  const summary = {
    ok: true,
    validation,
    exported,
    packDir,
    codexPromptsDir,
    codexRefsDir: copyReferences ? codexRefsDir : null,
    packLedgerPath,
    codexLedgerPath,
    codexLedgerPreserved,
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
  exportV30PromptPacks().catch((err) => {
    console.error('[generate_v3_0_prompts_pdf] FAILED:', err?.message || err);
    process.exit(1);
  });
}
