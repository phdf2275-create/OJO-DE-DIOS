/* Conexión con el servidor real. Usa Panel/conectar.mjs sin modificar: una sola dirección, una contraseña y eventos autenticados.
   El token vive dentro del conector, en memoria. Este archivo no guarda nada en el navegador. */
const DURA=12*36e5; // tope de la sesión administrativa: 12 horas
const E4={ok:['Conectado','','verde','Conectado'],re:['Reconectando','am','oro','Reconectando'],off:['Desconectado','r','rojo','Desconectado'],nd:['Información no disponible','g','','Sin datos']};
const chE=e=>chip(`<i class="pto ${E4[e][1]}" style="margin:0"></i>${E4[e][0]}`,E4[e][2]);
const CON={api:'nd',datos:'nd',corte:0};
let sesion=null,gen=0; // `gen` cambia en cada entrada o salida: descarta las respuestas que llegan tarde

/* ───── Lectura tolerante de los campos del servidor ───── */
const esObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const fuentes=o=>{const l=[],m=(x,n)=>{if(!esObj(x)||l.includes(x)||n>4)return;l.push(x);for(const k of['cuenta','jugador','perfil','profile','estadisticas','estadísticas','stats','progreso','progress','guardado','documento','doc','datos','data','rank'])m(x[k],n+1)};m(o,0);return l};
const toma=(F,ks,ok)=>{for(const f of F)for(const k of ks)if(ok(f[k]))return f[k];return null};
const esNum=v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.trim()!==''&&Number.isFinite(+v);
const esTxt=v=>typeof v==='string'&&v.trim()!==''||typeof v==='number';
const nDe=(F,...k)=>{const v=toma(F,k,esNum);return v==null?null:+v},tDe=(F,...k)=>{const v=toma(F,k,esTxt);return v==null?null:String(v)};
const aMs=v=>{if(v==null||v==='')return null;let n=esNum(v)?+v:Date.parse(v);if(!Number.isFinite(n)||n<=0)return null;return n<1e11?n*1000:n};
const fDe=(F,...k)=>aMs(toma(F,k,v=>aMs(v)!=null));
const rangoDe=F=>{for(const f of F)for(const k of['rango','rank','tier']){const v=f[k];if(esTxt(v)){const d=k==='tier'&&esNum(f.div)&&+f.div>0?' '+'I'.repeat(Math.min(5,+f.div)):'';return mayus(String(v).toLowerCase())+d}if(esObj(v)){const t=v.nombre||v.name||v.tier;if(esTxt(t))return mayus(String(t).toLowerCase())+(esNum(v.div)&&+v.div>0?' '+'I'.repeat(Math.min(5,+v.div)):'')}}return null};
function deCuenta(o){const F=fuentes(o);return{uid:tDe(F,'uid','accountId','id'),pid:tDe(F,'pid','publicId','public_id'),nombre:tDe(F,'nombre','name','apodo')||'Sin nombre',
 creada:fDe(F,'creada','creado','creacion','creación','fechaCreacion','fecha_creacion','createdAt','created_at','created','alta','registrada','registro'),
 guardada:fDe(F,'actualizada','actualizado','actualizacion','ultimaActualizacion','ultimoGuardado','updatedAt','updated_at','updated','guardadoEn','guardada','savedAt'),
 rev:nDe(F,'revision','revisión','rev'),nivel:nDe(F,'nivel','level'),rango:rangoDe(F),puntos:nDe(F,'puntos','puntosRango','points','rankPoints','rank_points','rp'),
 partidas:nDe(F,'partidas','partidasJugadas','matches','played','games'),victorias:nDe(F,'victorias','wins'),bajas:nDe(F,'eliminaciones','bajas','kills'),muertes:nDe(F,'muertes','deaths')}}
const MON={coins:['Diamantes HDF','c-azul'],hdf:['Diamantes HDF','c-azul'],diamantes:['Diamantes HDF','c-azul'],gold:['Oro','c-oro'],oro:['Oro','c-oro']};
function saldos(o){const w=toma(fuentes(o),['wallet','cartera','saldo','saldos'],esObj);return w?Object.entries(w).filter(([,v])=>esNum(v)).map(([k,v])=>[MON[k]?.[0]||k,+v,MON[k]?.[1]||'']):null}
/* Inventario: listas de identificadores, de objetos o mapas {id: cantidad}, con la forma que tenga cada guardado. */
const T_INV={weapons:['w:','Arma'],armas:['w:','Arma'],themes:['t:','Traje'],trajes:['t:','Traje'],emotes:['e:','Emote'],deathFx:['x:','Efecto de muerte'],efectos:['x:','Efecto de muerte'],skins:['s:','Apariencia']};
function inventario(o){const F=fuentes(o),inv=toma(F,['inventory','inventario'],x=>x&&typeof x==='object');if(!inv)return null;const l=[],pon=(k,id,n,nom)=>{const[p,t]=T_INV[k]||['',mayus(k)],x=item(p+id)||item(id);l.push({id:String(id),tipo:x?.cat||t,nombre:nom||x?.nombre||String(id),n,x})};
 const ve=(k,v,d)=>{if(d>4||l.length>2000)return;if(Array.isArray(v))v.forEach(z=>esTxt(z)?pon(k,z,null):esObj(z)&&pon(k,z.id??z.item??z.codigo??'—',esNum(z.cantidad??z.qty??z.n)?+(z.cantidad??z.qty??z.n):null,z.nombre||z.name));else if(esObj(v))for(const[q,z]of Object.entries(v)){if(typeof z==='number')pon(k,q,z);else if(z===true)pon(k,q,null);else ve(q,z,d+1)}};ve('Artículos',inv,0);return l}
/* Los secretos no deberían llegar nunca; si algún día llegan, no se enseñan. */
const SECRETO=/pass|contrase|clave|token|secret|recover|recuper|hash|salt|code$|codigo$|código$|mail|correo|session|sesion|ticket|google/i;
const sinSecretos=(o,n=0)=>n>12?'…':Array.isArray(o)?o.map(x=>sinSecretos(x,n+1)):esObj(o)?Object.fromEntries(Object.entries(o).map(([k,v])=>[k,SECRETO.test(k)?'(oculto por el panel)':sinSecretos(v,n+1)])):o;

/* ───── Estado de los servicios: siempre el último comprobado ───── */
const multi=()=>CON.api!=='ok'?(CON.api==='re'?'re':'nd'):E.sala.ok==null?'nd':E.sala.ok?'ok':'off';
const servicios=()=>[{id:'API',n:'API administrativa',e:CON.api,d:{ok:'Canal de eventos abierto',re:'Se perdió el canal y se está recuperando',off:'No responde. El panel sigue intentándolo',nd:'Sin comprobar'}[CON.api]},
 {id:'DATOS',n:'Base de datos',e:CON.api==='ok'||CON.datos==='nd'?CON.datos:CON.api,d:CON.api!=='ok'&&CON.datos!=='nd'?'Datos temporalmente no disponibles':{ok:`Última lectura ${hace(E.cta.t)}`,off:'La última consulta falló',re:'Consultando de nuevo',nd:'Sin comprobar'}[CON.datos]},
 {id:'MULTIJUGADOR',n:'Multijugador',e:multi(),d:{ok:'El servidor de salas informa con normalidad',re:'Sin datos hasta recuperar la conexión',off:'La API no recibe la señal del servidor de salas',nd:'Sin comprobar'}[multi()]}];
const vivo=()=>CON.api==='ok'&&E.sala.ok===true;           // solo entonces se puede dar un número de jugadores
const enSalaN=()=>vivo()?E.sala.total:null,salasN=()=>vivo()?E.sala.salas:null;
const enVivo=uid=>vivo()&&uid!=null?E.sala.jug.find(j=>j.uid===uid):null;
const SIN_V=()=>CON.api!=='ok'?'Datos temporalmente no disponibles':E.sala.ok===false?'Sin conexión con el servidor multijugador':'Esperando el primer estado';

/* ───── Pintado agrupado ───── */
let _pt=null;
function pintar(){if(_pt||!sesion)return;_pt=setTimeout(()=>{_pt=null;if(!sesion)return;if($('#velo').classList.contains('on')||document.activeElement?.tagName==='SELECT'){barraS();lado();franja();return pintarLuego()}refrescar()},250)}
let _pl=null;const pintarLuego=()=>{if(!_pl)_pl=setTimeout(()=>{_pl=null;pintar()},1500)};
const apunta=(tipo,t,d='',x={})=>{E.act.unshift({t:Date.now(),tipo,txt:t,d,...x});if(E.act.length>600)E.act.length=600};

/* ───── Eventos del conector ───── */
const ponTotal=n=>{if(Number.isInteger(n)&&n>=0){E.total=n;E.totalT=Date.now()}};
const alEstado=e=>{ponTotal(e.cuentas);pintar()};
function alDirecto(e){const S=E.sala,vuelve=S.cortado;S.t=Date.now();S.ver=(S.ver||0)+1;
 if(!e.disponible){if(S.ok!==false)apunta('sistema','El servidor multijugador dejó de informar','Los jugadores en sala no se conocen hasta que vuelva la señal');S.ok=false;S.total=S.salas=null;S.cortado=true;muestra();return pintar()}
 const m=new Map();for(const j of Array.isArray(e.jugadores)?e.jugadores:[]){const k=j.uid??j.pid;if(k==null||m.has(k))continue;const s=j.salas;m.set(k,{uid:j.uid==null?null:String(j.uid),pid:j.pid==null?null:String(j.pid),nombre:String(j.nombre||j.name||j.pid||j.uid),desde:aMs(j.desde),salas:Array.isArray(s)?s.map(z=>String(esObj(z)?z.id??z.sala??'':z)).filter(Boolean):esTxt(s)&&!esNum(s)?[s]:[],nSalas:Array.isArray(s)?s.length:esNum(s)?+s:null})}
 const antes=new Map(S.jug.map(j=>[j.uid??j.pid,j]));
 if(S.visto){let n=0;for(const[k,j]of m)if(!antes.has(k)){n++;apunta('entra',`${j.nombre} entró en una sala`,vuelve?'Detectado al recuperar la conexión':j.pid||'',{uid:j.uid})}for(const[k,j]of antes)if(!m.has(k)){n++;apunta('sale',`${j.nombre} salió de su sala`,vuelve?'Detectado al recuperar la conexión':j.desde?`Estuvo ${dura(Date.now()-j.desde)}`:j.pid||'',{uid:j.uid})}if(n)T3D.pulso=performance.now()}
 if(S.ok===false)apunta('sistema','El servidor multijugador vuelve a informar');
 S.ok=true;S.cortado=false;S.visto=true;S.jug=[...m.values()];S.total=Number.isInteger(e.total)?e.total:S.jug.length;
 const s=e.salas,ids=new Set(S.jug.flatMap(j=>j.salas));S.salas=Number.isInteger(s)?s:Array.isArray(s)?s.length:esObj(s)?Object.keys(s).length:ids.size||(S.jug.length?null:0);muestra();pintar()}
function alCambiarCuenta(e){const n=e.uid==null?null:String(e.uid),nueva=Number.isInteger(e.cuentas)&&E.total!=null&&e.cuentas>E.total;ponTotal(e.cuentas);
 const c=n&&E.cta.l.find(x=>x.uid===n);if(nueva)apunta('cuenta','Se registró una cuenta nueva',`${num(e.cuentas)} cuentas en total`,{uid:n});else if(n)apunta('guardado',`${c?c.nombre:'Un jugador'} actualizó su guardado`,c?.pid||n,{uid:n});
 T3D.pulso=performance.now();releer();if(n&&E.ficha?.uid===n)releerFicha();pintar()}
function alConexion(e){if(e==='sesion-finalizada')return terminar('Tu sesión ha terminado: caducó o se abrió en otro equipo. Vuelve a entrar.');
 if(e==='conectado'){const vuelve=CON.api==='re'||CON.api==='off';CON.api='ok';CON.corte=0;CON.local=false;if(vuelve){apunta('sistema','Conexión recuperada');aviso('Conexión recuperada. Datos actualizados.');leerCuentas();if(E.ficha)leerFicha(E.ficha.uid)}}
 else if(e==='reconectando'){CON.local=false;if(!CON.corte){CON.corte=Date.now();apunta('sistema','Se perdió la conexión con el servidor','Los datos en directo quedan en pausa');E.sala.cortado=true}if(CON.api!=='off')CON.api='re'}
 muestra();pintar()}
/* Muestras reales para la gráfica: un hueco cuando no se sabe. */
function muestra(){const l=E.serie,t=Date.now(),n=enSalaN(),s=salasN(),u=l.at(-1);if(u&&u.n===n&&u.s===s&&t-u.t<9500)return;l.push({t,n,s});if(l.length>400)l.shift()}

/* ───── Consultas ───── */
let nCta=0,nFi=0,_rc=null,_rf=null;
const POR=100;
async function leerCuentas(o={}){if(!sesion)return;const C=E.cta,g=gen,k=++nCta,q=o.q??C.q,desde=o.desde??C.desde;C.est=C.t?'re':'cargando';if(o.ya)pintar();
 try{const r=await sesion.cuentas(q,desde);if(g!==gen||k!==nCta)return;const l=Array.isArray(r)?r:r?.jugadores;if(!Array.isArray(l))throw Error('Respuesta sin lista de jugadores');
  Object.assign(C,{l:l.map(deCuenta),q,desde,sig:r.siguiente??null,est:'ok',err:'',t:Date.now()});if(o.pila)C.pila=o.pila;CON.datos='ok';if(!q&&Number.isInteger(r.total))ponTotal(r.total)}
 catch(e){if(g!==gen||k!==nCta)return;C.est='mal';C.err=porque(e);CON.datos='off'}pintar()}
const releer=()=>{if(!_rc)_rc=setTimeout(()=>{_rc=null;leerCuentas()},Math.max(400,2500-(Date.now()-E.cta.t)))}; // varias escrituras seguidas, una sola lectura
async function leerFicha(uid){if(!sesion||uid==null)return;const g=gen,k=++nFi;if(E.ficha?.uid!==uid)E.ficha={uid,est:'cargando',d:null,t:0,err:''};
 try{const d=await sesion.ficha(uid);if(g!==gen||k!==nFi)return;E.ficha={uid,est:'ok',d,c:{...deCuenta(d),uid},w:saldos(d),inv:inventario(d),t:Date.now(),err:''};CON.datos='ok'}
 catch(e){if(g!==gen||k!==nFi)return;Object.assign(E.ficha,{est:'mal',err:e.status===404?'El servidor no encuentra esta cuenta.':porque(e)})}pintar()}
const releerFicha=()=>{if(!_rf)_rf=setTimeout(()=>{_rf=null;if(E.ficha)leerFicha(E.ficha.uid)},700)};
const porque=e=>e?.status===429?'Demasiadas consultas seguidas. Espera un minuto.':e?.status>=500?`El servidor no está disponible (HTTP ${e.status}).`:e?.status?`El servidor rechazó la consulta (HTTP ${e.status}).`:e?.name==='TimeoutError'?'El servidor tardó demasiado en responder.':'No se pudo leer del servidor.';
/* Comprobación periódica de las salas, por si se perdiera algún evento. */
async function repasoSalas(){if(!sesion||CON.api!=='ok')return;const g=gen,v=E.sala.ver;try{const r=await sesion.enSala();if(g!==gen||v!==E.sala.ver||CON.api!=='ok')return;const l=Array.isArray(r)?r:r?.jugadores;if(!Array.isArray(l))return;const d=typeof r.relay==='boolean'?r.relay:E.sala.ok;if(d==null)return;alDirecto({disponible:d,total:r.enLinea,salas:r.salas??E.sala.salas,jugadores:l})}catch{}}
/* Resumen: total inicial si el primer evento tarda en llegar. */
async function leerResumen(){const g=gen;try{const r=await sesion.resumen();if(g!==gen)return;if(E.total==null)ponTotal(r.cuentas);if(E.sala.ok==null&&typeof r.relay==='boolean')alDirecto({disponible:r.relay,total:r.enLinea,salas:r.salas,jugadores:r.jugadores});pintar()}catch{}}
/* Recorre todas las páginas para los resúmenes de Analítica y Emparejamiento. Solo a petición. */
async function analizar(){if(!sesion||E.anal?.va)return;const g=gen,A=E.anal={va:true,n:0,l:[],t:0,err:''};pintar();
 try{let d=0;for(let i=0;i<200;i++){const r=await sesion.cuentas('',d);if(g!==gen)return;const l=Array.isArray(r)?r:r.jugadores;A.l.push(...l.map(deCuenta));A.n=A.l.length;pintar();const s=r.siguiente;if(s==null||s===d||!l.length)break;d=s;if(i===199)A.err='Se analizaron las primeras 20.000 cuentas.'}
  A.l=[...new Map(A.l.map(c=>[c.uid??c.pid,c])).values()];A.n=A.l.length;A.t=Date.now()}catch(e){if(g!==gen)return;A.err=porque(e)+' El resultado está incompleto.';A.t=Date.now()}A.va=false;pintar()}

/* ───── Acceso ───── */
const OJO_A='M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',OJO_C=OJO_A+'M4 20L20 4';
let _sonda=null;
/* Sin sesión, el servidor debe contestar 401 en JSON: basta para saber que la API está en marcha. */
async function sondear(){clearTimeout(_sonda);const p=$('#pEst');if(!p||sesion)return;const pon=(e,t)=>{const x=$('#pEst');if(x)x.innerHTML=`<i class="pto ${E4[e][1]}"></i>${t}`};if(!navigator.onLine){pon('off','Este equipo no tiene conexión a internet');return void(_sonda=setTimeout(sondear,15000))}
 pon('nd','Comprobando el servidor…');let ok=false;try{const r=await fetch(URL_OJO+'/',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:'{"op":"estado"}',signal:AbortSignal.timeout(10000)});ok=[401,429].includes(r.status)&&!!r.headers.get('content-type')?.includes('application/json');await r.body?.cancel()}catch{}
 if(sesion)return;pon(ok?'ok':'off',ok?'Servidor en línea':[URL_OJO,'https://ojo-de-dios.netlify.app'].includes(location.origin)?'El servidor no responde. Se volverá a probar.':'El panel solo funciona publicado en su dirección oficial.');if(!ok)_sonda=setTimeout(sondear,30000)}
function puerta(msg=''){let p=$('#puerta');if(!p){p=document.createElement('div');p.id='puerta';document.body.append(p)}$('#app').inert=true;
 p.innerHTML=`<form class="modal" id="entrada"><header><div class="sello"><svg viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M13 2l9.500 5.500v11L13 24l-9.500-5.500v-11z"/><path d="M6.500 13S9 9 13 9s6.500 4 6.500 4-2.500 4-6.500 4-6.500-4-6.500-4z"/><circle cx="13" cy="13" r="1.800" fill="currentColor"/></svg></div><h2>El Ojo de Dios</h2></header><div class="in"><p>Acceso privado de administración.</p>
 <label class="campo" for="usuario"><span>Usuario (vacío si eres el propietario)</span><input class="c" id="usuario" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="24"></label><label class="campo" for="clave"><span>Contraseña del panel</span></label><div class="clave"><input class="c" id="clave" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required aria-describedby="pMal"><button type="button" class="b" id="verClave" aria-label="Mostrar la contraseña" aria-pressed="false" title="Mostrar la contraseña"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${OJO_A}"/></svg></button></div>
 <p class="c-rojo peq" id="pMal" role="alert">${h(msg)}</p><button class="b oro" id="pEntrar">Iniciar sesión</button><div class="f s peq dir"><span id="pEst" role="status"></span></div><p class="peq tenue">Al entrar se cierra la sesión que tuvieras abierta en otro equipo.</p></div></form>`;
 const f=$('#entrada'),c=$('#clave'),v=$('#verClave'),ver=on=>{c.type=on?'text':'password';v.setAttribute('aria-pressed',on);const t=on?'Ocultar la contraseña':'Mostrar la contraseña';v.title=t;v.setAttribute('aria-label',t);$('path',v).setAttribute('d',on?OJO_C:OJO_A)};
 v.onclick=()=>{ver(c.type==='password');c.focus()};c.focus();sondear();
 f.onsubmit=async e=>{e.preventDefault();e.stopPropagation();const b=$('#pEntrar'),m=$('#pMal');if(b.disabled)return;const clave=c.value;if(!clave)return;c.value='';ver(false);b.disabled=true;b.textContent='Entrando…';m.textContent='';const g=++gen;
  try{const de=fn=>x=>{if(g===gen)fn(x)};const s=await conectarPanel({url:URL_OJO,clave,alEstado:de(alEstado),alDirecto:de(alDirecto),alCambiarCuenta:de(alCambiarCuenta),alConexion:de(alConexion)});
   if(g!==gen){s.cerrar().catch(()=>{});return}abrir(s)}
  catch(x){if(g!==gen)return;b.disabled=false;b.textContent='Iniciar sesión';m.textContent=x.status===401?'Usuario o contraseña incorrectos.':x.status===429?'Demasiados intentos. Espera un minuto y vuelve a probar.':x.status>=500?'El servidor no está disponible en este momento.':x.name==='TimeoutError'?'El servidor tardó demasiado en responder.':/Caddy/.test(x.message)?'La dirección responde, pero no como la API del panel. Revisa Caddy.':'No se pudo conectar con el panel.';c.focus();sondear()}}}
function abrir(s){clearTimeout(_sonda);sesion=s;const a=Date.now(),q=aMs(s.caduca),r=q?q-a:0;/* si los relojes no coinciden manda la duración conocida */E.ses={ini:a,fin:a+(r>0&&r<=DURA+6e4?r:DURA)};
 E.act.push({t:a,tipo:'sesion',txt:'Iniciaste sesión en el panel',d:'Las demás sesiones quedan cerradas'});$('#puerta')?.remove();$('#app').inert=false;refrescar();leerCuentas();leerResumen()}
/* Borra de la memoria y de la pantalla todo lo que vino del servidor. */
function limpiar(){clearTimeout(_rc);clearTimeout(_rf);clearTimeout(_pt);clearTimeout(_pl);clearTimeout(_db);_rc=_rf=_pt=_pl=null;nCta++;nFi++;E=crearEstado();for(const k in SALAS)delete SALAS[k];if(M3){M3.soltar();M3=null}Object.assign(CON,{api:'nd',datos:'nd',corte:0});Object.assign(U,{jug:null,jf:'',jo:'todos',jr:'',jn:'',js:'',ps:null,pp:null,sala:null,cur:null,rep:false,baja:null,lq:'',la:0,jt:'eco'});_foco=_al=null;cerrar();cerrarCajon();pista();olvidar3D();for(const s of['#cajon','#avisos','#pista','#lado','#barra','#franja','#vista'])$(s).innerHTML='';document.title='El Ojo de Dios'}
function terminar(msg=''){gen++;const s=sesion;sesion=null;limpiar();puerta(msg);return s}
CON.salir=async(msg='Sesión cerrada. Ya puedes entrar con otra cuenta.')=>{const s=terminar(msg);try{await s?.cerrar()}catch{}};

/* ───── Reloj ───── */
const dura=ms=>{const s=Math.max(0,ms/1000|0),H=s/3600|0;return(H?H+' h ':'')+dos(s%3600/60|0)+' min '+dos(s%60)+' s'};
let _tic=0;
setInterval(()=>{if(!sesion)return;_tic++;const q=E.ses.fin-Date.now();if(q<=0)return CON.salir('La sesión llegó a su máximo de 12 horas. Vuelve a entrar.');if(q<=12e4&&!E.ses.av){E.ses.av=1;aviso('La sesión caduca en menos de 2 minutos.','oro')}
 if(CON.corte&&CON.api==='re'&&Date.now()-CON.corte>20000){CON.api='off';pintar()}
 if(_tic%10===0)muestra();if(_tic%60===0)repasoSalas();if(_tic%15===0&&CON.datos==='off'&&CON.api==='ok')leerCuentas();
 $$('[data-desde]').forEach(e=>e.textContent=dura(Date.now()-e.dataset.desde));$$('[data-queda]').forEach(e=>e.textContent=reloj(q/1000));VISTAS[ruta()]?.seg?.(_tic)},1000);
/* El navegador avisa del corte antes que el canal de eventos. Si al volver el canal seguía vivo, basta con comprobarlo. */
addEventListener('offline',()=>{if(sesion&&CON.api==='ok'){alConexion('reconectando');CON.local=true}});
addEventListener('online',async()=>{if(!sesion){sondear();return}if(!CON.local)return;const g=gen;try{await sesion.resumen();if(g===gen&&CON.local)alConexion('conectado')}catch{}});
addEventListener('pagehide',()=>{if(sesion){gen++;const s=sesion;sesion=null;s.cerrar().catch(()=>{})}});
addEventListener('pageshow',e=>{if(e.persisted&&!sesion)terminar()});
