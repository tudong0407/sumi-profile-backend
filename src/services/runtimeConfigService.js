/**
 * src/services/runtimeConfigService.js
 * Schema-validated synchronous runtime config cache + Supabase persistence & audit log
 * for Fuyumi Royal Studio v2.0.0.
 */

import { supabase } from '../config/supabase.js';

export const CANVAS_MAX_PIXELS = 3_200_000;
export const CANVAS_MIN_DIM = 200;
export const CANVAS_MAX_W = 2560;
export const CANVAS_MAX_H = 1600;
export const CANVAS_MIN_WEBP_QUALITY = 50;
export const CANVAS_MAX_WEBP_QUALITY = 98;
export const CANVAS_MIN_SCALE = 0.5;
export const CANVAS_MAX_SCALE = 2.0;

export const CANVAS_RENDER_DEFAULTS = Object.freeze({
  profile: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.6,
    width: 1600,
    height: 800,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 86,
    label: '/profile Hồ Sơ Tu Tiên',
  },
  rank: {
    baseW: 1000,
    baseH: 205,
    mode: 'scale',
    scale: 2.0,
    width: 2000,
    height: 410,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 86,
    label: '/rank Thẻ Cấp Độ',
  },
  battle_final: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.6,
    width: 1600,
    height: 800,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 88,
    label: '/battle Chiến Báo Cuối',
  },
  battle_mid: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.25,
    width: 1250,
    height: 625,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 84,
    label: '/battle Khung Giữa Hiệp & Web Log',
  },
  bet_card: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.5,
    width: 1500,
    height: 750,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 86,
    label: '/bet Soi Cửa & Kết Quả',
  },
  dungeon_card: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.4,
    width: 1400,
    height: 700,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 86,
    label: '/dungeon Boss & Chiến Báo Nhanh',
  },
  team_battle: {
    baseW: 2000,
    baseH: 1150,
    mode: 'scale',
    scale: 0.85,
    width: 1700,
    height: 978,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 88,
    label: '/linhmach Chiến Báo Tổ Đội',
  },
  team_battle_turn: {
    baseW: 2000,
    baseH: 1150,
    mode: 'scale',
    scale: 0.78,
    width: 1560,
    height: 897,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 74,
    label: '/linhmach Web Log Từng Hiệp',
  },
  wiki_cards: {
    baseW: 1000,
    baseH: 500,
    mode: 'scale',
    scale: 1.6,
    width: 1600,
    height: 800,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 88,
    label: '/wiki & /info Thẻ Pet / Pháp Bảo / Ngũ Hành',
  },
  frame_preview: {
    baseW: 320,
    baseH: 320,
    mode: 'scale',
    scale: 1.0,
    width: 320,
    height: 320,
    lockAspect: true,
    fitMode: 'contain',
    webpQuality: 92,
    label: '/shop Xem Trước Viền Avatar',
  },
});

const STONE_TIER_DEFAULTS = {
  common: {
    price: 150,
    rerollCost: 30,
    supreme: 0.0001,
    epic: 0.0194,
    high: 0.065,
    mid: 0.21,
    low: 0.4255,
    empty: 0.28,
  },
  rare: {
    price: 450,
    rerollCost: 80,
    supreme: 0.0002,
    epic: 0.0231,
    high: 0.072,
    mid: 0.23,
    low: 0.4347,
    empty: 0.24,
  },
  epic: {
    price: 1200,
    rerollCost: 200,
    supreme: 0.0004,
    epic: 0.0281,
    high: 0.078,
    mid: 0.24,
    low: 0.4335,
    empty: 0.22,
  },
  mythic: {
    price: 3000,
    rerollCost: 500,
    supreme: 0.0005,
    epic: 0.0332,
    high: 0.084,
    mid: 0.25,
    low: 0.4323,
    empty: 0.2,
  },
};

const STONE_TIER_SUBFIELDS = {
  price: { min: 10, max: 100000, step: 10, integer: true, visibility: 'public', label: 'Giá Mua Đá' },
  rerollCost: { min: 0, max: 50000, step: 5, integer: true, visibility: 'public', label: 'Phí Giám Định Lại' },
  supreme: { min: 0, max: 1, step: 0.0001, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Tuyệt Phẩm' },
  epic: { min: 0, max: 1, step: 0.0001, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Sử Thi' },
  high: { min: 0, max: 1, step: 0.001, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Thượng Phẩm' },
  mid: { min: 0, max: 1, step: 0.005, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Trung Phẩm' },
  low: { min: 0, max: 1, step: 0.005, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Hạ Phẩm' },
  empty: { min: 0, max: 1, step: 0.005, integer: false, visibility: 'hidden', label: 'Tỷ Lệ Đá Rỗng' },
};

export const RUNTIME_CONFIG_SCHEMA = {
  minigames: {
    label: 'Minigames Giải Trí',
    group: 'games',
    fields: {
      minBet: { type: 'integer', default: 10, min: 1, max: 10000, step: 1, visibility: 'public', label: 'Cược Tối Thiểu', unit: 'LT' },
      maxBet: { type: 'integer', default: 10000, min: 100, max: 1000000, step: 100, visibility: 'public', label: 'Cược Tối Đa', unit: 'LT' },
      cooldownMs: { type: 'integer', default: 5000, min: 0, max: 60000, step: 500, visibility: 'public', label: 'Thời Gian Chờ', unit: 'ms' },
      coinflipWinRate: { type: 'number', default: 0.45, min: 0.05, max: 0.95, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Thắng Coinflip' },
      coinflipPayoutMult: { type: 'number', default: 2.0, min: 1.05, max: 10.0, step: 0.05, visibility: 'public', label: 'Hệ Số Trả Thưởng Coinflip', unit: 'x' },
      slotsP1: { type: 'number', default: 0.0015, min: 0, max: 1, step: 0.0005, visibility: 'hidden', label: 'Slots Jackpot 1 (5x)' },
      slotsM1: { type: 'number', default: 5.0, min: 1.0, max: 100.0, step: 0.5, visibility: 'public', label: 'Hệ Số Slots Bậc 1', unit: 'x' },
      slotsP2: { type: 'number', default: 0.0025, min: 0, max: 1, step: 0.0005, visibility: 'hidden', label: 'Slots Jackpot 2 (4x)' },
      slotsM2: { type: 'number', default: 4.0, min: 1.0, max: 100.0, step: 0.5, visibility: 'public', label: 'Hệ Số Slots Bậc 2', unit: 'x' },
      slotsP3: { type: 'number', default: 0.004, min: 0, max: 1, step: 0.0005, visibility: 'hidden', label: 'Slots Bậc 3 (3x)' },
      slotsM3: { type: 'number', default: 3.0, min: 1.0, max: 100.0, step: 0.5, visibility: 'public', label: 'Hệ Số Slots Bậc 3', unit: 'x' },
      slotsP4: { type: 'number', default: 0.008, min: 0, max: 1, step: 0.0005, visibility: 'hidden', label: 'Slots Bậc 4 (2.5x)' },
      slotsM4: { type: 'number', default: 2.5, min: 1.0, max: 100.0, step: 0.25, visibility: 'public', label: 'Hệ Số Slots Bậc 4', unit: 'x' },
      slotsP5: { type: 'number', default: 0.434, min: 0, max: 1, step: 0.005, visibility: 'hidden', label: 'Slots Bậc 5 (2x)' },
      slotsM5: { type: 'number', default: 2.0, min: 1.0, max: 100.0, step: 0.25, visibility: 'public', label: 'Hệ Số Slots Bậc 5', unit: 'x' },
      blackjackDealerStrongBias: { type: 'number', default: 0.02, min: 0, max: 0.5, step: 0.005, visibility: 'hidden', label: 'Blackjack Bias Nhà Cái Mạnh' },
      blackjackPlayerStiffBias: { type: 'number', default: 0.02, min: 0, max: 0.5, step: 0.005, visibility: 'hidden', label: 'Blackjack Bias Bài Cứng' },
      blackjackWinMult: { type: 'number', default: 2.0, min: 1.05, max: 10.0, step: 0.05, visibility: 'public', label: 'Hệ Số Thắng Blackjack', unit: 'x' },
      crashLadder: { type: 'number_array', length: 7, default: [1.0, 1.35, 1.75, 2.0, 2.6, 3.5, 5.0], min: 1.0, max: 100.0, step: 0.05, visibility: 'public', label: 'Thang Hệ Số Crash' },
      crashStepReachProb: { type: 'number_array', length: 7, default: [1.0, 0.63, 0.53, 0.45, 0.34, 0.25, 0.18], min: 0.01, max: 1.0, step: 0.01, visibility: 'hidden', label: 'Xác Suất Sống Tới Từng Bậc Crash' },
    },
  },

  bet: {
    label: 'Đấu Trường Cược (/bet)',
    group: 'games',
    fields: {
      bettingSeconds: { type: 'integer', default: 180, min: 30, max: 1800, step: 10, visibility: 'public', label: 'Thời Gian Mở Cược', unit: 's' },
      cooldownSeconds: { type: 'integer', default: 30, min: 5, max: 600, step: 5, visibility: 'public', label: 'Thời Gian Công Bố Kết Quả', unit: 's' },
      minWager: { type: 'integer', default: 50, min: 1, max: 10000, step: 10, visibility: 'public', label: 'Mức Cược Tối Thiểu', unit: 'Chip' },
      maxWager: { type: 'integer', default: 2000, min: 50, max: 1000000, step: 100, visibility: 'public', label: 'Mức Cược Tối Đa', unit: 'Chip' },
      cashoutFeeRate: { type: 'number', default: 0.15, min: 0, max: 0.5, step: 0.01, visibility: 'public', label: 'Phí Rút Chip Sang LT' },
      dailyWinChipCap: { type: 'integer', default: 5000, min: 100, max: 1000000, step: 100, visibility: 'public', label: 'Trần Thắng Chip Mỗi Ngày', unit: 'Chip' },
      payoutMultiplier: { type: 'number', default: 1.95, min: 1.05, max: 10.0, step: 0.05, visibility: 'public', label: 'Hệ Số Trả Thưởng', unit: 'x' },
      streakStepPct: { type: 'number', default: 0.05, min: 0, max: 0.5, step: 0.01, visibility: 'hidden', label: 'Bước Thưởng Chuỗi Thắng' },
      streakCapPct: { type: 'number', default: 0.25, min: 0, max: 2.0, step: 0.05, visibility: 'hidden', label: 'Trần Thưởng Chuỗi Thắng' },
      botUniqueChance: { type: 'number', default: 0.4, min: 0, max: 1.0, step: 0.05, visibility: 'hidden', label: 'Tỷ Lệ Bot Độc Nhất' },
      botGenesisChance: { type: 'number', default: 0.02, min: 0, max: 1.0, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Bot Hồn Nguyên Mirror' },
      mirrorPetChance: { type: 'number', default: 0.025, min: 0, max: 1.0, step: 0.005, visibility: 'hidden', label: 'Tỷ Lệ Kèo Gương Pet' },
      offlineFallbackMinOdds: { type: 'integer', default: 46, min: 1, max: 99, step: 1, visibility: 'hidden', label: 'Tỷ Lệ Fallback Min', unit: '%' },
      offlineFallbackMaxOdds: { type: 'integer', default: 54, min: 1, max: 99, step: 1, visibility: 'hidden', label: 'Tỷ Lệ Fallback Max', unit: '%' },
    },
  },

  stone_cutting: {
    label: 'Đổ Thạch (/dothach)',
    group: 'economy',
    fields: {
      dimBandProb: { type: 'number', default: 0.44, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Đá Ám Quang' },
      neutralBandProb: { type: 'number', default: 0.34, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Đá Trung Tính' },
      radiantBandProb: { type: 'number', default: 0.22, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Đá Bảo Quang' },
      clueTruthProb: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Độ Chính Xác Manh Mối' },
      radiantBias: { type: 'number', default: 1.12, min: 0.5, max: 3.0, step: 0.01, visibility: 'hidden', label: 'Hệ Số Bảo Quang' },
      neutralBias: { type: 'number', default: 1.0, min: 0.5, max: 3.0, step: 0.01, visibility: 'hidden', label: 'Hệ Số Trung Tính' },
      dimBias: { type: 'number', default: 0.9, min: 0.1, max: 2.0, step: 0.01, visibility: 'hidden', label: 'Hệ Số Ám Quang' },
      supremeCap: { type: 'number', default: 0.01, min: 0, max: 1, step: 0.001, visibility: 'hidden', label: 'Trần Tỷ Lệ Tuyệt Phẩm' },
      epicCap: { type: 'number', default: 0.104, min: 0, max: 1, step: 0.001, visibility: 'hidden', label: 'Trần Tỷ Lệ Sử Thi' },
      highCap: { type: 'number', default: 0.16, min: 0, max: 1, step: 0.005, visibility: 'hidden', label: 'Trần Tỷ Lệ Thượng Phẩm' },
      highLuckDamp: { type: 'number', default: 0.45, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Hệ Số Giảm Chấn Luck Thượng Phẩm' },
      epicAbsChance: { type: 'number', default: 0.18, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn Tầng Sử Thi' },
      mythicAbsChance: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn Tầng Thần Thoại' },
      mythicDoubleAbsChance: { type: 'number', default: 0.08, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn x2 Tầng Thần Thoại' },
      tiers: { type: 'stone_tiers', default: STONE_TIER_DEFAULTS, min: 0, max: 100000, step: 0.0001, visibility: 'public', label: 'Bảng Phẩm Chất 4 Tầng Đá' },
    },
  },

  gacha: {
    label: 'Triệu Hồi & Tay Hắc Ám (/roll)',
    group: 'economy',
    fields: {
      rollSingleCost: { type: 'integer', default: 135, min: 10, max: 10000, step: 10, visibility: 'public', label: 'Giá Roll Đơn (Pet/Trang Bị)', unit: 'LT' },
      rollTenCost: { type: 'integer', default: 1200, min: 50, max: 100000, step: 10, visibility: 'public', label: 'Giá Roll x10 (Pet/Trang Bị)', unit: 'LT' },
      domainSingleCost: { type: 'integer', default: 150, min: 10, max: 10000, step: 10, visibility: 'public', label: 'Giá Roll Lĩnh Vực Đơn', unit: 'LT' },
      domainTenCost: { type: 'integer', default: 1350, min: 50, max: 100000, step: 10, visibility: 'public', label: 'Giá Roll Lĩnh Vực x10', unit: 'LT' },
      fixedUniquePct: { type: 'number', default: 0.015, min: 0, max: 100, step: 0.005, visibility: 'public', label: 'Tỷ Lệ Độc Nhất Cố Định', unit: '%' },
      nonUniqueMythicBasePct: { type: 'number', default: 0.57, min: 0, max: 100, step: 0.01, visibility: 'public', label: 'Tỷ Lệ Thần Thoại Nền', unit: '%' },
      epicBasePct: { type: 'number', default: 14.0, min: 0, max: 100, step: 0.1, visibility: 'public', label: 'Tỷ Lệ Sử Thi Nền', unit: '%' },
      epicLuckCap: { type: 'number', default: 1.5, min: 0, max: 10, step: 0.1, visibility: 'hidden', label: 'Trần Hệ Số Luck Sử Thi' },
      rarePct: { type: 'number', default: 25.0, min: 0, max: 100, step: 0.5, visibility: 'public', label: 'Tỷ Lệ Hiếm', unit: '%' },
      domainSplitDomain: { type: 'number', default: 0.34, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Trọng Lĩnh Vực' },
      domainSplitSense: { type: 'number', default: 0.33, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Trọng Thần Thức' },
      domainSplitRealm: { type: 'number', default: 0.33, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Trọng Thần Cảnh' },
      pityThreshold: { type: 'integer', default: 450, min: 10, max: 5000, step: 10, visibility: 'public', label: 'Ngưỡng Bảo Hiểm (Pity)', unit: 'lượt' },
      pityUniqueChance: { type: 'number', default: 0.025, min: 0, max: 1, step: 0.005, visibility: 'hidden', label: 'Xác Suất Độc Nhất Khi Nổ Pity' },
      uniquePetHnEligibleChance: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Pet Hồn Nguyên Khi Nổ Tối Thượng' },
      uniqueExhaustLt: { type: 'integer', default: 300, min: 0, max: 50000, step: 10, visibility: 'public', label: 'LT Bù Khi Đủ Độc Nhất', unit: 'LT' },
      darkHandSpamIntervalMs: { type: 'integer', default: 3500, min: 500, max: 60000, step: 500, visibility: 'public', label: 'Ngưỡng Spam Tay Hắc Ám', unit: 'ms' },
      darkHandWindowMs: { type: 'integer', default: 7000, min: 1000, max: 60000, step: 500, visibility: 'public', label: 'Thời Gian Đẩy Lùi Tay Hắc Ám', unit: 'ms' },
      darkHandGraceMs: { type: 'integer', default: 500, min: 0, max: 10000, step: 100, visibility: 'hidden', label: 'Độ Trễ Ân Hạn Tay Hắc Ám', unit: 'ms' },
      darkHandBaseProb: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Nền Tay Hắc Ám' },
      darkHandStepProb: { type: 'number', default: 0.125, min: 0, max: 1, step: 0.005, visibility: 'hidden', label: 'Bước Tăng Tay Hắc Ám' },
      darkHandMaxProb: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Xác Suất Tối Đa Tay Hắc Ám' },
      ltPerTicket: { type: 'integer', default: 225, min: 50, max: 5000, step: 5, strictBounds: true, visibility: 'public', label: 'Giá 1 Vé Cầu Trấn (/quaytran PA B2)', unit: 'LT' },
      lt10xCost: { type: 'integer', default: 2000, min: 400, max: 50000, step: 50, strictBounds: true, visibility: 'public', label: 'Giá Quay Trấn 10× (9 Vé PA B2)', unit: 'LT' },
      lt15BundleCost: { type: 'integer', default: 3375, min: 750, max: 75000, step: 25, strictBounds: true, visibility: 'public', label: 'Giá Gói 15 Vé Cầu Trấn (PA B2)', unit: 'LT' },
      dailyLtTicketCap: { type: 'integer', default: 15, min: 1, max: 100, step: 1, strictBounds: true, visibility: 'public', label: 'Trần Mua Vé Cầu Trấn Bằng LT / Ngày', unit: 'Vé' },
      autoRollSurchargeRate: { type: 'number', default: 0.10, min: 0, max: 0.5, step: 0.01, strictBounds: true, visibility: 'public', label: 'Phụ Phí Auto-Roll Bằng LT' },
    },
  },

  luck: {
    label: 'Vận Khí, Bùa & Quẻ Cát Hung',
    group: 'character',
    fields: {
      luckMultFloor: { type: 'number', default: 0.5, min: 0.1, max: 2.0, step: 0.05, visibility: 'public', label: 'Sàn Hệ Số Luck' },
      maxLuckPctCap: { type: 'integer', default: 0, min: 0, max: 400, step: 5, visibility: 'public', label: 'Trần % Luck (0 = Không Trần)', unit: '%' },
      potionMinorPct: { type: 'integer', default: 20, min: 1, max: 200, step: 1, visibility: 'public', label: 'Bùa Luck Sơ Cấp', unit: '%' },
      potionMajorPct: { type: 'integer', default: 40, min: 1, max: 300, step: 1, visibility: 'public', label: 'Bùa Luck Trung Cấp', unit: '%' },
      potionSupremePct: { type: 'integer', default: 60, min: 1, max: 400, step: 1, visibility: 'public', label: 'Bùa Luck Cực Phẩm', unit: '%' },
      potionMaxCharges: { type: 'integer', default: 200, min: 1, max: 5000, step: 5, visibility: 'public', label: 'Giới Hạn Lượt Tích Lũy Bùa', unit: 'lượt' },
      fortuneRerollCostLt: { type: 'integer', default: 250, min: 0, max: 50000, step: 10, visibility: 'public', label: 'Phí Đổi Quẻ Ngày', unit: 'LT' },
      streakLuckStepPct: { type: 'integer', default: 2, min: 0, max: 50, step: 1, visibility: 'public', label: 'Luck Chuỗi Điểm Danh / Ngày', unit: '%' },
      streakLuckCapPct: { type: 'integer', default: 40, min: 0, max: 200, step: 5, visibility: 'public', label: 'Trần Luck Chuỗi Điểm Danh', unit: '%' },
      auspiciousLuckPct: { type: 'integer', default: 10, min: 0, max: 100, step: 1, visibility: 'public', label: 'Luck Giờ Hoàng Đạo', unit: '%' },
      incenseMinFee: { type: 'integer', default: 600, min: 0, max: 50000, step: 50, visibility: 'public', label: 'Phí Thắp Hương Tối Thiểu', unit: 'LT' },
      incenseMaxFee: { type: 'integer', default: 800, min: 0, max: 50000, step: 50, visibility: 'public', label: 'Phí Thắp Hương Tối Đa', unit: 'LT' },
      incenseLuckMin: { type: 'integer', default: 5, min: 0, max: 100, step: 1, visibility: 'public', label: 'Luck Thắp Hương Min', unit: '%' },
      incenseLuckMax: { type: 'integer', default: 15, min: 0, max: 100, step: 1, visibility: 'public', label: 'Luck Thắp Hương Max', unit: '%' },
      absCharmPerItem: { type: 'integer', default: 5, min: 1, max: 50, step: 1, visibility: 'public', label: 'Lượt Bùa Tuyệt Ấn / Thẻ', unit: 'chuyến' },
      absCharmMaxRuns: { type: 'integer', default: 50, min: 1, max: 500, step: 5, visibility: 'public', label: 'Trần Tích Lũy Bùa Tuyệt Ấn', unit: 'chuyến' },
      fortuneWeights: {
        type: 'fortune_weights',
        default: { dai_hung: 6, hung: 14, binh_an: 25, tieu_cat: 27, trung_cat: 18, dai_cat: 10 },
        min: 1,
        max: 1000,
        step: 1,
        visibility: 'hidden',
        label: 'Trọng Số 6 Quẻ Cát Hung',
      },
    },
  },

  alchemy: {
    label: 'Luyện Đan (/luyendan)',
    group: 'progression',
    fields: {
      dailyLimit: { type: 'integer', default: 6, min: 1, max: 50, step: 1, visibility: 'public', label: 'Giới Hạn Lò / Ngày', unit: 'lượt' },
      slot2FreeLevel: { type: 'integer', default: 45, min: 1, max: 200, step: 1, visibility: 'public', label: 'Cấp Mở Miễn Phí Lò 2', unit: 'Lv' },
      slot2UnlockCost: { type: 'integer', default: 2500, min: 0, max: 100000, step: 100, visibility: 'public', label: 'Giá Mở Khóa Lò 2', unit: 'LT' },
      burnPayoutLt: { type: 'integer', default: 30, min: 0, max: 5000, step: 5, visibility: 'public', label: 'LT Bù Khi Cháy Đan', unit: 'LT' },
      explodeLockHours: { type: 'integer', default: 4, min: 0, max: 48, step: 1, visibility: 'public', label: 'Thời Gian Khóa Khi Nổ Lò', unit: 'giờ' },
      instantRepairCost: { type: 'integer', default: 300, min: 0, max: 50000, step: 50, visibility: 'public', label: 'Phí Sửa Lò Tức Thì', unit: 'LT' },
      protectExtensionHours: { type: 'integer', default: 2, min: 0, max: 24, step: 1, visibility: 'public', label: 'Giờ Bảo Vệ Thêm', unit: 'giờ' },
      fortuneCloudCapPct: { type: 'number', default: 5, min: 0, max: 50, step: 0.5, visibility: 'hidden', label: 'Trần Luck Đan Vân Từ Quẻ', unit: '%' },
      fortuneCloudMult: { type: 'number', default: 0.25, min: 0, max: 2.0, step: 0.05, visibility: 'hidden', label: 'Hệ Số Luck Đan Vân' },
      fortuneSupCapPct: { type: 'number', default: 6, min: 0, max: 50, step: 0.5, visibility: 'hidden', label: 'Trần Luck Thượng Phẩm Từ Quẻ', unit: '%' },
      fortuneSupMult: { type: 'number', default: 0.3, min: 0, max: 2.0, step: 0.05, visibility: 'hidden', label: 'Hệ Số Luck Thượng Phẩm' },
      superiorPctByLevel: { type: 'number_array', length: 5, default: [10, 14, 18, 22, 28], min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Đan Thượng Phẩm Theo Cấp Lò', unit: '%' },
      cloudPctByLevel: { type: 'number_array', length: 5, default: [3, 5, 7, 10, 14], min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Đan Vân Theo Cấp Lò', unit: '%' },
      ltBonusPctByLevel: { type: 'number_array', length: 5, default: [0, 6, 12, 18, 25], min: 0, max: 200, step: 1, visibility: 'public', label: 'Thưởng LT Theo Cấp Lò', unit: '%' },
    },
  },

  explorer: {
    label: 'Thám Hiểm (/explorer)',
    group: 'activities',
    fields: {
      survivalBaseAbove: { type: 'number', default: 0.9, min: 0.1, max: 1.0, step: 0.01, visibility: 'public', label: 'Tỷ Lệ Sống Nền Khi Đủ Lực' },
      survivalStepAbove: { type: 'number', default: 0.05, min: 0, max: 0.5, step: 0.01, visibility: 'public', label: 'Bước Tăng Tỷ Lệ Sống' },
      killPowerRatio: { type: 'number', default: 0.5, min: 0.05, max: 1.0, step: 0.05, visibility: 'public', label: 'Ngưỡng Tỷ Lệ Lực Nguy Hiểm' },
      belowPowerMaxCap: { type: 'number', default: 0.88, min: 0.1, max: 1.0, step: 0.01, visibility: 'hidden', label: 'Trần Sống Khi Thiếu Lực' },
      foodSurvivalBonus: { type: 'number', default: 0.08, min: 0, max: 0.5, step: 0.01, visibility: 'public', label: 'Thưởng Sống Từ Lương Thảo' },
      foodYieldBonus: { type: 'number', default: 0.18, min: 0, max: 2.0, step: 0.01, visibility: 'public', label: 'Thưởng Sản Lượng Từ Lương Thảo' },
      foodSpeedReduce: { type: 'number', default: 0.25, min: 0, max: 0.8, step: 0.01, visibility: 'public', label: 'Giảm Thời Gian Từ Lương Thảo' },
      terrainSurvivalBonus: { type: 'number', default: 0.06, min: 0, max: 0.5, step: 0.01, visibility: 'public', label: 'Thưởng Sống Khắc/Hợp Địa Hình' },
      terrainYieldBonus: { type: 'number', default: 0.1, min: 0, max: 2.0, step: 0.01, visibility: 'public', label: 'Thưởng Sản Lượng Hợp Địa Hình' },
      baseLtPerHourMin: { type: 'integer', default: 155, min: 10, max: 10000, step: 10, visibility: 'public', label: 'LT Nền / Giờ Min', unit: 'LT/h' },
      baseLtPerHourMax: { type: 'integer', default: 235, min: 10, max: 20000, step: 10, visibility: 'public', label: 'LT Nền / Giờ Max', unit: 'LT/h' },
      bonusLootHitChance: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Xác Suất Rơi Rương Phụ' },
      absStoneBaseChance: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.005, visibility: 'public', label: 'Tỷ Lệ Đá Tuyệt Ấn Thường' },
      absStoneCharmChance: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Tỷ Lệ Đá Tuyệt Ấn Có Bùa' },
      chaosShardChance: { type: 'number', default: 0.005, min: 0, max: 1, step: 0.001, visibility: 'public', label: 'Tỷ Lệ Mảnh Hỗn Độn' },
      farmAutoCardChance: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.005, visibility: 'public', label: 'Tỷ Lệ Thẻ Auto Farm' },
      farmPackChance: { type: 'number', default: 0.55, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Gói Nông Trại' },
      mythicWeaponDropChance: { type: 'number', default: 0.0001, min: 0, max: 0.1, step: 0.0001, visibility: 'public', label: 'Tỷ Lệ Rơi Vũ Khí Thần Thoại' },
      salvageMatchChance: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Tỷ Lệ Cứu Đồ Khi Thất Bại' },
    },
  },

  dungeon: {
    label: 'Bí Cảnh (/dungeon)',
    group: 'activities',
    fields: {
      dailyLimit: { type: 'integer', default: 2, min: 1, max: 20, step: 1, visibility: 'public', label: 'Số Lượt / Ngày', unit: 'lượt' },
      totalFloors: { type: 'integer', default: 12, min: 3, max: 50, step: 1, visibility: 'public', label: 'Tổng Số Tầng', unit: 'tầng' },
      minCpLtCap: { type: 'integer', default: 800, min: 100, max: 50000, step: 100, visibility: 'public', label: 'Trần LT Theo Lực Chiến Min', unit: 'LT' },
      maxCpLtCap: { type: 'integer', default: 3000, min: 100, max: 100000, step: 100, visibility: 'public', label: 'Trần LT Theo Lực Chiến Max', unit: 'LT' },
      passiveLtCap: { type: 'integer', default: 1500, min: 0, max: 50000, step: 100, visibility: 'public', label: 'Trần LT Nhặt Thụ Động', unit: 'LT' },
      clueAccurateProb: { type: 'number', default: 0.9, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Xác Suất Manh Mối Chuẩn' },
      clueNoisyProb: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Xác Suất Manh Mối Nhiễu' },
      clueMisleadProb: { type: 'number', default: 0.05, min: 0, max: 1, step: 0.01, visibility: 'public', label: 'Xác Suất Manh Mối Sai' },
      chestStoneChance: { type: 'number', default: 0.14, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn Rương' },
      minibossStoneBaseChance: { type: 'number', default: 0.24, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn Miniboss' },
      bossStoneBaseChance: { type: 'number', default: 0.48, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Đá Tuyệt Ấn Trùm Cuối' },
      defeatKeepPct: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Giữ LT Khi Thất Bại' },
      shieldMult: { type: 'number', default: 0.5, min: 0.1, max: 2.0, step: 0.05, visibility: 'public', label: 'Hệ Số Khiên Bí Cảnh' },
    },
  },

  enchant: {
    label: 'Khắc Ấn Pháp Bảo',
    group: 'progression',
    fields: {
      initD: { type: 'number', default: 40, min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Khởi Đầu Bậc D', unit: '%' },
      initC: { type: 'number', default: 32, min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Khởi Đầu Bậc C', unit: '%' },
      initB: { type: 'number', default: 20, min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Khởi Đầu Bậc B', unit: '%' },
      initA: { type: 'number', default: 8, min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Khởi Đầu Bậc A', unit: '%' },
      initS: { type: 'number', default: 0, min: 0, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Khởi Đầu Bậc S', unit: '%' },
      upDC: { type: 'number', default: 85, min: 1, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Lên D → C', unit: '%' },
      upCB: { type: 'number', default: 65, min: 1, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Lên C → B', unit: '%' },
      upBA: { type: 'number', default: 45, min: 1, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Lên B → A', unit: '%' },
      upAS: { type: 'number', default: 20, min: 1, max: 100, step: 1, visibility: 'public', label: 'Tỷ Lệ Lên A → S', unit: '%' },
      pityStepPct: { type: 'number', default: 5, min: 0, max: 50, step: 1, visibility: 'public', label: 'Bước Tăng Pity Khi Thất Bại', unit: '%' },
      multC: { type: 'number', default: 8, min: 0, max: 200, step: 1, visibility: 'public', label: 'Buff Chỉ Số Bậc C', unit: '%' },
      multB: { type: 'number', default: 18, min: 0, max: 200, step: 1, visibility: 'public', label: 'Buff Chỉ Số Bậc B', unit: '%' },
      multA: { type: 'number', default: 32, min: 0, max: 200, step: 1, visibility: 'public', label: 'Buff Chỉ Số Bậc A', unit: '%' },
      multS: { type: 'number', default: 50, min: 0, max: 300, step: 1, visibility: 'public', label: 'Buff Chỉ Số Bậc S', unit: '%' },
    },
  },

  evolution: {
    label: 'Tiến Hóa Chân Thần (/tienhoa)',
    group: 'progression',
    fields: {
      minLevel: { type: 'integer', default: 40, min: 1, max: 200, step: 1, visibility: 'public', label: 'Cấp Tối Thiểu', unit: 'Lv' },
      minStar: { type: 'integer', default: 8, min: 1, max: 20, step: 1, visibility: 'public', label: 'Sao Tối Thiểu', unit: '★' },
      crystalsRequired: { type: 'integer', default: 2, min: 1, max: 20, step: 1, visibility: 'public', label: 'Hồng Mông Tiến Hóa Tinh Cần', unit: 'viên' },
      craftShardCost: { type: 'integer', default: 3, min: 1, max: 50, step: 1, visibility: 'public', label: 'Mảnh Hỗn Độn Để Chế Tạo', unit: 'mảnh' },
      craftLtCost: { type: 'integer', default: 10000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'Phí LT Chế Tạo Tinh Thạch', unit: 'LT' },
      tier1Lt: { type: 'integer', default: 5000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'LT Lần Thử 1', unit: 'LT' },
      tier1Prob: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Lần Thử 1' },
      tier2Lt: { type: 'integer', default: 10000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'LT Lần Thử 2', unit: 'LT' },
      tier2Prob: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Lần Thử 2' },
      tier3Lt: { type: 'integer', default: 15000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'LT Lần Thử 3', unit: 'LT' },
      tier3Prob: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Lần Thử 3' },
      tier4Lt: { type: 'integer', default: 22000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'LT Lần Thử 4', unit: 'LT' },
      tier4Prob: { type: 'number', default: 0.9, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Lần Thử 4' },
      tier5Lt: { type: 'integer', default: 30000, min: 0, max: 100000, step: 100, visibility: 'public', label: 'LT Lần Thử 5', unit: 'LT' },
      tier5Prob: { type: 'number', default: 1.0, min: 0, max: 1, step: 0.05, visibility: 'public', label: 'Tỷ Lệ Lần Thử 5' },
    },
  },

  farm_bond: {
    label: 'Nông Trại & Thiện Cảm Linh Thú',
    group: 'activities',
    fields: {
      maxSlots: { type: 'integer', default: 8, min: 1, max: 20, step: 1, visibility: 'public', label: 'Số Ô Nông Trại Tối Đa', unit: 'ô' },
      careSpeedupMin: { type: 'integer', default: 30, min: 1, max: 240, step: 5, visibility: 'public', label: 'Rút Ngắn Chín Khi Tưới Nước', unit: 'phút' },
      growthMedReducePct: { type: 'number', default: 0.25, min: 0, max: 0.9, step: 0.05, visibility: 'public', label: 'Giảm Thời Gian Thuốc Tăng Trưởng' },
      yieldStarchBonusPct: { type: 'number', default: 0.3, min: 0, max: 2.0, step: 0.05, visibility: 'public', label: 'Thưởng Sản Lượng Phân Bón' },
      protectExtHours: { type: 'integer', default: 2, min: 0, max: 24, step: 1, visibility: 'public', label: 'Giờ Bảo Vệ Nông Trại Thêm', unit: 'giờ' },
      autoCardHours: { type: 'integer', default: 24, min: 1, max: 168, step: 1, visibility: 'public', label: 'Thời Hạn Thẻ Auto Farm', unit: 'giờ' },
      bondAutoFarmTiers: {
        type: 'tier_prob_map',
        default: { 5: 0.25, 6: 0.35, 7: 0.45, 8: 0.6, 9: 0.75, 10: 1.0 },
        min: 0,
        max: 1,
        step: 0.05,
        visibility: 'public',
        label: 'Tỷ Lệ Pet Tự Thu Hoạch Theo Bậc 5..10',
      },
      harvestCompanionChance: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, visibility: 'hidden', label: 'Tỷ Lệ Quà Đồng Hành Khi Tự Thu' },
      companionLtMin: { type: 'integer', default: 100, min: 0, max: 10000, step: 10, visibility: 'public', label: 'Quà Đồng Hành LT Min', unit: 'LT' },
      companionLtMax: { type: 'integer', default: 400, min: 0, max: 20000, step: 10, visibility: 'public', label: 'Quà Đồng Hành LT Max', unit: 'LT' },
      companionEvoT10Chance: { type: 'number', default: 0.005, min: 0, max: 1, step: 0.001, visibility: 'public', label: 'Tỷ Lệ Hồng Mông Tinh Bậc 10' },
    },
  },

  economy_misc: {
    label: 'Kinh Tế & Hoạt Động Tổng Hợp',
    group: 'economy',
    fields: {
      dailyBaseMin: { type: 'integer', default: 110, min: 10, max: 10000, step: 10, visibility: 'public', label: '/daily LT Nền Min', unit: 'LT' },
      dailyBaseMax: { type: 'integer', default: 160, min: 10, max: 20000, step: 10, visibility: 'public', label: '/daily LT Nền Max', unit: 'LT' },
      dailyLongStreakCapPct: { type: 'integer', default: 200, min: 0, max: 1000, step: 10, visibility: 'public', label: 'Trần Thưởng Chuỗi Dài /daily', unit: '%' },
      doiquaLtPer1000Exp: { type: 'integer', default: 100, min: 1, max: 5000, step: 10, visibility: 'public', label: '/doiqua LT Mỗi 1000 EXP', unit: 'LT' },
      giftMinLevel: { type: 'integer', default: 30, min: 1, max: 100, step: 1, visibility: 'public', label: 'Cấp Tối Thiểu Để Tặng Quà', unit: 'Lv' },
      giftTaxRate: { type: 'number', default: 0.15, min: 0, max: 0.5, step: 0.01, visibility: 'public', label: 'Thuế Chuyển Khoản / Tặng Quà' },
      giftDailyItemCap: { type: 'integer', default: 5, min: 1, max: 100, step: 1, visibility: 'public', label: 'Giới Hạn Món Quà / Ngày', unit: 'món' },
      specialShopLtPerTt: { type: 'integer', default: 1200, min: 10, max: 50000, step: 50, visibility: 'public', label: 'Giá Quy Đổi 1 Tinh Thạch', unit: 'LT' },
      specialShopWeeklyTtCap: { type: 'integer', default: 200, min: 1, max: 5000, step: 10, visibility: 'public', label: 'Trần Đổi Tinh Thạch / Tuần', unit: 'TT' },
      selectorUniqueChance: { type: 'number', default: 0.012, min: 0, max: 1, step: 0.005, visibility: 'public', label: 'Tỷ Lệ Độc Nhất Thẻ Chọn' },
      dailyShopSlot6MythicPetChance: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.05, visibility: 'hidden', label: 'Shop Ngày Ô 6 Ra Pet Thần Thoại' },
      dailyShopSlot9MythicEquipChance: { type: 'number', default: 0.65, min: 0, max: 1, step: 0.05, visibility: 'hidden', label: 'Shop Ngày Ô 9 Ra Trang Bị Thần Thoại' },
      towerDailyAttempts: { type: 'integer', default: 5, min: 1, max: 50, step: 1, visibility: 'public', label: 'Lượt Tháp Thí Luyện / Ngày', unit: 'lượt' },
      towerWinLt: { type: 'integer', default: 10, min: 0, max: 5000, step: 5, visibility: 'public', label: 'LT Thắng Tháp', unit: 'LT' },
      towerLossLt: { type: 'integer', default: 5, min: 0, max: 5000, step: 5, visibility: 'public', label: 'LT Thua Tháp', unit: 'LT' },
      towerFuyumiCameoChance: { type: 'number', default: 0.01, min: 0, max: 1, step: 0.005, visibility: 'hidden', label: 'Tỷ Lệ Cameo Fuyumi Ở Tháp' },
      veinFatiguePerCap: { type: 'integer', default: 25, min: 0, max: 100, step: 5, visibility: 'public', label: 'Mệt Mỏi Mỗi Lần Chiếm Mỏ', unit: '%' },
      veinFatigueMax: { type: 'integer', default: 90, min: 0, max: 100, step: 5, visibility: 'public', label: 'Trần Mệt Mỏi Linh Mạch', unit: '%' },
      teaDailyPots: { type: 'integer', default: 3, min: 1, max: 20, step: 1, visibility: 'public', label: 'Lượt Thưởng Trà / Ngày', unit: 'ấm' },
      teaBaseLtMin: { type: 'integer', default: 100, min: 0, max: 10000, step: 10, visibility: 'public', label: 'Thưởng Trà LT Min', unit: 'LT' },
      teaBaseLtMax: { type: 'integer', default: 160, min: 0, max: 20000, step: 10, visibility: 'public', label: 'Thưởng Trà LT Max', unit: 'LT' },
      teaLuckMult: { type: 'integer', default: 2, min: 0, max: 50, step: 1, visibility: 'public', label: 'Hệ Số Luck Thưởng Trà' },
      chatExpMin: { type: 'integer', default: 23, min: 1, max: 1000, step: 1, visibility: 'public', label: 'EXP Chat Min', unit: 'EXP' },
      chatExpMax: { type: 'integer', default: 35, min: 1, max: 2000, step: 1, visibility: 'public', label: 'EXP Chat Max', unit: 'EXP' },
      voiceExpMin: { type: 'integer', default: 85, min: 1, max: 2000, step: 5, visibility: 'public', label: 'EXP Voice Min', unit: 'EXP' },
      voiceExpMax: { type: 'integer', default: 135, min: 1, max: 5000, step: 5, visibility: 'public', label: 'EXP Voice Max', unit: 'EXP' },
      jobsDailyLimit: { type: 'integer', default: 8, min: 1, max: 50, step: 1, visibility: 'public', label: 'Giới Hạn Nghề / Ngày', unit: 'lượt' },
    },
  },

  canvas_render: {
    label: 'Cấu Hình Ảnh & Render WebP',
    group: 'system',
    fields: {
      maxConcurrency: {
        type: 'integer',
        default: 2,
        min: 1,
        max: 4,
        step: 1,
        visibility: 'public',
        label: 'Luồng Render Song Song (% CPU)',
        unit: 'luồng',
      },
      ramCacheBudgetMb: {
        type: 'integer',
        default: 40,
        min: 16,
        max: 256,
        step: 8,
        visibility: 'public',
        label: 'Giới Hạn RAM Cache Ảnh',
        unit: 'MB',
      },
      targets: {
        type: 'canvas_targets',
        default: CANVAS_RENDER_DEFAULTS,
        min: CANVAS_MIN_DIM,
        max: CANVAS_MAX_W,
        step: 1,
        visibility: 'public',
        label: '10 Nhóm Ảnh & Giới Hạn 3.2M Pixels',
      },
    },
  },

  shop_street: {
    label: 'Phố Thương Mại (/quanli & Ví Pet)',
    group: 'economy',
    fields: {
      seasonOverride: {
        type: 'enum',
        options: ['auto', 'spring', 'summer', 'autumn', 'winter'],
        default: 'auto',
        min: 0,
        max: 0,
        step: 0,
        visibility: 'public',
        label: 'Ghi Đè Mùa Phố (/quanli)',
      },
      slotUnlockCosts: {
        type: 'number_array',
        length: 4,
        integer: true,
        default: [1000, 2500, 5000, 8000],
        min: 0,
        max: 500000,
        step: 100,
        visibility: 'public',
        label: 'Giá Mở 4 Ô Quán (LT)',
        unit: 'LT',
      },
      upgradeCostMult: {
        type: 'number',
        default: 1.0,
        min: 0.1,
        max: 10.0,
        step: 0.05,
        visibility: 'public',
        label: 'Hệ Số Giá Nâng Cấp Trục Quán',
      },
      totalLevelBonusMax: {
        type: 'number',
        default: 0.25,
        min: 0.0,
        max: 2.0,
        step: 0.01,
        visibility: 'public',
        label: 'Bonus Tối Đa Tổng Cấp Quán',
      },
      totalLevelBonusExponent: {
        type: 'number',
        default: 1.0,
        min: 0.25,
        max: 3.0,
        step: 0.05,
        visibility: 'public',
        label: 'Số Mũ Đường Cong Tổng Cấp Quán',
      },
      rankSpawnWeights: {
        type: 'fortune_weights',
        default: { rank_1: 1.0, rank_2: 1.0, rank_3: 1.0, rank_4: 1.0, rank_5: 1.0 },
        min: 0.05,
        max: 10.0,
        step: 0.05,
        visibility: 'public',
        label: 'Trọng Số Spawn VIP Theo 5 Hạng Quán',
      },
      discontentDailyGain: {
        type: 'integer',
        default: 34,
        min: 1,
        max: 100,
        step: 1,
        visibility: 'public',
        label: 'Độ Khó Chịu Tăng Mỗi Ngày (0 LT)',
        unit: '%',
      },
      kemoBudgetMult: {
        type: 'number',
        default: 1.25,
        min: 0.5,
        max: 5.0,
        step: 0.05,
        visibility: 'public',
        label: 'Hệ Số Ngân Sách Thú Nhân',
      },
      kemoShopTipMult: {
        type: 'number',
        default: 1.35,
        min: 0.5,
        max: 5.0,
        step: 0.05,
        visibility: 'public',
        label: 'Hệ Số Tip Khách VIP Thú Nhân',
      },
      vipDailyCapPct: {
        type: 'number',
        default: 0.2,
        min: 0.0,
        max: 2.0,
        step: 0.01,
        visibility: 'public',
        label: 'Trần Thưởng VIP Hybrid Pool / Ngày',
      },
    },
  },

  santhu: {
    label: 'Săn Thú Active PvE (/santhu)',
    group: 'activities',
    fields: {
      tier1Lt: {
        type: 'integer',
        default: 100,
        min: 20,
        max: 1000,
        step: 5,
        strictBounds: true,
        visibility: 'public',
        label: 'LT Nền Tầng 1 (Tân Thủ)',
        unit: 'LT',
      },
      tier2Lt: {
        type: 'integer',
        default: 130,
        min: 20,
        max: 1500,
        step: 5,
        strictBounds: true,
        visibility: 'public',
        label: 'LT Nền Tầng 2 (Trung Cấp)',
        unit: 'LT',
      },
      tier3Lt: {
        type: 'integer',
        default: 150,
        min: 20,
        max: 2000,
        step: 5,
        strictBounds: true,
        visibility: 'public',
        label: 'LT Nền Tầng 3 (Tinh Anh)',
        unit: 'LT',
      },
      decayMults: {
        type: 'number_array',
        length: 4,
        default: [1, 0.6, 0.3, 0.15],
        min: 0.05,
        max: 2.0,
        step: 0.05,
        strictBounds: true,
        visibility: 'public',
        label: 'Hệ Số Soft-Decay 4 Bậc (1..20 / 21..50 / 51..100 / 101+)',
      },
      alphaMinFights: {
        type: 'integer',
        default: 12,
        min: 3,
        max: 50,
        step: 1,
        strictBounds: true,
        visibility: 'public',
        label: 'Số Trận Tối Thiểu Gặp Alpha Đột Kích',
        unit: 'trận',
      },
      alphaMaxFights: {
        type: 'integer',
        default: 15,
        min: 3,
        max: 60,
        step: 1,
        strictBounds: true,
        visibility: 'public',
        label: 'Số Trận Tối Đa Gặp Alpha Đột Kích',
        unit: 'trận',
      },
      veinBonusPct: {
        type: 'integer',
        default: 25,
        min: 0,
        max: 200,
        step: 5,
        strictBounds: true,
        visibility: 'public',
        label: 'Thưởng Ma Hồn Tinh Địa Mạch 4h',
        unit: '%',
      },
    },
  },
};

function deepClone(val) {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(deepClone);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    out[k] = deepClone(v);
  }
  return out;
}

function buildModuleDefaults(moduleKey) {
  const schema = RUNTIME_CONFIG_SCHEMA[moduleKey];
  if (!schema) throw new Error(`Unknown runtime config module: ${moduleKey}`);
  const out = {};
  for (const [fieldKey, meta] of Object.entries(schema.fields)) {
    out[fieldKey] = deepClone(meta.default);
  }
  return out;
}

function clampNum(val, min, max, isInt = false) {
  const clamped = Math.min(max, Math.max(min, val));
  return isInt ? Math.round(clamped) : Number(clamped.toFixed(6));
}

export function sanitizeCanvasTarget(targetKey, rawTarget, defTarget, rawPatchTarget = null) {
  const resolvedDef = defTarget || CANVAS_RENDER_DEFAULTS[targetKey] || CANVAS_RENDER_DEFAULTS.profile;
  const merged = {
    ...resolvedDef,
    ...(rawTarget && typeof rawTarget === 'object' ? rawTarget : {}),
  };

  const mode = merged.mode === 'custom' ? 'custom' : 'scale';
  const lockAspect = merged.lockAspect !== false;
  const fitMode = ['contain', 'cover', 'stretch'].includes(merged.fitMode)
    ? merged.fitMode
    : resolvedDef.fitMode;
  const webpQuality = clampNum(
    Number.isFinite(merged.webpQuality) ? merged.webpQuality : resolvedDef.webpQuality,
    CANVAS_MIN_WEBP_QUALITY,
    CANVAS_MAX_WEBP_QUALITY,
    true
  );
  const scale = clampNum(
    Number.isFinite(merged.scale) ? merged.scale : resolvedDef.scale,
    CANVAS_MIN_SCALE,
    CANVAS_MAX_SCALE,
    false
  );

  let width;
  let height;
  if (mode === 'scale') {
    width = Math.round(resolvedDef.baseW * scale);
    height = Math.round(resolvedDef.baseH * scale);
  } else {
    width = Math.round(Number.isFinite(merged.width) ? merged.width : resolvedDef.width);
    height = Math.round(Number.isFinite(merged.height) ? merged.height : resolvedDef.height);
    if (width <= 0) width = resolvedDef.width;
    if (height <= 0) height = resolvedDef.height;
    if (lockAspect && rawPatchTarget && typeof rawPatchTarget === 'object') {
      const hasW = 'width' in rawPatchTarget;
      const hasH = 'height' in rawPatchTarget;
      if (hasW && !hasH) {
        height = Math.round((width * resolvedDef.baseH) / resolvedDef.baseW);
      } else if (hasH && !hasW) {
        width = Math.round((height * resolvedDef.baseW) / resolvedDef.baseH);
      }
    }
  }

  if (!Number.isFinite(width) || width <= 0) width = resolvedDef.width;
  if (!Number.isFinite(height) || height <= 0) height = resolvedDef.height;

  // Proportional aspect-preserving clamp for MIN_DIM and MAX_W/MAX_H/MAX_PIXELS
  if (width < CANVAS_MIN_DIM || height < CANVAS_MIN_DIM) {
    if (lockAspect || mode === 'scale') {
      const upFactor = Math.max(CANVAS_MIN_DIM / Math.max(1, width), CANVAS_MIN_DIM / Math.max(1, height));
      width = Math.round(width * upFactor);
      height = Math.round(height * upFactor);
    } else {
      width = Math.max(CANVAS_MIN_DIM, width);
      height = Math.max(CANVAS_MIN_DIM, height);
    }
  }

  if (width > CANVAS_MAX_W || height > CANVAS_MAX_H || width * height > CANVAS_MAX_PIXELS) {
    const downFactor = Math.min(
      CANVAS_MAX_W / width,
      CANVAS_MAX_H / height,
      Math.sqrt(CANVAS_MAX_PIXELS / (width * height))
    );
    if (lockAspect || mode === 'scale') {
      width = Math.max(CANVAS_MIN_DIM, Math.floor(width * downFactor));
      height = Math.max(CANVAS_MIN_DIM, Math.floor(height * downFactor));
    } else {
      width = Math.min(CANVAS_MAX_W, Math.max(CANVAS_MIN_DIM, Math.floor(width * downFactor)));
      height = Math.min(CANVAS_MAX_H, Math.max(CANVAS_MIN_DIM, Math.floor(height * downFactor)));
    }
  }

  // Final hard pixel guard
  while (width * height > CANVAS_MAX_PIXELS && width > CANVAS_MIN_DIM && height > CANVAS_MIN_DIM) {
    width = Math.max(CANVAS_MIN_DIM, width - 1);
    height = Math.max(CANVAS_MIN_DIM, Math.floor((width * resolvedDef.baseH) / resolvedDef.baseW));
  }

  return {
    baseW: resolvedDef.baseW,
    baseH: resolvedDef.baseH,
    mode,
    scale: mode === 'scale' ? Number((width / resolvedDef.baseW).toFixed(4)) : scale,
    width,
    height,
    lockAspect,
    fitMode,
    webpQuality,
    label: resolvedDef.label,
  };
}

function mergeModuleObjects(moduleKey, base, patch) {
  if (!patch || typeof patch !== 'object') return deepClone(base);
  const out = deepClone(base);
  const schema = RUNTIME_CONFIG_SCHEMA[moduleKey];

  for (const [k, v] of Object.entries(patch)) {
    if (!schema.fields[k]) continue;
    const fieldType = schema.fields[k].type;
    if (fieldType === 'stone_tiers') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const tierKey of Object.keys(STONE_TIER_DEFAULTS)) {
          if (v[tierKey] && typeof v[tierKey] === 'object' && !Array.isArray(v[tierKey])) {
            out[k][tierKey] = { ...out[k][tierKey], ...v[tierKey] };
          }
        }
      }
    } else if (fieldType === 'canvas_targets') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const targetKey of Object.keys(CANVAS_RENDER_DEFAULTS)) {
          if (v[targetKey] && typeof v[targetKey] === 'object' && !Array.isArray(v[targetKey])) {
            out[k][targetKey] = { ...out[k][targetKey], ...v[targetKey] };
          }
        }
      }
    } else if (fieldType === 'fortune_weights' || fieldType === 'tier_prob_map') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        out[k] = { ...out[k], ...v };
      }
    } else {
      out[k] = deepClone(v);
    }
  }
  return out;
}

function validateScalarNumber(pathLabel, val, meta, errors, clampedFields) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    errors.push(`${pathLabel} must be a finite number`);
    return val;
  }
  if (meta.min >= 0 && val < 0) {
    errors.push(`${pathLabel} cannot be negative (${val})`);
    return val;
  }
  const isInt = meta.type === 'integer' || meta.integer === true;
  if (meta.strictBounds === true) {
    if (isInt && !Number.isInteger(val)) {
      errors.push(`${pathLabel} must be an integer (${val})`);
      return val;
    }
    if (val < meta.min || val > meta.max) {
      errors.push(`${pathLabel} (${val}) out of bounds [${meta.min}, ${meta.max}]`);
      return val;
    }
    return isInt ? Math.round(val) : Number(val.toFixed(6));
  }
  const clamped = clampNum(val, meta.min, meta.max, isInt);
  if (clamped !== val) {
    clampedFields.push({ field: pathLabel, from: val, to: clamped });
  }
  return clamped;
}

function validateCrossFieldInvariants(moduleKey, cfg, errors) {
  const EPS = 1e-9;

  if (moduleKey === 'minigames') {
    if (cfg.minBet > cfg.maxBet) {
      errors.push(`minigames.minBet (${cfg.minBet}) cannot exceed maxBet (${cfg.maxBet})`);
    }
    const slotSum = cfg.slotsP1 + cfg.slotsP2 + cfg.slotsP3 + cfg.slotsP4 + cfg.slotsP5;
    if (slotSum > 1.0 + EPS) {
      errors.push(`minigames slots probability sum (${slotSum}) exceeds 1.0`);
    }
    if (Math.abs(cfg.crashStepReachProb[0] - 1.0) > EPS) {
      errors.push('minigames.crashStepReachProb[0] must equal 1.0');
    }
    for (let i = 1; i < cfg.crashStepReachProb.length; i++) {
      if (!(cfg.crashStepReachProb[i] < cfg.crashStepReachProb[i - 1])) {
        errors.push(`minigames.crashStepReachProb must be strictly decreasing at index ${i}`);
        break;
      }
    }
    for (let i = 1; i < cfg.crashLadder.length; i++) {
      if (!(cfg.crashLadder[i] > cfg.crashLadder[i - 1])) {
        errors.push(`minigames.crashLadder must be strictly increasing at index ${i}`);
        break;
      }
    }
  }

  if (moduleKey === 'bet') {
    if (cfg.minWager > cfg.maxWager) {
      errors.push(`bet.minWager (${cfg.minWager}) cannot exceed maxWager (${cfg.maxWager})`);
    }
    if (cfg.offlineFallbackMinOdds > cfg.offlineFallbackMaxOdds) {
      errors.push('bet.offlineFallbackMinOdds cannot exceed offlineFallbackMaxOdds');
    }
  }

  if (moduleKey === 'stone_cutting') {
    const bandSum = cfg.dimBandProb + cfg.neutralBandProb + cfg.radiantBandProb;
    if (bandSum > 1.0 + EPS || bandSum <= 0) {
      errors.push(`stone_cutting band probability sum (${bandSum}) must be in (0, 1.0]`);
    }
    for (const [tierKey, tierVal] of Object.entries(cfg.tiers)) {
      const rateSum =
        tierVal.supreme + tierVal.epic + tierVal.high + tierVal.mid + tierVal.low + tierVal.empty;
      if (rateSum > 1.0 + EPS) {
        errors.push(`stone_cutting.tiers.${tierKey} probability sum (${rateSum}) exceeds 1.0`);
      }
    }
  }

  if (moduleKey === 'gacha') {
    const raritySum = cfg.fixedUniquePct + cfg.nonUniqueMythicBasePct + cfg.epicBasePct + cfg.rarePct;
    if (raritySum > 100 + EPS) {
      errors.push(`gacha rarity percentage sum (${raritySum}) exceeds 100`);
    }
    const splitSum = cfg.domainSplitDomain + cfg.domainSplitSense + cfg.domainSplitRealm;
    if (splitSum > 1.0 + EPS) {
      errors.push(`gacha domain split sum (${splitSum}) exceeds 1.0`);
    }
    if (cfg.darkHandBaseProb > cfg.darkHandMaxProb) {
      errors.push('gacha.darkHandBaseProb cannot exceed darkHandMaxProb');
    }
    if (cfg.lt10xCost < cfg.ltPerTicket) {
      errors.push(`gacha.lt10xCost (${cfg.lt10xCost}) cannot be less than ltPerTicket (${cfg.ltPerTicket})`);
    }
    if (cfg.lt15BundleCost < cfg.ltPerTicket) {
      errors.push(`gacha.lt15BundleCost (${cfg.lt15BundleCost}) cannot be less than ltPerTicket (${cfg.ltPerTicket})`);
    }
  }

  if (moduleKey === 'luck') {
    for (const [k, w] of Object.entries(cfg.fortuneWeights)) {
      if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) {
        errors.push(`luck.fortuneWeights.${k} must be > 0`);
      }
    }
    if (cfg.incenseMinFee > cfg.incenseMaxFee) {
      errors.push('luck.incenseMinFee cannot exceed incenseMaxFee');
    }
    if (cfg.incenseLuckMin > cfg.incenseLuckMax) {
      errors.push('luck.incenseLuckMin cannot exceed incenseLuckMax');
    }
  }

  if (moduleKey === 'explorer' && cfg.baseLtPerHourMin > cfg.baseLtPerHourMax) {
    errors.push('explorer.baseLtPerHourMin cannot exceed baseLtPerHourMax');
  }

  if (moduleKey === 'dungeon') {
    if (cfg.minCpLtCap > cfg.maxCpLtCap) {
      errors.push('dungeon.minCpLtCap cannot exceed maxCpLtCap');
    }
    const clueSum = cfg.clueAccurateProb + cfg.clueNoisyProb + cfg.clueMisleadProb;
    if (clueSum > 1.0 + EPS) {
      errors.push(`dungeon clue probability sum (${clueSum}) exceeds 1.0`);
    }
  }

  if (moduleKey === 'enchant') {
    const initSum = cfg.initD + cfg.initC + cfg.initB + cfg.initA + cfg.initS;
    if (initSum > 100 + EPS) {
      errors.push(`enchant initial grade sum (${initSum}) exceeds 100`);
    }
  }

  if (moduleKey === 'farm_bond') {
    if (cfg.companionLtMin > cfg.companionLtMax) {
      errors.push('farm_bond.companionLtMin cannot exceed companionLtMax');
    }
    const tiers = ['5', '6', '7', '8', '9', '10'];
    for (let i = 1; i < tiers.length; i++) {
      if (cfg.bondAutoFarmTiers[tiers[i]] < cfg.bondAutoFarmTiers[tiers[i - 1]]) {
        errors.push(`farm_bond.bondAutoFarmTiers must be monotonic non-decreasing at tier ${tiers[i]}`);
        break;
      }
    }
  }

  if (moduleKey === 'economy_misc') {
    if (cfg.dailyBaseMin > cfg.dailyBaseMax) errors.push('economy_misc.dailyBaseMin > dailyBaseMax');
    if (cfg.teaBaseLtMin > cfg.teaBaseLtMax) errors.push('economy_misc.teaBaseLtMin > teaBaseLtMax');
    if (cfg.chatExpMin > cfg.chatExpMax) errors.push('economy_misc.chatExpMin > chatExpMax');
    if (cfg.voiceExpMin > cfg.voiceExpMax) errors.push('economy_misc.voiceExpMin > voiceExpMax');
  }

  if (moduleKey === 'santhu') {
    if (cfg.tier1Lt > cfg.tier2Lt || cfg.tier2Lt > cfg.tier3Lt) {
      errors.push(`santhu tier LT payouts must be non-decreasing (${cfg.tier1Lt} <= ${cfg.tier2Lt} <= ${cfg.tier3Lt})`);
    }
    if (cfg.alphaMinFights > cfg.alphaMaxFights) {
      errors.push(`santhu.alphaMinFights (${cfg.alphaMinFights}) cannot exceed alphaMaxFights (${cfg.alphaMaxFights})`);
    }
    for (let i = 1; i < cfg.decayMults.length; i++) {
      if (cfg.decayMults[i] > cfg.decayMults[i - 1] + EPS) {
        errors.push(`santhu.decayMults must be monotonic non-increasing at index ${i}`);
        break;
      }
    }
  }
}

export function validateAndClampModulePatch(moduleKey, patch, baseOverride = null) {
  const schema = RUNTIME_CONFIG_SCHEMA[moduleKey];
  if (!schema) {
    return { ok: false, errors: [`Unknown moduleKey: ${moduleKey}`] };
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, errors: [`Patch for ${moduleKey} must be a plain object`] };
  }

  const base = baseOverride ? deepClone(baseOverride) : buildModuleDefaults(moduleKey);
  const candidate = mergeModuleObjects(moduleKey, base, patch);
  const errors = [];
  const clampedFields = [];

  for (const [fieldKey, meta] of Object.entries(schema.fields)) {
    const val = candidate[fieldKey];
    const pathLabel = `${moduleKey}.${fieldKey}`;

    if (meta.type === 'integer' || meta.type === 'number') {
      candidate[fieldKey] = validateScalarNumber(pathLabel, val, meta, errors, clampedFields);
    } else if (meta.type === 'enum') {
      if (typeof val !== 'string' || !Array.isArray(meta.options) || !meta.options.includes(val)) {
        errors.push(`${pathLabel} must be one of: ${(meta.options || []).join(', ')}`);
      }
    } else if (meta.type === 'number_array') {
      if (!Array.isArray(val) || val.length !== meta.length) {
        errors.push(`${pathLabel} must be an array of length ${meta.length}`);
        continue;
      }
      candidate[fieldKey] = val.map((item, idx) =>
        validateScalarNumber(`${pathLabel}[${idx}]`, item, meta, errors, clampedFields)
      );
    } else if (meta.type === 'fortune_weights') {
      const rawMap = fieldKey in patch ? patch[fieldKey] : val;
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap) || !val || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${pathLabel} must be a weight map object`);
        continue;
      }
      const nextMap = {};
      for (const key of Object.keys(meta.default)) {
        const w = val[key];
        if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) {
          errors.push(`${pathLabel}.${key} must be a finite number > 0`);
          nextMap[key] = w;
        } else {
          nextMap[key] = validateScalarNumber(`${pathLabel}.${key}`, w, meta, errors, clampedFields);
        }
      }
      candidate[fieldKey] = nextMap;
    } else if (meta.type === 'tier_prob_map') {
      const rawMap = fieldKey in patch ? patch[fieldKey] : val;
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap) || !val || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${pathLabel} must be a tier map object`);
        continue;
      }
      const nextMap = {};
      for (const key of Object.keys(meta.default)) {
        nextMap[key] = validateScalarNumber(`${pathLabel}.${key}`, val[key], meta, errors, clampedFields);
      }
      candidate[fieldKey] = nextMap;
    } else if (meta.type === 'stone_tiers') {
      const rawTiers = fieldKey in patch ? patch[fieldKey] : val;
      if (!rawTiers || typeof rawTiers !== 'object' || Array.isArray(rawTiers) || !val || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${pathLabel} must be a stone tier object`);
        continue;
      }
      for (const tierKey of Object.keys(STONE_TIER_DEFAULTS)) {
        const tierObj = val[tierKey];
        if (!tierObj || typeof tierObj !== 'object') {
          errors.push(`${pathLabel}.${tierKey} must be an object`);
          continue;
        }
        for (const [subKey, subMeta] of Object.entries(STONE_TIER_SUBFIELDS)) {
          tierObj[subKey] = validateScalarNumber(
            `${pathLabel}.${tierKey}.${subKey}`,
            tierObj[subKey],
            { ...subMeta, type: subMeta.integer ? 'integer' : 'number' },
            errors,
            clampedFields
          );
        }
      }
    } else if (meta.type === 'canvas_targets') {
      if (fieldKey in patch && (patch.targets === null || typeof patch.targets !== 'object' || Array.isArray(patch.targets))) {
        errors.push(`${pathLabel} must be a targets object`);
        continue;
      }
      if (val === null || typeof val !== 'object' || Array.isArray(val)) {
        errors.push(`${pathLabel} must be a targets object`);
        continue;
      }
      const rawTargets = patch.targets && typeof patch.targets === 'object' ? patch.targets : {};
      for (const [targetKey, rawTarget] of Object.entries(rawTargets)) {
        const defTarget = CANVAS_RENDER_DEFAULTS[targetKey];
        if (!defTarget) {
          errors.push(`canvas_render.targets.${targetKey} is not a recognized target`);
          continue;
        }
        if (!rawTarget || typeof rawTarget !== 'object' || Array.isArray(rawTarget)) {
          errors.push(`canvas_render.targets.${targetKey} must be an object`);
          continue;
        }
        if ('mode' in rawTarget && rawTarget.mode !== 'scale' && rawTarget.mode !== 'custom') {
          errors.push(`canvas_render.targets.${targetKey}.mode must be 'scale' or 'custom'`);
        }
        if (
          'fitMode' in rawTarget &&
          !['contain', 'cover', 'stretch'].includes(rawTarget.fitMode)
        ) {
          errors.push(`canvas_render.targets.${targetKey}.fitMode invalid`);
        }
        for (const numKey of ['scale', 'width', 'height', 'webpQuality']) {
          if (numKey in rawTarget) {
            const v = rawTarget[numKey];
            if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
              errors.push(`canvas_render.targets.${targetKey}.${numKey} must be a non-negative finite number`);
            }
          }
        }

        const hasW = 'width' in rawTarget;
        const hasH = 'height' in rawTarget;
        if (hasW || hasH) {
          const effMode = 'mode' in rawTarget ? rawTarget.mode : candidate.targets[targetKey].mode;
          const effLockAspect = 'lockAspect' in rawTarget
            ? rawTarget.lockAspect !== false
            : candidate.targets[targetKey].lockAspect !== false;

          let effW = hasW ? rawTarget.width : candidate.targets[targetKey].width;
          let effH = hasH ? rawTarget.height : candidate.targets[targetKey].height;

          if (effMode === 'custom' && effLockAspect) {
            if (hasW && !hasH && Number.isFinite(effW)) {
              effH = Math.round((effW * defTarget.baseH) / defTarget.baseW);
            } else if (hasH && !hasW && Number.isFinite(effH)) {
              effW = Math.round((effH * defTarget.baseW) / defTarget.baseH);
            }
          }

          if (Number.isFinite(effW) && effW < CANVAS_MIN_DIM) {
            errors.push(`canvas_render.targets.${targetKey}.width (${effW}) < ${CANVAS_MIN_DIM}`);
          }
          if (Number.isFinite(effH) && effH < CANVAS_MIN_DIM) {
            errors.push(`canvas_render.targets.${targetKey}.height (${effH}) < ${CANVAS_MIN_DIM}`);
          }
          if (Number.isFinite(effW) && effW > CANVAS_MAX_W) {
            errors.push(`canvas_render.targets.${targetKey}.width (${effW}) > ${CANVAS_MAX_W}`);
          }
          if (Number.isFinite(effH) && effH > CANVAS_MAX_H) {
            errors.push(`canvas_render.targets.${targetKey}.height (${effH}) > ${CANVAS_MAX_H}`);
          }
          if (Number.isFinite(effW) && Number.isFinite(effH) && effW * effH > CANVAS_MAX_PIXELS) {
            errors.push(
              `canvas_render.targets.${targetKey} pixels (${effW * effH}) exceeds ${CANVAS_MAX_PIXELS}`
            );
          }
        }
      }

      if (errors.length === 0) {
        const sanitizedTargets = {};
        for (const [targetKey, defTarget] of Object.entries(CANVAS_RENDER_DEFAULTS)) {
          sanitizedTargets[targetKey] = sanitizeCanvasTarget(
            targetKey,
            candidate.targets[targetKey],
            defTarget,
            rawTargets[targetKey] || null
          );
        }
        candidate.targets = sanitizedTargets;
      }
    }
  }

  if (errors.length === 0) {
    validateCrossFieldInvariants(moduleKey, candidate, errors);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: candidate, clampedFields };
}

export const RUNTIME_CONFIG_DEFAULTS = Object.freeze(
  Object.fromEntries(
    Object.keys(RUNTIME_CONFIG_SCHEMA).map((moduleKey) => [
      moduleKey,
      Object.freeze(buildModuleDefaults(moduleKey)),
    ])
  )
);

export const RUNTIME_CONFIG_PRESETS = {
  default: {
    label: 'Mặc Định Chuẩn (v3.1)',
    description: 'Khôi phục toàn bộ thông số cân bằng gốc đã kiểm toán.',
    modules: {
      minigames: buildModuleDefaults('minigames'),
      bet: buildModuleDefaults('bet'),
      stone_cutting: buildModuleDefaults('stone_cutting'),
      gacha: buildModuleDefaults('gacha'),
      luck: buildModuleDefaults('luck'),
      alchemy: buildModuleDefaults('alchemy'),
      explorer: buildModuleDefaults('explorer'),
      dungeon: buildModuleDefaults('dungeon'),
      enchant: buildModuleDefaults('enchant'),
      evolution: buildModuleDefaults('evolution'),
      farm_bond: buildModuleDefaults('farm_bond'),
      economy_misc: buildModuleDefaults('economy_misc'),
      canvas_render: buildModuleDefaults('canvas_render'),
      shop_street: buildModuleDefaults('shop_street'),
      santhu: buildModuleDefaults('santhu'),
    },
  },
  event_x2: {
    label: 'Sự Kiện x2 Thu Hoạch & EXP',
    description: 'Nhân đôi sản lượng Linh Thạch & EXP hoạt động cuối tuần/sự kiện.',
    modules: {
      explorer: { baseLtPerHourMin: 420, baseLtPerHourMax: 630 },
      alchemy: { ltBonusPctByLevel: [0, 12, 24, 36, 50] },
      dungeon: { minCpLtCap: 2000, maxCpLtCap: 8000, passiveLtCap: 4000 },
      economy_misc: {
        dailyBaseMin: 220,
        dailyBaseMax: 320,
        teaBaseLtMin: 400,
        teaBaseLtMax: 600,
        chatExpMin: 46,
        chatExpMax: 70,
        voiceExpMin: 170,
        voiceExpMax: 270,
      },
    },
  },
  tight_economy: {
    label: 'Thắt Chặt Kinh Tế (Anti-Inflation)',
    description: 'Siết nhẹ nguồn cung Linh Thạch & tăng thuế chuyển quà.',
    modules: {
      bet: { dailyWinChipCap: 3000, cashoutFeeRate: 0.08 },
      explorer: { baseLtPerHourMin: 150, baseLtPerHourMax: 230 },
      economy_misc: {
        dailyBaseMin: 80,
        dailyBaseMax: 120,
        giftTaxRate: 0.1,
        teaBaseLtMin: 140,
        teaBaseLtMax: 220,
      },
    },
  },
};

const cachedConfigMap = new Map();
const cachedRevisionMap = new Map();
const testOverridesMap = new Map();

function sanitizeForRead(moduleKey, mergedObj) {
  const res = validateAndClampModulePatch(moduleKey, mergedObj);
  if (res.ok) return res.value;
  return buildModuleDefaults(moduleKey);
}

export function getRuntimeConfig(moduleKey) {
  if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
    throw new Error(`Unknown runtime config moduleKey: ${moduleKey}`);
  }
  const base = buildModuleDefaults(moduleKey);
  const cached = cachedConfigMap.get(moduleKey);
  const testOverride = testOverridesMap.get(moduleKey);

  let merged = cached ? mergeModuleObjects(moduleKey, base, cached) : base;
  if (testOverride) {
    merged = mergeModuleObjects(moduleKey, merged, testOverride);
  }
  return sanitizeForRead(moduleKey, merged);
}

export function getRuntimeConfigRevision(moduleKey) {
  if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
    throw new Error(`Unknown runtime config moduleKey: ${moduleKey}`);
  }
  return cachedRevisionMap.get(moduleKey) ?? 1;
}

export function invalidateRuntimeConfigCache(keys) {
  if (keys === undefined || keys === null) {
    cachedConfigMap.clear();
    cachedRevisionMap.clear();
    return;
  }
  const list = Array.isArray(keys) ? keys : [keys];
  for (const k of list) {
    cachedConfigMap.delete(k);
    cachedRevisionMap.delete(k);
  }
}

export async function warmRuntimeConfigCache() {
  if (!supabase) {
    return { ok: false, fallback: true, loaded: 0, reason: 'SUPABASE_UNAVAILABLE' };
  }
  try {
    const { data, error } = await supabase
      .from('server_runtime_config')
      .select('config_key, config_json, revision, updated_by, updated_at');

    if (error) {
      console.warn('[runtimeConfigService] warmRuntimeConfigCache query failed (using defaults):', error.message);
      return { ok: false, fallback: true, loaded: 0, reason: error.message };
    }

    const seenKeys = new Set();
    let loaded = 0;
    for (const row of data || []) {
      if (!RUNTIME_CONFIG_SCHEMA[row.config_key]) continue;
      seenKeys.add(row.config_key);
      const sanitized = sanitizeForRead(row.config_key, row.config_json || {});
      cachedConfigMap.set(row.config_key, sanitized);
      cachedRevisionMap.set(row.config_key, Number(row.revision) || 1);
      loaded += 1;
    }
    for (const existingKey of Array.from(cachedConfigMap.keys())) {
      if (!seenKeys.has(existingKey)) {
        cachedConfigMap.delete(existingKey);
        cachedRevisionMap.delete(existingKey);
      }
    }
    return { ok: true, fallback: false, loaded };
  } catch (err) {
    console.warn('[runtimeConfigService] warmRuntimeConfigCache exception (using defaults):', err.message);
    return { ok: false, fallback: true, loaded: 0, reason: err.message };
  }
}

export async function updateRuntimeConfig(moduleKey, patch, changedBy = 'system') {
  if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
    return { ok: false, error: 'UNKNOWN_MODULE', errors: [`Unknown moduleKey: ${moduleKey}`] };
  }

  let prevJson = cachedConfigMap.get(moduleKey) || null;
  let prevRevision = cachedRevisionMap.get(moduleKey) || 0;

  if (supabase) {
    try {
      const { data: existing, error: fetchErr } = await supabase
        .from('server_runtime_config')
        .select('config_json, revision')
        .eq('config_key', moduleKey)
        .maybeSingle();

      if (fetchErr) {
        return { ok: false, error: 'DB_READ_FAILED', message: fetchErr.message };
      }
      if (existing) {
        prevJson = existing.config_json || null;
        prevRevision = Number(existing.revision) || 1;
      }
    } catch (err) {
      return { ok: false, error: 'DB_READ_FAILED', message: err.message };
    }
  }

  const baseForValidation = prevJson
    ? mergeModuleObjects(moduleKey, buildModuleDefaults(moduleKey), prevJson)
    : buildModuleDefaults(moduleKey);

  const validation = validateAndClampModulePatch(moduleKey, patch, baseForValidation);
  if (!validation.ok) {
    return { ok: false, error: 'VALIDATION_FAILED', errors: validation.errors };
  }

  if (!supabase) {
    return { ok: false, error: 'SUPABASE_UNAVAILABLE', errors: ['Supabase client not initialized'] };
  }

  const nextRevision = prevRevision > 0 ? prevRevision + 1 : 1;
  const nowIso = new Date().toISOString();

  const { error: upsertErr } = await supabase
    .from('server_runtime_config')
    .upsert(
      {
        config_key: moduleKey,
        config_json: validation.value,
        updated_by: String(changedBy || 'system'),
        updated_at: nowIso,
        revision: nextRevision,
      },
      { onConflict: 'config_key' }
    );

  if (upsertErr) {
    return { ok: false, error: 'DB_WRITE_FAILED', message: upsertErr.message };
  }

  const { error: auditErr } = await supabase.from('server_runtime_config_audit').insert({
    config_key: moduleKey,
    prev_json: prevJson,
    next_json: validation.value,
    changed_by: String(changedBy || 'system'),
    changed_at: nowIso,
  });

  if (auditErr) {
    console.warn('[runtimeConfigService] Audit insert failed:', auditErr.message);
  }

  cachedConfigMap.set(moduleKey, validation.value);
  cachedRevisionMap.set(moduleKey, nextRevision);

  return {
    ok: true,
    config_key: moduleKey,
    revision: nextRevision,
    config: deepClone(validation.value),
    clampedFields: validation.clampedFields,
  };
}

export async function rollbackRuntimeConfig(moduleKey, changedBy = 'system') {
  if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
    return { ok: false, error: 'UNKNOWN_MODULE', errors: [`Unknown moduleKey: ${moduleKey}`] };
  }
  if (!supabase) {
    return { ok: false, error: 'SUPABASE_UNAVAILABLE' };
  }

  const { data: auditRows, error: auditFetchErr } = await supabase
    .from('server_runtime_config_audit')
    .select('id, prev_json, next_json, changed_at')
    .eq('config_key', moduleKey)
    .order('changed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);

  if (auditFetchErr) {
    return { ok: false, error: 'DB_READ_FAILED', message: auditFetchErr.message };
  }
  if (!auditRows || auditRows.length === 0) {
    return { ok: false, error: 'NO_AUDIT_HISTORY' };
  }

  const latestAudit = auditRows[0];
  const rollbackTarget = latestAudit.prev_json
    ? sanitizeForRead(moduleKey, latestAudit.prev_json)
    : buildModuleDefaults(moduleKey);

  const { data: existing, error: existingErr } = await supabase
    .from('server_runtime_config')
    .select('config_json, revision')
    .eq('config_key', moduleKey)
    .maybeSingle();

  if (existingErr) {
    return { ok: false, error: 'DB_READ_FAILED', message: existingErr.message };
  }

  const prevJson = existing?.config_json || null;
  const nextRevision = (Number(existing?.revision) || 1) + 1;
  const nowIso = new Date().toISOString();

  const { error: upsertErr } = await supabase
    .from('server_runtime_config')
    .upsert(
      {
        config_key: moduleKey,
        config_json: rollbackTarget,
        updated_by: String(changedBy || 'system'),
        updated_at: nowIso,
        revision: nextRevision,
      },
      { onConflict: 'config_key' }
    );

  if (upsertErr) {
    return { ok: false, error: 'DB_WRITE_FAILED', message: upsertErr.message };
  }

  const { error: auditErr } = await supabase.from('server_runtime_config_audit').insert({
    config_key: moduleKey,
    prev_json: prevJson,
    next_json: rollbackTarget,
    changed_by: String(changedBy || 'system'),
    changed_at: nowIso,
  });

  if (auditErr) {
    console.warn('[runtimeConfigService] Rollback audit insert failed:', auditErr.message);
  }

  cachedConfigMap.set(moduleKey, rollbackTarget);
  cachedRevisionMap.set(moduleKey, nextRevision);

  return {
    ok: true,
    config_key: moduleKey,
    revision: nextRevision,
    config: deepClone(rollbackTarget),
  };
}

function roundPct(val) {
  return Number(val.toFixed(4));
}

export function computeMinigameRtp(minigamesCfg = null) {
  const cfg = minigamesCfg || getRuntimeConfig('minigames');
  const coinflipRtpPct = roundPct(cfg.coinflipWinRate * cfg.coinflipPayoutMult * 100);
  const slotsWinRatePct = roundPct(
    (cfg.slotsP1 + cfg.slotsP2 + cfg.slotsP3 + cfg.slotsP4 + cfg.slotsP5) * 100
  );
  const slotsRtpPct = roundPct(
    (cfg.slotsP1 * cfg.slotsM1 +
      cfg.slotsP2 * cfg.slotsM2 +
      cfg.slotsP3 * cfg.slotsM3 +
      cfg.slotsP4 * cfg.slotsM4 +
      cfg.slotsP5 * cfg.slotsM5) *
      100
  );
  const crashStepRtpPct = cfg.crashLadder.map((mult, idx) =>
    roundPct(mult * (cfg.crashStepReachProb[idx] ?? 0) * 100)
  );

  return {
    coinflipRtpPct,
    slotsWinRatePct,
    slotsRtpPct,
    crashStepRtpPct,
  };
}

export function __setRuntimeConfigForTest(moduleKey, overrideObj) {
  if (moduleKey === null || moduleKey === undefined) {
    testOverridesMap.clear();
    return;
  }
  if (!RUNTIME_CONFIG_SCHEMA[moduleKey]) {
    throw new Error(`Unknown runtime config moduleKey: ${moduleKey}`);
  }
  if (overrideObj === null || overrideObj === undefined) {
    testOverridesMap.delete(moduleKey);
    return;
  }
  testOverridesMap.set(moduleKey, deepClone(overrideObj));
}
