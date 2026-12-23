// Conexión del panel. Sustituye al conector de sólo consulta y mantiene su misma forma.
// La sesión vive en memoria: el acceso dura 15 minutos y se renueva solo mientras haya actividad.
const DIRECCION = 'https://ojo-de-dios-hdf.zap.cloud';
export const API = 'https://apidatabase.zap.cloud';
const INACTIVIDAD = 30 * 60e3;
let s = null;   // { token, renovar, caduca, tope, actividad, parar, avisar }

const fallo = (m, status) => Object.assign(Error(m), { status });
async function enviar(b, { señal, plazo = 15000, crudo } = {}) {
  const c = { 'Content-Type': 'application/json' }; if (s && b.op !== 'entrar' && b.op !== 'renovar') c.Authorization = 'Bearer ' + s.token;
  const r = await fetch(DIRECCION, { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', headers: c, body: JSON.stringify(b), signal: señal ?? AbortSignal.timeout(plazo) });
  if (crudo && r.ok) return r;
  if (!r.headers.get('content-type')?.includes('application/json')) throw fallo('Revisa Caddy. Se esperaba una respuesta JSON.');
  const v = await r.json(); if (!r.ok || !v.ok) throw fallo(v.reason || 'HTTP ' + r.status, r.status); return v;
}
function terminar() { const x = s; if (!x) return; cerrar(); x.avisar?.('sesion-finalizada'); }
function cerrar() { s?.parar?.(); clearTimeout(s?.reloj); s = null; globalThis.OjoYo = null; }
let renovando = null;
function renovar() {
  return renovando ??= (async () => { const yo = s; try { const v = await enviar({ op: 'renovar', renovar: yo.renovar }); if (s === yo) { Object.assign(s, { token: v.token, renovar: v.renovar, caduca: v.caduca }); programar(); } }
    catch (e) { if (e.status === 401 && s === yo) terminar(); throw e; } finally { renovando = null; } })();
}
function programar() { clearTimeout(s.reloj); const yo = s; s.reloj = setTimeout(function otra() { if (s !== yo) return; if (Date.now() - s.actividad > INACTIVIDAD) return; renovar().catch(() => { if (s === yo && Date.now() < s.caduca - 15000) s.reloj = setTimeout(otra, 10000); }); }, Math.max(5000, s.caduca - Date.now() - 90000)); }
/** Pide algo al servidor. Si el acceso acaba de caducar, renueva una vez y repite. */
export async function pedir(op, datos = {}, o = {}) {
  if (!s) throw fallo('Inicia sesión.', 401);
  try { const r = await enviar({ ...datos, op }, o); return o.crudo ? r : r.datos; }
  catch (e) { if (e.status !== 401 || !s) throw e; await renovar(); const r = await enviar({ ...datos, op }, o); return o.crudo ? r : r.datos; }
}
async function* eventos(r) {
  const lector = r.body.getReader(), dec = new TextDecoder(); let t = '';
  try { for (;;) { const { value, done } = await lector.read(); if (done) return; t += dec.decode(value, { stream: true }); let i; while ((i = t.indexOf('\n\n')) >= 0) { const l = t.slice(0, i); t = t.slice(i + 2); yield l.startsWith('data: ') ? JSON.parse(l.slice(6)) : null; } } } finally { lector.cancel().catch(() => {}); }
}
/** Mensaje a la Terminal: la respuesta llega por partes. */
export async function conversar(texto, recibir, señal) { const r = await pedir('terminal', { texto }, { crudo: true, señal }); for await (const e of eventos(r)) if (e) recibir(e); }

function escuchar(recibir, estado) {
  let parado = false, corte, espera, intentos = 0; const yo = s;
  (async function conectar() {
    if (parado) return; corte = new AbortController(); let reloj; const pulso = () => { clearTimeout(reloj); reloj = setTimeout(() => corte.abort(), 40000); };
    try {
      if (Date.now() > yo.caduca - 5000) await renovar(); pulso();
      const r = await fetch(DIRECCION, { headers: { Accept: 'text/event-stream', Authorization: 'Bearer ' + yo.token }, credentials: 'omit', redirect: 'error', cache: 'no-store', signal: corte.signal });
      if (r.status === 401) { await renovar(); throw 0; } if (!r.ok) throw 0;
      for await (const e of eventos(r)) { pulso(); if (parado) return; if (!e) continue; if (e.tipo === 'inicio') { intentos = 0; estado('conectado'); } if (e.tipo === 'sesion-finalizada') return terminar(); recibir(e); dispatchEvent(new CustomEvent('ojo:aviso', { detail: e })); }
    } catch { /* se reintenta abajo */ } finally { clearTimeout(reloj); corte.abort(); if (!parado && s === yo) { estado('reconectando'); espera = setTimeout(conectar, Math.min(30000, 1000 * 2 ** Math.min(intentos++, 6))); } }
  })();
  return () => { parado = true; clearTimeout(espera); corte?.abort(); };
}
globalThis.OjoConector = () => ({
  async entrar(clave) {
    const v = await enviar({ op: 'entrar', clave, usuario: document.getElementById('usuario')?.value ?? '' }, { plazo: 20000 });
    cerrar(); s = { token: v.token, renovar: v.renovar, caduca: v.caduca, tope: v.tope, actividad: Date.now() }; programar();
    globalThis.OjoYo = { usuario: v.usuario, rol: v.rol, permisos: v.permisos }; dispatchEvent(new Event('ojo:dentro')); return { caduca: Date.now() + INACTIVIDAD };
  },
  consultar: (op, datos) => pedir(op, datos),
  escuchar(recibir, estado = () => {}) { s.avisar = estado; s.parar = escuchar(recibir, estado); return s.parar; },
  async salir() { const x = s; s?.parar?.(); if (x) x.avisar = null; try { if (x) await enviar({ op: 'salir' }); } finally { if (s === x) cerrar(); } },
});
// La actividad de la persona, no la de la página, es la que mantiene abierta la sesión.
let ultima = 0;
for (const t of ['pointerdown', 'keydown', 'wheel']) addEventListener(t, () => { if (!s || Date.now() - ultima < 5000) return; ultima = s.actividad = Date.now(); const j = globalThis.Ojo?.j; if (j?.ses) { j.ses.fin = Math.min(Date.now() + INACTIVIDAD, s.tope); j.ses.av = 0; } if (Date.now() > s.caduca - 90000) renovar().catch(() => {}); }, { passive: true, capture: true });
