import * as cat from '../src/data/catalog.js';
import { V14_EXPLORER_MAPS } from '../src/data/v14ExpansionCatalog.js';
import { CHANGELOGS, LATEST_VERSION } from '../src/data/changelogs.js';
import {
  TOURNAMENT_DAILY_RUNS,
  TOURNAMENT_MAX_STAGE,
  TOURNAMENT_BOSS_STAGES,
  TOURNAMENT_REWARD_LT_HARD_CAP,
  TOURNAMENT_BANNER_FILE,
  TOURNAMENT_CREST_FILE,
  TOURNAMENT_GRAND_CHEST_FILE,
  TOURNAMENT_CARD_ICONS,
  TOURNAMENT_CHAPTERS,
  TOURNAMENT_STAGE_SPECS,
  computeTournamentStageRewardSpec,
} from '../src/data/v22TournamentCatalog.js';
import { buildCommandsCatalog } from './wiki_v2_2_commands_catalog.mjs';

function stripDiscordTags(text = '') {
  return String(text || '')
    .replace(/(\d+)\s*★/g, '$1 Sao')
    .replace(/★/g, ' Sao ')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeLegacyPortalText(text = '') {
  return stripDiscordTags(text)
    .replace(/\/alchemy\b/gi, '/luyendan')
    .replace(/\/clan\b/gi, '/giatoc')
    .replace(/\/quest\b/gi, '/nhiemvu')
    .replace(/48\s*h\b/gi, '6 giờ')
    .replace(/48\s*giờ(?![\p{L}])/giu, '6 giờ')
    .replace(/tài xỉu|đoán số/gi, 'minigame');
}

export function buildPortalDatasets(resolveR2, r2Manifest = {}) {
  const safeR2 = (relPath) => (r2Manifest[relPath] ? resolveR2(relPath) : '');

  // 1. Roles & Cosmetics (Tab 40 Roles Quyền Năng + Tab Khung Viền & Ảnh Nền /frames)
  const roles = (cat.GACHA_ROLE_CATALOG || []).map((r) => {
    const buff = cat.ROLE_BUFF_CONFIG?.[r.role_id] || {};
    return {
      role_id: r.role_id,
      name: stripDiscordTags(r.name || r.role_name || r.role_id),
      rarity_key: r.rarity_key || 'common',
      rarity_label: r.rarity_label || r.rarity || '',
      discord_perms: stripDiscordTags(r.discord_perms || ''),
      chat_exp_pct: Number(buff.chat_exp_pct || 0),
      voice_exp_pct: Number(buff.voice_exp_pct || 0),
      lt_bonus_pct: Number(buff.lt_bonus_pct || 0),
      luck_pct: Number(buff.luck_pct || 0),
      description: stripDiscordTags(r.description || ''),
    };
  });

  const levelMilestones = (cat.LEVEL_ROLE_MILESTONES || []).map((m) => ({
    level: m.level,
    name: stripDiscordTags(m.name || m.role_name || `Lv.${m.level}`),
    perms: stripDiscordTags(cat.LEVEL_ROLE_DISCORD_PERMS?.[m.level] || ''),
  }));

  const frames = (cat.AVATAR_FRAMES || []).map((f) => {
    const fid = f.frame_id;
    const rel = `assets/frames/${fid}.webp`;
    const pngRel = `assets/frames/${fid}.png`;
    const qlRel = `assets/quanli/frames/${fid}.png`;
    const qlWebpRel = `assets/quanli/frames/${fid}.webp`;
    const defaultImg = fid === 'default' ? safeR2('assets/badges/su_realm_star.webp') : '';
    return {
      frame_id: fid,
      name: stripDiscordTags(f.name || fid),
      rarity: stripDiscordTags(f.rarity || ''),
      rarity_key: f.rarity_key || 'common',
      price: Number(f.price || 0),
      description: stripDiscordTags(f.description || ''),
      image_url: safeR2(rel) || safeR2(pngRel) || safeR2(qlRel) || safeR2(qlWebpRel) || defaultImg || '',
    };
  });

  const rolesCosmeticsData = {
    roles,
    level_milestones: levelMilestones,
    frames,
  };

  // 2. Guides Data (Toàn bộ 10 chuyên mục /wiki + V2.0 + V2.1)
  const explorerMaps = (V14_EXPLORER_MAPS || []).map((m) => ({
    id: m.map_id,
    name: stripDiscordTags(m.name || m.map_id),
    min_level: Number(m.min_level || 1),
    duration_hours: Number(m.duration_hours || 1),
    stamina_cost: Number(m.stamina_cost || 0),
    image_url: safeR2(`assets/maps/${m.map_id}.webp`) || safeR2(`assets/maps/${m.map_id}.jpg`) || '',
  }));

  const tournamentChapters = (TOURNAMENT_CHAPTERS || []).map((ch) => {
    const bossSpec = TOURNAMENT_STAGE_SPECS?.[ch.bossStage - 1] || null;
    const rewardSpec = computeTournamentStageRewardSpec(ch.bossStage);
    const minPower = TOURNAMENT_STAGE_SPECS?.[ch.minStage - 1]?.target_power || 0;
    const maxPower = bossSpec?.target_power || 0;
    const tierNote = ch.cardTier === 'tier1'
      ? 'Thẻ Pháp Bảo Linh/Tiên/Thần Thoại thường, Linh Vực + Thần Thức, Đá Thức Tỉnh (+10 Lv, +1 Sao, Ấn C->B->A)'
      : ch.cardTier === 'tier2'
        ? 'Thẻ Đồ Độc Nhất ảo, Thần Cảnh, Ấn S, Đột Phá Chân Thần Pet & Vũ Khí Chân Thần'
        : 'Đột Phá Hồn Nguyên Đỉnh Phong ảo, Bộ Chân Thần Full Set, Tam Vị Lãnh Địa Độc Nhất & Ấn Thần Thoại cộng dồn';
    return {
      chapter: ch.chapter,
      roman: ch.roman,
      title: `Chương ${ch.roman}: ${ch.name}`,
      stage_range: `Ải ${ch.minStage}–${ch.maxStage}`,
      boss_stage: ch.bossStage,
      boss_title: ch.bossTitle,
      boss_pet_name: stripDiscordTags(bossSpec?.primary_enemy?.pet?.pet_name || ch.bossTitle),
      power_range_solo: `${Math.round(minPower / 1000)}k -> ${Math.round(maxPower / 1000)}k`,
      boss_base_lt: rewardSpec.base_lt,
      card_tier: ch.cardTier,
      summary: `Lực Solo ~${Math.round(minPower / 1000)}k -> ${Math.round(maxPower / 1000)}k • Trùm Ải ${ch.bossStage}: ${ch.bossTitle} (${stripDiscordTags(bossSpec?.primary_enemy?.pet?.pet_name || '')}) • Thưởng mốc gốc ${Number(rewardSpec.base_lt || 0).toLocaleString('vi-VN')} LT • Bể thẻ: ${tierNote}.`,
    };
  });

  const tournamentShowcase = {
    max_stage: TOURNAMENT_MAX_STAGE,
    daily_runs: TOURNAMENT_DAILY_RUNS,
    boss_stages: [...TOURNAMENT_BOSS_STAGES],
    lt_hard_cap: TOURNAMENT_REWARD_LT_HARD_CAP,
    banner_url: safeR2(TOURNAMENT_BANNER_FILE),
    crest_url: safeR2(TOURNAMENT_CREST_FILE),
    grand_chest_url: safeR2(TOURNAMENT_GRAND_CHEST_FILE),
    card_icons: {
      weapon: safeR2(TOURNAMENT_CARD_ICONS.weapon),
      blessing: safeR2(TOURNAMENT_CARD_ICONS.blessing),
      ascension: safeR2(TOURNAMENT_CARD_ICONS.ascension),
    },
    party_scaling: [
      { mode: 'Solo 1v1 / 1vBoss', party_size: 1, hp_mult: 1.0, atk_mult: 1.0, aoe_splash_pct: 0 },
      { mode: 'Party 2p (2v2 / 2vBoss)', party_size: 2, hp_mult: 1.85, atk_mult: 1.15, aoe_splash_pct: 0 },
      { mode: 'Party 3p (3v3 / 3vBoss)', party_size: 3, hp_mult: 2.65, atk_mult: 1.28, aoe_splash_pct: 30 },
    ],
    chapters: tournamentChapters,
    stages: (TOURNAMENT_STAGE_SPECS || []).map((st) => {
      const rw = computeTournamentStageRewardSpec(st.stage);
      return {
        stage: st.stage,
        chapter: st.chapter,
        chapter_roman: st.chapter_roman,
        chapter_name: st.chapter_name,
        is_boss: Boolean(st.is_boss),
        target_power: st.target_power,
        guardian_title: stripDiscordTags(st.guardian_title),
        enemy_pet_type: st.primary_enemy?.pet?.pet_type || '',
        enemy_pet_name: stripDiscordTags(st.primary_enemy?.pet?.pet_name || ''),
        enemy_element: st.primary_enemy?.pet?.element || '',
        base_lt: rw.base_lt,
        forge_reset_chance_pct: Number(((rw.unique_forge_reset_card_chance || 0) * 100).toFixed(2)),
      };
    }),
  };

  const guidesData = {
    version: LATEST_VERSION,
    updated_at: '2026-12-06',
    categories: [
      {
        id: 'overview',
        title: 'Tổng Quan & Lộ Trình Tân Thủ (Lv.1 - Endgame)',
        badge: 'Khởi Đầu',
        summary: 'Lộ trình tu hành từ ngày đầu tiên: tạo hồ sơ tự động qua Chat/Voice, nhận pet Hóa Thạch Nham Nham Thú, điểm danh, quay số và lên đồ.',
        image_url: safeR2('assets/badges/su_fox_mascot.webp') || safeR2('assets/pets/cuu_vi_hong_ho.webp'),
        steps: [
          { label: 'Bước 1 — Khởi tạo & Nhận thưởng', detail: 'Chat hoặc vào Voice lần đầu để tự tạo hồ sơ Lv.1. Dùng /daily nhận Linh Thạch và /updates nhận quà mở bản.' },
          { label: 'Bước 2 — Quay Trang Bị & Pet', detail: 'Dùng /roll hoặc /autoroll (phụ phí +5%) để tìm Pet, Pháp Bảo (Vũ Khí / Bảo Ngọc / Linh Hồn) và Linh Vực.' },
          { label: 'Bước 3 — Lắp Bộ & So Kèo', detail: 'Dùng /inv để quản lý Bộ 1 / Bộ 2 / Bộ 3, dùng /testbuild để thử kèo giữa các bộ trang bị miễn phí.' },
          { label: 'Bước 4 — Kinh Doanh & Tiến Hóa', detail: 'Mở quán tại /quanli từ Lv.5, trồng linh thảo /farm, luyện đan /luyendan và tiến hóa Chân Thần / Hồn Nguyên tại /tienhoa.' },
        ],
      },
      {
        id: 'realms',
        title: 'Cảnh Giới Tu Luyện & 8 Mốc Level',
        badge: 'Cảnh Giới',
        summary: 'Hệ thống Cảnh Giới từ Luyện Khí đến Chân Thần, mở khóa quyền năng server ở các mốc Lv.5, Lv.15, Lv.25, Lv.35, Lv.45, Lv.60, Lv.80, Lv.100.',
        steps: [
          { label: 'Nguồn EXP chính', detail: 'Chat (23-35 EXP/45s), Voice (85-135 EXP/5p), Điểm Danh /daily, Nhiệm Vụ /nhiemvu và Tháp Thí Luyện.' },
          { label: 'Mở Khóa Ô Quán /quanli', detail: 'Đạt các mốc Lv.5, Lv.20, Lv.45, Lv.70 để mở tối đa 4 ô kinh doanh trong Phố Thương Mại Tiên Giới.' },
        ],
      },
      {
        id: 'tienhoa',
        title: 'Điện Tiến Hóa Chân Thần, Hồn Nguyên & Dung Luyện Độc Nhất (/tienhoa)',
        badge: 'Ver 2.2',
        summary: 'Hệ thống tiến hóa 3 bậc (Bản Gốc -> Chân Thần -> Hồn Nguyên) cùng lò Dung Luyện Độc Nhất toàn server trong giao diện 5 tab tiếng Việt.',
        image_url: safeR2('assets/items/hon_mong_tien_hoa_tinh.webp') || safeR2('assets/pets/hong_mong_cuu_vy_tien_hon_nguyen.webp'),
        steps: [
          { label: 'Tab 1 — Tiến Hóa Pet (Chân Thần)', detail: 'Yêu cầu Linh Thú Độc Nhất đạt Lv.40 & 8 Sao + 2 Hồng Mông Tiến Hóa Tinh + gói phí LT (1.000 LT 60% đến 9.000 LT 100%; xịt chỉ mất LT).' },
          { label: 'Tab 2 — Vũ Khí Chân Thần', detail: '30 Vũ Khí Độc Nhất/Chân Thần tiến hóa bằng Chân Thần Binh Tinh (ghép từ Mảnh tại /explorer, Bí Cảnh, Tháp F501+ & Tam Thú F100+).' },
          { label: 'Tab 3 — Đột Phá Hồn Nguyên', detail: '30 Thú Nhân & Cửu Vĩ Hồng Hồ đạt Chân Thần Lv.100 (10 Sao) dùng 1 Hồn Nguyên Đạo Tinh + 5 Hồng Mông Tinh mở 31 Kỹ Năng Genesis.' },
          { label: 'Tab 4 — Xưởng Rèn Đá', detail: 'Ghép 3 Mảnh Tinh Hoa Hỗn Độn + 1 Đồ Thần Thoại thường + 2.500 LT = 1 Hồng Mông Tiến Hóa Tinh, hoặc ghép Chân Thần Binh Tinh.' },
          { label: 'Tab 5 — Dung Luyện Độc Nhất', detail: 'Hiến 20 phôi Thần Thoại thường (trộn tự do Pet + Pháp Bảo + Lãnh Địa) + 25.000 LT chọn Cửa Linh Thú hoặc Cửa Vạn Bảo để luyện 1 món Độc Nhất chưa ai sở hữu. Chặn phôi Shop Ngày / nhặt Explorer, ưu tiên phôi thấp nhất, xác nhận 2 bước nếu có phôi cao cấp, hoàn 100% Ví Bé Pet; hồi chiêu 7 ngày (xóa ngay bằng Thẻ Tẩy Trần Dung Luyện mua ở /shop 30.000 LT tối đa 2 thẻ/tuần).' },
        ],
      },
      {
        id: 'pets',
        title: 'Linh Thú, Thiện Cảm & Ví Tiêu Vặt (/pet)',
        badge: 'Linh Thú',
        summary: '231 Linh Thú chia thành 5 hệ Ngũ Hành + Tứ Đại Dị Tố, hệ thống Thiện Cảm, Khẩu Vị 12 Quán và Ví Tiêu Vặt Pet.',
        image_url: safeR2('assets/pets/hong_mong_cuu_vy_tien.webp'),
        steps: [
          { label: 'Nâng Cấp Linh Thú', detail: 'Dùng Linh Quả (/farm) hoặc Đan Dược (/luyendan) để tăng Level (tối đa Lv.100) và Linh Thú Đá/Trùng để tăng Sao (1 - 10 Sao).' },
          { label: 'Thiện Cảm & Khẩu Vị', detail: 'Mỗi loài Pet có 1 món Chính và danh sách món Yêu Thích tại 12 quán /quanli; giữ thiện cảm cao giúp Pet mang quà về và tránh đình công.' },
        ],
      },
      {
        id: 'equipment',
        title: 'Pháp Bảo, Cường Hóa D -> S & Bộ Set (/equip, /enchant)',
        badge: 'Pháp Bảo',
        summary: '304 Pháp Bảo gồm Vũ Khí, Bảo Ngọc, Linh Hồn; cường hóa bậc D -> S cho cả Linh Thú & Pháp Bảo và kích hoạt Bộ Set 2 tầng.',
        steps: [
          { label: '3 Ô Trang Bị Chính (/equip <ma_id>)', detail: 'Mỗi Linh Thú xuất trận mang tối đa 1 Vũ Khí, 1 Bảo Ngọc và 1 Linh Hồn; lắp nhanh qua /equip <ma_id> hoặc giao diện /inv theo Bộ 1 / Bộ 2 / Bộ 3.' },
          { label: 'Cường Hóa Bậc D -> S (/enchant)', detail: 'Áp dụng bậc cường hóa D -> C -> B -> A -> S cho cả Linh Thú và Pháp Bảo (Vũ Khí / Bảo Ngọc / Linh Hồn).' },
          { label: 'Phân Rã & Tự Động Bán', detail: 'Dùng /dismantle thu hồi Linh Thạch từ đồ dư và /autosell để tự động lọc rác khi quay số.' },
        ],
      },
      {
        id: 'domains',
        title: 'Lãnh Địa: Linh Vực, Thần Thức & Thần Cảnh (/linhvuc)',
        badge: 'Lãnh Địa',
        summary: '204 Lãnh Địa kích hoạt từ Hiệp 2, tiêu hao Linh Năng Lãnh Địa để áp đặt hiệu ứng toàn cục, khắc chế hoặc cộng hưởng cùng Pháp Bảo.',
        steps: [
          { label: '3 Tầng Lãnh Địa', detail: 'Linh Vực (nền tảng), Thần Thức (tinh thần & kháng hiệu ứng) và Thần Cảnh (cảnh giới cao nhất).' },
        ],
      },
      {
        id: 'battle',
        title: 'Chiến Đấu: /battle, /bet, /dungeon, Tháp 1000 Tầng, Tam Thú F300 & /testbuild',
        badge: 'Ver 2.2',
        summary: 'Hệ thống chiến đấu theo lượt 1v1 & 3v3 với Web Battle Log 6 giờ, Tháp Đơn 1000 Tầng (F501–F1000 cố định), Tam Thú Thần Tháp (F1–F300), Bí Cảnh 12 Tầng, Đấu Trường Cá Cược, Chiếm Linh Mạch và Đấu Thử Bộ Trang Bị.',
        steps: [
          { label: 'Tháp Thí Luyện Đơn 1000 Tầng (F501–F1000)', detail: 'Mở rộng tới F1000 qua 4 phân đoạn (Kỷ Nguyên Chân Thần -> Hồn Nguyên Chung Cực) xoay vòng 10 Hệ Boss cố định. Có Soi Thủ Tháp trực tiếp trong /nhiemvu & Cố Vấn 10 Hệ Boss trên /me/; mốc 750/1000 thưởng Hồn Nguyên Đạo Tinh, 650/900 thưởng Thẻ Tẩy Trần Dung Luyện và F1000 mở khóa danh hiệu Thiên Đạo Vô Cực.' },
          { label: 'Tam Thú Thần Tháp (F1–F300 — 3v3 & 3vBoss)', detail: 'Ra trận 3 Linh Thú khác loài + 9 Pháp Bảo khác ID + Linh Vực/Thần Thức/Thần Cảnh trên Đội Trưởng (5 lượt/ngày, trần 30 hiệp). Boss tầng *0 dùng Dư Chấn AoE tăng từ 25% đến ngưỡng 55 phần trăm ở F300. Cộng +2 Thiện Cảm cho cả 3 Linh Thú (trần 15/ngày) và vượt F300 mở khóa Hồn Nguyên Đạo Tinh (1 lần) + viền Vạn Thú Chí Tôn (frame_van_thu_chi_ton).' },
          { label: 'Đấu Thử /testbuild (Ver 2.2)', detail: 'So kèo trực tiếp giữa Bộ 1 / Bộ 2 / Bộ 3 của chính bạn theo chế độ 1 Trận (Battle Card + Web Log 6 giờ) hoặc 10 Trận (5 lượt đi trước mỗi bên), miễn phí hoàn toàn.' },
          { label: 'Bí Cảnh 12 Tầng (/dungeon)', detail: 'Mở giao diện tương tác không cần tham số (/dungeon) để chinh phục 12 tầng Bí Cảnh kiếm Mảnh Chân Thần Binh Tinh, Hồng Mông Tinh và Hồn Nguyên Đạo Tinh (Tầng 12).' },
          { label: 'Đấu Trường /bet & Linh Mạch /linhmach', detail: 'Tham gia đấu trường cá cược hoặc chiếm giữ Linh Mạch để thu Linh Thạch thụ động.' },
        ],
      },
      {
        id: 'economy',
        title: 'Kinh Tế: /roll, /autoroll, /farm, /luyendan & Minigame',
        badge: 'Kinh Tế',
        summary: 'Tối ưu nguồn thu Linh Thạch qua Nông Trại, Luyện Đan, Chợ Quán /quanli, Minigame giải trí và Tự Động Quay Số /autoroll.',
        steps: [
          { label: 'Tự Động Quay Số /autoroll', detail: 'Chọn kho (Pháp Bảo, Pet, Lãnh Địa, Role) và mục tiêu dừng (Tiên Phẩm+, Thần Thoại+, Độc Nhất, Role Vĩnh Viễn). Thu phụ phí tiện ích +5% (0% nếu dùng vé).' },
          { label: 'Nông Trại /farm & Luyện Đan /luyendan', detail: 'Trồng linh thảo thu Linh Quả và nguyên liệu, sau đó luyện thành Đan Dược tăng EXP Pet hoặc tiếp tế cho Phố /quanli.' },
          { label: 'Minigame Giải Trí', detail: 'Giải trí bằng Linh Thạch với các trò Tung Xu (/coinflip), Máy Quay (/slots), Xì Dách (/blackjack) và Phi Thăng (/crash) theo mức cược hợp lý.' },
        ],
      },
      {
        id: 'explorer',
        title: 'Thám Hiểm 12 Địa Danh (/explorer)',
        badge: 'Thám Hiểm',
        summary: 'Cử Linh Thú rảnh đi thám hiểm 12 đại lục để thu Linh Thạch, Mảnh Tinh Hoa Hỗn Độn và Mảnh Chân Thần Binh Tinh.',
        maps: explorerMaps,
        steps: [
          { label: 'Khóa Bộ Trang Bị Khi Thám Hiểm', detail: 'Pet đang đi /explorer sẽ khóa bộ đó; bạn có thể bấm sang Bộ 2 hoặc Bộ 3 trong /inv để tiếp tục chiến đấu bình thường.' },
        ],
      },
      {
        id: 'roles',
        title: '40 Roles Quyền Năng, Gia Tộc (/giatoc) & Tiên Lữ (/marry)',
        badge: 'Xã Hội & Role',
        summary: 'Tích hợp buff Chat EXP, Voice EXP, Luck, Linh Thạch từ Role Quyền Năng, Gia Tộc và Song Tu Tiên Lữ.',
        steps: [
          { label: 'Gia Tộc & Tiên Lữ', detail: 'Gia nhập hoặc lập Gia Tộc từ Lv.20 (/giatoc) tham gia Clan War 24h; kết đôi Tiên Lữ (/marry) để nhận buff Song Tu.' },
        ],
      },
      {
        id: 'quanli',
        title: 'Phố Thương Mại /quanli, Ca Trực Vàng & Bảo Dưỡng Quán (Ver 2.2)',
        badge: 'Ver 2.2',
        summary: 'Menu 100% tiếng Việt, Ca Trực Vàng Chủ Quán 6 ca/ngày, hệ thống hao mòn 25%/ngày, phí bảo dưỡng 5% -> 10% theo cấp, 5 bậc độ bền và hoàn trả Ví Bé 10 phút miễn phí.',
        image_url: safeR2('assets/cdn_webp/ql_shift_chef.webp') || safeR2('assets/quanli/icons/shop_supply_crate.webp'),
        steps: [
          { label: 'Ca Trực Vàng Chủ Quán (6 ca/ngày • 30p hồi chiêu)', detail: 'Chọn 1 trong 3 ca trực tại hàng nút dưới cùng của /quanli: Đứng Bếp Điều Vị (thưởng nóng 150–450 LT, kèm 1 Cá Tươi /cauca nhân 1.5× thưởng nóng + kích hoạt +30% LT/h trong 3h, tối đa 6h), Tiếp Đón Khách Quý (thưởng nóng 200–600 LT + +20đ Thiện Cảm Pet Nhân Viên + 2× Sổ Khách Quý trong 3h, tối đa 6h), hoặc Quảng Bá Lễ Hội (+35% Lượng Khách & +10% VIP trong 3h, tối đa 6h; ca đầu miễn phí, ca 2+ tốn 15 Linh Quả /farm).' },
          { label: 'Bảo Dưỡng Quán', detail: 'Mỗi ngày quán hao mòn 25% độ bền (đóng băng khi bật Nghỉ Phép). Phí sửa tính 5% (Lv.1) đến 10% (Lv.max) doanh thu ngày của quán.' },
          { label: 'Tự Động Bảo Dưỡng & Thưởng 100%', detail: 'Bật Tự Động Bảo Dưỡng để tự sửa khi độ bền xuống < 70%. Giữ 100% độ bền nhận +3% LT và +5% tỉ lệ Khách Quý.' },
          { label: 'Nhập Nguyên Liệu Quán & Tiếp Tế Tiên Ngư (24h)', detail: 'Gói 1 (50 Linh Quả: +15% LT, +15% Danh Tiếng) • Gói 2 (1x Linh Quả Thanh Tâm Đan hoặc 120 Linh Quả: +22% LT, +15% Danh Tiếng, +6.25% tỉ lệ Khách Quý) • Gói 3 (1x Hồng Mông Tạo Hóa Đan: +30% LT, +40% Danh Tiếng, +8.75% tỉ lệ Khách Quý, bảo đảm >=1 Khách Quý) • Hộp Tiếp Tế Tiên Ngư 24h từ Tiên Trù /cauca (+25% LT & +25% VIP toàn bộ quán, +8% LT thêm cho quán ẩm thực).' },
        ],
      },
      {
        id: 'cauca',
        title: 'Tiên Hồ Thùy Điếu (/cauca) — 7 Ngư Trường, 40 Loài Cá, Hải Vương & Tiên Trù',
        badge: 'Ver 2.2',
        summary: 'Hệ sinh thái câu cá chủ động kết hợp Ngư Lung 6 giờ: 7 Ngư Trường theo Cảnh Giới, 6 Cần Câu, 4 Mồi Câu, 6 Thủy Quái Hải Vương, 5 Món Tiên Trù và Bể Thủy Cung 6 ô.',
        image_url: safeR2('assets/cdn_webp/banner_fishing_sanctuary.webp') || safeR2('assets/fishing/rod_t6_hon_don.webp'),
        steps: [
          { label: 'Quăng Cần & Khắc Lực Căng 2 Bước (15 lượt/ngày)', detail: 'Chọn Ngư Trường + Mồi rồi nhấn [Quăng Cần]; đọc tín hiệu mặt nước (có thể gặp động tác giả của cá lớn) để bấm [Giật Mạnh], [Thả Dây] hoặc [Thu Đều]. Khắc chuẩn cộng +15–25% cân nặng; khung Triều Cường 11h, 17h, 21h UTC+7 cộng thêm +15% cân nặng và x1.5 tỉ lệ gặp Thủy Quái.' },
          { label: 'Thủy Quái Hải Vương & Khung Danh Giá', detail: '6 Hải Vương ẩn mình từ Hồ II đến Hồ VII (Mồi Huyết Long tăng xác suất dụ quái lên 25-35%). Chiến đấu an toàn (thua không mất độ bền trang bị hay thiện cảm Pet), thắng rớt Vảy Hải Vương (rèn Cần Bậc 6), Cá Hoàng Kim, 2.5% Khung Hải Vương Thùy Điếu (frame_hai_vuong_thuy_dieu) và 0.6% Thẻ Tẩy Trần Dung Luyện.' },
          { label: 'Chợ Cá Tiên Hồ (Trần Cứng 1.200 LT/Ngày) & Ngư Lung 6 Giờ', detail: 'Bán cá nhận Linh Thạch tối đa 1.200 LT/ngày sau mọi hệ số buff; phần vượt trần tự động quy đổi 100% sang Ngư Phù để nâng Cần Câu, mua Mồi và chế Tiên Trù. Ngư Lung đặt tối đa 2 lồng/ngày (6 giờ/lồng) thu cá thụ động.' },
          { label: 'Tiên Trù 5 Món & Bể Thủy Cung 6 Ô', detail: 'Chế biến Hộp Tiếp Tế Tiên Ngư (/quanli), Sashimi Linh Ngư (-20% Khó Chịu Pet), Cá Nướng Hoàng Kim (/explorer), Canh Hải Sâm Tuyết Liên (/linhmach) và Ngư Linh Châu (+15% Đan Vân /luyendan). Thả tối đa 6 loài cá khác nhau vào Bể Thủy Cung nhận +1% EXP Chat/Voice, +1% Luck và +1% lợi tức Quán Hải Sản mỗi ô (trần +6%, 0% chỉ số PvP).' },
        ],
      },
      {
        id: 'tournament',
        title: 'Đấu Trường Vạn Giới Thí Luyện (/tournament) — Roguelike 30 Ải Đội Hình Ảo',
        badge: 'Ver 2.2',
        summary: 'Chế độ Roguelike 30 Ải (6 Chương x 5 Ải) dành cho Solo 1v1 và Tổ Đội /party 1-3 người: 2 lượt/ngày, rút 3 Pet khởi đầu tinh anh ảo, bốc Bộ Thẻ Cơ Duyên cá nhân mỗi ải, hồi 100% MaxHP đầu mỗi ải, cô lập 100% khỏi túi đồ thật và săn tối đa 15.000 LT/người/lượt.',
        image_url: tournamentShowcase.banner_url || tournamentShowcase.crest_url,
        chapters: tournamentChapters,
        steps: [
          { label: 'Luật Tham Chiến (2 Lượt/Ngày) & Khởi Đầu Ải 0', detail: 'Mỗi Tu Sĩ có 2 lượt/ngày (reset 00:00 UTC+7; lượt trừ ngay khoảnh khắc rút 3 Pet khởi đầu chống bỏ phòng reroll miễn phí; phiên mở trước 00:00 UTC+7 vẫn đánh tiếp qua nửa đêm). Ải 0 chia cho mỗi người 3 Linh Thú hoàn toàn khác nhau ở ngưỡng tinh anh ảo (Lv.50, 5 Sao, Khắc Ấn C + bộ trang bị cơ bản) để chọn 1 con đồng hành suốt 30 ải.' },
          { label: 'Sảnh Công Khai + Bộ Thẻ Cơ Duyên Ephemeral & Luật Chống AFK (90s)', detail: 'Từng thành viên tự bấm [Bốc Bộ Thẻ Cơ Duyên Cá Nhân] nhận thẻ Ephemeral riêng ([Chọn #1], [Chọn #2], [Chọn #3] + 1 lần [Đổi Lại Thẻ] mỗi Chương 5 ải). Hạn chọn thẻ mỗi ải là 90 giây: quá 90s khi Đội Trưởng bấm [Sang Ải Tiếp] sẽ tự chọn Thẻ #1; nếu bị auto-pick >= 5 ải liên tiếp, thưởng cá nhân bị đóng băng ở mốc thao tác tay cuối cùng.' },
          { label: 'Hồi 100% MaxHP Đầu Ải, Tỉ Lệ Party & Trùm Chương 5..30', detail: 'Đầu mỗi ải mới hồi 100% MaxHP và hồi sinh đồng đội gục ở ải vừa thắng (chỉ dừng khi cả đội bị quét sạch hoặc bấm [Dừng Giải Chốt Quà]). Địch co giãn cân bằng: Solo 1v1 (1.0x HP, 1.0x ATK) • Party 2p (1.85x HP, 1.15x ATK) • Party 3p (2.65x HP, 1.28x ATK + 30% AoE); Ải 15 khớp ngưỡng Tháp F500, Ải 25-30 đối đầu Hồn Nguyên + Vũ Khí Chân Thần + Lãnh Địa. Các ải Trùm (5, 10, 15, 20, 25, 30) xuất Canvas Battle Card + Web Battle Log 6 giờ.' },
          { label: 'Trần Thưởng 15.000 LT/Người/Lượt & Cô Lập 100% Túi Đồ', detail: 'Toàn bộ Pet/Pháp Bảo/Lãnh Địa/Chân Thần/Hồn Nguyên trong giải chỉ nằm trong JSONB của tournament_runs (user_id = "tourn_" + uid), tuyệt đối không chạm user_pets/user_pet_items/user_domains. Thưởng chốt 1 lần an toàn (rewards_claimed) tối đa 15.000 LT/người/lượt sau mọi buff, kèm Đá Sao/Khắc Ấn (Ải 15+), Mảnh Hỗn Độn + Mảnh Chân Thần Binh (Ải 19+), 0.4% Thẻ Tẩy Trần Dung Luyện ở Ải 25+ và 1.0% Thẻ Tẩy Trần + 15% Tuyệt Ấn Thạch khi phá đảo Ải 30!' },
        ],
      },
    ],
    tournament_showcase: tournamentShowcase,
  };

  // 3. Glossary Data (Thuật ngữ & Cơ chế chiến đấu)
  const glossaryData = {
    version: LATEST_VERSION,
    elements: [
      { id: 'kim', name: 'Kim', group: 'Ngũ Hành', beats: 'Mộc', weak_to: 'Hỏa', note: 'Sát thương sắc bén, xuyên giáp và phản trảm.' },
      { id: 'moc', name: 'Mộc', group: 'Ngũ Hành', beats: 'Thổ', weak_to: 'Kim', note: 'Hồi phục, độc tố và hút sinh lực.' },
      { id: 'thuy', name: 'Thủy', group: 'Ngũ Hành', beats: 'Hỏa', weak_to: 'Thổ', note: 'Khiên băng, khống chế tốc độ và thanh tẩy.' },
      { id: 'hoa', name: 'Hỏa', group: 'Ngũ Hành', beats: 'Kim', weak_to: 'Thủy', note: 'Thiêu đốt (Burn), bạo kích và dồn sát thương.' },
      { id: 'tho', name: 'Thổ', group: 'Ngũ Hành', beats: 'Thủy', weak_to: 'Mộc', note: 'Giáp dày, bất khuất và khiên chống đỡ.' },
      { id: 'hon_don', name: 'Hỗn Độn / Hư Không', group: 'Tứ Đại Dị Tố', beats: 'x1.20 sát thương & xuyên 60% DEF mọi hệ', weak_to: 'Giảm 15% sát thương nhận vào', note: 'Đứng ngoài Ngũ Hành, gây x1.20 sát thương, xuyên 60% DEF và giảm 15% sát thương nhận vào.' },
      { id: 'loi', name: 'Lôi', group: 'Tứ Đại Dị Tố', beats: 'Thủy, Kim (x1.30)', weak_to: 'Thủy, Kim đánh Lôi x0.80', note: 'Khắc mạnh Thủy & Kim (+30% sát thương), gây choáng và sát thương xuyên khiên.' },
      { id: 'quang', name: 'Quang', group: 'Tứ Đại Dị Tố', beats: 'Ám (x1.25)', weak_to: 'Ám (x1.25 lưỡng cực)', note: 'Tương khắc lưỡng cực với Ám (+25% sát thương), miễn nhiễm khống chế, hồi máu và bất tử.' },
      { id: 'am', name: 'Ám', group: 'Tứ Đại Dị Tố', beats: 'Quang (x1.25)', weak_to: 'Quang (x1.25 lưỡng cực)', note: 'Tương khắc lưỡng cực với Quang (+25% sát thương), giảm hồi máu, mị hoặc và kết liễu.' },
    ],
    terms: [
      { id: 'hyperbolic_def', category: 'Chỉ Số & Giáp', title: 'Giáp Hyperbolic (K = 10.000)', summary: 'Công thức giảm sát thương tiệm cận theo DEF/(DEF + 10.000), giúp chỉ số DEF cao vẫn có giá trị rõ rệt mà không bị bất tử tuyệt đối.' },
      { id: 'damage_types', category: 'Sát Thương', title: '4 Loại Sát Thương', summary: 'Vật Lý / Nguyên Tố (giảm bởi Giáp & Kháng), Sát Thương Chuẩn (True Damage — bỏ qua Giáp thường, chỉ giảm bởi Kháng Chuẩn), Sát Thương Độc/Thiêu Đốt (DoT) và Sát Thương Phản Đòn.' },
      { id: 'reflect', category: 'Phòng Thủ', title: 'Phản Đòn & Phản Trảm', summary: 'Trả lại một phần sát thương nhận vào về phía kẻ tấn công; có giới hạn an toàn và chịu ảnh hưởng bởi Khiên chuyên biệt.' },
      { id: 'shields', category: 'Khiên & Khắc Chế', title: 'Khiên Chuyên Biệt & 5 Cơ Chế Khắc Chế', summary: 'Bao gồm Khiên Chống DoT, 5 loại Khiên theo hệ, chuyển hóa DEF thành Giảm Sát Thương Khiên, và giới hạn Xuyên Khiên nghịch đảo tối đa 65%.' },
      { id: 'cleanse', category: 'Hiệu Ứng', title: 'Thanh Tẩy (Cleanse) Toàn Diện', summary: 'Xóa sạch toàn bộ 10 trạng thái bất lợi (kể cả Trúng Độc, Giảm Hồi Máu, Giảm SPD, Giảm ST, Giảm Chính Xác) qua hàm chuẩn hóa.' },
      { id: 'cc_charm', category: 'Khống Chế', title: 'CC, Mị Hoặc & Bất Tử', summary: 'Choáng/Đóng Băng làm mất lượt, Mị Hoặc chuyển hướng đòn đánh, Bất Tử giữ 1 HP trong thời gian hiệu lực.' },
      { id: 'dao_ap', category: 'Cảnh Giới', title: 'Đạo Áp & Bộ Set 2 Tầng', summary: 'Áp chế chỉ số khi chênh lệch bậc tiến hóa hoặc kích hoạt đủ trang bị/Lãnh Địa đồng bộ.' },
      { id: 'hon_nguyen_laws', category: 'Hồn Nguyên', title: 'Quy Tắc Hồn Nguyên (Law 1 & Law 2)', summary: 'Law 1 cân bằng nội chiến giữa các thực thể Hồn Nguyên (mirror damping); Law 2 bảo vệ ngưỡng tối thiểu trước các bậc thấp hơn.' },
      { id: 'enchant_tiers', category: 'Cường Hóa', title: 'Cường Hóa Bậc D -> S (Linh Thú & Pháp Bảo)', summary: 'Hệ thống cường hóa thống nhất 5 bậc D -> C -> B -> A -> S cho cả Linh Thú và Pháp Bảo thông qua lệnh /enchant.' },
      { id: 'web_battle_log', category: 'Chiến Đấu', title: 'Web Battle Log (TTL 6 Giờ)', summary: 'Nhật ký chi tiết từng hiệp đấu của /battle, /testbuild và /linhmach được lưu trên Web Log trong 6 giờ trước khi tự động hết hạn.' },
      { id: 'shop_maintenance', category: 'Phố /quanli', title: 'Độ Bền Quán & Bảo Dưỡng (25%/Ngày)', summary: 'Quán giảm 25% độ bền mỗi ngày (tạm dừng khi Nghỉ Phép). Phí sửa từ 5% đến 10% doanh thu ngày theo cấp. Độ bền 100% cộng +3% LT và +5% Khách Quý.' },
      { id: 'quanli_active_shifts', category: 'Phố /quanli', title: 'Ca Trực Vàng Chủ Quán (6 Ca/Ngày • 30p CD)', summary: 'Điều hành trực tiếp tại /quanli: Đứng Bếp (150–450 LT, kèm 1 Cá Tươi nhân 1.5× thưởng nóng + +30% LT/h 3h, max 6h), Tiếp Đón Khách Quý (200–600 LT + +20đ Thiện Cảm Pet Nhân Viên + 2× Sổ Khách Quý 3h, max 6h) và Quảng Bá Lễ Hội (+35% Lượng Khách & +10% VIP 3h, max 6h; ca đầu miễn phí, ca 2+ tốn 15 Linh Quả). Kết quả khóa phiên chống tải lại gian lận.' },
      { id: 'tien_ho_thuy_dieu', category: 'Câu Cá /cauca', title: 'Tiên Hồ Thùy Điếu & Lực Căng 2 Bước', summary: 'Hệ thống 7 Ngư Trường, 40 loài cá và 6 Thủy Quái Hải Vương. Đọc nhịp phao để bấm Giật Mạnh / Thả Dây / Thu Đều (+15–25% cân nặng khi khắc chuẩn; Pet Chính có cơ hội cứu dây khi lệch nhịp).' },
      { id: 'be_thuy_cung', category: 'Câu Cá /cauca', title: 'Bể Thủy Cung 6 Ô & Trần Cứng Chợ Cá 1.200 LT', summary: 'Trưng bày tối đa 6 loài cá nhận tối đa +6% EXP Chat/Voice, +6% Luck và +6% lợi tức Quán Hải Sản (0% chỉ số chiến đấu PvP). Chợ Cá giới hạn 1.200 LT/ngày sau mọi buff, phần dư chuyển sang Ngư Phù.' },
      { id: 'van_gioi_thi_luyen', category: 'Giải Đấu /tournament', title: 'Đấu Trường Roguelike Đội Hình Ảo (30 Ải • Solo & Party 1-3)', summary: 'Mỗi ngày 2 lượt (trừ ngay khi chia 3 Pet khởi đầu). Qua 6 Chương x 5 Ải, đầu mỗi ải hồi 100% MaxHP toàn đội, bốc 3 Thẻ Cơ Duyên cá nhân (hạn 90s, 1 lần đổi thẻ/Chương; >= 5 ải liên tiếp auto-pick khóa mốc thưởng chống AFK). Trần cứng 15.000 LT/người/lượt sau mọi buff.' },
      { id: 'co_duyen_ao_co_lap', category: 'Giải Đấu /tournament', title: 'Cô Lập 100% Đội Hình Ảo (tourn_<uid>)', summary: 'Mọi Linh Thú, Pháp Bảo, Lãnh Địa, Chân Thần & Hồn Nguyên bốc được trong /tournament chỉ biên dịch tạm trong bộ nhớ trận từ tournament_runs, tuyệt đối không ghi vào kho thật (/inv, /info) hay bảng chủ sở hữu Độc Nhất.' },
    ],
  };

  // 4. Commands Directory (Ver 2.3 - 70 commands + full 6-block Modal metadata)
  const commandsData = buildCommandsCatalog();

  // 5. Sanitized Changelogs
  const changelogsData = {
    latest_version: LATEST_VERSION,
    items: (CHANGELOGS || []).map((c) => ({
      version: c.version,
      title: sanitizeLegacyPortalText(c.title),
      released_at: c.released_at,
      summary: sanitizeLegacyPortalText(c.summary),
      ack_reward_summary: sanitizeLegacyPortalText(c.ack_reward_summary || ''),
      sections: (c.pages?.length
        ? c.pages.flatMap((p) => p.sections || [])
        : (c.sections || [])
      ).map((s) => ({
        heading: sanitizeLegacyPortalText(s.heading),
        bullets: (s.bullets || []).map((b) => sanitizeLegacyPortalText(b)),
      })),
    })),
  };

  return {
    guidesData,
    glossaryData,
    commandsData,
    rolesCosmeticsData,
    changelogsData,
  };
}
