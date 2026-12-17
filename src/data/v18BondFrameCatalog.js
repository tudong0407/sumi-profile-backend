import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __bondFrameFilename = fileURLToPath(import.meta.url);
const __bondFrameDirname = path.dirname(__bondFrameFilename);
const BOND_FRAME_ASSETS_ROOT = path.resolve(__bondFrameDirname, '../../assets');

/**
 * src/data/v18BondFrameCatalog.js
 * Zero-import helper danh sách 41 Khung Avatar Chân Thần (frame_bond_<pet_type>)
 * Dùng chung cho cả catalog.js và v18PetBondCatalog.js mà không gây circular ESM dependency.
 */

export const PET_BOND_FRAME_PET_TYPES = [
  'hon_don_chi_to_long',
  'thai_so_cuu_phuong_hoang',
  'van_kiem_de_ton_ho',
  'bac_hai_huyen_vu_de',
  'thoi_khong_than_tinh_ho',
  'thai_cuc_thanh_quang_thu',
  'cuu_u_do_than_diem_lang',
  'thanh_de_van_co_long',
  'cuu_thien_loi_de_ho',
  'hoang_thien_ban_co_lan',
  'hong_mong_nguyen_phuong',
  'thai_so_van_tuong_ho',
  'phan_thien_kim_o_de',
  'xich_diem_chuc_long_vuong',
  'bach_de_tru_tien_ung',
  'thai_bach_thien_kiem_lan',
  'thuong_hai_bang_phuong',
  'huyen_minh_co_long_vuong',
  'tinh_ha_hu_khong_long',
  'vo_cuc_nguyet_anh_diep',
  'cuu_tieu_thanh_loan',
  'nhat_nguyet_thien_ma_de',
  'vinh_da_huyet_nha_hoang',
  'u_minh_man_chau_ho',
  'van_hoa_linh_loc_vuong',
  'thai_at_co_moc_phuong',
  'tu_tieu_thien_loi_long',
  'loi_hoang_kim_dieu',
  'hau_tho_tran_nhac_quy',
  'huyen_hoang_thach_su',
  'hong_mong_cuu_vy_tien',
  'huyet_nguyet_thien_lang_nu',
  'xich_diem_phuong_hoang_co',
  'bach_de_kiem_ho_quan',
  'thuong_hai_long_nu',
  'tu_tieu_loi_ho_quan',
  'van_hoa_linh_loc_co',
  'thai_am_ngoc_tho_tien',
  'tinh_ha_nguyet_mieu_co',
  'hoang_thien_ky_lan_quan',
  'cuu_vi_hong_ho',
  // Ver 2.0 — 20 Nữ Thú Nhân Độc Nhất Mới
  'linh_tieu_ngan_hac_co',
  'han_kim_tuyet_bao_co',
  'luc_anh_khong_tuoc_co',
  'lac_anh_dao_linh_tien',
  'hong_lien_cam_ly_tien',
  'u_lam_hai_mau_co',
  'xich_nhat_kim_o_nu',
  'xich_tieu_huynh_hoa_co',
  'cuu_tran_ngoc_quy_co',
  'cuu_sac_linh_duong_co',
  'kinh_loi_tu_yen_co',
  'thien_am_loi_thien_co',
  'dao_tri_bach_nga_co',
  'thien_quang_huyen_diep_tien',
  'tuyet_da_ngan_xa_co',
  'da_uyen_huyen_nha_co',
  'ngan_ha_tinh_kinh_co',
  'luu_ly_tinh_nga_co',
  'cuu_thien_long_phuong_co',
  'hong_mong_dao_lien_co',
  // Ver 2.0 — 30 Linh Thú Độc Nhất Mới
  'thai_bach_kim_ho_de',
  'cuu_kiem_kim_su_vuong',
  'thien_canh_kim_diep_vuong',
  'van_sinh_thanh_long_vuong',
  'thien_moc_linh_loc_de',
  'thanh_lam_linh_mieu_vuong',
  'thuong_uyen_giao_long_de',
  'thien_hai_huyen_ngao_de',
  'bang_tuyet_nguyet_tho_vuong',
  'thai_duong_tam_tuc_o_de',
  'xich_diem_hoa_ho_vuong',
  'phan_thien_cuu_dau_xa',
  'hau_tho_tran_nhac_hung',
  'cuu_chau_kim_ky_lan',
  'dia_mach_hoang_quy_de',
  'tu_tieu_loi_dieu_vuong',
  'cuong_loi_ma_lang_de',
  'thien_kiep_loi_ho_vuong',
  'thien_quang_bach_hac_de',
  'quang_minh_thanh_lan_vuong',
  'nhat_nguyet_linh_diep_de',
  'u_uyen_huyen_lang_de',
  'minh_gioi_am_xa_vuong',
  'da_nguyet_huyen_bao_de',
  'tinh_khong_ngan_kinh_de',
  'hu_vo_thien_tinh_ho',
  'tinh_van_huyen_mieu_de',
  'hong_mong_to_long_de',
  'hon_don_thai_co_vien',
  'thai_so_huyen_nga_de',
  // Ver 2.6 — 5 Nữ Thú Nhân Mới + 5 Nữ Hoàng Elf Phản Anh Hùng
  'kim_si_dai_bang_co',
  'thai_at_bach_trach_co',
  'thuong_minh_giao_nhan_co',
  'xich_viem_thien_su_nu',
  'hoang_sa_linh_mieu_co',
  'vinh_da_huyet_tinh_elf',
  'hu_vo_doan_tuyet_elf',
  'tu_nguc_phan_quyet_elf',
  'thai_thuc_doa_quang_elf',
  'hoang_tuyen_bi_ngan_elf',
  // Ver 2.7 — 5 Kemo + 3 Elf + 5 Thiên Thần (Angel)
  'ngoc_ho_tien_co',
  'huyen_ung_nu_de',
  'bich_loc_thanh_nu',
  'xich_long_nu_vuong',
  'ngan_lang_vuong_co',
  'han_suong_elf',
  'tram_nguyet_elf',
  'tinh_hai_elf',
  'thanh_linh_angel',
  'loi_phat_angel',
  'doa_lac_angel',
  'thanh_thu_angel',
  'tinh_khong_angel',
  // Ver 3.0 — 15 Linh Thú Nhân Hình Gen-2 (5 Angel + 5 Elf + 5 Thú Nhân)
  'canh_kim_than_su_angel',
  'thanh_moc_sinh_menh_angel',
  'hai_trieu_thien_su_angel',
  'thien_hoa_chuc_phuc_angel',
  'hon_don_so_nguyen_angel',
  'canh_kim_tinh_linh_elf',
  'co_moc_u_lam_elf',
  'tan_hoa_tro_tan_elf',
  'hoang_tho_thach_vuong_elf',
  'thien_quang_doa_lac_elf',
  'quang_minh_linh_loc_co',
  'vinh_da_huyen_mieu_co',
  'hu_khong_ngan_diep_co',
  'hon_don_thai_co_long_co',
  'cuu_thien_loi_ung_co',
  // Ver 3.0 — 5 Linh Thú Tộc Vampire Mắt Đỏ Phát Quang
  'huyet_to_nu_so_vampire',
  'huyet_nguyet_ba_tuoc_vampire',
  'ngan_huyet_thanh_vuong_vampire',
  'xich_hong_cong_chua_vampire',
  'u_huyet_co_nuong_vampire',
];

export function buildV18BondAvatarFrames(petByType = {}) {
  return PET_BOND_FRAME_PET_TYPES.map((petType) => {
    const petMeta = petByType[petType] || {};
    const cleanTitle = String(petMeta.pet_name || petType).replace(/[«»]/g, '').trim();
    const isFuyumi = petType === 'cuu_vi_hong_ho';
    return {
      frame_id: `frame_bond_${petType}`,
      pet_type: petType,
      name: isFuyumi
        ? 'Hồng Mông Đế Nữ • Vĩnh Hằng Thủ Hộ Khung'
        : `Khung Chân Thần • ${cleanTitle}`,
      price: 0,
      rarity: 'Chân Thần',
      rarity_key: 'supreme',
      category: 'bond_exclusive',
      is_bond_exclusive: true,
      token_required: false,
      unlock_desc: isFuyumi
        ? 'Đạt Thiện Cảm Bậc 10/10 (Vĩnh Hằng Thủ Hộ) cùng Cửu Vĩ Hồng Hồ.'
        : `Tiến hóa Chân Thần & đạt Thiện Cảm Bậc 10/10 cùng ${cleanTitle}.`,
      description: isFuyumi
        ? 'Khung Chân Thần độc quyền mở khóa khi Cửu Vĩ Hồng Hồ đạt Bậc 10/10 (+50% LT Điểm danh/Nghề & +50% EXP Chat/Voice).'
        : `Khung Chân Thần độc quyền mở khóa khi ${cleanTitle} Tiến Hóa & đạt Bậc 10/10 (+50% LT Điểm danh/Nghề & +50% EXP Chat/Voice).`,
      buffs: { ltPct: 50, expPct: 50 },
      buff_desc: '+50% LT (Điểm danh & Nghề) • +50% EXP (Chat & Voice)',
      image_path: `frames/frame_bond_${petType}.png`,
    };
  });
}

export const V20_MERCHANT_AVATAR_FRAMES = [
  {
    frame_id: 'frame_merchant_bronze',
    name: 'Viền Tiểu Thương Khởi Nghiệp',
    price: 0,
    rarity: 'Linh Phẩm',
    rarity_key: 'rare',
    category: 'merchant_exclusive',
    is_merchant_exclusive: true,
    token_required: false,
    guestbook_milestone: 8,
    unlock_desc: 'Sưu tầm ít nhất 8 Khách Quý khác nhau trong Sổ Khách Quý (/quanli).',
    description: 'Khung Thương Hội Phố Tiên Giới mở khóa khi Sổ Khách Quý đạt 8 Khách Quý (+4% EXP & +4% Linh Thạch).',
    buffs: { expPct: 4, ltPct: 4 },
    buff_desc: '+4% EXP & +4% LT',
    image_path: 'quanli/frames/frame_merchant_bronze.png',
  },
  {
    frame_id: 'frame_merchant_jade',
    name: 'Viền Chưởng Quỹ Tiên Thành',
    price: 0,
    rarity: 'Tiên Phẩm',
    rarity_key: 'epic',
    category: 'merchant_exclusive',
    is_merchant_exclusive: true,
    token_required: false,
    guestbook_milestone: 20,
    unlock_desc: 'Sưu tầm ít nhất 20 Khách Quý khác nhau trong Sổ Khách Quý (/quanli).',
    description: 'Khung Chưởng Quỹ danh giá mở khóa khi Sổ Khách Quý đạt 20 Khách Quý (+7% EXP & +7% Linh Thạch).',
    buffs: { expPct: 7, ltPct: 7 },
    buff_desc: '+7% EXP & +7% LT',
    image_path: 'quanli/frames/frame_merchant_jade.png',
  },
  {
    frame_id: 'frame_merchant_sovereign',
    name: 'Viền Thánh Chủ Ngự Quán',
    price: 0,
    rarity: 'Thần Thoại',
    rarity_key: 'mythic',
    category: 'merchant_exclusive',
    is_merchant_exclusive: true,
    token_required: false,
    guestbook_milestone: 31,
    unlock_desc: 'Sưu tầm 31 Khách Quý hoặc đón Cameo Tiểu Thư Fuyumi trong Sổ Khách Quý (/quanli).',
    description: 'Khung Đế Tôn Thương Hội tối cao mở khóa khi Sổ Khách Quý đạt 31 Khách Quý hoặc đón Cameo Fuyumi (+10% EXP & +10% Linh Thạch).',
    buffs: { expPct: 10, ltPct: 10 },
    buff_desc: '+10% EXP & +10% LT',
    image_path: 'quanli/frames/frame_merchant_sovereign.png',
  },
];

export const MERCHANT_AVATAR_FRAMES = V20_MERCHANT_AVATAR_FRAMES;

export function buildV20HonNguyenAvatarFrames(honNguyenByPet = {}, petByType = {}) {
  return Object.entries(honNguyenByPet).map(([petType, hnMeta]) => {
    const isFuyumi = petType === 'cuu_vi_hong_ho';
    const hnName = String(hnMeta?.hon_nguyen_name || petByType[petType]?.pet_name || petType).replace(/[«»]/g, '').trim();
    return {
      frame_id: `frame_hon_nguyen_${petType}`,
      pet_type: petType,
      name: isFuyumi
        ? 'Hồng - Nguyên Sơ Thánh Nữ • Hồn Nguyên Khung'
        : `Khung Hồn Nguyên • ${hnName}`,
      price: 0,
      rarity: 'Tối Thượng Hồn Nguyên',
      rarity_key: 'hon_nguyen',
      category: 'hon_nguyen_exclusive',
      is_hon_nguyen_exclusive: true,
      token_required: false,
      unlock_desc: isFuyumi
        ? 'Đột phá Tối Thượng Hồn Nguyên cùng « Hồng - Nguyên Sơ Thánh Nữ » (/tienhoa).'
        : `Đột phá Tối Thượng Hồn Nguyên cùng ${hnName} (/tienhoa).`,
      description: isFuyumi
        ? 'Khung Hồn Nguyên độc tôn mở khóa khi Cửu Vĩ Hồng Hồ chứng đạo Tối Thượng Hồn Nguyên (+55% LT Điểm danh/Nghề & +55% EXP Chat/Voice).'
        : `Khung Hồn Nguyên độc quyền mở khóa khi ${hnName} chứng đạo Tối Thượng Hồn Nguyên (+55% LT Điểm danh/Nghề & +55% EXP Chat/Voice).`,
      buffs: { ltPct: 55, expPct: 55 },
      buff_desc: '+55% LT (Điểm danh & Nghề) • +55% EXP (Chat & Voice)',
      image_path: `frames/frame_hon_nguyen_${petType}.png`,
    };
  });
}

export function buildV20HonNguyenBackgrounds(honNguyenByPet = {}, petByType = {}) {
  return Object.entries(honNguyenByPet).map(([petType, hnMeta]) => {
    const isFuyumi = petType === 'cuu_vi_hong_ho';
    const hnName = String(hnMeta?.hon_nguyen_name || petByType[petType]?.pet_name || petType).replace(/[«»]/g, '').trim();
    const relFile = `backgrounds/bg_hon_nguyen_${petType}.webp`;
    const isAssetAvailable = fs.existsSync(path.join(BOND_FRAME_ASSETS_ROOT, relFile));
    return {
      bg_id: `bg_hon_nguyen_${petType}.webp`,
      pet_type: petType,
      name: isFuyumi
        ? 'Hồng Mông Cửu Vĩ Tiên Điện • Hồn Nguyên Cảnh'
        : `Thánh Cảnh Hồn Nguyên • ${hnName}`,
      rarity: 'Tối Thượng Hồn Nguyên',
      rarity_key: 'hon_nguyen',
      price: 0,
      is_hon_nguyen_exclusive: true,
      file: relFile,
      available: isAssetAvailable,
      unlock_desc: isFuyumi
        ? 'Đột phá Tối Thượng Hồn Nguyên cùng « Hồng - Nguyên Sơ Thánh Nữ » (/tienhoa).'
        : `Đột phá Tối Thượng Hồn Nguyên cùng ${hnName} (/tienhoa).`,
    };
  });
}


