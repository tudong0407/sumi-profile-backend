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
  'hai_trieu_thien_su_angel',
  'quang_minh_linh_loc_co',
  'huyet_to_nu_so_vampire',
  'co_moc_u_lam_elf',
  'thien_hoa_chuc_phuc_angel',
  'canh_kim_than_su_angel',
  'thanh_moc_sinh_menh_angel',
  'xich_hong_cong_chua_vampire',
  'thien_quang_doa_lac_elf',
  'u_huyet_co_nuong_vampire',
  'hu_khong_ngan_diep_co',
  'cuu_thien_loi_ung_co',
  'huyet_nguyet_ba_tuoc_vampire',
  'hu_vo_doan_tuyet_elf',
  'vinh_da_huyen_mieu_co',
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
    identity_vi: 'Tốc độ khởi phát đỉnh cao (SPD 690-770), dẫn đầu mặt bằng toàn cục và giữ vị thế Đỉnh #1 Công Khai cùng bộ Chuyên Vũ Vạn Tương 1.14x.',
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
    title: 'Thuật Toán SuMi-ECP v3.0 (Tất Định)',
    badge: 'Đo Lực Chiến Chuẩn',
    summary: 'Chỉ số sức mạnh SuMi-ECP v3.0 được tính tất định 100% (không RNG) từ 2 tầng: Chỉ số biên dịch thực tế Lv.100 10 sao kèm bộ trang bị chuẩn × Hệ số tổng hợp 5 trục kỹ năng (Công, Thủ, Duy Trì, Khống Chế & Tốc, Cộng Hưởng Sáng Thế).',
    points: [
      'Cùng một Linh Thú và cảnh giới luôn trả về duy nhất một điểm ECP nhất quán, đánh giá công bằng giữa DPS, Tank, Support và Hybrid.',
      'Mỗi Tộc có cấu trúc chỉ số khác nhau (ví dụ Vampire ưu tiên HP/ATK cao và DEF/SPD thấp nên điểm ECP mang bản sắc riêng), hãy kết hợp cả điểm ECP lẫn lối chơi khắc chế khi xây đội hình.',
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
      'Đài Quay Trấn (/quaytran) hợp nhất toàn bộ 73 Pet Hồn Nguyên / 219 Trấn Cứu Cực công khai (gồm cả 15 Huyết Vực Cứu Cực) với tỉ lệ 0.0065% miễn Luck & Pity cứng 9.580.',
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

function resolveTierMeta(rank) {
  if (rank === 1) {
    return { tier_key: 'apex_sovereign', tier_label: 'Đỉnh #1 Công Khai' };
  }
  if (rank <= 5) {
    return { tier_key: 'top5_quartet', tier_label: 'Ngũ Đại Tứ Tộc Mới' };
  }
  if (rank <= 12) {
    return { tier_key: 'top12_apex', tier_label: 'Thập Nhị Đỉnh Phong' };
  }
  return { tier_key: 'top20_elite', tier_label: 'Top 20 Tinh Anh' };
}

function makeTacticalBrief(pet) {
  const parts = [];
  if (pet.archetype) parts.push(pet.archetype);
  if (pet.hax_skill) parts.push(`HAX: ${pet.hax_skill}`);
  if (pet.genesis?.name) parts.push(`Thần Kỹ: ${pet.genesis.name}`);
  return parts.join(' • ');
}

/**
 * Computes deterministic SuMi-ECP v3.0 for all 73 public Hồn Nguyên pets,
 * attaches `ecp_v30` to `pets` array entries in-place, and returns the
 * strictly sanitized public Meta Ver 3.0 dossier payload (ZERO win rates / deltas).
 */
export async function buildMetaV30Data(pets = []) {
  const petByType = new Map(pets.map((p) => [p.pet_type, p]));
  const v30NewIds = new Set([
    ...(cat.V30_VAMPIRE_PETS || []).map((p) => p.pet_type),
    ...(cat.V30_GEN2_PETS || []).map((p) => p.pet_type),
  ]);
  const publicHnIds = Object.keys(cat.V20_HON_NGUYEN_EVOLUTIONS || {});
  const rankById = new Map(META_V30_TOP20_ORDER.map((id, idx) => [id, idx + 1]));

  const ecpById = new Map();
  for (const id of publicHnIds) {
    const res = await computePetECP(id, { stage: 'hon_nguyen', includeSignatureSet: true });
    const ecpInt = Math.round(Number(res.totalEcp || 0));
    ecpById.set(id, {
      ecp: ecpInt,
      stats_lv100: {
        atk: Math.round(Number(res.statBreakdown?.compiledAtk || 0)),
        def: Math.round(Number(res.statBreakdown?.compiledDef || 0)),
        spd: Math.round(Number(res.statBreakdown?.compiledSpd || 0)),
        hp: Math.round(Number(res.statBreakdown?.compiledMaxHp || 0)),
      },
    });
    const wikiPet = petByType.get(id);
    if (wikiPet) {
      wikiPet.ecp_v30 = ecpInt;
      wikiPet.meta_v30_rank = rankById.get(id) || null;
      wikiPet.is_new_v30 = v30NewIds.has(id);
    }
  }

  for (const p of pets) {
    if (typeof p.ecp_v30 !== 'number') p.ecp_v30 = null;
    if (typeof p.meta_v30_rank !== 'number') p.meta_v30_rank = null;
    if (typeof p.is_new_v30 !== 'boolean') p.is_new_v30 = v30NewIds.has(p.pet_type);
  }

  const top20 = META_V30_TOP20_ORDER.map((id, idx) => {
    const rank = idx + 1;
    const p = petByType.get(id);
    const ecpRec = ecpById.get(id);
    if (!p || !ecpRec) {
      throw new Error(`buildMetaV30Data: missing public HN pet or ECP for ${id}`);
    }
    const fKey = resolveFactionKey(p);
    const fMeta = FACTION_META[fKey] || FACTION_META.beast;
    const tier = resolveTierMeta(rank);
    return {
      rank,
      tier_key: tier.tier_key,
      tier_label: tier.tier_label,
      pet_type: id,
      pet_name: p.pet_name,
      hon_nguyen_name: p.hn?.hon_nguyen_name || p.pet_name,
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
      image_url: p.hn?.image_url || p.image_url,
      hn_icon_url: p.hon_nguyen_icon_url || p.hn?.image_url || p.image_url,
    };
  });

  const maxEcp = Math.max(...top20.map((r) => r.ecp));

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
            ecp: champion.ecp,
            hn_icon_url: champion.hn_icon_url,
            image_url: champion.image_url,
          }
        : null,
    };
  });

  const allHonNguyenEcp = publicHnIds
    .map((id) => {
      const p = petByType.get(id);
      const ecpRec = ecpById.get(id);
      const fKey = resolveFactionKey(p);
      const fMeta = FACTION_META[fKey] || FACTION_META.beast;
      return {
        pet_type: id,
        pet_name: p?.pet_name || id,
        hon_nguyen_name: p?.hn?.hon_nguyen_name || p?.pet_name || id,
        element: p?.element || '',
        faction: fKey,
        faction_label: fMeta.short_label,
        is_new_v30: v30NewIds.has(id),
        gen_label: p?.is_vampire ? 'Ver 3.0 Mới' : (v30NewIds.has(id) ? 'Gen-2 Mới' : 'Gen-1'),
        meta_rank: rankById.get(id) || null,
        ecp: ecpRec.ecp,
        stats_lv100: ecpRec.stats_lv100,
        hn_icon_url: p?.hon_nguyen_icon_url || p?.hn?.image_url || p?.image_url || null,
      };
    })
    .sort((a, b) => b.ecp - a.ecp || a.pet_type.localeCompare(b.pet_type));

  const fuyumiPet = petByType.get('cuu_vi_hong_ho');
  const sovereign = fuyumiPet
    ? {
        pet_type: fuyumiPet.pet_type,
        pet_name: fuyumiPet.pet_name,
        hon_nguyen_name: fuyumiPet.hn?.hon_nguyen_name || fuyumiPet.pet_name,
        title_vi: 'Độc Bản Tối Thượng — Chủ Nhân Fuyumi (Ngoài Bảng Công Khai)',
        note_vi: 'Sở hữu Đạo Uy Bậc 6 và Hỗn Độn Vực độc bản, đứng tách biệt hoàn toàn phía trên 73 Hồn Nguyên công khai.',
        image_url: fuyumiPet.hn?.image_url || fuyumiPet.image_url,
        hn_icon_url: fuyumiPet.hon_nguyen_icon_url || fuyumiPet.image_url,
      }
    : null;

  return {
    version: '3.0',
    ecp_version: ECP_VERSION,
    title_vi: 'Hồ Sơ Meta Chiến Đấu — SuMi Ver 3.0',
    subtitle_vi: 'Toàn cảnh cấu trúc Tứ Tộc Đỉnh Phong, Top 20 Hồn Nguyên Công Khai và chỉ số Sức Mạnh tất định SuMi-ECP v3.0.',
    total_public_hon_nguyen: publicHnIds.length,
    total_new_v30_pets: v30NewIds.size,
    max_public_ecp: maxEcp,
    sovereign,
    factions,
    top20,
    all_hon_nguyen_ecp: allHonNguyenEcp,
    pillars: META_PILLARS,
  };
}

export function buildMetaV30Html(cssHash, jsHash, dataHash, metaSummary = {}) {
  const totalHn = Number(metaSummary.total_public_hon_nguyen || 73);
  const totalNew = Number(metaSummary.total_new_v30_pets || 20);
  const maxEcpLabel = Number(metaSummary.max_public_ecp || 196634).toLocaleString('vi-VN');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="sumi-wiki-v" content="${dataHash}">
  <title>Hồ Sơ Meta Ver 3.0 &amp; SuMi-ECP — SuMi Wiki Ver 3.0</title>
  <meta name="description" content="Hồ sơ Meta chiến đấu chính thức SuMi Ver 3.0: Top 20 Hồn Nguyên công khai, Ngũ Đại Tứ Tộc Mới (Angel, Vampire, Thú Nhân, Elf), chỉ số sức mạnh tất định SuMi-ECP v3.0 trên toàn bộ ${totalHn} Hồn Nguyên và hệ sinh thái Luật 6-Cứu-Cực.">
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
        <h1>Hồ Sơ Meta Chiến Đấu &amp; Sức Mạnh SuMi-ECP v3.0</h1>
        <p class="meta-hero-lead">Toàn cảnh bảng xếp hạng Top 20 Hồn Nguyên công khai, cấu trúc Ngũ Đại Tứ Tộc Mới (Angel • Vampire • Thú Nhân • Elf) và điểm Sức Mạnh tất định SuMi-ECP v3.0 tại cảnh giới Lv.100 10 sao full Trấn Cứu Cực / Huyết Vực.</p>
        <div class="meta-hero-actions no-print">
          <a class="btn-primary btn-sm" href="#meta-top20-section">Xem Bảng Top 20</a>
          <a class="btn-ghost btn-sm" href="#meta-all-ecp-section">Tra Cứu ${totalHn} Hồn Nguyên ECP</a>
          <button type="button" id="meta-print-btn" class="btn-ghost btn-sm" title="In hoặc lưu thành file PDF chuẩn khổ A4">
            <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <span>In / Lưu PDF</span>
          </button>
        </div>
      </div>
      <div class="meta-kpi-grid" aria-label="Thông số tổng quan Meta Ver 3.0">
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Đỉnh Công Khai</span>
          <strong class="meta-kpi-val num-mono">${maxEcpLabel}</strong>
          <small>ECP • Hỗn Độn Sáng Thế Sứ</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Ngũ Đại Tứ Tộc</span>
          <strong class="meta-kpi-val num-mono">4 / 4 Tộc</strong>
          <small>100% Linh Thú Mới Ver 3.0</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Linh Thú Mới V3.0</span>
          <strong class="meta-kpi-val num-mono">${totalNew} Bé</strong>
          <small>15 Gen-2 + 5 Huyết Tộc</small>
        </div>
        <div class="meta-kpi-card">
          <span class="meta-kpi-label">Hồn Nguyên Công Khai</span>
          <strong class="meta-kpi-val num-mono">${totalHn} Pet</strong>
          <small>Đo chuẩn SuMi-ECP v3.0</small>
        </div>
      </div>
    </section>

    <section class="meta-section" id="meta-factions-section" aria-labelledby="meta-factions-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">01</span>
          <h2 id="meta-factions-heading">Đỉnh #1 Công Khai &amp; Tứ Tộc Apex Ver 3.0</h2>
        </div>
        <p class="meta-sec-note">Mỗi tộc đều sở hữu đại diện mới ngay trong Top 5 và phân bổ đối xứng 5 / 5 / 5 / 5 trong Top 20.</p>
      </div>
      <div id="meta-apex-bento" class="meta-apex-bento">
        <div class="portal-loading">Đang tải dữ liệu Tứ Tộc Ver 3.0...</div>
      </div>
      <div id="meta-sovereign-note" class="meta-sovereign-banner hidden"></div>
    </section>

    <section class="meta-section" id="meta-top20-section" aria-labelledby="meta-top20-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">02</span>
          <h2 id="meta-top20-heading">Bảng Xếp Hạng Top 20 Hồn Nguyên Ver 3.0</h2>
        </div>
        <p class="meta-sec-note">Đo ở Lv.100 10 sao, full Trấn Cứu Cực Dạng 3 (hoặc bộ 3/3 Huyết Vực Cứu Cực). Chỉ hiển thị điểm Sức Mạnh SuMi-ECP v3.0.</p>
      </div>
      <div class="meta-toolbar no-print" aria-label="Bộ lọc bảng xếp hạng Top 20">
        <div class="meta-filter-pills" id="meta-faction-pills" role="group" aria-label="Lọc theo Tộc">
          <button type="button" class="kind-pill active" aria-pressed="true" data-meta-faction="">Tất cả (20)</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="angel">Angel (5)</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="vampire">Vampire (5)</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="kemo">Thú Nhân (5)</button>
          <button type="button" class="kind-pill" aria-pressed="false" data-meta-faction="elf">Elf (5)</button>
        </div>
        <div class="meta-toolbar-right">
          <label class="meta-toggle-check">
            <input type="checkbox" id="meta-only-new">
            <span>Chỉ Pet mới V3.0</span>
          </label>
          <select id="meta-sort-mode" class="portal-select" aria-label="Chế độ sắp xếp Top 20">
            <option value="rank">Hạng Meta (#1 -&gt; #20)</option>
            <option value="ecp">Điểm ECP (Cao -&gt; Thấp)</option>
          </select>
          <input id="meta-search-input" class="portal-input" type="search" placeholder="Tìm tên Linh Thú, Hệ, kỹ năng..." aria-label="Tìm kiếm trong Top 20">
        </div>
      </div>
      <div id="meta-top20-summary" class="filter-summary" role="status" aria-live="polite"></div>
      <div id="meta-top20-root" class="meta-top20-root">
        <div class="portal-loading">Đang dựng bảng Top 20...</div>
      </div>
    </section>

    <section class="meta-section" id="meta-pillars-section" aria-labelledby="meta-pillars-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">03</span>
          <h2 id="meta-pillars-heading">Bốn Trụ Cột Cơ Chế Meta Ver 3.0</h2>
        </div>
        <p class="meta-sec-note">Tóm lược hệ thống tính điểm SuMi-ECP v3.0, Luật 6-Cứu-Cực Vampire, 90 trang bị mới và chuẩn giao tranh 60 hiệp.</p>
      </div>
      <div id="meta-pillars-root" class="meta-pillars-grid"></div>
    </section>

    <section class="meta-section" id="meta-all-ecp-section" aria-labelledby="meta-all-ecp-heading">
      <div class="meta-sec-head">
        <div>
          <span class="meta-sec-index">04</span>
          <h2 id="meta-all-ecp-heading">Tra Cứu Sức Mạnh SuMi-ECP v3.0 (${totalHn} Hồn Nguyên Công Khai)</h2>
        </div>
        <p class="meta-sec-note">Danh bạ toàn bộ ${totalHn} Linh Thú Hồn Nguyên công khai sắp theo điểm Sức Mạnh tất định SuMi-ECP v3.0.</p>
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
        <button type="button" id="meta-all-toggle-btn" class="btn-ghost btn-sm" aria-expanded="false">Mở danh bạ đầy đủ (${totalHn} Pet)</button>
      </div>
      <div id="meta-all-ecp-root" class="meta-all-ecp-root hidden"></div>
    </section>
  </main>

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
