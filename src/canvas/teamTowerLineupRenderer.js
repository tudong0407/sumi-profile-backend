/**
 * src/canvas/teamTowerLineupRenderer.js
 * Ket xuat anh doi hinh Tam Thu Than Thap 3v3 (1600x800 WebP):
 * - 3 o doi hinh song song: Doi Truong #1 (kem Linh Vuc / Than Thuc / Than Canh), Chien Tuong #2, Chien Tuong #3.
 * - Hien thi Splash Art Linh Thu (uu tien Form Tien Hoa / Hon Nguyen), cap/sao/pham an,
 *   3 Phap Bao (Vu Khi / Bao Ngoc / Chien Hon), Luc Chien tung o & Cong Huong He.
 */

import crypto from 'node:crypto';
import {
  FONT_FAMILY,
  sanitizeText,
  resolvePetSplashAsset,
  resolveEquipItemAsset,
  loadImageSafe,
  drawImageCrisp,
  drawRoundRect,
  drawHonNguyenPetFrame,
  drawHonNguyenPortraitCrest,
  resolveHonNguyenPalette,
  resolveCuuCucStage,
  getCuuCucStageVisualStyle,
  drawCuuCucSlotBox,
  drawCoverBackground,
  drawAutoFitSingleLineText,
  truncateText,
  encodeCanvas,
  createConfiguredCanvas,
  withCanvasRenderSlot,
} from './drawUtils.js';
import { ELEMENT_COLORS } from './wikiRenderer.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
  normalizeRarityKey,
} from '../data/catalog.js';

const WIDTH = 1600;
const HEIGHT = 800;

const GRADE_COLORS = {
  S: '#f59e0b',
  A: '#ec4899',
  B: '#a855f7',
  C: '#38bdf8',
  D: '#94a3b8',
};

const RARITY_ACCENT = {
  hon_nguyen: '#D8B778',
  unique_supreme: '#f43f5e',
  supreme: '#f59e0b',
  mythic: '#fbbf24',
  legendary: '#c084fc',
  epic: '#a855f7',
  rare: '#38bdf8',
  common: '#94a3b8',
};

const ELEMENT_FILL = {
  Kim: '#D9A64A',
  'Mộc': '#10B981',
  'Thủy': '#38BDF8',
  'Hỏa': '#EA580C',
  'Thổ': '#C28240',
  'Lôi': '#A78BFA',
  'Ám': '#9333EA',
  Quang: '#E5C17B',
  'Hư Không': '#6366F1',
  'Hỗn Độn': '#D8B778',
};

async function safeLoadImage(pathOrUrl) {
  if (!pathOrUrl) return null;
  return loadImageSafe(pathOrUrl, 1500, null);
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

function drawRoundedIconCover(ctx, img, x, y, size, radius = 12) {
  if (!img || !img.width || !img.height) return;
  ctx.save();
  drawRoundRect(ctx, x, y, size, size, radius);
  ctx.clip();
  const ratio = Math.max(size / img.width, size / img.height);
  const dw = img.width * ratio;
  const dh = img.height * ratio;
  drawImageCrisp(ctx, img, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  ctx.restore();
}

function drawPill(ctx, x, y, w, h, fillStyle, strokeStyle = null, radius = 12) {
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function resolveDomainVisualAsset(entityKind, entityId, piece = null) {
  if (!entityId && !piece) return null;
  const clean = String(entityId || piece?.domain_id || piece?.sense_id || piece?.realm_id || piece?.entity_id || piece?.id || '').trim();
  const meta = entityKind === 'domain'
    ? DOMAIN_BY_ID[clean]
    : entityKind === 'sense'
      ? DIVINE_SENSE_BY_ID[clean]
      : DIVINE_REALM_BY_ID[clean];
  const st = resolveCuuCucStage(piece || meta);
  if (st > 0 && clean) return `domains/${clean}_s${st}.webp`;
  if (piece?.file) return String(piece.file).replace(/^\/?assets\//i, '');
  if (meta?.file) return String(meta.file).replace(/^\/?assets\//i, '');
  return clean ? `domains/${clean}.webp` : null;
}

/**
 * Tinh ma bam ngan phan biet doi hinh Tam Thu Than Thap (cap nhat ngay khi doi pet, phap bao, linh vuc, tang hoac luot).
 */
export function computeTeamTowerCardSignature(payload = {}) {
  const slots = Array.isArray(payload.slots) ? payload.slots : [];
  const normSlots = slots.map((s) => ({
    pet_id: s?.pet_id || s?.pet?.pet_id || null,
    pet_type: s?.pet_type || s?.pet?.pet_type || '',
    level: Number(s?.level ?? s?.pet?.level ?? 1),
    star: Number(s?.star ?? s?.pet?.star ?? 1),
    enchant_grade: String(s?.enchant_grade ?? s?.pet?.enchant_grade ?? 'D'),
    is_evolved: Boolean(s?.is_evolved ?? s?.pet?.is_evolved),
    is_hon_nguyen: Boolean(s?.is_hon_nguyen ?? s?.pet?.is_hon_nguyen),
    cp: Math.round(Number(s?.cp ?? s?.power_score ?? s?.pet?.power_score ?? 0)),
    weapon_id: s?.weapon_id || s?.weapon?.item_id || null,
    weapon_grade: s?.weapon?.enchant_grade || '',
    weapon_evo: Boolean(s?.weapon?.is_evolved),
    weapon_sig_stage: Number(s?.weapon?.signature_stage || 0),
    weapon_sig_refine: Number(s?.weapon?.signature_refine || 0),
    gem_id: s?.gem_id || s?.gem?.item_id || null,
    gem_grade: s?.gem?.enchant_grade || '',
    gem_evo: Boolean(s?.gem?.is_evolved),
    gem_sig_stage: Number(s?.gem?.signature_stage || 0),
    gem_sig_refine: Number(s?.gem?.signature_refine || 0),
    soul_id: s?.soul_id || s?.soul?.item_id || null,
    soul_grade: s?.soul?.enchant_grade || '',
    soul_evo: Boolean(s?.soul?.is_evolved),
    soul_sig_stage: Number(s?.soul?.signature_stage || 0),
    soul_sig_refine: Number(s?.soul?.signature_refine || 0),
  }));
  const canonical = JSON.stringify({
    v: 2,
    u: String(payload.userId || payload.user_id || ''),
    fl: Number(payload.current_floor ?? payload.floor ?? 0),
    att: Number(payload.attempts_today ?? payload.attemptsToday ?? 0),
    dom: payload.domain_id || payload.domain?.domain_id || null,
    sen: payload.sense_id || payload.sense?.sense_id || null,
    rlm: payload.realm_id || payload.realm?.realm_id || null,
    syn: String(payload.synergyText || ''),
    slots: normSlots,
  });
  return crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 12);
}

/**
 * Ket xuat bang doi hinh 3v3 Tam Thu Than Thap (1600x800 WebP).
 */
export async function renderTeamTowerLineupCard(data = {}, opts = {}) {
  const key = `team-tower-card:${data.userId || 'anon'}:${data.sig || 'nosig'}`;
  return withCanvasRenderSlot(key, async () => {
    const { canvas, ctx } = createConfiguredCanvas(WIDTH, HEIGHT, 'team_battle', {
      mode: 'scale',
      scale: 1,
      webpQuality: Number(opts.webpQuality) || 90,
      ...(opts.overrides || {}),
    });

    // 1. Nen Tam Thu Than Thap toi diu + vien hao quang
    const bgImg = await safeLoadImage('cdn_webp/banner_tri_beast_tower.webp');
    if (!drawCoverBackground(ctx, bgImg, WIDTH, HEIGHT, 0.72)) {
      const grad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
      grad.addColorStop(0, '#0f0b1f');
      grad.addColorStop(0.5, '#1b112c');
      grad.addColorStop(1, '#0b1022');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    // Subtle atmospheric radial accent
    const rad = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.16, 40, WIDTH * 0.5, HEIGHT * 0.45, 920);
    rad.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
    rad.addColorStop(0.5, 'rgba(139, 92, 246, 0.08)');
    rad.addColorStop(1, 'rgba(2, 6, 23, 0.45)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const floor = Math.max(0, Number(data.current_floor ?? data.floor ?? 0));
    const maxFloor = Math.max(1, Number(data.max_floor ?? 300));
    const attemptsUsed = Math.max(0, Number(data.attempts_today ?? data.attemptsToday ?? 0));
    const dailyLimit = Math.max(1, Number(data.daily_limit ?? 5));
    const attemptsRemaining = Math.max(0, Number(data.attempts_remaining ?? (dailyLimit - attemptsUsed)));
    const username = sanitizeText(data.username || 'Tu Sĩ');
    const slots = Array.isArray(data.slots) ? data.slots.slice(0, 3) : [];
    const totalCp = Math.round(
      Number(data.total_cp)
      || slots.reduce((s, x) => s + Number(x?.cp ?? x?.power_score ?? x?.pet?.power_score ?? 0), 0),
    );
    const synergyText = sanitizeText(data.synergy_text || data.synergies?.summaryText || 'Chưa kích hoạt cộng hưởng');

    // 2. Header bar (x=28, y=18, w=1544, h=74)
    drawPill(ctx, 28, 18, WIDTH - 56, 74, 'rgba(12, 10, 26, 0.86)', 'rgba(245, 158, 11, 0.42)', 16);

    const crestImg = await safeLoadImage('cdn_webp/v22_tri_beast_tower_crest.webp');
    if (crestImg) {
      drawRoundedIconCover(ctx, crestImg, 42, 27, 56, 12);
    }

    ctx.save();
    ctx.fillStyle = '#fef3c7';
    ctx.font = `700 25px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const titleStr = `Tam Thú Thần Tháp • Tầng ${floor}/${maxFloor}`;
    drawAutoFitSingleLineText(ctx, titleStr, 114, 42, 620, {
      maxFont: 25,
      minFont: 18,
      weight: 'bold',
      align: 'left',
      color: '#fef3c7',
    });

    const subHeaderStr = `${username} • Tổng Lực Chiến: ${totalCp.toLocaleString('en-US')} CP`;
    drawAutoFitSingleLineText(ctx, subHeaderStr, 114, 71, 650, {
      maxFont: 16,
      minFont: 12,
      weight: '600',
      align: 'left',
      color: '#cbd5e1',
    });

    // Synergy badge & Attempts pill on top-right
    const attemptsStr = `Lượt: ${attemptsRemaining}/${dailyLimit}`;
    drawPill(ctx, WIDTH - 208, 28, 166, 54, 'rgba(30, 41, 59, 0.92)', 'rgba(56, 189, 248, 0.55)', 12);
    drawAutoFitSingleLineText(ctx, attemptsStr, WIDTH - 125, 55, 148, {
      maxFont: 18,
      minFont: 13,
      weight: 'bold',
      align: 'center',
      color: '#e0f2fe',
    });

    const synBoxX = 770;
    const synBoxW = WIDTH - 208 - 14 - synBoxX;
    drawPill(ctx, synBoxX, 28, synBoxW, 54, 'rgba(39, 22, 66, 0.88)', 'rgba(192, 132, 252, 0.52)', 12);
    drawAutoFitSingleLineText(ctx, `Cộng Hưởng: ${synergyText}`, synBoxX + synBoxW / 2, 55, synBoxW - 24, {
      maxFont: 16,
      minFont: 11,
      weight: '600',
      align: 'center',
      color: '#f3e8ff',
    });
    ctx.restore();

    // 3. Three equal Slot cards side-by-side
    const CARD_Y = 108;
    const CARD_H = 668;
    const CARD_W = 502;
    const CARD_XS = [28, 549, 1070];

    const domainInfo = data.domain || (data.domain_id ? DOMAIN_BY_ID[data.domain_id] : null) || null;
    const senseInfo = data.sense || (data.sense_id ? DIVINE_SENSE_BY_ID[data.sense_id] : null) || null;
    const realmInfo = data.realm || (data.realm_id ? DIVINE_REALM_BY_ID[data.realm_id] : null) || null;

    // Preload slot images in parallel
    const slotAssets = await Promise.all(
      [0, 1, 2].map(async (idx) => {
        const slotData = slots[idx] || null;
        const pet = slotData?.pet || slotData || null;
        if (!pet || !pet.pet_type) return { slotData: null, petImg: null, gearImgs: [null, null, null] };
        const petPath = resolvePetSplashAsset(
          pet.pet_type,
          Boolean(pet.is_evolved),
          'pets/hoa_thach_nham_nham.webp',
          Boolean(pet.is_hon_nguyen),
        );
        const gearList = [
          slotData?.weapon || (slotData?.weapon_id ? EQUIPMENT_BY_ID[slotData.weapon_id] : null),
          slotData?.gem || (slotData?.gem_id ? EQUIPMENT_BY_ID[slotData.gem_id] : null),
          slotData?.soul || (slotData?.soul_id ? EQUIPMENT_BY_ID[slotData.soul_id] : null),
        ];
        const [petImg, ...gearImgs] = await Promise.all([
          safeLoadImage(petPath),
          ...gearList.map((g) => safeLoadImage(g ? resolveEquipItemAsset(g) : null)),
        ]);
        return { slotData, pet, gearList, petImg, gearImgs };
      }),
    );

    const [domImg, senseImg, realmImg] = await Promise.all([
      safeLoadImage(domainInfo ? resolveDomainVisualAsset('domain', domainInfo.domain_id || data.domain_id, domainInfo) : null),
      safeLoadImage(senseInfo ? resolveDomainVisualAsset('sense', senseInfo.sense_id || data.sense_id, senseInfo) : null),
      safeLoadImage(realmInfo ? resolveDomainVisualAsset('realm', realmInfo.realm_id || data.realm_id, realmInfo) : null),
    ]);

    for (let idx = 0; idx < 3; idx++) {
      const cx = CARD_XS[idx];
      const isLeader = idx === 0;
      const { slotData, pet, gearList = [null, null, null], petImg, gearImgs = [null, null, null] } = slotAssets[idx];

      const catPet = pet?.pet_type ? (PET_BY_TYPE[pet.pet_type] || {}) : {};
      const mergedPet = pet ? { ...catPet, ...pet } : null;
      const isHn = Boolean(pet && (pet.is_hon_nguyen || pet.isHonNguyen || pet.hon_nguyen_at));
      const hnPal = isHn ? resolveHonNguyenPalette(mergedPet) : null;
      const rarityKey = normalizeRarityKey(
        pet?.rarity_key || pet?.pet_rarity || catPet.rarity_key || (isHn ? 'hon_nguyen' : 'common'),
      );
      const accent = hnPal ? hnPal.frameBorder[0] : (isLeader ? '#f59e0b' : (RARITY_ACCENT[rarityKey] || '#60a5fa'));

      // Card container
      ctx.save();
      drawRoundRect(ctx, cx, CARD_Y, CARD_W, CARD_H, 20);
      const cardGrad = ctx.createLinearGradient(cx, CARD_Y, cx, CARD_Y + CARD_H);
      cardGrad.addColorStop(0, hnPal ? hnPal.slotBg[0] : (isLeader ? 'rgba(34, 21, 52, 0.92)' : 'rgba(18, 22, 42, 0.90)'));
      cardGrad.addColorStop(1, 'rgba(10, 12, 24, 0.94)');
      ctx.fillStyle = cardGrad;
      ctx.fill();
      ctx.strokeStyle = hnPal ? `${hnPal.frameBorder[0]}b8` : (isLeader ? 'rgba(245, 158, 11, 0.72)' : 'rgba(148, 163, 184, 0.35)');
      ctx.lineWidth = isLeader || isHn ? 2.2 : 1.5;
      ctx.stroke();
      ctx.restore();

      // Top Role badge & Element / Enchant tags
      const roleTitle = isLeader ? 'Đội Trưởng #1' : `Chiến Tướng #${idx + 1}`;
      drawPill(
        ctx,
        cx + 16,
        CARD_Y + 14,
        166,
        34,
        isLeader ? 'rgba(217, 119, 6, 0.28)' : 'rgba(30, 41, 59, 0.85)',
        isLeader ? 'rgba(251, 191, 36, 0.65)' : 'rgba(148, 163, 184, 0.35)',
        10,
      );
      drawAutoFitSingleLineText(ctx, roleTitle, cx + 99, CARD_Y + 31, 150, {
        maxFont: 15,
        minFont: 11,
        weight: 'bold',
        align: 'center',
        color: isLeader ? '#fde68a' : '#e2e8f0',
      });

      if (!pet || !pet.pet_type) {
        drawAutoFitSingleLineText(ctx, 'Chưa Chọn Linh Thú', cx + CARD_W / 2, CARD_Y + CARD_H / 2, CARD_W - 60, {
          maxFont: 22,
          minFont: 16,
          weight: '600',
          align: 'center',
          color: '#64748b',
        });
        continue;
      }

      const element = sanitizeText(pet.element || catPet.element || 'Thổ');
      const elColor = ELEMENT_FILL[element] || ELEMENT_COLORS?.[element] || '#94a3b8';
      const grade = String(pet.enchant_grade || 'D').toUpperCase();
      const gradeColor = GRADE_COLORS[grade] || '#94a3b8';

      // Element pill
      drawPill(ctx, cx + 192, CARD_Y + 14, 108, 34, 'rgba(15, 23, 42, 0.88)', elColor, 10);
      drawAutoFitSingleLineText(ctx, `Hệ ${element}`, cx + 246, CARD_Y + 31, 96, {
        maxFont: 14,
        minFont: 11,
        weight: '600',
        align: 'center',
        color: elColor,
      });

      // Pet CP pill top-right
      const slotCp = Math.round(Number(slotData?.cp ?? pet.power_score ?? 0));
      drawPill(ctx, cx + 310, CARD_Y + 14, 176, 34, 'rgba(15, 23, 42, 0.90)', accent, 10);
      drawAutoFitSingleLineText(ctx, `${slotCp.toLocaleString('en-US')} CP`, cx + 398, CARD_Y + 31, 160, {
        maxFont: 15,
        minFont: 11,
        weight: 'bold',
        align: 'center',
        color: '#fef08a',
      });

      // Pet Splash Frame (C1 Silky Velvet cho Hồn Nguyên)
      const artH = isLeader ? 256 : 316;
      const artY = CARD_Y + 58;
      const artX = cx + 22;
      const artW = CARD_W - 44;

      if (hnPal) {
        drawHonNguyenPetFrame(ctx, artX, artY, artW, artH, 16, hnPal, { allowShadowBlur: false });
      } else {
        ctx.save();
        drawRoundRect(ctx, artX, artY, artW, artH, 16);
        const artRad = ctx.createRadialGradient(
          artX + artW / 2,
          artY + artH / 2,
          18,
          artX + artW / 2,
          artY + artH / 2,
          artW * 0.56,
        );
        artRad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
        artRad.addColorStop(0.55, 'rgba(30, 41, 59, 0.55)');
        artRad.addColorStop(1, 'rgba(8, 12, 24, 0.82)');
        ctx.fillStyle = artRad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }

      if (petImg) {
        drawAspectFitImage(ctx, petImg, artX + 12, artY + 8, artW - 24, artH - 16);
      }

      // Enchant Grade badge overlay at top-left of art frame
      drawPill(ctx, artX + 12, artY + 12, 54, 30, 'rgba(15, 23, 42, 0.92)', gradeColor, 8);
      drawAutoFitSingleLineText(ctx, `[${grade}]`, artX + 39, artY + 27, 46, {
        maxFont: 15,
        minFont: 11,
        weight: 'bold',
        align: 'center',
        color: gradeColor,
      });

      if (isHn && pet.pet_type) {
        await drawHonNguyenPortraitCrest(ctx, pet.pet_type, artX + artW - 30, artY + 30, 22, {
          pet: mergedPet,
          palette: hnPal,
        });
      }

      // Pet Name + Meta block
      const nameY = artY + artH + 22;
      const petName = sanitizeText(pet.pet_name || catPet.pet_name || pet.pet_type);
      drawAutoFitSingleLineText(ctx, petName, cx + CARD_W / 2, nameY, CARD_W - 40, {
        maxFont: 21,
        minFont: 14,
        weight: 'bold',
        align: 'center',
        color: '#f8fafc',
      });

      const evoLabel = pet.is_hon_nguyen
        ? ' • Hồn Nguyên'
        : (pet.is_evolved ? ' • Chân Thần' : '');
      const statsSub = `Lv.${Math.max(1, Number(pet.level || 1))} • ${Math.max(1, Number(pet.star || 1))}★${evoLabel}`;
      drawAutoFitSingleLineText(ctx, statsSub, cx + CARD_W / 2, nameY + 26, CARD_W - 44, {
        maxFont: 15,
        minFont: 11,
        weight: '600',
        align: 'center',
        color: hnPal ? hnPal.labelColor : '#cbd5e1',
      });

      // 3 Pháp Bảo Row (3 side-by-side mini cards)
      const gearRowY = nameY + 46;
      const gearSlotW = 148;
      const gearSlotH = 128;
      const gearGap = 11;
      const gearStartX = cx + (CARD_W - (gearSlotW * 3 + gearGap * 2)) / 2;
      const slotLabels = ['Vũ Khí', 'Bảo Ngọc', 'Chiến Hồn'];

      for (let gi = 0; gi < 3; gi++) {
        const gx = gearStartX + gi * (gearSlotW + gearGap);
        const gear = gearList[gi];
        const gImg = gearImgs[gi];
        const gGrade = gear ? String(gear.enchant_grade || 'D').toUpperCase() : '';
        const gColor = gear ? (GRADE_COLORS[gGrade] || '#94a3b8') : 'rgba(100, 116, 139, 0.25)';
        const cuuCucStage = gear ? resolveCuuCucStage(gear) : 0;
        let cuuCucStyle = cuuCucStage > 0 ? getCuuCucStageVisualStyle(cuuCucStage, gear || mergedPet) : null;

        if (cuuCucStage > 0) {
          cuuCucStyle = drawCuuCucSlotBox(ctx, gx, gearRowY, gearSlotW, gearSlotH, 12, cuuCucStage, {
            item: gear,
            pet: mergedPet,
            thumbX: gx + (gearSlotW - 58) / 2,
            thumbY: gearRowY + 24,
            thumbSize: 58,
            textZoneHeight: 38,
          });
        } else {
          drawPill(ctx, gx, gearRowY, gearSlotW, gearSlotH, 'rgba(15, 23, 42, 0.86)', gColor, 12);
        }
        drawAutoFitSingleLineText(ctx, slotLabels[gi], gx + gearSlotW / 2, gearRowY + 14, gearSlotW - 14, {
          maxFont: 12,
          minFont: 10,
          weight: '600',
          align: 'center',
          color: cuuCucStyle ? cuuCucStyle.text : '#94a3b8',
        });

        if (gear && gImg) {
          drawAspectFitImage(ctx, gImg, gx + (gearSlotW - 58) / 2, gearRowY + 24, 58, 58);
        } else {
          drawPill(ctx, gx + (gearSlotW - 48) / 2, gearRowY + 30, 48, 48, 'rgba(30, 41, 59, 0.55)', null, 10);
        }

        const gName = gear ? sanitizeText(gear.item_name || gear.item_id) : 'Trống';
        ctx.save();
        ctx.font = `600 12px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = gear ? '#f1f5f9' : '#64748b';
        ctx.fillText(truncateText(ctx, gName, gearSlotW - 14), gx + gearSlotW / 2, gearRowY + 97);
        if (gear) {
          ctx.fillStyle = cuuCucStyle ? cuuCucStyle.text : (GRADE_COLORS[gGrade] || '#cbd5e1');
          ctx.font = `700 12px ${FONT_FAMILY}`;
          const suffix = cuuCucStage > 0 ? ` • D${cuuCucStage}` : (gear.is_evolved ? ' • CT' : '');
          ctx.fillText(`Ấn [${gGrade}]${suffix}`, gx + gearSlotW / 2, gearRowY + 115);
        }
        ctx.restore();
      }

      // Slot #1 Domain / Sense / Realm Trio Strip OR Slot #2/#3 Synergy/Bond Footer
      const footerY = gearRowY + gearSlotH + 14;
      const footerH = CARD_Y + CARD_H - 14 - footerY;
      if (isLeader) {
        const leaderDomCuu = Math.max(
          resolveCuuCucStage(domainInfo),
          resolveCuuCucStage(senseInfo),
          resolveCuuCucStage(realmInfo),
        );
        const leaderDomStyle = leaderDomCuu > 0
          ? drawCuuCucSlotBox(ctx, cx + 18, footerY, CARD_W - 36, footerH, 12, leaderDomCuu, {
            item: domainInfo || senseInfo || realmInfo,
            pet: mergedPet,
          })
          : null;
        if (!leaderDomStyle) {
          drawPill(ctx, cx + 18, footerY, CARD_W - 36, footerH, 'rgba(24, 16, 44, 0.90)', 'rgba(245, 158, 11, 0.45)', 12);
        }
        const domEntries = [
          { label: 'Linh Vực', item: domainInfo, img: domImg },
          { label: 'Thần Thức', item: senseInfo, img: senseImg },
          { label: 'Thần Cảnh', item: realmInfo, img: realmImg },
        ];
        const cellW = (CARD_W - 52) / 3;
        for (let di = 0; di < 3; di++) {
          const dx = cx + 26 + di * cellW;
          const de = domEntries[di];
          if (de.img) {
            drawRoundedIconCover(ctx, de.img, dx + 4, footerY + (footerH - 42) / 2, 42, 8);
          } else {
            drawPill(ctx, dx + 4, footerY + (footerH - 42) / 2, 42, 42, 'rgba(30, 41, 59, 0.65)', null, 8);
          }
          ctx.save();
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = leaderDomStyle ? leaderDomStyle.labelColor : '#fbbf24';
          ctx.font = `700 11px ${FONT_FAMILY}`;
          ctx.fillText(de.label, dx + 52, footerY + footerH / 2 - 10);
          ctx.fillStyle = de.item ? '#e2e8f0' : '#64748b';
          ctx.font = `600 12px ${FONT_FAMILY}`;
          ctx.fillText(truncateText(ctx, de.item ? de.item.name : 'Chưa gắn', cellW - 58), dx + 52, footerY + footerH / 2 + 10);
          ctx.restore();
        }
      } else if (footerH >= 36) {
        drawPill(ctx, cx + 18, footerY, CARD_W - 36, footerH, 'rgba(15, 23, 42, 0.72)', 'rgba(148, 163, 184, 0.22)', 12);
        const bondTier = Math.max(0, Number(pet.affection_tier || 0));
        const subBadge = bondTier > 0
          ? `Thiện Cảm Bậc ${bondTier} • Vai trò: Hộ Vệ Tam Thú`
          : 'Vai trò: Hộ Vệ Tam Thú';
        drawAutoFitSingleLineText(ctx, subBadge, cx + CARD_W / 2, footerY + footerH / 2, CARD_W - 56, {
          maxFont: 14,
          minFont: 11,
          weight: '600',
          align: 'center',
          color: '#94a3b8',
        });
      }
    }

    return encodeCanvas(canvas, 'webp', Number(opts.webpQuality) || 90);
  });
}
