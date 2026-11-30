import { em } from '../config/emojiHelper.js';

export const V19_CDN_BASE = 'https://lfvtysacdoadtvskqgkt.supabase.co/storage/v1/object/public/sumi-static-assets/v1_9';

export const DUNGEON_DAILY_LIMIT = 2;
export const DUNGEON_TOTAL_FLOORS = 12;
export const DUNGEON_MIN_CP_LT_CAP = 1000;
export const DUNGEON_MAX_CP_LT_CAP = 4000;
export const DUNGEON_MAX_CP_REF = 200000;

export const DUNGEON_RULES_EMBED = {
  healDisabled: true,
  reviveDisabled: true,
  immortalDisabled: true,
  shieldMultiplier: 0.5,
  defeatLtKeepRate: 0.5,
};

export const DUNGEON_MINIBOSSES = [
  {
    id: 'dg_miniboss_1',
    name: 'Huyết Diệm Khôi Lỗi',
    element: 'Hỏa',
    powerRatio: 0.72,
    hpRatio: 0.85,
    ltBonusMin: 360,
    ltBonusMax: 520,
    stoneChance: 0.24,
    icon: em('dg_miniboss_1', em('dungeon_miniboss_sigil')),
    imageUrl: `${V19_CDN_BASE}/dg_miniboss_1.webp`,
    title: 'Thủ Vệ Lò Luyện Huyết Khí',
    loadout: { petType: 'chu_tuoc_au_dieu', weaponId: 'weapon_mythic_4', gemId: 'gem_mythic_10', soulId: 'soul_mythic_7', domainId: 'domain_epic_1', senseId: 'sense_epic_1', realmId: 'realm_epic_1', grade: 'B' },
  },
  {
    id: 'dg_miniboss_2',
    name: 'Hàn Băng Hồn Sư',
    element: 'Băng',
    powerRatio: 0.76,
    hpRatio: 0.90,
    ltBonusMin: 400,
    ltBonusMax: 560,
    stoneChance: 0.26,
    icon: em('dg_miniboss_2', em('dungeon_miniboss_sigil')),
    imageUrl: `${V19_CDN_BASE}/dg_miniboss_2.webp`,
    title: 'U Linh Sương Tuyết Ngàn Năm',
    loadout: { petType: 'han_bang_ky_lan', weaponId: 'weapon_mythic_8', gemId: 'gem_mythic_4', soulId: 'soul_mythic_9', domainId: 'domain_epic_2', senseId: 'sense_epic_2', realmId: 'realm_epic_2', grade: 'B' },
  },
  {
    id: 'dg_miniboss_3',
    name: 'Lôi Ngục Chiến Tướng',
    element: 'Lôi',
    powerRatio: 0.82,
    hpRatio: 0.95,
    ltBonusMin: 440,
    ltBonusMax: 610,
    stoneChance: 0.28,
    icon: em('dg_miniboss_3', em('dungeon_miniboss_sigil')),
    imageUrl: `${V19_CDN_BASE}/dg_miniboss_3.webp`,
    title: 'Ác Tướng Trấn Giữ Lôi Trì',
    loadout: { petType: 'loi_dinh_kim_ho', weaponId: 'weapon_mythic_2', gemId: 'gem_mythic_12', soulId: 'soul_mythic_10', domainId: 'domain_epic_3', senseId: 'sense_epic_3', realmId: 'realm_epic_3', grade: 'A' },
  },
  {
    id: 'dg_miniboss_4',
    name: 'Huyễn Nguyệt Yêu Cơ',
    element: 'Ám',
    powerRatio: 0.86,
    hpRatio: 1.0,
    ltBonusMin: 480,
    ltBonusMax: 660,
    stoneChance: 0.30,
    icon: em('dg_miniboss_4', em('dungeon_miniboss_sigil')),
    imageUrl: `${V19_CDN_BASE}/dg_miniboss_4.webp`,
    title: 'Chủ Nhân Mê Cung Ánh Trăng',
    loadout: { petType: 'u_minh_lang_vuong', weaponId: 'weapon_mythic_5', gemId: 'gem_mythic_11', soulId: 'soul_mythic_12', domainId: 'domain_epic_4', senseId: 'sense_epic_4', realmId: 'realm_epic_4', grade: 'A' },
  },
];

export const DUNGEON_BOSSES = [
  {
    id: 'dg_boss_1',
    name: 'Thiên Ma Cổ Hoàng',
    element: 'Ám',
    powerRatio: 1.05,
    hpRatio: 1.25,
    ltBonusMin: 550,
    ltBonusMax: 780,
    stoneChance: 0.48,
    icon: em('dg_boss_1', em('su_boss_skull')),
    imageUrl: `${V19_CDN_BASE}/dg_boss_1.webp`,
    title: 'Chúa Tể Bí Cảnh Tầng Cuối',
    loadout: { petType: 'u_minh_man_chau_ho', weaponId: 'weapon_mythic_5', gemId: 'gem_mythic_11', soulId: 'soul_mythic_12', domainId: 'domain_mythic_1', senseId: 'sense_mythic_1', realmId: 'realm_mythic_1', grade: 'S' },
  },
  {
    id: 'dg_boss_2',
    name: 'Thái Cổ Huyền Long Đế',
    element: 'Lôi',
    powerRatio: 1.08,
    hpRatio: 1.30,
    ltBonusMin: 600,
    ltBonusMax: 840,
    stoneChance: 0.52,
    icon: em('dg_boss_2', em('su_boss_skull')),
    imageUrl: `${V19_CDN_BASE}/dg_boss_2.webp`,
    title: 'Long Đế Viễn Cổ Thủ Hộ',
    loadout: { petType: 'tu_tieu_thien_loi_long', weaponId: 'weapon_mythic_2', gemId: 'gem_mythic_12', soulId: 'soul_mythic_10', domainId: 'domain_mythic_2', senseId: 'sense_mythic_2', realmId: 'realm_mythic_2', grade: 'S' },
  },
  {
    id: 'dg_boss_3',
    name: 'Vô Cực Tịch Diệt Tôn Giả',
    element: 'Quang',
    powerRatio: 1.12,
    hpRatio: 1.35,
    ltBonusMin: 650,
    ltBonusMax: 900,
    stoneChance: 0.56,
    icon: em('dg_boss_3', em('su_boss_skull')),
    imageUrl: `${V19_CDN_BASE}/dg_boss_3.webp`,
    title: 'Tôn Giả Tuyệt Vọng Bí Cảnh',
    loadout: { petType: 'nhat_nguyet_thien_ma_de', weaponId: 'weapon_mythic_12', gemId: 'gem_mythic_2', soulId: 'soul_mythic_5', domainId: 'domain_mythic_3', senseId: 'sense_mythic_3', realmId: 'realm_mythic_3', grade: 'S' },
  },
];

export const DUNGEON_BUFF_CHESTS = [
  { id: 'chest_heal_atk', label: 'Rương Linh Huyết', healPct: 0.20, atkPct: 0.12, defPct: 0, critPct: 0, ltMin: 90, ltMax: 150, desc: 'Hồi 20% HP tối đa +12% Công toàn trận' },
  { id: 'chest_heal_def', label: 'Rương Huyền Giáp', healPct: 0.25, atkPct: 0, defPct: 0.15, critPct: 0, ltMin: 80, ltMax: 140, desc: 'Hồi 25% HP tối đa +15% Thủ toàn trận' },
  { id: 'chest_heal_crit', label: 'Rương Phá Thiên', healPct: 0.15, atkPct: 0.08, defPct: 0, critPct: 0.10, ltMin: 110, ltMax: 170, desc: 'Hồi 15% HP tối đa +8% Công +10% Bạo Kích' },
  { id: 'chest_treasure', label: 'Rương Cổ Bảo', healPct: 0.18, atkPct: 0.06, defPct: 0.06, critPct: 0.05, ltMin: 140, ltMax: 220, desc: 'Hồi 18% HP tối đa +6% Toàn Chỉ Số & nhiều LT' },
];

export const DUNGEON_NPC_EVENTS = [
  { id: 'npc_merchant_tax', label: 'Lữ Khách Bí Cảnh', ltMin: 220, ltMax: 340, hpCostPct: 0.08, atkDebuffPct: 0.04, desc: 'Tặng nhiều LT nhưng lấy đi 8% HP & -4% Công' },
  { id: 'npc_blood_altar', label: 'Thương Nhân Huyết Ngọc', ltMin: 260, ltMax: 390, hpCostPct: 0.10, defDebuffPct: 0.05, desc: 'Đổi 10% HP & -5% Thủ lấy kho báu LT lớn' },
  { id: 'npc_dao_elder', label: 'Lão Giả Tàn Hồn', ltMin: 180, ltMax: 290, hpCostPct: 0.05, atkDebuffPct: 0.03, desc: 'Trao cơ duyên LT hậu hĩnh với tổn hao nhẹ 5% HP' },
];

export const DUNGEON_TRAPS = [
  { id: 'trap_poison', label: 'Độc Chướng Cổ Mộ', hpCostPct: 0.16, atkDebuffPct: 0.08, defDebuffPct: 0.05, ltMin: 20, ltMax: 50, desc: 'Mất 16% HP, -8% Công & -5% Thủ' },
  { id: 'trap_curse', label: 'Trận Pháp Tước Đoạt', hpCostPct: 0.18, atkDebuffPct: 0.06, defDebuffPct: 0.08, ltMin: 20, ltMax: 45, desc: 'Mất 18% HP, -6% Công & -8% Thủ' },
  { id: 'trap_void', label: 'Khe Nứt Hư Không', hpCostPct: 0.14, atkDebuffPct: 0.10, defDebuffPct: 0.04, ltMin: 30, ltMax: 60, desc: 'Mất 14% HP & -10% Công' },
];
