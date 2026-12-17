import { supabase as _supabase } from '../config/supabase.js';
let supabase = _supabase;
export function __setSupabaseMockForProfile(mockClient) {
  supabase = mockClient === undefined ? _supabase : mockClient;
}
import {
  FUYUMI_USER_ID,
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  ALL_EQUIP_EVOLUTIONS,
  ALL_V20_HON_NGUYEN_BY_PET,
  upgradeHonNguyenUltimateDef,
  resolveEntityDisplayRarityKey,
  normalizeRarityKey,
  STARTER_PET,
  createStarterPetObject,
  formatRarityLabel,
  LEVEL_ROLE_BUFF_CONFIG,
  ROLE_BUFF_CONFIG,
  ROLE_FARM_LT_CAP_PCT,
  ROLE_QUANLI_LT_CAP_PCT,
  ROLE_EXPLORER_LT_CAP_PCT,
  ROLE_BY_ID,
  GACHA_ROLE_CATALOG,
  normalizeEnchantGrade,
  getEnchantMultiplier,
  getEnchantBonusPct,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  SIGNATURE_WRONG_PET_LABEL,
  SIGNATURE_OFF_OWNER_LABEL,
  VAMPIRE_PHAP_BAO_DAMP_LABEL,
  isVampirePetType,
  isVampireSignatureDomainItem,
  isVampireSignatureDomainOffOwner,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  isSignatureRelicItem,
  isSignatureRelicOffOwner,
  isSignatureRelicDormantForPet,
  getSignatureRelicAssetPath,
  getSignatureRelicStageStats,
} from '../data/catalog.js';
import { LATEST_VERSION } from '../data/changelogs.js';
import { computeMarriageBuffs } from './marryService.js';
import { evaluateSetBonus, evaluateSignatureSetBonus } from './battleEngine/setBonusEngine.js';
import { em, uiEm, petEmoji, itemEmoji } from '../config/emojiHelper.js';
import { getActiveWishMultipliers, formatWishProfileLines } from './wishTreeService.js';
import { computeBondTierState, computeBondBuffsForTier } from '../data/v18PetBondCatalog.js';
import {
  DISCONTENT_PENALTY_THRESHOLDS,
  NEWBIE_SHIELD_MAX_LEVEL,
  NEWBIE_SHIELD_CAP_DISCONTENT,
} from '../data/v20ShopCatalog.js';

export const ROLE_PERKS_MAP = {
  ...Object.fromEntries(GACHA_ROLE_CATALOG.map((r) => [r.role_id, r.perk])),
  // Legacy & Staff/Booster aliases
  '1473419957655175169': `${em('su_crossed_swords')} Trảm Quyết Tối Thượng`,
  '100_hon_don_chua_te': `${em('su_crossed_swords')} Trảm Quyết Tối Thượng`,
  '1468649836856344689': `${em('su_shield_def')} Quyền Hạn Quản Trị & Hộ Pháp`,
  '1264915703438381099': `${uiEm('ui_voice_mic')} Đặc Quyền Server Booster`,
  '1027173664069795921': `${em('su_pin_sigil')} Chưởng Môn Tối Cao`,
  cuu_vi_toi_thuong: ROLE_BY_ID['1573185998857183253']?.perk || '',
  sumi_de_nhat_khach_ton: ROLE_BY_ID['1573186003101941830']?.perk || '',
  van_co_chi_ton: ROLE_BY_ID['1573186007262695644']?.perk || '',
  sang_the_than_quan: ROLE_BY_ID['1573186011478102096']?.perk || '',
  cuu_vi_yeu_hau: ROLE_BY_ID['1573186015785521265']?.perk || '',
  linh_am_ho_ca: ROLE_BY_ID['1573186019858317422']?.perk || '',
  phong_thanh_ho_phap: ROLE_BY_ID['1573186024048173076']?.perk || '',
  loi_am_ton_gia: ROLE_BY_ID['1573186028196462613']?.perk || '',
  tich_tinh_tan_nhan: ROLE_BY_ID['1573186032289980416']?.perk || '',
  be_tuc_chan_nhan: ROLE_BY_ID['1573186036585201726']?.perk || '',
  huyen_dien_dao_quan: ROLE_BY_ID['1573186040716468316']?.perk || '',
  dinh_danh_su_gia: ROLE_BY_ID['1573186045468614687']?.perk || '',
  than_hanh_cot_cach: ROLE_BY_ID['1573186049289756712']?.perk || '',
  hoa_do_linh_su: ROLE_BY_ID['1573186053500833802']?.perk || '',
  van_tuong_linh_ho: ROLE_BY_ID['1573186057778888745']?.perk || '',
  than_phu_thuong_quan: ROLE_BY_ID['1573186061860077568']?.perk || '',
  khai_son_tien_phong: ROLE_BY_ID['1573186066134073394']?.perk || '',
  mat_tang_ho_ve: ROLE_BY_ID['1573186070206742578']?.perk || '',
  tran_thu_phap_vuong: ROLE_BY_ID['1573186074153324608']?.perk || '',
  huyen_am_tien_co: ROLE_BY_ID['1573186078402158776']?.perk || '',
  cuu_chau_dien_am: ROLE_BY_ID['1573186082768560198']?.perk || '',
  linh_hon_tu_luyen: ROLE_BY_ID['1573186087088554085']?.perk || '',
  tai_van_hanh_thong: ROLE_BY_ID['1573186091094245416']?.perk || '',
  tieu_dao_khach: ROLE_BY_ID['1573186095120908329']?.perk || '',
  tram_phong_kiem_khach: ROLE_BY_ID['1573186099663343747']?.perk || '',
  than_thong_thau_thi: ROLE_BY_ID['1573186103664574524']?.perk || '',
};

function createEmptyRoleBuffTotals() {
  return {
    expBonusPct: 0,
    dailyLtBonusPct: 0,
    farmLtBonusPct: 0,
    quanliLtBonusPct: 0,
    explorerLtBonusPct: 0,
    petPowerBonusPct: 0,
    shopDiscountPct: 0,
    gachaDiscountPct: 0,
    levelExpPct: 0,
    levelDailyLtPct: 0,
    levelPetPowerPct: 0,
    equippedRolesExpPct: 0,
    equippedRolesDailyLtPct: 0,
    equippedRolesFarmLtPct: 0,
    equippedRolesQuanliLtPct: 0,
    equippedRolesExplorerLtPct: 0,
    equippedRolesPetPowerPct: 0,
    maxRoleSlots: 1,
    activeRoles: [],
  };
}

export function computeActiveRoleBuffTotals(roleRows = [], userLevel = 1, now = new Date()) {
  const lvl = Math.max(1, Number(userLevel) || 1);
  const nowDate = now instanceof Date ? now : new Date(now);
  const maxSlots = getMaxRoleSlotsByLevel(lvl);
  const seen = new Set();

  const levelBuff = LEVEL_ROLE_BUFF_CONFIG.find((c) => lvl >= c.level) || null;
  const levelExpPct = Number(levelBuff?.expPct || 0);
  const levelDailyLtPct = Number(levelBuff?.dailyLtPct || 0);
  const levelPetPowerPct = Number(levelBuff?.petPowerPct || 0);

  let equippedRolesExpPct = 0;
  let equippedRolesDailyLtPct = 0;
  let equippedRolesFarmLtRaw = 0;
  let equippedRolesQuanliLtRaw = 0;
  let equippedRolesExplorerLtRaw = 0;
  let equippedRolesPetPowerPct = 0;
  let equippedShopDiscountRaw = 0;
  let equippedGachaDiscountRaw = 0;
  const activeRoles = [];

  for (const entry of roleRows || []) {
    if (!entry) continue;
    const isObj = typeof entry === 'object';
    const r = isObj ? entry : { role_id: entry, is_permanent: true };
    if (isObj && r.is_equipped === false) continue;
    if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > maxSlots) {
      continue;
    }
    const isAlive = Boolean(r.is_permanent) || !r.expires_at || new Date(r.expires_at) > nowDate;
    if (!isAlive) continue;

    const rid = String(r.role_id || '').trim();
    if (!rid || seen.has(rid)) continue;
    seen.add(rid);

    const cfg = ROLE_BUFF_CONFIG[rid];
    if (!cfg) continue;

    const expPct = Number(cfg.expPct || 0);
    const dailyLtPct = Number(cfg.dailyLtPct || 0);
    const farmLtPct = Number(cfg.farmLtPct || 0);
    const quanliLtPct = Number(cfg.quanliLtPct || 0);
    const explorerLtPct = Number(cfg.explorerLtPct || 0);
    const petPowerPct = Number(cfg.petPowerPct || 0);
    const shopDiscountPctItem = Number(cfg.shopDiscountPct || 0);
    const gachaDiscountPctItem = Number(cfg.gachaDiscountPct || 0);

    equippedRolesExpPct += expPct;
    equippedRolesDailyLtPct += dailyLtPct;
    equippedRolesFarmLtRaw += farmLtPct;
    equippedRolesQuanliLtRaw += quanliLtPct;
    equippedRolesExplorerLtRaw += explorerLtPct;
    equippedRolesPetPowerPct += petPowerPct;
    equippedShopDiscountRaw += shopDiscountPctItem;
    equippedGachaDiscountRaw += gachaDiscountPctItem;

    if (
      expPct > 0
      || dailyLtPct > 0
      || farmLtPct > 0
      || quanliLtPct > 0
      || explorerLtPct > 0
      || petPowerPct > 0
      || shopDiscountPctItem > 0
      || gachaDiscountPctItem > 0
    ) {
      const meta = ROLE_BY_ID[rid];
      activeRoles.push({
        role_id: rid,
        name: meta?.name || r.role_name || rid,
        equipped_slot: r.equipped_slot ?? null,
        expPct,
        dailyLtPct,
        farmLtPct,
        quanliLtPct,
        explorerLtPct,
        petPowerPct,
        shopDiscountPct: shopDiscountPctItem,
        gachaDiscountPct: gachaDiscountPctItem,
      });
    }
  }

  const farmLtBonusPct = Math.min(ROLE_FARM_LT_CAP_PCT, equippedRolesFarmLtRaw);
  const quanliLtBonusPct = Math.min(ROLE_QUANLI_LT_CAP_PCT, equippedRolesQuanliLtRaw);
  const explorerLtBonusPct = Math.min(ROLE_EXPLORER_LT_CAP_PCT, equippedRolesExplorerLtRaw);
  const shopDiscountPct = Math.min(25, equippedShopDiscountRaw);
  const gachaDiscountPct = Math.min(20, equippedGachaDiscountRaw);

  return {
    expBonusPct: levelExpPct + equippedRolesExpPct,
    dailyLtBonusPct: levelDailyLtPct + equippedRolesDailyLtPct,
    farmLtBonusPct,
    quanliLtBonusPct,
    explorerLtBonusPct,
    petPowerBonusPct: levelPetPowerPct + equippedRolesPetPowerPct,
    shopDiscountPct,
    gachaDiscountPct,
    levelExpPct,
    levelDailyLtPct,
    levelPetPowerPct,
    equippedRolesExpPct,
    equippedRolesDailyLtPct,
    equippedRolesFarmLtPct: farmLtBonusPct,
    equippedRolesQuanliLtPct: quanliLtBonusPct,
    equippedRolesExplorerLtPct: explorerLtBonusPct,
    equippedRolesPetPowerPct,
    maxRoleSlots: maxSlots,
    activeRoles,
  };
}

export async function getUserActiveRoleBuffTotals(userId, { db = supabase, now = new Date(), userLevel = null } = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!db || !cleanId) {
    return createEmptyRoleBuffTotals();
  }
  try {
    const needUserLevel = userLevel === null || userLevel === undefined;
    const [rolesRes, userRes] = await Promise.all([
      db
        .from('user_roles')
        .select('role_id, role_name, is_permanent, expires_at, equipped_slot')
        .eq('user_id', cleanId)
        .eq('is_equipped', true),
      needUserLevel
        ? db.from('users').select('level').eq('user_id', cleanId).maybeSingle()
        : Promise.resolve({ data: { level: userLevel } }),
    ]);
    if (rolesRes?.error) {
      return createEmptyRoleBuffTotals();
    }
    const resolvedLevel = Math.max(1, Number(userRes?.data?.level ?? userLevel ?? 1));
    return computeActiveRoleBuffTotals(rolesRes?.data || [], resolvedLevel, now);
  } catch {
    return createEmptyRoleBuffTotals();
  }
}

export function computeRoleBuffTotalsFromList(roleIds = [], userLevel = 1) {
  return computeActiveRoleBuffTotals(
    (roleIds || []).map((rid) => ({ role_id: rid, is_permanent: true })),
    userLevel,
  );
}

export async function computeRoleBuffTotals(userId, userLevel = 1, extraRoleIds = [], now = new Date()) {
  const combinedRows = (Array.isArray(extraRoleIds) ? extraRoleIds : [...(extraRoleIds || [])]).map((rid) => ({
    role_id: rid,
    is_permanent: true,
  }));
  const maxSlots = getMaxRoleSlotsByLevel(userLevel);
  if (supabase && userId) {
    try {
      const { data: equipped } = await supabase
        .from('user_roles')
        .select('role_id, role_name, is_permanent, expires_at, equipped_slot')
        .eq('user_id', userId)
        .eq('is_equipped', true);
      for (const r of equipped || []) {
        if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > maxSlots) {
          continue;
        }
        if (r.is_permanent || !r.expires_at || new Date(r.expires_at) > now) {
          combinedRows.push(r);
        }
      }
    } catch {
      // non-blocking
    }
  }
  return computeActiveRoleBuffTotals(combinedRows, userLevel, now);
}

/**
 * Làm sạch chuỗi role_perk trước khi ghi vào Supabase (`user_roles.role_perk VARCHAR(100)`):
 * bỏ thẻ custom emoji `<a?:name:id>`, chuẩn hóa khoảng trắng và cắt <= 100 ký tự.
 */
export function sanitizeRolePerkForDb(perk) {
  return String(perk || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

/**
 * Tra cứu đặc quyền của Role
 */
export function getRolePerkByName(roleName, roleId) {
  if (roleId && ROLE_BY_ID[String(roleId)]?.perk) return ROLE_BY_ID[String(roleId)].perk;
  if (roleId && ROLE_PERKS_MAP[roleId]) return ROLE_PERKS_MAP[roleId];
  if (!roleName) return `${em('su_sparkle')} Đặc Quyền Tu Tiên`;
  const clean = roleName.toLowerCase();
  if (clean.includes('hỗn độn')) return `${em('su_crossed_swords')} Trảm Quyết Tối Thượng`;
  if (clean.includes('cửu vĩ')) return `${em('su_shield_def')} Kháng Timeout & Hộ Thể`;
  if (clean.includes('phong thanh')) return `${uiEm('ui_voice_mic')} Quyền Di Chuyển Voice`;
  if (clean.includes('thần hành')) return `${em('su_thunder_hax')} Miễn Chờ Chat Chậm`;
  if (clean.includes('trấn thư')) return `${em('su_pin_sigil')} Quyền Ghim Tin Nhắn`;
  if (clean.includes('linh âm')) return `${uiEm('ui_music_note')} Triệu Hồi Hát Live & Tâm Sự`;
  if (clean.includes('họa đồ')) return `${em('su_sparkle')} Đăng Ảnh Kênh Giới Hạn`;
  if (clean.includes('vạn tượng')) return `${em('su_sparkle')} Dùng Emoji Ngoại Server`;
  if (clean.includes('tiêu dao')) return `${em('su_sparkle')} Phát Trực Tiếp HD 1080p`;
  return `${em('su_sparkle')} Quyền Năng Tiên Giới`;
}

/**
 * Tính Cảnh Giới tu tiên dựa trên cấp độ
 * @param {number} level 
 * @returns {string} Tên cảnh giới
 */
export function getRealmByLevel(level) {
  const lvl = Number(level) || 1;
  if (lvl >= 100) return 'VII. Hỗn Độn Chúa Tể';
  if (lvl >= 90) return 'VI. Đại Thừa Vô Cực';
  if (lvl >= 80) return 'V. Hóa Thần Tiên Tôn';
  if (lvl >= 60) return 'IV. Nguyên Anh Chân Quân';
  if (lvl >= 40) return 'III. Kim Đan Đại Đạo';
  if (lvl >= 20) return 'II. Trúc Cơ Đạo Cảnh';
  return 'I. Luyện Khí Sơ Kỳ';
}

/**
 * Tính EXP cần cho cấp độ tiếp theo
 * @param {number} level 
 * @returns {number} EXP cần đạt
 */
export function getExpForNextLevel(level) {
  const lvl = Number(level) || 1;
  if (lvl >= 100) return 500000;
  return Math.floor(78 * Math.pow(lvl, 1.45));
}

/**
 * Trả về Mock Data chuẩn cho Tiểu thư Fuyumi (757091869183311872)
 */
export function getFuyumiProfileMock() {
  return {
    user_id: '757091869183311872',
    username: `Fuyumi ${em('su_sakura')}`,
    discriminator: '0',
    avatar_url: 'assets/fuyumi_avatar.png',
    avatar_frame: 'celestial_fox_gold',
    background_url: 'assets/celestial_palace_pink.png',
    bio: 'Cửu Vĩ Tiên Chủ • Người sáng lập và bảo hộ SuMi Family',
    custom_title: 'Cửu Vĩ Tiên Chủ',
    realm: 'VII. Hỗn Độn Chúa Tể',
    level: 100,
    exp: 450000,
    next_level_exp: 500000,
    linh_thach: 999999,
    max_role_slots: 5,
    streak: 100,
    clan: {
      clan_id: 'thien_ho_than_toc',
      clan_name: 'Thiên Hồ Thần Tộc',
      clan_tag: `${em('cuu_vi_hong_ho')}TH`,
      clan_level: 5,
      is_leader: true,
    },
    marry_ring_id: null,
    married: null,
    pet: {
      name: 'Cửu Vĩ Hồng Hồ',
      type: 'cuu_vi_hong_ho',
      pet_type: 'cuu_vi_hong_ho',
      rarity: 'Tối Thượng Thần Thoại',
      element: 'Hỗn Độn',
      hax_skill: 'Cửu Vĩ Hộ Thể',
      hax_desc: 'Bất tử 3 đòn đầu, phản lại 100% sát thương gốc',
      level: 99,
      star: 10,
      affection_tier: 10,
      affection_max_tier: 10,
      enchant_grade: 'S',
      enchant_bonus_pct: 50,
      enchant_applied: true,
      atk: 101069,
      def: 101049,
      spd: 100949,
      power: 10009709,
      icon: `${petEmoji('cuu_vi_hong_ho', em('cuu_vi_hong_ho'), true)}`,
      equipment: {
        weapon: {
          item_id: 'weapon_mythic_1',
          item_name: '« Tru Tiên Diệt Thần Kiếm »',
          item_type: 'weapon',
          slot: 'weapon',
          rarity: 'Thần Thoại',
          element: 'Hỗn Độn',
          enchant_grade: 'S',
          enchant_bonus_pct: 50,
          enchant_applied: true,
          bonus_atk: 1008,
          bonus_def: 0,
          bonus_spd: 420,
          bonus_hp: 0,
          bonus_crit: 18,
          hax_skill: 'Tuyệt Diệt Bất Tử',
          hax_description: 'Đòn đánh xuyên qua 100% khiên chắn và vô hiệu hóa hoàn toàn cơ chế Bất Tử / Trùng Sinh của đối phương trong 3 lượt đầu!',
          icon: `${em('su_crossed_swords')}`,
        },
        gem: {
          item_id: 'gem_mythic_3',
          item_name: '« Thiên Hồ Hóa Thần Ngọc »',
          item_type: 'gem',
          slot: 'gem',
          rarity: 'Thần Thoại',
          element: 'Hỗn Độn',
          enchant_grade: 'S',
          enchant_bonus_pct: 50,
          enchant_applied: true,
          bonus_atk: 0,
          bonus_def: 1050,
          bonus_spd: 280,
          bonus_hp: 7000,
          bonus_crit: 0,
          hax_skill: 'Thần Hồ Diễm Hộ',
          hax_description: 'Đầu trận tạo khiên hộ thể bằng 100% máu tối đa; khi khiên còn tồn tại, mọi đòn tấn công của đối phương bị giảm 50% uy lực!',
          icon: `${em('cuu_vi_hong_ho')}`,
        },
        soul: {
          item_id: 'soul_mythic_1',
          item_name: '« Cửu Vĩ Thiên Tiên Hồn »',
          item_type: 'soul',
          slot: 'soul',
          rarity: 'Thần Thoại',
          element: 'Hỗn Độn',
          enchant_grade: 'S',
          enchant_bonus_pct: 50,
          enchant_applied: true,
          bonus_atk: 490,
          bonus_def: 420,
          bonus_spd: 630,
          bonus_hp: 0,
          bonus_crit: 0,
          hax_skill: 'Mị Hoặc Chúng Sinh',
          hax_description: '40% xác suất mỗi hiệp Mị Hoặc đối thủ tự đánh mình; nếu địch kháng được sẽ tự chuyển thành đốt 10% HP chuẩn & giảm 20% ATK địch (2 hiệp).',
          icon: `${em('cuu_vi_hong_ho')}`,
        },
      },
    },
    equipped_roles: [
      { slot: 1, role_id: '1573185998857183253', name: ROLE_BY_ID['1573185998857183253']?.name || '« Cửu Vĩ Thiên Hồ Thần Chủ »', perk: ROLE_PERKS_MAP['1573185998857183253'], rarity: 'mythic' },
      { slot: 2, role_id: '1573186003101941830', name: ROLE_BY_ID['1573186003101941830']?.name || '« Vô Thượng Thiên Các Đế Quân »', perk: ROLE_PERKS_MAP['1573186003101941830'], rarity: 'mythic' },
      { slot: 3, role_id: '1573186007262695644', name: ROLE_BY_ID['1573186007262695644']?.name || '« Vạn Cổ Bất Diệt Thần Vương »', perk: ROLE_PERKS_MAP['1573186007262695644'], rarity: 'mythic' },
      { slot: 4, role_id: '1573186011478102096', name: ROLE_BY_ID['1573186011478102096']?.name || '« Hỗn Nguyên Kim Khuyết Đạo Quân »', perk: ROLE_PERKS_MAP['1573186011478102096'], rarity: 'mythic' },
      { slot: 5, role_id: '1573186015785521265', name: ROLE_BY_ID['1573186015785521265']?.name || '« Huyết Nguyệt Cửu Vĩ Yêu Hoàng »', perk: ROLE_PERKS_MAP['1573186015785521265'], rarity: 'mythic' },
    ],
    domain_loadout: {
      domain: DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong || null,
      sense: DIVINE_SENSE_BY_ID.sense_fuyumi_thai_thuong_hong_ho || null,
      realm: DIVINE_REALM_BY_ID.realm_fuyumi_van_co_tuyet_diet || null,
    },
  };
}

/**
 * Tính số Slot Role Quyền Năng mở khóa theo cấp độ
 * @param {number} level
 * @returns {number} 1..5
 */
export function getMaxRoleSlotsByLevel(level) {
  const lvl = Number(level) || 1;
  if (lvl >= 80) return 5;
  if (lvl >= 60) return 4;
  if (lvl >= 40) return 3;
  if (lvl >= 20) return 2;
  return 1;
}

/**
 * Trả về hồ sơ Tân Thủ Chuẩn (Lv.1, 0 EXP, 0 Linh Thạch + Pet Phàm Phẩm khởi đầu Hóa Thạch Nham Nham Thú)
 * @param {string} userId
 */
export function createBeginnerProfile(userId) {
  const shortId = String(userId || '0000').slice(-4);
  const lvl = 1;
  const nextExp = getExpForNextLevel(lvl);

  return {
    user_id: userId,
    username: `Tu Sĩ #${shortId}`,
    discriminator: '0',
    avatar_url: 'assets/default_avatar.png',
    avatar_frame: 'default',
    background_url: 'assets/default_background.png',
    bio: 'Một vị tu sĩ mới bước vào tiên giới SuMi Family',
    custom_title: 'Tân Thủ Nhập Đạo',
    realm: getRealmByLevel(lvl),
    level: lvl,
    exp: 0,
    next_level_exp: nextExp,
    linh_thach: 0,
    max_role_slots: 1,
    streak: 0,
    clan: null,
    married: null,
    pet: createStarterPetObject(),
    equipped_roles: [],
  };
}

/**
 * Alias tương thích ngược -> trả về hồ sơ Tân Thủ Chuẩn Lv.1 (đã gỡ bỏ dữ liệu giả Lv.18)
 * @param {string} userId
 */
export function getDefaultUserMock(userId) {
  return createBeginnerProfile(userId);
}

const inFlightInitPromises = new Map();
const starterPetVerifiedUsers = new Set();

/**
 * Nhận diện đúng biến placeholder chưa được BotGhost thay thế (ví dụ: {event_user_display_name}, {user_displayName[option_user]}, {option_user})
 * mà vẫn chấp nhận các tên hiển thị trang trí có ngoặc nhọn như {Kitsune} hoặc {Alice}.
 */
export function isUnresolvedBotGhostVar(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  if (!s.startsWith('{') || !s.endsWith('}')) return false;
  return /^\{(?:event_|user_|option_|server_|channel_|member_|target_|time_|encode_text|BGVAR_|isBot\b|[a-z0-9_]+\.[a-z0-9_.]+)/i.test(s);
}

/**
 * Chọn giá trị hợp lệ đầu tiên (không rỗng và không phải biến BotGhost chưa resolve)
 */
export function pickCleanDisplayValue(...candidates) {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed && !isUnresolvedBotGhostVar(trimmed)) {
      return trimmed;
    }
  }
  return null;
}

export function isValidLiveRemoteAvatarUrl(rawUrl, expectedUserId = null) {
  const url = pickCleanDisplayValue(rawUrl);
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (/\/assets\/default_avatar\.png/i.test(url)) return null;
  const m = url.match(/cdn\.discordapp\.com\/avatars\/(\d+)\//i);
  if (m && expectedUserId && m[1] !== String(expectedUserId)) return null;
  return url;
}

/**
 * Tự động khởi tạo hồ sơ tân thủ Lv.1 + Pet Phàm Phẩm mặc định trong Supabase nếu chưa tồn tại.
 * Bảo toàn 100% dữ liệu Tiểu thư Fuyumi (757091869183311872).
 * Khử trùng lặp đồng thời (in-flight coalescing) theo userId để không bao giờ nhân đôi Pet khởi đầu.
 * @param {string} userId
 * @param {{ username?: string|null, fallbackUsername?: string|null, avatarUrl?: string|null }} meta
 */
export async function ensureUserInitializedWithClient(sbClient, userId, meta = {}) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId || !/^[0-9]{17,20}$/.test(cleanId)) {
    return { user: null, initializedNewUser: false };
  }
  if (!sbClient) {
    return { user: null, initializedNewUser: false };
  }

  const run = async () => {
    const { data: existingUser, error: fetchErr } = await sbClient
      .from('users')
      .select('*')
      .eq('user_id', cleanId)
      .maybeSingle();

    if (fetchErr) {
      console.warn(`[ProfileService] ensureUserInitialized read error for ${cleanId}:`, fetchErr.message);
      return { user: null, initializedNewUser: false, error: fetchErr.message };
    }

    let userRow = existingUser;
    let initializedNewUser = false;

    const cleanNameRaw = pickCleanDisplayValue(meta.username, meta.fallbackUsername);
    const cleanName = cleanNameRaw ? cleanNameRaw.slice(0, 100) : null;
    const rawAvatarCandidate = pickCleanDisplayValue(meta.avatarUrl);
    const cleanAvatar = rawAvatarCandidate && (/^https?:\/\//i.test(rawAvatarCandidate) || rawAvatarCandidate.startsWith('assets/'))
      ? rawAvatarCandidate
      : null;

    if (!userRow) {
      if (cleanId === FUYUMI_USER_ID) {
        return { user: null, initializedNewUser: false };
      }
      const shortId = cleanId.slice(-4);
      const insertPayload = {
        user_id: cleanId,
        username: cleanName || `Tu Sĩ #${shortId}`,
        discriminator: '0',
        avatar_url: cleanAvatar || 'assets/default_avatar.png',
        exp: 0,
        level: 1,
        linh_thach: 0,
        avatar_frame: 'default',
        background_url: 'assets/default_background.png',
        bio: 'Một vị tu sĩ mới bước vào tiên giới SuMi Family',
        custom_title: 'Tân Thủ Nhập Đạo',
        max_role_slots: 1,
        clan_id: null,
        streak: 0,
        total_voice_minutes: 0,
        last_seen_update_version: LATEST_VERSION,
      };

      const { data: created, error: insertErr } = await sbClient
        .from('users')
        .upsert(insertPayload, { onConflict: 'user_id', ignoreDuplicates: true })
        .select('*')
        .maybeSingle();

      if (insertErr) {
        console.warn(`[ProfileService] ensureUserInitialized insert error for ${cleanId}:`, insertErr.message);
      }

      if (created && !insertErr) {
        userRow = created;
        initializedNewUser = true;
      } else {
        const { data: refetched, error: refetchErr } = await sbClient
          .from('users')
          .select('*')
          .eq('user_id', cleanId)
          .maybeSingle();
        if (refetchErr || !refetched) {
          console.warn(`[ProfileService] ensureUserInitialized fail-closed (no refetch row) for ${cleanId}:`, refetchErr?.message || insertErr?.message || 'NOT_FOUND');
          return {
            user: null,
            initializedNewUser: false,
            error: refetchErr?.message || insertErr?.message || 'USER_INIT_PERSIST_FAILED',
          };
        }
        userRow = refetched;
      }
    } else {
      // Tự động đồng bộ username (khi còn placeholder) và luôn đồng bộ avatar Discord mới nhất (kể cả Fuyumi)
      const patch = {};
      if (cleanId !== FUYUMI_USER_ID && cleanName && (!userRow.username || userRow.username.startsWith('Tu Sĩ '))) {
        patch.username = cleanName;
      }
      const liveRemoteAvatar = isValidLiveRemoteAvatarUrl(meta.avatarUrl, cleanId);
      if (liveRemoteAvatar && liveRemoteAvatar !== userRow.avatar_url) {
        patch.avatar_url = liveRemoteAvatar;
      }
      if (Object.keys(patch).length > 0) {
        patch.updated_at = new Date().toISOString();
        const { data: updated } = await sbClient
          .from('users')
          .update(patch)
          .eq('user_id', cleanId)
          .select('*')
          .maybeSingle();
        if (updated) userRow = updated;
      }
    }

    // Đảm bảo mọi thành viên (trừ Fuyumi đã có Cửu Vĩ Hồng Hồ) đều có ít nhất Pet Phàm Phẩm khởi đầu
    if (cleanId !== FUYUMI_USER_ID && !starterPetVerifiedUsers.has(cleanId)) {
      const { data: existingPets, error: petsErr } = await sbClient
        .from('user_pets')
        .select('pet_id')
        .eq('user_id', cleanId)
        .eq('is_active', true)
        .limit(1);

      if (!petsErr && (!existingPets || existingPets.length === 0)) {
        const { error: petErr } = await sbClient.from('user_pets').insert({
          user_id: cleanId,
          pet_name: STARTER_PET.pet_name,
          pet_type: STARTER_PET.pet_type,
          pet_rarity: STARTER_PET.rarity,
          element: STARTER_PET.element,
          hax_skill: STARTER_PET.hax_skill,
          hax_description: STARTER_PET.hax_description,
          level: 1,
          exp: 0,
          star: 1,
          atk: STARTER_PET.base_atk,
          def: STARTER_PET.base_def,
          spd: STARTER_PET.base_spd,
          power_score: STARTER_PET.base_power,
          is_active: true,
          enchant_grade: 'D',
          enchant_pity: 0,
        });
        if (petErr) {
          console.warn(`[ProfileService] Starter pet seed error for ${cleanId}:`, petErr.message);
        } else {
          if (starterPetVerifiedUsers.size > 5000) starterPetVerifiedUsers.clear();
          starterPetVerifiedUsers.add(cleanId);
        }
      } else if (!petsErr) {
        if (starterPetVerifiedUsers.size > 5000) starterPetVerifiedUsers.clear();
        starterPetVerifiedUsers.add(cleanId);
      }
    }

    return { user: userRow, initializedNewUser };
  };

  if (sbClient !== supabase) {
    return run();
  }
  if (inFlightInitPromises.has(cleanId)) {
    return inFlightInitPromises.get(cleanId);
  }
  const p = run();
  inFlightInitPromises.set(cleanId, p);
  try {
    return await p;
  } finally {
    inFlightInitPromises.delete(cleanId);
  }
}

export async function ensureUserInitialized(userId, meta = {}) {
  return ensureUserInitializedWithClient(supabase, userId, meta);
}

/**
 * Làm sạch và chuẩn hóa userId từ Discord mention, query string hoặc path param
 * Hỗ trợ các định dạng:
 * - Pure snowflake ID: '757091869183311872'
 * - Mention format: '<@757091869183311872>', '<@!757091869183311872>'
 * - File extension format: '757091869183311872.png', '<@757091869183311872>.png'
 * - URL encoded: '%3C@757091869183311872%3E'
 * - Placeholder format: '{option_user}' -> ''
 * @param {string} input
 * @returns {string} clean ID
 */
export function sanitizeUserId(input) {
  if (!input) return '';
  let str = String(input).trim();
  try {
    str = decodeURIComponent(str);
  } catch (e) {}

  // Strip file extensions first (e.g. <@757091869183311872>.png or 757091869183311872.png)
  str = str.replace(/\.(png|jpe?g|webp|json)$/i, '').trim();

  // Strip Discord mention: <@123456789012345678> or <@!123456789012345678>
  const mentionMatch = str.match(/<@!?([0-9]{17,20})>/);
  if (mentionMatch) {
    return mentionMatch[1];
  }

  // Any 17-20 digit snowflake ID
  const match = str.match(/[0-9]{17,20}/);
  if (match) {
    return match[0];
  }

  // If BotGhost variable wasn't replaced (e.g. {option_user})
  if (str.startsWith('{') && str.endsWith('}')) {
    return '';
  }

  return str.replace(/[<@!>]/g, '').trim();
}

/**
 * Lấy dữ liệu hồ sơ từ Supabase hoặc Mock
 * @param {string} userId 
 * @param {Object} overrides Tham số ghi đè tùy chọn từ query param hoặc API
 * @returns {Promise<Object>}
 */
export async function getProfileData(userId, overrides = {}) {
  const cleanId = sanitizeUserId(userId);
  let baseProfile = null;

  const sb = overrides.supabase !== undefined ? overrides.supabase : supabase;

  // 1. Kiểm tra nếu có Supabase client hoạt động
  if (sb) {
    try {
      const fetchUserSignatureMetaRows = async () => {
        try {
          const res = await sb
            .from('user_pet_items')
            .select('item_id, signature_stage, signature_refine')
            .eq('user_id', cleanId);
          if (!res?.error) return res;
          const errCode = String(res.error.code || '').trim().toUpperCase();
          const errText = `${res.error.message || ''} ${res.error.details || ''} ${res.error.hint || ''}`;
          if (errCode === '42703' || errCode === 'PGRST204' || /signature_refine/i.test(errText)) {
            return await sb
              .from('user_pet_items')
              .select('item_id, signature_stage')
              .eq('user_id', cleanId);
          }
          return res;
        } catch {
          return { data: [], error: null };
        }
      };

      const [
        { data: user, error: userErr },
        { data: pet, error: petErr },
        { data: equippedItems, error: equipErr },
        { data: evolvedWeaponRows, error: evoWepErr },
        sigStageRes,
        phapTuongRes,
        { data: roles, error: rolesErr },
        { data: equippedDomains, error: domainsErr },
        { data: activeExp },
        { data: quanliProfile },
        wishInfo,
      ] = await Promise.all([
        sb.from('users').select('*').eq('user_id', cleanId).single(),
        sb.from('user_pets').select('*').eq('user_id', cleanId).eq('is_active', true).limit(1).maybeSingle(),
        sb.from('v_user_equipped_items').select('*').eq('user_id', cleanId),
        sb.from('user_pet_items').select('item_id, is_evolved, evolved_at').eq('user_id', cleanId).eq('is_evolved', true),
        fetchUserSignatureMetaRows(),
        Promise.resolve(sb.from('user_pet_phap_tuong').select('*').eq('user_id', cleanId)).catch(() => ({ data: [], error: null })),
        sb.from('user_roles').select('*').eq('user_id', cleanId).eq('is_equipped', true).order('equipped_slot', { ascending: true }),
        sb.from('user_domains').select('*').eq('user_id', cleanId).eq('is_equipped', true),
        sb.from('explorer_expeditions').select('pet_id, pet_type, locked_equip_ids, locked_domain_ids').eq('user_id', cleanId).eq('status', 'active').limit(1).maybeSingle(),
        sb.from('user_quanli_profiles').select('user_id, vacation_mode, locked_pet_wallet_lt, merchant_score, unlocked_merchant_titles, peak_active_rarity_key, peak_active_date').eq('user_id', cleanId).maybeSingle(),
        getActiveWishMultipliers(cleanId, { supabase: sb }).catch(() => null),
      ]);

      const isUserNotFound = Boolean(userErr && String(userErr.code || '').trim().toUpperCase() === 'PGRST116');
      const criticalDbErr = (userErr && !isUserNotFound)
        ? userErr
        : (petErr || equipErr || evoWepErr || rolesErr || domainsErr || null);
      if (criticalDbErr) {
        const dbUnavailableErr = new Error(`Database unavailable in getProfileData: ${criticalDbErr.message || 'DB_ERROR'}`);
        dbUnavailableErr.code = 'DATABASE_UNAVAILABLE';
        dbUnavailableErr.status = 503;
        throw dbUnavailableErr;
      }

      const busyEquipIds = new Set((Array.isArray(activeExp?.locked_equip_ids) ? activeExp.locked_equip_ids : []).map(String));
      const busyDomainIds = new Set((Array.isArray(activeExp?.locked_domain_ids) ? activeExp.locked_domain_ids : []).map(String));
      const evolvedItemById = new Map((evolvedWeaponRows || []).map((r) => [r.item_id, r]));
      const sigStageByItemId = new Map(
        (!sigStageRes?.error && Array.isArray(sigStageRes?.data) ? sigStageRes.data : [])
          .filter((r) => r && r.item_id && ((r.signature_stage !== undefined && r.signature_stage !== null) || (r.signature_refine !== undefined && r.signature_refine !== null)))
          .map((r) => [r.item_id, r]),
      );
      const phapTuongByPetId = new Map(
        (!phapTuongRes?.error && Array.isArray(phapTuongRes?.data) ? phapTuongRes.data : [])
          .filter((r) => r && r.pet_id !== undefined && r.pet_id !== null)
          .map((r) => [String(r.pet_id), r]),
      );

      if (!userErr && user) {
        // Lấy Clan nếu có
        let clanData = null;
        if (user.clan_id) {
          const { data: clan } = await sb
            .from('clans')
            .select('*')
            .eq('clan_id', user.clan_id)
            .single();
          if (clan) {
            clanData = {
              clan_id: clan.clan_id,
              clan_name: clan.clan_name,
              clan_tag: clan.clan_tag,
              clan_level: clan.clan_level,
              is_leader: clan.leader_id === user.user_id,
            };
          }
        }

        // Biên dịch Equipped Items từ view v_user_equipped_items (Weapon, Gem, Soul)
        const equipment = {
          weapon: null,
          gem: null,
          soul: null,
        };
        let bonusAtk = 0;
        let bonusDef = 0;
        let bonusSpd = 0;
        let bonusHp = 0;

        if (!equipErr && Array.isArray(equippedItems)) {
          for (const item of equippedItems) {
            // Guard: Chỉ ghi nhận các vật phẩm đang thực sự được trang bị vào slot (bỏ qua unequipped item hoặc đồ đang khóa khám phá /explorer)
            if (!item.slot) continue;
            if (busyEquipIds.has(String(item.item_id)) && Number(item.quantity || 1) <= 1) continue;
            const slotKey = String(item.slot).toLowerCase().trim();
            if (['weapon', 'gem', 'soul'].includes(slotKey)) {
              const itemGrade = normalizeEnchantGrade(item.enchant_grade || 'D');
              const itemMult = getEnchantMultiplier(itemGrade);
              const catEquip = EQUIPMENT_BY_ID[item.item_id] || null;
              const evolvedRow = evolvedItemById.get(item.item_id) || null;
              const sigStageRow = sigStageByItemId.get(item.item_id) || null;
              const isSigItem = Boolean(catEquip?.is_signature || item.is_signature || isSignatureRelicItem(item.item_id));
              const sigStage = isSigItem ? normalizeSignatureStage(item.signature_stage ?? sigStageRow?.signature_stage ?? 1) : 0;
              const sigRefine = isSigItem ? normalizeSignatureRefine(item.signature_refine ?? sigStageRow?.signature_refine ?? 1) : 0;
              const isVampireWearer = isVampirePetType(pet?.pet_type);
              const sigOffOwner = isSigItem && (isVampireWearer || Boolean(pet?.pet_type && isSignatureRelicOffOwner(item.item_id, pet.pet_type)));
              const isFuyumiOffOwner = sigOffOwner && Boolean(catEquip?.is_exclusive_fuyumi);
              const isAngelUniversalSig = !isVampireWearer && Boolean(catEquip?.is_angel_universal_relic || item.is_angel_universal_relic) && !Boolean(catEquip?.is_exclusive_fuyumi);
              const sigStats = isSigItem ? getSignatureRelicStageStats(catEquip || item, sigStage, sigOffOwner, sigRefine, pet?.pet_type) : null;
              const isEquipEvolved = !isSigItem && Boolean(item.is_evolved || item.isEvolved || evolvedRow?.is_evolved);
              const wEvo = isEquipEvolved ? (ALL_EQUIP_EVOLUTIONS[item.item_id] || null) : null;
              const wAtkMult = wEvo ? Number(wEvo.stat_mult?.atk || 1) : 1;
              const wDefMult = wEvo ? Number(wEvo.stat_mult?.def || 1) : 1;
              const wSpdMult = wEvo ? Number(wEvo.stat_mult?.spd || 1) : 1;
              const wHpMult = wEvo ? Number(wEvo.stat_mult?.hp || 1) : 1;
              const effAtk = isSigItem ? Math.round(sigStats.bonus_atk * itemMult) : Math.round((Number(item.bonus_atk) || 0) * wAtkMult * itemMult);
              const effDef = isSigItem ? Math.round(sigStats.bonus_def * itemMult) : Math.round((Number(item.bonus_def) || 0) * wDefMult * itemMult);
              const effSpd = isSigItem ? Math.round(sigStats.bonus_spd * itemMult) : Math.round((Number(item.bonus_spd) || 0) * wSpdMult * itemMult);
              const effHp = isSigItem ? Math.round(sigStats.bonus_hp * itemMult) : Math.round((Number(item.bonus_hp) || 0) * wHpMult * itemMult);
              const baseItemName = wEvo ? wEvo.evolved_name : (catEquip?.item_name || item.item_name);
              const sigOffOwnerDesc = isVampireWearer
                ? `${VAMPIRE_PHAP_BAO_DAMP_LABEL} Huyết Tộc đeo Pháp Bảo Cứu Cực hưởng đúng 70% chỉ số & HAX Bậc 1 (0% Set Pháp Bảo; Huyết Vực Cứu Cực giữ 100%).`
                : (isFuyumiOffOwner
                  ? `${SIGNATURE_OFF_OWNER_LABEL} Trấn Bảo độc quyền Cửu Vĩ Hồng Hồ — giữ 100% chỉ số Dạng 1 × Tinh Luyện, khóa HAX/Ultimate/Genesis/Set khi đeo khác chủ.`
                  : (isAngelUniversalSig
                    ? `${SIGNATURE_OFF_OWNER_LABEL} [Thiên Thần Vạn Tương] Đeo khác chủ nhân: hưởng 1.14× chỉ số Dạng 1 × Tinh Luyện và giữ 100% HAX Bậc 1 (2–3 món kích hoạt Set +8% SPD & +6% Toàn Chỉ Số; Dạng 2/3 & Ultimate/Genesis mở cho chủ nhân).`
                    : `${SIGNATURE_OFF_OWNER_LABEL} Đeo khác chủ nhân: giữ 100% chỉ số Dạng 1 × Tinh Luyện và nội tại HAX Bậc 1 (tắt Ultimate/Genesis/Set Chuyên Vũ).`));
              equipment[slotKey] = {
                item_id: item.item_id,
                item_name: isSigItem && isVampireWearer
                  ? `${baseItemName} ${VAMPIRE_PHAP_BAO_DAMP_LABEL}`
                  : (sigOffOwner ? `${baseItemName} ${SIGNATURE_OFF_OWNER_LABEL}` : baseItemName),
                item_type: item.item_type || catEquip?.item_type || slotKey,
                slot: slotKey,
                file: isSigItem ? getSignatureRelicAssetPath(item.item_id, sigStage) : (wEvo?.evo_image_file || catEquip?.file || item.file || null),
                rarity: isSigItem
                  ? (sigOffOwner ? `Cứu Cực (Bậc 1 • R${sigRefine})` : `Cứu Cực (Dạng ${sigStage} • R${sigRefine})`)
                  : (wEvo ? 'Tối Thượng Chân Thần' : item.rarity),
                rarity_key: isSigItem ? 'cuu_cuc' : (catEquip?.rarity_key || normalizeRarityKey(item.rarity)),
                display_rarity_key: isSigItem ? 'cuu_cuc' : (wEvo ? 'evolved_supreme' : undefined),
                element: catEquip?.element || item.element,
                is_evolved: isEquipEvolved,
                is_signature: isSigItem,
                is_angel_universal_relic: Boolean(catEquip?.is_angel_universal_relic || item.is_angel_universal_relic),
                signature_pet_type: catEquip?.signature_pet_type || null,
                signature_stage: isSigItem ? sigStage : undefined,
                signature_effective_stage: isSigItem ? (sigOffOwner ? 1 : sigStage) : undefined,
                signature_refine: isSigItem ? sigRefine : undefined,
                signature_off_owner: sigOffOwner,
                signature_vampire_damped: isSigItem && isVampireWearer,
                signature_dormant: false,
                signature_seal_label: isSigItem && isVampireWearer
                  ? VAMPIRE_PHAP_BAO_DAMP_LABEL
                  : (sigOffOwner ? SIGNATURE_OFF_OWNER_LABEL : null),
                signature_stats_applied: isSigItem,
                evolved_at: item.evolved_at || evolvedRow?.evolved_at || null,
                evo_stats_applied: Boolean(wEvo),
                enchant_grade: itemGrade,
                enchant_bonus_pct: getEnchantBonusPct(itemGrade),
                enchant_pity: Number(item.enchant_pity) || 0,
                enchant_applied: true,
                quantity: Number(item.quantity || 1),
                bonus_atk: effAtk,
                bonus_def: effDef,
                bonus_spd: effSpd,
                bonus_hp: effHp,
                bonus_crit: isSigItem
                  ? (isFuyumiOffOwner ? 0 : Number(sigStats?.bonus_crit || 0))
                  : (Number(catEquip?.bonus_crit ?? item.bonus_crit) || 0),
                hax_skill: isFuyumiOffOwner ? null : (catEquip?.hax_skill || item.hax_skill || null),
                hax_description: sigOffOwner
                  ? sigOffOwnerDesc
                  : (catEquip?.hax_description || item.hax_description || null),
                evo_hax_skill: wEvo?.hax_skill || null,
                evo_hax_description: wEvo?.hax_description || null,
                icon: item.icon || itemEmoji(item.item_id, slotKey === 'weapon' ? `${em('su_crossed_swords')}` : slotKey === 'gem' ? `${em('su_linhthach')}` : `${em('cuu_vi_hong_ho')}`, isEquipEvolved, sigStage),
              };
              bonusAtk += effAtk;
              bonusDef += effDef;
              bonusSpd += effSpd;
              bonusHp += effHp;
            }
          }
        }

        // Biên dịch Domain Loadout (Linh Vực / Thần Thức / Thần Cảnh) TRƯỚC petData để đồng bộ chỉ số Huyết Vực Cứu Cực với statsCompiler!
        const isBusyDomain = (row) => busyDomainIds.has(String(row?.entity_id)) && Number(row?.quantity || 1) <= 1;
        const availDomains = (equippedDomains || []).filter((d) => !isBusyDomain(d));
        const dRow = availDomains.find((d) => d.entity_kind === 'domain');
        const sRow = availDomains.find((d) => d.entity_kind === 'sense');
        const rRow = availDomains.find((d) => d.entity_kind === 'realm');
        const mergeDomainRow = (meta, row, kind) => {
          if (!meta) return null;
          const isSigDom = isVampireSignatureDomainItem(meta) || Boolean(row?.is_signature_domain);
          if (!isSigDom) {
            return {
              ...meta,
              quantity: Number(row?.quantity || 1),
            };
          }
          const domId = meta.domain_id || meta.sense_id || meta.realm_id || row?.entity_id || '';
          const rawStage = normalizeSignatureStage(row?.signature_stage || 1);
          const effRefine = normalizeSignatureRefine(row?.signature_refine || 1);
          const grade = normalizeEnchantGrade(row?.enchant_grade || 'D');
          const enchantMult = getEnchantMultiplier(grade);
          const isOffOwner = isVampireSignatureDomainOffOwner(domId || meta, pet?.pet_type || '');
          const effStage = isOffOwner ? 1 : rawStage;
          const stageStats = getSignatureRelicStageStats(meta, rawStage, isOffOwner, effRefine, pet?.pet_type || '');
          const effAtk = stageStats ? Math.round(stageStats.bonus_atk * enchantMult) : 0;
          const effDef = stageStats ? Math.round(stageStats.bonus_def * enchantMult) : 0;
          const effSpd = stageStats ? Math.round(stageStats.bonus_spd * enchantMult) : 0;
          const effHp = stageStats ? Math.round(stageStats.bonus_hp * enchantMult) : 0;
          const effCrit = stageStats ? Number(stageStats.bonus_crit || 0) : 0;
          return {
            ...meta,
            entity_kind: kind,
            quantity: Number(row?.quantity || 1),
            is_signature: true,
            is_signature_domain: true,
            isCuuCucDomain: true,
            rarity: 'Cứu Cực',
            rarity_key: 'cuu_cuc',
            display_rarity_key: 'cuu_cuc',
            signature_stage: rawStage,
            signature_effective_stage: effStage,
            signature_refine: effRefine,
            signature_off_owner: isOffOwner,
            enchant_grade: grade,
            enchant_applied: true,
            file: getSignatureRelicAssetPath(domId, rawStage) || meta.file || null,
            bonus_atk: effAtk,
            bonus_def: effDef,
            bonus_spd: effSpd,
            bonus_hp: effHp,
            bonus_crit: effCrit,
          };
        };
        const domainLoadout = {
          domain: dRow?.entity_id
            ? mergeDomainRow(DOMAIN_BY_ID[dRow.entity_id], dRow, 'domain')
            : (cleanId === FUYUMI_USER_ID && !busyDomainIds.has('domain_fuyumi_cuu_vi_hong_mong') ? (DOMAIN_BY_ID.domain_fuyumi_cuu_vi_hong_mong || null) : null),
          sense: sRow?.entity_id
            ? mergeDomainRow(DIVINE_SENSE_BY_ID[sRow.entity_id], sRow, 'sense')
            : (cleanId === FUYUMI_USER_ID && !busyDomainIds.has('sense_fuyumi_thai_thuong_hong_ho') ? (DIVINE_SENSE_BY_ID.sense_fuyumi_thai_thuong_hong_ho || null) : null),
          realm: rRow?.entity_id
            ? mergeDomainRow(DIVINE_REALM_BY_ID[rRow.entity_id], rRow, 'realm')
            : (cleanId === FUYUMI_USER_ID && !busyDomainIds.has('realm_fuyumi_van_co_tuyet_diet') ? (DIVINE_REALM_BY_ID.realm_fuyumi_van_co_tuyet_diet || null) : null),
        };
        for (const domPiece of [domainLoadout.domain, domainLoadout.sense, domainLoadout.realm]) {
          if (!domPiece || !domPiece.is_signature_domain) continue;
          bonusAtk += Number(domPiece.bonus_atk) || 0;
          bonusDef += Number(domPiece.bonus_def) || 0;
          bonusSpd += Number(domPiece.bonus_spd) || 0;
          bonusHp += Number(domPiece.bonus_hp) || 0;
        }

        // Ghép married data & Buff Tiên Lữ
        let marriedData = null;
        if (user.marry_user_id) {
          const mBuffs = computeMarriageBuffs(user.marry_ring_id || 'ring_common', user.marry_date);
          marriedData = {
            user_id: user.marry_user_id,
            username: user.marry_username || `ID: ${user.marry_user_id}`,
            date: user.marry_date,
            date_formatted: mBuffs.date_formatted,
            ring_id: mBuffs.ring_id,
            ring_name: mBuffs.ring_name,
            ring_rarity: mBuffs.ring_rarity,
            days: mBuffs.married_days,
            streak_tier: mBuffs.streak_tier,
            exp_bonus_pct: mBuffs.total_exp_bonus_pct,
            power_bonus_pct: mBuffs.total_power_bonus_pct,
            is_anniversary_day: mBuffs.is_anniversary_day,
          };
        }

        const couplePowerPct = marriedData?.power_bonus_pct || 0;
        let rawTotalPower = 0;
        let petData = null;
        if (pet) {
          const catalogPet = PET_BY_TYPE[pet.pet_type] || null;
          const petGrade = normalizeEnchantGrade(pet.enchant_grade || 'D');
          const petMult = getEnchantMultiplier(petGrade);
          const rawBaseAtk = Number(pet.atk) || 0;
          const rawBaseDef = Number(pet.def) || 0;
          const rawBaseSpd = Number(pet.spd) || 0;
          const baseAtk = Math.round(rawBaseAtk * petMult);
          const baseDef = Math.round(rawBaseDef * petMult);
          const baseSpd = Math.round(rawBaseSpd * petMult);
          const finalAtk = baseAtk + bonusAtk;
          const finalDef = baseDef + bonusDef;
          const finalSpd = baseSpd + bonusSpd;
          const petLvl = Number(pet.level) || 1;
          const computedBasePower = baseAtk * 3 + baseDef * 2 + baseSpd * 2 + petLvl * 50;
          const basePower = pet.pet_type === 'cuu_vi_hong_ho' && Number(pet.power_score) > computedBasePower
            ? Math.round(Number(pet.power_score) * petMult)
            : computedBasePower;
          const bonusPower = (bonusAtk * 3) + (bonusDef * 2) + (bonusSpd * 2) + Math.floor(bonusHp * 0.5);
          rawTotalPower = basePower + bonusPower;
          const couplePowerBonus = couplePowerPct > 0 ? Math.round(rawTotalPower * (couplePowerPct / 100)) : 0;

          const petIsEvolved = Boolean(pet.is_evolved);
          const petIsHonNguyen = Boolean(pet.is_hon_nguyen || pet.isHonNguyen);
          const evoMeta = pet.pet_type === 'cuu_vi_hong_ho'
            ? FUYUMI_SUPREME_EVOLUTION
            : (petIsEvolved ? (ALL_PET_EVOLUTIONS[pet.pet_type] || null) : null);
          const hnMeta = petIsHonNguyen ? (ALL_V20_HON_NGUYEN_BY_PET[pet.pet_type] || null) : null;
          const ultDef = evoMeta?.ultimate
            ? (petIsHonNguyen ? upgradeHonNguyenUltimateDef(evoMeta.ultimate) : evoMeta.ultimate)
            : null;
          petData = {
            name: petIsHonNguyen && hnMeta ? hnMeta.hon_nguyen_name : pet.pet_name,
            type: pet.pet_type,
            pet_type: pet.pet_type,
            is_vampire: isVampirePetType(pet.pet_type),
            is_evolved: petIsEvolved,
            evolved_at: pet.evolved_at || null,
            is_hon_nguyen: petIsHonNguyen,
            hon_nguyen_at: pet.hon_nguyen_at || null,
            hon_nguyen_tier: Number(pet.hon_nguyen_tier || 0),
            pet_image_file: petIsHonNguyen && hnMeta?.hn_image_file
              ? hnMeta.hn_image_file
              : (pet.pet_type === 'cuu_vi_hong_ho'
                ? (petIsEvolved && evoMeta?.evo_image_file
                  ? evoMeta.evo_image_file
                  : (catalogPet?.image_file || 'pets/cuu_vi_hong_ho_transparent.png'))
                : (evoMeta?.evo_image_file || catalogPet?.image_file || null)),
            ultimate: ultDef,
            display_rarity_key: resolveEntityDisplayRarityKey(catalogPet || pet, petIsEvolved, petIsHonNguyen),
            rarity: petIsHonNguyen
              ? 'Tối Thượng Hồn Nguyên'
              : (petIsEvolved && pet.pet_type !== 'cuu_vi_hong_ho'
                ? 'Tối Thượng Chân Thần'
                : formatRarityLabel(pet.pet_rarity || catalogPet?.rarity || 'Phàm Phẩm')),
            element: pet.element || catalogPet?.element || 'Thổ',
            enchant_grade: petGrade,
            enchant_bonus_pct: getEnchantBonusPct(petGrade),
            enchant_pity: Number(pet.enchant_pity) || 0,
            enchant_applied: true,
            hax_skill: catalogPet?.hax_skill || pet.hax_skill || null,
            hax_desc: catalogPet?.hax_description || pet.hax_description || null,
            level: petLvl,
            star: Number(pet.star) || 1,
            atk: finalAtk,
            def: finalDef,
            spd: finalSpd,
            power: rawTotalPower + couplePowerBonus,
            couple_power_bonus_pct: couplePowerPct,
            base_atk: baseAtk,
            base_def: baseDef,
            base_spd: baseSpd,
            bonus_atk: bonusAtk,
            bonus_def: bonusDef,
            bonus_spd: bonusSpd,
            bonus_hp: bonusHp,
            discontent: Number(pet.discontent || 0),
            wallet_lt: Number(pet.wallet_lt || 0),
            equipment,
            icon: petEmoji(pet.pet_type, catalogPet?.icon || pet.icon || em('su_pet_paw'), petIsEvolved, petIsHonNguyen),
          };
        } else if (cleanId !== FUYUMI_USER_ID) {
          // Mọi tu sĩ chưa có pet active đều mặc định xuất trận với Pet Phàm Phẩm khởi đầu
          petData = createStarterPetObject();
          petData.equipment = equipment;
          rawTotalPower = Number(petData.power) || 0;
        }

        // Lọc bỏ role thuê tạm đã hết hạn và slot vượt quá maxSlots (khi tụt cảnh giới)
        const nowDate = new Date();
        const userLvlNum = Number(user.level) || 1;
        const maxSlots = getMaxRoleSlotsByLevel(userLvlNum);
        const validRoles = (roles || []).filter((r) => {
          if (r.equipped_slot !== null && r.equipped_slot !== undefined && Number(r.equipped_slot) > maxSlots) {
            return false;
          }
          return r.is_permanent || !r.expires_at || new Date(r.expires_at) > nowDate;
        });
        const equippedRoles = validRoles.map(r => {
          const catalogRole = ROLE_BY_ID[String(r.role_id || '')];
          return {
            slot: r.equipped_slot,
            role_id: r.role_id,
            name: catalogRole?.name || r.role_name,
            perk: catalogRole?.perk || getRolePerkByName(r.role_name, r.role_id) || r.role_perk,
            rarity: catalogRole?.rarity_key || (r.is_permanent ? 'mythic' : 'rare'),
          };
        });

        const roleBuffs = computeRoleBuffTotalsFromList(validRoles.map((r) => r.role_id), userLvlNum);
        const bondState = pet ? computeBondTierState(pet) : null;
        const bondBuffs = pet ? computeBondBuffsForTier(bondState.tier, pet) : null;
        const bondPowerPct = Number(bondBuffs?.petPowerPct || 0);
        if (petData) {
          const activePhapTuong = pet?.pet_id !== undefined && pet?.pet_id !== null
            ? (phapTuongByPetId.get(String(pet.pet_id)) || null)
            : null;
          if (activePhapTuong) {
            petData.phap_tuong = activePhapTuong;
          }
          petData.affection_points = bondState?.points || 0;
          petData.affection_tier = bondState?.tier || 0;
          petData.affection_max_tier = bondState?.maxTier || 3;
          petData.affection_label = bondState?.tierLabel || 'Xa Lạ';
          petData.bond_power_bonus_pct = bondPowerPct;
          if (roleBuffs.petPowerBonusPct > 0 || bondPowerPct > 0) {
            petData.role_power_bonus_pct = roleBuffs.petPowerBonusPct;
            petData.power = Math.round(rawTotalPower * (1 + (couplePowerPct + roleBuffs.petPowerBonusPct + bondPowerPct) / 100));
          }
          const shieldD = userLvlNum < NEWBIE_SHIELD_MAX_LEVEL;
          const effD = shieldD ? Math.min(NEWBIE_SHIELD_CAP_DISCONTENT, Number(petData.discontent || 0)) : Math.min(100, Math.max(0, Number(petData.discontent || 0)));
          const frozenD = pet?.status === 'exploring' || pet?.status === 'injured' || Boolean(quanliProfile?.vacation_mode);
          let discPenPct = 0;
          if (!frozenD) {
            for (const tier of DISCONTENT_PENALTY_THRESHOLDS) {
              if (effD >= tier.minDiscontent) { discPenPct = tier.penaltyPct; break; }
            }
          }
          petData.base_power = petData.power;
          petData.discontent = effD;
          petData.discontent_penalty_pct = discPenPct;
        }

        baseProfile = {
          user_id: user.user_id,
          username: user.username,
          discriminator: user.discriminator || '0',
          avatar_url: user.avatar_url,
          avatar_frame: user.avatar_frame,
          background_url: user.background_url,
          bio: user.bio,
          custom_title: user.custom_title || wishInfo?.equippedTitleLabel || null,
          wish_title: wishInfo?.equippedTitleMeta || null,
          wish_buffs: wishInfo || null,
          wish_summary_text: formatWishProfileLines(wishInfo || {}).join('\n'),
          realm: getRealmByLevel(userLvlNum),
          level: userLvlNum,
          exp: Number(user.exp) || 0,
          next_level_exp: getExpForNextLevel(userLvlNum),
          linh_thach: Number(user.linh_thach) || 0,
          red_gold_crystals: Number(user.red_gold_crystals) || 0,
          farm_slots_unlocked: Number(user.farm_slots_unlocked) || 4,
          farm_essence: Number(user.farm_essence) || 0,
          max_role_slots: Number(user.max_role_slots) || 1,
          streak: Number(user.streak) || 0,
          marry_ring_id: marriedData?.ring_id || user.marry_ring_id || null,
          clan: clanData,
          married: marriedData,
          pet: petData,
          quanli_profile: quanliProfile || { vacation_mode: false },
          equipped_roles: equippedRoles,
          role_pet_power_bonus_pct: roleBuffs.petPowerBonusPct,
          pet_bond_power_bonus_pct: bondPowerPct,
          pet_bond_buffs: bondBuffs,
          role_buffs: roleBuffs,
          domain_loadout: domainLoadout,
        };
      }
    } catch (e) {
      if (e?.status === 503 || e?.code === 'DATABASE_UNAVAILABLE') {
        throw e;
      }
      console.warn(`[ProfileService] Supabase query failed for user ${cleanId}:`, e.message);
      const dbUnavailableErr = new Error(`Database unavailable in getProfileData: ${e?.message || 'DB_ERROR'}`);
      dbUnavailableErr.code = 'DATABASE_UNAVAILABLE';
      dbUnavailableErr.status = 503;
      throw dbUnavailableErr;
    }
  }

  // 2. Fallback nếu không có Supabase hoặc chưa tạo user trong DB
  const isMockUser = !baseProfile;
  if (!baseProfile) {
    if (cleanId === '757091869183311872') {
      baseProfile = getFuyumiProfileMock();
    } else {
      baseProfile = getDefaultUserMock(cleanId);
    }
  }

  // 3. Áp dụng các giá trị ghi đè (từ query params như username, avatar, v.v.)
  baseProfile.set_bonus = evaluateSetBonus({
    pet: baseProfile.pet
      ? {
          pet_type: baseProfile.pet.pet_type || baseProfile.pet.type,
          element: baseProfile.pet.element,
          rarity_key: PET_BY_TYPE[baseProfile.pet.pet_type || baseProfile.pet.type]?.rarity_key || baseProfile.pet.rarity_key || 'common',
        }
      : null,
    equipment: baseProfile.pet?.equipment || {},
    domainLoadout: baseProfile.domain_loadout || {},
  });

  baseProfile.signature_set_bonus = evaluateSignatureSetBonus({
    pet: baseProfile.pet || null,
    equipment: baseProfile.pet?.equipment || {},
    domainLoadout: baseProfile.domain_loadout || {},
  });

  if (baseProfile.pet) {
    baseProfile.pet.power_before_set_bonus = Number(baseProfile.pet.power) || 0;
    baseProfile.pet.set_bonus_pct = Number(baseProfile.set_bonus?.statBonusPct) || 0;
    baseProfile.pet.signature_set_bonus_pct = Number(baseProfile.signature_set_bonus?.statBonusPct) || 0;
    baseProfile.pet.signature_bond_resonance_pct = Number(baseProfile.signature_set_bonus?.bondResonancePct) || 0;
    baseProfile.pet.set_bonus_applied = true;
    let scaledPower = baseProfile.pet.power_before_set_bonus;
    if (baseProfile.pet.set_bonus_pct > 0) {
      scaledPower = Math.round(scaledPower * (1 + baseProfile.pet.set_bonus_pct / 100));
    }
    if (baseProfile.pet.signature_set_bonus_pct > 0) {
      scaledPower = Math.round(scaledPower * (1 + baseProfile.pet.signature_set_bonus_pct / 100));
    }
    if (baseProfile.pet.signature_bond_resonance_pct > 0) {
      scaledPower = Math.round(scaledPower * (1 + baseProfile.pet.signature_bond_resonance_pct / 100));
    }
    baseProfile.pet.power = scaledPower;
    baseProfile.pet.base_power = baseProfile.pet.power;
  }

  const isGenericPlaceholderName = (s) => /^(?:Tu\s*Sĩ\s*#|TuSi_|undefined$|null$)/i.test(String(s || '').trim());
  const explicitName = pickCleanDisplayValue(overrides.username);
  const fallbackDisplayName = overrides.is_fallback_user !== false
    ? pickCleanDisplayValue(overrides.fallback_name)
    : null;

  const canPersistOverrides = overrides.allow_db_persist === true;

  if (explicitName) {
    if (canPersistOverrides && explicitName !== baseProfile.username && !isGenericPlaceholderName(explicitName) && !isMockUser && sb && cleanId !== FUYUMI_USER_ID) {
      Promise.resolve(
        sb
          .from('users')
          .update({ username: explicitName.slice(0, 100), updated_at: new Date().toISOString() })
          .eq('user_id', cleanId),
      ).catch(() => {});
    }
    baseProfile.username = explicitName;
  } else if (fallbackDisplayName && !isGenericPlaceholderName(fallbackDisplayName)) {
    if (cleanId !== FUYUMI_USER_ID || isMockUser || !baseProfile.username) {
      if (canPersistOverrides && fallbackDisplayName !== baseProfile.username && !isMockUser && sb && cleanId !== FUYUMI_USER_ID) {
        Promise.resolve(
          sb
            .from('users')
            .update({ username: fallbackDisplayName.slice(0, 100), updated_at: new Date().toISOString() })
            .eq('user_id', cleanId),
        ).catch(() => {});
      }
      baseProfile.username = fallbackDisplayName;
    }
  } else if (fallbackDisplayName && (isMockUser || !baseProfile.username || baseProfile.username.startsWith('Tu Sĩ '))) {
    baseProfile.username = fallbackDisplayName;
  }

  const explicitAvatar = pickCleanDisplayValue(overrides.avatar || overrides.avatar_url);
  const fallbackAvatar = overrides.is_fallback_user ? isValidLiveRemoteAvatarUrl(overrides.fallback_avatar, cleanId) : null;

  if (explicitAvatar) {
    baseProfile.avatar_url = explicitAvatar;
  } else if (fallbackAvatar) {
    if (canPersistOverrides && fallbackAvatar !== baseProfile.avatar_url && !isMockUser && sb) {
      Promise.resolve(
        sb
          .from('users')
          .update({ avatar_url: fallbackAvatar, updated_at: new Date().toISOString() })
          .eq('user_id', cleanId),
      ).catch(() => {});
    }
    baseProfile.avatar_url = fallbackAvatar;
  } else if (overrides.fallback_avatar && overrides.is_fallback_user) {
    if (isMockUser || !baseProfile.avatar_url || baseProfile.avatar_url === 'assets/default_avatar.png') {
      baseProfile.avatar_url = overrides.fallback_avatar;
    }
  }

  if (overrides.custom_title || overrides.title) baseProfile.custom_title = overrides.custom_title || overrides.title;
  if (overrides.background_url || overrides.bg) baseProfile.background_url = overrides.background_url || overrides.bg;

  return baseProfile;
}
