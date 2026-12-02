import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_CODEX_DIR = path.resolve(ROOT, '..', 'Ver2_0_Codex_Art_Pack', 'output');
const MANIFEST_FILE = path.resolve(ROOT, '..', 'Ver2_0_Codex_Art_Pack', 'manifests', 'ver2_0_art_manifest.json');

function main() {
  const dryRun = process.argv.includes('--dry-run') || !process.argv.includes('--apply');
  const syncR2 = process.argv.includes('--sync-r2');
  const sourceArgIdx = process.argv.indexOf('--source');
  const sourceDir = sourceArgIdx !== -1 && process.argv[sourceArgIdx + 1]
    ? path.resolve(process.argv[sourceArgIdx + 1])
    : DEFAULT_CODEX_DIR;

  let manifestEntries = [];
  if (fs.existsSync(MANIFEST_FILE)) {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
    manifestEntries = Array.isArray(raw) ? raw : (raw.assets || raw.entries || []);
  }

  const sourceExists = fs.existsSync(sourceDir);
  const foundFiles = [];
  if (sourceExists) {
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === 'qa_sheets' || ent.name === 'emojis' || ent.name === 'pet_nét_gốc') continue;
          walk(p);
        } else if (/\.(webp|png|jpg|jpeg)$/i.test(ent.name)) foundFiles.push(p);
      }
    };
    walk(sourceDir);
  }

  let copied = 0;
  if (!dryRun && sourceExists) {
    for (const srcFile of foundFiles) {
      const rel = path.relative(sourceDir, srcFile).replace(/\\/g, '/');
      const dest = path.join(ROOT, 'assets', rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(srcFile, dest);
      copied += 1;
    }
    if (syncR2) {
      execFileSync('node', [path.join(ROOT, 'scripts', 'sync_assets_to_r2.mjs')], { stdio: 'inherit' });
    }
  }

  console.log(JSON.stringify({
    ok: true,
    mode: dryRun ? 'dry-run' : 'apply',
    sourceDir,
    sourceExists,
    manifestPath: MANIFEST_FILE,
    manifestEntriesCount: manifestEntries.length,
    foundCodexImages: foundFiles.length,
    copied,
    syncR2,
  }, null, 2));
}

main();
