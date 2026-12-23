// Módulo ES para WebView / Tauri / Node 24+. No guarda credenciales en disco.
export const PRODUCCION = Object.freeze({
  api: 'https://apidatabase.zap.cloud',
  ws: 'wss://bulletstromroyalemultiplayer.zap.cloud/'
});
export const LOCAL = Object.freeze({ api:'http://127.0.0.1:8080', ws:'ws://127.0.0.1:7777/' });

export class ErrorHDF extends Error {
  constructor(status, message, body) {
    super(message);
    this.name = 'ErrorHDF';
    this.status = status;
    this.temporal = [0, 429, 502, 503, 504].includes(status);
    if (status === 409 && body?.schema === 1) this.remoto = body;
    if (body?.retryAfter) this.retryAfter = body.retryAfter;
  }
}
async function httpJSON(url, { method='GET', body, token, rev, timeout=12000 } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (rev !== undefined) headers['If-Match'] = '"' + rev + '"';
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const res = await fetch(url, { method, headers, body:payload, signal:abort.signal,
      cache:'no-store', credentials:'omit', redirect:'error' });
    if ([502,503,504].includes(res.status)) {
      await res.body?.cancel().catch(() => {});
      throw new ErrorHDF(res.status, 'Servicio temporalmente no disponible (HTTP ' + res.status + ').');
    }
    const raw = await res.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new ErrorHDF(res.status, 'Respuesta inesperada, HTTP ' + res.status); }
    if (!res.ok) throw new ErrorHDF(res.status, data?.reason ||
      (res.status === 409 ? 'Otro equipo ha guardado antes. Revisa la versión del servidor.' : 'HTTP ' + res.status), data);
    return data;
  } catch (e) {
    if (e instanceof ErrorHDF) throw e;
    throw new ErrorHDF(0, abort.signal.aborted ? 'Tiempo de espera agotado.' : 'No se pudo contactar con el servicio. Revisa red, TLS y origen.');
  } finally { clearTimeout(timer); }
}
export function cuentas(destino = PRODUCCION) {
  const solicitar = (ruta, opciones) => httpJSON(destino.api + ruta, opciones);
  const auth = (metodo, body) => solicitar('/v1/auth/' + metodo, { method:'POST', body });
  function ruta(s) {
    if (!s?.token || !/^[a-z0-9]{1,16}$/.test(s.uid)) throw new Error('Sesión incompleta');
    return '/v1/accounts/' + s.uid;
  }
  return {
    salud: () => solicitar('/health'),
    proveedores: () => solicitar('/v1/auth/providers'),
    clasificacion: () => solicitar('/v1/leaderboard'),
    registrar: (email, name, password) => auth('register', {email, name, password}),
    entrar: (email, password) => auth('login', {email, password}),
    recuperar: (email, code, password) => auth('recover', {email, code, password}),
    salir: s => solicitar('/v1/auth/logout', {method:'POST', token:s.token}),
    ticket: s => solicitar(ruta(s) + '/ticket', {method:'POST',token:s.token}),
    cargar: s => solicitar(ruta(s), {token:s.token}),
    versiones: s => solicitar(ruta(s) + '/versiones', {token:s.token}),
    // El borrador conserva la revisión leída. Solo avanza si el servidor confirma la escritura.
    async guardar(s, borrador) {
      const rev = borrador.rev;
      if (borrador.schema !== 1 || borrador.accountId !== s.uid || !Number.isSafeInteger(rev) || rev < 0)
        throw new Error('Documento o revisión de origen no válidos.');
      const doc = structuredClone(borrador);
      doc.rev = rev + 1;
      doc.updatedAt = Date.now();
      const r = await solicitar(ruta(s), { method:'PUT', token:s.token, body:doc, rev:rev || undefined });
      if (!r?.ok || r.rev !== doc.rev) throw new Error('Guardado sin confirmar. Vuelve a leer el servidor.');
      return doc;
    }
  };
}
export function documentoNuevo(s) {
  const updatedAt = Date.now();
  const doc = { schema:1, accountId:s.uid, publicId:s.pid, rev:0, updatedAt };
  for (const section of ['profile','stats','matches','social','progress','settings','ui','extra'])
    doc[section] = { updatedAt, data:section === 'matches' ? [] : {} };
  return doc;
}
export function nuevaSala() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}
export function saludRelay(destino = PRODUCCION) {
  return httpJSON(destino.ws.replace(/^ws/, 'http').replace(/\/$/, '') + '/health', { timeout:4000 });
}

// El navegador normalmente oculta el estado HTTP del upgrade. La sonda HTTP es independiente.
export function conectarSala(room, { destino=PRODUCCION, estado=()=>{}, mensaje=()=>{}, obtenerTicket } = {}) {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(room) || typeof room !== 'string') throw new Error('Código de sala no válido.');
  let socket, fin = false, listo = false, intentos = 0, reloj, reintento, estable, latido, ultimo;
  function limpiar() {
    clearTimeout(reloj); clearTimeout(estable); clearInterval(latido);
    listo = false;
  }
  function fallo(ws, codigo, motivo) {
    if (fin || socket !== ws) return;
    limpiar();
    socket = undefined;
    if (ws && ws.readyState < 2) ws.close();
    if ([1002,1003,1007,1008,1009].includes(codigo)) {
      fin = true;
      estado({ fase:'rechazada', codigo, motivo });
      return;
    }
    const ms = Math.round(Math.min(30000, 1000 * 2 ** Math.min(intentos++,6)) * (0.75 + Math.random() * 0.25));
    reintento = setTimeout(abrir, ms);
    estado({ fase:'reconectando', codigo, motivo, ms });
    const turno = intentos;
    if (turno === 1 || turno % 4 === 0) saludRelay(destino).catch(e => {
      if (!fin && !listo && turno === intentos) estado({ fase:'diagnostico', http:e.status, motivo:e.message });
    });
  }
  async function abrir() {
    if (fin) return;
    let ticket;
    if(obtenerTicket){
      try{
        ticket=(await obtenerTicket()).ticket;
        if(!ticket)throw new Error('Sin pase de sala');
      }catch(e){
        if(fin)return;
        if(e.status===401||e.status===403){fin=true;estado({fase:'rechazada',motivo:'La sesión no es válida. Vuelve a entrar.'});return;}
        fallo(undefined,1006,'No se pudo validar la cuenta.');return;
      }
      if(fin)return;
    }
    let ws;
    try { socket = ws = new WebSocket(destino.ws); }
    catch { fin = true; estado({ fase:'rechazada', motivo:'WebSocket bloqueado o URL incorrecta.' }); return; }
    reloj = setTimeout(() => fallo(ws, 1006, 'Sin confirmación de sala.'), 10000);
    ws.onopen = () => {
      if (socket === ws && !fin) ws.send(JSON.stringify({type:'join',room,ticket}));
    };
    ws.onerror = () => { /* onclose o el temporizador hacen un único reintento. */ };
    ws.onclose = e => fallo(ws, e.code, e.reason || 'Conexión interrumpida');
    ws.onmessage = e => {
      if (fin || socket !== ws) return;
      let data;
      try { data = JSON.parse(e.data); } catch { return fallo(ws,1007,'JSON no válido'); }
      if (!data || typeof data.type !== 'string') return;
      ultimo = Date.now();
      if (data.type === 'joined' && data.room === room && !listo) {
        clearTimeout(reloj);
        listo = true;
        estable = setTimeout(() => { intentos = 0; }, 10000);
        latido = setInterval(() => {
          if (Date.now() - ultimo > 35000) return fallo(ws,1006,'Sin respuesta del relay');
          if (ws.readyState === 1) ws.send('{"type":"ping"}');
        }, 15000);
        estado({ fase:'en-sala', room, id:data.id, peers:data.peers || [] });
      } else if (listo && data.type !== 'pong') mensaje(data);
    };
    estado({ fase:'conectando' });
  }
  const control = {
    get listo() { return listo; },
    enviar(evento) {
      if (!listo || socket?.readyState !== 1 || socket.bufferedAmount > 256 * 1024) return false;
      if (!evento || typeof evento.type !== 'string' || ['join','joined','peer-joined','peer-left','error','ping','pong'].includes(evento.type))
        throw new Error('Evento de juego no válido.');
      const texto = JSON.stringify(evento);
      if (new TextEncoder().encode(texto).length > 16384) throw new Error('El mensaje supera 16 KiB.');
      socket.send(texto);
      return true;
    },
    cerrar() {
      if (fin) return;
      fin = true;
      clearTimeout(reintento); limpiar();
      socket?.close(1000,'Salir');
      estado({ fase:'cerrada' });
    }
  };
  queueMicrotask(abrir);
  return control;
}
