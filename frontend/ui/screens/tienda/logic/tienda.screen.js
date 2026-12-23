/* tienda · script de pantalla extraído literalmente de tienda.html (línea 208).
   Sólo cambian las rutas de import (./wsr-*.js → src/compat/*). */

import * as THREE from 'three';
import { onLive, isHidden, SHOP_TEXT } from '../../../../game/live/live.js';
import { LoadoutManager as LM, ARMORY, ARMORY_BY, ARMORY_CATS, ARMORY_SKINS, ARMORY_SLOT, ARMORY_GLOW, THEMES, T as TH, SLOTS, palette, themeCost, fullSet,
         CharacterVisualApplier, weaponModel, disposeModel, weaponStudio, weaponEnv, fitDistance, queueThumb, readyThumb, tickArmorySkins, ACCOUNT_NS } from '../../../../compat/wsr-core.js';
import { EMOTES, EMOTE_BY, DEATH_FX, DEATH_FX_BY, emoteDuration, emoteKey } from '../../../../game/cosmetics/expressions';
import { EmotePlayer } from '../../../../game/cosmetics/emote-player';
import { DeathFx, DEATH_KEY } from '../../../../engine/three/fx/death-fx';
import { idleRelease, freeRenderer, sharedThumbs } from '../../../../engine/three/context-guard';
import { warmRender } from '../../../../engine/three/warm';
const EMBED=new URLSearchParams(location.search).has('embed')&&parent!==window;
const $=id=>document.getElementById(id);
const fmt=n=>(n||0).toLocaleString('es');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- Catálogo unificado: armas (antes Equipamiento) + apariencias + ropa (antes Vestuario) ---------- */
const RAR={comun:{n:'COMÚN',c:'#9aa3b5',o:0},raro:{n:'RARO',c:'#58a8ff',o:1},epico:{n:'ÉPICO',c:'#a98bff',o:2},legendario:{n:'LEGENDARIO',c:'#ffb54d',o:3},premium:{n:'PREMIUM',c:'#f3c24f',o:4},secreto:{n:'SECRETO',c:'#ffcf3a',o:5}};
const WR={C:'comun',R:'raro',E:'epico',L:'legendario',S:'secreto'};
const SKIN_RAR={oro:'raro',neon:'epico',magma:'legendario'};
const SKIN_SW={normal:['#5d6876','#19d3ff'],oro:['#e0ae32','#fff1a8'],neon:['#262b58','#24e6ff'],magma:['#3b1c14','#ff5a1a']};
const SKIN_N=Object.fromEntries(ARMORY_SKINS.map(s=>[s[0],s[1]]));
const STAT_N=['DAÑO','PRECISIÓN','CADENCIA','ALCANCE','MOVILIDAD'];
const DESC={melee:'Silenciosa y letal en distancias cortas.',pistola:'Arma de respaldo rápida y fiable.',escopeta:'Domina pasillos y esquinas cerradas.',subfusil:'Alta cadencia para duelos a corta distancia.',rifle:'Equilibrio y precisión para cada duelo.',franco:'Elimina objetivos desde el otro lado del mapa.',explosivo:'Daño de área para romper posiciones.',secreta:'Nadie sabe de dónde salió. Todos la temen.'};
const SLOT_N={pri:'Principal',sec:'Secundaria',melee:'Cuerpo a cuerpo'};
const SECRET_WEAPONS=['w48','w49'];   // Rifle Conejita y Doble Chuleta-Katana
const inCat=(id,cat,k)=>cat===k||(k==='secreta'&&SECRET_WEAPONS.includes(id));
let I={};
function item(id){return I[id]}
function buildCatalog(){I={};
  for(const w of ARMORY){I['w:'+w.id]={k:'w',id:'w:'+w.id,wid:w.id,name:w.name,rar:WR[w.rar],cat:w.cat,price:w.price,cur:'hdf',n:w.n};
    for(const [sk,nm,pr] of ARMORY_SKINS)if(sk!=='normal')I[`s:${w.id}:${sk}`]={k:'s',id:`s:${w.id}:${sk}`,wid:w.id,skin:sk,name:`${w.name} · ${nm}`,rar:SKIN_RAR[sk],cat:w.cat,price:pr,cur:'gold',n:w.n}}
  THEMES.forEach((t,i)=>{if(t.id==='_maniqui')return;const c=themeCost(t.id);I['t:'+t.id]={k:'t',id:'t:'+t.id,theme:t.id,name:'Traje '+t.name,rar:t.rarity,price:c.price,cur:c.cur,n:i}});
  EMOTES.forEach((e,i)=>{const cur=e.price.hdf?'hdf':'gold';I['e:'+e.id]={k:'e',id:'e:'+e.id,emote:e.id,name:e.name,desc:e.desc,rar:e.rarity,price:e.price[cur]||0,cur,n:i}});
  DEATH_FX.forEach((e,i)=>{const cur=e.price.hdf?'hdf':'gold';I['x:'+e.id]={k:'x',id:'x:'+e.id,deathFx:e.id,name:e.name,desc:e.desc,rar:e.rarity,price:e.price[cur]||0,cur,n:i}});
  /* retirados desde el panel: solo los ve quien ya los tiene */
  for(const id in I){const it=I[id];it.off=isHidden(it.k==='s'?'s:'+it.skin:id)}}
buildCatalog();
const owned=it=>it.k==='w'?LM.ownsWeapon(it.wid):it.k==='s'?LM.skinsOf(it.wid).includes(it.skin):it.k==='e'?LM.ownsCosmetic('emote',it.emote):it.k==='x'?LM.ownsCosmetic('deathFx',it.deathFx):LM.owns(it.theme);
const ownedSignature=()=>Object.values(I).filter(owned).map(it=>it.id).sort().join('|');
let lastOwnedSignature=ownedSignature();
const needsWeapon=it=>it.k==='s'&&!LM.ownsWeapon(it.wid);
const bal=cur=>cur==='gold'?LM.gold:LM.hdf;
const curName=(cur,n)=>cur==='gold'?(n===1?'de oro':'de oro'):'diamantes';
const diamondIcon='<svg class="currency-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10l5 6-10 12L2 9z" fill="url(#storeDiamondGradient)"/><path d="M2 9h20M7 3l5 6 5-6M12 9v12M7 3 5 9l7 12 7-12-2-6" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/></svg>';
const priceHTML=(n,cur)=>n?`<span class="price ${cur==='gold'?'g':'d'}">${cur==='gold'?'<span class="currency-gold-icon"></span>':diamondIcon}${fmt(n)}</span>`:'<span class="price f">GRATIS</span>';

/* ---------- Estado de la vista ---------- */
const KEY='wsr-tienda-ui:'+ACCOUNT_NS;
let S={v3:'arma',tab:'destacados',cat:'todas',rar:'todas',skin:'todas',expr:'todos',q:'',hideOwned:false,mine:true,sel:null,sort:'rareza'};
try{Object.assign(S,JSON.parse(localStorage.getItem(KEY)||'{}'))}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}};
let tt;function toast(m){const t=$('toast');t.textContent=m;t.classList.add('s');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('s'),2300)}
function go(to,focus){if(EMBED)parent.postMessage({type:'wsr:tienda-nav',to,focus},'*');
  else if(to==='inventario'){const q=new URLSearchParams(location.search);if(focus)for(const k in focus)q.set('f_'+k,focus[k]);location.href='inventario.html?'+q}
  else if(to==='expresiones')location.href='expresiones.html'+location.search;
  else if(to==='hdf'||to==='oro')toast('Abre la tienda desde el lobby para conseguir diamantes u oro');
  else location.href='index.html'+location.search}
function closeStore(){
  if(EMBED) parent.postMessage({type:'wsr:tienda-close'},'*');
  else location.href='index.html'+location.search;
}
const TABS={destacados:['DESTACADOS','Novedades que cambian cada día. Todo lo que compras va directo a tu inventario.'],armas:['ARMAS',`Las ${ARMORY.length} armas del juego. Cómpralas aquí y equípalas en tu inventario.`],
  apariencias:['APARIENCIAS','Oro, Neón y Magma para tus armas: el mismo modelo que verás en tu inventario y en la partida.'],ropa:['ROPA','Trajes completos de 10 piezas. Al comprarlos puedes combinar sus piezas en tu inventario.'],emotes:['EXPRESIONES','Emotes y efectos de muerte en venta. Los que ya tienes aparecen en tus expresiones.']};

/* ---------- Destacados del día (misma semilla que tenía la tienda del lobby) ---------- */
const todayKey=()=>{const d=new Date();return`${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`};
const daySeed=()=>[...todayKey()].reduce((a,c)=>a*31+c.charCodeAt(0)|0,7)>>>0;
function pick(arr,n,seed){const a=[...arr],o=[];let s=seed||1;while(a.length&&o.length<n){s=s*1103515245+12345>>>0;o.push(a.splice(s%a.length,1)[0])}return o}
const untilMidnight=()=>{const d=new Date(),m=new Date(d);m.setHours(24,0,0,0);const s=Math.max(0,(m-d)/1000|0);return`${String(s/3600|0).padStart(2,'0')}:${String(s/60%60|0).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`};
let FEAT=null;
function featured(){if(FEAT&&FEAT.day===todayKey())return FEAT;const seed=daySeed();
  const w=pick(ARMORY.filter(x=>x.rar!=='S'&&!I['w:'+x.id].off),4,seed).map(x=>'w:'+x.id);
  const t=pick(THEMES.filter(x=>x.id!=='_maniqui'&&x.rarity!=='comun'&&!I['t:'+x.id].off),4,seed+7).map(x=>'t:'+x.id);
  const s=ARMORY.filter(x=>SECRET_WEAPONS.includes(x.id)&&!I['w:'+x.id].off).map(x=>'w:'+x.id);
  return FEAT={day:todayKey(),w,t,s}}

/* ---------- Filtros y lista ---------- */
const chip=(k,v,label,n)=>`<button data-f="${k}" data-v="${v}" class="${S[k]===v?'on':''}">${label}${n!=null?`<i>${n}</i>`:''}</button>`;
function renderFilters(){const f=$('filters');
  if(S.tab==='destacados'){f.innerHTML=`<div class="banner" id="gemBanner"><svg class="gem" viewBox="0 0 64 56" aria-hidden="true"><path d="M16 4h32l14 16-30 34L2 20z" fill="url(#gmA)"/><path d="M2 20h60M16 4l16 16 16-16M32 20v34" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.2"/></svg><div><b>Consigue diamantes</b><small>Paquetes desde US$ 4,99 · también puedes cambiarlos por oro</small></div><div class="sp" style="flex:1"></div><button class="btn p" data-go="hdf">VER PAQUETES</button><button class="btn" data-go="oro">CAMBIAR A ORO</button></div>`;return}
  const own=S.tab==='apariencias'?`<button class="tg ${S.mine?'on':''}" data-t="mine"><span class="bx">${S.mine?'✓':''}</span>SOLO PARA MIS ARMAS</button>`:'';
  let chips='';
  if(S.tab==='armas'){chips=chip('cat','todas','TODAS',ARMORY.length)+Object.entries(ARMORY_CATS).map(([k,n])=>chip('cat',k,n.toUpperCase(),ARMORY.filter(w=>inCat(w.id,w.cat,k)).length)).join('')}
  if(S.tab==='apariencias'){chips=chip('skin','todas','TODAS')+ARMORY_SKINS.filter(s=>s[0]!=='normal').map(([k,n,p])=>chip('skin',k,n.toUpperCase()+' · '+p+' ORO')).join('')}
  if(S.tab==='ropa'){chips=chip('rar','todas','TODOS',THEMES.filter(t=>t.id!=='_maniqui').length)+['comun','raro','epico','legendario','premium'].map(r=>chip('rar',r,RAR[r].n,THEMES.filter(t=>t.rarity===r).length)).join('')}
  if(S.tab==='emotes'){chips=chip('expr','todos','TODOS')+chip('expr','emote','EMOTES')+chip('expr','deathFx','EFECTOS DE MUERTE')+chip('rar','todas','CUALQUIER RAREZA')+['comun','raro','epico','legendario'].map(r=>chip('rar',r,RAR[r].n)).join('')}
  f.innerHTML=`<div class="bar"><label class="srch"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#aab2c6" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="q" type="search" placeholder="Buscar ${S.tab==='emotes'?'emotes y efectos':S.tab==='ropa'?'trajes':S.tab==='apariencias'?'apariencias':'armas'}…" autocomplete="off" value="${esc(S.q)}" aria-label="Buscar"></label>
    ${own}<button class="tg ${S.hideOwned?'on':''}" data-t="hideOwned"><span class="bx">${S.hideOwned?'✓':''}</span>OCULTAR COMPRADO</button>
    <button class="tg" data-t="sort" title="Cambiar orden">ORDEN: ${S.sort==='rareza'?'RAREZA':S.sort==='precio'?'PRECIO':'CATÁLOGO'}</button></div><div class="chips">${chips}</div>`;
  $('q').oninput=e=>{S.q=e.target.value;renderList()}}
function filtered(){let L=Object.values(I).filter(x=>!x.off||owned(x));
  if(S.tab==='armas')L=L.filter(x=>x.k==='w'&&(S.cat==='todas'||inCat(x.wid,x.cat,S.cat)));
  if(S.tab==='apariencias')L=L.filter(x=>x.k==='s'&&(S.skin==='todas'||x.skin===S.skin)&&(!S.mine||LM.ownsWeapon(x.wid)));
  if(S.tab==='ropa')L=L.filter(x=>x.k==='t'&&(S.rar==='todas'||x.rar===S.rar));
  if(S.tab==='emotes')L=L.filter(x=>((x.k==='e'&&S.expr!=='deathFx')||(x.k==='x'&&S.expr!=='emote'))&&(S.rar==='todas'||x.rar===S.rar));
  if(S.hideOwned)L=L.filter(x=>!owned(x));
  const plain=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),q=plain(S.q.trim());if(q)L=L.filter(x=>plain(x.name+' '+(x.k==='e'?'emote animación':x.k==='x'?'efecto de muerte':x.k==='t'?'traje ropa':ARMORY_CATS[x.cat]||'')+' '+(x.desc||'')+' '+RAR[x.rar].n).includes(q));
  const ro=x=>RAR[x.rar].o;
  if(S.sort==='rareza')L.sort((a,b)=>ro(a)-ro(b)||a.n-b.n);else if(S.sort==='precio')L.sort((a,b)=>(a.cur===b.cur?0:a.cur==='gold'?-1:1)||a.price-b.price);else L.sort((a,b)=>a.n-b.n);
  return L}
/* miniaturas: armas con el renderizador común del core; trajes con el mismo operador del juego */
const BLANK='data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const SUITTH=sharedThumbs('trajes'),EXTH=sharedThumbs('expresiones');let STR=null;
function suitThumb(th){if(SUITTH.has(th))return SUITTH.get(th);
  idleRelease('trajes',()=>{const r=STR?.r;STR=null;freeRenderer(r)});if(STR?.r.getContext().isContextLost())STR=null;
  if(!STR){const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setPixelRatio(1);r.setSize(220,240,false);r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1.12;
    const sc=new THREE.Scene();sc.environment=weaponEnv(r);sc.add(new THREE.HemisphereLight(0x9fb4ff,0x1a1030,1.3));const k=new THREE.DirectionalLight(0xffffff,2.6);k.position.set(4,8,7);sc.add(k);const rim=new THREE.DirectionalLight(0x8a5cff,2.4);rim.position.set(-5,4,-5);sc.add(rim);
    const ch=new CharacterVisualApplier();ch.root.rotation.y=-.38;sc.add(ch.root);const cam=new THREE.PerspectiveCamera(24,220/240,.1,60);cam.position.set(0,1.55,9.2);cam.lookAt(0,1.45,0);STR={r,sc,ch,cam}}
  STR.ch.apply(fullSet(th)).setWeapon(null);STR.ch.update(0);STR.r.render(STR.sc,STR.cam);const u=STR.r.domElement.toDataURL('image/png');SUITTH.set(th,u);return u}
const sQ=[];let sBusy=false;
function queueSuit(th,cb){if(SUITTH.has(th))return cb(SUITTH.get(th));sQ.push([th,cb]);if(sBusy)return;sBusy=true;
  setTimeout(function run(){const t0=performance.now();while(sQ.length&&performance.now()-t0<22){const[t,f]=sQ.shift();try{f(suitThumb(t))}catch(e){}}if(sQ.length)setTimeout(run,0);else sBusy=false},0)}
/* primero lo que se está viendo; las demás páginas se preparan después */
const seenFirst=l=>{const a=[...l],on=x=>!x.closest('[data-pg-off]');return[...a.filter(on),...a.filter(x=>!on(x))]};
function hydrate(root){seenFirst(root.querySelectorAll('img[data-th]')).forEach(im=>{const [k,a,b]=im.dataset.th.split('|');im.removeAttribute('data-th');
  const set=u=>{im.src=u;im.closest('.pic')?.querySelector('.load')?.remove()};
  if(k==='t')queueSuit(a,set);else queueThumb(a,b,set)})}
/** Imagen lista de una tarjeta, si ya se generó en cualquier pantalla. */
const readyPic=it=>it.k==='t'?SUITTH.get(it.theme):it.k==='e'?EXTH.get(exKey('e',it.emote)):it.k==='x'?EXTH.get(exKey('x',it.deathFx)):readyThumb(it.wid,it.k==='s'?it.skin:(owned(it)?LM.skinSel(it.wid):'normal'));
const exKey=(k,id)=>k==='x'?'x:'+id:`e:${id}:${LM.weapons.p}:${LM.skinSel(LM.weapons.p)}:${JSON.stringify(LM.suit)}`;
/* emotes y efectos: un solo operador y un solo renderizador; cada imagen se guarda y no se repite */
let EXR=null,exQ=[],exBusy=false;
function exRig(){
  idleRelease('expresiones',()=>{const r=EXR?.r;EXR=null;freeRenderer(r)});
  if(EXR&&!EXR.r.getContext().isContextLost())return EXR;
  const r=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setPixelRatio(1);r.setSize(264,192,false);r.setClearColor(0,0);
  r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1.3;
  const sc=new THREE.Scene(),cam=new THREE.PerspectiveCamera(30,264/192,.1,50);cam.position.set(0,1.55,6.9);cam.lookAt(0,1.4,0);
  sc.add(new THREE.HemisphereLight(0xdbe7ff,0x2a2346,2.1));
  const key=new THREE.DirectionalLight(0xffffff,3.2);key.position.set(3,6,5);sc.add(key);const rim=new THREE.DirectionalLight(0x4fe9f2,2.8);rim.position.set(-4,3,-4);sc.add(rim);
  const hero=new CharacterVisualApplier();hero.apply(LM.suit).setWeapon(LM.weapons.p,LM.skinSel(LM.weapons.p));sc.add(hero.root);
  return EXR={r,sc,cam,hero,pl:new EmotePlayer(hero)}}
function exThumb(k,id){const key=exKey(k,id);if(EXTH.has(key))return EXTH.get(key);
  const x=exRig();let fx=null;x.hero.root.visible=k==='e';
  if(k==='e'){const def=EMOTE_BY[id];x.pl.start(def);x.pl.update(emoteKey(def));x.hero.update(0)}
  else{const def=DEATH_FX_BY[id];fx=new DeathFx(def,new THREE.Vector3(0,0,0),2.6);x.sc.add(fx.group);fx.update(DEATH_KEY[def.style])}
  x.r.render(x.sc,x.cam);x.pl.stop();fx?.dispose();
  if(x.r.getContext().isContextLost())return null;
  const u=x.r.domElement.toDataURL('image/png');EXTH.set(key,u);return u}
function renderExpressionThumbs(root){
  exQ=seenFirst(root.querySelectorAll('img[data-ex]'));if(exBusy||!exQ.length)return;exBusy=true;
  setTimeout(function run(){const t0=performance.now();
    while(exQ.length&&performance.now()-t0<18){const im=exQ.shift();if(!im.isConnected)continue;const[k,id]=im.dataset.ex.split('|');
      let u=null;try{u=exThumb(k,id)}catch(e){console.warn('Miniatura no disponible',id,e)}if(u){im.src=u;im.closest('.pic')?.querySelector('.load')?.remove()}}
    if(exQ.length)setTimeout(run,4);else exBusy=false},0)}
function picHTML(it,th){const u=readyPic(it);if(u)return`<img alt="" src="${u}">`;
  return`<img alt="" src="${BLANK}" ${it.k==='e'||it.k==='x'?`data-ex="${th}"`:`data-th="${th}"`}><span class="load" style="position:absolute">CARGANDO…</span>`}
function cardHTML(it){const r=RAR[it.rar],own=owned(it),sel=S.sel===it.id,th=it.k==='t'?`t|${it.theme}`:it.k==='e'?`e|${it.emote}`:it.k==='x'?`x|${it.deathFx}`:`w|${it.wid}|${it.k==='s'?it.skin:(own?LM.skinSel(it.wid):'normal')}`;
  const kind=it.k==='w'?ARMORY_CATS[it.cat]:it.k==='s'?'APARIENCIA':it.k==='e'?'EMOTE':it.k==='x'?'EFECTO DE MUERTE':'TRAJE COMPLETO';
  const ft=own?`<span class="own">↓ OBTENIDO</span><span class="inv">LISTO</span>`:`${priceHTML(it.price,it.cur)}${needsWeapon(it)?'<span class="need">REQUIERE EL ARMA</span>':''}`;
  return`<button class="card ${own?'owned':''} ${sel?'sel':''}" data-id="${esc(it.id)}" style="--rc:${r.c}" aria-label="${esc(it.name)}${own?' (comprado)':''}">
    <span class="r">${r.n} · ${esc(kind.toUpperCase())}</span>${own?'<span class="ok" aria-hidden="true">✓</span>':''}
    <span class="pic">${picHTML(it,th)}</span>
    <span class="n">${esc(it.name)}</span><span class="ft">${ft}</span></button>`}
function section(title,sub,items){return`<div class="sec"><h2>${title}</h2><small>${sub}</small></div><div class="grid">${items.length?items.map(cardHTML).join(''):'<div class="empty">Nada por aquí.</div>'}</div>`}
function renderList(){const el=$('list');el.dataset.tab=S.tab;
  if(S.tab==='destacados'){const F=featured(),eq=LM.weapons.p;
    const sk=ARMORY_BY[eq]?ARMORY_SKINS.filter(s=>s[0]!=='normal').map(s=>I[`s:${eq}:${s[0]}`]):[];
    el.innerHTML=section('ARMAS SECRETAS','Rareza S · siempre disponibles aquí',F.s.map(item))+section('ARMAS DEL DÍA',`Nueva rotación en <span class="tm">${untilMidnight()}</span>`,F.w.map(item))+
      (sk.length?section('APARIENCIAS PARA TU '+esc(I['w:'+eq].name.toUpperCase()),'Tu arma principal · se pagan con oro',sk):'')+
      section('TRAJES DEL DÍA','Raros con oro · Épicos o superiores con diamantes',F.t.map(item))}
  else{const L=filtered();
    const sub=S.tab==='armas'?'Se pagan con diamantes':S.tab==='apariencias'?(S.mine?'Mostrando apariencias de las armas que tienes':'Para comprar una apariencia necesitas el arma'):S.tab==='emotes'?'Los emotes y efectos comprados siguen visibles como obtenidos.':'Comunes gratis · Raros con oro · Épicos o superiores con diamantes';
    const own=L.filter(owned).length;
    el.innerHTML=section(`${L.length} ${S.tab==='ropa'?'TRAJES':S.tab==='apariencias'?'APARIENCIAS':S.tab==='emotes'?'EMOTES Y EFECTOS':'ARMAS'} · ${own} COMPRADOS`,sub,L)}
  markSel();clearTimeout(hydT);hydT=setTimeout(()=>{hydrate(el);renderExpressionThumbs(el)},40)}
let hydT=0;
/* el panel de la derecha acompaña a la pestaña: si lo elegido no está en la lista, pasa a lo primero que se ve */
function followList(){if(S.tab==='destacados')return;const L=filtered();const it=I[S.sel];if(!L.length||L.some(x=>x.id===S.sel||it?.k==='s'&&S.tab==='armas'&&x.wid===it.wid))return;S.sel=L[0].id;save();renderDetail()}
function markSel(){/* con una apariencia elegida en ARMAS, la tarjeta marcada es la de su arma */
  const it=I[S.sel],id=it?.k==='s'&&!document.querySelector(`#list .card[data-id="${CSS.escape(S.sel)}"]`)?'w:'+it.wid:S.sel;document.querySelectorAll('#list .card').forEach(c=>c.classList.toggle('sel',c.dataset.id===id))}
function renderTop(){$('gold').textContent=fmt(LM.gold);$('dia').textContent=fmt(LM.hdf);
  document.querySelectorAll('#nav [data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===S.tab));
  const ow=ARMORY.filter(w=>LM.ownsWeapon(w.id)).length,sk=ARMORY.reduce((a,w)=>a+LM.skinsOf(w.id).length-1,0),ro=THEMES.filter(t=>LM.owns(t.id)).length,em=EMOTES.filter(e=>LM.ownsCosmetic('emote',e.id)).length+DEATH_FX.filter(e=>LM.ownsCosmetic('deathFx',e.id)).length;
  $('nArmas').textContent=`${ow}/${ARMORY.length}`;$('nSkins').textContent=`${sk}/${ARMORY.length*3}`;$('nRopa').textContent=`${ro}/${THEMES.length}`;$('nEmotes').textContent=`${em}/${EMOTES.length+DEATH_FX.length}`;
  $('hTab').textContent=TABS[S.tab][0];$('hSub').textContent=TABS[S.tab][1]}

/* ---------- Detalle con vista 3D (mismo modelo que el inventario) ---------- */
const dv=$('dv');let R3=null;
try{R3=new THREE.WebGLRenderer({antialias:true,alpha:true});R3.setPixelRatio(Math.min(devicePixelRatio,2));R3.outputColorSpace=THREE.SRGBColorSpace;R3.toneMapping=THREE.ACESFilmicToneMapping;R3.toneMappingExposure=1.15;dv.prepend(R3.domElement);warmRender(R3)}catch(e){R3=null}
const sc=new THREE.Scene(),cam=new THREE.PerspectiveCamera(28,1,.1,200);let L3=null;
if(R3){sc.environment=weaponEnv(R3);L3=weaponStudio(sc)}
const dch=new CharacterVisualApplier();
const emoter=new EmotePlayer(dch);
const shadow=new THREE.Mesh(new THREE.CircleGeometry(1,48),new THREE.MeshBasicMaterial({color:0,transparent:true,opacity:.4}));shadow.rotation.x=-Math.PI/2;sc.add(shadow);
let dObj=null,dMode='w',yaw=-.55,drag=null,spin=true,pop=1,emoteId=null,emoteLoopAt=0,deathFx=null,deathFxId=null,fxT=0,last3DFrame=performance.now();
function size3(){if(!R3)return;const w=dv.clientWidth,h=dv.clientHeight;if(!w)return;R3.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()}
new ResizeObserver(size3).observe(dv);
dv.addEventListener('pointerdown',e=>{if(e.target.closest('#v3'))return;drag={x:e.clientX,y:yaw};dv.setPointerCapture(e.pointerId);spin=false});
dv.addEventListener('pointermove',e=>{if(drag)yaw=drag.y+(e.clientX-drag.x)*.013});
let spinT;for(const ev of ['pointerup','pointercancel','lostpointercapture'])dv.addEventListener(ev,()=>{if(!drag)return;drag=null;clearTimeout(spinT);spinT=setTimeout(()=>{if(!drag)spin=true},1800)});
let lastShown=null;
function show3D(it,skin){emoter.stop();deathFx?.dispose();deathFx=null;dch.root.visible=true;dch.root.scale.setScalar(1);if(!R3){const fb=dv.querySelector('.fb')||dv.appendChild(Object.assign(document.createElement('div'),{className:'fb'}));if(it.k==='e'||it.k==='x'){fb.innerHTML='<span class="emote-preview">✦</span>';return}fb.innerHTML='<img alt="">';const im=fb.firstChild;
   if(it.k==='t')queueSuit(it.theme,u=>im.src=u);else queueThumb(it.wid,skin,u=>im.src=u);return}
  R3.domElement.hidden=false;dv.querySelector('.emote-preview')?.remove();
  if(dObj){sc.remove(dObj);if(dObj!==dch.root)disposeModel(dObj)}
  /* operador: trajes con tu arma principal, o tu traje con el arma/apariencia que miras. Mismas animaciones tácticas que el lobby */
  if(it.k==='e'){dMode='e';const p=LM.weapons.p;
    dch.apply(LM.suit).setWeapon(p,LM.skinSel(p));dch.root.visible=true;dch.root.scale.setScalar(1);dObj=dch.root;dObj.position.set(0,0,0);dObj.rotation.y=yaw*.8;
    L3.tint('normal');shadow.position.set(0,0,0);shadow.scale.set(1.2,1.2,1);emoteId=it.emote;emoter.start(EMOTE_BY[emoteId]);emoteLoopAt=performance.now()+emoteDuration(EMOTE_BY[emoteId])*1000+500}
  else if(it.k==='x'){dMode='x';dch.apply(LM.suit).setWeapon(LM.weapons.p,LM.skinSel(LM.weapons.p));dch.root.visible=true;dch.root.scale.setScalar(1);dObj=dch.root;dObj.position.set(0,0,0);dObj.rotation.y=-.35;L3.tint('normal');
    deathFxId=it.deathFx;fxT=.45;shadow.position.set(0,0,0);shadow.scale.set(1.2,1.2,1)}
  else if(it.k==='t'||S.v3==='operador'){dMode='t';const p=LM.weapons.p;
    if(it.k==='t')dch.apply(fullSet(it.theme)).setWeapon(p,LM.skinSel(p));else dch.apply(LM.suit).setWeapon(it.wid,skin);
    dch.root.scale.setScalar(1);dObj=dch.root;dObj.position.set(0,0,0);L3.tint(it.k==='t'?'normal':skin);if(it.k==='t')L3.rim.color.set(RAR[it.rar].c);shadow.position.set(0,0,0);shadow.scale.set(1.2,1.2,1);
    if(lastShown!==it.id)setTimeout(()=>dch.play(it.k==='t'?'scan':'check'),500)}
  else{dMode='w';dObj=weaponModel(it.wid,skin);dObj.userData.k=dObj.scale.x;L3.tint(skin);shadow.position.set(0,-1.6,0);shadow.scale.set(5.5,1.6,1)}
  sc.add(dObj);if(lastShown!==it.id)pop=0;lastShown=it.id}
const swatch=k=>`linear-gradient(135deg,${SKIN_SW[k][0]} 55%,${SKIN_SW[k][1]} 55%)`;
function renderDetail(refreshPreview=true){let it=I[S.sel];if(!it){it=I[featured().w[0]];S.sel=it.id}
  const r=RAR[it.rar],own=owned(it),w=it.k!=='t'?ARMORY_BY[it.wid]:null,skin=it.k==='s'?it.skin:'normal';
  $('dKind').textContent=it.k==='w'?'ARMA · '+SLOT_N[w.slot].toUpperCase():it.k==='s'?'APARIENCIA DE ARMA':it.k==='e'?'EXPRESIÓN · EMOTE':it.k==='x'?'EXPRESIÓN · EFECTO':'ROPA · TRAJE COMPLETO';
  $('dRar').textContent=r.n;$('dRar').style.color=r.c;$('dRar').style.borderColor=r.c+'88';$('dRar').style.background=r.c+'1c';
  $('dName').textContent=it.name.toUpperCase();
  $('dType').textContent=it.k==='t'?`${SLOTS.length} piezas · se combinan pieza a pieza en tu inventario`:it.k==='e'?'Animación de personaje':it.k==='x'?'Efecto de partículas 3D':`${ARMORY_CATS[w.cat]} · ${SLOT_N[w.slot]}`;
  $('dDesc').textContent=it.k==='t'?'Incluye todas las piezas del conjunto. Puedes mezclarlas con otros trajes y teñirlas en tu inventario.':it.k==='s'?`Apariencia ${SKIN_N[skin]} para ${w.name}. Se verá igual en tu inventario, en el lobby y en la partida.`:it.k==='e'||it.k==='x'?it.desc:DESC[w.cat];
  $('dStats').innerHTML=w?STAT_N.map((n,k)=>`<div class="stat cap"><span>${n}</span><span class="b"><i data-w="${w.st[k]}"></i></span><b>${w.st[k]}</b></div>`).join(''):'';
  requestAnimationFrame(()=>document.querySelectorAll('#dStats i').forEach(i=>i.style.width=i.dataset.w+'%'));
  /* apariencias del arma: se prueban aquí y cada una se compra por separado */
  if(it.k==='e'||it.k==='x')$('dExtra').innerHTML=`<div class="vl">${it.k==='e'?'ANIMACIÓN':'EFECTO 3D'}</div><div class="pcs"><span>LOBBY</span><span>SALA</span><span>PARTIDA</span></div>`;
  else if(w){const ownW=LM.ownsWeapon(w.id),mine=LM.skinsOf(w.id);
    $('dExtra').innerHTML=`<div class="vl">APARIENCIAS · TOCA PARA VERLA</div><div class="vars">${ARMORY_SKINS.map(([k,n,p])=>{const o=k==='normal'?ownW:mine.includes(k);
      return`<button data-skin="${k}" class="${k===skin?'on':''}" aria-label="${n}"><i style="background:${swatch(k)}"></i>${n.toUpperCase()}<em class="${o?'o':''}">${o?'✓ TUYA':k==='normal'?'CON EL ARMA':fmt(p)+' ORO'}</em></button>`}).join('')}</div>`}
  else $('dExtra').innerHTML=`<div class="vl">PIEZAS INCLUIDAS</div><div class="pcs">${SLOTS.map(s=>`<span>${esc(s.name.split(' /')[0].toUpperCase())}</span>`).join('')}</div>`;
  /* botón principal */
  const b=$('dBuy'),sec=$('dSec'),note=$('dNote');b.disabled=false;note.textContent='';
  if(own){b.className='cta done';b.innerHTML='↓ OBTENIDO';sec.hidden=false;sec.textContent=it.k==='e'||it.k==='x'?'VER MIS EXPRESIONES':'VER EN MI INVENTARIO · EQUIPAR';note.textContent=exp(it)?'Ya es tuyo. Listo para tu rueda de expresiones.':'Ya está en tu inventario. Listo para equipar.'}
  else if(needsWeapon(it)){const a=ARMORY_BY[it.wid];b.className='cta '+(LM.hdf>=a.price?'':'no');b.innerHTML=`PRIMERO COMPRA EL ARMA · ${priceHTML(a.price,'hdf')}`;sec.hidden=true;note.textContent='Las apariencias se aplican sobre un arma que ya tengas.'}
  else{const can=bal(it.cur)>=it.price;b.className='cta '+(!can?'no':it.cur==='gold'?'g':'');b.innerHTML=can?(it.price?`COMPRAR · ${priceHTML(it.price,it.cur)}`:'OBTENER GRATIS'):`TE FALTAN ${fmt(it.price-bal(it.cur))} ${it.cur==='gold'?'DE ORO':'DIAMANTES'}`;
    sec.hidden=true;note.textContent=exp(it)?'Al comprarlo pasa directo a tus expresiones.':'Al comprarlo pasa directo a tu inventario.'}
  $('v3').hidden=it.k==='t'||it.k==='e'||it.k==='x';document.querySelectorAll('#v3 button').forEach(b=>b.classList.toggle('on',b.dataset.v3===S.v3));
  if(refreshPreview)show3D(it,skin);markSel()}

/* ---------- Compra ---------- */
const modal=$('modal'),box=$('box');
function closeModal(){modal.classList.remove('s');box.classList.remove('win')}
$('mX').onclick=closeModal;modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
function artFor(it,cb){if(it.k==='e'||it.k==='x'){let u=null;try{u=exThumb(it.k,it.k==='e'?it.emote:it.deathFx)}catch(e){}if(u)return cb(u);cb('data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="72" text-anchor="middle" font-size="72" fill="#5ee4ea">${it.k==='e'?'✦':'✸'}</text></svg>`));return}if(it.k==='t')queueSuit(it.theme,cb);else queueThumb(it.wid,it.k==='s'?it.skin:'normal',cb)}
function openModal({k,title,it,price,note,buttons,win}){$('mK').textContent=k;$('mT').textContent=title;$('mP').innerHTML=price||'';$('mN').textContent=note||'';
  const art=$('mArt');art.innerHTML='';if(it){const im=new Image();im.alt='';art.append(im);artFor(it,u=>im.src=u)}
  box.style.setProperty('--mg',it&&(it.k==='w'||it.k==='s')?(ARMORY_GLOW[it.skin||'normal']):RAR[it?.rar||'comun'].c);
  $('mRow').innerHTML='';buttons.forEach(([t,cls,fn])=>{const bt=document.createElement('button');bt.className='btn '+cls;bt.textContent=t;bt.onclick=fn;$('mRow').append(bt)});
  box.classList.toggle('win',!!win);modal.classList.add('s');$('mRow').lastChild?.focus()}
function missing(cur,n){openModal({k:'SALDO INSUFICIENTE',title:`Te faltan ${fmt(n)} ${cur==='gold'?'de oro':'diamantes'}`,note:cur==='gold'?'El oro se gana con misiones, el pase y eventos. También puedes cambiar diamantes por oro.':'Los diamantes son la moneda premium.',
  buttons:[['CANCELAR','',closeModal],[cur==='gold'?'CAMBIAR DIAMANTES':'CONSEGUIR DIAMANTES','p',()=>{closeModal();go(cur==='gold'?'oro':'hdf')}]]})}
function ask(it){
  let target=it,cost=it.price,cur=it.cur;
  if(needsWeapon(it)){target=I['w:'+it.wid];cost=target.price;cur='hdf'}
  if(bal(cur)<cost)return missing(cur,cost-bal(cur));
  openModal({k:'CONFIRMAR COMPRA',title:target.name,it:target,price:cost?priceHTML(cost,cur):'<span class="price f">GRATIS</span>',note:target!==it?`Necesitas el arma para usar «${it.name}». Después podrás comprar la apariencia.`:exp(it)?'Irá directo a tus expresiones. Allí podrás ponerlo en tu rueda.':'Irá directo a tu inventario. Allí podrás equiparlo.',
    buttons:[['CANCELAR','',closeModal],['CONFIRMAR',cur==='gold'?'g':'p',()=>buy(target,target!==it?it:null)]]})}
const exp=it=>it.k==='e'||it.k==='x';
function buy(it,then){const r=it.k==='w'?LM.purchaseWeapon(it.wid,{equip:false}):it.k==='s'?LM.purchaseWeaponSkin(it.wid,it.skin,{equip:false}):it.k==='e'?LM.purchaseCosmetic('emote',it.emote,{equip:false}):it.k==='x'?LM.purchaseCosmetic('deathFx',it.deathFx,{equip:false}):LM.purchaseTheme(it.theme);
  if(!r.ok){if(r.reason==='coins')return missing(r.cur,r.missing);closeModal();return toast(r.reason==='owned'?'Ya lo tienes en tu inventario':SHOP_TEXT[r.reason]||'No se pudo completar la compra')}
  const sel=it.k==='t'?'set:'+it.theme:it.k==='s'?`skin:${it.wid}:${it.skin}`:'w:'+it.wid;
  openModal({k:'¡COMPRA COMPLETADA!',title:it.name,it,price:`<span class="own" style="font-size:14px">✓ AÑADIDO A ${exp(it)?'TUS EXPRESIONES':'TU INVENTARIO'}</span>`,note:then?`Ya puedes comprar «${then.name}».`:exp(it)?'Ponlo en una ranura de tu rueda desde Expresiones.':'Aparece en la tienda como comprado y en tu inventario como equipable.',win:true,
    buttons:[['SEGUIR COMPRANDO','',closeModal],then?['COMPRAR LA APARIENCIA','p',()=>{closeModal();S.sel=then.id;save();renderDetail();ask(then)}]:['IR A EQUIPARLO','p',()=>{closeModal();if(exp(it))go('expresiones',it.k==='x'?{tab:'deathFx'}:undefined);else go('inventario',{sel})}]]});try{window.top.__wsrAudio?.play('uiCompra')}catch{}
  toast(`${it.name}: comprado`)}
$('dBuy').onclick=()=>{const it=I[S.sel];if(!it||owned(it))return;ask(it)};
$('dSec').onclick=()=>{const it=I[S.sel];if(!it)return;if(it.k==='e'||it.k==='x')return go('expresiones',it.k==='x'?{tab:'deathFx'}:undefined);go('inventario',{sel:it.k==='t'?'set:'+it.theme:it.k==='s'?`skin:${it.wid}:${it.skin}`:'w:'+it.wid})};
$('v3').onclick=e=>{const b=e.target.closest('[data-v3]');if(!b)return;S.v3=b.dataset.v3;save();lastShown=null;renderDetail()};
$('dExtra').onclick=e=>{const b=e.target.closest('[data-skin]');if(!b)return;const it=I[S.sel],k=b.dataset.skin;S.sel=k==='normal'?'w:'+it.wid:`s:${it.wid}:${k}`;save();renderDetail()};

/* ---------- Eventos de la interfaz ---------- */
$('nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(!b)return;setTab(b.dataset.tab)};
function setTab(t){if(t!==S.tab)S.rar='todas';S.tab=t;S.q='';if(t==='destacados'){const k=I[S.sel]?.k;if(k!=='w'&&k!=='t'){S.sel=featured().s[0]||featured().w[0];renderDetail()}}save();renderTop();renderFilters();renderList();followList();scrollTo({top:0,behavior:'smooth'})}
$('filters').onclick=e=>{const g=e.target.closest('[data-go]');if(g)return go(g.dataset.go);
  const c=e.target.closest('[data-f]');if(c){S[c.dataset.f]=c.dataset.v;save();renderFilters();renderList();followList();return}
  const t=e.target.closest('[data-t]');if(!t)return;const k=t.dataset.t;
  if(k==='sort')S.sort={rareza:'precio',precio:'catalogo',catalogo:'rareza'}[S.sort];else S[k]=!S[k];save();renderFilters();renderList();followList()};
$('list').onclick=e=>{const c=e.target.closest('.card');if(!c)return;S.sel=c.dataset.id;save();renderDetail();if(innerWidth<1100)$('dv').scrollIntoView({behavior:'smooth',block:'center'})};
$('list').ondblclick=e=>{const c=e.target.closest('.card');if(!c)return;const it=I[c.dataset.id];if(it&&!owned(it))ask(it)};
$('bInv').onclick=()=>go('inventario');$('bExpressions').onclick=()=>go('expresiones');$('bBack').onclick=$('bClose').onclick=closeStore;
$('diaAdd').onclick=()=>go('hdf');$('goldAdd').onclick=()=>go('oro');
addEventListener('keydown',e=>{if(e.key==='Escape'){if(modal.classList.contains('s'))closeModal();else closeStore()}});
function applyFocus(f){if(!f)return;if(f.tab&&TABS[f.tab])S.tab=f.tab;
  if(f.wid&&ARMORY_BY[f.wid]){S.sel=f.skin&&f.skin!=='normal'?`s:${f.wid}:${f.skin}`:'w:'+f.wid;if(!f.tab)S.tab=f.skin&&f.skin!=='normal'?'apariencias':'armas'}
  if(f.theme&&TH[f.theme]){S.sel='t:'+f.theme;if(!f.tab)S.tab='ropa'}
  if(S.tab==='apariencias'&&f.wid&&!LM.ownsWeapon(f.wid))S.mine=false;
  if(S.tab==='armas'&&f.wid)S.cat='todas';
  S.q='';save();all()}
{const q=new URLSearchParams(location.search),f={};for(const[k,v]of q)if(k.startsWith('f_'))f[k.slice(2)]=v;if(Object.keys(f).length)applyFocus(f)}
let visible=true;
addEventListener('message',e=>{if(e.source!==parent)return;const d=e.data||{};if(d.type==='wsr:visible'){visible=!!d.on;if(visible)all()}if(d.type==='wsr:focus')applyFocus(d)});
LM.on('OnProfileUpdated',()=>{
  renderTop();
  const signature=ownedSignature();
  if(signature!==lastOwnedSignature){lastOwnedSignature=signature;renderList()}
  renderDetail(false)
});
LM.on('OnLoadoutUpdated',()=>renderDetail());
/* lo guardado puede apuntar a algo que ya no existe en el catálogo */
if(!TABS[S.tab])S.tab='destacados';if(S.sel&&!I[S.sel])S.sel=null;
function all(){renderTop();renderFilters();renderList();renderDetail()}
/* precios y artículos nuevos desde el panel, sin salir de la tienda */
{let first=true;onLive(()=>{if(first){first=false;return}queueMicrotask(()=>{buildCatalog();FEAT=null;all()})})}
setInterval(()=>{if(S.tab==='destacados')document.querySelectorAll('#list .tm').forEach(x=>x.textContent=untilMidnight())},1000);
/* bucle 3D */
function loop(t){requestAnimationFrame(loop);if(!R3||!visible||document.hidden||!dObj)return;
  if(spin&&!drag)yaw+=.006;pop=Math.min(1,pop+.05);const e=1-Math.pow(1-pop,3);tickArmorySkins(t);
  const now=performance.now(),dt=Math.min(.05,(now-last3DFrame)/1000);last3DFrame=now;
  if(dMode==='w'){dObj.rotation.set(.14,yaw,0);dObj.position.y=Math.sin(t/700)*.12;dObj.scale.setScalar(dObj.userData.k*(.82+.18*e));
    const d=fitDistance(dObj.userData.size,cam.aspect,.82,.6,28);cam.position.set(0,.6,d);cam.lookAt(0,0,0)}
  else if(dMode==='e'){emoter.update(dt);dch.update(t/1000);if(!emoter.playing&&now>=emoteLoopAt){emoter.start(EMOTE_BY[emoteId]);emoteLoopAt=now+emoteDuration(EMOTE_BY[emoteId])*1000+500}dObj.scale.setScalar(.85+.15*e);cam.position.set(0,1.55,7.6);cam.lookAt(0,1.4,0)}
  else if(dMode==='x'){dch.update(t/1000);
    /* operador en pie → efecto → reaparece creciendo en cuanto termina: nunca queda el recuadro vacío */
    if(deathFx){if(!deathFx.update(dt)){deathFx.dispose();deathFx=null;fxT=1.7;pop=0;dObj.visible=true}}
    else if((fxT-=dt)<=0){deathFx=new DeathFx(DEATH_FX_BY[deathFxId],new THREE.Vector3(0,0,0),2.6);sc.add(deathFx.group);dObj.visible=false}
    dObj.scale.set(.85+.15*e,.35+.65*e,.85+.15*e);cam.position.set(0,1.55,7.6);cam.lookAt(0,1.4,0)}
  else{dObj.rotation.y=yaw*.8;dch.update(t/1000);dObj.scale.setScalar(.85+.15*e);cam.position.set(0,1.55,7.6);cam.lookAt(0,1.4,0)}
  R3.render(sc,cam)}
all();size3();requestAnimationFrame(loop);
