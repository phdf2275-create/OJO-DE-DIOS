/* Enlace de las secciones con el servidor del juego: datos con memoria, permisos, configuración en vivo y partidas.
   Las consultas las hace panel-web/control/nucleo.js, que añade estas funciones a globalThis.Ojo al cargarse. */
const srv=n=>(...a)=>globalThis.Ojo[n](...a);
const traer=srv('traer'),hacer=srv('hacer'),invalidar=srv('invalidar'),repasar=srv('repasar'),formulario=srv('formulario'),espera=srv('espera'),puede=srv('puede'),pedirOp=srv('pedir');
const NO_P='Tu rol no permite esta acción';
const btp=(p,t,a,o={})=>bt(t,a,puede(p)?o:{...o,off:1,t:NO_P});
const swp=(p,on,a,et,o={})=>{const x=sw(on,a,et,o);return puede(p)&&!o.off?x:x.replace('<button',`<button disabled title="${h(o.t||NO_P)}"`)};
const siP=(p,x)=>puede(p)?x:x.replace(/<(input|select|textarea)/g,`<$1 disabled title="${NO_P}"`);
const val=id=>document.getElementById(id)?.value??'';
const ent=id=>{const t=val(id).trim();if(t==='')return 0;const n=Number(t);return Number.isSafeInteger(n)?n:NaN};
const deci=id=>{const t=val(id).trim();return t===''?NaN:Number(t.replace(',','.'))};
/* Valor con el que se dibujó un control: distingue lo que alguien está escribiendo de lo que puso el panel. */
const deSerie=e=>e.tagName==='SELECT'?(e.options[Math.max(0,[...e.options].findIndex(o=>o.defaultSelected))]?.value??''):e.defaultValue;
const vacia=(...ids)=>ids.forEach(i=>{const e=document.getElementById(i);if(e)e.value=deSerie(e)});
const motivoOk=m=>[...m].length>=4||(aviso('Escribe un motivo de al menos 4 caracteres.','mal'),false);
/* `libre`: el motivo se puede dejar en blanco (órdenes en vivo). En lo demás el servidor lo exige. */
const conMotivo=(tit,cuerpo,si,f,{libre,...o}={})=>formulario(tit,cuerpo+campo(libre?'Motivo (opcional)':'Motivo (mínimo 4 letras)',inp('mMotivo','',{ph:'Queda guardado en la auditoría'})),si,()=>{const m=val('mMotivo').trim();return libre||motivoOk(m)?f(m):false},{c:'rojo',...o});
const cant=(d,o)=>[[d,'Diamantes','c-azul'],[o,'Oro','c-oro']].filter(x=>x[0]).map(([n,u,c])=>`<span class="${c} mono">${n>0?'+':''}${num(n)} ${u}</span>`).join(' ')||'—';
const cuando=t=>t?`${fecha(t)}, ${hora(t)}`:'—';

/* ───── Configuración que reciben los juegos ───── */
const C0={};
const cfgJ=()=>globalThis.Ojo?.traer?traer('config').v?.cfg||C0:C0;
const deSiempre=id=>!!traer('config').v?.siempre.includes(id);
/* Artículo con lo que haya cambiado el panel encima de los valores de serie. */
/* Una evolutiva puede estar apagada ella sola, con todas las de su arma (v:w48) o con todas las del juego (v:todas): manda lo más concreto. */
const evoPadre=(id,c)=>{const I=cfgJ().items||C0;return I[id.split(':').slice(0,2).join(':')]?.[c]??I['v:todas']?.[c]};
const ef=x=>{const q=cfgJ().items?.[x.id]||C0,o=x.tipo==='evolutiva'?{...q,activo:q.activo??evoPadre(x.id,'activo'),visible:q.visible??evoPadre(x.id,'visible')}:q;return{...x,serie:x.precio,serieM:x.moneda,precio:o.precio??x.precio,moneda:o.moneda??x.moneda,visible:o.visible!==false,activo:o.activo!==false,fijo:deSiempre(x.id)}};
/* El panel enseña el cambio al pulsar y lo manda a la vez; si el servidor lo rechaza, vuelve a como estaba. Varios seguidos no se pisan. */
const mezclaCfg=(a,b)=>{const r={...(a&&typeof a==='object'&&!Array.isArray(a)?a:{})};for(const k in b){const v=b[k];if(v===null)delete r[k];else r[k]=v&&typeof v==='object'&&!Array.isArray(v)?mezclaCfg(r[k],v):v}return r};
let enVuelo=0;
const publicar=async(cambios,nota,bien,motivo)=>{const x=traer('config');if(x.v)x.v={...x.v,cfg:mezclaCfg(x.v.cfg,cambios)};refrescar();enVuelo++;const r=await hacer('config-publicar',{cambios,nota,...(motivo?{motivo}:{})},{bien});enVuelo--;if(!enVuelo||!r)invalidar('config','auditoria');return r};
/* Valor de una regla del juego: el publicado o, si nadie lo tocó, el de serie. */
const serieDe=k=>{const[g,a]=k.split('.');return(g==='f'?FISICA:OBJETIVOS)[a][2]};
const leer=k=>{const[g,a]=k.split('.');return cfgJ()[g]?.[a]??serieDe(k)};
let _evo;const nomEvo=k=>(_evo??=new Map(CATALOGO.evolutivas.map(x=>[x.id.slice(2),x.nombre]))).get(k)||k;
/* Pases de batalla: c:pase.<prémium 0-1>.<niveles>. */
const envioPase=id=>{const m=/^c:pase\.([01])\.(\d{1,2})$/.exec(id);return m&&{p:m[1]==='1',n:+m[2]}};
const nomPase=z=>[z.p&&'Pase de batalla prémium',z.n&&`${z.n} ${z.n===1?'nivel':'niveles'} del pase`].filter(Boolean).join(' y ');
/* Fragmentos y niveles viajan como c:frag.arma.diseño.n y c:nivel.arma.diseño.n: es lo que acepta el servidor instalado. */
const envioEvo=id=>{const m=/^c:(frag|nivel)\.(\w+)\.(\w+)\.(\d+)$/.exec(id);return m&&{k:m[1],evo:m[2]+':'+m[3],n:+m[4]}};
/* Foto de una evolutiva (arma:diseño). La hoja de su clase se descarga una vez, cuando hace falta. */
const HOJAS=new Map(),fotoLista=new Map();
const evoI=(k,c='')=>{const n=CATALOGO.evoHoja[k.split(':')[0]],u=fotoLista.get(k);if(!u&&n!=null&&!HOJAS.has(n))HOJAS.set(n,fetch(`./assets/evolutivas/m-${n}.json`).then(r=>r.ok?r.json():Promise.reject(Error(r.status))).then(d=>{for(const q in d)fotoLista.set(q,d[q]);$$('img[data-evo]').forEach(e=>{const s=fotoLista.get(e.dataset.evo);if(s&&!e.src){e.src=s;e.classList.add('ok')}})}).catch(()=>{setTimeout(()=>HOJAS.delete(n),5000)}));return`<img data-evo="${h(k)}" alt="" class="evo ${c} ${u?'ok':''}" ${u?`src="${u}"`:''}>`};
/* Experiencia: c:xp.<cantidad>. */
const XP_NIVEL=2000,envioXp=id=>{const m=/^c:xp\.(\d{1,6})$/.exec(id);return m?+m[1]:0};
/* Placas de arma: c:placa.<rareza>.<cantidad>. */
const PLACA={C:['común','comunes'],R:['rara','raras'],E:['épica','épicas'],L:['legendaria','legendarias']};
const nomDe=id=>{if(!id)return'';const pl=/^c:placa\.([CREL])\.(\d+)$/.exec(id);if(pl)return`${num(+pl[2])} ${+pl[2]===1?'placa':'placas'} ${PLACA[pl[1]][+pl[2]===1?0:1]}`;const es=CATALOGO.especiales?.find(x=>x[0]===id);if(es)return es[1];if(envioXp(id))return`${num(envioXp(id))} XP`;const p=id.split(':'),z=envioEvo(id),pa=envioPase(id);return pa?nomPase(pa):id==='v:todas'?'Todas las evolutivas':p[0]==='v'&&p.length===2?'Evolutivas de '+(item('w:'+p[1])?.nombre||p[1]):z?z.k==='frag'?z.evo==='puesta:puesta'?`${num(z.n)} fragmentos para su evolutiva`:`${num(z.n)} fragmentos de ${nomEvo(z.evo)}`:`${nomEvo(z.evo)}, nivel ${z.n}`:p[0]==='v'?'Evolutiva: '+nomEvo(p[1]+':'+p[2]):p[0]==='g'?`${num(+p[3])} fragmentos de ${nomEvo(p[1]+':'+p[2])}`:id==='c:libre'?'Tinte libre':p[0]==='s'&&p[2]?`${item('s:'+p[2])?.nombre||p[2]}, ${item('w:'+p[1])?.nombre||p[1]}`:item(id)?.fam?`${item(id).fam}: ${item(id).nombre}`:item(id)?.nombre||id};
const mantAhora=()=>{const m=cfgJ().mant;return m&&Date.now()<m.t+m.min*6e4?m:null};

addEventListener('ojo:aviso',e=>{if(!sesion)return;const m={live:['config'],envio:['envios','movimientos','expediente','resumen'],solicitudes:['solicitudes','resumen'],moderacion:['reportes','expediente','resumen']}[e.detail?.tipo];if(m)repasar(...m)});

/* ───── Partidas en directo ───── */
const listaP=()=>traer('partidas').v?.partidas||[],listaS=()=>traer('partidas').v?.salas||[];
/* Las que juegan personas por internet son las que importan; las de una persona contra bots en su equipo van aparte. En línea informa cada jugador de la sala: se enseña una vez. */
const enLineaP=p=>!!p?.meta?.online;
const realesP=()=>{const v=new Map();for(const p of listaP())if(enLineaP(p)){const a=v.get(p.meta.online);if(!a||p.id===U.sala)v.set(p.meta.online,p)}return[...v.values()]};
const deBotsP=()=>listaP().filter(p=>!enLineaP(p));
const gentePartida=p=>{const l=(p.meta?.actors||[]).filter(a=>a.h).map(a=>a.n);return l.length?l:p.jugadores?.map(j=>j.nombre)||[]};
const modoP=m=>`${m?.train?'Entrenamiento':MODOS[m?.fmt]||m?.fmt||'—'}${m?.ranked?', clasificatoria':''}`;
const nomArma=id=>item(id)?.nombre||'Sin arma';
const _planos=new Map();
/* Plano visto desde arriba con los obstáculos reales: más claro cuanto más alto. Lo que queda por encima de la cabeza sólo se perfila. */
function planoDe(n){if(_planos.has(n))return _planos.get(n);const d=PLANOS[n];if(!d)return null;const k=Math.min(20,1700/d.W),c=document.createElement('canvas');c.width=d.W*k;c.height=d.H*k;const g=c.getContext('2d'),z=k/10;g.lineWidth=1;
 for(const[x,y,w,H,a,b]of[...d.r].sort((p,q)=>p[5]-q[5])){if(a>=22){g.strokeStyle='rgba(120,140,175,.22)';g.strokeRect(x*z+.5,y*z+.5,w*z,H*z);continue}const t=lim(b/60,0,1);g.fillStyle=`rgb(${46+t*52|0},${60+t*56|0},${84+t*66|0})`;g.fillRect(x*z,y*z,w*z,H*z);g.strokeStyle='rgba(10,14,22,.55)';g.strokeRect(x*z+.5,y*z+.5,Math.max(1,w*z-1),Math.max(1,H*z-1))}
 const v={c,W:d.W,H:d.H,R:d.r.filter(q=>q[4]<12&&q[5]>13).map(q=>[q[0]/10,q[1]/10,q[2]/10,q[3]/10])};_planos.set(n,v);return v}
const SALAS={};
class SalaReal{
 constructor(s){Object.assign(this,{s,id:s.id,real:true,q:[],bajas:[],suc:[],ent:[],R:[],tk:0,foco:0,fin:null,pausada:false,prox:0,desde:0,W:64,H:34,carga:{x:0,y:0},reg:{vida:100,resp:4,bloq:'',ff:false,radar:true,eclipse:false},t:0,fps:0});this.meta(s)}
 get linea(){return!!this.s.meta?.online}
 meta(m){const x=m.meta;if(!x)return;const uids=new Map((m.jugadores||this.s.jugadores||[]).map(j=>[j.i,j.uid]));this.ent.forEach(e=>{if(uids.has(e.k))e.id=uids.get(e.k)});const k0=JSON.stringify(x);if(this.W0===k0)return;this.W0=k0;
  const[W,H]=Array.isArray(x.size)?x.size:[64,34];this.W=W;this.H=H;this.zx=(x.zone?.[0]??0)+W/2;this.zy=(x.zone?.[1]??0)+H/2;this.carga={x:(x.charge?.[0]??0)+W/2,y:(x.charge?.[1]??0)+H/2};
  (x.actors||[]).forEach((a,k)=>{const e=this.ent[k]||(this.ent[k]={k,k_:0,m_:0,desde:0,tiros:0,aciertos:0,cabezas:0,reacs:[],vmax:0});Object.assign(e,{nombre:a.n||'Jugador',eq:a.s?1:0,bot:!a.h,arma:'w:'+a.w,id:uids.get(k)||null})});
  const p=planoDe(x.map);if(p){this.R=p.R;this.plano=p.c}}
 usa(){MW=this.W;MH=this.H}
 async traer(){const n=performance.now();if(this.ocup||n<this.prox||this.fin)return;this.ocup=true;try{const b=await pedirOp('partida',{id:this.id,desde:this.desde});this.desde=b.sig;this.recibe(b)}catch(e){if(e.status===404&&!await this.relevo())this.cerrar()}finally{this.ocup=false;this.prox=performance.now()+900}}
 /* En línea se mira por los ojos de un jugador. Si deja de informar (minimiza o se va) se sigue por los de otro de la misma partida. */
 async relevo(){const on=this.s.meta?.online;if(!on||this.fin)return false;const l=await pedirOp('partidas',{}).then(v=>v.partidas,()=>[]),p=l.find(x=>x.id!==this.id&&x.meta?.online===on);if(!p)return false;
  delete SALAS[this.id];SALAS[p.id]=new SalaReal(p);if(U.sala===this.id){U.sala=p.id;invalidar('partidas');VISTAS.observatorio.lento(true)}return true}
 recibe(b){this.meta(b);this.s={...this.s,...b,jugadores:this.s.jugadores};const l=b.last||{},W=this.W/2,H=this.H/2;
  for(const f of b.cuadros){const u=this.q.at(-1);if(u&&f[0]<=u.t)continue;this.q.push({t:f[0],s:[f[1],f[2]],z:f[3],c:f[5],ct:f[6],e:f[7].map(a=>[a[0]+W,a[1]+H,a[2],a[3],a[4],a[5],a[6],a[7]])});if(u&&u.z!==f[3]&&f[3]>=0)this.suceso(`Zona para ${f[3]?'Rojo':'Azul'}`,'oro',f[0]);if(u&&u.c!==2&&f[5]===2)this.suceso('Carga armada','oro',f[0]);if(u&&u.c===2&&f[5]===3)this.suceso('Detonó la carga','oro',f[0])}
  if(this.q.length>18000)this.q.splice(0,this.q.length-18000);
  const u=this.q.at(-1);if(u)this.tk=Math.round(u.t*HZ);if(l.rules)this.reg={vida:l.rules.vida||100,resp:l.rules.resp,bloq:l.rules.veto||'',ff:!!l.rules.ff,radar:!!l.rules.radar,eclipse:!!l.rules.noche};this.pausada=!!l.frozen;this.fps=l.fps||0;
  (Array.isArray(l.kd)?l.kd:[]).forEach((x,i)=>{const e=this.ent[i];if(!e||!x)return;e.k_=x[0];e.m_=x[1];e.cong=!!l.cong?.includes(i);if(l.guns?.[i])e.arma='w:'+l.guns[i]});
  const yo=this.ent[b.meta?.yo??0];if(l.aim&&yo)Object.assign(yo,{tiros:l.aim.shots||0,aciertos:l.aim.hits||0,cabezas:l.aim.heads||0,reacs:(l.aim.reac||[]).map(x=>x/1000),vmax:l.aim.vmax||0});
  for(let i=this.bajas.length;i<b.bajas.length;i++){const k=b.bajas[i],a=this.ent[k.a],v=this.ent[k.v],w=item('w:'+k.w),como=k.how?mayus(String(k.how)):'Sin datos';if(!v){this.bajas.push(null);continue}this.bajas.push({tk:Math.round(k.t*HZ),a:k.a,v:k.v,an:a?.nombre||'—',vn:v.nombre,arma:w?.nombre||como,dist:k.dist||0,cabeza:!!k.head,mult:w?.s?.cab||1,dano:Math.round(k.dmg||0),reac:k.react==null?null:k.react/1000,como:k.head?'Tiro a la cabeza':como,sos:k.react!=null&&k.react<120});this.suceso(`${a?.nombre||'—'} › ${v.nombre}${k.head?' (cabeza)':''}`,a?.eq?'rojo':'azul',k.t)}
  if(l.over)this.cerrar()}
 get bj(){return this.bajas.filter(Boolean)}
 cerrar(){if(!this.fin){this.fin='Partida terminada';this.finT=Date.now();VISTAS.observatorio.lento(true)}}
 suceso(t,c='',s){this.suc.push({tk:s==null?this.tk:Math.round(s*HZ),t,c});if(this.suc.length>300)this.suc.shift()}
 /* En directo se reproduce algo más de un segundo por detrás, para moverse sin saltos entre dos muestras. */
 directo(dt){const m=this.tk/HZ-1.3;if(!this.t||Math.abs(m-this.t)>6)this.t=m;if(!this.pausada&&!this.fin)this.t+=dt*(1+lim((m-this.t)*.35,-.5,.5));else this.t=Math.min(this.tk/HZ,this.t+dt);return Math.max(0,this.t*HZ)}
 cuadro(t){const q=this.q,T=t/HZ;if(!q.length)return{t,ent:[],ronda:[0,0],armada:false,ct:0};let a=0,b=q.length-1;while(a<b){const m=(a+b+1)>>1;q[m].t<=T?a=m:b=m-1}const A=q[a],B=q[Math.min(a+1,q.length-1)],f=B.t>A.t?lim((T-A.t)/(B.t-A.t),0,1):0;
  return{t,ent:A.e.map((p,k)=>{const n=B.e[k]||p,e=this.ent[k];if(!e)return null;e.fuera=p[6]===2;if(e.fuera)return null;const s=Math.hypot(n[0]-p[0],n[1]-p[1]),g=s<6&&n[6]===1&&p[6]===1?f:0,da=n[3]-p[3];return{e,k,x:p[0]+(n[0]-p[0])*g,y:p[1]+(n[1]-p[1])*g,h:p[2]+(n[2]-p[2])*g,a:p[3]+Math.atan2(Math.sin(da),Math.cos(da))*g,hp:p[4],ar:p[5],vivo:p[6]===1,tiro:f<.6?p[7]:-2,vel:g&&B.t>A.t?s/(B.t-A.t):0}}).filter(Boolean),ronda:A.s,armada:A.c===2,ct:A.ct*HZ}}
 marcador(Q){const m=this.s.meta||{};return`<span class="c-azul">${Q.ronda[0]}</span><small>${m.ffa?'Bajas':'Puntos'}, gana ${num(m.target||150)}<br>${Q.armada?`<span class="c-rojo">Carga ${Math.ceil(Q.ct/HZ)} s</span>`:`Quedan ${reloj((m.limit||600)-Q.t/HZ)}`}</small><span class="c-rojo">${Q.ronda[1]}</span>`}
 /* Indicios, no pruebas: los mismos umbrales que usa el servidor. */
 riesgo(e){if(e.bot)return{p:0,why:[],m:null};const m=e.reacs.length?e.reacs.reduce((a,b)=>a+b)/e.reacs.length*1000:null,cab=e.aciertos?e.cabezas/e.aciertos*100:0,pr=e.tiros?e.aciertos/e.tiros*100:0,tope=leer('f.andar')*(1+leer('f.sprint')/100);let p=0;const why=[];if(m!=null&&m<120&&e.reacs.length>=4){p+=50;why.push(`Reacción media de ${m.toFixed(0)} ms`)}if(cab>55&&e.aciertos>=15){p+=25;why.push(`${cab.toFixed(0)} % de aciertos a la cabeza`)}if(pr>80&&e.tiros>=40){p+=15;why.push(`${pr.toFixed(0)} % de precisión`)}if(e.vmax>tope*2.6){p+=10;why.push(`Velocidad máxima de ${num(e.vmax,1)} m/s`)}return{p,why,m}}
}
/* Un mapa vacío con la misma forma que una partida: el lienzo 2D y el 3D lo dibujan igual, sin nadie dentro. */
class MapaVacio{constructor(n){const d=PLANOS[n],p=planoDe(n);Object.assign(this,{id:'mapa:'+n,s:{meta:{map:n}},vacio:true,W:d.W,H:d.H,R:p?.R||[],plano:p?.c,ent:[],bajas:[],suc:[],foco:-1,tk:0,zx:d.W/2,zy:d.H/2,carga:{x:0,y:0},reg:{vida:100,eclipse:false}})}usa(){MW=this.W;MH=this.H}}
let _mv=null;const mapaVisto=()=>{const l=Object.keys(PLANOS),n=l.includes(U.mapaVer)?U.mapaVer:l[0];if(_mv?.s.meta.map!==n){_mv=new MapaVacio(n);_mv.usa();AC.centrar(true)}_mv.usa();return _mv};
const S_=()=>SALAS[U.sala];
/* La sala elegida o la primera en curso. Una terminada se sigue pudiendo repasar; si nadie la está repasando, al minuto se pasa a otra en curso. */
function salaViva(){const l=listaP(),v=S_(),pasada=v?.fin&&U.cur==null&&Date.now()-v.finT>6e4&&l.some(x=>x.id!==v.id);if(!v||pasada||(v.fin&&!v.q.length)){if(pasada)delete SALAS[v.id];const s=(!pasada&&l.find(x=>x.id===U.sala))||realesP()[0]||l[0];if(!s)return null;U.sala=s.id;SALAS[s.id]=new SalaReal(s);AC.centrar?.(true)}const S=S_(),s=l.find(x=>x.id===S.id);if(s){S.s={...S.s,jugadores:s.jugadores};S.meta({...S.s})}S.usa();return S}
/* Qué parte de la respuesta obliga a repintar: en el Observatorio el lienzo ya se mueve solo. */
const FIRMA={partidas:v=>ruta()==='observatorio'?JSON.stringify(v.partidas.map(p=>[p.id,p.jugadores.map(j=>j.nombre)])):JSON.stringify(v)};
