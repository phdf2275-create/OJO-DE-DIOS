/* BUZÓN · bandeja, lectura, recompensas en 3D, ratón, teclado y mando. Los mensajes y su estado están en game/mail/mailbox.js. */
import { LoadoutManager as LM, ACCOUNT_NS } from '../../../../compat/wsr-core.js';
import { allMail, messages, readBox, writeBox } from '../../../../game/mail/mailbox.js';
import { ME_KEY, LIVE_KEY, shopOff } from '../../../../game/live/live.js';
import { canReport as withAccount, redeemCode } from '../../../../platform/live/live-client';

const EMBED=new URLSearchParams(location.search).has('embed')&&parent!==window;
const $=id=>document.getElementById(id), H=36e5, D=24*H;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const ic=n=>`<svg class="i"><use href="#${n}"/></svg>`;
const nf=new Intl.NumberFormat('es-DO');
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;

let showLoot=null;const sent=[];
const COIN={oro:{name:'Oro',icon:'gold',c:'var(--or)',desc:'Moneda de tienda para aspectos y gestos'},
 gem:{name:'Diamantes',icon:'gem',c:'var(--gem)',desc:'Moneda prémium de la Tienda'},
 item:{name:'Artículo',icon:'gift',c:'var(--or)',desc:'Irá directo a tu inventario'}};
const CAT={recompensas:{icon:'gift',c:'var(--or)'},noticias:{icon:'news',c:'var(--cy)'},eventos:{icon:'cup',c:'var(--vi)'}};

/* ---------- Mensajes y saldo reales de la cuenta ---------- */
const Mail={
 load(){return{gold:LM.gold,gem:LM.hdf,msgs:messages(ACCOUNT_NS)}},
 save(){const b=readBox(ACCOUNT_NS),here=new Set(S.msgs.map(m=>m.id)),was=new Set([...b.deleted,...Mail.seen]);
  b.read=[...new Set([...b.read,...S.msgs.filter(m=>m.read).map(m=>m.id)])];b.deleted=[...was].filter(id=>!here.has(id));writeBox(ACCOUNT_NS,b)},
 seen:[],
 /* la recompensa se entrega y se anota en la misma llamada: no se puede cobrar dos veces */
 async claim(id){await new Promise(ok=>setTimeout(ok,260));const m=allMail().find(x=>x.id===id),b=readBox(ACCOUNT_NS);if(!m?.reward||b.got.includes(id))throw new Error('reclamado');
  /* envío del panel: al reclamarlo sale de la lista del servidor en el siguiente guardado */
  if(m.reward.grant){if(shopOff()==='frozen')throw new Error('bloqueado');if(!LM.applyGrants([m.reward.grant]).length)throw new Error('reclamado');sent.push(m);return}
  if(!LM.grant(m.reward.k==='oro'?{gold:m.reward.n}:{coins:m.reward.n}).ok)throw new Error('perfil');b.got.push(id);b.at[id]=Date.now();writeBox(ACCOUNT_NS,b)}
};

let S=Mail.load();Mail.seen=S.msgs.map(m=>m.id);
let tab='todos',only=false,sel=null,size=5,busy=new Set(),errId=null,pad=false,keep=null,dwell,bulk=false;
const TABS=[['todos','Todos'],['recompensas','Recompensas'],['noticias','Noticias'],['eventos','Eventos']];
const byId=id=>S.msgs.find(m=>m.id===id);
const dead=m=>!!m.exp&&m.exp<=Date.now();
const due=m=>!!m.reward&&!m.claimed&&!dead(m);
const erasable=()=>S.msgs.filter(m=>m.read&&!due(m)&&!busy.has(m.id));
const view=()=>S.msgs.filter(m=>(tab==='todos'||m.cat===tab)&&(!only||!m.read||m.id===keep));
const left=m=>{const h=(m.exp-Date.now())/H;return h>=24?`${Math.floor(h/24)} d`:h>=1?`${Math.floor(h)} h`:`${Math.max(1,Math.ceil(h*60))} min`};
const when=m=>!m.exp||m.claimed?'':dead(m)?'':`<span class="when ${m.exp-Date.now()<D?'soon':''}">${ic('clock')}${m.cat==='eventos'?'Termina':'Vence'} en ${left(m)}</span>`;
const amount=r=>r.txt??`${nf.format(r.n)} ${COIN[r.k].name}`;
const tag=m=>!m.reward?'':m.claimed?`<span class="tag done">${ic('check')}Reclamado</span>`:dead(m)?'<span class="tag off">Vencido</span>':`<span class="tag ${m.reward.k}">${ic(COIN[m.reward.k].icon)}${amount(m.reward)}</span>`;
const kb=(k,g)=>`<kbd>${pad?g:k}</kbd>`;
const put=(el,h)=>{if(el._h!==h){el._h=h;el.innerHTML=h}};

$('tabs').innerHTML=TABS.map(([k,n])=>`<button role="tab" data-t="${k}">${n} <i></i></button>`).join('');

function render(){
 const v=view();
 if(!v.some(m=>m.id===sel))sel=v[0]?.id??null;
 const at=Math.max(0,v.findIndex(m=>m.id===sel)),pages=Math.max(1,Math.ceil(v.length/size)),pg=Math.floor(at/size);
 const un=S.msgs.filter(m=>!m.read).length,due$=S.msgs.filter(due);
 $('unread').textContent=un?`${un} sin leer`:'Todo leído';$('unread').className=un?'on':'';
 $('wGold').lastElementChild.textContent=nf.format(S.gold);$('wGem').lastElementChild.textContent=nf.format(S.gem);
 for(const b of $('tabs').children){const k=b.dataset.t;b.setAttribute('aria-selected',k===tab);b.lastElementChild.textContent=`(${S.msgs.filter(m=>k==='todos'||m.cat===k).length})`}
 $('only').setAttribute('aria-pressed',only);
 put($('list'),v.length?v.slice(pg*size,pg*size+size).map(m=>`<div class="row ${m.read?'':'new'}" role="option" id="m-${esc(m.id)}" data-id="${esc(m.id)}" aria-selected="${m.id===sel}" style="--c:${CAT[m.cat].c}"><div class="ico">${ic(CAT[m.cat].icon)}</div><div><b title="${esc(m.title)}">${esc(m.title)}</b><small>${m.read?'':'<span class="sr">Sin leer. </span>'}${esc(m.from)}</small></div><div class="end">${tag(m)}${when(m)}</div></div>`).join('')
  :`<div class="void">${ic('mail')}<h3>${only?'Estás al día':'No hay mensajes'}</h3><p>${only?'No te queda nada por leer aquí.':'Las recompensas y noticias nuevas llegarán aquí.'}</p></div>`);
 sel?$('list').setAttribute('aria-activedescendant','m-'+sel):$('list').removeAttribute('aria-activedescendant');
 $('page').textContent=`Página ${pg+1} de ${pages}`;$('prev').disabled=pg===0;$('next').disabled=pg>=pages-1;
 for(const k of document.querySelectorAll('kbd[data-k]'))k.textContent=pad?k.dataset.g:k.dataset.k;
 $('del').disabled=!erasable().length;
 $('all').disabled=!due$.length||bulk;
 put($('all'),`${ic('gift')}${bulk?'Reclamando…':due$.length?`Reclamar todo (${due$.length})`:'Nada por reclamar'} ${kb('T','X')}`);
 detail();
}
function detail(){
 const m=byId(sel),r=m?.reward;
 $('loot').hidden=$('claim').hidden=!r;$('go').hidden=!m?.act||!!r;if(m?.act)put($('go'),`${esc(m.act[0])} ${kb('Enter','A')}`);$('err').hidden=!m||errId!==m.id;
 if(!m){put($('body'),`<div class="void">${ic('mail')}<h3>Elige un mensaje</h3><p>Su contenido aparecerá aquí.</p></div>`);return}
 const d=new Intl.DateTimeFormat('es',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(m.sent);
 put($('body'),`<div class="meta"><span>${esc(d)}</span>${when(m)}</div><h2>${esc(m.title)}</h2><div class="from">De <b>${esc(m.from)}</b><span>${ic('check')}Oficial</span></div>${m.text.map(p=>`<p>${esc(p)}</p>`).join('')}${m.facts?`<ul class="facts" style="--c:${CAT[m.cat].c}">${m.facts.map(([a,b])=>`<li><b>${esc(a)}</b>${esc(b)}</li>`).join('')}</ul>`:''}`);
 if(!r)return;
 const c=COIN[r.k],b=$('claim'),w=busy.has(m.id);
 $('loot').style.setProperty('--c',c.c);$('loot').classList.toggle('gone',!due(m));
 $('lootI').setAttribute('href','#'+c.icon);$('lootN').textContent=amount(r);$('lootD').textContent=c.desc;
 $('err').textContent='No se pudo reclamar. Tu recompensa sigue aquí; revisa la conexión y reintenta.';
 b.disabled=!due(m)||w;b.classList.toggle('done',!!m.claimed);
 put(b,m.claimed?`${ic('check')}Reclamado`:dead(m)?'Esta recompensa venció':w?'Reclamando…':`${ic('gift')}${errId===m.id?'Reintentar':'Reclamar '+amount(r)} ${kb('Enter','A')}`);
 showLoot?.(r.k);
}
/* Se marca como leído al permanecer un momento en el mensaje, no al pasar de largo */
function visit(){clearTimeout(dwell);const id=sel;if(!id)return;
 if(innerWidth<=760&&!$('main').classList.contains('reading'))return;
 dwell=setTimeout(()=>{const m=byId(id);if(m&&!m.read){m.read=true;keep=id;Mail.save();render()}},900)}
function pick(id){if(id!==sel){keep=null;$('body').scrollTop=0}sel=id;render();visit()}
function move(d){const v=view(),i=v.findIndex(m=>m.id===sel)+d;if(v[i])pick(v[i].id)}
function page(d){const v=view(),i=Math.floor(v.findIndex(m=>m.id===sel)/size)+d;if(i>=0&&v[i*size])pick(v[i*size].id)}
function setTab(t){tab=t;keep=null;$('main').classList.remove('reading');render();visit()}
function step(d){setTab(TABS[(TABS.findIndex(t=>t[0]===tab)+d+4)%4][0])}
function toggle(){only=!only;keep=null;render();visit()}

async function claim(id,quiet){
 const m=byId(id);if(!m||!due(m)||busy.has(id))return false;
 busy.add(id);errId=null;render();
 try{await Mail.claim(id)}catch{busy.delete(id);errId=id;render();return false}
 busy.delete(id);
 if(m.claimed||!S.msgs.includes(m)){render();return false}
 m.claimed=Date.now();if(!m.read){m.read=true;keep=id}
 S.gold=LM.gold;S.gem=LM.hdf;Mail.save();render();fly(m.reward.k);
 
 if(!quiet)toast(`Recibiste ${amount(m.reward)}`);
 return true;
}
async function claimAll(){
 const q=S.msgs.filter(due);if(!q.length||bulk)return;bulk=true;const got={};let bad=0;
 const other=[];for(const m of q)if(await claim(m.id,true)){if(m.reward.txt)other.push(m.reward.txt);else got[m.reward.k]=(got[m.reward.k]||0)+m.reward.n}else bad++;
 bulk=false;render();
 const g=[...Object.entries(got).map(([k,n])=>amount({k,n})),...other].join(' y ');
 toast(g?`Recibiste ${g}${bad?`. ${bad} sin reclamar`:''}`:'No se pudo reclamar. Reintenta en un momento.');
}
function fly(k){
 if(still)return;const t=$(k==='oro'?'wGold':'wGem'),b=t.getBoundingClientRect(),p=$('pod').getBoundingClientRect(),o=p.width?p:$('all').getBoundingClientRect();
 for(let i=0;i<7;i++){const e=document.createElement('div');e.className='fly';e.style.cssText=`--c:${COIN[k].c};left:${o.left+o.width/2-10}px;top:${o.top+o.height/2-10}px`;e.innerHTML=ic(COIN[k].icon);document.body.append(e);
  const x=b.left+16-o.left-o.width/2,y=b.top+22-o.top-o.height/2,a=i/7*6.28;
  e.animate([{transform:'none',opacity:0},{transform:`translate(${Math.cos(a)*55}px,${Math.sin(a)*45}px) scale(1.3)`,opacity:1,offset:.35},{transform:`translate(${x}px,${y}px) scale(.7)`,opacity:.9}],{duration:720+i*45,easing:'cubic-bezier(.5,0,.3,1)'}).onfinish=()=>{e.remove();if(!i){t.classList.add('hit');setTimeout(()=>t.classList.remove('hit'),500)}}}
}
let tt,undo;
function toast(s,u){clearTimeout(tt);const t=$('toast');t.firstElementChild.textContent=s;undo=u;t.lastElementChild.hidden=!u;t.hidden=false;tt=setTimeout(()=>t.hidden=true,u?7000:3200)}
function askDel(){const n=erasable().length;if(!n)return;const safe=S.msgs.filter(m=>m.read&&due(m)).length;
 $('askT').textContent=n===1?'¿Eliminar 1 mensaje leído?':`¿Eliminar ${n} mensajes leídos?`;
 $('askP').textContent=safe?`Se ${safe===1?'conserva 1 mensaje':`conservan ${safe} mensajes`} con recompensa sin reclamar.`:'Los mensajes con recompensa sin reclamar no se eliminan.';
 $('ask').showModal();$('yes').focus()}
function doDel(){$('ask').close();const gone=new Set(erasable()),old=S.msgs.slice();if(!gone.size)return;S.msgs=S.msgs.filter(m=>!gone.has(m));$('main').classList.remove('reading');Mail.save();render();visit();
 toast(gone.size===1?'1 mensaje eliminado':`${gone.size} mensajes eliminados`,()=>{const extra=S.msgs.filter(m=>!old.includes(m));S.msgs=[...extra,...old];Mail.save();render()})}
const nav=(to,focus)=>{if(EMBED)parent.postMessage({type:'wsr:buzon-nav',to,focus},'*');else location.href=(to==='jugar'||to==='hdf'?'index':to)+'.html'+location.search};
function shut(){clearTimeout(dwell);$('frame').classList.add('fuera');setTimeout(()=>nav('jugar'),170)}
function follow(){const m=byId(sel);if(m?.act)nav(m.act[1],m.act[2])}
function act(){innerWidth<=760&&!$('main').classList.contains('reading')?enter():byId(sel)?.act&&!byId(sel).reward?follow():claim(sel)}
function enter(){if(!sel)return;$('main').classList.add('reading');visit()}

$('tabs').onclick=e=>{const b=e.target.closest('button');b&&setTab(b.dataset.t)};
$('list').onclick=e=>{const r=e.target.closest('.row');if(r){pick(r.dataset.id);if(innerWidth<=760)enter()}};
let wheel=0;$('list').addEventListener('wheel',e=>{if(e.timeStamp-wheel>160&&Math.abs(e.deltaY)>4){wheel=e.timeStamp;move(Math.sign(e.deltaY))}},{passive:true});
$('back').onclick=()=>{clearTimeout(dwell);$('main').classList.remove('reading');$('list').focus()};
$('prev').onclick=()=>page(-1);$('next').onclick=()=>page(1);$('only').onclick=toggle;$('claim').onclick=()=>claim(sel);$('all').onclick=claimAll;
$('del').onclick=askDel;$('no').onclick=()=>$('ask').close();$('yes').onclick=doDel;$('close').onclick=shut;$('go').onclick=follow;
$('toast').lastElementChild.onclick=()=>{undo?.();$('toast').hidden=true};
const input=p=>{if(p!==pad){pad=p;render()}};
addEventListener('pointerdown',()=>input(false));
addEventListener('keydown',e=>{
 input(false);if($('ask').open||e.target.id==='codigo'&&e.key!=='Escape'||e.ctrlKey||e.metaKey||e.altKey)return;
 const k=e.key.toLowerCase();
 if(k==='enter'){if(!e.target.closest('button,input,label')){e.preventDefault();e.repeat||act()}return}
 const f={arrowup:()=>move(-1),arrowdown:()=>move(1),pageup:()=>page(-1),pagedown:()=>page(1),q:()=>step(-1),e:()=>step(1),n:toggle,t:claimAll,delete:askDel,escape:shut}[k];
 if(f){e.preventDefault();f()}
});

/* ---------- Mando (distribución estándar) ---------- */
let was=[],rep=0;
function poll(now){
 let g;try{g=[...navigator.getGamepads()].find(p=>p&&p.connected)}catch{return}
 if(g){const b=g.buttons.map(x=>x.pressed),y=g.axes[1]||0;b[12]=b[12]||y<-.6;b[13]=b[13]||y>.6;
  const hit=i=>b[i]&&!was[i];
  if(b.some((x,i)=>x&&!was[i]))input(true);
  if($('ask').open){if(hit(0))doDel();else if(hit(1))$('ask').close()}
  else{for(const[i,d]of[[12,-1],[13,1]]){if(hit(i)){move(d);rep=now+380}else if(b[i]&&now>rep){move(d);rep=now+130}}
   if(hit(4))step(-1);if(hit(5))step(1);if(hit(0))act();if(hit(2))claimAll();if(hit(3))toggle();if(hit(8))askDel();
   if(hit(1))innerWidth<=760&&$('main').classList.contains('reading')?$('back').click():shut()}
  was=b}
 requestAnimationFrame(poll)}
requestAnimationFrame(poll);

function fit(){const r=innerHeight<=700?74:82,h=$('list').clientHeight-12;if(h>0)size=Math.max(1,Math.floor((h+8)/r))}
const ro=new ResizeObserver(()=>{const o=size;fit();if(o!==size)render()});ro.observe($('list'));
setInterval(render,30000);
fit();render();visit();$('list').focus({preventScroll:true});

/* llega algo nuevo del servidor con el buzón abierto: se añade sin tocar lo que hay */
const fresh=()=>{const f=messages(ACCOUNT_NS).filter(m=>!byId(m.id)&&!sent.some(x=>x.id===m.id));if(f.length){S.msgs=[...f,...S.msgs];Mail.seen.push(...f.map(m=>m.id));render()}};
addEventListener('storage',e=>{if(e.key===ME_KEY||e.key===LIVE_KEY)fresh()});addEventListener('wsr:live-me',fresh);

/* ---------- Códigos de regalo ---------- */
$('canje').hidden=!withAccount();
$('canje').onsubmit=async e=>{e.preventDefault();const i=$('codigo'),b=$('canje').lastElementChild,c=i.value.trim();if(!c)return i.focus();b.disabled=true;const r=await redeemCode(c);b.disabled=false;toast(r.text);
 if(r.ok){i.value='';await ((EMBED?parent:window).__wsrPlatform?.live?.me());fresh()}else i.select()};

/* otra pestaña o la nube cambian el saldo */
LM.on('OnProfileUpdated',()=>{S.gold=LM.gold;S.gem=LM.hdf;render()});

/* ---------- Recompensa 3D: si no hay WebGL queda el icono ---------- */
if(window.THREE)try{
 const T=window.THREE,R=new T.WebGLRenderer({canvas:$('gl'),alpha:true,antialias:true}),sc=new T.Scene(),cam=new T.PerspectiveCamera(32,1,.1,50);
 R.outputEncoding=T.sRGBEncoding;R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.15;cam.position.set(0,.35,6.4);cam.lookAt(0,0,0);
 const room=new T.Scene();room.background=new T.Color(0x1a2436);
 for(const[c,x,y,z,w,h]of[[0xffffff,0,6,2,7,2],[0xffe2b0,-6,1,3,2,7],[0x7fe9ff,6,0,2,2,6],[0xffffff,1,1,8,2,3]]){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(1.7),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);room.add(m)}
 sc.environment=new T.PMREMGenerator(R).fromScene(room,.03).texture;
 const sun=new T.DirectionalLight(0xfff0d8,.9);sun.position.set(-3,4,5);sc.add(sun);
 const metal=(c,r)=>new T.MeshStandardMaterial({color:new T.Color(c).convertSRGBToLinear(),metalness:1,roughness:r}),coin=new T.Group(),disc=new T.Mesh(new T.CylinderGeometry(1.24,1.24,.2,72),metal(0xe07c08,.36));
 disc.rotation.x=Math.PI/2;coin.add(disc);
 const rim=new T.Mesh(new T.TorusGeometry(1.24,.13,18,80),metal(0xffa21f,.22));coin.add(rim);
 const sh=new T.Shape();[[-.72,.34],[0,-.26],[.72,.34],[.72,.02],[0,-.58],[-.72,.02]].forEach(([x,y],i)=>i?sh.lineTo(x,y):sh.moveTo(x,y));
 const eg=new T.ExtrudeGeometry(sh,{depth:.06,bevelSize:.025,bevelThickness:.025,bevelSegments:2});
 for(const s of[0,1])for(const y of[.38,-.1]){const g=new T.Group(),m=new T.Mesh(eg,metal(0xffb63d,.22));m.position.set(0,y,.09);g.add(m);g.rotation.y=s*Math.PI;coin.add(g)}
 const gem=new T.Mesh(new T.LatheGeometry([[0,-1.35],[1.3,.32],[.78,.82],[0,.82]].map(p=>new T.Vector2(...p)),8),new T.MeshStandardMaterial({color:0x58c8ff,metalness:.55,roughness:.08,flatShading:true,emissive:0x0a3f78,emissiveIntensity:.55,side:T.DoubleSide}));
 sc.add(coin,gem);let kind='oro';
 const size3=()=>{const w=$('pod').clientWidth,h=$('pod').clientHeight;if(!w||!h)return;R.setPixelRatio(Math.min(devicePixelRatio,2));R.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();draw(still?600:performance.now())};
 function draw(t){coin.visible=kind==='oro';gem.visible=!coin.visible;const o=coin.visible?coin:gem;o.rotation.y=coin.visible?Math.sin(t/1100)*.75:t/1500;o.rotation.x=coin.visible?-.12:.16;o.position.y=Math.sin(t/900)*.06;R.render(sc,cam)}
 showLoot=k=>{kind=k;if(still)draw(600)};
 const po=new ResizeObserver(size3);po.observe($('pod'));size3();$('pod').classList.add('gl');
 $('gl').addEventListener('webglcontextlost',()=>$('pod').classList.remove('gl'));
 if(!still)(function loop(t){if($('pod').offsetWidth)draw(t||0);requestAnimationFrame(loop)})();
 render();
}catch(e){$('gl').hidden=true}
