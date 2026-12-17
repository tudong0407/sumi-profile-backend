/**
 * scripts/cleanup_v3_0_emoji_slots.mjs
 * SuMi Ver 3.0 (Task 1) — Discord Application & 12-Vault Emoji Cleanup Tool
 *
 * Frees up to +363 Discord emoji slots (+39 Level 1 + +324 Level 2 -> 740 total free slots across
 * Application Emojis + Emoji Vault #1..#12) with strict active-code protection and mandatory
 * pre-delete full backup (`tmp/emoji_v30_pre_cleanup_backup.json`).
 *
 * Levels:
 *   --level=1 : 39 dead/orphan/retired emojis
 *               - 22 orphans/duplicates (13 duplicate `*_hon_nguyen` full-body pet splashes where `*_hn` exists,
 *                 1 superseded duplicate `thutrieu_hodao` 1580501688220127323, 1 unused `dp_linh_trieu`,
 *                 7 unused App orphans: kawaii_UwU, kawaii_kawaiiTwinkleStar, su_tower_reset,
 *                 ui_nav_first, ui_nav_prev, ui_nav_last, upgrade_star_burst)
 *               - 17 retired minigames (/blackjack: 8, /slots: 7, /crash: 2 — strictly EXCLUDING crash_fly!)
 *   --level=2 : 324 Cứu Cực signature relic `_s1` & `_s2` emojis (162 relics × 2 stages), verified 1:1
 *               against live `_s3` counterparts on Discord. NEVER deletes `_s3` emojis and NEVER alters
 *               Canvas / R2 / Wiki `.webp` stage asset paths!
 *   --level=all : Level 1 + Level 2 combined (default).
 *
 * Usage:
 *   node scripts/cleanup_v3_0_emoji_slots.mjs --level=1 --dry-run
 *   node scripts/cleanup_v3_0_emoji_slots.mjs --level=1 --apply
 *   node scripts/cleanup_v3_0_emoji_slots.mjs --level=2 --dry-run
 *   node scripts/cleanup_v3_0_emoji_slots.mjs --level=2 --apply
 *   node scripts/cleanup_v3_0_emoji_slots.mjs --level=all --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

if (!globalThis.WebSocket) {
  globalThis.WebSocket = WebSocket;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKTREE_ROOT = path.resolve(__dirname, '..');
const CUSTOM_EMOJIS_PATH = path.join(WORKTREE_ROOT, 'src', 'config', 'custom_emojis.json');
const ENV_PATH = path.join(WORKTREE_ROOT, '.env');
const DEFAULT_BACKUP_PATH = path.join(WORKTREE_ROOT, 'tmp', 'emoji_v30_pre_cleanup_backup.json');

export const APP_ID = '916469360401453067';
export const DISCORD_APP_EMOJI_LIMIT = 2000;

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

export const EMOJI_VAULT_GUILD_IDS = Object.freeze(EMOJI_VAULT_GUILDS.map((g) => g.id));

export const PROTECTED_EMOJI_KEYS = Object.freeze([
  'crash_fly',
  'coin_heads',
  'coin_tails',
  'coin_spin',
  'ui_nav_next',
  'linh_nguyen_hon_nguyen',
]);

const PROTECTED_KEY_SET = new Set(PROTECTED_EMOJI_KEYS);
const EXTRA_ACTIVE_PROTECTED_KEYS = new Set(['ui_mute_voice']);
const ACTIVE_THUTRIEU_HODAO_ID = '1580508485957853286';
const SUPERSEDED_THUTRIEU_HODAO_ID = '1580501688220127323';

export const LEVEL1_DUPLICATE_HON_NGUYEN_KEYS = Object.freeze([
  'ngoc_ho_tien_co_hon_nguyen',
  'huyen_ung_nu_de_hon_nguyen',
  'bich_loc_thanh_nu_hon_nguyen',
  'xich_long_nu_vuong_hon_nguyen',
  'ngan_lang_vuong_co_hon_nguyen',
  'han_suong_elf_hon_nguyen',
  'tram_nguyet_elf_hon_nguyen',
  'tinh_hai_elf_hon_nguyen',
  'thanh_linh_angel_hon_nguyen',
  'loi_phat_angel_hon_nguyen',
  'doa_lac_angel_hon_nguyen',
  'thanh_thu_angel_hon_nguyen',
  'tinh_khong_angel_hon_nguyen',
]);

export const LEVEL1_APP_ORPHAN_KEYS = Object.freeze([
  'kawaii_UwU',
  'kawaii_kawaiiTwinkleStar',
  'su_tower_reset',
  'ui_nav_first',
  'ui_nav_prev',
  'ui_nav_last',
  'upgrade_star_burst',
]);

export const LEVEL1_VAULT_ORPHAN_KEYS = Object.freeze([
  'dp_linh_trieu',
]);

export const LEVEL1_RETIRED_BLACKJACK_KEYS = Object.freeze([
  'card_back',
  'card_bust',
  'card_win',
  'card_deal',
  'ui_suit_spade',
  'ui_suit_heart',
  'ui_suit_diamond',
  'ui_suit_club',
]);

export const LEVEL1_RETIRED_SLOTS_KEYS = Object.freeze([
  'slot_fox',
  'slot_jade',
  'slot_lotus',
  'slot_pill',
  'slot_scroll',
  'slot_sword',
  'slot_spin',
]);

export const LEVEL1_RETIRED_CRASH_KEYS = Object.freeze([
  'crash_cashout',
  'crash_boom',
]);

export const LEVEL1_DEAD_CUSTOM_KEYS = Object.freeze([
  ...LEVEL1_DUPLICATE_HON_NGUYEN_KEYS,
  ...LEVEL1_VAULT_ORPHAN_KEYS,
  ...LEVEL1_APP_ORPHAN_KEYS,
  ...LEVEL1_RETIRED_BLACKJACK_KEYS,
  ...LEVEL1_RETIRED_SLOTS_KEYS,
  ...LEVEL1_RETIRED_CRASH_KEYS,
]);

const LEVEL1_KEY_CATEGORY = new Map([
  ...LEVEL1_DUPLICATE_HON_NGUYEN_KEYS.map((k) => [k, 'l1_orphan_duplicate_hon_nguyen']),
  ...LEVEL1_VAULT_ORPHAN_KEYS.map((k) => [k, 'l1_orphan_vault_unused']),
  ...LEVEL1_APP_ORPHAN_KEYS.map((k) => [k, 'l1_orphan_app_unused']),
  ...LEVEL1_RETIRED_BLACKJACK_KEYS.map((k) => [k, 'l1_retired_blackjack']),
  ...LEVEL1_RETIRED_SLOTS_KEYS.map((k) => [k, 'l1_retired_slots']),
  ...LEVEL1_RETIRED_CRASH_KEYS.map((k) => [k, 'l1_retired_crash']),
]);

const SIG_S1_S2_LIVE_NAME_RE = /^(?:sig_(?:weapon|gem|soul)_|s[wgs]_)[a-z0-9_]+_s[12]$/;
const SIG_S3_LIVE_NAME_RE = /^(?:sig_(?:weapon|gem|soul)_|s[wgs]_)[a-z0-9_]+_s3$/;

const DELETE_PACE_MS = 1200;
const FETCH_TIMEOUT_MS = 25000;
const MAX_RETRIES = 5;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isProtectedEmojiKey(name) {
  if (!name || typeof name !== 'string') return false;
  const clean = name.trim();
  if (!clean) return false;
  if (PROTECTED_KEY_SET.has(clean)) return true;
  if (EXTRA_ACTIVE_PROTECTED_KEYS.has(clean)) return true;
  if (clean.startsWith('coin_')) return true;
  if (clean.startsWith('vein_mine_')) return true;
  return false;
}

export function parseCleanupCliArgs(argv = []) {
  let level = 'all';
  let dryRun = true;
  let apply = false;
  let syncJson = false;
  let backupPath = DEFAULT_BACKUP_PATH;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || '').trim();
    if (arg === '--apply') {
      apply = true;
      dryRun = false;
    } else if (arg === '--dry-run') {
      dryRun = true;
      apply = false;
    } else if (arg === '--sync-json') {
      syncJson = true;
    } else if (arg.startsWith('--level=')) {
      const val = arg.slice('--level='.length).trim().toLowerCase();
      if (!['1', '2', 'all'].includes(val)) {
        throw new Error(`Invalid --level="${val}". Expected 1, 2, or all.`);
      }
      level = val;
    } else if (arg === '--level' && argv[i + 1]) {
      const val = String(argv[++i]).trim().toLowerCase();
      if (!['1', '2', 'all'].includes(val)) {
        throw new Error(`Invalid --level="${val}". Expected 1, 2, or all.`);
      }
      level = val;
    } else if (arg.startsWith('--backup=')) {
      backupPath = path.resolve(arg.slice('--backup='.length));
    }
  }

  return { level, dryRun, apply, syncJson, backupPath };
}

/**
 * Pure helper: computes exact Level 1 & Level 2 deletion plans and free-slot projections
 * from live Application + 12-Vault emoji lists.
 */
export function computeCleanupPlan({
  appEmojis = [],
  vaultEmojisByGuild = {},
  level = 'all',
  vaultGuilds = EMOJI_VAULT_GUILDS,
} = {}) {
  const normalizedApp = (Array.isArray(appEmojis) ? appEmojis : []).map((e) => ({
    id: String(e.id),
    name: String(e.name || ''),
    animated: Boolean(e.animated),
    pool: 'APPLICATION',
    guild_id: null,
    guild_name: `Application (${APP_ID})`,
  }));

  const normalizedVaults = [];
  const perVaultBefore = [];
  for (const g of vaultGuilds) {
    const list = Array.isArray(vaultEmojisByGuild[g.id]) ? vaultEmojisByGuild[g.id] : [];
    const staticUsed = list.filter((e) => !e.animated).length;
    const animatedUsed = list.filter((e) => Boolean(e.animated)).length;
    perVaultBefore.push({
      order: g.order,
      id: g.id,
      name: g.name,
      staticLimit: g.staticLimit,
      animatedLimit: g.animatedLimit,
      staticUsed,
      animatedUsed,
      staticFree: Math.max(0, g.staticLimit - staticUsed),
      animatedFree: Math.max(0, g.animatedLimit - animatedUsed),
    });
    for (const e of list) {
      normalizedVaults.push({
        id: String(e.id),
        name: String(e.name || ''),
        animated: Boolean(e.animated),
        pool: 'VAULT',
        guild_id: g.id,
        guild_name: g.name,
      });
    }
  }

  const allLive = [...normalizedApp, ...normalizedVaults];

  // Index live *_hn and *_s3 counterparts so every deletion is provably backed by its successor!
  const liveByName = new Map();
  const liveS3ByName = new Map();
  const liveS3IdSet = new Set();
  for (const e of allLive) {
    if (!liveByName.has(e.name)) liveByName.set(e.name, []);
    liveByName.get(e.name).push(e);
    if (SIG_S3_LIVE_NAME_RE.test(e.name)) {
      liveS3ByName.set(e.name, e);
      liveS3IdSet.add(e.id);
    }
  }

  const level1 = [];
  const level2 = [];
  const skippedGuards = [];

  for (const e of allLive) {
    // Hard guard: never touch protected keys or active thutrieu_hodao ID
    if (isProtectedEmojiKey(e.name) || e.id === ACTIVE_THUTRIEU_HODAO_ID) {
      continue;
    }

    // Level 1a: Superseded duplicate thutrieu_hodao (strictly matched by exact old ID 1580501688220127323)
    if (e.name === 'thutrieu_hodao' && e.id === SUPERSEDED_THUTRIEU_HODAO_ID) {
      const hasActiveSuccessor = (liveByName.get('thutrieu_hodao') || []).some(
        (other) => other.id === ACTIVE_THUTRIEU_HODAO_ID,
      );
      if (hasActiveSuccessor) {
        level1.push({ ...e, level: 1, category: 'l1_orphan_superseded_duplicate' });
      } else {
        skippedGuards.push({ ...e, reason: 'missing_active_thutrieu_hodao_successor' });
      }
      continue;
    }

    // Level 1b: Explicit 38 dead/orphan/retired entries
    const l1Category = LEVEL1_KEY_CATEGORY.get(e.name);
    if (l1Category) {
      if (l1Category === 'l1_orphan_duplicate_hon_nguyen') {
        const hnMedallionName = `${e.name.slice(0, -'_hon_nguyen'.length)}_hn`;
        if (!liveByName.has(hnMedallionName)) {
          skippedGuards.push({ ...e, reason: `missing_medallion_successor:${hnMedallionName}` });
          continue;
        }
      }
      level1.push({ ...e, level: 1, category: l1Category });
      continue;
    }

    // Level 2: Cứu Cực sig_*_s1 / sig_*_s2 (and truncated s[wgs]_*_s1 / _s2) with verified live _s3
    if (SIG_S1_S2_LIVE_NAME_RE.test(e.name) && !liveS3IdSet.has(e.id)) {
      const s3Name = e.name.replace(/_s[12]$/, '_s3');
      const s3Target = liveS3ByName.get(s3Name);
      if (s3Target) {
        level2.push({
          ...e,
          level: 2,
          category: e.name.endsWith('_s1') ? 'l2_signature_stage1_collapse' : 'l2_signature_stage2_collapse',
          s3_target_id: s3Target.id,
          s3_target_name: s3Target.name,
        });
      } else {
        skippedGuards.push({ ...e, reason: `missing_live_s3_counterpart:${s3Name}` });
      }
    }
  }

  const candidates =
    level === '1' ? level1 : level === '2' ? level2 : [...level1, ...level2];

  // Projection stats (both selected-level projection and full L1+L2 combined projection)
  const currentAppUsed = normalizedApp.length;
  const currentAppFree = Math.max(0, DISCORD_APP_EMOJI_LIMIT - currentAppUsed);
  const currentVaultStaticCap = perVaultBefore.reduce((s, g) => s + g.staticLimit, 0);
  const currentVaultStaticUsed = perVaultBefore.reduce((s, g) => s + g.staticUsed, 0);
  const currentVaultStaticFree = perVaultBefore.reduce((s, g) => s + g.staticFree, 0);
  const currentTotalFree = currentAppFree + currentVaultStaticFree;

  const countFreed = (items) => {
    let appFreed = 0;
    let vaultStaticFreed = 0;
    let vaultAnimatedFreed = 0;
    const byGuildFreed = {};
    for (const it of items) {
      if (it.pool === 'APPLICATION') {
        appFreed += 1;
      } else if (it.animated) {
        vaultAnimatedFreed += 1;
      } else {
        vaultStaticFreed += 1;
        byGuildFreed[it.guild_id] = (byGuildFreed[it.guild_id] || 0) + 1;
      }
    }
    return { appFreed, vaultStaticFreed, vaultAnimatedFreed, byGuildFreed };
  };

  const selFreed = countFreed(candidates);
  const combinedFreed = countFreed([...level1, ...level2]);

  const perVaultProjected = perVaultBefore.map((g) => {
    const freedStatic = combinedFreed.byGuildFreed[g.id] || 0;
    return {
      ...g,
      freedStatic,
      projectedStaticUsed: Math.max(0, g.staticUsed - freedStatic),
      projectedStaticFree: Math.min(g.staticLimit, g.staticFree + freedStatic),
    };
  });

  return {
    level,
    level1,
    level2,
    candidates,
    skippedGuards,
    perVaultBefore,
    perVaultProjected,
    projection: {
      currentAppUsed,
      currentAppFree,
      currentVaultStaticUsed,
      currentVaultStaticCap,
      currentVaultStaticFree,
      currentTotalFree,
      selectedFreedApp: selFreed.appFreed,
      selectedFreedVaultStatic: selFreed.vaultStaticFreed,
      selectedFreedTotal: selFreed.appFreed + selFreed.vaultStaticFreed,
      selectedProjectedAppFree: currentAppFree + selFreed.appFreed,
      selectedProjectedVaultStaticFree: currentVaultStaticFree + selFreed.vaultStaticFreed,
      selectedProjectedTotalFree: currentTotalFree + selFreed.appFreed + selFreed.vaultStaticFreed,
      projectedAppFreeSlots: currentAppFree + combinedFreed.appFreed,
      projectedVaultStaticFreeSlots: currentVaultStaticFree + combinedFreed.vaultStaticFreed,
      projectedTotalFreeSlots: currentTotalFree + combinedFreed.appFreed + combinedFreed.vaultStaticFreed,
    },
  };
}

/**
 * Pure helper: removes deleted Level-1 keys from a custom_emojis map while strictly
 * refusing to delete any protected key or active thutrieu_hodao.
 */
export function removeDeletedLevel1KeysFromMap(customEmojis, keysToRemove = LEVEL1_DEAD_CUSTOM_KEYS) {
  const next = { ...customEmojis };
  const removed = [];
  const blockedProtected = [];
  for (const key of keysToRemove) {
    if (!Object.hasOwn(next, key)) continue;
    if (isProtectedEmojiKey(key) || key === 'thutrieu_hodao') {
      blockedProtected.push(key);
      continue;
    }
    delete next[key];
    removed.push(key);
  }
  return { map: next, removed, blockedProtected };
}

/**
 * Pure helper: remaps all Cứu Cực sig_*_s1, sig_*_s2, bare sig_*, and truncated s[wgs]_*_s1/_s2
 * entries in custom_emojis.json to the exact live `_s3` counterpart record.
 */
export function remapSignatureEmojisInMap(customEmojis) {
  const next = {};
  for (const [k, v] of Object.entries(customEmojis)) {
    next[k] = v && typeof v === 'object' ? { ...v } : v;
  }

  let remappedS1 = 0;
  let remappedS2 = 0;
  let remappedBare = 0;
  let remappedTruncated = 0;
  const missingS3 = [];

  for (const key of Object.keys(next)) {
    if (/^sig_(?:weapon|gem|soul)_.+_s1$/.test(key)) {
      const s3Key = key.replace(/_s1$/, '_s3');
      if (!next[s3Key]) {
        missingS3.push(key);
        continue;
      }
      next[key] = { ...next[s3Key] };
      remappedS1 += 1;
    } else if (/^sig_(?:weapon|gem|soul)_.+_s2$/.test(key)) {
      const s3Key = key.replace(/_s2$/, '_s3');
      if (!next[s3Key]) {
        missingS3.push(key);
        continue;
      }
      next[key] = { ...next[s3Key] };
      remappedS2 += 1;
    } else if (/^sig_(?:weapon|gem|soul)_.+$/.test(key) && !/_s3$/.test(key)) {
      const s3Key = `${key}_s3`;
      if (!next[s3Key]) {
        missingS3.push(key);
        continue;
      }
      next[key] = { ...next[s3Key] };
      remappedBare += 1;
    } else if (/^s[wgs]_.+_s[12]$/.test(key)) {
      const s3Key = key.replace(/_s[12]$/, '_s3');
      if (!next[s3Key]) {
        missingS3.push(key);
        continue;
      }
      next[key] = { ...next[s3Key] };
      remappedTruncated += 1;
    }
  }

  return {
    map: next,
    stats: {
      remappedS1,
      remappedS2,
      remappedBare,
      remappedTruncated,
      totalRemapped: remappedS1 + remappedS2 + remappedBare + remappedTruncated,
      missingS3,
    },
  };
}

const RETIRED_MINIGAME_CONST_NAMES = new Set(['SLOT_SYMBOLS', 'SUITS']);
const RETIRED_MINIGAME_FN_NAMES = new Set([
  'evaluateSlotsOutcome',
  'playSlots',
  'createBlackjackDeck',
  'handValue',
  'formatCardToken',
  'formatHand',
  'drawBiasedCard',
  'resolveDealerDraw',
  'settleBlackjackOutcome',
  'buildBlackjackEmbed',
  'parseCrashAutoCashoutInput',
  'startBlackjack',
  'blackjackAction',
  'sampleMaxSurvivableStepIndex',
  'buildCrashEmbed',
  'crashGame',
]);

function findBalancedBlockEnd(src, openIdx, openChar, closeChar) {
  let depth = 0;
  let state = 'code'; // 'code' | 'single' | 'double' | 'template' | 'line_comment' | 'block_comment'
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];

    if (state === 'line_comment') {
      if (ch === '\n') state = 'code';
      continue;
    }
    if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (
        (state === 'single' && ch === "'") ||
        (state === 'double' && ch === '"') ||
        (state === 'template' && ch === '`')
      ) {
        state = 'code';
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      state = 'line_comment';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      state = 'block_comment';
      i += 1;
      continue;
    }
    if (ch === "'") {
      state = 'single';
      continue;
    }
    if (ch === '"') {
      state = 'double';
      continue;
    }
    if (ch === '`') {
      state = 'template';
      continue;
    }

    if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return src.length;
}

/**
 * Structurally removes ONLY retired /slots, /blackjack, and /crash declarations & functions
 * from src/services/minigameService.js using balanced JS block boundaries (no line-number slicing).
 */
export function stripRetiredMinigameBlocks(sourceText) {
  const src = String(sourceText || '');
  const ranges = [];

  // 1. Retired top-level array constants (SLOT_SYMBOLS, SUITS)
  const constRe = /^[ \t]*(?:export[ \t]+)?const[ \t]+([A-Za-z0-9_]+)[ \t]*=[ \t]*\[/gm;
  for (const m of src.matchAll(constRe)) {
    if (!RETIRED_MINIGAME_CONST_NAMES.has(m[1])) continue;
    const openBracketIdx = m.index + m[0].length - 1;
    let endIdx = findBalancedBlockEnd(src, openBracketIdx, '[', ']');
    if (src[endIdx] === ';') endIdx += 1;
    ranges.push([m.index, endIdx]);
  }

  // 2. Retired slots/blackjack/crash function declarations
  const fnRe = /^[ \t]*(?:export[ \t]+)?(?:async[ \t]+)?function[ \t]+([A-Za-z0-9_]+)[ \t]*\(/gm;
  for (const m of src.matchAll(fnRe)) {
    if (!RETIRED_MINIGAME_FN_NAMES.has(m[1])) continue;
    const openParenIdx = m.index + m[0].length - 1;
    const afterParamsIdx = findBalancedBlockEnd(src, openParenIdx, '(', ')');
    const openBraceIdx = src.indexOf('{', afterParamsIdx);
    if (openBraceIdx === -1) continue;
    const endIdx = findBalancedBlockEnd(src, openBraceIdx, '{', '}');
    ranges.push([m.index, endIdx]);
  }

  if (ranges.length === 0) return src;
  ranges.sort((a, b) => a[0] - b[0]);

  // Merge any overlapping ranges and splice out
  const merged = [ranges[0]];
  for (let i = 1; i < ranges.length; i += 1) {
    const prev = merged[merged.length - 1];
    if (ranges[i][0] <= prev[1]) {
      prev[1] = Math.max(prev[1], ranges[i][1]);
    } else {
      merged.push(ranges[i]);
    }
  }

  let out = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    out += src.slice(cursor, start);
    cursor = end;
  }
  out += src.slice(cursor);
  return out;
}

/**
 * Scans active runtime source files in `src/` (excluding only static historical prompt/fallback
 * metadata registries and structurally-stripped retired slots/blackjack/crash blocks in
 * `minigameService.js`) to prove 0 active references before Level-1 deletion.
 */
export function scanActiveSrcRefsForCandidates(candidates, { repoRoot = WORKTREE_ROOT } = {}) {
  const walkJs = (dir, out = []) => {
    if (!fs.existsSync(dir)) return out;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (['node_modules', '.git'].includes(ent.name)) continue;
        walkJs(full, out);
      } else if (full.endsWith('.js') || full.endsWith('.mjs')) {
        out.push(full);
      }
    }
    return out;
  };

  // Static metadata/fallback files that define historical catalogs/fallbacks rather than live calls
  const IGNORED_REL_FILES = new Set([
    'src/config/emojiHelper.js',
    'src/data/v13ExpansionCatalog.js',
    'src/data/v15AssetsCatalog.js',
    'src/data/v26DongPhuCatalog.js',
    'src/data/v27ExpansionCatalog.js',
  ]);

  const files = walkJs(path.join(repoRoot, 'src'));
  const hitsByCandidate = new Map();

  for (const file of files) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
    if (IGNORED_REL_FILES.has(rel)) continue;
    let content = fs.readFileSync(file, 'utf8');

    if (rel === 'src/services/minigameService.js') {
      content = stripRetiredMinigameBlocks(content);
    }

    // Strip file paths (.webp/.png/.gif/.jpg) and URL path segments so image paths aren't confused with emoji keys
    const sanitized = content
      .replace(/[a-zA-Z0-9_./-]+\.(?:webp|png|gif|jpg|jpeg)/gi, '__ASSET__')
      .replace(/\/(?:thutrieu_|dp_troc_khi|dp_linh_trieu)[a-z0-9_]*/gi, '__PATH__');

    for (const cand of candidates) {
      if (cand.level !== 1) continue;
      // For superseded duplicate thutrieu_hodao, only check its old snowflake ID (the active key uses a different ID)
      const checkName = cand.name !== 'thutrieu_hodao';
      const idHit = sanitized.includes(cand.id);
      const nameHit = checkName && new RegExp(`\\b${cand.name}\\b`).test(sanitized);
      if (idHit || nameHit) {
        const key = `${cand.name}:${cand.id}`;
        if (!hitsByCandidate.has(key)) hitsByCandidate.set(key, []);
        hitsByCandidate.get(key).push(rel);
      }
    }
  }

  return Object.fromEntries(hitsByCandidate.entries());
}

// =============================================================================
// Discord Transport (Direct Bot Token OR BotGhost Dashboard CDP Cookie Proxy)
// =============================================================================

function loadDotEnvSafe() {
  if (!fs.existsSync(ENV_PATH)) return {};
  const out = {};
  for (const raw of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (k) out[k] = v;
  }
  return out;
}

function resolveDirectBotToken() {
  const envFile = loadDotEnvSafe();
  return (
    process.env.DISCORD_BOT_TOKEN ||
    process.env.DISCORD_TOKEN ||
    process.env.BOT_TOKEN ||
    envFile.DISCORD_BOT_TOKEN ||
    envFile.DISCORD_TOKEN ||
    envFile.BOT_TOKEN ||
    ''
  ).trim();
}

export function parseRetryAfterSec(headerVal, bodyVal, fallbackSec = 1.5) {
  const candidates = [fallbackSec];
  const parsedHeader = Number(headerVal);
  if (Number.isFinite(parsedHeader) && parsedHeader > 0) candidates.push(parsedHeader);
  const parsedBody = Number(bodyVal);
  if (Number.isFinite(parsedBody) && parsedBody > 0) candidates.push(parsedBody);
  return Math.max(...candidates);
}

/**
 * Pure fail-closed evaluator for BotGhost `/api/dashboard/test_api_action` proxy responses.
 * Strictly requires a finite upstream Discord `api_data.status` so HTTP 200 HTML login redirects
 * or malformed proxy payloads can NEVER be mistaken for a successful DELETE or GET.
 */
export function evaluateBotGhostProxyResponse({
  method,
  apiPath,
  httpStatus,
  payload,
  retryAfterHeader = null,
  allow404 = false,
}) {
  const rawApiStatus = payload?.api_data?.status;
  const apiStatus =
    rawApiStatus !== null && rawApiStatus !== undefined && Number.isFinite(Number(rawApiStatus))
      ? Number(rawApiStatus)
      : null;
  const response = payload?.api_data?.response ?? null;

  if (apiStatus === 429 || httpStatus === 429) {
    const waitSec = parseRetryAfterSec(retryAfterHeader, response?.retry_after, 1.5);
    return {
      action: 'retry_429',
      waitMs: Math.ceil((waitSec + 0.5) * 1000),
      error: new Error(`Discord 429 on ${method} ${apiPath}`),
    };
  }

  // Fail-closed whenever upstream Discord api_data.status is absent (e.g. non-JSON/HTML/empty body)
  if (apiStatus === null) {
    const err = new Error(
      `Missing api_data.status from BotGhost proxy on ${method} ${apiPath} (http=${httpStatus})`,
    );
    if (httpStatus >= 400 && httpStatus < 500) {
      return { action: 'fail', error: err };
    }
    return { action: 'retry_transient', error: err };
  }

  if (allow404 && apiStatus === 404) {
    return { action: 'ok', status: 404, data: null };
  }

  if (method === 'DELETE' && (apiStatus === 204 || apiStatus === 200)) {
    return { action: 'ok', status: apiStatus, data: response };
  }

  if (method === 'GET' && (response === null || response === undefined)) {
    return {
      action: 'retry_transient',
      error: new Error(`Transient empty GET proxy response on ${apiPath} (http=${httpStatus}, api=${apiStatus})`),
    };
  }

  if (httpStatus >= 500 || apiStatus >= 500) {
    return {
      action: 'retry_transient',
      error: new Error(`Proxy/Discord 5xx on ${method} ${apiPath} (http=${httpStatus}, api=${apiStatus})`),
    };
  }

  if (httpStatus >= 400 || apiStatus >= 400) {
    return {
      action: 'fail',
      error: new Error(
        `Discord proxy error on ${method} ${apiPath}: http=${httpStatus} api=${apiStatus} resp=${JSON.stringify(response)}`,
      ),
    };
  }

  if (apiStatus >= 200 && apiStatus < 300) {
    return { action: 'ok', status: apiStatus, data: response };
  }

  return {
    action: 'fail',
    error: new Error(`Unexpected upstream api_data.status=${apiStatus} on ${method} ${apiPath} (http=${httpStatus})`),
  };
}

export function createBotGhostProxyClient({
  cookieHeader,
  userAgent = 'Mozilla/5.0',
  fetchImpl = fetch,
  sleepImpl = sleep,
  maxRetries = MAX_RETRIES,
}) {
  const request = async (method, apiPath, { allow404 = false } = {}) => {
    const payload = JSON.stringify({
      bot_id: APP_ID,
      request_options: {
        method,
        url: `https://discord.com/api/v10${apiPath}`,
        headers: [{ key: 'Authorization', value: 'Bot {TOKEN_SECRET}' }],
        params: [],
        body: [],
        options: {
          excludeEmptyFields: true,
          replaceHeaders: true,
          failOnError: false,
        },
      },
    });

    let lastErr = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const r = await fetchImpl('https://dashboard.botghost.com/api/dashboard/test_api_action', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookieHeader,
            Origin: 'https://dashboard.botghost.com',
            Referer: 'https://dashboard.botghost.com/dashboard/customcommands',
            'User-Agent': userAgent,
          },
          body: payload,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        const j = await r.json().catch(() => ({}));
        const verdict = evaluateBotGhostProxyResponse({
          method,
          apiPath,
          httpStatus: r.status,
          payload: j,
          retryAfterHeader: r.headers?.get ? r.headers.get('retry-after') : null,
          allow404,
        });

        if (verdict.action === 'ok') {
          return { status: verdict.status, data: verdict.data };
        }
        if (verdict.action === 'retry_429') {
          console.log(`  [429] Rate limited on ${method} ${apiPath}; waiting ${verdict.waitMs}ms...`);
          if (attempt < maxRetries) {
            await sleepImpl(verdict.waitMs);
            continue;
          }
          throw new Error(`Discord 429 exhausted retries on ${method} ${apiPath}`);
        }
        if (verdict.action === 'retry_transient') {
          lastErr = verdict.error;
          if (attempt < maxRetries) {
            await sleepImpl(1500 * (attempt + 1));
            continue;
          }
          throw lastErr;
        }
        throw verdict.error;
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(String(err?.message || err));
        if (transient && attempt < maxRetries) {
          await sleepImpl(1500);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries on ${method} ${apiPath}`);
  };

  return {
    name: 'botghost_cdp_cookie_proxy',
    async listAppEmojis() {
      const res = await request('GET', `/applications/${APP_ID}/emojis`);
      const items = res?.data?.items;
      if (!Array.isArray(items)) throw new Error('Unexpected GET /applications/emojis response');
      return items;
    },
    async listGuildEmojis(guildId) {
      const res = await request('GET', `/guilds/${guildId}/emojis`);
      if (!Array.isArray(res?.data)) throw new Error(`Unexpected GET /guilds/${guildId}/emojis response`);
      return res.data;
    },
    async deleteAppEmoji(emojiId) {
      return request('DELETE', `/applications/${APP_ID}/emojis/${emojiId}`, { allow404: true });
    },
    async deleteGuildEmoji(guildId, emojiId) {
      return request('DELETE', `/guilds/${guildId}/emojis/${emojiId}`, { allow404: true });
    },
    async close() {},
  };
}

async function createDirectDiscordTransport(token) {
  const request = async (method, apiPath, { allow404 = false } = {}) => {
    const url = `https://discord.com/api/v10${apiPath}`;
    let lastErr = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bot ${token}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (res.status === 429) {
          const data = await res.json().catch(() => ({}));
          const waitSec = parseRetryAfterSec(res.headers.get('retry-after'), data?.retry_after, 1.5);
          const waitMs = Math.ceil((waitSec + 0.5) * 1000);
          console.log(`  [429] Rate limited on ${method} ${apiPath}; waiting ${waitMs}ms...`);
          if (attempt < MAX_RETRIES) {
            await sleep(waitMs);
            continue;
          }
          throw new Error(`Discord 429 exhausted retries on ${method} ${apiPath}`);
        }
        if (res.status === 204) return { status: 204, data: null };
        if (allow404 && res.status === 404) return { status: 404, data: null };
        const data = await res.json().catch(() => null);
        if (res.status >= 500 && attempt < MAX_RETRIES) {
          lastErr = new Error(`Discord HTTP ${res.status} on ${method} ${apiPath}`);
          await sleep(1500);
          continue;
        }
        if (!res.ok) {
          throw new Error(`Discord HTTP ${res.status} on ${method} ${apiPath}: ${JSON.stringify(data)}`);
        }
        return { status: res.status, data };
      } catch (err) {
        lastErr = err;
        const transient = /timeout|aborted|ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(String(err?.message || err));
        if (transient && attempt < MAX_RETRIES) {
          await sleep(1500);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error(`Exhausted retries on ${method} ${apiPath}`);
  };

  return {
    name: 'direct_discord_token',
    async listAppEmojis() {
      const res = await request('GET', `/applications/${APP_ID}/emojis`);
      const items = res?.data?.items;
      if (!Array.isArray(items)) throw new Error('Unexpected GET /applications/emojis response');
      return items;
    },
    async listGuildEmojis(guildId) {
      const res = await request('GET', `/guilds/${guildId}/emojis`);
      if (!Array.isArray(res?.data)) throw new Error(`Unexpected GET /guilds/${guildId}/emojis response`);
      return res.data;
    },
    async deleteAppEmoji(emojiId) {
      return request('DELETE', `/applications/${APP_ID}/emojis/${emojiId}`, { allow404: true });
    },
    async deleteGuildEmoji(guildId, emojiId) {
      return request('DELETE', `/guilds/${guildId}/emojis/${emojiId}`, { allow404: true });
    },
    async close() {},
  };
}

async function createBotGhostCdpProxyTransport() {
  const [verRes, tabsRes] = await Promise.all([
    fetch('http://127.0.0.1:9222/json/version', { signal: AbortSignal.timeout(5000) }),
    fetch('http://127.0.0.1:9222/json/list', { signal: AbortSignal.timeout(5000) }),
  ]);
  const ver = await verRes.json().catch(() => ({}));
  const tabs = await tabsRes.json();
  const bgTab = tabs.find((t) => t?.type === 'page' && String(t?.url || '').includes('botghost.com'));
  if (!bgTab?.webSocketDebuggerUrl) {
    throw new Error('BotGhost dashboard tab not found on Edge CDP 127.0.0.1:9222');
  }

  const ws = new WebSocket(bgTab.webSocketDebuggerUrl);
  let cookieRes;
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WS connect timeout')), 10000);
      ws.on('open', () => { clearTimeout(t); resolve(); });
      ws.on('error', (e) => { clearTimeout(t); reject(e); });
    });

    let seq = 1;
    const sendCdp = (method, params = {}, timeoutMs = 20000) => new Promise((resolve, reject) => {
      const id = seq++;
      const timer = setTimeout(() => {
        ws.off('message', onMsg);
        reject(new Error(`CDP ${method} timeout`));
      }, timeoutMs);
      const onMsg = (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.id === id) {
            clearTimeout(timer);
            ws.off('message', onMsg);
            if (msg.error) reject(new Error(JSON.stringify(msg.error)));
            else resolve(msg.result);
          }
        } catch {
          // Ignore unrelated frames
        }
      };
      ws.on('message', onMsg);
      ws.send(JSON.stringify({ id, method, params }));
    });

    cookieRes = await sendCdp('Network.getCookies', { urls: ['https://dashboard.botghost.com'] });
  } finally {
    try { ws.close(); } catch {}
  }

  const cookies = Array.isArray(cookieRes?.cookies) ? cookieRes.cookies : [];
  if (cookies.length === 0) {
    throw new Error('No BotGhost session cookies returned from Edge CDP');
  }
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const userAgent = String(ver?.['User-Agent'] || 'Mozilla/5.0');

  return createBotGhostProxyClient({ cookieHeader, userAgent });
}

export async function openDiscordTransport() {
  const token = resolveDirectBotToken();
  if (token) {
    return createDirectDiscordTransport(token);
  }
  return createBotGhostCdpProxyTransport();
}

export async function fetchLivePoolState(transport, vaultGuilds = EMOJI_VAULT_GUILDS) {
  const appEmojis = await transport.listAppEmojis();
  const vaultEmojisByGuild = {};
  for (const g of vaultGuilds) {
    await sleep(300);
    vaultEmojisByGuild[g.id] = await transport.listGuildEmojis(g.id);
  }
  return {
    fetchedAt: new Date().toISOString(),
    appId: APP_ID,
    appEmojis,
    vaultEmojisByGuild,
  };
}

export function writePreCleanupBackup(backupPath, liveState, meta = {}) {
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  const payload = {
    backedUpAt: new Date().toISOString(),
    appId: APP_ID,
    vaultGuilds: EMOJI_VAULT_GUILDS,
    meta,
    applicationEmojis: {
      total: liveState.appEmojis.length,
      items: liveState.appEmojis,
    },
    vaultEmojisByGuild: liveState.vaultEmojisByGuild,
  };
  // Preserve original pre-cleanup backup if it already exists; write timestamped sibling alongside
  if (fs.existsSync(backupPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const ext = path.extname(backupPath);
    const sibling = ext
      ? `${backupPath.slice(0, -ext.length)}_${meta.level || 'run'}_${stamp}${ext}`
      : `${backupPath}_${meta.level || 'run'}_${stamp}.json`;
    fs.writeFileSync(sibling, JSON.stringify(payload, null, 2), 'utf8');
    return { primaryPath: backupPath, writtenPath: sibling, preservedOriginal: true };
  }
  fs.writeFileSync(backupPath, JSON.stringify(payload, null, 2), 'utf8');
  return { primaryPath: backupPath, writtenPath: backupPath, preservedOriginal: false };
}

export async function runCleanupCli(
  argv = process.argv.slice(2),
  { customEmojisPath = CUSTOM_EMOJIS_PATH } = {},
) {
  const opts = parseCleanupCliArgs(argv);
  console.log(
    `[cleanup_v3_0_emoji_slots] mode=${opts.apply ? 'APPLY (LIVE DELETE)' : 'DRY-RUN'} | level=${opts.level} | vaults=${EMOJI_VAULT_GUILD_IDS.length}`,
  );

  const transport = await openDiscordTransport();
  console.log(`[cleanup_v3_0_emoji_slots] Discord transport: ${transport.name}`);

  try {
    const liveState = await fetchLivePoolState(transport, EMOJI_VAULT_GUILDS);
    const plan = computeCleanupPlan({
      appEmojis: liveState.appEmojis,
      vaultEmojisByGuild: liveState.vaultEmojisByGuild,
      level: opts.level,
      vaultGuilds: EMOJI_VAULT_GUILDS,
    });

    // Active source verification for Level-1 candidates
    const activeSrcHits = scanActiveSrcRefsForCandidates(plan.level1);
    const activeSrcHitKeys = Object.keys(activeSrcHits);

    console.log('\n=== LIVE POOL SUMMARY (BEFORE) ===');
    console.log(
      `  Application (${APP_ID}): ${plan.projection.currentAppUsed}/${DISCORD_APP_EMOJI_LIMIT} used (Free: ${plan.projection.currentAppFree})`,
    );
    for (const g of plan.perVaultBefore) {
      console.log(
        `  Vault #${String(g.order).padStart(2, '0')} [${g.name} | ${g.id}]: static ${g.staticUsed}/${g.staticLimit} (free ${g.staticFree}), anim ${g.animatedUsed}/${g.animatedLimit}`,
      );
    }
    console.log(
      `  Vault Static Total: ${plan.projection.currentVaultStaticUsed}/${plan.projection.currentVaultStaticCap} used (Free: ${plan.projection.currentVaultStaticFree})`,
    );
    console.log(`  Combined Current Free Slots (App + Vault Static): ${plan.projection.currentTotalFree}`);

    console.log('\n=== CLEANUP PLAN ===');
    console.log(`  Level 1 candidates (orphans/dups + retired minigames): ${plan.level1.length}`);
    console.log(`  Level 2 candidates (sig_*_s1/_s2 with live _s3):       ${plan.level2.length}`);
    console.log(`  Selected for this run (--level=${opts.level}):                  ${plan.candidates.length}`);
    console.log(`  Skipped by safety guards:                              ${plan.skippedGuards.length}`);
    console.log(`  Active src/ code references to Level-1 candidates:     ${activeSrcHitKeys.length}`);
    if (activeSrcHitKeys.length > 0) {
      console.log('  [BLOCKER] Active src/ hits:', JSON.stringify(activeSrcHits, null, 2));
    }

    console.log('\n=== FREE SLOT PROJECTION ===');
    console.log(
      `  After selected (--level=${opts.level}): ${plan.projection.selectedProjectedTotalFree} free (${plan.projection.selectedProjectedAppFree} App + ${plan.projection.selectedProjectedVaultStaticFree} Vault Static)`,
    );
    console.log(
      `  After full L1 + L2 combined: ${plan.projection.projectedTotalFreeSlots} free (${plan.projection.projectedAppFreeSlots} App + ${plan.projection.projectedVaultStaticFreeSlots} Vault Static)`,
    );

    if (!opts.apply) {
      console.log('\n[DRY-RUN] Zero emojis deleted on Discord and zero config files modified.');
      return { opts, plan, activeSrcHits, deleted: [], errors: [] };
    }

    if ((opts.level === '1' || opts.level === 'all') && activeSrcHitKeys.length > 0) {
      throw new Error(
        `Refusing to --apply Level 1: ${activeSrcHitKeys.length} candidate(s) still referenced in active src/: ${activeSrcHitKeys.join(', ')}`,
      );
    }

    // Hard double-check zero protected keys in candidates
    const leakedProtected = plan.candidates.filter(
      (c) => isProtectedEmojiKey(c.name) || c.id === ACTIVE_THUTRIEU_HODAO_ID || /_s3$/.test(c.name),
    );
    if (leakedProtected.length > 0) {
      throw new Error(`Safety invariant violated: protected or _s3 emoji in candidates: ${JSON.stringify(leakedProtected)}`);
    }

    // Mandatory backup BEFORE deleting a single emoji
    const backupInfo = writePreCleanupBackup(opts.backupPath, liveState, {
      level: opts.level,
      candidateCount: plan.candidates.length,
    });
    console.log(
      `\n[BACKUP] Saved full pre-cleanup Discord emoji backup -> ${backupInfo.writtenPath}${backupInfo.preservedOriginal ? ` (original preserved at ${backupInfo.primaryPath})` : ''}`,
    );

    const deleted = [];
    const errors = [];
    for (let i = 0; i < plan.candidates.length; i += 1) {
      const item = plan.candidates[i];
      if (i > 0) await sleep(DELETE_PACE_MS);
      try {
        const res =
          item.pool === 'APPLICATION'
            ? await transport.deleteAppEmoji(item.id)
            : await transport.deleteGuildEmoji(item.guild_id, item.id);
        deleted.push({ ...item, httpStatus: res.status });
        console.log(
          `  [${String(i + 1).padStart(3, ' ')}/${plan.candidates.length}] DELETED (${res.status}) [${item.pool === 'APPLICATION' ? 'APP' : item.guild_name}] ${item.name} (${item.id}) [${item.category}]`,
        );
      } catch (err) {
        errors.push({ ...item, error: err.message });
        console.error(
          `  [${String(i + 1).padStart(3, ' ')}/${plan.candidates.length}] FAILED [${item.pool === 'APPLICATION' ? 'APP' : item.guild_name}] ${item.name} (${item.id}): ${err.message}`,
        );
      }
    }

    // Re-fetch live pool state after deletions to verify exact new free slots
    await sleep(800);
    const postLiveState = await fetchLivePoolState(transport, EMOJI_VAULT_GUILDS);
    const postPlan = computeCleanupPlan({
      appEmojis: postLiveState.appEmojis,
      vaultEmojisByGuild: postLiveState.vaultEmojisByGuild,
      level: 'all',
      vaultGuilds: EMOJI_VAULT_GUILDS,
    });

    console.log('\n=== LIVE VERIFICATION AFTER APPLY ===');
    console.log(`  Deleted: ${deleted.length}/${plan.candidates.length} | Errors: ${errors.length}`);
    console.log(
      `  Live Free Now: ${postPlan.projection.currentTotalFree} (${postPlan.projection.currentAppFree} App + ${postPlan.projection.currentVaultStaticFree} Vault Static)`,
    );
    console.log(`  Remaining Level 1 on live Discord: ${postPlan.level1.length}`);
    console.log(`  Remaining Level 2 on live Discord: ${postPlan.level2.length}`);
    console.log(
      `  Projected Total Free After Remaining Cleanup: ${postPlan.projection.projectedTotalFreeSlots} (${postPlan.projection.projectedAppFreeSlots} App + ${postPlan.projection.projectedVaultStaticFreeSlots} Vault Static)`,
    );

    if (errors.length > 0) {
      throw new Error(`Completed with ${errors.length} deletion error(s); skipping --sync-json rewrite.`);
    }

    if (opts.syncJson && fs.existsSync(customEmojisPath)) {
      let currentMap = JSON.parse(fs.readFileSync(customEmojisPath, 'utf8'));
      if (opts.level === '1' || opts.level === 'all') {
        currentMap = removeDeletedLevel1KeysFromMap(currentMap).map;
      }
      if (opts.level === '2' || opts.level === 'all') {
        currentMap = remapSignatureEmojisInMap(currentMap).map;
      }
      fs.writeFileSync(customEmojisPath, `${JSON.stringify(currentMap, null, 2)}\n`, 'utf8');
      console.log(`[SYNC] Updated ${customEmojisPath}`);
    }

    return { opts, plan, postPlan, backupInfo, deleted, errors };
  } finally {
    await transport.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  runCleanupCli().catch((err) => {
    console.error('[cleanup_v3_0_emoji_slots] FATAL:', err?.message || err);
    process.exit(1);
  });
}
