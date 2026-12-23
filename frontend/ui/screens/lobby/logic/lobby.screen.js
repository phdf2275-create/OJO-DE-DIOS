/* Lobby. Composición, controles de chat e iluminación en hud/ y scene/. */

import { REPORT_REASONS, canReport, reportPlayer } from '../../../../platform/live/live-client';
import * as THREE from 'three';
import {installChatToggle} from '../hud/logic/chat.js';
import {hangarSurface,installLighting} from '../scene/lighting.js';
import {setupLobbyRenderer} from '../scene/presentation.js';
import {lowerQualityAfterLowFps} from '../../../../core/config/presentation.js';
import { logout, SESSION, playerCode, normalizeCode } from '../../../../compat/wsr-core.js';
import * as EV from '../../../../compat/wsr-events.js';
import { idleRelease, freeRenderer } from '../../../../engine/three/context-guard';
import { warmRender } from '../../../../engine/three/warm';
import * as MI from '../../../../compat/wsr-missions.js';
import { T, WEAPON_SLOTS, buildWeapon, weaponName, weaponInfo, armorySkin, ARMORY_BY, ACCOUNT_NS, buildArmoryModel, weaponModel, tickArmorySkins,
         CharacterVisualApplier, LoadoutManager as LM, RoomSync, fullSet, isFullSet, palette,
         ARMORY, ARMORY_RAR, ARMORY_CATS, ARMORY_SKINS, HDF_PACKS, GOLD_PER_HDF, themeCost, queueThumb } from '../../../../compat/wsr-core.js';
import '../../../../game/loadout/loadout-bus';   /* [fuente única] OnLoadoutUpdated → bus común */
import { EmotePlayer } from '../../../../game/cosmetics/emote-player';
import { EMOTE_BY } from '../../../../game/cosmetics/expressions';
import { MAP_POOL, FORMAT_MAX, combatRules } from '../../../../game/match/match-rules';
import { getStats } from '../../../../game/stats/player-stats';
import { apiUrl, call } from '../../../../platform/cloud/cloud-api';
import { lobbyBoards, seasonPrize } from '../../../../game/leaderboards/ranking-data.js';
import { unread as unreadMail } from '../../../../game/mail/mailbox.js';
import { ME_KEY, LIVE_KEY, SHOP_TEXT, cfg as liveCfg, maintenance, muted as liveMuted, onLive, queueOff, xpEvent } from '../../../../game/live/live.js';
import { openPassState, savePass, matchEvent } from '../../../../game/season/pass-engine.js';
import { season, seasonNumber, pad2, countdown } from '../../../../game/season/season.ts';
import { installLobbyFeatures, displayName, aliasOf, cardActions, nextRankedMap, matchChests, openPrivate as openPrivateAdv, salasShown } from './lobby.features.ts';
const $=id=>document.getElementById(id);
const store={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const H=(t,a={},...k)=>{const e=document.createElement(t);for(const x in a)x==='on'?e.addEventListener('click',a[x]):e.setAttribute(x,a[x]);k.forEach(c=>e.append(c));return e};

/* ================= DATOS (de muestra) ================= */
const MAPS=[...MAP_POOL];
/* Salas siempre abiertas contra bots: [nombre, formato, mapa, plazas, reglas] */
const ROOMS=[['Cyber Arena','2v2','Metrópolis en Ruinas',4,{allowedCats:['rifle','subfusil']}],['Operación Estación','4v4','Estación 07',8,{allowedCats:['melee','pistola','escopeta','subfusil','rifle','franco']}],['Todos contra todos','Libre','Mina de Cristal',8],['Asalto al Cañón','8v8','Fortaleza del Cañón',16],['Batalla Total','6v6','Fortaleza del Cañón',12,{allowedCats:['rifle','franco']}]];
const TIER={ELITE:'#f5c542',MAESTRO:'#c88bff',DIAMANTE:'#35d6ff',PLATINO:'#3ef0c8'};
const {rango:TOP_RANK,kills:TOP_KILLS}=lobbyBoards();
/* Jugadores conocidos (de ejemplo): nivel, rango, estado y traje para cuando se unen al equipo */
const PEOPLE={Nova:{lv:42,tier:'Maestro',div:1,c:'#35d6ff',st:'on',th:'ninja'},Ghost:{lv:38,tier:'Diamante',div:2,c:'#f5c542',st:'on',th:'samurai'},Vortex:{lv:47,tier:'Élite',div:1,c:'#3ee08f',st:'on',th:'vikingo'},Kairo:{lv:29,tier:'Oro',div:3,c:'#ff8a5c',st:'on',th:'rey'},Blitz:{lv:33,tier:'Platino',div:2,c:'#c88bff',st:'on',th:'ninja'},Phantom:{lv:61,tier:'Élite',div:1,c:'#ffd76a',st:'game',th:'samurai'},Reaper:{lv:58,tier:'Maestro',div:1,c:'#ff6b7a',st:'off',th:'vikingo'}};
const REPLIES=['¡Vamos!','Me apunto 👊','¿Ranked o casual?','Yo llevo la sniper','gg la última','Invítame al grupo','Estación 07 otra vez 😅','listo en 1 min'];
const S={view:'jugar',slot:'p',mode:'Todos',ch:'global',overlay:false,fq:'',fm:'todo',dm:null};
/* cada jugador tiene un ID público (WSR-XXXX-XXXX) para buscarlo y escribirle */
for(const n in PEOPLE)PEOPLE[n].pid=playerCode('bot:'+n);
const SET=Object.assign({q:'Alto',boards:true,vol:70,sens:50,ptt:true},store.get('wsr-settings',{}));
let autoQuality=null,lowFpsSamples=0;
const saveSet=()=>store.set('wsr-settings',SET);

/* ================= MOTOR ================= */
const cv=$('c');
const R=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});
R.outputColorSpace=THREE.SRGBColorSpace;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.1;R.useLegacyLights=true;
R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;
/* la portada se retira cuando el hangar puede dibujarse de verdad, nunca sobre un fondo negro */
const slowLoad=setTimeout(()=>{$('lt').textContent='Preparando la gráfica. Sólo tarda la primera vez…'},6000);
warmRender(R,()=>{clearTimeout(slowLoad);requestAnimationFrame(()=>requestAnimationFrame(()=>$('load').classList.add('off')))});
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x060b16);scene.fog=new THREE.FogExp2(0x11243d,.03);
const cam=new THREE.PerspectiveCamera(38,1,.1,200);
const look=new THREE.Vector3(0,1.6,0);
const mat=(c,o={})=>new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.7,metalness:.15},o));
const glow=(c,i=2)=>new THREE.MeshStandardMaterial({color:0x000000,emissive:c,emissiveIntensity:i,roughness:.4});
const G=new THREE.BoxGeometry(1,1,1);
function box(w,h,d,m,x,y,z,p,cast=true){const b=new THREE.Mesh(G,m);b.scale.set(w,h,d);b.position.set(x,y,z);b.castShadow=cast;b.receiveShadow=true;p.add(b);return b}

/* reflejos: viven sólo en la gráfica, así que se rehacen si el contexto se pierde y vuelve */
function buildEnv(){const es=new THREE.Scene();es.add(new THREE.Mesh(new THREE.BoxGeometry(30,30,30),new THREE.MeshBasicMaterial({color:0x0a1424,side:THREE.BackSide})));
 const pl=(c,w,h,x,y,z,ry=0,rx=0)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide}));m.position.set(x,y,z);m.rotation.set(rx,ry,0);es.add(m)};
 pl(0xffffff,10,4,0,12,0,0,Math.PI/2);pl(0x35d6ff,3,10,-12,3,0,Math.PI/2);pl(0xff8a1f,3,8,12,3,-2,-Math.PI/2);pl(0x9fc8ff,14,2,0,4,-13);pl(0x404a5a,14,2,0,4,13);
 const pm=new THREE.PMREMGenerator(R);scene.environment=pm.fromScene(es,.04).texture;pm.dispose()}
buildEnv();

scene.add(new THREE.HemisphereLight(0x9cc8ff,0x332638,.46));
const key=new THREE.SpotLight(0xdff4ff,1.6,30,.4,.6,1.2);key.position.set(1.5,9,4);key.target.position.set(0,1,0);key.castShadow=true;key.shadow.bias=-.0004;scene.add(key,key.target);
const rim=new THREE.PointLight(0x35d6ff,2.2,12,2);rim.position.set(-2.5,3,-2);scene.add(rim);
const warm=new THREE.PointLight(0xff8a1f,1.8,14,2);warm.position.set(3.5,2.5,-3);scene.add(warm);
const fill=new THREE.PointLight(0x3ef0c8,.7,6,2);fill.position.set(0,.4,2.5);scene.add(fill);
const front=new THREE.DirectionalLight(0xdfeaff,.35);front.position.set(0,3,10);scene.add(front);
const wallL=new THREE.SpotLight(0xf2f7ff,2.4,24,.62,.5,1);wallL.position.set(0,7,3);wallL.target.position.set(0,2.6,-7);scene.add(wallL,wallL.target);

function tex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t}
const floorTex=tex(512,512,hangarSurface);
floorTex.wrapS=floorTex.wrapT=THREE.RepeatWrapping;floorTex.repeat.set(39,39);
const crate=(base,dark,word)=>tex(512,256,(g,w,h)=>{g.fillStyle=base;g.fillRect(0,0,w,h);for(let x=0;x<w;x+=22){g.fillStyle=dark;g.fillRect(x,0,8,h)}g.fillStyle='rgba(0,0,0,.45)';g.fillRect(60,90,390,80);g.fillStyle='rgba(255,255,255,.75)';g.font='bold 64px sans-serif';g.textAlign='center';g.fillText(word,w/2,152)});

const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),mat(0xffffff,{map:floorTex,roughness:.56,metalness:.43}));
floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);

/* Plataforma (más grande y con doble anillo, como el concepto) */
const plat=new THREE.Group();scene.add(plat);
const base=new THREE.Mesh(new THREE.CylinderGeometry(2.3,2.6,.35,48),mat(0x1a2638,{metalness:.75,roughness:.3}));base.position.y=.175;base.receiveShadow=true;base.castShadow=true;plat.add(base);
const step=new THREE.Mesh(new THREE.CylinderGeometry(2.9,3.1,.14,48),mat(0x121c2c,{metalness:.7,roughness:.35}));step.position.y=.07;step.receiveShadow=true;plat.add(step);
const ring=new THREE.Mesh(new THREE.TorusGeometry(2.3,.05,8,96),glow(0x49defb,2.1));ring.rotation.x=Math.PI/2;ring.position.y=.36;plat.add(ring);
const ringO=new THREE.Mesh(new THREE.TorusGeometry(3.0,.035,8,96),glow(0x42c2f8,1.32));ringO.rotation.x=Math.PI/2;ringO.position.y=.15;plat.add(ringO);
const ring2=new THREE.Mesh(new THREE.RingGeometry(1.5,1.56,64,1,0,Math.PI*1.6),new THREE.MeshBasicMaterial({color:0x35d6ff,transparent:true,opacity:.7,side:THREE.DoubleSide}));ring2.rotation.x=-Math.PI/2;ring2.position.y=.37;plat.add(ring2);
const beam=new THREE.Mesh(new THREE.CylinderGeometry(1.2,2.1,9,24,1,true),new THREE.MeshBasicMaterial({color:0x47a6de,transparent:true,opacity:.035,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending}));beam.position.y=4.8;scene.add(beam);

const lighting=installLighting({scene,plat,tex,front,key,rim,wallL,warm,floor,renderer:R});
const hero=new CharacterVisualApplier();
/* [expresiones] el operador del lobby reproduce el emote equipado (mismo EmotePlayer que la pantalla Expresiones y la partida) */
const heroEmote=new EmotePlayer(hero);let emotePending=null;
LM.on('OnLoadoutUpdated',d=>{if(d.changed.includes('cosmetics')&&d.loadout.emote!==d.previous.emote&&EMOTE_BY[d.loadout.emote])emotePending=EMOTE_BY[d.loadout.emote]});
addEventListener('keydown',e=>{if((e.key==='g'||e.key==='G')&&!S.overlay&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName||'')){const em=EMOTE_BY[LM.getLoadout().emote];if(em)emotePending=em}});
hero.root.position.y=.35;scene.add(hero.root);
hero.apply(LM.suit).setWeapon(LM.weapons[S.slot],LM.skinSel(LM.weapons[S.slot]),LM.modsOf(LM.weapons[S.slot]));
const heroWeapon=()=>{const id=LM.weapons[S.slot];hero.setWeapon(id,LM.skinSel(id),LM.modsOf(id))};
function refreshLobbyHero(lo=LM.getLoadout()){
  hero.apply(lo.suit);const id=lo.weapons[S.slot];hero.setWeapon(id,LM.skinSel(id),LM.modsOf(id));hero.root.visible=true;
}

/* Rueda de emotes del lobby: seis ranuras configuradas en Expresiones. */
function createLobbyEmoteWheel(){
  const overlay=document.createElement('div');overlay.className='lobby-wheel-overlay';
  overlay.innerHTML=`<div class="lobby-wheel-shell" role="dialog" aria-modal="true" aria-label="Seleccionar emote">
    <div class="lobby-wheel-ring"></div><div class="lobby-wheel-slots"></div>
    <div class="lobby-wheel-core"><small>EMOTES</small><b id="lobbyWheelName">Selecciona</b><span>Click para ejecutar</span></div>
  </div><button class="lobby-wheel-close">ESC · CERRAR</button>`;
  document.body.appendChild(overlay);
  const slots=overlay.querySelector('.lobby-wheel-slots'),name=overlay.querySelector('#lobbyWheelName');
  const close=()=>{overlay.classList.remove('on');overlay.setAttribute('aria-hidden','true')};
  const open=()=>{render();overlay.classList.add('on');overlay.setAttribute('aria-hidden','false');slots.querySelector('button:not(:disabled)')?.focus()};
  const execute=id=>{
    const emote=EMOTE_BY[id];if(!emote)return;
    emotePending=emote;room.playEmote(id);close();toast(`${emote.name} · Lobby`);
  };
  const render=()=>{
    const ids=LM.getEmoteSlots(),active=LM.getLoadout().emote;
    slots.replaceChildren();
    ids.forEach((id,i)=>{
      const emote=EMOTE_BY[id],b=document.createElement('button');
      b.className='lobby-wheel-slot'+(id===active?' on':'');b.style.setProperty('--a',`${i*60}deg`);
      b.disabled=!emote;b.innerHTML=`<i>${emote?'✦':'＋'}</i><span>${emote?.name||'VACÍA'}</span>`;
      b.setAttribute('aria-label',emote?.name||`Ranura ${i+1} vacía`);
      if(emote){b.onclick=()=>execute(id);b.onmouseenter=()=>{name.textContent=emote.name};b.onfocus=()=>{name.textContent=emote.name}}
      slots.appendChild(b);
    });
  };
  overlay.querySelector('.lobby-wheel-close').onclick=close;
  overlay.onclick=e=>{if(e.target===overlay)close()};
  addEventListener('keydown',e=>{if(e.key==='Escape'&&overlay.classList.contains('on'))close()});
  return {open,close,render,isOpen:()=>overlay.classList.contains('on')};
}
const lobbyWheel=createLobbyEmoteWheel();

/* Armería de fondo */
const pegTex=tex(64,64,(g)=>{g.fillStyle='#3a4a60';g.fillRect(0,0,64,64);g.fillStyle='#1a2230';for(let x=4;x<64;x+=8)for(let y=4;y<64;y+=8){g.beginPath();g.arc(x,y,1.6,0,6.3);g.fill()}});pegTex.wrapS=pegTex.wrapT=THREE.RepeatWrapping;pegTex.repeat.set(5,8);
const pegM=mat(0xffffff,{map:pegTex,roughness:.8,metalness:.2}),hookM=mat(0x8a96a8,{metalness:.9,roughness:.3});
function rack(g,w,h,y){box(w,h,.04,pegM,0,y,.0,g,false);box(w,.06,.06,glow(0xe8f4ff,2.2),0,y+h/2+.02,.08,g,false);box(w,.06,.06,glow(0xe8f4ff,1.2),0,y-h/2-.02,.08,g,false)}
const VSLOTS=[];
const plusTex=tex(128,128,(c)=>{c.strokeStyle='rgba(53,214,255,.9)';c.lineWidth=6;c.setLineDash([12,9]);c.strokeRect(8,8,112,112);c.setLineDash([]);c.lineWidth=10;c.beginPath();c.moveTo(64,36);c.lineTo(64,92);c.moveTo(36,64);c.lineTo(92,64);c.stroke()});
function peg(g,y){box(.03,.03,.14,hookM,-.25,y-.08,.07,g);box(.03,.03,.14,hookM,.35,y-.08,.07,g)}
const arm=new THREE.Group();scene.add(arm);
const wallM=mat(0x101a2a,{metalness:.5,roughness:.5}),frameM=mat(0x1c2a40,{metalness:.7,roughness:.35});
const RAD=8,ANG=[-.95,-.62,-.31,0,.31,.62,.95],SHOWCASE=['ninja','samurai','vikingo','rey'],mannequins=[];let si=0;
ANG.forEach((a,i)=>{
  const g=new THREE.Group();g.position.set(Math.sin(a)*RAD,0,-Math.cos(a)*RAD+1.2);g.rotation.y=-a;arm.add(g);
  box(2.9,4.6,.3,wallM,0,2.3,-.2,g);box(3.1,.14,.5,frameM,0,4.65,0,g);box(3.1,.14,.5,frameM,0,.07,0,g);
  box(.08,4.4,.08,glow(i%2?0xff8a1f:0x42c2f8,1.32),-1.48,2.3,0,g,false);box(.08,4.4,.08,glow(i%2?0xff8a1f:0x42c2f8,1.32),1.48,2.3,0,g,false);
  if(i===3){
    /* estandarte central "W" como en el concepto */
    const bn=new THREE.Mesh(new THREE.PlaneGeometry(1.5,2.4),new THREE.MeshStandardMaterial({map:tex(256,410,(c,w,h)=>{c.fillStyle='#141c2a';c.fillRect(0,0,w,h);c.fillStyle='#0c121c';c.beginPath();c.moveTo(0,h-60);c.lineTo(w/2,h);c.lineTo(w,h-60);c.lineTo(w,h);c.lineTo(0,h);c.fill();c.strokeStyle='#5b6b84';c.lineWidth=8;c.strokeRect(14,14,w-28,h-90);c.fillStyle='#c8d3e2';c.font='900 150px sans-serif';c.textAlign='center';c.fillText('W',w/2,240)}),transparent:true,roughness:.85}));
    bn.position.set(0,2.6,.06);g.add(bn);
  }else if(i===2||i===4){
    rack(g,2.6,4.2,2.3);
    /* vitrina interactiva: 4 huecos por panel; cada uno muestra un arma de tu inventario (mismo modelo que Tienda e Inventario) */
    [3.85,3.05,2.25,1.45].forEach(y=>{peg(g,y);const sg=new THREE.Group();sg.position.set(0,y,.12);g.add(sg);
      const hit=new THREE.Mesh(new THREE.PlaneGeometry(2.4,.72),new THREE.MeshBasicMaterial({color:0x35d6ff,transparent:true,opacity:0,depthWrite:false}));hit.position.z=.02;sg.add(hit);
      const plus=new THREE.Mesh(new THREE.PlaneGeometry(.5,.5),new THREE.MeshBasicMaterial({map:plusTex,transparent:true,opacity:.55,depthWrite:false}));plus.position.z=.03;sg.add(plus);
      const sl={g:sg,hit,plus,model:null,key:''};hit.userData.vslot=VSLOTS.length;VSLOTS.push(sl)});
  }else{
    const id=SHOWCASE[si++%SHOWCASE.length],c=new CharacterVisualApplier().apply(fullSet(id)).setWeapon('w21');
    c.root.position.set(0,.45,.55);g.add(c.root);
    const ped=new THREE.Mesh(new THREE.CylinderGeometry(.75,.85,.45,24),frameM);ped.position.set(0,.22,.55);ped.receiveShadow=true;g.add(ped);
    const pr=new THREE.Mesh(new THREE.TorusGeometry(.76,.025,6,40),glow(T[id].c.glow||T[id].c.accent,2));pr.rotation.x=Math.PI/2;pr.position.set(0,.46,.55);g.add(pr);
    const gl=new THREE.Mesh(new THREE.CylinderGeometry(.8,.8,3,24,1,true),new THREE.MeshStandardMaterial({color:0x9fd8ff,transparent:true,opacity:.08,roughness:.05,metalness:.9,side:THREE.DoubleSide,depthWrite:false}));gl.position.set(0,1.95,.55);g.add(gl);
    mannequins.push({c,id,g,pr,top:new THREE.Vector3(0,3.6,.55),col:pr.material.emissive.clone(),member:null});
  }
});
/* (contenedores SOUTH / PORT eliminados del lobby) */
[[4.6,1.9],[5.3,1.3],[-4.9,2.0]].forEach(([x,z])=>{const b=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,1.1,20),mat(0x2a3446,{metalness:.6,roughness:.45}));b.position.set(x,.55,z);b.castShadow=b.receiveShadow=true;scene.add(b);const s=new THREE.Mesh(new THREE.CylinderGeometry(.43,.43,.08,20),glow(0xff8a1f,1.4));s.position.set(x,.8,z);scene.add(s)});

/* ===== Tablas holográficas premium (TOP GLOBAL) ===== */
const dotT=tex(32,32,(g)=>{const r=g.createRadialGradient(16,16,0,16,16,16);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,32,32)});
const BW=1600,BH=1200,BK=1.6;     // lienzo de alta resolución; se dibuja en un espacio de 1000×750
function chamfer(g,x,y,w,h,c){g.beginPath();g.moveTo(x+c,y);g.lineTo(x+w-c,y);g.lineTo(x+w,y+c);g.lineTo(x+w,y+h-c);g.lineTo(x+w-c,y+h);g.lineTo(x+c,y+h);g.lineTo(x,y+h-c);g.lineTo(x,y+c);g.closePath()}
const F=(w,sz,fam)=>`${w} ${sz}px ${fam==='m'?'"JetBrains Mono",monospace':fam==='i'?'Inter,sans-serif':'"Chakra Petch",sans-serif'}`;
function rgba(hex,a){const n=parseInt(hex.slice(1),16);return`rgba(${n>>16},${n>>8&255},${n&255},${a})`}
function medal(g,x,y,r,i){const M=[['#fff3b0','#f5c542','#8a5a00'],['#ffffff','#c9d6ea','#5c6b80'],['#ffd2a8','#d98a4a','#6b3a14']][i];
  const gr=g.createRadialGradient(x-r*.35,y-r*.4,r*.1,x,y,r);gr.addColorStop(0,M[0]);gr.addColorStop(.55,M[1]);gr.addColorStop(1,M[2]);
  g.save();g.shadowColor=M[1];g.shadowBlur=18;g.beginPath();g.arc(x,y,r,0,7);g.fillStyle=gr;g.fill();g.restore();
  g.lineWidth=2.5;g.strokeStyle='rgba(255,255,255,.65)';g.beginPath();g.arc(x,y,r-4,0,7);g.stroke();
  g.fillStyle=M[2];g.font=F(700,24,'c');g.textAlign='center';g.textBaseline='middle';g.fillText(String(i+1),x,y+1);g.textAlign='left';g.textBaseline='alphabetic'}
function emblem(g,x,y,col,s=1){g.save();g.translate(x,y);g.scale(s,s);g.fillStyle=rgba(col,.22);g.beginPath();g.moveTo(0,-12);g.lineTo(11,-7);g.lineTo(11,2);g.lineTo(0,12);g.lineTo(-11,2);g.lineTo(-11,-7);g.closePath();g.fill();
  g.strokeStyle=col;g.lineWidth=3;g.lineJoin='round';[[-6,-3],[-6,3]].forEach(([a,b])=>{g.beginPath();g.moveTo(a-1,b);g.lineTo(0,b+5);g.lineTo(7,b);g.stroke()});g.restore()}
function drawBoard(g,cfg,t=0){
  const W=1000,Hh=750,ac=cfg.ac,isR=cfg.name==='rango';
  g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,BW,BH);g.setTransform(BK,0,0,BK,0,0);
  /* cuerpo */
  chamfer(g,8,8,W-16,Hh-16,34);const bg=g.createLinearGradient(0,0,0,Hh);bg.addColorStop(0,'rgba(14,26,48,.96)');bg.addColorStop(.5,'rgba(7,14,28,.96)');bg.addColorStop(1,'rgba(4,8,18,.97)');g.fillStyle=bg;g.fill();
  g.save();g.clip();
  const rg=g.createRadialGradient(W*.3,0,10,W*.3,0,620);rg.addColorStop(0,rgba(ac,.22));rg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=rg;g.fillRect(0,0,W,Hh);
  g.strokeStyle='rgba(140,200,255,.035)';g.lineWidth=1;for(let x=0;x<W;x+=28){g.beginPath();g.moveTo(x,0);g.lineTo(x,Hh);g.stroke()}for(let y=0;y<Hh;y+=28){g.beginPath();g.moveTo(0,y);g.lineTo(W,y);g.stroke()}
  g.fillStyle='rgba(255,255,255,.018)';for(let y=0;y<Hh;y+=4)g.fillRect(0,y,W,1);
  g.restore();
  /* marco doble con brillo */
  g.save();g.shadowColor=ac;g.shadowBlur=26;chamfer(g,8,8,W-16,Hh-16,34);const fr=g.createLinearGradient(0,0,W,Hh);fr.addColorStop(0,ac);fr.addColorStop(.35,rgba(ac,.35));fr.addColorStop(.6,'rgba(255,255,255,.25)');fr.addColorStop(1,ac);g.strokeStyle=fr;g.lineWidth=4;g.stroke();g.restore();
  chamfer(g,20,20,W-40,Hh-40,26);g.strokeStyle='rgba(255,255,255,.07)';g.lineWidth=1.5;g.stroke();
  /* esquinas HUD */
  g.strokeStyle=ac;g.lineWidth=6;g.lineCap='square';
  [[30,70,30,30,70,30],[W-70,30,W-30,30,W-30,70],[30,Hh-70,30,Hh-30,70,Hh-30],[W-70,Hh-30,W-30,Hh-30,W-30,Hh-70]].forEach(p=>{g.beginPath();g.moveTo(p[0],p[1]);g.lineTo(p[2],p[3]);g.lineTo(p[4],p[5]);g.stroke()});
  g.fillStyle=ac;g.fillRect(W/2-90,8,180,5);g.fillRect(W/2-40,Hh-13,80,5);
  /* cabecera */
  const hb=g.createLinearGradient(40,0,W-40,0);hb.addColorStop(0,rgba(ac,.28));hb.addColorStop(.6,rgba(ac,.04));hb.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=hb;chamfer(g,40,40,W-80,104,16);g.fill();
  /* insignia hexagonal con icono */
  g.save();g.translate(102,92);g.shadowColor=ac;g.shadowBlur=22;g.beginPath();for(let k=0;k<6;k++){const a=Math.PI/3*k-Math.PI/2;g.lineTo(Math.cos(a)*44,Math.sin(a)*44)}g.closePath();
  const ib=g.createLinearGradient(0,-44,0,44);ib.addColorStop(0,'#ffffff');ib.addColorStop(.25,ac);ib.addColorStop(1,rgba(ac,.55));g.fillStyle=ib;g.fill();g.shadowBlur=0;
  g.fillStyle='#06101d';g.strokeStyle='#06101d';g.lineWidth=5;
  if(cfg.icon==='cup'){g.beginPath();g.moveTo(-18,-20);g.lineTo(18,-20);g.lineTo(14,4);g.quadraticCurveTo(0,18,-14,4);g.closePath();g.fill();g.beginPath();g.arc(-20,-10,8,1.6,4.7);g.stroke();g.beginPath();g.arc(20,-10,8,-1.6,1.6);g.stroke();g.fillRect(-4,12,8,9);g.fillRect(-13,20,26,6)}
  else{g.beginPath();g.arc(0,0,18,0,7);g.stroke();g.beginPath();g.arc(0,0,6,0,7);g.fill();[[0,-28,0,-12],[0,12,0,28],[-28,0,-12,0],[12,0,28,0]].forEach(([a,b,c,d])=>{g.beginPath();g.moveTo(a,b);g.lineTo(c,d);g.stroke()})}
  g.restore();
  g.save();g.shadowColor=ac;g.shadowBlur=20;const tg=g.createLinearGradient(0,60,0,112);tg.addColorStop(0,'#ffffff');tg.addColorStop(1,isR?'#ffe7a3':'#bff2ff');g.fillStyle=tg;g.font=F(700,58);g.fillText('TOP GLOBAL',166,108);g.restore();
  /* píldora de subtítulo */
  g.font=F(700,19);const sw=g.measureText(cfg.sub).width+34;chamfer(g,168,118,sw,28,8);g.fillStyle=rgba(ac,.14);g.fill();g.strokeStyle=rgba(ac,.6);g.lineWidth=1.5;g.stroke();g.fillStyle=ac;g.fillText(cfg.sub,185,138);
  /* en vivo + temporada */
  g.textAlign='right';g.font=F(700,18);g.fillStyle='#8fa5c4';g.fillText('TEMPORADA '+seasonNumber(),W-60,86);
  g.save();g.shadowColor='#3ee08f';g.shadowBlur=12;g.fillStyle='#3ee08f';g.beginPath();g.arc(W-150,115,6,0,7);g.fill();g.restore();g.fillStyle='#3ee08f';g.font=F(700,17);g.fillText('EN VIVO',W-60,121);g.textAlign='left';
  /* columnas */
  const X=cfg.cols;g.font=F(700,17);g.fillStyle='#6f86a6';
  X.forEach(([tx,x,al])=>{g.textAlign=al||'left';g.fillText(tx,x,180)});g.textAlign='left';
  const dl=g.createLinearGradient(40,0,W-40,0);dl.addColorStop(0,rgba(ac,.0));dl.addColorStop(.5,rgba(ac,.55));dl.addColorStop(1,rgba(ac,.0));g.fillStyle=dl;g.fillRect(40,192,W-80,2);
  /* filas */
  const max=Math.max(1,...cfg.rows.slice(0,5).map(r=>r[isR?2:1]));
  cfg.rows.slice(0,5).forEach((row,i)=>{const y=204+i*86,h=76;
    chamfer(g,40,y,W-80,h,12);
    if(i===0){const gr=g.createLinearGradient(40,0,W-40,0);gr.addColorStop(0,'rgba(245,197,66,.42)');gr.addColorStop(.55,'rgba(245,197,66,.12)');gr.addColorStop(1,'rgba(245,197,66,.03)');g.fillStyle=gr;g.fill();g.strokeStyle='rgba(255,215,106,.55)';g.lineWidth=1.5;g.stroke();
      g.fillStyle='#ffd76a';g.fillRect(40,y+12,6,h-24);
      const sx=W*.38,sh=g.createLinearGradient(sx-80,0,sx+80,0);sh.addColorStop(0,'rgba(255,255,255,0)');sh.addColorStop(.5,'rgba(255,255,255,.16)');sh.addColorStop(1,'rgba(255,255,255,0)');g.save();chamfer(g,40,y,W-80,h,12);g.clip();g.fillStyle=sh;g.fillRect(40,y,W-80,h);g.restore()}
    else{const gr=g.createLinearGradient(0,y,0,y+h);gr.addColorStop(0,'rgba(255,255,255,.06)');gr.addColorStop(1,'rgba(255,255,255,.02)');g.fillStyle=gr;g.fill();g.strokeStyle='rgba(255,255,255,.06)';g.lineWidth=1;g.stroke()}
    const cy=y+h/2;
    if(i<3)medal(g,X[0][1]+16,cy,22,i);else{g.fillStyle='#7d92b0';g.font=F(700,26,'m');g.textAlign='center';g.fillText(String(i+1).padStart(2,'0'),X[0][1]+16,cy+9);g.textAlign='left'}
    /* avatar */
    const p=cfg.live?{c:ac,lv:row.lv}:PEOPLE[row[0]]||{c:ac,lv:30},ax=X[1][1],ag=g.createLinearGradient(ax,cy-26,ax+52,cy+26);ag.addColorStop(0,p.c);ag.addColorStop(1,'#0b1730');
    g.save();g.beginPath();g.roundRect(ax,cy-26,52,52,12);g.fillStyle=ag;g.fill();g.strokeStyle='rgba(255,255,255,.35)';g.lineWidth=1.5;g.stroke();g.restore();
    g.fillStyle='#fff';g.font=F(700,26);g.textAlign='center';g.fillText(row[0][0],ax+26,cy+9);g.textAlign='left';
    g.fillStyle=i===0?'#fff4d0':'#ffffff';g.font=F(700,32);g.fillText(row[0].toUpperCase(),ax+68,cy+2);
    g.fillStyle='#7d92b0';g.font=F(600,16,'i');g.fillText(`Nivel ${p.lv||'—'}`,ax+69,cy+25);
    cfg.cells(g,row,y,h,X,max);
  });
  /* pie: tu posición */
  const fy=Hh-110;chamfer(g,40,fy,W-80,54,12);const fg=g.createLinearGradient(40,0,W-40,0);fg.addColorStop(0,'rgba(53,214,255,.22)');fg.addColorStop(1,'rgba(53,214,255,.04)');g.fillStyle=fg;g.fill();g.strokeStyle='rgba(53,214,255,.5)';g.lineWidth=1.5;g.stroke();
  g.fillStyle='#7fe8ff';g.font=F(700,17);g.fillText('TU POSICIÓN',64,fy+34);g.fillStyle='#fff';g.font=F(700,26,'m');g.fillText(cfg.me?'#'+cfg.me.pos.toLocaleString('es'):'—',200,fy+36);
  g.font=F(700,24);g.fillText(LM.name.toUpperCase(),330,fy+35);
  g.textAlign='right';g.fillStyle='#bff2ff';g.font=F(700,24,'m');g.fillText(myValue(cfg).toLocaleString('es')+(isR?' PR':''),W-64,fy+36);g.textAlign='left';
  g.fillStyle='#5f7491';g.font=F(600,15,'i');g.textAlign='center';g.fillText((cfg.live?(cfg.rows.length?'':'AÚN SIN PARTIDAS · '):'RIVALES DE EJEMPLO · ')+'TOCA PARA VER LA TABLA COMPLETA',W/2,Hh-30);g.textAlign='left';
}
const myValue=b=>getStats(ACCOUNT_NS)[b.name==='rango'?'rankPoints':'kills'];
function valueBar(g,x,y,w,v,max,ac){g.fillStyle='rgba(255,255,255,.08)';g.fillRect(x-w,y,w,5);const gr=g.createLinearGradient(x-w,0,x,0);gr.addColorStop(0,rgba(ac,.4));gr.addColorStop(1,ac);g.fillStyle=gr;g.fillRect(x-w*(v/max),y,w*(v/max),5)}
const BOARDS=[
 {name:'rango',ac:'#f5c542',icon:'cup',sub:'POR RANGO',rows:TOP_RANK,pos:[-3.6,3.35,-.4],ry:.3,
  cols:[['#',62],['JUGADOR',120],['RANGO',560],['PR',936,'right']],
  cells:(g,r,y,h,X,max)=>{const col=TIER[r[1]]||'#9fb0c3',cy=y+h/2;g.font=F(700,19);const tw=g.measureText(r[1]).width+48;
    chamfer(g,X[2][1],cy-17,tw,34,8);g.fillStyle=rgba(col,.14);g.fill();g.strokeStyle=rgba(col,.6);g.lineWidth=1.5;g.stroke();emblem(g,X[2][1]+20,cy,col,.9);g.fillStyle=col;g.fillText(r[1],X[2][1]+36,cy+7);
    g.fillStyle='#ffffff';g.font=F(700,30,'m');g.textAlign='right';g.fillText(r[2].toLocaleString('en'),X[3][1],cy+4);g.textAlign='left';valueBar(g,X[3][1],cy+16,120,r[2],max,'#f5c542')}},
 {name:'kills',ac:'#35d6ff',icon:'aim',sub:'POR KILLS',rows:TOP_KILLS,pos:[3.6,3.35,-.4],ry:-.3,
  cols:[['#',62],['JUGADOR',120],['K/D',640,'right'],['KILLS',936,'right']],
  cells:(g,r,y,h,X,max)=>{const cy=y+h/2,kd=(r.kd??1.6+(r[1]%997)/400).toFixed(2);g.textAlign='right';g.fillStyle='#9fd8ff';g.font=F(700,26,'m');g.fillText(kd,X[2][1],cy+9);
    g.fillStyle='#ffffff';g.font=F(700,30,'m');g.fillText(r[1].toLocaleString('en'),X[3][1],cy+4);g.textAlign='left';valueBar(g,X[3][1],cy+16,140,r[1],max,'#35d6ff')}}
];
/* brillo diagonal que recorre el cristal */
const sheenTex=tex(512,64,(g,w,h)=>{const gr=g.createLinearGradient(0,0,w,0);gr.addColorStop(0,'rgba(255,255,255,0)');gr.addColorStop(.46,'rgba(255,255,255,0)');gr.addColorStop(.5,'rgba(255,255,255,.9)');gr.addColorStop(.54,'rgba(255,255,255,0)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,w,h)});
sheenTex.wrapS=THREE.RepeatWrapping;
const bezelM=mat(0x0d1524,{metalness:.9,roughness:.28}),armM=mat(0x5a6577,{metalness:.85,roughness:.3});
const boardMeshes=[];
BOARDS.forEach(b=>{
  const cvs=document.createElement('canvas');cvs.width=BW;cvs.height=BH;b.canvas=cvs;b.ctx=cvs.getContext('2d');drawBoard(b.ctx,b,0);
  b.tex=new THREE.CanvasTexture(cvs);b.tex.colorSpace=THREE.SRGBColorSpace;b.tex.anisotropy=R.capabilities.getMaxAnisotropy();b.tex.minFilter=THREE.LinearMipmapLinearFilter;
  const ac=new THREE.Color(b.ac),grp=new THREE.Group();grp.position.set(...b.pos);grp.rotation.y=b.ry;scene.add(grp);
  const PW=2.56,PH=1.92;
  /* bisel metálico trasero con canto */
  const bz=new THREE.Mesh(new THREE.BoxGeometry(PW+.1,PH+.1,.07),bezelM);bz.position.z=-.05;bz.castShadow=true;grp.add(bz);
  /* tiras de luz del canto */
  const em=glow(ac,2.4);[[0,PH/2+.055,PW+.1,.018],[0,-PH/2-.055,PW+.1,.018]].forEach(([x,y,w,h])=>{const m=new THREE.Mesh(G,em);m.scale.set(w,h,.03);m.position.set(x,y,-.01);grp.add(m)});
  [-1,1].forEach(s=>{const m=new THREE.Mesh(G,em);m.scale.set(.018,PH*.6,.03);m.position.set(s*(PW/2+.055),0,-.01);grp.add(m)});
  /* pantalla */
  const m=new THREE.Mesh(new THREE.PlaneGeometry(PW,PH),new THREE.MeshBasicMaterial({map:b.tex,transparent:true,toneMapped:false,depthWrite:false}));m.userData.board=b;grp.add(m);
  /* cristal con reflejo que se desplaza */
  const st=sheenTex.clone();st.needsUpdate=true;st.repeat.set(1,1);
  const sh=new THREE.Mesh(new THREE.PlaneGeometry(PW,PH),new THREE.MeshBasicMaterial({map:st,transparent:true,opacity:.09,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));sh.position.z=.004;sh.rotation.z=0;grp.add(sh);
  /* línea de escaneo */
  const scan=new THREE.Mesh(new THREE.PlaneGeometry(PW*.96,.012),new THREE.MeshBasicMaterial({color:ac,transparent:true,opacity:.35,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));scan.position.z=.006;grp.add(scan);
  /* halo */
  const hl=new THREE.Mesh(new THREE.PlaneGeometry(PW+.5,PH+.5),new THREE.MeshBasicMaterial({map:dotT,color:ac,transparent:true,opacity:.1,blending:THREE.AdditiveBlending,depthWrite:false}));hl.position.z=-.1;grp.add(hl);
  /* soportes: brazos al techo y abrazaderas */
  [-1,1].forEach(s=>{const cab=new THREE.Mesh(new THREE.CylinderGeometry(.014,.014,1.4,8),armM);cab.position.set(s*1.0,PH/2+.75,-.04);grp.add(cab);
    const cl=new THREE.Mesh(G,armM);cl.scale.set(.12,.06,.12);cl.position.set(s*1.0,PH/2+.08,-.04);grp.add(cl)});
  /* luz que tiñe el entorno */
  const pl=new THREE.PointLight(ac,.9,5,2);pl.position.set(0,0,.6);grp.add(pl);
  Object.assign(b,{grp,mesh:m,hl,scan,sheen:st,PH});boardMeshes.push(m);
});
/* plegado holográfico: las tablas suben hacia el techo y se encogen; al volver se despliegan */
BOARDS.forEach(b=>b.fold=SET.boards?1:0);
function setBoards(v,quiet){SET.boards=v;saveSet();const bt=$('bdB');bt.classList.toggle('on',v);bt.setAttribute('aria-pressed',String(v));
  const t=v?'Ocultar tablas de clasificación (B)':'Mostrar tablas de clasificación (B)';bt.title=t;bt.setAttribute('aria-label',t);if(!quiet)toast(v?'Tablas visibles':'Tablas ocultas')}
function animateBoards(t,dt=.016){
  BOARDS.forEach((b,i)=>{const tg=SET.boards?1:0;b.fold+=(tg-b.fold)*Math.min(1,dt*(RMq?60:7));if(Math.abs(tg-b.fold)<.002)b.fold=tg;
    const e=b.fold*b.fold*(3-2*b.fold);b.grp.visible=b.fold>.01;b.grp.scale.set(.7+.3*e,Math.max(.01,e),1);
    b.grp.position.y=b.pos[1]+Math.sin(t*.9+i*2)*.04+(1-e)*1.3;b.hl.material.opacity=(hov===b?.22:.1)+Math.sin(t*2+i)*.02;
    b.scan.position.y=b.PH/2-((t*.35+i*.5)%1)*b.PH;b.scan.material.opacity=.25+.15*Math.sin(t*6);b.sheen.offset.x=-((t*.12+i*.4)%1.6)+.3;
    b.mesh.scale.setScalar(hov===b?1.015:1)});
}
const redrawBoards=()=>BOARDS.forEach(b=>{drawBoard(b.ctx,b,0);b.tex.needsUpdate=true});
document.fonts?.ready.then(redrawBoards);
/* Con servidor de cuentas, las tablas muestran a los jugadores reales */
async function loadBoards(){
  if(!apiUrl())return;
  for(const b of BOARDS){const r=await call('GET','/v1/leaderboard?limit=50&by='+(b.name==='rango'?'points':'kills')+'&me='+encodeURIComponent(LM.publicId));if(r.status!==200)continue;
    b.live=true;b.me=r.body.me;b.rows=r.body.entries.map(e=>Object.assign(b.name==='rango'?[e.name,e.tier.toUpperCase()||'—',e.value]:[e.name,e.value],{lv:e.level,kd:e.kd}))}
  redrawBoards();
}
setTimeout(loadBoards,4000);setInterval(()=>{if(!document.hidden&&!S.overlay)loadBoards()},180000);
addEventListener('wsr:cloud',e=>toast(e.detail));
if(sessionStorage.getItem('wsr.cloud.notice')){sessionStorage.removeItem('wsr.cloud.notice');setTimeout(()=>toast('Progreso actualizado con el de tu otro equipo'),2500)}
const RMq=matchMedia('(prefers-reduced-motion: reduce)').matches;
$('bdB').addEventListener('click',()=>setBoards(!SET.boards));setBoards(SET.boards,true);
addEventListener('keydown',e=>{if((e.key==='b'||e.key==='B')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')&&!S.overlay)setBoards(!SET.boards)});

/* Partículas */
const PN=220,pg=new THREE.BufferGeometry(),pp=new Float32Array(PN*3),pv=new Float32Array(PN);
for(let i=0;i<PN;i++){const a=Math.random()*6.28,r=Math.random()*2.3;pp[i*3]=Math.cos(a)*r;pp[i*3+1]=Math.random()*5;pp[i*3+2]=Math.sin(a)*r;pv[i]=.2+Math.random()*.5}
pg.setAttribute('position',new THREE.BufferAttribute(pp,3));

const parts=new THREE.Points(pg,new THREE.PointsMaterial({size:.05,map:dotT,color:0x7fe8ff,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));scene.add(parts);

/* ================= SINCRONIZACIÓN ================= */
let pulse=0;
LM.on('OnLoadoutUpdated',({loadout,changed,local})=>{
  if(changed.includes('weapons'))track('armory');if(changed.includes('suit'))track('suit');
  if(changed.includes('suit')){refreshLobbyHero(loadout);pulse=1;if(!local)toast('Traje actualizado desde el inventario')}
  if(changed.includes('weapons')||changed.includes('weaponSkins'))heroWeapon();
  if(changed.includes('cosmetics'))lobbyWheel.render();
  ui();
});
LM.on('OnProfileUpdated',()=>{$('coins').textContent=LM.hdf.toLocaleString('es');$('gold').textContent=LM.gold.toLocaleString('es')});

const room=new RoomSync(LM).join('grupo-demo');
/* vitrinas (índice en mannequins: ninja, samurái, vikingo, rey) en el orden en que se llenan con tu equipo */
const PED_ORDER=[1,2,0,3];
const remotes=new Map(),kicked=new Set(),T0=Date.now();
/* Líder del equipo: quien creó el grupo. Si al entrar ya había jugadores, el líder es el primero de ellos. */
const TEAM={leader:'me'};
const isLeader=()=>TEAM.leader==='me';
const rringG=new THREE.RingGeometry(.62,.7,32);
function grp(){$('grpN').textContent=(remotes.size+1)+'/4'}
function upsertRemote(p){
  if(kicked.has(p.id))return;
  let r=remotes.get(p.peer);
  if(!r){
    if(remotes.size>=3){if(p.bot)toast('El equipo está completo (4/4)');return}
    /* cada compañero ocupa una vitrina del lobby: primero las dos más cercanas a ti, luego las de los extremos */
    const used=new Set([...remotes.values()].map(x=>x.spot)),spot=PED_ORDER.find(i=>!used.has(i));if(spot==null)return;
    const q=mannequins[spot],c=new CharacterVisualApplier();
    c.root.position.set(0,.45,.55);c.root.scale.setScalar(.01);q.g.add(c.root);q.c.root.visible=false;q.member=c;
    q.pr.material.emissive.setHex(0x35d6ff);q.flash=1;
    const rr=new THREE.PointLight(0x35d6ff,0,4,2);rr.position.set(0,1.6,1.4);q.g.add(rr);
    const el=document.createElement('div');el.className='plate rm';el.innerHTML='<div><em></em><b class="h"></b><small></small></div>';$('rtags').appendChild(el);
    /* líder = el jugador real que lleva más tiempo en la sala */
    if(!p.bot&&p.since&&p.since<(TEAM.leader==='me'?room.since:(remotes.get(TEAM.leader)?.since||room.since)))TEAM.leader=p.peer;
    r={c,rr,el,spot,peer:p.peer,id:p.id,bot:!!p.bot,born:null};remotes.set(p.peer,r);
    r.emoter=new EmotePlayer(c);r.actionAt=0;
    toast(`${p.name} se unió al equipo`);sys(`${p.name} se unió al equipo`,'equipo');
    if(isLeader())setTimeout(()=>{sendVit();sys(`${p.name} ya puede ver tu vitrina de armas`,'equipo')},400);else chatBC?.postMessage({type:'vitreq'});
  }else if(!p.bot)toast(`${p.name} cambió su equipamiento`);
  r.name=p.name;r.rank=p.rank||{};r.since=p.since||0;
  if(!PEOPLE[p.name])PEOPLE[p.name]={lv:r.rank.level||1,tier:r.rank.tier||'',div:r.rank.div||0,c:'#9fd8ff',real:true};
  if(!p.bot){PEOPLE[p.name].pid=playerCode(String(p.id).replace(/^local-/,''));PEOPLE[p.name].st='on'}
  r.c.apply(p.loadout.suit).setWeapon(p.loadout.weapons.p);
  if(p.action?.type==='emote'&&p.action.at>r.actionAt&&EMOTE_BY[p.action.id]){
    r.actionAt=p.action.at;r.emoter.start(EMOTE_BY[p.action.id]);
  }
  r.el.querySelector('em').textContent='NV '+(r.rank.level||1);r.el.querySelector('b').textContent=(TEAM.leader===p.peer?'♛ ':'')+p.name;r.el.querySelector('small').textContent=rankTxt(r.rank.tier,r.rank.div);
  grp();teamUI();setTimeout(autoVitView,600);
}
function removeRemote(peer,msg){
  const r=remotes.get(peer);if(!r)return;
  const q=mannequins[r.spot];q.g.remove(r.c.root,r.rr);q.c.root.visible=true;q.member=null;q.pr.material.emissive.copy(q.col);q.flash=.6;r.el.remove();remotes.delete(peer);grp();
  if(msg)sys(msg,'equipo');
  if(VIT.view===r.name){VIT.view=null;VIT.manual=false;renderVitrina()}
  if(TEAM.leader===peer){TEAM.leader='me';sys('El líder salió: ahora eres el líder del equipo','equipo');toast('Ahora eres el líder del equipo')}
  teamUI();
}
room.addEventListener('playerJoined',e=>upsertRemote(e.detail));
room.addEventListener('playerUpdated',e=>upsertRemote(e.detail));
room.addEventListener('playerLeft',e=>{const r=remotes.get(e.detail.peer);if(r)removeRemote(e.detail.peer,`${r.name} salió del equipo`)});
const inTeam=name=>[...remotes.values()].find(r=>r.name===name);
function botPlayer(n){const p=PEOPLE[n];return{peer:'bot:'+n,id:'bot:'+n,name:n,bot:true,rank:{level:p.lv,tier:p.tier,div:p.div},loadout:{suit:fullSet(p.th),weapons:{p:'w21'}}}}
function invite(n){
  if(!isLeader())return toast('Solo el líder del equipo puede invitar');
  if(inTeam(n))return toast(`${n} ya está en tu equipo`);
  if(remotes.size>=3)return toast('El equipo está completo (4/4)');
  const p=PEOPLE[n];if(!p||p.st!=='on')return toast(`${n} no está disponible ahora mismo`);
  toast(`Invitación enviada a ${n}`);track('friend');sys(`Invitaste a ${n} al equipo`,'equipo');
  setTimeout(()=>{if(!inTeam(n)&&remotes.size<3){upsertRemote(botPlayer(n));setTimeout(()=>push({ch:'equipo',who:n,txt:['¡Dentro!','Listo, líder','¿Qué jugamos?'][Math.floor(Math.random()*3)]}),900)}},1400);
}
function kick(peer){
  const r=remotes.get(peer);if(!r||!isLeader())return;
  if(!r.bot){kicked.add(r.id);chatBC?.postMessage({type:'kick',target:r.id,by:LM.name})}
  removeRemote(peer,`Expulsaste a ${r.name} del equipo`);toast(`${r.name} fue expulsado del equipo`);closeCard();
}
function leaveTeam(){
  if(isLeader())return;
  TEAM.leader='me';room.leave();[...remotes.keys()].forEach(k=>removeRemote(k));
  sys('Saliste del equipo. Ahora tienes tu propio equipo y eres el líder.','equipo');toast('Saliste del equipo');teamUI();
}

/* ================= TIENDA · INVENTARIO · PASE EMBEBIDOS ================= */
/* Páginas propias embebidas a pantalla completa, sin recargar el lobby.
   La TIENDA reúne lo que antes eran Equipamiento (armas y apariencias) y Vestuario (ropa):
   lo que compras va directo al INVENTARIO, donde se equipa. Todas usan el mismo LoadoutManager. */
const OV={misiones:{file:'misiones.html',title:'Misiones',fr:null},eventos:{file:'eventos.html',title:'Eventos',fr:null},tienda:{file:'tienda.html',title:'Tienda',fr:null},pase:{file:'pase.html',title:'Pase de batalla',fr:null},inventario:{file:'inventario.html',title:'Inventario',fr:null},perfil:{file:'perfil.html',title:'Perfil de jugador',fr:null},ajustes:{file:'ajustes.html',title:'Centro de ajustes',fr:null},vitrina:{file:'vitrina.html',title:'Vitrina de armas',fr:null},expresiones:{file:'expresiones.html',title:'Expresiones',fr:null},taller:{file:'taller.html',title:'Taller de armas',fr:null},campo:{file:'campo.html',title:'Campo de pruebas',fr:null},partida:{file:'partida.html',title:'Partida',fr:null},rankings:{file:'rankings.html',title:'Rankings',fr:null},buzon:{file:'buzon.html',title:'Buzón',fr:null}};
let ovOpen=null;
/* sonido del lobby (platform/audio/ui-audio): música, menús y avisos */
const snd=()=>window.__wsrAudio;
function openOverlay(k,focus){
  closeMenu();closeCard?.();const o=OV[k];if(!o)return;$('load').classList.add('off');
  const send=()=>{if(focus)o.fr.contentWindow.postMessage({type:'wsr:focus',...focus},'*')};
  if(ovOpen===k){send();return}
  $('fade').classList.add('on');
  setTimeout(()=>{
    if(ovOpen&&ovOpen!==k)destroyOv(ovOpen);
    if(!o.fr){o.fr=document.createElement('iframe');o.fr.title=o.title;o.fr.dataset.k=k;o.fr.allow='fullscreen';const q=new URLSearchParams(location.search);q.set('embed','1');if(focus)for(const x in focus)q.set('f_'+x,focus[x]);o.fr.src=o.file+'?'+q+location.hash;$('wardrobe').appendChild(o.fr)}
    else{o.fr.contentWindow.postMessage({type:'wsr:visible',on:true},'*');send()}
    for(const x in OV)if(OV[x].fr)OV[x].fr.hidden=x!==k;
    $('wardrobe').hidden=false;S.overlay=true;snd()?.inMatch(k==='partida');presentation.park();ovOpen=k;o.fr.focus();markNav(k);
    if(k==='tienda'){store.set('wsr-shop-seen:'+ACCOUNT_NS,todayKey());$('shopN').hidden=true}
    if(k==='eventos'){store.set('wsr-ev-seen:'+ACCOUNT_NS,todayKey());$('evN').hidden=true}
    setTimeout(()=>$('fade').classList.remove('on'),80);
  },260);
}
function hideOv(k){OV[k].fr?.contentWindow.postMessage({type:'wsr:visible',on:false},'*')}
/* Optimización: sólo una página embebida viva a la vez. Al cerrarla se descarga y libera sus contextos WebGL
   (el navegador permite ~16 por pestaña; con varias páginas 3D abiertas perdía primero el del lobby y luego el de los Ajustes). */
function destroyOv(k){const o=OV[k];if(!o?.fr)return;try{o.fr.contentWindow.postMessage({type:'wsr:visible',on:false},'*')}catch(e){}o.fr.src='about:blank';o.fr.remove();o.fr=null}
function closeOverlay(next='jugar'){
  if(!S.overlay)return;
  if(OV[next])return openOverlay(next);
  $('fade').classList.remove('on');
  $('wardrobe').hidden=true;destroyOv(ovOpen);ovOpen=null;mailState();S.overlay=false;snd()?.inMatch(false);if(glDead&&gl.isContextLost()){location.reload();return}quality();refreshLobbyHero();clock.getDelta();setView(next);
}
/* Compatibilidad: lo que antes abría Armería o Vestuario ahora abre la Tienda o el Inventario. */
const openShop=(focus)=>openOverlay('tienda',focus),openArmory=()=>openShop({tab:'armas'}),openWardrobe=()=>openOverlay('inventario',{tab:'vestuario'}),closeWardrobe=()=>closeOverlay();
const NAV_ALIAS={equipo:'tienda',armeria:'tienda',vestuario:'inventario'};
function handleDiamondShopMessage(e){
  if(!diamondShopFrame||e.source!==diamondShopFrame.contentWindow||e.origin!==location.origin)return false;
  const d=e.data||{};
  if(d.type==='wsr:diamondshop-close'){closeModal();return true}
  if(d.type!=='wsr:diamondshop-request')return false;
  const reply=result=>e.source.postMessage({type:'wsr:diamondshop-result',id:d.id,...result},location.origin);
  try{
    const shop=diamondShopState(),wallet=()=>({oro:LM.gold,diamantes:LM.hdf});
    if(d.op==='purchase'){
      const pack=HDF_PACKS.find(pk=>pk.id===d.sku);
      if(!pack||typeof d.txId!=='string'||!/^DEMO-\d+$/.test(d.txId))throw new Error('Paquete de compra no válido');
      const total=pack.hdf+pack.bonus;
      const credited=LM.creditHdfPack(pack.id,d.txId);
      if(!credited.ok)throw new Error(SHOP_TEXT[credited.reason]||'No se pudo acreditar el paquete');
      const first=!shop.firstUsed&&liveCfg().eco?.bono!==false;
      if(first)LM.grant({coins:total,gold:1000});
      shop.firstUsed=true;shop.accumulated+=pack.hdf;delete shop.live;store.set(DIAMOND_SHOP_KEY,shop);Object.assign(shop,diamondShopState());
      reply({ok:true,wallet:wallet(),shop,diamantes:total*(first?2:1),gold:first?1000:0});
      return true;
    }
    if(d.op==='exchange'){
      const amount=Number(d.amount);
      if(!Number.isSafeInteger(amount)||amount<=0)throw new Error('Cantidad de canje no válida');
      const exchanged=LM.exchangeHdf(amount);
      if(!exchanged.ok)throw new Error(exchanged.reason==='coins'?'No tienes suficientes diamantes':SHOP_TEXT[exchanged.reason]||'No se pudo realizar el canje');
      reply({ok:true,wallet:wallet(),shop,gold:exchanged.gold});
      return true;
    }
    if(d.op==='claim'){
      const milestones={500:{oro:2500},1500:{item:'skin_arma_temporada3'},3000:{item:'emote_tactico'},6000:{item:'marco_elite'}};
      const at=Number(d.at),reward=milestones[at];
      if(!reward||shop.accumulated<at||shop.claimed.includes(at))throw new Error('Este bono no está disponible');
      shop.claimed.push(at);
      if(reward.oro)LM.grant({gold:reward.oro});
      if(reward.item)shop.items.push(reward.item);
      store.set(DIAMOND_SHOP_KEY,shop);
      reply({ok:true,wallet:wallet(),shop,gold:reward.oro||0});
      return true;
    }
    throw new Error('Acción de tienda desconocida');
  }catch(error){
    reply({ok:false,error:error instanceof Error?error.message:'No se pudo completar la solicitud',wallet:{oro:LM.gold,diamantes:LM.hdf},shop:diamondShopState()});
    return true;
  }
}
addEventListener('message',e=>{
  if(handleDiamondShopMessage(e))return;
  const k=Object.keys(OV).find(x=>OV[x].fr&&e.source===OV[x].fr.contentWindow);if(!k)return;const d=e.data||{};
  if(d.type==='wsr:tienda-close'){closeOverlay('jugar');return}
  if(d.type==='wsr:vestuario-cerrar')closeOverlay();
  if(d.type==='wsr:partida-end'){if(k==='partida'){closeOverlay('jugar');setTimeout(()=>matchResult(d.result),500)}return}
  if(d.type==='wsr:rankings-amigo'&&typeof d.nick==='string'){if(d.on)FR[d.nick]='friend';else delete FR[d.nick];saveFR();renderLog();return}
  if(d.type==='wsr:pase-state')passState(d);
  if(d.type==='wsr:ajustes-applied'){applyAjustes(d.a,true);return}
  if(d.type==='wsr:vitrina-saved'){const v=cleanVit(d.slots);if(v){MYVIT=v;store.set(VIT_KEY,MYVIT);VIT.view=null;VIT.manual=true;renderVitrina();sendVit()}return}
  if(/^wsr:(tienda|inventario|pase|armeria|eventos|misiones|perfil|ajustes|vitrina|expresiones|taller|campo|partida|rankings|buzon)-nav$/.test(d.type)){
    const to=NAV_ALIAS[d.to]||d.to;
    if(to==='ajustes'){closeOverlay();setTimeout(()=>$('setB').click(),600);return}
    if(to==='probar'){const w=['p','s','m'].find(sl=>LM.weapons[sl]===d.id);if(w){S.slot=w;heroWeapon()}closeOverlay();setTimeout(()=>toast(`Probando ${weaponName(d.id)} en tu operador`),600);return}
    if(to==='hdf'||to==='oro'){openHdfStore(to==='oro'?'oro':undefined);return}   /* el modal se abre encima, sin salir de la página */
    if(OV[to]){openOverlay(to,d.focus);return}
    if(to==='jugar'&&d.act==='eclipse'){closeOverlay();setTimeout(()=>{startSearch('Operación Eclipse',MODES[4].map,{event:'eclipse'});toast('Buscando partida de Operación Eclipse')},450);return}
    if(to==='jugar'&&d.act==='modo'){closeOverlay();setTimeout(()=>{MODE=d.mode;store.set('wsr-mode:'+ACCOUNT_NS,MODE);modeUI();$('go').click()},450);return}
    if(to==='amigos'){closeOverlay();setTimeout(()=>{S.ch='amigos';friendsMode=true;if($('chat').classList.contains('min'))$('chatMin').click();renderLog();toast('Invita a tu dúo desde Amigos o escribe su nombre en el chat')},450);return}
    closeOverlay(['jugar','salas','misiones'].includes(to)?to:'jugar');
  }
});

/* ================= NAVEGACIÓN ================= */
function markNav(v){[...$('nav').children].forEach(b=>{b.classList.toggle('on',b.dataset.v===v);b.setAttribute('aria-current',b.dataset.v===v?'page':'false')})}
function setView(v){
  if(v==='inventario')return openOverlay('inventario');
  /* accesos directos: Vestuario abre su pestaña del Inventario (las armas están en la pestaña ARMAS); Expresiones, su propia pantalla */
  if(v==='vestuario')return openOverlay('inventario',{tab:'vestuario'});if(v==='expresiones')return openOverlay('expresiones');if(v==='taller')return openOverlay('taller');if(v==='tienda')return openShop();if(v==='pase')return openPass();if(v==='misiones')return openMissions();if(v==='eventos')return openEvents();
  S.view=S.view===v&&v!=='jugar'?'jugar':v;
  const Rr=S.view==='salas';
  $('dR').classList.toggle('open',Rr);document.body.classList.toggle('dr',Rr);salasShown(Rr);
  markNav(S.view);
  setTimeout(lims,380);
}
$('nav').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setView(b.dataset.v)});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>setView('jugar')));

/* menú de perfil */
const menu=$('menu');
function closeMenu(){menu.hidden=true;$('me').setAttribute('aria-expanded','false')}
$('me').addEventListener('click',e=>{e.stopPropagation();menu.hidden=!menu.hidden;$('me').setAttribute('aria-expanded',String(!menu.hidden));if(!menu.hidden)menu.querySelector('button').focus()});
addEventListener('click',e=>{if(!menu.hidden&&!menu.contains(e.target))closeMenu()});
menu.addEventListener('click',e=>{const a=e.target.closest('button')?.dataset.a;if(!a)return;closeMenu();({salir:()=>{const c=window.__wsrPlatform?.cloud;if(!c)return logout();toast('Guardando en la nube…');c.signOut()},perfil:openProfile,armeria:openArmory,pase:openPass,cuenta:openAccount,amigos:()=>{S.ch='amigos';friendsMode=true;if($('chat').classList.contains('min'))$('chatMin').click();renderLog()}})[a]()});
$('setB').addEventListener('click',()=>openOverlay('ajustes'));

/* ================= MODALES ================= */
let lastFocus=null;
let diamondShopFrame=null;
const DIAMOND_SHOP_KEY=`wsr.diamondshop.v1:${ACCOUNT_NS}`;
function modal(title,...body){
  lastFocus=document.activeElement;
  $('mbox').classList.remove('wide','mailbox-modal','diamondshop-modal','gx');S.covered=false;$('mbox').replaceChildren(H('div',{class:'mh'},H('h2',{class:'h',id:'mt'},title),H('button',{class:'x','aria-label':'Cerrar',on:closeModal},'✕')),...body);
  $('modal').hidden=false;$('mbox').querySelector('button,input,select')?.focus();
}
function closeModal(){if(diamondShopFrame){diamondShopFrame.remove();diamondShopFrame=null}$('modal').hidden=true;if(S.covered){S.covered=false;$('mbox').classList.remove('gx');$('mbox').replaceChildren()}lastFocus?.focus?.()}
/* Pantalla completa (elegir modo, crear sala). La escena 3D queda tapada: no se dibuja mientras tanto. */
function fullModal(node){modal('');$('mbox').classList.add('gx');$('mbox').replaceChildren(node);S.covered=true;node.querySelector('[data-first],button')?.focus()}
$('modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});
const opt=(list,cur,fn)=>H('div',{class:'opt'},...list.map(v=>H('button',{class:v===cur?'on':'','aria-pressed':v===cur,on:e=>{[...e.currentTarget.parentNode.children].forEach(x=>{x.classList.toggle('on',x===e.currentTarget);x.setAttribute('aria-pressed',x===e.currentTarget)});fn(v)}},v)));
const sw=(on,fn)=>{const b=H('button',{class:'sw',role:'switch','aria-checked':on});b.addEventListener('click',()=>{const v=b.getAttribute('aria-checked')!=='true';b.setAttribute('aria-checked',v);fn(v)});return b};
function diamondShopState(){
  const saved=store.get(DIAMOND_SHOP_KEY,{});
  /* live: lo que decide el panel (tasa, paquetes, bono). La tienda de diamantes es un script aparte y lo recibe por aquí */
  return {live:{rate:GOLD_PER_HDF,bono:liveCfg().eco?.bono!==false,packs:Object.fromEntries(HDF_PACKS.map(p=>[p.id,p.hidden?null:p.usd]))},firstUsed:!!saved.firstUsed,accumulated:Math.max(0,Number(saved.accumulated)||0),claimed:Array.isArray(saved.claimed)?saved.claimed:[],items:Array.isArray(saved.items)?saved.items:[]};
}
function openDiamondShop(focus){
  const params=new URLSearchParams({embed:'1',account:ACCOUNT_NS});
  if(focus==='oro')params.set('focus','oro');
  diamondShopFrame=H('iframe',{class:'diamondshop-frame',title:'Tienda de diamantes'});
  diamondShopFrame.src=`tienda-diamantes.html?${params}`;
  diamondShopFrame.addEventListener('load',()=>{
    if(!diamondShopFrame)return;
    diamondShopFrame.contentWindow.postMessage({type:'wsr:diamondshop-state',wallet:{oro:LM.gold,diamantes:LM.hdf},shop:diamondShopState()},location.origin);
  });
  modal('TIENDA DE DIAMANTES',diamondShopFrame);
  $('mbox').classList.add('diamondshop-modal');
}

function openSettings(){
  const fps=H('b',{class:'m',style:'color:var(--gr)'},$('fps')?.textContent||'—');
  modal('AJUSTES',
    H('div',{class:'lbl'},'CALIDAD GRÁFICA'),opt(Object.keys(QL),SET.q,v=>{SET.q=v;saveSet();quality()}),
    H('div',{class:'rowf'},H('span',{},'Rendimiento actual'),fps),
    H('div',{class:'rowf'},H('span',{},'Tablas de clasificación en la escena'),sw(SET.boards,v=>setBoards(v))),
    H('div',{class:'rowf'},H('span',{},'Voz: pulsar para hablar (V)'),sw(SET.ptt,v=>{SET.ptt=v;saveSet()})),
    rng('Volumen general','vol'),rng('Sensibilidad del ratón','sens'),
    H('p',{class:'note'},'Los ajustes se guardan en este navegador.'));
  const id=setInterval(()=>{if($('modal').hidden)return clearInterval(id);fps.textContent=fpsTxt},500);
}
function rng(label,k){const out=H('b',{class:'m'},String(SET[k]));const i=H('input',{type:'range',min:0,max:100,value:SET[k],'aria-label':label});i.addEventListener('input',()=>{SET[k]=+i.value;out.textContent=i.value;saveSet()});return H('div',{class:'rowf'},H('span',{},label),H('span',{style:'display:flex;gap:10px;align-items:center'},i,out))}

function openProfile(focus){openOverlay('perfil',focus)}
function openProfileCard(){
  const rk=LM.rank,eq=LM.weapons,set=isFullSet(LM.suit);
  modal('PERFIL',
    H('div',{class:'myidbox',style:'display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:10px;background:rgba(53,214,255,.08);box-shadow:inset 0 0 0 1px rgba(53,214,255,.3);margin-bottom:10px'},
      H('div',{style:'flex:1'},H('small',{style:'display:block;color:var(--mut);font:600 11px \'Chakra Petch\';letter-spacing:.1em'},'TU ID DE JUGADOR'),H('b',{style:'font:700 22px \'Chakra Petch\';letter-spacing:.12em;color:var(--cy)'},LM.publicId),H('small',{style:'display:block;color:var(--mut);font-size:11.5px'},'Compártelo para que te añadan como amigo o te escriban por privado.')),
      H('button',{class:'btn p',style:'height:38px',on:()=>copyId(LM.publicId)},'Copiar')),
    H('div',{class:'kv'},...[['JUGADOR',LM.name],['NIVEL',rk.level],['RANGO',rk.tier+' '+'I'.repeat(rk.div)],['DIAMANTES HDF',LM.hdf.toLocaleString('es')],['ORO',LM.gold.toLocaleString('es')],['TRAJE',set?T[set].name:'Mixto'],['ARMA PRINCIPAL',weaponName(eq.p)]].map(([k,v])=>H('div',{},H('small',{},k),H('b',{},String(v))))),
    H('div',{class:'opt'},H('button',{on:()=>{closeModal();openShop()}},'Abrir tienda'),H('button',{on:()=>{closeModal();openOverlay('inventario')}},'Abrir inventario')));
}
function openAccount(){
  modal('CAMBIAR DE JUGADOR',H('p',{style:'margin:0;color:#c9d6ea'},'Cada pestaña puede usar una cuenta local distinta para probar el grupo. Abre esta página en otra pestaña añadiendo #p2 (o #p3, #p4) al final del enlace: aparecerá aquí junto a tu operador y podréis chatear por EQUIPO.'),
    H('div',{class:'kv'},H('div',{},H('small',{},'CUENTA ACTUAL'),H('b',{},'#p'+ACCOUNT_NS)),H('div',{},H('small',{},'EN EL GRUPO'),H('b',{},(remotes.size+1)+' / 4'))));
}
/* Tocar una tabla de la escena abre los Rankings */
function boardModal(){openOverlay('rankings',{met:'kills'})}

/* pase de temporada */
/* Pase de batalla: página propia (pase.html) embebida; aquí solo se muestra su progreso en el menú */
function passState(sum){if(!sum||sum.season!==undefined&&sum.season!==seasonNumber())sum=syncPass();const lv=Math.min(50,sum.tier|0),pct=sum.tier>=50?100:(sum.xp%10000)/100,se=season();
  $('passBar').style.width=pct+'%';$('passLv').textContent=`${lv}/50`;$('passDot').hidden=!sum.avail;
  const b=$('nav').querySelector('[data-v="pase"]');b.title=`Temporada ${pad2(se.number)} · ${se.name} · termina en ${countdown(se.left)}`;return sum}
/* pone el pase en el día de hoy; si han pasado los 2 meses, cierra la temporada, entrega lo ganado y empieza la siguiente */
function syncPass(){const o=openPassState(),sum=savePass(o.srv);
  for(const e of o.ended)setTimeout(()=>toast(`Temporada ${pad2(e.number)} terminada en el nivel ${e.tier}${e.items.length?`: ${e.items.length} premios entregados`:''}. ¡Empieza la Temporada ${pad2(o.srv.info.number)}, ${o.srv.info.name}!`),1800);
  return sum}
/* cada partida real suma XP, oro y retos en el pase */
function passMatch(r,ffa){const o=openPassState(),m=o.srv.matchEnded({...matchEvent(r,ffa),x2:EV.fiebreWindow().live||xpEvent()});passState(savePass(o.srv));return m}
function openPass(){openOverlay('pase')}

/* evento Eclipse */
function eclipseEnd(){const d=new Date();d.setDate(d.getDate()+((7-d.getDay())%7||7));d.setHours(23,59,0,0);return d}
/* Operación Eclipse: abre el panel de Eventos directamente en el evento */
function openEvent(){openOverlay('eventos',{open:'eclipseInfo'})}
$('event').addEventListener('click',openEvent);

/* [plan] sala privada avanzada (mapa, límite, armas permitidas, cofres míticos bloqueados, baneos) */
$('priv').addEventListener('click',()=>openPrivateAdv(LOBBY_API));

/* ================= MENÚ LATERAL · TIENDA · MISIONES · EVENTOS · BUZÓN ================= */
const todayKey=()=>{const d=new Date();return`${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`};
const untilMidnight=()=>{const d=new Date(),m=new Date(d);m.setHours(24,0,0,0);const s=Math.max(0,(m-d)/1000|0);return`${String(s/3600|0).padStart(2,'0')}:${String(s/60%60|0).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`};
const isWeekend=()=>[0,6].includes(new Date().getDay());
const coinI=(sz=18)=>H('span',{class:'coin',style:`width:${sz}px;height:${sz}px`});
const gemI=(sz=18)=>{const sp=H('span',{class:'cur'});sp.innerHTML=`<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" aria-hidden="true" style="filter:drop-shadow(0 0 4px rgba(94,224,255,.8))"><path d="M7 3h10l5 6-10 12L2 9z" fill="url(#gmA)"/><path d="M2 9h20M7 3l5 6 5-6M12 9v12" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".8"/></svg>`;return sp};
/* precio con su moneda: 'gold' (oro) o 'hdf' (diamante) */
const money=(n,cur,sz=16)=>H('span',{class:'cur'},cur==='gold'?coinI(sz):gemI(sz),Number(n).toLocaleString('es'));
const missingMsg=r=>r?.reason==='coins'?(r.cur==='gold'?`Te faltan ${r.missing.toLocaleString('es')} de oro`:`Te faltan ${r.missing.toLocaleString('es')} HDF`):'No disponible';
function needHdf(r){toast(missingMsg(r));if(r?.cur==='hdf')setTimeout(()=>openHdfStore(),700);else if(r?.cur==='gold')setTimeout(()=>openHdfStore('oro'),700)}

/* ---------- Tienda de diamantes HDF y canje a oro ---------- */
function openHdfStore(focus){openDiamondShop(focus)}
$('hdfB').addEventListener('click',()=>openDiamondShop());
$('goldB').addEventListener('click',()=>openDiamondShop('oro'));

const ticking=(el,fn)=>{fn();const id=setInterval(()=>{if($('modal').hidden||!el.isConnected)return clearInterval(id);fn()},1000)};

/* ---------- Misiones: sistema único en wsr-missions.js, panel en misiones.html ---------- */
function track(id,n=1){const ch=MI.track(id,n);ch.filter(c=>c.done).forEach(c=>toast(`Misión completada: ${c.t} · reclámala en Misiones`));misState()}
function misState(){const n=MI.readyCount();$('misN').hidden=!n;$('misN').textContent=n;return n}
MI.onChange(misState);setInterval(()=>{if(MI.tick())misState()},60000);
function openMissions(focus){openOverlay('misiones',focus)}

/* ---------- Tienda: rotación diaria con compras reales del perfil ---------- */
function daySeed(){return [...todayKey()].reduce((a,c)=>a*31+c.charCodeAt(0)|0,7)>>>0}
function pick(arr,n,seed){const a=[...arr],o=[];let s=seed||1;while(a.length&&o.length<n){s=s*1103515245+12345>>>0;o.push(a.splice(s%a.length,1)[0])}return o}
const gunSvg=col=>{const d=document.createElementNS('http://www.w3.org/2000/svg','svg');d.setAttribute('viewBox','0 0 120 50');d.innerHTML=`<defs><linearGradient id="gs${col.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="${col}"/><stop offset="1" stop-color="#0a1424"/></linearGradient></defs><path d="M6 18h62l4-5h16v5h26v8H84l-4 4H58l-6 16H40l5-16H30l-6 4H6z" fill="url(#gs${col.slice(1)})" stroke="#000" stroke-opacity=".5"/><rect x="60" y="20" width="22" height="3" fill="#fff" opacity=".7"/>`;return d};
/* La tienda del día ahora vive en tienda.html (pestaña DESTACADOS). */
$('shopN').hidden=store.get('wsr-shop-seen:'+ACCOUNT_NS,'')===todayKey();

/* ---------- Eventos ---------- */
const TOUR_KEY='wsr-torneo:'+ACCOUNT_NS;
function nextSat(){const d=new Date();d.setDate(d.getDate()+((6-d.getDay()+7)%7||7));d.setHours(20,0,0,0);return d}
/* Panel de Eventos (eventos.html), embebido como la Tienda y el Inventario */
function openEvents(){openOverlay('eventos')}
/* puesto de la temporada: al cambiar de temporada deja el premio listo en Rankings */
setTimeout(()=>{const p=seasonPrize(LM,ACCOUNT_NS);if(p)toast(`Terminaste la Temporada ${p.n} en el puesto #${p.p}: reclama tu premio en Rankings`)},3500);
$('evN').hidden=store.get('wsr-ev-seen:'+ACCOUNT_NS,'')===todayKey();
/* avisos de Eventos: torneo con campana activada y fin de semana ×2 con recordatorio */
setTimeout(()=>{const tw=EV.torneoWindow(),ms=tw.start-Date.now();
  if(EV.torneoBell()&&(tw.live||ms<60*6e4))toast(tw.live?'El Torneo 2v2 está en juego':`El Torneo 2v2 empieza en ${Math.ceil(ms/6e4)} min`);
  else if(EV.findeRemind()&&EV.findeWindow().live)toast('Fin de semana ×2 activo: tus misiones diarias pagan el doble');},2500);

/* ---------- Buzón ---------- */
function mailState(){const n=unreadMail(ACCOUNT_NS);$('mailN').hidden=!n;$('mailN').textContent=n}
mailState();addEventListener('storage',e=>{if(e.key==='wsr-inbox:'+ACCOUNT_NS||e.key===ME_KEY)mailState()});addEventListener('wsr:live-me',mailState);{let f=true;onLive(()=>{if(f){f=false;return}mailState();diamondShopFrame?.contentWindow?.postMessage({type:'wsr:diamondshop-state',wallet:{oro:LM.gold,diamantes:LM.hdf},shop:diamondShopState()},location.origin)})}
$('mailB').addEventListener('click',()=>openOverlay('buzon'));
$('frB').addEventListener('click',()=>{S.ch='amigos';friendsMode=true;if($('chat').classList.contains('min'))$('chatMin').click();unread=0;renderLog()});

/* ---------- Selector de modo ---------- */
/* [plan] q = cola: ranked (Clasificación) · casual · duel4v4 · event. Los nuevos van al final para no mover el índice guardado. */
const MODES=[{n:'DUELO TÁCTICO',m:'4v4',map:'Estación 07',c:'#ff8a1f',q:'ranked'},{n:'ESCARAMUZA',m:'2v2',map:'Metrópolis en Ruinas',c:'#35d6ff',q:'casual'},{n:'BATALLA TOTAL',m:'6v6',map:'Fortaleza del Cañón',c:'#f5c542',q:'casual'},{n:'TODOS CONTRA TODOS',m:'Libre',map:'Mina de Cristal',c:'#c46bff',q:'casual'},{n:'OPERACIÓN ECLIPSE',m:'Evento',map:'Fortaleza del Cañón',c:'#b46bff',q:'event'},{n:'DUELO 4V4',m:'4v4',map:'Metrópolis en Ruinas',c:'#3ee08f',q:'duel4v4'}];
MODES[0].map=nextRankedMap();   /* [plan] clasificación: rotación completa de mapas */
let MODE=Math.min(MODES.length-1,Math.max(0,store.get('wsr-mode:'+ACCOUNT_NS,0)|0));
function modeUI(){const m=MODES[MODE];$('modeN').textContent=m.n;$('modeD').textContent=`${m.m} · ${m.map}`;
  $('modeL').replaceChildren(...MODES.map((x,i)=>H('button',{role:'option','aria-selected':i===MODE,on:()=>{MODE=i;store.set('wsr-mode:'+ACCOUNT_NS,i);modeUI();closeModes();toast(`Modo: ${x.n} ${x.m}`)}},H('i',{class:'tg',style:`background:linear-gradient(135deg,${x.c},#0b1730)`},x.m),H('span',{},H('b',{},x.n),H('small',{},x.map)))),
    H('hr'),H('button',{on:()=>{closeModes();setView('salas')}},H('i',{class:'tg',style:'background:rgba(255,77,94,.25);color:#ff8a95'},'LIVE'),H('span',{},H('b',{},'SALAS EN VIVO'),H('small',{},'Únete a una sala abierta'))))}
function closeModes(){$('modeL').hidden=true;$('modeB').setAttribute('aria-expanded','false')}
$('modeB').addEventListener('click',e=>{e.stopPropagation();const o=$('modeL').hidden;$('modeL').hidden=!o;$('modeB').setAttribute('aria-expanded',String(o));if(o)$('modeL').querySelector('[aria-selected=true]')?.focus()});
addEventListener('click',e=>{if(!$('modeL').hidden&&!e.composedPath().includes($('modeL')))closeModes()});
modeUI();mailState();misState();

/* ---------- Inventario: todo lo que posees, con miniaturas reales y equipar en un toque ---------- */
const INV={tab:'trajes',q:''},TH={};let thR=null;
const RARC={comun:'#a3adbb',raro:'#35d6ff',epico:'#b46bff',legendario:'#ffc24a',premium:'#f5c542'};
const SKC={normal:'#9fb3c8',oro:'#f5c542',neon:'#24e6ff',magma:'#ff5a1a'};
function thumbR(){idleRelease('lobby',()=>{const r=thR?.r;thR=null;freeRenderer(r)});if(thR&&!thR.r.getContext().isContextLost())return thR;const c=document.createElement('canvas'),r=new THREE.WebGLRenderer({canvas:c,antialias:true,alpha:true,preserveDrawingBuffer:true});
  r.setSize(240,240,false);r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=1.15;r.useLegacyLights=true;
  const sc=new THREE.Scene();sc.environment=scene.environment;sc.add(new THREE.HemisphereLight(0xbcd6ff,0x0a0f18,.8));
  const k=new THREE.DirectionalLight(0xffffff,1.8);k.position.set(3,5,4);sc.add(k);const rm=new THREE.DirectionalLight(0x35d6ff,1.5);rm.position.set(-3,3,-4);sc.add(rm);
  const cam=new THREE.PerspectiveCamera(26,1,.1,50),ch=new CharacterVisualApplier();ch.root.rotation.y=-.35;const wg=new THREE.Group();sc.add(ch.root,wg);
  return thR={r,c,sc,cam,ch,wg,rm}}
function thumbOf(key){if(TH[key])return TH[key];const t=thumbR(),[kind,id,skin]=key.split(':');
  t.wg.clear();t.ch.root.visible=kind==='s';
  if(kind==='s'){t.ch.apply(fullSet(id));t.ch.update(0);t.cam.position.set(0,1.4,8.2);t.cam.lookAt(0,1.38,0);t.rm.color.set(RARC[T[id].rarity]||0x35d6ff)}
  else{const w=weaponModel(id,skin),bb=new THREE.Box3().setFromObject(w),sz=bb.getSize(new THREE.Vector3()),ct=bb.getCenter(new THREE.Vector3());
    w.position.sub(ct);const h=new THREE.Group();h.add(w);h.scale.setScalar(2.4/Math.max(sz.x,sz.y,sz.z,.01));h.rotation.set(.25,-.6,0);t.wg.add(h);
    t.cam.position.set(0,.2,6);t.cam.lookAt(0,0,0);t.rm.color.set(SKC[skin]||0x35d6ff)}
  t.r.render(t.sc,t.cam);return TH[key]=t.c.toDataURL('image/png')}
let thQ=[],thBusy=false;
function pumpThumbs(){if(thBusy)return;thBusy=true;(function step(){const t0=performance.now();while(thQ.length&&performance.now()-t0<18){const el=thQ.shift();if(!el.isConnected)continue;try{el.src=thumbOf(el.dataset.th)}catch(e){}}
  if(thQ.length)setTimeout(step,16);else thBusy=false})()}
const pic=key=>{const im=H('img',{alt:'','data-th':key,style:'width:100%;height:100%;object-fit:contain'});if(TH[key])im.src=TH[key];else thQ.push(im);return im};
const SLOTN={p:'Principal',s:'Secundaria',m:'Cuerpo a cuerpo',g:'Granada'};
function invItems(){const q=INV.q.trim().toLowerCase(),ok=n=>!q||n.toLowerCase().includes(q),cur=isFullSet(LM.suit),eq=LM.weapons;
  if(INV.tab==='trajes')return LM.ownedThemes.filter(id=>T[id]&&id!=='_maniqui'&&ok(T[id].name)).sort((a,b)=>(b===cur)-(a===cur)).map(id=>{const t=T[id],on=cur===id,rc=RARC[t.rarity];
    return H('div',{class:'it'+(on?' on':''),style:`--rc:${rc}88;--rg:${rc}33;--rcol:${rc}`},H('div',{class:'pic tall'},pic('s:'+id)),H('span',{class:'r'},(t.rarity==='premium'?'PREMIUM':t.rarity.toUpperCase())),H('b',{},'Traje '+t.name),
      H('button',{class:'btn'+(on?'':' p'),...(on?{disabled:''}:{}),on:()=>{LM.equipSuit(fullSet(id));toast(`Traje ${t.name} equipado`);openInventory()}},on?'✓ Equipado':'Equipar'))});
  if(INV.tab==='armas')return LM.ownedWeapons.filter(id=>weaponInfo(id)&&ok(weaponName(id))).sort((a,b)=>'psmg'.indexOf(weaponInfo(a).slot)-'psmg'.indexOf(weaponInfo(b).slot)).map(id=>{const wi=weaponInfo(id),sl=wi.slot,on=eq[sl]===id,a=ARMORY_BY[id],rc=a?ARMORY_RAR[a.rar][1]:'#9fb3c8',sk=LM.skinSel(id);
    return H('div',{class:'it'+(on?' on':''),style:`--rc:${rc}88;--rg:${rc}33;--rcol:${rc}`},H('div',{class:'pic'},pic(`w:${id}:${sk}`)),H('span',{class:'r'},(a?ARMORY_RAR[a.rar][0]:'Equipo').toUpperCase()+' · '+SLOTN[sl].toUpperCase()),H('b',{},weaponName(id)+(sk!=='normal'?' · '+ARMORY_SKINS.find(s=>s[0]===sk)[1]:'')),
      H('button',{class:'btn'+(on?'':' p'),...(on?{disabled:''}:{}),on:()=>{LM.equipWeapon(sl,id);toast(`${weaponName(id)} equipada (${SLOTN[sl]})`);openInventory()}},on?'✓ Equipada':'Equipar'))});
  const out=[];for(const id of LM.ownedWeapons){if(!ARMORY_BY[id])continue;for(const k of LM.skinsOf(id)){if(k==='normal'||!ok(weaponName(id)+' '+k))continue;const on=LM.skinSel(id)===k,col=SKC[k],nm=ARMORY_SKINS.find(s=>s[0]===k)[1];
    out.push(H('div',{class:'it'+(on?' on':''),style:`--rc:${col}88;--rg:${col}33;--rcol:${col}`},H('div',{class:'pic'},pic(`w:${id}:${k}`)),H('span',{class:'r'},'APARIENCIA · '+nm.toUpperCase()),H('b',{},weaponName(id)),
      H('button',{class:'btn'+(on?'':' p'),...(on?{disabled:''}:{}),on:()=>{LM.setWeaponSkin(id,k);const sl=weaponInfo(id).slot;if(LM.weapons[sl]!==id)LM.equipWeapon(sl,id);toast(`${nm} aplicada a ${weaponName(id)}`);openInventory()}},on?'✓ En uso':'Usar')))}}
  return out}
function openInventory(){
  const nSuits=LM.ownedThemes.filter(id=>T[id]&&id!=='_maniqui').length,nW=LM.ownedWeapons.filter(id=>weaponInfo(id)).length,nSk=LM.ownedWeapons.reduce((a,id)=>a+(ARMORY_BY[id]?LM.skinsOf(id).length-1:0),0);
  const grid=H('div',{class:'shop inv'}),fill=()=>{const it=invItems();grid.replaceChildren(...(it.length?it:[H('p',{class:'note',style:'grid-column:1/-1;text-align:center;padding:24px'},INV.q?'Nada coincide con tu búsqueda.':INV.tab==='apariencias'?'Aún no tienes apariencias. Consíguelas en la Armería, la Tienda o el Pase.':'Aún no tienes objetos aquí.')]));pumpThumbs()};
  const srch=H('input',{type:'search',placeholder:'Buscar…','aria-label':'Buscar en el inventario',value:INV.q,style:'flex:1;min-width:140px;height:40px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.35);padding:0 12px;font-size:15px'});
  srch.addEventListener('input',()=>{INV.q=srch.value;fill()});
  const tabs={trajes:`Trajes (${nSuits})`,armas:`Armas (${nW})`,apariencias:`Apariencias (${nSk})`};
  modal('INVENTARIO',
    H('div',{class:'kv',style:'grid-template-columns:repeat(auto-fit,minmax(120px,1fr))'},...[['TRAJES',`${nSuits} / ${Object.keys(T).filter(x=>x!=='_maniqui').length}`],['ARMAS',String(nW)],['APARIENCIAS',String(nSk)],['ORO',money(LM.gold,'gold',18)],['DIAMANTES HDF',money(LM.hdf,'hdf',18)]].map(([k,v])=>H('div',{},H('small',{},k),H('b',{},v)))),
    H('div',{style:'display:flex;gap:10px;flex-wrap:wrap;align-items:center'},opt(Object.values(tabs),tabs[INV.tab],v=>{INV.tab=Object.keys(tabs).find(k=>tabs[k]===v);fill()}),srch),
    grid,
    H('div',{class:'opt'},H('button',{on:()=>{closeModal();openOverlay('inventario')}},'Abrir Inventario'),H('button',{on:()=>{closeModal();openShop()}},'Ir a la Tienda')));
  $('mbox').classList.add('wide');fill();
}
/* ================= MATCHMAKING ================= */
let lastMM='idle';
const MM={st:'idle',t0:0,tm:null,found:0,need:8,label:'',map:''};
function startSearch(label='Partida rápida',map,opt={}){
  const q=opt.event?'event':opt.ranked?'ranked':'casual',m=MODES[MODE],off=queueOff(m.m===(opt.fmt||'4v4')&&m.q==='duel4v4'&&q==='casual'?'duel4v4':q);
  if(maintenance()?.on)return toast('Servidor en mantenimiento: las partidas vuelven en breve');
  if(off)return toast(q==='ranked'?'La clasificatoria está en pausa. Prueba otro modo':'Este modo está en pausa. Prueba otro');
  if(MM.st!=='idle')cancelSearch(true);
  const fmt=FORMAT_MAX[opt.fmt]?opt.fmt:'4v4';
  Object.assign(MM,{event:opt.event||null,ranked:!!opt.ranked,fmt,rules:null,st:'search',t0:Date.now(),found:1+remotes.size,need:FORMAT_MAX[fmt],label,map:map||MAPS[Math.floor(Math.random()*MAPS.length)],eta:4+Math.random()*4});
  renderMM();clearInterval(MM.tm);MM.tm=setInterval(stepMM,500);
}
/* Sala (en línea, privada o contra bots): sin cola, la partida se abre al momento. false = ya estás en una partida */
function playRoom(r){
  if(ovOpen==='partida')return false;if(MM.st!=='idle')cancelSearch(true);if(!$('modal').hidden)closeModal();
  LAST={label:r.name||'Sala privada',map:r.map,fmt:r.format,ranked:false,event:null,rules:r.rules||null,need:r.max,online:!!r.online,room:r};launch();return true
}
function stepMM(){
  const el=(Date.now()-MM.t0)/1000;
  if(MM.st==='search'){if(MM.found<MM.need&&Math.random()<.55)MM.found++;if(el>MM.eta){MM.found=MM.need;MM.st='found';MM.t1=Date.now();beep()}}
  else if(MM.st==='found'&&(Date.now()-MM.t1)/1000>10){toast('No aceptaste a tiempo: vuelves a la cola');MM.st='search';MM.t0=Date.now();MM.found=Math.max(1,MM.need-3)}
  else if(MM.st==='load'&&(Date.now()-MM.t1)/1000>1.4){deploy();return}
  renderMM();
}
function cancelSearch(silent){clearInterval(MM.tm);MM.st='idle';renderMM();if(!silent)toast('Búsqueda cancelada')}
function renderMM(){
  const box=$('mm'),go=$('go'),el=Math.floor((Date.now()-MM.t0)/1000),tt=`${Math.floor(el/60)}:${String(el%60).padStart(2,'0')}`;
  go.classList.toggle('srch',MM.st!=='idle');if(MM.st!==lastMM){if(MM.st==='search')hero.play('aim');else if(MM.st==='idle')hero.play('ready');lastMM=MM.st}$('goT').textContent=MM.st==='idle'?'PARTIDA RÁPIDA':MM.st==='search'?'CANCELAR '+tt:'EN PARTIDA';
  box.hidden=MM.st==='idle';if(box.hidden){box.dataset.st='';return}
  /* mismo estado: sólo se actualizan textos y huecos (si se reconstruye, los clics en Aceptar/Cancelar se pierden) */
  if(box.dataset.st===MM.st&&(MM.st==='search'||MM.st==='found')){
    const sl=box.querySelector('.slots8');if(sl)[...sl.children].forEach((x,i)=>x.classList.toggle('on',i<MM.found));
    if(MM.st==='search'){const ss=box.querySelectorAll('.sub');if(ss[0])ss[0].textContent=`${MM.label} · ${MM.map} · ${tt}`;if(ss[1])ss[1].textContent=`${MM.found}/${MM.need} jugadores`}
    else{const b=box.querySelector('.btn.p');if(b)b.textContent=`Aceptar (${10-Math.floor((Date.now()-MM.t1)/1000)})`}
    return}
  box.dataset.st=MM.st;
  const dots=H('div',{class:'slots8'},...Array.from({length:Math.min(MM.need,16)},(_,i)=>H('i',{class:i<MM.found?'on':''})));
  if(MM.st==='search')box.replaceChildren(H('div',{class:'ring'}),H('b',{class:'big h'},'BUSCANDO PARTIDA'),H('span',{class:'sub'},`${MM.label} · ${MM.map} · ${tt}`),dots,H('span',{class:'sub m'},`${MM.found}/${MM.need} jugadores`),H('div',{class:'acts'},H('button',{class:'btn',on:()=>cancelSearch()},'Cancelar')));
  else if(MM.st==='found'){const left=10-Math.floor((Date.now()-MM.t1)/1000);box.replaceChildren(H('b',{class:'big h',style:'color:var(--gr)'},'¡PARTIDA ENCONTRADA!'),H('span',{class:'sub'},`${MM.label} · ${MM.map}`),dots,H('div',{class:'acts'},H('button',{class:'btn p',on:()=>{MM.st='load';MM.t1=Date.now();renderMM()}},`Aceptar (${left})`),H('button',{class:'btn',on:()=>cancelSearch()},'Rechazar')))}
  else if(MM.st==='load'){const p=Math.min(100,((Date.now()-MM.t1)/1400)*100);box.replaceChildren(H('b',{class:'big h'},'CARGANDO ARENA'),H('span',{class:'sub'},`${MM.map} · equipamiento sincronizado`),H('div',{class:'bar',style:'height:8px'},H('i',{style:`width:${p}%`})))}
}
/* Partida real: se abre la escena (partida.html) con el mapa, el formato y las reglas de la búsqueda.
   Al terminar, la escena envía 'wsr:partida-end' con el resultado y aquí se guarda y se muestra. */
let LAST=null;
function deploy(){
  LAST={label:MM.label||'Partida rápida',map:MM.map,fmt:MM.fmt||'4v4',ranked:!!MM.ranked,event:MM.event,rules:MM.rules,need:MM.need};
  cancelSearch(true);launch();
}
function launch(){
  openOverlay('partida',{map:LAST.map,fmt:LAST.fmt,mode:LAST.label,max:LAST.need,...(LAST.ranked?{ranked:1}:{}),...(LAST.event?{event:LAST.event}:{}),
    ...(LAST.rules?.allowedCats?{cats:LAST.rules.allowedCats.join(',')}:{}),...(LAST.rules?.roundTime?{rules:JSON.stringify(combatRules(LAST.rules))}:{}),...(remotes.size&&!LAST.online?{team:[...remotes.values()].map(r=>r.name).join(',')}:{})});
}
function matchResult(raw){
  if(!raw)return;const u=new URLSearchParams(location.search);   /* sin LAST: la partida se abrió por enlace o tras recargar */
  const L0=LAST||(LAST={label:u.get('f_mode')||'Partida rápida',map:MAPS.includes(u.get('f_map'))?u.get('f_map'):MAPS[0],fmt:u.get('f_fmt')||'4v4',need:Number(u.get('f_max'))||8});
  const r={...raw,mode:L0.label,ranked:L0.ranked,event:L0.event,map:L0.map};
  if(r.abandoned&&!r.ranked){toast('Has abandonado la partida: no se guarda el resultado');return}
  if(!r.abandoned&&(r.ranked||L0.rules?.chests))r.chests=matchChests(LOBBY_API,r.ranked?null:L0.rules);   /* [plan] cofres con armas por probabilidad */
  const ev=L0.event,before=ev?EV.eclipseDone():0,ch=MI.recordMatch(r),pm=r.abandoned?null:passMatch(r,L0.fmt==='Libre');
  if(r.ranked){MODES[0].map=nextRankedMap();modeUI()}   /* [plan] siguiente mapa de la rotación */
  if(!r.abandoned&&EV.recordZone(r.zoneSecs))toast('Zona cero completado: +850 XP');
  const evTxt=ev?` Operación Eclipse: ${EV.eclipseDone()} / 5 misiones.`:'';
  const again=()=>{closeModal();
    if(L0.online){if(S.view!=='salas')setView('salas');return}
    if(L0.room)return playRoom(L0.room);
    startSearch(L0.label,L0.ranked?nextRankedMap():ev?L0.map:MAPS[(MAPS.indexOf(L0.map)+1)%MAPS.length],{event:ev,fmt:L0.fmt,ranked:L0.ranked})};
  modal(r.draw?'EMPATE':r.win?'¡VICTORIA!':r.abandoned?'PARTIDA ABANDONADA':'DERROTA',
    H('div',{class:'kv'},...[['MODO',L0.label],['MAPA',L0.map],['MARCADOR',`${r.score} - ${r.enemyScore}`],['ELIMINACIONES',r.kills],['MUERTES',r.deaths],['DAÑO',r.dmg],['PRECISIÓN',r.acc+' %'],['PUESTO',r.place],...(r.chests?[['COFRES',r.chests.length?r.chests.map(c=>`${c.name} (${c.rar})`).join(' · '):'Ninguno']]:[])].map(([k,v])=>H('div',{},H('small',{},k),H('b',{},String(v))))),
    H('p',{class:'note',style:'margin:0'},(ch.length?`Misiones que avanzaron: ${ch.map(c=>c.t+(c.done?' ✓':` (${c.p}/${c.g})`)).join(' · ')}.`:'Ninguna misión avanzó esta vez.')+evTxt+(pm?.ok?` Pase: +${pm.total} XP${pm.kind?` (${pm.kind})`:''}${pm.up?`, ¡subes al nivel ${pm.tier}!`:''} y +${pm.gold} de oro.`:'')),
    H('div',{class:'opt'},H('button',{on:()=>{closeModal();openMissions()}},'Ver misiones'),...(ev?[H('button',{on:()=>{closeModal();openEvent()}},'Ver evento')]:[]),H('button',{on:again},L0.online?'Volver a la sala':'Otra partida')));
  ch.filter(c=>c.done).forEach(c=>toast(`Misión completada: ${c.t}`));if(ch.some(c=>c.done)||pm?.up)snd()?.play(pm?.up?'uiNivel':'uiPremio');
  if(ev&&EV.eclipseDone()>before&&EV.eclipseDone()>=5)toast('¡Operación Eclipse completada! Reclama tu recompensa en Eventos');
}
$('go').addEventListener('click',()=>{if(MM.st==='idle'){const m=MODES[MODE];if(m.q==='ranked'){m.map=nextRankedMap();modeUI()}startSearch(`${m.n[0]+m.n.slice(1).toLowerCase()} ${m.m}`,m.map,{fmt:m.m,ranked:m.q==='ranked',event:m.q==='event'?'eclipse':null})}else if(MM.st==='search')cancelSearch()});
function beep(){snd()?.play('uiPartida')}

/* ================= CHAT · AMIGOS · EQUIPO ================= */
const LOG=[{ch:'global',who:'Nova',txt:'¿Alguien para ranked?',at:Date.now()-240e3},{ch:'global',who:'Ghost',txt:'Me apunto.',at:Date.now()-200e3},{ch:'global',who:'Vortex',txt:'¡Vamos!',at:Date.now()-150e3},{ch:'equipo',sys:true,txt:'Eres líder del equipo. Abre Amigos desde la barra superior o escribe /am en el chat.'}];
let unread=0;const muted=new Set();
let friendsMode=false;
const CHAT_VISIBLE={global:true,equipo:true,amigos:true,privado:true};
const CHAT_CHANNELS={global:['GL','gl'],equipo:['EQ','eq'],amigos:['AM','am'],privado:['PR','pr']};
const chatBC='BroadcastChannel' in self?new BroadcastChannel('wsr-chat:grupo-demo'):null;
const FR_KEY='wsr-friends:'+ACCOUNT_NS;
const FR=store.get(FR_KEY,null)||{Nova:'friend',Ghost:'friend',Phantom:'friend',Kairo:'incoming'};
const saveFR=()=>store.set(FR_KEY,FR);
const tierColor=t=>({bronce:'#c98a5a',plata:'#c9d6ea',oro:'#f5c542',platino:'#3ef0c8',diamante:'#35d6ff',maestro:'#c88bff',elite:'#ffd76a'})[String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')]||'#9fb0c3';
function rankTxt(t,d){return (String(t||'Sin rango').toUpperCase()+(d?' '+'I'.repeat(d):''))}
const STATUS={on:'En línea',game:'En partida',off:'Desconectado'};
function info(name){
  if(name===LM.name){const r=LM.rank;return{lv:r.level,tier:r.tier,div:r.div,c:'#ffd76a',me:true,leader:isLeader()}}
  const p=PEOPLE[name]||{lv:1,tier:'',div:0,c:'#9fd8ff'},r=inTeam(name);
  return{...p,team:!!r,leader:r&&TEAM.leader===r.peer};
}
function rkI(color){const s=H('span',{class:'rkI'});s.innerHTML=`<svg viewBox="0 0 22 20" width="14" height="13" aria-hidden="true"><path d="M11 1l9 4v6l-9 8-9-8V5z" fill="${color}" opacity=".25"/><path d="M4 7l7 5 7-5M4 11l7 5 7-5" stroke="${color}" stroke-width="2.4" fill="none"/></svg>`;return s}
function nameTag(name){const i=info(name);return H('span',{class:'who',role:'button',tabindex:0,'data-n':name,title:'Ver ficha de '+name},...(i.leader?[H('span',{class:'crown',title:'Líder del equipo'},'♛')]:[]),H('span',{class:'lv'},'NV '+i.lv),rkI(tierColor(i.tier)),H('b',{style:'color:'+i.c,...(aliasOf(name)?{title:name}:{})},displayName(name)))}   /* [plan] apodo local */
const hhmm=t=>new Date(t||Date.now()).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'});
function msgEl(m){const i=info(m.who),tc=tierColor(i.tier);
  const [tag,style]=CHAT_CHANNELS[m.ch]||CHAT_CHANNELS.global;
  return H('div',{class:'msg'+(m.who===LM.name?' me':'')},
    H('span',{class:'av',style:`background:linear-gradient(145deg,${i.c},#0b1730)`,'aria-hidden':'true'},m.who[0].toUpperCase(),...(i.me||PEOPLE[m.who]?.st==='on'||i.team?[H('i')]:[])),
    H('div',{class:'bd'},H('div',{class:'meta'},H('span',{class:'chat-channel-tag '+style},tag),nameTag(m.who),H('span',{class:'rk',style:'color:'+tc},rankTxt(i.tier,i.div)),H('time',{},hhmm(m.at))),H('div',{class:'tx'},m.txt)))}
function renderLog(){
  const lg=$('log'),pv=S.ch==='privado';
  if(friendsMode)lg.replaceChildren();
  else if(pv&&S.dm){const t=CHAT_VISIBLE.privado?DMS[S.dm]||[]:[];DMU[S.dm]=0;saveDM();lg.replaceChildren(...(t.length?t.slice(-80).map(m=>msgEl({...m,ch:'privado'})):[H('p',{class:'sys'},CHAT_VISIBLE.privado?`Empieza tu conversación privada con ${S.dm}. Solo vosotros dos veis estos mensajes.`:'El canal privado está oculto en los ajustes del chat.')]))}
  else if(pv)lg.replaceChildren(...(Object.keys(DMS).length?[H('p',{class:'sys'},'Elige una conversación o escribe /pr Nombre para iniciar una.')]:[H('p',{class:'sys'},'Usa /pr Nombre para iniciar un mensaje privado.')]))
  else lg.replaceChildren(...LOG.filter(m=>['global','equipo','amigos'].includes(m.ch)&&CHAT_VISIBLE[m.ch]&&!muted.has(m.who)).slice(-60).map(m=>m.sys?H('p',{class:'sys'},m.txt):msgEl(m)));
  lg.scrollTop=lg.scrollHeight;
  const ch=$('chat');ch.classList.toggle('eq',S.ch==='equipo');ch.classList.toggle('fr',friendsMode||(pv&&!S.dm));ch.classList.toggle('dm',pv&&!!S.dm);
  $('friends').hidden=!(friendsMode||(pv&&!S.dm));
  $('teamBar').hidden=S.ch!=='equipo'||friendsMode;
  if(friendsMode)friendsUI();
  [...$('chTabs').children].forEach(b=>{const on=b.dataset.ch===S.ch;b.classList.toggle('on',on);b.setAttribute('aria-selected',on)});
  const req=Object.values(FR).filter(v=>v==='incoming').length;for(const id of ['frN','frTabN']){
    $(id).hidden=!req;$(id).textContent=req>99?'99+':String(req);
  }
  const dmn=Object.values(DMU).reduce((a,b)=>a+(b||0),0);$('chTabs').children[3].replaceChildren('PRIVADO',...(dmn?[H('span',{class:'n'},dmn>99?'99+':String(dmn))]:[]));
  $('unread').hidden=!unread;$('unread').textContent=unread;
  $('chatChannel').textContent=CHAT_CHANNELS[S.ch][0];
  $('chatChannel').className=`chat-channel ch-${CHAT_CHANNELS[S.ch][1]}`;
  $('msg').placeholder=friendsMode?'Buscar amigo por nombre o ID…':'Usa /gl, /eq, /am, /pr Nombre';
  if(friendsMode&&$('msg').value!==S.fq)$('msg').value=S.fq;
  document.querySelectorAll('[data-chat-filter]').forEach(input=>{input.checked=!!CHAT_VISIBLE[input.dataset.chatFilter]});
  $('chatF').querySelector('.chat-send').setAttribute('aria-label','Enviar');
  if(pv){if(S.dm)dmBarUI();else dmListUI()}
  renderTyping();
}
function push(m){m.at=m.at||Date.now();LOG.push(m);if(LOG.length>400)LOG.splice(0,LOG.length-400);const visible=!friendsMode&&S.ch!=='privado'&&CHAT_VISIBLE[m.ch]&&!$('chat').classList.contains('min');if(!muted.has(m.who)&&!visible)unread++;renderLog()}
function sys(txt,ch){push({ch,sys:true,txt})}

function teamUI(){
  const rows=[H('div',{class:'mem'},H('span',{class:'nm'},nameTag(LM.name)),isLeader()?H('span',{class:'lbl',style:'color:var(--gd)'},'LÍDER'):H('button',{class:'ib red',on:leaveTeam},'Salir'))];
  for(const r of remotes.values()){
    const b=isLeader()?H('button',{class:'ib red','aria-label':'Expulsar a '+r.name,on:e=>{const t=e.currentTarget;if(t.dataset.ok)return kick(r.peer);t.dataset.ok=1;t.textContent='¿Seguro?';setTimeout(()=>{if(t.isConnected){delete t.dataset.ok;t.textContent='Expulsar'}},3000)}},'Expulsar')
      :TEAM.leader===r.peer?H('span',{class:'lbl',style:'color:var(--gd)'},'LÍDER'):H('span');
    rows.push(H('div',{class:'mem'},H('span',{class:'nm'},nameTag(r.name)),b));
  }
  for(let i=remotes.size;i<3;i++)rows.push(H('div',{class:'mem empty',role:'button',tabindex:0,on:()=>{S.ch='amigos';friendsMode=true;renderLog()}},isLeader()?'+ Invitar amigo':'Hueco libre'));
  $('teamBar').replaceChildren(...rows);
  if(friendsMode)friendsUI();
}
/* ---------- Directorio de jugadores: nombre + ID público ----------
   Bots del lobby, jugadores reales vistos en esta sesión y cuentas creadas en este navegador. */
function localAccounts(){try{return Object.values(JSON.parse(localStorage.getItem('wsr.accounts')||'{}'))}catch(e){return[]}}
function directory(){
  const out=new Map();for(const n in PEOPLE)if(n!==LM.name)out.set(n,{name:n,pid:PEOPLE[n].pid||''});
  for(const a of localAccounts()){const pid=a.pid||playerCode(a.uid);if(a.name&&a.name!==LM.name&&pid!==LM.publicId&&!out.has(a.name))out.set(a.name,{name:a.name,pid,local:true})}
  return [...out.values()];
}
const pidOf=n=>PEOPLE[n]?.pid||directory().find(d=>d.name===n)?.pid||'';
function findPlayer(q){q=String(q).trim();if(!q)return null;const code=normalizeCode(q);
  if(code){if(code===LM.publicId)return{me:true};return directory().find(d=>d.pid===code)||null}
  if(q.toLowerCase()===LM.name.toLowerCase())return{me:true};
  return directory().find(d=>d.name.toLowerCase()===q.toLowerCase())||null}
function ensurePerson(d){if(!PEOPLE[d.name])PEOPLE[d.name]={lv:1,tier:'',div:0,c:'#9fd8ff',real:true,st:'off',pid:d.pid};else if(!PEOPLE[d.name].pid)PEOPLE[d.name].pid=d.pid;return d.name}
function matchQ(n){const q=S.fq.trim().toLowerCase();if(!q)return true;const id=(pidOf(n)||'').toLowerCase(),qq=q.replace(/[^a-z0-9]/g,'');
  const byN=n.toLowerCase().includes(q),byI=qq.length>=2&&id.replace(/[^a-z0-9]/g,'').includes(qq.replace(/^wsr/,''));
  return S.fm==='nombre'?byN:S.fm==='id'?byI:(byN||byI)}
function copyId(t){navigator.clipboard?.writeText(t).then(()=>toast('ID copiado: '+t),()=>toast('Tu ID: '+t))}
function friendsUI(){
  const names=Object.keys(FR),by=s=>names.filter(n=>FR[n]===s&&matchQ(n)),ord={on:0,game:1,off:2},q=S.fq.trim();
  const row=(n,...acts)=>{const p=PEOPLE[n]||{};return H('div',{class:'mem'},H('i',{class:'on-dot'+(p.st==='on'?' y':p.st==='game'?' g':'')}),H('span',{class:'nm'},nameTag(n),H('span',{class:'pid'},pidOf(n))),...acts)};
  const dmB=n=>H('button',{class:'ib dm',title:'Mensaje privado a '+n,'aria-label':'Mensaje privado a '+n,on:()=>openDM(n)},'💬');
  const out=[];
  /* filtros: todo · nombre · ID, y tu propio ID para compartirlo */
  const fb=H('div',{class:'fbar'},...[['todo','TODO'],['nombre','NOMBRE'],['id','ID']].map(([k,l])=>H('button',{class:S.fm===k?'on':'',on:()=>{S.fm=k;friendsUI()}},l)),
    H('span',{class:'myid',title:'Copiar mi ID',role:'button',tabindex:0,on:()=>copyId(LM.publicId)},'MI ID ',H('b',{},LM.publicId)));
  out.push(fb);
  const inc=by('incoming');if(inc.length){out.push(H('div',{class:'fsec'},'SOLICITUDES'));inc.forEach(n=>out.push(row(n,H('button',{class:'ib p',on:()=>acceptFriend(n)},'Aceptar'),H('button',{class:'ib',on:()=>{delete FR[n];saveFR();renderLog()}},'✕'))))}
  const fr=by('friend').sort((a,b)=>ord[PEOPLE[a]?.st||'off']-ord[PEOPLE[b]?.st||'off']),all=names.filter(n=>FR[n]==='friend');
  out.push(H('div',{class:'fsec'},q?`AMIGOS · ${fr.length} COINCIDEN`:`AMIGOS · ${all.filter(n=>PEOPLE[n]?.st==='on').length}/${all.length} EN LÍNEA`));
  if(!all.length)out.push(H('p',{class:'note',style:'margin:0'},'Aún no tienes amigos. Busca por nombre o ID abajo.'));
  fr.forEach(n=>{const st=PEOPLE[n]?.st,t=inTeam(n);out.push(row(n,dmB(n),t?H('span',{class:'lbl'},'EN EQUIPO'):st==='on'?H('button',{class:'ib',on:()=>invite(n)},'Invitar'):H('span',{class:'lbl'},STATUS[st||'off'].toUpperCase())))});
  const pen=by('pending');if(pen.length){out.push(H('div',{class:'fsec'},'ENVIADAS'));pen.forEach(n=>out.push(row(n,H('span',{class:'lbl'},'PENDIENTE'))))}
  if(q){const res=directory().filter(d=>!FR[d.name]&&matchQ(d.name)).slice(0,6);
    out.push(H('div',{class:'fsec'},'RESULTADOS DE LA BÚSQUEDA'));
    if(!res.length&&!fr.length)out.push(H('p',{class:'note',style:'margin:0'},`Nadie coincide con «${q.slice(0,24)}»${S.fm==='id'?' (busca con el ID completo o parte de él, p. ej. WSR-7K4Q)':''}.`));
    res.forEach(d=>{ensurePerson(d);out.push(row(d.name,dmB(d.name),H('button',{class:'ib',on:()=>addFriend(d.pid||d.name)},'+ Amigo')))})}
  else{const sug=Object.keys(PEOPLE).filter(n=>!FR[n]&&!PEOPLE[n].real&&n!==LM.name).slice(0,3);
    if(sug.length){out.push(H('div',{class:'fsec'},'SUGERIDOS'));sug.forEach(n=>out.push(row(n,H('button',{class:'ib',on:()=>addFriend(n)},'+ Amigo'))))}}
  $('friends').replaceChildren(...out);
}
function acceptFriend(n){FR[n]='friend';saveFR();toast(`${n} ahora es tu amigo`);const pid=pidOf(n);if(PEOPLE[n]?.real&&pid)chatBC?.postMessage({type:'facc',to:pid,who:LM.name,pid:LM.publicId});renderLog()}
function addFriend(q){
  const d=findPlayer(q);
  if(d?.me)return toast('Ese eres tú. Comparte tu ID para que te añadan');
  if(!d)return toast(normalizeCode(q)?`No hay ningún jugador con el ID ${normalizeCode(q)}`:`No encontramos a «${String(q).slice(0,24)}». Prueba con su ID (WSR-…)`);
  const n=ensurePerson(d);
  if(FR[n]==='friend')return toast(`${n} ya es tu amigo`);
  if(FR[n]==='incoming')return acceptFriend(n);
  FR[n]='pending';saveFR();toast(`Solicitud de amistad enviada a ${n} (${d.pid})`);S.fq='';$('msg').value='';renderLog();
  if(PEOPLE[n].real)chatBC?.postMessage({type:'freq',to:d.pid,who:LM.name,pid:LM.publicId,lv:LM.rank.level,tier:LM.rank.tier,div:LM.rank.div});
  else acceptLater(n);
}
/* ---------- Chat privado (persona a persona) ---------- */
const DM_KEY='wsr-dm:'+ACCOUNT_NS;
const DMS=store.get(DM_KEY+':m',{}),DMU=store.get(DM_KEY+':u',{});
const saveDM=()=>{store.set(DM_KEY+':m',DMS);store.set(DM_KEY+':u',DMU)};
function dmAdd(peer,m){(DMS[peer]=DMS[peer]||[]).push({...m,at:m.at||Date.now()});if(DMS[peer].length>80)DMS[peer].splice(0,DMS[peer].length-80);saveDM()}
function openDM(n){S.ch='privado';S.dm=n;friendsMode=false;DMU[n]=0;saveDM();closeCard?.();if($('chat').classList.contains('min'))$('chatMin').click();renderLog();setTimeout(()=>$('msg').focus(),50)}
function dmBarUI(){const n=S.dm,p=PEOPLE[n]||{},st=p.st||'off';
  $('dmBar').replaceChildren(H('button',{class:'bk',type:'button','aria-label':'Volver a las conversaciones',on:()=>{S.dm=null;renderLog()}},'‹'),
    H('i',{class:'on-dot'+(st==='on'?' y':st==='game'?' g':'')}),nameTag(n),H('small',{},pidOf(n)),H('span',{style:'flex:1'}),H('small',{},STATUS[st].toUpperCase()))}
function dmListUI(){
  const peers=Object.keys(DMS).filter(n=>DMS[n]?.length&&!muted.has(n)).sort((a,b)=>DMS[b].at(-1).at-DMS[a].at(-1).at),out=[H('div',{class:'fsec'},'MENSAJES PRIVADOS')];
  if(!peers.length)out.push(H('p',{class:'note',style:'margin:0'},'No tienes conversaciones. Escribe abajo un nombre o un ID, o pulsa 💬 junto a un amigo.'));
  peers.forEach(n=>{const l=DMS[n].at(-1),i=info(n),u=DMU[n]||0;
    out.push(H('button',{class:'conv',type:'button',on:()=>openDM(n)},H('span',{class:'av',style:`background:linear-gradient(145deg,${i.c},#0b1730)`},n[0].toUpperCase()),
      H('span',{class:'cx'},H('b',{},n),H('span',{},(l.who===LM.name?'Tú: ':'')+l.txt)),H('time',{},hhmm(l.at)),...(u?[H('span',{class:'nn'},String(u))]:[])))});
  const fr=Object.keys(FR).filter(n=>FR[n]==='friend'&&!DMS[n]?.length).slice(0,4);
  if(fr.length){out.push(H('div',{class:'fsec'},'ESCRIBE A UN AMIGO'));fr.forEach(n=>out.push(H('div',{class:'mem'},H('span',{class:'nm'},nameTag(n),H('span',{class:'pid'},pidOf(n))),H('button',{class:'ib',on:()=>openDM(n)},'Escribir'))))}
  $('friends').replaceChildren(...out)}
function sendDM(n,txt,relay=true){
  const rk=LM.rank;dmAdd(n,{who:LM.name,txt});renderLog();
  const p=PEOPLE[n]||{};
  if(p.real){chatBC?.postMessage({type:'dm',to:p.pid||pidOf(n),who:LM.name,pid:LM.publicId,txt,lv:rk.level,tier:rk.tier,div:rk.div});if(p.st!=='on')setTimeout(()=>toast(`${n} no está conectado: lo leerá al entrar en este navegador`),300)}
  else if(p.st==='on'&&Math.random()<.85)botDM(n,DM_REPLIES[Math.floor(Math.random()*DM_REPLIES.length)],900+Math.random()*1200);
  else if(p.st!=='on')setTimeout(()=>sysDM(n,`${n} está ${STATUS[p.st||'off'].toLowerCase()}. Verá tu mensaje cuando vuelva.`),400);
}
function sysDM(n,txt){if(S.ch==='privado'&&S.dm===n){$('log').append(H('p',{class:'sys'},txt));$('log').scrollTop=1e9}}
function receiveDM(n,txt){
  if(muted.has(n))return;dmAdd(n,{who:n,txt});
  const viewing=S.ch==='privado'&&S.dm===n&&!$('chat').classList.contains('min');
  if(!viewing){DMU[n]=(DMU[n]||0)+1;saveDM();unread++;toast(`💬 ${n}: ${txt.slice(0,48)}`)}
  renderLog();
}
const DM_REPLIES=['¡Hey! ¿Hacemos una partida?','Dale, invítame al equipo','Ahora estoy en cola, en 5 min','jaja gg la última','¿Viste el evento Eclipse?','Mándame invitación y entro'];
function botDM(n,txt,delay=900){setTimeout(()=>{typingNow.set(n,'privado:'+n);renderTyping();setTimeout(()=>{typingNow.delete(n);renderTyping();receiveDM(n,txt)},800+txt.length*40)},delay)}
/* un amigo en línea te escribe directamente al rato de entrar (si no has hablado con él) */
setTimeout(()=>{const n=Object.keys(FR).find(k=>FR[k]==='friend'&&PEOPLE[k]?.st==='on'&&!PEOPLE[k].real&&!DMS[k]?.length);if(n)botDM(n,'¡Ey! Te vi conectado. ¿Te unes a una ranked conmigo?',0)},25000+Math.random()*15000);
function acceptLater(n){setTimeout(()=>{if(FR[n]!=='pending')return;FR[n]='friend';saveFR();toast(`${n} aceptó tu solicitud de amistad`);renderLog();closeCard()},1800+Math.random()*2500)}
Object.keys(FR).forEach(n=>FR[n]==='pending'&&acceptLater(n));

/* Ficha del jugador: amigo, equipo, expulsar, silenciar */
const card=$('card');let cardFor=null;
function closeCard(){card.hidden=true;cardFor=null}
function openCard(name,anchor){
  cardFor=name;const i=info(name),r=inTeam(name),st=i.me?'on':(r&&!r.bot?'on':PEOPLE[name]?.st||'off'),acts=[];
  if(i.me)acts.push(H('button',{class:'ib wide',on:()=>{closeCard();openProfile()}},'Ver mi perfil'));
  else{
    const f=FR[name];
    acts.push(f==='friend'?H('button',{class:'ib',on:()=>{delete FR[name];saveFR();toast(`${name} ya no es tu amigo`);renderLog();openCard(name,anchor)}},'Quitar amigo')
      :f==='pending'?H('button',{class:'ib',disabled:''},'Solicitud enviada')
      :f==='incoming'?H('button',{class:'ib p',on:()=>{acceptFriend(name);openCard(name,anchor)}},'Aceptar amistad')
      :H('button',{class:'ib p',on:()=>{addFriend(name);openCard(name,anchor)}},'+ Añadir amigo'));
    if(r)acts.push(isLeader()?H('button',{class:'ib red',on:e=>{const t=e.currentTarget;if(t.dataset.ok)return kick(r.peer);t.dataset.ok=1;t.textContent='Confirmar expulsión'}},'Expulsar del equipo'):H('button',{class:'ib',disabled:'',title:'Solo el líder puede expulsar'},'En tu equipo'));
    else acts.push(H('button',{class:'ib',on:()=>{invite(name);closeCard()}},'Invitar al equipo'));
    acts.push(H('button',{class:'ib',on:()=>openDM(name)},'💬 Mensaje privado'));
    if(VITS[name])acts.push(H('button',{class:'ib',on:()=>{viewVit(name);closeCard()}},'🗄 Ver su vitrina'));
    acts.push(...cardActions(name,{H,peer:r?.peer,remoteId:r?.id,leader:isLeader(),kick,toast,muted,acts:null,rerender:()=>{renderLog();openCard(name,anchor)}}));   /* [plan] apodo · bloquear · banear */
    acts.push(H('button',{class:'ib wide',on:()=>{muted.has(name)?muted.delete(name):muted.add(name);toast(muted.has(name)?`Silenciaste a ${name}`:`${name} ya no está silenciado`);renderLog();closeCard()}},muted.has(name)?'Quitar silencio':'Silenciar en el chat'));
    const rp=PEOPLE[name]?.real&&pidOf(name);
    if(rp&&canReport())acts.push(H('button',{class:'ib wide',on:e=>{const box=e.currentTarget.parentElement;e.stopPropagation();
      box.replaceChildren(H('small',{style:'flex:1 0 100%;grid-column:1/-1'},`¿Por qué reportas a ${name}?`),...REPORT_REASONS.map(x=>H('button',{class:'ib wide',on:async()=>{closeCard();toast(await reportPlayer(rp,x))}},x)),H('button',{class:'ib wide',on:()=>closeCard()},'Cancelar'));box.querySelector('button').focus()}},'Reportar'));
  }
  card.replaceChildren(
    H('div',{class:'top'},H('span',{class:'ava',style:`background:linear-gradient(135deg,${i.c},#0b1322)`}),H('div',{},H('b',{},(i.leader?'♛ ':'')+name),H('small',{},`NV ${i.lv} · ${rankTxt(i.tier,i.div)}`),H('small',{class:'pid',style:'display:block;margin:2px 0 0;cursor:pointer',title:'Copiar ID',on:()=>copyId(i.me?LM.publicId:pidOf(name))},'ID '+(i.me?LM.publicId:pidOf(name)||'—')))),
    H('div',{style:'display:flex;align-items:center;font-size:12px;color:#c9d6ea'},H('i',{class:'on-dot'+(st==='on'?' y':st==='game'?' g':'')}),i.me?'Tú':(r?(i.leader?'Líder del equipo':'En tu equipo'):STATUS[st])+(FR[name]==='friend'?' · Amigo':'')),
    H('div',{class:'acts'},...acts));
  card.hidden=false;
  if(anchor?.isConnected){const a=anchor.getBoundingClientRect(),w=card.offsetWidth,h=card.offsetHeight;
  card.style.left=Math.max(8,Math.min(innerWidth-w-8,a.left))+'px';card.style.top=Math.max(76,Math.min(innerHeight-h-8,a.top-h-8<76?a.bottom+8:a.top-h-8))+'px'}
  card.querySelector('button:not([disabled])')?.focus();
}
addEventListener('click',e=>{if(!card.hidden&&!e.composedPath().includes(card))closeCard()});

const whoClick=e=>{const w=e.target.closest('.who');if(!w)return;e.stopPropagation();cardFor===w.dataset.n&&!card.hidden?closeCard():openCard(w.dataset.n,w)};
$('chat').addEventListener('click',whoClick);
$('chat').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.closest('.who,.mem.empty')){e.preventDefault();e.target.click()}});
$('chTabs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(friendsMode&&b.dataset.ch!=='amigos')$('msg').value='';
  S.ch=b.dataset.ch;S.dm=null;friendsMode=S.ch==='amigos';unread=0;renderLog()});
$('msg').addEventListener('input',()=>{if(friendsMode){S.fq=$('msg').value;friendsUI()}});
installChatToggle($,open=>{
  if(open)unread=0;
  renderLog();
});
$('chatChannel').addEventListener('click',()=>{
  const channels=['global','equipo','amigos','privado'],next=channels[(channels.indexOf(S.ch)+1)%channels.length];
  if(S.ch==='amigos'&&friendsMode)$('msg').value='';
  S.ch=next;S.dm=null;friendsMode=false;unread=0;renderLog();$('msg').focus();
});
$('chatGear').addEventListener('click',e=>{
  e.stopPropagation();const settings=$('chatSettings'),open=settings.hidden;
  settings.hidden=!open;$('chatGear').setAttribute('aria-expanded',String(open));
});
$('chatSettings').addEventListener('change',e=>{
  const input=e.target.closest('[data-chat-filter]');if(!input)return;
  CHAT_VISIBLE[input.dataset.chatFilter]=input.checked;renderLog();
});
$('chatEmoji').addEventListener('click',e=>{
  e.stopPropagation();const picker=$('chatEmojiPicker');picker.hidden=!picker.hidden;
  if(!picker.childElementCount)picker.replaceChildren(...['😀','😂','😎','🔥','👍','👏','🎯','❤️','😅','🤝','👀','⚡'].map(value=>H('button',{type:'button','aria-label':value,on:()=>{const input=$('msg'),start=input.selectionStart,end=input.selectionEnd;input.setRangeText(value,start,end,'end');input.focus();picker.hidden=true}},value)));
});
let chatVoice=false;
$('chatMic').addEventListener('click',()=>{
  chatVoice=!chatVoice;$('chatMic').classList.toggle('live',chatVoice);
  $('chatMic').setAttribute('aria-label',chatVoice?'Micrófono activo (simulado)':'Micrófono silenciado');
  toast(chatVoice?'Micrófono activo (simulado; la voz no se transmite)':'Micrófono silenciado');
});
document.addEventListener('click',e=>{
  if(!e.target.closest('#chatSettings,#chatGear')){$('chatSettings').hidden=true;$('chatGear').setAttribute('aria-expanded','false')}
  if(!e.target.closest('#chatEmojiPicker,#chatEmoji'))$('chatEmojiPicker').hidden=true;
});
$('chatF').addEventListener('submit',e=>{
  e.preventDefault();let txt=$('msg').value.trim();if(!txt)return;$('msg').value='';
  if(liveMuted())return toast('Tienes el chat silenciado por una sanción');
  const channelCommand=txt.match(/^\/(gl|eq|am)(?:\s+([\s\S]*))?$/i);
  if(channelCommand){S.ch={gl:'global',eq:'equipo',am:'amigos'}[channelCommand[1].toLowerCase()];friendsMode=false;S.dm=null;txt=(channelCommand[2]||'').trim();renderLog();if(!txt)return}
  const privateCommand=txt.match(/^\/pr(?:\s+(\S+))?(?:\s+([\s\S]*))?$/i);
  if(privateCommand){
    if(!privateCommand[1])return toast('Escribe el nombre: /pr Nombre mensaje');
    const player=findPlayer(privateCommand[1]);if(player?.me)return toast('No puedes escribirte a ti mismo');
    if(!player)return toast(`No encontramos a «${privateCommand[1]}». Prueba con su ID (WSR-…)`);
    const target=ensurePerson(player);S.ch='privado';S.dm=target;friendsMode=false;renderLog();
    txt=(privateCommand[2]||'').trim();if(!txt){setTimeout(()=>$('msg').focus(),0);return}
    track('chat');return sendDM(target,txt);
  }
  if(txt.startsWith('/'))return toast('Comando desconocido. Usa /gl, /eq, /am o /pr Nombre');
  if(friendsMode)return addFriend(txt);
  if(S.ch==='privado'){if(S.dm){track('chat');return sendDM(S.dm,txt)}
    const d=findPlayer(txt);if(d?.me)return toast('No puedes escribirte a ti mismo');if(!d)return toast(`No encontramos a «${txt.slice(0,24)}». Prueba con su ID (WSR-…)`);return openDM(ensurePerson(d))}
  track('chat');
  const rk=LM.rank,m={ch:S.ch,who:LM.name,txt};push(m);chatBC?.postMessage({type:'msg',ch:m.ch,who:m.who,pid:LM.publicId,txt,lv:rk.level,tier:rk.tier,div:rk.div});
  const online=Object.keys(PEOPLE).filter(n=>PEOPLE[n].st==='on');
  if(S.ch==='global'&&online.length&&Math.random()<.6){const who=online[Math.floor(Math.random()*online.length)];botSay('global',who,REPLIES[Math.floor(Math.random()*REPLIES.length)],700+Math.random()*900)}
  if(S.ch==='equipo'){const bots=[...remotes.values()].filter(r=>r.bot);if(bots.length&&Math.random()<.7)botSay(S.ch,bots[Math.floor(Math.random()*bots.length)].name,['Copiado 👍','Vamos','Yo cubro','Dale'][Math.floor(Math.random()*4)],700+Math.random()*900);else if(!remotes.size)setTimeout(()=>sys('Nadie más en el equipo todavía. Invita a un amigo.','equipo'),400)}
});

if(chatBC)chatBC.onmessage=e=>{const d=e.data;if(!d)return;
  if(d.type==='vit'){if(d.who===LM.name)return;const v=cleanVit(d.slots);if(!v)return;const who=String(d.who).slice(0,24),first=!VITS[who];VITS[who]=v;
    if(VIT.view===who)renderVitrina();autoVitView();if(first&&inTeam(who))sys(`${who} compartió su vitrina · ábrela desde su ficha`,'equipo');return}
  if(d.type==='vitreq'){sendVit();return}
  if(d.type==='kick'){if(d.target===LM.profile.playerId){TEAM.leader='me';room.leave();[...remotes.keys()].forEach(k=>!remotes.get(k).bot&&removeRemote(k));const by=String(d.by||'El líder').slice(0,24);toast(`${by} te expulsó del equipo`);sys(`${by} te expulsó del equipo. Ahora tienes tu propio equipo.`,'equipo');teamUI()}return}
  if(d.who===LM.name)return;
  const who=String(d.who||'').slice(0,24);if(!who)return;
  const learn=()=>{if(!PEOPLE[who]||PEOPLE[who].real)PEOPLE[who]={...(PEOPLE[who]||{}),lv:+d.lv||PEOPLE[who]?.lv||1,tier:String(d.tier||PEOPLE[who]?.tier||'').slice(0,16),div:Math.min(3,+d.div||0),c:'#9fd8ff',real:true,st:'on',pid:normalizeCode(d.pid||'')||PEOPLE[who]?.pid||''}};
  if(d.type==='dm'){if(d.to!==LM.publicId||typeof d.txt!=='string')return;learn();return receiveDM(who,d.txt.slice(0,140))}
  if(d.type==='freq'){if(d.to!==LM.publicId)return;learn();if(FR[who]==='friend')return;if(FR[who]==='pending')return acceptFriend(who);FR[who]='incoming';saveFR();toast(`${who} quiere ser tu amigo`);return renderLog()}
  if(d.type==='facc'){if(d.to!==LM.publicId)return;learn();if(FR[who]==='pending'){FR[who]='friend';saveFR();toast(`${who} aceptó tu solicitud de amistad`);renderLog()}return}
  if(typeof d.txt!=='string')return;
  learn();
  push({ch:['equipo','amigos'].includes(d.ch)?d.ch:'global',who,txt:d.txt.slice(0,140)})};
setInterval(()=>{if(Math.random()<.35&&!document.hidden){const online=Object.keys(PEOPLE).filter(n=>PEOPLE[n].st==='on'),who=online[Math.floor(Math.random()*online.length)];botSay('global',who,REPLIES[Math.floor(Math.random()*REPLIES.length)])}},14000);
/* «X está escribiendo…» antes de cada respuesta */
const typingNow=new Map();
function renderTyping(){const el=$('typing'),cur=S.ch==='privado'?'privado:'+S.dm:S.ch,w=[...typingNow].filter(([,ch])=>ch===cur).map(([n])=>n);el.hidden=!w.length;el.replaceChildren(...(w.length?[H('span',{},H('i'),H('i'),H('i')),`${w.slice(0,2).join(' y ')} ${w.length>1?'están':'está'} escribiendo…`]:[]))}
function botSay(ch,who,txt,delay=600){setTimeout(()=>{typingNow.set(who,ch);renderTyping();setTimeout(()=>{typingNow.delete(who);renderTyping();push({ch,who,txt})},900+txt.length*45)},delay)}

setInterval(()=>$('onl').textContent=String(118+Math.floor(Math.random()*24)),5000);
/* ================= VITRINA DE ARMAS (interactiva y compartida con el equipo) =================
   8 huecos (2 paneles × 4). Colocas armas que tienes en el inventario, con la apariencia que elijas.
   Se guarda por cuenta y se envía al equipo: quien se une a tu grupo ve tu vitrina en su lobby. */
const VIT_KEY='wsr-vitrina:'+ACCOUNT_NS,VITS={};
const ownedArmory=()=>ARMORY.filter(w=>LM.ownsWeapon(w.id));
/* apariencia que luce cada arma en la vitrina: la mejor que tengas comprada en la Tienda (Magma > Neón > Oro > Normal) */
const SK_RANK=['magma','neon','oro','normal'];
const bestSkin=id=>{const o=LM.skinsOf(id);return SK_RANK.find(k=>o.includes(k))||'normal'};
const skinName=k=>ARMORY_SKINS.find(s=>s[0]===k)?.[1]||'Normal';
function defVit(){const o=ownedArmory().map(w=>({id:w.id,skin:bestSkin(w.id)}));return Array.from({length:8},(_,i)=>o[i]||null)}
let MYVIT=store.get(VIT_KEY,null);if(!Array.isArray(MYVIT)||MYVIT.length!==8)MYVIT=defVit();
/* actualización: los huecos que seguían en «Normal» pasan a la mejor apariencia que tengas */
if(!store.get(VIT_KEY+':v2',false)){MYVIT=MYVIT.map(x=>x&&x.skin==='normal'?{...x,skin:bestSkin(x.id)}:x);store.set(VIT_KEY,MYVIT);store.set(VIT_KEY+':v2',true)}
let knownOwned=new Set(ownedArmory().map(w=>w.id)),knownSkins=Object.fromEntries(ARMORY.map(w=>[w.id,LM.skinsOf(w.id).join(',')]));
const VIT={view:null};       // null = la mía · nombre = vitrina de un compañero
const cleanVit=v=>Array.isArray(v)?Array.from({length:8},(_,i)=>{const x=v[i];return x&&ARMORY_BY[x.id]?{id:x.id,skin:ARMORY_SKINS.some(s=>s[0]===x.skin)?x.skin:'normal'}:null}):null;
function shownVit(){if(VIT.view&&VITS[VIT.view])return VITS[VIT.view];return MYVIT}
function fitModel(m){m.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(m),sz=b.getSize(new THREE.Vector3()),k=Math.min(2.05/Math.max(sz.x,.01),.62/Math.max(sz.y,.01),m.userData.hold==='pistol'?1.7:1.35);
  m.scale.multiplyScalar(k);m.updateMatrixWorld(true);const b2=new THREE.Box3().setFromObject(m),c=b2.getCenter(new THREE.Vector3());m.position.x-=c.x;m.position.y-=c.y;m.position.z+=.06}
function renderVitrina(){const v=shownVit();VSLOTS.forEach((sl,i)=>{const e=v[i],key=e?e.id+':'+e.skin:'';sl.plus.visible=!e&&!VIT.view;if(key===sl.key)return;sl.key=key;
  if(sl.model){sl.g.remove(sl.model);sl.model=null}
  if(e){const m=buildArmoryModel(e.id,e.skin,{hand:true});m.position.set(0,0,0);fitModel(m);sl.g.add(m);m.traverse(o=>{if(o.isMesh)o.castShadow=true});sl.model=m;sl.pop=1}});
  const bar=$('vitBar');if(VIT.view){bar.hidden=false;bar.querySelector('b').textContent='VITRINA DE '+VIT.view.toUpperCase()}else bar.hidden=true}
function saveVit(){store.set(VIT_KEY,MYVIT);renderVitrina();sendVit()}
function sendVit(){chatBC?.postMessage({type:'vit',who:LM.name,pid:LM.publicId,slots:MYVIT})}
/* lo que ve cada uno: si eres miembro (no líder) ves la vitrina del líder; el líder ve la suya */
function autoVitView(){const L=TEAM.leader!=='me'?remotes.get(TEAM.leader):null;const want=L&&VITS[L.name]?L.name:null;if(VIT.manual)return;if(want!==VIT.view){VIT.view=want;renderVitrina();if(want)toast(`Estás viendo la vitrina de ${want}, líder de tu equipo`)}}
function viewVit(name){if(name&&!VITS[name])return toast(`${name} todavía no ha compartido su vitrina`);VIT.view=name;VIT.manual=!!name;renderVitrina()}
function hitVit(e){ndc.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);ray.setFromCamera(ndc,cam);const h=ray.intersectObjects(VSLOTS.map(s=>s.hit))[0];return h?h.object.userData.vslot:null}
function slotClick(i){const v=shownVit(),e=v[i];
  if(VIT.view){if(e)toast(`${VIT.view}: ${weaponName(e.id)} · ${ARMORY_SKINS.find(s=>s[0]===e.skin)?.[1]||'Normal'}`);return}
  return openOverlay('vitrina',{slot:i});
  const grid=H('div',{class:'vpick'}),info=H('p',{class:'note',style:'margin:0 0 10px'},`Hueco ${i+1} de 8 · ${e?'ahora: '+weaponName(e.id)+' · '+skinName(e.skin):'vacío'} · tu equipo verá esta vitrina`);
  let sel=e?{...e}:null;
  /* una tarjeta por cada arma y cada apariencia que tienes (las mismas de la Tienda: Normal, Oro, Neón, Magma) */
  const items=[];ownedArmory().forEach(w=>LM.skinsOf(w.id).slice().sort((a,b)=>SK_RANK.indexOf(a)-SK_RANK.indexOf(b)).forEach(k=>items.push({w,k})));
  const mark=()=>grid.querySelectorAll('[data-k]').forEach(b=>b.setAttribute('aria-pressed',sel&&b.dataset.k===sel.id+':'+sel.skin));
  items.forEach(({w,k})=>{const im=H('img',{alt:''}),used=MYVIT.findIndex((x,j)=>x&&x.id===w.id&&x.skin===k&&j!==i);
    const b=H('button',{type:'button','data-k':w.id+':'+k,class:'sk-'+k,on:()=>{sel={id:w.id,skin:k};mark()}},H('span',{class:'vsb'},skinName(k).toUpperCase()),im,H('b',{},w.name),H('small',{},`${ARMORY_CATS[w.cat]}${used>=0?' · también en hueco '+(used+1):''}`));
    queueThumb(w.id,k,u=>im.src=u);grid.append(b)});
  const nSk=items.filter(x=>x.k!=='normal').length;
  mark();
  modal('VITRINA · HUECO '+(i+1),info,grid,
    H('p',{class:'note',style:'margin:10px 0 0'},nSk?`Tienes ${nSk} apariencia${nSk===1?'':'s'} de la Tienda. Las nuevas que compres aparecen aquí y se ponen solas en tu vitrina.`:'Aún no tienes apariencias de la Tienda (Oro, Neón, Magma). Cuando compres una, aparecerá aquí.'),
    H('div',{class:'opt',style:'display:flex;gap:8px;margin-top:14px;flex-wrap:wrap'},
      H('button',{class:'btn p',on:()=>{if(!sel)return toast('Elige un arma de tu inventario');MYVIT[i]={...sel};saveVit();closeModal();toast(`${weaponName(sel.id)} · ${skinName(sel.skin)} colocada en tu vitrina`);track('armory')}},'Colocar en la vitrina'),
      ...(e?[H('button',{class:'btn',on:()=>{MYVIT[i]=null;saveVit();closeModal();toast('Hueco vaciado')}},'Vaciar hueco')]:[]),
      H('button',{class:'btn',on:()=>{closeModal();openOverlay('tienda',{tab:'apariencias'})}},'Comprar apariencias')));
  $('mbox').classList.add('wide')}
LM.on('OnProfileUpdated',()=>{let ch=false;const now=Object.fromEntries(ARMORY.map(w=>[w.id,LM.skinsOf(w.id).join(',')]));
  MYVIT=MYVIT.map(x=>{if(!x)return x;if(!LM.ownsWeapon(x.id)){ch=true;return null}
    if(!LM.skinsOf(x.id).includes(x.skin)){ch=true;return{...x,skin:bestSkin(x.id)}}
    /* compraste una apariencia nueva para un arma que ya está en la vitrina: se luce al momento */
    if(now[x.id]!==knownSkins[x.id]){const nw=LM.skinsOf(x.id).filter(k=>!(knownSkins[x.id]||'').split(',').includes(k));if(nw.length){ch=true;toast(`Tu vitrina ahora luce ${weaponName(x.id)} · ${skinName(nw[nw.length-1])}`);return{...x,skin:nw[nw.length-1]}}}
    return x});
  /* arma nueva comprada: si hay hueco libre, entra en la vitrina con su mejor apariencia */
  ownedArmory().forEach(w=>{if(knownOwned.has(w.id)||MYVIT.some(x=>x&&x.id===w.id))return;const f=MYVIT.indexOf(null);if(f>=0){MYVIT[f]={id:w.id,skin:bestSkin(w.id)};ch=true;toast(`${weaponName(w.id)} entró en tu vitrina`)}});knownOwned=new Set(ownedArmory().map(w=>w.id));
  knownSkins=now;if(ch)saveVit()});

/* ================= CENTRO DE AJUSTES → efectos en el lobby =================
   ajustes.html guarda el perfil aplicado en 'wsr-ajustes-v1' y avisa al lobby. Aquí se traduce cada ajuste a la escena real. */
const AJ_DEF={gfx:{quality:'alto',scale:100,fps:'120',menuFps:'60',compFx:true,filter:'normal',fov:95},ctl:{sens:2.8,invertY:false,keys:{ptt:'V'}},
  hud:{color:'#39d9fa',scale:100,telemetry:true,netStats:false,ping:true},audio:{master:80,sfx:100,music:20,mic:'ptt'},net:{region:'auto',streamer:false}};
const deep=(d,s)=>{const o=JSON.parse(JSON.stringify(d));(function m(a,b){for(const k in b){if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object')m(a[k],b[k]);else a[k]=b[k]}})(o,s||{});return o};
let GA=deep(AJ_DEF,(store.get('wsr-ajustes-v1',null)||{}).a);
const REGION={sa:24,na:82,eu:146,as:214};
const dispName=()=>GA.net.streamer?'JUGADOR_001':LM.name.toUpperCase();
let frameMin=0;
function applyAjustes(a,announce){if(a)GA=deep(AJ_DEF,a);const g=GA.gfx;
  SET.q={bajo:'Bajo',medio:'Medio',alto:'Alto',ultra:'Ultra'}[g.quality]||'Alto';
  autoQuality=null;lowFpsSamples=0;
  SET.vol=Math.round(GA.audio.master*GA.audio.sfx/100);SET.ptt=GA.audio.mic==='ptt';saveSet();
  frameMin=+g.menuFps?1/+g.menuFps:0;
  const colorFilter={normal:'contrast(1.025) saturate(1.045)',off:'none',prot:'url(#f-prot)',deut:'url(#f-deut)',trit:'url(#f-trit)'}[g.filter]||'none';
  cv.style.filter=`${colorFilter} brightness(${.6+Math.max(0,Math.min(100,g.brightness??50))/125})`;

  document.documentElement.style.setProperty('--hudc',GA.hud.color);
  $('netLabel').hidden=!GA.hud.netStats;
  $('ping').hidden=!GA.hud.ping;
  $('fps').hidden=!GA.hud.telemetry;
  $('net').hidden=!GA.hud.telemetry&&!GA.hud.netStats&&!GA.hud.ping;
  quality();ui();snd()?.refresh();
  if(announce)setTimeout(()=>toast('Ajustes aplicados: '+[`calidad ${SET.q.toLowerCase()}`,`FOV ${g.fov}°`,`${+g.menuFps||'sin límite de'} FPS en el lobby`,GA.net.streamer?'modo streamer':null].filter(Boolean).join(' · ')),700)}

/* ================= CALIDAD ================= */
const QL={Bajo:0,Medio:1,Alto:2,Ultra:3};
const VIEW={p:new THREE.Vector3(0,2.52,11.45),l:new THREE.Vector3(0,1.81,0)};
function camGoal(){return VIEW.p}
function resize(){
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  cam.aspect=w/h;
  // Reducir los saltos de perspectiva en 4:3, 16:10 y ventanas ultrapanorámicas.
  const lens=38*Math.tan((GA.gfx.fov||95)*Math.PI/360)/Math.tan(95*Math.PI/360);
  cam.fov=Math.max(33,Math.min(49,lens));
  VIEW.p.z=11.45*Math.max(1,1.58/cam.aspect)*Math.max(1,37/cam.fov);
  cam.position.copy(VIEW.p);look.copy(VIEW.l);cam.updateProjectionMatrix();lims();
}
const presentation=setupLobbyRenderer({
  renderer:R,key,lighting,parts,beam,resizeCamera:resize,reducedMotion:RMq,
  settings:()=>({quality:autoQuality||SET.q,gfx:GA.gfx,hud:GA.hud,parked:S.overlay})
});
function quality(){if(!S.overlay)presentation.refresh()}
/* contexto 3D perdido: si vuelve se rehacen los reflejos; si no vuelve, se recarga (al cerrar la pantalla abierta, si la hay) */
let glDead=false;
addEventListener('wsr:gl-restored',e=>{if(e.detail.canvas!==cv)return;e.preventDefault();glDead=false;buildEnv();quality()});
addEventListener('wsr:gl-dead',e=>{if(e.detail.canvas===cv&&S.overlay){e.preventDefault();glDead=true}});

/* ================= INTERACCIÓN ================= */
let rotT=.35,rot=.35,drag=null,down=null,mx=0,my=0;
const ray=new THREE.Raycaster(),ndc=new THREE.Vector2();
function hitBoard(e){if(!SET.boards)return null;ndc.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);ray.setFromCamera(ndc,cam);return ray.intersectObjects(boardMeshes)[0]?.object.userData.board||null}
let hov=null,vHov=null;
const wheelRay=new THREE.Raycaster(),wheelPointer=new THREE.Vector2();
function hitHero(e){
  const r=cv.getBoundingClientRect();
  wheelPointer.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
  wheelRay.setFromCamera(wheelPointer,cam);
  return wheelRay.intersectObject(hero.root,true).length>0;
}
cv.addEventListener('pointerdown',e=>{drag=e.clientX;down=[e.clientX,e.clientY];cv.setPointerCapture(e.pointerId)});
cv.addEventListener('pointermove',e=>{mx=e.clientX/innerWidth-.5;my=(e.clientY/innerHeight-.5)*(GA.ctl.invertY?-1:1);if(drag!==null){rotT+=(e.clientX-drag)*.01*GA.ctl.sens/2.8;drag=e.clientX}else{hov=hitBoard(e);const vs=hov?null:hitVit(e);if(vs!==vHov){vHov=vs}cv.classList.toggle('hov',!!hov||vs!=null)}});
cv.addEventListener('pointerup',e=>{drag=null;if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<6){const b=hitBoard(e);if(b)boardModal(b);else{const v=hitVit(e);if(v!=null)slotClick(v);else if(hitHero(e)&&!lobbyWheel.isOpen())lobbyWheel.open()}}down=null});
let voice=false;
addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(!$('modeL').hidden)return closeModes();if(!card.hidden)return closeCard();if(!$('modal').hidden)return closeModal();if(!menu.hidden)return closeMenu();if(S.overlay)return closeOverlay();if(document.activeElement===$('msg'))return $('msg').blur();if(S.view!=='jugar')return setView('jugar')}
  if(S.overlay||!$('modal').hidden||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
  const i='1234'.indexOf(e.key);if(i>=0){S.slot=WEAPON_SLOTS[i][0];heroWeapon();toast(WEAPON_SLOTS[i][2]+': '+weaponName(LM.weapons[S.slot]))}
  const k=e.key.toLowerCase();
  if(k==='t'){e.preventDefault();if($('chat').classList.contains('min'))$('chatMin').click();else $('msg').focus()}
  if(k===String(GA.ctl.keys.ptt||'V').toLowerCase()&&!e.repeat){voice=SET.ptt?true:!voice;$('vk')?.classList.toggle('on',voice);toast(voice?'Micrófono abierto (simulado: la voz WebRTC se conecta en partida)':'Micrófono cerrado')}
});
addEventListener('keyup',e=>{if(e.key.toLowerCase()===String(GA.ctl.keys.ptt||'V').toLowerCase()&&SET.ptt&&voice){voice=false;$('vk')?.classList.remove('on')}});

const tags=mannequins.map(q=>{const d=document.createElement('div');d.className='tag';d.textContent=T[q.id].name+' · equipado';$('tags').appendChild(d);return d});
const v3=new THREE.Vector3(),plate=$('plate');
let lim=[0,1e9];function lims(){const r=$('dR');lim=[0,r.classList.contains('open')&&innerWidth>640?r.getBoundingClientRect().left-10:innerWidth]}
function project(obj,local,el,force){v3.copy(local);obj.localToWorld(v3);v3.project(cam);const x=(v3.x*.5+.5)*innerWidth;el.style.left=x+'px';el.style.top=(-v3.y*.5+.5)*innerHeight+'px';el.style.opacity=(force??true)&&v3.z<1&&x>lim[0]&&x<lim[1]?1:0}
let toastT;function toast(m){const el=$('toast');el.textContent=m;el.classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>el.classList.remove('show'),2200)}

/* ================= UI ================= */
function drawAvatar(){const c=$('av').getContext('2d'),s=LM.suit,th=T[s.torso?.theme]||T[isFullSet(s)]||Object.values(T)[0],p=palette(th),hd=T[s.casco?.theme]?palette(T[s.casco.theme]):p;
  c.fillStyle='#1a2436';c.fillRect(0,0,10,10);c.fillStyle=hd.base;c.fillRect(2,1,6,3);c.fillStyle='#e0b48a';c.fillRect(3,4,4,2);c.fillStyle='#10161f';c.fillRect(3,4,4,1);c.fillStyle=p.base;c.fillRect(1,6,8,4);c.fillStyle=p.dark;c.fillRect(4,6,2,4)}
function ui(){
  const rk=LM.rank;$('pname').textContent=dispName();$('lvl').textContent='NV. '+rk.level;$('prank').textContent=(rk.tier+' '+'I'.repeat(rk.div)).toUpperCase();
  $('coins').textContent=LM.hdf.toLocaleString('es');$('gold').textContent=LM.gold.toLocaleString('es');drawAvatar();
}

/* ping simulado */
setInterval(()=>{const b=GA.net.region==='auto'?REGION.sa:REGION[GA.net.region]||62,p=Math.max(8,Math.round(b+(Math.random()-.5)*b*.18));$('ping').textContent=p+' ms'},1000);

/* ================= BUCLE ================= */
const clock=new THREE.Clock();let fr=0,ft=0,fpsTxt='—',capAcc=0;const gl=R.getContext(),plateAt=new THREE.Vector3(0,3.35,0),rtagAt=new THREE.Vector3(0,3.15,0);
function sampleLobbyFps(elapsed,rendered){
  ft+=elapsed;if(rendered)fr++;
  if(ft<1)return;
  const measured=Math.round(fr/ft);fpsTxt=measured+' FPS';$('fps').textContent=fpsTxt;fr=0;ft=0;
  if(measured<28){
    if(++lowFpsSamples<2)return;
    lowFpsSamples=0;
    const next=lowerQualityAfterLowFps(autoQuality||SET.q,measured);
    if(next){autoQuality=next;quality();toast(`Rendimiento bajo: calidad ${next.toLowerCase()} aplicada`)}
  }else lowFpsSamples=0;
}
function loop(){
  requestAnimationFrame(loop);
  if(S.overlay||S.covered||document.hidden||gl.isContextLost()){clock.getDelta();capAcc=0;fr=0;ft=0;return}
  const elapsed=clock.getDelta(),sampleElapsed=elapsed>.5?0:elapsed;
  if(elapsed>.5){capAcc=0;fr=0;ft=0}
  if(frameMin){capAcc+=sampleElapsed;if(capAcc<frameMin*.95){sampleLobbyFps(sampleElapsed,false);return}}
  const dt=frameMin?Math.min(capAcc,.05):Math.min(sampleElapsed,.05);if(frameMin){capAcc=0}const t=clock.elapsedTime;
  for(let i=0;i<VSLOTS.length;i++){const sl=VSLOTS[i],h=i===vHov;sl.hit.material.opacity+=((h?.16:0)-sl.hit.material.opacity)*.2;if(sl.plus.visible)sl.plus.material.opacity=.35+Math.sin(t*2.4+i)*.15+(h?.35:0);if(sl.pop){sl.pop=Math.max(0,sl.pop-dt*2.5);if(sl.model)sl.model.scale.multiplyScalar(1)}if(sl.model)sl.model.position.z=.06+(h?.08:0)+Math.sin(t*1.6+i)*.006}tickArmorySkins(t*1000);
  const emoteActive=heroEmote.playing||!!emotePending;
  rot+=(rotT-rot)*.12;
  if(!emoteActive){hero.root.rotation.y=rot;hero.root.position.y=.35+(RMq?0:Math.sin(t*1.6)*.015)}
  hero.update(t);
  if(emotePending&&!S.overlay){heroEmote.start(emotePending);emotePending=null}heroEmote.update(dt);
  pulse=Math.max(0,pulse-dt*1.6);hero.root.scale.setScalar(1+Math.sin(pulse*Math.PI)*.04);
  const lightTime=RMq?0:t;
  ring2.rotation.z=lightTime*.34;ring.material.emissiveIntensity=1.8+Math.sin(lightTime*2)*.28+pulse*2.2;
  ringO.material.emissiveIntensity=1.25+Math.sin(lightTime*2+1)*.2;beam.material.opacity=.026+Math.sin(lightTime*1.3)*.008+pulse*.045;
  animateBoards(lightTime,dt);
  const curSet=isFullSet(hero.suit);
  mannequins.forEach((q,i)=>{q.flash=Math.max(0,(q.flash||0)-dt*.9);
    if(q.member)q.pr.material.emissiveIntensity=2.6+Math.sin(t*3+i)*.6+q.flash*6;
    else{q.c.root.rotation.y=RMq?0:Math.sin(t*.4+i)*.6;q.c.update(t+i);q.pr.material.emissiveIntensity=(q.id===curSet?3.8:1.6)+q.flash*4}});
  /* compañeros en las vitrinas: aparecen con un destello y miran hacia la cámara */
  for(const r of remotes.values()){if(r.born==null)r.born=t;const a=Math.min(1,(t-r.born)/.7),e=a<1?1+Math.sin(a*Math.PI)*.18:1;
    r.c.root.scale.setScalar(Math.max(.01,a*e));r.c.root.rotation.y=RMq?0:Math.sin(t*.35+r.spot)*.25;r.emoter.update(dt);r.c.update(t+r.spot);r.rr.intensity=1.2+mannequins[r.spot].flash*8}
  if(parts.visible){const a=pg.attributes.position.array;for(let i=0;i<pg.drawRange.count;i++){a[i*3+1]+=pv[i]*dt;if(a[i*3+1]>5)a[i*3+1]=.3}pg.attributes.position.needsUpdate=true}
  const cg=camGoal();const ease=1-Math.exp(-3.2*dt);cam.position.x+=(cg.x+(RMq?0:mx*.48)-cam.position.x)*ease;cam.position.y+=(cg.y-(RMq?0:my*.25)-cam.position.y)*ease;cam.lookAt(look);
  R.render(scene,cam);
  project(hero.root,plateAt,plate);mannequins.forEach((q,i)=>project(q.g,q.top,tags[i],!q.member&&q.id===curSet));
  for(const r of remotes.values())project(mannequins[r.spot].g,mannequins[r.spot].top,r.el);
  sampleLobbyFps(sampleElapsed,true);
}
window.__wsrReady=true;
/* Abre la Tienda directamente con #tienda (o #armeria, por compatibilidad) */
if(location.hash==='#armeria'||location.hash==='#tienda')setTimeout(openArmory,500);
else if(OV[location.hash.slice(1)])setTimeout(()=>openOverlay(location.hash.slice(1)),500); /* [UI fija] cualquier pantalla por hash: así se abre siempre escalada dentro del lobby */

/* [plan] API interna para las funciones nuevas del lobby (ui/screens/lobby/lobby.features.ts) */
const LOBBY_API={T,get quality(){return SET.q},H,modal,closeModal,opt,sw,toast,LM,MODES,PEOPLE,ARMORY,ARMORY_RAR,weaponName,tierColor,rankTxt,muted,kicked,FR,playRoom,get streamer(){return GA.net.streamer},setView,openOverlay,fullModal,queueThumb,
  get MODE(){return MODE},setMode(i){MODE=i;store.set('wsr-mode:'+ACCOUNT_NS,i);modeUI()},ROOMS,wideModal(){$('mbox').classList.add('wide')}};
installLobbyFeatures(LOBBY_API);
ui();renderLog();teamUI();passState();applyAjustes();renderVitrina();sendVit();$('vitBack').addEventListener('click',()=>{VIT.manual=true;VIT.view=null;renderVitrina()});loop();

