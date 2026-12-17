import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as cat from '../src/data/catalog.js';
import {
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
  formatUltimateTriggerVi,
} from '../src/data/v20ExpansionCatalog.js';
import {
  getSignatureRelicHaxForStage,
  SIGNATURE_STAGE_CONFIG,
  SIGNATURE_ANGEL_OFF_OWNER_STAT_MULT,
} from '../src/data/v26SignatureRelicsCatalog.js';
import { V27_PLACEHOLDER_EMOJI_FALLBACKS } from '../src/data/v27ExpansionCatalog.js';
import { V30_PLACEHOLDER_EMOJI_FALLBACKS } from '../src/data/v30ItemsAndDomainsCatalog.js';
import { V30_GEN2_PLACEHOLDER_EMOJI_FALLBACKS } from '../src/data/v30Gen2PetsCatalog.js';
import { V30_VAMPIRE_PLACEHOLDER_EMOJI_FALLBACKS } from '../src/data/v30VampireCatalog.js';
import {
  LINH_NGUYEN_TIERS,
  PHAP_TUONG_ELEMENTS,
  PHAP_TUONG_REALM_STAGES,
  PHAP_TUONG_BRANCHES,
  PHAP_TUONG_TIER_MULTIPLIER,
  V26_PHAP_TUONG_REALM_ICONS,
  V26_PHAP_TUONG_THAI_SO_ICONS,
  VE_CAU_TRAN_CONSUMABLE,
} from '../src/data/v26PhapTuongCatalog.js';
import {
  V20_SHOPS,
  V20_SEASONS,
  V20_SHOP_RANKS,
  SPECIES_LABELS_VI,
  PET_TASTE_BY_TYPE,
  QUANLI_SLOT_UNLOCKS,
  QUANLI_UPGRADE_STEP_COSTS,
  QUANLI_AXIS_META,
  MAINTENANCE_DECAY_PCT_PER_DAY,
  MAINTENANCE_AUTO_TRIGGER_PCT,
  NEWBIE_SHIELD_MAX_LEVEL,
  NEWBIE_SHIELD_CAP_DISCONTENT,
  SHOP_ACTIVE_PET_MULTIPLIER_TABLE,
  QUANLI_SUPPLY_TIERS,
  V20_WEEKLY_HOT_TRENDS,
  QUANLI_SOUVENIRS,
  V20_MERCHANT_TITLES,
  RENOVATION_KEEP_RATIO,
  RENOVATION_COST_PER_LEVEL,
  RENOVATION_COOLDOWN_HOURS,
} from '../src/data/v20ShopCatalog.js';
import { V20_MERCHANT_AVATAR_FRAMES } from '../src/data/v18BondFrameCatalog.js';
import {
  FISHING_DAILY_CASTS,
  FISHING_DAILY_TRAPS,
  FISHING_TRAP_DURATION_MS,
  FISHING_MARKET_DAILY_LT_HARD_CAP,
  AQUARIUM_MAX_SLOTS,
  FISHING_GOLDEN_HOURS_VN,
  FISHING_BANNER_FILE,
  FISHING_TENSION_ACTIONS,
  FISH_RARITY_META,
  FISHING_GROUNDS,
  FISHING_RODS,
  FISHING_BAITS,
  FISH_CATALOG,
  FISH_BY_ID,
  SEA_BOSSES,
  TIEN_TRU_DISHES,
} from '../src/data/v22FishingCatalog.js';
import {
  POND_MAX_SLOTS,
  POND_STARTER_FREE_SLOTS,
  POND_STARTER_MIN_LEVEL,
  POND_STARTER_MIN_CATCHES,
  POND_BROODSTOCK_PER_SLOT,
  POND_MAX_OFFSPRING_PER_SLOT,
  POND_FEED_HOURS_PER_BAG,
  POND_MAX_FEED_HOURS_PER_SLOT,
  POND_STARVE_GRACE_HOURS,
  POND_STARVE_DECAY_PCT_PER_DAY,
  POND_ACCLIMATION_INITIAL_PCT,
  POND_ACCLIMATION_RECOVER_PCT_PER_DAY,
  POND_ACCLIMATION_MAX_PCT,
  POND_SEASON_MATCH_BONUS_PCT,
  POND_EXCHANGE_LT_SELL_MULT,
  POND_EXCHANGE_NP_SELL_MULT,
  POND_EXCHANGE_SHIMMER_MULT,
  POND_EXCHANGE_DAILY_LT_HARD_CAP,
  POND_EXCHANGE_DAILY_NP_HARD_CAP,
  POND_SLOT_UNLOCK_SPECS,
  POND_BASE_OFFSPRING_PER_DAY,
  POND_FEEDS,
  computePondFishSellUnitPrice,
} from '../src/data/v23FishPondCatalog.js';
import {
  TOURNAMENT_BANNER_FILE,
  TOURNAMENT_CREST_FILE,
  TOURNAMENT_GRAND_CHEST_FILE,
  TOURNAMENT_CARD_ICONS,
  TOURNAMENT_CHAPTERS,
  TOURNAMENT_STAGE_SPECS,
} from '../src/data/v22TournamentCatalog.js';
import { GENESIS_SKILL_REGISTRY } from '../src/services/battleEngine/genesisEngine.js';
import { buildPortalDatasets } from './wiki_v2_1_portal_data.mjs';
import {
  buildSharedHeader,
  buildGuidesHtml,
  buildGlossaryHtml,
  buildCommandsHtml,
  buildMeHtml,
} from './wiki_v2_1_portal_pages.mjs';
import {
  buildMetaV30Data,
  buildMetaV30Html,
} from './wiki_v3_0_meta_dossier.mjs';
import { GACHA_DISMANTLE_VALUES } from '../src/services/inventoryService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TPL_DIR = path.join(__dirname, 'wiki_templates');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

const RARITY_LABELS_VI = {
  common: 'Phàm Phẩm',
  rare: 'Linh Phẩm',
  epic: 'Tiên Phẩm',
  mythic: 'Thần Thoại',
  unique_supreme: 'Tối Thượng',
  evolved_supreme: 'Tối Thượng Chân Thần',
  hon_nguyen: 'Tối Thượng Hồn Nguyên',
  cuu_cuc: 'Cứu Cực',
  supreme: 'Tối Thượng Thần Thoại',
};

const SLOT_LABELS_VI = {
  weapon: 'Vũ Khí',
  gem: 'Bảo Ngọc',
  soul: 'Chiến Hồn',
};

const DOMAIN_KIND_LABELS_VI = {
  domain: 'Linh Vực',
  sense: 'Thần Thức',
  realm: 'Thần Cảnh',
};

const DOMAIN_MATCH_PET_ELEMENTS = {
  'Kiếm Vực': ['Kim', 'Lôi'],
  'Huyễn Vực': ['Thủy', 'Mộc', 'Hư Không'],
  'Trận Vực': ['Thổ', 'Hỏa'],
  'Minh Vực': ['Ám'],
  'Thánh Vực': ['Quang'],
  'Hỗn Độn Vực': ['Hỗn Độn'],
};

const ROLE_LABELS_VI = {
  pure_dmg_crit: 'Sát Thương / Bạo Kích',
  shield_def: 'Khiên / Phòng Thủ',
  elite_dot: 'Sát Thương Duy Trì (DoT)',
  evasion_reflect: 'Né Tránh / Phản Đòn',
  effect: 'Khống Chế / Hiệu Ứng',
  sustained_siphon: 'Duy Trì / Hút Huyết',
  sustained_erosion: 'Duy Trì / Bào Mòn Khiên',
  sustained_shred: 'Duy Trì / Phá Giáp Lôi',
  sustained_bastion: 'Duy Trì / Thành Lũy Khiên',
  sustained_blight: 'Duy Trì / Sương Độc Hồi Phục',
};

function loadR2Manifest() {
  const r2ManifestPath = path.join(ROOT, 'src', 'config', 'r2_manifest.json');
  if (!fs.existsSync(r2ManifestPath)) {
    throw new Error('Missing src/config/r2_manifest.json');
  }
  return JSON.parse(fs.readFileSync(r2ManifestPath, 'utf8'));
}

function resolveV27FallbackPath(key, folderPrefix) {
  const fb = V27_PLACEHOLDER_EMOJI_FALLBACKS?.[key]
    || V30_PLACEHOLDER_EMOJI_FALLBACKS?.[key]
    || V30_GEN2_PLACEHOLDER_EMOJI_FALLBACKS?.[key]
    || V30_VAMPIRE_PLACEHOLDER_EMOJI_FALLBACKS?.[key];
  if (!fb) return [];
  const raw = String(fb);
  if (folderPrefix === 'pets_hn') {
    const base = raw.replace(/_hn$/, '');
    return [`assets/pets/${base}_hon_nguyen.webp`, `assets/pets/${base}_hon_nguyen.png`];
  }
  if (folderPrefix === 'hon_nguyen_icons') {
    return [`assets/hon_nguyen_icons/${raw}.webp`, `assets/pets/${raw.replace(/_hn$/, '')}_hon_nguyen_icon.webp`];
  }
  if (folderPrefix === 'signatures') {
    return [`assets/items/signatures/${raw}.webp`, `assets/items/signatures/${raw}.png`];
  }
  if (folderPrefix === 'domains') {
    return [`assets/domains/${raw}.webp`, `assets/domains/${raw}.png`];
  }
  if (folderPrefix === 'items') {
    return [`assets/items/${raw}.webp`, `assets/items/${raw}.png`, `assets/items/signatures/${raw}.webp`];
  }
  return [`assets/pets/${raw}.webp`, `assets/pets/${raw}.png`];
}

function makeR2Resolver(r2Manifest, cdnBase) {
  return function resolveR2(...candidates) {
    for (const raw of candidates) {
      if (!raw) continue;
      const clean = String(raw).replace(/^\/+/, '');
      const withAssets = clean.startsWith('assets/') ? clean : `assets/${clean}`;
      const tries = [
        withAssets,
        withAssets.replace(/\.(png|webp)$/i, '.webp'),
        withAssets.replace(/\.(png|webp)$/i, '.png'),
      ];
      for (const key of tries) {
        if (r2Manifest[key]) return `${cdnBase}/${r2Manifest[key]}`;
      }
      for (const key of tries) {
        if (fs.existsSync(path.join(ROOT, key))) {
          return `${cdnBase}/${key.replace(/^assets\//, '')}`;
        }
      }
    }
    return null;
  };
}

function formatTriggerLabel(ult) {
  if (!ult || !ult.trigger) return '';
  return formatUltimateTriggerVi(ult.trigger);
}

function buildMetaIcons(resolveR2) {
  const must = (label, ...cands) => {
    const url = resolveR2(...cands);
    if (!url) throw new Error(`Missing R2 badge icon for ${label}: ${cands.join(', ')}`);
    return url;
  };

  return {
    tiers: {
      common: must('tier common', 'assets/badges/su_tier_pham.webp'),
      rare: must('tier rare', 'assets/badges/su_tier_linh.webp'),
      epic: must('tier epic', 'assets/badges/su_tier_tien.webp'),
      mythic: must('tier mythic', 'assets/badges/su_tier_thanthoai.webp'),
      unique_supreme: must('tier unique_supreme', 'assets/badges/su_tier_toithuong.webp'),
      evolved_supreme: must('tier evolved_supreme', 'assets/badges/su_realm_star.webp'),
      hon_nguyen: must('tier hon_nguyen', 'assets/badges/su_tier_honnguyen.webp'),
      cuu_cuc: must('tier cuu_cuc', 'assets/badges/su_tier_cuucuc.webp', 'assets/badges/su_tier_honnguyen.webp', 'assets/badges/su_tier_toithuong.webp'),
      supreme: must('tier supreme', 'assets/badges/su_fox_mascot.webp'),
    },
    elements: {
      Kim: must('el Kim', 'assets/badges/su_el_kim.webp'),
      'Mộc': must('el Moc', 'assets/badges/su_el_moc.webp'),
      'Thủy': must('el Thuy', 'assets/badges/su_el_thuy.webp'),
      'Hỏa': must('el Hoa', 'assets/badges/su_el_hoa.webp'),
      'Thổ': must('el Tho', 'assets/badges/su_el_tho.webp'),
      'Lôi': must('el Loi', 'assets/badges/su_el_loi.webp'),
      Quang: must('el Quang', 'assets/badges/su_el_quang.webp'),
      'Ám': must('el Am', 'assets/badges/su_el_am.webp'),
      'Hỗn Độn': must('el Hon Don', 'assets/badges/su_el_hondon.webp'),
      'Kiếm Vực': must('el Kiem Vuc', 'assets/badges/su_crossed_swords.webp'),
      'Trận Vực': must('el Tran Vuc', 'assets/badges/su_element_wheel.webp'),
      'Minh Vực': must('el Minh Vuc', 'assets/badges/su_el_am.webp'),
      'Thánh Vực': must('el Thanh Vuc', 'assets/badges/su_el_quang.webp'),
      'Hỗn Độn Vực': must('el Hon Don Vuc', 'assets/badges/su_el_hondon.webp'),
    },
    ui: {
      linh_thach: must('ui linh_thach', 'assets/badges/su_linhthach.webp'),
      fox_mascot: must('ui fox_mascot', 'assets/badges/su_fox_mascot.webp'),
      pet_paw: must('ui pet_paw', 'assets/badges/su_pet_paw.webp'),
      swords: must('ui swords', 'assets/badges/su_crossed_swords.webp'),
      shield: must('ui shield', 'assets/badges/su_shield_def.webp'),
      thunder: must('ui thunder', 'assets/badges/su_thunder_hax.webp'),
      crit: must('ui crit', 'assets/badges/su_crit_boom.webp'),
      scroll: must('ui scroll', 'assets/badges/su_wiki_scroll.webp'),
    },
  };
}

function buildPetsData(resolveR2) {
  const allEvo = cat.ALL_PET_EVOLUTIONS || {};
  const fuyumiEvo = cat.FUYUMI_SUPREME_EVOLUTION;
  const rawPets = Array.isArray(cat.PET_CATALOG)
    ? cat.PET_CATALOG
    : Object.values(cat.PET_CATALOG || {});

  const missingAssets = [];
  const pets = rawPets.map((p) => {
    const dispRar = cat.resolveEntityDisplayRarityKey
      ? cat.resolveEntityDisplayRarityKey(p)
      : (p.display_rarity_key || p.rarity_key);
    const rarLabel = RARITY_LABELS_VI[dispRar] || RARITY_LABELS_VI[p.rarity_key] || p.rarity || 'Phàm Phẩm';

    const fallbackPetImg = resolveR2('assets/pets/cuu_vi_hong_ho_evo.webp', 'assets/pets/hoa_thach_nham_nham.webp');
    const fallbackHnImg = resolveR2('assets/pets/cuu_vi_hong_ho_hon_nguyen.webp', 'assets/pets/cuu_vi_hong_ho_evo.webp');
    const fallbackHnIcon = resolveR2(
      'assets/hon_nguyen_icons/cuu_vi_hong_ho_hn.webp',
      'assets/pets/cuu_vi_hong_ho_hon_nguyen_icon.webp',
    );

    const imageUrl = resolveR2(
      p.image_file,
      `assets/pets/${p.pet_type}.webp`,
      `assets/pets/${p.pet_type}.png`,
      ...resolveV27FallbackPath(p.pet_type, 'pets'),
    ) || fallbackPetImg;
    if (!imageUrl) missingAssets.push(`petBase:${p.pet_type}`);

    const evoMeta = p.pet_type === 'cuu_vi_hong_ho'
      ? fuyumiEvo
      : (allEvo[p.pet_type] || null);
    let evo = null;
    if (evoMeta) {
      const evoImg = resolveR2(
        `assets/pets/${p.pet_type}_evo.webp`,
        evoMeta.evo_image_file,
        `assets/pets/${p.pet_type}_evo.png`,
        ...resolveV27FallbackPath(`${p.pet_type}_evo`, 'pets'),
      ) || imageUrl || fallbackPetImg;
      if (!evoImg) missingAssets.push(`petEvo:${p.pet_type}`);
      const m = evoMeta.stat_mult || {};
      const atk = Math.round(Number(p.base_atk || 0) * Number(m.atk || 1));
      const def = Math.round(Number(p.base_def || 0) * Number(m.def || 1));
      const spd = Math.round(Number(p.base_spd || 0) * Number(m.spd || 1));
      const hp = Math.round(Number(p.base_hp || 0) * Number(m.hp || 1));
      const ult = evoMeta.ultimate || null;
      evo = {
        evolved_name: evoMeta.evolved_name,
        image_url: evoImg,
        stat_mult: {
          atk: Number(m.atk || 1),
          def: Number(m.def || 1),
          spd: Number(m.spd || 1),
          hp: Number(m.hp || 1),
        },
        atk,
        def,
        spd,
        hp,
        power: atk * 3 + def * 2 + spd * 2 + 50,
        min_level: Number(evoMeta.min_level || 40),
        min_star: Number(evoMeta.min_star || 8),
        ultimate: ult
          ? {
              id: ult.id,
              name: ult.name,
              difficulty: ult.difficulty || 'normal',
              cooldownTurns: Number(ult.cooldownTurns || 5),
              trigger_label: formatTriggerLabel(ult),
              desc: ult.desc || '',
            }
          : null,
      };
    }

    const hnMeta = ALL_V20_HON_NGUYEN_BY_PET?.[p.pet_type] || null;
    let hn = null;
    if (hnMeta && evoMeta) {
      // CRITICAL: r2_manifest.json uses _hon_nguyen.webp (0 _hn.webp files exist)
      const hnImg = resolveR2(
        `assets/pets/${p.pet_type}_hon_nguyen.webp`,
        `assets/pets/${p.pet_type}_hon_nguyen.png`,
        hnMeta.hn_image_file,
        ...resolveV27FallbackPath(`${p.pet_type}_hon_nguyen`, 'pets_hn'),
      ) || fallbackHnImg;
      if (!hnImg) missingAssets.push(`petHn:${p.pet_type}`);
      const em = evoMeta.stat_mult || {};
      const hm = hnMeta.stat_mult || {};
      const hpMult = Number(hnMeta.hp_mult || 1.28);
      const atk = Math.round(Number(p.base_atk || 0) * Number(em.atk || 1) * Number(hm.atk || 1));
      const def = Math.round(Number(p.base_def || 0) * Number(em.def || 1) * Number(hm.def || 1));
      const spd = Math.round(Number(p.base_spd || 0) * Number(em.spd || 1) * Number(hm.spd || 1));
      const hp = Math.round(Number(p.base_hp || 0) * Number(em.hp || 1) * hpMult);
      const hnUlt = upgradeHonNguyenUltimateDef(evoMeta.ultimate, hnMeta);
      hn = {
        hon_nguyen_name: hnMeta.hon_nguyen_name,
        image_url: hnImg,
        hon_nguyen_icon_url: resolveR2(
          `assets/hon_nguyen_icons/${p.pet_type}_hn.webp`,
          `assets/pets/${p.pet_type}_hon_nguyen_icon.webp`,
          ...resolveV27FallbackPath(`${p.pet_type}_hn`, 'hon_nguyen_icons'),
        ) || fallbackHnIcon || null,
        stat_mult: {
          atk: Number(hm.atk || 1),
          def: Number(hm.def || 1),
          spd: Number(hm.spd || 1),
        },
        hp_mult: hpMult,
        atk,
        def,
        spd,
        hp,
        power: atk * 3 + def * 2 + spd * 2 + 50,
        min_level: Number(hnMeta.min_level || 100),
        min_star: Number(hnMeta.min_star || 10),
        min_bond_tier: Number(hnMeta.min_bond_tier || 9),
        ultimate: hnUlt
          ? {
              id: hnUlt.id,
              name: hnUlt.name,
              cooldownTurns: Number(hnUlt.cooldownTurns || 3),
              trigger_label: formatTriggerLabel(hnUlt),
              desc: hnUlt.desc || '',
            }
          : null,
      };
    }

    const genRaw = GENESIS_SKILL_REGISTRY?.[p.pet_type] || null;
    const genesis = genRaw
      ? {
          id: genRaw.genesisId,
          name: genRaw.name,
          mechanic_tag: genRaw.mechanicTag || '',
          desc: genRaw.desc || '',
        }
      : null;

    const tasteProfile = PET_TASTE_BY_TYPE[p.pet_type] || {};
    const isVampire = Boolean(cat.isVampirePetType ? cat.isVampirePetType(p) : p.is_vampire);
    const isAngel = !isVampire && Boolean(p.is_angel || tasteProfile.is_angel);
    const isElf = !isVampire && !isAngel && Boolean(p.is_elf || tasteProfile.is_elf);
    const isKemonomimi = !isVampire && !isAngel && !isElf && Boolean(p.is_kemonomimi || tasteProfile.is_kemonomimi);
    const speciesTag = isVampire ? 'vampire' : isAngel ? 'angel' : isElf ? 'elf' : (tasteProfile.species_tag || 'fox');
    const speciesLabel = isVampire
      ? 'Huyết Tộc (Vampire)'
      : isAngel
        ? 'Thiên Thần (Angel)'
        : isElf
          ? 'Tinh Linh (Elf)'
          : (SPECIES_LABELS_VI[speciesTag] || speciesTag);
    const signatureDomains = isVampire
      ? Object.values(cat.V30_VAMPIRE_SIG_DOMAIN_BY_ID || {})
          .filter((d) => d.signature_pet_type === p.pet_type)
          .sort((a, b) => ({ domain: 0, sense: 1, realm: 2 }[a.kind] ?? 9) - ({ domain: 0, sense: 1, realm: 2 }[b.kind] ?? 9))
          .map((d) => {
            const did = d.entity_id || d.id || d.domain_id || d.sense_id || d.realm_id;
            const fbKey = d.kind === 'sense' ? 'sense_mythic_1' : (d.kind === 'realm' ? 'realm_mythic_1' : 'domain_mythic_1');
            const img = resolveR2(
              d.stage_assets?.[3],
              d.file,
              `assets/domains/${did}_s3.webp`,
              `assets/domains/${did}.webp`,
              ...resolveV27FallbackPath(did, 'domains'),
              `assets/domains/${fbKey}.webp`,
            );
            return {
              id: did,
              kind: d.kind,
              kind_label: DOMAIN_KIND_LABELS_VI[d.kind] || d.kind,
              name: d.name || did,
              element: d.element || null,
              image_url: img,
              stage_images: {
                1: resolveR2(d.stage_assets?.[1], `assets/domains/${did}_s1.webp`, ...resolveV27FallbackPath(`${did}_s1`, 'domains'), `assets/domains/${fbKey}.webp`) || img,
                2: resolveR2(d.stage_assets?.[2], `assets/domains/${did}_s2.webp`, ...resolveV27FallbackPath(`${did}_s2`, 'domains'), `assets/domains/${fbKey}.webp`) || img,
                3: img,
              },
              desc: d.buff_desc || d.desc || '',
            };
          })
      : [];
    const isShopSold = !p.is_exclusive_fuyumi && (p.rarity_key === 'common' || p.rarity_key === 'rare');
    const shopPrice = isShopSold ? (cat.SHOP_PET_PRICES?.[p.rarity_key] || null) : null;
    const shopDismantle = shopPrice ? Math.floor(shopPrice * 0.25) : null;
    const gachaDismantle = p.is_exclusive_fuyumi ? null : (GACHA_DISMANTLE_VALUES.pet[p.rarity_key] || 5);

    const bondFrameUrl = resolveR2(`assets/frames/frame_bond_${p.pet_type}.png`);
    const hnFrameUrl = resolveR2(`assets/frames/frame_hon_nguyen_${p.pet_type}.png`);
    const hnBorderUrl = resolveR2(`assets/battle_borders/battle_border_hon_nguyen_${p.pet_type}.png`);
    const hnBgUrl = resolveR2(
      `assets/backgrounds/bg_hon_nguyen_${p.pet_type}.webp`,
      `assets/backgrounds/bg_hon_nguyen_${p.pet_type}.png`,
    );
    const hnIconUrl = resolveR2(
      `assets/hon_nguyen_icons/${p.pet_type}_hn.webp`,
      `assets/pets/${p.pet_type}_hon_nguyen_icon.webp`,
      ...resolveV27FallbackPath(`${p.pet_type}_hn`, 'hon_nguyen_icons'),
    );

    const cosmetics = (bondFrameUrl || hnFrameUrl || hnBorderUrl || hnBgUrl || hnIconUrl)
      ? {
          bond_frame_url: bondFrameUrl,
          hn_frame_url: hnFrameUrl,
          hn_border_url: hnBorderUrl,
          hn_bg_url: hnBgUrl,
          hn_icon_url: hnIconUrl,
          outer_ring_url: hnFrameUrl || (hn ? bondFrameUrl : null),
        }
      : null;

    const sourceText = p.is_exclusive_fuyumi
      ? 'Độc Bản Toàn Server — Tối Thượng Thần Thoại (Fuyumi)'
      : isShopSold
        ? `Cửa Hàng /shop (${Number(shopPrice).toLocaleString('vi-VN')} LT) & Gacha /roll loai:pet (${p.drop_rate}% bậc ${rarLabel})`
        : `Độc quyền Gacha /roll loai:pet (${p.drop_rate}% bậc ${rarLabel})${p.is_unique ? ' • ĐỘC NHẤT TOÀN SERVER' : ''}`;

    return {
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      element: p.element,
      rarity_key: p.rarity_key,
      display_rarity_key: dispRar,
      rarity_label: rarLabel,
      is_unique: Boolean(p.is_unique),
      is_exclusive_fuyumi: Boolean(p.is_exclusive_fuyumi),
      is_starter: Boolean(p.is_starter),
      is_vampire: isVampire,
      is_elf: isElf,
      is_angel: isAngel,
      is_kemonomimi: isKemonomimi,
      signature_domains: signatureDomains,
      role: p.role || null,
      role_label: p.role ? (ROLE_LABELS_VI[p.role] || p.role) : null,
      archetype: p.archetype || null,
      species_tag: speciesTag,
      species_label: speciesLabel,
      base_atk: Number(p.base_atk || 0),
      base_def: Number(p.base_def || 0),
      base_spd: Number(p.base_spd || 0),
      base_hp: Number(p.base_hp || 0),
      base_power: Number(p.base_power || 0),
      hax_skill: p.hax_skill || '',
      hax_description: p.hax_description || '',
      drop_rate: Number(p.drop_rate || 0),
      shop_price: shopPrice,
      source_text: sourceText,
      dismantle_lt: {
        gacha: gachaDismantle,
        shop: shopDismantle,
        can_dismantle: !p.is_exclusive_fuyumi,
      },
      image_url: imageUrl,
      hon_nguyen_icon_url: hnIconUrl || null,
      evo,
      hn,
      genesis,
      cosmetics,
      tastes: {
        staple_shop: tasteProfile.staple_shop || null,
        favorite_shops: tasteProfile.favorite_shops || [],
        hated_shops: tasteProfile.hated_shops || [],
      },
    };
  });

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 Pet assets: ${missingAssets.join(', ')}`);
  }
  const cosmeticCounts = {
    withBondFrame: pets.filter((p) => p.cosmetics?.bond_frame_url).length,
    withHnFrame: pets.filter((p) => p.cosmetics?.hn_frame_url).length,
    withHnBorder: pets.filter((p) => p.cosmetics?.hn_border_url).length,
    withHnBg: pets.filter((p) => p.cosmetics?.hn_bg_url).length,
    withHnIcon: pets.filter((p) => p.cosmetics?.hn_icon_url).length,
  };
  if (
    cosmeticCounts.withBondFrame < 91
    || cosmeticCounts.withHnFrame < 30
    || cosmeticCounts.withHnBorder < 30
    || cosmeticCounts.withHnBg < 30
    || cosmeticCounts.withHnIcon < 30
  ) {
    throw new Error(`Unexpected pet cosmetic counts: ${JSON.stringify(cosmeticCounts)}`);
  }
  return pets;
}

export function buildEquipmentEntry(e, resolveR2, missingAssets = null) {
  const dispRar = cat.resolveEntityDisplayRarityKey
    ? cat.resolveEntityDisplayRarityKey(e)
    : (e.display_rarity_key || e.rarity_key);
  const rarLabel = RARITY_LABELS_VI[dispRar] || RARITY_LABELS_VI[e.rarity_key] || 'Phàm Phẩm';
  const slot = e.item_type || 'weapon';
  const slotLabel = SLOT_LABELS_VI[slot] || slot;

  const fallbackEquipImg = slot === 'gem'
    ? resolveR2('assets/items/gem_mythic_1.webp', 'assets/items/gem_common_1.webp')
    : slot === 'soul'
      ? resolveR2('assets/items/soul_mythic_1.webp', 'assets/items/soul_common_1.webp')
      : resolveR2('assets/items/weapon_mythic_1.webp', 'assets/items/weapon_common_1.webp');

  const isSignature = Boolean(e.is_signature || e.rarity_key === 'cuu_cuc');

  const imageUrl = resolveR2(
    e.file,
    `assets/items/${e.item_id}.webp`,
    `assets/items/${e.item_id}.png`,
    ...resolveV27FallbackPath(e.item_id, isSignature ? 'signatures' : 'items'),
  ) || fallbackEquipImg;
  if (!imageUrl && missingAssets) missingAssets.push(`equipBase:${e.item_id}`);

  const evRaw = cat.ALL_EQUIP_EVOLUTIONS?.[e.item_id] || null;
  let evo = null;
  if (evRaw) {
    const evoImg = resolveR2(
      `assets/items/${e.item_id}_evo.webp`,
      evRaw.evo_image_file,
      `assets/items/${e.item_id}_evo.png`,
      ...resolveV27FallbackPath(`${e.item_id}_evo`, 'items'),
    ) || imageUrl || fallbackEquipImg;
    if (!evoImg && missingAssets) missingAssets.push(`equipEvo:${e.item_id}`);
    const m = evRaw.stat_mult || {};
    evo = {
      evolved_name: evRaw.evolved_name,
      image_url: evoImg,
      stat_mult: {
        atk: Number(m.atk || 1),
        def: Number(m.def || 1),
        spd: Number(m.spd || 1),
        hp: Number(m.hp || 1),
      },
      bonus_atk: Math.round(Number(e.bonus_atk || 0) * Number(m.atk || 1)),
      bonus_def: Math.round(Number(e.bonus_def || 0) * Number(m.def || 1)),
      bonus_spd: Math.round(Number(e.bonus_spd || 0) * Number(m.spd || 1)),
      bonus_hp: Math.round(Number(e.bonus_hp || 0) * Number(m.hp || 1)),
      bonus_crit: Number(e.bonus_crit || 0),
      hax_skill: evRaw.hax_skill || null,
      hax_description: evRaw.hax_description || '',
    };
  }

  const isShopSold = !isSignature && (e.rarity_key === 'common' || e.rarity_key === 'rare');
  const shopPrice = isShopSold ? (cat.SHOP_EQUIPMENT_PRICES?.[e.rarity_key] || null) : null;
  const shopDismantle = shopPrice ? Math.floor(shopPrice * 0.2) : null;
  const gachaDismantle = isSignature ? null : (GACHA_DISMANTLE_VALUES.item[e.rarity_key] || 3);
  const dismantleLt = isSignature
    ? { gacha: null, shop: null, can_dismantle: false }
    : { gacha: gachaDismantle, shop: shopDismantle };
  const sourceText = isSignature
    ? (e.is_exclusive_fuyumi
      ? 'ĐỘC QUYỀN FUYUMI — Không thể quay tại /roll hay Đài Quay Trấn'
      : 'Độc quyền Đài Quay Trấn — Bể Mở Toàn Server (0.0065% cố định, Chọn Pet Tâm Nguyện, Pity cứng 9.580 & cận Pity 8.500+, Tinh Luyện R1-R5 ưu tiên món mới 4:1:0)')
    : isShopSold
      ? `Cửa Hàng /shop (${Number(shopPrice).toLocaleString('vi-VN')} LT), Gacha /roll loai:equipment (${e.drop_rate}% bậc ${rarLabel}) & Bể Tổng /quaytran`
      : `Gacha /roll loai:equipment (${e.drop_rate}% bậc ${rarLabel}) & Bể Tổng /quaytran${e.is_unique ? ' • ĐỘC NHẤT TOÀN SERVER' : ''}`;

  const isAngelUniversal = Boolean(e.is_angel_universal_relic);
  const angelOffOwnerMult = Number(SIGNATURE_ANGEL_OFF_OWNER_STAT_MULT || 1.14);
  const sigStageImages = isSignature
    ? {
        1: resolveR2(
          e.stage_assets?.[1] || e.file,
          ...resolveV27FallbackPath(`${e.item_id}_s1`, 'signatures'),
        ) || imageUrl,
        2: resolveR2(
          e.stage_assets?.[2] || e.file,
          ...resolveV27FallbackPath(`${e.item_id}_s2`, 'signatures'),
        ) || imageUrl,
        3: resolveR2(
          e.stage_assets?.[3] || e.file,
          ...resolveV27FallbackPath(`${e.item_id}_s3`, 'signatures'),
        ) || imageUrl,
      }
    : null;
  if (sigStageImages) {
    for (const st of [1, 2, 3]) {
      if (!sigStageImages[st]) missingAssets.push(`sig_stage:${e.item_id}:s${st}`);
    }
  }

  const signatureFields = isSignature
    ? {
        is_signature: true,
        is_exclusive_fuyumi: Boolean(e.is_exclusive_fuyumi),
        is_angel_universal_relic: isAngelUniversal,
        angel_off_owner_mult: isAngelUniversal ? angelOffOwnerMult : 1,
        owner_pet_id: e.signature_pet_type || e.owner_pet_id || null,
        owner_pet_name: e.owner_pet_name || null,
        stage_images: sigStageImages,
        stage_configs: SIGNATURE_STAGE_CONFIG,
        stage_stats: {
          1: cat.getSignatureRelicStageStats(e, 1, false, 1),
          2: cat.getSignatureRelicStageStats(e, 2, false, 1),
          3: cat.getSignatureRelicStageStats(e, 3, false, 1),
        },
        stage_hax: {
          1: getSignatureRelicHaxForStage(e.item_id, 1, false),
          2: getSignatureRelicHaxForStage(e.item_id, 2, false),
          3: getSignatureRelicHaxForStage(e.item_id, 3, false),
        },
        refinement_config: cat.SIGNATURE_REFINEMENT_CONFIG,
        ultimate_s2: cat.getSignatureRelicUltimateForStage(e.item_id, 2, false) || e.signature_ult_s2 || null,
        ultimate_s3: cat.getSignatureRelicUltimateForStage(e.item_id, 3, false) || e.signature_ult_s3 || null,
        genesis_s3: cat.getSignatureRelicGenesisForStage(e.item_id, 3, false) || e.signature_genesis || null,
        set_bonus_text: isAngelUniversal
          ? '1/3: +15% Chỉ Số (+10–20% Cộng Hưởng) • 2/3: +28% Chỉ Số, +12% Xuyên DEF, +1 Linh Mạch • 3/3: +45% Chỉ Số, +20% Xuyên DEF, +15% ST Kỹ Năng, +2 Linh Mạch & Đồng Kích 3 Trấn. (Mặc 2 hoặc 3 Trấn Angel Khác Chủ: +8% SPD & +6% Toàn Chỉ Số)'
          : '1/3: +15% Chỉ Số (+10–20% Cộng Hưởng) • 2/3: +28% Chỉ Số, +12% Xuyên DEF, +1 Linh Mạch • 3/3: +45% Chỉ Số, +20% Xuyên DEF, +15% ST Kỹ Năng, +2 Linh Mạch & Đồng Kích 3 Trấn.',
        off_owner_rule: isAngelUniversal
          ? 'Thiên Thần Vạn Tương: Đeo Khác Chủ nhận 1.14× Chỉ Số Dạng 1 (nhân Tinh Luyện R1–R5) + 100% HAX Dạng 1; mặc 2 hoặc 3 món Angel kích hoạt Set Thiên Sứ Vạn Tương (+8% SPD & +6% Toàn Chỉ Số). Khóa Dạng 2/3, Tuyệt Kỹ & Sáng Thế cho đúng chủ nhân'
          : 'Giữ 100% Chỉ Số & HAX Dạng 1 (+ Tinh Luyện R1-R5); khóa Dạng 2/3, Tuyệt Kỹ, Sáng Thế & Set Chuyên Vũ cho đúng chủ nhân',
        explorer_protected: true,
      }
    : {};

  return {
    item_id: e.item_id,
    item_name: e.item_name,
    slot,
    slot_label: slotLabel,
    element: e.element || null,
    rarity_key: e.rarity_key,
    display_rarity_key: dispRar,
    rarity_label: rarLabel,
    is_unique: Boolean(e.is_unique),
    drop_rate: Number(e.drop_rate || 0),
    shop_price: shopPrice,
    source_text: sourceText,
    dismantle_lt: dismantleLt,
    bonus_atk: Number(e.bonus_atk || 0),
    bonus_def: Number(e.bonus_def || 0),
    bonus_spd: Number(e.bonus_spd || 0),
    bonus_hp: Number(e.bonus_hp || 0),
    bonus_crit: Number(e.bonus_crit || 0),
    hax_skill: e.hax_skill || null,
    hax_description: e.hax_description || '',
    image_url: imageUrl,
    evo,
    ...signatureFields,
  };
}

function buildEquipmentData(resolveR2) {
  const missingAssets = [];
  const items = Object.values(cat.EQUIPMENT_BY_ID || {}).map((e) => buildEquipmentEntry(e, resolveR2, missingAssets));

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 Equipment assets: ${missingAssets.join(', ')}`);
  }
  return items;
}

function buildPhapTuongData(resolveR2) {
  const missingAssets = [];
  const realmIconByKey = new Map();
  for (const ic of V26_PHAP_TUONG_REALM_ICONS) {
    const url = resolveR2(ic.target_asset_path);
    if (!url) missingAssets.push(`pt_icon:${ic.id}`);
    realmIconByKey.set(`${ic.realm_key}:${ic.element_slug}:${ic.branch_key}`, url);
  }

  const branches = PHAP_TUONG_BRANCHES.map((b) => ({
    id: `${b.element_slug}_${b.branch_key}`,
    element_slug: b.element_slug,
    element: b.element,
    branch_key: b.branch_key,
    name_vi: b.name_vi,
    mechanic_key: b.mechanic_key,
    base_rate: b.base_rate,
    secondary_mechanic_key: b.secondary_mechanic_key || null,
    secondary_base_rate: b.secondary_base_rate || 0,
    description_vi: b.description_vi || '',
    realm_icons: {
      than_thoai: realmIconByKey.get(`than_thoai:${b.element_slug}:${b.branch_key}`) || null,
      doc_nhat: realmIconByKey.get(`doc_nhat:${b.element_slug}:${b.branch_key}`) || null,
      chan_than: realmIconByKey.get(`chan_than:${b.element_slug}:${b.branch_key}`) || null,
      hon_nguyen: realmIconByKey.get(`hon_nguyen:${b.element_slug}:${b.branch_key}`) || null,
    },
  }));

  const thai_so_icons = V26_PHAP_TUONG_THAI_SO_ICONS.map((ts) => {
    const url = resolveR2(ts.target_asset_path);
    if (!url) missingAssets.push(`pt_thaiso:${ts.id}`);
    return {
      id: ts.id,
      element_slug: ts.element_slug,
      element: ts.element,
      name_vi: ts.name_vi,
      rarity: ts.rarity,
      stage: ts.stage,
      branch_keys: [...(ts.branch_keys || [])],
      image_url: url,
    };
  });

  const linh_nguyen = LINH_NGUYEN_TIERS.map((ln) => {
    const url = resolveR2(ln.target_asset_path);
    if (!url) missingAssets.push(`linh_nguyen:${ln.id}`);
    return {
      id: ln.id,
      tier_key: ln.tier_key,
      rank: ln.rank,
      name_vi: ln.name_vi,
      rarity: ln.rarity,
      stage: ln.stage,
      lt_equivalent: ln.lt_equivalent,
      can_craft_from_lower: Boolean(ln.canCraftFromLower),
      description: ln.description || '',
      image_url: url,
    };
  });

  const veUrl = resolveR2(VE_CAU_TRAN_CONSUMABLE.target_asset_path);
  if (!veUrl) missingAssets.push(`ve_cau_tran:${VE_CAU_TRAN_CONSUMABLE.id}`);

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 Phap Tuong assets: ${missingAssets.join(', ')}`);
  }

  return {
    elements: PHAP_TUONG_ELEMENTS.map((e) => ({ ...e })),
    realm_stages: PHAP_TUONG_REALM_STAGES.map((s) => ({ ...s })),
    tier_multipliers: { ...PHAP_TUONG_TIER_MULTIPLIER },
    branches,
    thai_so_icons,
    linh_nguyen,
    ve_cau_tran: {
      id: VE_CAU_TRAN_CONSUMABLE.id,
      name_vi: VE_CAU_TRAN_CONSUMABLE.name_vi,
      description: VE_CAU_TRAN_CONSUMABLE.description || '',
      image_url: veUrl,
    },
  };
}

function buildDomainsData(resolveR2) {
  const missingAssets = [];
  const rawList = [
    ...Object.values(cat.DOMAIN_BY_ID || {}).map((d) => ({ ...d, kind: 'domain' })),
    ...Object.values(cat.DIVINE_SENSE_BY_ID || {}).map((d) => ({ ...d, kind: 'sense' })),
    ...Object.values(cat.DIVINE_REALM_BY_ID || {}).map((d) => ({ ...d, kind: 'realm' })),
  ];

  const items = rawList.map((d) => {
    const id = d.id || d.domain_id || d.sense_id || d.realm_id;
    const isSigDomain = Boolean(
      d.is_signature_domain
      || d.is_cuu_cuc_domain
      || d.rarity_key === 'cuu_cuc'
      || /^sig_/.test(String(id || '')),
    );
    const dispRar = isSigDomain
      ? 'cuu_cuc'
      : (cat.resolveEntityDisplayRarityKey
        ? cat.resolveEntityDisplayRarityKey(d)
        : (d.display_rarity_key || d.rarity_key));
    const rarLabel = RARITY_LABELS_VI[dispRar] || RARITY_LABELS_VI[d.rarity_key] || 'Phàm Phẩm';
    const fallbackDomAsset = d.kind === 'sense'
      ? 'assets/domains/sense_mythic_1.webp'
      : (d.kind === 'realm' ? 'assets/domains/realm_mythic_1.webp' : 'assets/domains/domain_mythic_1.webp');

    const imageUrl = resolveR2(
      isSigDomain ? d.stage_assets?.[3] : null,
      d.file,
      isSigDomain ? `assets/domains/${id}_s3.webp` : null,
      `assets/domains/${id}.webp`,
      `assets/domains/${id}.png`,
      ...resolveV27FallbackPath(id, 'domains'),
      fallbackDomAsset,
    );
    if (!imageUrl) missingAssets.push(`${d.kind}:${id}`);

    const stageImages = isSigDomain
      ? {
          1: resolveR2(d.stage_assets?.[1], `assets/domains/${id}_s1.webp`, ...resolveV27FallbackPath(`${id}_s1`, 'domains'), fallbackDomAsset) || imageUrl,
          2: resolveR2(d.stage_assets?.[2], `assets/domains/${id}_s2.webp`, ...resolveV27FallbackPath(`${id}_s2`, 'domains'), fallbackDomAsset) || imageUrl,
          3: resolveR2(d.stage_assets?.[3], `assets/domains/${id}_s3.webp`, ...resolveV27FallbackPath(`${id}_s3`, 'domains'), fallbackDomAsset) || imageUrl,
        }
      : null;

    const gachaDismantle = (d.is_exclusive_fuyumi || isSigDomain)
      ? null
      : ({ common: 6, rare: 15, epic: 36, mythic: 85 }[d.rarity_key] || 6);

    const sourceLabel = isSigDomain
      ? '/quaytran'
      : (d.is_exclusive_fuyumi ? 'Độc Bản Fuyumi' : '/roll loai:domain • /quaytran');

    const sourceText = isSigDomain
      ? 'Độc quyền Đài Quay Trấn (/quaytran) — Bể Tổng Roll 881 Món (219 Trấn Cứu Cực 0.0065% cố định, Chọn Pet Tâm Nguyện Vampire, Hard Pity 9.580, Tinh Luyện R1–R5 & Thức Tỉnh Dạng 1–3)'
      : d.is_exclusive_fuyumi
        ? 'Độc Bản Toàn Server — Tối Thượng Thần Thoại (Fuyumi)'
        : `Gacha /roll loai:domain (${d.drop_rate}% bậc ${rarLabel}) & Bể Tổng /quaytran${d.is_unique ? ' • ĐỘC NHẤT TOÀN SERVER' : ''}`;

    const ownerPetId = isSigDomain ? (d.signature_pet_type || d.owner_pet_id || null) : null;
    const ownerPetName = isSigDomain
      ? (d.owner_pet_name || (ownerPetId ? cat.PET_BY_TYPE?.[ownerPetId]?.pet_name : null) || null)
      : null;

    return {
      id,
      kind: d.kind,
      kind_label: DOMAIN_KIND_LABELS_VI[d.kind] || d.kind,
      name: d.name || id,
      element: d.element || null,
      matching_pet_elements: d.element ? (DOMAIN_MATCH_PET_ELEMENTS[d.element] || []) : [],
      rarity_key: d.rarity_key,
      display_rarity_key: dispRar,
      rarity_label: rarLabel,
      is_unique: Boolean(d.is_unique),
      is_exclusive_fuyumi: Boolean(d.is_exclusive_fuyumi),
      is_signature_domain: isSigDomain,
      is_signature: isSigDomain,
      is_vampire_domain: isSigDomain,
      owner_pet_id: ownerPetId,
      owner_pet_name: ownerPetName,
      stage_images: stageImages,
      drop_rate: Number(d.drop_rate || 0),
      source_label: sourceLabel,
      source_text: sourceText,
      dismantle_lt: gachaDismantle,
      base_energy: d.base_energy !== undefined && d.base_energy !== null ? Number(d.base_energy) : null,
      bonus_energy: d.bonus_energy !== undefined && d.bonus_energy !== null ? Number(d.bonus_energy) : null,
      buff_boost_pct: d.buff_boost_pct ? Number(d.buff_boost_pct) : 0,
      debuff_boost_pct: d.debuff_boost_pct ? Number(d.debuff_boost_pct) : 0,
      clash_resist_chance: d.clash_resist_chance ? Number(d.clash_resist_chance) : 0,
      extra_enemy_drain: d.extra_enemy_drain ? Number(d.extra_enemy_drain) : 0,
      enemy_active_debuff_pierce: d.enemy_active_debuff_pierce ? Number(d.enemy_active_debuff_pierce) : 0,
      enemy_buff_suppression: d.enemy_buff_suppression ? Number(d.enemy_buff_suppression) : 0,
      buff_desc: d.buff_desc || null,
      debuff_desc: d.debuff_desc || null,
      desc: d.desc || null,
      dao_ap: d.dao_ap
        ? {
            label: d.dao_ap.label || '',
            duration_turns: Number(d.dao_ap.duration_turns || 2),
            scale_factor: Number(d.dao_ap.scale_factor || 1),
          }
        : null,
      image_url: imageUrl,
    };
  });

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 Domain/Sense/Realm assets: ${missingAssets.join(', ')}`);
  }
  return items;
}

function buildQuanliData(resolveR2, pets) {
  const missingAssets = [];
  const shops = V20_SHOPS.map((s) => {
    const iconUrl = resolveR2(s.icon_file, `assets/quanli/shops/shop_${s.shop_id}.webp`);
    if (!iconUrl) missingAssets.push(`shop:${s.shop_id}`);
    return { ...s, icon_url: iconUrl };
  });

  const seasons = V20_SEASONS.map((se) => {
    const bannerUrl = resolveR2(se.banner_file, `assets/quanli/banners/banner_quanli_${se.season_id}.webp`);
    if (!bannerUrl) missingAssets.push(`season:${se.season_id}`);
    return { ...se, banner_url: bannerUrl };
  });

  const ranks = V20_SHOP_RANKS.map((rk) => {
    const iconUrl = resolveR2(`assets/quanli/ranks/${rk.emoji_key}.webp`);
    if (!iconUrl) missingAssets.push(`rank:${rk.id}`);
    return { ...rk, icon_url: iconUrl };
  });

  const icons = {
    pet_wallet_pouch: resolveR2('assets/quanli/icons/pet_wallet_pouch.webp'),
    shop_guestbook: resolveR2('assets/quanli/icons/shop_guestbook.webp'),
    shop_supply_crate: resolveR2('assets/quanli/icons/shop_supply_crate.webp'),
    souvenir_milk_tea: resolveR2('assets/quanli/icons/souvenir_milk_tea.webp'),
    souvenir_onsen_charm: resolveR2('assets/quanli/icons/souvenir_onsen_charm.webp'),
    souvenir_snow_cream: resolveR2('assets/quanli/icons/souvenir_snow_cream.webp'),
    ql_shift_chef: resolveR2('assets/cdn_webp/ql_shift_chef.webp', 'assets/quanli/icons/ql_shift_chef.webp'),
    ql_shift_vip_tea: resolveR2('assets/cdn_webp/ql_shift_vip_tea.webp', 'assets/quanli/icons/ql_shift_vip_tea.webp'),
    ql_shift_festival_drum: resolveR2('assets/cdn_webp/ql_shift_festival_drum.webp', 'assets/quanli/icons/ql_shift_festival_drum.webp'),
  };
  for (const k of ['ql_shift_chef', 'ql_shift_vip_tea', 'ql_shift_festival_drum']) {
    if (!icons[k]) missingAssets.push(`quanli_icon:${k}`);
  }

  const active_shifts = {
    max_shifts_per_day: 6,
    cooldown_minutes: 30,
    second_promo_farm_essence_cost: 15,
    fresh_fish_mult: 1.5,
    fresh_fish_bonus_pct: 50,
    synergy_dish_id: 'dish_tien_ngu_supply_box',
    synergy_dish_url: resolveR2('assets/items/dish_tien_ngu_supply_box.webp') || '',
    synergy_summary: 'Nộp Hộp Tiếp Tế Tiên Ngư 24h (chế từ 5 Cá tươi + 10 Ngư Phù tại Tiên Trù /cauca) để kích hoạt Gói Hải Sản Tươi 24h: +25% Linh Thạch & +25% tỉ lệ Khách Quý toàn bộ quán (+8% LT thêm cho Quán Hải Sản & quán ẩm thực). Kèm 1 Cá Tươi khi vào ca Đứng Bếp nhân 1.5× (+50%) thưởng nóng!',
    shifts: [
      {
        shift_id: 'chef',
        button_id: 'ql_shift_chef',
        name: 'Đứng Bếp Điều Vị',
        emoji_key: 'ql_shift_chef',
        icon_url: icons.ql_shift_chef,
        cost_label: 'Miễn phí (kèm 1 Cá Tươi /cauca nhân 1.5× thưởng nóng)',
        effect_summary: 'Thưởng nóng 150–450 LT (kèm 1 Cá Tươi nhân 1.5× lên 225–675 LT) và kích hoạt Nhiệt Huyết Bếp Trưởng +30% LT/h trong 3 giờ (tối đa cộng dồn 6h) khi xử lý tình huống chuẩn xác.',
      },
      {
        shift_id: 'vip_tea',
        button_id: 'ql_shift_vip_tea',
        name: 'Tiếp Đón Khách Quý',
        emoji_key: 'ql_shift_vip_tea',
        icon_url: icons.ql_shift_vip_tea,
        cost_label: 'Miễn phí (trong trần 6 ca/ngày • 30p hồi chiêu)',
        effect_summary: 'Thưởng nóng 200–600 LT Tiền Tip + +20đ Thiện Cảm Pet Nhân Viên đứng quán + kích hoạt 2× Sổ Khách Quý trong 3 giờ (tối đa cộng dồn 6h) khi chọn chuẩn.',
      },
      {
        shift_id: 'festival_drum',
        button_id: 'ql_shift_festival_drum',
        name: 'Quảng Bá Lễ Hội',
        emoji_key: 'ql_shift_festival_drum',
        icon_url: icons.ql_shift_festival_drum,
        cost_label: 'Ca đầu/ngày miễn phí • Từ ca thứ 2 tốn 15 Linh Quả (/farm)',
        effect_summary: 'Nổi trống khai hội kích hoạt ngay +35% Lượng Khách & +10% VIP cho toàn bộ quán trong 3 giờ (tối đa cộng dồn 6h).',
      },
    ],
  };

  const frameAssetMap = {
    frame_merchant_bronze: { short_id: 'bronze', file: 'assets/quanli/frames/frame_merchant_bronze.png', buff_label: '+4% EXP & +4% Linh Thạch' },
    frame_merchant_jade: { short_id: 'jade', file: 'assets/quanli/frames/frame_merchant_jade.png', buff_label: '+7% EXP & +7% Linh Thạch' },
    frame_merchant_sovereign: { short_id: 'sovereign', file: 'assets/quanli/frames/frame_merchant_sovereign.png', buff_label: '+10% EXP & +10% Linh Thạch' },
  };
  const frames = V20_MERCHANT_AVATAR_FRAMES.map((f) => {
    const meta = frameAssetMap[f.frame_id] || {};
    const url = meta.file ? resolveR2(meta.file) : '';
    if (!url) missingAssets.push(`merchant_frame:${f.frame_id}`);
    return {
      id: meta.short_id || f.frame_id,
      frame_id: f.frame_id,
      name: f.name,
      rarity_label: f.rarity_label || 'Thương Hội',
      guestbook_milestone: Number(f.guestbook_milestone || 0),
      buff_label: meta.buff_label || '',
      description: f.description || '',
      url,
      image_url: url,
    };
  });
  const merchant_frames = frames.map((f) => ({ id: f.id, name: f.name, url: f.url }));

  const souvenirs = QUANLI_SOUVENIRS.map((sv) => {
    const iconUrl = icons[sv.emoji_key] || '';
    return {
      ...sv,
      icon_url: iconUrl,
    };
  });

  const maintenance_tiers = [
    { tier: 'pristine', range: '90% - 100%', min_pct: 90, max_pct: 100, label: 'Khang Trang', lt_bonus_pct: 3, vip_bonus_pct: 5, rep_penalty_pct: 0, note: 'Thưởng +3% Linh Thạch và +5% tỉ lệ Khách Quý.' },
    { tier: 'good', range: '70% - 89%', min_pct: 70, max_pct: 89, label: 'Ổn Định', lt_bonus_pct: 0, vip_bonus_pct: 0, rep_penalty_pct: 0, note: 'Hoạt động bình thường, không thưởng không phạt (Tự động sửa kích hoạt ở < 70%).' },
    { tier: 'worn', range: '40% - 69%', min_pct: 40, max_pct: 69, label: 'Cũ Kỹ', lt_bonus_pct: 0, vip_bonus_pct: 0, rep_penalty_pct: 15, note: 'Giảm 15% điểm Danh Tiếng thu được từ khách.' },
    { tier: 'degraded', range: '15% - 39%', min_pct: 15, max_pct: 39, label: 'Xuống Cấp', lt_bonus_pct: 0, vip_bonus_pct: 0, rep_penalty_pct: 35, note: 'Giảm 35% điểm Danh Tiếng, cần bảo dưỡng sớm.' },
    { tier: 'critical', range: '0% - 14%', min_pct: 0, max_pct: 14, label: 'Hư Hỏng Nặng', lt_bonus_pct: 0, vip_bonus_pct: 0, rep_penalty_pct: 60, note: 'Giảm 60% điểm Danh Tiếng, quán xuống cấp nghiêm trọng.' },
  ];

  const maintenance_rules = {
    decay_pct_per_day: MAINTENANCE_DECAY_PCT_PER_DAY,
    auto_trigger_pct: MAINTENANCE_AUTO_TRIGGER_PCT,
    fee_min_pct: 5,
    fee_max_pct: 10,
    vacation_freezes_decay: true,
    newbie_shield_max_level: NEWBIE_SHIELD_MAX_LEVEL,
    newbie_shield_cap_discontent: NEWBIE_SHIELD_CAP_DISCONTENT,
  };

  const perAxisTotalLt = QUANLI_UPGRADE_STEP_COSTS.reduce((acc, v) => acc + Number(v || 0), 0);
  const perShopMaxUpgradeLt = perAxisTotalLt * 3;
  const pet_wallet_rules = {
    grace_window_minutes: 10,
    grace_free_lt_note: 'Trong vòng 10 phút kể từ khi nạp vào Ví Bé, có thể rút hoàn trả miễn phí đúng khoản Linh Thạch vừa nạp thêm.',
    grace_free_lt_rule: 'Trong vòng 10 phút kể từ khi nạp vào Ví Bé, có thể rút hoàn trả miễn phí đúng khoản Linh Thạch vừa nạp thêm.',
    emergency_cooldown_days: 7,
    emergency_cooldown_hours: 24,
    emergency_fee_pct: 5,
    min_keep_days: 1,
    summary: 'Hoàn trả miễn phí 100% đúng khoản Linh Thạch vừa nạp thêm trong 10 phút đầu. Sau 10 phút: rút khẩn cấp tối đa 1 lần/7 ngày, phí 5%, giữ tối thiểu 1 ngày ngân sách và chờ đủ 24 giờ sau lần nạp gần nhất.',
  };
  const renovation_rules = {
    keep_ratio_pct: Math.round(RENOVATION_KEEP_RATIO * 100),
    cost_per_level: RENOVATION_COST_PER_LEVEL,
    cooldown_hours: RENOVATION_COOLDOWN_HOURS,
  };

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 /quanli assets: ${missingAssets.join(', ')}`);
  }

  const tastes = pets.map((p) => {
    const t = PET_TASTE_BY_TYPE[p.pet_type] || {};
    return {
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      element: p.element,
      display_rarity_key: p.display_rarity_key,
      rarity_label: p.rarity_label,
      species_tag: p.species_tag,
      species_label: p.species_label,
      is_kemonomimi: p.is_kemonomimi,
      image_url: p.image_url,
      staple_shop: t.staple_shop || null,
      favorite_shops: t.favorite_shops || [],
      hated_shops: t.hated_shops || [],
    };
  });

  return {
    quanliBundle: {
      shops,
      seasons,
      ranks,
      icons,
      merchant_frames,
      frames,
      merchant_titles: V20_MERCHANT_TITLES,
      souvenirs,
      weekly_trends: V20_WEEKLY_HOT_TRENDS,
      live_trend_bonuses: { lt_pct: 18, visitor_pct: 10, vip_pct: 3 },
      maintenance_tiers,
      maintenance_rules,
      active_shifts,
      species_labels: SPECIES_LABELS_VI,
      economy: {
        slot_unlocks: QUANLI_SLOT_UNLOCKS,
        upgrade_step_costs: QUANLI_UPGRADE_STEP_COSTS,
        per_axis_total_lt: perAxisTotalLt,
        per_shop_max_upgrade_lt: perShopMaxUpgradeLt,
        axis_meta: QUANLI_AXIS_META,
        active_pet_mults: SHOP_ACTIVE_PET_MULTIPLIER_TABLE,
        supply_tiers: QUANLI_SUPPLY_TIERS,
        weekly_trends: V20_WEEKLY_HOT_TRENDS,
        souvenirs,
        merchant_titles: V20_MERCHANT_TITLES,
        maintenance_tiers,
        maintenance_rules,
        active_shifts,
        pet_wallet_rules,
        renovation_rules,
      },
    },
    tastes,
  };
}

function buildFishingData(resolveR2) {
  const missingAssets = [];
  const SEASON_LABELS_VI = {
    spring: 'Mùa Xuân',
    summer: 'Mùa Hạ',
    autumn: 'Mùa Thu',
    winter: 'Mùa Đông',
  };
  const groundMap = Object.fromEntries(FISHING_GROUNDS.map((g) => [g.ground_id, g]));

  const bannerUrl = resolveR2(FISHING_BANNER_FILE, 'assets/cdn_webp/banner_fishing_sanctuary.webp');
  if (!bannerUrl) missingAssets.push('fishing:banner_fishing_sanctuary');

  const frameUrl = resolveR2('assets/frames/frame_hai_vuong_thuy_dieu.png', 'assets/frames/frame_hai_vuong_thuy_dieu.webp');
  if (!frameUrl) missingAssets.push('fishing:frame_hai_vuong_thuy_dieu');

  const trapUrl = resolveR2('assets/fishing/fish_trap_ngu_lung.webp');
  if (!trapUrl) missingAssets.push('fishing:fish_trap_ngu_lung');

  const tokenUrl = resolveR2('assets/fishing/fish_token_ngu_phu.webp');
  if (!tokenUrl) missingAssets.push('fishing:fish_token_ngu_phu');

  const grounds = FISHING_GROUNDS.map((g) => {
    const boss = SEA_BOSSES.find((b) => b.ground_id === g.ground_id) || null;
    const fishCount = FISH_CATALOG.filter((f) => f.ground_id === g.ground_id).length;
    return {
      ground_id: g.ground_id,
      order: g.order,
      name: g.name,
      min_level: Number(g.min_level || 1),
      min_rod_tier: Number(g.min_rod_tier || 1),
      element: g.element,
      boss_id: g.boss_id || null,
      boss_name: boss ? boss.name : null,
      base_boss_chance_pct: Math.round(Number(g.base_boss_chance || 0) * 100),
      resident_fish_count: fishCount,
      desc: g.desc || '',
    };
  });

  const rods = FISHING_RODS.map((r) => {
    const imageUrl = resolveR2(r.file, `assets/fishing/${r.rod_id}.webp`);
    if (!imageUrl) missingAssets.push(`rod:${r.rod_id}`);
    return {
      rod_id: r.rod_id,
      tier: Number(r.tier),
      name: r.name,
      rarity_key: r.rarity_key,
      rarity_label: r.rarity,
      cost_ngu_phu: Number(r.cost_ngu_phu || 0),
      cost_boss_scales: Number(r.cost_boss_scales || 0),
      weight_bonus_pct: Number(r.weight_bonus_pct || 0),
      rare_bonus_pct: Number(r.rare_bonus_pct || 0),
      boss_power_bonus_pct: Number(r.boss_power_bonus_pct || 0),
      desc: r.desc || '',
      image_url: imageUrl,
    };
  });

  const baits = FISHING_BAITS.map((b) => {
    const imageUrl = resolveR2(b.file, `assets/fishing/${b.bait_id}.webp`);
    if (!imageUrl) missingAssets.push(`bait:${b.bait_id}`);
    return {
      bait_id: b.bait_id,
      name: b.name,
      rarity_key: b.rarity_key,
      rarity_label: b.rarity,
      is_free: Boolean(b.is_free),
      daily_free_casts: Number(b.daily_free_casts || 0),
      cost_ngu_phu: Number(b.cost_ngu_phu || 0),
      cost_farm_essence: Number(b.cost_farm_essence || 0),
      daily_buy_limit: Number(b.daily_buy_limit || 0),
      rare_bonus_pct: Number(b.rare_bonus_pct || 0),
      weight_bonus_pct: Number(b.weight_bonus_pct || 0),
      boss_chance_min_pct: Math.round(Number(b.boss_chance_min || 0) * 100),
      boss_chance_max_pct: Math.round(Number(b.boss_chance_max || 0) * 100),
      boss_chance_add_pct: Math.round(Number(b.boss_chance_add || 0) * 100),
      pearl_bonus_pct: Number(b.pearl_bonus_pct || 0),
      desc: b.desc || '',
      image_url: imageUrl,
    };
  });

  const fish = FISH_CATALOG.map((f) => {
    const imageUrl = resolveR2(f.file, `assets/fishing/${f.fish_id}.webp`);
    if (!imageUrl) missingAssets.push(`fish:${f.fish_id}`);
    const g = f.ground_id ? groundMap[f.ground_id] : null;
    const tMeta = FISHING_TENSION_ACTIONS[f.preferred_tension] || null;
    const rarMeta = FISH_RARITY_META[f.rarity_key] || FISH_RARITY_META.common;
    return {
      fish_id: f.fish_id,
      name: f.name,
      ground_id: f.ground_id || null,
      ground_name: g ? g.name : null,
      ground_order: g ? g.order : null,
      season_id: f.season_id || null,
      season_label: f.season_id ? (SEASON_LABELS_VI[f.season_id] || f.season_id) : null,
      is_seasonal: Boolean(f.is_seasonal),
      rarity_key: f.rarity_key,
      rarity_label: f.rarity || rarMeta.label,
      weight_order: rarMeta.weight_order,
      golden_mult: rarMeta.golden_mult,
      base_lt: Number(f.base_lt || 0),
      base_ngu_phu: Number(f.base_ngu_phu || 0),
      min_kg: Number(f.min_kg || 0),
      max_kg: Number(f.max_kg || 0),
      preferred_tension: f.preferred_tension,
      preferred_tension_label: tMeta ? tMeta.label : f.preferred_tension,
      taste_tags: f.taste_tags || [],
      taste_labels: (f.taste_tags || []).map((tag) => SPECIES_LABELS_VI[tag] || tag),
      desc: f.desc || '',
      image_url: imageUrl,
    };
  });

  const sea_bosses = SEA_BOSSES.map((b) => {
    const imageUrl = resolveR2(b.file, `assets/fishing/${b.boss_id}.webp`);
    if (!imageUrl) missingAssets.push(`sea_boss:${b.boss_id}`);
    const g = groundMap[b.ground_id] || null;
    const gf = b.golden_fish_id ? FISH_BY_ID[b.golden_fish_id] : null;
    return {
      boss_id: b.boss_id,
      order: Number(b.order),
      name: b.name,
      ground_id: b.ground_id,
      ground_name: g ? g.name : b.ground_id,
      element: b.element,
      hax_skill: b.hax_skill || '',
      level: Number(b.combat_template?.level || 1),
      star: Number(b.combat_template?.pet?.star || 1),
      enchant_grade: b.combat_template?.pet?.enchant_grade || 'C',
      stats: b.stats,
      power_score: Number(b.power_score || 0),
      scale_drop: Number(b.scale_drop || 1),
      golden_fish_id: b.golden_fish_id || null,
      golden_fish_name: gf ? gf.name : null,
      ngu_phu_bonus: Number(b.ngu_phu_bonus || 0),
      reset_card_chance_pct: Number((Number(b.reset_card_chance || 0.006) * 100).toFixed(2)),
      cross_reset_drops: { team_tower_pct: 2.5, dungeon_pct: 3.0, tournament_pct: 1.2, total_pct: 6.7 },
      frame_chance_pct: Number((Number(b.frame_chance || 0.025) * 100).toFixed(2)),
      frame_reward_id: b.frame_reward_id || 'frame_hai_vuong_thuy_dieu',
      safe_defeat: true,
      desc: b.desc || '',
      image_url: imageUrl,
    };
  });

  const dishes = TIEN_TRU_DISHES.map((d) => {
    const imageUrl = resolveR2(d.file, `assets/items/${d.dish_id}.webp`);
    if (!imageUrl) missingAssets.push(`dish:${d.dish_id}`);
    return {
      dish_id: d.dish_id,
      item_id: d.item_id,
      name: d.name,
      rarity_key: d.rarity_key,
      rarity_label: d.rarity,
      target_system: d.target_system,
      max_stack: Number(d.max_stack || 20),
      recipe: d.recipe,
      effects: d.effects,
      desc: d.desc || '',
      image_url: imageUrl,
    };
  });

  const pondBannerUrl = resolveR2(
    'assets/cdn_webp/banner_fish_pond.webp',
    'assets/cdn_webp/banner_fishing_sanctuary.webp',
  );
  const pondFeeds = POND_FEEDS.map((f) => ({
    feed_id: f.feed_id,
    item_id: f.item_id,
    name: f.name,
    short_name: f.short_name,
    rarity_key: f.rarity_key,
    rarity: f.rarity,
    price_lt: f.price,
    max_stack: f.max_stack,
    hours_per_bag: f.hours_per_bag,
    max_hours_per_slot: f.max_hours_per_slot,
    tier_effects: f.tier_effects,
    desc: f.description,
    image_url: resolveR2(f.file, `assets/items/${f.item_id}.webp`) || '',
  }));
  const POND_EXCHANGE_SAMPLE_IDS = [
    'fish_p1_nguyet_ly',
    'fish_p2_luc_bao_quy',
    'fish_p1_nguyet_anh_cam_ly',
    'fish_p3_phuong_vi_hoa_ly',
    'fish_p5_cuu_thien_loi_long_ngu',
    'fish_p7_thai_co_con_bang_au',
  ];
  const pondPricePreview = POND_EXCHANGE_SAMPLE_IDS
    .map((fid) => FISH_BY_ID[fid])
    .filter(Boolean)
    .map((meta) => ({
      fish_id: meta.fish_id,
      name: meta.name,
      rarity_key: meta.rarity_key,
      rarity: meta.rarity,
      base_lt: meta.base_lt,
      base_ngu_phu: meta.base_ngu_phu,
      unit_lt: computePondFishSellUnitPrice(meta, { currency: 'lt', isShimmer: false }),
      shimmer_lt: computePondFishSellUnitPrice(meta, { currency: 'lt', isShimmer: true }),
      unit_np: computePondFishSellUnitPrice(meta, { currency: 'ngu_phu', isShimmer: false }),
      offspring_per_day: POND_BASE_OFFSPRING_PER_DAY[meta.rarity_key] || 3.8,
    }));

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 /cauca assets: ${missingAssets.join(', ')}`);
  }

  return {
    version: '3.0',
    banner_url: bannerUrl,
    rules: {
      daily_casts: FISHING_DAILY_CASTS,
      daily_traps: FISHING_DAILY_TRAPS,
      trap_duration_hours: Math.round(FISHING_TRAP_DURATION_MS / 3600000),
      market_lt_hard_cap: FISHING_MARKET_DAILY_LT_HARD_CAP,
      market_overflow_rule: `Sau khi áp dụng mọi hệ số buff, doanh thu Linh Thạch từ Chợ Cá khóa trần cứng ${Number(FISHING_MARKET_DAILY_LT_HARD_CAP).toLocaleString('vi-VN')} LT/ngày; toàn bộ phần vượt trần tự động quy đổi 100% sang Ngư Phù.`,
      golden_hours_vn: FISHING_GOLDEN_HOURS_VN,
      golden_hours_label: '11:00–11:59 • 17:00–17:59 • 21:00–21:59 (UTC+7)',
      golden_weight_bonus_pct: 15,
      golden_boss_chance_mult: 1.5,
      tension_match_weight_bonus_min_pct: 15,
      tension_match_weight_bonus_max_pct: 25,
      tension_match_weight_bonus_label: '+15–25%',
      pet_rescue_note: 'Khi chọn lệch nhịp dây câu, Linh Thú Chính có tỉ lệ cứu dây theo Thiện Cảm & Tốc Độ (SPD) để giữ cá không sổng.',
      safe_boss_combat_note: 'Quyết đấu Thủy Quái Hải Vương an toàn 100%: nếu thất bại chỉ tuột mất quái, KHÔNG trừ độ bền Pháp Bảo và KHÔNG giảm Thiện Cảm Pet.',
    },
    tension_actions: Object.values(FISHING_TENSION_ACTIONS),
    tools: {
      ngu_lung: {
        id: 'fish_trap_ngu_lung',
        name: 'Ngư Lung Tự Động (6 Giờ)',
        daily_limit: FISHING_DAILY_TRAPS,
        duration_hours: Math.round(FISHING_TRAP_DURATION_MS / 3600000),
        desc: 'Đặt tối đa 2 lồng/ngày tại Ngư Trường đã mở khóa; sau 6 giờ thu hoạch cá thụ động không tốn lượt quăng tay.',
        image_url: trapUrl,
      },
      ngu_phu: {
        id: 'fish_token_ngu_phu',
        name: 'Ngư Phù Tiên Hồ',
        desc: 'Tín vật chuyên biệt của Tiên Hồ Thùy Điếu dùng nâng Cần Câu Bậc 2–6, mua Mồi Câu cao cấp và chế 5 món Tiên Trù.',
        image_url: tokenUrl,
      },
    },
    frame_reward: {
      frame_id: 'frame_hai_vuong_thuy_dieu',
      name: 'Hải Vương Thùy Điếu',
      buff_label: '+12% EXP Chat/Voice & +12% LT /daily + /job',
      drop_chance_pct: 2.5,
      image_url: frameUrl,
    },
    aquarium: {
      max_slots: AQUARIUM_MAX_SLOTS,
      per_slot_pct: { exp: 1, luck: 1, seafood_shop: 1, pvp: 0 },
      max_cap_pct: { exp: 6, luck: 6, seafood_shop: 6, pvp: 0 },
      summary: 'Trưng bày tối đa 6 loài cá khác nhau: mỗi ô cộng +1% EXP Chat/Voice, +1% Luck và +1% lợi tức Quán Hải Sản (trần cứng 6 ô = +6%, 0% chỉ số chiến đấu PvP).',
    },
    pond: {
      title: 'Hồ Nuôi Cá « Linh Ngư Trì » (8 Ô)',
      banner_url: pondBannerUrl,
      max_slots: POND_MAX_SLOTS,
      starter_free_slots: POND_STARTER_FREE_SLOTS,
      min_level: POND_STARTER_MIN_LEVEL,
      min_catches: POND_STARTER_MIN_CATCHES,
      broodstock_per_slot: POND_BROODSTOCK_PER_SLOT,
      max_offspring_per_slot: POND_MAX_OFFSPRING_PER_SLOT,
      hours_per_bag: POND_FEED_HOURS_PER_BAG,
      max_feed_hours_per_slot: POND_MAX_FEED_HOURS_PER_SLOT,
      season_match_bonus_pct: POND_SEASON_MATCH_BONUS_PCT,
      net_income_range_label: '800 - 11.500 LT/ngày',
      acclimation: {
        initial_pct: POND_ACCLIMATION_INITIAL_PCT,
        recover_pct_per_day: POND_ACCLIMATION_RECOVER_PCT_PER_DAY,
        max_pct: POND_ACCLIMATION_MAX_PCT,
        summary: 'Mới thả 2 cá thường cùng loài: bắt đầu ở 40% Thích Nghi, hồi +30%/ngày -> đạt 100% sau 3 ngày (40% -> 70% -> 100%).',
      },
      starvation: {
        grace_hours: POND_STARVE_GRACE_HOURS,
        decay_pct_per_day: POND_STARVE_DECAY_PCT_PER_DAY,
        has_vacation_mode: false,
        summary: 'Hết thức ăn 0-48h: thời gian ân hạn (tạm ngưng sinh sản). Quá >48h: mất -25% sức khỏe/ngày; về 0% sẽ chết sạch cả cá gốc lẫn cá con chưa thu. KHÔNG có chế độ Nghỉ Phép.',
      },
      isolation_summary: 'Cô lập hoàn toàn với Bể Thủy Cung 6 ô (+6% Buff) và giỏ cá câu tay: thả cá gốc (2 con thường) từ /cauca; cá con thu hoạch chứa riêng trong Giỏ Thu Hoạch Hồ Nuôi riêng và chỉ tiêu thụ qua /exchange fish.',
      slot_unlocks: POND_SLOT_UNLOCK_SPECS,
      base_offspring_per_day: POND_BASE_OFFSPRING_PER_DAY,
      feeds: pondFeeds,
      exchange: {
        command: '/exchange fish',
        lt_sell_mult: POND_EXCHANGE_LT_SELL_MULT,
        np_sell_mult: POND_EXCHANGE_NP_SELL_MULT,
        shimmer_mult: POND_EXCHANGE_SHIMMER_MULT,
        daily_lt_hard_cap: POND_EXCHANGE_DAILY_LT_HARD_CAP,
        daily_np_hard_cap: POND_EXCHANGE_DAILY_NP_HARD_CAP,
        price_preview: pondPricePreview,
      },
    },
    grounds,
    rods,
    baits,
    fish,
    sea_bosses,
    dishes,
  };
}

function buildMainIndexHtml(cssHash, jsHash, dataHash, counts = {}) {
  const petTotal = counts.pets || 294;
  const petHnTotal = counts.petHns || 74;
  const petEvoTotal = counts.petEvos || 154;
  const petKemoTotal = counts.petKemos || 45;
  const petElfTotal = counts.petElves || 13;
  const petAngelTotal = counts.petAngels || 10;
  const petVampTotal = counts.petVampires || 5;
  const petBeastTotal = Math.max(0, petTotal - petKemoTotal - petElfTotal - petAngelTotal - petVampTotal);
  const petBaseOnly = Math.max(0, petTotal - petEvoTotal);
  const eqTotal = counts.equipment || 601;
  const eqWeapon = counts.eqWeapon || 249;
  const eqGem = counts.eqGem || 176;
  const eqSoul = counts.eqSoul || 176;
  const eqEvoTotal = counts.equipEvos || 144;
  const eqSigTotal = counts.equipSigs || 207;
  const domTotal = counts.domains || 289;
  const domDomainTotal = counts.domDomains || 131;
  const domSenseTotal = counts.domSenses || 79;
  const domRealmTotal = counts.domRealms || 79;
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>SuMi Codex Ver 3.0 — Thư Viện Linh Thú, Pháp Bảo &amp; Lãnh Địa</title>
  <meta name="description" content="Từ điển tra cứu toàn diện ${petTotal} Linh Thú (gồm ${petVampTotal} Vampire Mắt Đỏ, ${petAngelTotal} Thiên Thần &amp; ${petElfTotal} Tinh Linh), ${eqTotal} Pháp Bảo (gồm ${eqSigTotal} Chuyên Vũ Cứu Cực &amp; 144 Tiến Hóa Chân Thần), 30 Pháp Tướng &amp; 10 Thái Sơ, ${domTotal} Linh Vực / Thần Thức / Thần Cảnh (gồm 15 Huyết Vực Cứu Cực), 65 Role Quyền Năng, /truytinh, /batdiep, /thuongdoan, /tulong và Vạn Giới Chinh Đồ 3.0A/3.0B Tiền Đồn của SuMi Ver 3.0.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="./styles.css?v=${cssHash}">
</head>
<body>
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>

  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="./">
        <span class="brand-crest" id="brand-crest-slot" aria-hidden="true"></span>
        <span class="brand-text">
          <strong>SuMi Codex</strong>
          <small>Ver 3.0 Portal</small>
        </span>
      </a>
      <nav class="main-nav" aria-label="Điều hướng chính">
        <a class="nav-link active" href="./">Từ Điển Codex</a>
        <a class="nav-link" href="./meta/">Meta Ver 3.0</a>
        <a class="nav-link" href="./guides/">Cẩm Nang</a>
        <a class="nav-link" href="./glossary/">Thuật Ngữ</a>
        <a class="nav-link" href="./commands/">Danh Bạ Lệnh</a>
        <a class="nav-link" href="./quanli/">Phố /quanli</a>
        <a class="nav-link" href="./cauca/">Ngư Phổ /cauca</a>
        <a class="nav-link" href="./me/">Tiên Phủ (/me)</a>
      </nav>
      <div class="header-actions">
        <div id="wiki-auth-slot" class="wiki-auth-slot"></div>
        <button type="button" id="fx-toggle-btn" class="btn-ghost btn-sm" aria-pressed="true" title="Bật/tắt dải sáng theo chuột">
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/></svg>
          <span class="hide-xs">Ánh sáng chuột</span>
        </button>
        <button type="button" id="quick-search-btn" class="btn-ghost btn-sm" title="Tìm nhanh (Ctrl+K)">
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <span class="hide-xs">Tìm nhanh</span>
          <kbd class="kbd hide-sm">Ctrl+K</kbd>
        </button>
      </div>
    </div>
  </header>

  <main class="wrap" id="wiki-app">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Từ Điển Bách Khoa Tiên Giới</h1>
        <p>Tra cứu trực quan chi tiết chỉ số, kỹ năng nội tại, Tuyệt Kỹ Chân Thần, Thần Kỹ Hồn Nguyên và Pháp Bảo đồng hệ.</p>
      </div>
      <div class="hero-pills" id="hero-pills">
        <button type="button" class="hero-pill" data-jump-tab="pets"><strong>${petTotal}</strong><span>Linh Thú</span></button>
        <button type="button" class="hero-pill" data-jump-tab="equipment"><strong>${eqTotal}</strong><span>Pháp Bảo</span></button>
        <button type="button" class="hero-pill" data-jump-tab="phaptuong"><strong>30 Nhánh</strong><span>Pháp Tướng</span></button>
        <button type="button" class="hero-pill" data-jump-tab="domains"><strong>${domTotal}</strong><span>Lãnh Địa</span></button>
        <a class="hero-pill hero-pill-accent" href="./meta/"><strong>Top 20</strong><span>Meta Ver 3.0</span></a>
        <a class="hero-pill" href="./quanli/"><strong>12 Quán</strong><span>Phố /quanli</span></a>
        <a class="hero-pill" href="./cauca/"><strong>40 Cá</strong><span>Tiên Hồ /cauca</span></a>
      </div>
    </section>

    <section id="codex-index-bar" class="codex-index-bar hidden" aria-label="Tiến độ sưu tập Codex"></section>

    <div class="tab-bar" role="tablist" aria-label="Danh mục thư viện">
      <button type="button" class="tab-btn active" role="tab" aria-selected="true" data-tab="pets">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 13c-3 0-5 2-5 4.5S9 21 12 21s5-1 5-3.5S15 13 12 13z"/><circle cx="7" cy="9" r="1.8"/><circle cx="17" cy="9" r="1.8"/><circle cx="10" cy="5.5" r="1.8"/><circle cx="14" cy="5.5" r="1.8"/></svg>
        <span>Linh Thú</span>
        <span class="tab-count" id="cnt-tab-pets">${petTotal}</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="equipment">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5-9.5 9.5H5v-5l9.5-9.5z"/><path d="M12 7l5 5"/></svg>
        <span>Pháp Bảo</span>
        <span class="tab-count" id="cnt-tab-equipment">${eqTotal}</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="phaptuong">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 16.3 6.4 19.2l1.1-6.2L3 8.6l6.2-.9L12 2z"/></svg>
        <span>Pháp Tướng</span>
        <span class="tab-count" id="cnt-tab-phaptuong">30</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="domains">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 20 7 20 17 12 22 4 17 4 7"/><circle cx="12" cy="12" r="3"/></svg>
        <span>Linh Vực • Thần Thức • Thần Cảnh</span>
        <span class="tab-count" id="cnt-tab-domains">${domTotal}</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="compare">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7H3m0 0l3-3M3 7l3 3"/><path d="M16 17h5m0 0l-3-3m3 3l-3 3"/><path d="M12 4v16"/></svg>
        <span>So Sánh Linh Thú</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="roles">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6 6 .9-4.5 4.4 1.1 6.2L12 16.5l-5.6 3 1.1-6.2L3 8.9 9 8z"/></svg>
        <span>Roles Quyền Năng</span>
        <span class="tab-count" id="cnt-tab-roles">65</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="frames">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="12" r="4"/></svg>
        <span>Khung Viền (/frames)</span>
      </button>
    </div>

    <!-- TAB 1: LINH THÚ -->
    <section id="panel-pets" class="tab-panel active">
      <div class="kind-pills" id="pet-species-pills">
        <button type="button" class="kind-pill active" data-species="">Tất cả (${petTotal})</button>
        <button type="button" class="kind-pill" data-species="vampire">Huyết Tộc / Vampire (${petVampTotal})</button>
        <button type="button" class="kind-pill" data-species="kemo">Thú Nhân / Kemonomimi (${petKemoTotal})</button>
        <button type="button" class="kind-pill" data-species="elf">Tinh Linh / Elf (${petElfTotal})</button>
        <button type="button" class="kind-pill" data-species="angel">Thiên Thần / Angel (${petAngelTotal})</button>
        <button type="button" class="kind-pill" data-species="beast">Thuần Linh Thú (${petBeastTotal})</button>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="pet-q" type="search" placeholder="Tìm tên, UID, chủ sở hữu Độc Nhất, kỹ năng HAX, Ultimate (không cần dấu)...">
        </div>
        <select id="pet-el" aria-label="Lọc theo Nguyên Tố">
          <option value="">Tất cả Nguyên Tố</option>
          <option value="Kim">Kim</option>
          <option value="Mộc">Mộc</option>
          <option value="Thủy">Thủy</option>
          <option value="Hỏa">Hỏa</option>
          <option value="Thổ">Thổ</option>
          <option value="Lôi">Lôi</option>
          <option value="Quang">Quang</option>
          <option value="Ám">Ám</option>
          <option value="Hư Không">Hư Không</option>
          <option value="Hỗn Độn">Hỗn Độn</option>
        </select>
        <select id="pet-rar" aria-label="Lọc theo Phẩm Cấp">
          <option value="">Tất cả Phẩm Cấp</option>
          <option value="supreme">Độc Bản Fuyumi</option>
          <option value="hon_nguyen">Tối Thượng Hồn Nguyên (${petHnTotal})</option>
          <option value="evolved_supreme">Tối Thượng Chân Thần (${petEvoTotal})</option>
          <option value="unique_supreme">Tối Thượng</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="pet-evo" aria-label="Lọc theo Cảnh Giới Tiến Hóa">
          <option value="">Tất cả Cảnh Giới</option>
          <option value="hn">Có Hồn Nguyên (${petHnTotal})</option>
          <option value="evo">Có Chân Thần (${petEvoTotal})</option>
          <option value="base_only">Chỉ Bản Gốc (${petBaseOnly})</option>
          <option value="vampire">Huyết Tộc / Vampire (${petVampTotal})</option>
          <option value="kemo">Thú Nhân / Kemonomimi (${petKemoTotal})</option>
          <option value="elf">Tinh Linh / Elf (${petElfTotal})</option>
          <option value="angel">Thiên Thần / Angel (${petAngelTotal})</option>
          <option value="starter">Khởi Đầu</option>
        </select>
        <select id="pet-species" aria-label="Lọc theo Chủng Loài">
          <option value="">Tất cả Chủng Loài</option>
        </select>
        <select id="pet-sort" aria-label="Sắp xếp Linh Thú">
          <option value="rarity">Sắp xếp: Phẩm Cấp</option>
          <option value="ecp">Sắp xếp: Sức Mạnh ECP v3.0</option>
          <option value="power">Sắp xếp: Lực Chiến</option>
          <option value="atk">Sắp xếp: ATK Cao</option>
          <option value="def">Sắp xếp: DEF Cao</option>
          <option value="spd">Sắp xếp: SPD Cao</option>
          <option value="hp">Sắp xếp: HP Cao</option>
          <option value="name">Sắp xếp: Tên A–Z</option>
        </select>
        <select id="pet-view-form" aria-label="Dạng hiển thị mặc định">
          <option value="hn" selected>Dạng xem: Hồn Nguyên</option>
          <option value="evo">Dạng xem: Chân Thần (Evo)</option>
          <option value="base">Dạng xem: Bản Gốc</option>
        </select>
      </div>
      <div class="filter-summary" id="pet-summary"></div>
      <div id="pet-grid" class="codex-grid"></div>
      <div class="pager" id="pet-pager"></div>
    </section>

    <!-- TAB 2: PHÁP BẢO -->
    <section id="panel-equipment" class="tab-panel hidden">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="eq-q" type="search" placeholder="Tìm tên Pháp Bảo, UID, chủ sở hữu Độc Nhất, hiệu ứng HAX...">
        </div>
        <select id="eq-slot" aria-label="Lọc theo Ô Trang Bị">
          <option value="">Tất cả Ô Trang Bị</option>
          <option value="weapon">Vũ Khí (${eqWeapon})</option>
          <option value="gem">Bảo Ngọc (${eqGem})</option>
          <option value="soul">Chiến Hồn (${eqSoul})</option>
        </select>
        <select id="eq-el" aria-label="Lọc theo Nguyên Tố">
          <option value="">Tất cả Nguyên Tố</option>
          <option value="Kim">Kim</option>
          <option value="Mộc">Mộc</option>
          <option value="Thủy">Thủy</option>
          <option value="Hỏa">Hỏa</option>
          <option value="Thổ">Thổ</option>
          <option value="Lôi">Lôi</option>
          <option value="Quang">Quang</option>
          <option value="Ám">Ám</option>
          <option value="Hư Không">Hư Không</option>
          <option value="Hỗn Độn">Hỗn Độn</option>
          <option value="Không Gian">Không Gian</option>
          <option value="Luân Hồi">Luân Hồi</option>
        </select>
        <select id="eq-rar" aria-label="Lọc theo Phẩm Cấp">
          <option value="">Tất cả Phẩm Cấp</option>
          <option value="cuu_cuc">Chuyên Vũ Cứu Cực (${eqSigTotal})</option>
          <option value="unique_supreme">Tối Thượng</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="eq-evo" aria-label="Lọc Tiến Hóa">
          <option value="">Tất cả Pháp Bảo</option>
          <option value="sig">Chuyên Vũ Cứu Cực (${eqSigTotal})</option>
          <option value="evo">Có Tiến Hóa Chân Thần (${eqEvoTotal})</option>
        </select>
        <select id="eq-sort" aria-label="Sắp xếp Pháp Bảo">
          <option value="rarity">Sắp xếp: Phẩm Cấp</option>
          <option value="atk">Sắp xếp: ATK Cộng</option>
          <option value="def">Sắp xếp: DEF Cộng</option>
          <option value="spd">Sắp xếp: SPD Cộng</option>
          <option value="hp">Sắp xếp: HP Cộng</option>
          <option value="crit">Sắp xếp: Bạo Kích</option>
          <option value="name">Sắp xếp: Tên A–Z</option>
        </select>
      </div>
      <div class="filter-summary" id="eq-summary"></div>
      <div id="eq-grid" class="codex-grid"></div>
      <div class="pager" id="eq-pager"></div>
    </section>

    <!-- TAB 3: LÃNH ĐỊA (LINH VỰC / THẦN THỨC / THẦN CẢNH) -->
    <section id="panel-domains" class="tab-panel hidden">
      <div class="kind-pills" id="dom-kind-pills">
        <button type="button" class="kind-pill active" data-kind="">Tất cả (${domTotal})</button>
        <button type="button" class="kind-pill" data-kind="domain">Linh Vực (${domDomainTotal})</button>
        <button type="button" class="kind-pill" data-kind="sense">Thần Thức (${domSenseTotal})</button>
        <button type="button" class="kind-pill" data-kind="realm">Thần Cảnh (${domRealmTotal})</button>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="dom-q" type="search" placeholder="Tìm tên, UID, chủ sở hữu Độc Nhất, hiệu ứng Buff / Debuff...">
        </div>
        <select id="dom-el" aria-label="Lọc theo Hệ Vực">
          <option value="">Tất cả Hệ Vực</option>
          <option value="Kiếm Vực">Kiếm Vực</option>
          <option value="Huyễn Vực">Huyễn Vực</option>
          <option value="Trận Vực">Trận Vực</option>
          <option value="Minh Vực">Minh Vực</option>
          <option value="Thánh Vực">Thánh Vực</option>
          <option value="Hỗn Độn Vực">Hỗn Độn Vực</option>
        </select>
        <select id="dom-rar" aria-label="Lọc theo Phẩm Cấp">
          <option value="">Tất cả Phẩm Cấp</option>
          <option value="cuu_cuc">Huyết Vực Cứu Cực (15)</option>
          <option value="supreme">Độc Bản Fuyumi</option>
          <option value="unique_supreme">Tối Thượng</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="dom-feat" aria-label="Lọc Đặc Tính">
          <option value="">Tất cả Đặc Tính</option>
          <option value="dao_ap">Có Đạo Áp</option>
          <option value="pierce">Xuyên Kháng Vực</option>
          <option value="suppress">Áp Chế Buff Địch</option>
        </select>
        <select id="dom-sort" aria-label="Sắp xếp Lãnh Địa">
          <option value="rarity">Sắp xếp: Phẩm Cấp</option>
          <option value="energy">Sắp xếp: Linh Mạch</option>
          <option value="name">Sắp xếp: Tên A–Z</option>
        </select>
      </div>
      <div class="filter-summary" id="dom-summary"></div>
      <div id="dom-grid" class="codex-grid"></div>
      <div class="pager" id="dom-pager"></div>
    </section>

    <!-- TAB 4: SO SÁNH LINH THÚ -->
    <section id="panel-compare" class="tab-panel hidden">
      <div class="compare-controls">
        <div class="compare-picker">
          <label for="cmpA-search">Linh Thú A</label>
          <input id="cmpA-search" type="search" placeholder="Gõ tên để lọc danh sách A...">
          <select id="cmpA"></select>
          <div class="cmp-form-row" id="cmpA-forms"></div>
        </div>
        <div class="compare-swap-col">
          <button type="button" id="cmp-swap" class="btn-ghost" title="Đảo vị trí A và B">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10h14l-4-4"/><path d="M17 14H3l4 4"/></svg>
            <span>Đảo</span>
          </button>
        </div>
        <div class="compare-picker">
          <label for="cmpB-search">Linh Thú B</label>
          <input id="cmpB-search" type="search" placeholder="Gõ tên để lọc danh sách B...">
          <select id="cmpB"></select>
          <div class="cmp-form-row" id="cmpB-forms"></div>
        </div>
      </div>
      <div id="cmp-out" class="compare-board"></div>
    </section>

    <!-- TAB 5: ROLES QUYỀN NĂNG -->
    <section id="panel-roles" class="tab-panel hidden">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="roles-q" type="search" placeholder="Tìm Role Quyền Năng, quyền Discord hoặc buff EXP/Farm/Quanli/Pet...">
        </div>
        <select id="roles-rar" aria-label="Lọc theo Phẩm Cấp Role">
          <option value="">Tất cả Phẩm Cấp (65)</option>
          <option value="supreme">Chí Tôn (5)</option>
          <option value="mythic">Thần Thoại (8)</option>
          <option value="epic">Tiên Phẩm (12)</option>
          <option value="rare">Linh Phẩm (16)</option>
          <option value="common">Phàm Phẩm (24)</option>
        </select>
      </div>
      <div class="roles-v25-rules-bar" role="note" aria-label="Quy tắc Role Ver 2.5">
        <span><strong>Trần Buff Kinh Tế (v2.5):</strong> Farm LT tối đa <code>+75%</code> • Phố /quanli tối đa <code>+60%</code> • Thám Hiểm tối đa <code>+60%</code></span>
        <span><strong>Trần Tích Lũy Thời Hạn:</strong> Tối đa <code>365 ngày</code> / Role có hạn (phần vượt trần tự động rã sang Linh Thạch) &bull; Đổi gói LT <code>/exchange</code> phẳng <code>500 LT</code></span>
      </div>
      <div class="filter-summary" id="roles-summary"></div>
      <div id="roles-grid" class="portal-grid"></div>
    </section>

    <!-- TAB 6: KHUNG VIỀN (/frames) -->
    <section id="panel-frames" class="tab-panel hidden">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="frames-q" type="search" placeholder="Tìm Khung Avatar (/frames)...">
        </div>
      </div>
      <div class="filter-summary" id="frames-summary"></div>
      <div id="frames-grid" class="codex-grid"></div>
    </section>

    <!-- TAB 7: PHÁP TƯỚNG & THÁI SƠ (/phaptuong — Ver 2.5) -->
    <section id="panel-phaptuong" class="tab-panel hidden">
      <div class="roles-v25-rules-bar" role="note" aria-label="Quy tắc Pháp Tướng & Thái Sơ Ver 2.5">
        <span><strong>Pháp Tướng (100% → 200%):</strong> Chọn khóa 1 trong 3 nhánh Hệ (<code>b1 / b2 / b3</code>), nâng 10 bậc (+10%/bậc) bằng Linh Nguyên từ Ví Bé <code>/quanli</code>.</span>
        <span><strong>Thái Sơ Pháp Tướng (300% → 400% MAX):</strong> Chạm 200% thăng hoa hợp nhất cả <strong>3/3 nhánh</strong> cùng lúc; cường hóa thêm 10 bậc lên <strong>400% MAX</strong>.</span>
        <span><strong>Thăng Bậc Khi Tiến Hóa Pet:</strong> Pet lên Chân Thần / Hồn Nguyên giữ nguyên 100% nhánh &amp; <code>%</code> theo bậc cũ (<code>×2.00 / ×2.45</code>); dùng <strong>Thăng Bậc Pháp Tướng</strong> (bù chênh lệch Linh Nguyên bậc mới + LT/TT/Đạo Tinh, 0 tốn lại Pet phôi) để nâng hệ số lên <code>×2.45 / ×3.00</code>.</span>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="pt-q" type="search" placeholder="Tìm Pháp Tướng, Hệ, nhánh b1/b2/b3, Thái Sơ, Linh Nguyên...">
        </div>
        <select id="pt-el" aria-label="Lọc theo Hệ Nguyên Tố">
          <option value="">Tất cả 10 Hệ Nguyên Tố</option>
          <option value="Kim">Kim</option>
          <option value="Mộc">Mộc</option>
          <option value="Thủy">Thủy</option>
          <option value="Hỏa">Hỏa</option>
          <option value="Thổ">Thổ</option>
          <option value="Lôi">Lôi</option>
          <option value="Quang">Quang</option>
          <option value="Ám">Ám</option>
          <option value="Hư Không">Hư Không</option>
          <option value="Hỗn Độn">Hỗn Độn</option>
        </select>
        <select id="pt-realm" aria-label="Cảnh giới hiển thị Pháp Tướng">
          <option value="hon_nguyen" selected>Ảnh Cảnh Giới: Hồn Nguyên</option>
          <option value="chan_than">Ảnh Cảnh Giới: Chân Thần</option>
          <option value="doc_nhat">Ảnh Cảnh Giới: Độc Nhất</option>
          <option value="than_thoai">Ảnh Cảnh Giới: Thần Thoại</option>
          <option value="thai_so">Xem 10 Thái Sơ 3/3 (400% MAX)</option>
        </select>
      </div>
      <div id="pt-linh-nguyen-strip" class="pt-ln-strip"></div>
      <div class="filter-summary" id="pt-summary"></div>
      <div id="pt-thai-so-grid" class="codex-grid hidden"></div>
      <div id="pt-grid" class="codex-grid"></div>
    </section>
  </main>

  <!-- /info 2-COLUMN DETAIL MODAL (PURE HTML/CSS) -->
  <div id="info-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="modal-entity-title">
    <div class="modal-shell">
      <div class="modal-topbar">
        <div class="modal-nav-group">
          <button type="button" id="modal-prev" class="icon-btn" title="Mục trước (Phím mũi tên trái)">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
          </button>
          <button type="button" id="modal-next" class="icon-btn" title="Mục tiếp theo (Phím mũi tên phải)">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
          </button>
          <span class="modal-crumb" id="modal-crumb">Tra cứu /info</span>
        </div>
        <div class="modal-top-actions">
          <button type="button" id="modal-share" class="btn-ghost btn-sm" title="Sao chép liên kết trực tiếp">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            <span>Chia sẻ</span>
          </button>
          <button type="button" id="modal-close" class="icon-btn" title="Đóng (Esc)">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
      <div class="modal-columns" id="modal-body"></div>
    </div>
  </div>

  <!-- HD ZOOM OVERLAY -->
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Splash Art HD">
    </div>
  </div>

  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="./app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

function injectCaucaNavLink(html, base = '..', isActive = false) {
  const caucaHref = `${base}/cauca/`;
  if (html.includes(`href="${caucaHref}"`)) return html;
  const linkTag = `<a class="nav-link${isActive ? ' active' : ''}" href="${caucaHref}">Ngư Phổ /cauca</a>`;
  return html
    .replace(
      /(<a class="nav-link(?:\s+active)?" href="\.\.\/quanli\/">Phố \/quanli<\/a>)/,
      `$1\n        ${linkTag}`,
    );
}

function buildQuanliHtml(cssHash, jsHash, dataHash, counts = {}) {
  const petTotal = counts.pets || 274;
  const headerHtml = injectCaucaNavLink(buildSharedHeader({ active: 'quanli', base: '..' }), '..', false);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Phố Thương Nghiệp /quanli — SuMi Codex Ver 3.0</title>
  <meta name="description" content="Cẩm nang 4 Mùa &amp; Xu Hướng Tuần, Ca Trực Vàng Chủ Quán 6 ca/ngày, Trục Sức Chứa (C) PA A, 12 Quán Thương Mại, 5 Hạng Quán, Khẩu Vị ${petTotal} Linh Thú và Máy Tính ROI SuMi Ver 3.0.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="quanli">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>

  ${headerHtml}

  <main class="wrap" id="quanli-app">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Phố Thương Nghiệp Tiên Giới</h1>
        <p>Hệ thống 12 Quán theo 4 Mùa &amp; Xu Hướng Tuần, Ca Trực Vàng Chủ Quán 6 ca/ngày, Trục Sức Chứa (C) Phương Án A (-40% hỏng quán, bỏ phí sửa/đổi theo C, +72% Tip &amp; +3.15% VIP), 5 Hạng Quán NPC, Khẩu Vị ${petTotal} Linh Thú và Máy Tính ROI Ver 2.5.</p>
      </div>
    </section>

    <section class="ql-section" id="ql-season-hero-section">
      <div class="section-head">
        <h2>1. Bốn Mùa Thương Mại &amp; Xu Hướng Tuần</h2>
        <div id="ql-season-tabs" class="kind-pills"></div>
      </div>
      <div id="ql-season-banner"></div>
    </section>

    <section class="ql-section portal-card" id="ql-shifts-section">
      <div class="section-head">
        <h2>1B. « Ca Trực Vàng Chủ Quán » (6 Ca/Ngày • 30p CD) &amp; Liên Thông Tiên Trù /cauca</h2>
      </div>
      <div id="ql-active-shifts"></div>
    </section>

    <section class="ql-section portal-card">
      <div class="section-head">
        <h2>0. Bảo Dưỡng Quán 5 Bậc, Trục Sức Chứa (C) PA A, Ví Bé &amp; 10p Hoàn Trả (Ver 2.5)</h2>
      </div>
      <div id="ql-maintenance-table"></div>
      <div id="ql-wallet-rules"></div>
    </section>

    <section class="ql-section portal-card">
      <div class="section-head">
        <h2>0B. Nhập Nguyên Liệu Quán — 3 Gói Tiếp Tế Đặc Sản &amp; Hộp Tiên Ngư (24 Giờ)</h2>
      </div>
      <ul class="portal-list">
        <li><strong>Gói 1 — Tiếp Tế Linh Quả Tươi (50 Linh Quả • 24h):</strong> Tăng <strong>+15% Linh Thạch</strong> và <strong>+15% Danh Tiếng</strong> cho ô quán được chọn.</li>
        <li><strong>Gói 2 — Tiếp Tế Thanh Tâm Đan (1× Linh Quả Thanh Tâm Đan hoặc 120 Linh Quả • 24h):</strong> Tăng <strong>+22% Linh Thạch</strong>, <strong>+15% Danh Tiếng</strong> và <strong>+6.25% tỉ lệ Khách Quý</strong>.</li>
        <li><strong>Gói 3 — Tiếp Tế Tạo Hóa Thượng Phẩm (1× Hồng Mông Tạo Hóa Đan • 24h):</strong> Tăng <strong>+30% Linh Thạch</strong>, <strong>+40% Danh Tiếng</strong>, <strong>+8.75% tỉ lệ Khách Quý</strong> và <strong>bảo đảm ít nhất 1 Khách Quý</strong> ghé thăm trong kỳ.</li>
        <li><strong>Hộp Tiếp Tế Tiên Ngư 24h (Tiên Trù /cauca — 5 Cá tươi + 10 Ngư Phù):</strong> Tăng <strong>+25% Linh Thạch</strong> &amp; <strong>+25% tỉ lệ Khách Quý</strong> toàn bộ quán đang mở (cộng thêm <strong>+8% Linh Thạch</strong> cho Quán Hải Sản &amp; quán ẩm thực).</li>
      </ul>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>0C. Bảng Phí Mở 4 Ô Quán &amp; Nâng Trục (54.000 LT / quán)</h2>
      </div>
      <div id="ql-costs-grid"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>2. Thư Viện 12 Quán Thương Mại</h2>
      </div>
      <div id="ql-shops" class="codex-grid ql-shops-grid grid-cols-4"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>3. Năm Hạng Quán &amp; Tỉ Lệ Khách NPC</h2>
      </div>
      <div id="ql-ranks" class="ranks-grid"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>3B. Danh Hiệu Thương Nhân (+2% đến +10% Rep) &amp; 3 Viền Thương Hội</h2>
      </div>
      <div id="ql-titles-frames"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>3C. 5 Quà Lưu Niệm Pet Chính Mang Về</h2>
      </div>
      <div id="ql-souvenirs" class="portal-grid grid-bento-5"></div>
    </section>

    <section class="ql-section" id="ql-taste-section">
      <div class="section-head">
        <h2>4. Tra Cứu Khẩu Vị ${petTotal} Linh Thú</h2>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="ql-taste-q" type="search" placeholder="Tìm tên Linh Thú hoặc tên Quán (không cần dấu)...">
        </div>
        <select id="ql-taste-shop" aria-label="Lọc theo Quán ưa thích">
          <option value="">Tất cả 12 Quán</option>
        </select>
        <select id="ql-taste-species" aria-label="Lọc theo Chủng Loài">
          <option value="">Tất cả Chủng Loài</option>
        </select>
      </div>
      <div class="filter-summary" id="ql-taste-summary"></div>
      <div id="ql-taste-out" class="codex-grid"></div>
      <div class="pager" id="ql-taste-pager"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>5. Máy Tính Lợi Nhuận &amp; Hoàn Vốn (ROI) Ver 2.5</h2>
      </div>
      <div class="roi-panel">
        <div class="roi-controls">
          <div class="roi-field">
            <label for="roi-e">Hiệu Suất (E): <strong id="roi-e-val">5</strong>/10</label>
            <input id="roi-e" type="range" min="1" max="10" value="5">
          </div>
          <div class="roi-field">
            <label for="roi-r">Danh Tiếng (R): <strong id="roi-r-val">5</strong>/10</label>
            <input id="roi-r" type="range" min="1" max="10" value="5">
          </div>
          <div class="roi-field">
            <label for="roi-c">Sức Chứa (C): <strong id="roi-c-val">5</strong>/10</label>
            <input id="roi-c" type="range" min="1" max="10" value="5">
          </div>
          <div class="roi-field">
            <label for="roi-slots">Số Ô Quán (1–4)</label>
            <select id="roi-slots">
              <option value="1">1 Quán</option>
              <option value="2">2 Quán</option>
              <option value="3">3 Quán</option>
              <option value="4" selected>4 Quán (Tối đa)</option>
            </select>
          </div>
          <div class="roi-field">
            <label for="roi-mult">Linh Thú Đại Diện</label>
            <select id="roi-mult"></select>
          </div>
          <div class="roi-field">
            <label for="roi-rank">Hạng Quán (Tăng Tỉ Lệ VIP%)</label>
            <select id="roi-rank"></select>
          </div>
          <div class="roi-field">
            <label for="roi-season">Mùa Hoạt Động</label>
            <select id="roi-season">
              <option value="1.0">Mùa Bình Thường (1.00x)</option>
              <option value="1.25">Đúng Mùa Thuận (1.25x)</option>
              <option value="1.40">Đỉnh Mùa + Hợp Quán (1.40x)</option>
            </select>
          </div>
        </div>
        <div class="roi-results" id="roi-out"></div>
        <div class="roi-rank-note" id="roi-rank-note"></div>
      </div>
    </section>
  </main>

  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

function buildCaucaHtml(cssHash, jsHash, dataHash) {
  const headerHtml = injectCaucaNavLink(buildSharedHeader({ active: 'cauca', base: '..' }), '..', true);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Tiên Hồ Thùy Điếu /cauca — Ngư Phổ 40 Loài, Hải Vương, Tiên Trù &amp; Linh Ngư Trì | SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Cẩm nang toàn diện Tiên Hồ Thùy Điếu (/cauca) SuMi Ver 3.0: 7 Ngư Trường, 40 loài cá, 6 Cần Câu, 4 Mồi (đổi 3 mồi bằng Linh Quả tại /exchange + tự đổi Linh Quả bảo vệ Ngư Phù), 6 Hải Vương, 5 Món Tiên Trù và Linh Ngư Trì 8 Ô (800 – 11.500 LT/ngày).">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="cauca">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>

  ${headerHtml}

  <main class="wrap" id="cauca-app">
    <section id="cauca-hero"></section>

    <section class="ql-section" id="cauca-grounds-section">
      <div class="section-head">
        <h2>1. Bảy Ngư Trường Tiên Giới &amp; Điều Kiện Mở Khóa</h2>
      </div>
      <div id="cauca-grounds" class="portal-grid grid-bento-7"></div>
    </section>

    <section class="ql-section" id="cauca-gear-section">
      <div class="section-head">
        <h2>2. Sáu Bậc Cần Câu, Bốn Loại Mồi &amp; Ngư Lung Tự Động 6 Giờ</h2>
      </div>
      <div id="cauca-tools" class="portal-grid grid-cols-3" style="margin-bottom:16px"></div>
      <h3 style="margin:0 0 10px;font-size:1rem">6 Bậc Cần Câu (Thanh Trúc -&gt; Hỗn Độn Thần Điếu)</h3>
      <div id="cauca-rods" class="portal-grid grid-cols-3" style="margin-bottom:18px"></div>
      <h3 style="margin:0 0 10px;font-size:1rem">4 Loại Mồi Câu Tiên Hồ (Ver 2.5: Đổi Linh Quả tại /exchange &amp; Tự Đổi Khi Ghim Mồi)</h3>
      <p class="portal-muted" style="margin:0 0 12px;font-size:13px">Từ <strong>Ver 2.5</strong>, cả 3 loại mồi đặc biệt đều đổi trực tiếp bằng Linh Quả <code>/farm</code> tại <code>/exchange</code> (<strong>Ngũ Sắc 8</strong> • <strong>Đan Hương 12</strong> • <strong>Huyết Long 25 Linh Quả</strong>, dùng chung trần <code>2/ngày</code> Huyết Long). Khi hết mồi trong túi, <code>/cauca</code> vẫn giữ ghim mồi đang chọn và tự đổi 1 viên bằng Linh Quả (bảo vệ tuyệt đối <strong>Ngư Phù</strong> để nâng Cần Câu) — nếu thiếu nguyên liệu sẽ dừng an toàn thay vì tự tụt về mồi thường.</p>
      <div id="cauca-baits" class="portal-grid grid-cols-4"></div>
    </section>

    <section class="ql-section" id="cauca-dex-section">
      <div class="section-head">
        <h2>3. Ngư Phổ 40 Loài Cá (28 Cá Theo Hồ + 12 Đặc Sản Bốn Mùa)</h2>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="fish-q" type="search" placeholder="Tìm tên cá, mã ID, ngư trường, mùa hoặc nhịp dây (không cần dấu)...">
        </div>
        <select id="fish-ground" aria-label="Lọc theo Ngư Trường hoặc Mùa">
          <option value="">Tất cả Hồ &amp; 4 Mùa (40)</option>
          <option value="ground_1">Hồ I: Nguyệt Ảnh Linh Trì (4)</option>
          <option value="ground_2">Hồ II: Thanh Trúc Hàn Đàm (4)</option>
          <option value="ground_3">Hồ III: Xích Diễm Dung Giang (4)</option>
          <option value="ground_4">Hồ IV: Bắc Hải Huyền Băng Uyên (4)</option>
          <option value="ground_5">Hồ V: Tử Tiêu Lôi Trạch (4)</option>
          <option value="ground_6">Hồ VI: Ngân Hà Tinh Hải (4)</option>
          <option value="ground_7">Hồ VII: Hồng Mông Quy Khư (4)</option>
          <option value="season:spring">Đặc Sản Mùa Xuân (3)</option>
          <option value="season:summer">Đặc Sản Mùa Hạ (3)</option>
          <option value="season:autumn">Đặc Sản Mùa Thu (3)</option>
          <option value="season:winter">Đặc Sản Mùa Đông (3)</option>
        </select>
        <select id="fish-rar" aria-label="Lọc theo Phẩm Cấp Cá">
          <option value="">Tất cả Phẩm Cấp</option>
          <option value="sovereign">Vương Giả</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="fish-tension" aria-label="Lọc theo Nhịp Dây Khắc Chế">
          <option value="">Tất cả Nhịp Dây</option>
          <option value="pull_hard">Giật Mạnh</option>
          <option value="slack_line">Thả Dây</option>
          <option value="steady_reel">Thu Đều</option>
        </select>
      </div>
      <div class="filter-summary" id="fish-summary"></div>
      <div id="fish-grid" class="codex-grid"></div>
    </section>

    <section class="ql-section" id="cauca-boss-section">
      <div class="section-head">
        <h2>4. Sáu Thủy Quái Hải Vương &amp; Chiến Đấu An Toàn (6.7% Thẻ Reset Đa Chế Độ • 0.6% Thẻ Tẩy Trần • 2.5% Khung Hải Vương)</h2>
      </div>
      <div id="cauca-bosses" class="portal-grid grid-cols-3"></div>
    </section>

    <section class="ql-section" id="cauca-dishes-section">
      <div class="section-head">
        <h2>5. Tiên Trù 5 Món Đặc Sản</h2>
      </div>
      <div id="cauca-dishes" class="portal-grid grid-bento-5"></div>
    </section>

    <section class="ql-section" id="cauca-aquarium-section">
      <div class="section-head">
        <h2>6. Bể Thủy Cung Tiên Phủ 6 Ô (Trần +6% &bull; 0% PvP)</h2>
      </div>
      <div id="cauca-aquarium"></div>
    </section>

    <section class="ql-section" id="cauca-pond-section">
      <div class="section-head">
        <h2>7. Hồ Nuôi Cá &laquo; Linh Ngư Trì &raquo; (8 Ô &bull; 800 &ndash; 11.500 LT/ngày) &amp; /exchange fish</h2>
      </div>
      <div id="cauca-pond"></div>
    </section>
  </main>

  <!-- HD ZOOM OVERLAY -->
  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Splash Art HD">
    </div>
  </div>

  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'meta'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'quanli'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'cauca'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'guides'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'glossary'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'me'), { recursive: true });

  const r2Manifest = loadR2Manifest();
  const cdnBase = (cat.R2_PUBLIC_BASE_URL || 'https://cdn.thodong.com').replace(/\/+$/, '');
  const resolveR2 = makeR2Resolver(r2Manifest, cdnBase);

  const metaIcons = buildMetaIcons(resolveR2);
  const pets = buildPetsData(resolveR2);
  const equipment = buildEquipmentData(resolveR2);
  const phapTuongData = buildPhapTuongData(resolveR2);
  const domains = buildDomainsData(resolveR2);
  const metaV30Data = await buildMetaV30Data(pets, { equipment, domains });
  const { quanliBundle, tastes } = buildQuanliData(resolveR2, pets);
  const fishingData = buildFishingData(resolveR2);
  const portal = buildPortalDatasets(resolveR2, r2Manifest);
  const requiredTournAssets = [
    TOURNAMENT_BANNER_FILE,
    TOURNAMENT_CREST_FILE,
    TOURNAMENT_GRAND_CHEST_FILE,
    TOURNAMENT_CARD_ICONS.weapon,
    TOURNAMENT_CARD_ICONS.blessing,
    TOURNAMENT_CARD_ICONS.ascension,
  ];
  for (const tf of requiredTournAssets) {
    if (!resolveR2(tf)) {
      throw new Error(`Missing R2 /tournament asset: ${tf}`);
    }
  }

  fs.writeFileSync(path.join(DATA_DIR, 'meta_icons.json'), JSON.stringify(metaIcons));
  fs.writeFileSync(path.join(DATA_DIR, 'meta_v30.json'), JSON.stringify(metaV30Data));
  fs.writeFileSync(path.join(DATA_DIR, 'pets.json'), JSON.stringify(pets));
  fs.writeFileSync(path.join(DATA_DIR, 'equipment.json'), JSON.stringify(equipment));
  fs.writeFileSync(path.join(DATA_DIR, 'phap_tuong.json'), JSON.stringify(phapTuongData));
  fs.writeFileSync(path.join(DATA_DIR, 'domains.json'), JSON.stringify(domains));
  fs.writeFileSync(path.join(DATA_DIR, 'quanli_shops.json'), JSON.stringify(quanliBundle));
  fs.writeFileSync(path.join(DATA_DIR, 'pets_tastes.json'), JSON.stringify(tastes));
  fs.writeFileSync(path.join(DATA_DIR, 'fishing.json'), JSON.stringify(fishingData));
  fs.writeFileSync(path.join(DATA_DIR, 'guides.json'), JSON.stringify(portal.guidesData));
  fs.writeFileSync(path.join(DATA_DIR, 'glossary.json'), JSON.stringify(portal.glossaryData));
  fs.writeFileSync(path.join(DATA_DIR, 'commands.json'), JSON.stringify(portal.commandsData));
  fs.writeFileSync(path.join(DATA_DIR, 'roles_cosmetics.json'), JSON.stringify(portal.rolesCosmeticsData));
  fs.writeFileSync(path.join(DATA_DIR, 'changelogs.json'), JSON.stringify(portal.changelogsData));

  // Clean up obsolete files from V1 build
  for (const stale of ['catalogs.json', 'meta_200m.json']) {
    const p = path.join(DATA_DIR, stale);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  const cssSrc = path.join(TPL_DIR, 'styles.css');
  const appSrc = path.join(TPL_DIR, 'app.js');
  if (!fs.existsSync(cssSrc) || !fs.existsSync(appSrc)) {
    throw new Error('Missing scripts/wiki_templates/styles.css or app.js');
  }

  const shortHash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
  const cssHash = shortHash(fs.readFileSync(cssSrc));
  const jsHash = shortHash(fs.readFileSync(appSrc));
  const dataHashFiles = [
    'meta_icons.json',
    'meta_v30.json',
    'pets.json',
    'equipment.json',
    'phap_tuong.json',
    'domains.json',
    'quanli_shops.json',
    'pets_tastes.json',
    'fishing.json',
    'commands.json',
    'guides.json',
    'glossary.json',
    'roles_cosmetics.json',
    'changelogs.json',
  ];
  const dataHash = shortHash(Buffer.concat(
    dataHashFiles.map((f) => fs.readFileSync(path.join(DATA_DIR, f))),
  ));

  const headersContent = [
    '/',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '/*.html',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '/*/',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '/styles.css',
    '  Cache-Control: public, max-age=31536000, immutable',
    '/app.js',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');

  fs.copyFileSync(cssSrc, path.join(WIKI_DIR, 'styles.css'));
  fs.copyFileSync(appSrc, path.join(WIKI_DIR, 'app.js'));
  fs.writeFileSync(path.join(WIKI_DIR, '_headers'), headersContent, 'utf8');
  const wikiCounts = {
    pets: pets.length,
    petEvos: pets.filter((p) => p.evo).length,
    petHns: pets.filter((p) => p.hn).length,
    petKemos: pets.filter((p) => p.is_kemonomimi).length,
    petElves: pets.filter((p) => p.is_elf).length,
    petAngels: pets.filter((p) => p.is_angel).length,
    petVampires: pets.filter((p) => p.is_vampire).length,
    equipment: equipment.length,
    eqWeapon: equipment.filter((e) => e.slot === 'weapon').length,
    eqGem: equipment.filter((e) => e.slot === 'gem').length,
    eqSoul: equipment.filter((e) => e.slot === 'soul').length,
    equipEvos: equipment.filter((e) => e.evo).length,
    equipSigs: equipment.filter((e) => e.is_signature).length,
    domains: domains.length,
    domDomains: domains.filter((d) => d.kind === 'domain').length,
    domSenses: domains.filter((d) => d.kind === 'sense').length,
    domRealms: domains.filter((d) => d.kind === 'realm').length,
  };
  fs.writeFileSync(path.join(WIKI_DIR, 'index.html'), buildMainIndexHtml(cssHash, jsHash, dataHash, wikiCounts), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'meta', 'index.html'), buildMetaV30Html(cssHash, jsHash, dataHash, metaV30Data), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'quanli', 'index.html'), buildQuanliHtml(cssHash, jsHash, dataHash, wikiCounts), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'cauca', 'index.html'), buildCaucaHtml(cssHash, jsHash, dataHash), 'utf8');
  const portalCounts = {
    faqCount: portal.guidesData?.faqs?.length || 92,
    itemGuideCount: portal.guidesData?.items_guide?.length || 77,
    commandCount: portal.commandsData?.total || 75,
    guideCount: portal.guidesData?.categories?.length || 16,
  };
  fs.writeFileSync(
    path.join(WIKI_DIR, 'guides', 'index.html'),
    injectCaucaNavLink(buildGuidesHtml(cssHash, jsHash, dataHash, portalCounts), '..', false),
    'utf8',
  );
  fs.writeFileSync(
    path.join(WIKI_DIR, 'glossary', 'index.html'),
    injectCaucaNavLink(buildGlossaryHtml(cssHash, jsHash, dataHash), '..', false),
    'utf8',
  );
  fs.writeFileSync(
    path.join(WIKI_DIR, 'commands', 'index.html'),
    injectCaucaNavLink(buildCommandsHtml(cssHash, jsHash, dataHash, portalCounts), '..', false),
    'utf8',
  );
  fs.writeFileSync(
    path.join(WIKI_DIR, 'me', 'index.html'),
    injectCaucaNavLink(buildMeHtml(cssHash, jsHash, dataHash), '..', false),
    'utf8',
  );

  // Strict Zero-Unicode-Emoji Gate across ALL generated HTML/CSS/JS + ALL data/*.json
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const staticChecks = [
    'styles.css',
    'app.js',
    'index.html',
    'meta/index.html',
    'quanli/index.html',
    'cauca/index.html',
    'guides/index.html',
    'glossary/index.html',
    'commands/index.html',
    'me/index.html',
  ];
  for (const f of staticChecks) {
    const txt = fs.readFileSync(path.join(WIKI_DIR, f), 'utf8');
    if (emojiRe.test(txt)) {
      throw new Error(`Unicode emoji detected in sumi-wiki/${f}`);
    }
  }
  const jsonFiles = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json'));
  for (const jf of jsonFiles) {
    const txt = fs.readFileSync(path.join(DATA_DIR, jf), 'utf8');
    if (emojiRe.test(txt)) {
      throw new Error(`Unicode emoji detected in sumi-wiki/data/${jf}`);
    }
  }

  // Verify taste diversity (must not all collapse to milk_tea)
  const uniqueStaples = new Set(tastes.map((t) => t.staple_shop).filter(Boolean));
  const uniqueFavs = new Set(tastes.flatMap((t) => t.favorite_shops || []));
  if (uniqueFavs.size < 6) {
    throw new Error(`Taste diversity check failed: only ${uniqueFavs.size} unique favorite shops`);
  }

  console.log(JSON.stringify({
    ok: true,
    wikiDir: WIKI_DIR,
    pets: pets.length,
    petEvos: pets.filter((p) => p.evo).length,
    petHns: pets.filter((p) => p.hn).length,
    equipment: equipment.length,
    equipEvos: equipment.filter((e) => e.evo).length,
    domains: domains.length,
    shops: quanliBundle.shops.length,
    tastes: tastes.length,
    fish: fishingData.fish.length,
    seaBosses: fishingData.sea_bosses.length,
    dishes: fishingData.dishes.length,
    commands: portal.commandsData.total,
    tournamentStages: TOURNAMENT_STAGE_SPECS.length,
    tournamentChapters: TOURNAMENT_CHAPTERS.length,
    faqs: Array.isArray(portal.guidesData?.faqs) ? portal.guidesData.faqs.length : 0,
    faqCategories: Array.isArray(portal.guidesData?.faq_categories) ? portal.guidesData.faq_categories.length : 0,
    itemsGuide: Array.isArray(portal.guidesData?.items_guide) ? portal.guidesData.items_guide.length : 0,
    itemGroups: Array.isArray(portal.guidesData?.item_groups) ? portal.guidesData.item_groups.length : 0,
    roadmapStages: Array.isArray(portal.guidesData?.roadmap_stages) ? portal.guidesData.roadmap_stages.length : 0,
    uniqueStaples: uniqueStaples.size,
    uniqueFavs: uniqueFavs.size,
    metaTop20: metaV30Data.top20.length,
    metaHnEcp: metaV30Data.all_hon_nguyen_ecp.length,
  }));
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
