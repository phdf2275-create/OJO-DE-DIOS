
import * as THREE from 'three';
import { LoadoutManager as LM, CharacterVisualApplier } from '../../../../compat/wsr-core.js';
import { EMOTES, DEATH_FX, EMOTE_BY, DEATH_FX_BY, emoteDuration, emoteKey } from '../../../../game/cosmetics/expressions';
import { EmotePlayer } from '../../../../game/cosmetics/emote-player';
import { DeathFx, DEATH_KEY } from '../../../../engine/three/fx/death-fx';
import { sharedThumbs } from '../../../../engine/three/context-guard';
import { warmRender } from '../../../../engine/three/warm';
import { SHOP_TEXT } from '../../../../game/live/live.js';
const TH=sharedThumbs('expresiones-lista');

/* =========================================================
   DATOS — catálogo (en producción vendría del backend)
   ========================================================= */
const RAR = {
  comun:{label:'Común'}, raro:{label:'Raro'}, epico:{label:'Épico'}, legendario:{label:'Legendario'}
};
/* nombres, precios y rarezas: los mismos que usan la Tienda y la partida (game/cosmetics/expressions.ts) */
const items=l=>l.map(d=>({id:d.id,name:d.name,desc:d.desc,rarity:d.rarity,cur:d.price.hdf?'hdf':'gold',price:d.price.hdf||d.price.gold||0}));
const CATALOG = {
  emote:{ label:'Emotes', kindLabel:'Emote', type:'Animación', items:items(EMOTES) },
  effect:{ label:'Efectos de muerte', kindLabel:'Efecto', type:'Partículas 3D', items:items(DEATH_FX) }
};
const durOf=(kind,id)=>kind==='emote'?emoteDuration(EMOTE_BY[id]):2.4;

/* =========================================================
   STORE — local hoy; misma interfaz para Firebase/PlayFab/Supabase
   ========================================================= */
const STORE_KEY = 'wsr.cosmetics.v1';
const Store = {
  data:null,
  defaults(){ return {v:1,gold:LM.gold,diamonds:LM.hdf,owned:[],emoteSlots:LM.getEmoteSlots(),equipped:{emote:LM.getLoadout().emote,effect:LM.getLoadout().deathFx}}; },
  load(){
    const d=this.defaults();
    d.owned=[
      ...CATALOG.emote.items.filter(i=>LM.ownsCosmetic('emote',i.id)).map(i=>i.id),
      ...CATALOG.effect.items.filter(i=>LM.ownsCosmetic('deathFx',i.id)).map(i=>i.id)
    ];
    d.emoteSlots=LM.getEmoteSlots();
    this.data=d;
  },
  save(){},
  status(kind,it){ if(this.data.equipped[kind]===it.id) return 'equipped'; return this.data.owned.includes(it.id)?'owned':'locked'; },
  /* compra real en la cartera de la cuenta: queda en tu colección y la equipas cuando quieras */
  buy(kind,it){ const r=LM.purchaseCosmetic(kind==='emote'?'emote':'deathFx',it.id,{equip:false});this.load();return r; },
  equip(kind,id){
    const k=kind==='emote'?'emote':'deathFx';
    const r=LM.equipCosmetic(k,id);
    if(!r.ok)return false;
    this.load();
    window.dispatchEvent(new CustomEvent('wsr:equip',{detail:{kind,id}}));
    return true;
  },
  equipSlot(slot,id){
    const r=LM.equipEmoteSlot(slot,id);
    if(!r.ok)return false;
    this.load();
    window.dispatchEvent(new CustomEvent('wsr:equip',{detail:{kind:'emote',id,slot}}));
    return true;
  }
};
Store.load();
Store.catalog = CATALOG;
window.WSRCosmetics = Store;

/* =========================================================
   UTILIDADES
   ========================================================= */
const clamp01=x=>Math.min(1,Math.max(0,x));
function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function radialTex(inner,outer='rgba(0,0,0,0)'){
  const s=128,c=document.createElement('canvas');c.width=c.height=s;const g=c.getContext('2d');
  const gr=g.createRadialGradient(s/2,s/2,0,s/2,s/2,s/2);gr.addColorStop(0,inner);gr.addColorStop(1,outer);
  g.fillStyle=gr;g.fillRect(0,0,s,s);return new THREE.CanvasTexture(c);
}
/* Tu operador, con tu traje y tu arma */
const HS=1.5;
function makeHero(){const h=new CharacterVisualApplier();h.root.scale.setScalar(HS);h.autoAnim=false;return h;}
function dress(h){const lo=LM.getLoadout(),w=lo.weapons.p;h.apply(lo.suit).setWeapon(w,LM.skinSel(w),LM.modsOf(w));}

/* =========================================================
   MINIATURAS (el propio operador en el momento clave)
   ========================================================= */
function makeThumbs(){
  /* ya hechas en esta sesión con el mismo traje y arma: se reutilizan */
  const lo=LM.getLoadout(),mark=JSON.stringify([lo.suit,lo.weapons.p,LM.skinSel(lo.weapons.p)]),K=it=>mark+'|'+it.id,all=[...CATALOG.emote.items,...CATALOG.effect.items];
  if(all.every(it=>TH.has(K(it)))){all.forEach(it=>it.thumb=TH.get(K(it)));return;}
  try{
    const W=200,H=260;
    const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
    r.setPixelRatio(1);r.setSize(W,H,false);r.setClearColor(0x000000,0);
    r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1.1;
    const sc=new THREE.Scene();sc.add(new THREE.HemisphereLight(0xc9e1ff,0x17152d,1.6));
    const key=new THREE.DirectionalLight(0xf4f8ff,2.4);key.position.set(3,6,5);sc.add(key);
    const rim=new THREE.DirectionalLight(0x4fe9f2,1.8);rim.position.set(-5,3,-3);sc.add(rim);
    const space=new THREE.Group();space.rotation.y=-.45;sc.add(space);
    const h=makeHero();dress(h);space.add(h.root);const em=new EmotePlayer(h);
    const cam=new THREE.PerspectiveCamera(30,W/H,.1,50);cam.position.set(0,2.7,11.2);cam.lookAt(0,2.15,0);
    for(const it of CATALOG.emote.items){const d=EMOTE_BY[it.id];em.start(d);em.update(emoteKey(d));h.update(0);r.render(sc,cam);it.thumb=r.domElement.toDataURL();}
    em.stop();h.root.visible=false;cam.position.z=13.5;
    for(const it of CATALOG.effect.items){const d=DEATH_FX_BY[it.id],fx=new DeathFx(d,new THREE.Vector3(),2.6*HS,rng(7));space.add(fx.group);fx.update(DEATH_KEY[d.style]);r.render(sc,cam);it.thumb=r.domElement.toDataURL();fx.dispose();}
    all.forEach(it=>it.thumb&&TH.set(K(it),it.thumb));
    r.dispose();r.forceContextLoss();
  }catch(e){console.warn('Miniaturas no disponibles',e);}
}

/* =========================================================
   ESCENA PRINCIPAL
   ========================================================= */
const stage=document.getElementById('stage');
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});warmRender(renderer);
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
stage.prepend(renderer.domElement);
const canvas=renderer.domElement;
const scene=new THREE.Scene();scene.background=new THREE.Color(0x0b1626);scene.fog=new THREE.Fog(0x0b1626,10,26);
const camera=new THREE.PerspectiveCamera(32,1,.1,100);

scene.add(new THREE.HemisphereLight(0xc9e1ff,0x17152d,1.25));
const key=new THREE.DirectionalLight(0xf4f8ff,2.2);key.position.set(3,6,5);scene.add(key);
const rim=new THREE.DirectionalLight(0x4fe9f2,1.8);rim.position.set(-5,3,-3);scene.add(rim);
const rimV=new THREE.DirectionalLight(0x8a5cff,1.1);rimV.position.set(5,2,-4);scene.add(rimV);

const grid=new THREE.GridHelper(44,44,0x2f8fc0,0x1d5a80);grid.material.transparent=true;grid.material.opacity=.42;scene.add(grid);
const add=(c,o)=>new THREE.MeshBasicMaterial({color:c,transparent:true,opacity:o,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide});
const flat=(m,y)=>{m.rotation.x=-Math.PI/2;m.position.y=y;scene.add(m);return m;};
const halo=flat(new THREE.Mesh(new THREE.PlaneGeometry(7,7),new THREE.MeshBasicMaterial({map:radialTex('rgba(79,220,245,.55)'),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false})),.012);
const disc=new THREE.Mesh(new THREE.CylinderGeometry(1.75,1.85,.12,72),new THREE.MeshStandardMaterial({color:0x0d1a2b,roughness:.4,metalness:.6}));disc.position.y=.06;scene.add(disc);
flat(new THREE.Mesh(new THREE.CircleGeometry(1.5,72),new THREE.MeshBasicMaterial({color:0x0f2c45,transparent:true,opacity:.85})),.122);
const ringTop=flat(new THREE.Mesh(new THREE.RingGeometry(1.5,1.68,96),add(0x4fdcf5,.95)),.124);
const ringOut=flat(new THREE.Mesh(new THREE.RingGeometry(2.02,2.06,96),add(0x4fdcf5,.35)),.02);
flat(new THREE.Mesh(new THREE.CircleGeometry(1.05,48),new THREE.MeshBasicMaterial({map:radialTex('rgba(0,0,0,.75)'),transparent:true,depthWrite:false})),.126);

const turn=new THREE.Group();turn.position.y=.12;turn.rotation.y=-.35;scene.add(turn);
const hero=makeHero();dress(hero);turn.add(hero.root);
const emoter=new EmotePlayer(hero);let fx=null;

let camDist=11.6,camDistT=11.6,drag=null,vel=0;
function resize(){const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
new ResizeObserver(resize).observe(stage);resize();
canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX};vel=0;canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x;drag.x=e.clientX;turn.rotation.y+=dx*.012;vel=dx*.012;});
const endDrag=()=>{drag=null;canvas.style.cursor='grab';};
canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);
canvas.addEventListener('wheel',e=>{e.preventDefault();camDistT=Math.min(14,Math.max(7.5,camDistT+e.deltaY*.004));},{passive:false});

/* ---------- Reproductor ---------- */
const player={kind:null,id:null,t0:0,phase:'idle',name:'—'};
const $=id=>document.getElementById(id);
function play(kind,id,name){
  emoter.stop();fx?.dispose();fx=null;hero.root.visible=kind==='emote';hero.root.scale.setScalar(HS);
  if(kind==='emote')emoter.start(EMOTE_BY[id]);else{fx=new DeathFx(DEATH_FX_BY[id],new THREE.Vector3(),2.6*HS);turn.add(fx.group);}
  Object.assign(player,{kind,id,name,dur:durOf(kind,id),t0:performance.now(),phase:'play'});
  $('playName').textContent=name;setBadge(true);
}
function setBadge(live){const b=$('badge');b.classList.toggle('live',live);b.querySelector('span').textContent=live?'REPRODUCIENDO':'EN ESPERA';}

let last=performance.now();
function loop(now){
  requestAnimationFrame(loop);
  const time=now/1000,dt=Math.min(.05,(now-last)/1000);last=now;
  if(!drag){turn.rotation.y+=vel;vel*=.92;}
  camDist+=(camDistT-camDist)*.12;
  const ty=1.85+(11.6-camDist)*.06;camera.position.set(0,ty+1.1,camDist);camera.lookAt(0,ty,0);
  ringTop.material.opacity=.75+Math.sin(time*2.2)*.2;
  const DUR=player.dur||2;let prog=0,elapsed=DUR;
  if(player.phase==='play'){
    const t=(now-player.t0)/(DUR*1000);prog=Math.min(1,t);elapsed=Math.min(DUR,t*DUR);
    const alive=player.kind==='emote'?emoter.update(dt):fx.update(dt);
    if(!alive){fx?.dispose();fx=null;player.phase=player.kind==='emote'?'idle':'respawn';player.t0=now;hero.root.visible=true;setBadge(false);}
  }else if(player.phase==='respawn'){
    prog=1;const a=clamp01((now-player.t0)/350);hero.root.scale.set(HS*(.6+.4*a),HS*a,HS*(.6+.4*a));if(a>=1)player.phase='idle';
  }
  hero.update(time);
  $('playBar').style.width=(prog*100)+'%';
  $('playTime').textContent=(player.phase==='idle'?DUR:elapsed).toFixed(1)+' s';
  renderer.render(scene,camera);
}

/* =========================================================
   UI
   ========================================================= */
const ICONS={
  emote:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.2 2.1 1.8 3.5 1.8s2.5-.6 3.5-1.8"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/></svg>',
  effect:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/></svg>'
};
const PER=6;
const state={tab:new URLSearchParams(location.search).get('f_tab')==='deathFx'?'effect':'emote',sel:{emote:0,effect:0},page:{emote:0,effect:0},confirm:null};
const money=it=>it.cur==='hdf'?Store.data.diamonds:Store.data.gold,coin=it=>`<i class="coin${it.cur==='hdf'?' dia':''}"></i>`,curName=it=>it.cur==='hdf'?'DIAMANTES':'ORO';
let confirmTimer=null,toastTimer=null;
/* todo el catálogo: primero lo tuyo, después lo que puedes conseguir */
const ownedItems=()=>{const l=CATALOG[state.tab].items,own=i=>Store.status(state.tab,i)!=='locked';return[...l.filter(own),...l.filter(i=>!own(i))]};
/* la selección guardada puede no existir ya (cambio de cuenta o de inventario): se vuelve a la primera */
const cur=()=>{const l=ownedItems();return l[state.sel[state.tab]]??l[state.sel[state.tab]=0]};

function renderTabs(){
  $('tabs').innerHTML=Object.entries(CATALOG).map(([k,c])=>{
    const owned=c.items.filter(i=>Store.data.owned.includes(i.id)).length;
    return `<button class="tab${k===state.tab?' on':''}" role="tab" aria-selected="${k===state.tab}" data-k="${k}">${ICONS[k]}${c.label.toUpperCase()}<span class="cnt">${owned}/${c.items.length}</span></button>`;
  }).join('');
  $('tabs').querySelectorAll('.tab').forEach(b=>b.onclick=()=>setTab(b.dataset.k));
}
function statusHTML(it){
  const s=Store.status(state.tab,it);
  if(s==='equipped')return '<span class="st eq"><i class="dot"></i>EQUIPADO</span>';
  if(s==='owned')return '<span class="st own"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="m1.5 6.5 3 3 6-7"/></svg>EN INVENTARIO</span>';
  return `<span class="st price${money(it)<it.price?' short':''}">${coin(it)}${it.price}</span>`;
}
function renderGrid(animate=false){
  const c=CATALOG[state.tab],items=ownedItems(),pages=Math.max(1,Math.ceil(items.length/PER)),pg=state.page[state.tab]=Math.min(state.page[state.tab],pages-1),sel=state.sel[state.tab];
  $('listTitle').textContent=c.label.toUpperCase();
  $('listCount').textContent=`${items.filter(i=>Store.status(state.tab,i)!=='locked').length} DE ${items.length}`;
  const g=$('grid');g.innerHTML='';
  for(let s=0;s<PER;s++){
    const i=pg*PER+s,it=items[i];
    if(!it){const ph=document.createElement('div');ph.className='card ph';g.appendChild(ph);continue;}
    const b=document.createElement('button');
    b.className=`card r-${it.rarity}${i===sel?' sel':''}${animate?' in':''}`;b.style.animationDelay=(s*40)+'ms';
    b.innerHTML=`${it.thumb?`<img class="c-thumb" src="${it.thumb}" alt="">`:''}<div class="c-rar">${RAR[it.rarity].label.toUpperCase()}</div><div class="c-name">${it.name}</div>${statusHTML(it)}`;
    b.onclick=()=>select(i);g.appendChild(b);
  }
  $('pager').classList.toggle('off',pages<2);
  $('pgDots').innerHTML=Array.from({length:pages},(_,i)=>`<i class="${i===pg?'on':''}"></i>`).join(' ');
  $('pgLabel').textContent=`${pg+1} / ${pages}`;
}
function renderDetail(){
  const it=cur(),c=CATALOG[state.tab],s=Store.status(state.tab,it);
  const det=$('det');det.className=`panel det r-${it.rarity}`;
  $('detTag').textContent=`${RAR[it.rarity].label} · ${c.kindLabel}`;
  $('detName').textContent=it.name;$('detDur').textContent=durOf(state.tab,it.id).toFixed(1)+' s';$('detType').textContent=c.type;
  const st=$('detState');st.className='s-'+s;st.textContent={equipped:'Equipado',owned:'En inventario',locked:'Bloqueado'}[s];
  $('detDesc').textContent=it.desc;
  const b=$('btnMain');b.disabled=false;b.className='btn';
  if(s==='equipped'){b.classList.add('done');b.disabled=true;b.innerHTML='<svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="m1.5 6.5 3 3 6-7"/></svg>EQUIPADO';}
  else if(s==='owned'){b.classList.add('primary');b.textContent='EQUIPAR';}
  else if(money(it)>=it.price){
    if(state.confirm===it.id){b.classList.add('confirm');b.innerHTML=`CONFIRMAR COMPRA · ${coin(it)}${it.price}`;}
    else{b.classList.add('buy');b.innerHTML=`COMPRAR · ${coin(it)}${it.price}`;}
  }else{
    b.classList.add('locked');b.innerHTML=`<span><svg width="12" height="14" viewBox="0 0 12 14" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="6" width="10" height="7"/><path d="M3.5 6V4a2.5 2.5 0 0 1 5 0v2"/></svg>&nbsp; ${curName(it)} INSUFICIENTE${it.cur==='hdf'?'S':''}</span><small>${it.price} · faltan ${it.price-money(it)} · conseguir más</small>`;
  }
}
function renderEquipped(){
  $('gold').textContent=Store.data.gold.toLocaleString('es');$('dia').textContent=Store.data.diamonds.toLocaleString('es');
  const name=(k)=>CATALOG[k].items.find(i=>i.id===Store.data.equipped[k])?.name||'—';
  $('eqEmote').textContent=name('emote');$('eqEffect').textContent=name('effect');
}
function renderEmoteSlots(){
  const el=$('emoteSlots'),visible=state.tab==='emote'&&Store.status('emote',cur())!=='locked';
  el.hidden=!visible;
  if(!visible)return;
  const selected=cur()?.id;
  el.innerHTML=Store.data.emoteSlots.map((id,i)=>{
    const item=CATALOG.emote.items.find(x=>x.id===id);
    return `<button class="emote-slot${id===selected?' on':''}" data-slot="${i}" title="${item?`Cambiar ranura ${i+1} por ${item.name}`:`Asignar a ranura ${i+1}`}">
      <small>RANURA ${i+1}</small><b>${item?.name||'VACÍA'}</b></button>`;
  }).join('');
  el.querySelectorAll('.emote-slot').forEach(b=>b.onclick=()=>{
    const slot=Number(b.dataset.slot);
    if(Store.equipSlot(slot,selected)){toast(`Ranura ${slot+1}: ${cur().name}`,'ok');renderAll();}
  });
}
function renderAll(anim=false){renderTabs();renderGrid(anim);renderDetail();renderEmoteSlots();renderEquipped();}

function setTab(k){
  if(k===state.tab)return;state.tab=k;state.confirm=null;renderAll(true);
  const it=cur();play(k,it.id,it.name);
}
function select(i,doPlay=true){
  const items=ownedItems();i=(i+items.length)%items.length;
  state.sel[state.tab]=i;const np=Math.floor(i/PER),pageChanged=np!==state.page[state.tab];state.page[state.tab]=np;state.confirm=null;
  renderGrid(pageChanged);renderDetail();renderEmoteSlots();
  if(doPlay){const it=items[i];play(state.tab,it.id,it.name);}
}
function changePage(d){
  const items=ownedItems(),pages=Math.ceil(items.length/PER);
  const np=(state.page[state.tab]+d+pages)%pages;select(np*PER);
}
function toast(msg,type=''){
  const t=$('toast');t.textContent=msg;t.className='toast show '+type;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.className='toast '+type,2200);
}
function primary(){
  const it=cur(),s=Store.status(state.tab,it);
  if(s==='equipped')return;
  if(s==='owned'){Store.equip(state.tab,it.id);toast(`${it.name} equipado`);renderAll();return;}
  if(money(it)<it.price){const b=$('btnMain');b.classList.remove('shake');void b.offsetWidth;b.classList.add('shake');toast(it.cur==='hdf'?'Diamantes insuficientes':'Oro insuficiente','warn');if(parent!==window)setTimeout(()=>nav(it.cur==='hdf'?'hdf':'oro'),500);return;}
  if(state.confirm!==it.id){state.confirm=it.id;renderDetail();clearTimeout(confirmTimer);confirmTimer=setTimeout(()=>{state.confirm=null;renderDetail();},3500);return;}
  clearTimeout(confirmTimer);state.confirm=null;
  const res=Store.buy(state.tab,it);if(SHOP_TEXT[res.reason]){toast(SHOP_TEXT[res.reason],'warn');renderAll();return;}
  if(res.ok){const l=ownedItems(),i=l.findIndex(x=>x.id===it.id);state.sel[state.tab]=i;state.page[state.tab]=Math.floor(i/PER);toast(`Comprado: ${it.name} · ya puedes equiparlo`,'ok');try{window.top.__wsrAudio?.play('uiCompra')}catch{}renderAll();
    window.dispatchEvent(new CustomEvent('wsr:purchase',{detail:{kind:state.tab,id:it.id,price:it.price}}));}
}
const nav=(to,focus)=>parent.postMessage({type:'wsr:expresiones-nav',to,focus},'*');
function goLobby(){
  if(parent!==window){nav('jugar');return;}
  location.href='index.html'+location.search;
}

$('btnMain').onclick=primary;
$('btnTry').onclick=()=>{const it=cur();play(state.tab,it.id,it.name);};
$('btnRepeat').onclick=()=>{if(player.id)play(player.kind,player.id,player.name);else $('btnTry').click();};
$('pgPrev').onclick=()=>changePage(-1);$('pgNext').onclick=()=>changePage(1);
$('btnLobby').onclick=goLobby;$('btnClose').onclick=goLobby;
$('btnSettings').onclick=()=>{if(parent!==window)nav('ajustes');else location.href='ajustes.html'+location.search;};

addEventListener('keydown',e=>{
  if(e.repeat&&e.key==='Enter')return;
  const i=state.sel[state.tab];
  switch(e.key){
    case 'ArrowRight':select(i+1);break;
    case 'ArrowLeft':select(i-1);break;
    case 'ArrowDown':select(i+2);break;
    case 'ArrowUp':select(i-2);break;
    case 'Enter':primary();break;
    case ' ':e.preventDefault();$('btnTry').click();break;
    case 'q':case 'Q':setTab('emote');break;
    case 'e':case 'E':setTab('effect');break;
    case 'r':case 'R':$('btnRepeat').click();break;
    case 'Escape':goLobby();break;
    default:return;
  }
  e.preventDefault();
});

/* ---------- Arranque ---------- */
makeThumbs();
renderAll(true);
{const it=cur();play(state.tab,it.id,it.name);}
/* un cambio avisa por dos eventos seguidos: se pinta una sola vez y sin repetir la animación de entrada */
let paint=0;const refresh=()=>{Store.load();cancelAnimationFrame(paint);paint=requestAnimationFrame(()=>renderAll());};
LM.on('OnLoadoutUpdated',()=>{dress(hero);refresh();});
LM.on('OnProfileUpdated',refresh);
addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='wsr:visible'&&e.data.on)refresh();});
document.querySelector('.opname').textContent=LM.name;
requestAnimationFrame(loop);
