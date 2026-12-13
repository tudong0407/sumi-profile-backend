/**
 * src/data/v22TowerCatalog.js
 * Danh mục & Bộ giải mã Tầng Tháp Đơn Cố Định F501 -> F1000 (SuMi Ver 2.2 - Đợt 3.2):
 * - 10 Nhóm Chiến Thuật Cố Định (V22_SOLO_TOWER_ARCHETYPES) xoay vòng tất định theo số tầng.
 * - 4 Phân Đoạn Độ Khó:
 *   1. F501 – F750: Kỷ Nguyên Chân Thần (~240k -> ~520k; *5 & *0 cầm Vũ Khí Chân Thần)
 *   2. F751 – F850: Tuyệt Đỉnh Chân Thần (~530k -> ~720k; 100% Vũ Khí Chân Thần)
 *   3. F851 – F950: Sơ Khai Hồn Nguyên (~730k -> ~950k; *5 & *0 là Boss Hồn Nguyên + Vũ Khí Chân Thần)
 *   4. F951 – F1000: Hồn Nguyên Chung Cực (~960k -> ~1.25M+; 100% Hồn Nguyên + Vũ Khí Chân Thần; F1000 Đại Đế Thiên Đạo)
 * - Tuyệt đối KHÔNG dùng Math.random() và KHÔNG xuất hiện cuu_vi_hong_ho / đồ độc quyền Fuyumi.
 */

import {
  PET_BY_TYPE,
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_ID,
  DOMAIN_CATALOG,
  DOMAIN_BY_ID,
  DIVINE_SENSE_CATALOG,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_CATALOG,
  DIVINE_REALM_BY_ID,
  ALL_PET_EVOLUTIONS,
  V20_WEAPON_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
} from './catalog.js';
import { doesDomainMatchElement } from '../services/battleEngine/setBonusEngine.js';

export const V22_SOLO_TOWER_MIN_FLOOR = 501;
export const V22_SOLO_TOWER_MAX_FLOOR = 1000;

export const V22_SOLO_TOWER_BANDS = Object.freeze([
  {
    id: 'chan_than_era',
    label: 'Kỷ Nguyên Chân Thần (501–750)',
    short_label: 'Kỷ Nguyên Chân Thần',
    min_floor: 501,
    max_floor: 750,
    min_power: 240_000,
    max_power: 520_000,
  },
  {
    id: 'chan_than_peak',
    label: 'Tuyệt Đỉnh Chân Thần (751–850)',
    short_label: 'Tuyệt Đỉnh Chân Thần',
    min_floor: 751,
    max_floor: 850,
    min_power: 530_000,
    max_power: 720_000,
  },
  {
    id: 'hon_nguyen_dawn',
    label: 'Sơ Khai Hồn Nguyên (851–950)',
    short_label: 'Sơ Khai Hồn Nguyên',
    min_floor: 851,
    max_floor: 950,
    min_power: 730_000,
    max_power: 950_000,
  },
  {
    id: 'hon_nguyen_ultimate',
    label: 'Hồn Nguyên Chung Cực (951–1000)',
    short_label: 'Hồn Nguyên Chung Cực',
    min_floor: 951,
    max_floor: 1000,
    min_power: 960_000,
    max_power: 1_280_000,
  },
]);

export const V22_SOLO_TOWER_ARCHETYPES = Object.freeze([
  {
    id: 'loi_toc_pha_tran',
    name: 'Lôi Tốc Phá Trận',
    elements: ['Lôi', 'Kim'],
    preferred_domain_elements: ['Kiếm Vực'],
    preferred_weapon_roles: ['spd_steal', 'stun', 'shield_pierce', 'extra_strike', 'def_pierce'],
    threat: 'Tốc độ cực cao, đánh phủ đầu gây Choáng / Tê Liệt, cướp SPD và xuyên khiên tuyến trước.',
    counter_elements: ['Thổ', 'Hỗn Độn', 'Hư Không', 'Mộc'],
    avoid_elements: ['Kim', 'Thủy'],
    counter_tip: 'Ưu tiên Pet Thổ/Hỗn Độn hoặc Mộc hồi phục kết hợp Bảo Ngọc giảm sát thương & kháng Choáng.',
  },
  {
    id: 'tho_kim_phan_don',
    name: 'Thổ Kim Phản Đòn Giáp Dày',
    elements: ['Thổ', 'Kim'],
    preferred_domain_elements: ['Trận Vực', 'Kiếm Vực'],
    preferred_weapon_roles: ['def_to_atk', 'shield', 'reflect', 'true_dmg_resist', 'def_pierce'],
    threat: 'Giáp DEF hyperbolic dày, khiên lớn đầu trận và Phản Đòn sát thương chuẩn trừ thẳng HP.',
    counter_elements: ['Mộc', 'Hỏa', 'Lôi', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: [],
    counter_tip: 'Dùng Mộc/Hỏa/Lôi khắc hệ hoặc Hỗn Độn xuyên DEF cao, kèm Vực/Ngọc kháng Phản Đòn & DoT.',
  },
  {
    id: 'hoa_doc_cam_hoi',
    name: 'Hỏa Độc Thiêu Đốt Khóa Hồi Máu',
    elements: ['Hỏa', 'Mộc'],
    preferred_domain_elements: ['Trận Vực', 'Huyễn Vực'],
    preferred_weapon_roles: ['burn', 'poison', 'heal_reduction', 'dot'],
    threat: 'Thiêu Đốt & Trúng Độc bỏ qua Khiên kèm hiệu ứng Giảm Hồi Máu khiến đội cạn máu nhanh.',
    counter_elements: ['Thủy', 'Quang', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: ['Kim'],
    counter_tip: 'Ưu tiên Thủy khắc Hỏa & Quang/Hỗn Độn có Thanh Tẩy 10 Debuff hoặc Khiên chống sốc sát thương.',
  },
  {
    id: 'bang_thuy_khong_che',
    name: 'Băng Thủy Khống Chế Đóng Băng',
    elements: ['Thủy'],
    preferred_domain_elements: ['Huyễn Vực'],
    preferred_weapon_roles: ['freeze', 'spd_debuff', 'shield', 'dmg_red'],
    threat: 'Đóng Băng liên tục, giảm SPD và làm suy yếu ATK khiến đội bị chậm nhịp ra đòn.',
    counter_elements: ['Lôi', 'Thổ', 'Quang', 'Hỗn Độn'],
    avoid_elements: ['Hỏa'],
    counter_tip: 'Dùng Lôi (x1.30 lên Thủy) hoặc Thổ/Quang miễn nhiễm khống chế để giữ nhịp tung chiêu.',
  },
  {
    id: 'quang_am_thanh_tay',
    name: 'Quang Ám Bất Tử Thanh Tẩy',
    elements: ['Quang', 'Ám'],
    preferred_domain_elements: ['Thánh Vực', 'Minh Vực'],
    preferred_weapon_roles: ['cleanse', 'immortal', 'revive', 'lifesteal', 'charm'],
    threat: 'Thanh tẩy debuff liên tục, giữ Bất Tử / Tái Sinh câu giờ kèm Mị Hoặc và hút máu bền bỉ.',
    counter_elements: ['Ám', 'Quang', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: [],
    counter_tip: 'Đem Vũ Khí hoặc Pet có Tuyệt Diệt Bất Tử / Giảm Hồi Máu và dồn sát thương sau khi phá Bất Tử.',
  },
  {
    id: 'hu_khong_xuyen_khien',
    name: 'Hư Không Đoạt Tốc Xuyên Khiên',
    elements: ['Hư Không', 'Hỗn Độn'],
    preferred_domain_elements: ['Huyễn Vực', 'Thánh Vực'],
    preferred_weapon_roles: ['spd_steal', 'shield_pierce', 'def_pierce', 'dodge', 'anti_shield'],
    threat: 'Cướp tốc độ, xuyên Khiên + xuyên giáp sâu kèm né tránh cao né đòn chủ lực.',
    counter_elements: ['Hỗn Độn', 'Hư Không', 'Quang', 'Thủy', 'Lôi'],
    avoid_elements: [],
    counter_tip: 'Dùng Hỗn Độn/Hư Không cân kèo, ưu tiên kỹ năng Tất Trúng hoặc hồi máu trực tiếp thay vì chỉ dựa Khiên.',
  },
  {
    id: 'hon_don_dao_ap',
    name: 'Hỗn Độn Đạo Áp Hủy Diệt',
    elements: ['Hỗn Độn'],
    preferred_domain_elements: ['Thánh Vực', 'Minh Vực', 'Kiếm Vực'],
    preferred_weapon_roles: ['dao_ap', 'def_pierce', 'true_dmg', 'anti_immortality', 'shield_pierce'],
    threat: 'Áp chế chỉ số mạnh, sát thương chuẩn xuyên giáp và Đạo Áp cắt hiệu quả phòng ngự đối phương.',
    counter_elements: ['Hỗn Độn', 'Hư Không', 'Quang', 'Thổ'],
    avoid_elements: [],
    counter_tip: 'Dùng Pet Chân Thần / Hồn Nguyên đồng cấp để giảm chênh lệch Đạo Uy, ưu tiên Kháng ST Chuẩn.',
  },
  {
    id: 'moc_doc_hoi_sinh',
    name: 'Mộc Độc Hồi Sinh Bền Bỉ',
    elements: ['Mộc', 'Thủy'],
    preferred_domain_elements: ['Huyễn Vực'],
    preferred_weapon_roles: ['poison', 'heal', 'revive', 'cleanse', 'dot_resist'],
    threat: 'Rải Độc cộng dồn rút máu theo % MaxHP, tự hồi phục mỗi hiệp và tái sinh khi gục.',
    counter_elements: ['Kim', 'Hỏa', 'Quang', 'Hỗn Độn'],
    avoid_elements: ['Thổ'],
    counter_tip: 'Mang Kim/Hỏa ép sát thương kết liễu nhanh, gắn Kháng DoT + Giảm Hồi Máu để khóa hồi phục.',
  },
  {
    id: 'kiem_vuc_bao_kich',
    name: 'Kiếm Vực Bạo Kích Xuyên Giáp',
    elements: ['Kim', 'Lôi', 'Hỏa'],
    preferred_domain_elements: ['Kiếm Vực', 'Trận Vực'],
    preferred_weapon_roles: ['crit', 'def_pierce', 'extra_strike', 'ignore_dmg_red'],
    threat: 'Tỉ lệ Bạo Kích và sát thương chí mạng cực lớn, xuyên Giảm Sát Thương và tung liên kích.',
    counter_elements: ['Thổ', 'Thủy', 'Hỗn Độn', 'Hư Không'],
    avoid_elements: ['Mộc'],
    counter_tip: 'Trang bị Bảo Ngọc Kháng Bạo Kích, giảm ATK địch và Khiên Phản Đòn để trừng phạt đòn chí mạng.',
  },
  {
    id: 'thien_dao_chung_cuc',
    name: 'Thiên Đạo Chung Cực Hợp Nhất',
    elements: ['Hỗn Độn', 'Hư Không', 'Quang', 'Ám'],
    preferred_domain_elements: ['Thánh Vực', 'Minh Vực', 'Huyễn Vực', 'Kiếm Vực'],
    preferred_weapon_roles: ['anti_immortality', 'spd_steal', 'shield_pierce', 'def_pierce', 'true_dmg'],
    threat: 'Tổ hợp trùm tầng *0 & F1000 tổng hợp cực hạn: Đạo Áp, xuyên khiên, cướp tốc, hồi phục và khống chế.',
    counter_elements: ['Hỗn Độn', 'Hư Không', 'Quang', 'Ám'],
    avoid_elements: [],
    counter_tip: 'Chuẩn bị đội hình Chân Thần/Hồn Nguyên Full Ấn S khớp Set 5/5, mang Tuyệt Diệt Bất Tử + Kháng DoT & Thanh Tẩy.',
  },
]);

export const V22_ARCHETYPE_BY_ID = Object.freeze(
  Object.fromEntries(V22_SOLO_TOWER_ARCHETYPES.map((a) => [a.id, a])),
);

const NON_FUYUMI_EVO_PET_TYPES = Object.freeze(
  Object.keys(ALL_PET_EVOLUTIONS).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return pt !== 'cuu_vi_hong_ho' && Boolean(meta) && !meta.is_exclusive_fuyumi;
  }),
);

const NON_FUYUMI_HN_PET_TYPES = Object.freeze(
  Object.keys(ALL_V20_HON_NGUYEN_BY_PET).filter((pt) => {
    const meta = PET_BY_TYPE[pt];
    return pt !== 'cuu_vi_hong_ho' && Boolean(meta) && !meta.is_exclusive_fuyumi;
  }),
);

const EVOLVED_WEAPON_POOL = Object.freeze(
  Object.keys(V20_WEAPON_EVOLUTIONS)
    .map((id) => EQUIPMENT_BY_ID[id])
    .filter((eq) => Boolean(eq) && !eq.is_exclusive_fuyumi),
);

const MYTHIC_WEAPON_POOL = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => e.item_type === 'weapon' && !e.is_exclusive_fuyumi && e.rarity_key === 'mythic'),
);

const MYTHIC_GEM_POOL = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => e.item_type === 'gem' && !e.is_exclusive_fuyumi && e.rarity_key === 'mythic'),
);

const MYTHIC_SOUL_POOL = Object.freeze(
  EQUIPMENT_CATALOG.filter((e) => e.item_type === 'soul' && !e.is_exclusive_fuyumi && e.rarity_key === 'mythic'),
);

const MYTHIC_DOMAIN_POOL = Object.freeze(
  DOMAIN_CATALOG.filter((d) => !d.is_exclusive_fuyumi && d.rarity_key === 'mythic'),
);

const MYTHIC_SENSE_POOL = Object.freeze(
  DIVINE_SENSE_CATALOG.filter((s) => !s.is_exclusive_fuyumi && s.rarity_key === 'mythic'),
);

const MYTHIC_REALM_POOL = Object.freeze(
  DIVINE_REALM_CATALOG.filter((r) => !r.is_exclusive_fuyumi && r.rarity_key === 'mythic'),
);

function normalizeFixedFloor(rawFloor) {
  const n = Math.floor(Number(rawFloor) || V22_SOLO_TOWER_MIN_FLOOR);
  return Math.min(V22_SOLO_TOWER_MAX_FLOOR, Math.max(V22_SOLO_TOWER_MIN_FLOOR, n));
}

function hashFloorSeed(floor, salt = '') {
  const key = `sumi_v22_tower:${floor}:${salt}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function pickSeeded(pool, floor, salt) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const idx = hashFloorSeed(floor, salt) % pool.length;
  return pool[idx];
}

function matchesWeaponRoles(item, roles = []) {
  if (!item || !roles.length) return false;
  const evo = V20_WEAPON_EVOLUTIONS[item.item_id];
  const txt = `${item.hax_skill || ''} ${item.hax_description || ''} ${evo?.hax_skill || ''} ${evo?.hax_description || ''}`.toLowerCase();
  const checks = {
    spd_steal: /cướp.*spd|đoạt.*tốc|spd/.test(txt),
    stun: /choáng|tê liệt|phong ấn/.test(txt),
    shield_pierce: /xuyên.*khiên|phá.*khiên|thuẫn/.test(txt),
    anti_shield: /khiên|thuẫn/.test(txt),
    extra_strike: /đòn phụ|liên hoàn|bồi|kích/.test(txt),
    def_pierce: /xuyên.*def|phá giáp|xuyên giáp/.test(txt),
    def_to_atk: /def|hộ thể|trấn/.test(txt),
    shield: /khiên|thuẫn|bất phá/.test(txt),
    reflect: /phản|nghịch đảo|kính/.test(txt),
    true_dmg_resist: /kháng|hộ thể/.test(txt),
    burn: /thiêu đốt|phần thiên|phần nhật|diệm/.test(txt),
    poison: /độc|sinh diệt/.test(txt),
    heal_reduction: /hồi máu|đoạn hồi|cấm hồi/.test(txt),
    dot: /đốt|độc|huyết/.test(txt),
    freeze: /đóng băng|tuyệt đống|băng/.test(txt),
    spd_debuff: /giảm.*spd|chậm/.test(txt),
    dmg_red: /giảm.*sát thương|hộ/.test(txt),
    cleanse: /thanh tẩy|giải/.test(txt),
    immortal: /bất tử|hộ mệnh|thánh/.test(txt),
    anti_immortality: /bất tử|diệt thần/.test(txt),
    revive: /trùng sinh|sinh diệt|tái sinh/.test(txt),
    lifesteal: /hút.*máu|hút.*sát thương|đoạt hồn/.test(txt),
    charm: /mị|mê hoặc/.test(txt),
    dodge: /né|huyễn ảnh/.test(txt),
    dao_ap: /đạo|hỗn độn|khai thiên|thái sơ/.test(txt),
    true_dmg: /chuẩn|trực tiếp/.test(txt),
    heal: /hồi|sinh/.test(txt),
    dot_resist: /kháng|thanh tẩy/.test(txt),
    crit: /bạo kích|chí mạng|trảm/.test(txt),
    ignore_dmg_red: /xuyên|bỏ qua giảm/.test(txt),
  };
  return roles.some((r) => checks[r]);
}

export function getSoloTowerBand(floor) {
  const f = normalizeFixedFloor(floor);
  return V22_SOLO_TOWER_BANDS.find((b) => f >= b.min_floor && f <= b.max_floor) || V22_SOLO_TOWER_BANDS[0];
}

const HIGH_FLOOR_SCALE_START = 850;

function computeHighFloorPowerScale(floor) {
  if (floor < HIGH_FLOOR_SCALE_START) return 1.0;
  const ratio = Math.min(1, Math.max(0, (floor - HIGH_FLOOR_SCALE_START) / (V22_SOLO_TOWER_MAX_FLOOR - HIGH_FLOOR_SCALE_START)));
  return 1.12 + ratio * 0.38;
}

export function getSoloTowerTargetPower(floor) {
  const f = normalizeFixedFloor(floor);
  const band = getSoloTowerBand(f);
  const basePower = f === 1000
    ? 1_280_000
    : (() => {
        const span = Math.max(1, band.max_floor - band.min_floor);
        const progress = (f - band.min_floor) / span;
        const rawMax = band.id === 'hon_nguyen_ultimate' ? 1_250_000 : band.max_power;
        return Math.round(band.min_power + progress * (rawMax - band.min_power));
      })();
  return Math.round(basePower * computeHighFloorPowerScale(f));
}

function selectArchetypeForFloor(floor) {
  if (floor % 10 === 0) {
    return V22_SOLO_TOWER_ARCHETYPES[9]; // thien_dao_chung_cuc
  }
  const decade = Math.floor((floor - V22_SOLO_TOWER_MIN_FLOOR) / 10);
  const slotInDecade = (floor % 10) - 1;
  const idx = (decade + slotInDecade) % 9;
  return V22_SOLO_TOWER_ARCHETYPES[idx];
}

export function resolveFixedTowerSpec(floor) {
  const f = normalizeFixedFloor(floor);
  const band = getSoloTowerBand(f);
  const archetype = selectArchetypeForFloor(f);
  const isBoss = f % 5 === 0;
  const isDecadeBoss = f % 10 === 0;
  const isMilestoneBoss = f % 50 === 0;
  const isFinalBoss = f === 1000;

  const isHonNguyen = f >= 951 || (f >= 851 && isBoss);
  const isWeaponEvolved = f >= 751 || isBoss;
  const preferUnique = f >= 751 || isBoss;

  // 1. Pet selection (100% non-Fuyumi)
  const petPoolRaw = isHonNguyen ? NON_FUYUMI_HN_PET_TYPES : NON_FUYUMI_EVO_PET_TYPES;
  let petCandidates = petPoolRaw.filter((pt) => archetype.elements.includes(PET_BY_TYPE[pt]?.element));
  if (f === 1000) {
    const honDonHn = petCandidates.filter((pt) => PET_BY_TYPE[pt]?.element === 'Hỗn Độn');
    if (honDonHn.length > 0) petCandidates = honDonHn;
  }
  if (petCandidates.length === 0) petCandidates = petPoolRaw;
  const pickedPetType = pickSeeded(petCandidates, f, 'pet') || NON_FUYUMI_EVO_PET_TYPES[0];
  const petMeta = PET_BY_TYPE[pickedPetType];
  const petEvo = ALL_PET_EVOLUTIONS[pickedPetType] || null;
  const petHn = isHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[pickedPetType] || null) : null;
  const petDisplayName = isHonNguyen && petHn
    ? petHn.hon_nguyen_name
    : (petEvo?.evolved_name || petMeta.pet_name);

  // 2. Weapon selection
  const baseWeaponPool = isWeaponEvolved ? EVOLVED_WEAPON_POOL : MYTHIC_WEAPON_POOL;
  let weaponCandidates = baseWeaponPool.filter((w) => w.element === petMeta.element);
  if (weaponCandidates.length === 0) {
    weaponCandidates = baseWeaponPool.filter((w) => archetype.elements.includes(w.element));
  }
  if (weaponCandidates.length === 0) weaponCandidates = baseWeaponPool;
  const roleMatchedWeapons = weaponCandidates.filter((w) => matchesWeaponRoles(w, archetype.preferred_weapon_roles));
  if (roleMatchedWeapons.length > 0) weaponCandidates = roleMatchedWeapons;
  const weaponMeta = pickSeeded(weaponCandidates, f, 'weapon') || baseWeaponPool[0];
  const weaponEvo = isWeaponEvolved ? (V20_WEAPON_EVOLUTIONS[weaponMeta.item_id] || null) : null;
  const weaponDisplayName = weaponEvo ? weaponEvo.evolved_name : weaponMeta.item_name;

  // 3. Gem selection
  let gemCandidates = MYTHIC_GEM_POOL.filter((g) => g.element === petMeta.element);
  if (gemCandidates.length === 0) {
    gemCandidates = MYTHIC_GEM_POOL.filter((g) => archetype.elements.includes(g.element));
  }
  if (gemCandidates.length === 0) gemCandidates = MYTHIC_GEM_POOL;
  if (preferUnique) {
    const uniqGems = gemCandidates.filter((g) => g.is_unique);
    if (uniqGems.length > 0) gemCandidates = uniqGems;
  }
  const gemMeta = pickSeeded(gemCandidates, f, 'gem') || MYTHIC_GEM_POOL[0];

  // 4. Soul selection
  let soulCandidates = MYTHIC_SOUL_POOL.filter((s) => s.element === petMeta.element);
  if (soulCandidates.length === 0) {
    soulCandidates = MYTHIC_SOUL_POOL.filter((s) => archetype.elements.includes(s.element));
  }
  if (soulCandidates.length === 0) soulCandidates = MYTHIC_SOUL_POOL;
  if (preferUnique) {
    const uniqSouls = soulCandidates.filter((s) => s.is_unique);
    if (uniqSouls.length > 0) soulCandidates = uniqSouls;
  }
  const soulMeta = pickSeeded(soulCandidates, f, 'soul') || MYTHIC_SOUL_POOL[0];

  // 5. Domain + Sense + Realm (Full Mythic/Unique; Unique top tier prioritized at F951+)
  let domainCandidates = MYTHIC_DOMAIN_POOL.filter((d) => doesDomainMatchElement(d, petMeta.element));
  if (domainCandidates.length === 0) {
    domainCandidates = MYTHIC_DOMAIN_POOL.filter((d) => archetype.preferred_domain_elements.includes(d.element));
  }
  if (domainCandidates.length === 0) domainCandidates = MYTHIC_DOMAIN_POOL;
  if (f >= 851 || isBoss) {
    const uniqDomains = domainCandidates.filter((d) => d.is_unique);
    if (uniqDomains.length > 0) domainCandidates = uniqDomains;
  }
  const domainMeta = pickSeeded(domainCandidates, f, 'domain') || MYTHIC_DOMAIN_POOL[0];

  let senseCandidates = MYTHIC_SENSE_POOL;
  if (f >= 951 || isDecadeBoss) {
    const uniqSenses = MYTHIC_SENSE_POOL.filter((s) => s.is_unique);
    if (uniqSenses.length > 0) senseCandidates = uniqSenses;
  }
  const senseMeta = pickSeeded(senseCandidates, f, 'sense') || MYTHIC_SENSE_POOL[0];

  let realmCandidates = MYTHIC_REALM_POOL;
  if (f >= 951 || isDecadeBoss) {
    const uniqRealms = MYTHIC_REALM_POOL.filter((r) => r.is_unique);
    if (uniqRealms.length > 0) realmCandidates = uniqRealms;
  }
  const realmMeta = pickSeeded(realmCandidates, f, 'realm') || MYTHIC_REALM_POOL[0];

  const targetPower = getSoloTowerTargetPower(f);
  const guardianTitle = isFinalBoss
    ? 'Đại Đế Thiên Đạo Boss'
    : isHonNguyen
      ? `Boss Hồn Nguyên Tầng ${f}`
      : isBoss
        ? `Thủ Tháp Chân Thần Boss Tầng ${f}`
        : `Hộ Tháp Chân Thần Tầng ${f}`;

  return {
    floor: f,
    is_fixed: true,
    is_boss: isBoss,
    is_decade_boss: isDecadeBoss,
    is_milestone_boss: isMilestoneBoss,
    is_final_boss: isFinalBoss,
    band: band.label,
    band_id: band.id,
    band_label: band.label,
    band_short_label: band.short_label,
    target_power: targetPower,
    target_power_band: {
      min: band.min_power,
      max: band.max_power,
      target: targetPower,
    },
    archetype,
    guardian_title: guardianTitle,
    level: 100,
    star: 10,
    enchant_grade: 'S',
    pet: {
      pet_type: petMeta.pet_type,
      pet_name: petDisplayName,
      base_pet_name: petMeta.pet_name,
      element: petMeta.element,
      rarity_key: petMeta.rarity_key,
      is_evolved: true,
      is_hon_nguyen: isHonNguyen,
    },
    weapon: {
      item_id: weaponMeta.item_id,
      item_name: weaponDisplayName,
      element: weaponMeta.element,
      is_evolved: Boolean(weaponEvo),
      enchant_grade: 'S',
    },
    gem: {
      item_id: gemMeta.item_id,
      item_name: gemMeta.item_name,
      element: gemMeta.element,
      enchant_grade: 'S',
    },
    soul: {
      item_id: soulMeta.item_id,
      item_name: soulMeta.item_name,
      element: soulMeta.element,
      enchant_grade: 'S',
    },
    domain: {
      domain_id: domainMeta.domain_id,
      name: domainMeta.name,
      element: domainMeta.element,
    },
    sense: {
      sense_id: senseMeta.sense_id,
      name: senseMeta.name,
      element: senseMeta.element,
    },
    realm: {
      realm_id: realmMeta.realm_id,
      name: realmMeta.name,
      element: realmMeta.element,
    },
  };
}

export function getSoloTowerFloorPreview(floor) {
  const n = Math.floor(Number(floor) || 0);
  if (n < V22_SOLO_TOWER_MIN_FLOOR || n > V22_SOLO_TOWER_MAX_FLOOR) {
    return null;
  }
  const spec = resolveFixedTowerSpec(n);
  const petName = String(spec.pet.pet_name || '');
  const weaponName = String(spec.weapon.item_name || '');
  const tierTag = spec.pet.is_hon_nguyen ? 'Hồn Nguyên' : 'Chân Thần';
  const showPetTierTag = !petName.includes('Chân Thần') && !petName.includes('Hồn Nguyên');
  const petTierPrefix = showPetTierTag ? `${tierTag} • ` : '';
  const weaponTag = (spec.weapon.is_evolved && !weaponName.includes('Chân Thần'))
    ? ' (Vũ Khí Chân Thần)'
    : '';
  const targetPowerFmt = spec.target_power.toLocaleString('vi-VN');
  const summary = [
    `Tầng ${spec.floor} [${spec.band_short_label}] • ${spec.archetype.name} • ~${targetPowerFmt} Lực`,
    `Thủ Tháp: ${petName} (${petTierPrefix}Hệ ${spec.pet.element})`,
    `Trang Bị: ${weaponName}${weaponTag} • Vực: ${spec.domain.name}`,
    `Khắc Chế: ${spec.archetype.counter_tip}`,
  ].join('\n');

  return {
    floor: spec.floor,
    band_id: spec.band_id,
    band_label: spec.band_label,
    band_short_label: spec.band_short_label,
    target_power: spec.target_power,
    target_power_fmt: targetPowerFmt,
    is_boss: spec.is_boss,
    is_decade_boss: spec.is_decade_boss,
    is_final_boss: spec.is_final_boss,
    is_evolved: spec.pet.is_evolved,
    is_hon_nguyen: spec.pet.is_hon_nguyen,
    guardian_title: spec.guardian_title,
    pet_type: spec.pet.pet_type,
    pet_name: spec.pet.pet_name,
    element: spec.pet.element,
    weapon_id: spec.weapon.item_id,
    weapon_name: spec.weapon.item_name,
    weapon_evolved: spec.weapon.is_evolved,
    gem_id: spec.gem.item_id,
    gem_name: spec.gem.item_name,
    soul_id: spec.soul.item_id,
    soul_name: spec.soul.item_name,
    domain_id: spec.domain.domain_id,
    domain_name: spec.domain.name,
    sense_id: spec.sense.sense_id,
    sense_name: spec.sense.name,
    realm_id: spec.realm.realm_id,
    realm_name: spec.realm.name,
    archetype_id: spec.archetype.id,
    archetype_name: spec.archetype.name,
    threat: spec.archetype.threat,
    counter_elements: [...spec.archetype.counter_elements],
    avoid_elements: [...spec.archetype.avoid_elements],
    counter_tip: spec.archetype.counter_tip,
    summary,
  };
}
