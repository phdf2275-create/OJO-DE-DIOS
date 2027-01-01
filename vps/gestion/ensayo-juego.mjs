// Ensayo aislado del juego visto desde el panel: configuración en vivo, saldos, artículos, sanciones, premios, partidas y salas.
// Levanta su propia API y su propio servidor de salas con una base temporal, y hace de juego y de panel a la vez.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as pausa} from 'node:timers/promises';
import {configurar} from '../HDF-SERVER/ojo.mjs';
import {WebSocket} from '../HDF-SERVER/node_modules/ws/wrapper.mjs';

const raiz=path.dirname(path.dirname(fileURLToPath(import.meta.url))),temp=fs.mkdtempSync(path.join(os.tmpdir(),'hdf-juego-')),ok=t=>console.log('OK  '+t);
const libre=()=>new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
const hasta=async(f,que)=>{for(let i=0;i<120;i++){const v=await f();if(v)return v;await pausa(100);}throw Error('Tiempo agotado: '+que);};
const clave=randomBytes(24).toString('base64url');let api,relay,registro='';const abiertos=[];
try{
  const puerto=await libre(),pWs=await libre(),url='http://127.0.0.1:'+puerto,priv=path.join(temp,'privado'),datos=path.join(temp,'datos');
  fs.mkdirSync(path.join(priv,'logs'),{recursive:true});fs.mkdirSync(datos);
  fs.writeFileSync(path.join(priv,'ojo-firma.pem'),generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'}));
  fs.writeFileSync(path.join(priv,'ojo-acceso.json'),JSON.stringify({...await configurar(clave),ensayo:true,local:url}));
  const lanzar=(f,env)=>{const p=spawn(process.execPath,[path.join(raiz,'HDF-SERVER',f)],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],env:{...process.env,NODE_OPTIONS:'',...env}});for(const s of [p.stdout,p.stderr])s.on('data',d=>registro+=d);return p;};
  api=lanzar('api.mjs',{PUERTO:String(puerto),ANFITRION:'127.0.0.1',DATOS:datos,CABECERA_IP:'x-forwarded-for',ORIGENES:'http://tauri.localhost',OJO_CONFIG:path.join(priv,'ojo-acceso.json')});
  relay=lanzar('multiplayer.mjs',{MP_PUERTO:String(pWs),MP_DRENAJE:'300'});
  // Mismo filtro que el supervisor de la VPS: lo que él no deja pasar no llega, y aquí tampoco.
  const [,deApi,deSalas]=/permitidos=j\.name==='api'\?(\[[^\]]*\]):(\[[^\]]*\])/.exec(fs.readFileSync(path.join(raiz,'gestion','supervisor.mjs'),'utf8')).map((x,i)=>i?JSON.parse(x.replaceAll("'",'"')):x);
  api.on('message',m=>deApi.includes(m?.ojo)&&relay.connected&&relay.send(m));relay.on('message',m=>deSalas.includes(m?.ojo)&&api.connected&&api.send(m));
  await hasta(()=>fetch(url+'/health').then(r=>r.ok,()=>false),'API. '+registro);

  const cab=(token,ip='10.0.0.1')=>({'Content-Type':'application/json','x-forwarded-for':ip,...(token?{Authorization:'Bearer '+token}:{})});
  const op=async(token,b)=>{const r=await fetch(url,{method:'POST',headers:cab(token),body:JSON.stringify(b)});return {s:r.status,...await r.json()};};
  const bien=async(token,b)=>{const r=await op(token,b);assert.equal(r.s,200,b.op+': '+r.reason);return r.datos;};
  const J=async(token,ruta,b,metodo='POST',extra={})=>{const r=await fetch(url+ruta,{method:metodo,headers:{...cab(token,'10.9.0.1'),...extra},body:b===undefined?undefined:JSON.stringify(b)});return {s:r.status,...await r.json()};};
  // El regalo de bienvenida se comprueba aparte
  const mio=async c=>{const r=await J(c.token,'/v1/live/me',{});if(r.grants)r.grants=r.grants.filter(g=>g.title!=='Bienvenido a la Temporada 0');return r;};
  const yo=(await op(null,{op:'entrar',clave})).token,frase='una frase larga de prueba 42';

  /* --- acceso de las personas del equipo --- */
  await bien(yo,{op:'admin-crear',usuario:'ayuda',rol:'admin',clave:'  '+frase+'\u200b '});await bien(yo,{op:'admin-crear',usuario:'otra',rol:'admin',clave:frase});await bien(yo,{op:'admin-crear',usuario:'mira',rol:'viewer',clave:frase});
  const ad=(await op(null,{op:'entrar',usuario:'ayuda',clave:frase})).token,ad2=(await op(null,{op:'entrar',usuario:' Otra ',clave:frase+' \n'})).token,mi=(await op(null,{op:'entrar',usuario:'mira',clave:frase})).token;assert.ok(ad&&ad2&&mi);
  assert.equal((await bien(yo,{op:'admin-probar',usuario:'ayuda',clave:frase})).bien,true);assert.equal((await bien(yo,{op:'admin-probar',usuario:'ayuda',clave:frase+'x'})).bien,false);
  assert.equal((await op(null,{op:'entrar',usuario:'nadie',clave:frase})).s,401);assert.equal((await op(null,{op:'entrar',usuario:'mira',clave:'no es esta clave larga'})).s,401);
  const aud=JSON.stringify(await bien(yo,{op:'auditoria',buscar:'acceso-fallido'}));assert.ok(aud.includes('Ese usuario no existe')&&aud.includes('La contraseña no coincide')&&!aud.includes('nadie')&&!aud.includes('no es esta'));
  ok('Una persona creada en el panel entra con su usuario y contraseña, aunque se copien con espacios. Auditoría dice por qué falla un acceso.');
  await bien(yo,{op:'admin-crear',usuario:'jefe2',rol:'super_admin',clave:frase});const j2=(await op(null,{op:'entrar',usuario:'jefe2',clave:frase})).token;
  await bien(j2,{op:'vps-guardar',servidor:'127.0.0.1',puerto:1,protocolo:'ssh',usuario_vps:'x',secreto:'y'});const mcp=(await bien(j2,{op:'mcp-crear',nombre:'suya',permisos:['lectura']})).clave;
  const conMcp=()=>fetch(url+'/v1/mcp',{method:'POST',headers:cab(mcp),body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}).then(r=>r.status);assert.equal(await conMcp(),200);
  assert.equal((await op(j2,{op:'admin-eliminar',usuario:'jefe2'})).s,400);assert.equal((await op(j2,{op:'admin-eliminar',usuario:'propietario'})).s,400);assert.equal((await op(yo,{op:'admin-eliminar'})).s,400);assert.equal((await op(ad,{op:'admin-eliminar',usuario:'mira'})).s,403);
  assert.equal((await bien(yo,{op:'admin-eliminar',usuario:'jefe2'})).claves,1);assert.equal((await op(j2,{op:'yo'})).s,401);assert.equal((await op(null,{op:'entrar',usuario:'jefe2',clave:frase})).s,401);assert.equal(await conMcp(),401);assert.equal((await op(yo,{op:'admin-eliminar',usuario:'jefe2'})).s,404);
  const eq=await bien(yo,{op:'admins'});assert.ok(!eq.lista.some(x=>x.usuario==='jefe2')&&!eq.vps.includes('jefe2')&&eq.lista.some(x=>x.usuario==='mira'));assert.ok(JSON.stringify(await bien(yo,{op:'auditoria',buscar:'admin-eliminar'})).includes('jefe2'));
  await bien(yo,{op:'admin-crear',usuario:'jefe2',rol:'viewer',clave:frase});assert.equal((await op(j2,{op:'yo'})).s,401);assert.equal((await (await fetch(url,{method:'POST',headers:cab(null,'10.0.0.7'),body:JSON.stringify({op:'entrar',usuario:'jefe2',clave:frase})})).json()).rol,'viewer');await bien(yo,{op:'admin-eliminar',usuario:'jefe2'});
  ok('Eliminar a una persona: sale al momento, no puede volver a entrar y pierde sus claves. Nadie se elimina a sí mismo ni al propietario.');

  /* --- cuentas de juego --- */
  const pass=randomBytes(12).toString('hex'),alta=async n=>{const r=await J(null,'/v1/auth/register',{email:n.toLowerCase()+'@example.com',name:n,password:pass});assert.ok(r.s<300,JSON.stringify(r));return r;};
  const crear=async n=>{const r=await alta(n),token=r.token??r.session?.token,uid=r.uid??r.id??r.account?.id??r.session?.accountId;return {n,token,uid,r};};
  const A=await crear('Ana'),B=await crear('Beto');assert.ok(A.token&&A.uid,JSON.stringify(Object.keys(A.r)));
  const fila=async n=>(await bien(yo,{op:'jugadores',buscar:n})).jugadores[0];A.pid=(await fila('Ana')).pid??(await fila('Ana')).id_publico;B.pid=(await fila('Beto')).pid;assert.ok(A.pid);
  const doc=(c,rev,data,matches=[])=>{const t=Date.now(),s=d=>({updatedAt:t,data:d});return {schema:1,accountId:c.uid,rev,updatedAt:t,profile:s(data),stats:s({}),matches:s(matches),social:s({}),progress:s({}),settings:s({}),ui:s({}),extra:s({})};};
  const guardar=async(c,rev,data,matches)=>{const r=await fetch(`${url}/v1/accounts/${c.uid}`,{method:'PUT',headers:{...cab(c.token,'10.9.0.1'),...(rev>1?{'If-Match':String(rev-1)}:{})},body:JSON.stringify(doc(c,rev,data,matches))});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return v;};
  const base={wallet:{coins:100,gold:500},inventory:{weapons:['w21'],themes:['tactico'],cosmetics:{emotes:[],deathFx:[]}}};
  await guardar(A,1,base);await guardar(B,1,base);

  /* --- configuración en vivo: activar y desactivar --- */
  let L=await J(null,'/v1/live',undefined,'GET');const rev0=L.rev;
  const eventos=[],sse=await fetch(url+'/v1/vivo',{headers:cab(null,'10.9.0.2')}),lector=sse.body.getReader();abiertos.push(()=>lector.cancel());(async()=>{const d=new TextDecoder();for(;;){const x=await lector.read();if(x.done)return;eventos.push(d.decode(x.value));}})().catch(()=>{});
  for(const k of ['w:w4','e:saludo','x:rayos','s:oro','t:samurai','f:rojo','m:mira'])await bien(ad,{op:'config-publicar',cambios:{items:{[k]:{activo:false}}}});
  L=await J(null,'/v1/live',undefined,'GET');assert.equal(L.rev,rev0+7);assert.equal(L.cfg.items['e:saludo'].activo,false);await hasta(()=>eventos.join('').includes('"tipo":"live"'),'aviso en directo');
  await bien(ad,{op:'config-publicar',cambios:{items:{'w:w4':{activo:null,precio:900}},corte:{tienda:true}}});L=await J(null,'/v1/live',undefined,'GET');assert.deepEqual(L.cfg.items['w:w4'],{precio:900});
  for(const m of [{items:{'w:w21':{activo:false}}},{items:{'zz':{}}},{nada:1},{items:{'w:w4':{precio:-1}}},{eventos:[{id:1,ini:5,fin:2,tipo:'XP',nombre:'x'}]}])assert.equal((await op(ad,{op:'config-publicar',cambios:m})).s,400,JSON.stringify(m));
  assert.equal((await op(mi,{op:'config-publicar',cambios:{corte:{tienda:false}}})).s,403);
  await bien(ad,{op:'config-volver',rev:rev0});assert.deepEqual((await J(null,'/v1/live',undefined,'GET')).cfg,{});
  const previa=await fetch(url+'/v1/live/me',{method:'OPTIONS',headers:{Origin:'http://tauri.localhost','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}});assert.ok(previa.ok&&/authorization/i.test(previa.headers.get('access-control-allow-headers')));
  ok('Armas, skins, emotes, efectos, trajes, pinturas y piezas se activan y desactivan, y el juego recibe el aviso al momento. Se puede volver atrás.');

  /* --- saldos, artículos y libro --- */
  assert.equal((await op(ad,{op:'saldo',uid:A.uid,diamantes:10,motivo:'no'})).s,400);assert.equal((await op(mi,{op:'saldo',uid:A.uid,diamantes:10,motivo:'prueba'})).s,403);
  assert.equal((await bien(ad,{op:'saldo',uid:A.uid,diamantes:50,oro:-9999,motivo:'prueba de saldo'})).aprobacion,false);await bien(ad,{op:'conceder',uid:A.uid,articulo:'w:w4',motivo:'prueba de arma'});assert.equal((await op(ad,{op:'retirar',uid:A.uid,articulo:'w:w21',motivo:'prueba'})).s,400);
  let me=await mio(A);assert.deepEqual(me.grants.map(g=>[g.kind,g.coins,g.gold,g.add]),[['orden',50,-9999,null],['orden',0,0,'w:w4']]);
  const con=(p,x)=>({...structuredClone(p),...x});let pa=con(base,{wallet:{coins:150,gold:0},ojo:me.grants.map(g=>g.id)});pa.inventory.weapons.push('w4');await guardar(A,2,pa);
  assert.equal((await mio(A)).grants.length,0);
  pa=structuredClone(pa);pa.wallet.coins=50;pa.inventory.cosmetics.emotes.push('saludo');await guardar(A,3,pa,[{ts:Date.now()-1000,wid:'w4',win:true}]);
  let X=await bien(ad,{op:'expediente',uid:A.uid});assert.ok(X.articulos.includes('w:w4')&&X.articulos.includes('e:saludo'));assert.deepEqual(X.movimientos.map(m=>[m.tipo,m.diamantes,m.oro,m.objetos]),[['compra',-100,0,['e:saludo']],['envio',50,-500,['w:w4']]]);assert.ok(X.envios.filter(e=>e.titulo!=='Bienvenido a la Temporada 0').every(e=>e.estado==='entregado')&&X.conectado);
  await bien(ad,{op:'movimiento',id:X.movimientos[0].id,deshacer:true,motivo:'compra por error'});assert.equal((await op(ad,{op:'movimiento',id:X.movimientos[0].id,deshacer:true,motivo:'otra vez'})).s,409);
  me=await mio(A);assert.deepEqual(me.grants.map(g=>[g.coins,g.del]),[[100,null],[0,'e:saludo']]);
  assert.equal((await bien(ad,{op:'saldo',uid:B.uid,diamantes:4000,motivo:'primer ajuste'})).aprobacion,false);assert.equal((await bien(ad,{op:'saldo',uid:B.uid,diamantes:4000,motivo:'segundo ajuste'})).aprobacion,true);
  const sol=(await bien(ad,{op:'solicitudes'}))[0];assert.equal((await op(ad,{op:'solicitud-decidir',id:sol.id,aprobar:true})).s,403);await bien(ad2,{op:'solicitud-decidir',id:sol.id,aprobar:true});assert.equal((await bien(ad,{op:'solicitudes'})).length,0);
  assert.equal((await mio(B)).grants.reduce((n,g)=>n+g.coins,0),8000);
  const v=(await bien(ad,{op:'expediente',uid:A.uid})).versiones;assert.ok(v.length>=1);await bien(ad,{op:'restaurar',uid:A.uid,rev:v.at(-1).rev,motivo:'prueba de vuelta'});assert.equal((await bien(ad,{op:'jugador',uid:A.uid})).rev,4);
  ok('Saldos y artículos llegan una sola vez y quedan en el libro. Pasar de 5.000 Diamantes al día pide otra firma. Un guardado se puede restaurar.');

  /* --- premios, códigos y reportes --- */
  const env=await bien(ad,{op:'enviar',grupo:'todos',titulo:'Gracias',oro:10,articulo:'e:saludo',dias:7,motivo:'fin de semana'});assert.equal(env.cuentas,2);let lt=(await bien(ad,{op:'envios'})).lotes[0];assert.equal(lt.pendientes,2);
  await bien(ad,{op:'envio-retirar',lote:lt.lote,motivo:'me equivoqué'});assert.equal((await bien(ad,{op:'envios'})).lotes[0].pendientes,0);
  await bien(ad,{op:'codigo',codigo:'verano-1',diamantes:5,oro:0,usos:1,dias:3});assert.equal((await J(A.token,'/v1/codes',{code:'VERANO-1'})).coins,5);assert.equal((await J(A.token,'/v1/codes',{code:'verano-1'})).s,409);assert.equal((await J(B.token,'/v1/codes',{code:'verano-1'})).s,409);assert.equal((await J(B.token,'/v1/codes',{code:'nada-1'})).s,404);
  assert.equal((await J(A.token,'/v1/report',{pid:B.pid,reason:'<b>Trampas</b>'})).ok,true);assert.equal((await J(A.token,'/v1/report',{pid:B.pid,reason:'otra'})).s,400);assert.equal((await bien(mi,{op:'reportes'})).abiertos[0].contra.nombre,'Beto');
  ok('Premios a grupos o a un jugador, códigos con usos contados y reportes de jugadores.');

  /* --- partidas en curso --- */
  const cuadro=t=>[t,0,0,-1,0,0,0,[[1,2,0,0,100,50,1,-1]]],meta={map:'Estación 07',slug:'estacion',fmt:'2v2',actors:[{n:'Ana<script>',s:0,h:1,w:'w21'}],name:'mentira'};
  let T=await J(A.token,'/v1/live/match',{id:'partida0001',meta,frames:[cuadro(1),cuadro(2)],kills:[{t:1,k:0,v:1}],last:{t:2,score:[1,0],aim:{shots:60,hits:55,heads:40,reac:[90,95,100,80],vmax:5}}});assert.deepEqual([T.watch,T.need],[false,false]);
  assert.equal((await J(B.token,'/v1/live/match',{id:'partida0001'})).s,403);const PL=(await bien(mi,{op:'partidas'})).partidas;assert.equal(PL.length,1);assert.equal(PL[0].meta.name,'Ana');assert.ok(!JSON.stringify(PL).includes('<'));
  const vp=await bien(mi,{op:'partida',id:'partida0001'});assert.equal(vp.cuadros.length,2);assert.equal((await bien(mi,{op:'partida',id:'partida0001',desde:vp.sig})).cuadros.length,0);
  assert.equal((await op(mi,{op:'partida-orden',id:'partida0001',hacer:{k:'curar',i:0}})).s,403);assert.equal((await op(ad,{op:'partida-orden',id:'partida0001',hacer:{k:'romper'}})).s,400);await bien(ad,{op:'partida-orden',id:'partida0001',hacer:{k:'anuncio',txt:'Hola'}});
  T=await J(A.token,'/v1/live/match',{id:'partida0001',frames:[cuadro(3)]});assert.ok(T.watch);assert.deepEqual(T.orders,[{n:1,do:{k:'anuncio',txt:'Hola'}}]);assert.equal((await J(A.token,'/v1/live/match',{id:'partida0001',ack:1})).orders.length,0);
  await J(A.token,'/v1/live/match',{id:'partida0001',end:true});assert.equal((await bien(mi,{op:'partidas'})).partidas.length,0);assert.ok((await bien(mi,{op:'reportes'})).sospechas.some(s=>s.nombre==='Ana'&&s.riesgo>=75));
  for(const c of [A,B])await J(c.token,'/v1/live/match',{id:'enlinea'+c.n+'1',meta:{...meta,online:'sala1',yo:c===A?0:1}});const on=(await bien(mi,{op:'partidas'})).partidas;assert.equal(on.length,1);assert.equal(on[0].jugadores.length,2);
  ok('Partidas en directo: posición, bajas y marcador, órdenes que llegan una vez e indicios de trampa. Una partida en línea se ve una sola vez.');

  /* --- salas multijugador --- */
  const codigo='WSR-A1B2',sala='bsr-'+codigo,abrir=async(room,c)=>{const w=new WebSocket('ws://127.0.0.1:'+pWs),x={w,m:[],cierre:0};abiertos.push(()=>w.terminate());w.on('message',d=>x.m.push(JSON.parse(d)));w.on('close',k=>x.cierre=k);await new Promise((r,no)=>{w.once('open',r);w.once('error',no);});w.on('error',()=>{});const t=c?await J(c.token,`/v1/accounts/${c.uid}/ticket`,{}):null;if(c)assert.ok(t.ticket,JSON.stringify(t));w.send(JSON.stringify({type:'join',room,...(t?{ticket:t.ticket}:{})}));await hasta(()=>x.m.some(m=>m.type==='joined')||x.cierre,'entrar en la sala');return x;};
  const anf=await abrir('bsr-salas-v1'),a=await abrir(sala,A),b=await abrir(sala,B),ficha={id:'a'.repeat(16),name:'La <b>sala',format:'2v2',map:'Estación 07',max:4,privacy:'codigo',count:2,round:0,players:[{pid:A.pid,name:'Ana'},{pid:B.pid,name:'Beto'}],rules:{limite:10}};
  const lee=await abrir('bsr-salas-v1'),anuncia=()=>anf.w.send(JSON.stringify({type:'sala',h:1,room:ficha}));anuncia();await hasta(()=>lee.m.some(m=>m.type==='sala'&&m.room?.id===ficha.id&&m.room.players.length===2),'la lista de salas llega entera a los demás jugadores');
  lee.w.send('{"type":"lista?"}');await hasta(()=>anf.m.some(m=>m.type==='lista?'&&m.from),'quien busca puede pedir la lista');assert.equal(lee.cierre,0);
  const S=await hasta(async()=>{const l=(await bien(mi,{op:'partidas'})).salas;return l.length&&l[0];},'ficha de la sala');assert.equal(S.name,'La bsala');assert.equal(S.anfitrion,A.uid);assert.ok(!JSON.stringify([S,await bien(yo,{op:'salas'})]).includes(codigo));
  assert.equal((await op(mi,{op:'sala-orden',sala:S.sala,hacer:'cerrar'})).s,403);await bien(ad,{op:'sala-orden',sala:S.sala,hacer:'anuncio',texto:'Mantenimiento pronto'});await hasta(()=>b.m.some(m=>m.type==='admin'&&m.do.txt==='Mantenimiento pronto'),'anuncio en la sala');
  a.w.send(JSON.stringify({type:'admin',do:{k:'cerrar'}}));await hasta(()=>a.cierre===1008,'un jugador no puede hacerse pasar por el panel');
  const a2=await abrir(sala,A);await bien(ad,{op:'sala-orden',sala:S.sala,hacer:'expulsar',uid:B.uid});await hasta(()=>b.cierre===1008,'expulsión');assert.equal((await abrir(sala,B)).cierre,1008);
  await hasta(async()=>(await bien(yo,{op:'salas'})).jugadores.some(j=>j.uid===A.uid),'vuelta del anfitrión');await bien(ad,{op:'sala-orden',sala:S.sala,hacer:'cerrar'});await hasta(()=>a2.cierre===1008,'cierre de la sala');
  ok('Salas: se ven sin su código. Anunciar, expulsar y cerrar funcionan, y un jugador no puede imitar al panel.');

  /* --- sanciones --- */
  await bien(ad,{op:'sancionar',uid:B.uid,tipo:'silencio',dias:1,motivo:'insultos'});assert.equal((await mio(B)).muted,true);assert.equal((await bien(mi,{op:'reportes'})).abiertos.length,0);
  await bien(ad,{op:'sancionar',uid:B.uid,tipo:'suspension',dias:3,motivo:'trampas claras'});const fuera=await mio(B);assert.deepEqual([fuera.s,fuera.need],[403,'ban']);assert.ok(fuera.reason.includes('trampas claras'));
  assert.equal((await J(null,'/v1/auth/login',{email:'beto@example.com',password:pass})).s,403);await bien(ad,{op:'levantar',uid:B.uid,motivo:'revisado, era un error'});assert.equal((await J(null,'/v1/auth/login',{email:'beto@example.com',password:pass})).s,200);
  await bien(ad,{op:'bloqueo',uid:A.uid,activo:true,motivo:'revisar compras'});assert.equal((await mio(A)).blocked,true);await bien(ad,{op:'nota',uid:A.uid,texto:'Hablar con Ana'});assert.equal((await bien(mi,{op:'expediente',uid:A.uid})).nota,'Hablar con Ana');
  ok('Silenciar, suspender, expulsar y levantar. Una cuenta suspendida no entra ni juega en línea.');

  /* --- resúmenes, cortes y copias --- */
  await bien(ad,{op:'config-publicar',cambios:{corte:{lectura:true}}});assert.equal((await fetch(`${url}/v1/accounts/${A.uid}`,{method:'PUT',headers:cab(A.token,'10.9.0.1'),body:'{}'})).status,503);await bien(ad,{op:'config-publicar',cambios:{corte:null}});
  const ac=await bien(mi,{op:'actividad'}),hoy=ac.dias.at(-1);assert.deepEqual([ac.dias.length,hoy.jugadores,hoy.partidas,hoy.gastado,hoy.altas],[30,2,1,0,2]);assert.deepEqual(ac.armas,[{arma:'w4',usos:1,victorias:1}]);
  assert.equal((await bien(mi,{op:'duenos'}))['w:w21'],2);assert.equal((await bien(mi,{op:'resumen'})).conectados,1);
  const copia=await bien(ad,{op:'copia-crear'});assert.ok(copia.bytes>4096);assert.equal((await bien(mi,{op:'copias'})).filter(c=>c.manual).length,2);assert.equal((await op(mi,{op:'copia-crear'})).s,403);
  ok('Actividad diaria, armas usadas, dueños de cada artículo, guardado en pausa y copias comprobadas.');
  /* --- pestañas, mapas, reglas, apelaciones, bienvenida, economía estricta, aforo y mantenimiento --- */
  const pub=c=>op(ad,{op:'config-publicar',cambios:c}),vivo=async()=>(await J(null,'/v1/live',undefined,'GET')).cfg;
  await bien(ad,{op:'config-publicar',cambios:{secciones:{'tienda':false,'ajustes.sonido':false},mapas:{'arena-palacio':false}}});let V=await vivo();assert.equal(V.secciones.tienda,false);assert.equal(V.mapas['arena-palacio'],false);
  await bien(ad,{op:'config-publicar',cambios:{secciones:{tienda:null}}});V=await vivo();assert.ok(!('tienda' in V.secciones)&&V.secciones['ajustes.sonido']===false);
  for(const m of [{secciones:{'<x>':false}},{secciones:{login:false}},{mapas:{'no-existe':false}},{mapas:{'estacion-07':false,'fortaleza-del-canon':false,'metropolis-en-ruinas':false,'mina-de-cristal':false,'gran-navio':false,'aeropuerto-internacional':false}},{reglas:{sala:64}},{reglas:{accesorios:'x'}},{reglas:{otra:1}},{eco:{tasa:0}}])assert.equal((await pub(m)).s,400,JSON.stringify(m));
  await bien(ad,{op:'config-publicar',cambios:{secciones:null,mapas:null}});ok('Pestañas, secciones y mapas se apagan y encienden; el servidor rechaza lo que dejaría el juego sin entrada o sin mapas.');

  const C=await crear('Celia');C.pid=(await fila('Celia')).pid;const g1=(await J(C.token,'/v1/live/me',{})).grants;assert.deepEqual(g1.map(g=>[g.kind,g.gold,g.coins]),[['buzon',500,0]]);assert.equal((await J(C.token,'/v1/live/me',{})).grants.length,1);
  await guardar(C,1,{...base,wallet:{coins:0,gold:500},ojo:[g1[0].id]});assert.equal((await J(C.token,'/v1/live/me',{})).grants.length,0);ok('Regalo de bienvenida: uno por cuenta, lo entrega el servidor y no se repite.');
  const bus=await J(C.token,'/v1/players?name=be',undefined,'GET');assert.deepEqual(bus.players.map(x=>x.name),['Beto']);assert.ok(!JSON.stringify(bus).includes('@'));assert.equal((await J(null,'/v1/players?name=be',undefined,'GET')).s,401);

  await bien(ad,{op:'sancionar',uid:C.uid,tipo:'suspension',dias:3,motivo:'prueba de apelación'});const cred={email:'celia@example.com',password:pass};assert.equal((await J(null,'/v1/auth/login',cred)).appeal,'posible');
  assert.equal((await J(null,'/v1/auth/appeal',{...cred,password:'otra-clave-larga',text:'No hice nada malo, de verdad'})).s,401);assert.equal((await J(null,'/v1/auth/appeal',{...cred,text:'no'})).s,400);assert.equal((await J(null,'/v1/auth/appeal',{...cred,text:'No hice nada malo, <b>de verdad</b>'})).ok,true);assert.equal((await J(null,'/v1/auth/appeal',{...cred,text:'Otra vez lo mismo de antes'})).s,409);
  const ape=(await bien(mi,{op:'apelaciones'})).lista[0];assert.equal(ape.nombre,'Celia');assert.equal((await op(mi,{op:'apelacion',id:ape.id,aprobar:true,motivo:'revisado'})).s,403);await bien(ad,{op:'apelacion',id:ape.id,aprobar:true,motivo:'revisado a mano'});assert.equal((await J(null,'/v1/auth/login',cred)).s,200);assert.equal((await op(ad,{op:'apelacion',id:ape.id,aprobar:false,motivo:'otra vez'})).s,409);
  ok('Apelaciones: quien está suspendido apela con su correo y contraseña, una vez, y aprobarla levanta la sanción.');

  assert.equal((await op(yo,{op:'discord-guardar',url:'https://example.com/x'})).s,400);assert.equal((await op(ad,{op:'discord-guardar',url:'x'})).s,403);await bien(yo,{op:'discord-guardar',url:'https://discord.com/api/webhooks/123456789012345678/'+'a'.repeat(60),avisa:[]});assert.ok(!JSON.stringify([await bien(yo,{op:'discord'}),await bien(yo,{op:'auditoria'})]).includes('aaaaaaaaaa'));await bien(yo,{op:'discord-revocar'});ok('El webhook de Discord queda cifrado y no vuelve a salir.');

  await bien(ad,{op:'config-publicar',cambios:{reglas:{estricta:true}}});let pc={...base,wallet:{coins:0,gold:500},ojo:[g1[0].id]},rc=1;const sube=async(x,partidas)=>{pc={...structuredClone(pc),...x};await guardar(C,++rc,pc,partidas);return (await J(C.token,'/v1/live/me',{})).grants.filter(g=>g.kind==='orden');};
  assert.equal((await sube({wallet:{coins:0,gold:900}},[{ts:Date.now()-2000,wid:'w21',win:true}])).length,0);                     // una partida ganada
  let co=await sube({wallet:{coins:900000,gold:900}});assert.deepEqual(co.map(g=>g.coins),[-899200]);                              // diamantes inventados: sólo se admite el tope del día
  pc.ojo=[...pc.ojo,...co.map(g=>g.id)];assert.equal((await sube({wallet:{coins:800,gold:900}})).length,0);
  assert.equal((await sube({wallet:{coins:400,gold:900},inventory:{...pc.inventory,weapons:['w21','w1','w2']}})).length,0);          // una pagada y otra de premio
  assert.equal((await sube({armory:{mods:{w21:{opt:{},lv:{mira:3},fin:{}}}},wallet:{coins:400,gold:780}})).length,0);                // dos niveles de pieza: 40 + 80
  co=await sube({wallet:{coins:400,gold:9e6}});assert.ok(co.length===1&&co[0].gold<-8.9e6);
  const D=await crear('Dario');await guardar(D,1,{...base,wallet:{coins:5e5,gold:0}});assert.ok((await J(D.token,'/v1/live/me',{})).grants.some(g=>g.kind==='orden'&&g.coins<=-499000));assert.ok(JSON.stringify(await bien(yo,{op:'auditoria',buscar:'economia-corregida'})).includes(D.uid));
  await bien(ad,{op:'config-publicar',cambios:{reglas:{estricta:null}}});ok('Economía estricta: premios y compras pasan; monedas inventadas y mejoras sin pagar se retiran.');

  const sala2='bsr-WSR-ZZZ9',cs=[];for(let i=0;i<33;i++)cs.push(await abrir(sala2,A));await pausa(300);assert.equal(cs.filter(x=>!x.cierre).length,32);assert.equal(cs[32].cierre,1008);
  cs[0].w.send(JSON.stringify({type:'hola'}));const de=await hasta(()=>cs[1].m.find(m=>m.type==='hola')?.from,'remitente');cs[1].w.send(JSON.stringify({type:'solo',to:de}));await hasta(()=>cs[0].m.some(m=>m.type==='solo'),'mensaje dirigido');await pausa(100);assert.ok(!cs.slice(2).some(x=>x.m.some(m=>m.type==='solo')));
  for(const x of cs.slice(4))x.w.terminate();await bien(ad,{op:'config-publicar',cambios:{reglas:{sala:16}}});await pausa(300);const mas=[];for(let i=0;i<13;i++)mas.push(await abrir(sala2,A));await pausa(200);assert.equal(mas.filter(x=>!x.cierre).length,12);
  await bien(ad,{op:'config-publicar',cambios:{mant:{t:Date.now()-1000,min:30}}});await hasta(()=>cs[0].m.some(m=>m.type==='admin'&&/mantenimiento/.test(m.do.txt??'')),'aviso de mantenimiento');await hasta(()=>cs[0].cierre===1008,'cierre por mantenimiento');assert.equal((await abrir('bsr-WSR-NUEV',A)).cierre,1008);
  await bien(ad,{op:'config-publicar',cambios:{mant:null,reglas:null}});await pausa(200);const otra=await abrir('bsr-WSR-NUEV',A);assert.equal(otra.cierre,0);ok('Salas de 16 a 32 conexiones según el panel, mensajes dirigidos y mantenimiento que avisa, cierra e impide salas nuevas.');

  assert.ok(!/\[(ojo|control|seguir|pulso)\]/.test(registro),registro);console.log('JUEGO Y PANEL SUPERADOS');
}catch(e){console.error('ENSAYO DETENIDO | '+(e.stack??e.message)+'\n'+registro.slice(-1500));process.exitCode=1;}
finally{for(const f of abiertos)try{f()?.catch?.(()=>{});}catch{}for(const p of [relay,api])if(p){p.kill();await new Promise(r=>p.exitCode!==null||p.signalCode?r():p.once('close',r));}fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150});}
