import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AVATAR_FRAME_BY_ID, ALL_EQUIP_EVOLUTIONS } from '../data/catalog.js';
import { getRuntimeConfig } from '../services/runtimeConfigService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../../');
const ASSETS_DIR = path.join(PROJECT_ROOT, 'assets');
const ASSETS_DIR_RESOLVED = path.resolve(ASSETS_DIR);
let ASSETS_DIR_REAL = ASSETS_DIR_RESOLVED;
try {
  ASSETS_DIR_REAL = fs.realpathSync(ASSETS_DIR_RESOLVED);
} catch {
  ASSETS_DIR_REAL = ASSETS_DIR_RESOLVED;
}
const FONTS_DIR = path.join(ASSETS_DIR, 'fonts');
let V18_BOND_FRAME_METRICS = {};
try {
  const mPath = path.join(PROJECT_ROOT, 'src/data/v18BondFrameMetrics.json');
  if (fs.existsSync(mPath)) {
    V18_BOND_FRAME_METRICS = JSON.parse(fs.readFileSync(mPath, 'utf8')) || {};
  }
} catch {
  V18_BOND_FRAME_METRICS = {};
}

export const FONT_FAMILY = '"Be Vietnam Pro", "DejaVu Sans", "Segoe UI", "Segoe UI Symbol", "Noto Color Emoji", "Segoe UI Emoji", Arial, sans-serif';

// Đăng ký font tiếng Việt chuẩn cho Linux container & môi trường Render
try {
  const regularFont = path.join(FONTS_DIR, 'BeVietnamPro-Regular.ttf');
  const semiBoldFont = path.join(FONTS_DIR, 'BeVietnamPro-SemiBold.ttf');
  const boldFont = path.join(FONTS_DIR, 'BeVietnamPro-Bold.ttf');

  if (fs.existsSync(regularFont)) {
    GlobalFonts.registerFromPath(regularFont, 'Be Vietnam Pro');
  }
  if (fs.existsSync(semiBoldFont)) {
    GlobalFonts.registerFromPath(semiBoldFont, 'Be Vietnam Pro');
  }
  if (fs.existsSync(boldFont)) {
    GlobalFonts.registerFromPath(boldFont, 'Be Vietnam Pro');
  }
} catch (err) {
  console.warn('[Canvas] Không thể đăng ký Be Vietnam Pro font:', err.message);
}

// Nạp toàn bộ font hệ thống (system emojis và fallback glyphs) cho Linux container & môi trường Render
try {
  GlobalFonts.loadSystemFonts();
} catch (err) {
  console.warn('[Canvas] Không thể nạp system fonts:', err.message);
}

/**
 * Chuẩn hóa chuỗi ký tự, loại bỏ NUL byte (\0) và thay dấu chấm katakana bằng bullet chuẩn
 */
export function sanitizeText(str) {
  if (!str) return '';
  return String(str).replace(/\0/g, '').replace(/・/g, ' • ');
}

const ASSET_EXT_PRIORITY = ['.webp', '.gif', '.png', '.jpg', '.jpeg'];
const PUBLIC_ASSET_EXT_PRIORITY = ['.gif', '.webp', '.png', '.jpg', '.jpeg'];
const ASSET_SUBFOLDERS = [
  'items',
  'signature_relics',
  'phap_tuong',
  'consumables',
  'hon_nguyen_icons',
  'pets',
  'pets/icons',
  'domains',
  'backgrounds',
  'veins',
  'badges',
  'rings',
  'shop',
  'farm',
  'minigames',
  'maps',
  'frames',
];
const assetPathCache = new Map();
const ASSET_PATH_CACHE_MAX = 1500;

export function clearAssetPathCache() {
  assetPathCache.clear();
}

function cacheResolvedAssetPath(key, resolved) {
  if (!resolved) return null;
  if (assetPathCache.has(key)) assetPathCache.delete(key);
  else if (assetPathCache.size >= ASSET_PATH_CACHE_MAX) {
    const oldest = assetPathCache.keys().next().value;
    if (oldest !== undefined) assetPathCache.delete(oldest);
  }
  assetPathCache.set(key, resolved);
  return resolved;
}

function isPathWithinDir(candidatePath, baseDir) {
  if (!candidatePath || !baseDir) return false;
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedBase = path.resolve(baseDir);
  const rel = process.platform === 'win32'
    ? path.relative(resolvedBase.toLowerCase(), resolvedCandidate.toLowerCase())
    : path.relative(resolvedBase, resolvedCandidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isExistingAssetFile(candidatePath) {
  if (!candidatePath) return false;
  if (!isPathWithinDir(candidatePath, ASSETS_DIR_RESOLVED)) return false;
  try {
    const stat = fs.statSync(candidatePath);
    if (!stat.isFile()) return false;
    const realCand = fs.realpathSync(candidatePath);
    return isPathWithinDir(realCand, ASSETS_DIR_REAL);
  } catch {
    return false;
  }
}

function findFileWithExtFallback(candidatePath, exts = ASSET_EXT_PRIORITY) {
  if (!candidatePath) return null;
  if (isExistingAssetFile(candidatePath)) return path.resolve(candidatePath);
  const stem = candidatePath.replace(/\.(png|webp|gif|jpe?g)$/i, '');
  if (!stem) return null;
  for (const ext of exts) {
    const alt = `${stem}${ext}`;
    if (isExistingAssetFile(alt)) return path.resolve(alt);
  }
  return null;
}

/**
 * Tìm đường dẫn file cục bộ hoặc asset dự phòng (tự fallback .webp / .gif / .png / .jpg).
 * Bắt buộc gói gọn trong ASSETS_DIR (chặn traversal `..`, đường dẫn tuyệt đối ngoài ASSETS_DIR và symlink thoát ra ngoài).
 */
export function resolveAssetPath(filePathOrName, exts = ASSET_EXT_PRIORITY) {
  if (!filePathOrName) return null;
  const raw = String(filePathOrName).trim();
  if (!raw || raw.includes('\0')) return null;

  // Reject URL schemes (http:, https:, file:, data:, etc.), UNC paths, drive-relative paths, and `..` traversal
  if (
    /^[a-z][a-z0-9+.-]{1,}:/i.test(raw)
    || raw.startsWith('\\\\')
    || raw.startsWith('//')
    || /^[a-zA-Z]:(?![\\/])/.test(raw)
    || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw)
  ) {
    return null;
  }

  const isDefaultExts = exts === ASSET_EXT_PRIORITY;
  const cacheKey = `${isDefaultExts ? 'd' : exts.join(',')}:${raw}`;
  if (assetPathCache.has(cacheKey)) {
    const cached = assetPathCache.get(cacheKey);
    if (cached === null) return null;
    if (isExistingAssetFile(cached)) return cached;
    assetPathCache.delete(cacheKey);
  }

  if (path.isAbsolute(raw)) {
    if (!isPathWithinDir(raw, ASSETS_DIR_RESOLVED)) return null;
    const absFound = findFileWithExtFallback(raw, exts);
    return cacheResolvedAssetPath(cacheKey, absFound);
  }

  const projectCandidate = path.resolve(PROJECT_ROOT, raw);
  if (isPathWithinDir(projectCandidate, ASSETS_DIR_RESOLVED)) {
    const projectFound = findFileWithExtFallback(projectCandidate, exts);
    if (projectFound) return cacheResolvedAssetPath(cacheKey, projectFound);
  }

  const cwdCandidate = path.resolve(process.cwd(), raw);
  if (isPathWithinDir(cwdCandidate, ASSETS_DIR_RESOLVED)) {
    const cwdFound = findFileWithExtFallback(cwdCandidate, exts);
    if (cwdFound) return cacheResolvedAssetPath(cacheKey, cwdFound);
  }

  const directCandidate = path.join(ASSETS_DIR_RESOLVED, raw);
  if (isPathWithinDir(directCandidate, ASSETS_DIR_RESOLVED)) {
    const directFound = findFileWithExtFallback(directCandidate, exts);
    if (directFound) return cacheResolvedAssetPath(cacheKey, directFound);
  }

  const basename = path.basename(raw);
  if (basename && basename !== '.' && basename !== '..') {
    const rootAssetFound = findFileWithExtFallback(path.join(ASSETS_DIR_RESOLVED, basename), exts);
    if (rootAssetFound) return cacheResolvedAssetPath(cacheKey, rootAssetFound);

    for (const sub of ASSET_SUBFOLDERS) {
      const subFound = findFileWithExtFallback(path.join(ASSETS_DIR_RESOLVED, sub, basename), exts);
      if (subFound) return cacheResolvedAssetPath(cacheKey, subFound);
    }
  }

  return cacheResolvedAssetPath(cacheKey, null);
}

/**
 * Chuẩn hóa đường dẫn Splash Art Linh Thú (Ưu tiên Form Tối Thượng / Chân Thần nếu đã có file ảnh, giữ fallback an toàn).
 * Riêng `cuu_vi_hong_ho` ưu tiên `pets/cuu_vi_hong_ho_evo.{webp,png}` (Nữ Cáo Thú Nhân) -> `pets/cuu_vi_hong_ho_transparent.png`,
 * tách biệt hoàn toàn với Discord Emoji Hồng Hồ.
 */
export function resolvePetSplashAsset(petType, isEvolved = false, fallback = 'pets/hoa_thach_nham_nham.png', isHonNguyen = false) {
  if (!petType) return fallback;
  const clean = String(petType).trim();
  if (isHonNguyen) {
    for (const ext of ['.webp', '.png']) {
      for (const suffix of ['_hon_nguyen', '_hn']) {
        const hnPath = `pets/${clean}${suffix}${ext}`;
        if (resolveAssetPath(hnPath)) return hnPath;
      }
    }
  }
  if (clean === 'cuu_vi_hong_ho') {
    for (const ext of ['.webp', '.png']) {
      const evoPath = `pets/cuu_vi_hong_ho_evo${ext}`;
      if (resolveAssetPath(evoPath)) return evoPath;
    }
    return 'pets/cuu_vi_hong_ho_transparent.png';
  }
  if (isEvolved || isHonNguyen) {
    for (const ext of ['.webp', '.png']) {
      const evoPath = `pets/${clean}_evo${ext}`;
      if (resolveAssetPath(evoPath)) return evoPath;
    }
  }
  const webpCandidate = `pets/${clean}.webp`;
  if (resolveAssetPath(webpCandidate)) return webpCandidate;
  const pngCandidate = `pets/${clean}.png`;
  if (resolveAssetPath(pngCandidate)) return pngCandidate;
  return fallback;
}

/**
 * Chuẩn hóa đường dẫn ảnh Trang Bị / Pháp Bảo (ưu tiên Vũ Khí Tiến Hóa Chân Thần `_evo.webp` nếu đã tiến hóa).
 */
export function resolveEquipItemAsset(piece) {
  if (!piece) return null;
  if (typeof piece === 'string') {
    const cleanStr = piece.trim();
    if (!cleanStr) return null;
    if ((cleanStr.includes('/') || /\.(webp|png|gif|jpe?g)$/i.test(cleanStr)) && resolveAssetPath(cleanStr)) {
      return cleanStr;
    }
    const stem = cleanStr.replace(/^items\//i, '').replace(/\.(webp|png|gif|jpe?g)$/i, '');
    if (resolveAssetPath(`items/${stem}.webp`)) return `items/${stem}.webp`;
    return `items/${stem}.png`;
  }
  const id = String(piece.item_id || piece.id || '').trim();
  const isSig = Boolean(
    piece.is_signature
    || piece.rarity_key === 'cuu_cuc'
    || piece.display_rarity_key === 'cuu_cuc'
    || /^sig_(weapon|gem|soul)_/i.test(id),
  );
  if (isSig && id) {
    const rawStage = piece.signature_effective_stage ?? piece.signature_stage;
    let sigStage = Number(rawStage);
    if (!Number.isFinite(sigStage) || sigStage < 1) {
      const fileHint = String(piece.file || '');
      const rarHint = String(piece.rarity || '');
      if (/_s3\b/i.test(fileHint) || /dạng\s*3|stage\s*3/i.test(rarHint)) sigStage = 3;
      else if (/_s2\b/i.test(fileHint) || /dạng\s*2|stage\s*2/i.test(rarHint)) sigStage = 2;
      else sigStage = 1;
    }
    sigStage = Math.min(3, Math.max(1, Math.floor(sigStage)));
    const sigCandidates = [
      `items/signatures/${id}_s${sigStage}.webp`,
      `signature_relics/${id}_s${sigStage}.webp`,
      `items/signatures/${id}_s1.webp`,
      `signature_relics/${id}_s1.webp`,
    ];
    for (const sc of sigCandidates) {
      if (resolveAssetPath(sc)) return sc;
    }
  }
  const isEvolved = Boolean(piece.is_evolved || piece.isEvolved);
  if (isEvolved && id) {
    const evoMeta = ALL_EQUIP_EVOLUTIONS?.[id];
    if (evoMeta?.evo_image_file && resolveAssetPath(evoMeta.evo_image_file)) {
      return evoMeta.evo_image_file;
    }
    const evoCandidate = `items/${id}_evo.webp`;
    if (resolveAssetPath(evoCandidate)) {
      return evoCandidate;
    }
  }
  if (piece.file && resolveAssetPath(piece.file)) {
    return piece.file;
  }
  if (id) {
    if (resolveAssetPath(`items/${id}.webp`)) return `items/${id}.webp`;
    if (resolveAssetPath(`items/${id}.png`)) return `items/${id}.png`;
    if (resolveAssetPath(`signature_relics/${id}_s1.webp`)) return `signature_relics/${id}_s1.webp`;
  }
  // Safe placeholder fallback for unreleased v2.6 assets (0 broken canvas renders!)
  const slotHint = String(piece.item_type || piece.slot || id || '').toLowerCase();
  if (slotHint.includes('gem')) return resolveAssetPath('items/gem_mythic_1.webp') ? 'items/gem_mythic_1.webp' : 'items/gem_common_1.png';
  if (slotHint.includes('soul')) return resolveAssetPath('items/soul_mythic_1.webp') ? 'items/soul_mythic_1.webp' : 'items/soul_common_1.png';
  return resolveAssetPath('items/weapon_mythic_1.webp') ? 'items/weapon_mythic_1.webp' : (piece.file || 'items/weapon_common_1.png');
}

export function resolvePhapTuongAsset(idOrPath, fallback = 'badges/su_realm_star.webp') {
  const raw = String(idOrPath || '').trim();
  if (raw) {
    if (resolveAssetPath(raw)) return raw;
    const stem = raw.replace(/^assets\//i, '').replace(/^phap_tuong\//i, '').replace(/\.(webp|png)$/i, '');
    if (resolveAssetPath(`phap_tuong/${stem}.webp`)) return `phap_tuong/${stem}.webp`;
    if (resolveAssetPath(`phap_tuong/${stem}.png`)) return `phap_tuong/${stem}.png`;
  }
  return resolveAssetPath(fallback) ? fallback : 'badges/su_sparkle.webp';
}

/**
 * Chuẩn hóa đường dẫn public `/assets/...` (ưu tiên `.gif` động -> `.webp` -> `.png` -> `.jpg`)
 */
export function resolvePublicAssetPath(relPath) {
  const raw = String(relPath || '').trim();
  if (!raw || raw.includes('\0') || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw)) return '';
  const cleaned = raw.replace(/^\/+/, '').replace(/^assets\//i, '').replace(/\\/g, '/');
  if (!cleaned || /(?:^|\/)\.\.(?:\/|$)/.test(cleaned)) return '';
  const candidate = path.join(ASSETS_DIR_RESOLVED, cleaned);
  if (!isPathWithinDir(candidate, ASSETS_DIR_RESOLVED)) return '';
  const found = findFileWithExtFallback(candidate, PUBLIC_ASSET_EXT_PRIORITY);
  if (found) {
    return path.relative(ASSETS_DIR_RESOLVED, found).replace(/\\/g, '/');
  }
  return cleaned;
}

/**
 * Vẽ ảnh nền theo chế độ cover (giữ tỷ lệ không méo hình) + lớp phủ tối dịu mắt
 */
export function drawCoverBackground(ctx, img, width, height, overlayAlpha = 0.56) {
  if (!img || !img.width || !img.height) return false;
  const imgRatio = img.width / img.height;
  const boxRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > boxRatio) {
    drawH = height;
    drawW = height * imgRatio;
    offsetX = (width - drawW) / 2;
  } else {
    drawW = width;
    drawH = width / imgRatio;
    offsetY = (height - drawH) / 2;
  }

  ctx.save();
  drawImageCrisp(ctx, img, offsetX, offsetY, drawW, drawH);
  if (overlayAlpha > 0) {
    ctx.fillStyle = `rgba(10, 7, 22, ${overlayAlpha})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
  return true;
}

/**
 * Bounded 5-tier resolution-aware LRU cache helpers (Home Node vs 512MB Render container)
 */
const IS_RENDER_CLOUD = Boolean(process.env.RENDER);
const IS_HOME_NODE = !IS_RENDER_CLOUD;
const BG_CACHE_MAX = IS_HOME_NODE ? 12 : 4;
const BORDER_CACHE_MAX = IS_HOME_NODE ? 8 : 3;
const BOSS_CACHE_MAX = IS_HOME_NODE ? 12 : 4;
const PET_CACHE_MAX = IS_HOME_NODE ? 60 : 20;
const ICON_CACHE_MAX = IS_HOME_NODE ? 240 : 64;
const LOCAL_ASSET_CACHE_MAX = ICON_CACHE_MAX;
const REMOTE_IMAGE_CACHE_MAX = 60;
const REMOTE_IMAGE_TTL_MS = 15 * 60 * 1000;
const BG_MAX_DIM = { w: 1344, h: 768 };
const BORDER_MAX_DIM = { w: 2000, h: 1000 };
const BOSS_MAX_DIM = { w: 768, h: 768 };
const PET_MAX_DIM = { w: 1254, h: 1254 };
const ICON_MAX_DIM = { w: 512, h: 512 };
const REMOTE_AVATAR_MAX_DIM = { w: 256, h: 256 };
const R2_DISK_CACHE_DIR = path.join(process.cwd(), 'cache', 'r2_cache');
const R2_DISK_CACHE_MAX_BYTES = 180 * 1024 * 1024;

const bgImageCache = new Map();
const borderImageCache = new Map();
const bossImageCache = new Map();
const petImageCache = new Map();
const localAssetImageCache = new Map();
const remoteImageCache = new Map();
const inFlightLoads = new Map();

export function getImageCacheStats() {
  return {
    backgrounds: bgImageCache.size,
    battleBorders: borderImageCache.size,
    bosses: bossImageCache.size,
    pets: petImageCache.size,
    localAssets: localAssetImageCache.size,
    remoteImages: remoteImageCache.size,
    assetPaths: assetPathCache.size,
    inFlight: inFlightLoads.size,
    limits: {
      backgrounds: BG_CACHE_MAX,
      battleBorders: BORDER_CACHE_MAX,
      bosses: BOSS_CACHE_MAX,
      pets: PET_CACHE_MAX,
      localAssets: LOCAL_ASSET_CACHE_MAX,
      remoteImages: REMOTE_IMAGE_CACHE_MAX,
      assetPaths: ASSET_PATH_CACHE_MAX,
    },
  };
}

/**
 * Xóa toàn bộ 6 LRU cache ảnh Skia đã giải mã + assetPathCache (gọi từ /api/admin/invalidate-cache & self-update).
 */
export function clearAllDecodedImageCaches() {
  const cleared = {
    backgrounds: bgImageCache.size,
    battleBorders: borderImageCache.size,
    bosses: bossImageCache.size,
    pets: petImageCache.size,
    localAssets: localAssetImageCache.size,
    remoteImages: remoteImageCache.size,
    assetPaths: assetPathCache.size,
  };
  bgImageCache.clear();
  borderImageCache.clear();
  bossImageCache.clear();
  petImageCache.clear();
  localAssetImageCache.clear();
  remoteImageCache.clear();
  assetPathCache.clear();
  return cleared;
}

function downscaleImageForCache(img, maxW, maxH) {
  if (!img) return null;
  const w = Number(img.width || 0);
  const h = Number(img.height || 0);
  if (w <= 0 || h <= 0 || (w <= maxW && h <= maxH)) return img;
  const ratio = Math.min(maxW / w, maxH / h);
  const nw = Math.max(1, Math.round(w * ratio));
  const nh = Math.max(1, Math.round(h * ratio));
  try {
    const c = createCanvas(nw, nh);
    const cctx = c.getContext('2d');
    cctx.imageSmoothingEnabled = true;
    cctx.imageSmoothingQuality = 'medium';
    cctx.drawImage(img, 0, 0, nw, nh);
    return c;
  } catch {
    return img;
  }
}

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const val = cache.get(key);
  cache.delete(key);
  cache.set(key, val);
  return val;
}

function lruSet(cache, key, val, maxSize) {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= maxSize) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, val);
  return val;
}

function isBackgroundAssetPath(resolvedPath) {
  const norm = String(resolvedPath || '').replace(/\\/g, '/').toLowerCase();
  return norm.includes('/backgrounds/')
    || norm.includes('celestial_palace')
    || norm.includes('default_background')
    || norm.includes('/cdn_webp/banner_');
}

function isBattleBorderPath(resolvedPath) {
  const norm = String(resolvedPath || '').replace(/\\/g, '/').toLowerCase();
  return norm.includes('battle_border');
}

function isBossAssetPath(resolvedPath) {
  const norm = String(resolvedPath || '').replace(/\\/g, '/').toLowerCase();
  return norm.includes('/veins/') || norm.includes('/fishing/sea_boss_');
}

function isPetAssetPath(resolvedPath) {
  const norm = String(resolvedPath || '').replace(/\\/g, '/').toLowerCase();
  return norm.includes('/pets/') || norm.includes('/hon_nguyen/');
}

async function loadLocalAssetCached(resolvedPath) {
  const isBg = isBackgroundAssetPath(resolvedPath);
  const isBorder = !isBg && isBattleBorderPath(resolvedPath);
  const isBoss = !isBg && !isBorder && isBossAssetPath(resolvedPath);
  const isPet = !isBg && !isBorder && !isBoss && isPetAssetPath(resolvedPath);
  const cache = isBg
    ? bgImageCache
    : (isBorder ? borderImageCache : (isBoss ? bossImageCache : (isPet ? petImageCache : localAssetImageCache)));
  const max = isBg
    ? BG_CACHE_MAX
    : (isBorder ? BORDER_CACHE_MAX : (isBoss ? BOSS_CACHE_MAX : (isPet ? PET_CACHE_MAX : ICON_CACHE_MAX)));

  const hit = lruGet(cache, resolvedPath);
  if (hit) return hit;

  const flightKey = `local:${resolvedPath}`;
  if (inFlightLoads.has(flightKey)) {
    return inFlightLoads.get(flightKey);
  }

  const p = (async () => {
    try {
      const buffer = await fs.promises.readFile(resolvedPath);
      const rawImg = await loadImage(buffer);
      const dims = isBg
        ? BG_MAX_DIM
        : (isBorder ? BORDER_MAX_DIM : (isBoss ? BOSS_MAX_DIM : (isPet ? PET_MAX_DIM : ICON_MAX_DIM)));
      const img = downscaleImageForCache(rawImg, dims.w, dims.h);
      if (img) lruSet(cache, resolvedPath, img, max);
      return img || null;
    } catch {
      return null;
    } finally {
      inFlightLoads.delete(flightKey);
    }
  })();

  inFlightLoads.set(flightKey, p);
  return p;
}

const REMOTE_IMAGE_ALLOWED_HOSTS = new Set([
  'cdn.discordapp.com',
  'media.discordapp.net',
  'cdn.thodong.com',
  'wiki.thodong.com',
  'api.thodong.com',
  'r2.dev',
]);
const REMOTE_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const REMOTE_IMAGE_MAX_REDIRECTS = 3;

function isPrivateOrBlockedHostname(rawHost) {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || host === 'metadata'
    || host === 'metadata.google.internal'
  ) {
    return true;
  }

  // Raw IPv4 literal check (WHATWG URL already canonicalizes hex/octal/integer IPv4 into dotted-quad)
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => Number(n));
    if ([a, b, c, d].some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    if (
      a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 192 && b === 0 && (c === 0 || c === 2))
      || (a === 198 && (b === 18 || b === 19))
      || a >= 224
    ) {
      return true;
    }
    return false;
  }

  // Raw IPv6 literal check (block loopback ::1, unspecified ::, ULA fc00::/7, link-local fe80::/10, multicast ff00::/8, IPv4-mapped ::ffff:)
  if (host.includes(':')) {
    if (
      host === '::'
      || host === '::1'
      || /^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(host)
      || /^::ffff:/i.test(host)
      || /^(?:fc|fd)[0-9a-f]{0,2}:/i.test(host)
      || /^fe[89ab][0-9a-f]:/i.test(host)
      || /^ff[0-9a-f]{0,2}:/i.test(host)
      || /^64:ff9b:/i.test(host)
    ) {
      return true;
    }
    return true;
  }

  return false;
}

function getPublicBaseUrlHost(env = process.env) {
  const raw = String(env?.PUBLIC_BASE_URL || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (!host || host.endsWith('.') || isPrivateOrBlockedHostname(host)) return '';
    return host;
  } catch {
    return '';
  }
}

/**
 * Kiểm tra URL ảnh từ xa theo allowlist chặt chẽ & chặn toàn bộ loopback/link-local/RFC1918 IP (chống SSRF).
 */
export function isAllowedRemoteImageUrl(rawUrl, env = process.env) {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw.includes('\0')) return false;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith('.') || isPrivateOrBlockedHostname(host)) return false;

  if (REMOTE_IMAGE_ALLOWED_HOSTS.has(host)) return true;
  if (host.endsWith('.r2.dev') && host.length > '.r2.dev'.length) return true;

  const publicHost = getPublicBaseUrlHost(env);
  if (publicHost && host === publicHost) return true;

  return false;
}

function isDiscordCdnUrl(url) {
  return /^https?:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//i.test(String(url || '').trim());
}

function normalizeRemoteImageUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return raw;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (
      (host === 'cdn.discordapp.com' || host === 'media.discordapp.net')
      && pathLower.includes('/avatars/')
      && pathLower.endsWith('.gif')
    ) {
      parsed.pathname = parsed.pathname.replace(/\.gif$/i, '.webp');
      parsed.search = '?size=256';
      parsed.hash = '';
      return parsed.toString();
    }
  } catch {
    if (/^https?:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/.*\/avatars\/[^?#]+\.gif(?:[?#].*)?$/i.test(raw)
      || /^https?:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\/avatars\/[^?#]+\.gif(?:[?#].*)?$/i.test(raw)) {
      return raw.replace(/\.gif(?:[?#].*)?$/i, '.webp?size=256');
    }
  }
  return raw;
}

async function loadRemoteImageCached(url, timeoutMs, maxDim = REMOTE_AVATAR_MAX_DIM) {
  const normalizedUrl = normalizeRemoteImageUrl(url);
  if (!isAllowedRemoteImageUrl(normalizedUrl)) {
    return null;
  }
  const cacheKey = `${normalizedUrl}:${maxDim.w}x${maxDim.h}`;
  const cached = lruGet(remoteImageCache, cacheKey);
  if (cached) {
    if (cached.expiresAt > Date.now()) {
      return cached.img;
    }
    remoteImageCache.delete(cacheKey);
  }

  const flightKey = `remote:${cacheKey}`;
  if (inFlightLoads.has(flightKey)) {
    return inFlightLoads.get(flightKey);
  }

  const p = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let buf = null;
      const diskKey = crypto.createHash('sha1').update(normalizedUrl).digest('hex');
      const diskPath = path.join(R2_DISK_CACHE_DIR, `${diskKey}.bin`);
      try {
        if (fs.existsSync(diskPath)) {
          buf = await fs.promises.readFile(diskPath);
        }
      } catch {
        buf = null;
      }
      if (!buf) {
        let currentUrl = normalizedUrl;
        let res = null;
        for (let hop = 0; hop <= REMOTE_IMAGE_MAX_REDIRECTS; hop += 1) {
          if (!isAllowedRemoteImageUrl(currentUrl)) {
            res = null;
            break;
          }
          const nextRes = await fetch(currentUrl, { signal: controller.signal, redirect: 'manual' });
          if (nextRes.status >= 300 && nextRes.status < 400) {
            const loc = nextRes.headers?.get?.('location');
            await nextRes.body?.cancel?.().catch(() => {});
            if (!loc || hop === REMOTE_IMAGE_MAX_REDIRECTS) {
              res = null;
              break;
            }
            try {
              currentUrl = new URL(loc, currentUrl).toString();
            } catch {
              res = null;
              break;
            }
            continue;
          }
          res = nextRes;
          break;
        }
        if (res && res.ok) {
          const contentLen = Number(res.headers?.get?.('content-length') || 0);
          if (Number.isFinite(contentLen) && contentLen > REMOTE_IMAGE_MAX_BYTES) {
            await res.body?.cancel?.().catch(() => {});
            return null;
          }
          buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > REMOTE_IMAGE_MAX_BYTES) {
            return null;
          }
          try {
            if (buf.length < 4 * 1024 * 1024) {
              await fs.promises.mkdir(R2_DISK_CACHE_DIR, { recursive: true });
              await fs.promises.writeFile(diskPath, buf);
              // Enforce R2_DISK_CACHE_MAX_BYTES LRU eviction asynchronously
              fs.promises.readdir(R2_DISK_CACHE_DIR, { withFileTypes: true }).then(async (ents) => {
                const stats = [];
                let total = 0;
                for (const ent of ents) {
                  if (!ent.isFile()) continue;
                  const fp = path.join(R2_DISK_CACHE_DIR, ent.name);
                  const st = await fs.promises.stat(fp).catch(() => null);
                  if (st) { total += st.size; stats.push({ fp, mtimeMs: st.mtimeMs, size: st.size }); }
                }
                if (total > R2_DISK_CACHE_MAX_BYTES) {
                  stats.sort((a, b) => a.mtimeMs - b.mtimeMs);
                  for (const s of stats) {
                    if (total <= R2_DISK_CACHE_MAX_BYTES * 0.85) break;
                    await fs.promises.unlink(s.fp).catch(() => {});
                    total -= s.size;
                  }
                }
              }).catch(() => {});
            }
          } catch {
            // ignore disk cache write failure on read-only FS
          }
        } else if (res) {
          await res.body?.cancel?.().catch(() => {});
        }
      }
      if (buf) {
        const rawImg = await loadImage(buf);
        const img = downscaleImageForCache(rawImg, maxDim.w, maxDim.h);
        if (img) {
          lruSet(remoteImageCache, cacheKey, { img, expiresAt: Date.now() + REMOTE_IMAGE_TTL_MS }, REMOTE_IMAGE_CACHE_MAX);
          return img;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inFlightLoads.delete(flightKey);
    }
  })();

  inFlightLoads.set(flightKey, p);
  return p;
}

/**
 * Tải ảnh an toàn có bộ nhớ đệm LRU trong RAM, in-flight coalescing, timeout và fallback
 */
export async function loadImageSafe(urlOrPath, timeoutMs = 1200, fallbackAssetName = null) {
  if (urlOrPath) {
    try {
      const trimmed = typeof urlOrPath === 'string' ? urlOrPath.trim() : '';
      const isHttpUrl = /^https?:\/\//i.test(trimmed);

      if (!isHttpUrl) {
        const resolved = resolveAssetPath(urlOrPath);
        if (resolved) {
          const localImg = await loadLocalAssetCached(resolved);
          if (localImg) return localImg;
        }
      } else {
        const effectiveUrl = normalizeRemoteImageUrl(trimmed);
        if (isAllowedRemoteImageUrl(effectiveUrl)) {
          // Fast-path local ASSETS_DIR resolution for our own CDN mirror (skip Discord CDN)
          if (!isDiscordCdnUrl(effectiveUrl)) {
            try {
              const parsed = new URL(effectiveUrl);
              if (parsed.hostname.toLowerCase() === 'cdn.thodong.com') {
                const relFromCdn = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
                const localMirror = resolveAssetPath(relFromCdn);
                if (localMirror) {
                  const localImg = await loadLocalAssetCached(localMirror);
                  if (localImg) return localImg;
                }
              }
            } catch {
              // ignore URL decode failure and fall back to remote fetch
            }
          }

          const lower = effectiveUrl.toLowerCase();
          const remoteMaxDim = lower.includes('bg_') || lower.includes('/backgrounds/') || lower.includes('/cdn_webp/banner_')
            ? BG_MAX_DIM
            : lower.includes('battle_border') || lower.includes('/borders/')
              ? BORDER_MAX_DIM
              : lower.includes('/veins/') || lower.includes('/fishing/sea_boss_')
                ? BOSS_MAX_DIM
                : lower.includes('/pets/')
                  ? PET_MAX_DIM
                  : REMOTE_AVATAR_MAX_DIM;
          const remoteImg = await loadRemoteImageCached(effectiveUrl, timeoutMs, remoteMaxDim);
          if (remoteImg) return remoteImg;
        }
      }
    } catch {
      // Bỏ qua lỗi và chuyển sang fallback
    }
  }

  if (fallbackAssetName) {
    const fallbackPath = resolveAssetPath(fallbackAssetName);
    if (fallbackPath) {
      const fbImg = await loadLocalAssetCached(fallbackPath);
      if (fbImg) return fbImg;
    }
  }

  return null;
}

/**
 * Tăng độ sắc nét cạnh mảnh (Fast 5-tap Unsharp Mask) giữ nguyên kênh alpha.
 */
export function sharpenCanvas(canvas, amount = 0.22) {
  const amt = Number(amount) || 0;
  if (!canvas || amt <= 0) return canvas;
  const w = canvas.width;
  const h = canvas.height;
  if (w < 3 || h < 3) return canvas;
  const ctx = canvas.getContext('2d');
  // @napi-rs/canvas áp CTM lên getImageData/putImageData nếu chưa reset transform về 1:1
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const src = new Uint8ClampedArray(imgData.data);
    const dst = imgData.data;
    const centerW = 1 + 4 * amt;

    for (let y = 1; y < h - 1; y++) {
      const rowOff = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = (rowOff + x) * 4;
        const top = i - w * 4;
        const bot = i + w * 4;
        const lft = i - 4;
        const rgt = i + 4;
        for (let c = 0; c < 3; c++) {
          const v = src[i + c] * centerW - (src[top + c] + src[bot + c] + src[lft + c] + src[rgt + c]) * amt;
          dst[i + c] = v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } finally {
    ctx.restore();
  }
  return canvas;
}

/**
 * Downscale mipmap nhiều bước (giảm 50% mỗi bước) tránh vỡ nét / răng cưa khi vẽ sprite 1024px+ vào ô nhỏ.
 */
export function drawImageSmooth(ctx, img, x, y, drawW, drawH, pixelScale = 1) {
  if (!img || !ctx) return;
  const scale = Math.max(0.5, Number(pixelScale) || 1);
  const targetRealW = Math.max(16, drawW * scale);
  const targetRealH = Math.max(16, drawH * scale);
  let cur = img;
  let curW = Number(img.width || 0);
  let curH = Number(img.height || 0);

  let steps = 0;
  while (steps < 4 && curW > targetRealW * 1.95 && curH > targetRealH * 1.95) {
    const nextW = Math.max(Math.round(targetRealW * 1.25), Math.floor(curW * 0.5));
    const nextH = Math.max(Math.round(targetRealH * 1.25), Math.floor(curH * 0.5));
    if (nextW >= curW || nextH >= curH) break;
    const off = createCanvas(nextW, nextH);
    const octx = off.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(cur, 0, 0, nextW, nextH);
    cur = off;
    curW = nextW;
    curH = nextH;
    steps += 1;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, x, y, drawW, drawH);
  ctx.restore();
}

/**
 * Vẽ ảnh sắc nét tự thích ứng tỷ lệ CTM (1-Pass 2xMip+Cubic khi giảm >2.05x, mipmap medium khi 1.05–2.05x, cubic high khi <=1.05x).
 * Luôn khôi phục imageSmoothingEnabled & imageSmoothingQuality ban đầu trong finally.
 */
export function drawImageCrisp(ctx, img, dx, dy, dw, dh) {
  if (
    !ctx || !img || !img.width || !img.height || !dw || !dh
    || !Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dw) || !Number.isFinite(dh)
  ) {
    return;
  }
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const sx = m ? Math.hypot(m.a, m.b) : 1;
  const sy = m ? Math.hypot(m.c, m.d) : 1;
  const realW = Math.max(1, Math.round(Math.abs(dw) * sx));
  const realH = Math.max(1, Math.round(Math.abs(dh) * sy));

  const prevEnabled = ctx.imageSmoothingEnabled;
  const prevQuality = ctx.imageSmoothingQuality;
  try {
    ctx.imageSmoothingEnabled = true;
    if (img.width > realW * 2.05 || img.height > realH * 2.05) {
      const midW = Math.min(img.width, Math.max(1, realW * 2));
      const midH = Math.min(img.height, Math.max(1, realH * 2));
      const scratch = createCanvas(midW, midH);
      const sctx = scratch.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'medium';
      sctx.drawImage(img, 0, 0, midW, midH);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(scratch, dx, dy, dw, dh);
    } else if (img.width > realW * 1.05 || img.height > realH * 1.05) {
      ctx.imageSmoothingQuality = 'medium';
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, dx, dy, dw, dh);
    }
  } finally {
    ctx.imageSmoothingEnabled = prevEnabled;
    if (prevQuality !== undefined) ctx.imageSmoothingQuality = prevQuality;
  }
}

/**
 * Kết xuất Canvas ra Buffer chuẩn PNG hoặc WebP bất đồng bộ (không khóa Event Loop)
 */
export async function encodeCanvas(canvas, format = 'png', webpQuality = 85) {
  if (String(format || 'png').toLowerCase() === 'webp') {
    return canvas.encode('webp', webpQuality);
  }
  return canvas.encode('png');
}

export const CANVAS_SAFETY_CAPS = Object.freeze({
  MIN_DIM: 200,
  MAX_W: 2560,
  MAX_H: 1600,
  MAX_PIXELS: 3_200_000,
  SHARPEN_MAX_PIXELS: 2_500_000,
  SHARPEN_MIN_SCALE: 0.85,
  MAX_CONCURRENT: 2,
});

const renderSlotStorage = new AsyncLocalStorage();
const inFlightCanvasRenders = new Map();
const canvasWaitQueue = [];
let activeCanvasRenders = 0;

/**
 * Global concurrency limiter (MAX_CONCURRENT = 2) with optional dedupKey and
 * re-entrancy guard via AsyncLocalStorage to avoid nested-slot deadlocks.
 */
export function withCanvasRenderSlot(dedupKeyOrFn, maybeFn) {
  const isDirectFn = typeof dedupKeyOrFn === 'function';
  const key = isDirectFn ? '' : (dedupKeyOrFn ? String(dedupKeyOrFn) : '');
  const fn = isDirectFn ? dedupKeyOrFn : maybeFn;
  if (typeof fn !== 'function') {
    throw new TypeError('withCanvasRenderSlot requires a render function');
  }
  if (renderSlotStorage.getStore()) {
    return Promise.resolve().then(fn);
  }
  if (key && inFlightCanvasRenders.has(key)) {
    return inFlightCanvasRenders.get(key);
  }

  const exec = (async () => {
    const rawConc = Number(getRuntimeConfig('canvas_render')?.maxConcurrency || CANVAS_SAFETY_CAPS.MAX_CONCURRENT);
    const maxConcurrent = Number.isFinite(rawConc) ? Math.min(4, Math.max(1, Math.floor(rawConc))) : CANVAS_SAFETY_CAPS.MAX_CONCURRENT;
    while (activeCanvasRenders >= maxConcurrent) {
      await new Promise((resolve) => canvasWaitQueue.push(resolve));
    }
    activeCanvasRenders += 1;
    try {
      return await renderSlotStorage.run(true, fn);
    } finally {
      activeCanvasRenders = Math.max(0, activeCanvasRenders - 1);
      const next = canvasWaitQueue.shift();
      if (next) next();
      if (key && inFlightCanvasRenders.get(key) === exec) {
        inFlightCanvasRenders.delete(key);
      }
    }
  })();

  if (key) {
    inFlightCanvasRenders.set(key, exec);
  }
  return exec;
}

function resolveTargetConfigObject(cfgOrTargetKey) {
  if (typeof cfgOrTargetKey === 'string') {
    const targets = getRuntimeConfig('canvas_render')?.targets || {};
    return targets[cfgOrTargetKey] || {};
  }
  return cfgOrTargetKey && typeof cfgOrTargetKey === 'object' ? cfgOrTargetKey : {};
}

/**
 * Resolve final clamped canvas dimensions, effective scale, fitMode, sharpen gate & webpQuality.
 */
export function resolveCanvasDimensions(baseW, baseH, cfgOrTargetKey = {}) {
  const cfg = resolveTargetConfigObject(cfgOrTargetKey);
  const safeBaseW = Math.max(1, Number(baseW) || 1000);
  const safeBaseH = Math.max(1, Number(baseH) || 500);
  const mode = cfg.mode === 'custom' ? 'custom' : 'scale';
  const lockAspect = cfg.lockAspect !== false;

  let outW;
  let outH;
  if (mode === 'custom') {
    const rawW = Number(cfg.width);
    const rawH = Number(cfg.height);
    const hasW = Number.isFinite(rawW) && rawW > 0;
    const hasH = Number.isFinite(rawH) && rawH > 0;

    if (lockAspect) {
      if (hasW) {
        outW = Math.round(rawW);
        outH = Math.round((outW * safeBaseH) / safeBaseW);
      } else if (hasH) {
        outH = Math.round(rawH);
        outW = Math.round((outH * safeBaseW) / safeBaseH);
      } else {
        outW = Math.round(safeBaseW);
        outH = Math.round(safeBaseH);
      }
    } else {
      outW = Math.round(hasW ? rawW : safeBaseW);
      outH = Math.round(hasH ? rawH : safeBaseH);
    }
  } else {
    const rawScale = Number(cfg.scale);
    const s = Math.max(0.4, Math.min(2.5, Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1.0));
    outW = Math.round(safeBaseW * s);
    outH = Math.round(safeBaseH * s);
  }

  let clamped = false;
  if (outW < CANVAS_SAFETY_CAPS.MIN_DIM) {
    outW = CANVAS_SAFETY_CAPS.MIN_DIM;
    clamped = true;
  }
  if (outH < CANVAS_SAFETY_CAPS.MIN_DIM) {
    outH = CANVAS_SAFETY_CAPS.MIN_DIM;
    clamped = true;
  }

  if (
    outW > CANVAS_SAFETY_CAPS.MAX_W
    || outH > CANVAS_SAFETY_CAPS.MAX_H
    || outW * outH > CANVAS_SAFETY_CAPS.MAX_PIXELS
  ) {
    clamped = true;
    const factor = Math.min(
      CANVAS_SAFETY_CAPS.MAX_W / outW,
      CANVAS_SAFETY_CAPS.MAX_H / outH,
      Math.sqrt(CANVAS_SAFETY_CAPS.MAX_PIXELS / (outW * outH)),
    );
    outW = Math.max(CANVAS_SAFETY_CAPS.MIN_DIM, Math.floor(outW * factor));
    outH = Math.max(CANVAS_SAFETY_CAPS.MIN_DIM, Math.floor(outH * factor));
  }

  const effScaleX = outW / safeBaseW;
  const effScaleY = outH / safeBaseH;
  const fitMode = ['contain', 'cover', 'stretch'].includes(cfg.fitMode)
    ? cfg.fitMode
    : 'contain';
  const rawQuality = Number(cfg.webpQuality);
  const webpQuality = Math.min(98, Math.max(50, Math.round(Number.isFinite(rawQuality) && rawQuality > 0 ? rawQuality : 80)));
  const shouldSharpen = (outW * outH <= CANVAS_SAFETY_CAPS.SHARPEN_MAX_PIXELS)
    && (Math.min(effScaleX, effScaleY) >= CANVAS_SAFETY_CAPS.SHARPEN_MIN_SCALE);

  return {
    outW,
    outH,
    effScaleX,
    effScaleY,
    fitMode,
    shouldSharpen,
    clamped,
    megapixels: Number(((outW * outH) / 1_000_000).toFixed(2)),
    webpQuality,
  };
}

/**
 * Extract explicit canvas override fields from renderer options without letting
 * missing/undefined options clobber runtime canvas_render config.
 */
export function extractCanvasOverrides(options = {}, { honorScale = true, honorDpiScale = false, honorExplicitScale = true } = {}) {
  const out = {};
  if (!options || typeof options !== 'object') return out;

  let forcedScale;
  if (honorExplicitScale && options.explicitScale !== undefined && options.explicitScale !== null) {
    forcedScale = options.explicitScale;
  } else if (honorDpiScale && options.dpiScale !== undefined && options.dpiScale !== null) {
    forcedScale = options.dpiScale;
  } else if (honorScale && options.scale !== undefined && options.scale !== null) {
    forcedScale = options.scale;
  }

  if (forcedScale !== undefined && forcedScale !== null && Number.isFinite(Number(forcedScale)) && Number(forcedScale) > 0) {
    out.scale = Number(forcedScale);
  }
  if (options.mode === 'custom' || options.mode === 'scale') {
    out.mode = options.mode;
  }
  if (options.width !== undefined && options.width !== null) out.width = options.width;
  if (options.height !== undefined && options.height !== null) out.height = options.height;
  if (options.lockAspect !== undefined) out.lockAspect = options.lockAspect;
  if (options.fitMode !== undefined) out.fitMode = options.fitMode;
  if (options.webpQuality !== undefined && options.webpQuality !== null && Number.isFinite(Number(options.webpQuality))) {
    out.webpQuality = Number(options.webpQuality);
  }
  return out;
}

function applyCanvasFitTransform(ctx, baseW, baseH, dims, lockAspect) {
  const safeBaseW = Math.max(1, Number(baseW) || 1000);
  const safeBaseH = Math.max(1, Number(baseH) || 500);
  if (lockAspect === false && (dims.fitMode === 'contain' || dims.fitMode === 'cover')) {
    if (dims.fitMode === 'contain') {
      ctx.fillStyle = '#0a0716';
      ctx.fillRect(0, 0, dims.outW, dims.outH);
    } else {
      ctx.beginPath();
      ctx.rect(0, 0, dims.outW, dims.outH);
      ctx.clip();
    }
    const s = dims.fitMode === 'cover'
      ? Math.max(dims.outW / safeBaseW, dims.outH / safeBaseH)
      : Math.min(dims.outW / safeBaseW, dims.outH / safeBaseH);
    ctx.translate((dims.outW - safeBaseW * s) / 2, (dims.outH - safeBaseH * s) / 2);
    ctx.scale(s, s);
    return;
  }
  ctx.scale(dims.outW / safeBaseW, dims.outH / safeBaseH);
}

/**
 * Create a @napi-rs/canvas instance configured from runtime canvas_render target + overrides.
 */
export function createConfiguredCanvas(baseW, baseH, targetKeyOrCfg, overrides = {}) {
  const baseCfg = resolveTargetConfigObject(targetKeyOrCfg);
  const merged = { ...baseCfg };

  if (overrides && typeof overrides === 'object') {
    const scaleOverride = overrides.explicitScale ?? overrides.dpiScale ?? overrides.scale;
    if (scaleOverride !== undefined && scaleOverride !== null && Number.isFinite(Number(scaleOverride)) && Number(scaleOverride) > 0) {
      merged.mode = 'scale';
      merged.scale = Number(scaleOverride);
    } else if (overrides.mode === 'custom' || overrides.mode === 'scale') {
      merged.mode = overrides.mode;
    }

    if (overrides.width !== undefined && overrides.width !== null) merged.width = overrides.width;
    if (overrides.height !== undefined && overrides.height !== null) merged.height = overrides.height;
    if (overrides.lockAspect !== undefined) merged.lockAspect = overrides.lockAspect;
    if (overrides.fitMode !== undefined) merged.fitMode = overrides.fitMode;
    if (overrides.webpQuality !== undefined && overrides.webpQuality !== null && Number.isFinite(Number(overrides.webpQuality))) {
      merged.webpQuality = Number(overrides.webpQuality);
    }
  }

  const dims = resolveCanvasDimensions(baseW, baseH, merged);
  const canvas = createCanvas(dims.outW, dims.outH);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  applyCanvasFitTransform(ctx, baseW, baseH, dims, merged.lockAspect);

  return { canvas, ctx, dims };
}

/**
 * Vẽ hình chữ nhật bo góc
 */
export function drawRoundRect(ctx, x, y, width, height, radius) {
  if (width < 2 * radius) radius = width / 2;
  if (height < 2 * radius) radius = height / 2;

  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

/**
 * Rút gọn chuỗi nếu vượt quá độ dài
 */
export function truncateText(ctx, text, maxWidth) {
  if (!text) return '';
  const clean = sanitizeText(text);
  if (ctx.measureText(clean).width <= maxWidth) return clean;

  let truncated = clean;
  while (truncated.length > 0 && ctx.measureText(truncated + '…').width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + '…';
}

/**
 * Tự động xuống dòng chuỗi văn bản theo chiều rộng tối đa
 */
export function wrapTextLines(ctx, text, maxWidth, maxLines = 4) {
  const clean = sanitizeText(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines) {
        lines[maxLines - 1] = truncateText(ctx, lines[maxLines - 1], maxWidth);
        return lines;
      }
      current = word;
    }
  }
  if (current) {
    if (lines.length < maxLines) {
      lines.push(truncateText(ctx, current, maxWidth));
    } else {
      lines[maxLines - 1] = truncateText(ctx, lines[maxLines - 1] + ' ' + current, maxWidth);
    }
  }
  return lines;
}

/**
 * Vẽ cánh hoa đào bay lãng mạn procedural
 */
export function drawPetal(ctx, x, y, size, rotation, opacity = 0.6) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-size / 2, -size / 2, -size / 2, -size, 0, -size * 1.3);
  ctx.bezierCurveTo(size / 2, -size, size / 2, -size / 2, 0, 0);
  ctx.fillStyle = `rgba(255, 182, 193, ${opacity})`;
  ctx.shadowColor = 'rgba(255, 105, 180, 0.4)';
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.restore();
}

/**
 * Vẽ ngôi sao 4 cánh tinh tú phát sáng
 */
export function drawStarSparkle(ctx, cx, cy, outerR, color = '#fff7cc', glowColor = '#fbbf24') {
  const innerR = outerR * 0.28;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 6;
  ctx.fill();
  ctx.restore();
}

/**
 * Vẽ Avatar Hồ Ly Procedural thuần vector (tự động scale mượt theo mọi kích thước)
 */
export function drawProceduralAvatar(ctx, x, y, size, isOwner, initialLetter) {
  const radius = size / 2;
  const cx = x + radius;
  const cy = y + radius;
  const s = size / 116;

  const avBg = ctx.createLinearGradient(x, y, x + size, y + size);
  if (isOwner) {
    avBg.addColorStop(0, '#f43f5e');
    avBg.addColorStop(0.5, '#ec4899');
    avBg.addColorStop(1, '#8b5cf6');
  } else {
    avBg.addColorStop(0, '#0f172a');
    avBg.addColorStop(0.5, '#1e3a8a');
    avBg.addColorStop(1, '#0d9488');
  }
  ctx.fillStyle = avBg;
  ctx.fillRect(x, y, size, size);

  ctx.save();
  ctx.fillStyle = isOwner ? 'rgba(255, 228, 230, 0.92)' : 'rgba(224, 242, 254, 0.88)';

  // Tai trái
  ctx.beginPath();
  ctx.moveTo(cx - 36 * s, cy - 6 * s);
  ctx.lineTo(cx - 22 * s, cy - 38 * s);
  ctx.lineTo(cx - 6 * s, cy - 10 * s);
  ctx.closePath();
  ctx.fill();

  // Tai phải
  ctx.beginPath();
  ctx.moveTo(cx + 6 * s, cy - 10 * s);
  ctx.lineTo(cx + 22 * s, cy - 38 * s);
  ctx.lineTo(cx + 36 * s, cy - 6 * s);
  ctx.closePath();
  ctx.fill();

  // Mõm hồ ly trắng
  ctx.beginPath();
  ctx.moveTo(cx - 24 * s, cy + 10 * s);
  ctx.quadraticCurveTo(cx, cy + 42 * s, cx + 24 * s, cy + 10 * s);
  ctx.quadraticCurveTo(cx, cy + 20 * s, cx - 24 * s, cy + 10 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fill();

  // Mũi nhỏ
  ctx.beginPath();
  ctx.arc(cx, cy + 24 * s, 3 * s, 0, Math.PI * 2);
  ctx.fillStyle = '#1e1b4b';
  ctx.fill();

  // Mắt hồ ly
  ctx.strokeStyle = '#1e1b4b';
  ctx.lineWidth = Math.max(1.5, 1.8 * s);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 14 * s, cy + 10 * s, 6 * s, 1.1 * Math.PI, 1.9 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 14 * s, cy + 10 * s, 6 * s, 1.1 * Math.PI, 1.9 * Math.PI);
  ctx.stroke();

  // Dấu ấn tiên tộc trên trán
  ctx.beginPath();
  ctx.arc(cx, cy - 8 * s, 3.5 * s, 0, Math.PI * 2);
  ctx.fillStyle = isOwner ? '#ffd700' : '#a5f3fc';
  ctx.shadowColor = isOwner ? '#ffd700' : '#38bdf8';
  ctx.shadowBlur = 6 * s;
  ctx.fill();
  ctx.restore();
}

/**
 * Xác định phân cấp viền Avatar theo Cảnh Giới & Đặc Quyền
 * - owner: Tiểu thư Fuyumi (757091869183311872) — Cửu Vĩ Hoàng Kim & Hào Quang Hồng Ngọc Đa Tầng
 * - high: Lv.40+ (Kim Đan -> Đại Thừa) — Tử Kim / Huyền Tinh
 * - novice: Lv.1–39 (Luyện Khí – Trúc Cơ) — Bạch Ngọc / Thanh Lam sắc nét
 */
const frameOverlayCache = new Map();
const frameSilhouetteCache = new Map();

function buildFrameSilhouetteCanvas(frameImg, _srcSize = 128, frameMetrics = null) {
  const srcSize = 128;
  const c = createCanvas(srcSize, srcSize);
  const sCtx = c.getContext('2d');
  sCtx.drawImage(frameImg, 0, 0, srcSize, srcSize);
  const imgData = sCtx.getImageData(0, 0, srcSize, srcSize);
  const data = imgData.data;
  const total = srcSize * srcSize;

  // Exterior flood-fill from all 4 image edges using Int32Array BFS (14x faster, -27 MB RAM)
  const isExterior = new Uint8Array(total);
  const q = new Int32Array(total);
  let qLen = 0;
  for (let x = 0; x < srcSize; x += 1) {
    for (const y of [0, srcSize - 1]) {
      const idx = y * srcSize + x;
      if (!isExterior[idx] && data[idx * 4 + 3] < 80) {
        isExterior[idx] = 1;
        q[qLen++] = idx;
      }
    }
  }
  for (let y = 0; y < srcSize; y += 1) {
    for (const x of [0, srcSize - 1]) {
      const idx = y * srcSize + x;
      if (!isExterior[idx] && data[idx * 4 + 3] < 80) {
        isExterior[idx] = 1;
        q[qLen++] = idx;
      }
    }
  }
  const normScale = srcSize / 512;
  const cxPx = (frameMetrics?.cx ?? 256) * normScale;
  const cyPx = (frameMetrics?.cy ?? 256) * normScale;
  const innerBarrierR = ((frameMetrics?.rTuck ?? 166) + 3) * normScale;
  const innerBarrierR2 = innerBarrierR * innerBarrierR;
  const canFlood = (nx, ny, nIdx) => {
    if (isExterior[nIdx] || data[nIdx * 4 + 3] >= 80) return false;
    const dx = nx - cxPx;
    const dy = ny - cyPx;
    return (dx * dx + dy * dy) > innerBarrierR2;
  };
  let head = 0;
  while (head < qLen) {
    const idx = q[head++];
    const x = idx % srcSize;
    const y = (idx / srcSize) | 0;
    if (x > 0 && canFlood(x - 1, y, idx - 1)) {
      isExterior[idx - 1] = 1; q[qLen++] = idx - 1;
    }
    if (x + 1 < srcSize && canFlood(x + 1, y, idx + 1)) {
      isExterior[idx + 1] = 1; q[qLen++] = idx + 1;
    }
    if (y > 0 && canFlood(x, y - 1, idx - srcSize)) {
      isExterior[idx - srcSize] = 1; q[qLen++] = idx - srcSize;
    }
    if (y + 1 < srcSize && canFlood(x, y + 1, idx + srcSize)) {
      isExterior[idx + srcSize] = 1; q[qLen++] = idx + srcSize;
    }
  }

  const eroded = new Uint8Array(total);
  for (let y = 0; y < srcSize; y += 1) {
    for (let x = 0; x < srcSize; x += 1) {
      const idx = y * srcSize + x;
      if (isExterior[idx]) continue;
      let nearExt = false;
      for (let dy = -1; dy <= 1 && !nearExt; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= srcSize || ny < 0 || ny >= srcSize || isExterior[ny * srcSize + nx]) {
            nearExt = true;
            break;
          }
        }
      }
      if (!nearExt) eroded[idx] = 1;
    }
  }

  const maskData = sCtx.createImageData(srcSize, srcSize);
  const m = maskData.data;
  for (let i = 0; i < total; i += 1) {
    if (eroded[i]) {
      const p = i * 4;
      m[p] = 255;
      m[p + 1] = 255;
      m[p + 2] = 255;
      m[p + 3] = 255;
    }
  }
  sCtx.putImageData(maskData, 0, 0);
  return c;
}

function getFrameSilhouetteMaskSync(frameImg, tier, frameMetrics = null) {
  if (!frameImg) return null;
  const hit = lruGet(frameSilhouetteCache, tier);
  if (hit) return hit;
  try {
    const mask = buildFrameSilhouetteCanvas(frameImg, 128, frameMetrics);
    lruSet(frameSilhouetteCache, tier, mask, 80);
    return mask;
  } catch {
    return null;
  }
}

function resolveAvatarFramePath(fid) {
  const exts = ['.png', '.webp'];
  return resolveAssetPath(`frames/${fid}`, exts)
    || resolveAssetPath(`quanli/frames/${fid}`, exts)
    || null;
}

export async function preloadAvatarFrameOverlay(frameId) {
  const fid = String(frameId || '').trim();
  if (!fid || fid === 'default' || fid === 'celestial_fox_gold') return null;
  if (frameOverlayCache.has(fid)) return frameOverlayCache.get(fid);
  const fPath = resolveAvatarFramePath(fid);
  if (!fPath) {
    if (frameOverlayCache.size >= 24) {
      const oldest = frameOverlayCache.keys().next().value;
      if (oldest) frameOverlayCache.delete(oldest);
    }
    frameOverlayCache.set(fid, null);
    return null;
  }
  try {
    const buf = await fs.promises.readFile(fPath);
    const img = await loadImage(buf);
    if (frameOverlayCache.size >= 24) {
      const oldest = frameOverlayCache.keys().next().value;
      if (oldest) frameOverlayCache.delete(oldest);
    }
    frameOverlayCache.set(fid, img);
    getFrameSilhouetteMaskSync(img, fid, AVATAR_FRAME_METRICS[fid] || null);
    return img;
  } catch {
    return null;
  }
}

export function getCachedAvatarFrameOverlaySync(frameId) {
  const fid = String(frameId || '').trim();
  if (!fid || fid === 'default' || fid === 'celestial_fox_gold') return null;
  if (frameOverlayCache.has(fid)) return frameOverlayCache.get(fid);
  const fPath = resolveAvatarFramePath(fid);
  if (!fPath) return null;
  // Trigger background preload if not yet loaded
  void preloadAvatarFrameOverlay(fid);
  return null;
}

export function resolveAvatarBorderTier({ isOwner = false, level = 1, avatarFrame = 'default' } = {}) {
  const frameKey = String(avatarFrame || 'default').trim();
  if (frameKey && frameKey !== 'default' && frameKey !== 'celestial_fox_gold' && AVATAR_FRAME_BY_ID[frameKey]) {
    return frameKey;
  }
  if (isOwner || frameKey === 'celestial_fox_gold') return 'owner';
  if (Number(level) >= 40) return 'high';
  return 'novice';
}

export const AVATAR_FRAME_METRICS = {
  frame_bamboo_ink: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_plum_blossom: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_lantern_glow: { cx: 256, cy: 256, rTuck: 166, rUnder: 184 },
  frame_obsidian_ring: { cx: 256, cy: 256, rTuck: 166, rUnder: 184 },
  frame_royal_legacy: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  jade_lotus: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frost_crystal: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_moon_ripple: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_thunder_seal: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_crimson_cloud: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  amethyst_celestial: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  crimson_phoenix: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_star_nebula: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_white_lotus: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_solar_crow: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_azure_dragon: { cx: 256, cy: 256, rTuck: 166, rUnder: 186 },
  frame_kitsune_mythic: { cx: 256, cy: 256, rTuck: 166, rUnder: 192 },
  frame_chaos_primordial: { cx: 256, cy: 256, rTuck: 166, rUnder: 188 },
  frame_emperor_dragon: { cx: 256, cy: 256, rTuck: 166, rUnder: 188 },
  frame_eternal_aurora: { cx: 256, cy: 256, rTuck: 166, rUnder: 188 },
  frame_v17_01_moon_fox: { cx: 254, cy: 255, rTuck: 184, rUnder: 190 },
  frame_v17_02_azure_dragon: { cx: 255, cy: 259, rTuck: 166, rUnder: 176 },
  frame_v17_03_rainbow_ribbon: { cx: 256, cy: 254, rTuck: 164, rUnder: 178 },
  frame_v17_04_lotus_feather: { cx: 254, cy: 252, rTuck: 162, rUnder: 182 },
  frame_v17_05_night_dragon: { cx: 268, cy: 260, rTuck: 166, rUnder: 186 },
  frame_v17_06_crimson_raven: { cx: 255, cy: 253, rTuck: 168, rUnder: 184 },
  frame_v17_07_jade_leaf: { cx: 257, cy: 260, rTuck: 168, rUnder: 186 },
  frame_v17_08_frost_vine: { cx: 255, cy: 259, rTuck: 169, rUnder: 182 },
  frame_v17_09_sapphire_butterfly: { cx: 254, cy: 252, rTuck: 162, rUnder: 180 },
  ...V18_BOND_FRAME_METRICS,
};

/**
 * Vẽ Avatar tròn khử răng cưa bằng Supersampling 4x + Radial Feather Mask và Khung Viền đồng tâm tuyệt đối.
 * Khi dùng PNG frame overlay: chuẩn hóa bán kính lọt dưới gờ khung (rUnder) kết hợp Exterior Silhouette Mask
 * để lấp kín 100% khe trống bên trong khung và không tràn ra ngoài viền.
 */
export function drawAntiAliasedAvatarWithBorder(ctx, avatarImg, centerX, centerY, radius, options = {}) {
  const {
    isOwner = false,
    level = 1,
    username = 'Tu Sĩ',
    avatarFrame = 'default',
    supersampleFactor = 4,
    showAura = true,
  } = options;

  const tier = resolveAvatarBorderTier({ isOwner, level, avatarFrame });
  const isCustomFrame = Boolean(AVATAR_FRAME_BY_ID[tier] && tier !== 'default');
  const pngOverlay = isCustomFrame ? (options.frameOverlayImg || getCachedAvatarFrameOverlaySync(tier)) : null;
  const frameMetrics = pngOverlay ? (AVATAR_FRAME_METRICS[tier] || { cx: 256, cy: 256, rTuck: 166, rUnder: 186 }) : null;
  const avScale = pngOverlay
    ? (Number(options.avatarRadiusScale) > 0 ? Number(options.avatarRadiusScale) : 0.90)
    : 1;
  const visibleHoleRadius = radius * avScale;
  const underFillMult = frameMetrics ? ((frameMetrics.rUnder || 186) / (frameMetrics.rTuck || 166)) : 1;
  const drawAvatarRadius = visibleHoleRadius * underFillMult;
  // Tỷ lệ viền & hào quang chuẩn theo radius (r>=56 giữ s=1 cho /profile & /rank; r=24 thu nhỏ thanh mảnh cho /battle)
  const s = Math.max(0.42, Math.min(1, radius / 56));

  // 1. Hào quang đồng tâm phía sau Avatar (phân cấp rõ ràng)
  if (showAura) {
    ctx.save();
    const baseAuraOffset = tier === 'owner' ? 28 : isCustomFrame ? 14 : tier === 'high' ? 22 : 16;
    const auraR = radius + baseAuraOffset * s;
    const auraGrad = ctx.createRadialGradient(centerX, centerY, drawAvatarRadius * 0.82, centerX, centerY, auraR);
    if (tier === 'owner') {
      auraGrad.addColorStop(0, 'rgba(244, 63, 94, 0.58)');
      auraGrad.addColorStop(0.45, 'rgba(251, 191, 36, 0.36)');
      auraGrad.addColorStop(0.78, 'rgba(236, 72, 153, 0.16)');
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else if (isCustomFrame) {
      const pal = AVATAR_FRAME_BY_ID[tier]?.palette || ['#c084fc', '#7e22ce', '#f5d0fe'];
      auraGrad.addColorStop(0, `${pal[0]}73`);
      auraGrad.addColorStop(0.55, `${pal[1]}38`);
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else if (tier === 'high') {
      auraGrad.addColorStop(0, 'rgba(168, 85, 247, 0.44)');
      auraGrad.addColorStop(0.55, 'rgba(251, 191, 36, 0.22)');
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      auraGrad.addColorStop(0, 'rgba(56, 189, 248, 0.34)');
      auraGrad.addColorStop(0.6, 'rgba(45, 212, 191, 0.14)');
      auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.arc(centerX, centerY, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Render Avatar trên Offscreen Canvas High-DPI Supersampling + Radial Feather Mask (khử răng cưa tuyệt đối)
  const ctm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const effScaleX = ctm ? Math.max(1, Math.hypot(ctm.a, ctm.b)) : 1;
  const effScaleY = ctm ? Math.max(1, Math.hypot(ctm.c, ctm.d)) : 1;
  const effScale = Math.max(effScaleX, effScaleY);
  const effSsFactor = Math.max(supersampleFactor, effScale * 2);
  const diameter = drawAvatarRadius * 2;
  const ssSize = Math.max(64, Math.round(diameter * effSsFactor));
  const ssRadius = ssSize / 2;
  const ssCanvas = createCanvas(ssSize, ssSize);
  const ssCtx = ssCanvas.getContext('2d');
  ssCtx.imageSmoothingEnabled = true;
  ssCtx.imageSmoothingQuality = 'high';

  if (avatarImg && avatarImg.width > 0 && avatarImg.height > 0) {
    // Center-crop giữ nguyên tỷ lệ khung hình (object-fit: cover)
    const srcMin = Math.min(avatarImg.width, avatarImg.height);
    const sx = (avatarImg.width - srcMin) / 2;
    const sy = (avatarImg.height - srcMin) / 2;
    ssCtx.drawImage(avatarImg, sx, sy, srcMin, srcMin, 0, 0, ssSize, ssSize);
  } else {
    const initial = sanitizeText(username).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1) || 'F';
    drawProceduralAvatar(ssCtx, 0, 0, ssSize, isOwner, initial);
  }

  // Cắt mặt nạ tròn bằng destination-in kèm feather mượt 0.75px tương đương ở biên
  ssCtx.globalCompositeOperation = 'destination-in';
  const featherPx = Math.max(1.5, effSsFactor * 0.75);
  const maskGrad = ssCtx.createRadialGradient(
    ssRadius, ssRadius, Math.max(0, ssRadius - featherPx),
    ssRadius, ssRadius, ssRadius
  );
  maskGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  maskGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ssCtx.fillStyle = maskGrad;
  ssCtx.beginPath();
  ssCtx.arc(ssRadius, ssRadius, ssRadius, 0, Math.PI * 2);
  ssCtx.fill();

  // Hạ mẫu mượt xuống canvas chính tại đúng tâm (centerX, centerY) theo mật độ pixel thực tế (effScale)
  if (pngOverlay && frameMetrics) {
    const srcW = pngOverlay.width || 512;
    const srcH = pngOverlay.height || 512;
    const normScale = srcW / 512;
    const k = visibleHoleRadius / ((frameMetrics.rTuck || 166) * normScale);
    const drawW = srcW * k;
    const drawH = srcH * k;
    const drawX = centerX - (frameMetrics.cx * normScale) * k;
    const drawY = centerY - (frameMetrics.cy * normScale) * k;

    const silMask = getFrameSilhouetteMaskSync(pngOverlay, tier, frameMetrics);
    if (silMask) {
      const boxW = Math.max(8, Math.ceil(drawW * effScaleX));
      const boxH = Math.max(8, Math.ceil(drawH * effScaleY));
      const comp = createCanvas(boxW, boxH);
      const compCtx = comp.getContext('2d');
      compCtx.imageSmoothingEnabled = true;
      compCtx.imageSmoothingQuality = 'high';
      const relX = centerX - drawX;
      const relY = centerY - drawY;
      const compScaleX = boxW / drawW;
      const compScaleY = boxH / drawH;
      drawImageCrisp(
        compCtx,
        ssCanvas,
        (relX - drawAvatarRadius) * compScaleX,
        (relY - drawAvatarRadius) * compScaleY,
        diameter * compScaleX,
        diameter * compScaleY,
      );
      compCtx.globalCompositeOperation = 'destination-in';
      compCtx.drawImage(silMask, 0, 0, boxW, boxH);
      ctx.save();
      drawImageCrisp(ctx, comp, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.save();
      drawImageCrisp(ctx, ssCanvas, centerX - drawAvatarRadius, centerY - drawAvatarRadius, diameter, diameter);
      ctx.restore();
    }
  } else {
    ctx.save();
    drawImageCrisp(ctx, ssCanvas, centerX - drawAvatarRadius, centerY - drawAvatarRadius, diameter, diameter);
    ctx.restore();
  }

  // 3. Vẽ Hệ Vòng Viền Đồng Tâm (chung 1 tọa độ centerX, centerY — không bao giờ lệch 1px)
  ctx.save();

  // 3a. Vòng khóa mép trong (inner seam-seal) — bỏ qua khi có PNG frame overlay để không lộ viền trắng
  if (!pngOverlay) {
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius - 0.3 * s, 0, Math.PI * 2);
    ctx.strokeStyle = tier === 'owner'
      ? 'rgba(255, 241, 180, 0.75)'
      : tier === 'high'
        ? 'rgba(233, 213, 255, 0.6)'
        : 'rgba(224, 242, 254, 0.55)';
    ctx.lineWidth = Math.max(0.8, 1.4 * s);
    ctx.stroke();
  }

  if (tier === 'owner') {
    // --- VIỀN ĐỘC QUYỀN TIỂU THƯ FUYUMI: CỬU VĨ HOÀNG KIM & HÀO QUANG HỒNG NGỌC ĐA TẦNG ---
    // Vòng hào quang mỏng ngoài cùng (Celestial Outer Orbit)
    const outerR = radius + 6.2 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerR, 0, Math.PI * 2);
    const orbitGrad = ctx.createLinearGradient(centerX - outerR, centerY - outerR, centerX + outerR, centerY + outerR);
    orbitGrad.addColorStop(0, 'rgba(254, 240, 138, 0.72)');
    orbitGrad.addColorStop(0.5, 'rgba(244, 63, 94, 0.65)');
    orbitGrad.addColorStop(1, 'rgba(251, 191, 36, 0.72)');
    ctx.strokeStyle = orbitGrad;
    ctx.lineWidth = Math.max(0.7, 1.1 * s);
    ctx.stroke();

    // Vòng chính Hoàng Kim - Hồng Ngọc điêu khắc
    const mainR = radius + 1.8 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, mainR, 0, Math.PI * 2);
    const mainGrad = ctx.createLinearGradient(centerX - mainR, centerY - mainR, centerX + mainR, centerY + mainR);
    mainGrad.addColorStop(0, '#fff7cc');
    mainGrad.addColorStop(0.28, '#fbbf24');
    mainGrad.addColorStop(0.55, '#f43f5e');
    mainGrad.addColorStop(0.8, '#f59e0b');
    mainGrad.addColorStop(1, '#fef08a');
    ctx.strokeStyle = mainGrad;
    ctx.lineWidth = Math.max(1.8, 4.0 * s);
    ctx.stroke();

    // 7 Ngọc Châu Hồng Ngọc & Hoàng Kim đối xứng vòm trên & hai bên (chừa 6h cho Level Badge)
    const crownGems = [
      { angle: -Math.PI / 2, r: 5.4, core: '#ffffff', rim: '#f43f5e', glow: '#ffd700', star: true },
      { angle: -Math.PI * 0.63, r: 2.8, core: '#fef08a', rim: '#fbbf24', glow: '#fbbf24' },
      { angle: -Math.PI * 0.37, r: 2.8, core: '#fef08a', rim: '#fbbf24', glow: '#fbbf24' },
      { angle: -Math.PI * 0.78, r: 4.1, core: '#ffe4e6', rim: '#ec4899', glow: '#f43f5e' },
      { angle: -Math.PI * 0.22, r: 4.1, core: '#ffe4e6', rim: '#ec4899', glow: '#f43f5e' },
      { angle: Math.PI, r: 3.6, core: '#fef08a', rim: '#f59e0b', glow: '#ec4899' },
      { angle: 0, r: 3.6, core: '#fef08a', rim: '#f59e0b', glow: '#ec4899' },
    ];
    for (const g of crownGems) {
      const gx = centerX + mainR * Math.cos(g.angle);
      const gy = centerY + mainR * Math.sin(g.angle);
      ctx.beginPath();
      ctx.arc(gx, gy, g.r * s, 0, Math.PI * 2);
      ctx.fillStyle = g.core;
      ctx.fill();
      ctx.strokeStyle = g.rim;
      ctx.lineWidth = Math.max(0.7, 1.2 * s);
      ctx.stroke();
      if (g.star) {
        drawStarSparkle(ctx, gx, gy - 1.5 * s, 4.8 * s, '#ffffff', '#ffd700');
      }
    }

    // Hạt sáng tinh tú quanh quỹ đạo ngoài
    const sparkles = [-Math.PI * 0.88, -Math.PI * 0.12, Math.PI * 0.15, Math.PI * 0.85];
    for (const ang of sparkles) {
      const sx = centerX + outerR * Math.cos(ang);
      const sy = centerY + outerR * Math.sin(ang);
      drawStarSparkle(ctx, sx, sy, 3.2 * s, '#fef08a', '#f43f5e');
    }
  } else if (isCustomFrame) {
    if (pngOverlay) {
      const metrics = frameMetrics || AVATAR_FRAME_METRICS[tier] || { cx: 256, cy: 256, rTuck: 166 };
      const srcW = pngOverlay.width || 512;
      const srcH = pngOverlay.height || 512;
      const normScale = srcW / 512;
      const k = visibleHoleRadius / (metrics.rTuck * normScale);
      const drawW = srcW * k;
      const drawH = srcH * k;
      const drawX = centerX - (metrics.cx * normScale) * k;
      const drawY = centerY - (metrics.cy * normScale) * k;
      drawImageCrisp(ctx, pngOverlay, drawX, drawY, drawW, drawH);
    } else {
      const frameMeta = AVATAR_FRAME_BY_ID[tier];
      const pal = frameMeta?.palette || ['#c084fc', '#7e22ce', '#f5d0fe'];
      const isMythicFrame = frameMeta?.rarity_key === 'mythic';
      const isEpicFrame = frameMeta?.rarity_key === 'epic';

      const outerR = radius + (isMythicFrame ? 6.0 : 5.0) * s;
      ctx.beginPath();
      ctx.arc(centerX, centerY, outerR, 0, Math.PI * 2);
      ctx.strokeStyle = `${pal[0]}99`;
      ctx.lineWidth = Math.max(0.8, (isMythicFrame ? 1.5 : 1.1) * s);
      ctx.stroke();

      const mainR = radius + 1.6 * s;
      ctx.beginPath();
      ctx.arc(centerX, centerY, mainR, 0, Math.PI * 2);
      const sGrad = ctx.createLinearGradient(centerX - mainR, centerY - mainR, centerX + mainR, centerY + mainR);
      sGrad.addColorStop(0, pal[2] || pal[0]);
      sGrad.addColorStop(0.5, pal[0]);
      sGrad.addColorStop(1, pal[1]);
      ctx.strokeStyle = sGrad;
      ctx.lineWidth = Math.max(1.8, (isMythicFrame ? 4.2 : isEpicFrame ? 3.8 : 3.4) * s);
      ctx.stroke();

      const gemAngles = isMythicFrame
        ? [-Math.PI / 2, -Math.PI * 0.72, -Math.PI * 0.28, Math.PI, 0, Math.PI * 0.78, Math.PI * 0.22]
        : isEpicFrame
          ? [-Math.PI / 2, -Math.PI * 0.78, -Math.PI * 0.22, Math.PI, 0]
          : [-Math.PI / 2, Math.PI, 0];
      for (const ang of gemAngles) {
        const gx = centerX + mainR * Math.cos(ang);
        const gy = centerY + mainR * Math.sin(ang);
        drawStarSparkle(ctx, gx, gy, (ang === -Math.PI / 2 ? 4.4 : 2.9) * s, pal[2] || '#ffffff', pal[0]);
      }
    }
  } else if (tier === 'high') {
    // --- VIỀN CẢNH GIỚI CAO (KIM ĐAN -> ĐẠI THỪA): TỬ KIM / HUYỀN TINH ---
    const outerR = radius + 4.8 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.45)';
    ctx.lineWidth = Math.max(0.7, 1.0 * s);
    ctx.stroke();

    const mainR = radius + 1.5 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, mainR, 0, Math.PI * 2);
    const highGrad = ctx.createLinearGradient(centerX - mainR, centerY - mainR, centerX + mainR, centerY + mainR);
    highGrad.addColorStop(0, '#f3e8ff');
    highGrad.addColorStop(0.35, '#a855f7');
    highGrad.addColorStop(0.7, '#fbbf24');
    highGrad.addColorStop(1, '#c084fc');
    ctx.strokeStyle = highGrad;
    ctx.lineWidth = Math.max(1.6, 3.4 * s);
    ctx.shadowColor = 'rgba(168, 85, 247, 0.72)';
    ctx.shadowBlur = 9 * s;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 3 điểm tinh tú nhẹ trên vòm
    const highGems = [
      { angle: -Math.PI / 2, r: 4.0 },
      { angle: -Math.PI * 0.75, r: 2.8 },
      { angle: -Math.PI * 0.25, r: 2.8 },
    ];
    for (const g of highGems) {
      const gx = centerX + mainR * Math.cos(g.angle);
      const gy = centerY + mainR * Math.sin(g.angle);
      ctx.beginPath();
      ctx.arc(gx, gy, g.r * s, 0, Math.PI * 2);
      ctx.fillStyle = '#faf5ff';
      ctx.shadowColor = '#c084fc';
      ctx.shadowBlur = 6 * s;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  } else {
    // --- VIỀN TÂN THỦ (LUYỆN KHÍ – TRÚC CƠ): BẠCH NGỌC / THANH LAM GỌN ĐẸP SẮC NÉT ---
    const outerR = radius + 4.0 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.32)';
    ctx.lineWidth = Math.max(0.6, 0.9 * s);
    ctx.stroke();

    const mainR = radius + 1.4 * s;
    ctx.beginPath();
    ctx.arc(centerX, centerY, mainR, 0, Math.PI * 2);
    const noviceGrad = ctx.createLinearGradient(centerX - mainR, centerY - mainR, centerX + mainR, centerY + mainR);
    noviceGrad.addColorStop(0, '#e0f2fe');
    noviceGrad.addColorStop(0.45, '#38bdf8');
    noviceGrad.addColorStop(0.85, '#2dd4bf');
    noviceGrad.addColorStop(1, '#bae6fd');
    ctx.strokeStyle = noviceGrad;
    ctx.lineWidth = Math.max(1.5, 3.0 * s);
    ctx.shadowColor = 'rgba(56, 189, 248, 0.55)';
    ctx.shadowBlur = 7 * s;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 1 viên bạch ngọc nhỏ tinh tế tại đỉnh 12h
    const topX = centerX;
    const topY = centerY - mainR;
    ctx.beginPath();
    ctx.arc(topX, topY, 3.0 * s, 0, Math.PI * 2);
    ctx.fillStyle = '#f0f9ff';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 5 * s;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  ctx.restore();
}

/**
 * Tải ảnh badge/icon local trong assets/ dùng chung bộ nhớ đệm LRU trong RAM
 */
export async function loadBadgeImage(assetRelPath) {
  if (!assetRelPath) return null;
  return loadImageSafe(null, 1500, assetRelPath);
}

/**
 * Loại bỏ các emoji Unicode Windows và Discord custom emoji tags (<:name:id>, <a:name:id>) để thay bằng icon PNG sắc nét trên Canvas
 */
export function stripLeadingEmojis(str) {
  if (!str) return '';
  return String(str)
    .replace(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g, ' ')
    .replace(/^[\s\uFE0F\u200D\u2600-\u27BF\u{1F300}-\u{1FAFF}]+/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Vẽ icon PNG sắc nét kèm chuỗi text trên cùng 1 hàng (căn giữa theo trục dọc)
 */
export function drawIconText(ctx, iconImg, text, x, y, options = {}) {
  const {
    iconSize = 14,
    gap = 5,
    align = 'left',
    font = null,
    fillStyle = null,
    textOffsetY = 0.5,
  } = options;

  ctx.save();
  if (font) ctx.font = font;
  if (fillStyle) ctx.fillStyle = fillStyle;
  ctx.textBaseline = 'middle';

  const cleanTxt = sanitizeText(text);
  const textW = cleanTxt ? ctx.measureText(cleanTxt).width : 0;
  const hasIcon = Boolean(iconImg && iconImg.width && iconImg.height);
  const totalW = (hasIcon ? iconSize + (cleanTxt ? gap : 0) : 0) + textW;

  let curX = x;
  if (align === 'center') curX = x - totalW / 2;
  else if (align === 'right') curX = x - totalW;

  if (hasIcon) {
    drawImageCrisp(ctx, iconImg, curX, y - iconSize / 2, iconSize, iconSize);
    curX += iconSize + gap;
  }
  if (cleanTxt) {
    ctx.textAlign = 'left';
    ctx.fillText(cleanTxt, curX, y + textOffsetY);
  }
  ctx.restore();
  return totalW;
}

/**
 * Tự động thu nhỏ cỡ chữ trên 1 dòng duy nhất để hiển thị ĐẦY ĐỦ tên trang bị,
 * tuyệt đối không cắt cụt "..." và không xuống dòng.
 */
export function drawAutoFitSingleLineText(ctx, text, x, y, maxWidth, options = {}) {
  const {
    maxFont = 10.5,
    minFont = 6.0,
    weight = 'bold',
    align = 'center',
    color = '#ffffff',
  } = options;

  const clean = sanitizeText(String(text || '')).trim();
  const makeFont = (sz) => (weight ? `${weight} ${sz}px ${FONT_FAMILY}` : `${sz}px ${FONT_FAMILY}`);
  ctx.save();
  let chosen = minFont;
  for (let size = maxFont; size >= minFont; size -= 0.25) {
    ctx.font = makeFont(size);
    if (ctx.measureText(clean).width <= maxWidth) {
      chosen = size;
      break;
    }
  }
  ctx.font = makeFont(chosen);
  let measuredW = ctx.measureText(clean).width;
  if (measuredW > maxWidth && measuredW > 0) {
    const scaled = Math.max(4.2, Number((chosen * (maxWidth / measuredW)).toFixed(2)));
    chosen = scaled;
    ctx.font = makeFont(chosen);
    measuredW = ctx.measureText(clean).width;
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (measuredW > maxWidth) {
    ctx.fillText(clean, x, y, maxWidth);
  } else {
    ctx.fillText(clean, x, y);
  }
  ctx.restore();
  return chosen;
}

/**
 * Vẽ icon PNG sắc nét kèm chữ tự động thu nhỏ trên 1 dòng để không bao giờ bị cắt cụt "..."
 */
export function drawAutoFitIconText(ctx, iconImg, text, x, y, maxWidth, options = {}) {
  const {
    iconSize = 14,
    gap = 5,
    maxFont = 11,
    minFont = 6.0,
    weight = '',
    color = '#ffffff',
    textOffsetY = 0.5,
  } = options;

  const hasIcon = Boolean(iconImg && iconImg.width && iconImg.height);
  let textX = x;
  let availW = maxWidth;
  if (hasIcon) {
    drawImageCrisp(ctx, iconImg, x, y - iconSize / 2, iconSize, iconSize);
    textX = x + iconSize + gap;
    availW = Math.max(20, maxWidth - iconSize - gap);
  }
  return drawAutoFitSingleLineText(ctx, text, textX, y + textOffsetY, availW, {
    maxFont,
    minFont,
    weight,
    align: 'left',
    color,
  });
}

/**
 * Vẽ huy hiệu lục giác vát nhọn 2 đầu ngang (vàng đào kim loại) cho nhãn ATK / DEF / SPD
 */
export function drawHexBadge(ctx, x, y, w, h, label, options = {}) {
  const {
    fontSize = 9.5,
    textColor = '#14111f',
    gradColors = ['#ffe1bd', '#f4b37e', '#e5955f'],
    borderColor = 'rgba(255, 238, 214, 0.55)',
  } = options;

  const tip = Math.min(h * 0.36, w * 0.22, 7.0);
  const midY = y + h / 2;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + tip, y);
  ctx.lineTo(x + w - tip, y);
  ctx.lineTo(x + w, midY);
  ctx.lineTo(x + w - tip, y + h);
  ctx.lineTo(x + tip, y + h);
  ctx.lineTo(x, midY);
  ctx.closePath();

  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, gradColors[0]);
  grad.addColorStop(0.5, gradColors[1]);
  grad.addColorStop(1, gradColors[2]);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = `bold ${fontSize}px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sanitizeText(label), x + w / 2, midY + 0.5);
  ctx.restore();
}

/**
 * Vẽ icon PNG + text tự động thu nhỏ cỡ chữ trên 1 dòng và CĂN GIỮA hoàn toàn quanh centerX
 */
export function drawCenteredAutoFitIconText(ctx, iconImg, text, centerX, centerY, maxWidth, options = {}) {
  const {
    iconSize = 18,
    gap = 6,
    maxFont = 12,
    minFont = 8.0,
    weight = 'bold',
    color = '#fbcfe8',
    textOffsetY = 0.5,
  } = options;

  const clean = sanitizeText(String(text || '')).trim();
  const hasIcon = Boolean(iconImg && iconImg.width && iconImg.height);
  const iconSpace = hasIcon ? iconSize + (clean ? gap : 0) : 0;
  const availTextW = Math.max(16, maxWidth - iconSpace);
  const makeFont = (sz) => (weight ? `${weight} ${sz}px ${FONT_FAMILY}` : `${sz}px ${FONT_FAMILY}`);

  ctx.save();
  let chosen = minFont;
  let textW = 0;
  for (let size = maxFont; size >= minFont; size -= 0.25) {
    ctx.font = makeFont(size);
    const w = ctx.measureText(clean).width;
    if (w <= availTextW) {
      chosen = size;
      textW = w;
      break;
    }
    textW = w;
  }
  ctx.font = makeFont(chosen);
  const clampedTextW = Math.min(textW, availTextW);
  const totalW = iconSpace + clampedTextW;
  let curX = centerX - totalW / 2;

  if (hasIcon) {
    drawImageCrisp(ctx, iconImg, curX, centerY - iconSize / 2, iconSize, iconSize);
    curX += iconSize + gap;
  }
  if (clean) {
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (textW > availTextW) {
      ctx.fillText(clean, curX, centerY + textOffsetY, availTextW);
    } else {
      ctx.fillText(clean, curX, centerY + textOffsetY);
    }
  }
  ctx.restore();
  return chosen;
}

/**
 * Render thẻ xem trước Viền Avatar 320x320 PNG/WebP cho /shop Quầy Viền Avatar
 */
export async function renderFramePreviewBuffer(frameId, options = {}) {
  const fid = String(frameId || 'default').trim();
  const meta = AVATAR_FRAME_BY_ID[fid] || AVATAR_FRAME_BY_ID.default;
  const overlayImg = await preloadAvatarFrameOverlay(fid);

  const w = 320;
  const h = 320;
  return withCanvasRenderSlot(async () => {
    const canvasOverrides = extractCanvasOverrides(options, { honorScale: true });
    const { canvas, ctx, dims } = createConfiguredCanvas(w, h, 'frame_preview', canvasOverrides);

    // Nền tiên giới tối sang trọng
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0f0a1e');
    bg.addColorStop(0.55, '#1e1136');
    bg.addColorStop(1, '#2b1038');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Vòng trang trí mờ
    ctx.strokeStyle = 'rgba(246, 213, 122, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Avatar mẫu + Viền Avatar đang xem trước
    drawAntiAliasedAvatarWithBorder(ctx, null, w / 2, 130, 66, {
      isOwner: false,
      level: 60,
      username: 'SuMi',
      avatarFrame: fid,
      frameOverlayImg: overlayImg,
      supersampleFactor: 2,
      showAura: true,
    });

    // Tên viền & giá
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fde68a';
    ctx.font = `bold 16px ${FONT_FAMILY}`;
    ctx.fillText(sanitizeText(meta?.name || fid), w / 2, 248, 280);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `12px ${FONT_FAMILY}`;
    const priceTxt = meta?.is_bond_exclusive
      ? 'Chân Thần Bậc 10/10 • +50% LT & EXP'
      : (meta?.price > 0 ? `${meta.price.toLocaleString('vi-VN')} Linh Thạch` : 'Mặc Định');
    ctx.fillText(priceTxt, w / 2, 274, 280);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `11px ${FONT_FAMILY}`;
    ctx.fillText(`/equip ma_id:${fid}`, w / 2, 296, 280);

    return encodeCanvas(canvas, options.format || 'png', options.webpQuality ?? dims.webpQuality);
  });
}

const ELEMENT_BORDER_PALETTES = {
  hoa: ['#fb7185', '#f97316', '#fde047'],
  thuy: ['#38bdf8', '#2563eb', '#a5f3fc'],
  moc: ['#34d399', '#10b981', '#fef08a'],
  kim: ['#fde047', '#f59e0b', '#f8fafc'],
  tho: ['#d97706', '#fbbf24', '#78350f'],
  loi: ['#c084fc', '#6366f1', '#fef08a'],
  quang: ['#fef9c3', '#fde047', '#38bdf8'],
  am: ['#a855f7', '#dc2626', '#1e1b4b'],
  hukhong: ['#818cf8', '#c084fc', '#38bdf8'],
  hondon: ['#f472b6', '#fbbf24', '#c084fc'],
  luanhoi: ['#f43f5e', '#a855f7', '#fbbf24'],
};

function resolveElementBorderPalette(element) {
  const s = String(element || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, '');
  if (s.includes('hoa')) return ELEMENT_BORDER_PALETTES.hoa;
  if (s.includes('thuy')) return ELEMENT_BORDER_PALETTES.thuy;
  if (s.includes('moc')) return ELEMENT_BORDER_PALETTES.moc;
  if (s.includes('kim')) return ELEMENT_BORDER_PALETTES.kim;
  if (s.includes('tho')) return ELEMENT_BORDER_PALETTES.tho;
  if (s.includes('loi')) return ELEMENT_BORDER_PALETTES.loi;
  if (s.includes('quang')) return ELEMENT_BORDER_PALETTES.quang;
  if (s.includes('am')) return ELEMENT_BORDER_PALETTES.am;
  if (s.includes('hukhong')) return ELEMENT_BORDER_PALETTES.hukhong;
  if (s.includes('luanhoi')) return ELEMENT_BORDER_PALETTES.luanhoi;
  return ELEMENT_BORDER_PALETTES.hondon;
}

/**
 * Vẽ viền Chân Thần tĩnh theo Hệ Nguyên Tố (40 Pet Tiến Hóa + Cửu Vĩ Hồng Hồ).
 * Kết hợp hào quang đa lớp, vòng pháp trận ẩn dưới nền sprite, viền kép kim loại
 * và hoa văn góc + kim cương 4 cánh. Luôn ép shadowBlur = 0 khi allowShadowBlur === false.
 */
export function drawElementalPetBorderFX(ctx, x, y, w, h, radius = 12, element = 'Hỗn Độn', options = {}) {
  const { allowShadowBlur = true, lineWidth = 2.4 } = options;
  const [c1, c2, c3] = resolveElementBorderPalette(element);
  const rad = Math.min(radius, w / 2, h / 2);
  const minSide = Math.min(w, h);
  const sc = Math.max(0.65, Math.min(1.65, minSide / 135));
  const cx = x + w / 2;
  const cy = y + h / 2;

  const traceRect = (rx, ry, rw, rh, rr) => {
    const r2 = Math.min(rr, rw / 2, rh / 2);
    ctx.beginPath();
    ctx.moveTo(rx + r2, ry);
    ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r2);
    ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r2);
    ctx.arcTo(rx, ry + rh, rx, ry, r2);
    ctx.arcTo(rx, ry, rx + rw, ry, r2);
    ctx.closePath();
  };

  const drawFourPointStar = (sx, sy, outerR, innerR, fill) => {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const px = sx + Math.cos(a) * r;
      const py = sy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  };

  const drawGemDiamond = (gx, gy, rx, ry, fillColor, strokeColor = '#ffffff') => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(gx, gy - ry);
    ctx.lineTo(gx + rx, gy);
    ctx.lineTo(gx, gy + ry);
    ctx.lineTo(gx - rx, gy);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(0.7, 0.9 * sc);
    ctx.stroke();
    ctx.restore();
  };

  ctx.save();

  // 1. Hào quang & Pháp trận ẩn dịu phía sau Linh Thú (vẽ trước drawImage)
  const bgHalo = ctx.createRadialGradient(cx, cy, minSide * 0.05, cx, cy, minSide * 0.56);
  bgHalo.addColorStop(0, `${c1}38`);
  bgHalo.addColorStop(0.55, `${c2}1a`);
  bgHalo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bgHalo;
  traceRect(x + 2, y + 2, w - 4, h - 4, Math.max(2, rad - 2));
  ctx.fill();

  const ringR = minSide * 0.42;
  ctx.save();
  ctx.strokeStyle = `${c3}3d`;
  ctx.lineWidth = Math.max(0.9, 1.1 * sc);
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([Math.max(4, 6 * sc), Math.max(3, 4.5 * sc)]);
  ctx.strokeStyle = `${c1}45`;
  ctx.lineWidth = Math.max(0.8, 0.9 * sc);
  ctx.beginPath();
  ctx.arc(cx, cy, ringR * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 2. Lớp phát sáng viền ngoài giả lập bloom sắc nét (kể cả khi allowShadowBlur = false)
  const auraGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  auraGrad.addColorStop(0, `${c1}30`);
  auraGrad.addColorStop(0.5, `${c2}38`);
  auraGrad.addColorStop(1, `${c3}30`);
  traceRect(x - 1.5, y - 1.5, w + 3, h + 3, rad + 1.5);
  ctx.strokeStyle = auraGrad;
  ctx.lineWidth = lineWidth + 5.0;
  ctx.shadowBlur = 0;
  ctx.stroke();

  traceRect(x - 0.5, y - 0.5, w + 1, h + 1, rad + 0.5);
  ctx.strokeStyle = `${c2}52`;
  ctx.lineWidth = lineWidth + 2.2;
  ctx.stroke();

  // 3. Viền kim loại chính 4 điểm chuyển sắc rực rỡ
  traceRect(x, y, w, h, rad);
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.35, c3);
  grad.addColorStop(0.7, c2);
  grad.addColorStop(1, c1);
  ctx.strokeStyle = grad;
  ctx.lineWidth = lineWidth + 0.5;
  if (allowShadowBlur) {
    ctx.shadowColor = c2;
    ctx.shadowBlur = 11;
  } else {
    ctx.shadowBlur = 0;
  }
  ctx.stroke();

  // 4. Đường viền nội tuyến kép & ray ánh sáng đứt khúc tinh xảo
  ctx.shadowBlur = 0;
  const bevelGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  bevelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
  bevelGrad.addColorStop(0.5, `${c3}aa`);
  bevelGrad.addColorStop(1, 'rgba(255, 255, 255, 0.55)');
  traceRect(x + 3.5, y + 3.5, w - 7, h - 7, Math.max(2, rad - 3));
  ctx.strokeStyle = bevelGrad;
  ctx.lineWidth = 1.05;
  ctx.stroke();

  ctx.setLineDash([Math.max(6, 9 * sc), Math.max(4, 6 * sc)]);
  traceRect(x + 6.5, y + 6.5, w - 13, h - 13, Math.max(2, rad - 5));
  ctx.strokeStyle = `${c1}66`;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.setLineDash([]);

  // 5. Cánh giáp L-Bracket 4 góc + Bảo thạch + Tinh tú 4 cánh
  const arm = Math.min(20 * sc, w * 0.2, h * 0.22);
  const cornerDefs = [
    { px: x - 1, py: y - 1, dx: 1, dy: 1 },
    { px: x + w + 1, py: y - 1, dx: -1, dy: 1 },
    { px: x - 1, py: y + h + 1, dx: 1, dy: -1 },
    { px: x + w + 1, py: y + h + 1, dx: -1, dy: -1 },
  ];
  ctx.strokeStyle = c3;
  ctx.lineWidth = Math.max(1.8, 2.2 * sc);
  ctx.lineCap = 'round';
  for (const { px, py, dx, dy } of cornerDefs) {
    ctx.beginPath();
    ctx.moveTo(px + dx * arm, py);
    ctx.lineTo(px + dx * 2, py);
    ctx.lineTo(px, py + dy * 2);
    ctx.lineTo(px, py + dy * arm);
    ctx.stroke();

    // Đuôi chỉ mảnh bên trong mỗi góc
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(px + dx * (arm * 0.65), py + dy * 3.5);
    ctx.lineTo(px + dx * 3.5, py + dy * 3.5);
    ctx.lineTo(px + dx * 3.5, py + dy * (arm * 0.65));
    ctx.stroke();
    ctx.restore();

    const gx = px + dx * (3.8 * sc);
    const gy = py + dy * (3.8 * sc);
    drawFourPointStar(gx, gy, 5.2 * sc, 1.7 * sc, '#ffffff');
    drawGemDiamond(gx, gy, 2.5 * sc, 2.5 * sc, c1, c3);
  }

  // 6. Khảm Trung Tâm (Trên • Dưới • Trái • Phải) tạo dáng Thần Khí Chí Tôn
  const wing = Math.min(18 * sc, w * 0.14);
  for (const ty of [y, y + h]) {
    ctx.beginPath();
    ctx.moveTo(cx - wing, ty);
    ctx.lineTo(cx + wing, ty);
    ctx.strokeStyle = c3;
    ctx.lineWidth = Math.max(1.8, 2.1 * sc);
    ctx.stroke();
    drawFourPointStar(cx, ty, 6.2 * sc, 2.0 * sc, '#fff7ed');
    drawGemDiamond(cx, ty, 3.6 * sc, 3.0 * sc, c1, c3);
  }

  const sideWing = Math.min(14 * sc, h * 0.14);
  for (const sx of [x, x + w]) {
    ctx.beginPath();
    ctx.moveTo(sx, cy - sideWing);
    ctx.lineTo(sx, cy + sideWing);
    ctx.strokeStyle = c2;
    ctx.lineWidth = Math.max(1.6, 1.9 * sc);
    ctx.stroke();
    drawGemDiamond(sx, cy, 2.8 * sc, 4.0 * sc, c3, '#ffffff');
  }

  ctx.restore();
}

/**
 * Xác định cấp tiến hóa của Pháp Bảo Cứu Cực (0 = không phải Cứu Cực; 1 | 2 | 3 = Dạng 1..3).
 */
export function resolveCuuCucStage(item) {
  if (!item || typeof item !== 'object') return 0;
  const id = String(item.item_id || item.id || '').trim();
  const dispKey = String(item.display_rarity_key || '').trim().toLowerCase();
  const rarKey = String(item.rarity_key || '').trim().toLowerCase();
  const rarNorm = String(item.rarity || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const isCuuCuc = Boolean(
    item.is_signature
    || dispKey.startsWith('cuu_cuc')
    || rarKey.startsWith('cuu_cuc')
    || rarNorm.includes('cuu cuc')
    || /^sig_(weapon|gem|soul)_/i.test(id),
  );
  if (!isCuuCuc) return 0;

  const explicitStage = Number(item.signature_effective_stage ?? item.signature_stage);
  if (Number.isFinite(explicitStage) && explicitStage >= 1) {
    return Math.min(3, Math.max(1, Math.floor(explicitStage)));
  }
  if (dispKey === 'cuu_cuc_s3' || rarKey === 'cuu_cuc_s3') return 3;
  if (dispKey === 'cuu_cuc_s2' || rarKey === 'cuu_cuc_s2') return 2;
  const fileStr = String(item.file || item.asset_path || '');
  if (/_s3(?:\.|$)/i.test(fileStr) || /dang\s*3|stage\s*3/i.test(rarNorm)) return 3;
  if (/_s2(?:\.|$)/i.test(fileStr) || /dang\s*2|stage\s*2/i.test(rarNorm)) return 2;
  return 1;
}

/**
 * Bảng màu Gradient 3 cấp của Trấn Bảo Cứu Cực:
 * - Dạng 1: Xích Kim Hồng Mông (Đỏ Ruby Hoàng Gia → Vàng Kim Nóng Chảy)
 * - Dạng 2: Tử Kim Tinh Hà (Tím Hoàng Gia → Hồng Mẫu Đơn → Vàng Thái Dương)
 * - Dạng 3: Thái Sơ Lưu Ly Thần Quang (Tím Tinh Không → Hồng Đế Vương → Lam Lưu Ly → Vàng Bạch Kim + 3D Pop & Lấp Lánh)
 */
export function getCuuCucStageVisualStyle(stage = 1) {
  const s = Math.min(3, Math.max(1, Math.floor(Number(stage) || 1)));
  if (s === 3) {
    return {
      stage: 3,
      key: 'cuu_cuc_s3',
      label: 'CỨU CỰC CHUYÊN VŨ',
      bgStops: [
        [0, 'rgba(91, 33, 182, 0.78)'],
        [0.36, 'rgba(219, 39, 119, 0.68)'],
        [0.70, 'rgba(14, 116, 144, 0.64)'],
        [1, 'rgba(180, 83, 9, 0.74)'],
      ],
      borderStops: [
        [0, '#fef9c3'],
        [0.33, '#67e8f9'],
        [0.66, '#f472b6'],
        [1, '#fde047'],
      ],
      bg1: 'rgba(91, 33, 182, 0.78)',
      bg2: 'rgba(14, 116, 144, 0.66)',
      borderGrad: ['#fef9c3', '#67e8f9'],
      primary: '#fef08a',
      secondary: '#67e8f9',
      text: '#fef9c3',
      glow: 'rgba(253, 224, 71, 0.96)',
      blur: 14,
      bgTint: 'rgba(190, 24, 93, 0.48)',
      badgeBg: 'rgba(112, 26, 117, 0.95)',
    };
  }
  if (s === 2) {
    return {
      stage: 2,
      key: 'cuu_cuc_s2',
      label: 'CỨU CỰC CHUYÊN VŨ',
      bgStops: [
        [0, 'rgba(109, 40, 217, 0.62)'],
        [0.5, 'rgba(190, 24, 93, 0.56)'],
        [1, 'rgba(180, 83, 9, 0.52)'],
      ],
      borderStops: [
        [0, '#fef08a'],
        [0.35, '#f472b6'],
        [0.70, '#c084fc'],
        [1, '#fbbf24'],
      ],
      bg1: 'rgba(109, 40, 217, 0.62)',
      bg2: 'rgba(180, 83, 9, 0.52)',
      borderGrad: ['#fef08a', '#f472b6'],
      primary: '#f472b6',
      secondary: '#fde047',
      text: '#fef08a',
      glow: 'rgba(244, 114, 182, 0.90)',
      blur: 11,
      bgTint: 'rgba(157, 23, 77, 0.45)',
      badgeBg: 'rgba(134, 25, 143, 0.94)',
    };
  }
  return {
    stage: 1,
    key: 'cuu_cuc_s1',
    label: 'CỨU CỰC CHUYÊN VŨ',
    bgStops: [
      [0, 'rgba(153, 27, 27, 0.60)'],
      [0.55, 'rgba(180, 83, 9, 0.50)'],
      [1, 'rgba(124, 45, 18, 0.56)'],
    ],
    borderStops: [
      [0, '#fde047'],
      [0.5, '#fb7185'],
      [1, '#f59e0b'],
    ],
    bg1: 'rgba(153, 27, 27, 0.60)',
    bg2: 'rgba(180, 83, 9, 0.52)',
    borderGrad: ['#fde047', '#fb7185'],
    primary: '#fbbf24',
    secondary: '#fb7185',
    text: '#fde68a',
    glow: 'rgba(251, 191, 36, 0.82)',
    blur: 9,
    bgTint: 'rgba(180, 83, 9, 0.42)',
    badgeBg: 'rgba(153, 27, 27, 0.93)',
  };
}

/**
 * Vẽ khung ô Pháp Bảo Cứu Cực theo 3 cấp (Dạng 1 / Dạng 2 / Dạng 3 lấp lánh nổi 3D).
 */
export function drawCuuCucSlotBox(ctx, x, y, w, h, radius, stage = 1, opts = {}) {
  const style = getCuuCucStageVisualStyle(stage);
  const s = style.stage;
  const thumbX = typeof opts.thumbX === 'number' ? opts.thumbX : null;
  const thumbY = typeof opts.thumbY === 'number' ? opts.thumbY : null;
  const thumbSize = Number(opts.thumbSize || 0);
  const textZoneHeight = Math.max(0, Number(opts.textZoneHeight ?? 20));
  const safeSparkleMaxY = Math.max(y + 10, y + h - textZoneHeight - 4);

  ctx.save();

  // 1. Nền Gradient đa điểm theo cấp Cứu Cực
  drawRoundRect(ctx, x, y, w, h, radius);
  const bg = ctx.createLinearGradient(x, y, x + w, y + h);
  for (const [stop, color] of style.bgStops) {
    bg.addColorStop(stop, color);
  }
  ctx.fillStyle = bg;
  ctx.fill();

  // Clip bên trong khung cho các lớp ánh sáng 3D nổi
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (s >= 2) {
    // Ánh phản chiếu mặt kính mềm phần trên
    const sheenH = h * (s === 3 ? 0.46 : 0.36);
    const sheen = ctx.createLinearGradient(x, y, x, y + sheenH);
    sheen.addColorStop(0, s === 3 ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.12)');
    sheen.addColorStop(0.55, s === 3 ? 'rgba(254, 249, 195, 0.08)' : 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, sheenH);
  }

  if (s === 3) {
    // Dải lụa lưu ly xiên chéo tạo cảm giác đa sắc lấp lánh
    const prism = ctx.createLinearGradient(x + w * 0.15, y, x + w * 0.85, y + h);
    prism.addColorStop(0, 'rgba(103, 232, 249, 0)');
    prism.addColorStop(0.45, 'rgba(254, 249, 195, 0.16)');
    prism.addColorStop(0.55, 'rgba(103, 232, 249, 0.16)');
    prism.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = prism;
    ctx.fillRect(x, y, w, h);

    // Hào quang chiếu ngược sau thumbnail giúp món đồ nổi bật 3D hẳn lên trên nền
    if (thumbSize > 0 && thumbX !== null && thumbY !== null) {
      const tcx = thumbX + thumbSize / 2;
      const tcy = thumbY + thumbSize / 2;
      const haloR = Math.max(18, thumbSize * 0.98);
      const halo = ctx.createRadialGradient(tcx, tcy, 2, tcx, tcy, haloR);
      halo.addColorStop(0, 'rgba(254, 249, 195, 0.64)');
      halo.addColorStop(0.48, 'rgba(103, 232, 249, 0.34)');
      halo.addColorStop(0.78, 'rgba(244, 114, 182, 0.18)');
      halo.addColorStop(1, 'rgba(244, 114, 182, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(tcx, tcy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hạt bụi tinh tú phát sáng li ti (tránh vùng chữ tên bên dưới)
    const motes = [
      [x + w - 18, y + 10, 1.4, 'rgba(255, 255, 255, 0.88)'],
      [x + w - 26, Math.min(safeSparkleMaxY - 4, y + 22), 1.2, 'rgba(103, 232, 249, 0.85)'],
      [x + w * 0.56, y + 8, 1.1, 'rgba(254, 240, 138, 0.85)'],
      [x + w - 11, Math.min(safeSparkleMaxY - 2, y + 32), 1.3, 'rgba(251, 207, 232, 0.85)'],
    ];
    for (const [mx, my, mr, mc] of motes) {
      ctx.fillStyle = mc;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 2. Viền nội tuyến sang trọng (Dạng 2 & Dạng 3)
  if (s >= 2 && w > 12 && h > 12) {
    drawRoundRect(ctx, x + 1.5, y + 1.5, w - 3, h - 3, Math.max(2, radius - 1.5));
    ctx.strokeStyle = s === 3 ? 'rgba(254, 249, 195, 0.54)' : 'rgba(254, 240, 138, 0.28)';
    ctx.lineWidth = s === 3 ? 0.95 : 0.75;
    ctx.stroke();
  }

  // 3. Viền ngoài Gradient phát sáng
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, radius);
  ctx.shadowColor = style.glow;
  ctx.shadowBlur = Math.min(style.blur, 10);
  const border = ctx.createLinearGradient(x, y, x + w, y + h);
  for (const [stop, color] of style.borderStops) {
    border.addColorStop(stop, color);
  }
  ctx.strokeStyle = border;
  ctx.lineWidth = s === 3 ? 1.85 : (s === 2 ? 1.5 : 1.35);
  ctx.stroke();
  ctx.restore();

  // 4. Các ngôi sao 4 cánh lấp lánh (giữ gọn trên vùng không đè chữ tên)
  if (s === 2) {
    drawStarSparkle(ctx, x + w - 9, y + 9, 3.2, '#fef08a', '#f472b6');
    drawStarSparkle(ctx, x + 8, y + 8, 2.5, '#fbcfe8', '#c084fc');
  } else if (s === 3) {
    const midRightY = Math.min(safeSparkleMaxY, y + Math.round(h * 0.48));
    drawStarSparkle(ctx, x + w - 8, y + 8, 4.6, '#ffffff', '#fde047');
    drawStarSparkle(ctx, x + w - 18, Math.min(safeSparkleMaxY - 4, y + 17), 2.8, '#67e8f9', '#38bdf8');
    drawStarSparkle(ctx, x + 7, y + 7, 3.6, '#fef9c3', '#f472b6');
    drawStarSparkle(ctx, x + w - 8, midRightY, 3.4, '#fbcfe8', '#f472b6');
    if (w >= 95) {
      drawStarSparkle(ctx, x + Math.round(w * 0.54), y + 6, 3.0, '#ffffff', '#67e8f9');
    }
  }

  ctx.restore();
  return style;
}

/**
 * Resolve dedicated Hồn Nguyên portrait icon asset path (`hon_nguyen_icons/<pet_type>_hn.webp`)
 * with graceful fallback to legacy `<pet_type>_hon_nguyen_icon.webp` or full splash (head-cropped).
 */
export function resolveHonNguyenPortraitAsset(petType) {
  const clean = String(petType || '').trim();
  if (!clean) return null;
  const iconCandidates = [
    `hon_nguyen_icons/${clean}_hn.webp`,
    `pets/${clean}_hn.webp`,
    `pets/${clean}_hon_nguyen_icon.webp`,
    `pets/${clean}_hon_nguyen_icon.png`,
  ];
  for (const rel of iconCandidates) {
    if (resolveAssetPath(rel)) {
      return { path: rel, isFullSplashFallback: false };
    }
  }
  const splashCandidates = [
    `pets/${clean}_hon_nguyen.webp`,
    `pets/${clean}_hon_nguyen.png`,
    `pets/${clean}_evo.webp`,
    `pets/${clean}.webp`,
  ];
  for (const rel of splashCandidates) {
    if (resolveAssetPath(rel)) {
      return { path: rel, isFullSplashFallback: true };
    }
  }
  if (resolveAssetPath('hon_nguyen_icons/cuu_vi_hong_ho_hn.webp')) {
    return { path: 'hon_nguyen_icons/cuu_vi_hong_ho_hn.webp', isFullSplashFallback: false, isPlaceholderFallback: true };
  }
  if (resolveAssetPath('pets/cuu_vi_hong_ho_hon_nguyen_icon.webp')) {
    return { path: 'pets/cuu_vi_hong_ho_hon_nguyen_icon.webp', isFullSplashFallback: false, isPlaceholderFallback: true };
  }
  if (resolveAssetPath('pets/hoa_thach_nham_nham.png')) {
    return { path: 'pets/hoa_thach_nham_nham.png', isFullSplashFallback: true, isPlaceholderFallback: true };
  }
  return null;
}

/**
 * Vẽ Huy Chương Chân Dung Hồn Nguyên hình tròn (Gold–Crimson Primordial Double-Ring Medallion).
 * Ưu tiên ảnh chân dung HD `assets/pets/<pet_type>_hon_nguyen_icon.webp`, fallback crop phần đầu của `_hon_nguyen.webp`.
 */
export async function drawHonNguyenPortraitCrest(ctx, petType, cx, cy, radius = 22, opts = {}) {
  const clean = String(petType || '').trim();
  if (!ctx || !clean || !(radius > 0)) return false;

  const resolved = resolveHonNguyenPortraitAsset(clean);
  const img = opts?.img || (resolved ? await loadImageSafe(resolved.path, 1500) : null);
  if (!img || !img.width || !img.height) return false;

  const isSplashFallback = opts?.isFullSplashFallback ?? Boolean(resolved?.isFullSplashFallback);
  const innerR = Math.max(4, radius - Math.max(2.5, radius * 0.14));

  ctx.save();

  // 1. Vầng hào quang Primordial Vàng Kim – Đỏ Thẫm
  const haloR = radius * 1.38;
  const halo = ctx.createRadialGradient(cx, cy, innerR * 0.5, cx, cy, haloR);
  halo.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
  halo.addColorStop(0.55, 'rgba(244, 63, 94, 0.34)');
  halo.addColorStop(1, 'rgba(244, 63, 94, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
  ctx.fill();

  // 2. Nền tối obsidian viền đỏ thẫm
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  const baseBg = ctx.createRadialGradient(cx, cy - radius * 0.25, 2, cx, cy, radius);
  baseBg.addColorStop(0, '#3b0724');
  baseBg.addColorStop(0.7, '#18071c');
  baseBg.addColorStop(1, '#09040f');
  ctx.fillStyle = baseBg;
  ctx.fill();

  // 3. Clip tròn & vẽ ảnh chân dung Hồn Nguyên
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const diam = innerR * 2;
  if (isSplashFallback) {
    // Crop phần đầu phía trên-giữa từ full splash
    const cropSide = Math.min(img.width, Math.round(img.height * 0.58));
    const sx = Math.max(0, Math.floor((img.width - cropSide) / 2));
    const sy = Math.max(0, Math.floor(img.height * 0.04));
    ctx.drawImage(img, sx, sy, cropSide, cropSide, cx - innerR, cy - innerR, diam, diam);
  } else {
    const scale = Math.max(diam / img.width, diam / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    drawImageCrisp(ctx, img, cx - dw / 2, cy - dh / 2, dw, dh);
  }
  ctx.restore();

  // 4. Vòng nội tuyến Crimson-Magenta
  const innerRingGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  innerRingGrad.addColorStop(0, '#fb7185');
  innerRingGrad.addColorStop(0.5, '#f43f5e');
  innerRingGrad.addColorStop(1, '#ec4899');
  ctx.beginPath();
  ctx.arc(cx, cy, innerR + 0.6, 0, Math.PI * 2);
  ctx.strokeStyle = innerRingGrad;
  ctx.lineWidth = Math.max(1.1, radius * 0.065);
  ctx.stroke();

  // 5. Vòng ngoại tuyến Gold–Crimson Primordial Double-Ring
  const outerRingGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  outerRingGrad.addColorStop(0, '#fef08a');
  outerRingGrad.addColorStop(0.32, '#f59e0b');
  outerRingGrad.addColorStop(0.66, '#f43f5e');
  outerRingGrad.addColorStop(1, '#fde047');
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = outerRingGrad;
  ctx.lineWidth = Math.max(1.8, radius * 0.10);
  ctx.stroke();

  // 6. Điểm nhấn ánh kim & sao 4 cánh trên đỉnh huy chương
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 0.5, -Math.PI * 0.80, -Math.PI * 0.20);
  ctx.strokeStyle = 'rgba(255, 251, 235, 0.72)';
  ctx.lineWidth = Math.max(0.9, radius * 0.045);
  ctx.stroke();

  const starScale = Math.max(0.55, radius / 22);
  const sx = cx;
  const sy = cy - radius + 0.5;
  const starOuter = 5.4 * starScale;
  const starInner = 1.8 * starScale;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? starOuter : starInner;
    const ang = (i * Math.PI) / 4 - Math.PI / 2;
    const px = sx + Math.cos(ang) * r;
    const py = sy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#fef08a';
  ctx.fill();

  const gemR = 2.3 * starScale;
  ctx.beginPath();
  ctx.moveTo(sx, sy - gemR);
  ctx.lineTo(sx + gemR, sy);
  ctx.lineTo(sx, sy + gemR);
  ctx.lineTo(sx - gemR, sy);
  ctx.closePath();
  ctx.fillStyle = '#f43f5e';
  ctx.fill();
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = Math.max(0.6, 0.75 * starScale);
  ctx.stroke();

  ctx.restore();
  return true;
}
