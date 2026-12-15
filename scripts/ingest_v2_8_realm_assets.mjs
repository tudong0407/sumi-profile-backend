/**
 * scripts/ingest_v2_8_realm_assets.mjs
 *
 * 1-Command Codex Asset Ingest, WebP Verifier & Emoji Vault Capacity Planner for SuMi Ver 2.8 (159 Assets):
 *  - Reads `SuMi_Ver2_8_All_159_Icons_Master.json` (139 `sprite_diorama` + 20 `topdown_tile` = 159 entries).
 *  - Default `--dry-run` (writes 0 files, sends 0 network requests); `--apply` installs all 159 assets
 *    into `assets/realm/{biomes,buildings,units,markers,resources_raw,resources_refined,enemies,seasons,hud,fx,tiles}/*.webp`
 *    plus `assets/realm/realm_assets_manifest.json`.
 *  - Uses `@napi-rs/canvas` (never `sharp`) when `--hi-res` or non-WebP sources require normalization.
 *  - Supports Fuyumi's expanded 10+ Emoji Vault discovery (`Emoji Vault #X` & `Emoji Vault (<Creator>) #X`).
 *
 * Usage:
 *   node scripts/ingest_v2_8_realm_assets.mjs --dry-run
 *   node scripts/ingest_v2_8_realm_assets.mjs --apply
 *   node scripts/ingest_v2_8_realm_assets.mjs --apply --hi-res
 *   node scripts/ingest_v2_8_realm_assets.mjs --apply --upload-vault-emojis
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  EMOJI_VAULT_GUILDS,
  buildDiscordEmojiUploadPayload,
  normalizeDongPhuSpriteBuffer,
  uploadVaultEmojisViaBotGhostCdp,
} from './ingest_v2_6_dongphu_assets.mjs';
import { buildVaultCapacityReport } from './ingest_v2_7_mega_assets.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const DEFAULT_MASTER_JSON_PATH =
  'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_8_VanGioi_Art_Prompt_Pack\\SuMi_Ver2_8_All_159_Icons_Master.json';
export const DEFAULT_SOURCE_DIR =
  'D:\\Files\\Botghost - Nhiem Nhiem\\Full AI Gen\\SuMi_Ver_2_8_VanGioi';

const DYNAMIC_VAULT_NAME_RE = /^(?:Emoji\s+Vault|Vault\s+Emoji)(?:\s*\([^)]+\))?\s*#\s*(\d+)$/i;

/**
 * Parses CLI flags for Ver 2.8 realm asset ingest. Defaults strictly to `--dry-run`.
 */
export function parseIngestCliArgs(argv = []) {
  let dryRun = true;
  let apply = false;
  let hiRes = false;
  let sourceDir = DEFAULT_SOURCE_DIR;
  let masterJsonPath = DEFAULT_MASTER_JSON_PATH;
  let uploadVaultEmojis = false;
  let forceReplace = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--hi-res') {
      hiRes = true;
    } else if (arg === '--upload-vault-emojis' || arg === '--upload-emojis') {
      uploadVaultEmojis = true;
    } else if (arg === '--force-replace') {
      forceReplace = true;
    } else if (arg === '--source' && argv[i + 1]) {
      sourceDir = path.resolve(argv[++i]);
    } else if ((arg === '--master' || arg === '--prompts') && argv[i + 1]) {
      masterJsonPath = path.resolve(argv[++i]);
    }
  }

  return {
    dryRun,
    apply,
    hiRes,
    sourceDir,
    masterJsonPath,
    uploadVaultEmojis,
    forceReplace,
  };
}

/**
 * Discovers Emoji Vault guilds matching `Emoji Vault #X`, `Emoji Vault (<Creator>) #X`,
 * or `Vault Emoji #X` and returns them sorted numerically by `#X`.
 */
export function discoverDynamicEmojiVaultGuilds(guilds = []) {
  const byId = new Map();
  for (const g of Array.isArray(guilds) ? guilds : []) {
    const id = String(g?.id || '').trim();
    const name = String(g?.name || '').trim();
    if (!id || !name) continue;
    const match = name.match(DYNAMIC_VAULT_NAME_RE);
    if (!match) continue;
    const order = Number.parseInt(match[1], 10);
    if (!Number.isFinite(order) || order < 1) continue;
    byId.set(id, Object.freeze({
      order,
      id,
      name,
      staticLimit: Number(g?.staticLimit || 50),
      animatedLimit: Number(g?.animatedLimit || 50),
    }));
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id),
  );
}

function isValidWebpBuffer(buf) {
  return (
    Buffer.isBuffer(buf)
    && buf.length >= 16
    && buf.subarray(0, 4).toString('ascii') === 'RIFF'
    && buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function resolveSourceFile(sourceDir, id, kind, { hiRes = false } = {}) {
  if (!sourceDir || !fs.existsSync(sourceDir)) return null;
  const candidates = kind === 'topdown_tile'
    ? (hiRes
      ? [
          path.join(sourceDir, 'webp', `${id}.webp`),
          path.join(sourceDir, 'assets', 'realm', 'tiles', `${id}.webp`),
          path.join(sourceDir, 'assets', 'realm', 'tiles', `${id}.png`),
          path.join(sourceDir, 'webp', `${id}.png`),
        ]
      : [
          path.join(sourceDir, 'assets', 'realm', 'tiles', `${id}.webp`),
          path.join(sourceDir, 'webp', `${id}.webp`),
          path.join(sourceDir, 'assets', 'realm', 'tiles', `${id}.png`),
          path.join(sourceDir, 'webp', `${id}.png`),
        ])
    : (hiRes
      ? [
          path.join(sourceDir, 'webp', `${id}.webp`),
          path.join(sourceDir, 'sprites', 'webp', `${id}.webp`),
          path.join(sourceDir, 'webp', `${id}.png`),
          path.join(sourceDir, 'sprites', 'webp', `${id}.png`),
        ]
      : [
          path.join(sourceDir, 'sprites', 'webp', `${id}.webp`),
          path.join(sourceDir, 'webp', `${id}.webp`),
          path.join(sourceDir, 'sprites', 'webp', `${id}.png`),
          path.join(sourceDir, 'webp', `${id}.png`),
        ]);

  for (const abs of candidates) {
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return abs;
    }
  }
  return null;
}

async function normalizeTopDownTileBuffer(sourcePathOrBuffer) {
  const img = await loadImage(sourcePathOrBuffer);
  const size = 256;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i += 1) {
    if (imgData.data[i * 4 + 3] <= 2) imgData.data[i * 4 + 3] = 0;
  }
  ctx.putImageData(imgData, 0, 0);
  return {
    buffer: await canvas.encode('webp', 92),
    format: 'webp',
    width: size,
    height: size,
  };
}

/**
 * Plans Ver 2.8 159-asset Codex ingestion, validating target paths, emoji collisions, and vault capacity.
 */
export function planV28AssetIngestion({
  masterJsonPath = DEFAULT_MASTER_JSON_PATH,
  sourceDir = DEFAULT_SOURCE_DIR,
  customEmojisPath,
  projectRoot = ROOT,
  hiRes = false,
  vaultGuilds: customVaultGuilds = null,
} = {}) {
  const resolvedRoot = path.resolve(projectRoot || ROOT);
  const resolvedMasterPath = path.resolve(masterJsonPath || DEFAULT_MASTER_JSON_PATH);
  const resolvedCustomEmojisPath = customEmojisPath
    ? path.resolve(customEmojisPath)
    : path.join(resolvedRoot, 'src', 'config', 'custom_emojis.json');

  if (!fs.existsSync(resolvedMasterPath)) {
    throw new Error(`Master JSON not found: ${resolvedMasterPath}`);
  }
  const master = JSON.parse(fs.readFileSync(resolvedMasterPath, 'utf8'));
  const items = Array.isArray(master?.items) ? master.items : [];

  const customEmojis = fs.existsSync(resolvedCustomEmojisPath)
    ? JSON.parse(fs.readFileSync(resolvedCustomEmojisPath, 'utf8'))
    : {};

  const discoveredVaults = discoverDynamicEmojiVaultGuilds(
    Array.isArray(customVaultGuilds) && customVaultGuilds.length > 0 ? customVaultGuilds : EMOJI_VAULT_GUILDS,
  );
  const vaultGuilds = discoveredVaults.length > 0
    ? discoveredVaults
    : (Array.isArray(customVaultGuilds) && customVaultGuilds.length > 0 ? customVaultGuilds : EMOJI_VAULT_GUILDS);
  const vaultGuildIdSet = new Set(vaultGuilds.map((g) => String(g?.id || '').trim()).filter(Boolean));

  const seenTargetPaths = new Map();
  const duplicateTargetPaths = [];
  const emojiCollisions = [];
  const missingIds = [];
  const entries = [];
  const desiredEmojiEntries = [];

  let spriteCount = 0;
  let topDownTileCount = 0;
  let foundCount = 0;

  for (const item of items) {
    const id = String(item?.id || item?.uid || '').trim();
    if (!id) continue;
    const isTile = item?.group_tag === 'topdown_tile' || id.startsWith('vg_tile_');
    const kind = isTile ? 'topdown_tile' : 'sprite_diorama';
    if (isTile) topDownTileCount += 1;
    else spriteCount += 1;

    const targetRelPath = String(item?.target_rel_path || item?.target_asset_path || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!targetRelPath) {
      throw new Error(`Missing target_rel_path for Codex item '${id}'`);
    }

    if (seenTargetPaths.has(targetRelPath)) {
      duplicateTargetPaths.push({
        targetRelPath,
        firstId: seenTargetPaths.get(targetRelPath),
        duplicateId: id,
      });
    } else {
      seenTargetPaths.set(targetRelPath, id);
    }

    const emojiKey = item?.emoji_key ? String(item.emoji_key).trim() : null;
    if (emojiKey) {
      desiredEmojiEntries.push({
        uid: id,
        emoji_key: emojiKey,
        emoji_api_name: emojiKey,
      });
      if (Object.hasOwn(customEmojis, emojiKey)) {
        const existingRec = customEmojis[emojiKey];
        const existingGuildId = String(existingRec?.guild_id || '').trim();
        const isOwnedByVault = Boolean(existingGuildId && vaultGuildIdSet.has(existingGuildId));
        if (!isOwnedByVault) {
          emojiCollisions.push({
            id,
            emojiKey,
            existingId: existingRec?.id || null,
            existingGuildId: existingGuildId || null,
          });
        }
      }
    }

    const sourcePath = resolveSourceFile(sourceDir, id, kind, { hiRes });
    if (sourcePath) foundCount += 1;
    else missingIds.push(id);

    entries.push({
      id,
      kind,
      groupTag: item?.group_tag || null,
      emojiKey,
      nameVi: item?.name_vi || id,
      targetRelPath,
      absTargetPath: path.resolve(resolvedRoot, targetRelPath),
      sourcePath,
    });
  }

  const vaultReport = buildVaultCapacityReport({
    totalManifestEmojisNeeded: desiredEmojiEntries.length,
    matchedStaticNeeded: entries.filter((e) => e.sourcePath && e.emojiKey).length,
    matchedAnimatedNeeded: 0,
    desiredEntries: desiredEmojiEntries,
    customEmojis,
    vaultGuilds,
  });

  const missingCount = missingIds.length;
  const ok = duplicateTargetPaths.length === 0 && emojiCollisions.length === 0 && missingCount === 0;

  return {
    ok,
    masterJsonPath: resolvedMasterPath,
    sourceDir,
    projectRoot: resolvedRoot,
    customEmojisPath: resolvedCustomEmojisPath,
    totalEntries: items.length,
    spriteCount,
    topDownTileCount,
    duplicateTargetPaths,
    emojiCollisions,
    foundCount,
    missingCount,
    missingIds,
    entries,
    vaultPlan: {
      ...vaultReport,
      discoveredVaultCount: vaultGuilds.length,
    },
  };
}

/**
 * Executes `--dry-run` (default) or `--apply` ingestion for all 159 Ver 2.8 Codex WebPs.
 */
export async function ingestV28RealmAssets(opts = {}) {
  const resolvedOpts = Array.isArray(opts) ? parseIngestCliArgs(opts) : (opts || {});
  const apply = Boolean(resolvedOpts.apply && !resolvedOpts.dryRun);
  const hiRes = Boolean(resolvedOpts.hiRes);
  const uploadVaultEmojis = Boolean(resolvedOpts.uploadVaultEmojis);
  const forceReplace = Boolean(resolvedOpts.forceReplace);
  const silent = Boolean(resolvedOpts.silent);
  const projectRoot = path.resolve(resolvedOpts.projectRoot || ROOT);

  const plan = planV28AssetIngestion({
    masterJsonPath: resolvedOpts.masterJsonPath,
    sourceDir: resolvedOpts.sourceDir,
    customEmojisPath: resolvedOpts.customEmojisPath,
    projectRoot,
    hiRes,
  });

  if (plan.duplicateTargetPaths.length > 0) {
    throw new Error(
      `Duplicate target_rel_path detected (${plan.duplicateTargetPaths.length}): ${plan.duplicateTargetPaths[0].targetRelPath}`,
    );
  }
  if (plan.emojiCollisions.length > 0) {
    throw new Error(
      `Emoji key collision detected in custom_emojis.json (${plan.emojiCollisions.length}): ${plan.emojiCollisions[0].emojiKey}`,
    );
  }

  const baseSummary = {
    mode: apply ? 'apply' : 'dry-run',
    ok: plan.ok,
    hiRes,
    totalEntries: plan.totalEntries,
    spriteCount: plan.spriteCount,
    topDownTileCount: plan.topDownTileCount,
    foundCount: plan.foundCount,
    missingCount: plan.missingCount,
    missingIds: plan.missingIds,
    duplicateTargetPaths: plan.duplicateTargetPaths,
    emojiCollisions: plan.emojiCollisions,
    vaultPlan: plan.vaultPlan,
  };

  if (!apply) {
    const out = { ...baseSummary, writtenFiles: 0, manifestPath: null, emojiUploadResult: null };
    if (!silent) {
      console.log('[ingest_v2_8_realm_assets]', JSON.stringify(out, null, 2));
    }
    return out;
  }

  if (plan.missingCount > 0) {
    throw new Error(`Missing ${plan.missingCount} source asset(s): ${plan.missingIds.slice(0, 5).join(', ')}`);
  }

  let writtenFiles = 0;
  const manifestItems = [];
  const emojiBatch = [];

  for (const entry of plan.entries) {
    const rawBuf = fs.readFileSync(entry.sourcePath);
    const sourceIsWebp = isValidWebpBuffer(rawBuf);
    let outBuf = rawBuf;

    if (hiRes || !sourceIsWebp) {
      if (entry.kind === 'topdown_tile') {
        const norm = await normalizeTopDownTileBuffer(entry.sourcePath);
        outBuf = norm.buffer;
      } else {
        const norm = await normalizeDongPhuSpriteBuffer(entry.sourcePath);
        outBuf = norm.buffer;
      }
    }

    if (!isValidWebpBuffer(outBuf)) {
      throw new Error(`Invalid RIFF/WEBP output buffer for '${entry.id}'`);
    }

    fs.mkdirSync(path.dirname(entry.absTargetPath), { recursive: true });
    fs.writeFileSync(entry.absTargetPath, outBuf);
    writtenFiles += 1;

    const sha256Prefix = crypto.createHash('sha256').update(outBuf).digest('hex').slice(0, 12);
    manifestItems.push({
      id: entry.id,
      kind: entry.kind,
      emoji_key: entry.emojiKey,
      target_rel_path: entry.targetRelPath,
      bytes: outBuf.length,
      sha256_prefix: sha256Prefix,
    });

    if (uploadVaultEmojis && entry.emojiKey) {
      const payload = await buildDiscordEmojiUploadPayload({ normalizedBuffer: outBuf });
      emojiBatch.push({
        emoji_key: entry.emojiKey,
        emoji_api_name: entry.emojiKey,
        payload,
      });
    }
  }

  const manifestPath = path.join(projectRoot, 'assets', 'realm', 'realm_assets_manifest.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify({
      version: '2.8',
      codename: 'Vạn Giới Chinh Đồ',
      generated_at: new Date().toISOString(),
      total: manifestItems.length,
      sprite_count: plan.spriteCount,
      topdown_tile_count: plan.topDownTileCount,
      items: manifestItems,
    }, null, 2)}\n`,
    'utf8',
  );

  let emojiUploadResult = null;
  if (uploadVaultEmojis && emojiBatch.length > 0) {
    emojiUploadResult = await uploadVaultEmojisViaBotGhostCdp(emojiBatch, {
      customEmojisPath: plan.customEmojisPath,
      forceReplace,
    });
  }

  const out = {
    ...baseSummary,
    writtenFiles,
    manifestPath,
    emojiUploadResult,
  };
  if (!silent) {
    console.log('[ingest_v2_8_realm_assets]', JSON.stringify(out, null, 2));
  }
  return out;
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? argPath.toLowerCase() === __filename.toLowerCase()
    : argPath === __filename;
})();

if (isCli) {
  ingestV28RealmAssets(process.argv.slice(2)).catch((err) => {
    console.error('[ingest_v2_8_realm_assets] FATAL:', err?.message || err);
    process.exit(1);
  });
}
