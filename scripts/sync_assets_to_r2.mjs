import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AwsClient } from 'aws4fetch';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFEST_OUT = path.join(ROOT, 'src', 'config', 'r2_manifest.json');

const SCAN_DIRS = ['assets', 'v1_9', 'v1_7_1_mini'];
const VALID_EXTS = new Set(['.webp', '.png', '.gif', '.jpg', '.jpeg']);

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (VALID_EXTS.has(path.extname(ent.name).toLowerCase())) out.push(full);
  }
  return out;
}

function getMime(ext) {
  if (ext === '.webp') return 'image/webp';
  if (ext === '.png') return 'image/png';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const bucket = process.env.R2_BUCKET || 'sumi-static-assets';
  const accountId = process.env.CF_ACCOUNT_ID || '39f85db850afe3235c904178afe7ca4e';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
  const endpoint = process.env.R2_ENDPOINT || `https://${accountId}.r2.cloudflarestorage.com`;

  const files = [];
  for (const d of SCAN_DIRS) walkFiles(path.join(ROOT, d), files);

  const prevManifest = fs.existsSync(MANIFEST_OUT) ? JSON.parse(fs.readFileSync(MANIFEST_OUT, 'utf8')) : {};
  const manifest = {};
  for (const f of files) {
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    const buf = fs.readFileSync(f);
    const sha8 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
    manifest[rel] = `v2/${sha8}/${rel}`;
  }

  fs.mkdirSync(path.dirname(MANIFEST_OUT), { recursive: true });
  fs.writeFileSync(MANIFEST_OUT, JSON.stringify(manifest, null, 2));

  if (dryRun || !accessKeyId || !secretAccessKey) {
    console.log(JSON.stringify({
      ok: true,
      mode: dryRun ? 'dry-run' : 'manifest-only-no-r2-keys',
      totalFiles: files.length,
      manifestPath: MANIFEST_OUT,
      cdnBase: 'https://cdn.thodong.com',
    }, null, 2));
    return;
  }

  const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  let uploaded = 0;
  let skipped = 0;
  for (const f of files) {
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    const key = manifest[rel];
    if (prevManifest[rel] === key) {
      skipped += 1;
      continue;
    }
    const buf = fs.readFileSync(f);
    const url = `${endpoint}/${bucket}/${key}`;
    const res = await client.fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': getMime(path.extname(f).toLowerCase()),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
      body: buf,
    });
    if (!res.ok) throw new Error(`R2 upload failed (${res.status}) for ${key}`);
    uploaded += 1;
  }
  console.log(JSON.stringify({ ok: true, mode: 'uploaded', uploaded, skipped, bucket, cdnBase: 'https://cdn.thodong.com' }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
