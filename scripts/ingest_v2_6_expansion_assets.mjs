/**
 * scripts/ingest_v2_6_expansion_assets.mjs
 *
 * 1-Command Asset Ingestion Pipeline for SuMi Ver 2.5/2.6 Expansion (`658` Master Prompt Entries — Bước 2.5 Ready):
 *  - Reads `SuMi_Ver2_5_All_Expansion_Prompts_Master.json` (658 entries).
 *  - Matches generated source files in `--source <dir>` (`<id>.{png,jpg,jpeg,webp}`).
 *  - Normalizes via `@napi-rs/canvas` (0 extra dependencies):
 *      1) `hn_medallion` (`41` Hồn Nguyên Medallion Portrait Icons `*_hn`):
 *         `512×512` RGBA WebP circular medallion cutout (`alpha <= 2 -> 0`, 4 corners `alpha == 0`),
 *         copied to BOTH `assets/pets/<pet_type>_hon_nguyen_icon.webp` AND `assets/hon_nguyen_icons/<pet_type>_hn.webp`!
 *      2) `frame` (`10` Hồn Nguyên Avatar Frames): `1000×1000` RGBA PNG (`assets/frames/...png`).
 *      3) `background` (`10` Hồn Nguyên Backgrounds): `1344×768` WebP (`assets/backgrounds/...webp`).
 *      4) `standard_sprite` (`597` sprites/relics/pháp tướng/linh nguyên):
 *         `1254×1254` RGBA WebP, `~0.76` max fill (`953px` centered on transparent canvas),
 *         pitch-black exterior flood cutout + `alpha <= 2 -> 0`, 4 corners `alpha == 0`.
 *  - Optionally uploads/replaces Discord Application `916469360401453067` emojis via BotGhost CDP proxy
 *    (`--upload-emojis`, checking `< 2,000` limit) and updates `src/config/custom_emojis.json`.
 *
 * Usage:
 *   node scripts/ingest_v2_6_expansion_assets.mjs --dry-run
 *   node scripts/ingest_v2_6_expansion_assets.mjs --source <dir> --dry-run
 *   node scripts/ingest_v2_6_expansion_assets.mjs --source <dir> --apply
 *   node scripts/ingest_v2_6_expansion_assets.mjs --source <dir> --apply --upload-emojis
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BOT_APP_ID = '916469360401453067';
export const DISCORD_APP_EMOJI_HARD_LIMIT = 2000;
export const DEFAULT_MASTER_JSON_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\SuMi_Ver2_5_All_Expansion_Prompts_Master.json';
export const DEFAULT_SOURCE_DIR =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_5_Expansion_Art_Prompt_Pack\\generated_output';
const CUSTOM_EMOJIS_PATH = path.join(ROOT, 'src', 'config', 'custom_emojis.json');
const BOND_FRAME_METRICS_PATH = path.join(ROOT, 'src', 'data', 'v18BondFrameMetrics.json');

const SUPPORTED_EXTS = ['.webp', '.png', '.jpg', '.jpeg'];
const IGNORED_SCAN_DIRS = new Set(['review', 'sources', 'process', 'prompts', 'style_samples', 'masters']);

/**
 * Option A (locked by Fuyumi): upload full Discord App Emojis for all 628 eligible Ver 2.5 entries
 * (including all 123 x 3 = 369 Signature Relic S1/S2/S3 stages & all 7 Linh Nguyen including linh_nguyen_hon_nguyen),
 * skipping only non-emoji cosmetics/splashes (10 avatar frames, 10 profile backgrounds, 10 full-body pet_hon_nguyen).
 */
export function shouldUploadEmojiForEntry(entry) {
  const sub = String(entry?.sub_category || '').trim().toLowerCase();
  if (
    sub === 'hon_nguyen_avatar_frame'
    || sub === 'bond_avatar_frame'
    || sub === 'hon_nguyen_profile_background'
    || sub === 'hon_nguyen_background'
    || sub === 'pet_hon_nguyen'
  ) {
    return false;
  }
  return Boolean(entry?.emoji_key || entry?.id);
}

/**
 * Deterministic collision-free 2..32-char Discord Application Emoji API name generator.
 * Full lookup key stays preserved in src/config/custom_emojis.json so emojiHelper.js resolves 100% natively.
 */
export function toDiscordEmojiApiName(fullKey) {
  const k = String(fullKey || '').trim();
  if (!k) return '';
  if (k.length <= 32) return k;

  let m = k.match(/^sig_(weapon|gem|soul)_(.+)_(s[123])$/);
  if (m) {
    const prefix = m[1] === 'weapon' ? 'sw' : (m[1] === 'gem' ? 'sg' : 'ss');
    const petShort = m[2]
      .replace(/_(co|nu|tien|quan|elf)$/, (s) => `_${s[1]}`)
      .slice(0, 25)
      .replace(/_+$/, '');
    return `${prefix}_${petShort}_${m[3]}`;
  }

  m = k.match(/^phap_tuong_(pham_tran|than_thoai|chan_than|hon_nguyen|thai_so)_(.+)$/);
  if (m) {
    const realmMap = {
      pham_tran: 'pt1',
      than_thoai: 'pt2',
      chan_than: 'pt3',
      hon_nguyen: 'pt4',
      thai_so: 'pt5',
    };
    return `${realmMap[m[1]]}_${m[2]}`.slice(0, 32).replace(/_+$/, '');
  }

  m = k.match(/^(.+)_evo$/);
  if (m) {
    return `${m[1].slice(0, 28).replace(/_+$/, '')}_evo`;
  }

  const h = crypto.createHash('md5').update(k).digest('hex').slice(0, 4);
  return `${k.slice(0, 27).replace(/_+$/, '')}_${h}`;
}

export function classifyMasterEntry(entry) {
  const id = String(entry?.id || '').trim();
  const sub = String(entry?.sub_category || '').trim().toLowerCase();
  const target = String(entry?.target_asset_path || '').trim().replace(/\\/g, '/');
  const spec = String(entry?.canvas_spec || '').toLowerCase();

  if (
    sub === 'hon_nguyen_portrait_crest'
    || id.endsWith('_hn')
    || target.startsWith('assets/hon_nguyen_icons/')
    || target.endsWith('_hon_nguyen_icon.webp')
    || spec.includes('512x512')
  ) {
    return 'hn_medallion';
  }
  if (
    sub === 'hon_nguyen_avatar_frame'
    || sub === 'bond_avatar_frame'
    || target.startsWith('assets/frames/')
    || spec.includes('1000x1000')
  ) {
    return 'frame';
  }
  if (
    sub === 'hon_nguyen_background'
    || target.startsWith('assets/backgrounds/')
    || spec.includes('1344x768')
  ) {
    return 'background';
  }
  return 'standard_sprite';
}

export function resolveIngestionTargets(entry, repoRoot = ROOT) {
  const kind = classifyMasterEntry(entry);
  const rawTarget = String(entry?.target_asset_path || '').trim().replace(/^\/+/, '').replace(/\\/g, '/');
  const relTargets = [];

  if (kind === 'hn_medallion') {
    const ownerPet = String(entry?.owner_pet_id || String(entry?.id || '').replace(/_hn$/, '')).trim();
    const dualA = `assets/pets/${ownerPet}_hon_nguyen_icon.webp`;
    const dualB = `assets/hon_nguyen_icons/${ownerPet}_hn.webp`;
    relTargets.push(dualA, dualB);
    if (rawTarget && !relTargets.includes(rawTarget)) {
      relTargets.push(rawTarget);
    }
  } else if (rawTarget) {
    relTargets.push(rawTarget);
  }

  return {
    kind,
    relTargets,
    absTargets: relTargets.map((r) => path.resolve(repoRoot, r)),
  };
}

function walkFilteredDir(dir, outMap, { packLabel = 'source', overwrite = false, skipIgnoredDirs = true } = {}) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      const lower = dirent.name.toLowerCase();
      if (skipIgnoredDirs && (IGNORED_SCAN_DIRS.has(lower) || lower.startsWith('rejected'))) {
        continue;
      }
      walkFilteredDir(abs, outMap, { packLabel, overwrite, skipIgnoredDirs });
      continue;
    }
    const ext = path.extname(dirent.name).toLowerCase();
    if (!SUPPORTED_EXTS.includes(ext)) continue;
    const stem = path.basename(dirent.name, ext);
    const prev = outMap.get(stem);
    if (overwrite) {
      if (!prev || prev.packLabel !== packLabel || SUPPORTED_EXTS.indexOf(ext) < SUPPORTED_EXTS.indexOf(path.extname(prev.abs).toLowerCase())) {
        outMap.set(stem, { abs, packLabel });
      }
    } else if (!prev) {
      outMap.set(stem, { abs, packLabel });
    } else if (prev.packLabel === packLabel && SUPPORTED_EXTS.indexOf(ext) < SUPPORTED_EXTS.indexOf(path.extname(prev.abs).toLowerCase())) {
      outMap.set(stem, { abs, packLabel });
    }
  }
}

/**
 * Resolves source files with locked precedence:
 *  Priority 0: overrideDir (if supplied — newly regenerated fix images override everything)
 *  Priority 1: SuMi_Ver_2_5_Expansion_Tap_1_3/assets (then /png) — locked Tap 1-3 precedence (489 items)
 *  Priority 2: SuMi_Ver_2_5_Expansion_Tap_4_5/assets (then /png) — only for IDs missing from Tap 1-3 (169 items)
 *  Fallback: standard directory walk (ignoring review/, rejected*, sources/, process/, style_samples/)
 */
function scanSourceFiles(sourceDir, { overrideDir = null } = {}) {
  const map = new Map();

  if (overrideDir && fs.existsSync(overrideDir)) {
    walkFilteredDir(overrideDir, map, { packLabel: 'override', overwrite: true, skipIgnoredDirs: true });
  }

  if (!sourceDir || !fs.existsSync(sourceDir)) return map;

  const tap13Dir = path.join(sourceDir, 'SuMi_Ver_2_5_Expansion_Tap_1_3');
  const tap45Dir = path.join(sourceDir, 'SuMi_Ver_2_5_Expansion_Tap_4_5');
  if (fs.existsSync(tap13Dir) || fs.existsSync(tap45Dir)) {
    const topAssetsDir = path.join(sourceDir, 'assets');
    if (fs.existsSync(topAssetsDir)) {
      walkFilteredDir(topAssetsDir, map, { packLabel: 'top_assets', overwrite: false, skipIgnoredDirs: false });
    }
    if (fs.existsSync(tap13Dir)) {
      walkFilteredDir(path.join(tap13Dir, 'assets'), map, { packLabel: 'Tap_1_3', overwrite: false, skipIgnoredDirs: false });
      walkFilteredDir(path.join(tap13Dir, 'png'), map, { packLabel: 'Tap_1_3', overwrite: false, skipIgnoredDirs: false });
    }
    if (fs.existsSync(tap45Dir)) {
      walkFilteredDir(path.join(tap45Dir, 'assets'), map, { packLabel: 'Tap_4_5', overwrite: false, skipIgnoredDirs: false });
      walkFilteredDir(path.join(tap45Dir, 'png'), map, { packLabel: 'Tap_4_5', overwrite: false, skipIgnoredDirs: false });
    }
    return map;
  }

  walkFilteredDir(sourceDir, map, { packLabel: 'source', overwrite: false, skipIgnoredDirs: true });
  return map;
}

export function planAssetIngestion({
  masterPath = DEFAULT_MASTER_JSON_PATH,
  sourceDir = DEFAULT_SOURCE_DIR,
  overrideDir = null,
  repoRoot = ROOT,
} = {}) {
  if (!fs.existsSync(masterPath)) {
    throw new Error(`Master prompt JSON not found: ${masterPath}`);
  }
  const master = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
  const items = Array.isArray(master?.items) ? master.items : [];
  const sourceFiles = scanSourceFiles(sourceDir, { overrideDir });

  const matched = [];
  const missingIds = [];
  const countsByKind = { hn_medallion: 0, frame: 0, background: 0, standard_sprite: 0 };
  const matchedByPack = {};
  const emojiApiNameSeen = new Map();
  const emojiApiNameCollisions = [];
  let emojiEligibleCount = 0;

  for (const entry of items) {
    const id = String(entry?.id || '').trim();
    if (!id) continue;
    const { kind, relTargets, absTargets } = resolveIngestionTargets(entry, repoRoot);
    countsByKind[kind] = (countsByKind[kind] || 0) + 1;
    const uploadEmoji = shouldUploadEmojiForEntry(entry);
    const fullEmojiKey = uploadEmoji ? String(entry.emoji_key || id).trim() : null;
    const emojiApiName = fullEmojiKey ? toDiscordEmojiApiName(fullEmojiKey) : null;
    if (uploadEmoji && emojiApiName) {
      emojiEligibleCount += 1;
      if (emojiApiNameSeen.has(emojiApiName)) {
        emojiApiNameCollisions.push({
          apiName: emojiApiName,
          first: emojiApiNameSeen.get(emojiApiName),
          second: fullEmojiKey,
        });
      } else {
        emojiApiNameSeen.set(emojiApiName, fullEmojiKey);
      }
    }

    const srcEntry = sourceFiles.get(id) || null;
    if (srcEntry?.abs) {
      matchedByPack[srcEntry.packLabel] = (matchedByPack[srcEntry.packLabel] || 0) + 1;
      matched.push({
        id,
        kind,
        sourcePack: srcEntry.packLabel,
        emoji_key: fullEmojiKey,
        emoji_api_name: emojiApiName,
        owner_pet_id: entry.owner_pet_id || null,
        sourcePath: srcEntry.abs,
        relTargets,
        absTargets,
      });
    } else {
      missingIds.push(id);
    }
  }

  return {
    masterPath,
    sourceDir,
    overrideDir,
    totalEntries: items.length,
    countsByKind,
    matchedCount: matched.length,
    missingCount: missingIds.length,
    matchedByPack,
    emojiEligibleCount,
    emojiApiNameCollisions,
    matched,
    missingIds,
  };
}

/**
 * Flood-fills exterior near-black pixels from image edges to alpha=0 for opaque black-backdrop AI renders,
 * clamps alpha <= 2 -> 0, and guarantees all 4 corners have alpha === 0.
 */
function stripPitchBlackExterior(imgData, width, height, blackThreshold = 14) {
  const data = imgData.data;
  const visited = new Uint8Array(width * height);
  const queue = [];

  const isNearBlackOrTransparent = (idx) => {
    const p = idx * 4;
    const a = data[p + 3];
    if (a <= 2) return true;
    return data[p] <= blackThreshold && data[p + 1] <= blackThreshold && data[p + 2] <= blackThreshold;
  };

  const enqueue = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * width + x;
    if (visited[idx]) return;
    if (!isNearBlackOrTransparent(idx)) return;
    visited[idx] = 1;
    queue.push(idx);
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  // Clamp stray alpha <= 2 -> 0 and guarantee 4 corners alpha == 0
  for (let i = 0; i < width * height; i += 1) {
    if (data[i * 4 + 3] <= 2) data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    data[(cy * width + cx) * 4 + 3] = 0;
  }
}

function findAlphaBoundingBox(imgData, width, height) {
  const data = imgData.data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, w: width, h: height };
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function hasOpaqueDarkCorners(imgData, width, height, darkThreshold = 24) {
  const data = imgData.data;
  let darkOpaqueCorners = 0;
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    const p = (cy * width + cx) * 4;
    if (data[p + 3] > 200 && data[p] <= darkThreshold && data[p + 1] <= darkThreshold && data[p + 2] <= darkThreshold) {
      darkOpaqueCorners += 1;
    }
  }
  return darkOpaqueCorners >= 2;
}

function hasTransparentCorners(imgData, width, height) {
  const data = imgData.data;
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    if (data[(cy * width + cx) * 4 + 3] > 2) return false;
  }
  return true;
}

/**
 * Removes faint detached neutral white/grey exterior haze (alpha <= 55, R/G/B >= 180, sat <= 0.25)
 * sitting more than 2px away from any solid opaque frame pixel (alpha >= 165), keeping sharp metallic contours intact.
 */
export function scrubFrameExteriorLightHaze(imgData, width, height) {
  const data = imgData.data;
  let scrubbed = 0;
  for (let y = 2; y < height - 2; y += 1) {
    for (let x = 2; x < width - 2; x += 1) {
      const p = (y * width + x) * 4;
      const a = data[p + 3];
      if (a < 1 || a > 55) continue;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      if (minC < 180 || sat > 0.25) continue;

      let nearSolid = false;
      for (let dy = -2; dy <= 2 && !nearSolid; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          if (data[((y + dy) * width + (x + dx)) * 4 + 3] >= 165) {
            nearSolid = true;
            break;
          }
        }
      }
      if (!nearSolid) {
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        data[p + 3] = 0;
        scrubbed += 1;
      }
    }
  }
  return scrubbed;
}

/**
 * Measures concentric avatar-tuck metrics { cx, cy, rTuck, rUnder } normalized to 512x512 coordinates
 * for src/data/v18BondFrameMetrics.json so drawAntiAliasedAvatarWithBorder fits with 0px gap.
 */
export function computeFrameMetrics512(imgData, width, height) {
  const data = imgData.data;
  const cx = width / 2;
  const cy = height / 2;
  const innerRadii = [];
  const outerRadii = [];

  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    let rIn = null;
    let rOut = null;
    for (let r = Math.round(width * 0.12); r < Math.floor(width * 0.495); r += 1) {
      const x = Math.round(cx + r * cos);
      const y = Math.round(cy + r * sin);
      if (x < 0 || y < 0 || x >= width || y >= height) break;
      if (data[(y * width + x) * 4 + 3] >= 120) {
        if (rIn === null) rIn = r;
        rOut = r;
      }
    }
    if (rIn !== null && rOut !== null) {
      innerRadii.push(rIn);
      outerRadii.push(rOut);
    }
  }

  if (innerRadii.length === 0) {
    return { cx: 256, cy: 256, rTuck: 182, rUnder: 196 };
  }
  innerRadii.sort((a, b) => a - b);
  outerRadii.sort((a, b) => a - b);
  const scaleTo512 = 512 / width;
  const medIn = innerRadii[Math.floor(innerRadii.length * 0.5)] * scaleTo512;
  const medOut = outerRadii[Math.floor(outerRadii.length * 0.5)] * scaleTo512;
  const band = Math.max(8, medOut - medIn);
  const rTuck = Math.max(150, Math.min(220, Math.round(medIn - 1)));
  const rUnder = Math.max(rTuck + 6, Math.min(242, Math.round(medIn + Math.min(14, band * 0.42))));
  return { cx: 256, cy: 256, rTuck, rUnder };
}

export async function normalizeAssetBuffer(sourcePath, kind, { id = '' } = {}) {
  const ext = path.extname(sourcePath).toLowerCase();
  const img = await loadImage(sourcePath);

  if (kind === 'background') {
    if (ext === '.webp' && img.width === 1344 && img.height === 768) {
      return { buffer: fs.readFileSync(sourcePath), format: 'webp', width: 1344, height: 768, passthrough: true };
    }
    const canvas = createCanvas(1344, 768);
    const ctx = canvas.getContext('2d');
    const scale = Math.max(1344 / img.width, 768 / img.height);
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    ctx.drawImage(img, Math.round((1344 - dw) / 2), Math.round((768 - dh) / 2), dw, dh);
    return { buffer: await canvas.encode('webp', 92), format: 'webp', width: 1344, height: 768 };
  }

  if (kind === 'frame') {
    const canvas = createCanvas(1000, 1000);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 1000, 1000);
    const imgData = ctx.getImageData(0, 0, 1000, 1000);
    const alreadyTransparent = hasTransparentCorners(imgData, 1000, 1000);
    if (!alreadyTransparent && hasOpaqueDarkCorners(imgData, 1000, 1000)) {
      stripPitchBlackExterior(imgData, 1000, 1000, 10);
    }
    const scrubbedPx = scrubFrameExteriorLightHaze(imgData, 1000, 1000);
    const frameMetrics = computeFrameMetrics512(imgData, 1000, 1000);
    if (ext === '.png' && img.width === 1000 && img.height === 1000 && alreadyTransparent && scrubbedPx === 0) {
      return { buffer: fs.readFileSync(sourcePath), format: 'png', width: 1000, height: 1000, passthrough: true, frameMetrics };
    }
    ctx.putImageData(imgData, 0, 0);
    return { buffer: await canvas.encode('png'), format: 'png', width: 1000, height: 1000, frameMetrics, scrubbedPx };
  }

  if (kind === 'hn_medallion') {
    const size = 512;
    const work = createCanvas(size, size);
    const wCtx = work.getContext('2d');
    const scale = Math.max(size / img.width, size / img.height);
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    wCtx.drawImage(img, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
    const imgData = wCtx.getImageData(0, 0, size, size);
    const alreadyTransparent = hasTransparentCorners(imgData, size, size);
    if (ext === '.webp' && img.width === size && img.height === size && alreadyTransparent) {
      return { buffer: fs.readFileSync(sourcePath), format: 'webp', width: size, height: size, passthrough: true };
    }
    if (!alreadyTransparent && hasOpaqueDarkCorners(imgData, size, size)) {
      stripPitchBlackExterior(imgData, size, size, 16);
    }
    // Circular medallion safety mask so all 4 outer corners are strictly alpha == 0
    const cx = size / 2;
    const cy = size / 2;
    const maxR = size * 0.495;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > maxR) {
          imgData.data[(y * size + x) * 4 + 3] = 0;
        }
      }
    }
    wCtx.putImageData(imgData, 0, 0);
    return { buffer: await work.encode('webp', 92), format: 'webp', width: size, height: size };
  }

  // standard_sprite: 1254×1254 RGBA WebP, ~0.76 max fill (953px centered), alpha <= 2 -> 0, 4 corners alpha == 0
  const srcCanvas = createCanvas(img.width, img.height);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, img.width, img.height);
  const alreadyTransparent = hasTransparentCorners(srcData, img.width, img.height);

  if (ext === '.webp' && img.width === 1254 && img.height === 1254 && alreadyTransparent) {
    return { buffer: fs.readFileSync(sourcePath), format: 'webp', width: 1254, height: 1254, passthrough: true };
  }

  if (!alreadyTransparent && hasOpaqueDarkCorners(srcData, img.width, img.height)) {
    stripPitchBlackExterior(srcData, img.width, img.height, 14);
    srcCtx.putImageData(srcData, 0, 0);
  }

  const bbox = findAlphaBoundingBox(srcData, img.width, img.height);
  const targetMaxDim = 953; // ~0.76 of 1254
  const fitScale = Math.min(targetMaxDim / Math.max(1, bbox.w), targetMaxDim / Math.max(1, bbox.h));
  const outW = Math.max(1, Math.round(bbox.w * fitScale));
  const outH = Math.max(1, Math.round(bbox.h * fitScale));

  const outCanvas = createCanvas(1254, 1254);
  const outCtx = outCanvas.getContext('2d');
  outCtx.drawImage(
    srcCanvas,
    bbox.x, bbox.y, bbox.w, bbox.h,
    Math.round((1254 - outW) / 2), Math.round((1254 - outH) / 2), outW, outH,
  );
  const finalData = outCtx.getImageData(0, 0, 1254, 1254);
  for (let i = 0; i < 1254 * 1254; i += 1) {
    if (finalData.data[i * 4 + 3] <= 2) finalData.data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [1253, 0], [0, 1253], [1253, 1253]]) {
    finalData.data[(cy * 1254 + cx) * 4 + 3] = 0;
  }
  outCtx.putImageData(finalData, 0, 0);
  return { buffer: await outCanvas.encode('webp', 92), format: 'webp', width: 1254, height: 1254 };
}

async function createEmojiDataUri(imgBuffer) {
  const img = await loadImage(imgBuffer);
  for (const dim of [128, 96, 64]) {
    const canvas = createCanvas(dim, dim);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, dim, dim);
    const pngBuf = await canvas.encode('png');
    if (pngBuf.length <= 250 * 1024 || dim === 64) {
      return `data:image/png;base64,${pngBuf.toString('base64')}`;
    }
  }
  throw new Error('Failed to encode emoji PNG data URI');
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
const EMOJI_PACE_MS = 850;
const EMOJI_MAX_RETRIES = 10;

async function uploadEmojisViaBotGhostCdp(entriesWithBuffers) {
  const tabsRes = await fetch('http://127.0.0.1:9222/json/list');
  const tabs = await tabsRes.json();
  const bgTab = (tabs || []).find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bgTab?.webSocketDebuggerUrl) {
    throw new Error('BotGhost tab not found on Edge CDP 127.0.0.1:9222');
  }

  const ws = new WebSocket(bgTab.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('CDP WS connect timeout')), 10000);
    ws.on('open', () => { clearTimeout(t); res(); });
    ws.on('error', (e) => { clearTimeout(t); rej(e); });
  });

  let nid = 1;
  const cdpEval = (expression, timeoutMs = 30000) => new Promise((res, rej) => {
    const id = nid++;
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      rej(new Error(`CDP timeout (${timeoutMs}ms)`));
    }, timeoutMs);
    const onMsg = (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.id !== id) return;
        clearTimeout(timer);
        ws.off('message', onMsg);
        if (msg.error || msg.result?.exceptionDetails) {
          rej(new Error(JSON.stringify(msg.error || msg.result.exceptionDetails)));
        } else {
          res(msg.result?.result?.value);
        }
      } catch {
        // ignore non-json frames
      }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });

  const discordProxy = async (method, apiPath, bodyObj = null, { allow404 = false } = {}) => {
    const headers = [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }];
    if (bodyObj !== null) headers.push({ key: 'Content-Type', value: 'application/json' });
    const reqOpts = {
      method,
      url: `https://discord.com/api/v10${apiPath}`,
      headers,
      params: [],
      body: [],
      options: {
        excludeEmptyFields: true,
        replaceHeaders: true,
        ...(bodyObj !== null
          ? { replaceBody: true, bodyMode: 'raw', contentType: 'application/json', failOnError: false }
          : { failOnError: false }),
      },
    };
    if (bodyObj !== null) {
      reqOpts.rawBody = JSON.stringify(bodyObj);
      reqOpts.contentType = 'application/json';
    }
    const payload = JSON.stringify({ bot_id: BOT_APP_ID, request_options: reqOpts });

    let lastErr = null;
    for (let attempt = 0; attempt <= EMOJI_MAX_RETRIES; attempt += 1) {
      try {
        const out = await cdpEval(`(async () => {
          const r = await fetch('/api/dashboard/test_api_action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: ${JSON.stringify(payload)},
            signal: AbortSignal.timeout(24000)
          });
          const retryAfterHeader = r.headers.get('retry-after');
          const j = await r.json().catch(() => ({}));
          return {
            httpStatus: r.status,
            retryAfterHeader,
            apiStatus: j?.api_data?.status ?? null,
            response: j?.api_data?.response ?? null,
            rawError: j?.error ?? null
          };
        })()`, 30000);

        if (out?.httpStatus === 429 || out?.apiStatus === 429) {
          const bodyRetry = Number(out?.response?.retry_after || 0);
          const hdrRetry = Number(out?.retryAfterHeader || 0);
          const retrySec = Math.max(bodyRetry, hdrRetry);
          const waitMs = retrySec > 0
            ? Math.ceil((retrySec + 0.75) * 1000)
            : Math.min(45000, 4000 * (attempt + 1));
          console.log(`  [429] ${method} ${apiPath} (http=${out.httpStatus}, api=${out.apiStatus}) -> waiting ${waitMs}ms (attempt ${attempt + 1}/${EMOJI_MAX_RETRIES + 1})`);
          if (attempt < EMOJI_MAX_RETRIES) {
            await sleepMs(waitMs);
            continue;
          }
          throw new Error(`429 exhausted on ${method} ${apiPath}`);
        }

        if (allow404 && out?.apiStatus === 404) {
          return { status: 404, response: null };
        }

        if (!out || out.httpStatus >= 500 || (out.rawError && !out.apiStatus)) {
          lastErr = new Error(`Transient proxy failure on ${method} ${apiPath}: ${JSON.stringify(out)}`);
          if (attempt < EMOJI_MAX_RETRIES) {
            await sleepMs(2000 * (attempt + 1));
            continue;
          }
          throw lastErr;
        }

        if (out.httpStatus >= 400 || (out.apiStatus && out.apiStatus >= 400)) {
          throw new Error(`Discord API error on ${method} ${apiPath}: http=${out.httpStatus} api=${out.apiStatus} resp=${JSON.stringify(out.response)}`);
        }
        return { status: out.apiStatus || out.httpStatus, response: out.response };
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed/i.test(String(err?.message || err));
        if (transient && attempt < EMOJI_MAX_RETRIES) {
          console.log(`  [RETRY] Transient error on ${method} ${apiPath}: ${err.message} (attempt ${attempt + 1}/${EMOJI_MAX_RETRIES + 1})`);
          await sleepMs(2000 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries on ${method} ${apiPath}`);
  };

  const recordEmoji = (customEmojis, fullKey, created, fallbackName) => {
    const finalApiName = String(created.name || fallbackName);
    const record = {
      id: String(created.id),
      name: finalApiName,
      animated: Boolean(created.animated),
      tag: created.animated ? `<a:${finalApiName}:${created.id}>` : `<:${finalApiName}:${created.id}>`,
    };
    customEmojis[fullKey] = record;
    if (finalApiName !== fullKey) {
      customEmojis[finalApiName] = record;
    }
    if (fullKey.startsWith('sig_') && fullKey.endsWith('_s1')) {
      const baseSigKey = fullKey.slice(0, -3);
      customEmojis[baseSigKey] = record;
    }
    return record;
  };

  try {
    const customEmojis = fs.existsSync(CUSTOM_EMOJIS_PATH)
      ? JSON.parse(fs.readFileSync(CUSTOM_EMOJIS_PATH, 'utf8'))
      : {};
    const preExistingIds = new Set(
      Object.values(customEmojis).map((e) => String(e?.id || '')).filter(Boolean),
    );

    const listOut = await discordProxy('GET', `/applications/${BOT_APP_ID}/emojis`);
    const existingItems = Array.isArray(listOut?.response?.items) ? listOut.response.items : [];
    const existingByName = new Map(existingItems.map((e) => [String(e.name), e]));
    console.log(`[EMOJI] Connected via BotGhost CDP. Live app emojis: ${existingItems.length}/${DISCORD_APP_EMOJI_HARD_LIMIT}`);

    const netNewCount = entriesWithBuffers.filter((e) => {
      const apiName = e.emoji_api_name || toDiscordEmojiApiName(e.emoji_key);
      return apiName && !existingByName.has(apiName);
    }).length;
    if (existingItems.length + netNewCount >= DISCORD_APP_EMOJI_HARD_LIMIT) {
      throw new Error(`Discord App Emoji limit exceeded: ${existingItems.length} + ${netNewCount} >= ${DISCORD_APP_EMOJI_HARD_LIMIT}`);
    }

    const total = entriesWithBuffers.filter((e) => Boolean(e.emoji_key)).length;
    let uploaded = 0;
    let replaced = 0;
    let adopted = 0;
    let processed = 0;

    for (const item of entriesWithBuffers) {
      if (!item.emoji_key) continue;
      const fullKey = String(item.emoji_key).trim();
      const emojiName = String(item.emoji_api_name || toDiscordEmojiApiName(fullKey)).slice(0, 32);
      const old = existingByName.get(emojiName);

      // Smart resume: if this emoji already exists live on Discord AND its ID was NOT in the old pre-v2.5 JSON,
      // it was already uploaded fresh from today's pack -> adopt directly with 0 API calls!
      if (old?.id && !preExistingIds.has(String(old.id))) {
        recordEmoji(customEmojis, fullKey, old, emojiName);
        adopted += 1;
        processed += 1;
      } else {
        if (old?.id && preExistingIds.has(String(old.id))) {
          await discordProxy('DELETE', `/applications/${BOT_APP_ID}/emojis/${old.id}`, null, { allow404: true });
          replaced += 1;
          await sleepMs(EMOJI_PACE_MS);
        }
        const dataUri = await createEmojiDataUri(item.buffer);
        const postOut = await discordProxy('POST', `/applications/${BOT_APP_ID}/emojis`, {
          name: emojiName,
          image: dataUri,
        });
        const created = postOut?.response;
        if (!created?.id) {
          throw new Error(`Discord returned no id when uploading ${emojiName}: ${JSON.stringify(postOut)}`);
        }
        recordEmoji(customEmojis, fullKey, created, emojiName);
        existingByName.set(String(created.name || emojiName), created);
        uploaded += 1;
        processed += 1;
        await sleepMs(EMOJI_PACE_MS);
      }

      if (processed % 20 === 0 || processed === total) {
        fs.writeFileSync(CUSTOM_EMOJIS_PATH, `${JSON.stringify(customEmojis, null, 2)}\n`, 'utf8');
        console.log(`[EMOJI ${processed}/${total}] uploaded=${uploaded} replaced=${replaced} adopted=${adopted} liveEst=${existingByName.size}`);
      }
    }

    if (uploaded + adopted !== total) {
      throw new Error(`Emoji upload count mismatch: uploaded(${uploaded}) + adopted(${adopted}) !== total(${total})`);
    }
    return { total, uploaded, replaced, adopted, existingCount: existingItems.length, finalLiveEst: existingByName.size };
  } finally {
    try { ws.close(); } catch {}
  }
}

function parseCliArgs(argv = []) {
  let sourceDir = DEFAULT_SOURCE_DIR;
  let overrideDir = null;
  let masterPath = DEFAULT_MASTER_JSON_PATH;
  let apply = false;
  let dryRun = true;
  let uploadEmojis = false;
  let emojisOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') {
      apply = true;
      dryRun = false;
    } else if (a === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (a === '--upload-emojis') {
      uploadEmojis = true;
    } else if (a === '--emojis-only') {
      emojisOnly = true;
    } else if (a === '--source' && argv[i + 1]) {
      sourceDir = path.resolve(argv[++i]);
    } else if (a === '--override' && argv[i + 1]) {
      overrideDir = path.resolve(argv[++i]);
    } else if (a === '--master' && argv[i + 1]) {
      masterPath = path.resolve(argv[++i]);
    }
  }
  return { sourceDir, overrideDir, masterPath, apply, dryRun, uploadEmojis, emojisOnly };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const plan = planAssetIngestion({
    masterPath: args.masterPath,
    sourceDir: args.sourceDir,
    overrideDir: args.overrideDir,
    repoRoot: ROOT,
  });

  const kimSiSample = plan.matched.find((m) => m.id === 'kim_si_dai_bang_co_hn') || null;
  console.log('[ingest_v2_6_expansion_assets]', JSON.stringify({
    mode: args.apply ? 'APPLY' : 'DRY-RUN',
    uploadEmojis: args.uploadEmojis,
    totalEntries: plan.totalEntries,
    countsByKind: plan.countsByKind,
    matchedCount: plan.matchedCount,
    missingCount: plan.missingCount,
    matchedByPack: plan.matchedByPack,
    emojiEligibleCount: plan.emojiEligibleCount,
    emojiApiNameCollisions: plan.emojiApiNameCollisions.length,
    precedenceSampleKimSiHn: kimSiSample ? { sourcePack: kimSiSample.sourcePack, sourcePath: kimSiSample.sourcePath } : null,
    matchedPreview: plan.matched.slice(0, 12).map((m) => ({
      id: m.id,
      kind: m.kind,
      sourcePack: m.sourcePack,
      source: path.basename(m.sourcePath),
      targets: m.relTargets,
      emoji_key: m.emoji_key,
      emoji_api_name: m.emoji_api_name,
    })),
  }, null, 2));

  if (plan.emojiApiNameCollisions.length > 0) {
    throw new Error(`Emoji API name collisions detected: ${JSON.stringify(plan.emojiApiNameCollisions.slice(0, 5))}`);
  }

  if (args.dryRun || !args.apply) {
    console.log('[ingest_v2_6_expansion_assets] DRY-RUN complete. Zero files written. Pass --apply to ingest matched assets.');
    return;
  }

  const uploadedBatch = [];
  if (args.emojisOnly) {
    for (const item of plan.matched) {
      if (!item.emoji_key) continue;
      const targetPath = item.absTargets[0];
      if (!targetPath || !fs.existsSync(targetPath)) {
        throw new Error(`--emojis-only target asset missing on disk: ${targetPath}`);
      }
      uploadedBatch.push({
        emoji_key: item.emoji_key,
        emoji_api_name: item.emoji_api_name,
        buffer: fs.readFileSync(targetPath),
      });
    }
    console.log(`[ingest_v2_6_expansion_assets] --emojis-only loaded ${uploadedBatch.length} normalized buffers from assets/.`);
  } else {
    const updatedFrameMetrics = {};
    let writtenFiles = 0;
    for (const item of plan.matched) {
      const norm = await normalizeAssetBuffer(item.sourcePath, item.kind, { id: item.id });
      for (const absTarget of item.absTargets) {
        fs.mkdirSync(path.dirname(absTarget), { recursive: true });
        fs.writeFileSync(absTarget, norm.buffer);
        writtenFiles += 1;
      }
      if (item.kind === 'frame' && norm.frameMetrics) {
        updatedFrameMetrics[item.id] = norm.frameMetrics;
      }
      if (args.uploadEmojis && item.emoji_key) {
        uploadedBatch.push({
          emoji_key: item.emoji_key,
          emoji_api_name: item.emoji_api_name,
          buffer: norm.buffer,
        });
      }
    }

    if (Object.keys(updatedFrameMetrics).length > 0 && fs.existsSync(BOND_FRAME_METRICS_PATH)) {
      const existingMetrics = JSON.parse(fs.readFileSync(BOND_FRAME_METRICS_PATH, 'utf8'));
      Object.assign(existingMetrics, updatedFrameMetrics);
      fs.writeFileSync(BOND_FRAME_METRICS_PATH, `${JSON.stringify(existingMetrics, null, 2)}\n`, 'utf8');
      console.log(`[ingest_v2_6_expansion_assets] Updated ${Object.keys(updatedFrameMetrics).length} frame metrics in v18BondFrameMetrics.json.`);
    }

    console.log(`[ingest_v2_6_expansion_assets] Applied ${plan.matchedCount} assets (${writtenFiles} destination files written).`);
  }

  if (args.uploadEmojis && uploadedBatch.length > 0) {
    const upRes = await uploadEmojisViaBotGhostCdp(uploadedBatch);
    console.log('[ingest_v2_6_expansion_assets] Emoji upload result:', JSON.stringify(upRes));
  }
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  main().catch((err) => {
    console.error('[ingest_v2_6_expansion_assets] FATAL:', err?.message || String(err));
    process.exit(1);
  });
}
