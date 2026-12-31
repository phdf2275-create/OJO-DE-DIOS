// Ensayo aislado de lo nuevo: roles, auditoría, bóveda, versiones, contenido, fallos, MCP y terminal.
// Levanta su propia API con una base temporal. Claude se sustituye por un servidor local: no se gasta ni se envía nada.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash,randomBytes,generateKeyPairSync,createPublicKey,createPrivateKey,verify} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {setTimeout as pausa} from 'node:timers/promises';
import {configurar} from '../HDF-SERVER/ojo.mjs';
import {trocear} from '../HDF-SERVER/control/ota.mjs';

const raiz=path.dirname(path.dirname(fileURLToPath(import.meta.url))),temp=fs.mkdtempSync(path.join(os.tmpdir(),'hdf-control-'));
const sha=b=>createHash('sha256').update(b).digest('hex'),ok=t=>console.log('OK  '+t);
const libre=()=>new Promise(r=>{const s=net.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
const clave=randomBytes(24).toString('base64url');
let api,registro='',claude;
/** WebP mínimo: sólo cabecera VP8X con las medidas; es lo que el servidor comprueba. */
function webp(w,h,extra=0){const b=Buffer.alloc(64+extra);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WEBPVP8X',8);b.writeUInt32LE(10,16);b.writeUIntLE(w-1,24,3);b.writeUIntLE(h-1,27,3);b[40]=extra&255;return b.toString('base64');}
try{
  const puerto=await libre(),pClaude=await libre(),url='http://127.0.0.1:'+puerto,priv=path.join(temp,'privado'),datos=path.join(temp,'datos');
  fs.mkdirSync(path.join(priv,'logs'),{recursive:true});fs.mkdirSync(datos);
  fs.writeFileSync(path.join(priv,'logs','api.log'),'linea normal\nAuthorization: Bearer '+'a'.repeat(43)+'\n');
  const par=generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});fs.writeFileSync(path.join(priv,'ojo-firma.pem'),par);
  const publica=createPublicKey(createPrivateKey(par)),pubHex=publica.export({type:'spki',format:'der'}).subarray(-32).toString('hex');
  fs.writeFileSync(path.join(priv,'ojo-acceso.json'),JSON.stringify({...await configurar(clave),ensayo:true,local:url}));

  // Claude de mentira: pide una herramienta y, cuando recibe el resultado, contesta.
  const pedidos=[];
  claude=http.createServer(async(req,res)=>{
    let t='';for await(const p of req)t+=p;const b=JSON.parse(t);pedidos.push({b,h:req.headers});
    res.writeHead(200,{'content-type':'text/event-stream'});const e=v=>res.write('event: '+v.type+'\ndata: '+JSON.stringify(v)+'\n\n');
    e({type:'message_start',message:{role:'assistant',content:[]}});
    if(Array.isArray(b.messages.at(-1).content)){e({type:'content_block_start',index:0,content_block:{type:'text',text:''}});e({type:'content_block_delta',index:0,delta:{type:'text_delta',text:'Revisado.'}});e({type:'content_block_stop',index:0});e({type:'message_delta',delta:{stop_reason:'end_turn'}});}
    else{
      e({type:'content_block_start',index:0,content_block:{type:'thinking',thinking:'',signature:''}});e({type:'content_block_delta',index:0,delta:{type:'signature_delta',signature:'firma'}});
      e({type:'content_block_start',index:1,content_block:{type:'tool_use',id:'t1',name:'toggle_event_status',input:{}}});for(const x of ['{"tipo":"evento","id":"zona-cero",','"estado":"apagado"}'])e({type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json:x}});
      e({type:'message_delta',delta:{stop_reason:'tool_use'}});}
    e({type:'message_stop'});res.end();
  }).listen(pClaude,'127.0.0.1');

  api=spawn(process.execPath,[path.join(raiz,'HDF-SERVER','api.mjs')],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_OPTIONS:'',PUERTO:String(puerto),ANFITRION:'127.0.0.1',DATOS:datos,CABECERA_IP:'x-forwarded-for',ORIGENES:'http://tauri.localhost',OJO_CONFIG:path.join(priv,'ojo-acceso.json'),OJO_CLAUDE_URL:'http://127.0.0.1:'+pClaude}});
  for(const s of [api.stdout,api.stderr])s.on('data',d=>registro+=d);
  for(let i=0;;i++){if(await fetch(url+'/health').then(r=>r.ok,()=>false))break;if(i>60)throw Error('La API no arrancó. '+registro);await pausa(100);}

  let ip=1;const cab=(token)=>({'Content-Type':'application/json','x-forwarded-for':'10.0.0.'+ip,...(token?{Authorization:'Bearer '+token}:{})});
  const op=async(token,b)=>{const r=await fetch(url,{method:'POST',headers:cab(token),body:JSON.stringify(b)});const v=await r.json();return {s:r.status,...v};};
  const bien=async(token,b)=>{const r=await op(token,b);assert.equal(r.s,200,b.op+': '+r.reason);return r.datos;};
  const D=await op(null,{op:'entrar',clave});assert.equal(D.rol,'super_admin');let yo=D.token;

  /* --- roles y sesiones --- */
  const claveB='una frase larga de prueba 42';
  await bien(yo,{op:'admin-crear',usuario:'editor',rol:'content_editor',clave:claveB});
  await bien(yo,{op:'admin-crear',usuario:'mirona',rol:'viewer',clave:claveB});
  assert.equal((await op(yo,{op:'admin-crear',usuario:'editor',rol:'viewer',clave:claveB})).s,409);
  assert.equal((await op(null,{op:'entrar',usuario:'editor',clave:'otra clave distinta larga'})).s,401);
  const ed=await op(null,{op:'entrar',usuario:'editor',clave:claveB}),mi=await op(null,{op:'entrar',usuario:'mirona',clave:claveB});
  assert.equal((await op(ed.token,{op:'version-publicar',seq:1})).s,403);assert.equal((await op(mi.token,{op:'contenido-guardar',tipo:'modo',id:'escaramuza',cambios:{titulo:'x'}})).s,403);
  assert.equal((await op(mi.token,{op:'admins'})).s,403);assert.equal((await op(ed.token,{op:'vps-guardar'})).s,403);
  const r1=await op(null,{op:'renovar',renovar:ed.renovar});assert.equal(r1.s,200);assert.notEqual(r1.token,ed.token);
  assert.equal((await op(null,{op:'renovar',renovar:ed.renovar})).s,401);assert.equal((await op(r1.token,{op:'yo'})).s,401);
  await bien(yo,{op:'admin-cambiar',usuario:'mirona',activo:false});assert.equal((await op(mi.token,{op:'yo'})).s,401);assert.equal((await op(null,{op:'entrar',usuario:'mirona',clave:claveB})).s,401);
  await bien(yo,{op:'admin-crear',usuario:'normal',rol:'admin',clave:claveB});const no=await op(null,{op:'entrar',usuario:'normal',clave:claveB});assert.equal(no.rol,'admin');
  for(const o of ['yo','versiones','contenido','fallos','auditoria','aprobaciones','terminal-historial'])assert.equal((await op(no.token,{op:o})).s,200,o);
  for(const o of ['admins','admin-crear','admin-cambiar','admin-eliminar','mcp-claves','mcp-crear','mcp-revocar','vps-guardar','vps-revocar','claude-guardar','claude-revocar'])assert.equal((await op(no.token,{op:o})).s,403,o);
  assert.equal((await op(no.token,{op:'salir'})).s,200);assert.equal((await op(no.token,{op:'yo'})).s,401);assert.ok(await bien(yo,{op:'yo'}));
  ok('Administrador: ve y gestiona el panel, sin crear usuarios ni tocar la VPS. Al salir sólo se cierra su sesión.');
  ok('Roles aplicados en el servidor. Una renovación repetida cierra la sesión copiada. Un acceso desactivado sale al momento.');

  /* --- bóveda --- */
  const ssh=net.createServer(s=>{s.on('error',()=>{});s.write('SSH-2.0-prueba\r\n');}).listen(0,'127.0.0.1');await new Promise(r=>ssh.once('listening',r));
  const secreto='Secreto-'+randomBytes(12).toString('hex');
  await bien(yo,{op:'vps-guardar',servidor:'127.0.0.1',puerto:ssh.address().port,protocolo:'ssh',usuario_vps:'admin',secreto});
  assert.equal((await bien(yo,{op:'vps-probar'})).ok,true);ssh.close();
  const perfil=await bien(yo,{op:'yo'});assert.equal(perfil.vps.usuario,'admin');assert.equal(perfil.firma,pubHex);assert.ok(!JSON.stringify(perfil).includes(secreto));
  const crudo=()=>fs.readdirSync(path.join(datos,'ojo')).filter(f=>f.startsWith('ojo.sqlite3')).map(f=>fs.readFileSync(path.join(datos,'ojo',f)).toString('latin1')).join('');
  assert.ok(!crudo().includes(secreto));ok('Bóveda de la VPS: cifrada en disco, sin salir nunca al panel y con prueba de conexión.');

  /* --- versiones --- */
  const base=randomBytes(700000),exe=(v,cambio)=>{const b=Buffer.concat([base]);b.write('MZ',0);b.write('HDF-VERSION:'+v+';HDF-FIRMA:'+pubHex+';',400000);if(cambio)b.fill(cambio,500000,500100);return b;};
  const subir=async b=>{const {id,pieza}=await bien(yo,{op:'version-subir',tam:b.length});let r;for(let n=0;n<b.length;n+=pieza)r=await bien(yo,{op:'version-subir',id,desde:n,datos:b.subarray(n,n+pieza).toString('base64')});return r;};
  const verTodo=async(version,equipo='equipo-de-prueba-0001',canal='stable',ip='10.1.0.9')=>(await fetch(`${url}/v1/ota/manifiesto?version=${version}&canal=${canal}&equipo=${equipo}`,{headers:{'x-forwarded-for':ip}})).json(),ver=async(v,e,c)=>{const {pantalla,...r}=await verTodo(v,e,c,'10.1.0.1');return r;};
  const imgs=[];for(let i=0;i<3;i++)imgs.push((await bien(yo,{op:'imagen',uso:'splash',variantes:[webp(1920,1080,i+1)]})).variantes[0]);
  assert.equal((await op(yo,{op:'imagen',uso:'splash',variantes:[Buffer.from('<svg/>'.repeat(20)).toString('base64')]})).s,400);assert.equal((await op(yo,{op:'imagen',uso:'miniatura',variantes:[webp(800,800)]})).s,400);
  const v1=exe('0.13.0'),e1=await subir(v1);
  const splash=imgs.map((x,i)=>({sha:x.sha,ms:3000+i*1000,texto:'Navidad '+(i+1)}));
  const b1=await bien(yo,{op:'version-preparar',exe:e1.sha,titulo:'Navidad',splash,obligatoria:true,minima:'0.12.0',notas:'Evento de Navidad'});
  assert.deepEqual(await ver('0.12.0'),{hay:false});
  const p1=await bien(yo,{op:'version-publicar',seq:b1.seq});const m1=await ver('0.12.0');
  // Pantalla de actualización: diapositivas con GIF, orden, encendido de cada una, interruptor general y bloqueo
  const gif=Buffer.concat([Buffer.from('GIF89a'),Buffer.from([0x40,1,0xb4,0,0x80,0,0,0,0,0,255,255,255]),Buffer.from([0x2c,0,0,0,0,1,0,1,0,0,2,2,0x44,1,0,0x3b])]),gi=await bien(yo,{op:'pantalla-imagen',datos:gif.toString('base64')});assert.equal(gi.tipo,'gif');
  assert.equal((await op(yo,{op:'pantalla-imagen',datos:Buffer.from('<svg onload=1>'.repeat(9)).toString('base64')})).s,400);const vg=await fetch(url+'/v1/contenido/imagen/'+gi.sha,{headers:{'x-forwarded-for':'10.1.0.1'}});assert.equal(vg.headers.get('content-type'),'image/gif');assert.equal(vg.headers.get('x-content-type-options'),'nosniff');
  const PG=await bien(yo,{op:'pantalla-guardar',bloqueo:true,laminas:[{titulo:'Dos',sha:gi.sha,texto:'b'},{titulo:'Oculta',activa:false},{titulo:'Uno',texto:'a',ms:99}]});let pa=(await verTodo('0.12.0')).pantalla;assert.deepEqual([pa.laminas.map(s=>s.titulo),pa.laminas[1].ms,pa.bloqueo],[['Dos','Uno'],2000,true]);
  await bien(yo,{op:'pantalla-guardar',activa:false});pa=await verTodo('0.12.0');assert.deepEqual([pa.hay,pa.pantalla.activa],[false,false]);assert.equal((await op(yo,{op:'pantalla-guardar',laminas:[{titulo:''}]})).s,400);assert.equal((await op(yo,{op:'pantalla-guardar',laminas:[{titulo:'x',sha:'0'.repeat(64)}]})).s,400);await bien(yo,{op:'pantalla-guardar',activa:true,bloqueo:false,laminas:[]});assert.equal(PG.laminas.length,3);
  assert.ok(m1.hay&&m1.obligatoria);assert.ok(verify(null,Buffer.from(m1.manifiesto),publica,Buffer.from(m1.firma,'hex')));assert.ok(!verify(null,Buffer.from(m1.manifiesto+' '),publica,Buffer.from(m1.firma,'hex')));
  const M=JSON.parse(m1.manifiesto);assert.deepEqual(M.splash.map(s=>[s.texto,s.ms]),[['Navidad 1',3000],['Navidad 2',4000],['Navidad 3',5000]]);assert.equal(M.cta,'Actualizar');
  const partes=[];for(const [h,n] of M.exe.trozos){const d=Buffer.from(await (await fetch(url+'/v1/ota/trozo/'+h)).arrayBuffer());assert.equal(d.length,n);assert.equal(sha(d),h);partes.push(d);}
  assert.equal(sha(Buffer.concat(partes)),M.exe.sha);assert.deepEqual(await ver('0.13.0'),{hay:false});
  assert.equal((await fetch(url+'/v1/contenido/imagen/'+splash[0].sha)).headers.get('content-type'),'image/webp');assert.equal((await fetch(url+'/v1/contenido/imagen/'+M.exe.trozos[0][0])).status,404);
  const e2=await subir(exe('0.13.1',7));assert.ok(e2.descarga<v1.length/2,'delta '+e2.descarga);
  const ajeno=exe('0.13.2');ajeno.write('HDF-FIRMA:'+'0'.repeat(64),400000+'HDF-VERSION:0.13.2;'.length);const sub=await bien(yo,{op:'version-subir',tam:ajeno.length});assert.equal((await op(yo,{op:'version-subir',id:sub.id,desde:0,datos:ajeno.toString('base64')})).s,400);
  const p2=await bien(yo,{op:'version-publicar',seq:(await bien(yo,{op:'version-preparar',exe:e2.sha})).seq,pct:20});
  let n=0;for(let i=0;i<50;i++)if((await ver('0.13.0','equipo-numero-'+String(i).padStart(6,'0'))).hay)n++;assert.ok(n>1&&n<25,'reparto '+n);
  ok(`Versión de Navidad con 3 imágenes ordenadas, firmada y por trozos. La siguiente sólo baja ${Math.round(e2.descarga/1024)} de ${Math.round(v1.length/1024)} KB. Al 20 % le llega a ${n} de 50.`);

  /* --- fallos, arreglos y cortacircuitos --- */
  const informe=(i,version,fallos)=>fetch(url+'/v1/fallos',{method:'POST',headers:{'Content-Type':'application/json','x-forwarded-for':'10.2.0.'+i},body:JSON.stringify({version,equipo:'equipo-numero-'+String(i).padStart(6,'0'),fallos})});
  const grave=[{tipo:'cierre',mensaje:'Fallo en 0x1F2 de C:\\Users\\pepe\\juego',pila:'at tick (main.js:10:2)',lugar:'partida'}];
  await bien(yo,{op:'version-desplegar',seq:p2.seq,pct:100});for(let i=1;i<=6;i++){await fetch(`${url}/v1/ota/manifiesto?version=0.13.1&equipo=equipo-numero-${String(i).padStart(6,'0')}`,{headers:{'x-forwarded-for':'10.2.0.'+i}});}
  for(let i=1;i<=4;i++)assert.equal((await informe(i,'0.13.1',grave)).status,200);
  let F=await bien(yo,{op:'fallos'});assert.equal(F.fallos.length,1);assert.equal(F.fallos[0].gravedad,'P0');assert.equal(F.fallos[0].jugadores,4);assert.ok(!JSON.stringify(F).includes('pepe'));
  const arreglo=await bien(yo,{op:'arreglo-proponer',huella:F.fallos[0].huella,titulo:'Evitar el cierre',resumen:'Falta una guarda',diff:'--- a\n+++ b\n+if(!x)return;'});assert.equal(arreglo.etapa,'Parche');
  assert.equal((await ver('0.13.0')).hay,true);await informe(5,'0.13.1',grave);
  const L=await bien(yo,{op:'versiones'});assert.equal(L.lista.find(x=>x.seq===p2.seq).estado,'retirada');
  const vuelta=await ver('0.13.1');assert.ok(vuelta.hay&&vuelta.obligatoria);assert.equal(JSON.parse(vuelta.manifiesto).version,'0.13.0');assert.ok(JSON.parse(vuelta.manifiesto).vuelta);assert.equal((await ver('0.13.0')).hay,false);
  // dos retiradas seguidas: ninguna versión retirada se vuelve a ofrecer
  for(const [i,v] of ['0.20.0','0.20.1','0.20.2'].entries())await bien(yo,{op:'version-publicar',seq:(await bien(yo,{op:'version-preparar',canal:'beta',exe:(await subir(exe(v,20+i))).sha})).seq});
  for(const v of ['0.20.2','0.20.1'])await bien(yo,{op:'version-revertir',seq:(await bien(yo,{op:'versiones'})).lista.find(x=>x.version===v&&x.estado==='publicada').seq,motivo:'prueba'});
  assert.equal(JSON.parse((await ver('0.20.1','equipo-de-prueba-0001','beta')).manifiesto).version,'0.20.0');assert.deepEqual(await ver('0.20.0','equipo-de-prueba-0001','beta'),{hay:false});
  ok('Fallos agrupados y sin datos personales. Con 5 jugadores afectados la versión se retira sola y ofrece la anterior.');
  const e3=await subir(exe('0.13.2',9)),b3=await bien(yo,{op:'version-preparar',exe:e3.sha,canal:'hotfix'});
  const c1=await bien(yo,{op:'arreglo-aplicar',arreglo:arreglo.id,release:b3.seq});assert.equal(c1.etapa,'Canary');assert.equal(c1.pct,10);
  assert.equal((await bien(yo,{op:'arreglo-aplicar',arreglo:arreglo.id})).etapa,'Hotfix OTA');
  for(let i=10;i<16;i++)await fetch(`${url}/v1/ota/manifiesto?version=0.13.2&equipo=equipo-numero-${String(i).padStart(6,'0')}`,{headers:{'x-forwarded-for':'10.2.0.'+i}});
  const c3=await bien(yo,{op:'arreglo-comprobar',arreglo:arreglo.id});assert.equal(c3.etapa,'Resuelto');assert.equal(c3.despues,0);ok('Arreglo: Parche, Canary 10 %, Hotfix OTA y Resuelto al comparar la tasa del fallo.');

  /* --- contenido en directo --- */
  const vivo=await fetch(url+'/v1/vivo',{headers:{'x-forwarded-for':'10.3.0.1'}}),lector=vivo.body.getReader();let oido='';const leer=async t=>{const fin=Date.now()+4000;while(!oido.includes(t)){if(Date.now()>fin)throw Error('No llegó el aviso '+t);oido+=new TextDecoder().decode((await lector.read()).value);}};
  await leer('inicio');const et=(await fetch(url+'/v1/contenido')).headers.get('etag');assert.equal((await fetch(url+'/v1/contenido',{headers:{'If-None-Match':et}})).status,304);
  const mini=(await bien(yo,{op:'imagen',uso:'miniatura',variantes:[webp(480,270),webp(960,540)]})).variantes;
  await bien(yo,{op:'contenido-guardar',tipo:'modo',id:'escaramuza',cambios:{titulo:'Escaramuza navideña',badge:'NAVIDAD',miniatura:mini}});await leer('"contenido"');
  const c=await (await fetch(url+'/v1/contenido',{headers:{Origin:'http://tauri.localhost'}})).json();assert.equal(c.modos.escaramuza.titulo,'Escaramuza navideña');assert.notEqual(`"${c.version}"`,et);
  assert.equal((await op(yo,{op:'contenido-guardar',tipo:'modo',id:'inventado',cambios:{titulo:'x'}})).s,400);await lector.cancel();ok('Miniaturas y textos: aviso en directo al juego y caché renovada.');

  /* --- MCP y aprobaciones --- */
  const k=await bien(yo,{op:'mcp-crear',nombre:'Claude Code',permisos:['lectura','ota','contenido','fallos']}),lectura=await bien(yo,{op:'mcp-crear',nombre:'Solo lectura',permisos:['lectura']});
  const rpc=async(key,method,params,extra={})=>{const r=await fetch(url+'/v1/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',Authorization:'Bearer '+key,'x-forwarded-for':'10.4.0.1',...extra},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});return r.status===200?(await r.json()).result:{s:r.status};};
  assert.equal((await rpc(k.clave,'initialize',{protocolVersion:'2025-06-18'})).serverInfo.name,'ojo-de-dios');
  const nombres=(await rpc(k.clave,'tools/list')).tools.map(t=>t.name);for(const t of ['list_releases','prepare_ota_release','update_splash_carousel','update_mode_thumbnail','toggle_event_status','check_vps_health','tail_deploy_logs','list_active_bugs','propose_bug_fix','apply_bug_patch','verify_patch_health','trigger_rollback'])assert.ok(nombres.includes(t),t);
  assert.deepEqual((await rpc(lectura.clave,'tools/list')).tools.map(t=>t.name).sort(),['check_vps_health','list_active_bugs','list_releases']);
  assert.equal((await rpc('ojo_'+'x'.repeat(43),'ping')).s,401);assert.equal((await rpc(k.clave,'ping',{},{Origin:'https://malo.example'})).s,403);
  const logs=await rpc(k.clave,'tools/call',{name:'tail_deploy_logs',arguments:{servicio:'api'}});assert.ok(logs.content[0].text.includes('linea normal')&&!logs.content[0].text.includes('aaaa'));
  assert.equal((await rpc(k.clave,'tools/call',{name:'toggle_event_status',arguments:{tipo:'modo',id:'escaramuza',estado:'roto'}})).isError,true);
  const vivaAntes=(await ver('0.13.1')).hay,pub=(await bien(yo,{op:'versiones'})).lista.find(x=>x.estado==='publicada'&&x.version==='0.13.2');
  const pide=await rpc(k.clave,'tools/call',{name:'trigger_rollback',arguments:{release:pub.seq,motivo:'Prueba'}}),ap=JSON.parse(pide.content[0].text);assert.ok(ap.pendiente&&vivaAntes);
  assert.equal((await bien(yo,{op:'versiones'})).lista.find(x=>x.seq===pub.seq).estado,'publicada');
  const ed2=await op(null,{op:'entrar',usuario:'editor',clave:claveB});assert.equal((await op(ed2.token,{op:'aprobar',id:ap.aprobacion,aprobar:true})).s,403);
  assert.equal((await bien(yo,{op:'aprobar',id:ap.aprobacion,aprobar:true})).estado,'hecha');assert.equal((await op(yo,{op:'aprobar',id:ap.aprobacion,aprobar:true})).s,409);
  assert.equal((await bien(yo,{op:'versiones'})).lista.find(x=>x.seq===pub.seq).estado,'retirada');
  await bien(yo,{op:'mcp-revocar',id:k.id});assert.equal((await rpc(k.clave,'ping')).s,401);ok('MCP: 12 herramientas, permisos por clave, sin acceso desde webs. Lo delicado espera la aprobación de una persona.');

  /* --- terminal --- */
  const hablar=async texto=>{const r=await fetch(url,{method:'POST',headers:cab(yo),body:JSON.stringify({op:'terminal',texto})});return (await r.text()).split('\n\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));};
  assert.ok((await hablar('/vps')).some(e=>e.t==='resultado'&&e.ok&&e.r.api===true));assert.ok((await hablar('hola')).some(e=>e.t==='error'&&/clave de la API/.test(e.x)));
  const falsa='sk-ant-'+'prueba'.repeat(6);await bien(yo,{op:'claude-guardar',clave:falsa});
  const ch=await hablar('Apaga zona cero');assert.ok(ch.some(e=>e.t==='uso'&&e.n==='toggle_event_status'));assert.ok(ch.some(e=>e.t==='resultado'&&e.r.pendiente));assert.equal(ch.filter(e=>e.t==='texto').map(e=>e.x).join(''),'Revisado.');
  assert.equal(pedidos[1].b.messages[1].content[0].signature,'firma');assert.deepEqual(pedidos[1].b.messages[1].content[1].input,{tipo:'evento',id:'zona-cero',estado:'apagado'});assert.equal(pedidos[1].b.messages[2].content[0].tool_use_id,'t1');
  assert.equal((await (await fetch(url+'/v1/contenido')).json()).eventos['zona-cero'],undefined);
  assert.ok((await bien(yo,{op:'terminal-historial'})).lineas.length>=3);await hablar('/clear');assert.equal((await bien(yo,{op:'terminal-historial'})).lineas.length,0);
  ok('Terminal: órdenes con barra, respuesta por partes y herramientas de Claude con aprobación (Claude simulado en local).');

  /* --- auditoría --- */
  const A=await bien(yo,{op:'auditoria',comprobar:true});assert.equal(A.intacta,true);const todo=JSON.stringify(A);assert.ok(!todo.includes(secreto)&&!todo.includes(falsa)&&!todo.includes(clave));
  assert.ok(!crudo().includes(falsa));assert.ok(!registro.includes(secreto)&&!registro.includes(falsa));
  const db=new DatabaseSync(path.join(datos,'ojo','ojo.sqlite3'));assert.throws(()=>db.exec("UPDATE auditoria SET quien='x' WHERE id=1"),/no se modifica/);assert.throws(()=>db.exec('DELETE FROM auditoria'),/no se borra/);
  db.exec("DROP TRIGGER auditoria_sin_cambios; UPDATE auditoria SET quien='otro' WHERE id=3");db.close();assert.equal((await bien(yo,{op:'auditoria',comprobar:true})).intacta,false);
  ok('Auditoría: no se puede editar ni borrar, sin secretos, y una manipulación externa se detecta.');
  assert.ok(!/\[(ojo|control|mcp|terminal)\]/.test(registro),registro);console.log('PANEL Y ACTUALIZACIONES SUPERADOS');
}catch(e){console.error('ENSAYO DETENIDO | '+(e.stack??e.message)+'\n'+registro.slice(-1500));process.exitCode=1;}
finally{claude?.close();claude?.closeAllConnections();if(api){api.kill();await new Promise(r=>api.exitCode!==null||api.signalCode?r():api.once('close',r));}fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150});}
