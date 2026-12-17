import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'src', 'config', 'r2_manifest.json');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const WIKI_DATA_DIR = path.join(WIKI_DIR, 'data');
const CDN_BASE = 'https://cdn.thodong.com';
const WIKI_BASE = 'https://wiki.thodong.com';
const R2_BUCKET = 'sumi-static-assets';
const PAGES_PROJECT = 'sumi-wiki';

const MIME_BY_EXT = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.json': 'application/json',
};

export function diffManifestKeys(prevManifest = {}, nextManifest = {}) {
  const prevKeys = new Set(Object.keys(prevManifest || {}));
  const nextKeys = new Set(Object.keys(nextManifest || {}));
  const added = [];
  const changed = [];
  const removed = [];

  for (const k of nextKeys) {
    if (!prevKeys.has(k)) added.push(k);
    else if (prevManifest[k] !== nextManifest[k]) changed.push(k);
  }
  for (const k of prevKeys) {
    if (!nextKeys.has(k)) removed.push(k);
  }
  added.sort();
  changed.sort();
  removed.sort();
  return { added, changed, removed };
}

export const REQUIRED_WIKI_JSONS = [
  'meta_icons.json',
  'meta_v30.json',
  'phap_tuong.json',
  'pets.json',
  'equipment.json',
  'domains.json',
  'quanli_shops.json',
  'pets_tastes.json',
  'guides.json',
  'glossary.json',
  'commands.json',
  'roles_cosmetics.json',
  'changelogs.json',
  'fishing.json',
];

export const WIKI_HTML_ROUTES = ['/', '/meta/', '/guides/', '/glossary/', '/commands/', '/quanli/', '/cauca/', '/me/'];

function collectAllHttpUrls(val, out = []) {
  if (typeof val === 'string') {
    const matches = val.match(/https?:\/\/[^\s"'<>)]+/gi);
    if (matches) {
      for (const m of matches) {
        out.push(m.replace(/[.,;:!?]+$/, ''));
      }
    }
    return out;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectAllHttpUrls(item, out);
    return out;
  }
  if (val && typeof val === 'object') {
    for (const v of Object.values(val)) collectAllHttpUrls(v, out);
  }
  return out;
}

function isAssetOrCdnUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();
  if (host === 'wiki.thodong.com') return false;
  if (
    host === 'cdn.thodong.com'
    || host.endsWith('.r2.dev')
    || host.endsWith('.r2.cloudflarestorage.com')
    || host === 'sumi-profile-backend.onrender.com'
    || host === 'tuf.thodong.com'
    || host === 'legacy.thodong.com'
    || (host === 'api.thodong.com' && pathname.includes('/assets/'))
  ) {
    return true;
  }
  if (
    /^\/(?:assets|v1_9|v1_7_1_mini)\//.test(pathname)
    || /\.(?:webp|png|jpe?g|gif|svg|ttf|otf)$/.test(pathname)
  ) {
    return true;
  }
  return false;
}

const REALM_ASSETS_DIR = path.join(ROOT, 'assets', 'realm');
const REALM_IMAGE_EXTS = new Set(['.webp', '.png']);
const V2_REALM_KEY_RE = /^v2\/[a-f0-9]{8,64}\/(.+)$/i;

function walkRealmAssetImages(dir, out = []) {
  if (!dir || !fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walkRealmAssetImages(abs, out);
    else if (REALM_IMAGE_EXTS.has(path.extname(ent.name).toLowerCase())) out.push(abs);
  }
  return out;
}

export function verifyRealmAssetsManifestParity(
  r2Manifest = {},
  realmAssetsDir = REALM_ASSETS_DIR,
) {
  if (!realmAssetsDir || !fs.existsSync(realmAssetsDir)) {
    return { ok: true, checked: 0, missing: [], invalid: [] };
  }
  const files = walkRealmAssetImages(realmAssetsDir).sort();
  const missing = [];
  const invalid = [];

  for (const absPath of files) {
    const subRel = path.relative(realmAssetsDir, absPath).replace(/\\/g, '/');
    const relPath = `assets/realm/${subRel}`;
    if (!Object.hasOwn(r2Manifest || {}, relPath) || !r2Manifest[relPath]) {
      missing.push(relPath);
      continue;
    }
    const val = String(r2Manifest[relPath]).trim();
    const match = val.match(V2_REALM_KEY_RE);
    if (!match || match[1] !== relPath) {
      invalid.push(relPath);
    }
  }

  return {
    ok: missing.length === 0 && invalid.length === 0,
    checked: files.length,
    missing,
    invalid,
  };
}

export function verifyWikiManifestParity(r2Manifest = {}, wikiDataDir = WIKI_DATA_DIR) {
  const mismatches = [];
  if (!fs.existsSync(wikiDataDir)) {
    return { ok: false, mismatches: [{ file: wikiDataDir, asset: '', expectedKey: '', actualUrl: 'MISSING_DIR' }] };
  }
  const files = fs.readdirSync(wikiDataDir).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    const parsed = JSON.parse(fs.readFileSync(path.join(wikiDataDir, file), 'utf8'));
    const urls = collectAllHttpUrls(parsed);
    for (const actualUrl of urls) {
      if (!isAssetOrCdnUrl(actualUrl)) continue;
      const m = actualUrl.match(/^https:\/\/cdn\.thodong\.com\/(v2\/[a-f0-9]+\/(.+))$/i);
      if (!m) {
        mismatches.push({
          file,
          asset: actualUrl,
          expectedKey: 'https://cdn.thodong.com/v2/<hash>/<asset>',
          actualUrl,
          reason: 'LEGACY_OR_NON_V2_CDN_URL',
        });
        continue;
      }
      const actualKey = m[1];
      const relAsset = m[2];
      const expectedKey = r2Manifest[relAsset];
      if (!expectedKey || expectedKey !== actualKey) {
        mismatches.push({
          file,
          asset: relAsset,
          expectedKey: expectedKey || 'MISSING_IN_MANIFEST',
          actualUrl,
        });
      }
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}

export async function verifyCdnUploads(
  toUpload = [],
  manifest = {},
  { fetchImpl = fetch, cdnBase = CDN_BASE, concurrency = 4 } = {},
) {
  let checked = 0;
  for (let i = 0; i < toUpload.length; i += concurrency) {
    const batch = toUpload.slice(i, i + concurrency);
    await Promise.all(batch.map(async (relPath) => {
      const v2Key = manifest[relPath];
      if (!v2Key) throw new Error(`Missing manifest key for ${relPath}`);
      const url = `${cdnBase}/${v2Key}`;
      let lastStatus = 0;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const res = await fetchImpl(url, { method: 'HEAD' });
        await res.body?.cancel?.().catch(() => {});
        lastStatus = res.status;
        if (res.ok) {
          checked += 1;
          return;
        }
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        break;
      }
      throw new Error(`CDN check failed (${lastStatus}) for ${url}`);
    }));
    if (i + concurrency < toUpload.length) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }
  return { ok: true, cdnChecked: checked };
}

export async function verifyLiveWikiPagesDeployment({
  fetchImpl = fetch,
  wikiBase = WIKI_BASE,
  wikiDir = WIKI_DIR,
  dataDir = WIKI_DATA_DIR,
} = {}) {
  const indexPath = path.join(wikiDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing built wiki HTML at ${indexPath}`);
  }
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  const dataHash = indexHtml.match(/<meta\s+name=["']sumi-wiki-v["']\s+content=["']([^"']+)["']>/i)?.[1] || '';
  const cssHash = indexHtml.match(/styles\.css\?v=([a-f0-9]+)/i)?.[1] || '';
  const jsHash = indexHtml.match(/app\.js\?v=([a-f0-9]+)/i)?.[1] || '';
  if (!dataHash || !cssHash || !jsHash) {
    throw new Error('Could not parse dataHash/cssHash/jsHash from built sumi-wiki/index.html');
  }

  for (const route of WIKI_HTML_ROUTES) {
    const pageUrl = `${wikiBase}${route}`;
    const res = await fetchImpl(pageUrl, { method: 'GET' });
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      throw new Error(`Wiki route check failed (${res.status}) for ${pageUrl}`);
    }
    const html = await res.text();
    const liveMeta = html.match(/<meta\s+name=["']sumi-wiki-v["']\s+content=["']([^"']+)["']>/i)?.[1] || '';
    if (liveMeta !== dataHash) {
      throw new Error(`Wiki route ${pageUrl} sumi-wiki-v mismatch: expected=${dataHash} actual=${liveMeta || 'MISSING'}`);
    }
    if (!html.includes(`styles.css?v=${cssHash}`) || !html.includes(`app.js?v=${jsHash}`)) {
      throw new Error(`Wiki route ${pageUrl} missing expected asset hashes (css=${cssHash}, js=${jsHash})`);
    }
  }

  for (const assetPath of [`/styles.css?v=${cssHash}`, `/app.js?v=${jsHash}`]) {
    const assetUrl = `${wikiBase}${assetPath}`;
    const res = await fetchImpl(assetUrl, { method: 'GET' });
    await res.body?.cancel?.().catch(() => {});
    if (!res.ok) {
      throw new Error(`Wiki static asset check failed (${res.status}) for ${assetUrl}`);
    }
  }

  const diskJsonFiles = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((f) => f.endsWith('.json')).sort()
    : [];
  const jsonSet = new Set([...REQUIRED_WIKI_JSONS, ...diskJsonFiles]);
  const jsonFiles = [...jsonSet].sort();

  await Promise.all(jsonFiles.map(async (jf) => {
    const jsonUrl = `${wikiBase}/data/${jf}?v=${dataHash}`;
    const res = await fetchImpl(jsonUrl, { method: 'GET' });
    await res.body?.cancel?.().catch(() => {});
    if (!res.ok) {
      throw new Error(`Wiki JSON check failed (${res.status}) for ${jsonUrl}`);
    }
  }));

  return {
    ok: true,
    dataHash,
    cssHash,
    jsHash,
    htmlChecked: WIKI_HTML_ROUTES.length,
    jsonChecked: jsonFiles.length,
  };
}

function runNodeScript(relScript, extraArgs = []) {
  execFileSync(process.execPath, [path.join(ROOT, relScript), ...extraArgs], { cwd: ROOT, stdio: 'inherit' });
}

function runWrangler(args) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const fullArgs = isWin ? ['/c', 'npx', 'wrangler', ...args] : ['wrangler', ...args];
  execFileSync(cmd, fullArgs, { cwd: ROOT, stdio: 'inherit' });
}

async function runWranglerAsync(args) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const fullArgs = isWin ? ['/c', 'npx', 'wrangler', ...args] : ['wrangler', ...args];
  await execFileAsync(cmd, fullArgs, {
    cwd: ROOT,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });
}

export async function uploadToR2WithWranglerPool(
  wranglerUploadList = [],
  nextManifest = {},
  { concurrency = 8, uploadFn = runWranglerAsync } = {},
) {
  const total = wranglerUploadList.length;
  if (total === 0) return { uploaded: 0, concurrency: 0 };
  const workerCount = Math.max(1, Math.min(Number(concurrency) || 8, total));
  let cursor = 0;
  let uploaded = 0;

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= total) return;
      const relPath = wranglerUploadList[idx];
      const v2Key = nextManifest[relPath];
      if (!v2Key) {
        throw new Error(`Missing manifest key for wrangler upload: ${relPath}`);
      }
      const ext = path.extname(relPath).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      const putArgs = [
        'r2',
        'object',
        'put',
        `${R2_BUCKET}/${v2Key}`,
        '--file',
        relPath,
        '--content-type',
        mime,
        '--cache-control',
        'public, max-age=31536000, immutable',
        '--remote',
      ];
      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          await uploadFn(putArgs);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 1500 * attempt));
          }
        }
      }
      if (lastErr) throw lastErr;
      uploaded += 1;
      if (uploaded === total || uploaded % 25 === 0) {
        console.log(JSON.stringify({ step: 'wrangler_r2_upload_progress', uploaded, total, concurrency: workerCount }));
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { uploaded, concurrency: workerCount };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const skipR2 = args.includes('--skip-r2');
  const skipPages = args.includes('--skip-pages');
  const onlyArg = args.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(onlyArg.slice('--only='.length).split(',').map((s) => s.trim().replace(/^\/+/, '')).filter(Boolean))
    : null;

  const prevManifest = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
    : {};

  runNodeScript('scripts/sync_assets_to_r2.mjs', (dryRun || skipR2) ? ['--dry-run'] : []);

  const nextManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const diff = diffManifestKeys(prevManifest, nextManifest);
  let toUpload = [...diff.added, ...diff.changed];
  if (onlySet) {
    toUpload = toUpload.filter((k) => onlySet.has(k));
    for (const k of onlySet) {
      if (nextManifest[k] && !toUpload.includes(k)) toUpload.push(k);
    }
  }

  console.log(JSON.stringify({
    step: 'manifest_diff',
    added: diff.added.length,
    changed: diff.changed.length,
    removed: diff.removed.length,
    toUpload: toUpload.length,
    dryRun,
  }));

  const hasS3Creds = Boolean(
    String(process.env.R2_ACCESS_KEY_ID || '').trim()
    && String(process.env.R2_SECRET_ACCESS_KEY || '').trim(),
  );
  const diffChangedSet = new Set([...diff.added, ...diff.changed]);
  const wranglerUploadList = hasS3Creds
    ? toUpload.filter((relPath) => !diffChangedSet.has(relPath))
    : toUpload;

  if (!dryRun && !skipR2 && wranglerUploadList.length > 0) {
    await uploadToR2WithWranglerPool(wranglerUploadList, nextManifest, { concurrency: 8 });
  }

  runNodeScript('scripts/build_sumi_wiki.mjs');

  const parity = verifyWikiManifestParity(nextManifest, WIKI_DATA_DIR);
  if (!parity.ok) {
    console.error('[PARITY CHECK FAILED]', parity.mismatches.slice(0, 10));
    process.exit(1);
  }
  console.log(JSON.stringify({ step: 'parity_verified', ok: true, filesChecked: fs.readdirSync(WIKI_DATA_DIR).filter((f) => f.endsWith('.json')).length }));

  const realmParity = verifyRealmAssetsManifestParity(nextManifest, REALM_ASSETS_DIR);
  if (!realmParity.ok) {
    console.error('[REALM PARITY CHECK FAILED]', {
      missing: realmParity.missing.slice(0, 10),
      invalid: realmParity.invalid.slice(0, 10),
    });
    process.exit(1);
  }
  console.log(JSON.stringify({ step: 'realm_parity_verified', ok: true, checked: realmParity.checked }));

  // Sync sumi-realm/manifest.js so realm.thodong.com resolves all 159 v2/<sha8> R2 URLs cleanly
  const realmManifestMap = {};
  for (const [k, v] of Object.entries(nextManifest)) {
    if (k.startsWith('assets/realm/')) realmManifestMap[k] = v;
  }
  const realmManifestJsPath = path.join(ROOT, 'sumi-realm', 'manifest.js');
  if (!dryRun && fs.existsSync(path.dirname(realmManifestJsPath))) {
    const body = `/* Auto-generated by scripts/sync_discord_and_wiki.mjs — DO NOT EDIT */\nwindow.__SUMI_REALM_MANIFEST_MAP__ = ${JSON.stringify(realmManifestMap, null, 2)};\n`;
    fs.writeFileSync(realmManifestJsPath, body, 'utf8');
    console.log(JSON.stringify({ step: 'realm_manifest_js_written', count: Object.keys(realmManifestMap).length }));
  }

  if (!dryRun && !skipPages) {
    runWrangler(['pages', 'deploy', 'sumi-wiki', '--project-name', PAGES_PROJECT]);
  }

  if (!dryRun && !skipR2 && toUpload.length > 0) {
    const cdnRes = await verifyCdnUploads(toUpload, nextManifest);
    console.log(JSON.stringify({ step: 'live_cdn_200', ...cdnRes }));
  }

  if (!dryRun && !skipPages) {
    const pagesRes = await verifyLiveWikiPagesDeployment();
    console.log(JSON.stringify({ step: 'live_pages_verified', ...pagesRes }));
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  main().catch((err) => {
    console.error('[sync_discord_and_wiki ERROR]', err);
    process.exit(1);
  });
}
