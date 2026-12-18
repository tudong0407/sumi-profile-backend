import * as cat from '../src/data/catalog.js';
import { ROLE_SLUG_BY_ID } from '../src/data/v24RoleSlugs.js';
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
import { FAQ_PROGRESSION_ECONOMY } from './wiki_v2_3b/faq_progression_economy.mjs';
import { FAQ_COMBAT_SYSTEMS_SOCIAL } from './wiki_v2_3b/faq_combat_systems_social.mjs';
import { buildItemsGuidePartA } from './wiki_v2_3b/items_consumables_stones.mjs';
import { buildItemsGuidePartB } from './wiki_v2_3b/items_crafted_currencies.mjs';

export const WIKI_METADATA = Object.freeze({
  version: LATEST_VERSION,
  updated_at: '2026-12-18',
  title: `SuMi Codex & Wiki Portal Ver ${LATEST_VERSION}`,
});

function stripDiscordTags(text = '') {
  return String(text || '')
    .replace(/(\d+)\s*\u2605/g, '$1 Sao')
    .replace(/\u2605/g, ' Sao ')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/(?:\p{Extended_Pictographic}|[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F])/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeLegacyPortalText(text = '') {
  return stripDiscordTags(text)
    .replace(/\/alchemy\b/gi, '/luyendan')
    .replace(/\/clan\b/gi, '/giatoc')
    .replace(/\/quest\b/gi, '/nhiemvu')
    .replace(/(Web\s*Logs?[^.\n]{0,40}?(?:\(|\s+))48\s*h(\)?)/gi, '$16 giờ$2')
    .replace(/(lưu(?:\s+trữ)?\s+)48\s*(?:h|giờ)(?![\p{L}])/giu, '$16 giờ')
    .replace(/tài xỉu|đoán số/gi, 'minigame');
}

export function buildPortalDatasets(resolveR2, r2Manifest = {}) {
  const safeR2 = (relPath) => (r2Manifest[relPath] ? resolveR2(relPath) : '');

  // 1. Roles & Cosmetics (Tab 65 Roles Quyền Năng + Tab Khung Viền & Ảnh Nền /frames)
  const ROLE_TIER_ORDER = { supreme: 5, mythic: 4, epic: 3, rare: 2, common: 1 };
  const roles = [...(cat.GACHA_ROLE_CATALOG || [])]
    .sort((a, b) => (ROLE_TIER_ORDER[b.rarity_key] || 0) - (ROLE_TIER_ORDER[a.rarity_key] || 0))
    .map((r) => {
      const buff = cat.ROLE_BUFF_CONFIG?.[r.role_id] || {};
      const pal = r.color_palette || cat.ROLE_COLOR_PALETTE_BY_ID?.[r.role_id] || {};
      const roleSlug = ROLE_SLUG_BY_ID?.[r.role_id] || '';
      const iconUrl = roleSlug ? (safeR2(`assets/roles/${roleSlug}.webp`) || '') : '';
      const buffText = stripDiscordTags(
        typeof cat.formatRoleBuffText === 'function' ? cat.formatRoleBuffText(r.role_id) : '',
      );
      return {
        role_id: r.role_id,
        slug: roleSlug,
        icon_url: iconUrl,
        name: stripDiscordTags(r.name || r.role_name || r.role_id),
        rarity: stripDiscordTags(r.rarity || r.rarity_label || ''),
        rarity_key: r.rarity_key || 'common',
        rarity_label: stripDiscordTags(r.rarity_label || r.rarity || ''),
        primary_hex: pal.primary || '#6C8594',
        secondary_hex: pal.secondary || '#88A0AE',
        hoist: Boolean(pal.hoist),
        discord_perms: stripDiscordTags(r.discord_perms || ''),
        buff_text: buffText,
        exp_pct: Number(buff.expPct || 0),
        daily_lt_pct: Number(buff.dailyLtPct || 0),
        farm_lt_pct: Number(buff.farmLtPct || 0),
        quanli_lt_pct: Number(buff.quanliLtPct || 0),
        explorer_lt_pct: Number(buff.explorerLtPct || 0),
        pet_power_pct: Number(buff.petPowerPct || 0),
        shop_discount_pct: Number(buff.shopDiscountPct || 0),
        gacha_discount_pct: Number(buff.gachaDiscountPct || 0),
        description: stripDiscordTags(r.description || r.perk || ''),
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
      ? 'Thẻ Pháp Bảo Tiên/Thần Thoại, Linh Vực + Thần Thức, Đá Thức Tỉnh (+10 Lv, +1 Sao, Ấn B->A)'
      : ch.cardTier === 'tier2'
        ? 'Thẻ Đồ Độc Nhất, Chuyên Vũ Cứu Cực RNG, Thần Cảnh, Đột Phá Chân Thần (Pet/Vũ Khí/Bảo Ngọc) & cơ hội Hồn Nguyên từ Ải 16'
        : 'Đột Phá Hồn Nguyên (bảo chứng 100% tại Ải 25), Chuyên Vũ & Thức Tỉnh Cứu Cực D1–D3, Tam Vị Lãnh Địa & Ấn Thần Thoại cộng dồn';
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
    all_stages_battle_card: true,
    battle_log_ttl_hours: 1,
    deck_canvas: '1500x750',
    reset_card: {
      item_id: 'tournament_reset_card',
      name: 'Thẻ Chiêu Chiến Vạn Giới',
      min_level: 25,
      max_daily: 1,
      max_weekly: 2,
    },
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
        cross_reset_drop: st.stage === 30
          ? { team_tower: 8, dungeon: 6 }
          : (st.stage >= 20 ? { team_tower: 4, dungeon: 3 } : null),
      };
    }),
  };

  const roadmapStages = [
    {
      id: 'tan_thu',
      stage: '01 Tân Thủ Lv.1–19',
      level_range: 'Lv.1–19',
      title: 'Khởi Tạo, Điểm Danh & Phố Quán Đầu Tiên',
      summary: 'Tự tạo hồ sơ qua Chat/Voice, nhận Hóa Thạch Nham Nham Thú, làm /daily, /nhiemvu, /roll, trồng /farm, mở quán /quanli từ Lv.5 và mở 2 ô Linh Ngư Trì từ Lv.10.',
    },
    {
      id: 'trung_ky',
      stage: '02 Trung Kỳ Lv.20–49',
      level_range: 'Lv.20–49',
      title: 'Gia Tộc, Giải Đấu & Tiến Hóa Chân Thần',
      summary: 'Mở Gia Tộc /giatoc (Lv.20), dùng Thẻ Chiêu Chiến /tournament (Lv.25+), mở ô quán 2–3 (Lv.20/45), Lò #2 /luyendan (Lv.45) và tiến hóa Pet Chân Thần từ Lv.40 (8 Sao).',
    },
    {
      id: 'chan_than',
      stage: '03 Chân Thần Lv.50–99',
      level_range: 'Lv.50–99',
      title: 'Tháp F500+, Tam Thú 3v3 & Săn Đạo Tinh',
      summary: 'Leo Tháp Đơn F500–F1000 (+15% LT F500–599, giảm nhẹ -10% ở F600–1000), đánh Tam Thú 3v3 (+20% LT), cày Bí Cảnh F12 (Pity 36) & Giải Đấu Ải 19–30 gom Binh Tinh, Đạo Tinh và Thẻ Reset Chéo.',
    },
    {
      id: 'hon_nguyen',
      stage: '04 Hồn Nguyên Lv.100',
      level_range: 'Lv.100',
      title: 'Hỗn Độn Chúa Tể & Đột Phá Hồn Nguyên',
      summary: 'Đạt đỉnh Hỗn Độn Chúa Tể, đột phá Hồn Nguyên (Lv.100 • 10 Sao • Bậc 9), luyện Độc Bản tại /tienhoa Tab 5, hoàn thiện 3 Bộ /inv và chinh phục Tam Thú F300.',
    },
  ];

  const questMatrix = {
    daily_total: 7,
    daily_fixed: 2,
    daily_rotating: 5,
    daily_pool_size: 11,
    daily_bonus_lt: 170,
    weekly_total: 5,
    weekly_bonus_lt: 900,
    weekly_bonus_stones: 6,
    summary: '7 Nhiệm Vụ Ngày (2 cố định: /daily & 150 EXP + 5 xoay vòng trong 11 mẫu, đủ 7/7 nhận thêm +170 LT + Vé/Đá) và 5 Hợp Đồng Tuần (15 ca /job, 25 thắng Battle/Tháp, 10.000 EXP, 6 lượt Bí Cảnh/Thám Hiểm, 5 hoạt động /quanli; đủ 5/5 nhận thêm +900 LT + 6 Đá Khắc Ấn).',
  };

  const V28_REALM_FAQS = [
    {
      id: 'faq_chinhdo_overview',
      category: 'combat_modes',
      category_label: 'Chiến Đấu, Tháp & Giải Đấu',
      question: 'Vạn Giới Chinh Đồ (/chinhdo • realm.thodong.com) chơi thế nào và quy tắc cấm Base 250x250 là gì?',
      answer:
        'Vào https://realm.thodong.com hoặc gõ /chinhdo để mở bản đồ lục giác 900x900 (20 vùng, Đế Đô 169 ô). Thành Chính phải đặt ngoài Lõi Cấm 250x250 (tính cả vành ngoài Lv.8 19 ô) và cách Thành khác >= 12 ô; mùa chia 4 Chặng 4 ngày.',
      bullets: [
        'Tân thủ có Khiên bảo hộ 5 ngày (tự gỡ sớm nếu chủ động đánh người khác).',
        'Tháp Canh mở Radar 120–144 ô và đẩy cảnh báo DM qua Discord mỗi 2 phút.',
      ],
      commands: ['/chinhdo', '/updates'],
      keywords: ['van gioi chinh do', 'chinhdo', 'realm.thodong.com', 'no-base core', '250x250', 'khien tan thu', '4 chang'],
      featured: true,
      priority: 110,
    },
    {
      id: 'faq_chinhdo_permadeath_economy',
      category: 'progression_economy',
      category_label: 'Cảnh Giới & Kinh Tế',
      question: 'Pet tử trận ở Vạn Giới mất gì, Mê Cung Slime an toàn không và Cầu Đổi Tri Linh ra LT tính ra sao?',
      answer:
        'Điều 5 Pet từ Chặng 3 có rủi ro tử trận thật (xóa khỏi user_pets Discord) nhưng giữ 100% Trấn Cứu Cực (Signature) và hoàn 100% Ví Bé LT; còn Mê Cung Slime có Vòng Tay Hồi Sinh (0% chết thật). Tân thủ nhận +10.000 Tri Linh Khai Quốc & 20 Dân Công + 20 Bộ Binh khi mở đầu, hỗ trợ nạp 1 chiều 10.000 LT -> 2.000 TL (2k/ngày, 10k/tuần, khóa nội bộ).',
      bullets: [
        '22 nguyên liệu thô tinh luyện thành 44 đặc sản bán ở Thành Thị (1.4x–1.7x) nhận Tri Linh Sạch.',
        'Chiến lợi phẩm PvP đốt 60%, không đổi sang LT và chỉ mua vật phẩm tại Shop Web (0% bán Đạo Tinh/Cứu Cực).',
      ],
      commands: ['/chinhdo'],
      keywords: ['sinh tu that', 'me cung slime', 'vong tay hoi sinh', 'tri linh', 'cau doi', 'shop web', 'signature'],
      featured: false,
      priority: 105,
    },
  ];

  const allFaqs = [...FAQ_PROGRESSION_ECONOMY, ...FAQ_COMBAT_SYSTEMS_SOCIAL, ...V28_REALM_FAQS];
  const faqCategoryMap = new Map();
  for (const f of allFaqs) {
    const key = f.category;
    if (!faqCategoryMap.has(key)) {
      faqCategoryMap.set(key, { key, label: f.category_label || key, count: 0 });
    }
    faqCategoryMap.get(key).count += 1;
  }
  const faqCategories = Array.from(faqCategoryMap.values());

  const allItemsGuide = [...buildItemsGuidePartA(resolveR2), ...buildItemsGuidePartB(resolveR2)];
  const itemGroupMap = new Map();
  for (const it of allItemsGuide) {
    const key = it.group;
    if (!itemGroupMap.has(key)) {
      itemGroupMap.set(key, { key, label: it.group_label || key, count: 0 });
    }
    itemGroupMap.get(key).count += 1;
  }
  const itemGroups = Array.from(itemGroupMap.values());

  const guidesData = {
    version: WIKI_METADATA.version,
    updated_at: WIKI_METADATA.updated_at,
    roadmap_stages: roadmapStages,
    quest_matrix: questMatrix,
    categories: [
      {
        id: 'overview',
        title: 'Tổng Quan & Lộ Trình Tân Thủ (Lv.1 - Endgame)',
        badge: 'Khởi Đầu',
        summary: 'Lộ trình tu hành từ ngày đầu: tự tạo hồ sơ qua Chat/Voice, nhận pet Hóa Thạch Nham Nham Thú, làm /nhiemvu, dùng Bộ 1/2/3 và hỏi đáp @Nhiễm Nhiễm.',
        image_url: safeR2('assets/badges/su_fox_mascot.webp') || safeR2('assets/pets/cuu_vi_hong_ho.webp'),
        steps: [
          { label: 'Bước 1 — Khởi tạo, /nhiemvu & @Nhiễm Nhiễm', detail: 'Chat hoặc Voice lần đầu để tự tạo hồ sơ Lv.1. Dùng /daily, /nhiemvu và /updates nhận quà mở bản (+25.000 LT khi đủ Lv.15 + Discord >= 30d + hoạt động <= 14d, kèm +10.000 Tri Linh Khai Quốc vào Web realm.thodong.com); tag @Nhiễm Nhiễm để hỏi mẹo và tra cứu nhanh.' },
          { label: 'Bước 2 — Quay Trang Bị, Pet & Ước Nguyện', detail: 'Dùng /roll (135/150 LT) hoặc /autoroll (+10% phí, hỗ trợ cả Đài Quay Trấn /quaytran) để tìm Linh Thú, Pháp Bảo và Lãnh Địa; ghé /uocnguyen treo Dải Lụa tích Phúc Duyên & Phúc Lợi 0% PvP.' },
          { label: 'Bước 3 — Lắp Bộ & So Kèo', detail: 'Dùng /inv quản lý Bộ 1 / Bộ 2 / Bộ 3 với nhãn (Đang trang bị: Bộ X) đồng bộ các lệnh, và dùng /testbuild so kèo miễn phí.' },
          { label: 'Bước 4 — Kinh Doanh, Câu Cá & Tiến Hóa', detail: 'Mở quán /quanli từ Lv.5, trồng /farm, câu cá /cauca, luyện đan /luyendan và tiến hóa Chân Thần / Hồn Nguyên tại /tienhoa.' },
        ],
      },
      {
        id: 'realms',
        title: 'Cảnh Giới Tu Luyện, 8 Mốc Level & /doiqua',
        badge: 'Cảnh Giới',
        summary: 'Hệ thống Cảnh Giới từ Luyện Khí đến Hỗn Độn Chúa Tể (Lv.100), mở khóa quyền năng server ở 8 mốc Lv.5, Lv.10, Lv.20, Lv.35, Lv.45, Lv.60, Lv.80, Lv.100.',
        steps: [
          { label: 'Nguồn EXP & 8 Mốc Level Role', detail: 'Chat (23–35 EXP/45s), Voice (85–135 EXP/5p), /daily và /nhiemvu tích lũy EXP mở 8 mốc Role: Lv.5, Lv.10, Lv.20, Lv.35, Lv.45, Lv.60, Lv.80, Lv.100.' },
          { label: 'Đỉnh Hỗn Độn Chúa Tể & /doiqua', detail: 'Mốc Lv.100 Hỗn Độn Chúa Tể khóa trần 500.000 EXP; EXP dư có thể đổi qua /doiqua (1.000 EXP -> 100 LT). Các mốc Lv.5, 20, 45, 70 mở dần 4 ô quán /quanli.' },
        ],
      },
      {
        id: 'tienhoa',
        title: 'Điện Tiến Hóa Chân Thần, Hồn Nguyên & Dung Luyện Độc Nhất (/tienhoa)',
        badge: 'Ver 2.7',
        summary: 'Hệ thống tiến hóa 3 bậc (Bản Gốc -> Chân Thần -> Hồn Nguyên) cùng lò Dung Luyện Độc Nhất toàn server trong giao diện 5 tab tiếng Việt.',
        image_url: safeR2('assets/items/hon_mong_tien_hoa_tinh.webp') || safeR2('assets/pets/hong_mong_cuu_vy_tien_hon_nguyen.webp'),
        steps: [
          { label: 'Tab 1 — Tiến Hóa Pet (134 Chân Thần)', detail: '134 Linh Thú Độc Nhất đạt Lv.40 & 8 Sao dùng 2 Hồng Mông Tiến Hóa Tinh + phí LT (5.000 / 10.000 / 15.000 / 22.000 / 30.000 LT từ 60% -> 100%; xịt chỉ mất LT).' },
          { label: 'Tab 2 — Pháp Bảo Chân Thần (80 Món)', detail: '80 Vũ Khí & Bảo Ngọc Độc Nhất/Chân Thần (Ấn B+ + 2 Chân Thần Binh Tinh + 1 Pháp Bảo Thần Thoại thường + 20.000 LT). Mảnh Chân Thần Binh Tinh rớt tại /dungeon Tầng 8–12, /tournament Ải 19–30, Tháp Đơn F510+, Tam Thú F100+ và /shop_dacbiet (14 TT) — 0% tại /explorer.' },
          { label: 'Tab 3 — Đột Phá Hồn Nguyên (54 Thực Thể)', detail: '54 Linh Thú Hồn Nguyên (40 Thú Nhân, 8 Tinh Linh Elf, 5 Thiên Thần Angel & Cửu Vĩ Hồng Hồ) đạt Chân Thần Lv.100 (10 Sao, Thiện Cảm Bậc 9) dùng 1 Hồn Nguyên Đạo Tinh + 5 Hồng Mông Tinh + 60.000 LT (70% thành công, xịt chỉ mất LT).' },
          { label: 'Tab 4 — Xưởng Rèn Đá', detail: 'Ghép 3 Mảnh Tinh Hoa Hỗn Độn + 1 Đồ Thần Thoại thường + 10.000 LT = 1 Hồng Mông Tiến Hóa Tinh, hoặc ghép 3 Mảnh Chân Thần Binh Tinh + 1 Vũ Khí Thần Thoại thường + 8.000 LT = 1 Chân Thần Binh Tinh.' },
          { label: 'Tab 5 — Dung Luyện Độc Nhất (35 Phôi • 65%)', detail: 'Hiến 35 phôi Gacha sạch (Thần Thoại thường) + 120.000 LT chọn Cửa Linh Thú hoặc Cửa Vạn Bảo luyện 1 món Độc Nhất chưa có chủ (65% thành công, CD 14 ngày; thất bại trừ 10 phôi yếu nhất giữ lại 25 phôi, hoàn 100% ví Pet & CD 3 ngày). Xóa CD bằng Thẻ Tẩy Trần Dung Luyện (95.000 LT tại /shop, 1/tuần, tối đa 5).' },
          { label: 'Pháp Tướng & Thái Sơ (/phaptuong)', detail: 'Tích lũy Linh Nguyên từ Ví Bé /quanli để thức tỉnh 1 trong 3 nhánh Pháp Tướng theo Hệ (100% -> 200%, 30 nhánh) và Thăng Hoa Thái Sơ hợp nhất cả 3/3 nhánh (300% -> 400% MAX, 10 Thái Sơ).' },
        ],
      },
      {
        id: 'pets',
        title: 'Linh Thú, Chủng Tộc Thiên Thần & Ví Tiêu Vặt (/pet)',
        badge: 'Linh Thú',
        summary: '274 Linh Thú chia thành 5 hệ Ngũ Hành + Tứ Đại Dị Tố (gồm 134 Chân Thần & 54 Hồn Nguyên: 40 Thú Nhân, 8 Elf, 5 Thiên Thần Angel & Cửu Vĩ Hồng Hồ), Khẩu Vị 12 Quán và Ví Pet.',
        image_url: safeR2('assets/pets/hong_mong_cuu_vy_tien.webp'),
        steps: [
          { label: 'Chủng Tộc Mới Thiên Thần (Angel) — Tốc Độ Cao 690–770 SPD', detail: 'Ver 2.7 khai sinh 5 Thiên Thần Độc Nhất mang tốc độ nền cực cao (690–770 SPD), kỹ năng HAX nhân theo SPD và bộ Trấn Bảo Cứu Cực Thiên Sứ Vạn Tương cho phép Pet khác chủ mượn dùng mạnh mẽ.' },
          { label: 'Nâng Cấp Linh Thú', detail: 'Dùng Linh Quả (/farm) hoặc Đan Dược (/luyendan) để tăng Level (tối đa Lv.100) và Tinh Thạch Nâng Sao tại /upgrade để đột phá Sao (1–10 Sao).' },
          { label: 'Thiện Cảm & Khẩu Vị', detail: 'Mỗi loài Pet có 1 món Chính và danh sách món Yêu Thích tại 12 quán /quanli; giữ Thiện Cảm cao giúp Pet mang quà về và tránh đình công.' },
        ],
      },
      {
        id: 'equipment',
        title: 'Pháp Bảo, Đài Quay Trấn Bể Tổng Roll & Cường Hóa D -> S (/quaytran, /equip, /enchant)',
        badge: 'Pháp Bảo',
        summary: '601 Pháp Bảo (394 Pháp Bảo chuẩn + 207 Chuyên Vũ Cứu Cực 3 Dạng R1–R5) & 15 Huyết Vực Cứu Cực, 144 Pháp Bảo Chân Thần (gồm 34 Chiến Hồn Chân Thần), Trấn Angel 1.14x & Set 2/3, cường hóa D -> S.',
        steps: [
          { label: 'Đài Quay Trấn — Bể Tổng Roll Toàn Bộ PA B2 (/quaytran — 881 Món Công Khai)', detail: 'Bể tổng hợp nhất 219 Trấn & Huyết Vực Cứu Cực (73 Pet Hồn Nguyên • 0.0065% cố định, Pity 9.580) cùng trọn bộ 391 Pháp Bảo (50%) + 271 Lãnh Địa gồm đủ 60 Lãnh Địa Ver 3.0 (50%). Biểu giá PA B2 Ver 3.1: 225 LT/Vé • 2.000 LT/10x (9 Vé) • 3.375 LT/15 Vé (giới hạn mua Vé bằng LT tối đa 15 Vé/ngày) hoặc 3 TT = 15 Vé không giới hạn ngày (/autoroll loai:signature phí +10% = 2.200 LT/10x, 0% nếu dùng Vé). Thức Tỉnh Dạng 2 tốn 80 TT + 80.000 LT (Chân Thần+), Dạng 3 tốn 160 TT + 180.000 LT (Hồn Nguyên); bảo toàn 100% khi /explorer.' },
          { label: 'Đặc Quyền Trấn Thiên Thần (Angel) & Luật 6-Cứu-Cực Vampire', detail: 'Trang bị Cứu Cực của 10 Thiên Thần khi lắp cho BẤT KỲ Pet khác chủ vẫn nhận 1.14x Chỉ Số Dạng 1 (nhân Tinh Luyện R1–R5) + 100% HAX Dạng 1; mặc 2 hoặc 3 món Angel kích hoạt Set Thiên Sứ Vạn Tương (+8% SPD & +6% Toàn Chỉ Số). 5 Huyết Tộc Vampire sở hữu 15 Huyết Vực Cứu Cực (100% Set Huyết Vực) và hưởng 70% sức mạnh khi đeo kèm 3 Pháp Bảo Cứu Cực khác chủ.' },
          { label: '3 Ô Trang Bị & Nhãn Bộ 1/2/3', detail: 'Mỗi Linh Thú mang tối đa 1 Vũ Khí, 1 Bảo Ngọc và 1 Chiến Hồn; lắp nhanh qua /equip hoặc /inv với nhãn (Đang trang bị: Bộ X) đồng bộ xuyên suốt /inv, /phapbao, /linhthu, /linhvuc & /equip.' },
          { label: 'Cường Hóa Bậc D -> S (/enchant) & /dismantle', detail: 'Áp dụng bậc cường hóa D -> C -> B -> A -> S cho Linh Thú, Pháp Bảo và Huyết Vực Cứu Cực; dùng /dismantle hoặc /autosell để thu hồi LT từ đồ dư.' },
        ],
      },
      {
        id: 'domains',
        title: 'Lãnh Địa: Linh Vực, Thần Thức & Thần Cảnh (/linhvuc)',
        badge: 'Lãnh Địa',
        summary: '214 Lãnh Địa (96 Linh Vực, 59 Thần Thức, 59 Thần Cảnh) kích hoạt từ Hiệp 2 trong giao tranh, tiêu hao Linh Mạch để áp đặt hiệu ứng toàn cục, khắc chế và Đạo Áp.',
        steps: [
          { label: '3 Tầng Lãnh Địa & Linh Mạch', detail: 'Gồm 96 Linh Vực (nền tảng), 59 Thần Thức (tinh thần & kháng hiệu ứng) và 59 Thần Cảnh (cảnh giới cao nhất); vận hành bằng Linh Mạch và cộng hưởng cùng Bộ Set.' },
          { label: 'Đạo Áp & Đội Hình 3v3', detail: 'Khi vượt bậc tiến hóa hoặc kích hoạt đúng ngưỡng Lãnh Địa sẽ tạo Đạo Áp lên mục tiêu yếu hơn; trong Tam Thú 3v3 dùng duy nhất bộ Vực/Thức/Cảnh của Đội Trưởng.' },
        ],
      },
      {
        id: 'battle',
        title: 'Chiến Đấu: /battle, /bet, /dungeon, Tháp 1000 Tầng, Tam Thú F300 & /testbuild',
        badge: 'Ver 2.7',
        summary: 'Chiến đấu 1v1 & 3v3 với Web Battle Log 6 giờ, Tháp Đơn F1–F1000 (Reset tối đa 15 thẻ/ngày), Tam Thú F1–F300 (+20% LT), Bí Cảnh 12 Tầng (Pity 36), /bet 2.000 Chip & Đấu Thử.',
        steps: [
          { label: 'Tháp Thí Luyện Đơn 1000 Tầng & Thẻ Reset Tháp', detail: 'F500–F599 thưởng +15% LT, tuyến F600–F1000 giảm nhẹ -10% LT; F501–F1000 xoay vòng 10 Hệ Boss có Soi Thủ Tháp trên /nhiemvu. Thẻ Reset Tháp mua tại /shop (5.000 LT, 5/ngày), /shop_ngay (4.000 LT), /bet (2.000 Chip, 2/ngày) hoặc /exchange (650 Tinh Hoa), dùng tối đa 15 thẻ/ngày.' },
          { label: 'Tam Thú Thần Tháp (F1–F300 — 3v3 & 3vBoss)', detail: 'Ra trận 3 Pet khác loài + 9 Pháp Bảo + Vực Đội Trưởng (5 lượt/ngày), tăng +20% LT toàn tháp, xuất Ảnh Đội Hình 1600x800 & nút [Tháo Đội Hình]. Hồi lượt bằng Thẻ Tẩy Tủy Tam Thú; F300 mở viền Vạn Thú Chí Tôn.' },
          { label: 'Đấu Thử /testbuild', detail: 'So kèo trực tiếp giữa Bộ 1 / Bộ 2 / Bộ 3 của chính bạn theo chế độ 1 Trận (Battle Card + Web Log 6 giờ) hoặc 10 Trận (5 lượt đi trước mỗi bên), miễn phí hoàn toàn.' },
          { label: 'Bí Cảnh 12 Tầng (/dungeon — Pity 36 Lượt F12)', detail: 'Chinh phục 12 tầng Bí Cảnh (cấm hồi máu/bất tử, khiên giảm 50%; 0% Hồng Mông Tinh & Mảnh Hỗn Độn). F12 (>= 3 Tinh Anh) rớt Đạo Tinh tự nhiên 0.2%–0.5% theo Trùm (Boss 1/2/3), bảo hiểm cứng 36 lượt, kèm Mảnh Chân Thần Binh Tinh & Thẻ Reset Chéo.' },
          { label: 'Đấu Trường /bet (50–2.000 Chip) & Linh Mạch /linhmach', detail: 'Cược PvP / PvE từ 50–2.000 Chip (rút Chip chịu phí 15%) hoặc chiếm giữ Linh Mạch qua 6 Giờ Vàng để thu Linh Thạch thụ động.' },
        ],
      },
      {
        id: 'economy',
        title: 'Kinh Tế: /roll, /autoroll, /shop, /shop_dacbiet, /autofarm & Chống Clone 4 Lớp',
        badge: 'Ver 2.7',
        summary: 'Biểu giá Gacha 2.7, Shop Chủ Nhật (1.200 LT = 1 TT), Nông Trại (-5% LT, lãi dương), Linh Ngư Trì (11.500 LT/ngày), Minigame (/coinflip, /bet, /thutrieu) & Lá Chắn Chống Clone.',
        steps: [
          { label: 'Gacha /roll, /autoroll & Phân Tầng Độc Nhất', detail: '/roll Pet/Đồ/Role tốn 135 LT (1.200 LT/10x), Linh Vực 150 LT (1.350 LT/10x); /autoroll (+10% phí, 0% nếu dùng Vé) hỗ trợ cả Đài Quay Trấn (loai:signature). Độc Nhất 0.015% ưu tiên Tối Thượng thường trước nhánh Hồn Nguyên (15%), Mythic Pity 450 ở mốc 2.5%.' },
          { label: 'Shop Đặc Biệt Chủ Nhật (/shop_dacbiet) & Vật Tư (/shop)', detail: 'Chủ Nhật đổi 1.200 LT = 1 TT (tối đa 200 TT/tuần) mua Hồn Nguyên Đạo Tinh (280 TT, 1/14 ngày, Lv.80+), Hồng Mông Tiến Hóa Tinh (160 TT), Hộp Role Chí Tôn 30d (120 TT), Thẻ Chọn Thần Thoại (55 TT • 1.2% Độc Nhất), Mảnh Binh Tinh (14 TT). /shop bán Thẻ Bảo Vệ Farm 850 LT (trần 16), Cám 195/550/1.050 LT.' },
          { label: 'Nông Trại /autofarm, /exchange fish & Minigame', detail: 'Sinh hoạt /farm, /luyendan, /explorer, /linhmach, /dongphu giảm nhẹ -5% LT (vẫn lãi dương); bán cá nuôi /exchange fish trần 11.500 LT & 120 Ngư Phù/ngày. Minigame giữ gọn /coinflip, /bet và /thutrieu (đã gỡ /dothach, /slots, /blackjack, /crash).' },
          { label: 'Lá Chắn Chống Clone 4 Lớp (/tangqua & /updates)', detail: '/tangqua áp trần phẳng 10.000 LT/ngày, nhận 50.000 LT/tuần, cặp 15.000 LT/tuần, thuế 15%, khóa chuyển tiếp 24h (Lv >= 30, Discord >= 30d, Bot >= 14d, hoạt động <= 7d). Quà /updates yêu cầu Lv >= 15 + Discord >= 30d + hoạt động <= 14d.' },
        ],
      },
      {
        id: 'explorer',
        title: 'Thám Hiểm 12 Địa Danh (/explorer)',
        badge: 'Thám Hiểm',
        summary: 'Cử Linh Thú rảnh đi thám hiểm 12 đại lục (2/3/6/12h) thu Linh Thạch, Mảnh Tinh Hoa Hỗn Độn (0.5%), Tuyệt Ấn Thạch (5%, 25% khi bật Bùa) và 3 Thẻ Reset tại 6h/12h (0% Mảnh Chân Thần Binh Tinh).',
        maps: explorerMaps,
        steps: [
          { label: 'Khóa Bộ Trang Bị & Săn Mảnh / Thẻ Reset', detail: 'Pet đi /explorer khóa bộ đang mang (chuyển Bộ 2/3 trong /inv để đánh tiếp). Rớt Mảnh Tinh Hoa Hỗn Độn (0.5%), Tuyệt Ấn Thạch (5%, 25% khi bật Bùa) và 3 Thẻ Reset Đa Chế Độ ở mốc 6h/12h — lưu ý 0% Mảnh Chân Thần Binh Tinh.' },
          { label: 'Thuận Hệ (+6% Sống • +10% LT) & Vật Phẩm Hỗ Trợ', detail: 'Khi Pet hoặc Lãnh Địa khớp hệ Map nhận +6% Tỉ Lệ Sống & +10% LT; dùng Cá Nướng Hoàng Kim tăng hiệu suất và Cửu Chuyển Hoàn Hồn Lộ hồi sinh Pet Độc Nhất trọng thương.' },
        ],
      },
      {
        id: 'roles',
        title: '65 Roles Quyền Năng, Chiết Hạn 2:1 (/roles), Gia Tộc (/giatoc) & Tiên Lữ (/marry)',
        badge: 'Xã Hội & Role',
        summary: '65 Role Quyền Năng 5 bậc (trần buff 75/60/60, trần 365d, /exchange 500 LT), 5 Chí Tôn 0.03%, Chiết Hạn 2:1 (/roles), /gieoque [Thắp Linh Hương] & /marry [Ly Hôn].',
        steps: [
          { label: '65 Role Quyền Năng & Hộp Role Chí Tôn (30 Ngày)', detail: 'Quay tại /roll loai:role (0.03% Chí Tôn bỏ mốc 7d, 0.57% Thần Thoại, 14% Tiên, 25% Linh, 60.4% Phàm) hoặc mua 24 Role Phàm ở /shop. Chủ Nhật có Hộp Role Chí Tôn 30 Ngày (120 TT, 1/tuần) tại /shop_dacbiet mở bằng /use.' },
          { label: 'Chiết Hạn 2:1 (/roles) & /gieoque Tích Hợp', detail: 'Mở Hub /roles Đeo/Tháo nhanh 1–5 Slot hoặc đổi ngày 2:1 giữa 2 Role cùng phẩm cấp (>=14d). Dùng /gieoque kèm nút [Thắp Linh Hương] tích hợp (gộp từ lệnh thắp hương cũ).' },
          { label: 'Gia Tộc & Tiên Lữ (/marry)', detail: 'Gia nhập hoặc lập Gia Tộc từ Lv.20 (/giatoc) tham gia Clan War 24h; kết đôi Tiên Lữ (/marry) nhận buff Song Tu và mở nút [Ly Hôn] xác nhận 2 bước ngay trong /marry.' },
        ],
      },
      {
        id: 'quanli',
        title: 'Phố Thương Mại /quanli, Ca Trực Vàng, Bảo Dưỡng & Tạm Dừng (Ver 2.7)',
        badge: 'Ver 2.7',
        summary: 'Quản lý 4 ô quán (-5% sản lượng LT từ Ver 2.7), Ca Trực Vàng 6 ca/ngày, Trục Sức Chứa (C) PA A, Bảo Dưỡng 5 bậc, Ví Bé 10p và đồng bộ nhiệm vụ.',
        image_url: safeR2('assets/cdn_webp/ql_shift_chef.webp') || safeR2('assets/quanli/icons/shop_supply_crate.webp'),
        steps: [
          { label: 'Ca Trực Vàng Chủ Quán (6 ca/ngày • 30p CD)', detail: 'Chọn Đứng Bếp Điều Vị (150–450 LT, Cá Tươi nhân 1.5x thưởng nóng + +30% LT/h), Tiếp Đón Khách Quý (200–600 LT + +20đ Thiện Cảm + 2x Sổ Khách Quý) hoặc Quảng Bá Lễ Hội (+35% Khách & +10% VIP).' },
          { label: 'Bảo Dưỡng Quán & Độ Bền 90–100%', detail: 'Quán giảm 25% độ bền/ngày (đóng băng khi Nghỉ Phép); phí sửa 5%–10% doanh thu ngày. Bật Tự Động Bảo Dưỡng (<70% tự sửa) và giữ 90–100% độ bền nhận +3% LT, +5% Khách Quý.' },
          { label: 'Tiếp Tế Nguyên Liệu & Tiên Ngư (24h)', detail: 'Dùng Gói 1 (50 Linh Quả), Gói 2 (Thanh Tâm Đan/120 Linh Quả), Gói 3 (Hồng Mông Tạo Hóa Đan) và Hộp Tiếp Tế Tiên Ngư từ /cauca (+25% LT & +25% VIP, +8% quán ẩm thực).' },
          { label: 'Trạng Thái Tạm Dừng & Hoạt Động /nhiemvu', detail: 'Tự động tạm dừng mua sắm và đóng băng Khó Chịu khi bật Nghỉ Phép, đi /explorer hoặc Trọng Thương. Mọi thao tác Thu tiền, Ca Trực, Tiếp Tế, Bảo Dưỡng & Nạp Ví Bé đều tính tiến độ /nhiemvu.' },
        ],
      },
      {
        id: 'cauca',
        title: 'Tiên Hồ Thùy Điếu (/cauca) — 7 Ngư Trường, 40 Cá, Hải Vương & Linh Ngư Trì 8 Ô',
        badge: 'Ver 2.7',
        summary: '7 Ngư Trường, 40 loài cá, 6 Cần Câu, 4 Mồi, 6 Hải Vương rớt Thẻ Reset Chéo, 5 Món Tiên Trù, Bể Thủy Cung 6 ô (800 LT/ngày) & Linh Ngư Trì 8 Ô (11.500 LT/ngày).',
        image_url: safeR2('assets/cdn_webp/banner_fishing_sanctuary.webp') || safeR2('assets/fishing/rod_t6_hon_don.webp'),
        steps: [
          { label: 'Quăng Cần, 3 Mồi /exchange & Tự Đổi Linh Quả', detail: 'Chọn Ngư Trường + Mồi rồi nhấn [Quăng Cần] (+15–25% kg khi khắc chuẩn). 3 mồi đặc biệt đổi bằng Linh Quả tại /exchange (Ngũ Sắc 8 • Đan Hương 12 • Huyết Long 25, chung trần 2/ngày); hết mồi vẫn giữ ghim & tự đổi Linh Quả (bảo vệ Ngư Phù, không tụt mồi thường).' },
          { label: '6 Hải Vương & Thẻ Reset Chéo (6.7%)', detail: '6 Hải Vương ẩn từ Hồ II–VII (chiến đấu an toàn 100%). Thắng rớt Vảy Hải Vương, Cá Hoàng Kim, 2.5% Khung Hải Vương, 0.6% Thẻ Tẩy Trần và 6.7% Thẻ Reset Đa Chế Độ (2.5% Tam Thú / 3.0% Bí Cảnh / 1.2% Đấu Trường).' },
          { label: 'Chợ Cá (800 LT/Ngày) & Ngư Lung 6h', detail: 'Bán cá câu tay nhận tối đa 800 LT/ngày sau mọi buff; phần dư đổi 100% sang Ngư Phù nâng Cần/Mồi/Tiên Trù. Đặt tối đa 2 Ngư Lung/ngày (6h/lồng).' },
          { label: 'Tiên Trù 5 Món & Bể Thủy Cung 6 Ô', detail: 'Chế 5 món Tiên Trù liên thông /quanli, /pet, /explorer, /linhmach, /luyendan. Thả tối đa 6 loài khác nhau vào Bể Thủy Cung nhận tối đa +6% EXP Chat/Voice, +6% Luck và +6% Quán Hải Sản (0% PvP).' },
          { label: 'Linh Ngư Trì (8 Ô) & /exchange fish', detail: 'Từ Lv.10+ & >=5 cá mở sẵn 2/8 ô (2 cá thường/ô), dùng 3 loại cám 195/550/1.050 LT. Bỏ đói >48h tụt -25%/ngày tới chết (KHÔNG Nghỉ Phép); bán cá nuôi ở /exchange fish trần 11.500 LT & 120 NP/ngày.' },
        ],
      },
      {
        id: 'uocnguyen',
        title: 'Linh Thụ Ước Nguyện (/uocnguyen) — 3 Nấc Cầu Phúc, Mưa Hoa 50/50 & Quầy Phúc Duyên',
        badge: 'Ver 2.7',
        summary: 'Hệ thống 0% PvP hàng ngày với 3 nấc dâng lễ (2.000/6.000/18.000 LT • trần 46.000 LT/ngày), 4 Phúc Lợi sinh hoạt tối đa 12g, Cây Server 50/50 & Quầy Đổi Phúc Duyên.',
        image_url: safeR2('assets/items/wish_silk_ribbon.webp') || safeR2('assets/quanli/shops/shop_flower_tea.webp') || safeR2('assets/badges/su_sparkle.webp'),
        steps: [
          { label: '3 Nấc Dâng Lễ Hàng Ngày (Reset 00:00 UTC+7)', detail: 'Nấc 1 Treo Dải Lụa (2.000 LT hoặc 1 Dải Lụa Cầu Phúc Miễn Phí, 5/ngày): quà sinh hoạt + +1 Phúc Duyên + +6 Thiện Cảm Pet + +1 Cây. Nấc 2 Thả Hoa Đăng (6.000 LT, 3/ngày): quà cao + 1 Phúc Lợi 3h + +3 Phúc Duyên + +3 Cây. Nấc 3 Dâng Đèn Thiên Hà (18.000 LT, 1/ngày): 3 gói quà + Phúc Lợi 6h (1 hoặc Toàn Diện 4) + +10 Phúc Duyên + +10 Cây & Bảng Công Đức.' },
          { label: '4 Phúc Lợi Sinh Hoạt (Trần 12h) & Mưa Hoa Tiên Giới 50/50', detail: '4 Phúc Lợi gồm Hương Hoa Tĩnh Tâm (+10% EXP), Thuận Phong Tầm Bảo (-12% thời gian /explorer), Ngư Thủy Đồng Điệu (+12% cá Hiếm/Thần Thoại) và Thanh Khí Dưỡng Thần (xả ngay -18% & -12% tốc Trọc Khí). Khi Cây Server đạt 50/50 sẽ kích hoạt Mưa Hoa 2h (+12% EXP, -15% Trọc Khí) & mở [Hái Lộc Linh Thụ] (1/ngày).' },
          { label: 'Quầy Đổi Phúc Duyên & Danh Hiệu Độc Quyền', detail: 'Dùng điểm Phúc Duyên đổi 3 Danh hiệu (25 / 60 / 120đ), Đạo Cảnh Linh Thụ Hoa Đăng Dạ Cảnh (90đ), Khung Hoa Đăng Linh Thụ (140đ • +12% EXP & LT) và 5 vật phẩm tiện ích tuần (Reset Tam Thú 14đ, Bí Cảnh 16đ, Giải Đấu 20đ, Bùa Đá 12đ, Đá Tuyệt Ấn 24đ — 1/tuần).' },
        ],
      },
      {
        id: 'tournament',
        title: 'Đấu Trường Vạn Giới Thí Luyện (/tournament) — Roguelike 30 Ải Đội Hình Ảo',
        badge: 'Ver 2.3',
        summary: 'Roguelike 30 Ải (6 Chương x 5 Ải) cho Solo 1v1 và Party 1–3 người: 2 lượt/ngày, 30/30 Battle Card + Web Log 1 giờ, Ảnh Nháp 1500x750, cô lập 100% túi đồ và tối đa 15.000 LT/người/lượt.',
        image_url: tournamentShowcase.banner_url || tournamentShowcase.crest_url,
        chapters: tournamentChapters,
        steps: [
          { label: '2 Lượt/Ngày & Thẻ Chiêu Chiến Vạn Giới', detail: 'Mỗi ngày có 2 lượt miễn phí (trừ khi chia 3 Pet khởi đầu tinh anh ảo). Có thể nạp thêm bằng Thẻ Chiêu Chiến Vạn Giới qua /use (yêu cầu Lv.25+, tối đa 1 thẻ/ngày & 2 thẻ/tuần).' },
          { label: 'Ảnh Nháp 1500x750 & Thẻ Cơ Duyên (90s)', detail: 'Mỗi ải bốc Bộ Thẻ Cơ Duyên cá nhân trên Ảnh Nháp 3 Thẻ (1500x750), có 1 lần Đổi Lại Thẻ mỗi Chương. Hạn chọn thẻ 90 giây; nếu quá hạn chọn tự động liên tiếp >=5 ải sẽ khóa thưởng chống AFK.' },
          { label: '30/30 Battle Card, Web Log 1 Giờ & Tỉ Lệ Party', detail: 'Đầu ải hồi 100% MaxHP; cả 30/30 ải đều xuất Battle Card kèm Web Battle Log (lưu 1 giờ). Địch co giãn theo Party: 1p (1.0x HP), 2p (1.85x HP, 1.15x ATK), 3p (2.65x HP, 1.28x ATK + 30% AoE).' },
          { label: 'Cô Lập 100% Túi Đồ & Phần Thưởng Ải 30', detail: 'Đội hình ảo cô lập hoàn toàn khỏi kho thật (/inv, /info). Tổng kết tối đa 15.000 LT/người/lượt kèm Đá Sao/Khắc Ấn (Ải 15+), Mảnh Chân Thần Binh (Ải 19+), Thẻ Reset Chéo (Ải 20–30) và 1.0% Thẻ Tẩy Trần ở Ải 30.' },
        ],
      },
      {
        id: 'nhiemvu_reset',
        title: 'Nhiệm Vụ /nhiemvu & 3 Thẻ Reset Đa Chế Độ',
        badge: 'Ver 2.3',
        summary: 'Hệ thống 7 Nhiệm Vụ Ngày (2 cố định + 5 xoay vòng), 5 Hợp Đồng Tuần (gồm Hoạt động Thương mại /quanli) và 3 Thẻ Reset Đa Chế Độ rớt chéo từ Ma trận 10 nguồn.',
        steps: [
          { label: '7 Nhiệm Vụ Ngày & Hoạt Động Thương Mại', detail: 'Gồm 2 nhiệm vụ cố định (/daily, 150 EXP) + 5 nhiệm vụ xoay vòng trong 11 mẫu (đủ 7/7 thưởng thêm +170 LT + Vé/Đá). Riêng mục /quanli tính qua cả Thu tiền, Ca Trực, Tiếp Tế, Bảo Dưỡng & Nạp Ví Bé.' },
          { label: '5 Hợp Đồng Tuần (5/5 Thưởng Lớn)', detail: 'Hoàn thành 15 ca /job, 25 thắng Battle/Tháp, 10.000 EXP, 6 lượt Bí Cảnh/Thám Hiểm và 5 hoạt động /quanli; đủ 5/5 nhận thêm +900 LT, +6 Đá Khắc Ấn và chắc chắn 100% nhận 1 Thẻ Reset Chéo.' },
          { label: '3 Thẻ Reset Đa Chế Độ (Ma Trận 10 Nguồn)', detail: 'Dùng qua /use (trần túi 10, không bán /shop, 0% tự rơi ở mode cùng loại): Thẻ Tẩy Tủy Tam Thú (1/ngày, < F300), Thẻ Khai Mở Bí Cảnh (1/ngày) và Thẻ Chiêu Chiến Vạn Giới (Lv.25+, 1/ngày & 2/tuần) rớt chéo từ 10 chế độ.' },
        ],
      },
      {
        id: 'ai_mention',
        title: 'Trợ Lý AI @Nhiễm Nhiễm',
        badge: 'Ver 2.8',
        summary: 'Trợ lý AI phản hồi trực tiếp khi tag @Nhiễm Nhiễm với gemini-4-hydrogen (ShopDonk), trần ngữ cảnh 30.000 token, 3 tầng ký ức mở rộng & tự động dự phòng Google Gemini.',
        steps: [
          { label: 'Cách Gọi & 2 Phong Cách Phản Hồi', detail: 'Tag @Nhiễm Nhiễm hoặc reply tin nhắn của bot để hỏi công thức, khắc hệ, chỉ số hay lộ trình chơi. Bot giữ phong thái Thanh Lãnh Slay với thành viên và Dịu Nhẹ Trung Thành riêng với Tiểu thư Fuyumi.' },
          { label: '3 Tầng Ký Ức, 30.000 Token & Auto-Fallback', detail: 'Mở rộng ngữ cảnh 30.000 token (tối đa 24 tin kênh, 16 lượt đối thoại cá nhân & 20–36 ghi nhớ dài hạn); dùng gemini-4-hydrogen làm luồng chính, tự chuyển Google Gemini khi Search Grounding hoặc khi gặp lỗi.' },
        ],
      },
      {
        id: 'van-gioi-chinh-do',
        title: 'Vạn Giới Chinh Đồ (/chinhdo & realm.thodong.com) — Chiến Lược Lục Giác 900x900',
        badge: 'Ver 2.8',
        summary: 'Cổng chiến lược Web thời gian thực (https://realm.thodong.com) kết hợp lệnh Discord /chinhdo & Radar DM 2 phút: bản đồ 900x900 (20 vùng), 4 Chặng 4 ngày, Khiên 5 ngày, +10.000 Tri Linh Khai Quốc, Nạp 1 chiều LT->TL, 5 Pet Sinh Tử Thật, Mê Cung Slime & Cầu Đổi Tri Linh.',
        image_url: safeR2('assets/badges/su_realm_star.webp') || safeR2('assets/maps/explorer_world_map_v14.webp'),
        steps: [
          { label: 'Bản Đồ 900x900, Lõi Cấm 250x250 & Vốn Khai Quốc +10.000 TL', detail: 'Đặt Thành Chính ngoài Lõi Cấm Base 250x250 quanh Vạn Giới Thiên Đô (169 ô), cách Thành khác >= 12 ô. Nhận ngay +10.000 Tri Linh Khai Quốc khi xác nhận /updates v2.8 (hoặc khi đặt Thành) cùng 20 Dân Công + 20 Bộ Binh và Khiên Tân Thủ 5 ngày.' },
          { label: 'Hậu Cần 3 Khoang, Radar 120–144 Ô (DM 2 Phút) & Linh Chu', detail: 'Hành quân quản lý 3 khoang Lương Thực / Nước Sạch / Đặc Sản; Quan Đạo giảm 35% thời gian, Linh Chu tăng x2 tốc & x5 tải trên Sông/Biển. Tháp Canh quét 120–144 ô và gửi cảnh báo DM mỗi 2 phút.' },
          { label: '5 Pet Sinh Tử Thật vs Mê Cung Slime (Vòng Tay Hồi Sinh)', detail: 'Từ Chặng 3 điều tối đa 5 Pet (200–800 quân). Nếu tử trận ngoài bản đồ, Pet bị xóa khỏi user_pets Discord nhưng bảo toàn 100% Trấn Cứu Cực và hoàn 100% Ví Bé LT. Khi vào Mê Cung Slime (Chặng 2+), Vòng Tay Hồi Sinh bảo hộ 0% chết thật (Rương 7 ngày).' },
          { label: '22->44 Đặc Sản, Nạp 1 Chiều (10k LT->2k TL) & Cầu Đổi LT', detail: 'Tinh chế 22 thô thành 44 đặc sản (1.4x–1.7x). Hỗ trợ nạp 1 chiều 10.000 LT = 2.000 TL (trần 2.000 TL/ngày, 10.000 TL/tuần; khóa nội bộ, ưu tiên tiêu trước). Tri Linh Sạch rút sang LT theo trần tuần (60k–225k LT, Sàn Vận Hành 70%).' },
        ],
      },
      {
        id: 'santhu-v31',
        title: 'Săn Thú 24/7 (/santhu), Đồ Giám Ma Thú & Chuyển Đổi Lệnh Tier-1 (Ver 3.1)',
        badge: 'Ver 3.1',
        summary: 'Chế độ Active Pet PvE 24/7 với 10 Khu Nguyên Tố x 3 Tầng (100/130/150 LT), Soft-Decay 100/60/30/15% (0% Role %LT), Đồ Giám Ma Thú (+1%..+15% PvE), Alpha Đột Kích chống macro, Lò Hồn Tinh, PA B2 /quaytran & Bảng Chuyển Đổi 7 Nhóm Lệnh Tier-1 (71/100 ON).',
        image_url: safeR2('assets/badges/su_realm_star.webp') || safeR2('assets/maps/explorer_world_map_v14.webp'),
        steps: [
          { label: '10 Khu Nguyên Tố x 3 Tầng & Soft-Decay 100/60/30/15%', detail: 'Tách riêng 10 hệ (Hư Không độc lập Hỗn Độn), Địa Mạch xoay mỗi 4 giờ thưởng +25% Ma Hồn Tinh. Tầng 1/2/3 trả 100/130/150 LT gốc nhân Soft-Decay (trận 1..20: 100%, 21..50: 60%, 51..100: 30%, 101+: 15% sàn vĩnh viễn; 0% buff Role %LT, reset 00:00 UTC+7).' },
          { label: 'Đồ Giám Ma Thú (+1%..+15% PvE), Alpha Đột Kích & Bond', detail: 'Đồ Giám Ma Thú tích điểm săn mở thưởng +1%..+15% hiệu suất PvE + Danh Hiệu (0% PvP). Mỗi 12–15 trận (6–8 trận với Hương Dụ 1.500 LT) gặp Alpha Đột Kích (Phá Chiêu / Phản Kích / Né Tránh nhận 1.5x LT + 2x MHT + 3 Thiện Cảm; trần Bond +25/ngày hoặc +40/ngày với Hương Dụ).' },
          { label: 'Lò Hồn Tinh, Hương Dụ & Lệnh Truy Nã', detail: 'Lò Hồn Tinh đổi Ma Hồn Tinh lấy Thẻ Reset Tháp (3/tuần), Linh Nguyên thường (1/tuần), Vé Cầu Trấn (5/tuần) và khóa cứng không đổi linh_nguyen_hon_nguyen. Hương Dụ giá 1.500 LT (20 trận); Lệnh Truy Nã giá 3.500 / 7.500 LT (tối đa 3/ngày).' },
          { label: 'Bảng Chuyển Đổi 7 Nhóm Lệnh Tier-1 (Ver 3.1 — 71/100 ON)', detail: 'Gộp 7 nhóm gọn sạch: /giveaway_list + /giveaway_check + /giveaway_end + /giveaway_cancel + /reroll -> /giveaway (giữ /giveaway_create); /queue + /sound -> /music (giữ /play); /sticky-set + /sticky-off -> /sticky; /autofarm -> nút trong /farm; /autosell -> nút trong /roll; /rank -> thẻ trong /profile (giữ 2000x410); /doiqua -> Tab Phế Tu Vi trong /exchange.' },
        ],
      },
    ],
    faq_categories: faqCategories,
    faqs: allFaqs,
    item_groups: itemGroups,
    items_guide: allItemsGuide,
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
      { id: 'hon_don', name: 'Hỗn Độn / Hư Không', group: 'Tứ Đại Dị Tố', beats: 'x1.20 sát thương & xuyên 60% DEF mọi hệ', weak_to: 'Không bị hệ nào khắc chế (-15% ST nhận vào)', note: 'Đứng ngoài Ngũ Hành, gây x1.20 sát thương, xuyên 60% DEF và giảm 15% sát thương nhận vào.' },
      { id: 'loi', name: 'Lôi', group: 'Tứ Đại Dị Tố', beats: 'Thủy, Kim (x1.30)', weak_to: 'Không bị hệ nào khắc chế (Thủy, Kim đánh vào chỉ x0.80)', note: 'Khắc mạnh Thủy & Kim (+30% sát thương), gây choáng và sát thương xuyên khiên.' },
      { id: 'quang', name: 'Quang', group: 'Tứ Đại Dị Tố', beats: 'Ám (x1.25)', weak_to: 'Ám (x1.25 lưỡng cực)', note: 'Tương khắc lưỡng cực với Ám (+25% sát thương), miễn nhiễm khống chế, hồi máu và bất tử.' },
      { id: 'am', name: 'Ám', group: 'Tứ Đại Dị Tố', beats: 'Quang (x1.25)', weak_to: 'Quang (x1.25 lưỡng cực)', note: 'Tương khắc lưỡng cực với Quang (+25% sát thương), giảm hồi máu, mị hoặc và kết liễu.' },
    ],
    terms: [
      { id: 'hyperbolic_def', category: 'Chỉ Số & Giáp', title: 'Giáp Hyperbolic (K = 10.000)', summary: 'Công thức giảm sát thương tiệm cận theo DEF/(DEF + 10.000), giúp chỉ số DEF cao vẫn có giá trị rõ rệt mà không bị bất tử tuyệt đối.' },
      { id: 'damage_types', category: 'Sát Thương', title: '4 Loại Sát Thương', summary: 'Vật Lý / Nguyên Tố (giảm bởi Giáp & Kháng), Sát Thương Chuẩn (True Damage — bỏ qua Giáp thường, chỉ giảm bởi Kháng Chuẩn), Sát Thương Độc/Thiêu Đốt (DoT) và Sát Thương Phản Đòn.' },
      { id: 'reflect', category: 'Phòng Thủ', title: 'Phản Đòn & Phản Trảm', summary: 'Trả lại một phần sát thương nhận vào về phía kẻ tấn công; có giới hạn an toàn và chịu ảnh hưởng bởi Khiên chuyên biệt.' },
      { id: 'shields', category: 'Khiên & Khắc Chế', title: 'Khiên Chuyên Biệt, Xuyên Giáp (72%) & Xuyên Khiên (65%)', summary: 'Ver 2.5 chuẩn hóa Xuyên Giáp theo công thức nhân giảm dần 1 - ∏(1 - p_i) trần 72%, Xuyên Khiên 40/46/52% trần 65% đồng bộ 1v1 & 3v3, cùng 5 cơ chế khắc chế Khiên.' },
      { id: 'cleanse', category: 'Hiệu Ứng', title: 'Thanh Tẩy (Cleanse) Toàn Diện', summary: 'Xóa sạch toàn bộ 10 trạng thái bất lợi (kể cả Trúng Độc, Giảm Hồi Máu, Giảm SPD, Giảm ST, Giảm Chính Xác) một cách đồng nhất.' },
      { id: 'cc_charm', category: 'Khống Chế', title: 'CC, Mị Hoặc & Bất Tử', summary: 'Choáng/Đóng Băng làm mất lượt, Mị Hoặc chuyển hướng đòn đánh, Bất Tử giữ 1 HP trong thời gian hiệu lực.' },
      { id: 'dao_ap', category: 'Cảnh Giới', title: 'Đạo Áp & Bộ Set 2 Tầng', summary: 'Áp chế chỉ số khi chênh lệch bậc tiến hóa hoặc kích hoạt đủ trang bị/Lãnh Địa đồng bộ.' },
      { id: 'hon_nguyen_laws', category: 'Hồn Nguyên', title: 'Quy Tắc Hồn Nguyên (Law 1 & Law 2)', summary: 'Law 1 cân bằng nội chiến giữa các thực thể Hồn Nguyên (mirror damping); Law 2 bảo vệ ngưỡng tối thiểu trước các bậc thấp hơn.' },
      { id: 'enchant_tiers', category: 'Cường Hóa', title: 'Cường Hóa Bậc D -> S (Linh Thú & Pháp Bảo)', summary: 'Hệ thống cường hóa thống nhất 5 bậc D -> C -> B -> A -> S cho cả Linh Thú và Pháp Bảo thông qua lệnh /enchant.' },
      { id: 'web_battle_log', category: 'Chiến Đấu', title: 'Web Battle Log (6 Giờ • Giải Đấu 1 Giờ)', summary: 'Nhật ký chi tiết từng hiệp đấu của /battle, /testbuild, Tháp và /linhmach được lưu trên Web Log trong 6 giờ; riêng Giải Đấu /tournament lưu trong 1 giờ trước khi tự động hết hạn.' },
      { id: 'shop_maintenance', category: 'Phố /quanli', title: 'Độ Bền Quán & Trục Sức Chứa (C) PA A (25%→15%/Ngày)', summary: 'Ver 2.5: nâng Sức Chứa (C: 1→10) giảm hao mòn quán từ 25% xuống 15%/ngày (-40%), bỏ hẳn phụ phí sửa/đổi quán theo C, tăng +8% Tip VIP, +0.35% tỉ lệ VIP, +10% EXP/Bond Pet phụ và +0.35 điểm Hạng mỗi bậc.' },
      { id: 'quanli_active_shifts', category: 'Phố /quanli', title: 'Ca Trực Vàng Chủ Quán (6 Ca/Ngày • 30p CD)', summary: 'Điều hành trực tiếp tại /quanli: Đứng Bếp (150–450 LT, kèm 1 Cá Tươi nhân 1.5× thưởng nóng + +30% LT/h 3h, max 6h), Tiếp Đón Khách Quý (200–600 LT + +20đ Thiện Cảm Pet Nhân Viên + 2× Sổ Khách Quý 3h, max 6h) và Quảng Bá Lễ Hội (+35% Lượng Khách & +10% VIP 3h, max 6h; ca đầu miễn phí, ca 2+ tốn 15 Linh Quả). Kết quả khóa phiên chống tải lại gian lận.' },
      { id: 'tien_ho_thuy_dieu', category: 'Câu Cá /cauca', title: 'Tiên Hồ Thùy Điếu & Lực Căng 2 Bước', summary: 'Hệ thống 7 Ngư Trường, 40 loài cá và 6 Thủy Quái Hải Vương. Đọc nhịp phao để bấm Giật Mạnh / Thả Dây / Thu Đều (+15–25% cân nặng khi khắc chuẩn; Pet Chính có cơ hội cứu dây khi lệch nhịp).' },
      { id: 'be_thuy_cung', category: 'Câu Cá /cauca', title: 'Bể Thủy Cung 6 Ô & Trần Cứng Chợ Cá 800 LT', summary: 'Trưng bày tối đa 6 loài cá nhận tối đa +6% EXP Chat/Voice, +6% Luck và +6% lợi tức Quán Hải Sản (0% chỉ số chiến đấu PvP). Chợ Cá giới hạn 800 LT/ngày sau mọi buff, phần dư chuyển sang Ngư Phù.' },
      { id: 'van_gioi_thi_luyen', category: 'Giải Đấu /tournament', title: 'Đấu Trường Roguelike Đội Hình Ảo (30 Ải • Solo & Party 1-3)', summary: 'Mỗi ngày 2 lượt (trừ ngay khi chia 3 Pet khởi đầu). Qua 6 Chương x 5 Ải, đầu mỗi ải hồi 100% MaxHP toàn đội, bốc 3 Thẻ Cơ Duyên cá nhân (hạn 90s, 1 lần đổi thẻ/Chương; >= 5 ải liên tiếp tự chọn khóa mốc thưởng chống AFK). Trần cứng 15.000 LT/người/lượt sau mọi buff.' },
      { id: 'co_duyen_ao_co_lap', category: 'Giải Đấu /tournament', title: 'Cô Lập 100% Đội Hình Ảo', summary: 'Mọi Linh Thú, Pháp Bảo, Lãnh Địa, Chân Thần & Hồn Nguyên bốc được trong /tournament chỉ tồn tại tạm trong phiên đấu giải, tuyệt đối không ghi vào kho thật (/inv, /info) hay bảng chủ sở hữu Độc Nhất.' },
      { id: 'linh_ngu_tri', category: 'Câu Cá /cauca', title: 'Linh Ngư Trì (8 Ô) & /exchange fish', summary: 'Hồ nuôi cá 8 ô (Lv.10+ & >=5 cá mở sẵn 2 ô, tối đa 2 cá thường/ô) tách biệt Bể Thủy Cung; dùng 3 loại cám 195/550/1.050 LT (quá 48h bỏ đói tụt -25%/ngày tới chết, không Nghỉ Phép) và bán cá nuôi tại /exchange fish trần 11.500 LT & 120 Ngư Phù/ngày.' },
      { id: 'three_reset_cards', category: 'Lệnh /use & Thẻ Reset', title: '3 Thẻ Reset Đa Chế Độ', summary: 'Gồm Thẻ Tẩy Tủy Tam Thú (1/ngày), Thẻ Khai Mở Bí Cảnh (1/ngày) và Thẻ Chiêu Chiến Vạn Giới (Lv.25+, 1/ngày & 2/tuần). Trần túi 10 thẻ, không bán ở /shop, rớt chéo từ Ma trận 10 nguồn và 0% tự rơi ở mode cùng loại.' },
      { id: 'tay_hac_am', category: 'Gacha /roll', title: 'Tay Hắc Ám (3.5s / 7s)', summary: 'Cơ chế chống spam khi quay /roll liên tiếp nhanh hơn 3.5 giây: xuất hiện nút đỏ Đẩy Lùi Tay Hắc Ám trong 7 giây; bấm kịp để giữ trọn vật phẩm vừa quay, quá hạn sẽ bị thu hồi và chịu phạt.' },
      { id: 'healing_fatigue', category: 'Chiến Đấu', title: 'Mệt Mỏi Hồi Máu (Từ Hiệp 8)', summary: 'Từ Hiệp 8 trở đi, hiệu quả hồi máu trong giao tranh giảm dần 8% mỗi hiệp (tối đa giảm còn 50% hiệu suất) nhằm hạn chế các trận đấu kéo dài vô tận.' },
      { id: 'graze', category: 'Chiến Đấu', title: 'Sượt Đòn (Graze)', summary: 'Khi chỉ số Né Tránh vượt trần Né cơ bản, phần dư chuyển hóa một nửa thành tỉ lệ Sượt Đòn (tối đa 20%): đòn đánh vẫn chạm mục tiêu nhưng chỉ gây 50% sát thương, không bạo kích và không kích hoạt hiệu ứng khi né.' },
      { id: 'quanli_commercial_activity', category: 'Phố /quanli & /nhiemvu', title: 'Hoạt Động Thương Mại (/quanli & /nhiemvu)', summary: 'Nhiệm vụ /quanli trong 7 Nhiệm Vụ Ngày và 5 Hợp Đồng Tuần được ghi nhận thống nhất qua cả 5 thao tác: Thu tiền quán, Ca Trực Vàng, Tiếp Tế nguyên liệu, Bảo Dưỡng quán và Nạp Ví Bé.' },
      { id: 'nhiem_nhiem_ai', category: 'Trợ Lý AI', title: '@Nhiễm Nhiễm — AI Mention (30k Context & Auto-Fallback)', summary: 'Hệ thống AI khi tag @Nhiễm Nhiễm dùng gemini-4-hydrogen (ShopDonk) làm luồng chính với trần 30.000 token, 3 tầng ký ức mở rộng (24 kênh / 16 lượt / 20–36 ghi nhớ dài hạn) và tự động dự phòng Google Gemini + Search Grounding chọn lọc.' },
      { id: 'dong_phu_tien_khi', category: 'Động Phủ /dongphu', title: 'Động Phủ Tiên Khí & Thanh Trọc Khí (3h–12h)', summary: '8 kênh thoại tu luyện song song (22.000 LT / 7 ngày, đổi phòng 4.000 LT giữ hạn dư, két 16.000 LT) tích Tụ Bảo Bồn 270->140 hoặc 130->260 LT/giờ; sức chịu Trọc Khí 3h–12h theo bậc Pet Chính rảnh (rời Voice tự xả -20%/giờ).' },
      { id: 'thu_trieu_minigames', category: 'Thú Triều /thutrieu', title: 'Tổ Hợp 4 Minigame Linh Thú & 16 Sổ Ấu Linh', summary: '10 lượt/ngày (CD 90 phút) gồm Thú Triều Sinh Tồn (320–600 LT/wave + BXH Tuần), Ấp Linh Đản (16 Tiểu Ấu Linh), Vân Du Tầm Bảo và Hộ Đạo Trấn Mạch; tính tiến độ nhiệm vụ Minigame và mỗi lượt thắng xả -18% Trọc Khí + +10% LT Động Phủ 2 giờ.' },
      { id: 'uoc_nguyen_linh_thu', category: 'Linh Thụ /uocnguyen', title: 'Linh Thụ Ước Nguyện, Phúc Duyên & Mưa Hoa 50/50', summary: '3 nấc cầu phúc 0% PvP (2.000/6.000/18.000 LT, trần 46.000 LT/ngày) tích Phúc Duyên đổi Danh hiệu, Đạo Cảnh, Khung Viền (+12% EXP & LT) và 4 Phúc Lợi sinh hoạt (tối đa 12g); đạt 50/50 Cây Server mở Mưa Hoa Tiên Giới 2 giờ.' },
      { id: 'thien_than_angel', category: 'Chủng Tộc Thiên Thần', title: 'Thiên Thần (Angel) & Bộ Trấn Thiên Sứ Vạn Tương', summary: '5 Thiên Thần Độc Nhất tốc độ cao (690–770 SPD). 15 món Cứu Cực Thiên Thần khi đeo khác chủ giữ 1.14x chỉ số Dạng 1 (nhân R1–R5) + 100% HAX; mặc 2 hoặc 3 món Angel kích hoạt Set Thiên Sứ Vạn Tương (+8% SPD & +6% Toàn Chỉ Số).' },
      { id: 'van_gioi_chinh_do', category: 'Vạn Giới Chinh Đồ (/chinhdo)', title: 'Vạn Giới Chinh Đồ 900x900, Vốn 10k TL, Nạp 1 Chiều & Cầu Đổi LT', summary: 'Cổng chiến lược Web realm.thodong.com kết nối /chinhdo & Radar DM 2 phút: +10.000 Tri Linh Khai Quốc & 20 Dân Công + 20 Bộ Binh, nạp 1 chiều 10.000 LT = 2.000 TL (trần 2k/ngày, 10k/tuần, khóa nội bộ), Mê Cung Slime 0% chết thật, 5 Pet Sinh Tử và Cầu Đổi LT lũy tiến (60k–225k).' },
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
