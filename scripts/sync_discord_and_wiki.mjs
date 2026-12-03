import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

function collectCdnUrls(val, out = []) {
  if (typeof val === 'string') {
    const matches = val.match(/https:\/\/cdn\.thodong\.com\/v2\/[a-f0-9]+\/[^\s"'<>)]+/gi);
    if (matches) out.push(...matches);
    return out;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectCdnUrls(item, out);
    return out;
  }
  if (val && typeof val === 'object') {
    for (const v of Object.values(val)) collectCdnUrls(v, out);
  }
  return out;
}

export function verifyWikiManifestParity(r2Manifest = {}, wikiDataDir = WIKI_DATA_DIR) {
  const mismatches = [];
  if (!fs.existsSync(wikiDataDir)) {
    return { ok: false, mismatches: [{ file: wikiDataDir, asset: '', expectedKey: '', actualUrl: 'MISSING_DIR' }] };
  }
  const files = fs.readdirSync(wikiDataDir).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    const parsed = JSON.parse(fs.readFileSync(path.join(wikiDataDir, file), 'utf8'));
    const urls = collectCdnUrls(parsed);
    for (const actualUrl of urls) {
      const m = actualUrl.match(/^https:\/\/cdn\.thodong\.com\/(v2\/[a-f0-9]+\/(.+))$/i);
      if (!m) continue;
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

function runNodeScript(relScript) {
  execFileSync(process.execPath, [path.join(ROOT, relScript)], { cwd: ROOT, stdio: 'inherit' });
}

function runWrangler(args) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npx';
  const fullArgs = isWin ? ['/c', 'npx', 'wrangler', ...args] : ['wrangler', ...args];
  execFileSync(cmd, fullArgs, { cwd: ROOT, stdio: 'inherit' });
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

  runNodeScript('scripts/sync_assets_to_r2.mjs');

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

  if (!dryRun && !skipR2 && toUpload.length > 0) {
    for (const relPath of toUpload) {
      const v2Key = nextManifest[relPath];
      const ext = path.extname(relPath).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      runWrangler([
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
      ]);
    }
  }

  runNodeScript('scripts/build_sumi_wiki.mjs');

  const parity = verifyWikiManifestParity(nextManifest, WIKI_DATA_DIR);
  if (!parity.ok) {
    console.error('[PARITY CHECK FAILED]', parity.mismatches.slice(0, 10));
    process.exit(1);
  }
  console.log(JSON.stringify({ step: 'parity_verified', ok: true, filesChecked: fs.readdirSync(WIKI_DATA_DIR).filter((f) => f.endsWith('.json')).length }));

  if (!dryRun && !skipPages) {
    runWrangler(['pages', 'deploy', 'sumi-wiki', '--project-name', PAGES_PROJECT]);
  }

  if (!dryRun) {
    for (const relPath of toUpload.slice(0, 20)) {
      const v2Key = nextManifest[relPath];
      const res = await fetch(`${CDN_BASE}/${v2Key}`, { method: 'HEAD' });
      if (!res.ok) throw new Error(`CDN check failed (${res.status}) for ${CDN_BASE}/${v2Key}`);
    }
    const wikiRes = await fetch(`${WIKI_BASE}/data/pets.json`, { method: 'HEAD' });
    if (!wikiRes.ok) throw new Error(`Wiki check failed (${wikiRes.status}) for ${WIKI_BASE}/data/pets.json`);
    console.log(JSON.stringify({ step: 'live_http_200', cdnChecked: Math.min(20, toUpload.length), wikiStatus: wikiRes.status }));
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isCli) {
  main().catch((err) => {
    console.error('[sync_discord_and_wiki ERROR]', err);
    process.exit(1);
  });
}
