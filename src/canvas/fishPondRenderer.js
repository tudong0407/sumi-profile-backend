/**
 * src/canvas/fishPondRenderer.js
 * Kết xuất ảnh Trạng Thái Hồ Nuôi Cá « Linh Ngư Trì » 8 Ô (1600x900 WebP):
 * - Nền banner_fish_pond.webp làm tối dịu (0.78) + hiệu ứng thủy quang.
 * - Thanh tiêu đề trên: Tổng quan Linh Ngư Trì (X/8 Ô), mùa /quanli, Giỏ Thu Hoạch (tách biệt),
 *   và 2 thanh trần quy đổi /exchange fish hôm nay (LT / 17.800 & Ngư Phù / 120).
 * - Lưới 4x2 (8 thẻ Ô #1..#8):
 *   + Chưa mở khóa: Biểu tượng ổ khóa vector + điều kiện cấp độ & chi phí LT/NP/Vảy.
 *   + Ô trống: Chờ thả giống 2 cá thường (hoặc cảnh báo đỏ ĐÃ CHẾT ĐÓI nếu vừa chết đói).
 *   + Đang nuôi: Icon loài cá WebP nét cao, huy hiệu bậc hiếm, +15% Đúng Mùa,
 *     thanh 8 chấm (2 Gốc vàng + Đẻ thêm ngọc bích/Ánh Kim + ô trống),
 *     tổng X/8 (2 Gốc + Y Đẻ thêm • Z Ánh Kim), thanh Thích Nghi %,
 *     thanh Thức Ăn Xh/72h hoặc cảnh báo BỎ ĐÓI Xh (-25%/ngày), và đếm ngược lứa đẻ kế tiếp.
 * Tuyệt đối KHÔNG dùng ký tự emoji Unicode Windows.
 */

import crypto from 'node:crypto';
import {
  FONT_FAMILY,
  sanitizeText,
  loadImageSafe,
  drawImageCrisp,
  drawRoundRect,
  drawCoverBackground,
  drawAutoFitSingleLineText,
  truncateText,
  encodeCanvas,
  createConfiguredCanvas,
  withCanvasRenderSlot,
} from './drawUtils.js';
import {
  POND_MAX_SLOTS,
  POND_MAX_OFFSPRING_PER_SLOT,
  POND_MAX_FEED_HOURS_PER_SLOT,
  POND_STARVE_GRACE_HOURS,
  POND_EXCHANGE_DAILY_LT_HARD_CAP,
  POND_EXCHANGE_DAILY_NP_HARD_CAP,
  POND_SLOT_UNLOCK_BY_INDEX,
  POND_FEED_BY_ID,
} from '../data/v23FishPondCatalog.js';
import { FISH_BY_ID, FISH_RARITY_META } from '../data/v22FishingCatalog.js';

const WIDTH = 1600;
const HEIGHT = 900;

const RARITY_STYLES = {
  common: { label: 'Phàm Phẩm', accent: '#94a3b8', bg: 'rgba(51, 65, 85, 0.72)' },
  rare: { label: 'Linh Phẩm', accent: '#38bdf8', bg: 'rgba(14, 116, 144, 0.42)' },
  epic: { label: 'Tiên Phẩm', accent: '#c084fc', bg: 'rgba(107, 33, 168, 0.42)' },
  mythic: { label: 'Thần Thoại', accent: '#fbbf24', bg: 'rgba(180, 83, 9, 0.45)' },
  sovereign: { label: 'Vương Giả', accent: '#fb7185', bg: 'rgba(159, 18, 57, 0.48)' },
};

async function safeLoadImage(pathOrUrl) {
  if (!pathOrUrl) return null;
  return loadImageSafe(pathOrUrl, 1500, null);
}

function drawPill(ctx, x, y, w, h, fillStyle, strokeStyle = null, radius = 10, lineWidth = 1.5) {
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawAspectFitImage(ctx, img, boxX, boxY, boxW, boxH) {
  if (!img || !img.width || !img.height) return;
  const ratio = Math.min(boxW / img.width, boxH / img.height);
  const dw = img.width * ratio;
  const dh = img.height * ratio;
  const dx = boxX + (boxW - dw) / 2;
  const dy = boxY + (boxH - dh) / 2;
  drawImageCrisp(ctx, img, dx, dy, dw, dh);
}

function drawProgressBar(ctx, x, y, w, h, pct, fillColor, trackColor = 'rgba(15, 23, 42, 0.85)', strokeColor = 'rgba(148, 163, 184, 0.28)') {
  const clamped = Math.max(0, Math.min(1, Number(pct) || 0));
  const r = Math.min(h / 2, 7);
  drawPill(ctx, x, y, w, h, trackColor, strokeColor, r, 1);
  if (clamped > 0.005) {
    const fillW = Math.max(h, Math.round(w * clamped));
    ctx.save();
    drawRoundRect(ctx, x, y, Math.min(w, fillW), h, r);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }
}

function drawPadlockIcon(ctx, cx, cy, size = 34, color = '#94a3b8') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3.2;
  const shackleR = size * 0.28;
  ctx.beginPath();
  ctx.arc(cx, cy - size * 0.14, shackleR, Math.PI, 0, false);
  ctx.stroke();

  const bodyW = size * 0.72;
  const bodyH = size * 0.52;
  drawRoundRect(ctx, cx - bodyW / 2, cy - size * 0.14, bodyW, bodyH, 6);
  ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy + size * 0.08, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawFishBowlEmptyIcon(ctx, cx, cy, isDead = false) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = isDead ? 'rgba(127, 29, 29, 0.35)' : 'rgba(15, 118, 110, 0.22)';
  ctx.fill();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = isDead ? 'rgba(248, 113, 113, 0.85)' : 'rgba(45, 212, 191, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);

  if (isDead) {
    ctx.strokeStyle = '#f87171';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 10);
    ctx.lineTo(cx + 10, cy + 10);
    ctx.moveTo(cx + 10, cy - 10);
    ctx.lineTo(cx - 10, cy + 10);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPopulationDots(ctx, x, y, w, broodstockQty, offspringQty, shimmerQty) {
  const totalDots = 8;
  const r = 10;
  const spacing = (w - r * 2) / (totalDots - 1);
  const cy = y + r + 2;
  const brood = Math.min(2, Math.max(0, Math.floor(Number(broodstockQty || 0))));
  const off = Math.min(POND_MAX_OFFSPRING_PER_SLOT, Math.max(0, Math.floor(Number(offspringQty || 0))));
  const shim = Math.min(off, Math.max(0, Math.floor(Number(shimmerQty || 0))));

  for (let i = 0; i < totalDots; i += 1) {
    const cx = x + r + i * spacing;
    ctx.save();
    if (i < brood) {
      // 2 cá giống gốc (Vàng hoàng kim)
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fef3c7';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#fffbeb';
      ctx.fill();
    } else if (i < brood + off) {
      const offIdx = i - brood;
      const isShimmerDot = offIdx < shim;
      if (isShimmerDot) {
        // Cá con Ánh Kim (lấp lánh hồng vàng)
        ctx.beginPath();
        ctx.arc(cx, cy, r + 2.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244, 114, 182, 0.28)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        const sg = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, r);
        sg.addColorStop(0, '#fef08a');
        sg.addColorStop(0.6, '#f472b6');
        sg.addColorStop(1, '#db2777');
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#fde047';
        ctx.stroke();
      } else {
        // Cá con thường (Ngọc bích)
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#a7f3d0';
        ctx.stroke();
      }
    } else {
      // Ô trống sức chứa
      ctx.beginPath();
      ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.stroke();
    }
    ctx.restore();
  }
}

function formatHoursCompact(hours) {
  const h = Math.max(0, Number(hours) || 0);
  if (h >= 10) return `${Math.round(h)}h`;
  if (h >= 1) return `${Number(h.toFixed(1))}h`;
  const mins = Math.max(1, Math.round(h * 60));
  return `${mins}p`;
}

function formatNextOffspringCountdown(slot) {
  const off = Number(slot.offspring_qty || 0);
  if (off >= POND_MAX_OFFSPRING_PER_SLOT) {
    return 'Đầy 6/6 con — Hãy thu hoạch!';
  }
  if (Number(slot.feed_hours_remaining || 0) <= 0) {
    return 'Ngưng sinh sản (Hết thức ăn)';
  }
  const ratePerDay = Number(slot.effective_rate_per_day || 0);
  if (ratePerDay <= 0) {
    return 'Thức ăn không tương thích';
  }
  const progress = Math.max(0, Math.min(0.9999, Number(slot.breed_progress || 0)));
  const remFraction = Math.max(0.001, 1 - progress);
  const hoursNeeded = remFraction / (ratePerDay / 24);
  if (hoursNeeded < 1) {
    const mins = Math.max(1, Math.round(hoursNeeded * 60));
    return `Đẻ kế tiếp: ~${mins} phút`;
  }
  const wholeH = Math.floor(hoursNeeded);
  const remM = Math.round((hoursNeeded - wholeH) * 60);
  if (wholeH >= 24) {
    return `Đẻ kế tiếp: ~${wholeH}h ${remM}p`;
  }
  return `Đẻ kế tiếp: ~${wholeH}h${remM > 0 ? ` ${remM}p` : ''}`;
}

/**
 * Tính mã băm chữ ký 12 ký tự cho URL /api/fishing/pond-card/:userId.webp?sig=...
 */
export function computeFishPondCardSignature(payload = {}) {
  const slots = Array.isArray(payload.slots) ? payload.slots : [];
  const normSlots = [];
  for (let i = 0; i < POND_MAX_SLOTS; i += 1) {
    const s = slots[i] || {};
    normSlots.push({
      i: i + 1,
      u: Boolean(s.unlocked),
      f: s.fish_id || null,
      b: Number(s.broodstock_qty || 0),
      o: Number(s.offspring_qty || 0),
      sh: Number(s.shimmer_offspring_qty || 0),
      fd: s.feed_id || null,
      fh: Math.round(Number(s.feed_hours_remaining || 0) * 10),
      st: Math.round(Number(s.starved_hours || 0) * 10),
      ac: Math.round(Number(s.acclimation_pct || 0) * 10),
      bp: Math.round(Number(s.breed_progress || 0) * 100),
      jd: Boolean(s.just_died),
      ld: s.last_death?.died_at || null,
    });
  }
  const canonical = JSON.stringify({
    v: 1,
    uid: String(payload.user_id || payload.userId || ''),
    ul: Number(payload.unlocked_slots || 0),
    se: String(payload.season_id || ''),
    ht: Number(payload.harvest_total_qty || 0),
    hs: Number(payload.harvest_shimmer_qty || 0),
    elt: Number(payload.exchange_lt_today || 0),
    enp: Number(payload.exchange_np_today || 0),
    slots: normSlots,
  });
  return crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 12);
}

/**
 * Kết xuất ảnh Hồ Nuôi Cá « Linh Ngư Trì » 8 Ô (1600x900 WebP).
 */
export async function renderFishPondCard(data = {}, opts = {}) {
  const userId = String(data.user_id || data.userId || 'anon');
  const sig = data.sig || computeFishPondCardSignature(data);
  const slotKey = `fish-pond-card:${userId}:${sig}`;

  return withCanvasRenderSlot(slotKey, async () => {
    const { canvas, ctx } = createConfiguredCanvas(
      WIDTH,
      HEIGHT,
      { mode: 'custom', width: WIDTH, height: HEIGHT, webpQuality: Number(opts.webpQuality) || 90 },
    );

    // 1. Nền banner_fish_pond.webp làm tối dịu (0.78)
    const bgImg = await safeLoadImage('cdn_webp/banner_fish_pond.webp');
    if (!drawCoverBackground(ctx, bgImg, WIDTH, HEIGHT, 0.78)) {
      const grad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
      grad.addColorStop(0, '#071422');
      grad.addColorStop(0.5, '#0b1e33');
      grad.addColorStop(1, '#06101c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    const rad = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.14, 40, WIDTH * 0.5, HEIGHT * 0.5, 960);
    rad.addColorStop(0, 'rgba(20, 184, 166, 0.14)');
    rad.addColorStop(0.55, 'rgba(56, 189, 248, 0.06)');
    rad.addColorStop(1, 'rgba(2, 6, 23, 0.42)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const username = sanitizeText(data.username || 'Tu Sĩ');
    const unlockedSlots = Math.max(0, Math.min(POND_MAX_SLOTS, Number(data.unlocked_slots ?? 0)));
    const seasonName = sanitizeText(data.season_name || 'Mùa Xuân');
    const harvestTotal = Math.max(0, Math.floor(Number(data.harvest_total_qty || 0)));
    const harvestShimmer = Math.max(0, Math.floor(Number(data.harvest_shimmer_qty || 0)));
    const exLtToday = Math.max(0, Math.floor(Number(data.exchange_lt_today || 0)));
    const exLtCap = Math.max(1, Math.floor(Number(data.exchange_lt_cap || POND_EXCHANGE_DAILY_LT_HARD_CAP)));
    const exNpToday = Math.max(0, Math.floor(Number(data.exchange_np_today || 0)));
    const exNpCap = Math.max(1, Math.floor(Number(data.exchange_np_cap || POND_EXCHANGE_DAILY_NP_HARD_CAP)));
    const exLtRem = Math.max(0, exLtCap - exLtToday);
    const exNpRem = Math.max(0, exNpCap - exNpToday);

    // 2. Top Status Bar (x=28, y=18, w=1544, h=86)
    drawPill(ctx, 28, 18, WIDTH - 56, 86, 'rgba(8, 16, 30, 0.88)', 'rgba(45, 212, 191, 0.45)', 16, 1.8);

    // Left block: Title + Season + Harvest Bag summary
    drawAutoFitSingleLineText(
      ctx,
      `LINH NGƯ TRÌ • HỒ NUÔI ${unlockedSlots}/${POND_MAX_SLOTS} Ô`,
      48,
      44,
      540,
      { maxFont: 25, minFont: 18, weight: 'bold', align: 'left', color: '#99f6e4' },
    );
    drawAutoFitSingleLineText(
      ctx,
      `${username} • Tiết Khí: ${seasonName} (+15% tốc độ cá cùng mùa)`,
      48,
      78,
      560,
      { maxFont: 15, minFont: 11, weight: '600', align: 'left', color: '#cbd5e1' },
    );

    // Middle pill: Harvest Bag Summary (isolated pond_harvest_json)
    const harvX = 612;
    const harvW = 306;
    drawPill(ctx, harvX, 28, harvW, 66, 'rgba(15, 23, 42, 0.90)', 'rgba(251, 191, 36, 0.45)', 12);
    drawAutoFitSingleLineText(ctx, 'GIỎ THU HOẠCH (/exchange fish)', harvX + harvW / 2, 46, harvW - 20, {
      maxFont: 13,
      minFont: 10,
      weight: 'bold',
      align: 'center',
      color: '#fde68a',
    });
    const harvSub = harvestTotal > 0
      ? `${harvestTotal.toLocaleString('en-US')} con (${harvestShimmer.toLocaleString('en-US')} Ánh Kim)`
      : 'Trống • Bấm Thu Hoạch khi có cá con';
    drawAutoFitSingleLineText(ctx, harvSub, harvX + harvW / 2, 73, harvW - 20, {
      maxFont: 15,
      minFont: 11,
      weight: '600',
      align: 'center',
      color: harvestTotal > 0 ? '#f8fafc' : '#94a3b8',
    });

    // Right block: Daily /exchange fish LT & Ngư Phù Cap Bars
    const capX = 932;
    const capW = WIDTH - 28 - 14 - capX; // 626px
    drawPill(ctx, capX, 28, capW, 66, 'rgba(15, 23, 42, 0.90)', 'rgba(56, 189, 248, 0.42)', 12);

    const barHalfW = (capW - 42) / 2;
    const ltBarX = capX + 14;
    const npBarX = ltBarX + barHalfW + 14;

    drawAutoFitSingleLineText(
      ctx,
      `Trần LT: còn ${exLtRem.toLocaleString('en-US')} (${exLtToday.toLocaleString('en-US')}/${exLtCap.toLocaleString('en-US')})`,
      ltBarX,
      45,
      barHalfW,
      { maxFont: 13, minFont: 10.5, weight: 'bold', align: 'left', color: '#fcd34d' },
    );
    drawProgressBar(ctx, ltBarX, 60, barHalfW, 14, exLtToday / exLtCap, '#f59e0b');

    drawAutoFitSingleLineText(
      ctx,
      `Trần Ngư Phù: còn ${exNpRem} (${exNpToday}/${exNpCap})`,
      npBarX,
      45,
      barHalfW,
      { maxFont: 13, minFont: 10.5, weight: 'bold', align: 'left', color: '#67e8f9' },
    );
    drawProgressBar(ctx, npBarX, 60, barHalfW, 14, exNpToday / exNpCap, '#06b6d4');

    // 3. Preload fish icons for all active slots in parallel
    const slots = Array.isArray(data.slots) ? data.slots : [];
    const slotFishImgs = await Promise.all(
      Array.from({ length: POND_MAX_SLOTS }, (_, idx) => {
        const s = slots[idx];
        if (!s || !s.fish_id || Number(s.broodstock_qty || 0) <= 0) return Promise.resolve(null);
        const fMeta = FISH_BY_ID[s.fish_id];
        return safeLoadImage(fMeta?.file || `fishing/${s.fish_id}.webp`);
      }),
    );

    // 4. 4x2 Grid of 8 Cards
    const GRID_TOP = 120;
    const COL_GAP = 16;
    const ROW_GAP = 16;
    const CARD_W = 374;
    const CARD_H = 370;

    for (let idx = 0; idx < POND_MAX_SLOTS; idx += 1) {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const cx = 28 + col * (CARD_W + COL_GAP);
      const cy = GRID_TOP + row * (CARD_H + ROW_GAP);

      const s = slots[idx] || { slot_index: idx + 1, unlocked: idx < unlockedSlots };
      const slotIndex = idx + 1;
      const isUnlocked = Boolean(s.unlocked ?? (idx < unlockedSlots));
      const isActive = isUnlocked && Boolean(s.fish_id) && Number(s.broodstock_qty || 0) > 0;
      const fishMeta = isActive ? (FISH_BY_ID[s.fish_id] || null) : null;
      const rarityKey = fishMeta?.rarity_key || 'common';
      const rStyle = RARITY_STYLES[rarityKey] || RARITY_STYLES.common;

      const feedRem = Number(s.feed_hours_remaining || 0);
      const starvedH = Number(s.starved_hours || 0);
      const isHungry = isActive && feedRem <= 0;
      const isDecaying = isHungry && starvedH > POND_STARVE_GRACE_HOURS;
      const lastDeath = !isActive ? (s.last_death || null) : null;
      const showDeathBanner = isUnlocked && !isActive && Boolean(s.just_died || lastDeath);

      // Card container
      ctx.save();
      drawRoundRect(ctx, cx, cy, CARD_W, CARD_H, 16);
      const cardGrad = ctx.createLinearGradient(cx, cy, cx, cy + CARD_H);
      if (!isUnlocked) {
        cardGrad.addColorStop(0, 'rgba(15, 23, 42, 0.84)');
        cardGrad.addColorStop(1, 'rgba(9, 13, 24, 0.90)');
      } else if (isDecaying || showDeathBanner) {
        cardGrad.addColorStop(0, 'rgba(55, 16, 26, 0.92)');
        cardGrad.addColorStop(1, 'rgba(18, 10, 18, 0.95)');
      } else if (isHungry) {
        cardGrad.addColorStop(0, 'rgba(48, 28, 16, 0.92)');
        cardGrad.addColorStop(1, 'rgba(15, 18, 30, 0.94)');
      } else if (isActive) {
        cardGrad.addColorStop(0, 'rgba(12, 28, 46, 0.92)');
        cardGrad.addColorStop(1, 'rgba(8, 15, 28, 0.95)');
      } else {
        cardGrad.addColorStop(0, 'rgba(14, 30, 42, 0.86)');
        cardGrad.addColorStop(1, 'rgba(9, 17, 29, 0.92)');
      }
      ctx.fillStyle = cardGrad;
      ctx.fill();

      ctx.strokeStyle = !isUnlocked
        ? 'rgba(100, 116, 139, 0.32)'
        : (isDecaying || showDeathBanner)
          ? 'rgba(248, 113, 113, 0.82)'
          : isHungry
            ? 'rgba(251, 146, 60, 0.72)'
            : isActive
              ? rStyle.accent
              : 'rgba(45, 212, 191, 0.36)';
      ctx.lineWidth = (isDecaying || showDeathBanner || isActive) ? 2 : 1.4;
      ctx.stroke();
      ctx.restore();

      // Card Header Strip
      drawPill(
        ctx,
        cx + 12,
        cy + 12,
        66,
        28,
        isUnlocked ? 'rgba(15, 118, 110, 0.42)' : 'rgba(30, 41, 59, 0.85)',
        isUnlocked ? 'rgba(45, 212, 191, 0.55)' : 'rgba(100, 116, 139, 0.4)',
        8,
      );
      drawAutoFitSingleLineText(ctx, `Ô #${slotIndex}`, cx + 45, cy + 26, 56, {
        maxFont: 14,
        minFont: 11,
        weight: 'bold',
        align: 'center',
        color: isUnlocked ? '#ccfbf1' : '#94a3b8',
      });

      if (!isUnlocked) {
        // State 1: LOCKED
        drawPill(ctx, cx + 216, cy + 12, 146, 28, 'rgba(30, 41, 59, 0.9)', 'rgba(100, 116, 139, 0.4)', 8);
        drawAutoFitSingleLineText(ctx, 'CHƯA MỞ KHÓA', cx + 289, cy + 26, 134, {
          maxFont: 12,
          minFont: 10,
          weight: 'bold',
          align: 'center',
          color: '#94a3b8',
        });

        drawPadlockIcon(ctx, cx + CARD_W / 2, cy + 145, 42, '#64748b');

        const spec = POND_SLOT_UNLOCK_BY_INDEX[slotIndex] || {};
        drawAutoFitSingleLineText(ctx, `Cần Tu Vi Lv.${spec.req_level || 10}+`, cx + CARD_W / 2, cy + 216, CARD_W - 40, {
          maxFont: 18,
          minFont: 13,
          weight: 'bold',
          align: 'center',
          color: '#e2e8f0',
        });

        let costLine = 'Đạt Lv.10 & Câu >= 5 cá (Miễn phí)';
        if (!spec.is_starter_free) {
          const parts = [
            `${Number(spec.cost_lt || 0).toLocaleString('en-US')} LT`,
            `${Number(spec.cost_np || 0)} Ngư Phù`,
          ];
          if (Number(spec.cost_scales || 0) > 0) {
            parts.push(`${spec.cost_scales} Vảy Hải Vương`);
          }
          costLine = parts.join(' • ');
        }
        drawPill(ctx, cx + 22, cy + 248, CARD_W - 44, 48, 'rgba(15, 23, 42, 0.85)', 'rgba(100, 116, 139, 0.35)', 10);
        drawAutoFitSingleLineText(ctx, costLine, cx + CARD_W / 2, cy + 272, CARD_W - 60, {
          maxFont: 14,
          minFont: 10,
          weight: '600',
          align: 'center',
          color: '#cbd5e1',
        });
        continue;
      }

      if (!isActive) {
        // State 2: EMPTY (or JUST DIED / RECENTLY STARVED)
        drawPill(
          ctx,
          cx + 216,
          cy + 12,
          146,
          28,
          showDeathBanner ? 'rgba(153, 27, 27, 0.85)' : 'rgba(15, 118, 110, 0.35)',
          showDeathBanner ? 'rgba(248, 113, 113, 0.85)' : 'rgba(45, 212, 191, 0.45)',
          8,
        );
        drawAutoFitSingleLineText(
          ctx,
          showDeathBanner ? 'ĐÃ CHẾT ĐÓI' : 'Ô TRỐNG',
          cx + 289,
          cy + 26,
          134,
          {
            maxFont: 12,
            minFont: 10,
            weight: 'bold',
            align: 'center',
            color: showDeathBanner ? '#fecaca' : '#99f6e4',
          },
        );

        drawFishBowlEmptyIcon(ctx, cx + CARD_W / 2, cy + 138, showDeathBanner);

        if (showDeathBanner) {
          const deadName = sanitizeText(lastDeath?.fish_name || 'Linh Ngư');
          drawAutoFitSingleLineText(ctx, `Ô ĐÃ CHẾT ĐÓI • ${deadName}`, cx + CARD_W / 2, cy + 198, CARD_W - 32, {
            maxFont: 17,
            minFont: 12,
            weight: 'bold',
            align: 'center',
            color: '#fca5a5',
          });
          drawAutoFitSingleLineText(ctx, 'Thích nghi tụt 0% — Toàn bộ cá trong ô đã mất', cx + CARD_W / 2, cy + 228, CARD_W - 32, {
            maxFont: 13,
            minFont: 10,
            weight: '600',
            align: 'center',
            color: '#fecdd3',
          });
          drawPill(ctx, cx + 28, cy + 262, CARD_W - 56, 44, 'rgba(30, 41, 59, 0.88)', 'rgba(248, 113, 113, 0.4)', 10);
          drawAutoFitSingleLineText(ctx, 'Thả lại 2 cá thường từ /cauca để nuôi mới', cx + CARD_W / 2, cy + 284, CARD_W - 72, {
            maxFont: 13,
            minFont: 10,
            weight: '600',
            align: 'center',
            color: '#e2e8f0',
          });
        } else {
          drawAutoFitSingleLineText(ctx, 'Sẵn Sàng Thả Giống', cx + CARD_W / 2, cy + 206, CARD_W - 40, {
            maxFont: 18,
            minFont: 13,
            weight: 'bold',
            align: 'center',
            color: '#e2e8f0',
          });
          drawPill(ctx, cx + 28, cy + 248, CARD_W - 56, 48, 'rgba(15, 23, 42, 0.85)', 'rgba(45, 212, 191, 0.35)', 10);
          drawAutoFitSingleLineText(ctx, 'Cần 2 con cá thường (trừ Thủy Cung)', cx + CARD_W / 2, cy + 272, CARD_W - 72, {
            maxFont: 13,
            minFont: 10,
            weight: '600',
            align: 'center',
            color: '#99f6e4',
          });
        }
        continue;
      }

      // State 3: ACTIVE BREEDING / HUNGRY / STARVING
      // Header right pills: Rarity + optional +15% Season Match
      const isSeasonMatch = Boolean(s.seasonal_match);
      if (isSeasonMatch) {
        drawPill(ctx, cx + 88, cy + 12, 132, 28, 'rgba(6, 95, 70, 0.85)', 'rgba(52, 211, 153, 0.8)', 8);
        drawAutoFitSingleLineText(ctx, '+15% Đúng Mùa', cx + 154, cy + 26, 120, {
          maxFont: 12,
          minFont: 10,
          weight: 'bold',
          align: 'center',
          color: '#a7f3d0',
        });
      }
      drawPill(ctx, cx + 230, cy + 12, 132, 28, rStyle.bg, rStyle.accent, 8);
      drawAutoFitSingleLineText(ctx, rStyle.label, cx + 296, cy + 26, 120, {
        maxFont: 12,
        minFont: 10,
        weight: 'bold',
        align: 'center',
        color: '#f8fafc',
      });

      // Fish icon portrait (x=cx+14, y=cy+52, size=76)
      const iconBoxX = cx + 14;
      const iconBoxY = cy + 52;
      const iconBoxS = 76;
      drawPill(ctx, iconBoxX, iconBoxY, iconBoxS, iconBoxS, 'rgba(15, 23, 42, 0.88)', rStyle.accent, 14, 1.8);
      const fishImg = slotFishImgs[idx];
      if (fishImg) {
        drawAspectFitImage(ctx, fishImg, iconBoxX + 6, iconBoxY + 6, iconBoxS - 12, iconBoxS - 12);
      }

      // Fish Name + Status line next to icon
      const infoX = iconBoxX + iconBoxS + 12;
      const infoW = CARD_W - (infoX - cx) - 14;
      const fishName = sanitizeText(fishMeta?.name || s.fish_name || s.fish_id);
      drawAutoFitSingleLineText(ctx, fishName, infoX, iconBoxY + 20, infoW, {
        maxFont: 18,
        minFont: 12,
        weight: 'bold',
        align: 'left',
        color: '#f8fafc',
      });

      const feedMeta = s.feed_id ? POND_FEED_BY_ID[s.feed_id] : null;
      const rateFmt = Number(s.effective_rate_per_day || 0).toFixed(2);
      const subMeta = isHungry
        ? `Hết thức ăn • Đã đói ${formatHoursCompact(starvedH)}`
        : `${feedMeta?.short_name || 'Đang nuôi'} • ${rateFmt} con/ngày`;
      drawAutoFitSingleLineText(ctx, subMeta, infoX, iconBoxY + 48, infoW, {
        maxFont: 13,
        minFont: 10,
        weight: '600',
        align: 'left',
        color: isDecaying ? '#fca5a5' : isHungry ? '#fdba74' : '#94a3b8',
      });

      // 8-Dot Population Bar + Text Summary
      const broodQty = Math.min(2, Math.max(0, Math.floor(Number(s.broodstock_qty || 2))));
      const offQty = Math.min(POND_MAX_OFFSPRING_PER_SLOT, Math.max(0, Math.floor(Number(s.offspring_qty || 0))));
      const shimQty = Math.min(offQty, Math.max(0, Math.floor(Number(s.shimmer_offspring_qty || 0))));
      const totalFish = broodQty + offQty;

      drawPopulationDots(ctx, cx + 18, cy + 142, CARD_W - 36, broodQty, offQty, shimQty);

      const popSummary = `Tổng ${totalFish}/8 (${broodQty} Gốc + ${offQty} Đẻ thêm • ${shimQty} Ánh Kim)`;
      drawAutoFitSingleLineText(ctx, popSummary, cx + CARD_W / 2, cy + 180, CARD_W - 28, {
        maxFont: 13.5,
        minFont: 10.5,
        weight: 'bold',
        align: 'center',
        color: shimQty > 0 ? '#fde68a' : '#e2e8f0',
      });

      // Acclimation Bar (Thích Nghi)
      const acclimPct = Math.max(0, Math.min(100, Number(s.acclimation_pct ?? 40)));
      const acclimColor = acclimPct >= 99.5 ? '#10b981' : acclimPct >= 70 ? '#38bdf8' : acclimPct >= 40 ? '#f59e0b' : '#ef4444';
      drawAutoFitSingleLineText(ctx, 'Thích Nghi', cx + 16, cy + 206, 140, {
        maxFont: 13,
        minFont: 10,
        weight: '600',
        align: 'left',
        color: '#cbd5e1',
      });
      drawAutoFitSingleLineText(ctx, `${Math.round(acclimPct)}%`, cx + CARD_W - 16, cy + 206, 80, {
        maxFont: 13,
        minFont: 10,
        weight: 'bold',
        align: 'right',
        color: acclimColor,
      });
      drawProgressBar(ctx, cx + 16, cy + 219, CARD_W - 32, 12, acclimPct / 100, acclimColor);

      // Feed / Starvation Bar
      if (feedRem > 0) {
        const feedShort = feedMeta?.short_name || 'Thức Ăn';
        drawAutoFitSingleLineText(ctx, `Thức ăn: ${feedShort}`, cx + 16, cy + 251, 215, {
          maxFont: 13,
          minFont: 10,
          weight: '600',
          align: 'left',
          color: '#cbd5e1',
        });
        drawAutoFitSingleLineText(
          ctx,
          `${formatHoursCompact(feedRem)}/${POND_MAX_FEED_HOURS_PER_SLOT}h`,
          cx + CARD_W - 16,
          cy + 251,
          110,
          { maxFont: 13, minFont: 10, weight: 'bold', align: 'right', color: '#5eead4' },
        );
        drawProgressBar(ctx, cx + 16, cy + 264, CARD_W - 32, 12, feedRem / POND_MAX_FEED_HOURS_PER_SLOT, '#14b8a6');
      } else {
        const starveLabel = isDecaying
          ? `BỎ ĐÓI ${formatHoursCompact(starvedH)} (-25%/ngày!)`
          : `BỎ ĐÓI ${formatHoursCompact(starvedH)} (Ân hạn 48h)`;
        drawPill(
          ctx,
          cx + 16,
          cy + 242,
          CARD_W - 32,
          36,
          isDecaying ? 'rgba(153, 27, 27, 0.85)' : 'rgba(154, 52, 18, 0.72)',
          isDecaying ? 'rgba(248, 113, 113, 0.85)' : 'rgba(251, 146, 60, 0.72)',
          9,
        );
        drawAutoFitSingleLineText(ctx, starveLabel, cx + CARD_W / 2, cy + 260, CARD_W - 48, {
          maxFont: 13,
          minFont: 10,
          weight: 'bold',
          align: 'center',
          color: isDecaying ? '#fecaca' : '#fed7aa',
        });
      }

      // Bottom Footer: Next Offspring Countdown
      const footerBg = offQty >= POND_MAX_OFFSPRING_PER_SLOT
        ? 'rgba(6, 78, 59, 0.78)'
        : isDecaying
          ? 'rgba(127, 29, 29, 0.65)'
          : 'rgba(15, 23, 42, 0.85)';
      const footerStroke = offQty >= POND_MAX_OFFSPRING_PER_SLOT
        ? 'rgba(52, 211, 153, 0.65)'
        : 'rgba(148, 163, 184, 0.25)';
      drawPill(ctx, cx + 14, cy + 298, CARD_W - 28, 52, footerBg, footerStroke, 10);

      const countdownStr = truncateText(ctx, formatNextOffspringCountdown(s), CARD_W - 48);
      drawAutoFitSingleLineText(ctx, countdownStr, cx + CARD_W / 2, cy + 324, CARD_W - 44, {
        maxFont: 14,
        minFont: 11,
        weight: 'bold',
        align: 'center',
        color: offQty >= POND_MAX_OFFSPRING_PER_SLOT ? '#a7f3d0' : isHungry ? '#fdba74' : '#e0f2fe',
      });
    }

    return encodeCanvas(canvas, 'webp', Number(opts.webpQuality) || 90);
  });
}
