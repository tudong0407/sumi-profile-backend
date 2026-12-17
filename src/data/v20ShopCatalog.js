/**
 * src/data/v20ShopCatalog.js
 * Danh mục chuẩn Hệ Sinh Thái /quanli — Phố Thương Mại Tiên Giới (Ver 2.0):
 * - 12 Quán Thương Mại + Ma trận 4 Mùa (7 ngày/mùa, xoay 00:00 Thứ Hai UTC+7 đồng bộ getVnWeekKey)
 * - 5 Hạng Quán Server NPC Spawn (Hạng I..V, tổng xác suất strictly = 100.0%)
 * - 11 Chủng Loài (species_tag) phủ kín 231/231 Linh Thú (0 orphan)
 * - Bảng ghi đè khẩu vị cá nhân cho toàn bộ 31 Thú Nhân / Hồn Nguyên (#0..#30)
 * - Bảng Ngân Sách 7 tầng + Thú Nhân (+25%) nén r_cp trong [0, 1]
 * - 4 Ô Quán, 3 Trục Nâng Cấp trực giao (Lv.1..10), Tiếp Tế 24h, 5 Quà Mang Về, Sổ Khách Quý & Danh Hiệu Thương Hội
 * Tuyệt đối KHÔNG sửa V13_PET_HAX / fastSimKernel và KHÔNG dùng emoji Unicode Windows.
 */

import { PET_CATALOG, PET_BY_TYPE } from './catalog.js';
import { V20_MERCHANT_AVATAR_FRAMES } from './v18BondFrameCatalog.js';
import { V30_GEN2_SPECIES_MAP, V30_GEN2_TASTE_PROFILES } from './v30Gen2PetsCatalog.js';
import { V30_VAMPIRE_SPECIES_MAP, V30_VAMPIRE_TASTE_PROFILES } from './v30VampireCatalog.js';
import { getRuntimeConfig } from '../services/runtimeConfigService.js';

export const SPECIES_TAGS_11 = [
  'fox',
  'dragon',
  'phoenix_bird',
  'tiger_lion',
  'feline_rabbit',
  'wolf_hound',
  'qilin_herbivore',
  'aquatic_turtle',
  'serpent',
  'flora_insect',
  'titan_ape_bear',
];

export const SPECIES_LABELS_VI = {
  fox: 'Hồ Tộc',
  dragon: 'Long Tộc',
  phoenix_bird: 'Phượng • Linh Điểu',
  tiger_lion: 'Hổ • Sư • Báo',
  feline_rabbit: 'Miêu • Thỏ',
  wolf_hound: 'Lang • Khuyển',
  qilin_herbivore: 'Kỳ Lân • Linh Lộc',
  aquatic_turtle: 'Thủy Tộc • Huyền Quy',
  serpent: 'Huyền Xà',
  flora_insect: 'Hoa Linh • Tinh Điệp',
  titan_ape_bear: 'Cự Viên • Thái Sơn Hùng',
};

/**
 * Phân loại tường minh toàn bộ các trường hợp đặc biệt / Hán Việt dễ trùng chữ
 * (Ngao / Kình / Lý Ngư / Điêu / Yến / Nga / Thiền / Thao / Trạch / Ngưu / Giác / Kemonomimi)
 * để đảm bảo 231/231 Pet đều có species_tag chính xác tuyệt đối, 0 orphan.
 */
export const EXPLICIT_SPECIES_BY_PET_TYPE = {
  // Titan / Rock Beasts
  hoa_thach_nham_nham: 'titan_ape_bear',
  thao_moc_linh_vien: 'titan_ape_bear',
  thien_loi_thach_vien: 'titan_ape_bear',
  thach_hoang_cu_linh: 'titan_ape_bear',
  u_linh_kiem_ma: 'titan_ape_bear',
  vu_tru_khong_lo: 'titan_ape_bear',
  hau_tho_tran_nhac_hung: 'titan_ape_bear',
  huyen_hoang_thach_su: 'tiger_lion',
  son_nhac_thach_hung: 'titan_ape_bear',

  // Aquatic / Turtle / Koi / Whale / Ngao
  thuy_tinh_huyen_ngao: 'aquatic_turtle',
  huyen_thien_vo_cuc_ngao: 'aquatic_turtle',
  bac_hai_huyen_vu_de: 'aquatic_turtle',
  hau_tho_tran_nhac_quy: 'aquatic_turtle',
  huyen_vu_linh_quy: 'aquatic_turtle',
  xich_thach_tieu_quy: 'aquatic_turtle',
  tu_vi_huyen_quy: 'aquatic_turtle',
  hai_duong_tien_ngu: 'aquatic_turtle',
  thanh_bang_hai_hoang: 'aquatic_turtle',
  hong_lien_cam_ly_tien: 'aquatic_turtle',
  u_lam_hai_mau_co: 'aquatic_turtle',
  cuu_tran_ngoc_quy_co: 'aquatic_turtle',
  ngan_ha_tinh_kinh_co: 'aquatic_turtle',

  // Qilin / Deer / Sheep / Ox / Bai Ze / Horned Herbivore
  thanh_truc_tien_loc: 'qilin_herbivore',
  thiet_giap_xich_giac: 'qilin_herbivore',
  kim_giap_tue_lan: 'qilin_herbivore',
  tu_kim_bach_trach: 'qilin_herbivore',
  han_bang_ky_lan: 'qilin_herbivore',
  quang_minh_thanh_thu: 'qilin_herbivore',
  hoang_thien_ky_lan: 'qilin_herbivore',
  bach_ngoc_ky_lan: 'qilin_herbivore',
  van_nhac_than_ngu: 'qilin_herbivore',
  tinh_van_cuu_loc: 'qilin_herbivore',
  xich_diem_ky_lan: 'qilin_herbivore',
  thai_at_than_trach: 'qilin_herbivore',
  thai_cuc_thanh_quang_thu: 'qilin_herbivore',
  hoang_thien_ban_co_lan: 'qilin_herbivore',
  thai_bach_thien_kiem_lan: 'qilin_herbivore',
  nhat_nguyet_thien_ma_de: 'qilin_herbivore',
  van_hoa_linh_loc_vuong: 'qilin_herbivore',
  van_hoa_linh_loc_co: 'qilin_herbivore',
  hoang_thien_ky_lan_quan: 'qilin_herbivore',
  xuan_lam_thanh_loc: 'qilin_herbivore',
  hoang_ngoc_ky_lan: 'qilin_herbivore',
  cuu_sac_linh_duong_co: 'qilin_herbivore',

  // Serpent
  cuu_u_huyen_xoa: 'serpent',
  thien_dang_moc_xa: 'serpent',
  hu_vo_ngan_xa: 'serpent',
  tuyet_da_ngan_xa_co: 'serpent',

  // Dragon (giao long, thanh long, hoa long, long nu)
  xich_xa_hoa_long: 'dragon',
  thanh_long_au_xa: 'dragon',
  dia_long_nham_vuong: 'dragon',
  thanh_de_moc_long: 'dragon',
  huyen_bang_thuy_long: 'dragon',
  cuu_tieu_kim_long: 'dragon',
  hon_nguyen_thanh_long: 'dragon',
  loi_kiet_thien_long: 'dragon',
  van_moc_xuan_long: 'dragon',
  hon_don_chi_to_long: 'dragon',
  thanh_de_van_co_long: 'dragon',
  xich_diem_chuc_long_vuong: 'dragon',
  huyen_minh_co_long_vuong: 'dragon',
  tinh_ha_hu_khong_long: 'dragon',
  tu_tieu_thien_loi_long: 'dragon',
  thuong_hai_long_nu: 'dragon',
  lam_hai_giao_long: 'dragon',
  kim_sa_dia_long: 'dragon',
  cuu_thien_long_phuong_co: 'dragon',

  // Wolf / Hound / Taotie
  viem_nguc_khuyen: 'wolf_hound',
  u_minh_lang_vuong: 'wolf_hound',
  tinh_khong_da_thao: 'wolf_hound',
  u_do_ma_lang: 'wolf_hound',
  cuu_u_do_than_diem_lang: 'wolf_hound',
  huyet_nguyet_thien_lang_nu: 'wolf_hound',
  cuong_loi_chi_lang: 'wolf_hound',
  huyet_nguyet_u_lang: 'wolf_hound',

  // Tiger / Lion / Leopard / Suanni
  bach_kim_ho_tu: 'tiger_lion',
  hoang_tho_thach_su: 'tiger_lion',
  kim_van_linh_bao: 'tiger_lion',
  huyet_sat_kiem_ho: 'tiger_lion',
  thai_co_bach_ho: 'tiger_lion',
  tu_tieu_loi_su: 'tiger_lion',
  hoang_tuyen_minh_ho: 'tiger_lion',
  kim_quang_toan_nghe: 'tiger_lion',
  thai_duong_than_su: 'tiger_lion',
  van_kiem_de_ton_ho: 'tiger_lion',
  bach_de_kiem_ho_quan: 'tiger_lion',
  bach_ngoc_kiem_ho: 'tiger_lion',
  thien_cuong_kim_bao: 'tiger_lion',
  viem_vuong_hoa_su: 'tiger_lion',
  thanh_loi_linh_bao: 'tiger_lion',
  thanh_huy_thien_su: 'tiger_lion',
  han_kim_tuyet_bao_co: 'tiger_lion',

  // Feline / Rabbit
  nguyet_anh_thao_tho: 'feline_rabbit',
  u_linh_tieu_mieu: 'feline_rabbit',
  linh_mieu_hoa_tien: 'feline_rabbit',
  thai_am_ngoc_tho: 'feline_rabbit',
  thai_am_ngoc_tho_tien: 'feline_rabbit',
  tinh_ha_nguyet_mieu_co: 'feline_rabbit',
  kim_quang_linh_tho: 'feline_rabbit',
  da_anh_linh_mieu: 'feline_rabbit',
  tinh_linh_nguyet_mieu: 'feline_rabbit',

  // Flora / Insect (Butterfly / Moth / Cicada / Firefly / Lotus)
  man_da_la_linh_thu: 'flora_insect',
  u_lam_linh_diep: 'flora_insect',
  vo_cuc_nguyet_anh_diep: 'flora_insect',
  lac_anh_dao_linh_tien: 'flora_insect',
  xich_tieu_huynh_hoa_co: 'flora_insect',
  thien_am_loi_thien_co: 'flora_insect',
  thien_quang_huyen_diep_tien: 'flora_insect',
  luu_ly_tinh_nga_co: 'flora_insect',
  hong_mong_dao_lien_co: 'flora_insect',

  // Fox
  hoa_linh_tieu_ho: 'fox',
  bang_tuyet_ho: 'fox',
  hoa_diem_ho: 'fox',
  minh_gioi_u_ho: 'fox',
  loi_dinh_kim_ho: 'fox',
  nguyet_than_cuu_vy_bach: 'fox',
  linh_ho_tieu_bach: 'fox',
  thien_co_ngoc_ho: 'fox',
  quang_linh_cuu_ho: 'fox',
  xich_nguyet_tue_ho: 'fox',
  thoi_khong_than_tinh_ho: 'fox',
  cuu_thien_loi_de_ho: 'fox',
  thai_so_van_tuong_ho: 'fox',
  u_minh_man_chau_ho: 'fox',
  hong_mong_cuu_vy_tien: 'fox',
  tu_tieu_loi_ho_quan: 'fox',
  bich_ngoc_linh_ho: 'fox',
  bang_tam_tuyet_ho: 'fox',
  xich_hoa_linh_ho: 'fox',
  loi_van_thien_ho: 'fox',
  minh_diep_huyen_ho: 'fox',
  khong_gian_thien_ho: 'fox',
  cuu_vi_hong_ho: 'fox',

  // Phoenix / Bird / Crane / Eagle / Crow / Swan / Peacock / Swallow
  phong_vu_tieu_tuoc: 'phoenix_bird',
  tu_dien_linh_ung: 'phoenix_bird',
  bach_ngoc_thien_nga: 'phoenix_bird',
  huyet_nguyet_linh_dieu: 'phoenix_bird',
  kim_si_dieu_hoang: 'phoenix_bird',
  cuu_thien_loi_phuong: 'phoenix_bird',
  chu_tuoc_au_dieu: 'phoenix_bird',
  thai_duong_kim_o: 'phoenix_bird',
  thanh_lam_tieu_dieu: 'phoenix_bird',
  hac_diem_linh_nha: 'phoenix_bird',
  huyen_minh_cuu_phuong: 'phoenix_bird',
  loi_than_cuu_ung: 'phoenix_bird',
  thuy_vu_thanh_phuong: 'phoenix_bird',
  thien_khong_kim_dieu: 'phoenix_bird',
  moc_hoang_than_tuoc: 'phoenix_bird',
  tinh_tu_thien_nga: 'phoenix_bird',
  thai_so_cuu_phuong_hoang: 'phoenix_bird',
  hong_mong_nguyen_phuong: 'phoenix_bird',
  phan_thien_kim_o_de: 'phoenix_bird',
  bach_de_tru_tien_ung: 'phoenix_bird',
  thuong_hai_bang_phuong: 'phoenix_bird',
  cuu_tieu_thanh_loan: 'phoenix_bird',
  vinh_da_huyet_nha_hoang: 'phoenix_bird',
  thai_at_co_moc_phuong: 'phoenix_bird',
  loi_hoang_kim_dieu: 'phoenix_bird',
  xich_diem_phuong_hoang_co: 'phoenix_bird',
  kim_linh_kiem_dieu: 'phoenix_bird',
  linh_kim_phuong_vu: 'phoenix_bird',
  ngoc_lo_linh_hac: 'phoenix_bird',
  chu_diem_thien_dieu: 'phoenix_bird',
  tu_dien_cuu_ung: 'phoenix_bird',
  thien_quang_bach_hac: 'phoenix_bird',
  ngan_ha_linh_yen: 'phoenix_bird',
  linh_tieu_ngan_hac_co: 'phoenix_bird',
  luc_anh_khong_tuoc_co: 'phoenix_bird',
  xich_nhat_kim_o_nu: 'phoenix_bird',
  kinh_loi_tu_yen_co: 'phoenix_bird',
  dao_tri_bach_nga_co: 'phoenix_bird',
  da_uyen_huyen_nha_co: 'phoenix_bird',
  // Ver 2.6 — 5 Nữ Thú Nhân Mới + 5 Nữ Hoàng Elf Phản Anh Hùng
  kim_si_dai_bang_co: 'phoenix_bird',
  thai_at_bach_trach_co: 'qilin_herbivore',
  thuong_minh_giao_nhan_co: 'aquatic_turtle',
  xich_viem_thien_su_nu: 'tiger_lion',
  hoang_sa_linh_mieu_co: 'feline_rabbit',
  vinh_da_huyet_tinh_elf: 'flora_insect',
  hu_vo_doan_tuyet_elf: 'flora_insect',
  tu_nguc_phan_quyet_elf: 'flora_insect',
  thai_thuc_doa_quang_elf: 'flora_insect',
  hoang_tuyen_bi_ngan_elf: 'flora_insect',
  // Ver 2.7 — 20 Linh Thú Tối Thượng Mới + 5 Kemo + 3 Elf + 5 Thiên Thần (Angel)
  thai_cuc_kim_tiem: 'aquatic_turtle',
  bach_luyen_kiem_duong: 'qilin_herbivore',
  thanh_long_van_moc: 'dragon',
  ngoc_diep_linh_tuan: 'qilin_herbivore',
  huyen_hai_giao_long: 'dragon',
  huyen_suong_tuyet_cau: 'wolf_hound',
  xich_huyet_tam_tuc_o: 'phoenix_bird',
  phan_thien_diem_ky_lan: 'qilin_herbivore',
  con_lon_huyen_qui: 'aquatic_turtle',
  hau_tho_kim_su_vuong: 'tiger_lion',
  tu_dien_loi_ung_vuong: 'phoenix_bird',
  cuu_thien_loi_giao: 'dragon',
  nhat_nguyet_thien_hac: 'phoenix_bird',
  thanh_quang_bach_ma: 'qilin_herbivore',
  u_minh_huyen_bao: 'tiger_lion',
  da_sat_minh_vuong_lang: 'wolf_hound',
  hu_khong_tinh_kinh: 'aquatic_turtle',
  thoi_khong_huyen_diep: 'flora_insect',
  hon_nguyen_thai_to_xa: 'serpent',
  van_co_tinh_ha_phuong: 'phoenix_bird',
  ngoc_ho_tien_co: 'fox',
  huyen_ung_nu_de: 'phoenix_bird',
  bich_loc_thanh_nu: 'qilin_herbivore',
  xich_long_nu_vuong: 'dragon',
  ngan_lang_vuong_co: 'wolf_hound',
  han_suong_elf: 'flora_insect',
  tram_nguyet_elf: 'flora_insect',
  tinh_hai_elf: 'flora_insect',
  thanh_linh_angel: 'phoenix_bird',
  loi_phat_angel: 'phoenix_bird',
  doa_lac_angel: 'phoenix_bird',
  thanh_thu_angel: 'phoenix_bird',
  tinh_khong_angel: 'phoenix_bird',
  // Ver 3.0 — 15 Linh Thú Nhân Hình Gen-2 (5 Angel + 5 Elf + 5 Thú Nhân)
  ...V30_GEN2_SPECIES_MAP,
  // Ver 3.0 — 5 Linh Thú Tộc Vampire Mắt Đỏ Phát Quang
  ...V30_VAMPIRE_SPECIES_MAP,
};

export function resolvePetSpeciesTag(pet) {
  if (!pet) return 'fox';
  const direct = String(pet.species_tag || '').trim();
  if (direct && direct !== 'kemonomimi' && SPECIES_TAGS_11.includes(direct)) {
    return direct;
  }
  const petType = String(pet.pet_type || '').trim();
  if (EXPLICIT_SPECIES_BY_PET_TYPE[petType]) {
    return EXPLICIT_SPECIES_BY_PET_TYPE[petType];
  }
  const t = `${petType} ${String(pet.pet_name || '')}`.toLowerCase();
  if (/_xa\b|xà|xa_|huyen_xoa/.test(t)) return 'serpent';
  if (/_long|long_|giao_long/.test(t)) return 'dragon';
  if (/khuyen|khuyển|lang_|_lang/.test(t)) return 'wolf_hound';
  if (/mieu|miêu|_tho\b|tho_tien|thỏ/.test(t)) return 'feline_rabbit';
  if (/vien|viên|_hung|hùng|cu_linh|khong_lo/.test(t)) return 'titan_ape_bear';
  if (/_quy|quy_|ngao|ly_ngu|tien_ngu|hai_mau|tinh_kinh|hai_hoang/.test(t)) return 'aquatic_turtle';
  if (/diep|điệp|tinh_nga|huynh_hoa|dao_linh|dao_lien|man_da_la|loi_thien/.test(t)) return 'flora_insect';
  if (/_loc|lộc|ky_lan|_lan\b|linh_duong|bach_trach|than_ngu|thien_ma|xich_giac|thanh_thu/.test(t)) return 'qilin_herbivore';
  if (/ho_tu|kiem_ho|bach_ho|_su\b|su_vuong|bao_|_bao|toan_nghe|minh_ho/.test(t)) return 'tiger_lion';
  if (/_ho\b|_vy_|tieu_bach|hong_ho|ngoc_ho|tue_ho|thien_ho|huyen_ho|cuu_ho|man_chau_ho/.test(t)) return 'fox';
  if (/phuong|phượng|tước|tuoc|dieu|điểu|diều|hac|hạc|ung|ưng|loan|nha_|kim_o|thien_nga|bach_nga|khong_tuoc|yen/.test(t)) return 'phoenix_bird';
  return 'fox';
}

export const PET_SPECIES_BY_TYPE = Object.fromEntries(
  PET_CATALOG.map((p) => [p.pet_type, resolvePetSpeciesTag(p)]),
);

export const V20_SEASONS = [
  {
    season_id: 'spring',
    name: 'Mùa Xuân — Hoa Khai Tiên Cảnh',
    short_name: 'Xuân',
    banner_id: 'banner_quanli_spring',
    banner_file: 'quanli/banners/banner_quanli_spring.webp',
    desc: 'Hoa đào nở rộ khắp trường lang — Trà Hoa, Chải Lông, Siêu Thị Quả & Nails lên ngôi.',
  },
  {
    season_id: 'summer',
    name: 'Mùa Hạ — Tinh Hà Lạc Thủy',
    short_name: 'Hạ',
    banner_id: 'banner_quanli_summer',
    banner_file: 'quanli/banners/banner_quanli_summer.webp',
    desc: 'Kênh đào lung linh ánh đèn — Kem Tuyết, Hải Sản, Chợ Đêm & Trà Sữa đắt khách.',
  },
  {
    season_id: 'autumn',
    name: 'Mùa Thu — Phong Diệp Thu Hoạch',
    short_name: 'Thu',
    banner_id: 'banner_quanli_autumn',
    banner_file: 'quanli/banners/banner_quanli_autumn.webp',
    desc: 'Trăng thu rực rỡ mùa gặt — Linh Quả, Trà Hoa, Lẩu Dược & Thịt Nướng tấp nập.',
  },
  {
    season_id: 'winter',
    name: 'Mùa Đông — Tuyết Dạ Ôn Tuyền',
    short_name: 'Đông',
    banner_id: 'banner_quanli_winter',
    banner_file: 'quanli/banners/banner_quanli_winter.webp',
    desc: 'Tuyết trắng phủ sườn núi — Suối Nước Nóng, Lẩu Dược & Thịt Nướng giữ ấm muôn loài.',
  },
];

export const V20_SEASON_BY_ID = Object.fromEntries(V20_SEASONS.map((s) => [s.season_id, s]));

/**
 * Tuần thứ Hai 00:00 UTC+7 đồng bộ tuyệt đối với getVnWeekKey().
 */
export function getQuanliWeekKey(now = new Date()) {
  const vnMs = now.getTime() + 7 * 3600000;
  const vnDate = new Date(vnMs);
  const vnDay = vnDate.getUTCDay();
  const diffToMonday = vnDay === 0 ? -6 : 1 - vnDay;
  const monday = new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate() + diffToMonday));
  const y = monday.getUTCFullYear();
  const m = String(monday.getUTCMonth() + 1).padStart(2, '0');
  const d = String(monday.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getQuanliVnDateKey(now = new Date()) {
  const vnDate = new Date(now.getTime() + 7 * 3600000);
  const y = vnDate.getUTCFullYear();
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentQuanliSeason(now = new Date(), cfgOverride = null) {
  let override = cfgOverride;
  if (!override) {
    try {
      override = getRuntimeConfig('shop_street')?.seasonOverride || 'auto';
    } catch {
      override = 'auto';
    }
  }
  if (override && override !== 'auto' && V20_SEASON_BY_ID[override]) {
    return V20_SEASON_BY_ID[override];
  }
  const weekKey = getQuanliWeekKey(now);
  const [y, m, d] = weekKey.split('-').map(Number);
  const mondayEpochWeeks = Math.floor(Date.UTC(y, m - 1, d) / (7 * 86400000));
  const idx = ((mondayEpochWeeks % V20_SEASONS.length) + V20_SEASONS.length) % V20_SEASONS.length;
  return V20_SEASONS[idx];
}

export const V20_SHOPS = [
  {
    shop_id: 'milk_tea',
    order: 1,
    name: 'Tiệm Trà Sữa Hồ Tiên',
    short_name: 'Trà Sữa',
    emoji_key: 'shop_milk_tea',
    icon_file: 'quanli/shops/shop_milk_tea.webp',
    seasons: { spring: 1.05, summer: 1.15, autumn: 1.05, winter: 0.95 },
    strong_species: ['fox', 'feline_rabbit', 'flora_insect'],
    strong_elements: ['Hỗn Độn', 'Quang', 'Hư Không', 'Thủy'],
    strong_all_kemo: true,
    weak_species: ['serpent', 'wolf_hound', 'titan_ape_bear'],
    weak_elements: [],
    vip_affinity_label: 'Cao (+38)',
    vip_affinity_bonus: 38,
    strong_desc: 'Hồ Tộc, Miêu/Thỏ, Hoa Điệp, mọi Thú Nhân; hệ Hỗn Độn/Quang/Hư Không/Thủy',
    weak_desc: 'Huyền Xà, Lang Khuyển, Cự Viên/Hùng',
  },
  {
    shop_id: 'bbq_meat',
    order: 2,
    name: 'Lò Nướng Linh Thú & Thịt Tươi',
    short_name: 'Thịt Nướng',
    emoji_key: 'shop_bbq',
    icon_file: 'quanli/shops/shop_bbq.webp',
    seasons: { spring: 1.0, summer: 0.9, autumn: 1.15, winter: 1.15 },
    strong_species: ['tiger_lion', 'wolf_hound', 'dragon', 'fox'],
    strong_elements: ['Hỏa', 'Kim', 'Lôi', 'Hỗn Độn', 'Ám'],
    strong_all_kemo: false,
    weak_species: ['qilin_herbivore', 'flora_insect', 'aquatic_turtle'],
    weak_elements: [],
    vip_affinity_label: 'Trung Bình (+18)',
    vip_affinity_bonus: 18,
    strong_desc: 'Hổ Sư Báo, Lang Khuyển, Long Tộc, Hồ Tộc; hệ Hỏa/Kim/Lôi/Hỗn Độn/Ám',
    weak_desc: 'Kỳ Lân/Linh Lộc, Hoa Điệp, Thủy Tộc',
  },
  {
    shop_id: 'hot_spring',
    order: 3,
    name: 'Suối Nước Nóng Tiên Cảnh',
    short_name: 'Suối Nóng',
    emoji_key: 'shop_onsen',
    icon_file: 'quanli/shops/shop_onsen.webp',
    seasons: { spring: 1.0, summer: 0.75, autumn: 1.1, winter: 1.45 },
    strong_species: ['aquatic_turtle', 'serpent', 'titan_ape_bear', 'dragon'],
    strong_elements: ['Thủy', 'Thổ', 'Ám'],
    strong_all_kemo: false,
    weak_species: ['phoenix_bird', 'flora_insect'],
    weak_elements: ['Hỏa'],
    vip_affinity_label: 'Cao (+26)',
    vip_affinity_bonus: 26,
    strong_desc: 'Thủy Tộc, Huyền Xà, Cự Viên/Hùng, Long Tộc; hệ Thủy/Thổ/Ám',
    weak_desc: 'Phượng/Linh Điểu (đặc biệt Hỏa), Hoa Điệp, hệ Hỏa',
  },
  {
    shop_id: 'fur_grooming',
    order: 4,
    name: 'Tiệm Chải Lông & Đánh Bóng Vảy',
    short_name: 'Chải Lông',
    emoji_key: 'shop_grooming',
    icon_file: 'quanli/shops/shop_grooming.webp',
    seasons: { spring: 1.2, summer: 0.9, autumn: 1.15, winter: 0.95 },
    strong_species: ['fox', 'feline_rabbit', 'wolf_hound', 'phoenix_bird', 'tiger_lion'],
    strong_elements: ['Lôi', 'Kim'],
    strong_all_kemo: false,
    weak_species: ['serpent', 'aquatic_turtle', 'flora_insect'],
    weak_elements: [],
    vip_affinity_label: 'Cao (+32)',
    vip_affinity_bonus: 32,
    strong_desc: 'Hồ Tộc, Miêu/Thỏ, Lang Khuyển, Linh Điểu, Hổ Sư Báo; hệ Lôi/Kim',
    weak_desc: 'Huyền Xà, Thủy Tộc, Hoa Điệp',
  },
  {
    shop_id: 'ice_cream',
    order: 5,
    name: 'Tiệm Kem Tuyết Ngân Hà',
    short_name: 'Kem Tuyết',
    emoji_key: 'shop_ice_cream',
    icon_file: 'quanli/shops/shop_ice_cream.webp',
    seasons: { spring: 1.0, summer: 1.45, autumn: 1.0, winter: 0.75 },
    strong_species: ['feline_rabbit', 'flora_insect', 'aquatic_turtle', 'fox'],
    strong_elements: ['Thủy', 'Hư Không'],
    strong_all_kemo: false,
    weak_species: ['serpent', 'titan_ape_bear', 'wolf_hound'],
    weak_elements: ['Hỏa', 'Thổ'],
    vip_affinity_label: 'Cao (+36)',
    vip_affinity_bonus: 36,
    strong_desc: 'Miêu/Thỏ, Hoa Điệp, Thủy Tộc, Hồ Tộc; hệ Thủy/Hư Không',
    weak_desc: 'Huyền Xà, Cự Viên/Hùng, Lang Khuyển; hệ Hỏa/Thổ',
  },
  {
    shop_id: 'nail_salon',
    order: 6,
    name: 'Tiệm Làm Nails & Khảm Ngọc Trảo',
    short_name: 'Làm Nails',
    emoji_key: 'shop_nails',
    icon_file: 'quanli/shops/shop_nails.webp',
    seasons: { spring: 1.15, summer: 1.05, autumn: 1.05, winter: 0.95 },
    strong_species: ['dragon', 'tiger_lion', 'feline_rabbit', 'phoenix_bird'],
    strong_elements: ['Kim', 'Hỗn Độn', 'Hư Không'],
    strong_all_kemo: true,
    weak_species: ['qilin_herbivore', 'aquatic_turtle', 'serpent', 'titan_ape_bear'],
    weak_elements: [],
    vip_affinity_label: 'Siêu Cao (+62)',
    vip_affinity_bonus: 62,
    strong_desc: 'Toàn bộ Thú Nhân, Long Tộc, Hổ Sư Báo, Miêu/Thỏ, Linh Điểu; hệ Kim/Hỗn Độn/Hư Không',
    weak_desc: 'Kỳ Lân/Linh Lộc, Thủy Tộc, Huyền Xà, Cự Viên/Hùng',
  },
  {
    shop_id: 'fruit_market',
    order: 7,
    name: 'Siêu Thị Linh Quả & Nông Sản',
    short_name: 'Linh Quả',
    emoji_key: 'shop_fruit',
    icon_file: 'quanli/shops/shop_fruit.webp',
    seasons: { spring: 1.2, summer: 1.05, autumn: 1.25, winter: 0.8 },
    strong_species: ['qilin_herbivore', 'titan_ape_bear', 'flora_insect', 'feline_rabbit'],
    strong_elements: ['Mộc', 'Thổ', 'Quang'],
    strong_all_kemo: false,
    weak_species: ['wolf_hound', 'tiger_lion', 'serpent'],
    weak_elements: ['Ám'],
    vip_affinity_label: 'Thấp–TB (+10)',
    vip_affinity_bonus: 10,
    strong_desc: 'Kỳ Lân/Linh Lộc, Cự Viên/Hùng, Hoa Điệp, Miêu/Thỏ; hệ Mộc/Thổ/Quang',
    weak_desc: 'Lang Khuyển, Hổ Sư Báo, Huyền Xà; hệ Ám',
  },
  {
    shop_id: 'seafood_sushi',
    order: 8,
    name: 'Quán Hải Sản & Tiên Ngư Các',
    short_name: 'Hải Sản',
    emoji_key: 'shop_seafood',
    icon_file: 'quanli/shops/shop_seafood.webp',
    seasons: { spring: 1.0, summer: 1.25, autumn: 1.1, winter: 0.85 },
    strong_species: ['aquatic_turtle', 'feline_rabbit', 'fox', 'dragon'],
    strong_elements: ['Thủy', 'Lôi'],
    strong_phoenix_elements: ['Thủy', 'Lôi'],
    strong_all_kemo: false,
    weak_species: ['qilin_herbivore', 'flora_insect'],
    weak_elements: ['Hỏa'],
    vip_affinity_label: 'TB–Cao (+26)',
    vip_affinity_bonus: 26,
    strong_desc: 'Thủy Tộc, Miêu/Thỏ, Linh Điểu (Thủy/Lôi), Hồ Tộc, Long Tộc; hệ Thủy/Lôi',
    weak_desc: 'Kỳ Lân/Linh Lộc, Hoa Điệp; hệ Hỏa',
  },
  {
    shop_id: 'flower_tea',
    order: 9,
    name: 'Trà Thất Bách Hoa & Hương Đạo',
    short_name: 'Trà Hoa',
    emoji_key: 'shop_flower_tea',
    icon_file: 'quanli/shops/shop_flower_tea.webp',
    seasons: { spring: 1.35, summer: 0.85, autumn: 1.2, winter: 0.9 },
    strong_species: ['flora_insect', 'qilin_herbivore', 'phoenix_bird'],
    strong_elements: ['Mộc', 'Quang'],
    strong_all_kemo: false,
    weak_species: ['wolf_hound', 'tiger_lion', 'serpent'],
    weak_elements: ['Ám', 'Kim', 'Lôi'],
    vip_affinity_label: 'Cao (+26)',
    vip_affinity_bonus: 26,
    strong_desc: 'Hoa Điệp, Kỳ Lân/Linh Lộc, Phượng/Linh Điểu; hệ Mộc/Quang',
    weak_desc: 'Lang Khuyển, Hổ Sư Báo, Huyền Xà; hệ Ám/Kim/Lôi',
  },
  {
    shop_id: 'spa_fashion',
    order: 10,
    name: 'Spa Tinh Dầu & Lụa Là Tiên Y',
    short_name: 'Spa & Lụa',
    emoji_key: 'shop_spa',
    icon_file: 'quanli/shops/shop_spa.webp',
    seasons: { spring: 1.1, summer: 1.0, autumn: 1.1, winter: 1.05 },
    strong_species: ['flora_insect', 'phoenix_bird', 'fox'],
    strong_elements: ['Quang', 'Hỗn Độn', 'Hư Không', 'Mộc'],
    strong_all_kemo: true,
    weak_species: ['titan_ape_bear', 'wolf_hound', 'serpent', 'tiger_lion'],
    weak_elements: [],
    vip_affinity_label: 'Siêu Cao (+62)',
    vip_affinity_bonus: 62,
    strong_desc: 'Toàn bộ Thú Nhân, Hoa Điệp, Phượng/Linh Điểu, Hồ Tộc; hệ Quang/Hỗn Độn/Hư Không/Mộc',
    weak_desc: 'Cự Viên/Hùng, Lang Khuyển, Huyền Xà, Hổ Sư Báo',
  },
  {
    shop_id: 'hotpot_herbal',
    order: 11,
    name: 'Lẩu Dược Thiện & Linh Tửu Quán',
    short_name: 'Lẩu Dược',
    emoji_key: 'shop_hotpot',
    icon_file: 'quanli/shops/shop_hotpot.webp',
    seasons: { spring: 0.9, summer: 0.8, autumn: 1.2, winter: 1.4 },
    strong_species: ['dragon', 'tiger_lion', 'titan_ape_bear', 'serpent', 'wolf_hound'],
    strong_elements: ['Hỏa', 'Thổ', 'Ám'],
    strong_all_kemo: false,
    weak_species: ['flora_insect', 'feline_rabbit'],
    weak_elements: [],
    vip_affinity_label: 'Trung Bình (+22)',
    vip_affinity_bonus: 22,
    strong_desc: 'Long Tộc, Hổ Sư Báo, Cự Viên/Hùng, Huyền Xà, Lang Khuyển; hệ Hỏa/Thổ/Ám',
    weak_desc: 'Hoa Điệp, Miêu/Thỏ',
  },
  {
    shop_id: 'night_bazaar',
    order: 12,
    name: 'Chợ Đêm Minh Nguyệt & Đồ Ăn Vặt',
    short_name: 'Chợ Đêm',
    emoji_key: 'shop_night_bazaar',
    icon_file: 'quanli/shops/shop_night_bazaar.webp',
    seasons: { spring: 1.0, summer: 1.2, autumn: 1.15, winter: 0.9 },
    strong_species: ['serpent', 'wolf_hound', 'fox', 'feline_rabbit'],
    strong_elements: ['Ám', 'Hư Không', 'Lôi', 'Hỏa'],
    strong_all_kemo: false,
    weak_species: ['qilin_herbivore'],
    weak_elements: ['Quang'],
    vip_affinity_label: 'TB–Cao (+34)',
    vip_affinity_bonus: 34,
    strong_desc: 'Huyền Xà, Lang Khuyển, Hồ Tộc, Miêu/Thỏ; hệ Ám/Hư Không/Lôi/Hỏa',
    weak_desc: 'Kỳ Lân/Linh Lộc, hệ Quang',
  },
];

export const V20_SHOP_BY_ID = Object.fromEntries(V20_SHOPS.map((s) => [s.shop_id, s]));

/**
 * 5 Hạng Quán Server NPC Spawn — mỗi hạng có phân bố xác suất cộng đúng 100.0%.
 */
export const V20_SHOP_RANKS = [
  {
    rank: 1,
    id: 'rank_1',
    name: 'Hạng I — Tiểu Điếm Tân Thủ',
    emoji_key: 'shop_rank_1',
    min_sum: 2,
    max_sum: 5,
    min_rep: 1,
    bonus_desc: '+0% -> +5%',
    probs: {
      common: 52,
      rare: 30,
      epic: 15,
      mythic: 3,
      unique_supreme: 0,
      kemo_vip: 0,
      hon_nguyen_vip: 0,
    },
    fuyumi_cameo_pct: 0,
  },
  {
    rank: 2,
    id: 'rank_2',
    name: 'Hạng II — Danh Quán Sơ Thành',
    emoji_key: 'shop_rank_2',
    min_sum: 6,
    max_sum: 9,
    min_rep: 3,
    bonus_desc: '+6% -> +11%',
    probs: {
      common: 30,
      rare: 31,
      epic: 23,
      mythic: 10,
      unique_supreme: 2,
      kemo_vip: 4,
      hon_nguyen_vip: 0,
    },
    fuyumi_cameo_pct: 0,
  },
  {
    rank: 3,
    id: 'rank_3',
    name: 'Hạng III — Tiên Phủ Danh Tiếng',
    emoji_key: 'shop_rank_3',
    min_sum: 10,
    max_sum: 13,
    min_rep: 5,
    bonus_desc: '+12% -> +16%',
    probs: {
      common: 14,
      rare: 23,
      epic: 27,
      mythic: 18,
      unique_supreme: 7,
      kemo_vip: 11,
      hon_nguyen_vip: 0,
    },
    fuyumi_cameo_pct: 0,
  },
  {
    rank: 4,
    id: 'rank_4',
    name: 'Hạng IV — Cửu Châu Phồn Hoa',
    emoji_key: 'shop_rank_4',
    min_sum: 14,
    max_sum: 17,
    min_rep: 7,
    bonus_desc: '+17% -> +21%',
    probs: {
      common: 6,
      rare: 14,
      epic: 26,
      mythic: 25,
      unique_supreme: 11,
      kemo_vip: 16,
      hon_nguyen_vip: 2,
    },
    fuyumi_cameo_pct: 0,
  },
  {
    rank: 5,
    id: 'rank_5',
    name: 'Hạng V — Đế Tôn Hoàng Gia Các',
    emoji_key: 'shop_rank_5',
    min_sum: 18,
    max_sum: 20,
    min_rep: 9,
    bonus_desc: '+22% -> +25%',
    probs: {
      common: 0,
      rare: 7,
      epic: 20,
      mythic: 28,
      unique_supreme: 20,
      kemo_vip: 20,
      hon_nguyen_vip: 5,
    },
    fuyumi_cameo_pct: 0.5,
  },
];

export const V20_SHOP_RANK_BY_NUM = Object.fromEntries(V20_SHOP_RANKS.map((r) => [r.rank, r]));

export function computeShopRankScore(effLevel = 1, repLevel = 1, capLevel = 1) {
  const eff = Math.min(10, Math.max(1, Math.floor(Number(effLevel) || 1)));
  const rep = Math.min(10, Math.max(1, Math.floor(Number(repLevel) || 1)));
  const cap = Math.min(10, Math.max(1, Math.floor(Number(capLevel) || 1)));
  return Number((eff + rep + 0.35 * (cap - 1)).toFixed(2));
}

export function getShopRankInfo(effLevel = 1, repLevel = 1, capLevel = 1) {
  const eff = Math.min(10, Math.max(1, Math.floor(Number(effLevel) || 1)));
  const rep = Math.min(10, Math.max(1, Math.floor(Number(repLevel) || 1)));
  const cap = Math.min(10, Math.max(1, Math.floor(Number(capLevel) || 1)));
  const score = computeShopRankScore(eff, rep, cap);
  if (score >= 18 && rep >= 9) return V20_SHOP_RANK_BY_NUM[5];
  if (score >= 14 && rep >= 7) return V20_SHOP_RANK_BY_NUM[4];
  if (score >= 10 && rep >= 5) return V20_SHOP_RANK_BY_NUM[3];
  if (score >= 6 && rep >= 3) return V20_SHOP_RANK_BY_NUM[2];
  return V20_SHOP_RANK_BY_NUM[1];
}

export function computeShopDailyDecayPct(capacityLv = 1) {
  const c = Math.min(10, Math.max(1, Math.floor(Number(capacityLv) || 1)));
  return Number((25 - (10 * (c - 1)) / 9).toFixed(4));
}

export function computeShopCapVipTipBonusPct(capacityLv = 1) {
  const c = Math.min(10, Math.max(1, Math.floor(Number(capacityLv) || 1)));
  return (c - 1) * 8;
}

export function computeShopCapVipSpawnBonusPct(capacityLv = 1) {
  const c = Math.min(10, Math.max(1, Math.floor(Number(capacityLv) || 1)));
  return Number(((c - 1) * 0.35).toFixed(4));
}

export function computeShopCapStaffTrainingBonusPct(capacityLv = 1) {
  const c = Math.min(10, Math.max(1, Math.floor(Number(capacityLv) || 1)));
  return (c - 1) * 10;
}

export function normalizeRankProbs(rawProbs, rankNum = 1, cfg = null) {
  const weights = cfg?.rankSpawnWeights || {};
  const rankWeight = Math.max(0.05, Number(weights[`rank_${rankNum}`] ?? 1.0));
  const scaled = {
    common: Math.max(0, Number(rawProbs.common || 0)),
    rare: Math.max(0, Number(rawProbs.rare || 0)),
    epic: Math.max(0, Number(rawProbs.epic || 0)),
    mythic: Math.max(0, Number(rawProbs.mythic || 0)),
    unique_supreme: Math.max(0, Number(rawProbs.unique_supreme || 0)),
    kemo_vip: Math.max(0, Number(rawProbs.kemo_vip || 0) * rankWeight),
    hon_nguyen_vip: Math.max(0, Number(rawProbs.hon_nguyen_vip || 0) * rankWeight),
  };
  const sum = Object.values(scaled).reduce((acc, v) => acc + v, 0) || 100;
  const out = {};
  for (const [k, v] of Object.entries(scaled)) {
    out[k] = Number(((v / sum) * 100).toFixed(4));
  }
  return out;
}

/**
 * Chi phí 4 Ô Quán & 3 Trục Nâng Cấp trực giao (Lv.1..Lv.10 = 18,000 LT/trục -> 54,000 LT/quán).
 */
export const QUANLI_SLOT_UNLOCKS = [
  { slot_index: 1, cost_lt: 1000, min_level: 5, label: 'Ô Quán #1' },
  { slot_index: 2, cost_lt: 2500, min_level: 20, label: 'Ô Quán #2' },
  { slot_index: 3, cost_lt: 5000, min_level: 45, label: 'Ô Quán #3' },
  { slot_index: 4, cost_lt: 8000, min_level: 70, label: 'Ô Quán #4' },
];

export const QUANLI_UPGRADE_STEP_COSTS = [350, 600, 900, 1250, 1650, 2100, 2650, 3450, 5050];

export const QUANLI_SHOP_INCOME_SCALE = 0.95; // Ver 2.7: -5% shop hourly/daily LT yields

export const QUANLI_AXIS_META = {
  eff: { key: 'eff', field: 'eff_level', name: 'Hiệu Suất (E)', max_level: 10, desc: 'Tăng lượng khách 12 -> 16 lượt/ngày (+33.3%) & đóng góp 40% điểm Spawn Hạng Quán.' },
  rep: { key: 'rep', field: 'rep_level', name: 'Danh Tiếng (R)', max_level: 10, desc: 'Tăng giá đơn trung bình 87.8 -> 157.3 LT (+79.2%) & đóng góp 60% điểm Spawn mở Hạng Quán cao.' },
  cap: { key: 'cap', field: 'cap_level', name: 'Sức Chứa (C)', max_level: 10, desc: 'Mở rộng offline 8h -> 24h (36h Hồn Nguyên), 4 -> 12 slot VIP, giảm hao mòn 25% -> 15%/ngày, +8% Tip & +0.35% tỉ lệ VIP/cấp, +10% EXP & Bond Nhân Viên/cấp, +0.35 điểm Hạng Quán/cấp, không tăng phí bảo trì/cải tạo.' },
};

export function getShopAxisUpgradeCost(currentLevel, cfg = null) {
  const lv = Math.floor(Number(currentLevel) || 1);
  if (lv < 1 || lv >= 10) return null;
  const base = QUANLI_UPGRADE_STEP_COSTS[lv - 1] || 0;
  const mult = Math.max(0.1, Number(cfg?.upgradeCostMult ?? 1.0));
  return Math.round(base * mult);
}

export function getShopSlotUnlockCost(slotIndex, cfg = null) {
  const idx = Math.floor(Number(slotIndex) || 1);
  const spec = QUANLI_SLOT_UNLOCKS.find((s) => s.slot_index === idx);
  if (!spec) return null;
  const arr = Array.isArray(cfg?.slotUnlockCosts) && cfg.slotUnlockCosts.length >= idx
    ? cfg.slotUnlockCosts
    : null;
  const costLt = arr ? Math.max(0, Math.round(Number(arr[idx - 1]))) : spec.cost_lt;
  return { ...spec, cost_lt: costLt };
}

export function computeShopEconomyMetrics(shop = {}, options = {}) {
  const cfg = options.cfg || (() => {
    try {
      return getRuntimeConfig('shop_street');
    } catch {
      return {};
    }
  })();
  const eff = Math.min(10, Math.max(1, Math.floor(Number(shop.eff_level) || 1)));
  const rep = Math.min(10, Math.max(1, Math.floor(Number(shop.rep_level) || 1)));
  const cap = Math.min(10, Math.max(1, Math.floor(Number(shop.cap_level) || 1)));
  const totalLv = eff + rep + cap;

  const bonusMax = Math.max(0, Number(cfg.totalLevelBonusMax ?? 0.25));
  const bonusExp = Math.max(0.25, Number(cfg.totalLevelBonusExponent ?? 1.0));
  const totalLvFrac = Math.min(1, Math.max(0, (totalLv - 3) / 27));
  const totalLevelBonusPct = bonusMax * Math.pow(totalLvFrac, bonusExp);

  const visitorsPerDay = 12 + (4 * (eff - 1)) / 9;
  const avgTicket = Number(((92.4 + (73.205 * (rep - 1)) / 9) * QUANLI_SHOP_INCOME_SCALE).toFixed(6));
  const capHoursBase = 8 + (16 * (cap - 1)) / 9;
  const capHours = options.isHonNguyenActive ? capHoursBase * 1.5 : capHoursBase;
  const maxVipSlots = Math.round(4 + (8 * (cap - 1)) / 9);
  const spawnScore = (0.4 * (eff - 1) + 0.6 * (rep - 1)) / 9;
  const baseDailyLt = Number((visitorsPerDay * avgTicket * (1 + totalLevelBonusPct)).toFixed(2));
  const baseHourlyLt = Number((baseDailyLt / 24).toFixed(2));

  const dailyDecayPct = computeShopDailyDecayPct(cap);
  const capVipTipBonusPct = computeShopCapVipTipBonusPct(cap);
  const capVipSpawnBonusPct = computeShopCapVipSpawnBonusPct(cap);
  const capStaffTrainingBonusPct = computeShopCapStaffTrainingBonusPct(cap);
  const rankScore = computeShopRankScore(eff, rep, cap);

  return {
    eff,
    rep,
    cap,
    totalLv,
    totalLevelBonusPct,
    visitorsPerDay,
    avgTicket,
    capHoursBase,
    capHours,
    maxVipSlots,
    spawnScore,
    baseDailyLt,
    baseHourlyLt,
    incomeScale: QUANLI_SHOP_INCOME_SCALE,
    dailyDecayPct,
    capVipTipBonusPct,
    capVipSpawnBonusPct,
    capStaffTrainingBonusPct,
    rankScore,
    rankInfo: getShopRankInfo(eff, rep, cap),
  };
}

export const MAINTENANCE_DECAY_PCT_PER_DAY = 25;
export const MAINTENANCE_AUTO_TRIGGER_PCT = 70;

export function computeShopMaintenanceEffects(conditionPct = 100) {
  const c = Math.max(0, Math.min(100, Number(conditionPct ?? 100)));
  if (c >= 90) {
    return { tier: 'pristine', labelVi: 'Khang Trang', ltBonusPct: 3, vipBonusPct: 5, repPenaltyPct: 0 };
  }
  if (c >= 70) {
    return { tier: 'good', labelVi: 'Ổn Định', ltBonusPct: 0, vipBonusPct: 0, repPenaltyPct: 0 };
  }
  if (c >= 40) {
    return { tier: 'worn', labelVi: 'Cũ Kỹ', ltBonusPct: 0, vipBonusPct: 0, repPenaltyPct: 15 };
  }
  if (c >= 15) {
    return { tier: 'degraded', labelVi: 'Xuống Cấp', ltBonusPct: 0, vipBonusPct: 0, repPenaltyPct: 35 };
  }
  return { tier: 'critical', labelVi: 'Hư Hỏng Nặng', ltBonusPct: 0, vipBonusPct: 0, repPenaltyPct: 60 };
}

export function computeShopMaintenanceCostLt(shop = {}, metrics = null, conditionPct = null) {
  const c = Math.max(0, Math.min(100, Number(conditionPct ?? shop.condition_pct ?? 100)));
  if (c >= 99.5) return 0;
  const eff = Math.min(10, Math.max(1, Number(shop.eff_level) || 1));
  const rep = Math.min(10, Math.max(1, Number(shop.rep_level) || 1));
  // Option A: chỉ E và R tăng hệ số phí bảo trì — Sức Chứa (C) không tăng phí
  const avgLevel = Math.min(10, Math.max(1, (eff + rep) / 2));
  const dailyFeeRate = 0.05 + 0.05 * ((avgLevel - 1) / 9);
  const m = metrics || computeShopEconomyMetrics(shop);
  const missingDays = Math.max(0, 100 - c) / MAINTENANCE_DECAY_PCT_PER_DAY;
  return Math.max(10, Math.round(Number(m.baseDailyLt || 1108.8) * dailyFeeRate * missingDays));
}

/**
 * Hệ số Quán cho Pet Chính (is_active) theo 7 tầng & Thú Nhân.
 */
export const SHOP_ACTIVE_PET_MULTIPLIER_TABLE = {
  common: { base: 1.0, kemo: 1.0 },
  rare: { base: 1.15, kemo: 1.15 },
  epic: { base: 1.32, kemo: 1.32 },
  mythic: { base: 1.55, kemo: 1.55 },
  unique_supreme: { base: 1.85, kemo: 2.0 },
  evolved_supreme: { base: 2.15, kemo: 2.32 },
  hon_nguyen: { base: 2.45, kemo: 2.65 },
};

export function resolvePetBudgetTierKey(pet = {}) {
  const meta = pet?.pet_type ? (PET_BY_TYPE[pet.pet_type] || {}) : {};
  const rk = String(pet.rarity_key || meta.rarity_key || 'common').trim().toLowerCase();
  if (Boolean(pet.is_hon_nguyen || pet.hon_nguyen_at || rk === 'hon_nguyen')) return 'hon_nguyen';
  if (pet.is_evolved) return 'evolved_supreme';
  if (Boolean(pet.is_unique ?? meta.is_unique) || rk === 'unique_supreme' || rk === 'supreme') return 'unique_supreme';
  if (rk === 'mythic' || rk === 'epic' || rk === 'rare') return rk;
  return 'common';
}

export function getActivePetShopIncomeMult(pet = null) {
  if (!pet) return 1.0;
  const meta = pet?.pet_type ? (PET_BY_TYPE[pet.pet_type] || {}) : {};
  const tierKey = resolvePetBudgetTierKey(pet);
  const entry = SHOP_ACTIVE_PET_MULTIPLIER_TABLE[tierKey] || SHOP_ACTIVE_PET_MULTIPLIER_TABLE.common;
  const isKemo = Boolean((pet.is_kemonomimi ?? meta.is_kemonomimi) || (pet.is_elf ?? meta.is_elf) || (pet.is_angel ?? meta.is_angel) || (pet.is_vampire ?? meta.is_vampire) || pet.rarity_key === 'supreme' || meta.rarity_key === 'supreme');
  return isKemo ? entry.kemo : entry.base;
}

/**
 * Bảng Ngân Sách 7 Tầng (Ver 2.7 — Chân Thần nhẹ êm / Hồn Nguyên bản căng) + Thú Nhân / Tinh Linh / Thiên Thần (+25%), clamp r_cp trong [0, 1].
 */
export const PET_DAILY_BUDGET_TIERS = {
  common: { min: 300, max: 700, cpFloor: 500, cpCeil: 8000 },
  rare: { min: 1000, max: 2000, cpFloor: 1500, cpCeil: 18000 },
  epic: { min: 2200, max: 4200, cpFloor: 3500, cpCeil: 45000 },
  mythic: { min: 5000, max: 8500, cpFloor: 8000, cpCeil: 150000 },
  unique_supreme: { min: 7000, max: 12000, cpFloor: 20000, cpCeil: 500000 },
  evolved_supreme: { min: 9000, max: 15000, cpFloor: 50000, cpCeil: 1500000 },
  hon_nguyen: { min: 18000, max: 30000, cpFloor: 150000, cpCeil: 5500000 },
};

export function computePetDailyBudget(pet = {}, cpOverride = null, cfgOverride = null) {
  const tierKey = resolvePetBudgetTierKey(pet);
  const tier = PET_DAILY_BUDGET_TIERS[tierKey] || PET_DAILY_BUDGET_TIERS.common;
  const meta = pet?.pet_type ? (PET_BY_TYPE[pet.pet_type] || {}) : {};
  const cfg = cfgOverride || (() => {
    try {
      return getRuntimeConfig('shop_street');
    } catch {
      return {};
    }
  })();

  const isKemo = Boolean(
    pet.is_kemonomimi || meta.is_kemonomimi
    || pet.is_elf || meta.is_elf
    || pet.is_angel || meta.is_angel
    || pet.is_vampire || meta.is_vampire
    || pet.rarity_key === 'supreme' || meta.rarity_key === 'supreme'
    || KEMO_TASTE_OVERRIDES[pet.pet_type],
  );
  const kemoMult = isKemo ? Math.max(1.0, Number(cfg.kemoBudgetMult ?? 1.25)) : 1.0;

  const min = Math.round(tier.min * kemoMult);
  const max = Math.round(tier.max * kemoMult);
  const rawCp = cpOverride !== null && cpOverride !== undefined
    ? Number(cpOverride)
    : Number(pet.base_power || pet.power || pet.power_score || pet.base_atk || tier.cpFloor || 0);
  const safeCp = Number.isFinite(rawCp) ? Math.max(0, rawCp) : 0;
  const span = Math.max(1, tier.cpCeil - tier.cpFloor);
  const r_cp = Math.min(1, Math.max(0, (safeCp - tier.cpFloor) / span));
  const rawTarget = Math.round(min + (max - min) * r_cp);
  const target = Math.min(max, Math.max(min, rawTarget));

  return {
    tier_key: tierKey,
    is_kemonomimi: isKemo,
    r_cp: Number(r_cp.toFixed(4)),
    min,
    max,
    target,
    spoiled_threshold: Math.min(max, Math.max(min + 1, Math.round(min + (max - min) * 0.65))),
  };
}

/**
 * Mốc phạt & ngưỡng Độ Khó Chịu (Active-Pet-Only, 0..100%).
 */
export const DISCONTENT_PENALTY_THRESHOLDS = [
  { minDiscontent: 100, penaltyPct: 100, strike: true, label: 'Đình Công (100%)' },
  { minDiscontent: 90, penaltyPct: 80, strike: false, label: 'Bất Bình Cực Độ (90%)' },
  { minDiscontent: 80, penaltyPct: 60, strike: false, label: 'Phẫn Nộ (80%)' },
  { minDiscontent: 60, penaltyPct: 30, strike: false, label: 'Khó Chịu Nặng (60%)' },
  { minDiscontent: 40, penaltyPct: 10, strike: false, label: 'Hơi Dỗi (40%)' },
];

export const NEWBIE_SHIELD_MAX_LEVEL = 15;
export const NEWBIE_SHIELD_CAP_DISCONTENT = 50;

/**
 * Bảng ghi đè khẩu vị cá nhân cho TOÀN BỘ 31 Thú Nhân & Hồn Nguyên (#0..#30 theo plan_ver2_0.md §3.4.4).
 * Top 3 favorite: 1.60x | stapleShop: luôn >= 1.05x quanh năm | hated: 0.45x
 */
export const KEMO_TASTE_OVERRIDES = {
  cuu_vi_hong_ho: { top3: ['bbq_meat', 'milk_tea', 'fur_grooming'], staple: 'milk_tea', hated: ['fruit_market'] },
  hong_mong_cuu_vy_tien: { top3: ['milk_tea', 'spa_fashion', 'fur_grooming'], staple: 'milk_tea', hated: ['hotpot_herbal'] },
  huyet_nguyet_thien_lang_nu: { top3: ['bbq_meat', 'night_bazaar', 'nail_salon'], staple: 'night_bazaar', hated: ['flower_tea'] },
  xich_diem_phuong_hoang_co: { top3: ['spa_fashion', 'fur_grooming', 'hotpot_herbal'], staple: 'spa_fashion', hated: ['hot_spring'] },
  bach_de_kiem_ho_quan: { top3: ['bbq_meat', 'hotpot_herbal', 'fur_grooming'], staple: 'bbq_meat', hated: ['flower_tea'] },
  thuong_hai_long_nu: { top3: ['hot_spring', 'seafood_sushi', 'spa_fashion'], staple: 'seafood_sushi', hated: ['bbq_meat'] },
  tu_tieu_loi_ho_quan: { top3: ['milk_tea', 'fur_grooming', 'night_bazaar'], staple: 'milk_tea', hated: ['fruit_market'] },
  van_hoa_linh_loc_co: { top3: ['fruit_market', 'flower_tea', 'spa_fashion'], staple: 'fruit_market', hated: ['bbq_meat'] },
  thai_am_ngoc_tho_tien: { top3: ['milk_tea', 'fruit_market', 'nail_salon'], staple: 'milk_tea', hated: ['hotpot_herbal'] },
  tinh_ha_nguyet_mieu_co: { top3: ['seafood_sushi', 'ice_cream', 'milk_tea'], staple: 'milk_tea', hated: ['hotpot_herbal'] },
  hoang_thien_ky_lan_quan: { top3: ['hot_spring', 'flower_tea', 'fruit_market'], staple: 'flower_tea', hated: ['bbq_meat'] },
  linh_tieu_ngan_hac_co: { top3: ['flower_tea', 'spa_fashion', 'fur_grooming'], staple: 'flower_tea', hated: ['hotpot_herbal'] },
  han_kim_tuyet_bao_co: { top3: ['bbq_meat', 'ice_cream', 'nail_salon'], staple: 'bbq_meat', hated: ['flower_tea'] },
  luc_anh_khong_tuoc_co: { top3: ['spa_fashion', 'fur_grooming', 'nail_salon'], staple: 'spa_fashion', hated: ['bbq_meat'] },
  lac_anh_dao_linh_tien: { top3: ['flower_tea', 'fruit_market', 'milk_tea'], staple: 'flower_tea', hated: ['bbq_meat'] },
  hong_lien_cam_ly_tien: { top3: ['seafood_sushi', 'hot_spring', 'flower_tea'], staple: 'seafood_sushi', hated: ['bbq_meat'] },
  u_lam_hai_mau_co: { top3: ['hot_spring', 'ice_cream', 'spa_fashion'], staple: 'hot_spring', hated: ['bbq_meat'] },
  xich_nhat_kim_o_nu: { top3: ['bbq_meat', 'spa_fashion', 'nail_salon'], staple: 'spa_fashion', hated: ['hot_spring'] },
  xich_tieu_huynh_hoa_co: { top3: ['night_bazaar', 'ice_cream', 'milk_tea'], staple: 'night_bazaar', hated: ['hot_spring'] },
  cuu_tran_ngoc_quy_co: { top3: ['hot_spring', 'flower_tea', 'spa_fashion'], staple: 'hot_spring', hated: ['bbq_meat'] },
  cuu_sac_linh_duong_co: { top3: ['fruit_market', 'spa_fashion', 'flower_tea'], staple: 'fruit_market', hated: ['bbq_meat'] },
  kinh_loi_tu_yen_co: { top3: ['night_bazaar', 'nail_salon', 'fur_grooming'], staple: 'night_bazaar', hated: ['hotpot_herbal'] },
  thien_am_loi_thien_co: { top3: ['flower_tea', 'spa_fashion', 'milk_tea'], staple: 'milk_tea', hated: ['bbq_meat'] },
  dao_tri_bach_nga_co: { top3: ['spa_fashion', 'flower_tea', 'hot_spring'], staple: 'spa_fashion', hated: ['bbq_meat'] },
  thien_quang_huyen_diep_tien: { top3: ['flower_tea', 'ice_cream', 'nail_salon'], staple: 'flower_tea', hated: ['bbq_meat'] },
  tuyet_da_ngan_xa_co: { top3: ['night_bazaar', 'hot_spring', 'nail_salon'], staple: 'night_bazaar', hated: ['ice_cream'] },
  da_uyen_huyen_nha_co: { top3: ['night_bazaar', 'bbq_meat', 'nail_salon'], staple: 'night_bazaar', hated: ['fruit_market'] },
  ngan_ha_tinh_kinh_co: { top3: ['seafood_sushi', 'ice_cream', 'hot_spring'], staple: 'seafood_sushi', hated: ['bbq_meat'] },
  luu_ly_tinh_nga_co: { top3: ['night_bazaar', 'ice_cream', 'spa_fashion'], staple: 'ice_cream', hated: ['bbq_meat'] },
  cuu_thien_long_phuong_co: { top3: ['bbq_meat', 'spa_fashion', 'nail_salon'], staple: 'spa_fashion', hated: ['fruit_market'] },
  hong_mong_dao_lien_co: { top3: ['flower_tea', 'spa_fashion', 'milk_tea'], staple: 'milk_tea', hated: ['bbq_meat'] },
  // Ver 2.6 — 5 Nữ Thú Nhân Mới + 5 Nữ Hoàng Elf Phản Anh Hùng
  kim_si_dai_bang_co: { top3: ['bbq_meat', 'spa_fashion', 'fur_grooming'], staple: 'spa_fashion', hated: ['hot_spring'] },
  thai_at_bach_trach_co: { top3: ['flower_tea', 'hotpot_herbal', 'fruit_market'], staple: 'flower_tea', hated: ['bbq_meat'] },
  thuong_minh_giao_nhan_co: { top3: ['seafood_sushi', 'hot_spring', 'spa_fashion'], staple: 'seafood_sushi', hated: ['bbq_meat'] },
  xich_viem_thien_su_nu: { top3: ['bbq_meat', 'hotpot_herbal', 'nail_salon'], staple: 'bbq_meat', hated: ['ice_cream'] },
  hoang_sa_linh_mieu_co: { top3: ['night_bazaar', 'fur_grooming', 'milk_tea'], staple: 'milk_tea', hated: ['hot_spring'] },
  vinh_da_huyet_tinh_elf: { top3: ['night_bazaar', 'flower_tea', 'spa_fashion'], staple: 'night_bazaar', hated: ['fruit_market'] },
  hu_vo_doan_tuyet_elf: { top3: ['ice_cream', 'night_bazaar', 'nail_salon'], staple: 'ice_cream', hated: ['hotpot_herbal'] },
  tu_nguc_phan_quyet_elf: { top3: ['night_bazaar', 'bbq_meat', 'nail_salon'], staple: 'night_bazaar', hated: ['flower_tea'] },
  thai_thuc_doa_quang_elf: { top3: ['spa_fashion', 'flower_tea', 'hot_spring'], staple: 'spa_fashion', hated: ['bbq_meat'] },
  hoang_tuyen_bi_ngan_elf: { top3: ['hot_spring', 'hotpot_herbal', 'flower_tea'], staple: 'flower_tea', hated: ['ice_cream'] },
  // Ver 2.7 — 5 Thú Nhân + 3 Tinh Linh Elf + 5 Thiên Thần Angel
  ngoc_ho_tien_co: { top3: ['hot_spring', 'milk_tea', 'fur_grooming'], staple: 'milk_tea', hated: ['bbq_meat'] },
  huyen_ung_nu_de: { top3: ['bbq_meat', 'night_bazaar', 'fur_grooming'], staple: 'night_bazaar', hated: ['hot_spring'] },
  bich_loc_thanh_nu: { top3: ['flower_tea', 'fruit_market', 'spa_fashion'], staple: 'flower_tea', hated: ['bbq_meat'] },
  xich_long_nu_vuong: { top3: ['bbq_meat', 'hotpot_herbal', 'spa_fashion'], staple: 'bbq_meat', hated: ['ice_cream'] },
  ngan_lang_vuong_co: { top3: ['bbq_meat', 'fur_grooming', 'night_bazaar'], staple: 'bbq_meat', hated: ['flower_tea'] },
  han_suong_elf: { top3: ['ice_cream', 'hot_spring', 'spa_fashion'], staple: 'ice_cream', hated: ['hotpot_herbal'] },
  tram_nguyet_elf: { top3: ['night_bazaar', 'flower_tea', 'nail_salon'], staple: 'night_bazaar', hated: ['bbq_meat'] },
  tinh_hai_elf: { top3: ['seafood_sushi', 'night_bazaar', 'spa_fashion'], staple: 'seafood_sushi', hated: ['hotpot_herbal'] },
  thanh_linh_angel: { top3: ['flower_tea', 'spa_fashion', 'fruit_market'], staple: 'flower_tea', hated: ['bbq_meat'] },
  loi_phat_angel: { top3: ['night_bazaar', 'spa_fashion', 'nail_salon'], staple: 'spa_fashion', hated: ['hotpot_herbal'] },
  doa_lac_angel: { top3: ['night_bazaar', 'bbq_meat', 'nail_salon'], staple: 'night_bazaar', hated: ['fruit_market'] },
  thanh_thu_angel: { top3: ['hotpot_herbal', 'hot_spring', 'fruit_market'], staple: 'hotpot_herbal', hated: ['ice_cream'] },
  tinh_khong_angel: { top3: ['ice_cream', 'night_bazaar', 'spa_fashion'], staple: 'spa_fashion', hated: ['bbq_meat'] },
  // Ver 3.0 — 15 Linh Thú Nhân Hình Gen-2 (5 Angel + 5 Elf + 5 Thú Nhân)
  ...V30_GEN2_TASTE_PROFILES,
  // Ver 3.0 — 5 Linh Thú Tộc Vampire Mắt Đỏ Phát Quang
  ...V30_VAMPIRE_TASTE_PROFILES,
};

export function getPetShopAffinity(pet, shop, seasonId = 'spring') {
  const petMeta = typeof pet === 'string' ? PET_BY_TYPE[pet] : (PET_BY_TYPE[pet?.pet_type] || pet);
  const shopMeta = typeof shop === 'string' ? V20_SHOP_BY_ID[shop] : shop;
  if (!petMeta || !shopMeta) {
    return { tier: 'neutral', base_mult: 1.0, season_mult: 1.0, final_mult: 1.0, spawn_weight: 1.5, is_staple: false };
  }

  const seasonMult = Number(shopMeta.seasons?.[seasonId] || 1.0);
  const petType = String(petMeta.pet_type || '');
  const override = KEMO_TASTE_OVERRIDES[petType];
  let tier = 'neutral';
  let baseMult = 1.0;
  let weight = 1.5;
  let isStaple = false;

  if (override) {
    if (override.top3.includes(shopMeta.shop_id)) {
      tier = 'favorite';
      baseMult = 1.6;
      weight = 6.0;
    } else if (override.hated.includes(shopMeta.shop_id)) {
      tier = 'hated';
      baseMult = 0.45;
      weight = 0.2;
    }
    if (override.staple === shopMeta.shop_id) {
      isStaple = true;
    }
  } else {
    const species = PET_SPECIES_BY_TYPE[petType] || resolvePetSpeciesTag(petMeta);
    const element = String(petMeta.element || '').trim();
    const isKemo = Boolean(petMeta.is_kemonomimi || petMeta.is_elf || petMeta.is_angel || petMeta.is_vampire || petMeta.rarity_key === 'supreme');
    const isStrongPhoenixSeafood = shopMeta.shop_id === 'seafood_sushi'
      && species === 'phoenix_bird'
      && Array.isArray(shopMeta.strong_phoenix_elements)
      && shopMeta.strong_phoenix_elements.includes(element);

    const isStrong = (
      (shopMeta.strong_all_kemo && isKemo)
      || (Array.isArray(shopMeta.strong_species) && shopMeta.strong_species.includes(species))
      || (Array.isArray(shopMeta.strong_elements) && shopMeta.strong_elements.includes(element))
      || isStrongPhoenixSeafood
    );
    const isWeak = (
      (Array.isArray(shopMeta.weak_species) && shopMeta.weak_species.includes(species))
      || (Array.isArray(shopMeta.weak_elements) && shopMeta.weak_elements.includes(element))
    );

    if (isStrong) {
      tier = 'favorite';
      baseMult = 1.6;
      weight = 6.0;
    } else if (isWeak) {
      tier = 'hated';
      baseMult = 0.45;
      weight = 0.2;
    }
  }

  const seasonFactor = seasonMult >= 1.1 ? 1.2 : seasonMult <= 0.85 ? 0.85 : 1.0;
  let finalMult = Number((baseMult * seasonMult).toFixed(3));
  if (isStaple) {
    finalMult = Math.max(1.05, finalMult);
  }

  return {
    tier,
    base_mult: baseMult,
    season_mult: seasonMult,
    final_mult: finalMult,
    spawn_weight: Number((weight * seasonFactor).toFixed(3)),
    is_staple: isStaple,
  };
}

function buildPetTasteProfile(pet) {
  const species = PET_SPECIES_BY_TYPE[pet.pet_type] || resolvePetSpeciesTag(pet);
  const override = KEMO_TASTE_OVERRIDES[pet.pet_type] || null;
  const favoriteShops = [];
  const hatedShops = [];
  const shopMults = {};

  for (const s of V20_SHOPS) {
    const aff = getPetShopAffinity(pet, s, 'spring');
    shopMults[s.shop_id] = aff.base_mult;
    if (aff.tier === 'favorite') favoriteShops.push(s.shop_id);
    if (aff.tier === 'hated') hatedShops.push(s.shop_id);
  }

  return {
    pet_type: pet.pet_type,
    pet_name: pet.pet_name,
    element: pet.element,
    species_tag: species,
    is_kemonomimi: Boolean(!pet.is_elf && !pet.is_angel && !pet.is_vampire && (pet.is_kemonomimi || pet.rarity_key === 'supreme' || override)),
    is_elf: Boolean(pet.is_elf),
    is_angel: Boolean(pet.is_angel),
    is_vampire: Boolean(pet.is_vampire),
    staple_shop: override?.staple || null,
    favorite_shops: favoriteShops,
    hated_shops: hatedShops,
    shop_base_mults: shopMults,
  };
}

export const PET_TASTE_BY_TYPE = Object.fromEntries(
  PET_CATALOG.map((p) => [p.pet_type, buildPetTasteProfile(p)]),
);

/**
 * 3 Gói Tiếp Tế Đặc Sản (/farm & /luyendan) 24h (Tier B #2).
 */
export const QUANLI_SUPPLY_TIERS = [
  {
    tier: 1,
    id: 'supply_tier_1',
    name: 'Tiếp Tế Linh Quả Tươi',
    duration_hours: 24,
    lt_bonus_pct: 15,
    dt_bonus_pct: 15,
    vip_bonus_pct: 0,
    guarantee_vip: false,
    options: [
      { id: 'essence_50', label: '50 Linh Quả', essence: 50, item_id: null, item_qty: 0 },
    ],
  },
  {
    tier: 2,
    id: 'supply_tier_2',
    name: 'Tiếp Tế Thanh Tâm Đan',
    duration_hours: 24,
    lt_bonus_pct: 22,
    dt_bonus_pct: 15,
    vip_bonus_pct: 25,
    guarantee_vip: false,
    options: [
      { id: 'pill_ess_1', label: '1x Linh Quả Thanh Tâm Đan', essence: 0, item_id: 'pill_ess_1', item_qty: 1 },
      { id: 'essence_120', label: '120 Linh Quả', essence: 120, item_id: null, item_qty: 0 },
    ],
  },
  {
    tier: 3,
    id: 'supply_tier_3',
    name: 'Tiếp Tế Tạo Hóa Thượng Phẩm',
    duration_hours: 24,
    lt_bonus_pct: 30,
    dt_bonus_pct: 40,
    vip_bonus_pct: 35,
    guarantee_vip: true,
    options: [
      { id: 'pill_ess_2', label: '1x Hồng Mông Tạo Hóa Đan', essence: 0, item_id: 'pill_ess_2', item_qty: 1 },
    ],
  },
];

export const QUANLI_SUPPLY_BY_TIER = Object.fromEntries(QUANLI_SUPPLY_TIERS.map((s) => [s.tier, s]));

/**
 * 5 Quà Mang Về Non-P2W khi chiều >= Max (1 lần/ngày).
 */
export const QUANLI_SOUVENIRS = [
  {
    id: 'souvenir_milk_tea',
    name: 'Trà Sữa Full Topping',
    weight: 35,
    emoji_key: 'souvenir_milk_tea',
    effect_kind: 'exp_buff',
    exp_pct: 8,
    duration_hours: 2,
    desc: '+8% EXP Chat/Voice trong 2 giờ (hiển thị trong /buff).',
  },
  {
    id: 'souvenir_snow_cream',
    name: 'Kem Tuyết Thanh Mát',
    weight: 25,
    emoji_key: 'souvenir_snow_cream',
    effect_kind: 'job_explorer_boost',
    discount_pct: 10,
    duration_hours: 24,
    desc: '-10% thời gian chuyến /explorer kế tiếp hoặc +10% sản lượng /job kế tiếp.',
  },
  {
    id: 'souvenir_specialty_bag',
    name: 'Túi Đặc Sản Tiên Giới',
    weight: 20,
    emoji_key: 'shop_supply_crate',
    effect_kind: 'instant_essence_stone',
    essence_min: 15,
    essence_max: 35,
    desc: 'Nhận ngay 15-35 Linh Quả (20% rơi thêm 1 Đá Khắc Ấn hoặc Tinh Thạch Sao).',
  },
  {
    id: 'souvenir_onsen_charm',
    name: 'Bùa Suối Nước Nóng',
    weight: 15,
    emoji_key: 'souvenir_onsen_charm',
    effect_kind: 'vein_fatigue_reduce',
    fatigue_reduce_pct: 15,
    duration_hours: 24,
    desc: 'Giảm 15% Mệt Mỏi cho lần chiếm mỏ /linhmach kế tiếp.',
  },
  {
    id: 'souvenir_vip_card',
    name: 'Thiệp Khách Quý Hoàng Kim',
    weight: 5,
    emoji_key: 'shop_guestbook',
    effect_kind: 'bond_and_clan_exp',
    bond_bonus: 60,
    clan_exp: 150,
    desc: '+60 Thiện Cảm phụ cho Pet Chính & +150 EXP Gia Tộc (nếu có).',
  },
];

export const QUANLI_SOUVENIR_BY_ID = Object.fromEntries(QUANLI_SOUVENIRS.map((s) => [s.id, s]));

/**
 * 31+1 Khách Quý Sổ Khách Quý + Mốc Mở Khóa Danh Hiệu Thương Hội & Khung Avatar.
 */
export const GUESTBOOK_ENTRIES = PET_CATALOG.filter((p) => Boolean(p.is_kemonomimi || p.is_elf || p.is_angel || p.is_vampire || p.rarity_key === 'supreme')).map((p) => ({
  pet_type: p.pet_type,
  pet_name: p.pet_name,
  element: p.element,
  is_fuyumi: p.pet_type === 'cuu_vi_hong_ho',
  is_elf: Boolean(p.is_elf),
  is_angel: Boolean(p.is_angel),
  is_vampire: Boolean(p.is_vampire),
  category: p.pet_type === 'cuu_vi_hong_ho' ? 'cameo' : (p.is_vampire ? 'vampire' : (p.is_angel ? 'angel' : (p.is_elf ? 'elf' : 'kemonomimi'))),
}));

export const V20_MERCHANT_TITLES = [
  { id: 'tieu_thuong_sumi', name: '« Tiểu Thương Phố Tiên »', milestone_unique: 5, dt_bonus_pct: 2, desc: 'Gặp 5 Khách Quý khác nhau (+2% Danh Tiếng vĩnh viễn).' },
  { id: 'chuong_quy_cuu_chau', name: '« Chưởng Quỹ Cửu Châu »', milestone_unique: 12, dt_bonus_pct: 4, desc: 'Gặp 12 Khách Quý khác nhau (+4% Danh Tiếng vĩnh viễn).' },
  { id: 'dai_thuong_hon_nguyen', name: '« Đại Thương Hồn Nguyên »', milestone_unique: 22, dt_bonus_pct: 7, desc: 'Gặp 22 Khách Quý khác nhau (+7% Danh Tiếng vĩnh viễn).' },
  { id: 'hoang_gia_ngu_quan_chu', name: '« Ngự Quán Thiên Hạ Đệ Nhất »', milestone_unique: 30, dt_bonus_pct: 10, desc: 'Gặp 30+ Khách Quý hoặc đón Cameo Tiểu Thư Fuyumi (+10% Danh Tiếng vĩnh viễn).' },
];

export const V20_MERCHANT_FRAME_MILESTONES = V20_MERCHANT_AVATAR_FRAMES.map((f) => ({
  frame_id: f.frame_id,
  name: f.name,
  milestone_unique: f.guestbook_milestone,
  allow_fuyumi_cameo: f.frame_id === 'frame_merchant_sovereign',
}));

export const V20_WEEKLY_HOT_TRENDS = [
  { id: 'trend_milk_tea_boom', name: 'Trào Lưu Trà Sữa Trân Châu', boosted_shops: ['milk_tea', 'ice_cream', 'night_bazaar'], bonus_pct: 18, desc: '+18% Doanh Thu, +10% Khách & +3% tỷ lệ VIP cho Tiệm Trà Sữa, Kem Tuyết, Chợ Đêm.' },
  { id: 'trend_onsen_wellness', name: 'Tuần Lễ Nghỉ Dưỡng Tiên Cảnh', boosted_shops: ['hot_spring', 'spa_fashion', 'flower_tea'], bonus_pct: 18, desc: '+18% Doanh Thu, +10% Khách & +3% tỷ lệ VIP cho Suối Nóng, Spa & Lụa, Trà Hoa.' },
  { id: 'trend_feast_harvest', name: 'Đại Tiệc Mỹ Thực Cửu Châu', boosted_shops: ['bbq_meat', 'seafood_sushi', 'hotpot_herbal'], bonus_pct: 18, desc: '+18% Doanh Thu, +10% Khách & +3% tỷ lệ VIP cho Thịt Nướng, Hải Sản, Lẩu Dược.' },
  { id: 'trend_royal_grooming', name: 'Lễ Hội Nhan Sắc Yêu Tộc', boosted_shops: ['fur_grooming', 'nail_salon', 'fruit_market'], bonus_pct: 18, desc: '+18% Doanh Thu, +10% Khách & +3% tỷ lệ VIP cho Chải Lông, Làm Nails, Siêu Thị Linh Quả.' },
];

export function getWeeklyHotTrend(now = new Date()) {
  const weekKey = getQuanliWeekKey(now);
  const [y, m, d] = weekKey.split('-').map(Number);
  const idx = ((Math.floor(Date.UTC(y, m - 1, d) / (7 * 86400000)) + 1) % V20_WEEKLY_HOT_TRENDS.length + V20_WEEKLY_HOT_TRENDS.length) % V20_WEEKLY_HOT_TRENDS.length;
  return V20_WEEKLY_HOT_TRENDS[idx];
}

export const RENOVATION_KEEP_RATIO = 0.70;
export const RENOVATION_COST_PER_LEVEL = 150;
export const RENOVATION_COOLDOWN_HOURS = 72;

export function computeShopSwitchCostLt(shop = {}, isFreeFirst = false) {
  if (isFreeFirst) return 0;
  const eff = Math.min(10, Math.max(1, Number(shop.eff_level) || 1));
  const rep = Math.min(10, Math.max(1, Number(shop.rep_level) || 1));
  // Option A: loại bỏ (C - 1) khỏi phí cải tạo/đổi quán — chỉ E và R làm tăng phí
  return (eff + rep + 1) * RENOVATION_COST_PER_LEVEL;
}
