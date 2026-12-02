let CAT={pets:[],equipment:[],domains:[]},META={},SHOPS={shops:[],seasons:[],ranks:[]},TASTES=[];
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
boot();