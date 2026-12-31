// Relay de salas privadas para el protocolo JSON de HDF. No accede a SQLite.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const host = process.env.MP_ANFITRION || '127.0.0.1';
const port = Number(process.env.MP_PUERTO || 7777);
if (host !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Usa MP_ANFITRION=127.0.0.1 y un MP_PUERTO valido. Caddy publica el servicio.');
const origins = new Set([
  'https://tauri.localhost', 'http://tauri.localhost', 'tauri://localhost',
  'https://apidatabase.zap.cloud', 'https://bulletstromroyalemultiplayer.zap.cloud',
  ...(process.env.MP_ORIGENES || '').split(',').map(s => s.trim()).filter(Boolean)
]);
// Aforo. Lo decide el panel (Reglas del juego) y llega por IPC; hasta entonces, el máximo que admite el juego.
const maximo = Math.min(20000, Math.max(64, Number(process.env.MP_MAXIMO) || 4000));
const ajustes = { sala: 32, mant: false };
const DIRECTORIO='bsr-salas-v1', DE_JUEGO=/^bsr-WSR-[A-Z0-9]{4}(-p)?$/;
/** El directorio de salas lo comparten todos los jugadores; el buzón de cada uno, sus amigos; el chat global forma un árbol de canales de 16. */
const aforo = room => room===DIRECTORIO ? maximo : DE_JUEGO.test(room) ? ajustes.sala : /^bsr-u-/.test(room) ? 128 : 16;
const rooms = new Map();
const server = http.createServer((req, res) => {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origins.has(req.headers.origin)) h['Access-Control-Allow-Origin'] = req.headers.origin;
  if (req.method === 'GET' && (req.url === '/' || req.url === '/health'))
    return res.writeHead(200, h).end(JSON.stringify({ ok: true, service: 'HDF Multiplayer Relay', protocol: 1 }));
  res.writeHead(404, h).end('{"ok":false}');
});
server.headersTimeout = 10000;
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  const reject = status => socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  if (req.url !== '/') return reject('404 Not Found');
  if (req.headers.origin !== undefined && !origins.has(req.headers.origin)) return reject('403 Forbidden');
  if (wss.clients.size >= maximo) return reject('503 Service Unavailable');
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
});
function send(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 512 * 1024) return ws.terminate();
  ws.send(data, err => { if (err) ws.terminate(); });
}
function others(ws, object) {
  const data = JSON.stringify(object);
  for (const client of rooms.get(ws.room) || []) if (client !== ws) send(client, data);
}
function leave(ws) {
  const members = rooms.get(ws.room);
  if (!members) return;
  members.delete(ws);
  if (members.size === 0) rooms.delete(ws.room);
  else others(ws, { type: 'peer-left', id: ws.id });
  ws.room = null;
}
// La conexión se verifica por IPC. Nunca se emite el código privado de sala al panel.

const nombres=new Map();
const puente=m=>{if(process.connected)process.send(m,()=>{});};
let pendiente;
function programar(){if(!pendiente)pendiente=setTimeout(()=>{pendiente=null;presencia();},80);}
function presencia(){
  const lista=[];
  for (const [room,miembros] of rooms){
    if(!nombres.has(room))nombres.set(room,randomUUID());
    for(const c of miembros)if(c.uid)lista.push({id:c.id,sala:nombres.get(room),uid:c.uid,ref:c.ref,desde:c.desde});
  }
  for (const k of nombres.keys())if(!rooms.has(k))nombres.delete(k);
  const fichas=[],t=Date.now();
  for(const [id,f] of anuncios){
    if(t-f.t>30000||!rooms.has(f.room)){anuncios.delete(id);continue;}
    if(nombres.has(f.room))fichas.push({sala:nombres.get(f.room),...f.ficha});
  }
  puente({ojo:'presencia',lista,fichas,ajustes:ajustes.sala+'|'+ajustes.mant});
}
/* Los anfitriones anuncian su sala en un canal común. Se guarda lo que enseña el panel, nunca el código para entrar. */
const anuncios=new Map(),vetos=new Map();
const corto=(v,n)=>typeof v==='string'?v.replace(/[<>&"'`\p{Cc}]/gu,'').slice(0,n):'';
const numero=v=>Number.isFinite(v)?v:0;
function anotar(ws,m){
  const r=m.room;
  if(m.type==='fuera'){if(anuncios.get(m.id)?.ws===ws.id)anuncios.delete(m.id);return;}
  if(m.type!=='sala'||!r||!/^[a-f0-9]{16}$/.test(r.id)||!Array.isArray(r.players)||anuncios.size>=512&&!anuncios.has(r.id))return;
  const previo=anuncios.get(r.id);if(previo&&previo.ws!==ws.id&&Date.now()-previo.t<30000)return;
  const players=r.players.slice(0,32).map(p=>({pid:corto(p?.pid,16),name:corto(p?.name,16)}));
  // Sala real a la que pertenece: en la que está, con su pase, la cuenta del anfitrión.
  let room=previo?.room;
  if(typeof m.key==='string'&&rooms.has('bsr-'+m.key))room='bsr-'+m.key;
  else if(!room||!rooms.has(room))room=[...rooms.keys()].find(k=>/^bsr-WSR-[A-Z0-9]{4}$/.test(k)&&[...rooms.get(k)].some(c=>c.pid&&c.pid===players[0]?.pid));
  if(!room)return;
  const g=r.rules&&typeof r.rules==='object'?r.rules:{},reglas={};
  for(const [k,v] of Object.entries(g).slice(0,40))if(/^[a-zA-Z]{1,24}$/.test(k)&&(typeof v==='boolean'||Number.isFinite(v)||typeof v==='string'))reglas[k]=typeof v==='string'?corto(v,24):v;
  anuncios.set(r.id,{ws:ws.id,t:Date.now(),room,ficha:{id:r.id,name:corto(r.name,40),format:corto(r.format,12),map:corto(r.map,40),max:numero(r.max),privacy:corto(r.privacy,12),count:numero(r.count),round:numero(r.round),players,rules:reglas}});
}
/** Mantenimiento: no se abren partidas nuevas; las que hay reciben un aviso y se cierran a los 60 segundos. */
let drenaje;
function ajustar(m){
  if(Number.isInteger(m.sala))ajustes.sala=Math.min(32,Math.max(16,m.sala));
  const antes=ajustes.mant;ajustes.mant=m.mant===true;
  if(ajustes.mant===antes)return;
  clearTimeout(drenaje);if(!ajustes.mant)return;
  const aTodas=x=>{const t=JSON.stringify({type:'admin',do:x});for(const [k,l] of rooms)if(DE_JUEGO.test(k))for(const c of l)send(c,t);};
  aTodas({k:'anuncio',txt:'El servidor entra en mantenimiento: esta partida se cerrará en un minuto.'});
  drenaje=setTimeout(()=>{if(!ajustes.mant)return;aTodas({k:'cerrar'});setTimeout(()=>{if(ajustes.mant)for(const [k,l] of rooms)if(DE_JUEGO.test(k))for(const c of [...l])c.close(1008,'Servidor en mantenimiento');},1500).unref();},Math.min(60000,Number(process.env.MP_DRENAJE)||60000));
  drenaje.unref();
}
/** Órdenes del panel. Los juegos nuevos las entienden; en los anteriores, expulsar y cerrar cortan la conexión. */
function orden(m){
  if(m.hacer==='ajustes')return ajustar(m);
  const base=[...nombres].find(([,id])=>id===m.sala)?.[0].replace(/-p$/,'');
  const salas=base?[base,base+'-p']:[],dentro=()=>salas.flatMap(r=>[...rooms.get(r)||[]]);
  const decir=x=>{const t=JSON.stringify({type:'admin',do:x});for(const c of dentro())send(c,t);};
  const cortar=(cond,ms)=>setTimeout(()=>{for(const c of wss.clients)if(cond(c))c.close(1008,'Decision del equipo del juego');},ms).unref();
  if(m.hacer==='expulsar'){
    if(base){vetos.set(m.uid+'|'+base,Date.now()+3600000);decir({k:'expulsar',pid:m.pid});cortar(c=>c.uid===m.uid&&salas.includes(c.room),700);}
    else cortar(c=>c.uid===m.uid,0);
  }
  if(!base)return;
  if(m.hacer==='cerrar'){decir({k:'cerrar'});const l=new Set(dentro());cortar(c=>l.has(c),1500);}
  if(m.hacer==='anuncio')decir({k:'anuncio',txt:m.txt});
  if(m.hacer==='reglas')decir({k:'reglas',reglas:m.reglas});
  if(m.hacer==='partida')decir(m.orden);
}
function admitir(ws,room){
  if(ws.readyState!==WebSocket.OPEN)return;
  const members=rooms.get(room)||new Set();
  if(ajustes.mant&&DE_JUEGO.test(room)&&!rooms.has(room))return ws.close(1008,'Servidor en mantenimiento');
  if(!members.has(ws)&&members.size>=aforo(room))return ws.close(1008,'Sala llena');
  const entrando=ws.room!==room;
  if(entrando){leave(ws);ws.room=room;ws.desde=Date.now();rooms.set(room,members);members.add(ws);}
  clearTimeout(ws.plazo);
  send(ws,JSON.stringify({type:'joined',room:ws.room,id:ws.id,peers:[...members].filter(c=>c!==ws).map(c=>c.id)}));
  if(entrando)others(ws,{type:'peer-joined',id:ws.id});
  programar();
}
if(process.send){
  process.on('message',m=>{
    if(m.ojo==='orden')return orden(m);
    for(const ws of wss.clients){
      if(m.ojo==='respuesta' && m.id===ws.id && ws.pendiente){
        if(!m.uid){ws.close(1008,'Acceso rechazado');continue;}
        ws.uid=m.uid;ws.ref=m.ref;ws.pid=m.pid;
        const r=ws.pendiente;ws.pendiente=null;
        if(vetos.get(ws.uid+'|'+r)>Date.now()){ws.close(1008,'Decision del equipo del juego');continue;}
        admitir(ws,r);
      }
      if(m.ojo==='expulsar' && m.id===ws.id)ws.close(1008,'Sesion finalizada');
    }
  });
  setInterval(presencia,3000).unref();
  // Pide a los anfitriones que se anuncien: así el panel ve las salas aunque nadie abra la lista del juego.
  setInterval(()=>{for(const c of rooms.get(DIRECTORIO)||[])send(c,'{"type":"lista?"}');for(const [k,t] of vetos)if(t<Date.now())vetos.delete(k);},10000).unref();
  setTimeout(presencia,250).unref();
}
const reserved = new Set(['joined','peer-joined','peer-left','error','pong','admin']);
wss.on('connection', ws => {
  ws.id = randomUUID();
  ws.alive = true;
  ws.room = null;
  let credit = 120, last = Date.now();
  const deadline = ws.plazo = setTimeout(() => ws.close(1008, 'join timeout'), 10000);
  ws.on('error', () => ws.terminate());
  ws.on('pong', () => { ws.alive = true; });
  ws.on('close', () => { clearTimeout(deadline); leave(ws); programar(); });
  ws.on('message', (raw, binary) => {
    if (binary) return ws.close(1003, 'JSON only');
    let msg;
    try { msg = JSON.parse(raw.toString('utf8')); }
    catch { return ws.close(1007, 'Invalid JSON'); }
    if (!msg || Array.isArray(msg) || typeof msg.type !== 'string' || !/^[a-zA-Z0-9_.:?-]{1,48}$/.test(msg.type))
      return ws.close(1008, 'Invalid type');
    const now = Date.now();
    credit = Math.min(120, credit + Math.max(0, now - last) * 0.06) - (msg.type === 'join' ? 20 : 1);
    last = now;
    if (credit < 0) return ws.close(1008, 'Too many messages');
    if (msg.type === 'join') {
      if (typeof msg.room !== 'string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(msg.room))
        return ws.close(1008, 'Invalid room');
      if(ws.pendiente)return ws.close(1008,'Espera la sala');
      if(msg.ticket!==undefined){
        if(ws.room || typeof msg.ticket!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(msg.ticket)||!process.connected)
          return ws.close(1008,'Pase no valido');
        ws.pendiente=msg.room;
        puente({ojo:'solicitud',id:ws.id,ticket:msg.ticket});
        return;
      }
      return admitir(ws,msg.room);
    }
    if(ws.readyState!==WebSocket.OPEN)return;
    if (!ws.room || reserved.has(msg.type)) return ws.close(1008, 'Join first or invalid event');
    if (msg.type === 'ping') return send(ws, '{"type":"pong"}');
    if (['token','password','authorization','code','ticket'].some(k => Object.hasOwn(msg,k)))
      return ws.close(1008, 'Do not send credentials');
    if(ws.room===DIRECTORIO&&process.connected)anotar(ws,msg);
    // Solo el servidor decide la sala y el identificador de conexion. En el directorio, «room» es la ficha que anuncia el anfitrión: sin ella nadie ve ninguna sala.
    if(!(ws.room===DIRECTORIO&&msg.type==='sala'))delete msg.room;
    // Con destinatario, sólo a esa conexión de la misma sala: lo que manda cada jugador al anfitrión no se reparte a los demás.
    if(typeof msg.to==='string'){const t=msg.to;delete msg.to;for(const c of rooms.get(ws.room)||[])if(c!==ws&&c.id===t)send(c,JSON.stringify({...msg,from:ws.id}));return;}
    others(ws, { ...msg, from:ws.id });
  });
});
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    if (ws.readyState === WebSocket.OPEN) ws.ping();
  }
}, 25000);
heartbeat.unref();
server.on('error', e => { console.error('Relay ' + host + ':' + port, e.message); process.exit(1); });
server.listen(port, host, () => console.log('HDF relay WS en ' + host + ':' + port));
function shutdown() {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1012, 'Restart');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
