import { crearOjo } from './ojo.mjs';
// API de cuentas de Bullet Storm Royale sobre SQLite3. Sin dependencias: Node 24 o posterior.
//   node servidor-sqlite/api.mjs
// Variables opcionales: PUERTO (8080), ANFITRION (127.0.0.1), DATOS (carpeta), ORIGENES (webs permitidas, con comas),
// CABECERA_IP (sólo detrás de un proxy, p. ej. x-forwarded-for).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { randomBytes, randomInt, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DIA = 86400000, SESION = 30 * DIA, MAX_DOC = 2 * 1024 * 1024;
const SECCIONES = ['profile', 'stats', 'matches', 'social', 'progress', 'settings', 'ui', 'extra'];
const ORIGENES = ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/* ---------------- base de datos ---------------- */
export function abrirBase(archivo) {
  const db = new DatabaseSync(archivo);
  // WAL + FULL: lo confirmado sobrevive a un cierre brusco o a un corte de luz
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(fs.readFileSync(path.join(AQUI, 'esquema.sql'), 'utf8'));
  return db;
}
function transaccion(db, f) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Copia diaria de toda la base; conserva las 30 últimas. */
export async function copiaDiaria(db, carpeta) {
  fs.mkdirSync(carpeta, { recursive: true });
  const destino = path.join(carpeta, `juego-${new Date().toISOString().slice(0, 10)}.sqlite3`);
  if (fs.existsSync(destino)) return;
  await backup(db, destino + '.tmp');
  fs.renameSync(destino + '.tmp', destino);
  const viejas = fs.readdirSync(carpeta).filter(f => /^juego-\d{4}-\d\d-\d\d\.sqlite3$/.test(f)).sort().slice(0, -30);
  for (const f of viejas) fs.rmSync(path.join(carpeta, f));
}

/** Copias que se piden desde el panel: el juego y el propio panel, con fecha y hora. Se guardan las 20 últimas. */
function copiasDe(db, carpeta) {
  const lista = () => fs.existsSync(carpeta) ? fs.readdirSync(carpeta).filter(f => /^(juego|panel)-[\d-]+\.sqlite3$/.test(f)).map(f => { const s = fs.statSync(path.join(carpeta, f)); return { nombre: f, bytes: s.size, fecha: Math.trunc(s.mtimeMs), manual: /-\d{6}\.sqlite3$/.test(f) }; }).sort((a, b) => b.fecha - a.fecha) : [];
  let ocupada = null;
  return { lista, crear: panel => ocupada ??= (async () => {
    fs.mkdirSync(carpeta, { recursive: true }); const t = new Date().toISOString(), marca = t.slice(0, 10) + '-' + t.slice(11, 19).replaceAll(':', '');
    for (const [n, d] of [['panel', panel], ['juego', db]]) { const f = path.join(carpeta, `${n}-${marca}.sqlite3`); await backup(d, f + '.tmp'); fs.renameSync(f + '.tmp', f); const b = new DatabaseSync(f, { readOnly: true }); try { if (b.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('Copia dañada'); } finally { b.close(); } }
    for (const n of ['panel', 'juego']) for (const x of lista().filter(x => x.manual && x.nombre.startsWith(n)).slice(20)) fs.rmSync(path.join(carpeta, x.nombre));
    return lista().find(x => x.nombre === `juego-${marca}.sqlite3`);
  })().finally(() => { ocupada = null; }) };
}

/* ---------------- seguridad ---------------- */
const scryptP = promisify(scrypt), COSTE = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
async function cifrar(secreto) {
  const sal = randomBytes(16);
  return `${sal.toString('hex')}:${(await scryptP(secreto, sal, 32, COSTE)).toString('hex')}`;
}
const FALSO = `${'0'.repeat(32)}:${'0'.repeat(64)}`;   // cuenta inexistente: tarda lo mismo que una real
async function coincide(secreto, guardado) {
  const [sal, h] = (guardado ?? FALSO).split(':').map(x => Buffer.from(x, 'hex'));
  return timingSafeEqual(await scryptP(secreto, sal, 32, COSTE), h) && !!guardado;
}
const sha = t => createHash('sha256').update(t).digest('hex');
const azar = (n, letras) => Array.from({ length: n }, () => letras[randomInt(letras.length)]).join('');
const codigo = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24).match(/.{1,4}/g)?.join('-') ?? '';
/** Mismo cálculo que playerCode() en frontend/platform/session/session.js */
function idPublico(uid) {
  const fnv = s => { let h = 2166136261; for (const c of Buffer.from(s)) h = Math.imul(h ^ c, 16777619) >>> 0; return h; };
  const parte = n => { let s = ''; for (let i = 0; i < 4; i++) { s += LETRAS[n & 31]; n >>>= 5; } return s; };
  return `WSR-${parte(fnv('wsr|' + uid))}-${parte(fnv(uid + '|id'))}`;
}

/* ---------------- errores y validación ---------------- */
class Fallo extends Error { constructor(estado, cuerpo) { super('fallo'); this.estado = estado; this.cuerpo = typeof cuerpo === 'string' ? { ok: false, reason: cuerpo } : cuerpo; } }
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const texto = v => { if (typeof v !== 'string') throw new Fallo(400, 'Faltan datos.'); return v; };
const claveValida = p => { if ([...texto(p)].length < 8 || p.length > 256) throw new Fallo(400, 'La contraseña debe tener al menos 8 caracteres.'); return p; };

function validar(doc, cuenta) {
  const mal = m => { throw new Fallo(400, m); };
  if (!objeto(doc) || doc.schema !== 1) mal('Versión de documento no admitida');
  if (doc.accountId !== cuenta.id) mal('El documento es de otra cuenta');
  if (!Number.isSafeInteger(doc.rev) || doc.rev < 1) mal('Revisión no válida');
  for (const s of SECCIONES) {
    const d = doc[s]?.data;
    const bien = s === 'matches' ? Array.isArray(d) : s === 'profile' ? d === null || objeto(d) : objeto(d);
    if (!bien || typeof doc[s].updatedAt !== 'number') mal('Sección con formato incorrecto: ' + s);
  }
  doc.publicId = cuenta.id_publico;
  const st = doc.stats.data, r = objeto(doc.profile.data?.rank) ? doc.profile.data.rank : {};
  const n = (v, min, max) => Math.trunc(Math.min(max, Math.max(min, Number.isFinite(v) ? v : 0)));
  const partidas = n(st.matches, 0, 1e9);   // la clasificación no acepta cifras imposibles
  return {
    partidas, victorias: n(st.wins, 0, partidas), kills: n(st.kills, 0, partidas * 200), muertes: n(st.deaths, 0, 1e9),
    dano: n(st.damage, 0, partidas * 40000), puntos: n(st.rankPoints, -1e6, partidas * 100),
    rango: String(r.tier ?? '').replace(/[^\p{L}]/gu, '').slice(0, 16), division: n(r.div ?? 1, 0, 5), nivel: n(r.level ?? 1, 0, 1000),
  };
}

/* ---------------- API ---------------- */
export function crearApi(db, { origenes = '', cabeceraIp = '', carpetaCopias = path.join(AQUI, 'datos', 'copias') } = {}) {
  const permitidos = new Set([...ORIGENES, ...origenes.split(',').map(s => s.trim().replace(/\/+$/, '')).filter(s => s && s !== '*')]);
  const cache = new Map(), q = sql => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const contador = new Map();
  const limitar = (clave, max) => {
    const t = Date.now(); let c = contador.get(clave);
    if (contador.size > 20000) for (const [k, v] of contador) if (t - v.t > 60000) contador.delete(k);
    if (!c || t - c.t > 60000) contador.set(clave, c = { t, n: 0 });
    if (++c.n > max) throw new Fallo(429, 'Demasiadas peticiones. Espera un minuto.');
  };

  const leer = id => q('SELECT doc FROM guardados WHERE cuenta=?').get(id)?.doc ?? null;
  function entrar(c, code = null) {
    ojo.permitir(c.id);
    const token = randomBytes(32).toString('hex'), doc = leer(c.id);
    q('DELETE FROM sesiones WHERE caduca<?').run(Date.now());
    q('INSERT INTO sesiones VALUES (?,?,?)').run(sha(token), c.id, Date.now() + SESION);
    return { ok: true, uid: c.id, name: c.nombre, pid: c.id_publico, code, token, doc: doc && JSON.parse(doc) };
  }
  function sesion(req, salir = false) {
    const t = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const s = t && q('SELECT s.token_hash, s.caduca, c.* FROM sesiones s JOIN cuentas c ON c.id=s.cuenta WHERE s.token_hash=? AND s.caduca>?').get(sha(t), Date.now());
    if (!s) throw new Fallo(401, 'La sesión ha caducado. Vuelve a entrar.');
    if (!salir) ojo.permitir(s.id);   // una cuenta suspendida no guarda, no entra en salas ni recibe premios
    if (s.caduca - Date.now() < SESION / 2) q('UPDATE sesiones SET caduca=? WHERE token_hash=?').run(Date.now() + SESION, s.token_hash);
    return s;
  }
  /** 5 fallos seguidos bloquean la cuenta 30 s, 60 s… hasta 15 min. */
  async function comprobar(correo, secreto, columna, motivo) {
    const c = q('SELECT * FROM cuentas WHERE correo=?').get(texto(correo).trim().toLowerCase());
    const falta = (c?.bloqueada_hasta ?? 0) - Date.now();
    if (falta > 0) { const s = Math.ceil(falta / 1000); throw new Fallo(429, { ok: false, reason: `Cuenta bloqueada por intentos fallidos. Espera ${s} s.`, retryAfter: s }); }
    if (!await coincide(secreto, c?.[columna])) {
      if (c) {
        const { fallos } = q('UPDATE cuentas SET fallos=fallos+1 WHERE id=? RETURNING fallos').get(c.id);
        if (fallos >= 5) q('UPDATE cuentas SET fallos=0, nivel_bloqueo=nivel_bloqueo+1, bloqueada_hasta=? WHERE id=?').run(Date.now() + Math.min(900000, 30000 * 2 ** Math.min(c.nivel_bloqueo, 5)), c.id);
      }
      throw new Fallo(401, motivo);
    }
    q('UPDATE cuentas SET fallos=0, nivel_bloqueo=0, bloqueada_hasta=0 WHERE id=?').run(c.id);
    return c;
  }

  /** Guarda el documento y anota versión, objetos, saldo y partidas. Todo o nada. */
  function guardar(cuenta, doc, esperada, origen = '') {
    let viejo = null;
    const r = validar(doc, cuenta), ahora = Date.now(), json = JSON.stringify(doc);
    const resultado = transaccion(db, () => {
      const previo = q('SELECT rev, doc FROM guardados WHERE cuenta=?').get(cuenta.id);
      viejo = previo && JSON.parse(previo.doc);
      if (!previo && esperada !== null) throw new Fallo(404, 'Cuenta sin datos guardados.');
      if (previo && (previo.rev !== esperada || doc.rev <= previo.rev)) throw new Fallo(409, JSON.parse(previo.doc));   // otro equipo guardó antes
      q(`INSERT INTO guardados (cuenta,rev,doc,puntos,victorias,kills,muertes,dano,partidas,rango,division,nivel,actualizado) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(cuenta) DO UPDATE SET rev=excluded.rev, doc=excluded.doc, puntos=excluded.puntos, victorias=excluded.victorias, kills=excluded.kills, muertes=excluded.muertes,
         dano=excluded.dano, partidas=excluded.partidas, rango=excluded.rango, division=excluded.division, nivel=excluded.nivel, actualizado=excluded.actualizado`)
        .run(cuenta.id, doc.rev, json, r.puntos, r.victorias, r.kills, r.muertes, r.dano, r.partidas, r.rango, r.division, r.nivel, ahora);

      // versiones: las 30 últimas y la última de cada día durante 90 días
      q('INSERT INTO versiones VALUES (?,?,?,?)').run(cuenta.id, doc.rev, json, ahora);
      q(`DELETE FROM versiones WHERE cuenta=?1 AND rev NOT IN (SELECT rev FROM versiones WHERE cuenta=?1 ORDER BY rev DESC LIMIT 30)
         AND rev NOT IN (SELECT max(rev) FROM versiones WHERE cuenta=?1 AND fecha>?2 GROUP BY fecha/${DIA})`).run(cuenta.id, ahora - 90 * DIA);

      const p = doc.profile.data ?? {}, antes = viejo?.profile.data ?? {};
      const objetos = [], lista = (tipo, v) => { if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') objetos.push([tipo, x]); };
      for (const [tipo, v] of Object.entries(p.inventory ?? {})) lista(tipo, v);
      for (const [arma, v] of Object.entries(p.armory?.skins ?? {})) lista('skins', Array.isArray(v) ? v.map(s => `${arma}:${s}`) : null);
      lista('parts', p.armory?.parts); lista('paints', p.armory?.paints);
      for (const [tipo, x] of objetos) q('INSERT OR IGNORE INTO objetos VALUES (?,?,?,?)').run(cuenta.id, tipo, x, ahora);

      for (const [moneda, saldo] of Object.entries(p.wallet ?? {})) {
        const cambio = Number(saldo) - (Number(antes.wallet?.[moneda]) || 0);
        if (Number.isFinite(cambio) && cambio) q('INSERT INTO movimientos (cuenta,moneda,cambio,saldo,fecha) VALUES (?,?,?,?,?)').run(cuenta.id, moneda, cambio, Number(saldo), ahora);
      }
      for (const m of doc.matches.data) if (Number.isSafeInteger(m?.ts)) q('INSERT OR IGNORE INTO partidas VALUES (?,?,?)').run(cuenta.id, m.ts, JSON.stringify(m));
      return { ok: true, rev: doc.rev };
    });
    ojo.seguir(cuenta.id, viejo, doc, origen);
    ojo.cambio(cuenta.id,'guardado');
    return resultado;
  }
  /** Vuelve a un guardado anterior como si fuera uno nuevo. La usan el propio jugador y el panel. */
  function restaurar(id, rev) {
    const v = Number.isSafeInteger(rev) && q('SELECT doc FROM versiones WHERE cuenta=? AND rev=?').get(id, rev); if (!v) return null;
    const doc = JSON.parse(v.doc), actual = q('SELECT rev FROM guardados WHERE cuenta=?').get(id).rev, t = Date.now();
    doc.rev = actual + 1; doc.updatedAt = t; for (const s of SECCIONES) doc[s].updatedAt = t;   // así gana a lo que haya en el equipo
    return guardar(q('SELECT * FROM cuentas WHERE id=?').get(id), doc, actual, 'restaurar');
  }
  const ojo=crearOjo({q,Fallo,sesion,cuerpo,limitar,cabeceraIp,permitidos,restaurar,copias:copiasDe(db,carpetaCopias)});

  const publicas = {
    'GET /health': () => { q('SELECT 1').get(); return { ok: true }; },
    'GET /v1/auth/providers': () => ({ google: false }),
    'POST /v1/auth/register': async ({ b }) => {
      const correo = texto(b.email).trim().toLowerCase(), nombre = texto(b.name).trim();
      if (correo.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(correo)) throw new Fallo(400, 'Ese correo no parece válido.');
      if (!/^[\p{L}\p{N}_-]{3,16}$/u.test(nombre)) throw new Fallo(400, 'El nombre debe tener de 3 a 16 letras, números, - o _.');
      const id = 'u' + azar(11, '0123456789abcdefghijklmnopqrstuvwxyz'), code = codigo(azar(12, LETRAS));
      const c = { id, nombre, id_publico: idPublico(id) }, clave = await cifrar(claveValida(b.password)), rec = await cifrar(code);
      const n = q('INSERT INTO cuentas (id,correo,nombre,id_publico,clave_hash,codigo_hash,creada) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(id, correo, nombre, c.id_publico, clave, rec, Date.now());
      if (!n.changes) throw new Fallo(409, 'Ya existe una cuenta con ese correo.');
      ojo.cambio(c.id);
      return entrar(c, code);
    },
    'POST /v1/auth/login': async ({ b }) => entrar(await comprobar(b.email, texto(b.password), 'clave_hash', 'Correo o contraseña incorrectos.')),
    'POST /v1/auth/recover': async ({ b }) => {
      claveValida(b.password);
      const c = await comprobar(b.email, codigo(texto(b.code)), 'codigo_hash', 'Ese código no coincide con la cuenta.');
      const code = codigo(azar(12, LETRAS)), clave = await cifrar(b.password), rec = await cifrar(code);
      transaccion(db, () => {
        q('UPDATE cuentas SET clave_hash=?, codigo_hash=? WHERE id=?').run(clave, rec, c.id);
        q('DELETE FROM sesiones WHERE cuenta=?').run(c.id);
      });
      return entrar(c, code);
    },
    /** Una cuenta suspendida no puede entrar: apela con su correo y su contraseña. */
    'POST /v1/auth/appeal': async ({ b }) => ojo.apelar(await comprobar(b.email, texto(b.password), 'clave_hash', 'Correo o contraseña incorrectos.'), b.text),
    /** Busca jugadores por el principio de su nombre o por su ID completo. Sólo datos que ya se ven en la clasificación. */
    'GET /v1/players': ({ url, req }) => {
      const yo = sesion(req), t = (url.searchParams.get('name') ?? '').trim().slice(0, 24); limitar('buscar|' + yo.id, 30); if ([...t].length < 2) throw new Fallo(400, 'Escribe al menos 2 letras.');
      return { players: q(`SELECT c.nombre AS name, c.id_publico AS publicId, g.rango AS tier, g.division AS div, g.nivel AS level FROM cuentas c LEFT JOIN guardados g ON g.cuenta=c.id
        WHERE c.id<>?1 AND (c.id_publico=upper(?2) OR lower(substr(c.nombre,1,length(?2)))=lower(?2)) ORDER BY length(c.nombre), c.nombre LIMIT 20`).all(yo.id, t) };
    },
    'POST /v1/auth/logout': ({ req }) => { q('DELETE FROM sesiones WHERE token_hash=?').run(sesion(req, true).token_hash); return { ok: true }; },
    'GET /v1/leaderboard': ({ url }) => {
      const col = { points: 'puntos', wins: 'victorias', kills: 'kills', damage: 'dano' }[url.searchParams.get('by') ?? 'points'];
      if (!col) throw new Fallo(400, 'Clasificación desconocida');
      const max = Math.min(100, Math.max(1, Math.trunc(Number(url.searchParams.get('limit'))) || 50)), yo = url.searchParams.get('me');
      const entries = q(`SELECT rank() OVER (ORDER BY g.${col} DESC) AS pos, c.nombre AS name, c.id_publico AS publicId, g.${col} AS value, g.rango AS tier, g.division AS div, g.nivel AS level,
        CAST(g.kills AS REAL)/max(g.muertes,1) AS kd FROM guardados g JOIN cuentas c ON c.id=g.cuenta WHERE g.${col}>0 ORDER BY pos, c.creada LIMIT ?`).all(max);
      const me = yo ? q(`SELECT g.${col} AS value, (SELECT count(*)+1 FROM guardados x WHERE x.${col}>g.${col}) AS pos FROM guardados g JOIN cuentas c ON c.id=g.cuenta WHERE c.id_publico=?`).get(yo) ?? null : null;
      return { entries, me };
    },
  };
  /** Rutas de la propia cuenta: /v1/accounts/{id}[/versiones|/restaurar|/partidas|/movimientos|/objetos] */
  const propias = {
    'GET ': ({ c }) => { const d = leer(c.id); if (!d) throw new Fallo(404, 'Cuenta sin datos guardados.'); return d; },
    'PUT ': ({ c, b, req }) => {
      if (ojo.corte('lectura')) throw new Fallo(503, { ok: false, reason: 'El guardado en la nube está en pausa. Tu progreso sigue en este equipo.', retryAfter: 60 });
      const h = req.headers['if-match'], rev = h === undefined ? null : Number(h.replaceAll('"', ''));
      if (rev !== null && !Number.isSafeInteger(rev)) throw new Fallo(400, 'If-Match no válido');
      return guardar(c, b, rev);
    },
    'GET versiones': ({ c }) => q('SELECT rev, fecha FROM versiones WHERE cuenta=? ORDER BY rev DESC').all(c.id),
    'POST restaurar': ({ c, b }) => {
      const r = restaurar(c.id, b.rev); if (!r) throw new Fallo(404, 'Esa versión no existe.'); return r;
    },
    'GET partidas': ({ c }) => q('SELECT datos FROM partidas WHERE cuenta=? ORDER BY fecha DESC').all(c.id).map(x => JSON.parse(x.datos)),
    'GET movimientos': ({ c }) => q('SELECT moneda, cambio, saldo, fecha FROM movimientos WHERE cuenta=? ORDER BY id DESC').all(c.id),
    'GET objetos': ({ c }) => q('SELECT tipo, objeto, obtenido FROM objetos WHERE cuenta=? ORDER BY obtenido, tipo, objeto').all(c.id),
  };

  async function cuerpo(req, max) {
    const partes = []; let n = 0;
    for await (const p of req) { if ((n += p.length) > max) throw new Fallo(413, 'Datos demasiado grandes.'); partes.push(p); }
    let b; try { b = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { throw new Fallo(400, 'JSON no válido.'); }
    if (!objeto(b)) throw new Fallo(400, 'JSON no válido.');
    return b;
  }
  async function atender(req) {
    const url = new URL(req.url, 'http://x'), ip = (cabeceraIp && req.headers[cabeceraIp]?.split(',').at(-1).trim()) || req.socket.remoteAddress;
    const esAuth = url.pathname.startsWith('/v1/auth/');
    if (url.pathname !== '/health') limitar(`${esAuth ? 'auth' : 'api'}|${ip}`, esAuth ? 20 : 240);
    const m = /^\/v1\/accounts\/([a-z0-9]{1,16})(?:\/([a-z]+))?$/.exec(url.pathname);
    const lista = m ? propias : publicas, clave = m ? `${req.method} ${m[2] ?? ''}` : `${req.method} ${url.pathname}`;
    if (!Object.hasOwn(lista, clave)) throw new Fallo(404, 'No existe.');
    const x = { req, url };
    if (m) { x.c = sesion(req); if (x.c.id !== m[1]) throw new Fallo(403, 'Esa cuenta no es tuya.'); }
    if (req.method !== 'GET' && !clave.endsWith('/logout')) x.b = await cuerpo(req, m ? MAX_DOC : 8192);
    return lista[clave](x);
  }
  return http.createServer(async (req, res) => {
    if(await ojo.atender(req,res))return;
    const o = req.headers.origin, h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'Origin' };
    if (permitidos.has(o)) Object.assign(h, { 'access-control-allow-origin': o, 'access-control-allow-methods': 'GET, POST, PUT', 'access-control-allow-headers': 'authorization, content-type, if-match', 'access-control-max-age': '3600' });
    if (req.method === 'OPTIONS') return res.writeHead(204, h).end();
    let estado = 200, r;
    try { r = await atender(req); } catch (e) {
      if (e instanceof Fallo) { estado = e.estado; r = e.cuerpo; if (estado === 413) h.connection = 'close'; }
      else { console.error('[api]', e); estado = 503; r = { ok: false, reason: 'El servidor no puede acceder a los datos ahora mismo. Inténtalo en un momento.' }; }
    }
    res.writeHead(estado, h).end(typeof r === 'string' ? r : JSON.stringify(r));
  });
}

/* ---------------- arranque ---------------- */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const e = process.env, datos = e.DATOS || path.join(AQUI, 'datos'), puerto = Number(e.PUERTO) || 8080, anfitrion = e.ANFITRION || '127.0.0.1';
  fs.mkdirSync(datos, { recursive: true });
  const db = abrirBase(path.join(datos, 'juego.sqlite3'));
  const copiar = () => copiaDiaria(db, path.join(datos, 'copias')).catch(x => console.error('[copia]', x));
  await copiar(); setInterval(copiar, 3600000).unref();
  const api = crearApi(db, { origenes: e.ORIGENES, cabeceraIp: e.CABECERA_IP?.toLowerCase(), carpetaCopias: path.join(datos, 'copias') });
  api.listen(puerto, anfitrion, () => console.log(`API de cuentas en http://${anfitrion}:${puerto}  ·  base de datos: ${path.join(datos, 'juego.sqlite3')}`));
  const parar = () => { api.close(() => { db.close(); process.exit(0); }); api.closeAllConnections(); };
  process.on('SIGINT', parar); process.on('SIGTERM', parar);
}