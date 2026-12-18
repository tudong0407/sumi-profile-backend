/**
 * src/canvas/wikiRenderer.js
 * Kết xuất 3 loại ảnh (1500 x 750 px mặc định, 1.5x High-DPI trên gốc 1000x500) cho hệ thống /wiki:
 * 1. Sơ đồ Vòng Xoay Tương Khắc Ngũ Hành & Tứ Đại Dị Tố Đặc Thù
 * 2. Thẻ Chi Tiết Trang Bị Loadout (kèm Chủ Sở Hữu hiện tại cho 9 món Thần Thoại Độc Nhất)
 * 3. Thẻ Chi Tiết Linh Thú Tiên Giới
 */

import * as drawUtils from './drawUtils.js';
import {
  loadImageSafe,
  drawRoundRect,
  truncateText,
  wrapTextLines,
  drawPetal,
  drawStarSparkle,
  resolveHonNguyenPalette,
  fillSilkyVelvetSurface,
  drawHonNguyenPetFrame,
  resolveCuuCucStage,
  getCuuCucStageVisualStyle,
  sanitizeText,
  loadBadgeImage,
  drawIconText,
  drawAutoFitSingleLineText,
  drawElementalPetBorderFX,
  drawHonNguyenPortraitCrest,
  resolveAssetPath,
  resolveEquipItemAsset,
  resolvePetSplashAsset,
  sharpenCanvas,
  encodeCanvas,
  createConfiguredCanvas,
  extractCanvasOverrides,
  withCanvasRenderSlot,
  FONT_FAMILY,
} from './drawUtils.js';
import {
  ALL_PET_EVOLUTIONS,
  FUYUMI_SUPREME_EVOLUTION,
  upgradeHonNguyenUltimateDef,
  SIGNATURE_OFF_OWNER_LABEL,
  normalizeSignatureStage,
  normalizeSignatureRefine,
  getSignatureRelicAssetPath,
  getSignatureRelicUltimateForStage,
  getSignatureRelicGenesisForStage,
} from '../data/catalog.js';
import { getGenesisSkillMeta } from '../services/battleEngine/genesisEngine.js';

function normalizeGenesisBoxMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || raw.skillName || raw.title || '').trim();
  const desc = String(raw.desc || raw.description || '').trim();
  if (!name && !desc) return null;
  return { name: name || 'Thần Kỹ Sáng Thế', desc };
}

function drawGenesisDivineBox(ctx, { x, y, w, h, genesis }) {
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, 12);
  const genBg = ctx.createLinearGradient(x, y, x + w, y + h);
  genBg.addColorStop(0, 'rgba(127, 29, 29, 0.58)');
  genBg.addColorStop(0.52, 'rgba(120, 53, 15, 0.48)');
  genBg.addColorStop(1, 'rgba(76, 5, 25, 0.62)');
  ctx.fillStyle = genBg;
  ctx.fill();

  const genBorder = ctx.createLinearGradient(x, y, x + w, y + h);
  genBorder.addColorStop(0, '#f59e0b');
  genBorder.addColorStop(0.5, '#fb7185');
  genBorder.addColorStop(1, '#fde047');
  ctx.strokeStyle = genBorder;
  ctx.lineWidth = 1.8;
  ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Inner primordial gold hairline accent at top
  ctx.beginPath();
  ctx.moveTo(x + 14, y + 1.5);
  ctx.lineTo(x + w - 14, y + 1.5);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `bold 10.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('THẦN KỸ SÁNG THẾ (GENESIS DIVINE)', x + 16, y + 8);

  ctx.font = `bold 14px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fef08a';
  ctx.shadowColor = 'rgba(244, 63, 94, 0.45)';
  ctx.shadowBlur = 6;
  ctx.fillText(truncateText(ctx, genesis.name || 'Thần Kỹ Sáng Thế', w - 32), x + 16, y + 23);
  ctx.shadowBlur = 0;

  ctx.font = `11.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fffbeb';
  const genMaxLines = h >= 96 ? 4 : 3;
  const genLineStep = h >= 104 ? 14.2 : 13.5;
  const genLines = wrapTextLines(ctx, genesis.desc || '', w - 32, genMaxLines);
  genLines.forEach((line, li) => {
    ctx.fillText(line, x + 16, y + 42 + li * genLineStep);
  });
  ctx.restore();
}

const drawImageCrispSafe = drawUtils.drawImageCrisp
  || ((c, img, x, y, w, h) => c.drawImage(img, x, y, w, h));

const LOGICAL_W = 1000;
const LOGICAL_H = 500;

export const RARITY_STYLES = {
  common: {
    label: 'PHÀM PHẨM',
    primary: '#94a3b8',
    secondary: '#cbd5e1',
    glow: 'rgba(148, 163, 184, 0.45)',
    bgTint: 'rgba(51, 65, 85, 0.35)',
    badgeBg: 'rgba(51, 65, 85, 0.85)',
  },
  rare: {
    label: 'LINH PHẨM',
    primary: '#38bdf8',
    secondary: '#60a5fa',
    glow: 'rgba(56, 189, 248, 0.55)',
    bgTint: 'rgba(30, 58, 138, 0.32)',
    badgeBg: 'rgba(29, 78, 216, 0.85)',
  },
  epic: {
    label: 'TIÊN PHẨM',
    primary: '#c084fc',
    secondary: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.62)',
    bgTint: 'rgba(88, 28, 135, 0.34)',
    badgeBg: 'rgba(126, 34, 206, 0.88)',
  },
  mythic: {
    label: 'THẦN THOẠI',
    primary: '#fbbf24',
    secondary: '#f43f5e',
    glow: 'rgba(244, 63, 94, 0.68)',
    bgTint: 'rgba(159, 18, 57, 0.30)',
    badgeBg: 'rgba(190, 18, 60, 0.90)',
  },
  unique_supreme: {
    label: 'TỐI THƯỢNG',
    primary: '#fb7185',
    secondary: '#fbbf24',
    glow: 'rgba(225, 29, 72, 0.72)',
    bgTint: 'rgba(190, 18, 60, 0.34)',
    badgeBg: 'rgba(225, 29, 72, 0.92)',
  },
  evolved_supreme: {
    label: 'TỐI THƯỢNG CHÂN THẦN',
    primary: '#fda4af',
    secondary: '#fde047',
    glow: 'rgba(244, 63, 94, 0.78)',
    bgTint: 'rgba(190, 24, 93, 0.36)',
    badgeBg: 'rgba(190, 24, 93, 0.94)',
  },
  hon_nguyen: {
    label: 'TỐI THƯỢNG HỒN NGUYÊN',
    primary: '#E8C988',
    secondary: '#FBF3DF',
    glow: 'rgba(232, 201, 136, 0.50)',
    bgTint: 'rgba(232, 201, 136, 0.24)',
    badgeBg: '#30253A',
  },
  cuu_cuc: {
    label: 'CỨU CỰC CHUYÊN VŨ',
    primary: '#D8B778',
    secondary: '#F3DFB6',
    glow: 'rgba(232, 201, 136, 0.48)',
    bgTint: 'rgba(232, 201, 136, 0.22)',
    badgeBg: '#271F30',
  },
  cuu_cuc_s1: {
    label: 'CỨU CỰC CHUYÊN VŨ',
    primary: '#D8B778',
    secondary: '#A38148',
    glow: 'rgba(232, 201, 136, 0.46)',
    bgTint: 'rgba(232, 201, 136, 0.20)',
    badgeBg: '#271F30',
  },
  cuu_cuc_s2: {
    label: 'CỨU CỰC CHUYÊN VŨ',
    primary: '#EFE5CE',
    secondary: '#C89D54',
    glow: 'rgba(232, 201, 136, 0.50)',
    bgTint: 'rgba(232, 201, 136, 0.24)',
    badgeBg: '#30253A',
  },
  cuu_cuc_s3: {
    label: 'CỨU CỰC CHUYÊN VŨ',
    primary: '#FBF3DF',
    secondary: '#E8C988',
    glow: 'rgba(232, 201, 136, 0.55)',
    bgTint: 'rgba(232, 201, 136, 0.26)',
    badgeBg: '#30253A',
  },
  supreme: {
    label: 'TỐI THƯỢNG THẦN THOẠI',
    primary: '#ec4899',
    secondary: '#fbbf24',
    glow: 'rgba(236, 72, 153, 0.78)',
    bgTint: 'rgba(190, 24, 93, 0.34)',
    badgeBg: 'rgba(190, 24, 93, 0.92)',
  },
};

export const ELEMENT_COLORS = {
  Kim: { color: '#fbbf24', dark: '#78350f', icon: '⚔️' },
  Mộc: { color: '#4ade80', dark: '#14532d', icon: '🌿' },
  Thổ: { color: '#d97706', dark: '#451a03', icon: '🪨' },
  Thủy: { color: '#38bdf8', dark: '#0c4a6e', icon: '💧' },
  Hỏa: { color: '#f87171', dark: '#7f1d1d', icon: '🔥' },
  Lôi: { color: '#facc15', dark: '#713f12', icon: '⚡' },
  Ám: { color: '#a855f7', dark: '#3b0764', icon: '🌙' },
  Quang: { color: '#fef08a', dark: '#713f12', icon: '✨' },
  'Hỗn Độn': { color: '#f472b6', dark: '#831843', icon: '🌌' },
  'Hư Không': { color: '#c084fc', dark: '#4c1d95', icon: '🌌' },
  'Không Gian': { color: '#818cf8', dark: '#312e81', icon: '⏳' },
  'Luân Hồi': { color: '#fb7185', dark: '#881337', icon: '🔄' },
};

function drawCelestialBackground(ctx, accentColor = 'rgba(236, 72, 153, 0.20)', logicalW = LOGICAL_W, logicalH = LOGICAL_H) {
  const bg = ctx.createLinearGradient(0, 0, logicalW, logicalH);
  bg.addColorStop(0, '#090714');
  bg.addColorStop(0.5, '#150d29');
  bg.addColorStop(1, '#0b0717');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Tinh vân mềm
  const n1 = ctx.createRadialGradient(220, Math.round(logicalH * 0.36), 20, 220, Math.round(logicalH * 0.36), 340);
  n1.addColorStop(0, accentColor);
  n1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = n1;
  ctx.fillRect(0, 0, logicalW, logicalH);

  const n2 = ctx.createRadialGradient(820, Math.round(logicalH * 0.68), 20, 820, Math.round(logicalH * 0.68), 320);
  n2.addColorStop(0, 'rgba(99, 102, 241, 0.16)');
  n2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = n2;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Sao nhỏ
  const stars = [
    [60, 42, 1.4], [190, 28, 1.8], [410, 46, 1.3], [640, 32, 1.9], [890, 52, 1.6],
    [950, 180, 1.5], [84, logicalH - 60, 1.7], [510, logicalH - 32, 1.4], [912, logicalH - 65, 1.8],
  ];
  for (const [sx, sy, sr] of stars) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();
  }

  // Cánh hoa đào nhẹ
  drawPetal(ctx, 48, 86, 10, 0.5, 0.35);
  drawPetal(ctx, 945, 76, 11, -0.7, 0.35);
  drawPetal(ctx, 930, logicalH - 70, 12, 1.2, 0.30);

  // Khung viền ngoài chuẩn
  ctx.save();
  drawRoundRect(ctx, 14, 14, logicalW - 28, logicalH - 28, 20);
  const borderGrad = ctx.createLinearGradient(14, 14, logicalW - 14, logicalH - 14);
  borderGrad.addColorStop(0, 'rgba(244, 114, 182, 0.55)');
  borderGrad.addColorStop(0.5, 'rgba(251, 191, 36, 0.48)');
  borderGrad.addColorStop(1, 'rgba(168, 85, 247, 0.50)');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();
}

function drawCurvedArrow(ctx, x1, y1, x2, y2, cx, cy, color = '#fbbf24') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  // Mũi tên ở điểm cuối (tiếp tuyến từ control point (cx, cy) -> (x2, y2))
  const angle = Math.atan2(y2 - cy, x2 - cx);
  const headLen = 11;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 1. Render Sơ Đồ Vòng Xoay Tương Khắc Ngũ Hành & Tứ Đại Dị Tố Đặc Thù (1500 x 750 px mặc định)
 */
export async function renderElementalChart(options = {}) {
  return withCanvasRenderSlot(async () => {
    const canvasOverrides = extractCanvasOverrides(options, { honorScale: true });
    const { canvas, ctx, dims } = createConfiguredCanvas(LOGICAL_W, LOGICAL_H, 'wiki_cards', canvasOverrides);

  const [
    kiemImg, huyenImg, tranImg, minhImg, thanhImg, honDonImg, senseImg, realmImg,
  ] = await Promise.all([
    loadImageSafe('domains/domain_unique_1.png', 2000, null),
    loadImageSafe('domains/domain_unique_2.png', 2000, null),
    loadImageSafe('domains/domain_unique_3.png', 2000, null),
    loadImageSafe('domains/domain_unique_4.png', 2000, null),
    loadImageSafe('domains/domain_unique_5.png', 2000, null),
    loadImageSafe('domains/domain_fuyumi_cuu_vi_hong_mong.png', 2000, null),
    loadImageSafe('domains/sense_unique_1.png', 2000, null),
    loadImageSafe('domains/realm_unique_1.png', 2000, null),
  ]);

  drawCelestialBackground(ctx, 'rgba(244, 114, 182, 0.18)');

  // Header
  ctx.save();
  ctx.font = `bold 20px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(244, 114, 182, 0.55)';
  ctx.shadowBlur = 10;
  ctx.fillText('VÒNG XOAY TƯƠNG KHẮC NGŨ HÀNH LINH THÚ & NGŨ ĐẠI LINH VỰC', LOGICAL_W / 2, 26);
  ctx.shadowBlur = 0;

  ctx.font = `11.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('Ma trận khắc chế 9 nguyên tố Linh Thú • Vòng xoay 5 Hệ Linh Vực (Hiệp 2+) • Thần Thức & Thần Cảnh', LOGICAL_W / 2, 54);
  ctx.restore();

  function drawChartArrow(x1, y1, x2, y2, cx, cy, color = '#fbbf24') {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - cy, x2 - cx);
    const headLen = 9.5;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const panelY = 82;
  const panelH = 380;
  const colW = 304;
  const orbitR = 96;
  const nodeR = 29;

  // ============================================================================
  // CỘT 1: VÒNG XOAY NGŨ HÀNH LINH THÚ (x = 28, w = 304)
  // ============================================================================
  const col1X = 28;
  ctx.save();
  drawRoundRect(ctx, col1X, panelY, colW, panelH, 16);
  ctx.fillStyle = 'rgba(18, 14, 34, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = `bold 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fde047';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('1. NGŨ HÀNH LINH THÚ', col1X + colW / 2, panelY + 14);

  const c1X = col1X + colW / 2;
  const c1Y = panelY + 188;
  ctx.beginPath();
  ctx.arc(c1X, c1Y, orbitR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 5]);
  ctx.stroke();
  ctx.setLineDash([]);

  const petCycle = [
    { name: 'KIM', sub: 'METAL', color: '#fbbf24', bg: '#451a03' },
    { name: 'MỘC', sub: 'WOOD', color: '#4ade80', bg: '#052e16' },
    { name: 'THỔ', sub: 'EARTH', color: '#f59e0b', bg: '#431407' },
    { name: 'THỦY', sub: 'WATER', color: '#38bdf8', bg: '#082f49' },
    { name: 'HỎA', sub: 'FIRE', color: '#f87171', bg: '#450a0a' },
  ].map((el, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return { ...el, angle, x: c1X + orbitR * Math.cos(angle), y: c1Y + orbitR * Math.sin(angle) };
  });

  for (let i = 0; i < petCycle.length; i += 1) {
    const a = petCycle[i];
    const b = petCycle[(i + 1) % petCycle.length];
    const midAngle = a.angle + Math.PI / 5;
    const cx = c1X + (orbitR + 20) * Math.cos(midAngle);
    const cy = c1Y + (orbitR + 20) * Math.sin(midAngle);
    const sAng = Math.atan2(cy - a.y, cx - a.x);
    const eAng = Math.atan2(cy - b.y, cx - b.x);
    drawChartArrow(
      a.x + (nodeR + 5) * Math.cos(sAng),
      a.y + (nodeR + 5) * Math.sin(sAng),
      b.x + (nodeR + 7) * Math.cos(eAng),
      b.y + (nodeR + 7) * Math.sin(eAng),
      cx, cy, a.color,
    );
  }

  drawRoundRect(ctx, c1X - 52, c1Y - 23, 104, 46, 10);
  ctx.fillStyle = 'rgba(15, 11, 28, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 10px ${FONT_FAMILY}`;
  ctx.fillStyle = '#4ade80';
  ctx.fillText('Khắc: +30% DMG', c1X, c1Y - 8);
  ctx.fillStyle = '#fb7185';
  ctx.fillText('Bị khắc: -20%', c1X, c1Y + 9);

  for (const p of petCycle) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, nodeR, 0, Math.PI * 2);
    const orbGrad = ctx.createRadialGradient(p.x - 6, p.y - 6, 3, p.x, p.y, nodeR);
    orbGrad.addColorStop(0, p.bg);
    orbGrad.addColorStop(1, '#090714');
    ctx.fillStyle = orbGrad;
    ctx.fill();

    ctx.strokeStyle = p.color;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 13px ${FONT_FAMILY}`;
    ctx.fillStyle = p.color;
    ctx.fillText(p.name, p.x, p.y - 5);

    ctx.font = `8.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(p.sub, p.x, p.y + 10);
    ctx.restore();
  }

  drawRoundRect(ctx, col1X + 14, panelY + 324, colW - 28, 42, 9);
  ctx.fillStyle = 'rgba(15, 11, 28, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = `bold 10.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fde047';
  ctx.fillText('Kim → Mộc → Thổ → Thủy → Hỏa → Kim', c1X, panelY + 345);
  ctx.restore();

  // ============================================================================
  // CỘT 2: VÒNG XOAY NGŨ ĐẠI LINH VỰC (x = 348, w = 304) — ICON PNG TRỰC QUAN
  // ============================================================================
  const col2X = 348;
  ctx.save();
  drawRoundRect(ctx, col2X, panelY, colW, panelH, 16);
  ctx.fillStyle = 'rgba(18, 14, 34, 0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.52)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `bold 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#f472b6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('2. NGŨ ĐẠI LINH VỰC (HIỆP 2+)', col2X + colW / 2, panelY + 14);

  const c2X = col2X + colW / 2;
  const c2Y = panelY + 184;
  ctx.beginPath();
  ctx.arc(c2X, c2Y, orbitR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.16)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 5]);
  ctx.stroke();
  ctx.setLineDash([]);

  const domCycle = [
    { name: 'KIẾM VỰC', color: '#fbbf24', img: kiemImg },
    { name: 'HUYỄN VỰC', color: '#e879f9', img: huyenImg },
    { name: 'TRẬN VỰC', color: '#4ade80', img: tranImg },
    { name: 'MINH VỰC', color: '#818cf8', img: minhImg },
    { name: 'THÁNH VỰC', color: '#38bdf8', img: thanhImg },
  ].map((el, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return { ...el, angle, x: c2X + orbitR * Math.cos(angle), y: c2Y + orbitR * Math.sin(angle) };
  });

  for (let i = 0; i < domCycle.length; i += 1) {
    const a = domCycle[i];
    const b = domCycle[(i + 1) % domCycle.length];
    const midAngle = a.angle + Math.PI / 5;
    const cx = c2X + (orbitR + 20) * Math.cos(midAngle);
    const cy = c2Y + (orbitR + 20) * Math.sin(midAngle);
    const sAng = Math.atan2(cy - a.y, cx - a.x);
    const eAng = Math.atan2(cy - b.y, cx - b.x);
    drawChartArrow(
      a.x + (nodeR + 5) * Math.cos(sAng),
      a.y + (nodeR + 5) * Math.sin(sAng),
      b.x + (nodeR + 7) * Math.cos(eAng),
      b.y + (nodeR + 7) * Math.sin(eAng),
      cx, cy, a.color,
    );
  }

  drawRoundRect(ctx, c2X - 54, c2Y - 23, 108, 46, 10);
  ctx.fillStyle = 'rgba(15, 11, 28, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 10px ${FONT_FAMILY}`;
  ctx.fillStyle = '#4ade80';
  ctx.fillText('Khắc: -1 Mạch', c2X, c2Y - 8);
  ctx.fillStyle = '#fb7185';
  ctx.fillText('Bị khắc: -2 Mạch', c2X, c2Y + 9);

  for (const d of domCycle) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(d.x, d.y, nodeR - 2, 0, Math.PI * 2);
    ctx.fillStyle = '#090714';
    ctx.fill();
    ctx.clip();
    if (d.img) {
      ctx.drawImage(d.img, d.x - (nodeR - 2), d.y - (nodeR - 2), (nodeR - 2) * 2, (nodeR - 2) * 2);
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(d.x, d.y, nodeR - 2, 0, Math.PI * 2);
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = d.color;
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.restore();

    ctx.font = `bold 8.5px ${FONT_FAMILY}`;
    const lw = ctx.measureText(d.name).width + 10;
    drawRoundRect(ctx, d.x - lw / 2, d.y + 18, lw, 15, 5);
    ctx.fillStyle = 'rgba(12, 9, 24, 0.94)';
    ctx.fill();
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(d.name, d.x, d.y + 25.5);
  }

  const b2Y = panelY + 324;
  drawRoundRect(ctx, col2X + 14, b2Y, colW - 28, 42, 9);
  ctx.fillStyle = 'rgba(15, 11, 28, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(244, 114, 182, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (honDonImg) {
    ctx.save();
    drawRoundRect(ctx, col2X + 20, b2Y + 6, 30, 30, 6);
    ctx.clip();
    ctx.drawImage(honDonImg, col2X + 20, b2Y + 6, 30, 30);
    ctx.restore();
  }
  drawAutoFitSingleLineText(ctx, 'Kiếm → Huyễn → Trận → Minh → Thánh', col2X + 56, b2Y + 14, colW - 76, {
    maxFont: 9.8, minFont: 7.5, weight: 'bold', align: 'left', color: '#fbcfe8',
  });
  drawAutoFitSingleLineText(ctx, 'Vực Thần Thoại: Xuyên Kháng 56%–60% Debuff', col2X + 56, b2Y + 29, colW - 76, {
    maxFont: 8.8, minFont: 7.0, weight: 'bold', align: 'left', color: '#fde047',
  });
  ctx.restore();

  // ============================================================================
  // CỘT 3: TỨ ĐẠI DỊ TỐ ĐẶC THÙ & THẦN THỨC / THẦN CẢNH (x = 668, w = 304)
  // ============================================================================
  const col3X = 668;
  ctx.save();
  drawRoundRect(ctx, col3X, panelY, colW, panelH, 16);
  ctx.fillStyle = 'rgba(18, 14, 34, 0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(168, 85, 247, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = `bold 13px ${FONT_FAMILY}`;
  ctx.fillStyle = '#e879f9';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('3. DỊ TỐ & THẦN THỨC / CẢNH', col3X + colW / 2, panelY + 14);

  const specials = [
    {
      title: 'HỆ LÔI (THUNDER)',
      badge: '+30% vs Thủy/Kim',
      badgeColor: '#facc15',
      border: 'rgba(250, 204, 21, 0.55)',
      bg: 'rgba(113, 63, 18, 0.25)',
      lines: [
        '• Khắc chế mạnh Hệ Thủy & Hệ Kim (+30% DMG).',
        '• Thủy / Kim đánh Lôi bị giảm -20% sát thương.',
      ],
    },
    {
      title: 'ÁM ↔ QUANG',
      badge: '+25% Lưỡng Cực',
      badgeColor: '#c084fc',
      border: 'rgba(192, 132, 252, 0.55)',
      bg: 'rgba(88, 28, 135, 0.26)',
      lines: [
        '• Hai hệ đối lập tương sát trực tiếp lẫn nhau.',
        '• Gây thêm +25% sát thương hai chiều (×1.25).',
      ],
    },
    {
      title: 'HỖN ĐỘN & HƯ KHÔNG',
      badge: 'Ngoài Ngũ Hành',
      badgeColor: '#f472b6',
      border: 'rgba(244, 114, 182, 0.65)',
      bg: 'rgba(157, 23, 77, 0.28)',
      lines: [
        '• Đứng ngoài vòng khắc chế — không bị hệ nào khắc.',
        '• +20% sát thương chuẩn xuyên giáp • -15% ST nhận.',
      ],
    },
  ];

  const cardX = col3X + 14;
  const cardW = colW - 28;
  const cardH = 74;
  specials.forEach((sp, idx) => {
    const cy = panelY + 42 + idx * (cardH + 8);
    drawRoundRect(ctx, cardX, cy, cardW, cardH, 10);
    ctx.fillStyle = sp.bg;
    ctx.fill();
    ctx.strokeStyle = sp.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.font = `bold 11.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(sp.title, cardX + 10, cy + 18);

    ctx.font = `bold 8.8px ${FONT_FAMILY}`;
    const bw = ctx.measureText(sp.badge).width + 12;
    const bx = cardX + cardW - bw - 8;
    drawRoundRect(ctx, bx, cy + 8, bw, 18, 5);
    ctx.fillStyle = 'rgba(15, 12, 28, 0.88)';
    ctx.fill();
    ctx.strokeStyle = sp.badgeColor;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = sp.badgeColor;
    ctx.textAlign = 'center';
    ctx.fillText(sp.badge, bx + bw / 2, cy + 17);

    ctx.textAlign = 'left';
    ctx.font = `9.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(truncateText(ctx, sp.lines[0], cardW - 20), cardX + 10, cy + 40);
    ctx.fillText(truncateText(ctx, sp.lines[1], cardW - 20), cardX + 10, cy + 57);
  });

  // Thẻ 4: Thần Thức & Thần Cảnh kèm icon PNG
  const scY = panelY + 42 + 3 * (cardH + 8);
  const scH = 78;
  drawRoundRect(ctx, cardX, scY, cardW, scH, 10);
  ctx.fillStyle = 'rgba(30, 58, 138, 0.28)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  if (senseImg) {
    ctx.save();
    drawRoundRect(ctx, cardX + 10, scY + 9, 26, 26, 5);
    ctx.clip();
    ctx.drawImage(senseImg, cardX + 10, scY + 9, 26, 26);
    ctx.restore();
  }
  if (realmImg) {
    ctx.save();
    drawRoundRect(ctx, cardX + 10, scY + 43, 26, 26, 5);
    ctx.clip();
    ctx.drawImage(realmImg, cardX + 10, scY + 43, 26, 26);
    ctx.restore();
  }

  drawAutoFitSingleLineText(ctx, 'THẦN THỨC (+1..+6 Linh Mạch)', cardX + 42, scY + 15, cardW - 50, {
    maxFont: 10.2, minFont: 8.0, weight: 'bold', align: 'left', color: '#38bdf8',
  });
  drawAutoFitSingleLineText(ctx, 'Tăng trần Linh Mạch, Buff sân nhà & Kháng khắc hệ', cardX + 42, scY + 29, cardW - 50, {
    maxFont: 9.0, minFont: 7.2, align: 'left', color: '#e2e8f0',
  });

  drawAutoFitSingleLineText(ctx, 'THẦN CẢNH (+8%..+28% Áp Chế)', cardX + 42, scY + 49, cardW - 50, {
    maxFont: 10.2, minFont: 8.0, weight: 'bold', align: 'left', color: '#fb7185',
  });
  drawAutoFitSingleLineText(ctx, 'Tăng độ sâu Debuff & cắt trần HP / Khiên / Hồi máu', cardX + 42, scY + 63, cardW - 50, {
    maxFont: 9.0, minFont: 7.2, align: 'left', color: '#e2e8f0',
  });
  ctx.restore();

    if (dims.shouldSharpen && Math.min(dims.effScaleX || 1, dims.effScaleY || 1) < 1.35) {
      sharpenCanvas(canvas, 0.06);
    }
    return encodeCanvas(canvas, options.format || 'png', options.webpQuality ?? dims.webpQuality);
  });
}

/**
 * 2. Render Thẻ Chi Tiết Pháp Bảo Loadout (1500 x 750 px mặc định)
 */
export async function renderWikiItemCard(itemData, options = {}) {
  return withCanvasRenderSlot(async () => {
    const isSigItem = Boolean(itemData.is_signature || itemData.is_signature_domain || resolveCuuCucStage(itemData) > 0);
    const sigStage = isSigItem ? normalizeSignatureStage(itemData.signature_stage ?? itemData.stage ?? (itemData.requested_form === 's3' ? 3 : itemData.requested_form === 's2' ? 2 : 1)) : 0;
    const hasSigRefine = isSigItem && itemData.signature_refine !== undefined && itemData.signature_refine !== null;
    const sigRefine = hasSigRefine ? normalizeSignatureRefine(itemData.signature_refine) : 1;
    const sigUlt = isSigItem && sigStage >= 2 ? getSignatureRelicUltimateForStage(itemData.item_id, sigStage, false) : null;
    const sigGen = isSigItem && sigStage >= 3 ? getSignatureRelicGenesisForStage(itemData.item_id, sigStage, false) : null;

    const evoHaxSkill = itemData.evo_hax_skill
      || (itemData.is_evolved ? itemData.evo_data?.hax_skill : null)
      || (sigUlt ? sigUlt.name : null)
      || null;
    const evoHaxDesc = itemData.evo_hax_description
      || (itemData.is_evolved ? itemData.evo_data?.hax_description : null)
      || (sigUlt ? sigUlt.description : '')
      || '';
    const baseHaxSkill = itemData.base_hax_skill || itemData.hax_skill || null;
    const baseHaxDesc = itemData.base_hax_description || itemData.hax_description || 'Cường hóa trực tiếp chỉ số chiến đấu cho Linh Thú xuất trận.';
    const hasEvoBox = Boolean(evoHaxSkill);
    const cardGenesis = normalizeGenesisBoxMeta(itemData.genesis || sigGen);
    const cardLogicalH = cardGenesis
      ? (hasEvoBox
        ? (itemData.is_unique ? 614 : 552)
        : (itemData.is_unique ? 566 : 504))
      : LOGICAL_H;

    const canvasOverrides = extractCanvasOverrides(options, { honorScale: true });
    const { canvas, ctx, dims } = createConfiguredCanvas(LOGICAL_W, cardLogicalH, 'wiki_cards', canvasOverrides);

  const rarityKeyForStyle = isSigItem
    ? `cuu_cuc_s${sigStage}`
    : (itemData.display_rarity_key || itemData.rarity_key);
  const sigPal = isSigItem ? resolveHonNguyenPalette(itemData) : null;
  const sigVisualStyle = isSigItem ? getCuuCucStageVisualStyle(sigStage, sigPal) : null;
  const baseRarityStyle = RARITY_STYLES[rarityKeyForStyle] || RARITY_STYLES.common;
  const rarityStyle = sigVisualStyle
    ? {
      label: sigVisualStyle.label,
      primary: sigVisualStyle.primary,
      secondary: sigVisualStyle.secondary,
      glow: sigVisualStyle.glow,
      bgTint: sigVisualStyle.bgTint,
      badgeBg: sigVisualStyle.badgeBg,
    }
    : baseRarityStyle;
  const elemMeta = ELEMENT_COLORS[itemData.element] || { color: '#94a3b8', icon: '' };
  const sigStagePath = isSigItem ? getSignatureRelicAssetPath(itemData.item_id, sigStage) : null;
  const resolvedItemImgPath = itemData.asset_path && resolveAssetPath(itemData.asset_path)
    ? itemData.asset_path
    : (sigStagePath && resolveAssetPath(sigStagePath)
      ? sigStagePath
      : (itemData.file && resolveAssetPath(itemData.file) ? itemData.file : `items/${itemData.item_id}.png`));
  const itemImg = await loadImageSafe(resolvedItemImgPath, 2500, resolveEquipItemAsset(itemData));

  drawCelestialBackground(ctx, rarityStyle.bgTint, LOGICAL_W, cardLogicalH);

  // ============================================================================
  // BÊN TRÁI: BỆ TRƯNG BÀY PHÁP BẢO (SHOWCASE PEDESTAL)
  // ============================================================================
  const leftX = 42;
  const leftY = 42;
  const leftW = 340;
  const leftH = cardLogicalH - 84;

  ctx.save();
  if (sigVisualStyle && sigPal) {
    fillSilkyVelvetSurface(ctx, leftX, leftY, leftW, leftH, 18, sigStage, sigPal);
    drawRoundRect(ctx, leftX, leftY, leftW, leftH, 18);
    const pedBorder = ctx.createLinearGradient(leftX, leftY, leftX + leftW, leftY + leftH);
    for (const [stop, color] of sigVisualStyle.borderStops) {
      pedBorder.addColorStop(stop, color);
    }
    ctx.strokeStyle = pedBorder;
    ctx.lineWidth = sigStage === 3 ? 2.4 : (sigStage === 2 ? 2.1 : 1.9);
    ctx.shadowColor = sigVisualStyle.glow;
    ctx.shadowBlur = sigStage === 3 ? 12 : 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else {
    drawRoundRect(ctx, leftX, leftY, leftW, leftH, 18);
    const pedGrad = ctx.createLinearGradient(leftX, leftY, leftX + leftW, leftY + leftH);
    pedGrad.addColorStop(0, 'rgba(20, 15, 38, 0.88)');
    pedGrad.addColorStop(1, 'rgba(11, 8, 22, 0.92)');
    ctx.fillStyle = pedGrad;
    ctx.fill();
    ctx.strokeStyle = rarityStyle.primary;
    ctx.lineWidth = 1.8;
    ctx.shadowColor = rarityStyle.glow;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Hào quang trung tâm bệ pháp bảo
  const artCx = leftX + leftW / 2;
  const artCy = leftY + Math.round(leftH / 2);
  const artAura = ctx.createRadialGradient(artCx, artCy, 15, artCx, artCy, sigStage === 3 && isSigItem ? 156 : 138);
  if (isSigItem && sigPal) {
    artAura.addColorStop(0, sigPal.slotGlow);
    artAura.addColorStop(0.55, sigPal.halo);
    artAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    artAura.addColorStop(0, rarityStyle.glow);
    artAura.addColorStop(0.6, rarityStyle.bgTint);
    artAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = artAura;
  ctx.beginPath();
  ctx.arc(artCx, artCy, sigStage === 3 && isSigItem ? 156 : 138, 0, Math.PI * 2);
  ctx.fill();

  // Nhãn Slot ở góc trên bệ
  const slotBadge = itemData.item_type === 'weapon' ? 'VŨ KHÍ' : itemData.item_type === 'gem' ? 'BẢO NGỌC' : 'CHIẾN HỒN';
  ctx.font = `bold 11.5px ${FONT_FAMILY}`;
  const sbW = ctx.measureText(slotBadge).width + 24;
  drawRoundRect(ctx, artCx - sbW / 2, leftY + 18, sbW, 26, 8);
  ctx.fillStyle = 'rgba(15, 12, 28, 0.88)';
  ctx.fill();
  ctx.strokeStyle = rarityStyle.primary;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = rarityStyle.primary;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(slotBadge, artCx, leftY + 31);

  // Vẽ Ảnh Minh Họa 512x512 sắc nét
  const frameSize = 236;
  const frameX = artCx - frameSize / 2;
  const frameY = artCy - frameSize / 2;
  drawRoundRect(ctx, frameX, frameY, frameSize, frameSize, 18);
  ctx.fillStyle = sigPal ? sigPal.slotBg[2] : 'rgba(10, 7, 20, 0.65)';
  ctx.fill();
  if (sigVisualStyle) {
    const fBorder = ctx.createLinearGradient(frameX, frameY, frameX + frameSize, frameY + frameSize);
    for (const [stop, color] of sigVisualStyle.borderStops) {
      fBorder.addColorStop(stop, color);
    }
    ctx.strokeStyle = fBorder;
    ctx.lineWidth = sigStage === 3 ? 2.2 : 1.7;
    if (sigStage === 3) {
      ctx.shadowColor = sigVisualStyle.glow;
      ctx.shadowBlur = 10;
    }
  } else {
    ctx.strokeStyle = rarityStyle.secondary;
    ctx.lineWidth = 1.5;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  if (isSigItem && sigStage === 3 && sigPal) {
    // Hào quang đồng tông phía sau ảnh món đồ Dạng 3
    const innerHalo = ctx.createRadialGradient(artCx, artCy, 10, artCx, artCy, frameSize * 0.52);
    innerHalo.addColorStop(0, sigPal.slotGlow);
    innerHalo.addColorStop(0.55, sigPal.halo);
    innerHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    drawRoundRect(ctx, frameX + 2, frameY + 2, frameSize - 4, frameSize - 4, 16);
    ctx.clip();
    ctx.fillStyle = innerHalo;
    ctx.fillRect(frameX, frameY, frameSize, frameSize);
    ctx.restore();
  }

  if (itemImg) {
    ctx.save();
    drawRoundRect(ctx, frameX + 4, frameY + 4, frameSize - 8, frameSize - 8, 15);
    ctx.clip();
    drawImageCrispSafe(ctx, itemImg, frameX + 4, frameY + 4, frameSize - 8, frameSize - 8);
    ctx.restore();
  } else {
    ctx.font = `72px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(itemData.icon || '', artCx, artCy);
  }

  // Nhãn Phẩm Cấp & Tỉ lệ rớt ở đáy bệ (auto-fit cho tên Chân Thần dài)
  drawRoundRect(ctx, leftX + 20, leftY + leftH - 54, leftW - 40, 34, 10);
  if (sigPal) {
    const bBg = ctx.createLinearGradient(leftX + 20, leftY + leftH - 54, leftX + leftW - 20, leftY + leftH - 20);
    bBg.addColorStop(0, sigPal.petBadgeBg[0]);
    bBg.addColorStop(0.55, sigPal.petBadgeBg[1]);
    bBg.addColorStop(1, sigPal.petBadgeBg[2]);
    ctx.fillStyle = bBg;
    ctx.fill();
    const bBd = ctx.createLinearGradient(leftX + 20, leftY + leftH - 54, leftX + leftW - 20, leftY + leftH - 54);
    bBd.addColorStop(0, sigPal.petBadgeBorder[0]);
    bBd.addColorStop(0.5, sigPal.petBadgeBorder[1]);
    bBd.addColorStop(1, sigPal.petBadgeBorder[2]);
    ctx.strokeStyle = bBd;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  } else {
    ctx.fillStyle = rarityStyle.badgeBg;
    ctx.fill();
    ctx.strokeStyle = '#ffffff40';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const pedBadgeText = isSigItem
    ? (hasSigRefine
      ? `${rarityStyle.label}  •  DẠNG ${sigStage} • R${sigRefine}`
      : `${rarityStyle.label}  •  DẠNG ${sigStage}`)
    : `${rarityStyle.label}  •  TỈ LỆ RỚT ${itemData.drop_rate}%`;
  let badgeSz = 13;
  for (; badgeSz >= 10.5; badgeSz -= 0.5) {
    ctx.font = `bold ${badgeSz}px ${FONT_FAMILY}`;
    if (ctx.measureText(pedBadgeText).width <= (leftW - 56)) break;
  }
  ctx.font = `bold ${badgeSz}px ${FONT_FAMILY}`;
  ctx.fillStyle = sigPal ? sigPal.petBadgeText : '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateText(ctx, pedBadgeText, leftW - 54), artCx, leftY + leftH - 37);

  if (isSigItem && sigStage === 3 && sigPal) {
    drawStarSparkle(ctx, leftX + 26, leftY + 26, 6.5, sigPal.sparkleCore, sigPal.sparkleRim);
    drawStarSparkle(ctx, leftX + leftW - 26, leftY + 26, 6.5, sigPal.sparkleCore, sigPal.sparkleRim);
    drawStarSparkle(ctx, frameX + frameSize - 10, frameY + 10, 5.2, sigPal.sparkleCore, sigPal.sparkleRim);
  } else if (isSigItem && sigStage === 2 && sigPal) {
    drawStarSparkle(ctx, leftX + 26, leftY + 26, 5.2, sigPal.sparkleCore, sigPal.sparkleRim);
    drawStarSparkle(ctx, leftX + leftW - 26, leftY + 26, 5.2, sigPal.sparkleCore, sigPal.sparkleRim);
  } else if (itemData.is_unique) {
    drawStarSparkle(ctx, leftX + 28, leftY + 28, 7, '#fef08a', '#f43f5e');
    drawStarSparkle(ctx, leftX + leftW - 28, leftY + 28, 7, '#fef08a', '#f43f5e');
  }
  ctx.restore();

  // ============================================================================
  // BÊN PHẢI: THÔNG SỐ CHI TIẾT, HAX (+ ULTIMATE CHÂN THẦN + GENESIS) & CHỦ SỞ HỮU ĐỘC NHẤT
  // ============================================================================
  const rightX = 408;
  const rightW = 550;

  ctx.save();
  // Tên Pháp Bảo (auto-fit 26px -> 17.5px cho tên Chân Thần dài)
  let titleSz = 26;
  for (; titleSz >= 17.5; titleSz -= 0.5) {
    ctx.font = `bold ${titleSz}px ${FONT_FAMILY}`;
    if (ctx.measureText(String(itemData.item_name || '')).width <= rightW) break;
  }
  ctx.font = `bold ${titleSz}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = rarityStyle.glow;
  ctx.shadowBlur = 10;
  ctx.fillText(truncateText(ctx, itemData.item_name, rightW), rightX, 46 + (26 - titleSz) * 0.35);
  ctx.shadowBlur = 0;

  // Hàng Pill: Phẩm Cấp + Hệ Nguyên Tố + Độc Nhất / Trấn Bảo
  let pillX = rightX;
  const pillY = 88;
  const sigRarityPillText = isSigItem
    ? (hasSigRefine
      ? `Cứu Cực (Dạng ${sigStage} • R${sigRefine})`
      : (itemData.rarity || `Cứu Cực (Dạng ${sigStage})`))
    : itemData.rarity;
  const pills = [
    { text: sigRarityPillText, color: rarityStyle.primary, bg: rarityStyle.bgTint },
    { text: `Hệ ${itemData.element}`, color: elemMeta.color, bg: 'rgba(30, 27, 75, 0.72)' },
    isSigItem
      ? { text: itemData.is_exclusive_fuyumi ? 'Độc Quyền Fuyumi' : 'Đài Quay Trấn', color: '#fde68a', bg: 'rgba(120, 53, 15, 0.65)' }
      : { text: `Tỉ lệ rớt: ${itemData.drop_rate}%`, color: '#e2e8f0', bg: 'rgba(30, 41, 59, 0.72)' },
  ];
  if (isSigItem && itemData.signature_off_owner) {
    pills.push({ text: SIGNATURE_OFF_OWNER_LABEL, color: '#fbbf24', bg: 'rgba(120, 53, 15, 0.55)' });
  }
  if (itemData.is_unique) {
    pills.push({ text: 'Độc Nhất Server', color: '#fde047', bg: 'rgba(190, 18, 60, 0.55)' });
  }
  ctx.font = `bold 11.5px ${FONT_FAMILY}`;
  for (const p of pills) {
    const pw = ctx.measureText(p.text).width + 20;
    drawRoundRect(ctx, pillX, pillY, pw, 26, 7);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = p.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.text, pillX + pw / 2, pillY + 13);
    pillX += pw + 8;
  }

  // Bảng 5 Chỉ Số Cộng Thêm (ATK / DEF / SPD / HP / CRIT)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `bold ${hasEvoBox ? 11 : 12}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('CHỈ SỐ CỘNG THÊM', rightX, hasEvoBox ? 122 : 134);

  const stats = [
    { label: 'ATK', val: itemData.bonus_atk || 0, suffix: '', color: '#f87171' },
    { label: 'DEF', val: itemData.bonus_def || 0, suffix: '', color: '#60a5fa' },
    { label: 'SPD', val: itemData.bonus_spd || 0, suffix: '', color: '#facc15' },
    { label: 'HP', val: itemData.bonus_hp || 0, suffix: '', color: '#4ade80' },
    { label: 'CRIT', val: Number(itemData.bonus_crit) || 0, suffix: '%', color: '#f472b6' },
  ];

  const tileGap = 10;
  const tileW = Math.floor((rightW - tileGap * 4) / 5);
  const tileY = hasEvoBox ? 138 : 154;
  const tileH = hasEvoBox ? 58 : 74;

  stats.forEach((st, i) => {
    const tx = rightX + i * (tileW + tileGap);
    const active = st.val !== 0;
    drawRoundRect(ctx, tx, tileY, tileW, tileH, 10);
    ctx.fillStyle = active ? 'rgba(23, 18, 44, 0.88)' : 'rgba(15, 23, 42, 0.45)';
    ctx.fill();
    ctx.strokeStyle = active ? st.color : 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = active ? 1.4 : 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${hasEvoBox ? 10.5 : 11}px ${FONT_FAMILY}`;
    ctx.fillStyle = active ? st.color : '#64748b';
    ctx.fillText(st.label, tx + tileW / 2, tileY + (hasEvoBox ? 17 : 22));

    ctx.font = `bold ${hasEvoBox ? 15.5 : 17}px ${FONT_FAMILY}`;
    ctx.fillStyle = active ? '#ffffff' : '#475569';
    const valStr = active
      ? `${st.val > 0 ? '+' : ''}${st.val.toLocaleString('vi-VN')}${st.suffix}`
      : '—';
    ctx.fillText(valStr, tx + tileW / 2, tileY + (hasEvoBox ? 40 : 50));
  });

  let lastSkillBottomY = 0;
  if (hasEvoBox) {
    // 2-Box Parity với Evolved Pets: Box 1 (Gold) Nội Tại Gốc (HAX) + Box 2 (Pink/Rose #f472b6) Ultimate Chân Thần
    const box1Y = 204;
    const box1H = cardGenesis ? 92 : (itemData.is_unique ? 92 : 118);
    drawRoundRect(ctx, rightX, box1Y, rightW, box1H, 12);
    ctx.fillStyle = 'rgba(20, 15, 38, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `bold 12.5px ${FONT_FAMILY}`;
    ctx.fillStyle = '#fde047';
    const baseTitle = baseHaxSkill
      ? `NỘI TẠI GỐC (HAX): ${baseHaxSkill}`
      : 'NỘI TẠI GỐC (HAX)';
    ctx.fillText(truncateText(ctx, baseTitle, rightW - 32), rightX + 16, box1Y + 10);

    ctx.font = `11.8px ${FONT_FAMILY}`;
    ctx.fillStyle = '#e2e8f0';
    const baseMaxLines = (cardGenesis || itemData.is_unique) ? 3 : 4;
    const baseLines = wrapTextLines(ctx, baseHaxDesc, rightW - 32, baseMaxLines);
    baseLines.forEach((line, li) => {
      ctx.fillText(line, rightX + 16, box1Y + 32 + li * 17.5);
    });

    const box2Y = box1Y + box1H + 8;
    const box2H = cardGenesis ? 100 : (itemData.is_unique ? 92 : 124);
    drawRoundRect(ctx, rightX, box2Y, rightW, box2H, 12);
    const ultBg = ctx.createLinearGradient(rightX, box2Y, rightX + rightW, box2Y + box2H);
    if (sigPal) {
      ultBg.addColorStop(0, sigPal.slotBg[1]);
      ultBg.addColorStop(1, sigPal.slotBg[0]);
    } else {
      ultBg.addColorStop(0, 'rgba(131, 24, 67, 0.44)');
      ultBg.addColorStop(1, 'rgba(59, 7, 100, 0.48)');
    }
    ctx.fillStyle = ultBg;
    ctx.fill();
    ctx.strokeStyle = sigPal ? sigPal.accent : '#f472b6';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `bold 12.5px ${FONT_FAMILY}`;
    ctx.fillStyle = sigPal ? sigPal.labelColor : '#f9a8d4';
    const ultTitle = isSigItem
      ? `TUYỆT KỸ TRẤN BẢO (DẠNG ${sigStage}): ${evoHaxSkill}`
      : `ULTIMATE CHÂN THẦN: ${evoHaxSkill}`;
    ctx.fillText(truncateText(ctx, ultTitle, rightW - 32), rightX + 16, box2Y + 10);

    ctx.font = `11.8px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f8fafc';
    const evoMaxLines = cardGenesis ? 3 : (itemData.is_unique ? 3 : 4);
    const evoLines = wrapTextLines(ctx, evoHaxDesc, rightW - 32, evoMaxLines);
    evoLines.forEach((line, li) => {
      ctx.fillText(line, rightX + 16, box2Y + 32 + li * 17.5);
    });
    lastSkillBottomY = box2Y + box2H;
  } else {
    // Hộp Kỹ Năng / Hiệu Ứng Đặc Biệt (HAX) - Bản Gốc
    const haxY = 248;
    const haxH = cardGenesis ? 108 : (itemData.is_unique ? 112 : 158);
    drawRoundRect(ctx, rightX, haxY, rightW, haxH, 14);
    ctx.fillStyle = 'rgba(20, 15, 38, 0.85)';
    ctx.fill();
    ctx.strokeStyle = baseHaxSkill ? 'rgba(251, 191, 36, 0.62)' : 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `bold 13.5px ${FONT_FAMILY}`;
    ctx.fillStyle = baseHaxSkill ? '#fde047' : '#e2e8f0';
    const skillTitle = baseHaxSkill
      ? `TUYỆT KỸ HAX: ${baseHaxSkill}`
      : 'HIỆU ỨNG TRANG BỊ';
    ctx.fillText(truncateText(ctx, skillTitle, rightW - 32), rightX + 18, haxY + 16);

    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#e2e8f0';
    const lines = wrapTextLines(ctx, baseHaxDesc, rightW - 36, (cardGenesis || itemData.is_unique) ? 3 : 4);
    lines.forEach((line, li) => {
      ctx.fillText(line, rightX + 18, haxY + 46 + li * 22);
    });
    lastSkillBottomY = haxY + haxH;
  }

  if (cardGenesis) {
    const genY = lastSkillBottomY + 8;
    const genH = 98;
    drawGenesisDivineBox(ctx, { x: rightX, y: genY, w: rightW, h: genH, genesis: cardGenesis });
    lastSkillBottomY = genY + genH;
  }

  // Banner Chủ Sở Hữu Hiện Tại (động theo tỉ lệ rớt của món Độc Nhất)
  if (itemData.is_unique) {
    const ownY = cardGenesis ? (lastSkillBottomY + 8) : (hasEvoBox ? 404 : 374);
    const ownH = (hasEvoBox || cardGenesis) ? 54 : 72;
    const hasOwner = !!itemData.current_owner;
    drawRoundRect(ctx, rightX, ownY, rightW, ownH, 14);
    const ownGrad = ctx.createLinearGradient(rightX, ownY, rightX + rightW, ownY + ownH);
    if (hasOwner) {
      ownGrad.addColorStop(0, 'rgba(190, 24, 93, 0.42)');
      ownGrad.addColorStop(1, 'rgba(217, 119, 6, 0.34)');
    } else {
      ownGrad.addColorStop(0, 'rgba(30, 41, 59, 0.72)');
      ownGrad.addColorStop(1, 'rgba(15, 23, 42, 0.72)');
    }
    ctx.fillStyle = ownGrad;
    ctx.fill();
    ctx.strokeStyle = hasOwner ? '#fbbf24' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `bold ${(hasEvoBox || cardGenesis) ? 10.5 : 11.5}px ${FONT_FAMILY}`;
    ctx.fillStyle = hasOwner ? '#fde047' : '#94a3b8';
    ctx.fillText(`CHỦ SỞ HỮU HIỆN TẠI (ĐỘC NHẤT TOÀN SERVER • ${itemData.drop_rate}%)`, rightX + 18, ownY + ((hasEvoBox || cardGenesis) ? 9 : 14));

    ctx.font = `bold ${(hasEvoBox || cardGenesis) ? 15.5 : 18}px ${FONT_FAMILY}`;
    ctx.fillStyle = hasOwner ? '#ffffff' : '#cbd5e1';
    const ownerDisplay = hasOwner
      ? `${itemData.current_owner.username}  (ID: ${itemData.current_owner.user_id})`
      : 'Chưa có chủ sở hữu — Đang chờ hữu duyên nhân!';
    ctx.fillText(truncateText(ctx, ownerDisplay, rightW - 36), rightX + 18, ownY + ((hasEvoBox || cardGenesis) ? 27 : 38));
  }
  ctx.restore();

    if (dims.shouldSharpen && Math.min(dims.effScaleX || 1, dims.effScaleY || 1) < 1.35) {
      sharpenCanvas(canvas, 0.06);
    }
    return encodeCanvas(canvas, options.format || 'png', options.webpQuality ?? dims.webpQuality);
  });
}

/**
 * 3. Render Thẻ Chi Tiết Linh Thú (1500 x 750 px mặc định)
 */
export async function renderWikiPetCard(petData, options = {}) {
  return withCanvasRenderSlot(async () => {
    const explicitForm = petData.requested_form ? String(petData.requested_form).trim().toLowerCase() : '';
    const hasExplicitForm = explicitForm === 'base' || explicitForm === 'evo' || explicitForm === 'hn';
    const hasExplicitState = hasExplicitForm
      || Boolean(petData.force_base_image)
      || typeof petData.is_evolved === 'boolean'
      || typeof petData.is_hon_nguyen === 'boolean';
    const petIsHonNguyen = hasExplicitForm
      ? explicitForm === 'hn'
      : (petData.force_base_image
        ? false
        : (hasExplicitState
          ? Boolean(petData.is_hon_nguyen)
          : Boolean(petData.current_owner?.is_hon_nguyen)));
    const petIsEvolved = hasExplicitForm
      ? (explicitForm === 'evo' || explicitForm === 'hn')
      : (petData.force_base_image
        ? false
        : (hasExplicitState
          ? Boolean(petData.is_evolved || petIsHonNguyen)
          : Boolean(petData.current_owner?.is_evolved || petIsHonNguyen)));

    const evoMeta = petData.evo_data
      || (petData.pet_type === 'cuu_vi_hong_ho' ? FUYUMI_SUPREME_EVOLUTION : ALL_PET_EVOLUTIONS?.[petData.pet_type])
      || null;
    const rawCardUlt = (petIsEvolved || petData.show_ultimate) && evoMeta?.ultimate ? evoMeta.ultimate : null;
    const cardUlt = rawCardUlt && petIsHonNguyen ? upgradeHonNguyenUltimateDef(rawCardUlt) : rawCardUlt;
    const cardGenesis = normalizeGenesisBoxMeta(
      petData.genesis
      || (petIsHonNguyen
        ? getGenesisSkillMeta({ petType: petData.pet_type, isHonNguyen: true, isEvolved: true })
        : null),
    );
    const cardLogicalH = cardGenesis
      ? (cardUlt
        ? (petData.is_unique ? 616 : 564)
        : (petData.is_unique ? 600 : 550))
      : LOGICAL_H;

    const canvasOverrides = extractCanvasOverrides(options, { honorScale: true });
    const { canvas, ctx, dims } = createConfiguredCanvas(LOGICAL_W, cardLogicalH, 'wiki_cards', canvasOverrides);

  const dispRarity = petData.display_rarity_key || (petIsHonNguyen ? 'hon_nguyen' : petData.is_exclusive_fuyumi ? 'supreme' : petIsEvolved ? 'evolved_supreme' : petData.is_unique ? 'unique_supreme' : petData.rarity_key);
  const petHnPal = petIsHonNguyen ? resolveHonNguyenPalette(petData) : null;
  const basePetRarityStyle = RARITY_STYLES[dispRarity] || RARITY_STYLES.common;
  const rarityStyle = petHnPal
    ? {
      label: 'TỐI THƯỢNG HỒN NGUYÊN',
      primary: petHnPal.frameBorder[0],
      secondary: petHnPal.highlight,
      glow: petHnPal.slotGlow,
      bgTint: petHnPal.halo,
      badgeBg: petHnPal.petBadgeBg[1],
    }
    : basePetRarityStyle;
  const elemMeta = ELEMENT_COLORS[petData.element] || { color: '#94a3b8', icon: '✨' };
  const preferWebpAsset = (p) => {
    if (!p) return null;
    const w = String(p).replace(/\.png$/i, '.webp');
    return resolveAssetPath(w) ? w : (resolveAssetPath(p) ? p : null);
  };
  const petImgPath = petData.force_base_image && petData.image_file
    ? (preferWebpAsset(petData.image_file) || petData.image_file)
    : (petIsHonNguyen
      ? resolvePetSplashAsset(petData.pet_type, true, petData.image_file || `pets/${petData.pet_type}.webp`, true)
      : (petIsEvolved && petData.evo_data?.evo_image_file && preferWebpAsset(petData.evo_data.evo_image_file)
        ? preferWebpAsset(petData.evo_data.evo_image_file)
        : resolvePetSplashAsset(petData.pet_type, petIsEvolved, petData.image_file || `pets/${petData.pet_type}.webp`, false)));
  const petImg = await loadImageSafe(petImgPath, 2500, 'pets/hoa_thach_nham_nham.png');

  drawCelestialBackground(ctx, rarityStyle.bgTint, LOGICAL_W, cardLogicalH);

  // ============================================================================
  // BÊN TRÁI: KHUNG LINH THÚ LỚN (1024x1024 / 1254x1254 TRANSPARENT ART)
  // ============================================================================
  const leftX = 42;
  const leftY = 42;
  const leftW = 350;
  const leftH = cardLogicalH - 84;
  const cx = leftX + leftW / 2;
  const cy = leftY + Math.round(leftH / 2);

  ctx.save();
  if (petHnPal) {
    drawHonNguyenPetFrame(ctx, leftX, leftY, leftW, leftH, 18, petHnPal, { allowShadowBlur: false, lineWidth: 2.6 });
  } else {
    drawRoundRect(ctx, leftX, leftY, leftW, leftH, 18);
    const pedGrad = ctx.createLinearGradient(leftX, leftY, leftX + leftW, leftY + leftH);
    pedGrad.addColorStop(0, 'rgba(20, 15, 38, 0.88)');
    pedGrad.addColorStop(1, 'rgba(10, 8, 22, 0.92)');
    ctx.fillStyle = pedGrad;
    ctx.fill();
    ctx.strokeStyle = rarityStyle.primary;
    ctx.lineWidth = 1.8;
    ctx.shadowColor = rarityStyle.glow;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (petIsEvolved || petData.pet_type === 'cuu_vi_hong_ho') {
      drawElementalPetBorderFX(ctx, leftX, leftY, leftW, leftH, 18, petData.element, {
        allowShadowBlur: false,
        lineWidth: 2.6,
      });
    }
  }

  // Vầng hào quang nguyên tố phía sau Linh Thú
  const aura = ctx.createRadialGradient(cx, cy, 18, cx, cy, 148);
  aura.addColorStop(0, rarityStyle.glow);
  aura.addColorStop(0.55, rarityStyle.bgTint);
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, 148, 0, Math.PI * 2);
  ctx.fill();

  // Ribbon trên cùng: Linh Thú Khởi Đầu hoặc Hệ Nguyên Tố
  const topTag = petData.is_starter
    ? 'LINH THÚ KHỞI ĐẦU TÂN THỦ'
    : `HỆ ${String(petData.element || 'KIM').toUpperCase()}`;

  ctx.font = `bold 11px ${FONT_FAMILY}`;
  const tw = ctx.measureText(topTag).width + 24;
  drawRoundRect(ctx, cx - tw / 2, leftY + 16, tw, 26, 8);
  ctx.fillStyle = 'rgba(15, 12, 28, 0.90)';
  ctx.fill();
  ctx.strokeStyle = petData.is_starter ? '#4ade80' : elemMeta.color;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = petData.is_starter ? '#86efac' : elemMeta.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(topTag, cx, leftY + 29);

  // Vẽ Ảnh Linh Thú tách nền giữ nguyên tỷ lệ khung hình
  if (petImg) {
    const maxW = cardGenesis ? 292 : 274;
    const maxH = cardGenesis ? Math.min(320, leftH - 124) : 274;
    const aspect = petImg.width / petImg.height;
    let drawW = maxW;
    let drawH = maxH;
    if (aspect > 1) {
      drawH = maxW / aspect;
    } else {
      drawW = maxH * aspect;
    }
    ctx.save();
    ctx.shadowColor = rarityStyle.glow;
    ctx.shadowBlur = 16;
    drawImageCrispSafe(ctx, petImg, cx - drawW / 2, cy - drawH / 2 + 4, drawW, drawH);
    ctx.restore();
  }

  // Huy chương Chân Dung Hồn Nguyên ở góc trên phải khung thẻ Wiki Pet
  if (petIsHonNguyen && petData.pet_type) {
    await drawHonNguyenPortraitCrest(ctx, petData.pet_type, leftX + leftW - 34, leftY + 34, 24, {
      pet: petData,
      palette: petHnPal,
    });
  }

  // Rarity bar ở đáy khung trái
  drawRoundRect(ctx, leftX + 24, leftY + leftH - 52, leftW - 48, 34, 10);
  if (petHnPal) {
    const rb = ctx.createLinearGradient(leftX + 24, leftY + leftH - 52, leftX + leftW - 24, leftY + leftH - 18);
    rb.addColorStop(0, petHnPal.petBadgeBg[0]);
    rb.addColorStop(0.55, petHnPal.petBadgeBg[1]);
    rb.addColorStop(1, petHnPal.petBadgeBg[2]);
    ctx.fillStyle = rb;
    ctx.fill();
    const rbd = ctx.createLinearGradient(leftX + 24, leftY + leftH - 52, leftX + leftW - 24, leftY + leftH - 52);
    rbd.addColorStop(0, petHnPal.petBadgeBorder[0]);
    rbd.addColorStop(0.5, petHnPal.petBadgeBorder[1]);
    rbd.addColorStop(1, petHnPal.petBadgeBorder[2]);
    ctx.strokeStyle = rbd;
    ctx.lineWidth = 1.3;
    ctx.stroke();
  } else {
    ctx.fillStyle = rarityStyle.badgeBg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.font = `bold 13px ${FONT_FAMILY}`;
  ctx.fillStyle = petHnPal ? petHnPal.petBadgeText : '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rarityStyle.label, cx, leftY + leftH - 35);
  ctx.restore();

  // ============================================================================
  // BÊN PHẢI: TÊN, HỆ, BỘ CHỈ SỐ (ATK/DEF/SPD/HP) & NỘI TẠI HAX
  // ============================================================================
  const rightX = 418;
  const rightW = 540;

  ctx.save();
  let titleSz = 27;
  for (; titleSz >= 17.5; titleSz -= 0.5) {
    ctx.font = `bold ${titleSz}px ${FONT_FAMILY}`;
    if (ctx.measureText(String(petData.pet_name || '')).width <= rightW) break;
  }
  ctx.font = `bold ${titleSz}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = rarityStyle.glow;
  ctx.shadowBlur = 10;
  ctx.fillText(truncateText(ctx, petData.pet_name, rightW), rightX, 46 + (27 - titleSz) * 0.35);
  ctx.shadowBlur = 0;

  // Pills Phẩm cấp • Hệ • Chiến lực gốc Lv.1
  let px = rightX;
  const py = 90;
  const petDropRate = petData.drop_rate ?? (petData.is_exclusive_fuyumi ? 0 : petData.rarity_key === 'mythic' ? 0.5 : petData.rarity_key === 'epic' ? 14 : petData.rarity_key === 'rare' ? 25 : 60.5);
  const pills = [
    { text: petData.is_exclusive_fuyumi ? `${petData.rarity} • Độc Nhất` : `${petData.rarity} (${petDropRate}%)`, color: rarityStyle.primary, bg: rarityStyle.bgTint },
    { text: `Hệ ${petData.element}`, color: elemMeta.color, bg: 'rgba(30, 27, 75, 0.72)' },
    { text: `Chiến lực Lv.1: ${(petData.base_power || 0).toLocaleString('vi-VN')}`, color: '#fde047', bg: 'rgba(120, 53, 15, 0.45)' },
  ];
  ctx.font = `bold 11.5px ${FONT_FAMILY}`;
  for (const p of pills) {
    const pw = ctx.measureText(p.text).width + 20;
    drawRoundRect(ctx, px, py, pw, 26, 7);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = p.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.text, px + pw / 2, py + 13);
    px += pw + 8;
  }

  // Bộ 4 Chỉ Số (ATK / DEF / SPD / HP) kèm thanh đo trực quan
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `bold ${cardUlt ? 11 : 12}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('BỘ CHỈ SỐ GỐC (CẤP 1 • 1 SAO)', rightX, cardUlt ? 123 : 134);

  const statMax = 600;
  const hpMax = 4000;
  const statList = [
    { label: 'ATK', icon: '🗡️', val: petData.base_atk || 0, max: statMax, color: '#f87171' },
    { label: 'DEF', icon: '🛡️', val: petData.base_def || 0, max: statMax, color: '#60a5fa' },
    { label: 'SPD', icon: '⚡', val: petData.base_spd || 0, max: statMax, color: '#facc15' },
    { label: 'HP', icon: '❤️', val: petData.base_hp || 1000, max: hpMax, color: '#4ade80' },
  ];

  const colW = Math.floor((rightW - 14) / 2);
  const rowH = cardUlt ? 34 : 56;
  const rowGap = cardUlt ? 6 : 12;
  const statStartY = cardUlt ? 139 : 156;
  statList.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = rightX + col * (colW + 14);
    const sy = statStartY + row * (rowH + rowGap);

    drawRoundRect(ctx, sx, sy, colW, rowH, cardUlt ? 8 : 10);
    ctx.fillStyle = 'rgba(20, 15, 38, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${cardUlt ? 11.5 : 12.5}px ${FONT_FAMILY}`;
    ctx.fillStyle = st.color;
    ctx.fillText(st.label, sx + 14, sy + (cardUlt ? 12 : 20));

    ctx.textAlign = 'right';
    ctx.font = `bold ${cardUlt ? 13 : 15}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(st.val.toLocaleString('vi-VN'), sx + colW - 14, sy + (cardUlt ? 12 : 20));

    // Thanh tiến độ trực quan
    const barX = sx + 14;
    const barY = sy + (cardUlt ? 23 : 38);
    const barW = colW - 28;
    const barH = cardUlt ? 5.5 : 8;
    drawRoundRect(ctx, barX, barY, barW, barH, 4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();

    const ratio = Math.min(1, Math.max(0.06, st.val / st.max));
    drawRoundRect(ctx, barX, barY, Math.max(10, barW * ratio), barH, 4);
    ctx.fillStyle = st.color;
    ctx.fill();
  });

  // Hộp Kỹ Năng / Nội Tại (HAX) + Ultimate (nếu có) + Thần Kỹ Sáng Thế (Genesis Divine) + Chủ Sở Hữu
  const haxY = cardUlt ? 221 : 298;
  const haxH = cardGenesis
    ? (cardUlt ? 74 : 104)
    : (cardUlt
      ? (petData.is_unique ? 70 : 86)
      : (petData.is_unique ? 104 : 150));
  drawRoundRect(ctx, rightX, haxY, rightW, haxH, 12);
  ctx.fillStyle = 'rgba(20, 15, 38, 0.86)';
  ctx.fill();
  ctx.strokeStyle = rarityStyle.primary;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `bold 11px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('KỸ NĂNG / NỘI TẠI ĐẶC BIỆT (HAX)', rightX + 16, haxY + 8);

  ctx.font = `bold ${cardUlt ? 14.5 : 16.5}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#fde047';
  ctx.fillText(truncateText(ctx, petData.hax_skill, rightW - 32), rightX + 16, haxY + (cardUlt ? 23 : 32));

  ctx.font = `${cardUlt ? 12 : 13}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#e2e8f0';
  const haxMaxLines = cardGenesis
    ? (cardUlt ? 2 : 3)
    : (cardUlt ? (petData.is_unique ? 2 : 3) : (petData.is_unique ? 2 : 4));
  const haxLines = wrapTextLines(ctx, petData.hax_description, rightW - 32, haxMaxLines);
  haxLines.forEach((line, li) => {
    ctx.fillText(line, rightX + 16, haxY + (cardUlt ? 42 : 58) + li * (cardUlt ? 14 : 20));
  });

  let lastRightBoxBottomY = haxY + haxH;

  if (cardUlt) {
    const ultY = lastRightBoxBottomY + 8;
    const ultH = cardGenesis ? 112 : (petData.is_unique ? 98 : 132);
    drawRoundRect(ctx, rightX, ultY, rightW, ultH, 12);
    const ultBg = ctx.createLinearGradient(rightX, ultY, rightX + rightW, ultY + ultH);
    ultBg.addColorStop(0, 'rgba(131, 24, 67, 0.42)');
    ultBg.addColorStop(1, 'rgba(59, 7, 100, 0.46)');
    ctx.fillStyle = ultBg;
    ctx.fill();
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `bold 11px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f9a8d4';
    ctx.fillText('ULTIMATE', rightX + 16, ultY + 7);

    ctx.font = `bold ${petData.is_unique ? 14.5 : 15.5}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#fef08a';
    ctx.fillText(truncateText(ctx, cardUlt.name || 'Ultimate', rightW - 32), rightX + 16, ultY + 22);

    ctx.font = `${cardGenesis ? 11.2 : 11.5}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f8fafc';
    const ultMaxLines = cardGenesis ? 5 : (petData.is_unique ? 4 : 6);
    const ultLineStep = cardGenesis ? 13.4 : (petData.is_unique ? 13.5 : 14.2);
    const ultLines = wrapTextLines(ctx, cardUlt.desc || '', rightW - 32, ultMaxLines);
    ultLines.forEach((line, li) => {
      ctx.fillText(line, rightX + 16, ultY + 41 + li * ultLineStep);
    });
    lastRightBoxBottomY = ultY + ultH;
  }

  if (cardGenesis) {
    const genY = lastRightBoxBottomY + 8;
    const genH = 98;
    drawGenesisDivineBox(ctx, { x: rightX, y: genY, w: rightW, h: genH, genesis: cardGenesis });
    lastRightBoxBottomY = genY + genH;
  }

  if (petData.is_unique) {
    const ownY = lastRightBoxBottomY + 8;
    const ownH = cardGenesis ? 44 : 40;
    const hasOwner = !!petData.current_owner;
    drawRoundRect(ctx, rightX, ownY, rightW, ownH, 12);
    ctx.fillStyle = hasOwner ? 'rgba(245, 158, 11, 0.16)' : 'rgba(30, 41, 59, 0.72)';
    ctx.fill();
    ctx.strokeStyle = hasOwner ? '#fbbf24' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.font = `bold 11px ${FONT_FAMILY}`;
    ctx.fillStyle = hasOwner ? '#fde047' : '#94a3b8';
    ctx.fillText('CHỦ SỞ HỮU HIỆN TẠI (ĐỘC NHẤT TOÀN SERVER)', rightX + 18, ownY + 6);
    ctx.font = `bold 13.5px ${FONT_FAMILY}`;
    ctx.fillStyle = hasOwner ? '#ffffff' : '#cbd5e1';
    const ownDisplay = hasOwner
      ? `${petData.current_owner.username}  (ID: ${petData.current_owner.user_id})`
      : 'Chưa có chủ sở hữu — Có thể quay trúng từ /roll loai:pet';
    ctx.fillText(truncateText(ctx, ownDisplay, rightW - 36), rightX + 18, ownY + (cardGenesis ? 23 : 22));
  }
  ctx.restore();

    if (dims.shouldSharpen && Math.min(dims.effScaleX || 1, dims.effScaleY || 1) < 1.35) {
      sharpenCanvas(canvas, 0.06);
    }
    return encodeCanvas(canvas, options.format || 'png', options.webpQuality ?? dims.webpQuality);
  });
}

export const renderPetInfoCard = renderWikiPetCard;
export const renderItemInfoCard = renderWikiItemCard;
