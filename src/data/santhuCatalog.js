/**
 * src/data/santhuCatalog.js
 * SuMi Ver 3.1 — Single Source of Truth for `/santhu` (24/7 Active Pet PvE):
 *  - 10 Elemental Zones keyed by `ELEMENTS_10` mapping the 220 Thuần Linh Thú pools
 *  - 3 Tiers (`100 / 130 / 150 LT` base x Soft-Decay, `0%` external Role `%LT`)
 *  - 4h deterministic Địa Mạch rotation (`+25% Ma Hồn Tinh`)
 *  - 10 Alpha Ma Vương (`alpha_kim` .. `alpha_hon_don`) & anti-macro tell/counter matrix
 *  - V3.1-A `A2` Đồ Giám Ma Thú (`+1%..+15%` PvE efficiency + Titles, strictly `0%` PvP)
 *  - Lò Hồn Tinh weekly exchange recipes (strictly FORBIDS `linh_nguyen_hon_nguyen`)
 *  - Hương Dụ (`1.500 LT / 20 fights`) & Lệnh Truy Nã (`3.500 / 7.500 LT`, `<=3/ngày`)
 */

import {
  ELEMENTS_10,
  normalizeElement10,
} from '../services/battleEngine/elementalMatrix.js';
import {
  PET_CATALOG,
  ALL_V20_HON_NGUYEN_BY_PET,
  V26_HON_NGUYEN_EVOLUTIONS,
  V27_HON_NGUYEN_EVOLUTIONS,
  V30_GEN2_HON_NGUYEN_EVOLUTIONS,
  V30_VAMPIRE_HON_NGUYEN_EVOLUTIONS,
  publicAssetUrl,
} from './catalog.js';

export const SANTHU_MODE_KEY = 'santhu';
export const SANTHU_EXTERNAL_ROLE_LT_FACTOR = 0;
export const SANTHU_VEIN_ROTATION_MS = 4 * 60 * 60 * 1000;
export const SANTHU_VEIN_MHT_BONUS_PCT = 25;

export const V31_SANTHU_EMOJI_KEYS = Object.freeze([
  'alpha_kim',
  'alpha_moc',
  'alpha_tho',
  'alpha_thuy',
  'alpha_hoa',
  'alpha_loi',
  'alpha_am',
  'alpha_quang',
  'alpha_hu_khong',
  'alpha_hon_don',
  'ma_hon_tinh',
  'santhu_lure',
  'santhu_bounty',
  'santhu_omen',
]);

// Safe custom-emoji fallbacks until Batch 01 Ver 3.1 Santhu PNGs are uploaded to Vault (0% Unicode Windows pictographs)
export const V31_SANTHU_PLACEHOLDER_EMOJI_FALLBACKS = Object.freeze({
  alpha_kim: 'su_el_kim',
  alpha_moc: 'su_el_moc',
  alpha_tho: 'su_el_tho',
  alpha_thuy: 'su_el_thuy',
  alpha_hoa: 'su_el_hoa',
  alpha_loi: 'su_el_loi',
  alpha_am: 'su_el_am',
  alpha_quang: 'su_el_quang',
  alpha_hu_khong: 'su_realm_star',
  alpha_hon_don: 'su_el_hondon',
  ma_hon_tinh: 'evo_crystal',
  santhu_lure: 'su_sparkle',
  santhu_bounty: 'su_crossed_swords',
  santhu_omen: 'ui_warn',
});

// Build exact set of 74 Hồn Nguyên pet_types so Pure Pet pool = exact 220 Thuần Linh Thú
function buildHonNguyenPetTypeSet() {
  const set = new Set();
  const sources = [
    ALL_V20_HON_NGUYEN_BY_PET,
    V26_HON_NGUYEN_EVOLUTIONS,
    V27_HON_NGUYEN_EVOLUTIONS,
    V30_GEN2_HON_NGUYEN_EVOLUTIONS,
    V30_VAMPIRE_HON_NGUYEN_EVOLUTIONS,
  ];
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      for (const item of src) {
        const key = item?.pet_type || item?.base_pet_type || item?.id;
        if (key) set.add(String(key));
      }
    } else if (typeof src === 'object') {
      for (const key of Object.keys(src)) {
        if (key) set.add(String(key));
      }
    }
  }
  return set;
}

const HON_NGUYEN_PET_TYPE_SET = buildHonNguyenPetTypeSet();

export const SANTHU_PURE_PET_POOL = Object.freeze(
  PET_CATALOG
    .filter((p) => p && p.pet_type && !HON_NGUYEN_PET_TYPE_SET.has(p.pet_type))
    .map((p) => Object.freeze({
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      element: p.element,
      element10: normalizeElement10(p.element),
      rarity: p.rarity,
      rarity_key: p.rarity_key || p.display_rarity_key || 'common',
      base_power: Number(p.base_power || 1000),
      image_file: p.image_file || `pets/${p.pet_type}.png`,
      emoji_key: p.emoji_key || p.pet_type,
    })),
);

const PURE_PETS_BY_ELEMENT10 = (() => {
  const map = Object.fromEntries(ELEMENTS_10.map((el) => [el, []]));
  for (const pet of SANTHU_PURE_PET_POOL) {
    if (map[pet.element10]) {
      map[pet.element10].push(pet);
    }
  }
  return map;
})();

const ZONE_META_SPECS = Object.freeze([
  {
    key: 'Kim',
    slug: 'kim',
    elementLabel: 'Kim',
    name: 'Kim Sơn Kiếm Trủng',
    shortDesc: 'Rừng kiếm cổ mang sát khí Canh Kim sắc bén.',
    color: '#eab308',
    alphaId: 'alpha_kim',
    alphaName: 'Bạch Kim Kiếm Ma Vương',
    alphaTitle: 'Kiếm Hoàng Ma Thú',
  },
  {
    key: 'Moc',
    slug: 'moc',
    elementLabel: 'Mộc',
    name: 'Thanh Mộc U Lâm',
    shortDesc: 'Cổ lâm ngàn năm phủ đầy linh đằng và độc vụ.',
    color: '#22c55e',
    alphaId: 'alpha_moc',
    alphaName: 'Cổ Mộc Độc Đằng Vương',
    alphaTitle: 'Lâm Chủ Ma Thú',
  },
  {
    key: 'Tho',
    slug: 'tho',
    elementLabel: 'Thổ',
    name: 'Hoàng Thổ Cổ Quật',
    shortDesc: 'Địa cung bàn thạch chấn động trọng lực ngàn cân.',
    color: '#d97706',
    alphaId: 'alpha_tho',
    alphaName: 'Bàn Thạch Cự Nham Vương',
    alphaTitle: 'Địa Hoàng Ma Thú',
  },
  {
    key: 'Thuy',
    slug: 'thuy',
    elementLabel: 'Thủy',
    name: 'Hàn Uyên Thủy Giới',
    shortDesc: 'Vực băng sâu thẳm kết tụ hàn khí thượng cổ.',
    color: '#0ea5e9',
    alphaId: 'alpha_thuy',
    alphaName: 'Huyền Băng Giao Long Vương',
    alphaTitle: 'Hàn Uyên Ma Chủ',
  },
  {
    key: 'Hoa',
    slug: 'hoa',
    elementLabel: 'Hỏa',
    name: 'Xích Diệm Dung Cốc',
    shortDesc: 'Hỏa cốc dung nham thiêu đốt vạn linh thảo.',
    color: '#ef4444',
    alphaId: 'alpha_hoa',
    alphaName: 'Phần Thiên Viêm Ma Vương',
    alphaTitle: 'Viêm Đế Ma Thú',
  },
  {
    key: 'Loi',
    slug: 'loi',
    elementLabel: 'Lôi',
    name: 'Cửu Tiêu Lôi Trì',
    shortDesc: 'Lôi trì giáng tử lôi liên miên không dứt.',
    color: '#8b5cf6',
    alphaId: 'alpha_loi',
    alphaName: 'Tử Tiêu Lôi Hoàng',
    alphaTitle: 'Lôi Phạt Ma Chủ',
  },
  {
    key: 'Am',
    slug: 'am',
    elementLabel: 'Ám',
    name: 'U Minh Vọng Vực',
    shortDesc: 'Vực tối nơi oán linh và huyết ảnh ẩn mình.',
    color: '#6d28d9',
    alphaId: 'alpha_am',
    alphaName: 'U Minh Huyết Sát Vương',
    alphaTitle: 'U Minh Ma Chủ',
  },
  {
    key: 'Quang',
    slug: 'quang',
    elementLabel: 'Quang',
    name: 'Thánh Quang Thiên Đài',
    shortDesc: 'Phế tích quang minh chói lòa ánh nhật luân.',
    color: '#f59e0b',
    alphaId: 'alpha_quang',
    alphaName: 'Liệt Nhật Sí Dực Vương',
    alphaTitle: 'Quang Dực Ma Chủ',
  },
  {
    key: 'HuKhong',
    slug: 'hu_khong',
    elementLabel: 'Hư Không',
    name: 'Hư Không Liệt Phùng',
    shortDesc: 'Khe nứt không gian nuốt chửng ánh sao lạc.',
    color: '#6366f1',
    alphaId: 'alpha_hu_khong',
    alphaName: 'Hư Không Thực Giới Vương',
    alphaTitle: 'Thực Giới Ma Chủ',
  },
  {
    key: 'HonDon',
    slug: 'hon_don',
    elementLabel: 'Hỗn Độn',
    name: 'Hỗn Độn Thái Sơ Giới',
    shortDesc: 'Vùng sơ khai giao hội vạn đạo nguyên tố.',
    color: '#c084fc',
    alphaId: 'alpha_hon_don',
    alphaName: 'Hỗn Độn Thái Cổ Ma Vương',
    alphaTitle: 'Thái Cổ Ma Chủ',
  },
]);

export const SANTHU_ALPHA_BOSSES = Object.freeze(
  Object.fromEntries(
    ZONE_META_SPECS.map((spec) => [
      spec.alphaId,
      Object.freeze({
        id: spec.alphaId,
        zoneKey: spec.key,
        element: spec.elementLabel,
        element10: spec.key,
        name: spec.alphaName,
        title: spec.alphaTitle,
        emojiKey: spec.alphaId,
        thumbnailUrl: publicAssetUrl(`assets/items/${spec.alphaId}.webp`),
      }),
    ]),
  ),
);

export const SANTHU_ALPHA_BOSS_BY_ZONE = Object.freeze(
  Object.fromEntries(
    ZONE_META_SPECS.map((spec) => [spec.key, SANTHU_ALPHA_BOSSES[spec.alphaId]]),
  ),
);

export const SANTHU_ZONES = Object.freeze(
  Object.fromEntries(
    ZONE_META_SPECS.map((spec) => {
      const pool = PURE_PETS_BY_ELEMENT10[spec.key]?.length
        ? PURE_PETS_BY_ELEMENT10[spec.key]
        : SANTHU_PURE_PET_POOL;
      const representativePet = pool[0] || SANTHU_PURE_PET_POOL[0];
      return [
        spec.key,
        Object.freeze({
          key: spec.key,
          slug: spec.slug,
          name: spec.name,
          element: spec.elementLabel,
          elementLabel: spec.elementLabel,
          shortDesc: spec.shortDesc,
          color: spec.color,
          alphaBossId: spec.alphaId,
          alphaBoss: SANTHU_ALPHA_BOSSES[spec.alphaId],
          purePetPool: Object.freeze(pool),
          mobCount: pool.length,
          thumbnailUrl: representativePet
            ? publicAssetUrl(representativePet.image_file)
            : publicAssetUrl('assets/items/ma_hon_tinh.webp'),
        }),
      ];
    }),
  ),
);

export const SANTHU_ZONE_LIST = Object.freeze(ELEMENTS_10.map((el) => SANTHU_ZONES[el]));

export const SANTHU_TIERS = Object.freeze({
  1: Object.freeze({
    tier: 1,
    name: 'Tầng I • Ngoại Vi',
    shortName: 'Tầng 1',
    baseLt: 100,
    baseMht: 8,
    recommendedCp: 1500,
    codexPoints: 1,
    bondGain: 1,
  }),
  2: Object.freeze({
    tier: 2,
    name: 'Tầng II • Thâm Sơn',
    shortName: 'Tầng 2',
    baseLt: 130,
    baseMht: 12,
    recommendedCp: 8000,
    codexPoints: 2,
    bondGain: 1,
  }),
  3: Object.freeze({
    tier: 3,
    name: 'Tầng III • Tuyệt Địa',
    shortName: 'Tầng 3',
    baseLt: 150,
    baseMht: 16,
    recommendedCp: 22000,
    codexPoints: 3,
    bondGain: 1,
  }),
});

export const SANTHU_ITEMS = Object.freeze({
  ma_hon_tinh: Object.freeze({
    id: 'ma_hon_tinh',
    name: 'Ma Hồn Tinh',
    emojiKey: 'ma_hon_tinh',
    description: 'Tinh hạch ma thú rơi khi đi Săn Thú, dùng tinh luyện tại Lò Hồn Tinh.',
  }),
  santhu_lure: Object.freeze({
    id: 'santhu_lure',
    name: 'Hương Dụ Thú Linh',
    emojiKey: 'santhu_lure',
    costLt: 1500,
    charges: 20,
    alphaMinHunts: 6,
    alphaMaxHunts: 8,
    dailyBondCap: 40,
    description: 'Kích hoạt 20 trận Săn Thú: Alpha xuất hiện sớm hơn (6–8 trận) và nâng trần Thiện Cảm lên +40/ngày.',
  }),
  santhu_bounty: Object.freeze({
    id: 'santhu_bounty',
    name: 'Lệnh Truy Nã Ma Thú',
    emojiKey: 'santhu_bounty',
    dailyMax: 3,
    tiers: Object.freeze({
      normal: Object.freeze({
        id: 'normal',
        name: 'Truy Nã Thường',
        costLt: 3500,
        targetKills: 10,
        targetAlpha: 0,
        rewardMht: 90,
        rewardCodexPoints: 25,
      }),
      elite: Object.freeze({
        id: 'elite',
        name: 'Truy Nã Tinh Anh',
        costLt: 7500,
        targetKills: 15,
        targetAlpha: 1,
        rewardMht: 210,
        rewardCodexPoints: 60,
      }),
    }),
    description: 'Nhận lệnh truy nã đốt Linh Thạch để thu lượng lớn Ma Hồn Tinh & điểm Đồ Giám (tối đa 3 lệnh/ngày).',
  }),
  santhu_omen: Object.freeze({
    id: 'santhu_omen',
    name: 'Dị Tượng Alpha Đột Kích',
    emojiKey: 'santhu_omen',
    description: 'Cảnh báo Alpha Ma Vương xuất hiện bất ngờ đòi hỏi phản xạ đúng chiêu.',
  }),
});

export const SANTHU_ALPHA_ACTIONS = Object.freeze({
  pha_chieu: Object.freeze({
    id: 'pha_chieu',
    label: 'Phá Chiêu',
    countersOmen: 'tich_tu',
    omenText: 'Alpha đang Tích Tụ Linh Áp chuẩn bị phóng sát chiêu diện rộng!',
  }),
  phan_kich: Object.freeze({
    id: 'phan_kich',
    label: 'Phản Kích',
    countersOmen: 'lao_toi',
    omenText: 'Alpha lộ sơ hở và đang Lao Tới Vồ Mồi ở cự ly gần!',
  }),
  ne_tranh: Object.freeze({
    id: 'ne_tranh',
    label: 'Né Tránh',
    countersOmen: 'ba_vuong_no',
    omenText: 'Alpha gầm vang Bá Vương Chấn Nộ — không thể đỡ trực diện!',
  }),
});

export const SANTHU_ALPHA_ACTION_LIST = Object.freeze(Object.values(SANTHU_ALPHA_ACTIONS));

export const SANTHU_ALPHA_CONFIG = Object.freeze({
  normalMinHunts: 12,
  normalMaxHunts: 15,
  lureMinHunts: 6,
  lureMaxHunts: 8,
  ltBurstMult: 1.5,
  mhtMult: 2.0,
  normalBondGain: 1,
  alphaBondGain: 3,
  baseDailyBondCap: 25,
  lureDailyBondCap: 40,
  roboticClickMs: 1200,
  macroStrikeThreshold: 3,
  softCooldownMs: 8000,
  alphaCodexPoints: 6,
});

// V3.1-A (A2): Đồ Giám Ma Thú — +1%..+15% PvE Efficiency + Titles, strictly 0% PvP
export const SANTHU_CODEX_MAX_PVE_BONUS_PCT = 15;
export const SANTHU_CODEX_MILESTONES = Object.freeze([
  Object.freeze({ level: 1, pointsRequired: 10, pveEfficiencyBonusPct: 1, title: null }),
  Object.freeze({ level: 2, pointsRequired: 25, pveEfficiencyBonusPct: 2, title: null }),
  Object.freeze({ level: 3, pointsRequired: 50, pveEfficiencyBonusPct: 3, title: 'Sơ Nhập Thú Liệp' }),
  Object.freeze({ level: 4, pointsRequired: 85, pveEfficiencyBonusPct: 4, title: null }),
  Object.freeze({ level: 5, pointsRequired: 130, pveEfficiencyBonusPct: 5, title: null }),
  Object.freeze({ level: 6, pointsRequired: 190, pveEfficiencyBonusPct: 6, title: 'Bách Thú Tuần Sơn' }),
  Object.freeze({ level: 7, pointsRequired: 260, pveEfficiencyBonusPct: 7, title: null }),
  Object.freeze({ level: 8, pointsRequired: 350, pveEfficiencyBonusPct: 8, title: null }),
  Object.freeze({ level: 9, pointsRequired: 460, pveEfficiencyBonusPct: 9, title: 'Ngũ Hành Trấn Yêu' }),
  Object.freeze({ level: 10, pointsRequired: 590, pveEfficiencyBonusPct: 10, title: null }),
  Object.freeze({ level: 11, pointsRequired: 740, pveEfficiencyBonusPct: 11, title: null }),
  Object.freeze({ level: 12, pointsRequired: 910, pveEfficiencyBonusPct: 12, title: 'Thập Giới Đồ Ma Sư' }),
  Object.freeze({ level: 13, pointsRequired: 1100, pveEfficiencyBonusPct: 13, title: null }),
  Object.freeze({ level: 14, pointsRequired: 1300, pveEfficiencyBonusPct: 14, title: null }),
  Object.freeze({ level: 15, pointsRequired: 1500, pveEfficiencyBonusPct: 15, title: 'Vạn Thú Đồ Giám Tôn Chủ' }),
]);

// Explicitly forbidden items in Lò Hồn Tinh (NEVER allow crafting Hồn Nguyên Linh Nguyên here!)
export const FORBIDDEN_FURNACE_ITEMS = Object.freeze([
  'linh_nguyen_hon_nguyen',
]);

export const SANTHU_FURNACE_RECIPES = Object.freeze({
  tower_reset_card: Object.freeze({
    id: 'tower_reset_card',
    name: 'Thẻ Reset Lượt Đi Tháp',
    costMht: 80,
    weeklyCap: 3,
    capGroup: 'tower_reset_card',
    rewardType: 'inventory',
    itemId: 'tower_reset_card',
    itemCategory: 'consumable',
    maxStack: 15,
    emojiKey: 'tower_reset_card',
  }),
  linh_nguyen_than_thoai: Object.freeze({
    id: 'linh_nguyen_than_thoai',
    name: 'Linh Nguyên Thần Thoại (Thường)',
    costMht: 180,
    weeklyCap: 1,
    capGroup: 'linh_nguyen_normal',
    rewardType: 'inventory',
    itemId: 'linh_nguyen_than_thoai',
    itemCategory: 'consumable',
    maxStack: 9999,
    emojiKey: 'linh_nguyen_than_thoai',
  }),
  linh_nguyen_tien: Object.freeze({
    id: 'linh_nguyen_tien',
    name: 'Linh Nguyên Tiên Phẩm (Thường)',
    costMht: 120,
    weeklyCap: 1,
    capGroup: 'linh_nguyen_normal',
    rewardType: 'inventory',
    itemId: 'linh_nguyen_tien',
    itemCategory: 'consumable',
    maxStack: 9999,
    emojiKey: 'linh_nguyen_tien',
  }),
  ve_cau_tran: Object.freeze({
    id: 've_cau_tran',
    name: 'Vé Cầu Trấn',
    costMht: 60,
    weeklyCap: 5,
    capGroup: 've_cau_tran',
    rewardType: 'signature_ticket',
    itemId: 've_cau_tran',
    itemCategory: 'consumable',
    maxStack: 9999,
    emojiKey: 've_cau_tran',
  }),
});

export const SANTHU_FURNACE_RECIPE_ALIASES = Object.freeze({
  reset_thap: 'tower_reset_card',
  tower_reset: 'tower_reset_card',
  tower_reset_card: 'tower_reset_card',
  linh_nguyen_normal: 'linh_nguyen_than_thoai',
  linh_nguyen_thuong: 'linh_nguyen_than_thoai',
  linh_nguyen_than_thoai: 'linh_nguyen_than_thoai',
  linh_nguyen_tien: 'linh_nguyen_tien',
  ve_cau_tran: 've_cau_tran',
  signature_ticket: 've_cau_tran',
});

/**
 * Resolves deterministic 4h Địa Mạch active zone key across ELEMENTS_10.
 * @param {number|Date} [nowMs]
 * @returns {'Kim'|'Moc'|'Tho'|'Thuy'|'Hoa'|'Loi'|'Am'|'Quang'|'HuKhong'|'HonDon'}
 */
export function getActiveVeinZone(nowMs = Date.now()) {
  const ms = nowMs instanceof Date ? nowMs.getTime() : Number(nowMs);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const slot = Math.floor(safeMs / SANTHU_VEIN_ROTATION_MS);
  const idx = ((slot % ELEMENTS_10.length) + ELEMENTS_10.length) % ELEMENTS_10.length;
  return ELEMENTS_10[idx];
}

export function getVeinWindowInfo(nowMs = Date.now()) {
  const ms = nowMs instanceof Date ? nowMs.getTime() : Number(nowMs);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const slotIndex = Math.floor(safeMs / SANTHU_VEIN_ROTATION_MS);
  const startsAtMs = slotIndex * SANTHU_VEIN_ROTATION_MS;
  const endsAtMs = startsAtMs + SANTHU_VEIN_ROTATION_MS;
  const zoneKey = getActiveVeinZone(safeMs);
  return {
    zoneKey,
    zone: SANTHU_ZONES[zoneKey],
    slotIndex,
    startsAtMs,
    endsAtMs,
    remainingMs: Math.max(0, endsAtMs - safeMs),
    bonusPct: SANTHU_VEIN_MHT_BONUS_PCT,
  };
}

/**
 * Resolves raw zone input (canonical key, Vietnamese label, slug, alpha boss ID) to an ELEMENTS_10 key,
 * or returns null when unrecognizable.
 */
export function resolveSanthuZoneKey(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (SANTHU_ZONES[s]) return s;
  const lower = s.toLowerCase();
  if (SANTHU_ALPHA_BOSSES[lower]) return SANTHU_ALPHA_BOSSES[lower].zoneKey;
  const bySlug = SANTHU_ZONE_LIST.find((z) => z.slug === lower || z.key.toLowerCase() === lower);
  if (bySlug) return bySlug.key;
  const normalized = normalizeElement10(s);
  // Ensure explicitly garbage inputs don't silently map to 'Kim'
  const folded = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  if (normalized === 'Kim' && !folded.includes('kim') && !folded.includes('metal')) {
    return null;
  }
  return SANTHU_ZONES[normalized] ? normalized : null;
}

/**
 * Computes Đồ Giám Ma Thú PvE efficiency bonus (+0%..+15%) and unlocked Titles.
 * PvP bonus is ALWAYS strictly 0%.
 * @param {number} totalCodexPoints
 */
export function computeSanthuCodexBonus(totalCodexPoints = 0) {
  const pts = Math.max(0, Math.floor(Number(totalCodexPoints) || 0));
  let level = 0;
  let pveBonus = 0;
  let nextMilestone = null;
  const unlockedTitles = [];

  for (const m of SANTHU_CODEX_MILESTONES) {
    if (pts >= m.pointsRequired) {
      level = m.level;
      pveBonus = m.pveEfficiencyBonusPct;
      if (m.title) unlockedTitles.push(m.title);
    } else if (!nextMilestone) {
      nextMilestone = m;
    }
  }

  const clampedPve = Math.min(SANTHU_CODEX_MAX_PVE_BONUS_PCT, Math.max(0, pveBonus));
  const maxReq = SANTHU_CODEX_MILESTONES[SANTHU_CODEX_MILESTONES.length - 1].pointsRequired;

  return {
    totalPoints: pts,
    level,
    maxLevel: SANTHU_CODEX_MILESTONES.length,
    pveEfficiencyBonusPct: clampedPve,
    pvpBonusPct: 0,
    maxBonusPct: SANTHU_CODEX_MAX_PVE_BONUS_PCT,
    unlockedTitles,
    nextMilestone,
    progressPct: Math.min(100, Math.floor((pts / maxReq) * 100)),
  };
}
