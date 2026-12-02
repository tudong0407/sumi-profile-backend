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
function renderWiki(){
  const qEl=document.getElementById('q'), elEl=document.getElementById('el'), rarEl=document.getElementById('rar'), listEl=document.getElementById('list');
  const draw=()=>{
    const q=(qEl.value||'').toLowerCase(), el=elEl.value, rar=rarEl.value;
    const rows=CAT.pets.filter(p=>(!q||p.pet_name.toLowerCase().includes(q)||p.pet_type.includes(q))&&(!el||p.element===el)&&(!rar||p.rarity_key===rar));
    listEl.innerHTML=rows.slice(0,60).map(p=>'<div class="card"><span class="badge">'+esc(p.element)+'</span><span class="badge">'+esc(p.rarity_key)+'</span><h3>'+esc(p.pet_name)+'</h3><p>ATK '+p.base_atk+' | DEF '+p.base_def+' | SPD '+p.base_spd+'</p><p><small>'+esc(p.hax_skill)+': '+esc(p.hax_description)+'</small></p>'+(p.genesis_skill?'<p><span class="badge">Hon Nguyen: '+esc(p.genesis_skill)+'</span></p>':'')+'</div>').join('');
  };
  qEl.oninput=draw; elEl.onchange=draw; rarEl.onchange=draw; draw();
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
      cmpOut.innerHTML='<div class="card"><h4>'+esc(a.pet_name)+'</h4>ATK '+a.base_atk+' | DEF '+a.base_def+' | SPD '+a.base_spd+'</div><div class="card"><h4>'+esc(b.pet_name)+'</h4>ATK '+b.base_atk+' | DEF '+b.base_def+' | SPD '+b.base_spd+'</div>';
    };
    cmpA.onchange=drawCmp; cmpB.onchange=drawCmp; drawCmp();
  }
}
function renderQuanli(){
  const shopsEl=document.getElementById('ql-shops');
  if(shopsEl) shopsEl.innerHTML=SHOPS.shops.map(s=>'<div class="card"><span class="badge">'+esc(s.shop_id)+'</span><h3>'+esc(s.name)+'</h3><p><small>'+esc(s.description||'')+'</small></p></div>').join('');
  const tQ=document.getElementById('ql-taste-q'), tOut=document.getElementById('ql-taste-out');
  const drawT=()=>{
    const q=(tQ.value||'').toLowerCase();
    const rows=TASTES.filter(t=>!q||t.pet_name.toLowerCase().includes(q)||t.pet_type.includes(q)).slice(0,24);
    tOut.innerHTML=rows.map(t=>'<div class="card"><span class="badge">'+esc(t.speciesTag||'')+'</span><h4>'+esc(t.pet_name)+'</h4><p>Staple: <strong>'+esc(t.stapleShop||'')+'</strong></p></div>').join('');
  };
  if(tQ){ tQ.oninput=drawT; drawT(); }
  const lvEl=document.getElementById('roi-lv'), multEl=document.getElementById('roi-mult'), outEl=document.getElementById('roi-out');
  const calc=()=>{
    const lv=Number(lvEl.value||10), m=Number(multEl.value||1.55);
    const mult=1+(lv-3)*(0.25/27);
    const day=Math.round(1008*(1+(lv-3)*(2.0/27))*m*mult);
    outEl.textContent='Thu nhap uoc tinh 4 quan: '+ (day*4).toLocaleString() +' LT/ngay (Lv.'+lv+')';
  };
  if(lvEl&&multEl){ lvEl.oninput=calc; multEl.onchange=calc; calc(); }
}
boot();