import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cat from '../src/data/catalog.js';
import { V20_WEAPON_EVOLUTIONS, V20_HON_NGUYEN_EVOLUTIONS } from '../src/data/v20ExpansionCatalog.js';
import { V20_SHOPS, V20_SEASONS, V20_SHOP_RANKS, resolvePetSpeciesTag, getPetShopAffinity } from '../src/data/v20ShopCatalog.js';
import { GENESIS_SKILL_REGISTRY } from '../src/services/battleEngine/genesisEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WIKI_DIR = path.join(ROOT, 'sumi-wiki');
const DATA_DIR = path.join(WIKI_DIR, 'data');

function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(WIKI_DIR, 'quanli'), { recursive: true });

  const allEvo = cat.ALL_PET_EVOLUTIONS || {};
  const cdnBase = (cat.R2_PUBLIC_BASE_URL || 'https://cdn.thodong.com').replace(/\/+$/, '');
  const r2ManifestPath = path.join(ROOT, 'src', 'config', 'r2_manifest.json');
  const r2Manifest = fs.existsSync(r2ManifestPath) ? JSON.parse(fs.readFileSync(r2ManifestPath, 'utf8')) : {};
  const resolveExistingPetUrl = (stem) => {
    for (const ext of ['.webp', '.png']) {
      const rel = `assets/pets/${stem}${ext}`;
      if (r2Manifest[rel]) return `${cdnBase}/${r2Manifest[rel]}`;
      if (fs.existsSync(path.join(ROOT, rel))) {
        return `${cdnBase}/${rel}`;
      }
    }
    return `${cdnBase}/assets/pets/${stem}.webp`;
  };
  const petList = (Array.isArray(cat.PET_CATALOG) ? cat.PET_CATALOG : Object.values(cat.PET_CATALOG || {})).map((p) => {
    const isEvo = Boolean(allEvo[p.pet_type]);
    const isHn = Boolean(V20_HON_NGUYEN_EVOLUTIONS[p.pet_type] || p.pet_type === 'cuu_vi_hong_ho');
    return {
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      element: p.element,
      rarity_key: p.rarity_key || p.rarity,
      is_unique: Boolean(p.is_unique),
      role: p.role || 'dps',
      base_atk: p.base_atk,
      base_def: p.base_def,
      base_spd: p.base_spd,
      hax_skill: p.hax_skill || '',
      hax_description: p.hax_description || '',
      is_evolved_avail: isEvo,
      is_hon_nguyen_avail: isHn,
      genesis_skill: GENESIS_SKILL_REGISTRY[p.pet_type]?.name || null,
      species_tag: resolvePetSpeciesTag(p),
      image_url: resolveExistingPetUrl(p.pet_type),
      evo_image_url: isEvo ? resolveExistingPetUrl(`${p.pet_type}_evo`) : null,
      hn_image_url: isHn ? resolveExistingPetUrl(`${p.pet_type}_hon_nguyen`) : null,
    };
  });

  const equipList = Object.values(cat.EQUIPMENT_BY_ID || {}).map((e) => ({
    item_id: e.item_id,
    item_name: e.item_name,
    slot: e.slot,
    rarity_key: e.rarity_key || e.rarity,
    description: e.description || '',
    evolved_name: V20_WEAPON_EVOLUTIONS[e.item_id]?.evolved_name || null,
  }));

  const domainList = [
    ...Object.values(cat.DOMAIN_BY_ID || {}).map((d) => ({ ...d, kind: 'domain' })),
    ...Object.values(cat.DIVINE_SENSE_BY_ID || {}).map((d) => ({ ...d, kind: 'sense' })),
    ...Object.values(cat.DIVINE_REALM_BY_ID || {}).map((d) => ({ ...d, kind: 'realm' })),
  ];

  const metaPath = path.join(ROOT, 'tmp', 'v2_0_meta_results.json');
  const meta200m = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : { totalMatches: 0, archetypes: [], topPets: [] };

  const tastes = petList.map((p) => {
    const scored = V20_SHOPS.map((s) => {
      const aff = getPetShopAffinity(p, s, 'spring');
      return { shop_id: s.shop_id, name: s.name, mult: aff.mult, tier: aff.tier };
    }).sort((a, b) => b.mult - a.mult);
    const favs = scored.filter((x) => x.mult >= 1.25).map((x) => x.shop_id);
    const hated = scored.filter((x) => x.mult <= 0.75).map((x) => x.shop_id);
    const staple = scored.find((x) => x.tier === 'staple')?.shop_id || favs[0] || scored[0]?.shop_id || 'milk_tea';
    return {
      pet_type: p.pet_type,
      pet_name: p.pet_name,
      rarity_key: p.rarity_key,
      speciesTag: p.species_tag,
      stapleShop: staple,
      favoriteShops: (favs.length > 0 ? favs : scored.slice(0, 2).map((x) => x.shop_id)).slice(0, 3),
      hatedShops: hated.slice(0, 2),
    };
  });

  fs.writeFileSync(path.join(DATA_DIR, 'catalogs.json'), JSON.stringify({ pets: petList, equipment: equipList, domains: domainList }));
  fs.writeFileSync(path.join(DATA_DIR, 'meta_200m.json'), JSON.stringify(meta200m));
  fs.writeFileSync(path.join(DATA_DIR, 'quanli_shops.json'), JSON.stringify({ shops: V20_SHOPS, seasons: V20_SEASONS, ranks: V20_SHOP_RANKS }));
  fs.writeFileSync(path.join(DATA_DIR, 'pets_tastes.json'), JSON.stringify(tastes));

  const css = `:root{--bg:#0d0818;--card:#17102a;--border:#312257;--accent:#a855f7;--gold:#fbbf24;--text:#f3e8ff;--muted:#a78bfa}
*{box-sizing:border-box}body{margin:0;font-family:'Segoe UI',Arial,sans-serif;background:var(--bg);color:var(--text)}
header{background:linear-gradient(135deg,#241242,#4c1d95);padding:18px 24px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px}
header h1{margin:0;font-size:20px}nav a{color:#e9d5ff;text-decoration:none;margin-left:14px;font-weight:600;padding:6px 12px;border-radius:8px;background:rgba(255,255,255,.08)}
nav a.active,nav a:hover{background:var(--accent);color:#fff}
.wrap{max-width:1280px;margin:20px auto;padding:0 16px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}.tab{padding:8px 14px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);cursor:pointer;font-weight:600}
.tab.active{background:var(--accent);border-color:var(--accent)}
.filters{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}
input,select{background:var(--card);color:var(--text);border:1px solid var(--border);padding:8px 12px;border-radius:8px;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:12px}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#2e1a54;color:var(--gold);margin-right:4px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:10px;overflow:hidden}
th,td{padding:8px 10px;border-bottom:1px solid var(--border);text-align:left;font-size:13px}
th{background:#241242;color:var(--gold)}
.hidden{display:none}
.pet-thumb{width:100%;height:170px;object-fit:contain;display:block;margin:6px auto;cursor:zoom-in;border-radius:8px;background:radial-gradient(circle,rgba(168,85,247,.16),transparent 70%)}
.modal-bg{position:fixed;inset:0;background:rgba(8,5,16,.88);display:flex;align-items:center;justify-content:center;z-index:99;padding:20px}
.modal-bg.hidden{display:none}.modal-box{max-width:760px;width:100%;background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;text-align:center}
.modal-box img{max-width:100%;max-height:74vh;object-fit:contain;border-radius:10px}`;

  const appJs = `let CAT={pets:[],equipment:[],domains:[]},META={},SHOPS={shops:[],seasons:[],ranks:[]},TASTES=[];
async function boot(){
  const base = location.pathname.includes('/quanli') ? '../data/' : './data/';
  const [c,m,s,t] = await Promise.all([
    fetch(base+'catalogs.json').then(r=>r.json()),
    fetch(base+'meta_200m.json').then(r=>r.json()),
    fetch(base+'quanli_shops.json').then(r=>r.json()),
    fetch(base+'pets_tastes.json').then(r=>r.json()),
  ]);
  CAT=c; META=m; SHOPS=s; TASTES=t;
  if (document.getElementById('wiki-app')) renderWiki();
  if (document.getElementById('quanli-app')) renderQuanli();
}
function esc(s){return String(s??'').replace(/[&<>]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[x]))}
function matchRar(p, rar){
  if(!rar)return true;
  if(rar==='hon_nguyen')return Boolean(p.is_hon_nguyen_avail);
  if(rar==='unique_supreme')return Boolean(p.is_unique||p.rarity_key==='supreme');
  return p.rarity_key===rar;
}
function renderWiki(){
  const qEl=document.getElementById('q'), elEl=document.getElementById('el'), rarEl=document.getElementById('rar'), listEl=document.getElementById('list');
  const eqQ=document.getElementById('eq-q'), eqList=document.getElementById('eq-list');
  const domQ=document.getElementById('dom-q'), domList=document.getElementById('dom-list');
  const draw=()=>{
    const q=(qEl.value||'').toLowerCase(), el=elEl.value, rar=rarEl.value;
    const rows=CAT.pets.filter(p=>(!q||p.pet_name.toLowerCase().includes(q)||p.pet_type.includes(q))&&(!el||p.element===el)&&matchRar(p,rar));
    listEl.innerHTML=rows.slice(0,80).map(p=>{
      const imgUrl=rar==='hon_nguyen'&&p.hn_image_url?p.hn_image_url:(p.evo_image_url||p.image_url);
      return '<div class="card"><span class="badge">'+esc(p.element)+'</span><span class="badge">'+esc(p.rarity_key)+'</span>'+(p.is_evolved_avail?'<span class="badge">Chan Than</span>':'')+'<img class="pet-thumb" loading="lazy" src="'+esc(imgUrl)+'" alt="'+esc(p.pet_name)+'" data-full="'+esc(imgUrl)+'" data-title="'+esc(p.pet_name)+'"><h3>'+esc(p.pet_name)+'</h3><p>ATK '+p.base_atk+' | DEF '+p.base_def+' | SPD '+p.base_spd+'</p><p><small>'+esc(p.hax_skill)+': '+esc(p.hax_description)+'</small></p>'+(p.genesis_skill?'<p><span class="badge">Hon Nguyen: '+esc(p.genesis_skill)+'</span></p>':'')+'</div>';
    }).join('');
  };
  qEl.oninput=draw; elEl.onchange=draw; rarEl.onchange=draw; draw();
  if(eqQ&&eqList){
    const drawEq=()=>{
      const q=(eqQ.value||'').toLowerCase();
      const rows=CAT.equipment.filter(e=>!q||e.item_name.toLowerCase().includes(q)||e.item_id.includes(q)).slice(0,60);
      eqList.innerHTML=rows.map(e=>'<div class="card"><span class="badge">'+esc(e.slot)+'</span><span class="badge">'+esc(e.rarity_key)+'</span><h4>'+esc(e.item_name)+'</h4>'+(e.evolved_name?'<p><span class="badge">Tien Hoa: '+esc(e.evolved_name)+'</span></p>':'')+'<p><small>'+esc(e.description)+'</small></p></div>').join('');
    };
    eqQ.oninput=drawEq; drawEq();
  }
  if(domQ&&domList){
    const drawDom=()=>{
      const q=(domQ.value||'').toLowerCase();
      const rows=CAT.domains.filter(d=>!q||(d.name||'').toLowerCase().includes(q)||(d.id||'').includes(q)).slice(0,60);
      domList.innerHTML=rows.map(d=>'<div class="card"><span class="badge">'+esc(d.kind)+'</span><span class="badge">'+esc(d.rarity_key||d.rarity||'')+'</span><h4>'+esc(d.name||d.id)+'</h4><p><small>'+esc(d.description||'')+'</small></p></div>').join('');
    };
    domQ.oninput=drawDom; drawDom();
  }
  const metaEl=document.getElementById('meta-table');
  if(metaEl&&META.archetypes){
    metaEl.innerHTML='<table><thead><tr><th>Archetype</th><th>Tran</th><th>Winrate</th><th>Power Index</th></tr></thead><tbody>'+META.archetypes.map(a=>'<tr><td><strong>'+esc(a.id)+'</strong></td><td>'+a.matches.toLocaleString()+'</td><td>'+a.winRatePct+'%</td><td>'+a.powerIndexPct+'%</td></tr>').join('')+'</tbody></table>';
  }
  const cmpA=document.getElementById('cmpA'), cmpB=document.getElementById('cmpB'), cmpOut=document.getElementById('cmpOut');
  if(cmpA&&cmpB){
    const opts=CAT.pets.map(p=>'<option value="'+esc(p.pet_type)+'">'+esc(p.pet_name)+'</option>').join('');
    cmpA.innerHTML=opts; cmpB.innerHTML=opts;
    const drawCmp=()=>{
      const a=CAT.pets.find(x=>x.pet_type===cmpA.value)||CAT.pets[0], b=CAT.pets.find(x=>x.pet_type===cmpB.value)||CAT.pets[1];
      if(!a||!b)return;
      cmpOut.innerHTML='<div class="card"><img class="pet-thumb" loading="lazy" src="'+esc(a.evo_image_url||a.image_url)+'" data-full="'+esc(a.evo_image_url||a.image_url)+'" data-title="'+esc(a.pet_name)+'"><h4>'+esc(a.pet_name)+'</h4>ATK '+a.base_atk+' | DEF '+a.base_def+' | SPD '+a.base_spd+'</div><div class="card"><img class="pet-thumb" loading="lazy" src="'+esc(b.evo_image_url||b.image_url)+'" data-full="'+esc(b.evo_image_url||b.image_url)+'" data-title="'+esc(b.pet_name)+'"><h4>'+esc(b.pet_name)+'</h4>ATK '+b.base_atk+' | DEF '+b.base_def+' | SPD '+b.base_spd+'</div>';
    };
    cmpA.onchange=drawCmp; cmpB.onchange=drawCmp; drawCmp();
  }
  const lb=document.getElementById('lightbox'), lbImg=document.getElementById('lb-img'), lbTitle=document.getElementById('lb-title');
  if(lb&&lbImg){
    document.addEventListener('click',(ev)=>{
      const im=ev.target.closest('img.pet-thumb');
      if(im){ lbImg.src=im.dataset.full||im.src; lbTitle.textContent=im.dataset.title||''; lb.classList.remove('hidden'); }
      else if(ev.target===lb||ev.target.id==='lb-close'){ lb.classList.add('hidden'); }
    });
  }
}
function renderQuanli(){
  const shopsEl=document.getElementById('ql-shops');
  if(shopsEl) shopsEl.innerHTML=SHOPS.shops.map(s=>'<div class="card"><span class="badge">'+esc(s.shop_id)+'</span><h3>'+esc(s.name)+'</h3><p><small>Thuan: '+esc(s.strong_desc||'')+'</small></p><p><small>Ky: '+esc(s.weak_desc||'')+'</small></p></div>').join('');
  const tQ=document.getElementById('ql-taste-q'), tOut=document.getElementById('ql-taste-out');
  const drawT=()=>{
    const q=(tQ.value||'').toLowerCase();
    const rows=TASTES.filter(t=>!q||t.pet_name.toLowerCase().includes(q)||t.pet_type.includes(q)).slice(0,24);
    tOut.innerHTML=rows.map(t=>'<div class="card"><span class="badge">'+esc(t.speciesTag||'')+'</span><h4>'+esc(t.pet_name)+'</h4><p>Chinh: <strong>'+esc(t.stapleShop||'')+'</strong></p><p><small>Ua: '+esc((t.favoriteShops||[]).join(', '))+'</small></p></div>').join('');
  };
  if(tQ){ tQ.oninput=drawT; drawT(); }
  const lvEl=document.getElementById('roi-lv'), multEl=document.getElementById('roi-mult'), outEl=document.getElementById('roi-out');
  const calc=()=>{
    const lv=Number(lvEl.value||10), m=Number(multEl.value||1.55);
    const mult=1+(lv-3)*(0.25/27);
    const day=Math.round(1108.8*(1+(lv-3)*(1.387/27))*m*mult);
    outEl.textContent='Thu nhap uoc tinh 4 quan: '+ (day*4).toLocaleString() +' LT/ngay (Lv.'+lv+')';
  };
  if(lvEl&&multEl){ lvEl.oninput=calc; multEl.onchange=calc; calc(); }
}
boot();`;

  const indexHtml = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SuMi Wiki Ver 2.0</title><link rel="stylesheet" href="./styles.css"></head><body>
<header><h1>SuMi Wiki Ver 2.0</h1><nav><a class="active" href="./">Wiki Tong Hop</a><a href="./quanli/">Pho Thuong Nghiep /quanli</a></nav></header>
<main class="wrap" id="wiki-app">
  <h2>Bang Xep Hang Meta 200,000,000 Tran Dau</h2><div id="meta-table"></div>
  <h2>Thu Vien 231 Linh Thu</h2>
  <div class="filters"><input id="q" placeholder="Tim ten / ID Linh Thu..."><select id="el"><option value="">Tat ca He</option><option value="Kim">Kim</option><option value="Mộc">Moc</option><option value="Thủy">Thuy</option><option value="Hỏa">Hoa</option><option value="Thổ">Tho</option><option value="Lôi">Loi</option><option value="Quang">Quang</option><option value="Ám">Am</option><option value="Hỗn Độn">Hon Don</option><option value="Hư Không">Hu Khong</option></select><select id="rar"><option value="">Tat ca Pham</option><option value="hon_nguyen">Hon Nguyen</option><option value="unique_supreme">Toi Thuong</option><option value="mythic">Than Thoai</option><option value="epic">Tien Pham</option><option value="rare">Linh Pham</option><option value="common">Pham Pham</option></select></div>
  <div id="list" class="grid"></div>
  <h2>Thu Vien 304 Phap Bao</h2>
  <div class="filters"><input id="eq-q" placeholder="Tim ten / ID Phap Bao..."></div>
  <div id="eq-list" class="grid"></div>
  <h2>Thu Vien 204 Linh Vuc / Than Thuc / Than Canh</h2>
  <div class="filters"><input id="dom-q" placeholder="Tim ten / ID Linh Vuc..."></div>
  <div id="dom-list" class="grid"></div>
  <h2>So Sanh 2 Linh Thu</h2>
  <div class="filters"><select id="cmpA"></select><select id="cmpB"></select></div>
  <div id="cmpOut" class="grid"></div>
  <div id="lightbox" class="modal-bg hidden"><div class="modal-box"><h3 id="lb-title"></h3><img id="lb-img" alt="Preview HD 1254x1254"><p><button id="lb-close" class="tab">Dong</button></p></div></div>
</main><script src="./app.js"></script></body></html>`;

  const quanliHtml = `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SuMi /quanli Pho Thuong Nghiep</title><link rel="stylesheet" href="../styles.css"></head><body>
<header><h1>Pho Thuong Nghiep /quanli — SuMi Ver 2.0</h1><nav><a href="../">Wiki Tong Hop</a><a class="active" href="./">Pho Thuong Nghiep /quanli</a></nav></header>
<main class="wrap" id="quanli-app">
  <h2>1. Thu Vien 12 Quan</h2><div id="ql-shops" class="grid"></div>
  <h2>2. Tra Cuu Khau Vi 231 Linh Thu</h2><div class="filters"><input id="ql-taste-q" placeholder="Tim khau vi Linh Thu..."></div><div id="ql-taste-out" class="grid"></div>
  <h2>3. May Tinh Loi Nhuan &amp; Hoan Von (ROI)</h2><div class="filters"><label>Tong Cap Quan (3-30): <input id="roi-lv" type="range" min="3" max="30" value="15"></label><select id="roi-mult"><option value="1.0">Pham Pham (1.00x)</option><option value="1.55" selected>Than Thoai (1.55x)</option><option value="2.15">Chan Than (2.15x)</option><option value="2.45">Hon Nguyen (2.45x)</option></select></div><div class="card"><strong id="roi-out"></strong></div>
</main><script src="../app.js"></script></body></html>`;

  fs.writeFileSync(path.join(WIKI_DIR, 'styles.css'), css, 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'app.js'), appJs, 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(WIKI_DIR, 'quanli', 'index.html'), quanliHtml, 'utf8');

  // Verify 0 Windows Unicode emojis in sumi-wiki
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const f of ['styles.css', 'app.js', 'index.html', 'quanli/index.html']) {
    const txt = fs.readFileSync(path.join(WIKI_DIR, f), 'utf8');
    if (emojiRe.test(txt)) throw new Error(`Unicode emoji detected in sumi-wiki/${f}`);
  }
  console.log(JSON.stringify({ ok: true, wikiDir: WIKI_DIR, pets: petList.length, equipment: equipList.length, domains: domainList.length, tastes: tastes.length }));
}

main();
