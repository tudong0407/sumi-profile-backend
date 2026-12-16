/**
 * scripts/ingest_v2_6_dongphu_assets.mjs
 *
 * 1-Command Asset Normalizer & 6-Server Emoji Vault Uploader for SuMi Ver 2.6 (36 Assets):
 *  - Reads `SuMi_Ver2_6_DongPhu_ThuTrieu_Prompts.json` (36 entries matching V26_PLACEHOLDER_EMOJI_FALLBACKS 1-to-1).
 *  - Normalizes static `.png/.jpg/.jpeg/.webp` sources via `@napi-rs/canvas` to:
 *      * `1254×1254` RGBA WebP (`~0.76` max fill = `953px` centered, exterior `#000000` flood-cutout,
 *        `alpha <= 2 -> 0`, 4 outer corners `alpha == 0`) into `target_rel_path` (`assets/items|dong_phu|au_linh|badges/<uid>.webp`).
 *      * Crisp `128×128` RGBA PNG (`< 128 KB`) for Discord Vault Emoji upload.
 *  - Supports animated `.gif` sources (`< 256 KB`) directly (`animated: true` -> `<a:name:id>` in `src/config/custom_emojis.json`),
 *    while still ensuring `target_rel_path` `.webp` exists (from high-res static sibling or GIF first frame).
 *  - Configured with all 6 Emoji Vault Guild IDs in priority order (#1..#6, 50 static + 50 animated GIF slots each = 600 slots),
 *    automatically spilling over to the next Vault Guild when a guild's static or animated pool reaches 50/50.
 *  - Defaults strictly to `--dry-run` (0 disk writes, 0 live Discord uploads).
 *
 * Usage:
 *   node scripts/ingest_v2_6_dongphu_assets.mjs --dry-run
 *   node scripts/ingest_v2_6_dongphu_assets.mjs --source <dir> --dry-run
 *   node scripts/ingest_v2_6_dongphu_assets.mjs --source <dir> --apply
 *   node scripts/ingest_v2_6_dongphu_assets.mjs --source <dir> --apply --upload-vault-emojis
 *   node scripts/ingest_v2_6_dongphu_assets.mjs --emojis-only --apply --upload-vault-emojis
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import { V26_PLACEHOLDER_EMOJI_FALLBACKS } from '../src/data/v26DongPhuCatalog.js';
import {
  V26_PROMPT_PACK_OUTPUT_PATHS,
  buildV26ArtPromptManifest,
} from './generate_v2_6_dongphu_prompts_pdf.mjs';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const BOT_APP_ID = '916469360401453067';

export const EMOJI_VAULT_NAME_RE =
  /(?:emoji\s*vault|vault\s*emoji)(?:\s*\([^)]*\)|\s+[^#]{1,40})?\s*#\s*(\d+)/i;

export function parseEmojiVaultGuildName(name = '') {
  const cleanName = String(name || '').trim();
  const match = cleanName.match(EMOJI_VAULT_NAME_RE);
  if (!match) return null;
  const order = Number.parseInt(match[1], 10);
  if (!Number.isFinite(order) || order < 1) return null;
  return { order, name: cleanName };
}

export async function discoverEmojiVaultGuildsViaBotGhostCdp(
  discordProxy,
  { fallbackGuilds = EMOJI_VAULT_GUILDS, maxPages = 10 } = {},
) {
  if (typeof discordProxy !== 'function') {
    return fallbackGuilds;
  }
  const byId = new Map();
  let afterId = null;

  for (let pageIdx = 0; pageIdx < maxPages; pageIdx += 1) {
    const query = afterId ? `/users/@me/guilds?limit=200&after=${encodeURIComponent(afterId)}` : '/users/@me/guilds?limit=200';
    const res = await discordProxy('GET', query);
    const list = Array.isArray(res?.response) ? res.response : [];
    for (const g of list) {
      const gid = String(g?.id || '').trim();
      if (!gid) continue;
      const parsed = parseEmojiVaultGuildName(g?.name || '');
      if (!parsed) continue;
      byId.set(gid, Object.freeze({
        order: parsed.order,
        id: gid,
        name: parsed.name,
        staticLimit: 50,
        animatedLimit: 50,
      }));
    }
    if (list.length < 200) break;
    const lastId = String(list[list.length - 1]?.id || '').trim();
    if (!lastId || lastId === afterId) break;
    afterId = lastId;
  }

  if (byId.size === 0) {
    return fallbackGuilds;
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.order - b.order || String(a.id).localeCompare(String(b.id)),
  );
}

export const EMOJI_VAULT_GUILDS = Object.freeze([
  Object.freeze({ order: 1, id: '1579920597146927127', name: 'Vault Emoji #1', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 2, id: '1579920964022440039', name: 'Vault Emoji #2', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 3, id: '1579921459680383099', name: 'Vault Emoji #3', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 4, id: '1580090823150796894', name: 'Emoji Vault #4', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 5, id: '1580261924652978308', name: 'Emoji Vault #5', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 6, id: '1580262222821855535', name: 'Emoji Vault #6', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 7, id: '1580889748841693196', name: 'Vault Emoji #7', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 8, id: '1581540497149923370', name: 'Emoji Vault #8', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 9, id: '1581540751421210666', name: 'Emoji Vault #9', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 10, id: '1581556765735133235', name: 'Emoji Vault #10', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 11, id: '1582786365068943533', name: 'Emoji Vault #11', staticLimit: 50, animatedLimit: 50 }),
  Object.freeze({ order: 12, id: '1582786877444980738', name: 'Emoji Vault #12', staticLimit: 50, animatedLimit: 50 }),
]);

export const DEFAULT_PROMPTS_JSON_PATH = V26_PROMPT_PACK_OUTPUT_PATHS.packJsonPath;
export const FALLBACK_PROMPTS_JSON_PATH = V26_PROMPT_PACK_OUTPUT_PATHS.handoffJsonPath;
export const DEFAULT_SOURCE_DIR = path.join(
  V26_PROMPT_PACK_OUTPUT_PATHS.packDir,
  'generated_output',
);

const STATIC_EXTS = ['.webp', '.png', '.jpg', '.jpeg'];
const IGNORED_SCAN_DIRS = new Set(['review', 'sources', 'process', 'prompts', 'style_samples', 'masters', 'broken_originals']);

const MAX_STATIC_EMOJI_BYTES = 128 * 1024;
const MAX_ANIMATED_GIF_BYTES = 256 * 1024;
const EMOJI_PACE_MS = 850;
const EMOJI_MAX_RETRIES = 10;

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseIngestCliArgs(argv = []) {
  let sourceDir = DEFAULT_SOURCE_DIR;
  let overrideDir = null;
  let promptsPath = null;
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
    }
  }

  return {
    sourceDir,
    overrideDir,
    promptsPath,
    apply,
    dryRun,
    uploadVaultEmojis,
    emojisOnly,
    forceReplace,
  };
}

function loadPromptsManifest(promptsPath = null) {
  if (promptsPath) {
    if (!fs.existsSync(promptsPath)) {
      throw new Error(`Prompts JSON not found at explicit path: ${promptsPath}`);
    }
    return {
      resolvedPromptsPath: promptsPath,
      manifest: JSON.parse(fs.readFileSync(promptsPath, 'utf8')),
    };
  }
  if (fs.existsSync(DEFAULT_PROMPTS_JSON_PATH)) {
    return {
      resolvedPromptsPath: DEFAULT_PROMPTS_JSON_PATH,
      manifest: JSON.parse(fs.readFileSync(DEFAULT_PROMPTS_JSON_PATH, 'utf8')),
    };
  }
  if (fs.existsSync(FALLBACK_PROMPTS_JSON_PATH)) {
    return {
      resolvedPromptsPath: FALLBACK_PROMPTS_JSON_PATH,
      manifest: JSON.parse(fs.readFileSync(FALLBACK_PROMPTS_JSON_PATH, 'utf8')),
    };
  }
  return {
    resolvedPromptsPath: '(in-memory buildV26ArtPromptManifest)',
    manifest: buildV26ArtPromptManifest(),
  };
}

function walkDongPhuSourceDir(dir, staticMap, gifMap, { packLabel = 'source', overwrite = false } = {}) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      const lower = dirent.name.toLowerCase();
      if (IGNORED_SCAN_DIRS.has(lower) || lower.startsWith('rejected')) continue;
      walkDongPhuSourceDir(abs, staticMap, gifMap, { packLabel, overwrite });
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

export function scanDongPhuSourceFiles(sourceDir, { overrideDir = null } = {}) {
  const staticMap = new Map();
  const gifMap = new Map();
  if (overrideDir && fs.existsSync(overrideDir)) {
    walkDongPhuSourceDir(overrideDir, staticMap, gifMap, { packLabel: 'override', overwrite: true });
  }
  if (sourceDir && fs.existsSync(sourceDir)) {
    walkDongPhuSourceDir(sourceDir, staticMap, gifMap, { packLabel: 'source', overwrite: false });
  }
  return { staticMap, gifMap };
}

export function planDongPhuAssetIngestion({
  promptsPath = null,
  sourceDir = DEFAULT_SOURCE_DIR,
  overrideDir = null,
  repoRoot = ROOT,
  emojisOnly = false,
} = {}) {
  const { resolvedPromptsPath, manifest } = loadPromptsManifest(promptsPath);
  const items = Array.isArray(manifest?.items) ? manifest.items : [];
  const expectedKeys = Object.keys(V26_PLACEHOLDER_EMOJI_FALLBACKS);

  if (items.length !== 36) {
    throw new Error(`Expected 36 entries in Ver 2.6 prompt manifest, got ${items.length}`);
  }
  const seenKeys = new Set();
  for (let i = 0; i < items.length; i += 1) {
    const uid = String(items[i]?.uid || items[i]?.id || '').trim();
    const emojiKey = String(items[i]?.emoji_key || uid).trim();
    if (!/^[a-z0-9_]{2,32}$/.test(uid) || !/^[a-z0-9_]{2,32}$/.test(emojiKey)) {
      throw new Error(`Invalid uid/emoji_key format at #${i + 1}: uid='${uid}', emoji_key='${emojiKey}'`);
    }
    if (seenKeys.has(uid)) {
      throw new Error(`Duplicate uid '${uid}' in Ver 2.6 prompt manifest`);
    }
    if (uid !== expectedKeys[i]) {
      throw new Error(
        `Manifest key drift at #${i + 1}: manifest='${uid}' !== V26_PLACEHOLDER_EMOJI_FALLBACKS='${expectedKeys[i]}'`,
      );
    }
    seenKeys.add(uid);
  }

  const { staticMap, gifMap } = scanDongPhuSourceFiles(sourceDir, { overrideDir });
  const matched = [];
  const missingIds = [];
  const countsByGroup = { A: 0, B: 0, C: 0, D: 0 };

  for (const entry of items) {
    const uid = String(entry.uid || entry.id).trim();
    const emojiKey = String(entry.emoji_key || uid).trim();
    const relTarget = String(entry.target_rel_path || entry.target_asset_path || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!relTarget) {
      throw new Error(`Missing target_rel_path for '${uid}'`);
    }
    const absTarget = path.resolve(repoRoot, relTarget);
    const groupCode = String(entry.group_code || 'A').trim();
    countsByGroup[groupCode] = (countsByGroup[groupCode] || 0) + 1;

    const staticHit = staticMap.get(uid) || null;
    const gifHit = gifMap.get(uid) || null;
    const installedTargetExists = Boolean(emojisOnly && fs.existsSync(absTarget));
    const effectiveStaticPath = staticHit?.abs || (installedTargetExists ? absTarget : null);
    const effectivePackLabel =
      gifHit?.packLabel
      || staticHit?.packLabel
      || (installedTargetExists ? 'installed_assets' : 'source');

    if (effectiveStaticPath || gifHit?.abs) {
      matched.push({
        uid,
        emoji_key: emojiKey,
        emoji_api_name: emojiKey,
        name_vi: entry.name_vi || uid,
        group_code: groupCode,
        staticSourcePath: effectiveStaticPath,
        animatedGifPath: gifHit?.abs || null,
        isAnimatedEmoji: Boolean(gifHit?.abs),
        sourcePack: effectivePackLabel,
        target_rel_path: relTarget,
        absTarget,
      });
    } else {
      missingIds.push(uid);
    }
  }

  return {
    promptsPath: resolvedPromptsPath,
    sourceDir,
    overrideDir,
    emojisOnly: Boolean(emojisOnly),
    totalEntries: items.length,
    countsByGroup,
    matchedCount: matched.length,
    matchedStaticCount: matched.filter((m) => !m.isAnimatedEmoji).length,
    matchedAnimatedGifCount: matched.filter((m) => m.isAnimatedEmoji).length,
    missingCount: missingIds.length,
    vaultGuilds: EMOJI_VAULT_GUILDS.map((g) => ({ id: g.id, name: g.name, staticLimit: g.staticLimit, animatedLimit: g.animatedLimit })),
    matched,
    missingIds,
  };
}

function stripPitchBlackExterior(imgData, width, height, blackThreshold = 24) {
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

function hasOpaqueDarkCorners(imgData, width, height, darkThreshold = 24) {
  return detectOpaqueDarkCorners(imgData, width, height, darkThreshold).hasDarkCorners;
}

function hasTransparentCorners(imgData, width, height) {
  const data = imgData.data;
  for (const [cx, cy] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    if (data[(cy * width + cx) * 4 + 3] > 2) return false;
  }
  return true;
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

/**
 * Normalizes any static image (or GIF first frame) to 1254×1254 RGBA WebP
 * with ~0.76 max fill (953px centered), exterior #000000 flood-cutout, alpha <= 2 -> 0, and 4 corners alpha == 0.
 */
export async function normalizeDongPhuSpriteBuffer(sourcePathOrBuffer) {
  const img = await loadImage(sourcePathOrBuffer);
  const srcCanvas = createCanvas(img.width, img.height);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, img.width, img.height);

  const alreadyTransparent = hasTransparentCorners(srcData, img.width, img.height);
  const cornerInfo = !alreadyTransparent
    ? detectOpaqueDarkCorners(srcData, img.width, img.height, 24)
    : null;
  if (cornerInfo?.hasDarkCorners) {
    const effectiveBlackThreshold = Math.min(28, Math.max(24, cornerInfo.maxDetectedCornerRgb + 2));
    stripPitchBlackExterior(srcData, img.width, img.height, effectiveBlackThreshold);
  } else {
    for (let i = 0; i < img.width * img.height; i += 1) {
      if (srcData.data[i * 4 + 3] <= 2) srcData.data[i * 4 + 3] = 0;
    }
  }
  srcCtx.putImageData(srcData, 0, 0);

  const bbox = findAlphaBoundingBox(srcData, img.width, img.height);
  const targetMaxDim = 953; // ~0.76 of 1254
  const fitScale = Math.min(targetMaxDim / Math.max(1, bbox.w), targetMaxDim / Math.max(1, bbox.h));
  const outW = Math.max(1, Math.round(bbox.w * fitScale));
  const outH = Math.max(1, Math.round(bbox.h * fitScale));

  const outCanvas = createCanvas(1254, 1254);
  const outCtx = outCanvas.getContext('2d');
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    srcCanvas,
    bbox.x,
    bbox.y,
    bbox.w,
    bbox.h,
    Math.round((1254 - outW) / 2),
    Math.round((1254 - outH) / 2),
    outW,
    outH,
  );

  const finalData = outCtx.getImageData(0, 0, 1254, 1254);
  for (let i = 0; i < 1254 * 1254; i += 1) {
    if (finalData.data[i * 4 + 3] <= 2) finalData.data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [1253, 0], [0, 1253], [1253, 1253]]) {
    finalData.data[(cy * 1254 + cx) * 4 + 3] = 0;
  }
  outCtx.putImageData(finalData, 0, 0);

  return {
    buffer: await outCanvas.encode('webp', 92),
    format: 'webp',
    width: 1254,
    height: 1254,
    outW,
    outH,
  };
}

/**
 * Generates either:
 *  - Animated GIF Discord upload payload (`< 256 KB`, `data:image/gif;base64,...`, `animated: true`), OR
 *  - Crisp `128×128` static PNG Discord upload payload (`< 128 KB`, `data:image/png;base64,...`, `animated: false`).
 */
export async function buildDiscordEmojiUploadPayload({
  normalizedBuffer = null,
  animatedGifPath = null,
  animatedGifBuffer = null,
} = {}) {
  if (animatedGifPath || animatedGifBuffer) {
    const gifBuf = animatedGifBuffer || fs.readFileSync(animatedGifPath);
    const magic = gifBuf.subarray(0, 6).toString('ascii');
    if (magic !== 'GIF87a' && magic !== 'GIF89a') {
      throw new Error(`Invalid GIF header '${magic}' (expected GIF87a or GIF89a)`);
    }
    if (gifBuf.length >= MAX_ANIMATED_GIF_BYTES) {
      throw new Error(
        `Animated GIF exceeds 256 KB Discord Vault limit: ${gifBuf.length} bytes >= ${MAX_ANIMATED_GIF_BYTES} bytes`,
      );
    }
    return {
      animated: true,
      format: 'gif',
      width: null,
      height: null,
      buffer: gifBuf,
      byteLength: gifBuf.length,
      dataUri: `data:image/gif;base64,${gifBuf.toString('base64')}`,
    };
  }

  if (!normalizedBuffer) {
    throw new Error('buildDiscordEmojiUploadPayload requires normalizedBuffer or animatedGifPath');
  }

  const img = await loadImage(normalizedBuffer);
  const srcCanvas = createCanvas(img.width, img.height);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, img.width, img.height);
  const bbox = findAlphaBoundingBox(srcData, img.width, img.height);

  const emojiDim = 128;
  const maxInner = 116; // crisp ~90.6% emoji readability fill with 6px clean transparent margin
  const scale = Math.min(maxInner / Math.max(1, bbox.w), maxInner / Math.max(1, bbox.h));
  const dw = Math.max(1, Math.round(bbox.w * scale));
  const dh = Math.max(1, Math.round(bbox.h * scale));

  const emojiCanvas = createCanvas(emojiDim, emojiDim);
  const eCtx = emojiCanvas.getContext('2d');
  eCtx.imageSmoothingEnabled = true;
  eCtx.imageSmoothingQuality = 'high';
  eCtx.drawImage(
    srcCanvas,
    bbox.x,
    bbox.y,
    bbox.w,
    bbox.h,
    Math.round((emojiDim - dw) / 2),
    Math.round((emojiDim - dh) / 2),
    dw,
    dh,
  );

  const baseData = eCtx.getImageData(0, 0, emojiDim, emojiDim);
  for (let i = 0; i < emojiDim * emojiDim; i += 1) {
    if (baseData.data[i * 4 + 3] <= 2) baseData.data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [emojiDim - 1, 0], [0, emojiDim - 1], [emojiDim - 1, emojiDim - 1]]) {
    baseData.data[(cy * emojiDim + cx) * 4 + 3] = 0;
  }
  eCtx.putImageData(baseData, 0, 0);

  let pngBuf = await emojiCanvas.encode('png');
  for (const quantStep of [8, 16, 24, 32]) {
    if (pngBuf.length < MAX_STATIC_EMOJI_BYTES) break;
    const qData = eCtx.createImageData(emojiDim, emojiDim);
    for (let i = 0; i < baseData.data.length; i += 4) {
      qData.data[i] = Math.round(baseData.data[i] / quantStep) * quantStep;
      qData.data[i + 1] = Math.round(baseData.data[i + 1] / quantStep) * quantStep;
      qData.data[i + 2] = Math.round(baseData.data[i + 2] / quantStep) * quantStep;
      qData.data[i + 3] = Math.round(baseData.data[i + 3] / quantStep) * quantStep;
    }
    eCtx.putImageData(qData, 0, 0);
    pngBuf = await emojiCanvas.encode('png');
  }

  if (pngBuf.length >= MAX_STATIC_EMOJI_BYTES) {
    throw new Error(
      `Static 128x128 emoji PNG exceeds 128 KB limit: ${pngBuf.length} bytes >= ${MAX_STATIC_EMOJI_BYTES} bytes`,
    );
  }

  return {
    animated: false,
    format: 'png',
    width: emojiDim,
    height: emojiDim,
    buffer: pngBuf,
    byteLength: pngBuf.length,
    dataUri: `data:image/png;base64,${pngBuf.toString('base64')}`,
  };
}

export function formatCustomEmojiRecord({ id, name, animated, guildId }) {
  const cleanId = String(id || '').trim();
  const cleanName = String(name || '').trim();
  const isAnimated = Boolean(animated);
  const cleanGuildId = String(guildId || '').trim();
  return {
    id: cleanId,
    name: cleanName,
    animated: isAnimated,
    guild_id: cleanGuildId,
    tag: isAnimated ? `<a:${cleanName}:${cleanId}>` : `<:${cleanName}:${cleanId}>`,
  };
}

/**
 * Collects pre-existing emoji snowflake IDs from custom_emojis.json EXCLUDING any record
 * whose `guild_id` already belongs to one of the 6 Emoji Vault Guilds.
 * Ensures idempotent re-runs and mid-batch checkpoint resumes (`every 10 items`) adopt
 * already-uploaded Vault emojis cleanly with 0 DELETE+POST snowflake churn.
 */
export function collectNonVaultPreExistingEmojiIds(
  customEmojis = {},
  vaultGuilds = EMOJI_VAULT_GUILDS,
) {
  const vaultGuildIdSet = new Set(
    (vaultGuilds || []).map((g) => String(g?.id || '').trim()).filter(Boolean),
  );
  const ids = new Set();
  for (const rec of Object.values(customEmojis || {})) {
    const id = String(rec?.id || '').trim();
    if (!id) continue;
    const recGuildId = String(rec?.guild_id || '').trim();
    if (recGuildId && vaultGuildIdSet.has(recGuildId)) {
      continue;
    }
    ids.add(id);
  }
  return ids;
}

/**
 * Deterministic 6-Server Emoji Vault spillover planner:
 *  - Tracks independent `50` static and `50` animated GIF pools across Vault Guilds #1..#6.
 *  - Automatically spills over to the next Vault Guild when a guild's static or animated pool is full.
 *  - Adopts unchanged Vault emojis on idempotent re-runs / checkpoint resumes when `forceReplace === false`.
 */
export function planVaultEmojiPlacements(
  desiredEmojis = [],
  guildEmojiListsById = {},
  {
    vaultGuilds = EMOJI_VAULT_GUILDS,
    customEmojis = null,
    preExistingIds = null,
    forceReplace = false,
  } = {},
) {
  const effectivePreExistingIds =
    preExistingIds instanceof Set
      ? preExistingIds
      : customEmojis
        ? collectNonVaultPreExistingEmojiIds(customEmojis, vaultGuilds)
        : new Set();

  const guildStates = vaultGuilds.map((g) => {
    const list = Array.isArray(guildEmojiListsById?.[g.id]) ? guildEmojiListsById[g.id] : [];
    let staticCount = 0;
    let animatedCount = 0;
    const byName = new Map();
    for (const em of list) {
      if (em?.animated) animatedCount += 1;
      else staticCount += 1;
      if (em?.name) byName.set(String(em.name), em);
    }
    return {
      id: g.id,
      name: g.name,
      staticLimit: Number(g.staticLimit || 50),
      animatedLimit: Number(g.animatedLimit || 50),
      staticCount,
      animatedCount,
      byName,
    };
  });

  const placements = [];
  for (const item of desiredEmojis) {
    const emojiKey = String(item.emoji_key || '').trim();
    const apiName = String(item.emoji_api_name || emojiKey).trim().slice(0, 32);
    const isAnimated = Boolean(item.animated);

    let existingGuildState = null;
    let existingEmoji = null;
    for (const gs of guildStates) {
      if (gs.byName.has(apiName)) {
        existingGuildState = gs;
        existingEmoji = gs.byName.get(apiName);
        break;
      }
    }

    if (existingGuildState && existingEmoji) {
      const samePool = Boolean(existingEmoji.animated) === isAnimated;
      if (samePool && !forceReplace && !effectivePreExistingIds.has(String(existingEmoji.id))) {
        placements.push({
          emoji_key: emojiKey,
          emoji_api_name: apiName,
          animated: isAnimated,
          action: 'adopt',
          guild_id: existingGuildState.id,
          guild_name: existingGuildState.name,
          existing_emoji: existingEmoji,
          delete_old: null,
        });
        continue;
      }

      if (samePool) {
        placements.push({
          emoji_key: emojiKey,
          emoji_api_name: apiName,
          animated: isAnimated,
          action: 'replace',
          guild_id: existingGuildState.id,
          guild_name: existingGuildState.name,
          existing_emoji: existingEmoji,
          delete_old: { guild_id: existingGuildState.id, id: String(existingEmoji.id) },
        });
        continue;
      }

      // Cross-pool upgrade (e.g. static PNG -> animated GIF): free old slot and allocate in new pool
      if (existingEmoji.animated) existingGuildState.animatedCount = Math.max(0, existingGuildState.animatedCount - 1);
      else existingGuildState.staticCount = Math.max(0, existingGuildState.staticCount - 1);
      existingGuildState.byName.delete(apiName);
    }

    const chosen = guildStates.find((gs) =>
      isAnimated ? gs.animatedCount < gs.animatedLimit : gs.staticCount < gs.staticLimit,
    );

    if (!chosen) {
      throw new Error(
        `EMOJI_VAULT_CAPACITY_EXCEEDED: All ${guildStates.length} Emoji Vault Guilds are full for ${
          isAnimated ? 'animated GIF' : 'static PNG'
        } pool when placing '${apiName}'`,
      );
    }

    if (isAnimated) chosen.animatedCount += 1;
    else chosen.staticCount += 1;

    placements.push({
      emoji_key: emojiKey,
      emoji_api_name: apiName,
      animated: isAnimated,
      action: existingEmoji ? 'replace_cross_pool' : 'upload',
      guild_id: chosen.id,
      guild_name: chosen.name,
      existing_emoji: existingEmoji,
      delete_old: existingEmoji
        ? { guild_id: existingGuildState.id, id: String(existingEmoji.id) }
        : null,
    });
  }

  return placements;
}

export async function uploadVaultEmojisViaBotGhostCdp(
  entriesWithPayloads,
  {
    customEmojisPath = path.join(ROOT, 'src', 'config', 'custom_emojis.json'),
    vaultGuilds = EMOJI_VAULT_GUILDS,
    autoDiscoverVaults = true,
    forceReplace = false,
  } = {},
) {
  const [verRes, tabsRes] = await Promise.all([
    fetch('http://127.0.0.1:9222/json/version'),
    fetch('http://127.0.0.1:9222/json/list'),
  ]);
  const ver = await verRes.json().catch(() => ({}));
  const tabs = await tabsRes.json();
  const bgTab = (tabs || []).find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bgTab?.webSocketDebuggerUrl) {
    throw new Error('BotGhost tab not found on Edge CDP 127.0.0.1:9222');
  }

  const ws = new WebSocket(bgTab.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('CDP WS connect timeout')), 10000);
    ws.on('open', () => {
      clearTimeout(timer);
      res();
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      rej(err);
    });
  });

  const cookieHeader = await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('CDP Network.getCookies timeout')), 10000);
    const onMsg = (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.id !== 1) return;
        clearTimeout(timer);
        ws.off('message', onMsg);
        if (msg.error) {
          rej(new Error(JSON.stringify(msg.error)));
        } else {
          const cookies = Array.isArray(msg.result?.cookies) ? msg.result.cookies : [];
          res(cookies.map((c) => `${c.name}=${c.value}`).join('; '));
        }
      } catch {
        // ignore non-json frames
      }
    };
    ws.on('message', onMsg);
    ws.send(
      JSON.stringify({
        id: 1,
        method: 'Network.getCookies',
        params: { urls: ['https://dashboard.botghost.com'] },
      }),
    );
  });
  const userAgent = String(ver?.['User-Agent'] || 'Mozilla/5.0');
  try {
    ws.close();
  } catch {
    // ignore close errors
  }
  if (!cookieHeader) {
    throw new Error('BotGhost session cookies not found via Edge CDP Network.getCookies');
  }

  const discordProxy = async (method, apiPath, bodyObj = null, { allow404 = false, allowCapacityError = false } = {}) => {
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
        const r = await fetch('https://dashboard.botghost.com/api/dashboard/test_api_action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookieHeader,
            Origin: 'https://dashboard.botghost.com',
            Referer: 'https://dashboard.botghost.com/dashboard/customcommands',
            'User-Agent': userAgent,
          },
          body: payload,
          signal: AbortSignal.timeout(24000),
        });
        const retryAfterHeader = r.headers.get('retry-after');
        const j = await r.json().catch(() => ({}));
        const out = {
          httpStatus: r.status,
          retryAfterHeader,
          apiStatus: j?.api_data?.status ?? null,
          response: j?.api_data?.response ?? null,
          rawError: j?.error ?? null,
        };

        if (out?.httpStatus === 429 || out?.apiStatus === 429) {
          const bodyRetry = Number(out?.response?.retry_after || 0);
          const hdrRetry = Number(out?.retryAfterHeader || 0);
          const retrySec = Math.max(bodyRetry, hdrRetry);
          const waitMs = retrySec > 0
            ? Math.ceil((retrySec + 0.75) * 1000)
            : Math.min(45000, 4000 * (attempt + 1));
          console.log(
            `  [429] ${method} ${apiPath} -> waiting ${waitMs}ms (attempt ${attempt + 1}/${EMOJI_MAX_RETRIES + 1})`,
          );
          if (attempt < EMOJI_MAX_RETRIES) {
            await sleepMs(waitMs);
            continue;
          }
          throw new Error(`429 rate-limit retries exhausted on ${method} ${apiPath}`);
        }

        if (allow404 && out?.apiStatus === 404) {
          return { status: 404, response: null };
        }

        const discordErrCode = Number(out?.response?.code || 0);
        if (allowCapacityError && (discordErrCode === 30008 || discordErrCode === 30018)) {
          return { status: out.apiStatus || 400, capacityFull: true, response: out.response };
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
          throw new Error(
            `Discord API error on ${method} ${apiPath}: http=${out.httpStatus} api=${out.apiStatus} resp=${JSON.stringify(out.response)}`,
          );
        }
        return { status: out.apiStatus || out.httpStatus, response: out.response };
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed/i.test(String(err?.message || err));
        if (transient && attempt < EMOJI_MAX_RETRIES) {
          await sleepMs(2000 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries on ${method} ${apiPath}`);
  };

  try {
    let activeVaultGuilds = Array.isArray(vaultGuilds) && vaultGuilds.length > 0 ? vaultGuilds : EMOJI_VAULT_GUILDS;
    if (autoDiscoverVaults) {
      try {
        activeVaultGuilds = await discoverEmojiVaultGuildsViaBotGhostCdp(discordProxy, {
          fallbackGuilds: activeVaultGuilds,
        });
      } catch (discErr) {
        console.warn(`[VAULT DISCOVERY] Fallback to configured vault list: ${discErr?.message || discErr}`);
      }
    }
    console.log(
      `[VAULT DISCOVERY] Using ${activeVaultGuilds.length} Vault guild(s): ${activeVaultGuilds.map((g) => `#${g.order} ${g.name} (${g.id})`).join(', ')}`,
    );

    const customEmojis = fs.existsSync(customEmojisPath)
      ? JSON.parse(fs.readFileSync(customEmojisPath, 'utf8'))
      : {};
    const preExistingIds = collectNonVaultPreExistingEmojiIds(customEmojis, activeVaultGuilds);

    const guildEmojiListsById = {};
    for (const g of activeVaultGuilds) {
      const listRes = await discordProxy('GET', `/guilds/${g.id}/emojis`);
      guildEmojiListsById[g.id] = Array.isArray(listRes?.response) ? listRes.response : [];
      const sCount = guildEmojiListsById[g.id].filter((e) => !e?.animated).length;
      const aCount = guildEmojiListsById[g.id].filter((e) => Boolean(e?.animated)).length;
      console.log(`[VAULT] ${g.name} (${g.id}): static=${sCount}/${g.staticLimit}, animated=${aCount}/${g.animatedLimit}`);
      await sleepMs(250);
    }

    const placements = planVaultEmojiPlacements(
      entriesWithPayloads.map((e) => ({
        emoji_key: e.emoji_key,
        emoji_api_name: e.emoji_api_name,
        animated: e.payload.animated,
      })),
      guildEmojiListsById,
      { vaultGuilds: activeVaultGuilds, preExistingIds, forceReplace },
    );

    const payloadByKey = new Map(entriesWithPayloads.map((e) => [e.emoji_key, e.payload]));
    let uploaded = 0;
    let replaced = 0;
    let adopted = 0;

    for (let i = 0; i < placements.length; i += 1) {
      const pl = placements[i];
      const payload = payloadByKey.get(pl.emoji_key);

      if (pl.action === 'adopt' && pl.existing_emoji?.id) {
        customEmojis[pl.emoji_key] = formatCustomEmojiRecord({
          id: pl.existing_emoji.id,
          name: pl.existing_emoji.name || pl.emoji_api_name,
          animated: Boolean(pl.existing_emoji.animated),
          guildId: pl.guild_id,
        });
        adopted += 1;
        continue;
      }

      if (pl.delete_old?.id && pl.delete_old?.guild_id) {
        await discordProxy(
          'DELETE',
          `/guilds/${pl.delete_old.guild_id}/emojis/${pl.delete_old.id}`,
          null,
          { allow404: true },
        );
        replaced += 1;
        await sleepMs(EMOJI_PACE_MS);
      }

      // Attempt upload to planned Vault Guild with automatic runtime spillover across remaining Vault Guilds if 30008/30018 occurs
      const startIdx = Math.max(0, activeVaultGuilds.findIndex((g) => g.id === pl.guild_id));
      let created = null;
      let landedGuildId = null;

      for (let gIdx = startIdx; gIdx < activeVaultGuilds.length; gIdx += 1) {
        const candidateGuild = activeVaultGuilds[gIdx];
        const postOut = await discordProxy(
          'POST',
          `/guilds/${candidateGuild.id}/emojis`,
          {
            name: pl.emoji_api_name,
            image: payload.dataUri,
            roles: [],
          },
          { allowCapacityError: true },
        );
        await sleepMs(EMOJI_PACE_MS);

        if (postOut?.capacityFull) {
          console.warn(
            `  [SPILLOVER] ${candidateGuild.name} (${candidateGuild.id}) reported capacity full for '${pl.emoji_api_name}', spilling over to next Vault Guild...`,
          );
          continue;
        }
        if (!postOut?.response?.id) {
          throw new Error(
            `Discord returned no emoji ID for '${pl.emoji_api_name}' on guild ${candidateGuild.id}: ${JSON.stringify(postOut)}`,
          );
        }
        created = postOut.response;
        landedGuildId = candidateGuild.id;
        break;
      }

      if (!created || !landedGuildId) {
        throw new Error(`EMOJI_VAULT_CAPACITY_EXCEEDED while uploading '${pl.emoji_api_name}' across all ${activeVaultGuilds.length} Vault Guilds`);
      }

      customEmojis[pl.emoji_key] = formatCustomEmojiRecord({
        id: created.id,
        name: created.name || pl.emoji_api_name,
        animated: Boolean(created.animated ?? payload.animated),
        guildId: landedGuildId,
      });
      uploaded += 1;

      if ((i + 1) % 10 === 0 || i + 1 === placements.length) {
        fs.writeFileSync(customEmojisPath, `${JSON.stringify(customEmojis, null, 2)}\n`, 'utf8');
        console.log(
          `[VAULT EMOJI ${i + 1}/${placements.length}] uploaded=${uploaded} replaced=${replaced} adopted=${adopted}`,
        );
      }
    }

    fs.writeFileSync(customEmojisPath, `${JSON.stringify(customEmojis, null, 2)}\n`, 'utf8');
    return {
      total: placements.length,
      uploaded,
      replaced,
      adopted,
      vaultGuilds: activeVaultGuilds.map((g) => ({ order: g.order, id: g.id, name: g.name })),
    };
  } finally {
    try {
      ws.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function runDongPhuAssetIngest(
  argv = process.argv.slice(2),
  {
    repoRoot = ROOT,
    customEmojisPath = path.join(repoRoot, 'src', 'config', 'custom_emojis.json'),
    silent = false,
  } = {},
) {
  const args = parseIngestCliArgs(argv);
  const plan = planDongPhuAssetIngestion({
    promptsPath: args.promptsPath,
    sourceDir: args.sourceDir,
    overrideDir: args.overrideDir,
    repoRoot,
    emojisOnly: args.emojisOnly,
  });

  const summaryPayload = {
    mode: args.apply ? 'APPLY' : 'DRY-RUN',
    emojisOnly: args.emojisOnly,
    uploadVaultEmojis: args.uploadVaultEmojis,
    promptsPath: plan.promptsPath,
    sourceDir: plan.sourceDir,
    totalEntries: plan.totalEntries,
    countsByGroup: plan.countsByGroup,
    matchedCount: plan.matchedCount,
    matchedStaticCount: plan.matchedStaticCount,
    matchedAnimatedGifCount: plan.matchedAnimatedGifCount,
    missingCount: plan.missingCount,
    vaultGuilds: plan.vaultGuilds,
    matchedPreview: plan.matched.slice(0, 12).map((m) => ({
      uid: m.uid,
      group: m.group_code,
      staticSource: m.staticSourcePath ? path.basename(m.staticSourcePath) : null,
      animatedGif: m.animatedGifPath ? path.basename(m.animatedGifPath) : null,
      target: m.target_rel_path,
      isAnimatedEmoji: m.isAnimatedEmoji,
    })),
  };

  if (!silent) {
    console.log('[ingest_v2_6_dongphu_assets]', JSON.stringify(summaryPayload, null, 2));
  }

  if (args.dryRun || !args.apply) {
    if (!silent) {
      console.log(
        '[ingest_v2_6_dongphu_assets] DRY-RUN complete. 0 files written & 0 Discord requests sent. Pass --apply (and optional --upload-vault-emojis) at Ver 2.6 release time.',
      );
    }
    return {
      ...summaryPayload,
      writtenFiles: 0,
      emojiUploadResult: null,
    };
  }

  let writtenFiles = 0;
  const emojiBatch = [];

  if (args.emojisOnly) {
    for (const item of plan.matched) {
      let normBuf = null;
      if (!item.animatedGifPath) {
        const diskSpritePath = fs.existsSync(item.absTarget)
          ? item.absTarget
          : item.staticSourcePath;
        if (!diskSpritePath || !fs.existsSync(diskSpritePath)) {
          throw new Error(`--emojis-only expected normalized WebP on disk: ${item.absTarget}`);
        }
        normBuf = fs.readFileSync(diskSpritePath);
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
      const norm = await normalizeDongPhuSpriteBuffer(spriteSource);
      fs.mkdirSync(path.dirname(item.absTarget), { recursive: true });
      fs.writeFileSync(item.absTarget, norm.buffer);
      writtenFiles += 1;

      const payload = await buildDiscordEmojiUploadPayload({
        normalizedBuffer: norm.buffer,
        animatedGifPath: item.animatedGifPath,
      });

      if (args.uploadVaultEmojis) {
        emojiBatch.push({
          emoji_key: item.emoji_key,
          emoji_api_name: item.emoji_api_name,
          payload,
        });
      }
    }
  }

  let emojiUploadResult = null;
  if (args.uploadVaultEmojis && emojiBatch.length > 0) {
    emojiUploadResult = await uploadVaultEmojisViaBotGhostCdp(emojiBatch, {
      customEmojisPath,
      forceReplace: args.forceReplace,
    });
    if (!silent) {
      console.log('[ingest_v2_6_dongphu_assets] Vault Emoji upload result:', JSON.stringify(emojiUploadResult));
    }
  }

  if (!silent) {
    console.log(
      `[ingest_v2_6_dongphu_assets] APPLY complete: ${writtenFiles} normalized 1254×1254 WebP file(s) written.`,
    );
  }

  return {
    ...summaryPayload,
    writtenFiles,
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
  runDongPhuAssetIngest().catch((err) => {
    console.error('[ingest_v2_6_dongphu_assets] FATAL:', err?.message || err);
    process.exit(1);
  });
}
