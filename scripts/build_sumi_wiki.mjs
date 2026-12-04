import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as cat from '../src/data/catalog.js';
import {
  V20_WEAPON_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
} from '../src/data/v20ExpansionCatalog.js';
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
import { GENESIS_SKILL_REGISTRY } from '../src/services/battleEngine/genesisEngine.js';
import { buildPortalDatasets } from './wiki_v2_1_portal_data.mjs';
import {
  buildGuidesHtml,
  buildGlossaryHtml,
  buildCommandsHtml,
  buildMeHtml,
} from './wiki_v2_1_portal_pages.mjs';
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
};

function loadR2Manifest() {
  const r2ManifestPath = path.join(ROOT, 'src', 'config', 'r2_manifest.json');
  if (!fs.existsSync(r2ManifestPath)) {
    throw new Error('Missing src/config/r2_manifest.json');
  }
  return JSON.parse(fs.readFileSync(r2ManifestPath, 'utf8'));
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
    }
    return null;
  };
}

function formatTriggerLabel(ult) {
  if (!ult || !ult.trigger) return '';
  const t = ult.trigger;
  if (t.kind === 'dmgDealtAndTaken') return `Tích ${Math.round((t.pctMaxHp || 0) * 100)}% MaxHP tổng ST`;
  if (t.kind === 'dmgDealt') return `Gây ${Math.round((t.pctMaxHp || 0) * 100)}% MaxHP ST`;
  if (t.kind === 'dmgTaken') return `Nhận ${Math.round((t.pctMaxHp || 0) * 100)}% MaxHP ST`;
  if (t.kind === 'turns') return `Mỗi ${t.turns || 3} hiệp`;
  if (t.kind === 'lowHp') return `HP dưới ${Math.round((t.pctMaxHp || 0.4) * 100)}%`;
  if (t.kind === 'onDeathOrLowHp') return `Sinh tử / HP thấp`;
  return String(t.kind || '');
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

    const imageUrl = resolveR2(
      p.image_file,
      `assets/pets/${p.pet_type}.webp`,
      `assets/pets/${p.pet_type}.png`,
    );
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
      );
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
      );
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
    const speciesTag = tasteProfile.species_tag || 'fox';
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
    const hnIconUrl = resolveR2(`assets/pets/${p.pet_type}_hon_nguyen_icon.webp`);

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
      is_kemonomimi: Boolean(p.is_kemonomimi || tasteProfile.is_kemonomimi),
      role: p.role || null,
      role_label: p.role ? (ROLE_LABELS_VI[p.role] || p.role) : null,
      archetype: p.archetype || null,
      species_tag: speciesTag,
      species_label: SPECIES_LABELS_VI[speciesTag] || speciesTag,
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

function buildEquipmentData(resolveR2) {
  const missingAssets = [];
  const items = Object.values(cat.EQUIPMENT_BY_ID || {}).map((e) => {
    const dispRar = cat.resolveEntityDisplayRarityKey
      ? cat.resolveEntityDisplayRarityKey(e)
      : (e.display_rarity_key || e.rarity_key);
    const rarLabel = RARITY_LABELS_VI[dispRar] || RARITY_LABELS_VI[e.rarity_key] || 'Phàm Phẩm';
    const slot = e.item_type || 'weapon';
    const slotLabel = SLOT_LABELS_VI[slot] || slot;

    const imageUrl = resolveR2(
      e.file,
      `assets/items/${e.item_id}.webp`,
      `assets/items/${e.item_id}.png`,
    );
    if (!imageUrl) missingAssets.push(`equipBase:${e.item_id}`);

    const evRaw = V20_WEAPON_EVOLUTIONS?.[e.item_id] || null;
    let evo = null;
    if (evRaw) {
      const evoImg = resolveR2(
        `assets/items/${e.item_id}_evo.webp`,
        evRaw.evo_image_file,
        `assets/items/${e.item_id}_evo.png`,
      );
      if (!evoImg) missingAssets.push(`equipEvo:${e.item_id}`);
      const m = evRaw.stat_mult || {};
      evo = {
        evolved_name: evRaw.evolved_name,
        image_url: evoImg,
        stat_mult: {
          atk: Number(m.atk || 1),
          def: Number(m.def || 1),
          spd: Number(m.spd || 1),
        },
        bonus_atk: Math.round(Number(e.bonus_atk || 0) * Number(m.atk || 1)),
        bonus_def: Math.round(Number(e.bonus_def || 0) * Number(m.def || 1)),
        bonus_spd: Math.round(Number(e.bonus_spd || 0) * Number(m.spd || 1)),
        bonus_hp: Number(e.bonus_hp || 0),
        bonus_crit: Number(e.bonus_crit || 0),
        hax_skill: evRaw.hax_skill || null,
        hax_description: evRaw.hax_description || '',
      };
    }

    const isShopSold = e.rarity_key === 'common' || e.rarity_key === 'rare';
    const shopPrice = isShopSold ? (cat.SHOP_EQUIPMENT_PRICES?.[e.rarity_key] || null) : null;
    const shopDismantle = shopPrice ? Math.floor(shopPrice * 0.2) : null;
    const gachaDismantle = GACHA_DISMANTLE_VALUES.item[e.rarity_key] || 3;
    const sourceText = isShopSold
      ? `Cửa Hàng /shop (${Number(shopPrice).toLocaleString('vi-VN')} LT) & Gacha /roll loai:equipment (${e.drop_rate}% bậc ${rarLabel})`
      : `Độc quyền Gacha /roll loai:equipment (${e.drop_rate}% bậc ${rarLabel})${e.is_unique ? ' • ĐỘC NHẤT TOÀN SERVER' : ''}`;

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
      dismantle_lt: { gacha: gachaDismantle, shop: shopDismantle },
      bonus_atk: Number(e.bonus_atk || 0),
      bonus_def: Number(e.bonus_def || 0),
      bonus_spd: Number(e.bonus_spd || 0),
      bonus_hp: Number(e.bonus_hp || 0),
      bonus_crit: Number(e.bonus_crit || 0),
      hax_skill: e.hax_skill || null,
      hax_description: e.hax_description || '',
      image_url: imageUrl,
      evo,
    };
  });

  if (missingAssets.length > 0) {
    throw new Error(`Missing R2 Equipment assets: ${missingAssets.join(', ')}`);
  }
  return items;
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
    const dispRar = cat.resolveEntityDisplayRarityKey
      ? cat.resolveEntityDisplayRarityKey(d)
      : (d.display_rarity_key || d.rarity_key);
    const rarLabel = RARITY_LABELS_VI[dispRar] || RARITY_LABELS_VI[d.rarity_key] || 'Phàm Phẩm';

    const imageUrl = resolveR2(
      d.file,
      `assets/domains/${id}.webp`,
      `assets/domains/${id}.png`,
    );
    if (!imageUrl) missingAssets.push(`${d.kind}:${id}`);

    const gachaDismantle = d.is_exclusive_fuyumi
      ? null
      : ({ common: 6, rare: 15, epic: 36, mythic: 85 }[d.rarity_key] || 6);

    const sourceText = d.is_exclusive_fuyumi
      ? 'Độc Bản Toàn Server — Tối Thượng Thần Thoại (Fuyumi)'
      : `Độc quyền Gacha /roll loai:domain (${d.drop_rate}% bậc ${rarLabel})${d.is_unique ? ' • ĐỘC NHẤT TOÀN SERVER' : ''}`;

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
      drop_rate: Number(d.drop_rate || 0),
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
    { tier: 'good', range: '70% - 89%', min_pct: 70, max_pct: 89, label: 'Ổn Định', lt_bonus_pct: 0, vip_bonus_pct: 0, rep_penalty_pct: 0, note: 'Hoạt động bình thường, không thưởng không phạt (Tự động sửa kích hoạt ở <= 70%).' },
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
    grace_free_lt_note: 'Trong vòng 10 phút kể từ khi nạp vào Ví Bé, có thể rút hoàn trả miễn phí đúng phần grace_free_lt vừa nạp.',
    grace_free_lt_rule: 'Trong vòng 10 phút kể từ khi nạp vào Ví Bé, có thể rút hoàn trả miễn phí đúng phần grace_free_lt vừa nạp.',
    emergency_cooldown_days: 7,
    emergency_cooldown_hours: 24,
    emergency_fee_pct: 5,
    min_keep_days: 1,
    summary: 'Hoàn trả miễn phí 100% đúng phần grace_free_lt trong 10 phút đầu. Sau 10 phút: rút khẩn cấp tối đa 1 lần/7 ngày, phí 5%, giữ tối thiểu 1 ngày ngân sách và nghỉ 24h hồi ví.',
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
        pet_wallet_rules,
        renovation_rules,
      },
    },
    tastes,
  };
}

function buildMainIndexHtml(cssHash, jsHash, dataHash) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>SuMi Codex Ver 2.2 — Thư Viện Linh Thú, Pháp Bảo &amp; Lãnh Địa</title>
  <meta name="description" content="Từ điển tra cứu toàn diện 231 Linh Thú, 304 Pháp Bảo, 204 Linh Vực / Thần Thức / Thần Cảnh, Tiên Phủ Cá Nhân /me và Phố Thương Nghiệp /quanli của SuMi Ver 2.2.">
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
          <small>Ver 2.2 Portal</small>
        </span>
      </a>
      <nav class="main-nav" aria-label="Điều hướng chính">
        <a class="nav-link active" href="./">Từ Điển Codex</a>
        <a class="nav-link" href="./guides/">Cẩm Nang</a>
        <a class="nav-link" href="./glossary/">Thuật Ngữ</a>
        <a class="nav-link" href="./commands/">Danh Bạ Lệnh</a>
        <a class="nav-link" href="./quanli/">Phố /quanli</a>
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
        <button type="button" class="hero-pill" data-jump-tab="pets"><strong>231</strong><span>Linh Thú</span></button>
        <button type="button" class="hero-pill" data-jump-tab="equipment"><strong>304</strong><span>Pháp Bảo</span></button>
        <button type="button" class="hero-pill" data-jump-tab="domains"><strong>204</strong><span>Lãnh Địa</span></button>
        <a class="hero-pill" href="./quanli/"><strong>12 Quán</strong><span>Phố /quanli</span></a>
      </div>
    </section>

    <section id="codex-index-bar" class="codex-index-bar hidden" aria-label="Tiến độ sưu tập Codex"></section>

    <div class="tab-bar" role="tablist" aria-label="Danh mục thư viện">
      <button type="button" class="tab-btn active" role="tab" aria-selected="true" data-tab="pets">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 13c-3 0-5 2-5 4.5S9 21 12 21s5-1 5-3.5S15 13 12 13z"/><circle cx="7" cy="9" r="1.8"/><circle cx="17" cy="9" r="1.8"/><circle cx="10" cy="5.5" r="1.8"/><circle cx="14" cy="5.5" r="1.8"/></svg>
        <span>Linh Thú</span>
        <span class="tab-count" id="cnt-tab-pets">231</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="equipment">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 4.5l5 5-9.5 9.5H5v-5l9.5-9.5z"/><path d="M12 7l5 5"/></svg>
        <span>Pháp Bảo</span>
        <span class="tab-count" id="cnt-tab-equipment">304</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="domains">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 20 7 20 17 12 22 4 17 4 7"/><circle cx="12" cy="12" r="3"/></svg>
        <span>Linh Vực • Thần Thức • Thần Cảnh</span>
        <span class="tab-count" id="cnt-tab-domains">204</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="compare">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7H3m0 0l3-3M3 7l3 3"/><path d="M16 17h5m0 0l-3-3m3 3l-3 3"/><path d="M12 4v16"/></svg>
        <span>So Sánh Linh Thú</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="roles">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6 6 .9-4.5 4.4 1.1 6.2L12 16.5l-5.6 3 1.1-6.2L3 8.9 9 8z"/></svg>
        <span>Roles Quyền Năng</span>
      </button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="frames">
        <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="12" r="4"/></svg>
        <span>Khung Viền (/frames)</span>
      </button>
    </div>

    <!-- TAB 1: LINH THÚ -->
    <section id="panel-pets" class="tab-panel active">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="pet-q" type="search" placeholder="Tìm tên, UID, kỹ năng HAX, Ultimate, Hồn Nguyên (không cần dấu)...">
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
          <option value="unique_supreme">Tối Thượng</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="pet-evo" aria-label="Lọc theo Cảnh Giới Tiến Hóa">
          <option value="">Tất cả Cảnh Giới</option>
          <option value="hn">Có Hồn Nguyên (31)</option>
          <option value="evo">Có Chân Thần (91)</option>
          <option value="base_only">Chỉ Bản Gốc (140)</option>
          <option value="kemo">Thú Nhân / Kemonomimi</option>
          <option value="starter">Khởi Đầu</option>
        </select>
        <select id="pet-species" aria-label="Lọc theo Chủng Loài">
          <option value="">Tất cả Chủng Loài</option>
        </select>
        <select id="pet-sort" aria-label="Sắp xếp Linh Thú">
          <option value="rarity">Sắp xếp: Phẩm Cấp</option>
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
          <input id="eq-q" type="search" placeholder="Tìm tên Pháp Bảo, UID, hiệu ứng HAX, Chân Thần...">
        </div>
        <select id="eq-slot" aria-label="Lọc theo Ô Trang Bị">
          <option value="">Tất cả Ô Trang Bị</option>
          <option value="weapon">Vũ Khí (130)</option>
          <option value="gem">Bảo Ngọc (87)</option>
          <option value="soul">Chiến Hồn (87)</option>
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
          <option value="unique_supreme">Tối Thượng</option>
          <option value="mythic">Thần Thoại</option>
          <option value="epic">Tiên Phẩm</option>
          <option value="rare">Linh Phẩm</option>
          <option value="common">Phàm Phẩm</option>
        </select>
        <select id="eq-evo" aria-label="Lọc Tiến Hóa">
          <option value="">Tất cả Pháp Bảo</option>
          <option value="evo">Có Tiến Hóa Chân Thần (30)</option>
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
        <button type="button" class="kind-pill active" data-kind="">Tất cả (204)</button>
        <button type="button" class="kind-pill" data-kind="domain">Linh Vực (86)</button>
        <button type="button" class="kind-pill" data-kind="sense">Thần Thức (59)</button>
        <button type="button" class="kind-pill" data-kind="realm">Thần Cảnh (59)</button>
      </div>
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="dom-q" type="search" placeholder="Tìm tên, UID, hiệu ứng Buff / Debuff / Đạo Áp...">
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
    <section id="panel-roles" class="tab-panel">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="roles-q" type="search" placeholder="Tìm Role Quyền Năng, quyền Discord hoặc buff EXP/Luck...">
        </div>
      </div>
      <div id="roles-grid" class="portal-grid"></div>
    </section>

    <!-- TAB 6: KHUNG VIỀN (/frames) -->
    <section id="panel-frames" class="tab-panel">
      <div class="filter-bar">
        <div class="search-wrap">
          <svg class="ic search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="frames-q" type="search" placeholder="Tìm Khung Avatar (/frames)...">
        </div>
      </div>
      <div id="frames-grid" class="codex-grid"></div>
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
  <script src="./app.js?v=${jsHash}"></script>
</body>
</html>`;
}

function buildQuanliHtml(cssHash, jsHash, dataHash) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Phố Thương Nghiệp /quanli — SuMi Codex Ver 2.0 Pro</title>
  <meta name="description" content="Cẩm nang 4 Mùa, 12 Quán Thương Mại, 5 Hạng Quán, Khẩu Vị 231 Linh Thú và Máy Tính Lợi Nhuận Hoàn Vốn (ROI) SuMi Ver 2.0.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="quanli">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>

  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="../">
        <span class="brand-crest" id="brand-crest-slot" aria-hidden="true"></span>
        <span class="brand-text">
          <strong>SuMi Codex</strong>
          <small>Ver 2.2 • Phố Thương Nghiệp</small>
        </span>
      </a>
      <nav class="main-nav" aria-label="Điều hướng chính">
        <a class="nav-link" href="../">Từ Điển Codex</a>
        <a class="nav-link" href="../guides/">Cẩm Nang</a>
        <a class="nav-link" href="../glossary/">Thuật Ngữ</a>
        <a class="nav-link" href="../commands/">Danh Bạ Lệnh</a>
        <a class="nav-link active" href="./">Phố /quanli</a>
        <a class="nav-link" href="../me/">Tiên Phủ (/me)</a>
      </nav>
      <div class="header-actions">
        <div id="wiki-auth-slot" class="wiki-auth-slot"></div>
        <button type="button" id="fx-toggle-btn" class="btn-ghost btn-sm" aria-pressed="true" title="Bật/tắt dải sáng theo chuột">
          <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/></svg>
          <span class="hide-xs">Ánh sáng chuột</span>
        </button>
      </div>
    </div>
  </header>

  <main class="wrap" id="quanli-app">
    <section class="hero-strip">
      <div class="hero-copy">
        <h1>Phố Thương Nghiệp Tiên Giới</h1>
        <p>Hệ thống 12 Quán theo 4 Mùa &amp; Xu Hướng Tuần, 5 Hạng Quán NPC, Bảo Dưỡng 5 Bậc, Ví Bé 10p ân hạn, Danh Hiệu, Viền &amp; Quà Lưu Niệm, Khẩu Vị 231 Linh Thú và Máy Tính ROI Ver 2.2.</p>
      </div>
    </section>

    <section id="ql-live-banner" class="ql-live-banner"></section>

    <section class="ql-section portal-card">
      <div class="section-head">
        <h2>0. Bảo Dưỡng Quán 5 Bậc, Ví Bé &amp; 10p Hoàn Trả Miễn Phí (Ver 2.2)</h2>
      </div>
      <div id="ql-maintenance-table"></div>
      <div id="ql-wallet-rules"></div>
    </section>

    <section class="ql-section portal-card">
      <div class="section-head">
        <h2>0B. Nhập Nguyên Liệu Quán — 3 Gói Tiếp Tế Đặc Sản (24 Giờ)</h2>
      </div>
      <ul class="portal-list">
        <li><strong>Gói 1 — Tiếp Tế Linh Quả Tươi (50 Linh Quả • 24h):</strong> Tăng <strong>+15% Linh Thạch</strong> và <strong>+15% Danh Tiếng</strong> cho ô quán được chọn.</li>
        <li><strong>Gói 2 — Tiếp Tế Thanh Tâm Đan (1× Linh Quả Thanh Tâm Đan hoặc 120 Linh Quả • 24h):</strong> Tăng <strong>+22% Linh Thạch</strong>, <strong>+15% Danh Tiếng</strong> và <strong>+25% trọng số Khách Quý</strong>.</li>
        <li><strong>Gói 3 — Tiếp Tế Tạo Hóa Thượng Phẩm (1× Hồng Mông Tạo Hóa Đan • 24h):</strong> Tăng <strong>+30% Linh Thạch</strong>, <strong>+40% Danh Tiếng</strong>, <strong>+35% trọng số Khách Quý</strong> và <strong>bảo đảm ít nhất 1 Khách Quý</strong> ghé thăm trong kỳ.</li>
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
        <h2>1. Bốn Mùa Thương Mại &amp; Quán Đắt Khách</h2>
        <div id="ql-season-tabs" class="kind-pills"></div>
      </div>
      <div id="ql-season-banner"></div>
    </section>

    <section class="ql-section">
      <div class="section-head">
        <h2>2. Thư Viện 12 Quán Thương Mại</h2>
      </div>
      <div id="ql-shops" class="codex-grid ql-shops-grid"></div>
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
      <div id="ql-souvenirs" class="portal-grid"></div>
    </section>

    <section class="ql-section" id="ql-taste-section">
      <div class="section-head">
        <h2>4. Tra Cứu Khẩu Vị 231 Linh Thú</h2>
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
        <h2>5. Máy Tính Lợi Nhuận &amp; Hoàn Vốn (ROI) Ver 2.2</h2>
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
  <script src="../app.js?v=${jsHash}"></script>
</body>
</html>`;
}

function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'quanli'), { recursive: true });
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
  const domains = buildDomainsData(resolveR2);
  const { quanliBundle, tastes } = buildQuanliData(resolveR2, pets);
  const portal = buildPortalDatasets(resolveR2, r2Manifest);

  fs.writeFileSync(path.join(DATA_DIR, 'meta_icons.json'), JSON.stringify(metaIcons));
  fs.writeFileSync(path.join(DATA_DIR, 'pets.json'), JSON.stringify(pets));
  fs.writeFileSync(path.join(DATA_DIR, 'equipment.json'), JSON.stringify(equipment));
  fs.writeFileSync(path.join(DATA_DIR, 'domains.json'), JSON.stringify(domains));
  fs.writeFileSync(path.join(DATA_DIR, 'quanli_shops.json'), JSON.stringify(quanliBundle));
  fs.writeFileSync(path.join(DATA_DIR, 'pets_tastes.json'), JSON.stringify(tastes));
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
    'pets.json',
    'equipment.json',
    'domains.json',
    'quanli_shops.json',
    'commands.json',
    'guides.json',
    'glossary.json',
    'roles_cosmetics.json',
    'changelogs.json',
  ];
  const dataHash = shortHash(Buffer.concat(
    dataHashFiles.map((f) => fs.readFileSync(path.join(DATA_DIR, f))),
  ));

  fs.copyFileSync(cssSrc, path.join(WIKI_DIR, 'styles.css'));
  fs.copyFileSync(appSrc, path.join(WIKI_DIR, 'app.js'));
  fs.writeFileSync(path.join(WIKI_DIR, 'index.html'), buildMainIndexHtml(cssHash, jsHash, dataHash), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'quanli', 'index.html'), buildQuanliHtml(cssHash, jsHash, dataHash), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'guides', 'index.html'), buildGuidesHtml(cssHash, jsHash, dataHash), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'glossary', 'index.html'), buildGlossaryHtml(cssHash, jsHash, dataHash), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'commands', 'index.html'), buildCommandsHtml(cssHash, jsHash, dataHash), 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'me', 'index.html'), buildMeHtml(cssHash, jsHash, dataHash), 'utf8');

  // Strict Zero-Unicode-Emoji Gate across ALL generated HTML/CSS/JS + ALL data/*.json
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const staticChecks = [
    'styles.css',
    'app.js',
    'index.html',
    'quanli/index.html',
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
    uniqueStaples: uniqueStaples.size,
    uniqueFavs: uniqueFavs.size,
  }));
}

main();
