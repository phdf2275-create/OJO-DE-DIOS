// Arrancado por el Programador de tareas. No ejecuta comandos a través de un shell.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(fs.readFileSync(path.join(root,'config.json'),'utf8').replace(/^\uFEFF/,''));
const stopFile = path.join(root,'detener.flag');
const logDir = path.join(root,'logs');
const pre = new URL('./hijo.mjs',import.meta.url).href;
const jobs = [
  { name:'api', dir:cfg.base, exe:process.execPath, port:8080,
    args:['--import',pre,path.join(cfg.base,'api.mjs')],
    env:{ OJO_CONFIG:fs.existsSync(path.join(root,'ojo-acceso.json'))?path.join(root,'ojo-acceso.json'):'', PUERTO:'8080', ANFITRION:'127.0.0.1', DATOS:path.join(cfg.base,'datos'),
      CABECERA_IP:'x-forwarded-for', ORIGENES:cfg.origins } },
  { name:'multiplayer', dir:cfg.base, exe:process.execPath, port:7777,
    args:['--import',pre,path.join(cfg.base,'multiplayer.mjs')],
    env:{ MP_PUERTO:'7777', MP_ANFITRION:'127.0.0.1', MP_ORIGENES:cfg.origins } },
  { name:'caddy', dir:path.dirname(cfg.caddy), exe:cfg.caddy, port:443,
    args:['run','--config',path.join(path.dirname(cfg.caddy),'Caddyfile'),'--adapter','caddyfile'],
    env:{ APPDATA:path.join(root,'perfil') } }
];
let stopping = false;
function log(name,message) {
  const file = path.join(logDir,name + '.log');
  try {
    if (fs.statSync(file,{throwIfNoEntry:false})?.size >= 4 * 1024 * 1024) {
      try { fs.renameSync(file,file + '.1'); } catch { /* posible lectura simultánea */ }
    }
    fs.appendFileSync(file,new Date().toISOString() + ' ' + String(message).trimEnd() + '\n');
  } catch (e) { console.error('No se puede escribir ' + file,e.message); }
}
function busy(port) {
  return new Promise(resolve=>{
    const socket = net.createConnection({host:'127.0.0.1',port});
    function done(x) { socket.destroy(); resolve(x); }
    socket.once('connect',()=>done(true));
    socket.once('error',()=>done(false));
    socket.setTimeout(1500,()=>done(true));
  });
}
function schedule(j) {
  if (stopping) return;
  const wait = Math.min(60000, 2000 * 2 ** Math.min(5, j.failures++));
  log('supervisor',j.name + ': nuevo intento en ' + wait/1000 + ' s');
  j.timer = setTimeout(()=>start(j),wait);
}
async function start(j) {
  if (stopping || j.proc) return;
  if (await busy(j.port)) {
    log('supervisor',j.name + ': puerto ' + j.port + ' ocupado. No se termina el proceso ajeno.');
    return schedule(j);
  }
  if (stopping) return;
  const env = {...process.env, ...j.env};
  delete env.NODE_OPTIONS;
  if (j.name === 'caddy') {
    delete env.XDG_DATA_HOME;
    delete env.XDG_CONFIG_HOME;
  }
  let p;
  try {
    p = spawn(j.exe,j.args,{cwd:j.dir, env, windowsHide:true,
      stdio:j.name === 'caddy' ? ['ignore','pipe','pipe'] : ['ignore','pipe','pipe','ipc']});
  } catch (e) { log(j.name,e.message); return schedule(j); }
  j.proc = p;
  if(j.name !== 'caddy') p.on('message', m=>{
    const permitidos=j.name==='api'?['respuesta','expulsar','orden']:['presencia','solicitud'];
    if(!m || !permitidos.includes(m.ojo) || p!==j.proc)return;
    const otro=jobs.find(x=>x.name===(j.name==='api'?'multiplayer':'api'))?.proc;
    if(otro?.connected)otro.send(m,()=>{});
  });
  j.started = Date.now();
  j.bad = 0;
  j.ending = false;
  p.once('spawn',()=>log('supervisor',j.name + ' PID ' + p.pid));
  p.on('error',e=>log(j.name,e.message));
  for (const stream of [p.stdout,p.stderr]) {
    stream?.setEncoding('utf8');
    stream?.on('data',s=>log(j.name,s));
  }
  p.once('close',(code,signal)=>{
    clearTimeout(j.force);
    j.proc = null;
    log('supervisor',j.name + ' finalizó (' + (signal || code) + ')');
    if (Date.now() - j.started > 90000) j.failures = 0;
    schedule(j);
    if (stopping && jobs.every(job => !job.proc)) process.exit(0);
  });
}
function finish(j) {
  const p = j.proc;
  if (!p || j.ending) return;
  j.ending = true;
  if (p.connected) {
    try { p.send('hdf:stop', err=>{ if (err && j.proc === p) p.kill(); }); }
    catch { p.kill(); }
  } else p.kill();
  j.force = setTimeout(()=>{ if (j.proc === p) p.kill('SIGKILL'); },7000);
}
async function monitor(j) {
  const p = j.proc;
  if (!p || j.ending || stopping || j.checking || Date.now()-j.started < 20000 || j.name === 'caddy') return;
  j.checking = true;
  let ok = false;
  try {
    const r = await fetch('http://127.0.0.1:' + j.port + '/health',{signal:AbortSignal.timeout(5000),redirect:'error'});
    ok = r.ok && (await r.json()).ok === true;
  } catch {}
  j.checking = false;
  if (p !== j.proc || j.ending) return;
  if (ok) j.bad = 0;
  else if (++j.bad >= 4) {
    log('supervisor', j.name + ' no supera 4 comprobaciones locales consecutivas. Reiniciando.');
    finish(j);
  }
}
function stop() {
  if (stopping) return;
  stopping = true;
  log('supervisor','Parada solicitada');
  for (const j of jobs) { clearTimeout(j.timer); finish(j); }
  if (jobs.every(j=>!j.proc)) process.exit(0);
}
process.on('SIGTERM',stop);
process.on('SIGINT',stop);
if (fs.existsSync(stopFile)) process.exit(0);
log('supervisor','Inicio ' + process.version);
for (const j of jobs) { j.failures = 0; start(j); }
setInterval(()=>{ if (fs.existsSync(stopFile)) stop(); },600);
setInterval(()=>{ for (const j of jobs) monitor(j); },12000);
