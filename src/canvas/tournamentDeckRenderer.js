/**
 * src/canvas/tournamentDeckRenderer.js
 * Ket xuat bang chon 3 The Co Duyen / Linh Thu Khoi Dau (1500x750 WebP, 1.5x High-DPI tren goc 1000x500).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as drawUtils from './drawUtils.js';
import {
  loadImageSafe,
  drawRoundRect,
  drawCoverBackground,
  truncateText,
  wrapTextLines,
  sanitizeText,
  drawAutoFitSingleLineText,
  drawStarSparkle,
  resolveHonNguyenPalette,
  fillSilkyVelvetSurface,
  drawHonNguyenPetFrame,
  getCuuCucStageVisualStyle,
  resolveAssetPath,
  resolvePetSplashAsset,
  resolveEquipItemAsset,
  encodeCanvas,
  createConfiguredCanvas,
  extractCanvasOverrides,
  withCanvasRenderSlot,
  FONT_FAMILY,
} from './drawUtils.js';
import { RARITY_STYLES, ELEMENT_COLORS } from './wikiRenderer.js';
import {
  PET_BY_TYPE,
  EQUIPMENT_BY_ID,
  DOMAIN_BY_ID,
  DIVINE_SENSE_BY_ID,
  DIVINE_REALM_BY_ID,
} from '../data/catalog.js';
import {
  TOURNAMENT_BANNER_FILE,
  TOURNAMENT_CREST_FILE,
  TOURNAMENT_CARD_ICONS,
} from '../data/v22TournamentCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../../');

const drawImageCrispSafe = drawUtils.drawImageCrisp
  || ((ctx, img, x, y, w, h) => ctx.drawImage(img, x, y, w, h));

const LOGICAL_W = 1000;
const LOGICAL_H = 500;
const HEADER_H = 52;
const CARD_X = [20, 344, 668];
const CARD_Y = 64;
const CARD_W = 312;
const CARD_H = 424;
const ART_FRAME_SIZE = 204;

function parseColonSuffix(cardId) {
  const s = String(cardId || '').trim();
  const idx = s.lastIndexOf(':');
  return idx >= 0 ? s.slice(idx + 1).trim() : '';
}

function toProjectRelAsset(candidate) {
  if (!candidate) return null;
  const raw = String(candidate).trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!raw) return null;

  const candidates = [];
  if (raw.startsWith('assets/')) {
    candidates.push(raw);
    candidates.push(raw.slice('assets/'.length));
  } else {
    candidates.push(`assets/${raw}`);
    candidates.push(raw);
  }

  for (const c of candidates) {
    const abs = path.resolve(PROJECT_ROOT, c);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return path.relative(PROJECT_ROOT, abs).replace(/\\/g, '/');
    }
    const viaResolver = resolveAssetPath(c);
    if (viaResolver && fs.existsSync(viaResolver)) {
      return path.relative(PROJECT_ROOT, viaResolver).replace(/\\/g, '/');
    }
  }
  return null;
}

function resolveFirstExistingAsset(candidates = [], fallback = 'assets/cdn_webp/tourn_card_blessing.webp') {
  for (const cand of candidates) {
    const found = toProjectRelAsset(cand);
    if (found) return found;
  }
  return toProjectRelAsset(fallback) || fallback;
}

function resolveDomainLikeAsset(id, fallback = 'assets/domains/domain_common_1.webp', signatureStage = null) {
  const clean = String(id || '').trim();
  if (!clean) return resolveFirstExistingAsset([fallback]);
  const sigStage = signatureStage !== null && signatureStage !== undefined
    ? Math.max(1, Math.min(3, Number(signatureStage || 1)))
    : null;
  return resolveFirstExistingAsset([
    sigStage ? `assets/domains/${clean}_s${sigStage}.webp` : null,
    clean.startsWith('sig_') ? `assets/domains/${clean}_s1.webp` : null,
    `assets/domains/${clean}.webp`,
    `assets/domains/${clean}.png`,
    fallback,
  ]);
}

function resolveEquipVisualPath(itemId, isEvolved = false, signatureStage = 1) {
  const clean = String(itemId || '').trim();
  if (!clean) return resolveFirstExistingAsset([TOURNAMENT_CARD_ICONS.weapon]);
  const sigStage = Math.max(1, Math.min(3, Number(signatureStage || 1)));
  const resolved = resolveEquipItemAsset({ item_id: clean, is_evolved: Boolean(isEvolved), signature_stage: sigStage });
  return resolveFirstExistingAsset([
    resolved,
    isEvolved ? `assets/items/${clean}_evo.webp` : null,
    `assets/items/signatures/${clean}_s${sigStage}.webp`,
    `assets/items/${clean}.webp`,
    `assets/items/${clean}.png`,
    TOURNAMENT_CARD_ICONS.weapon,
  ]);
}

function resolvePetVisualPath(petType, { evolved = false, honNguyen = false } = {}) {
  const clean = String(petType || '').trim();
  if (!clean) return resolveFirstExistingAsset(['assets/pets/hoa_thach_nham_nham.webp']);
  const resolved = resolvePetSplashAsset(clean, evolved, 'pets/hoa_thach_nham_nham.webp', honNguyen);
  return resolveFirstExistingAsset([
    honNguyen ? `assets/pets/${clean}_hon_nguyen.webp` : null,
    honNguyen ? `assets/pets/${clean}_hn.webp` : null,
    evolved ? `assets/pets/${clean}_evo.webp` : null,
    resolved,
    `assets/pets/${clean}.webp`,
    `assets/pets/${clean}.png`,
    'assets/pets/hoa_thach_nham_nham.webp',
  ]);
}

/**
 * Resolves real existing disk asset path(s) for all 5 tournament card groups.
 * Returns a string path relative to project root, or an array of 3 paths for triads.
 */
export function resolveTournamentCardVisual(card) {
  if (!card || typeof card !== 'object') {
    return resolveFirstExistingAsset([TOURNAMENT_CARD_ICONS.blessing]);
  }
  const eff = card.effect || {};
  const kind = String(eff.kind || '').trim();

  if (card.deck_kind === 'starter_pet' || card.category === 'starter_pet') {
    const pt = card.pet_type || parseColonSuffix(card.card_id);
    return resolvePetVisualPath(pt, { evolved: false, honNguyen: false });
  }

  switch (kind) {
    case 'equip_item':
      return resolveEquipVisualPath(eff.item_id, Boolean(eff.is_evolved), 1);
    case 'equip_signature':
      return resolveEquipVisualPath(eff.item_id, false, eff.signature_stage || 1);
    case 'awaken_signature':
      return resolveEquipVisualPath(eff.item_id, false, eff.next_stage || eff.signature_stage || 2);
    case 'equip_signature_domain':
      return resolveDomainLikeAsset(eff.entity_id, 'assets/domains/domain_unique_1.webp', eff.signature_stage || 1);
    case 'awaken_signature_domain':
      return resolveDomainLikeAsset(eff.entity_id, 'assets/domains/domain_unique_1.webp', eff.next_stage || eff.signature_stage || 2);
    case 'equip_domain':
      return resolveDomainLikeAsset(eff.domain_id);
    case 'equip_sense':
      return resolveDomainLikeAsset(eff.sense_id, 'assets/domains/sense_common_1.webp');
    case 'equip_realm':
      return resolveDomainLikeAsset(eff.realm_id, 'assets/domains/realm_common_1.webp');
    case 'equip_domain_triad':
      return [
        resolveDomainLikeAsset(eff.domain_id, 'assets/domains/domain_unique_1.webp'),
        resolveDomainLikeAsset(eff.sense_id, 'assets/domains/sense_unique_1.webp'),
        resolveDomainLikeAsset(eff.realm_id, 'assets/domains/realm_unique_1.webp'),
      ];
    case 'ascend_chan_than_pet': {
      const pt = eff.suppressed_hong_ho_evo ? 'cuu_vi_hong_ho' : (eff.target_pet_type || card.pet_type || parseColonSuffix(card.card_id));
      return resolvePetVisualPath(pt, { evolved: true, honNguyen: false });
    }
    case 'loosen_hong_ho_seal': {
      return resolvePetVisualPath('cuu_vi_hong_ho', { evolved: true, honNguyen: false });
    }
    case 'ascend_hon_nguyen_pet': {
      const pt = eff.target_pet_type || card.pet_type || parseColonSuffix(card.card_id);
      return resolvePetVisualPath(pt, { evolved: true, honNguyen: true });
    }
    case 'ascend_chan_than_weapon': {
      const wid = eff.weapon_id || parseColonSuffix(card.card_id);
      return resolveEquipVisualPath(wid, true);
    }
    case 'ascend_chan_than_gem': {
      const gid = eff.gem_id || parseColonSuffix(card.card_id);
      return resolveEquipVisualPath(gid, true);
    }
    case 'ascend_chan_than_soul': {
      const sid = eff.soul_id || parseColonSuffix(card.card_id);
      return resolveEquipVisualPath(sid, true);
    }
    case 'ascend_full_chan_than_set': {
      const trio = [
        resolveEquipVisualPath(eff.weapon_id, true),
        resolveEquipVisualPath(eff.gem_id, false),
        resolveEquipVisualPath(eff.soul_id, false),
      ].filter(Boolean);
      return trio.length === 3 ? trio : (trio[0] || resolveFirstExistingAsset([TOURNAMENT_CARD_ICONS.ascension]));
    }
    case 'blessing_stats':
      return resolveFirstExistingAsset([TOURNAMENT_CARD_ICONS.blessing, 'assets/cdn_webp/tourn_card_blessing.webp']);
    case 'awaken_pet':
      return resolveFirstExistingAsset(['assets/shop/pet_star_stone.webp', TOURNAMENT_CARD_ICONS.blessing]);
    case 'upgrade_enchant_step':
      return resolveFirstExistingAsset(['assets/shop/enchant_stone.webp', TOURNAMENT_CARD_ICONS.blessing]);
    case 'set_enchant_s':
      return resolveFirstExistingAsset([
        'assets/items/enchant_stone_absolute.webp',
        'assets/shop/enchant_stone_absolute.webp',
        TOURNAMENT_CARD_ICONS.blessing,
      ]);
    case 'mythic_seal_stack':
      return resolveFirstExistingAsset([
        'assets/shop/chaos_essence_shard.webp',
        TOURNAMENT_CARD_ICONS.blessing,
      ]);
    default:
      return resolveFirstExistingAsset([card.icon_file, TOURNAMENT_CARD_ICONS.blessing]);
  }
}

function resolveCardVisualMeta(card, contextPet = null) {
  const eff = card?.effect || {};
  const kind = String(eff.kind || '').trim();

  if (card?.deck_kind === 'starter_pet' || card?.category === 'starter_pet') {
    const petMeta = PET_BY_TYPE[card.pet_type] || {};
    return {
      rarityKey: card.suppress_fuyumi_supreme ? 'unique_supreme' : (card.rarity_key || petMeta.rarity_key || 'mythic'),
      categoryLabel: 'LINH THÚ',
      element: card.element || petMeta.element || '',
      enchantGrade: card.enchant_grade || 'B',
    };
  }

  switch (kind) {
    case 'equip_item': {
      const cat = EQUIPMENT_BY_ID[eff.item_id] || {};
      const slot = eff.slot || cat.item_type || 'weapon';
      const slotName = slot === 'weapon' ? 'VŨ KHÍ' : (slot === 'gem' ? 'BẢO NGỌC' : 'CHIẾN HỒN');
      const rk = eff.is_evolved
        ? 'evolved_supreme'
        : (cat.is_unique ? 'unique_supreme' : (cat.rarity_key || 'rare'));
      return {
        rarityKey: rk,
        categoryLabel: slotName,
        element: cat.element || '',
        enchantGrade: eff.enchant_grade || 'B',
      };
    }
    case 'equip_signature': {
      const cat = EQUIPMENT_BY_ID[eff.item_id] || {};
      return {
        rarityKey: 'cuu_cuc_s1',
        categoryLabel: 'CỨU CỰC',
        element: cat.element || '',
        enchantGrade: eff.enchant_grade || 'S',
      };
    }
    case 'awaken_signature': {
      const cat = EQUIPMENT_BY_ID[eff.item_id] || {};
      const nextS = Number(eff.next_stage || 2);
      return {
        rarityKey: nextS >= 3 ? 'cuu_cuc' : 'cuu_cuc_s2',
        categoryLabel: 'THỨC TỈNH CỨU CỰC',
        element: cat.element || '',
        enchantGrade: 'S',
      };
    }
    case 'equip_signature_domain': {
      const slot = eff.slot || 'domain';
      const cat = (slot === 'domain' ? DOMAIN_BY_ID[eff.entity_id] : (slot === 'sense' ? DIVINE_SENSE_BY_ID[eff.entity_id] : DIVINE_REALM_BY_ID[eff.entity_id])) || {};
      return {
        rarityKey: 'cuu_cuc_s1',
        categoryLabel: 'HUYẾT VỰC CỨU CỰC',
        element: cat.element || '',
        enchantGrade: eff.enchant_grade || 'S',
      };
    }
    case 'awaken_signature_domain': {
      const slot = eff.slot || 'domain';
      const cat = (slot === 'domain' ? DOMAIN_BY_ID[eff.entity_id] : (slot === 'sense' ? DIVINE_SENSE_BY_ID[eff.entity_id] : DIVINE_REALM_BY_ID[eff.entity_id])) || {};
      const nextS = Number(eff.next_stage || 2);
      return {
        rarityKey: nextS >= 3 ? 'cuu_cuc' : 'cuu_cuc_s2',
        categoryLabel: 'THỨC TỈNH HUYẾT VỰC',
        element: cat.element || '',
        enchantGrade: 'S',
      };
    }
    case 'equip_domain': {
      const dom = DOMAIN_BY_ID[eff.domain_id] || {};
      return {
        rarityKey: dom.is_unique ? 'unique_supreme' : (dom.rarity_key || 'epic'),
        categoryLabel: 'LINH VỰC',
        element: dom.element || '',
        enchantGrade: '',
      };
    }
    case 'equip_sense': {
      const sense = DIVINE_SENSE_BY_ID[eff.sense_id] || {};
      return {
        rarityKey: sense.is_unique ? 'unique_supreme' : (sense.rarity_key || 'epic'),
        categoryLabel: 'THẦN THỨC',
        element: sense.element || '',
        enchantGrade: '',
      };
    }
    case 'equip_realm': {
      const realm = DIVINE_REALM_BY_ID[eff.realm_id] || {};
      return {
        rarityKey: realm.is_unique ? 'unique_supreme' : (realm.rarity_key || 'mythic'),
        categoryLabel: 'THẦN CẢNH',
        element: realm.element || '',
        enchantGrade: '',
      };
    }
    case 'equip_domain_triad': {
      const dom = DOMAIN_BY_ID[eff.domain_id] || {};
      return {
        rarityKey: 'hon_nguyen',
        categoryLabel: 'TAM VỊ LÃNH ĐỊA',
        element: dom.element || 'Hỗn Độn',
        enchantGrade: 'S',
      };
    }
    case 'ascend_chan_than_pet': {
      const petMeta = PET_BY_TYPE[eff.suppressed_hong_ho_evo ? 'cuu_vi_hong_ho' : eff.target_pet_type] || {};
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'CHÂN THẦN',
        element: petMeta.element || contextPet?.element || '',
        enchantGrade: contextPet?.enchant_grade || 'A',
      };
    }
    case 'loosen_hong_ho_seal': {
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'GIẢI ẤN CHÂN THẦN',
        element: 'Hỗn Độn',
        enchantGrade: contextPet?.enchant_grade || 'S',
      };
    }
    case 'ascend_hon_nguyen_pet': {
      const petMeta = PET_BY_TYPE[eff.target_pet_type] || {};
      const isFuyumiHn = eff.target_pet_type === 'cuu_vi_hong_ho' && Boolean(eff.allow_fuyumi_hon_nguyen);
      return {
        rarityKey: isFuyumiHn ? 'supreme' : 'hon_nguyen',
        categoryLabel: isFuyumiHn ? 'HỒN NGUYÊN CHÍ TÔN' : 'HỒN NGUYÊN',
        element: petMeta.element || contextPet?.element || '',
        enchantGrade: 'S',
      };
    }
    case 'ascend_chan_than_weapon': {
      const wCat = EQUIPMENT_BY_ID[eff.weapon_id] || {};
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'THẦN BINH',
        element: wCat.element || '',
        enchantGrade: 'S',
      };
    }
    case 'ascend_chan_than_gem': {
      const gCat = EQUIPMENT_BY_ID[eff.gem_id] || {};
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'BẢO NGỌC CHÂN THẦN',
        element: gCat.element || '',
        enchantGrade: 'S',
      };
    }
    case 'ascend_chan_than_soul': {
      const sCat = EQUIPMENT_BY_ID[eff.soul_id] || {};
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'CHIẾN HỒN CHÂN THẦN',
        element: sCat.element || '',
        enchantGrade: 'S',
      };
    }
    case 'ascend_full_chan_than_set': {
      const wCat = EQUIPMENT_BY_ID[eff.weapon_id] || {};
      return {
        rarityKey: 'evolved_supreme',
        categoryLabel: 'TRỌN BỘ S',
        element: wCat.element || contextPet?.element || '',
        enchantGrade: 'S',
      };
    }
    case 'mythic_seal_stack':
      return {
        rarityKey: 'supreme',
        categoryLabel: 'ẤN THẦN THOẠI',
        element: '',
        enchantGrade: 'S',
      };
    case 'set_enchant_s':
      return {
        rarityKey: 'mythic',
        categoryLabel: 'TUYỆT ẤN S',
        element: '',
        enchantGrade: 'S',
      };
    case 'upgrade_enchant_step':
      return {
        rarityKey: 'epic',
        categoryLabel: 'KHẮC ẤN',
        element: '',
        enchantGrade: eff.maxGrade || 'A',
      };
    case 'awaken_pet':
      return {
        rarityKey: card?.tier_band === 'tier2' ? 'mythic' : 'epic',
        categoryLabel: 'THỨC TỈNH',
        element: contextPet?.element || '',
        enchantGrade: '',
      };
    default: {
      const tb = String(card?.tier_band || 'tier1');
      return {
        rarityKey: tb === 'tier3' ? 'mythic' : (tb === 'tier2' ? 'epic' : 'rare'),
        categoryLabel: 'CHÚC PHÚC',
        element: '',
        enchantGrade: '',
      };
    }
  }
}

function wrapLinesWithTruncation(ctx, text, maxWidth, maxLines) {
  const clean = sanitizeText(text || '').trim();
  if (!clean) return [];

  const wrapped = wrapTextLines(ctx, clean, maxWidth, maxLines);
  const words = clean.split(/\s+/).filter(Boolean);
  const consumedCount = wrapped.join(' ').replace(/\.\.\.|…/g, '').trim().split(/\s+/).filter(Boolean).length;

  if (wrapped.length === maxLines && consumedCount < words.length) {
    const lastIdx = maxLines - 1;
    let last = wrapped[lastIdx].replace(/\.{3}$|…$/, '').trim();
    while (last.length > 0 && ctx.measureText(`${last}...`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    wrapped[lastIdx] = `${last}...`;
  }
  return wrapped;
}

function drawContainedImage(ctx, img, boxX, boxY, boxW, boxH) {
  if (!img || !img.width || !img.height) return;
  const ratio = img.width / img.height;
  let drawW = boxW;
  let drawH = boxW / ratio;
  if (drawH > boxH) {
    drawH = boxH;
    drawW = boxH * ratio;
  }
  const dx = boxX + (boxW - drawW) / 2;
  const dy = boxY + (boxH - drawH) / 2;
  drawImageCrispSafe(ctx, img, dx, dy, drawW, drawH);
}

function drawTriadArtwork(ctx, imgs, frameX, frameY, frameSize, rarityStyle) {
  const topCx = frameX + frameSize / 2;
  const topCy = frameY + 52;
  const leftCx = frameX + 54;
  const leftCy = frameY + 144;
  const rightCx = frameX + frameSize - 54;
  const rightCy = frameY + 144;

  // Connecting triangle aura lines
  ctx.save();
  ctx.strokeStyle = rarityStyle.primary;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(topCx, topCy);
  ctx.lineTo(leftCx, leftCy);
  ctx.lineTo(rightCx, rightCy);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  const slots = [
    { img: imgs[0], cx: topCx, cy: topCy, size: 84, border: '#fbbf24' },
    { img: imgs[1], cx: leftCx, cy: leftCy, size: 80, border: '#38bdf8' },
    { img: imgs[2], cx: rightCx, cy: rightCy, size: 80, border: '#f472b6' },
  ];

  for (const s of slots) {
    const sx = s.cx - s.size / 2;
    const sy = s.cy - s.size / 2;
    ctx.save();
    drawRoundRect(ctx, sx, sy, s.size, s.size, 12);
    ctx.fillStyle = 'rgba(11, 8, 24, 0.90)';
    ctx.fill();
    ctx.strokeStyle = s.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (s.img) {
      ctx.save();
      drawRoundRect(ctx, sx + 3, sy + 3, s.size - 6, s.size - 6, 10);
      ctx.clip();
      drawContainedImage(ctx, s.img, sx + 4, sy + 4, s.size - 8, s.size - 8);
      ctx.restore();
    }
    ctx.restore();
  }
}

async function loadProjectAssetImage(relPath) {
  if (!relPath) return null;
  const abs = path.resolve(PROJECT_ROOT, relPath);
  if (fs.existsSync(abs)) {
    const img = await loadImageSafe(abs, 2000, null);
    if (img) return img;
  }
  return loadImageSafe(relPath, 2000, null);
}

/**
 * Renders the 3-card personal draft board (1500x750 WebP at 1.5x DPI).
 */
export async function renderTournamentDeckCard(deckPayload = {}, options = {}) {
  return withCanvasRenderSlot(async () => {
    const canvasOverrides = extractCanvasOverrides(options, { honorScale: true });
    const { canvas, ctx, dims } = createConfiguredCanvas(
      LOGICAL_W,
      LOGICAL_H,
      { mode: 'scale', scale: 1.5, webpQuality: 85 },
      canvasOverrides,
    );

    const choices = Array.isArray(deckPayload.choices) ? deckPayload.choices.slice(0, 3) : [];
    const currentStage = Number(deckPayload.current_stage || 0);
    const nextStage = Math.min(30, Number(deckPayload.next_stage || (currentStage + 1)));
    const isStarter = deckPayload.deck_kind === 'starter_pet' || currentStage === 0;
    const contextPet = deckPayload.pet || null;

    // Preload background, crest, and all card artwork concurrently
    const resolvedVisuals = choices.map((c) => resolveTournamentCardVisual(c));
    const [bgImg, crestImg, cardImagesList] = await Promise.all([
      loadProjectAssetImage(TOURNAMENT_BANNER_FILE),
      loadProjectAssetImage(TOURNAMENT_CREST_FILE),
      Promise.all(
        resolvedVisuals.map((vis) => {
          if (Array.isArray(vis)) {
            return Promise.all(vis.map((p) => loadProjectAssetImage(p)));
          }
          return loadProjectAssetImage(vis);
        }),
      ),
    ]);

    // 1. Background (darkened arena banner + subtle violet/gold aura)
    if (bgImg) {
      drawCoverBackground(ctx, bgImg, LOGICAL_W, LOGICAL_H, 0.74);
    } else {
      const fallbackBg = ctx.createLinearGradient(0, 0, LOGICAL_W, LOGICAL_H);
      fallbackBg.addColorStop(0, '#0a0716');
      fallbackBg.addColorStop(0.5, '#160d2d');
      fallbackBg.addColorStop(1, '#090614');
      ctx.fillStyle = fallbackBg;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    }

    const auraViolet = ctx.createRadialGradient(210, 120, 20, 210, 120, 420);
    auraViolet.addColorStop(0, 'rgba(139, 92, 246, 0.22)');
    auraViolet.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = auraViolet;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    const auraGold = ctx.createRadialGradient(820, 420, 20, 820, 420, 380);
    auraGold.addColorStop(0, 'rgba(251, 191, 36, 0.16)');
    auraGold.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = auraGold;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // 2. Header Bar (52px)
    ctx.save();
    const hdrGrad = ctx.createLinearGradient(0, 0, LOGICAL_W, 0);
    hdrGrad.addColorStop(0, 'rgba(14, 10, 28, 0.90)');
    hdrGrad.addColorStop(0.5, 'rgba(26, 17, 50, 0.86)');
    hdrGrad.addColorStop(1, 'rgba(14, 10, 28, 0.90)');
    ctx.fillStyle = hdrGrad;
    ctx.fillRect(0, 0, LOGICAL_W, HEADER_H);

    const hdrLine = ctx.createLinearGradient(0, HEADER_H, LOGICAL_W, HEADER_H);
    hdrLine.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
    hdrLine.addColorStop(0.5, 'rgba(251, 191, 36, 0.72)');
    hdrLine.addColorStop(1, 'rgba(236, 72, 153, 0.35)');
    ctx.strokeStyle = hdrLine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, HEADER_H);
    ctx.lineTo(LOGICAL_W, HEADER_H);
    ctx.stroke();

    let titleX = 20;
    if (crestImg) {
      drawImageCrispSafe(ctx, crestImg, 20, 10, 32, 32);
      titleX = 60;
    }

    const headerTitle = isStarter
      ? 'CHỌN LINH THÚ KHỞI ĐẦU'
      : `BỘ THẺ CƠ DUYÊN — ẢI ${nextStage}`;
    drawAutoFitSingleLineText(ctx, headerTitle, titleX, HEADER_H / 2, 430, {
      maxFont: 18.5,
      minFont: 13,
      weight: 'bold',
      align: 'left',
      color: '#fde047',
    });

    const displayUser = sanitizeText(deckPayload.username || `Tu Sĩ #${String(deckPayload.user_id || '').slice(-4) || '0000'}`);
    const petSummary = contextPet?.pet_name
      ? `${contextPet.pet_name} • Lv.${contextPet.level || 60} • ${contextPet.star || 6} Sao • Ấn ${contextPet.enchant_grade || 'B'}`
      : 'Khởi Tạo Đội Hình Ảo (Lv.60 • 6 Sao)';
    drawAutoFitSingleLineText(ctx, `${displayUser}  |  ${petSummary}`, LOGICAL_W - 20, HEADER_H / 2, 470, {
      maxFont: 12.5,
      minFont: 9.0,
      weight: 'bold',
      align: 'right',
      color: '#e2e8f0',
    });
    ctx.restore();

    // 3. Render 3 Side-by-Side Choice Cards
    for (let idx = 0; idx < 3; idx += 1) {
      const card = choices[idx];
      const cx = CARD_X[idx];
      const cy = CARD_Y;

      if (!card) {
        ctx.save();
        drawRoundRect(ctx, cx, cy, CARD_W, CARD_H, 14);
        ctx.fillStyle = 'rgba(15, 11, 28, 0.55)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const meta = resolveCardVisualMeta(card, contextPet);
      const eff = card?.effect || {};
      const effKind = String(eff.kind || '').trim();
      const isCuuCucCard = meta.rarityKey.startsWith('cuu_cuc')
        || ['equip_signature', 'awaken_signature', 'equip_signature_domain', 'awaken_signature_domain'].includes(effKind);
      const isHnCard = meta.rarityKey === 'hon_nguyen' || effKind === 'ascend_hon_nguyen_pet';
      const c1Stage = Math.min(3, Math.max(1, Number(eff.next_stage || eff.signature_stage || (meta.rarityKey === 'cuu_cuc_s3' ? 3 : meta.rarityKey === 'cuu_cuc_s2' ? 2 : 1))));
      const c1PaletteHint = (isHnCard || isCuuCucCard)
        ? {
          pet_type: eff.target_pet_type || card.pet_type || contextPet?.pet_type,
          item_id: eff.item_id,
          entity_id: eff.entity_id,
          domain_id: eff.domain_id,
          element: meta.element || contextPet?.element,
          is_signature_domain: effKind === 'equip_signature_domain' || effKind === 'awaken_signature_domain',
          is_exclusive_fuyumi: eff.target_pet_type === 'cuu_vi_hong_ho' || Boolean(eff.allow_fuyumi_hon_nguyen),
        }
        : null;
      const c1Pal = c1PaletteHint ? resolveHonNguyenPalette(c1PaletteHint) : null;
      const c1CuuStyle = (isCuuCucCard && c1Pal) ? getCuuCucStageVisualStyle(c1Stage, c1Pal) : null;
      const baseRarityStyle = RARITY_STYLES[meta.rarityKey] || RARITY_STYLES.rare;
      const rarityStyle = c1CuuStyle
        ? {
          label: c1CuuStyle.label,
          primary: c1CuuStyle.primary,
          secondary: c1CuuStyle.secondary,
          glow: c1CuuStyle.glow,
          bgTint: c1CuuStyle.bgTint,
          badgeBg: c1CuuStyle.badgeBg,
        }
        : (c1Pal
          ? {
            label: baseRarityStyle.label,
            primary: c1Pal.frameBorder[0],
            secondary: c1Pal.highlight,
            glow: c1Pal.slotGlow,
            bgTint: c1Pal.halo,
            badgeBg: c1Pal.petBadgeBg[1],
          }
          : baseRarityStyle);
      const isChosen = Boolean(deckPayload.picked) && Number(deckPayload.picked_index) === idx;

      ctx.save();
      if (c1Pal) {
        fillSilkyVelvetSurface(ctx, cx, cy, CARD_W, CARD_H, 14, isCuuCucCard ? c1Stage : 3, c1Pal);
        drawRoundRect(ctx, cx, cy, CARD_W, CARD_H, 14);
        ctx.strokeStyle = isChosen ? '#4ade80' : rarityStyle.primary;
        ctx.lineWidth = isChosen ? 2.4 : 1.8;
        ctx.shadowColor = isChosen ? 'rgba(74, 222, 128, 0.72)' : rarityStyle.glow;
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else {
        drawRoundRect(ctx, cx, cy, CARD_W, CARD_H, 14);
        const cardGrad = ctx.createLinearGradient(cx, cy, cx, cy + CARD_H);
        cardGrad.addColorStop(0, 'rgba(22, 16, 44, 0.93)');
        cardGrad.addColorStop(0.55, 'rgba(15, 11, 30, 0.95)');
        cardGrad.addColorStop(1, 'rgba(11, 8, 22, 0.97)');
        ctx.fillStyle = cardGrad;
        ctx.fill();

        ctx.strokeStyle = isChosen ? '#4ade80' : rarityStyle.primary;
        ctx.lineWidth = isChosen ? 2.4 : 1.8;
        ctx.shadowColor = isChosen ? 'rgba(74, 222, 128, 0.72)' : rarityStyle.glow;
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Subtle rarity top tint inside card
        ctx.save();
        drawRoundRect(ctx, cx + 1, cy + 1, CARD_W - 2, CARD_H - 2, 13);
        ctx.clip();
        const tintGrad = ctx.createLinearGradient(cx, cy, cx, cy + 160);
        tintGrad.addColorStop(0, rarityStyle.bgTint);
        tintGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = tintGrad;
        ctx.fillRect(cx, cy, CARD_W, 160);
        ctx.restore();
      }

      // Top-left high-contrast #1 / #2 / #3 badge
      const numLabel = `#${idx + 1}`;
      drawRoundRect(ctx, cx + 12, cy + 11, 42, 24, 7);
      ctx.fillStyle = isChosen ? '#4ade80' : rarityStyle.primary;
      ctx.fill();
      ctx.font = `bold 13.5px ${FONT_FAMILY}`;
      ctx.fillStyle = '#090714';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(numLabel, cx + 33, cy + 23);

      // Top-right category pill (plus ĐÃ CHỌN tag if selected)
      const catText = isChosen ? `${meta.categoryLabel} • ĐÃ CHỌN` : meta.categoryLabel;
      ctx.font = `bold 10px ${FONT_FAMILY}`;
      const catW = Math.min(226, Math.max(74, ctx.measureText(catText).width + 20));
      const catX = cx + CARD_W - 12 - catW;
      drawRoundRect(ctx, catX, cy + 11, catW, 24, 7);
      ctx.fillStyle = 'rgba(11, 8, 22, 0.90)';
      ctx.fill();
      ctx.strokeStyle = isChosen ? '#4ade80' : rarityStyle.secondary;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      drawAutoFitSingleLineText(ctx, catText, catX + catW / 2, cy + 23, catW - 12, {
        maxFont: 10,
        minFont: 7.5,
        weight: 'bold',
        align: 'center',
        color: isChosen ? '#86efac' : rarityStyle.primary,
      });

      // 204x204 centered artwork frame
      const frameX = cx + (CARD_W - ART_FRAME_SIZE) / 2;
      const frameY = cy + 42;
      const frameCx = frameX + ART_FRAME_SIZE / 2;
      const frameCy = frameY + ART_FRAME_SIZE / 2;

      if (c1Pal) {
        drawHonNguyenPetFrame(ctx, frameX, frameY, ART_FRAME_SIZE, ART_FRAME_SIZE, 14, c1Pal, { allowShadowBlur: false });
      } else {
        drawRoundRect(ctx, frameX, frameY, ART_FRAME_SIZE, ART_FRAME_SIZE, 14);
        ctx.fillStyle = 'rgba(10, 7, 22, 0.72)';
        ctx.fill();
        ctx.strokeStyle = rarityStyle.secondary;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        const artAura = ctx.createRadialGradient(frameCx, frameCy, 10, frameCx, frameCy, 100);
        artAura.addColorStop(0, rarityStyle.glow);
        artAura.addColorStop(0.65, rarityStyle.bgTint);
        artAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = artAura;
        ctx.beginPath();
        ctx.arc(frameCx, frameCy, 98, 0, Math.PI * 2);
        ctx.fill();
      }

      const loadedAsset = cardImagesList[idx];
      ctx.save();
      drawRoundRect(ctx, frameX + 3, frameY + 3, ART_FRAME_SIZE - 6, ART_FRAME_SIZE - 6, 11);
      ctx.clip();
      if (Array.isArray(loadedAsset)) {
        drawTriadArtwork(ctx, loadedAsset, frameX, frameY, ART_FRAME_SIZE, rarityStyle);
      } else if (loadedAsset) {
        drawContainedImage(ctx, loadedAsset, frameX + 8, frameY + 8, ART_FRAME_SIZE - 16, ART_FRAME_SIZE - 22);
      }
      ctx.restore();

      if (c1Pal) {
        drawStarSparkle(ctx, frameX + 16, frameY + 16, 4.5, c1Pal.sparkleCore, c1Pal.sparkleRim);
        drawStarSparkle(ctx, frameX + ART_FRAME_SIZE - 16, frameY + 16, 4.5, c1Pal.sparkleCore, c1Pal.sparkleRim);
      } else if (meta.rarityKey === 'evolved_supreme' || meta.rarityKey === 'unique_supreme') {
        drawStarSparkle(ctx, frameX + 16, frameY + 16, 6, '#fef08a', rarityStyle.primary);
        drawStarSparkle(ctx, frameX + ART_FRAME_SIZE - 16, frameY + 16, 6, '#fef08a', rarityStyle.primary);
      }

      // Element & Enchant Grade badge anchored cleanly at bottom of artwork frame
      const elemCol = ELEMENT_COLORS[meta.element]?.color || '#cbd5e1';
      const gradeStr = meta.enchantGrade ? `Ấn ${String(meta.enchantGrade).toUpperCase()}` : '';
      const badgeParts = [];
      if (meta.element) badgeParts.push(`Hệ ${meta.element}`);
      if (gradeStr) badgeParts.push(gradeStr);
      if (badgeParts.length === 0) badgeParts.push(rarityStyle.label);
      const bottomBadgeText = badgeParts.join('  •  ');

      ctx.font = `bold 10.5px ${FONT_FAMILY}`;
      const bbW = Math.min(ART_FRAME_SIZE - 16, Math.max(96, ctx.measureText(bottomBadgeText).width + 22));
      const bbX = frameCx - bbW / 2;
      const bbY = frameY + ART_FRAME_SIZE - 15;
      drawRoundRect(ctx, bbX, bbY, bbW, 22, 8);
      ctx.fillStyle = 'rgba(11, 8, 24, 0.94)';
      ctx.fill();
      ctx.strokeStyle = meta.element ? elemCol : rarityStyle.primary;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      drawAutoFitSingleLineText(ctx, bottomBadgeText, frameCx, bbY + 11, bbW - 14, {
        maxFont: 10.5,
        minFont: 7.5,
        weight: 'bold',
        align: 'center',
        color: meta.enchantGrade === 'S' ? '#fde047' : (meta.element ? elemCol : '#ffffff'),
      });

      // Card Title, Subtitle & Description
      const textX = cx + 16;
      const textMaxW = CARD_W - 32;
      const cleanTitle = sanitizeText(card.title || 'Thẻ Cơ Duyên');

      ctx.font = `bold 14.5px ${FONT_FAMILY}`;
      const titleLines = wrapLinesWithTruncation(ctx, cleanTitle, textMaxW, 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#ffffff';
      titleLines.forEach((line, li) => {
        ctx.fillText(line, textX, cy + 260 + li * 18.5);
      });

      const subY = titleLines.length >= 2 ? cy + 304 : cy + 286;
      const subtitleText = sanitizeText(card.subtitle || rarityStyle.label);
      const subColor = ['hon_nguyen', 'evolved_supreme', 'unique_supreme', 'supreme', 'mythic'].includes(meta.rarityKey)
        ? '#fbbf24'
        : '#cbd5e1';
      drawAutoFitSingleLineText(ctx, subtitleText, textX, subY, textMaxW, {
        maxFont: 11,
        minFont: 8.2,
        weight: 'bold',
        align: 'left',
        color: subColor,
      });

      const descStartY = subY + 15;
      ctx.font = `11.5px ${FONT_FAMILY}`;
      const descLines = wrapLinesWithTruncation(ctx, card.description || '', textMaxW, 4);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#e2e8f0';
      descLines.forEach((line, li) => {
        ctx.fillText(line, textX, descStartY + li * 18.5);
      });

      ctx.restore();
    }

    if (dims.shouldSharpen && Math.min(dims.effScaleX || 1, dims.effScaleY || 1) < 1.35) {
      drawUtils.sharpenCanvas(canvas, 0.06);
    }
    return encodeCanvas(canvas, options.format || 'webp', options.webpQuality ?? dims.webpQuality);
  });
}
