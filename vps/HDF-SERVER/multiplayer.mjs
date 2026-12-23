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
  if (wss.clients.size >= 512) return reject('503 Service Unavailable');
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
  puente({ojo:'presencia',lista});
}
function admitir(ws,room){
  if(ws.readyState!==WebSocket.OPEN)return;
  const members=rooms.get(room)||new Set();
  if(!members.has(ws)&&members.size>=16)return ws.close(1008,'Sala llena');
  const entrando=ws.room!==room;
  if(entrando){leave(ws);ws.room=room;ws.desde=Date.now();rooms.set(room,members);members.add(ws);}
  clearTimeout(ws.plazo);
  send(ws,JSON.stringify({type:'joined',room:ws.room,id:ws.id,peers:[...members].filter(c=>c!==ws).map(c=>c.id)}));
  if(entrando)others(ws,{type:'peer-joined',id:ws.id});
  programar();
}
if(process.send){
  process.on('message',m=>{
    for(const ws of wss.clients){
      if(m.ojo==='respuesta' && m.id===ws.id && ws.pendiente){
        if(!m.uid){ws.close(1008,'Acceso rechazado');continue;}
        ws.uid=m.uid;ws.ref=m.ref;
        const r=ws.pendiente;ws.pendiente=null;admitir(ws,r);
      }
      if(m.ojo==='expulsar' && m.id===ws.id)ws.close(1008,'Sesion finalizada');
    }
  });
  setInterval(presencia,3000).unref();
  setTimeout(presencia,250).unref();
}
const reserved = new Set(['joined','peer-joined','peer-left','error','pong']);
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
    if (!msg || Array.isArray(msg) || typeof msg.type !== 'string' || !/^[a-zA-Z0-9_.:-]{1,48}$/.test(msg.type))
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
    // Solo el servidor decide la sala y el identificador de conexion.
    delete msg.room;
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
