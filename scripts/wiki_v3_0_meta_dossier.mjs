import * as cat from '../src/data/catalog.js';
import {
  ECP_VERSION,
  computePetECP,
} from '../src/services/battleEngine/ecpEvaluator.js';
import { buildSharedHeader } from './wiki_v2_1_portal_pages.mjs';

/**
 * Calibrated Official Ver 3.0 Public Apex Top 20 Order.
 * IMPORTANT: Public web dossier exposes ONLY deterministic `ecp` (SuMi-ECP v3.0)
 * and Lv.100 10-star compiled stats — NEVER win rates (TLT), W/144 counts, or delta percentages.
 */
export const META_V30_TOP20_ORDER = Object.freeze([
  'hon_don_so_nguyen_angel',
  'xich_hong_cong_chua_vampire',
  'co_moc_u_lam_elf',
  'hai_trieu_thien_su_angel',
  'quang_minh_linh_loc_co',
  'thien_hoa_chuc_phuc_angel',
  'canh_kim_than_su_angel',
  'huyet_to_nu_so_vampire',
  'thanh_moc_sinh_menh_angel',
  'u_huyet_co_nuong_vampire',
  'thien_quang_doa_lac_elf',
  'hu_khong_ngan_diep_co',
  'cuu_thien_loi_ung_co',
  'vinh_da_huyen_mieu_co',
  'hu_vo_doan_tuyet_elf',
  'huyet_nguyet_ba_tuoc_vampire',
  'tan_hoa_tro_tan_elf',
  'hoang_tuyen_bi_ngan_elf',
  'ngan_huyet_thanh_vuong_vampire',
  'hon_don_thai_co_long_co',
]);

const FACTION_META = Object.freeze({
  angel: {
    key: 'angel',
    name_vi: 'Thiên Thần (Angel)',
    short_label: 'Angel',
    accent: 'gold',
    identity_vi: 'Tốc độ khởi phát đỉnh cao (SPD 690-770), dẫn đầu mặt bằng toàn cục và giữ vị thế Top #1 cùng bộ Chuyên Vũ Vạn Tương 1.14x.',
    signature_rule_vi: 'Chuyên Vũ Cứu Cực 3/3 (Dạng 3) • Đeo chéo vẫn giữ 1.14x & Set 2/3 (+8% SPD / +6% All).',
  },
  vampire: {
    key: 'vampire',
    name_vi: 'Huyết Tộc (Vampire)',
    short_label: 'Vampire',
    accent: 'rose',
    identity_vi: 'Sinh Lực và Công Kích dị biệt vượt mặt bằng, chuyên Bào Linh Mạch để kích Mode Shock vĩnh viễn và khắc chế tuyệt đối đội hình Sustain.',
    signature_rule_vi: 'Luật 6-Cứu-Cực: 100% Huyết Vực Cứu Cực 3/3 (Khắc Ấn D-S) + 70% Pháp Bảo Cứu Cực (0% Set PB).',
  },
  kemo: {
    key: 'kemo',
    name_vi: 'Thú Nhân (Kemonomimi)',
    short_label: 'Thú Nhân',
    accent: 'cyan',
    identity_vi: 'Cân bằng toàn diện giữa chống chịu, thanh tẩy, né tránh và bùng nổ cuối hiệp; 5 gương mặt Gen-2 mới đều góp mặt trọn vẹn trong Top 20.',
    signature_rule_vi: 'Chuyên Vũ Cứu Cực 3/3 (Dạng 3) • Phối hợp mạnh cùng 60 Lãnh Địa V3.0 (+20%).',
  },
  elf: {
    key: 'elf',
    name_vi: 'Tinh Linh (Elf)',
    short_label: 'Elf',
    accent: 'emerald',
    identity_vi: 'Đa dạng lối chơi từ Độc Căn hút máu, Xóa sạch Buff - Xuyên Né cho tới Sát Thương Chuyển Hóa Tốc Độ, kết hợp hài hòa giữa thế hệ Gen-2 và Gen-1.',
    signature_rule_vi: 'Chuyên Vũ Cứu Cực 3/3 (Dạng 3) • Phối hợp sâu với Thanh Tẩy, Xuyên Giáp & Áp Chế DoT.',
  },
  beast: {
    key: 'beast',
    name_vi: 'Thuần Linh Thú',
    short_label: 'Linh Thú',
    accent: 'violet',
    identity_vi: 'Nền tảng đa hệ phong phú với nhiều nhánh Pháp Tướng & Thái Sơ linh hoạt cho giai đoạn leo tháp và PvE.',
    signature_rule_vi: 'Chuyên Vũ Cứu Cực 3/3 (Dạng 3) hoặc Bộ Pháp Bảo Tiến Hóa Chân Thần.',
  },
});

const META_PILLARS = Object.freeze([
  {
    code: '01',
    title: 'Thuật Toán ECP v3.0 (Tất Định)',
    badge: 'Đo Lực Chiến Chuẩn',
    summary: 'Chỉ số sức mạnh ECP v3.0 được tính tất định 100% (không RNG) từ 2 tầng: Chỉ số biên dịch thực tế Lv.100 10 sao kèm bộ trang bị chuẩn × Hệ số tổng hợp 5 trục kỹ năng (Công, Thủ, Duy Trì, Khống Chế & Tốc, Cộng Hưởng Sáng Thế).',
    points: [
      'Cùng một Linh Thú và cảnh giới luôn trả về duy nhất một điểm ECP nhất quán, đánh giá công bằng giữa DPS, Tank, Support và Hybrid.',
      'Tích hợp trọn vẹn sức mạnh bộ 3/3 Huyết Vực Cứu Cực của Vampire (Bào Mạch, Mode Shock, Huyết Thuế Phệ Dưỡng, Hút máu xuyên Khiên) và định lượng thực chiến Thần Kỹ Sáng Thế nên nhìn trực tiếp vào điểm ECP là thấy ngay tương quan sức mạnh thực chiến giữa các Tộc.',
    ],
  },
  {
    code: '02',
    title: 'Huyết Tộc Vampire & Luật 6-Cứu-Cực',
    badge: 'Tộc Mới Ver 3.0',
    summary: '5 Nữ Quý Tộc Huyết Tộc Mắt Đỏ sở hữu bộ 3/3 Huyết Vực Cứu Cực đặt tại 3 ô Lãnh Địa (Linh Vực / Thần Thức / Thần Cảnh), vừa có Khắc Ấn D-S vừa kích full hiệu ứng Bộ Set.',
    points: [
      'Khi đeo thêm 3 Pháp Bảo Cứu Cực khác chủ ở ô Pháp Bảo, Vampire vẫn giữ 70% sức mạnh chỉ số/HAX Bậc 1 (không kích Set Pháp Bảo) và 100% sức mạnh Set 3/3 Huyết Vực.',
      'Vận hành hai pha: tiêu hao & bào tối đa 2 Linh Mạch địch mỗi hiệp để phá Vực, sau đó kích Mode Shock vĩnh viễn kèm Huyết Thuế Phệ Dưỡng trị dứt điểm đội hình hồi máu dày.',
    ],
  },
  {
    code: '03',
    title: '34 Chiến Hồn Chân Thần & 90 Trang Bị Mới',
    badge: 'Mở Khóa Ô Thứ 3',
    summary: 'Hoàn thiện bộ 3/3 Pháp Bảo Tiến Hóa Chân Thần với 34/34 Chiến Hồn Độc Nhất, 30 Vũ Khí Chân Thần mới chia đều 10 hệ, và 60 Lãnh Địa Ver 3.0 mạnh hơn chuẩn cũ +20%.',
    points: [
      '60 Lãnh Địa mới chia tỷ lệ 70% Độc Nhất / 30% Thường (30 Linh Vực + 15 Thần Thức + 15 Thần Cảnh), nâng trần Xuyên DEF/Khiên Lãnh Địa lên 52% / 48% (Huyết Vực Cứu Cực 55% / 52%).',
      'Đài Quay Trấn (/quaytran) trở thành Bể Tổng Roll Toàn Bộ 881 món công khai: 219 Trấn & Huyết Vực Cứu Cực (73 Pet Hồn Nguyên, 0.0065% miễn Luck, Pity cứng 9.580) cùng trọn bộ 391 Pháp Bảo (50%) và 271 Lãnh Địa gồm đủ 60 Lãnh Địa Ver 3.0 (50%).',
    ],
  },
  {
    code: '04',
    title: 'Đấu Trường 60 Hiệp & Luật Chống Hòa',
    badge: 'Chuẩn Giao Tranh 3.0',
    summary: 'Mở trần giao tranh lên 60 hiệp cùng giới hạn 20 Linh Mạch khởi điểm, loại bỏ hoàn toàn kịch bản cò cưa hòa trận ở cuối game.',
    points: [
      'Từ Hiệp 51 đến Hiệp 60: hệ thống tự động cắt trần HP và đốt 10% Máu tối đa gốc mỗi hiệp trên cả hai đội (Khiên chắn gánh tối đa 5% nếu đủ; Boss chỉ chịu 5% và Khiên gánh 2.5%).',
      'Thứ tự xuất chiêu tính lại động theo SPD thực mỗi hiệp; Thanh Tẩy chuẩn hóa xóa trọn 10 trạng thái bất lợi.',
    ],
  },
]);

function resolveFactionKey(pet) {
  if (!pet) return 'beast';
  if (pet.is_angel) return 'angel';
  if (pet.is_vampire) return 'vampire';
  if (pet.is_elf) return 'elf';
  if (pet.is_kemonomimi) return 'kemo';
  return 'beast';
}

function resolveHnTierMeta(rank) {
  if (rank === 1) return { tier_key: 'apex_sovereign', tier_label: 'Top 1' };
  if (rank <= 5) return { tier_key: 'top5_quartet', tier_label: 'Top 2 - 5' };
  if (rank <= 12) return { tier_key: 'top12_apex', tier_label: 'Top 6 - 12' };
  if (rank <= 20) return { tier_key: 'top20_elite', tier_label: 'Top 13 - 20' };
  if (rank <= 42) return { tier_key: 'tier_s', tier_label: 'Top 21 - 42' };
  return { tier_key: 'tier_a', tier_label: 'Top 43+' };
}

function resolveEvoTierMeta(rank) {
  if (rank <= 15) return { tier_key: 'tier_sp', tier_label: 'Hạng S+ (Chân Thần)' };
  if (rank <= 45) return { tier_key: 'tier_s', tier_label: 'Hạng S (Chân Thần)' };
  if (rank <= 95) return { tier_key: 'tier_a', tier_label: 'Hạng A (Chân Thần)' };
  return { tier_key: 'tier_b', tier_label: 'Hạng B (Chân Thần)' };
}

function resolveBaseTierMeta(rank) {
  if (rank <= 20) return { tier_key: 'tier_sp', tier_label: 'Hạng S+ (Bản Gốc)' };
  if (rank <= 60) return { tier_key: 'tier_s', tier_label: 'Hạng S (Bản Gốc)' };
  if (rank <= 130) return { tier_key: 'tier_a', tier_label: 'Hạng A (Bản Gốc)' };
  if (rank <= 210) return { tier_key: 'tier_b', tier_label: 'Hạng B (Bản Gốc)' };
  return { tier_key: 'tier_c', tier_label: 'Hạng C (Bản Gốc)' };
}

function makeTacticalBrief(pet) {
  const parts = [];
  if (pet.archetype) parts.push(pet.archetype);
  if (pet.hax_skill) parts.push(`HAX: ${pet.hax_skill}`);
  if (pet.genesis?.name) parts.push(`Thần Kỹ: ${pet.genesis.name}`);
  return parts.join(' • ');
}

function buildRelicIconMap(equipment = [], domains = []) {
  const slotOrder = { weapon: 0, gem: 1, soul: 2, domain: 0, sense: 1, realm: 2 };
  const slotLabels = {
    weapon: 'Vũ Khí',
    gem: 'Bảo Ngọc',
    soul: 'Chiến Hồn',
    domain: 'Linh Vực',
    sense: 'Thần Thức',
    realm: 'Thần Cảnh',
  };
  const map = new Map();
  const pushEntry = (ownerId, rec) => {
    if (!ownerId || !rec?.icon_url) return;
    if (!map.has(ownerId)) map.set(ownerId, []);
    map.get(ownerId).push(rec);
  };

  for (const eq of equipment) {
    if (!eq?.owner_pet_id) continue;
    const slot = eq.slot || 'weapon';
    pushEntry(eq.owner_pet_id, {
      id: eq.item_id,
      kind: 'equip',
      form: eq.is_signature ? 's3' : 'base',
      slot,
      slot_label: eq.slot_label || slotLabels[slot] || 'Pháp Bảo',
      name: eq.item_name || eq.item_id,
      icon_url: eq.image_url,
    });
  }
  for (const dm of domains) {
    if (!dm?.owner_pet_id) continue;
    const slot = dm.kind || 'domain';
    pushEntry(dm.owner_pet_id, {
      id: dm.id,
      kind: 'domain',
      form: 'base',
      slot,
      slot_label: dm.kind_label || slotLabels[slot] || 'Lãnh Địa',
      name: dm.name || dm.id,
      icon_url: dm.image_url,
    });
  }
  for (const [k, list] of map.entries()) {
    list.sort((a, b) => (slotOrder[a.slot] ?? 9) - (slotOrder[b.slot] ?? 9));
    map.set(k, list.slice(0, 3));
  }
  return map;
}

/**
 * Computes deterministic SuMi-ECP v3.0 across ALL 293 public pets (Hồn Nguyên 73,
 * Chân Thần 153, Bản Gốc 293), attaches `ecp_v30` to `pets` in-place, and returns
 * the strictly sanitized public Meta Ver 3.0 dossier payload (ZERO win rates / deltas).
 */
export async function buildMetaV30Data(pets = [], { equipment = [], domains = [] } = {}) {
  const petByType = new Map(pets.map((p) => [p.pet_type, p]));
  const relicIconsByPet = buildRelicIconMap(equipment, domains);
  const v30NewIds = new Set([
    ...(cat.V30_VAMPIRE_PETS || []).map((p) => p.pet_type),
    ...(cat.V30_GEN2_PETS || []).map((p) => p.pet_type),
  ]);
  const publicPets = pets.filter((p) => p.pet_type !== 'cuu_vi_hong_ho' && !p.is_exclusive_fuyumi);
  const publicHnIds = Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS || {});
  const publicHnSet = new Set(publicHnIds);
  const top20RankById = new Map(META_V30_TOP20_ORDER.map((id, idx) => [id, idx + 1]));

  const ecpHnById = new Map();
  const ecpEvoById = new Map();
  const ecpBaseById = new Map();

  for (const p of publicPets) {
    const id = p.pet_type;
    const baseRes = await computePetECP(id, { stage: 'base', includeSignatureSet: false });
    ecpBaseById.set(id, {
      ecp: Math.round(Number(baseRes.totalEcp || 0)),
      stats_lv100: {
        atk: Math.round(Number(baseRes.statBreakdown?.compiledAtk || 0)),
        def: Math.round(Number(baseRes.statBreakdown?.compiledDef || 0)),
        spd: Math.round(Number(baseRes.statBreakdown?.compiledSpd || 0)),
        hp: Math.round(Number(baseRes.statBreakdown?.compiledMaxHp || 0)),
      },
    });

    if (p.evo) {
      const evoRes = await computePetECP(id, { stage: 'chan_than', includeSignatureSet: false });
      ecpEvoById.set(id, {
        ecp: Math.round(Number(evoRes.totalEcp || 0)),
        stats_lv100: {
          atk: Math.round(Number(evoRes.statBreakdown?.compiledAtk || 0)),
          def: Math.round(Number(evoRes.statBreakdown?.compiledDef || 0)),
          spd: Math.round(Number(evoRes.statBreakdown?.compiledSpd || 0)),
          hp: Math.round(Number(evoRes.statBreakdown?.compiledMaxHp || 0)),
        },
      });
    }

    if (publicHnSet.has(id)) {
      const hnRes = await computePetECP(id, { stage: 'hon_nguyen', includeSignatureSet: true });
      const ecpInt = Math.round(Number(hnRes.totalEcp || 0));
      ecpHnById.set(id, {
        ecp: ecpInt,
        stats_lv100: {
          atk: Math.round(Number(hnRes.statBreakdown?.compiledAtk || 0)),
          def: Math.round(Number(hnRes.statBreakdown?.compiledDef || 0)),
          spd: Math.round(Number(hnRes.statBreakdown?.compiledSpd || 0)),
          hp: Math.round(Number(hnRes.statBreakdown?.compiledMaxHp || 0)),
        },
      });
      p.ecp_v30 = ecpInt;
      p.meta_v30_rank = top20RankById.get(id) || null;
      p.is_new_v30 = v30NewIds.has(id);
    }
  }

  for (const p of pets) {
    if (typeof p.ecp_v30 !== 'number') p.ecp_v30 = null;
    if (typeof p.meta_v30_rank !== 'number') p.meta_v30_rank = null;
    if (typeof p.is_new_v30 !== 'boolean') p.is_new_v30 = v30NewIds.has(p.pet_type);
  }

  // 1. FULL Hồn Nguyên Tier List (#1..#73: Top 20 exact calibrated Meta order + #21..#73 by SuMi-ECP v3.0)
  const restHnIds = publicHnIds
    .filter((id) => !top20RankById.has(id))
    .sort((a, b) => (ecpHnById.get(b)?.ecp || 0) - (ecpHnById.get(a)?.ecp || 0) || a.localeCompare(b));
  const fullHnOrder = [...META_V30_TOP20_ORDER, ...restHnIds];

  const tierlistHonNguyen = fullHnOrder.map((id, idx) => {
    const rank = idx + 1;
    const p = petByType.get(id);
    const ecpRec = ecpHnById.get(id);
    if (!p || !ecpRec) {
      throw new Error(`buildMetaV30Data: missing public HN pet or ECP for ${id}`);
    }
    const fKey = resolveFactionKey(p);
    const fMeta = FACTION_META[fKey] || FACTION_META.beast;
    const tier = resolveHnTierMeta(rank);
    const splashUrl = p.hn?.image_url || p.evo?.image_url || p.image_url;
    const medallionUrl = p.hon_nguyen_icon_url || splashUrl;
    return {
      rank,
      tier_key: tier.tier_key,
      tier_label: tier.tier_label,
      form_key: 'hn',
      tier_icon_key: 'hon_nguyen',
      rarity_label: 'Hồn Nguyên',
      pet_type: id,
      pet_name: p.pet_name,
      hon_nguyen_name: p.hn?.hon_nguyen_name || p.pet_name,
      display_name: p.hn?.hon_nguyen_name || p.pet_name,
      element: p.element,
      faction: fKey,
      faction_label: fMeta.short_label,
      faction_name_vi: fMeta.name_vi,
      is_new_v30: v30NewIds.has(id),
      gen_label: p.is_vampire ? 'Ver 3.0 Mới' : (v30NewIds.has(id) ? 'Gen-2 Mới' : 'Gen-1'),
      ecp: ecpRec.ecp,
      stats_lv100: ecpRec.stats_lv100,
      set_kind: p.is_vampire
        ? 'Huyết Vực Cứu Cực 3/3 + Luật 6-Cứu-Cực'
        : 'Chuyên Vũ Cứu Cực 3/3 (Dạng 3)',
      archetype: p.archetype || '',
      hax_skill: p.hax_skill || '',
      genesis_name: p.genesis?.name || '',
      tactical_brief: makeTacticalBrief(p),
      image_url: splashUrl,
      splash_url: splashUrl,
      hn_icon_url: medallionUrl,
      medallion_url: medallionUrl,
      relic_icons: relicIconsByPet.get(id) || [],
    };
  });

  // 2. FULL Chân Thần Tier List (#1..#153 by Chân Thần SuMi-ECP v3.0)
  const evoPetsSorted = publicPets
    .filter((p) => Boolean(p.evo) && ecpEvoById.has(p.pet_type))
    .sort((a, b) => (ecpEvoById.get(b.pet_type)?.ecp || 0) - (ecpEvoById.get(a.pet_type)?.ecp || 0) || a.pet_type.localeCompare(b.pet_type));

  const tierlistChanThan = evoPetsSorted.map((p, idx) => {
    const rank = idx + 1;
    const ecpRec = ecpEvoById.get(p.pet_type);
    const fKey = resolveFactionKey(p);
    const fMeta = FACTION_META[fKey] || FACTION_META.beast;
    const tier = resolveEvoTierMeta(rank);
    const splashUrl = p.evo?.image_url || p.image_url;
    const evoName = p.evo?.evolved_name || p.pet_name;
    return {
      rank,
      tier_key: tier.tier_key,
      tier_label: tier.tier_label,
      form_key: 'evo',
      tier_icon_key: 'evolved_supreme',
      rarity_label: 'Chân Thần',
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      display_name: evoName,
      element: p.element,
      faction: fKey,
      faction_label: fMeta.short_label,
      faction_name_vi: fMeta.name_vi,
      is_new_v30: v30NewIds.has(p.pet_type),
      has_hn: publicHnSet.has(p.pet_type),
      gen_label: p.is_vampire ? 'Ver 3.0 Mới' : (v30NewIds.has(p.pet_type) ? 'Gen-2 Mới' : 'Gen-1'),
      ecp: ecpRec.ecp,
      stats_lv100: ecpRec.stats_lv100,
      set_kind: p.evo?.ultimate?.name ? `Tuyệt Kỹ: ${p.evo.ultimate.name}` : 'Chân Thần Cấp 100 • 10 sao',
      hax_skill: p.hax_skill || '',
      splash_url: splashUrl,
      image_url: splashUrl,
      medallion_url: null,
      relic_icons: [],
    };
  });

  // 3. FULL Bản Gốc Tier List (#1..#293 ALL public pets by Base SuMi-ECP v3.0)
  const basePetsSorted = [...publicPets]
    .filter((p) => ecpBaseById.has(p.pet_type))
    .sort((a, b) => (ecpBaseById.get(b.pet_type)?.ecp || 0) - (ecpBaseById.get(a.pet_type)?.ecp || 0) || a.pet_type.localeCompare(b.pet_type));

  const tierlistBase = basePetsSorted.map((p, idx) => {
    const rank = idx + 1;
    const ecpRec = ecpBaseById.get(p.pet_type);
    const fKey = resolveFactionKey(p);
    const fMeta = FACTION_META[fKey] || FACTION_META.beast;
    const tier = resolveBaseTierMeta(rank);
    const splashUrl = p.image_url;
    return {
      rank,
      tier_key: tier.tier_key,
      tier_label: tier.tier_label,
      form_key: 'base',
      tier_icon_key: p.display_rarity_key || p.rarity_key || 'common',
      rarity_label: p.rarity_label || 'Phàm Phẩm',
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      display_name: p.pet_name,
      element: p.element,
      faction: fKey,
      faction_label: fMeta.short_label,
      faction_name_vi: fMeta.name_vi,
      is_new_v30: v30NewIds.has(p.pet_type),
      has_evo: Boolean(p.evo),
      has_hn: publicHnSet.has(p.pet_type),
      gen_label: p.is_vampire ? 'Ver 3.0 Mới' : (v30NewIds.has(p.pet_type) ? 'Gen-2 Mới' : (p.rarity_label || 'Bản Gốc')),
      ecp: ecpRec.ecp,
      stats_lv100: ecpRec.stats_lv100,
      set_kind: p.role_label || p.species_label || 'Linh Thú Bản Gốc',
      hax_skill: p.hax_skill || '',
      splash_url: splashUrl,
      image_url: splashUrl,
      medallion_url: null,
      relic_icons: [],
    };
  });

  const top20 = tierlistHonNguyen.slice(0, 20);
  const maxEcp = Math.max(...tierlistHonNguyen.map((r) => r.ecp));
  const maxEvoEcp = Math.max(...tierlistChanThan.map((r) => r.ecp));
  const maxBaseEcp = Math.max(...tierlistBase.map((r) => r.ecp));

  const factions = ['angel', 'vampire', 'kemo', 'elf'].map((fKey) => {
    const fMeta = FACTION_META[fKey];
    const inTop5 = top20.filter((r) => r.rank <= 5 && r.faction === fKey);
    const inTop12 = top20.filter((r) => r.rank <= 12 && r.faction === fKey);
    const inTop20 = top20.filter((r) => r.faction === fKey);
    const meanEcpTop20 = inTop20.length
      ? Math.round(inTop20.reduce((s, r) => s + r.ecp, 0) / inTop20.length)
      : 0;
    const champion = inTop20[0] || null;
    return {
      key: fKey,
      name_vi: fMeta.name_vi,
      short_label: fMeta.short_label,
      accent: fMeta.accent,
      identity_vi: fMeta.identity_vi,
      signature_rule_vi: fMeta.signature_rule_vi,
      top5_count: inTop5.length,
      top12_count: inTop12.length,
      top20_count: inTop20.length,
      mean_ecp_top20: meanEcpTop20,
      champion: champion
        ? {
            rank: champion.rank,
            pet_type: champion.pet_type,
            pet_name: champion.pet_name,
            hon_nguyen_name: champion.hon_nguyen_name,
            element: champion.element,
            ecp: champion.ecp,
            hn_icon_url: champion.hn_icon_url,
            image_url: champion.image_url,
          }
        : null,
    };
  });

  const allHonNguyenEcp = [...tierlistHonNguyen]
    .map((r) => ({
      pet_type: r.pet_type,
      pet_name: r.pet_name,
      hon_nguyen_name: r.hon_nguyen_name,
      element: r.element,
      faction: r.faction,
      faction_label: r.faction_label,
      is_new_v30: r.is_new_v30,
      gen_label: r.gen_label,
      meta_rank: r.rank <= 20 ? r.rank : null,
      full_rank: r.rank,
      ecp: r.ecp,
      stats_lv100: r.stats_lv100,
      image_url: r.splash_url,
      splash_url: r.splash_url,
      hn_icon_url: r.hn_icon_url,
      relic_icons: r.relic_icons,
    }))
    .sort((a, b) => b.ecp - a.ecp || a.pet_type.localeCompare(b.pet_type));

  const fuyumiPet = petByType.get('cuu_vi_hong_ho');
  const sovereign = fuyumiPet
    ? {
        pet_type: fuyumiPet.pet_type,
        pet_name: fuyumiPet.pet_name,
        hon_nguyen_name: fuyumiPet.hn?.hon_nguyen_name || fuyumiPet.pet_name,
        element: fuyumiPet.element || 'Hỗn Độn',
        title_vi: 'Độc Bản Tối Thượng — Chủ Nhân Fuyumi (Ngoài Bảng Công Khai)',
        note_vi: 'Sở hữu Đạo Uy Bậc 6 và Hỗn Độn Vực độc bản, đứng tách biệt hoàn toàn phía trên 73 Hồn Nguyên công khai.',
        image_url: fuyumiPet.hn?.image_url || fuyumiPet.image_url,
        hn_icon_url: fuyumiPet.hon_nguyen_icon_url || fuyumiPet.image_url,
        relic_icons: relicIconsByPet.get('cuu_vi_hong_ho') || [],
      }
    : null;

  return {
    version: '3.0',
    ecp_version: ECP_VERSION,
    title_vi: 'Meta Apex & Tier List Toàn Bộ — Ver 3.0',
    subtitle_vi: 'Xếp hạng đầy đủ toàn bộ Linh Thú theo từng cảnh giới (Hồn Nguyên • Chân Thần • Bản Gốc • Đỉnh Cao) với ảnh Splash tương ứng, đủ icon Tộc/Hệ/Cảnh Giới/Trấn Bảo và điểm ECP v3.0.',
    total_public_hon_nguyen: tierlistHonNguyen.length,
    total_public_chan_than: tierlistChanThan.length,
    total_public_pets: tierlistBase.length,
    total_new_v30_pets: v30NewIds.size,
    max_public_ecp: maxEcp,
    max_ecp_by_form: {
      hon_nguyen: maxEcp,
      chan_than: maxEvoEcp,
      base: maxBaseEcp,
      all_peak: maxEcp,
    },
    sovereign,
    factions,
    top20,
    tierlists: {
      hon_nguyen: tierlistHonNguyen,
      chan_than: tierlistChanThan,
      base: tierlistBase,
    },
    all_hon_nguyen_ecp: allHonNguyenEcp,
    pillars: META_PILLARS,
  };
}

export function buildMetaV30Html(cssHash, jsHash, dataHash, metaSummary = {}) {
  const totalHn = Number(metaSummary.total_public_hon_nguyen || 73);
  const totalEvo = Number(metaSummary.total_public_chan_than || 153);
  const totalPets = Number(metaSummary.total_public_pets || 293);
  const totalNew = Number(metaSummary.total_new_v30_pets || 20);
  const maxEcpLabel = Number(metaSummary.max_public_ecp || 241868).toLocaleString('vi-VN');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Tier List Toàn Bộ &amp; Meta Ver 3.0 — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Bảng Xếp Hạng Tier List đầy đủ toàn bộ Linh Thú Ver 3.0 theo từng cảnh giới (Hồn Nguyên ${totalHn}, Chân Thần ${totalEvo}, Bản Gốc ${totalPets}) kèm ảnh Splash tương ứng, biểu tượng Tộc/Hệ/Trấn Bảo và chỉ số Sức Mạnh tất định ECP v3.0.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../styles.css?v=${cssHash}">
</head>
<body data-portal-page="meta">
  <canvas id="fx-cursor-trail" aria-hidden="true"></canvas>
  ${buildSharedHeader({ active: 'meta', base: '..' })}
  <main class="wrap portal-main meta-dossier" id="meta-v30-app">
    <section class="meta-hero" aria-label="Tổng quan Hồ Sơ Meta Ver 3.0">
      <div class="meta-hero-main">
        <div class="meta-kicker">
          <span class="meta-kicker-dot" aria-hidden="true"></span>
          <span>HỒ SƠ CHÍNH THỨC • VER 3.0 MEGA EXPANSION</span>
        </div>
        <h1>Tier List Toàn Bộ &amp; Sức Mạnh ECP v3.0</h1>
        <p class="meta-hero-lead">Bảng xếp hạng đầy đủ toàn bộ Linh Thú theo từng cảnh giới (Hồn Nguyên ${totalHn} • Chân Thần ${totalEvo} • Bản Gốc ${totalPets}), hiển thị đúng ảnh Splash tương ứng, đầy đủ biểu tượng Tộc, Hệ, Cảnh Giới, bộ 3 Trấn Bảo và điểm Sức Mạnh tất định ECP v3.0.</p>
        <div class="meta-hero-actions no-print">
          <a class="btn-primary btn-sm" href="#meta-top20-section">Mở Tier List Đầy Đủ</a>
          <a class="btn-ghost btn-sm" href="#meta-all-ecp-section">Lưới Ảnh Nhanh (${totalHn} HN)</a>
          <button type="button" id="meta-print-btn" class="btn-ghost btn-sm" title="In hoặc lưu thành file PDF chuẩn khổ A4">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <span>In / Lưu PDF</span>
          </button>
        </div>
      </div>
      <div class="meta-kpi-grid" aria-label="Thông số tổng quan Meta Ver 3.0">
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Top #1 Apex</span>
          <strong class="meta-kpi-val num-mono">${maxEcpLabel}</strong>
          <small>ECP • Hỗn Độn Sáng Thế Sứ</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Hồn Nguyên</span>
          <strong class="meta-kpi-val num-mono">${totalHn} Pet</strong>
          <small>Full Splash + 3 Trấn/Huyết Vực</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Chân Thần</span>
          <strong class="meta-kpi-val num-mono">${totalEvo} Pet</strong>
          <small>Xếp trọn từ #1 đến #${totalEvo}</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Toàn Bộ Codex</span>
          <strong class="meta-kpi-val num-mono">${totalPets} Pet</strong>
          <small>Gồm ${totalNew} Pet mới Ver 3.0</small>
        </div>
      </div>
    </section>

    <section class="meta-section" id="meta-factions-section" aria-labelledby="meta-factions-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">01</span>
          <h2 id="meta-factions-heading">Meta Apex Ver 3.0</h2>
        </div>
      </div>
      <div id="meta-apex-bento" class="meta-apex-bento">
        <div class="portal-loading">Đang tải dữ liệu Meta Apex Ver 3.0...</div>
      </div>
    </section>

    <section class="meta-section" id="meta-top20-section" aria-labelledby="meta-top20-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">02</span>
          <h2 id="meta-top20-heading">Bảng Tier List Đầy Đủ Toàn Bộ Ver 3.0</h2>
        </div>
        <p id="meta-tierlist-note" class="meta-sec-note">Chọn cảnh giới để xem toàn bộ bảng xếp hạng kèm ảnh Splash, biểu tượng Tộc, Hệ, Cảnh Giới và điểm ECP v3.0.</p>
      </div>

      <div class="meta-form-switcher no-print" id="meta-form-pills" role="tablist" aria-label="Chọn cảnh giới bảng Tier List">
        <button type="button" class="meta-form-btn active" role="tab" aria-selected="true" data-meta-form="hon_nguyen">
          <span class="meta-form-ic" data-tier-ic="hon_nguyen" aria-hidden="true"></span>
          <span class="meta-form-label">Hồn Nguyên</span>
          <span class="meta-form-count num-mono">${totalHn}</span>
        </button>
        <button type="button" class="meta-form-btn" role="tab" aria-selected="false" data-meta-form="chan_than">
          <span class="meta-form-ic" data-tier-ic="evolved_supreme" aria-hidden="true"></span>
          <span class="meta-form-label">Chân Thần</span>
          <span class="meta-form-count num-mono">${totalEvo}</span>
        </button>
        <button type="button" class="meta-form-btn" role="tab" aria-selected="false" data-meta-form="base">
          <span class="meta-form-ic" data-tier-ic="unique_supreme" aria-hidden="true"></span>
          <span class="meta-form-label">Bản Gốc</span>
          <span class="meta-form-count num-mono">${totalPets}</span>
        </button>
        <button type="button" class="meta-form-btn" role="tab" aria-selected="false" data-meta-form="all_peak">
          <span class="meta-form-ic" data-tier-ic="mythic" aria-hidden="true"></span>
          <span class="meta-form-label">Đỉnh Cao</span>
          <span class="meta-form-count num-mono">${totalPets}</span>
        </button>
      </div>

      <div class="meta-toolbar no-print" aria-label="Bộ lọc bảng Tier List">
        <div class="meta-filter-pills" id="meta-faction-pills" role="group" aria-label="Lọc theo Tộc">
          <button type="button" class="kind-pill active" aria-pressed="true" data-meta-faction="">Tất cả (${totalHn})</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="angel">Angel</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="vampire">Vampire</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="kemo">Thú Nhân</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="elf">Elf</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="beast">Linh Thú</button>
        </div>
        <div class="meta-toolbar-right">
          <label class="meta-toggle-check">
            <input type="checkbox" id="meta-only-new">
            <span>Chỉ Pet mới V3.0</span>
          </label>
          <select id="meta-element-filter" class="portal-select meta-el-select" aria-label="Lọc theo Hệ Nguyên Tố">
            <option value="">Tất cả 10 Hệ</option>
            <option value="Hỗn Độn">Hệ Hỗn Độn</option>
            <option value="Hư Không">Hệ Hư Không</option>
            <option value="Quang">Hệ Quang</option>
            <option value="Ám">Hệ Ám</option>
            <option value="Lôi">Hệ Lôi</option>
            <option value="Kim">Hệ Kim</option>
            <option value="Mộc">Hệ Mộc</option>
            <option value="Thủy">Hệ Thủy</option>
            <option value="Hỏa">Hệ Hỏa</option>
            <option value="Thổ">Hệ Thổ</option>
          </select>
          <select id="meta-sort-mode" class="portal-select" aria-label="Chế độ sắp xếp Tier List">
            <option value="rank">Hạng Tier List (#1 -&gt; Cuối)</option>
            <option value="ecp">Điểm ECP (Cao -&gt; Thấp)</option>
            <option value="atk">ATK Cao -&gt; Thấp</option>
            <option value="def">DEF Cao -&gt; Thấp</option>
            <option value="spd">SPD Cao -&gt; Thấp</option>
            <option value="hp">HP Cao -&gt; Thấp</option>
          </select>
          <input id="meta-search-input" class="portal-input" type="search" placeholder="Tìm tên Linh Thú, Hệ, kỹ năng..." aria-label="Tìm kiếm trong Tier List">
        </div>
      </div>
      <div id="meta-top20-summary" class="filter-summary" role="status" aria-live="polite" aria-atomic="true"></div>
      <div id="meta-top20-root" class="meta-top20-root">
        <div class="portal-loading">Đang dựng bảng Tier List toàn bộ...</div>
      </div>
    </section>

    <section class="meta-section" id="meta-pillars-section" aria-labelledby="meta-pillars-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">03</span>
          <h2 id="meta-pillars-heading">Bốn Trụ Cột Cơ Chế Meta Ver 3.0</h2>
        </div>
        <p class="meta-sec-note">Tóm lược hệ thống tính điểm ECP v3.0, Luật 6-Cứu-Cực Vampire, 90 trang bị mới và chuẩn giao tranh 60 hiệp.</p>
      </div>
      <div id="meta-pillars-root" class="meta-pillars-grid"></div>
    </section>

    <section class="meta-section" id="meta-all-ecp-section" aria-labelledby="meta-all-ecp-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">04</span>
          <h2 id="meta-all-ecp-heading">Lưới Ảnh Hồn Nguyên &amp; Tra Cứu Nhanh (${totalHn} Pet)</h2>
        </div>
        <p class="meta-sec-note">Chế độ thẻ trực quan toàn bộ ${totalHn} Linh Thú Hồn Nguyên sắp theo điểm Sức Mạnh tất định ECP v3.0.</p>
      </div>
      <div class="meta-toolbar no-print">
        <input id="meta-all-search" class="portal-input" type="search" placeholder="Tìm nhanh trong ${totalHn} Hồn Nguyên (tên, tộc, hệ)..." aria-label="Tìm trong toàn bộ Hồn Nguyên">
        <select id="meta-all-faction" class="portal-select" aria-label="Lọc tộc trong danh bạ ECP">
          <option value="">Tất cả Tộc (${totalHn})</option>
          <option value="angel">Thiên Thần (Angel)</option>
          <option value="vampire">Huyết Tộc (Vampire)</option>
          <option value="kemo">Thú Nhân (Kemonomimi)</option>
          <option value="elf">Tinh Linh (Elf)</option>
          <option value="beast">Thuần Linh Thú</option>
        </select>
        <button type="button" id="meta-all-toggle-btn" class="btn-ghost btn-sm" aria-expanded="false">Mở lưới ảnh đầy đủ (${totalHn} Pet)</button>
      </div>
      <div id="meta-all-ecp-root" class="meta-all-ecp-root hidden"></div>
    </section>
  </main>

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

  <div id="hd-zoom-modal" class="zoom-backdrop hidden" role="dialog" aria-modal="true" aria-label="Xem ảnh HD gốc">
    <div class="zoom-card">
      <div class="zoom-head">
        <span id="zoom-title">Ảnh Độ Nét Cao</span>
        <button type="button" id="zoom-close" class="btn-ghost btn-sm">Đóng (Esc)</button>
      </div>
      <img id="zoom-img" alt="Chân dung HD">
    </div>
  </div>
  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
  <script src="../app.js?v=${jsHash}" defer></script>
</body>
</html>`;
}
