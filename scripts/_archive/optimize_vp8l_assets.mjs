/**
 * scripts/optimize_vp8l_assets.mjs
 * Scans oversized lossless VP8L WebP assets (> 250 KB) under assets/ and re-encodes them
 * to high-quality lossy WebP (q=88) while preserving exact pixel dimensions and transparent corners.
 *
 * Replaces a file ONLY if:
 *   1. Original file is a valid RIFF/WEBP containing a lossless VP8L chunk and > minBytes (default 250 KB)
 *   2. Encoded buffer is valid RIFF/WEBP
 *   3. Re-decoded pixel dimensions match original width x height identically
 *   4. Every corner pixel that had alpha === 0 originally still has alpha === 0
 *   5. New buffer is at least 30% smaller than original (<= 0.70x)
 *
 * Usage:
 *   node scripts/optimize_vp8l_assets.mjs --dry-run
 *   node scripts/optimize_vp8l_assets.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_SCAN_DIRS = [
  'assets/cdn_webp',
  'assets/fishing',
  'assets/pets',
  'assets/items',
  'assets/domains',
  'assets/maps',
  'assets/explorer',
];

export const DEFAULT_MIN_BYTES = 250 * 1024;
export const DEFAULT_MIN_SAVINGS_RATIO = 0.30;
export const DEFAULT_QUALITY = 88;

export function isValidWebpBuffer(buf) {
  return (
    Buffer.isBuffer(buf)
    && buf.length >= 16
    && buf.toString('ascii', 0, 4) === 'RIFF'
    && buf.toString('ascii', 8, 12) === 'WEBP'
  );
}

/**
 * Parses RIFF/WEBP chunk headers properly (walking 4-byte FourCC + 4-byte LE size)
 * to determine whether the WebP contains a lossless VP8L bitstream chunk.
 */
export function isLosslessVp8lWebp(buf) {
  if (!isValidWebpBuffer(buf)) return false;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourCC = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (fourCC === 'VP8L') return true;
    const paddedSize = chunkSize + (chunkSize % 2);
    offset += 8 + paddedSize;
  }
  return false;
}

function collectWebpFiles(dirAbs, out = []) {
  if (!fs.existsSync(dirAbs)) return out;
  for (const ent of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    const full = path.join(dirAbs, ent.name);
    if (ent.isDirectory()) {
      collectWebpFiles(full, out);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.webp')) {
      out.push(full);
    }
  }
  return out;
}

function sampleCornerAlphas(img) {
  const w = img.width;
  const h = img.height;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  const coords = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  return coords.map(([x, y]) => data[(y * w + x) * 4 + 3]);
}

async function tryLoadSharp() {
  try {
    const mod = await import('sharp');
    return mod.default || mod;
  } catch {
    return null;
  }
}

async function encodeWebpBuffer(origBuf, sharpLib, quality = DEFAULT_QUALITY, preloadedImg = null) {
  if (sharpLib) {
    const out = await sharpLib(origBuf)
      .webp({ quality, alphaQuality: 95, effort: 4 })
      .toBuffer();
    return { buffer: out, encoder: 'sharp' };
  }
  const img = preloadedImg || await loadImage(origBuf);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, img.width, img.height);
  ctx.drawImage(img, 0, 0);
  const out = await canvas.encode('webp', quality);
  return { buffer: out, encoder: '@napi-rs/canvas', origImg: img };
}

export async function optimizeVp8lAssets({
  rootDir = PROJECT_ROOT,
  scanDirs = DEFAULT_SCAN_DIRS,
  minBytes = DEFAULT_MIN_BYTES,
  minSavingsRatio = DEFAULT_MIN_SAVINGS_RATIO,
  quality = DEFAULT_QUALITY,
  dryRun = false,
} = {}) {
  const sharpLib = await tryLoadSharp();
  const encoderName = sharpLib ? 'sharp' : '@napi-rs/canvas';
  const files = [];
  const seen = new Set();

  for (const relDir of scanDirs) {
    const absDir = path.resolve(rootDir, relDir);
    for (const f of collectWebpFiles(absDir)) {
      const key = process.platform === 'win32' ? f.toLowerCase() : f;
      if (!seen.has(key)) {
        seen.add(key);
        files.push(f);
      }
    }
  }

  const results = [];
  let totalBeforeBytes = 0;
  let totalAfterBytes = 0;
  let optimizedCount = 0;
  let skippedCount = 0;

  for (const fileAbs of files) {
    const stat = fs.statSync(fileAbs);
    if (stat.size <= minBytes) continue;

    const origBuf = fs.readFileSync(fileAbs);
    if (!isLosslessVp8lWebp(origBuf)) continue;

    const relPath = path.relative(rootDir, fileAbs).replace(/\\/g, '/');
    const origImg = await loadImage(origBuf);
    const origW = origImg.width;
    const origH = origImg.height;
    const origCorners = sampleCornerAlphas(origImg);

    const { buffer: newBuf } = await encodeWebpBuffer(origBuf, sharpLib, quality, origImg);

    if (!isValidWebpBuffer(newBuf)) {
      skippedCount += 1;
      results.push({ file: relPath, status: 'skipped_invalid_webp', before: origBuf.length, after: newBuf.length });
      continue;
    }

    const decodedNew = await loadImage(newBuf);
    if (decodedNew.width !== origW || decodedNew.height !== origH) {
      skippedCount += 1;
      results.push({
        file: relPath,
        status: 'skipped_dimension_mismatch',
        before: origBuf.length,
        after: newBuf.length,
        dims: `${origW}x${origH} != ${decodedNew.width}x${decodedNew.height}`,
      });
      continue;
    }

    const newCorners = sampleCornerAlphas(decodedNew);
    const cornerAlphaBroken = origCorners.some((a, i) => a === 0 && newCorners[i] !== 0);
    if (cornerAlphaBroken) {
      skippedCount += 1;
      results.push({
        file: relPath,
        status: 'skipped_corner_alpha_changed',
        before: origBuf.length,
        after: newBuf.length,
        origCorners,
        newCorners,
      });
      continue;
    }

    const savingsRatio = 1 - (newBuf.length / origBuf.length);
    if (savingsRatio < minSavingsRatio) {
      skippedCount += 1;
      results.push({
        file: relPath,
        status: 'skipped_below_30pct_threshold',
        before: origBuf.length,
        after: newBuf.length,
        savingsPct: Number((savingsRatio * 100).toFixed(1)),
      });
      continue;
    }

    if (!dryRun) {
      fs.writeFileSync(fileAbs, newBuf);
    }

    optimizedCount += 1;
    totalBeforeBytes += origBuf.length;
    totalAfterBytes += newBuf.length;
    results.push({
      file: relPath,
      status: dryRun ? 'would_optimize' : 'optimized',
      dims: `${origW}x${origH}`,
      before: origBuf.length,
      after: newBuf.length,
      savingsPct: Number((savingsRatio * 100).toFixed(1)),
    });
  }

  return {
    encoder: encoderName,
    dryRun,
    scannedFiles: files.length,
    optimizedCount,
    skippedCount,
    totalBeforeBytes,
    totalAfterBytes,
    savedBytes: Math.max(0, totalBeforeBytes - totalAfterBytes),
    results,
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const minKbArg = process.argv.find((a) => a.startsWith('--min-kb='));
  const minKbVal = minKbArg ? Number(minKbArg.slice('--min-kb='.length)) : (DEFAULT_MIN_BYTES / 1024);
  if (!Number.isFinite(minKbVal) || minKbVal < 0) {
    throw new Error(`Invalid --min-kb value: ${minKbArg}`);
  }
  const minBytes = Math.round(minKbVal * 1024);

  const summary = await optimizeVp8lAssets({ minBytes, dryRun });
  const toMb = (b) => (b / (1024 * 1024)).toFixed(2);
  const toKb = (b) => Math.round(b / 1024);

  console.log(`[optimize_vp8l_assets] Encoder=${summary.encoder} dryRun=${summary.dryRun} scanned=${summary.scannedFiles} minKB=${Math.round(minBytes / 1024)}`);
  for (const r of summary.results) {
    console.log(`  - ${r.file}: ${toKb(r.before)} KB -> ${toKb(r.after)} KB (${r.savingsPct ?? 0}% saved) [${r.status}]${r.dims ? ` (${r.dims})` : ''}`);
  }
  const pct = summary.totalBeforeBytes > 0
    ? ((summary.savedBytes / summary.totalBeforeBytes) * 100).toFixed(1)
    : '0.0';
  console.log(
    `[optimize_vp8l_assets] Summary: optimized=${summary.optimizedCount}, skipped=${summary.skippedCount}, total=${toMb(summary.totalBeforeBytes)} MB -> ${toMb(summary.totalAfterBytes)} MB (saved ${toMb(summary.savedBytes)} MB / ${pct}%)`,
  );
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  const selfPath = fileURLToPath(import.meta.url);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === selfPath.toLowerCase()
    : argPath === selfPath;
})();

if (isCli) {
  main().catch((err) => {
    console.error('[optimize_vp8l_assets ERROR]', err);
    process.exit(1);
  });
}
