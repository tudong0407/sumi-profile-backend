/**
 * scripts/ingest_v2_7_mega_assets.mjs
 *
 * 1-Command Asset Normalizer & 6-Server Emoji Vault Planner/Uploader for SuMi Ver 2.7 (307 Assets):
 *  - Reads `SuMi_Ver2_7_All_307_Prompts_Master.json` (307 entries across Batches 1–5).
 *  - Default `--source "D:\Files\Botghost - Nhiem Nhiem\Full AI Gen\SuMi_Ver_2_7_Mega"`, strict `--dry-run` default!
 *  - Routes all 4 canvas types via `@napi-rs/canvas`:
 *      1) `standard_sprite`: `1254×1254` RGBA WebP (`~0.76` max fill = `953px` centered,
 *         exterior `#000000` flood-cutout, `alpha <= 2 -> 0`, 4 corners `alpha == 0`) + `128×128` Vault PNG `< 128 KB`.
 *      2) `hn_medallion` (`*_hn.webp`): `512×512` RGBA WebP circular medallion (`4` outer corners `alpha == 0`,
 *         mirrored to both `assets/hon_nguyen_icons/<pet>_hn.webp` & `assets/pets/<pet>_hon_nguyen_icon.webp`)
 *         + `128×128` Vault PNG `< 128 KB`.
 *      3) `frame` (`frame_*.png`): `1000×1000` RGBA PNG (preserves inner circular transparency & `4` outer corners
 *         `alpha == 0`, scrubs faint exterior haze, computes `v18BondFrameMetrics.json` metrics).
 *      4) `background` (`bg_*.png` / `bg_*.webp`): `1600×800` panoramic landscape (NO black flood-cutout!).
 *  - Supports Emoji Vault #1–#6 (`EMOJI_VAULT_GUILDS` 50 static + 50 animated each = 300 static + 300 animated slots)
 *    with a clear static-slot capacity report & spillover planner in `--dry-run` (reporting total emoji uploads
 *    needed vs available across Vault #1–#6 so we know immediately whether Vault #7 is needed).
 *
 * Usage:
 *   node scripts/ingest_v2_7_mega_assets.mjs --dry-run
 *   node scripts/ingest_v2_7_mega_assets.mjs --source <dir> --dry-run
 *   node scripts/ingest_v2_7_mega_assets.mjs --source <dir> --apply
 *   node scripts/ingest_v2_7_mega_assets.mjs --source <dir> --apply --upload-vault-emojis
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  BOT_APP_ID,
  EMOJI_VAULT_GUILDS,
  buildDiscordEmojiUploadPayload,
  collectNonVaultPreExistingEmojiIds,
  formatCustomEmojiRecord,
  normalizeDongPhuSpriteBuffer,
  parseEmojiVaultGuildName,
  discoverEmojiVaultGuildsViaBotGhostCdp,
  planVaultEmojiPlacements,
  uploadVaultEmojisViaBotGhostCdp,
} from './ingest_v2_6_dongphu_assets.mjs';
import {
  computeFrameMetrics512,
  scrubFrameExteriorLightHaze,
} from './ingest_v2_6_expansion_assets.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export {
  BOT_APP_ID,
  EMOJI_VAULT_GUILDS,
  parseEmojiVaultGuildName,
  discoverEmojiVaultGuildsViaBotGhostCdp,
  buildDiscordEmojiUploadPayload,
  collectNonVaultPreExistingEmojiIds,
  formatCustomEmojiRecord,
  planVaultEmojiPlacements,
};

export const DEFAULT_MASTER_JSON_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_7_Mega_Art_Prompt_Pack\\SuMi_Ver2_7_All_307_Prompts_Master.json';
export const DEFAULT_SOURCE_DIR =
  'D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_2_7_Mega';

const STATIC_EXTS = ['.webp', '.png', '.jpg', '.jpeg'];
const IGNORED_SCAN_DIRS = new Set([
  'review',
  'sources',
  'process',
  'prompts',
  'style_samples',
  'masters',
  'broken_originals',
  'emojis',
  'png',
]);

export function parseIngestCliArgs(argv = []) {
  let sourceDir = DEFAULT_SOURCE_DIR;
  let overrideDir = null;
  let promptsPath = DEFAULT_MASTER_JSON_PATH;
  let batchFilter = null;
  let apply = false;
  let dryRun = true;
  let uploadVaultEmojis = false;
  let emojisOnly = false;
  let forceReplace = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--upload-vault-emojis' || arg === '--upload-emojis') {
      uploadVaultEmojis = true;
    } else if (arg === '--emojis-only') {
      emojisOnly = true;
    } else if (arg === '--force-replace') {
      forceReplace = true;
    } else if (arg === '--source' && argv[i + 1]) {
      sourceDir = path.resolve(argv[++i]);
    } else if (arg === '--override' && argv[i + 1]) {
      overrideDir = path.resolve(argv[++i]);
    } else if ((arg === '--prompts' || arg === '--master') && argv[i + 1]) {
      promptsPath = path.resolve(argv[++i]);
    } else if (arg === '--batch' && argv[i + 1]) {
      const b = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(b) && b >= 1 && b <= 5) batchFilter = b;
    }
  }

  return {
    sourceDir,
    overrideDir,
    promptsPath,
    batchFilter,
    apply,
    dryRun,
    uploadVaultEmojis,
    emojisOnly,
    forceReplace,
  };
}

export function classifyV27AssetKind(entry = {}) {
  const id = String(entry?.uid || entry?.id || '').trim();
  const sub = String(entry?.sub_category || '').trim().toLowerCase();
  const rel = String(entry?.target_rel_path || entry?.target_asset_path || '')
    .trim()
    .replace(/\\/g, '/');
  const spec = String(entry?.canvas_spec || '').toLowerCase();

  if (
    sub === 'hon_nguyen_portrait_crest'
    || id.endsWith('_hn')
    || rel.startsWith('assets/hon_nguyen_icons/')
    || rel.endsWith('_hon_nguyen_icon.webp')
    || spec.includes('512×512')
    || spec.includes('512x512')
  ) {
    return 'hn_medallion';
  }
  if (
    sub.includes('avatar_frame')
    || id.startsWith('frame_')
    || rel.startsWith('assets/frames/')
    || spec.includes('1000×1000')
    || spec.includes('1000x1000')
  ) {
    return 'frame';
  }
  if (
    sub.includes('background')
    || id.startsWith('bg_')
    || rel.startsWith('assets/backgrounds/')
    || spec.includes('1600×800')
    || spec.includes('1600x800')
  ) {
    return 'background';
  }
  return 'standard_sprite';
}

export function resolveV27IngestionTargets(entry = {}, repoRoot = ROOT) {
  const kind = classifyV27AssetKind(entry);
  const id = String(entry?.uid || entry?.id || '').trim();
  const rawRel = String(entry?.target_rel_path || entry?.target_asset_path || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const relTargets = [];

  if (kind === 'hn_medallion') {
    const ownerPet = String(entry?.owner_pet_id || id.replace(/_hn$/, '')).trim();
    const primary = rawRel || `assets/hon_nguyen_icons/${ownerPet}_hn.webp`;
    const mirror = `assets/pets/${ownerPet}_hon_nguyen_icon.webp`;
    relTargets.push(primary);
    if (!relTargets.includes(mirror)) relTargets.push(mirror);
  } else if (rawRel) {
    relTargets.push(rawRel);
  }

  return {
    kind,
    relTargets,
    absTargets: relTargets.map((r) => path.resolve(repoRoot, r)),
  };
}

function walkV27SourceDir(dir, staticMap, gifMap, { packLabel = 'source', overwrite = false } = {}) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      const lower = dirent.name.toLowerCase();
      if (IGNORED_SCAN_DIRS.has(lower) || lower.startsWith('rejected')) continue;
      walkV27SourceDir(abs, staticMap, gifMap, { packLabel, overwrite });
      continue;
    }

    const ext = path.extname(dirent.name).toLowerCase();
    const stem = path.basename(dirent.name, ext);
    if (ext === '.gif') {
      if (overwrite || !gifMap.has(stem)) {
        gifMap.set(stem, { abs, packLabel });
      }
      continue;
    }
    if (!STATIC_EXTS.includes(ext)) continue;

    const prev = staticMap.get(stem);
    if (overwrite) {
      if (
        !prev
        || prev.packLabel !== packLabel
        || STATIC_EXTS.indexOf(ext) < STATIC_EXTS.indexOf(path.extname(prev.abs).toLowerCase())
      ) {
        staticMap.set(stem, { abs, packLabel });
      }
    } else if (!prev) {
      staticMap.set(stem, { abs, packLabel });
    } else if (
      prev.packLabel === packLabel
      && STATIC_EXTS.indexOf(ext) < STATIC_EXTS.indexOf(path.extname(prev.abs).toLowerCase())
    ) {
      staticMap.set(stem, { abs, packLabel });
    }
  }
}

export function scanV27SourceFiles(sourceDir, { overrideDir = null } = {}) {
  const staticMap = new Map();
  const gifMap = new Map();
  if (overrideDir && fs.existsSync(overrideDir)) {
    walkV27SourceDir(overrideDir, staticMap, gifMap, { packLabel: 'override', overwrite: true });
  }
  if (sourceDir && fs.existsSync(sourceDir)) {
    walkV27SourceDir(sourceDir, staticMap, gifMap, { packLabel: 'source', overwrite: false });
  }
  return { staticMap, gifMap };
}

function stripPitchBlackExterior(imgData, width, height, blackThreshold = 20) {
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

  for (let i = 0; i < width * height; i += 1) {
    if (data[i * 4 + 3] <= 2) data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    data[(cy * width + cx) * 4 + 3] = 0;
  }
}

function detectOpaqueDarkCorners(imgData, width, height, darkThreshold = 24) {
  const data = imgData.data;
  let darkOpaqueCorners = 0;
  let maxDetectedCornerRgb = 0;
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    const p = (cy * width + cx) * 4;
    if (data[p + 3] > 200 && data[p] <= darkThreshold && data[p + 1] <= darkThreshold && data[p + 2] <= darkThreshold) {
      darkOpaqueCorners += 1;
      maxDetectedCornerRgb = Math.max(maxDetectedCornerRgb, data[p], data[p + 1], data[p + 2]);
    }
  }
  return {
    hasDarkCorners: darkOpaqueCorners >= 2,
    darkOpaqueCorners,
    maxDetectedCornerRgb,
  };
}

function hasTransparentCorners(imgData, width, height) {
  const data = imgData.data;
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    if (data[(cy * width + cx) * 4 + 3] > 2) return false;
  }
  return true;
}

/**
 * Routes all 4 Ver 2.7 canvas types via `@napi-rs/canvas`:
 *  - `standard_sprite`: 1254×1254 RGBA WebP (~0.76 fill = 953px, exterior #000000 flood-cutout, 4 corners alpha == 0)
 *  - `hn_medallion`: 512×512 RGBA WebP circular medallion (4 outer corners alpha == 0)
 *  - `frame`: 1000×1000 RGBA PNG (preserves inner circle transparency, scrubs exterior haze, 4 corners alpha == 0)
 *  - `background`: 1600×800 panoramic landscape PNG/WebP (NO black flood-cutout)
 */
export async function normalizeV27AssetBuffer(sourcePathOrBuffer, kind = 'standard_sprite', { targetExt = '.webp' } = {}) {
  if (kind === 'standard_sprite') {
    return normalizeDongPhuSpriteBuffer(sourcePathOrBuffer);
  }

  const img = await loadImage(sourcePathOrBuffer);

  if (kind === 'background') {
    const targetW = 1600;
    const targetH = 800;
    const canvas = createCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(targetW / Math.max(1, img.width), targetH / Math.max(1, img.height));
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    ctx.drawImage(img, Math.round((targetW - dw) / 2), Math.round((targetH - dh) / 2), dw, dh);
    const useWebp = String(targetExt || '').toLowerCase() === '.webp';
    return {
      buffer: useWebp ? await canvas.encode('webp', 92) : await canvas.encode('png'),
      format: useWebp ? 'webp' : 'png',
      width: targetW,
      height: targetH,
    };
  }

  if (kind === 'frame') {
    const size = 1000;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);
    const alreadyTransparent = hasTransparentCorners(imgData, size, size);
    if (!alreadyTransparent) {
      const cornerInfo = detectOpaqueDarkCorners(imgData, size, size, 24);
      if (cornerInfo.hasDarkCorners) {
        stripPitchBlackExterior(imgData, size, size, Math.min(20, Math.max(12, cornerInfo.maxDetectedCornerRgb + 2)));
      }
    }
    const scrubbedPx = scrubFrameExteriorLightHaze(imgData, size, size);
    for (let i = 0; i < size * size; i += 1) {
      if (imgData.data[i * 4 + 3] <= 2) imgData.data[i * 4 + 3] = 0;
    }
    for (const [cx, cy] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      imgData.data[(cy * size + cx) * 4 + 3] = 0;
    }
    const frameMetrics = computeFrameMetrics512(imgData, size, size);
    ctx.putImageData(imgData, 0, 0);
    return {
      buffer: await canvas.encode('png'),
      format: 'png',
      width: size,
      height: size,
      frameMetrics,
      scrubbedPx,
    };
  }

  if (kind === 'hn_medallion') {
    const size = 512;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(size / Math.max(1, img.width), size / Math.max(1, img.height));
    const dw = Math.round(img.width * scale);
    const dh = Math.round(img.height * scale);
    ctx.drawImage(img, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
    const imgData = ctx.getImageData(0, 0, size, size);
    const alreadyTransparent = hasTransparentCorners(imgData, size, size);
    if (!alreadyTransparent) {
      const cornerInfo = detectOpaqueDarkCorners(imgData, size, size, 24);
      if (cornerInfo.hasDarkCorners) {
        stripPitchBlackExterior(imgData, size, size, Math.min(24, Math.max(16, cornerInfo.maxDetectedCornerRgb + 2)));
      }
    }
    const cx = size / 2;
    const cy = size / 2;
    const maxR = size * 0.495;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const p = (y * size + x) * 4;
        if (Math.hypot(x - cx, y - cy) > maxR || imgData.data[p + 3] <= 2) {
          imgData.data[p + 3] = 0;
        }
      }
    }
    for (const [ox, oy] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      imgData.data[(oy * size + ox) * 4 + 3] = 0;
    }
    ctx.putImageData(imgData, 0, 0);
    return {
      buffer: await canvas.encode('webp', 92),
      format: 'webp',
      width: size,
      height: size,
    };
  }

  throw new Error(`Unsupported Ver 2.7 canvas kind: ${kind}`);
}

/**
 * Computes static + animated slot capacity across Emoji Vault #1–#6 and reports
 * any spillover / shortfall (e.g., whether Vault #7 is needed for 279 Ver 2.7 emojis).
 */
export function buildVaultCapacityReport({
  totalManifestEmojisNeeded = 0,
  matchedStaticNeeded = 0,
  matchedAnimatedNeeded = 0,
  desiredEntries = [],
  customEmojis = {},
  guildEmojiListsById = null,
  vaultGuilds = EMOJI_VAULT_GUILDS,
} = {}) {
  const guildSet = new Set(vaultGuilds.map((g) => String(g.id)));
  const existingKeys = new Set();
  const usedByGuild = Object.fromEntries(
    vaultGuilds.map((g) => [g.id, { staticUsed: 0, animatedUsed: 0 }]),
  );

  if (guildEmojiListsById && typeof guildEmojiListsById === 'object') {
    for (const g of vaultGuilds) {
      const list = Array.isArray(guildEmojiListsById[g.id]) ? guildEmojiListsById[g.id] : [];
      for (const em of list) {
        if (em?.animated) usedByGuild[g.id].animatedUsed += 1;
        else usedByGuild[g.id].staticUsed += 1;
        if (em?.name) existingKeys.add(String(em.name));
      }
    }
  } else {
    for (const [k, rec] of Object.entries(customEmojis || {})) {
      const gid = String(rec?.guild_id || '').trim();
      if (!gid || !guildSet.has(gid)) continue;
      if (rec?.animated) usedByGuild[gid].animatedUsed += 1;
      else usedByGuild[gid].staticUsed += 1;
      existingKeys.add(k);
    }
  }

  // Only entries not already present in Vault #1..#6 require new static slots
  const newManifestEmojisNeeded = desiredEntries.length > 0
    ? desiredEntries.filter((e) => e.emoji_key && !existingKeys.has(e.emoji_key)).length
    : totalManifestEmojisNeeded;

  let totalStaticUsed = 0;
  let totalStaticCapacity = 0;
  let totalAnimatedUsed = 0;
  let totalAnimatedCapacity = 0;

  const perGuild = vaultGuilds.map((g) => {
    const u = usedByGuild[g.id] || { staticUsed: 0, animatedUsed: 0 };
    const staticLimit = Number(g.staticLimit || 50);
    const animatedLimit = Number(g.animatedLimit || 50);
    const staticRemaining = Math.max(0, staticLimit - u.staticUsed);
    const animatedRemaining = Math.max(0, animatedLimit - u.animatedUsed);
    totalStaticUsed += u.staticUsed;
    totalStaticCapacity += staticLimit;
    totalAnimatedUsed += u.animatedUsed;
    totalAnimatedCapacity += animatedLimit;
    return {
      order: g.order,
      id: g.id,
      name: g.name,
      staticUsed: u.staticUsed,
      staticLimit,
      staticRemaining,
      animatedUsed: u.animatedUsed,
      animatedLimit,
      animatedRemaining,
    };
  });

  const totalStaticRemaining = Math.max(0, totalStaticCapacity - totalStaticUsed);
  const totalAnimatedRemaining = Math.max(0, totalAnimatedCapacity - totalAnimatedUsed);
  const shortfallStaticSlots = Math.max(0, newManifestEmojisNeeded - totalStaticRemaining);
  const needsVault7 = shortfallStaticSlots > 0;
  const maxVaultOrder = Math.max(
    vaultGuilds.length || 1,
    ...vaultGuilds.map((g) => Number(g?.order || 0)),
  );

  // Simulate deterministic spillover across Vault #1..#6 for the static slots that fit
  let remToPlace = newManifestEmojisNeeded;
  const spilloverPlan = perGuild.map((g) => {
    const assign = Math.min(remToPlace, g.staticRemaining);
    remToPlace -= assign;
    return {
      order: g.order,
      id: g.id,
      name: g.name,
      alreadyUsed: g.staticUsed,
      availableBefore: g.staticRemaining,
      plannedNewStaticUploads: assign,
      remainingAfter: g.staticRemaining - assign,
    };
  });

  return {
    totalVaultGuilds: vaultGuilds.length,
    totalStaticCapacity,
    totalStaticUsed,
    totalStaticRemaining,
    totalAnimatedCapacity,
    totalAnimatedUsed,
    totalAnimatedRemaining,
    totalManifestEmojisNeeded,
    newManifestEmojisNeeded,
    matchedStaticNeeded,
    matchedAnimatedNeeded,
    shortfallStaticSlots,
    needsVault7,
    needsExtraVaults: needsVault7,
    recommendedExtraVaultGuilds: needsVault7 ? Math.ceil(shortfallStaticSlots / 50) : 0,
    perGuild,
    spilloverPlan,
    summaryLine: needsVault7
      ? `NEEDS VAULT #${maxVaultOrder + 1}: ${newManifestEmojisNeeded} static emojis needed vs ${totalStaticRemaining} static slots free across Vault #1-#${maxVaultOrder} (shortfall: ${shortfallStaticSlots} slots -> create ${Math.ceil(shortfallStaticSlots / 50)} extra Vault server).`
      : `OK: ${newManifestEmojisNeeded} static emojis fit inside ${totalStaticRemaining} free static slots across Vault #1-#${maxVaultOrder}.`,
  };
}

export function planV27MegaIngestion({
  promptsPath = DEFAULT_MASTER_JSON_PATH,
  sourceDir = DEFAULT_SOURCE_DIR,
  overrideDir = null,
  batchFilter = null,
  repoRoot = ROOT,
  customEmojisPath = path.join(repoRoot, 'src', 'config', 'custom_emojis.json'),
  emojisOnly = false,
} = {}) {
  if (!fs.existsSync(promptsPath)) {
    throw new Error(`Master prompt JSON not found: ${promptsPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(promptsPath, 'utf8'));
  const rawItems = Array.isArray(manifest?.items) ? manifest.items : [];
  const items = batchFilter
    ? rawItems.filter((it) => Number(it.batch) === Number(batchFilter))
    : rawItems;

  const { staticMap, gifMap } = scanV27SourceFiles(sourceDir, { overrideDir });
  const matched = [];
  const missingIds = [];
  const countsByKind = { standard_sprite: 0, hn_medallion: 0, frame: 0, background: 0 };
  const countsByBatch = {};
  const desiredEmojiEntries = [];

  for (const entry of items) {
    const uid = String(entry?.uid || entry?.id || '').trim();
    if (!uid) continue;
    const emojiKey = entry?.emoji_key ? String(entry.emoji_key).trim() : null;
    if (emojiKey && !/^[a-z0-9_]{2,32}$/.test(emojiKey)) {
      throw new Error(`Invalid emoji_key '${emojiKey}' on '${uid}' (must match ^[a-z0-9_]{2,32}$)`);
    }

    const { kind, relTargets, absTargets } = resolveV27IngestionTargets(entry, repoRoot);
    countsByKind[kind] = (countsByKind[kind] || 0) + 1;
    const batchKey = String(entry?.batch || 'unknown');
    countsByBatch[batchKey] = (countsByBatch[batchKey] || 0) + 1;

    if (emojiKey) {
      desiredEmojiEntries.push({
        uid,
        emoji_key: emojiKey,
        emoji_api_name: emojiKey,
      });
    }

    const staticHit = staticMap.get(uid) || null;
    const gifHit = gifMap.get(uid) || null;
    const primaryTarget = absTargets[0];
    const installedTargetExists = Boolean(emojisOnly && primaryTarget && fs.existsSync(primaryTarget));
    const effectiveStaticPath = staticHit?.abs || (installedTargetExists ? primaryTarget : null);
    const effectivePackLabel =
      gifHit?.packLabel
      || staticHit?.packLabel
      || (installedTargetExists ? 'installed_assets' : 'source');

    if (effectiveStaticPath || gifHit?.abs) {
      matched.push({
        uid,
        batch: entry.batch ?? null,
        kind,
        emoji_key: emojiKey,
        emoji_api_name: emojiKey,
        name_vi: entry.name_vi || uid,
        staticSourcePath: effectiveStaticPath,
        animatedGifPath: gifHit?.abs || null,
        isAnimatedEmoji: Boolean(gifHit?.abs),
        sourcePack: effectivePackLabel,
        relTargets,
        absTargets,
      });
    } else {
      missingIds.push(uid);
    }
  }

  const customEmojis = fs.existsSync(customEmojisPath)
    ? JSON.parse(fs.readFileSync(customEmojisPath, 'utf8'))
    : {};
  const matchedStaticNeeded = matched.filter((m) => m.emoji_key && !m.isAnimatedEmoji).length;
  const matchedAnimatedNeeded = matched.filter((m) => m.emoji_key && m.isAnimatedEmoji).length;

  const vaultCapacityReport = buildVaultCapacityReport({
    totalManifestEmojisNeeded: desiredEmojiEntries.length,
    matchedStaticNeeded,
    matchedAnimatedNeeded,
    desiredEntries: desiredEmojiEntries,
    customEmojis,
    vaultGuilds: EMOJI_VAULT_GUILDS,
  });

  return {
    promptsPath,
    sourceDir,
    overrideDir,
    batchFilter,
    emojisOnly: Boolean(emojisOnly),
    totalEntries: items.length,
    countsByKind,
    countsByBatch,
    matchedCount: matched.length,
    missingCount: missingIds.length,
    vaultGuilds: EMOJI_VAULT_GUILDS.map((g) => ({
      id: g.id,
      name: g.name,
      staticLimit: g.staticLimit,
      animatedLimit: g.animatedLimit,
    })),
    vaultCapacityReport,
    matched,
    missingIds,
  };
}

export async function runV27MegaAssetIngest(
  argv = process.argv.slice(2),
  {
    repoRoot = ROOT,
    customEmojisPath = path.join(repoRoot, 'src', 'config', 'custom_emojis.json'),
    frameMetricsPath = path.join(repoRoot, 'src', 'data', 'v18BondFrameMetrics.json'),
    silent = false,
  } = {},
) {
  const args = parseIngestCliArgs(argv);
  const plan = planV27MegaIngestion({
    promptsPath: args.promptsPath,
    sourceDir: args.sourceDir,
    overrideDir: args.overrideDir,
    batchFilter: args.batchFilter,
    repoRoot,
    customEmojisPath,
    emojisOnly: args.emojisOnly,
  });

  const summaryPayload = {
    mode: args.apply ? 'APPLY' : 'DRY-RUN',
    emojisOnly: args.emojisOnly,
    uploadVaultEmojis: args.uploadVaultEmojis,
    promptsPath: plan.promptsPath,
    sourceDir: plan.sourceDir,
    totalEntries: plan.totalEntries,
    countsByKind: plan.countsByKind,
    countsByBatch: plan.countsByBatch,
    matchedCount: plan.matchedCount,
    missingCount: plan.missingCount,
    vaultCapacityReport: plan.vaultCapacityReport,
    matchedPreview: plan.matched.slice(0, 10).map((m) => ({
      uid: m.uid,
      kind: m.kind,
      emoji_key: m.emoji_key,
      targets: m.relTargets,
    })),
  };

  if (!silent) {
    console.log('[ingest_v2_7_mega_assets]', JSON.stringify(summaryPayload, null, 2));
  }

  if (args.dryRun || !args.apply) {
    if (!silent) {
      console.log(
        `[ingest_v2_7_mega_assets] DRY-RUN complete. ${plan.vaultCapacityReport.summaryLine}`,
      );
    }
    return {
      ...summaryPayload,
      writtenFiles: 0,
      frameMetricsUpdated: 0,
      emojiUploadResult: null,
    };
  }

  let writtenFiles = 0;
  let frameMetricsUpdated = 0;
  const emojiBatch = [];
  const frameMetricsMap = fs.existsSync(frameMetricsPath)
    ? JSON.parse(fs.readFileSync(frameMetricsPath, 'utf8'))
    : {};

  if (args.emojisOnly) {
    for (const item of plan.matched) {
      if (!item.emoji_key) continue;
      let normBuf = null;
      if (!item.animatedGifPath) {
        const diskPath = item.absTargets.find((p) => fs.existsSync(p)) || item.staticSourcePath;
        if (!diskPath || !fs.existsSync(diskPath)) {
          throw new Error(`--emojis-only expected normalized asset on disk: ${item.absTargets[0]}`);
        }
        normBuf = fs.readFileSync(diskPath);
      }
      const payload = await buildDiscordEmojiUploadPayload({
        normalizedBuffer: normBuf,
        animatedGifPath: item.animatedGifPath,
      });
      emojiBatch.push({
        emoji_key: item.emoji_key,
        emoji_api_name: item.emoji_api_name,
        payload,
      });
    }
  } else {
    for (const item of plan.matched) {
      const spriteSource = item.staticSourcePath || item.animatedGifPath;
      const targetExt = path.extname(item.absTargets[0] || '.webp').toLowerCase();
      const norm = await normalizeV27AssetBuffer(spriteSource, item.kind, { targetExt });

      for (const absTarget of item.absTargets) {
        fs.mkdirSync(path.dirname(absTarget), { recursive: true });
        fs.writeFileSync(absTarget, norm.buffer);
        writtenFiles += 1;
      }

      if (item.kind === 'frame' && norm.frameMetrics) {
        frameMetricsMap[item.uid] = norm.frameMetrics;
        frameMetricsUpdated += 1;
      }

      if (args.uploadVaultEmojis && item.emoji_key) {
        const payload = await buildDiscordEmojiUploadPayload({
          normalizedBuffer: norm.buffer,
          animatedGifPath: item.animatedGifPath,
        });
        emojiBatch.push({
          emoji_key: item.emoji_key,
          emoji_api_name: item.emoji_api_name,
          payload,
        });
      }
    }

    if (frameMetricsUpdated > 0) {
      fs.writeFileSync(frameMetricsPath, `${JSON.stringify(frameMetricsMap, null, 2)}\n`, 'utf8');
    }
  }

  let emojiUploadResult = null;
  if (args.uploadVaultEmojis && emojiBatch.length > 0) {
    emojiUploadResult = await uploadVaultEmojisViaBotGhostCdp(emojiBatch, {
      customEmojisPath,
      forceReplace: args.forceReplace,
    });
    if (!silent) {
      console.log('[ingest_v2_7_mega_assets] Vault Emoji upload result:', JSON.stringify(emojiUploadResult));
    }
  }

  if (!silent) {
    console.log(
      `[ingest_v2_7_mega_assets] APPLY complete: ${writtenFiles} normalized asset file(s) written, ${frameMetricsUpdated} frame metrics updated.`,
    );
  }

  return {
    ...summaryPayload,
    writtenFiles,
    frameMetricsUpdated,
    emojiUploadResult,
  };
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  runV27MegaAssetIngest().catch((err) => {
    console.error('[ingest_v2_7_mega_assets] FATAL:', err?.message || err);
    process.exit(1);
  });
}
