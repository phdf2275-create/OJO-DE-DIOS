import {configurar} from './HDF-SERVER/ojo.mjs';
import {ensayarOjo} from './gestion/ensayo-ojo.mjs';
// Ensayo sin privilegios, sin cuentas reales ni cambios en la instalación de la VPS.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {createHash,randomBytes} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {setTimeout as pausa} from 'node:timers/promises';

const root = path.dirname(fileURLToPath(import.meta.url));
const server = path.join(root,'HDF-SERVER');
const suyo = path.join(root,'caddy','caddy_windows_amd64.exe');
// Caddy 2.11.9 oficial (github.com/caddyserver/caddy). Si falta en el paquete se usa el de la VPS.
const exe = fs.existsSync(suyo) ? suyo : path.join('C:\\caddy','caddy_windows_amd64.exe');
const config = path.join(root,'caddy','Caddyfile');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'hdf-ensayo-'));
const procesos = [];
const conCaddy = fs.existsSync(exe), esWindows = process.platform === 'win32' && conCaddy;
const env = { ...process.env, APPDATA:temp, LOCALAPPDATA:temp, DATOS:path.join(temp,'datos'),
  ANFITRION:'127.0.0.1', MP_ANFITRION:'127.0.0.1' };
delete env.NODE_OPTIONS;
delete env.XDG_DATA_HOME;
delete env.XDG_CONFIG_HOME;

function lanzar(nombre, cmd, args, extra={}, imprimir=false) {
  const p=spawn(cmd,args,{cwd:root, env:{...env,...extra}, windowsHide:true,
    stdio: imprimir ? ['ignore','inherit','inherit'] : ['API','relay'].includes(nombre)?['ignore','pipe','pipe','ipc']:['ignore','pipe','pipe']});
  const job={nombre, p, log:''};
  job.fin=new Promise(resolve=>{
    p.once('error',e=>{job.log+=e.message; job.error=e; resolve(-1);});
    p.once('close',code=>{job.terminado=true; resolve(code);});
  });
  for (const stream of [p.stdout,p.stderr]) stream?.on('data',b=>{job.log=(job.log+b.toString()).slice(-2000);});
  procesos.push(job);
  return job;
}
async function puertosLibres() {
  const usados=[];
  try {
    for (let i=0;i<5;i++) {
      const s=net.createServer();
      s.listen(0,'127.0.0.1');
      await once(s,'listening');
      usados.push(s);
    }
    return usados.map(s=>s.address().port);
  } finally { for (const s of usados) s.close(); }
}
async function listo(job, port, mp=false) {
  for (let n=0;n<80;n++) {
    if (job.terminado || job.error) break;
    try {
      const r=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(1200),redirect:'error'});
      const j=await r.json();
      if (r.ok && j.ok===true && (mp ? j.service==='HDF Multiplayer Relay' : !j.service)) return;
    } catch {}
    await pausa(125);
  }
  throw new Error('No ha arrancado '+job.nombre+' en el puerto de prueba '+port+'. '+job.log);
}
async function apagar() {
  for (const job of [...procesos].reverse()) if (!job.terminado && !job.error) job.p.kill();
  await Promise.all(procesos.map(job=>job.fin));
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150});
}
async function probar() {
  console.log('Prueba aislada con Node '+process.version+'. Solo se usa una base temporal.');
  if (Number(process.versions.node.split('.')[0])<24) throw new Error('Se necesita Node.js 24 o posterior.');
  const caddyText=fs.readFileSync(config,'utf8');
  const esperado='apidatabase.zap.cloud { reverse_proxy 127.0.0.1:8080 } bulletstromroyalemultiplayer.zap.cloud { reverse_proxy 127.0.0.1:7777 }';
  if (caddyText.charCodeAt(0)===0xFEFF || !caddyText.trim().replace(/\s+/g,' ').startsWith(esperado+' ojo-de-dios-hdf.zap.cloud {')) throw new Error('Caddyfile distinto del esperado. Revisa los dominios, los puertos y la codificación.');
  if (exe===suyo && createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!=='2622e239c79df700b0eb92cbd950d1edee365e155a7859f358f0e55f002df591')
    throw new Error('El ejecutable de Caddy no es el oficial 2.11.9 del paquete.');
  const ws=JSON.parse(fs.readFileSync(path.join(server,'node_modules','ws','package.json'),'utf8'));
  console.log('OK  Tres destinos de Caddy y archivos del servidor. ws '+ws.version);
  if (esWindows) {
    const val=spawnSync(exe,['validate','--config',config,'--adapter','caddyfile'],{env,cwd:temp,encoding:'utf8',timeout:30000,windowsHide:true});
    if (val.status!==0) throw new Error('Caddy validate: '+(val.error?.message || val.stderr || val.stdout));
    console.log('OK  Caddy validó el Caddyfile de producción.');
  } else console.log('AVISO  No hay Caddy en este equipo. Prueba directa de Node, sin el proxy.');
  const [a,b,pa,pb,paOjo]=await puertosLibres();
  const local='http://127.0.0.1:'+(esWindows?paOjo:a);
  const clave=randomBytes(28).toString('base64url');
  const cred={clave,config:await configurar(clave)};
  const archivo=path.join(temp,'ojo-acceso.json');
  fs.writeFileSync(archivo,JSON.stringify({...cred.config,ensayo:true,local}),{mode:0o600});
  const api=lanzar('API',process.execPath,[path.join(server,'api.mjs')],{PUERTO:String(a),OJO_CONFIG:archivo});
  const mp=lanzar('relay',process.execPath,[path.join(server,'multiplayer.mjs')],{MP_PUERTO:String(b)});
  api.p.on('message',m=>{if(mp.p.connected)mp.p.send(m,()=>{});});
  mp.p.on('message',m=>{if(api.p.connected)api.p.send(m,()=>{});});
  await listo(api,a);
  await listo(mp,b,true);
  console.log('OK  API y relay en puertos locales temporales.');
  if (esWindows) {
    const prueba=path.join(temp,'Caddyfile');
    // Misma configuración de reverse_proxy, nombres y puertos locales para evitar DNS, 443 y ACME.
    const temporal=caddyText.replace(/\r\n/g,'\n')
      .replace('apidatabase.zap.cloud {','http://127.0.0.1:'+pa+' {\n\tbind 127.0.0.1')
      .replace('bulletstromroyalemultiplayer.zap.cloud {','http://127.0.0.1:'+pb+' {\n\tbind 127.0.0.1')
      .replace('ojo-de-dios-hdf.zap.cloud {','http://127.0.0.1:'+paOjo+' {\n\tbind 127.0.0.1')
      .replaceAll('header_up Host ojo-de-dios-hdf.zap.cloud','header_up Host 127.0.0.1:'+paOjo)
      .replace('C:/HDF-SERVER/ojo-web','"'+temp.replaceAll('\\','/')+'/web"')
      .replaceAll('127.0.0.1:8080','127.0.0.1:'+a)
      .replace('127.0.0.1:7777\n','127.0.0.1:'+b+'\n');
    fs.writeFileSync(prueba,'{\n\tadmin off\n\tpersist_config off\n\tauto_https off\n}\n\n'+temporal);
    const proxy=lanzar('Caddy temporal',exe,['run','--config',prueba,'--adapter','caddyfile']);
    await listo(proxy,pa);
    await listo(proxy,pb,true);
    console.log('OK  Caddy local conecta con ambos puertos. Probando las salas a través del proxy.');
  }
  const tests=lanzar('pruebas',process.execPath,[path.join(root,'probar.mjs'),'--local','--cuenta'],
    {HDF_ENSAYO:'aislado',HDF_TEST_API:String(esWindows?pa:a),HDF_TEST_MP:String(esWindows?pb:b)},true);
  const plazo=setTimeout(()=>tests.p.kill(),70000);
  const status=await tests.fin;
  clearTimeout(plazo);
  if(status!==0)throw new Error('Falló una comprobación de cuentas o salas. '+tests.log);
  await ensayarOjo(local,cred, {api:'http://127.0.0.1:'+(esWindows?pa:a),ws:'ws://127.0.0.1:'+(esWindows?pb:b)+'/'});
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(env.DATOS,'juego.sqlite3'),{readOnly:true});
  try {
    if (db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw new Error('Integridad SQLite.');
    for(const t of ['cuentas','sesiones','guardados','versiones','partidas','movimientos','objetos']) db.prepare('SELECT 1 FROM '+t+' LIMIT 1').get();
    if(db.prepare('SELECT count(*) AS n FROM guardados WHERE rev=2').get().n!==1)throw new Error('No se confirmó rev 2.');
    console.log('OK  SQLite, siete tablas e integridad del guardado.');
  } finally {db.close();}
  const nuevo=lanzar('panel',process.execPath,[path.join(root,'gestion','ensayo-control.mjs')],{},true);
  if(await nuevo.fin!==0)throw new Error('Falló el ensayo del panel y las actualizaciones.');
  const partida=lanzar('juego',process.execPath,[path.join(root,'gestion','ensayo-juego.mjs')],{},true);
  if(await partida.fin!==0)throw new Error('Falló el ensayo del juego visto desde el panel.');
}
process.once('SIGINT',()=>{apagar().finally(()=>process.exit(130));});
try {
  await probar();
} catch(e) {
  console.error('PRUEBA DETENIDA | '+e.message);
  process.exitCode=1;
} finally { await apagar(); }
if (!process.exitCode) console.log(esWindows?'PRUEBA LOCAL SUPERADA':'PRUEBA NODE SUPERADA | Sin Caddy en este equipo');
