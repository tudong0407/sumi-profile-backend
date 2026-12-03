import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');
const SCRATCH_ROOT = path.resolve(BACKEND_ROOT, '..');
const V20_PACK_DIR = path.join(SCRATCH_ROOT, 'Ver2_0_Art_Fix_Pack');
const V20_FIXED_DIR = path.join(V20_PACK_DIR, 'fixed_output');
const STYLE_SRC_DIR = path.join(SCRATCH_ROOT, 'Ver2_0_Create_New_6Pets', 'style_references');
const HANDOFF_DOCS_DIR = path.join(SCRATCH_ROOT, 'handoff_docs');
const ARTIFACT_DIR = 'C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\brain\\6c4e030b-fb59-4575-8414-9779337f61d9';
const TMP_DIR = path.join(BACKEND_ROOT, 'tmp');

const PACK_DIR = path.join(SCRATCH_ROOT, 'Ver2_1_Art_Fix_Pack');
const STYLE_DIR = path.join(PACK_DIR, 'style_references');
const REF_DIR = path.join(PACK_DIR, 'identity_references');
const FIXED_DIR = path.join(PACK_DIR, 'fixed_output');
const PDF_THUMBS_DIR = path.join(TMP_DIR, 'pdf_thumbs_v21');

const FROM_SCRATCH_QUALITY_LOCK =
  'From-Scratch Quality Lock: Generate a 100% brand-new illustration from scratch (never trace or patch any flawed draft). Hand & Finger Harmony Rule: render natural, anatomically harmonious hands and wrists (fingers may naturally be occluded by sleeves, robes, props, or perspective; zero mangled digits, zero extra hands, zero unnatural 4-finger fully open palms). Render 2 anatomically connected legs and feet with proper knees/ankles (or exact lore creature limbs), natural unstrained torso posture, and strict species-accurate ears/horns/wings/tails ONLY (ZERO fox/wolf/rabbit mammal ears on avian, dragon, deer, qilin, whale, serpent, koi, jellyfish, or floral species). Center the full-body subject on a solid pitch-black #000000 background with a generous 12% clean outer margin (target 1254x1254 RGBA WebP at ~0.76 max fill / 953px), zero text, zero watermark, zero decorative frame border.';

const SUBGROUP_ORDER = [
  '1. Hồn Nguyên còn lỗi (pet_hn)',
  '2. Chân Thần Evo còn lỗi (pet_evo)',
  '3. Bản Gốc Tối Thượng còn lỗi (pet_base)',
];

function cleanDir(dirPath) {
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true });
  }
  fs.mkdirSync(dirPath, { recursive: true });
}

function getSubgroupName(category) {
  if (category === 'pet_hn') return SUBGROUP_ORDER[0];
  if (category === 'pet_evo') return SUBGROUP_ORDER[1];
  return SUBGROUP_ORDER[2];
}

function getFormTierLabel(category) {
  if (category === 'pet_hn') return 'Tối Thượng Hồn Nguyên (Supreme Genesis Form)';
  if (category === 'pet_evo') return 'Tối Thượng Chân Thần (Evolved Form)';
  return 'Tối Thượng Thần Thoại (Base Form)';
}

function extractPositiveDirective(rawFixPrompt) {
  const txt = String(rawFixPrompt || '');
  const marker = 'FIX REQUIRED:';
  const idx = txt.indexOf(marker);
  let body = idx >= 0 ? txt.slice(idx + marker.length).trim() : txt;
  const lockMarkers = ['Anatomy & QA Lock:', 'Beast QA Lock:', 'Domain/Crest QA Lock:'];
  for (const lm of lockMarkers) {
    const li = body.indexOf(lm);
    if (li >= 0) body = body.slice(0, li).trim();
  }
  return body
    .replace(/broken_originals\/[^\s,.)]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function main() {
  const v20ManifestPath = path.join(V20_PACK_DIR, 'manifest_fix_list.json');
  if (!fs.existsSync(v20ManifestPath)) {
    throw new Error(`Missing manifest: ${v20ManifestPath}`);
  }
  if (!fs.existsSync(STYLE_SRC_DIR)) {
    throw new Error(`Missing clean style_references dir: ${STYLE_SRC_DIR}`);
  }

  const v20Manifest = JSON.parse(fs.readFileSync(v20ManifestPath, 'utf8'));
  const fixedFiles = fs.existsSync(V20_FIXED_DIR)
    ? new Set(fs.readdirSync(V20_FIXED_DIR))
    : new Set();
  const pets = JSON.parse(fs.readFileSync(path.join(BACKEND_ROOT, 'sumi-wiki', 'data', 'pets.json'), 'utf8'));
  const petById = Object.fromEntries(pets.map((p) => [p.pet_type, p]));

  const pendingAB = v20Manifest.filter(
    (m) => (m.group.startsWith('A.') || m.group.startsWith('B.')) && !fixedFiles.has(m.target_filename),
  );
  const pendingFilenameSet = new Set(pendingAB.map((m) => m.target_filename));

  // Prepare clean Ver2_1_Art_Fix_Pack directories (NEVER create broken_originals/)
  cleanDir(PACK_DIR);
  fs.mkdirSync(STYLE_DIR, { recursive: true });
  fs.mkdirSync(REF_DIR, { recursive: true });
  fs.mkdirSync(FIXED_DIR, { recursive: true });
  cleanDir(PDF_THUMBS_DIR);

  const styleFiles = fs.readdirSync(STYLE_SRC_DIR).filter((f) => /\.(webp|png|jpe?g)$/i.test(f));
  for (const sf of styleFiles) {
    fs.copyFileSync(path.join(STYLE_SRC_DIR, sf), path.join(STYLE_DIR, sf));
  }

  // Sort pending items cleanly by subgroup order, preserving original index order inside each subgroup
  const sorted = [...pendingAB].sort((a, b) => {
    const ga = SUBGROUP_ORDER.indexOf(getSubgroupName(a.category));
    const gb = SUBGROUP_ORDER.indexOf(getSubgroupName(b.category));
    if (ga !== gb) return ga - gb;
    return Number(a.index || 0) - Number(b.index || 0);
  });

  const copiedCleanRefs = new Set();
  const manifestV21 = sorted.map((m, idx) => {
    const pet = petById[m.id] || {};
    const formTier = getFormTierLabel(m.category);
    const subgroup = getSubgroupName(m.category);

    // Collect ONLY clean sibling forms (not themselves in pendingFilenameSet)
    const siblingCandidates = [
      `${m.id}_hon_nguyen.webp`,
      `${m.id}_evo.webp`,
      `${m.id}.webp`,
    ].filter((fn) => fn !== m.target_filename && !pendingFilenameSet.has(fn));

    const cleanRefs = [];
    for (const fn of siblingCandidates) {
      const absAsset = path.join(BACKEND_ROOT, 'assets', 'pets', fn);
      if (fs.existsSync(absAsset)) {
        if (!copiedCleanRefs.has(fn)) {
          fs.copyFileSync(absAsset, path.join(REF_DIR, fn));
          copiedCleanRefs.add(fn);
        }
        cleanRefs.push(`identity_references/${fn}`);
      }
    }

    const positiveDirective = extractPositiveDirective(m.fix_prompt_en);
    const refInstruction = cleanRefs.length > 0
      ? `Use style_references/ for AAA modern anime-xianxia cel-shading/rendering quality and clean sibling ${cleanRefs.join(', ')} ONLY for face, hair color, outfit palette, and elemental identity continuity.`
      : `Use style_references/ ONLY for AAA modern anime-xianxia cel-shading/rendering quality and build the character completely from lore and specifications below (no sibling identity reference needed).`;

    const loreParts = [
      `Character: ${m.name} (UID: ${m.id}).`,
      `Form Tier: ${formTier}.`,
      pet.element ? `Element: ${pet.element}.` : '',
      pet.species_label || pet.species ? `Species / Archetype: ${pet.species_label || pet.species}.` : '',
      pet.role_label ? `Combat Role: ${pet.role_label}.` : '',
      pet.passive_hax_name ? `Signature HAX: ${pet.passive_hax_name}.` : '',
    ].filter(Boolean).join(' ');

    const promptFromScratch = [
      `AAA modern anime-xianxia character/creature full-body splash render for SuMi Ver 2.1.`,
      loreParts,
      refInstruction,
      `Design & Pose Directive: ${positiveDirective}`,
      FROM_SCRATCH_QUALITY_LOCK,
    ].join(' ');

    return {
      index: idx + 1,
      v20_index: m.index,
      subgroup,
      id: m.id,
      name: m.name,
      category: m.category,
      tier_label: formTier,
      severity: m.severity,
      element: pet.element || '',
      species: pet.species_label || pet.species || '',
      target_filename: m.target_filename,
      original_rel_path: m.original_rel_path,
      target_size: m.target_size || '1254x1254',
      style_references: styleFiles.map((f) => `style_references/${f}`),
      identity_references: cleanRefs,
      defects_vi: m.defects_vi,
      prompt_from_scratch_en: promptFromScratch,
    };
  });

  // Write manifest_v2_1_fix_list.json
  const manifestOutPath = path.join(PACK_DIR, 'manifest_v2_1_fix_list.json');
  fs.writeFileSync(manifestOutPath, JSON.stringify(manifestV21, null, 2), 'utf8');

  // Count by subgroup
  const groupCounts = {};
  for (const sg of SUBGROUP_ORDER) groupCounts[sg] = 0;
  for (const item of manifestV21) groupCounts[item.subgroup] = (groupCounts[item.subgroup] || 0) + 1;

  // Write README_V2_1.txt
  const readmeLines = [
    '========================================================================',
    'SuMi Ver 2.1 — FROM-SCRATCH ART FIX PACK (EVO & HON NGUYEN ONLY)',
    '========================================================================',
    `Tong so muc can tao moi tu dau: ${manifestV21.length} sprites`,
    ...SUBGROUP_ORDER.map((sg) => `  - ${sg}: ${groupCounts[sg]} muc`),
    '',
    'NGUYEN TAC BAT BUOC (FROM-SCRATCH REGENERATION RULE):',
    '1. KHONG su dung, edit, hay trace bat ky anh loi nao (khong co broken_originals/).',
    '2. CHI dung style_references/ (chat luong net ve AAA anime-xianxia) + clean identity_references/ (cac dang sach cung con neu co).',
    '3. Neu identity_references rong ([]), gen moi hoan toan tu style_references/ + mo ta lore trong prompt_from_scratch_en.',
    '4. Xuat anh PNG/WEBP nen trong suot (hoac nen #000000 sach), kich thuoc chuan 1254x1254 RGBA WebP, fill ~0.76 (953px can giua), goc alpha == 0.',
    '5. Luu file thanh pham vao fixed_output/<target_filename>.',
    '',
    'Tai lieu PDF kem theo: SuMi_Ver2_1_Art_Fix_Prompts.pdf',
    'Manifest JSON: manifest_v2_1_fix_list.json',
    '',
  ];
  const readmePath = path.join(PACK_DIR, 'README_V2_1.txt');
  fs.writeFileSync(readmePath, readmeLines.join('\n'), 'utf8');

  // Generate 240x240 JPEG thumbnails ONLY from clean style_references/ and identity_references/
  execFileSync('python', [
    '-c',
    `
import os
from PIL import Image
for sub in ['style_references', 'identity_references']:
    src_dir = os.path.join(r'${PACK_DIR}', sub)
    for fn in os.listdir(src_dir):
        if not fn.lower().endswith(('.webp', '.png', '.jpg', '.jpeg')):
            continue
        im = Image.open(os.path.join(src_dir, fn)).convert('RGBA')
        im.thumbnail((240, 240), Image.Resampling.LANCZOS)
        bg = Image.new('RGB', (240, 240), (13, 8, 26))
        bg.paste(im, ((240 - im.width)//2, (240 - im.height)//2), im)
        out_name = sub + '__' + os.path.splitext(fn)[0] + '.jpg'
        bg.save(os.path.join(r'${PDF_THUMBS_DIR}', out_name), 'JPEG', quality=84)
`,
  ], { stdio: 'inherit' });

  const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const thumbUri = (rel) => {
    const [sub, fn] = rel.split('/');
    const base = path.parse(fn).name;
    return pathToFileURL(path.join(PDF_THUMBS_DIR, `${sub}__${base}.jpg`)).href;
  };

  let html = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8">
  <title>SuMi Ver 2.1 — From-Scratch Evo &amp; Hồn Nguyên Art Prompts</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e1b2e; background: #fff; margin: 0; font-size: 11px; line-height: 1.45; }
    .cover { background: linear-gradient(135deg, #1e1038, #6d28d9); color: #fff; padding: 18px 22px; border-radius: 12px; margin-bottom: 14px; }
    .cover h1 { margin: 0 0 6px; font-size: 19px; }
    .cover p { margin: 2px 0; color: #ede9fe; font-size: 11.5px; }
    .rule-box { background: #f5f3ff; border-left: 4px solid #7c3aed; padding: 8px 12px; border-radius: 6px; margin-bottom: 12px; font-size: 10.5px; color: #2e1065; }
    h2.grp { background: #2e1065; color: #fde68a; padding: 7px 12px; border-radius: 8px; font-size: 13px; margin: 16px 0 10px; page-break-after: avoid; }
    .card { border: 1px solid #d8b4fe; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; page-break-inside: avoid; background: #faf7ff; }
    .card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; border-bottom: 1px solid #e9d5ff; padding-bottom: 4px; }
    .card-head strong { font-size: 12.5px; color: #1e1038; }
    .sev { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; color: #fff; }
    .sev-CRITICAL { background: #dc2626; } .sev-MAJOR { background: #d97706; } .sev-MINOR { background: #4f46e5; }
    .row { display: flex; gap: 12px; align-items: flex-start; }
    .thumbs { display: flex; gap: 6px; flex-shrink: 0; flex-wrap: wrap; max-width: 190px; }
    .thumb-box { width: 88px; text-align: center; }
    .thumb-box img { width: 88px; height: 88px; object-fit: contain; background: #0d081a; border-radius: 8px; border: 1px solid #4c1d95; }
    .thumb-box span { display: block; font-size: 9px; color: #5b21b6; font-weight: 700; margin-top: 2px; }
    .body { flex: 1; min-width: 0; }
    .meta { font-size: 10px; color: #4c1d95; margin-bottom: 4px; font-family: Consolas, monospace; }
    .defect { background: #fffbeb; border-left: 3px solid #d97706; padding: 4px 8px; margin-bottom: 5px; color: #78350f; font-size: 10.5px; }
    .prompt { background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; font-family: Consolas, monospace; font-size: 9.5px; color: #0f172a; white-space: pre-wrap; }
  </style></head><body>
  <div class="cover">
    <h1>SuMi Ver 2.1 — From-Scratch Art Fix Prompts (${manifestV21.length} Ảnh Evo &amp; Hồn Nguyên)</h1>
    <p>Chỉ dùng style_references/ + clean identity_references/ • Tạo mới hoàn toàn từ đầu (0 ảnh lỗi đính kèm).</p>
    <p>Thư mục Pack: C:\\Users\\Fuyumi-ASUSF16\\.gemini\\antigravity\\scratch\\Ver2_1_Art_Fix_Pack\\</p>
  </div>
  <div class="rule-box">
    <strong>Phân bổ 3 nhóm:</strong>
    ${SUBGROUP_ORDER.map((sg) => `${escHtml(sg)}: <strong>${groupCounts[sg]}</strong>`).join(' &nbsp;•&nbsp; ')}
    <br><strong>Chuẩn xuất:</strong> <code>1254×1254</code> RGBA WebP (fill ~0.76 / 953px căn giữa, nền #000000 hoặc alpha sạch 4 góc = 0) lưu vào <code>Ver2_1_Art_Fix_Pack\\fixed_output\\</code>.
  </div>`;

  for (const sg of SUBGROUP_ORDER) {
    const list = manifestV21.filter((x) => x.subgroup === sg);
    if (!list.length) continue;
    html += `<h2 class="grp">${escHtml(sg)} — ${list.length} mục</h2>`;
    for (const m of list) {
      const refHtml = m.identity_references.length > 0
        ? m.identity_references
            .slice(0, 2)
            .map((r) => `<div class="thumb-box"><img src="${thumbUri(r)}"><span>MẪU SẠCH CÙNG CON</span></div>`)
            .join('')
        : `<div class="thumb-box"><img src="${thumbUri(m.style_references[0])}"><span>STYLE REF</span></div>`;
      html += `
      <div class="card">
        <div class="card-head">
          <strong>#${m.index}. ${escHtml(m.name)} (${escHtml(m.id)})</strong>
          <span class="sev sev-${m.severity}">${m.severity}</span>
        </div>
        <div class="row">
          <div class="thumbs">${refHtml}</div>
          <div class="body">
            <div class="meta">File: ${escHtml(m.target_filename)} | Size: ${escHtml(m.target_size)} | ${escHtml(m.tier_label)}</div>
            <div class="defect"><strong>Điểm cần tránh khi gen mới:</strong> ${escHtml(m.defects_vi)}</div>
            <div class="prompt">${escHtml(m.prompt_from_scratch_en)}</div>
          </div>
        </div>
      </div>`;
    }
  }
  html += `</body></html>`;

  const htmlPath = path.join(TMP_DIR, 'v2_1_art_fix_prompts.html');
  fs.writeFileSync(htmlPath, html, 'utf8');

  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  const edgeExe = edgePaths.find((p) => fs.existsSync(p));
  if (!edgeExe) throw new Error('Microsoft Edge not found for --print-to-pdf');

  const pdfOut1 = path.join(PACK_DIR, 'SuMi_Ver2_1_Art_Fix_Prompts.pdf');
  const pdfOut2 = path.join(HANDOFF_DOCS_DIR, 'SuMi_Ver2_1_Art_Fix_Prompts.pdf');
  const pdfOut3 = path.join(ARTIFACT_DIR, 'SuMi_Ver2_1_Art_Fix_Prompts.pdf');

  execFileSync(edgeExe, [
    '--headless=new',
    '--disable-gpu',
    '--allow-file-access-from-files',
    `--print-to-pdf=${pdfOut1}`,
    '--no-pdf-header-footer',
    pathToFileURL(htmlPath).href,
  ], { stdio: 'inherit' });

  fs.mkdirSync(HANDOFF_DOCS_DIR, { recursive: true });
  fs.copyFileSync(pdfOut1, pdfOut2);
  fs.copyFileSync(pdfOut1, pdfOut3);

  console.log(JSON.stringify({
    ok: true,
    totalItems: manifestV21.length,
    groupCounts,
    styleRefsCopied: fs.readdirSync(STYLE_DIR).length,
    identityRefsCopied: fs.readdirSync(REF_DIR).length,
    hasBrokenOriginalsDir: fs.existsSync(path.join(PACK_DIR, 'broken_originals')),
    pdfBytes: fs.statSync(pdfOut1).size,
    packDir: PACK_DIR,
    pdfOut1,
    pdfOut2,
    pdfOut3,
  }));
}

main();
