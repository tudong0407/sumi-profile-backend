/**
 * scripts/ingest_v3_0_mega_assets.mjs
 *
 * 1-Command Ver 3.0 Mega Asset Audit, Normalizer & 12-Server Emoji Vault Uploader (482 Assets / 298 Emojis):
 *  - Reads `Master_Manifest_482.json` (falling back to in-memory `buildV30MasterManifest()` for portability)
 *    and `D:\Files\Botghost - Nhiem Nhiem\Full AI Gen\SuMi_Ver_3_0_Mega\_progress_ledger.json`.
 *  - Modes:
 *      1) `--audit-codex`: Read-only audit reporting exact Codex generation progress
 *         (`approved / generated_unreviewed / rejected / pending / 482` + per-batch disk verification).
 *      2) `--dry-run` (DEFAULT): Full ingestion plan + Codex audit + 12-Vault Emoji capacity report
 *         (0 disk writes, 0 live Discord uploads).
 *      3) `--apply`: STRICT FAIL-CLOSED GATE! Refuses to write ANY file unless ALL `482/482` assets
 *         exist on disk with valid image headers AND are approved in `_progress_ledger.json`
 *         (0 pending, 0 unreviewed, 0 rejected).
 *      4) `--apply --upload-vault-emojis [--run-level2-cleanup]`:
 *         - Optionally executes `cleanup_v3_0_emoji_slots.mjs --level=2 --apply --sync-json` first during
 *           real Go-Live so live prod never has broken `_s1/_s2` emojis while waiting on Codex.
 *         - Uploads all `298` new Ver 3.0 Discord emojis (`128×128` PNG `< 128 KB`) across Vault `#1..#12`.
 *         - Aliases `_s1`/`_s2`/bare signature keys for the 60 new Ver 3.0 Cứu Cực items to their `_s3`
 *           Discord record in `custom_emojis.json` while keeping 3 distinct HD `.webp` files in `assets/`.
 *  - Canvas normalization specs (`@napi-rs/canvas`):
 *      - `standard_sprite` (`418`): `1254×1254` RGBA WebP (`~0.76` max fill = `953px`, exterior `#000000`
 *        flood-cutout, `alpha <= 2 -> 0`, 4 outer corners `alpha == 0`).
 *      - `hn_medallion` (`20`): `512×512` RGBA WebP circular medallion (`~90–94%` fill on pure `#000000`
 *        exterior, 4 outer corners `alpha == 0`, mirrored to BOTH `assets/hon_nguyen_icons/<pet>_hn.webp`
 *        and `assets/pets/<pet>_hon_nguyen_icon.webp`).
 *      - `frame` (`40`): `1000×1000` RGBA PNG (preserves/opens `~70–72%` empty transparent center circle,
 *        scrubs exterior haze, 4 outer corners `alpha == 0`, enforces `validateFrameCenterHole()`, updates
 *        `src/data/v18BondFrameMetrics.json`).
 *      - `realm_outpost` (`4`): `1024×1024` RGBA WebP (`~0.78` max fill = `799px`, exterior `#000000`
 *        flood-cutout, `alpha <= 2 -> 0`, 4 outer corners `alpha == 0`, R2 web map asset, 0 Discord emoji).
 *      - `realm_ui_icon`: `256×256` RGBA WebP (`~0.78` max fill = `200px`, 4 outer corners `alpha == 0`).
 *
 * Usage:
 *   node scripts/ingest_v3_0_mega_assets.mjs --audit-codex
 *   node scripts/ingest_v3_0_mega_assets.mjs --dry-run
 *   node scripts/ingest_v3_0_mega_assets.mjs --apply --upload-vault-emojis --run-level2-cleanup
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
import { runCleanupCli } from './cleanup_v3_0_emoji_slots.mjs';
import {
  CODEX_OUTPUT_ROOT,
  OUTPUT_PACK_DIR,
  buildV30MasterManifest,
} from './generate_v3_0_prompts_pdf.mjs';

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

export const V30_TOTAL_ASSETS = 482;
export const V30_TOTAL_NEW_EMOJIS = 298;
export const DEFAULT_MASTER_JSON_PATH = path.join(OUTPUT_PACK_DIR, 'Master_Manifest_482.json');
export const DEFAULT_CODEX_ROOT = CODEX_OUTPUT_ROOT;
export const DEFAULT_LEDGER_PATH = path.join(DEFAULT_CODEX_ROOT, '_progress_ledger.json');

const STATIC_EXTS = ['.webp', '.png', '.jpg', '.jpeg'];
const IGNORED_SCAN_DIRS = new Set([
  '_prompts',
  '_references',
  'review',
  'sources',
  'process',
  'prompts',
  'style_samples',
  'masters',
  'broken_originals',
  'emojis',
]);

export function parseV30IngestCliArgs(argv = []) {
  let codexRoot = DEFAULT_CODEX_ROOT;
  let overrideDir = null;
  let promptsPath = null;
  let ledgerPath = null;
  let batchFilter = null;
  let auditCodex = false;
  let apply = false;
  let dryRun = true;
  let uploadVaultEmojis = false;
  let runLevel2Cleanup = false;
  let emojisOnly = false;
  let forceReplace = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '').trim();
    if (arg === '--audit-codex' || arg === '--audit') {
      auditCodex = true;
      apply = false;
      dryRun = true;
    } else if (arg === '--apply') {
      apply = true;
      dryRun = false;
      auditCodex = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--upload-vault-emojis' || arg === '--upload-emojis') {
      uploadVaultEmojis = true;
    } else if (arg === '--run-level2-cleanup') {
      runLevel2Cleanup = true;
    } else if (arg === '--emojis-only') {
      emojisOnly = true;
    } else if (arg === '--force-replace') {
      forceReplace = true;
    } else if ((arg === '--codex-root' || arg === '--source') && argv[i + 1]) {
      codexRoot = path.resolve(argv[++i]);
    } else if (arg.startsWith('--codex-root=')) {
      codexRoot = path.resolve(arg.slice('--codex-root='.length));
    } else if (arg.startsWith('--source=')) {
      codexRoot = path.resolve(arg.slice('--source='.length));
    } else if (arg === '--override' && argv[i + 1]) {
      overrideDir = path.resolve(argv[++i]);
    } else if ((arg === '--prompts' || arg === '--master' || arg === '--manifest') && argv[i + 1]) {
      promptsPath = path.resolve(argv[++i]);
    } else if (arg === '--ledger' && argv[i + 1]) {
      ledgerPath = path.resolve(argv[++i]);
    } else if (arg === '--batch' && argv[i + 1]) {
      const b = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(b) && b >= 1 && b <= 6) batchFilter = b;
    }
  }

  return {
    codexRoot,
    overrideDir,
    promptsPath,
    ledgerPath: ledgerPath || path.join(codexRoot, '_progress_ledger.json'),
    batchFilter,
    auditCodex,
    apply,
    dryRun,
    uploadVaultEmojis,
    runLevel2Cleanup,
    emojisOnly,
    forceReplace,
  };
}

export function loadV30MasterManifest({
  manifest = null,
  promptsPath = null,
  codexRoot = DEFAULT_CODEX_ROOT,
} = {}) {
  if (manifest && Array.isArray(manifest.items)) {
    return { resolvedManifestPath: '(provided-in-memory)', manifest };
  }
  if (promptsPath) {
    if (!fs.existsSync(promptsPath)) {
      throw new Error(`Master_Manifest_482.json not found at explicit path: ${promptsPath}`);
    }
    return {
      resolvedManifestPath: promptsPath,
      manifest: JSON.parse(fs.readFileSync(promptsPath, 'utf8')),
    };
  }
  const candidates = [
    path.join(codexRoot, '_prompts', 'Master_Manifest_482.json'),
    DEFAULT_MASTER_JSON_PATH,
  ];
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return {
        resolvedManifestPath: cand,
        manifest: JSON.parse(fs.readFileSync(cand, 'utf8')),
      };
    }
  }
  return {
    resolvedManifestPath: '(in-memory buildV30MasterManifest)',
    manifest: buildV30MasterManifest(),
  };
}

export function classifyV30AssetKind(entry = {}) {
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
    sub === 'realm_ui_icon'
    || spec.includes('256×256')
    || spec.includes('256x256')
  ) {
    return 'realm_ui_icon';
  }
  if (
    sub === 'realm_outpost_building'
    || id.startsWith('vg_bld_')
    || rel.startsWith('assets/realm/buildings/')
    || spec.includes('1024×1024')
    || spec.includes('1024x1024')
  ) {
    return 'realm_outpost';
  }
  return 'standard_sprite';
}

export function resolveV30IngestionTargets(entry = {}, repoRoot = ROOT) {
  const kind = classifyV30AssetKind(entry);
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

export function hasValidImageMagicHeader(filePath, { minBytes = 512 } = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { valid: false, reason: 'missing', bytes: 0, format: null };
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { valid: false, reason: 'stat_failed', bytes: 0, format: null };
  }
  if (!stat.isFile() || stat.size < minBytes) {
    return { valid: false, reason: `too_small:${stat.size}`, bytes: stat.size, format: null };
  }

  const fd = fs.openSync(filePath, 'r');
  const header = Buffer.alloc(16);
  try {
    fs.readSync(fd, header, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47
    && header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a
  ) {
    return { valid: true, reason: 'ok', bytes: stat.size, format: 'png' };
  }
  // WebP: RIFF....WEBP
  if (header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { valid: true, reason: 'ok', bytes: stat.size, format: 'webp' };
  }
  // JPEG: FF D8 FF
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return { valid: true, reason: 'ok', bytes: stat.size, format: 'jpeg' };
  }
  // GIF: GIF87a / GIF89a
  const gifSig = header.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { valid: true, reason: 'ok', bytes: stat.size, format: 'gif' };
  }
  return { valid: false, reason: 'invalid_magic_header', bytes: stat.size, format: null };
}

function walkV30SourceDir(dir, staticMap, gifMap, { packLabel = 'source', overwrite = false } = {}) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      const lower = dirent.name.toLowerCase();
      if (IGNORED_SCAN_DIRS.has(lower) || lower.startsWith('rejected')) continue;
      walkV30SourceDir(abs, staticMap, gifMap, { packLabel, overwrite });
      continue;
    }

    const ext = path.extname(dirent.name).toLowerCase();
    const stem = path.basename(dirent.name, ext);
    if (ext === '.gif') {
      if (overwrite || !gifMap.has(stem)) gifMap.set(stem, { abs, packLabel });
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

export function scanV30SourceFiles(codexRoot, { overrideDir = null } = {}) {
  const staticMap = new Map();
  const gifMap = new Map();
  if (overrideDir && fs.existsSync(overrideDir)) {
    walkV30SourceDir(overrideDir, staticMap, gifMap, { packLabel: 'override', overwrite: true });
  }
  if (codexRoot && fs.existsSync(codexRoot)) {
    walkV30SourceDir(codexRoot, staticMap, gifMap, { packLabel: 'codex', overwrite: false });
  }
  return { staticMap, gifMap };
}

export function resolveCodexAssetDiskPath(entry, codexRoot, staticMap) {
  const uid = String(entry?.id || entry?.uid || '').trim();
  const overrideHit = uid ? staticMap?.get(uid) : null;
  if (overrideHit?.packLabel === 'override' && overrideHit.abs && fs.existsSync(overrideHit.abs)) {
    return overrideHit.abs;
  }

  const rel = String(entry?.target_asset_path || entry?.target_rel_path || '').trim().replace(/^\/+/, '');
  if (codexRoot && rel) {
    const exact = path.join(codexRoot, rel);
    if (fs.existsSync(exact)) return exact;
    const ext = path.extname(exact);
    const stemBase = ext ? exact.slice(0, -ext.length) : exact;
    for (const candExt of STATIC_EXTS) {
      const sibling = `${stemBase}${candExt}`;
      if (fs.existsSync(sibling)) return sibling;
    }
  }
  if (uid && staticMap?.has(uid)) {
    return staticMap.get(uid).abs;
  }
  return null;
}

/**
 * Audits Codex generation progress across both `_progress_ledger.json` and real files on disk.
 * Safe and strictly read-only.
 */
export function auditCodexV30Progress({
  codexRoot = DEFAULT_CODEX_ROOT,
  ledgerPath = null,
  manifest = null,
  promptsPath = null,
  overrideDir = null,
  expectedTotalAssets = V30_TOTAL_ASSETS,
} = {}) {
  const { resolvedManifestPath, manifest: loadedManifest } = loadV30MasterManifest({
    manifest,
    promptsPath,
    codexRoot,
  });
  const items = Array.isArray(loadedManifest?.items) ? loadedManifest.items : [];
  const effectiveLedgerPath = ledgerPath || path.join(codexRoot, '_progress_ledger.json');
  const ledgerExists = Boolean(effectiveLedgerPath && fs.existsSync(effectiveLedgerPath));
  const ledger = ledgerExists ? JSON.parse(fs.readFileSync(effectiveLedgerPath, 'utf8')) : null;
  const ledgerAssets = ledger?.assets && typeof ledger.assets === 'object' ? ledger.assets : {};

  const { staticMap } = scanV30SourceFiles(codexRoot, { overrideDir });

  const counts = {
    approved: 0,
    generated_unreviewed: 0,
    rejected: 0,
    pending: 0,
  };
  let verifiedOnDisk = 0;
  let approvedAndVerifiedOnDisk = 0;
  const invalidOnDisk = [];
  const missingOnDiskIds = [];
  const ledgerApprovedButMissingOnDisk = [];
  const diskExistsButLedgerPending = [];
  const rejectedIds = [];

  const batchBuckets = new Map();
  for (const bMeta of loadedManifest?.batches || []) {
    batchBuckets.set(Number(bMeta.batch), {
      batch: Number(bMeta.batch),
      slug: bMeta.slug || `Batch_${bMeta.batch}`,
      total: 0,
      approved: 0,
      generated_unreviewed: 0,
      rejected: 0,
      pending: 0,
      verifiedOnDisk: 0,
      approvedAndVerifiedOnDisk: 0,
      missingOnDisk: 0,
    });
  }

  for (const item of items) {
    const id = String(item.id || item.uid || '').trim();
    const batchNum = Number(item.batch || 0);
    if (!batchBuckets.has(batchNum)) {
      batchBuckets.set(batchNum, {
        batch: batchNum,
        slug: `Batch_${batchNum}`,
        total: 0,
        approved: 0,
        generated_unreviewed: 0,
        rejected: 0,
        pending: 0,
        verifiedOnDisk: 0,
        approvedAndVerifiedOnDisk: 0,
        missingOnDisk: 0,
      });
    }
    const bucket = batchBuckets.get(batchNum);
    bucket.total += 1;

    const lEntry = ledgerAssets[id] || null;
    const rawStatus = String(lEntry?.status || 'pending').trim().toLowerCase();
    const status = Object.hasOwn(counts, rawStatus) ? rawStatus : 'pending';
    counts[status] += 1;
    bucket[status] += 1;
    if (status === 'rejected') rejectedIds.push(id);

    const diskPath = resolveCodexAssetDiskPath(item, codexRoot, staticMap);
    const check = diskPath ? hasValidImageMagicHeader(diskPath) : { valid: false, reason: 'missing', bytes: 0 };

    if (check.valid) {
      verifiedOnDisk += 1;
      bucket.verifiedOnDisk += 1;
      if (status === 'approved') {
        approvedAndVerifiedOnDisk += 1;
        bucket.approvedAndVerifiedOnDisk += 1;
      } else if (status === 'pending') {
        diskExistsButLedgerPending.push(id);
      }
    } else {
      missingOnDiskIds.push(id);
      bucket.missingOnDisk += 1;
      if (diskPath) {
        invalidOnDisk.push({ id, path: diskPath, reason: check.reason, bytes: check.bytes });
      }
      if (status === 'approved') {
        ledgerApprovedButMissingOnDisk.push(id);
      }
    }
  }

  const byBatch = Array.from(batchBuckets.values()).sort((a, b) => a.batch - b.batch);
  const totalAssets = items.length;
  const missingOnDisk = missingOnDiskIds.length;
  const requiredTotal = Number(expectedTotalAssets) > 0 ? Number(expectedTotalAssets) : V30_TOTAL_ASSETS;
  const readyForApply =
    totalAssets === requiredTotal
    && ledgerExists
    && counts.approved === requiredTotal
    && counts.generated_unreviewed === 0
    && counts.rejected === 0
    && counts.pending === 0
    && verifiedOnDisk === requiredTotal
    && approvedAndVerifiedOnDisk === requiredTotal
    && missingOnDisk === 0
    && invalidOnDisk.length === 0;

  return {
    version: '3.0',
    codexRoot,
    manifestPath: resolvedManifestPath,
    ledgerPath: effectiveLedgerPath,
    ledgerExists,
    ledgerUpdatedAt: ledger?.updated_at || null,
    totalAssets,
    counts,
    verifiedOnDisk,
    approvedAndVerifiedOnDisk,
    missingOnDisk,
    invalidOnDiskCount: invalidOnDisk.length,
    invalidOnDisk: invalidOnDisk.slice(0, 20),
    ledgerApprovedButMissingOnDisk,
    diskExistsButLedgerPending: diskExistsButLedgerPending.slice(0, 20),
    rejectedIds,
    readyForApply,
    completionPct: totalAssets > 0 ? Number(((approvedAndVerifiedOnDisk / totalAssets) * 100).toFixed(2)) : 0,
    byBatch,
    summaryLine: readyForApply
      ? `READY FOR GO-LIVE: ${approvedAndVerifiedOnDisk}/${totalAssets} approved & verified on disk (0 pending, 0 unreviewed, 0 rejected).`
      : `HOLD ON LIVE PUSH: ${approvedAndVerifiedOnDisk}/${totalAssets} approved+verified on disk (ledger: approved=${counts.approved}, unreviewed=${counts.generated_unreviewed}, rejected=${counts.rejected}, pending=${counts.pending}; disk valid=${verifiedOnDisk}/${totalAssets}).`,
  };
}

// =============================================================================
// Canvas Normalization Helpers (`@napi-rs/canvas`)
// =============================================================================
function floodClearNearBlack(imgData, width, height, seeds, blackThreshold = 20) {
  const data = imgData.data;
  const visited = new Uint8Array(width * height);
  const queue = [];

  const isNearBlackOrTransparent = (idx) => {
    const p = idx * 4;
    if (data[p + 3] <= 2) return true;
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

  for (const [sx, sy] of seeds) {
    enqueue(sx, sy);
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
}

function stripPitchBlackExterior(imgData, width, height, blackThreshold = 20) {
  const seeds = [];
  for (let x = 0; x < width; x += 1) {
    seeds.push([x, 0], [x, height - 1]);
  }
  for (let y = 0; y < height; y += 1) {
    seeds.push([0, y], [width - 1, y]);
  }
  floodClearNearBlack(imgData, width, height, seeds, blackThreshold);

  const data = imgData.data;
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
  return { hasDarkCorners: darkOpaqueCorners >= 2, darkOpaqueCorners, maxDetectedCornerRgb };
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
 * Validates that a `1000×1000` avatar frame PNG preserves a clean empty circular center hole
 * (target `~70–72%` diameter, accepted tolerance `52%–86%` to allow organic flowing ribbons
 * & hanging gems without letting opaque solid-center portraits pass).
 */
export function validateFrameCenterHole(imgData, width, height) {
  const data = imgData.data;
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const centerAlpha = data[(cy * width + cx) * 4 + 3];

  // Sample an inner core disc (radius 22% of canvas width) — must be >= 95% transparent
  const coreRadius = Math.floor(width * 0.22);
  let coreTotal = 0;
  let coreTransparent = 0;
  for (let y = cy - coreRadius; y <= cy + coreRadius; y += 2) {
    for (let x = cx - coreRadius; x <= cx + coreRadius; x += 2) {
      if (Math.hypot(x - cx, y - cy) > coreRadius) continue;
      coreTotal += 1;
      if (data[(y * width + x) * 4 + 3] <= 10) coreTransparent += 1;
    }
  }
  const coreTransparentPct = coreTotal > 0 ? coreTransparent / coreTotal : 0;

  // Measure radial inner edge across 72 angles
  const innerRadii = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    let rIn = null;
    for (let r = Math.round(width * 0.08); r < Math.floor(width * 0.495); r += 1) {
      const x = Math.round(cx + r * cos);
      const y = Math.round(cy + r * sin);
      if (x < 0 || y < 0 || x >= width || y >= height) break;
      if (data[(y * width + x) * 4 + 3] >= 120) {
        rIn = r;
        break;
      }
    }
    if (rIn !== null) innerRadii.push(rIn);
  }

  innerRadii.sort((a, b) => a - b);
  const medianInnerRadius = innerRadii.length > 0 ? innerRadii[Math.floor(innerRadii.length * 0.5)] : 0;
  const holeDiameterRatio = width > 0 ? Number(((2 * medianInnerRadius) / width).toFixed(3)) : 0;

  const passed =
    centerAlpha <= 2
    && coreTransparentPct >= 0.95
    && innerRadii.length >= 48
    && holeDiameterRatio >= 0.52
    && holeDiameterRatio <= 0.86;

  return {
    passed,
    centerAlpha,
    coreTransparentPct: Number(coreTransparentPct.toFixed(4)),
    medianInnerRadius,
    holeDiameterRatio,
    rayHits: innerRadii.length,
  };
}

async function normalizeSquareCenteredSprite(sourcePathOrBuffer, canvasSize, fillRatio) {
  const img = await loadImage(sourcePathOrBuffer);
  const srcCanvas = createCanvas(img.width, img.height);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, img.width, img.height);

  const alreadyTransparent = hasTransparentCorners(srcData, img.width, img.height);
  if (!alreadyTransparent) {
    const cornerInfo = detectOpaqueDarkCorners(srcData, img.width, img.height, 24);
    if (cornerInfo.hasDarkCorners) {
      const threshold = Math.min(28, Math.max(24, cornerInfo.maxDetectedCornerRgb + 2));
      stripPitchBlackExterior(srcData, img.width, img.height, threshold);
    }
  } else {
    for (let i = 0; i < img.width * img.height; i += 1) {
      if (srcData.data[i * 4 + 3] <= 2) srcData.data[i * 4 + 3] = 0;
    }
  }
  srcCtx.putImageData(srcData, 0, 0);

  const bbox = findAlphaBoundingBox(srcData, img.width, img.height);
  const targetMaxDim = Math.round(canvasSize * fillRatio);
  const fitScale = Math.min(targetMaxDim / Math.max(1, bbox.w), targetMaxDim / Math.max(1, bbox.h));
  const outW = Math.max(1, Math.round(bbox.w * fitScale));
  const outH = Math.max(1, Math.round(bbox.h * fitScale));

  const outCanvas = createCanvas(canvasSize, canvasSize);
  const outCtx = outCanvas.getContext('2d');
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(
    srcCanvas,
    bbox.x,
    bbox.y,
    bbox.w,
    bbox.h,
    Math.round((canvasSize - outW) / 2),
    Math.round((canvasSize - outH) / 2),
    outW,
    outH,
  );

  const finalData = outCtx.getImageData(0, 0, canvasSize, canvasSize);
  for (let i = 0; i < canvasSize * canvasSize; i += 1) {
    if (finalData.data[i * 4 + 3] <= 2) finalData.data[i * 4 + 3] = 0;
  }
  for (const [cx, cy] of [[0, 0], [canvasSize - 1, 0], [0, canvasSize - 1], [canvasSize - 1, canvasSize - 1]]) {
    finalData.data[(cy * canvasSize + cx) * 4 + 3] = 0;
  }
  outCtx.putImageData(finalData, 0, 0);

  return {
    buffer: await outCanvas.encode('webp', 92),
    format: 'webp',
    width: canvasSize,
    height: canvasSize,
    outW,
    outH,
  };
}

/**
 * Normalizes any Ver 3.0 asset kind via `@napi-rs/canvas`:
 *  - `standard_sprite`: 1254×1254 RGBA WebP (~0.76 max fill = 953px, 4 corners alpha == 0)
 *  - `hn_medallion`: 512×512 RGBA WebP (~90–94% circular fill on pure #000000 exterior, 4 corners alpha == 0)
 *  - `frame`: 1000×1000 RGBA PNG (~70–72% hollow center check, scrubbed haze, 4 corners alpha == 0)
 *  - `realm_outpost`: 1024×1024 RGBA WebP (~0.78 fill, 4 corners alpha == 0)
 *  - `realm_ui_icon`: 256×256 RGBA WebP (~0.78 fill, 4 corners alpha == 0)
 */
export async function normalizeV30AssetBuffer(sourcePathOrBuffer, kind = 'standard_sprite') {
  if (kind === 'standard_sprite') {
    return normalizeDongPhuSpriteBuffer(sourcePathOrBuffer);
  }
  if (kind === 'hn_medallion') {
    // Strip pure #000000 exterior on source canvas first, measure true alpha bbox,
    // scale to ~92% (471px on 512x512, centered in 90-94% band) WITHOUT hard circular clipping
    // so 3D frame-breaking crown spires / Vampire & Elf ears / rim gems stay 100% intact.
    return normalizeSquareCenteredSprite(sourcePathOrBuffer, 512, 0.92);
  }
  if (kind === 'realm_outpost') {
    return normalizeSquareCenteredSprite(sourcePathOrBuffer, 1024, 0.78);
  }
  if (kind === 'realm_ui_icon') {
    return normalizeSquareCenteredSprite(sourcePathOrBuffer, 256, 0.78);
  }

  const img = await loadImage(sourcePathOrBuffer);

  if (kind === 'frame') {
    const size = 1000;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);

    if (!hasTransparentCorners(imgData, size, size)) {
      const cornerInfo = detectOpaqueDarkCorners(imgData, size, size, 24);
      if (cornerInfo.hasDarkCorners) {
        stripPitchBlackExterior(imgData, size, size, Math.min(20, Math.max(12, cornerInfo.maxDetectedCornerRgb + 2)));
      }
    }
    // Also flood-clear enclosed pitch-black center circle if generated on opaque #000000
    const centerP = (Math.floor(size / 2) * size + Math.floor(size / 2)) * 4;
    if (
      imgData.data[centerP + 3] > 200
      && imgData.data[centerP] <= 20
      && imgData.data[centerP + 1] <= 20
      && imgData.data[centerP + 2] <= 20
    ) {
      floodClearNearBlack(imgData, size, size, [[Math.floor(size / 2), Math.floor(size / 2)]], 20);
    }

    const scrubbedPx = scrubFrameExteriorLightHaze(imgData, size, size);
    for (let i = 0; i < size * size; i += 1) {
      if (imgData.data[i * 4 + 3] <= 2) imgData.data[i * 4 + 3] = 0;
    }
    for (const [cx, cy] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1]]) {
      imgData.data[(cy * size + cx) * 4 + 3] = 0;
    }

    const frameMetrics = computeFrameMetrics512(imgData, size, size);
    const holeCheck = validateFrameCenterHole(imgData, size, size);
    ctx.putImageData(imgData, 0, 0);
    return {
      buffer: await canvas.encode('png'),
      format: 'png',
      width: size,
      height: size,
      frameMetrics,
      holeCheck,
      scrubbedPx,
    };
  }

  throw new Error(`Unsupported Ver 3.0 canvas kind: ${kind}`);
}

/**
 * After uploading Ver 3.0 `_s3` signature emojis (45 Gen-2 + 15 Vampire Huyết Vực = 60),
 * maps `_s1`, `_s2`, and bare `sig_*` keys in `custom_emojis.json` to the uploaded `_s3` record
 * so Discord embeds resolve all stages seamlessly while preserving 3 distinct HD `.webp` files!
 */
export function syncV30SignatureEmojiAliases(customEmojis = {}, uploadedS3Keys = []) {
  const next = {};
  for (const [k, v] of Object.entries(customEmojis || {})) {
    next[k] = v && typeof v === 'object' ? { ...v } : v;
  }
  let aliasedKeys = 0;
  for (const s3Key of uploadedS3Keys) {
    if (!/^sig_(?:weapon|gem|soul|domain|sense|realm)_.+_s3$/.test(s3Key)) continue;
    const rec = next[s3Key];
    if (!rec) continue;
    const base = s3Key.slice(0, -3);
    for (const alias of [base, `${base}_s1`, `${base}_s2`]) {
      next[alias] = { ...rec };
      aliasedKeys += 1;
    }
  }
  return { map: next, aliasedKeys };
}

/**
 * Deduplicated 12-Vault capacity reporter: deduplicates custom_emojis.json entries by
 * Discord snowflake `rec.id` per guild so aliased `_s1`/`_s2`/bare signature keys never
 * inflate guild usage above real Discord slots (e.g. prevents phantom 51/50 readings).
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
    vaultGuilds.map((g) => [g.id, { staticUsed: 0, animatedUsed: 0, seenIds: new Set() }]),
  );

  if (guildEmojiListsById && typeof guildEmojiListsById === 'object') {
    for (const g of vaultGuilds) {
      const list = Array.isArray(guildEmojiListsById[g.id]) ? guildEmojiListsById[g.id] : [];
      for (const em of list) {
        const emId = String(em?.id || '').trim();
        if (emId) {
          if (usedByGuild[g.id].seenIds.has(emId)) continue;
          usedByGuild[g.id].seenIds.add(emId);
        }
        if (em?.animated) usedByGuild[g.id].animatedUsed += 1;
        else usedByGuild[g.id].staticUsed += 1;
        if (em?.name) existingKeys.add(String(em.name));
      }
    }
  } else {
    for (const [k, rec] of Object.entries(customEmojis || {})) {
      const gid = String(rec?.guild_id || '').trim();
      if (!gid || !guildSet.has(gid)) continue;
      existingKeys.add(k);
      const emId = String(rec?.id || '').trim();
      if (emId) {
        if (usedByGuild[gid].seenIds.has(emId)) continue;
        usedByGuild[gid].seenIds.add(emId);
      }
      if (rec?.animated) usedByGuild[gid].animatedUsed += 1;
      else usedByGuild[gid].staticUsed += 1;
    }
  }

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
  const needsExtraVaults = shortfallStaticSlots > 0;
  const maxVaultOrder = Math.max(
    vaultGuilds.length || 1,
    ...vaultGuilds.map((g) => Number(g?.order || 0)),
  );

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
    needsVault7: needsExtraVaults,
    needsExtraVaults,
    recommendedExtraVaultGuilds: needsExtraVaults ? Math.ceil(shortfallStaticSlots / 50) : 0,
    perGuild,
    spilloverPlan,
    summaryLine: needsExtraVaults
      ? `NEEDS VAULT #${maxVaultOrder + 1}: ${newManifestEmojisNeeded} static emojis needed vs ${totalStaticRemaining} static slots free across Vault #1-#${maxVaultOrder} (shortfall: ${shortfallStaticSlots} slots -> run Level-2 cleanup or add ${Math.ceil(shortfallStaticSlots / 50)} extra Vault server).`
      : `OK: ${newManifestEmojisNeeded} static emojis fit inside ${totalStaticRemaining} free static slots across Vault #1-#${maxVaultOrder}.`,
  };
}

export function planV30MegaIngestion({
  manifest = null,
  promptsPath = null,
  codexRoot = DEFAULT_CODEX_ROOT,
  ledgerPath = null,
  overrideDir = null,
  batchFilter = null,
  repoRoot = ROOT,
  customEmojisPath = path.join(repoRoot, 'src', 'config', 'custom_emojis.json'),
  emojisOnly = false,
  expectedTotalAssets = V30_TOTAL_ASSETS,
} = {}) {
  const { resolvedManifestPath, manifest: loadedManifest } = loadV30MasterManifest({
    manifest,
    promptsPath,
    codexRoot,
  });
  const rawItems = Array.isArray(loadedManifest?.items) ? loadedManifest.items : [];
  const items = batchFilter
    ? rawItems.filter((it) => Number(it.batch) === Number(batchFilter))
    : rawItems;

  const { staticMap, gifMap } = scanV30SourceFiles(codexRoot, { overrideDir });
  const matched = [];
  const missingIds = [];
  const countsByKind = {
    standard_sprite: 0,
    hn_medallion: 0,
    frame: 0,
    realm_outpost: 0,
    realm_ui_icon: 0,
  };
  const countsByBatch = {};
  const desiredEmojiEntries = [];

  for (const entry of items) {
    const uid = String(entry?.uid || entry?.id || '').trim();
    if (!uid) continue;
    const emojiKey = entry?.emoji_key ? String(entry.emoji_key).trim() : null;
    if (emojiKey && !/^[a-z0-9_]{2,32}$/.test(emojiKey)) {
      throw new Error(`Invalid emoji_key '${emojiKey}' on '${uid}' (must match ^[a-z0-9_]{2,32}$)`);
    }

    const { kind, relTargets, absTargets } = resolveV30IngestionTargets(entry, repoRoot);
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

    const directHit = resolveCodexAssetDiskPath(entry, codexRoot, staticMap);
    const gifHit = gifMap.get(uid) || null;
    const installedTargetPath = absTargets.find((p) => hasValidImageMagicHeader(p).valid) || null;
    // In --emojis-only mode, ONLY trust already-normalized target assets on disk in repo assets/
    // (never fall back to unapproved/unnormalized raw Codex files!)
    const effectiveStaticPath = emojisOnly ? installedTargetPath : directHit;

    if (effectiveStaticPath || (!emojisOnly && gifHit?.abs)) {
      matched.push({
        uid,
        batch: entry.batch ?? null,
        kind,
        emoji_key: emojiKey,
        emoji_api_name: emojiKey,
        name_vi: entry.name_vi || uid,
        staticSourcePath: effectiveStaticPath,
        installedTargetPath,
        animatedGifPath: emojisOnly ? null : (gifHit?.abs || null),
        isAnimatedEmoji: Boolean(!emojisOnly && gifHit?.abs),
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

  const codexAudit = auditCodexV30Progress({
    codexRoot,
    ledgerPath: ledgerPath || path.join(codexRoot, '_progress_ledger.json'),
    manifest: loadedManifest,
    overrideDir,
    expectedTotalAssets,
  });

  return {
    manifestPath: resolvedManifestPath,
    codexRoot,
    overrideDir,
    batchFilter,
    emojisOnly: Boolean(emojisOnly),
    totalEntries: items.length,
    countsByKind,
    countsByBatch,
    matchedCount: matched.length,
    missingCount: missingIds.length,
    vaultGuilds: EMOJI_VAULT_GUILDS.map((g) => ({
      order: g.order,
      id: g.id,
      name: g.name,
      staticLimit: g.staticLimit,
      animatedLimit: g.animatedLimit,
    })),
    vaultCapacityReport,
    codexAudit,
    matched,
    missingIds,
  };
}

export async function runV30MegaAssetIngest(
  argv = process.argv.slice(2),
  {
    repoRoot = ROOT,
    manifest = null,
    customEmojisPath = path.join(repoRoot, 'src', 'config', 'custom_emojis.json'),
    frameMetricsPath = path.join(repoRoot, 'src', 'data', 'v18BondFrameMetrics.json'),
    expectedTotalAssets = V30_TOTAL_ASSETS,
    silent = false,
  } = {},
) {
  const args = parseV30IngestCliArgs(argv);

  if (args.auditCodex) {
    const audit = auditCodexV30Progress({
      codexRoot: args.codexRoot,
      ledgerPath: args.ledgerPath,
      manifest,
      promptsPath: args.promptsPath,
      overrideDir: args.overrideDir,
      expectedTotalAssets,
    });
    if (!silent) {
      console.log('[ingest_v3_0_mega_assets] CODEX AUDIT REPORT:');
      console.log(JSON.stringify(audit, null, 2));
      console.log(`[ingest_v3_0_mega_assets] ${audit.summaryLine}`);
    }
    return { mode: 'AUDIT-CODEX', writtenFiles: 0, audit };
  }

  const plan = planV30MegaIngestion({
    manifest,
    promptsPath: args.promptsPath,
    codexRoot: args.codexRoot,
    ledgerPath: args.ledgerPath,
    overrideDir: args.overrideDir,
    batchFilter: args.batchFilter,
    repoRoot,
    customEmojisPath,
    emojisOnly: args.emojisOnly,
    expectedTotalAssets,
  });

  const summaryPayload = {
    mode: args.apply ? 'APPLY' : 'DRY-RUN',
    emojisOnly: args.emojisOnly,
    uploadVaultEmojis: args.uploadVaultEmojis,
    runLevel2Cleanup: args.runLevel2Cleanup,
    manifestPath: plan.manifestPath,
    codexRoot: plan.codexRoot,
    totalEntries: plan.totalEntries,
    countsByKind: plan.countsByKind,
    countsByBatch: plan.countsByBatch,
    matchedCount: plan.matchedCount,
    missingCount: plan.missingCount,
    codexAudit: {
      totalAssets: plan.codexAudit.totalAssets,
      counts: plan.codexAudit.counts,
      verifiedOnDisk: plan.codexAudit.verifiedOnDisk,
      approvedAndVerifiedOnDisk: plan.codexAudit.approvedAndVerifiedOnDisk,
      missingOnDisk: plan.codexAudit.missingOnDisk,
      readyForApply: plan.codexAudit.readyForApply,
      completionPct: plan.codexAudit.completionPct,
      summaryLine: plan.codexAudit.summaryLine,
      byBatch: plan.codexAudit.byBatch,
    },
    vaultCapacityReport: plan.vaultCapacityReport,
  };

  if (!silent) {
    console.log('[ingest_v3_0_mega_assets]', JSON.stringify(summaryPayload, null, 2));
  }

  if (args.dryRun || !args.apply) {
    if (!silent) {
      console.log(`[ingest_v3_0_mega_assets] DRY-RUN complete. ${plan.codexAudit.summaryLine}`);
    }
    return {
      ...summaryPayload,
      writtenFiles: 0,
      frameMetricsUpdated: 0,
      emojiUploadResult: null,
    };
  }

  // STRICT FAIL-CLOSED GATE ON --apply (BOTH standard AND --emojis-only!)
  const expectedEmojiCount =
    expectedTotalAssets === V30_TOTAL_ASSETS
      ? V30_TOTAL_NEW_EMOJIS
      : plan.vaultCapacityReport.totalManifestEmojisNeeded;

  if (!args.emojisOnly && !plan.codexAudit.readyForApply) {
    throw new Error(
      `V30_CODEX_ASSETS_INCOMPLETE: Refusing --apply until ${expectedTotalAssets}/${expectedTotalAssets} assets exist & pass validation. ${plan.codexAudit.summaryLine}`,
    );
  }

  let writtenFiles = 0;
  let frameMetricsUpdated = 0;
  const emojiBatch = [];
  const uploadedS3Keys = [];
  const frameMetricsMap = fs.existsSync(frameMetricsPath)
    ? JSON.parse(fs.readFileSync(frameMetricsPath, 'utf8'))
    : {};

  if (args.emojisOnly) {
    // Fail-closed: EVERY expected normalized target asset for all emoji items MUST already exist
    // and pass image header validation at item.absTargets — NEVER fall back to raw/unapproved codexRoot!
    const missingNormalizedEmojiTargets = [];
    for (const item of plan.matched) {
      if (!item.emoji_key) continue;
      const allValid = item.absTargets.length > 0 && item.absTargets.every((p) => hasValidImageMagicHeader(p).valid);
      if (!allValid) {
        const badTargets = item.absTargets.filter((p) => !hasValidImageMagicHeader(p).valid);
        missingNormalizedEmojiTargets.push(...(badTargets.length > 0 ? badTargets : [item.uid]));
        continue;
      }
      const diskPath = item.absTargets[0];
      const normBuf = fs.readFileSync(diskPath);
      const payload = await buildDiscordEmojiUploadPayload({
        normalizedBuffer: normBuf,
        animatedGifPath: null,
      });
      emojiBatch.push({
        emoji_key: item.emoji_key,
        emoji_api_name: item.emoji_api_name,
        payload,
      });
      if (/_s3$/.test(item.emoji_key)) uploadedS3Keys.push(item.emoji_key);
    }
    if (
      plan.missingCount > 0
      || missingNormalizedEmojiTargets.length > 0
      || emojiBatch.length < expectedEmojiCount
    ) {
      throw new Error(
        `V30_EMOJIS_ONLY_INCOMPLETE: Refusing --apply --emojis-only until all ${expectedEmojiCount}/${expectedEmojiCount} normalized target assets exist on disk (ready=${emojiBatch.length}, missingPlan=${plan.missingCount}, invalidTargets=${missingNormalizedEmojiTargets.length}).`,
      );
    }
  } else {
    // Stage & validate all 482 normalized buffers BEFORE writing to repo assets/
    const stagedOutputs = [];
    for (const item of plan.matched) {
      const spriteSource = item.staticSourcePath || item.animatedGifPath;
      const norm = await normalizeV30AssetBuffer(spriteSource, item.kind);
      if (item.kind === 'frame' && !norm.holeCheck?.passed) {
        throw new Error(
          `V30_FRAME_HOLE_VALIDATION_FAILED: '${item.uid}' failed 1000x1000 hollow center check: ${JSON.stringify(norm.holeCheck)}`,
        );
      }
      stagedOutputs.push({ item, norm });
    }

    for (const { item, norm } of stagedOutputs) {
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
        if (/_s3$/.test(item.emoji_key)) uploadedS3Keys.push(item.emoji_key);
      }
    }

    if (frameMetricsUpdated > 0) {
      fs.writeFileSync(frameMetricsPath, `${JSON.stringify(frameMetricsMap, null, 2)}\n`, 'utf8');
    }
  }

  let level2CleanupResult = null;
  let emojiUploadResult = null;
  if (args.uploadVaultEmojis) {
    if (plan.missingCount > 0 || emojiBatch.length < expectedEmojiCount) {
      throw new Error(
        `V30_EMOJI_UPLOAD_INCOMPLETE: Refusing live Level-2 cleanup / Vault upload with incomplete emoji batch (${emojiBatch.length}/${expectedEmojiCount}, missing=${plan.missingCount}).`,
      );
    }
    if (args.runLevel2Cleanup) {
      level2CleanupResult = await runCleanupCli(
        ['--level=2', '--apply', '--sync-json'],
        { customEmojisPath },
      );
    }
    emojiUploadResult = await uploadVaultEmojisViaBotGhostCdp(emojiBatch, {
      customEmojisPath,
      vaultGuilds: EMOJI_VAULT_GUILDS,
      forceReplace: args.forceReplace,
    });
    if (uploadedS3Keys.length > 0 && fs.existsSync(customEmojisPath)) {
      const currentMap = JSON.parse(fs.readFileSync(customEmojisPath, 'utf8'));
      const aliased = syncV30SignatureEmojiAliases(currentMap, uploadedS3Keys);
      if (aliased.aliasedKeys > 0) {
        fs.writeFileSync(customEmojisPath, `${JSON.stringify(aliased.map, null, 2)}\n`, 'utf8');
      }
    }
  }

  return {
    ...summaryPayload,
    writtenFiles,
    frameMetricsUpdated,
    level2CleanupResult,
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
  runV30MegaAssetIngest().catch((err) => {
    console.error('[ingest_v3_0_mega_assets] FATAL:', err?.message || err);
    process.exit(1);
  });
}
