// El juego visto desde el panel: configuración en vivo, saldos, inventario, sanciones, premios, partidas y actividad.
//   El juego pregunta en  GET /v1/live · POST /v1/live/me · POST /v1/live/match · POST /v1/codes · POST /v1/report
//   El panel usa las operaciones de OPS (ver index.mjs). Todo se guarda en ojo.sqlite3; juego.sqlite3 sólo cambia al restaurar una cuenta.
// El perfil lo guarda el juego de cada jugador. Por eso los saldos y artículos no se escriben aquí: se mandan como envíos que el juego
// aplica una sola vez, y quedan entregados cuando el guardado del jugador dice que ya los tiene.
import { azar } from './base.mjs';
import { PREMIOS, mejoras, revisar as revisarEconomia } from './economia.mjs';

export const DIA = 86_400_000;
const EN_LINEA = 90_000, PARTIDA_IDA = 30_000, MIRANDO = 12_000, CUADROS = [120, 9000], MAX_DIAM = 5000, MAX_ORO = 1_000_000;
/** Permiso que pide cada parte de la configuración en vivo. */
export const PERMISO_SECCION = { arma: 'ajustes', f: 'ajustes', o: 'ajustes', prueba: 'ajustes', items: 'contenido', eco: 'contenido', eventos: 'contenido', aviso: 'contenido', corte: 'emergencia', itemCrash: 'emergencia', colas: 'emergencia', mant: 'infra', secciones: 'emergencia', mapas: 'emergencia', reglas: 'ajustes' };
/** Mapas que conoce el juego (frontend/game/live/secciones.js). */
export const MAPAS = ['estacion-07', 'fortaleza-del-canon', 'metropolis-en-ruinas', 'mina-de-cristal', 'arena-palacio', 'gran-navio', 'aeropuerto-internacional', 'campo-dunas'];
/** Sin estas pantallas no se podría jugar: se apagan sus partes, no ellas. */
const FIJAS = new Set(['login', 'partida']);
/** Lo que todo jugador lleva de serie: si se desactivara, el juego no tendría con qué sustituirlo. */
export const SIEMPRE = new Set(['w:w1', 'w:w9', 'w:w21', 'w:Frag', 't:tactico', 's:normal', 'e:em_saludo', 'x:dx_voxel']);
const ORDENES = ['congelar', 'congelar-jugador', 'curar', 'quitar', 'fin', 'empate', 'reiniciar', 'anuncio', 'regla', 'bot'];
const ESQUEMA = `
CREATE TABLE IF NOT EXISTS vivo (id INTEGER PRIMARY KEY CHECK (id=1), rev INTEGER NOT NULL, doc TEXT NOT NULL) STRICT;
INSERT OR IGNORE INTO vivo VALUES (1,1,'{}');
CREATE TABLE IF NOT EXISTS vivo_historial (rev INTEGER PRIMARY KEY, doc TEXT NOT NULL, fecha INTEGER NOT NULL, por TEXT NOT NULL, nota TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS jugadores (cuenta TEXT PRIMARY KEY, visto INTEGER NOT NULL DEFAULT 0, bloqueada INTEGER NOT NULL DEFAULT 0, nota TEXT NOT NULL DEFAULT '') STRICT;
CREATE TABLE IF NOT EXISTS sanciones (id INTEGER PRIMARY KEY, cuenta TEXT NOT NULL, fecha INTEGER NOT NULL, tipo TEXT NOT NULL, hasta INTEGER, motivo TEXT NOT NULL, por TEXT NOT NULL, levantada INTEGER) STRICT;
CREATE INDEX IF NOT EXISTS sanciones_cuenta ON sanciones (cuenta);
CREATE TABLE IF NOT EXISTS envios (id INTEGER PRIMARY KEY AUTOINCREMENT, cuenta TEXT NOT NULL, lote TEXT NOT NULL, tipo TEXT NOT NULL, titulo TEXT NOT NULL, grupo TEXT NOT NULL DEFAULT '', diamantes INTEGER NOT NULL DEFAULT 0, oro INTEGER NOT NULL DEFAULT 0, dar TEXT, quitar TEXT, fecha INTEGER NOT NULL, vence INTEGER NOT NULL, estado TEXT NOT NULL DEFAULT 'pendiente', hecho INTEGER) STRICT;
CREATE INDEX IF NOT EXISTS envios_cuenta ON envios (cuenta,estado);
CREATE INDEX IF NOT EXISTS envios_lote ON envios (lote);
CREATE TABLE IF NOT EXISTS libro (id INTEGER PRIMARY KEY, cuenta TEXT NOT NULL, fecha INTEGER NOT NULL, tipo TEXT NOT NULL, diamantes INTEGER NOT NULL, oro INTEGER NOT NULL, objetos TEXT NOT NULL, estado TEXT NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS libro_cuenta ON libro (cuenta,fecha);
CREATE INDEX IF NOT EXISTS libro_fecha ON libro (fecha);
CREATE TABLE IF NOT EXISTS reportes (id INTEGER PRIMARY KEY, fecha INTEGER NOT NULL, contra TEXT NOT NULL, autor TEXT NOT NULL, motivo TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'abierto') STRICT;
CREATE TABLE IF NOT EXISTS solicitudes (id INTEGER PRIMARY KEY, fecha INTEGER NOT NULL, autor TEXT NOT NULL, cuenta TEXT NOT NULL, diamantes INTEGER NOT NULL, oro INTEGER NOT NULL, motivo TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS codigos (codigo TEXT PRIMARY KEY, diamantes INTEGER NOT NULL, oro INTEGER NOT NULL, usos INTEGER NOT NULL DEFAULT 0, maximo INTEGER NOT NULL, vence INTEGER NOT NULL, activo INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS codigos_usos (codigo TEXT NOT NULL, cuenta TEXT NOT NULL, PRIMARY KEY (codigo,cuenta)) STRICT;
CREATE TABLE IF NOT EXISTS actividad (dia INTEGER NOT NULL, cuenta TEXT NOT NULL, PRIMARY KEY (dia,cuenta)) STRICT;
CREATE TABLE IF NOT EXISTS dias (dia INTEGER PRIMARY KEY, partidas INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS armas (arma TEXT PRIMARY KEY, usos INTEGER NOT NULL, victorias INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS pulsos (fecha INTEGER PRIMARY KEY, conectados INTEGER NOT NULL, partidas INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS apelaciones (id INTEGER PRIMARY KEY, sancion INTEGER NOT NULL UNIQUE, cuenta TEXT NOT NULL, fecha INTEGER NOT NULL, texto TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'abierta', respuesta TEXT NOT NULL DEFAULT '', por TEXT, resuelta INTEGER) STRICT;
CREATE TABLE IF NOT EXISTS bienvenidas (cuenta TEXT PRIMARY KEY, fecha INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS ganado (cuenta TEXT NOT NULL, dia INTEGER NOT NULL, oro INTEGER NOT NULL DEFAULT 0, diamantes INTEGER NOT NULL DEFAULT 0, articulos INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (cuenta,dia)) STRICT;
CREATE TABLE IF NOT EXISTS senales (id INTEGER PRIMARY KEY, cuenta TEXT NOT NULL, fecha INTEGER NOT NULL, tiros INTEGER NOT NULL, aciertos INTEGER NOT NULL, cabezas INTEGER NOT NULL, reaccion INTEGER, muestras INTEGER NOT NULL, vmax REAL NOT NULL, riesgo INTEGER NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS senales_cuenta ON senales (cuenta,fecha);`;

const esObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const limpiar = (v, max) => [...(typeof v === 'string' ? v : '').replace(/\p{Cc}/gu, ' ').trim()].slice(0, max).join('');
const entero = v => Number.isSafeInteger(v) ? v : 0;
const entre = (v, a, b) => Math.min(b, Math.max(a, v));
export const cantidad = (d, o) => [[d, 'Diamantes'], [o, 'Oro']].filter(x => x[0]).map(([n, u]) => `${n > 0 ? '+' : ''}${n} ${u}`).join(' / ');
/** Mezcla `cambios` en `doc`: null borra la clave y las listas se sustituyen enteras (RFC 7396). */
export function mezclar(doc, cambios) {
  if (!esObj(cambios)) return cambios; const r = esObj(doc) ? { ...doc } : {};
  for (const [k, v] of Object.entries(cambios)) { if (v === null) delete r[k]; else r[k] = mezclar(r[k], v); } return r;
}
/** Datos que manda un juego: sólo números, sí/no y textos cortos sin marcas. Nunca llegan tal cual al panel. */
function inocuo(v, n = 0) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0; if (typeof v === 'boolean' || v === null) return v;
  if (typeof v === 'string') return limpiar(v.replace(/[<>&"'`]/g, ''), 60); if (n > 5 || typeof v !== 'object') return null;
  if (Array.isArray(v)) return v.slice(0, 64).map(x => inocuo(x, n + 1));
  return Object.fromEntries(Object.entries(v).slice(0, 40).filter(([k]) => /^[a-zA-Z]\w{0,20}$/.test(k) && k !== 'constructor').map(([k, x]) => [k, inocuo(x, n + 1)]));
}
const numeros = (v, n = 0) => typeof v === 'number' ? Number.isFinite(v) : n < 3 && Array.isArray(v) && v.length <= 64 && v.every(x => numeros(x, n + 1));
/** Indicios, no pruebas: reacción, tiros a la cabeza, precisión y velocidad fuera de lo humano. */
export function riesgoDe(a, tope = 7.25) {
  const cab = a.aciertos ? a.cabezas / a.aciertos * 100 : 0, pre = a.tiros ? a.aciertos / a.tiros * 100 : 0;
  return (a.reaccion != null && a.reaccion < 120 && a.muestras >= 4 ? 50 : 0) + (cab > 55 && a.aciertos >= 15 ? 25 : 0) + (pre > 80 && a.tiros >= 40 ? 15 : 0) + (a.vmax > tope * 2.6 ? 10 : 0);
}
function propiedad(doc) {
  const p = doc?.profile?.data ?? {}, r = new Set(), poner = (pre, l) => { if (Array.isArray(l)) for (const x of l) if (typeof x === 'string' && x.length <= 60) r.add(pre + x); };
  poner('w:', p.inventory?.weapons); poner('t:', p.inventory?.themes); poner('e:', p.inventory?.cosmetics?.emotes); poner('x:', p.inventory?.cosmetics?.deathFx); poner('m:', p.armory?.parts); poner('f:', p.armory?.paints);
  if (esObj(p.armory?.skins)) for (const [w, l] of Object.entries(p.armory.skins)) poner(`s:${w}:`, l); return r;
}

export function crearJuego(ctl, { error, emitir, limitar, cuerpo, puente, avisos }) {
  const { db, q, tx, auditar } = ctl, { q: j, sesion, filtro, ids, presentes, guardar, copias, red } = puente; db.exec(ESQUEMA);
  const partidas = new Map(); let config = null;
  const cfg = () => config ??= (r => ({ rev: r.rev, doc: JSON.parse(r.doc) }))(q('SELECT rev,doc FROM vivo WHERE id=1').get());
  const corte = k => cfg().doc.corte?.[k] === true;
  const cuentaDe = b => (typeof b.uid === 'string' && b.uid.length <= 32 && j(`SELECT c.id,c.nombre,c.id_publico AS pid FROM cuentas c WHERE ${filtro} AND c.id=?`).get(ids, b.uid)) || error(404, 'Esa cuenta ya no existe.');
  const nombres = () => new Map(j('SELECT id,nombre,id_publico AS pid FROM cuentas').all().map(c => [c.id, c]));
  const motivo = b => { const m = limpiar(b.motivo, 240); if ([...m].length < 4) error(400, 'Escribe un motivo de al menos 4 caracteres.'); return m; };
  const articulo = v => v === undefined || v === null || v === '' ? null : typeof v === 'string' && v.length <= 60 && /^[wtexsmfcv]:[\w:.-]+$/.test(v) ? v : error(400, 'Artículo no válido.');
  const avisarJuego = () => emitir({ tipo: 'envio' });
  const alPanel = tipo => emitir({ tipo }, true);

  /* ---------------- configuración en vivo ---------------- */
  function revisar(v, n = 0) {
    if (n > 7) error(400, 'La configuración tiene demasiados niveles.');
    if (typeof v === 'number') { if (!Number.isFinite(v)) error(400, 'Número no válido.'); } else if (typeof v === 'string') { if (v.length > 400) error(400, 'Texto demasiado largo.'); }
    else if (Array.isArray(v)) { if (v.length > 200) error(400, 'Lista demasiado larga.'); v.forEach(x => revisar(x, n + 1)); }
    else if (esObj(v)) for (const [k, x] of Object.entries(v)) { if (!/^[\w:.-]{1,60}$/.test(k) || ['__proto__', 'constructor', 'prototype'].includes(k)) error(400, 'Nombre no válido en la configuración.'); revisar(x, n + 1); }
    else if (v !== null && typeof v !== 'boolean') error(400, 'Valor no válido en la configuración.');
  }
  function ponerConfig(doc, yo, nota) {
    const t = JSON.stringify(doc); if (t.length > 400_000) error(400, 'La configuración ocupa demasiado.'); const antes = cfg();
    tx(() => { q('INSERT OR REPLACE INTO vivo_historial VALUES (?,?,?,?,?)').run(antes.rev, JSON.stringify(antes.doc), Date.now(), yo.usuario, nota); q('DELETE FROM vivo_historial WHERE rev<=?').run(antes.rev - 60); q('UPDATE vivo SET doc=?,rev=rev+1 WHERE id=1').run(t); });
    config = null; emitir({ tipo: 'live', version: cfg().rev }); return { rev: cfg().rev };
  }
  function publicar(b, yo) {
    const c = b.cambios; if (!esObj(c) || !Object.keys(c).length) error(400, 'No hay cambios.'); revisar(c);
    for (const k of Object.keys(c)) { if (!Object.hasOwn(PERMISO_SECCION, k)) error(400, 'Sección desconocida.'); if (!yo.permisos.includes(PERMISO_SECCION[k])) error(403, 'Tu rol no permite esta acción.'); }
    for (const [k, v] of Object.entries(esObj(c.items) ? c.items : {})) { if (k !== 'cofre' && !articulo(k)) error(400, 'Artículo no válido.'); if (v?.activo === false && SIEMPRE.has(k)) error(400, 'Ese artículo es el de serie: el juego lo necesita para todos los jugadores.'); if (v?.precio != null && !(Number.isInteger(v.precio) && v.precio >= 0 && v.precio <= MAX_ORO)) error(400, 'Precio no válido.'); }
    if (typeof c.itemCrash === 'string' && SIEMPRE.has(c.itemCrash)) error(400, 'Ese artículo es el de serie: no se puede bloquear.');
    if (c.eventos !== undefined && c.eventos !== null && !(Array.isArray(c.eventos) && c.eventos.every(e => esObj(e) && Number.isSafeInteger(e.id) && Number.isSafeInteger(e.ini) && Number.isSafeInteger(e.fin) && e.ini < e.fin && ['XP', 'Tienda', 'Torneo'].includes(e.tipo) && limpiar(e.nombre, 60)))) error(400, 'Revisa el nombre, el tipo y las fechas del evento.');
    if (c.secciones != null) { if (!esObj(c.secciones)) error(400, 'Secciones no válidas.'); for (const [k, v] of Object.entries(c.secciones)) { if (!/^[a-z][\w-]*(\.[\w-]+)?$/.test(k) || !(v === null || typeof v === 'boolean')) error(400, 'Sección del juego no válida.'); if (v === false && FIJAS.has(k)) error(400, 'Esa pantalla no se puede apagar entera: apaga sus partes o usa el mantenimiento.'); } }
    if (c.mapas != null) {
      if (!esObj(c.mapas) || Object.entries(c.mapas).some(([k, v]) => !MAPAS.includes(k) || !(v === null || typeof v === 'boolean'))) error(400, 'Mapa no válido.');
      const m = mezclar(cfg().doc.mapas, c.mapas); if (MAPAS.filter(k => k !== 'campo-dunas').every(k => m[k] === false)) error(400, 'Deja al menos un mapa de partida encendido.');
    }
    if (c.reglas != null) {
      const v = c.reglas, b = v?.bienvenida; if (!esObj(v) || Object.keys(v).some(k => !['accesorios', 'estricta', 'sala', 'bienvenida'].includes(k))) error(400, 'Regla desconocida.');
      if (v.accesorios != null && !['todos', 'hierro', 'ninguno'].includes(v.accesorios)) error(400, 'Elige qué accesorios se permiten.'); if (v.estricta != null && typeof v.estricta !== 'boolean') error(400, 'Valor no válido.');
      if (v.sala != null && !(Number.isInteger(v.sala) && v.sala >= 16 && v.sala <= 32)) error(400, 'Las salas admiten de 16 a 32 conexiones.');
      if (b != null && !(esObj(b) && (b.oro == null || (Number.isInteger(b.oro) && b.oro >= 0 && b.oro <= 100_000)) && (b.diamantes == null || (Number.isInteger(b.diamantes) && b.diamantes >= 0 && b.diamantes <= MAX_DIAM)) && (b.articulo == null || articulo(b.articulo)))) error(400, 'Revisa el regalo de bienvenida.');
    }
    if (c.eco?.tasa != null && !(Number.isInteger(c.eco.tasa) && c.eco.tasa >= 1 && c.eco.tasa <= 1000)) error(400, 'El oro por diamante va de 1 a 1.000.');
    if (esObj(c.mant) && !(Number.isSafeInteger(c.mant.t) && Number.isInteger(c.mant.min) && c.mant.min >= 1 && c.mant.min <= 1440)) error(400, 'Revisa la hora y la duración del mantenimiento.');
    if (esObj(c.aviso) && !limpiar(c.aviso.txt, 200)) error(400, 'Escribe el anuncio.');
    const nota = limpiar(b.nota, 200) || 'Cambió ' + Object.keys(c).join(', '), r = ponerConfig(mezclar(cfg().doc, c), yo, nota);
    auditar(yo.usuario, 'config-publicar', nota, { motivo: limpiar(b.motivo, 240) || undefined, cambios: c });
    if (c.reglas !== undefined || c.mant !== undefined) ajustarRelay(); if (esObj(c.mant)) avisos?.('mantenimiento', `Mantenimiento programado: ${c.mant.min} minutos.`); if (esObj(c.aviso)) avisos?.('aviso', limpiar(c.aviso.txt, 200)); return r;
  }
  /** Lo que el servidor de salas tiene que saber: aforo y si se admiten partidas nuevas. */
  function ajustesRelay() { const d = cfg().doc, m = d.mant, t = Date.now(); return { sala: d.reglas?.sala ?? 32, mant: !!m && t >= m.t && t < m.t + m.min * 60_000 }; }
  const ajustarRelay = () => red({ hacer: 'ajustes', ...ajustesRelay() });
  const estricta = () => cfg().doc.reglas?.estricta === true;
  function volver(b, yo) {
    const x = q('SELECT doc FROM vivo_historial WHERE rev=?').get(entero(b.rev)) ?? error(404, 'Esa versión ya no se guarda.');
    for (const p of new Set(Object.values(PERMISO_SECCION))) if (!yo.permisos.includes(p)) error(403, 'Tu rol no permite esta acción.');
    const r = ponerConfig(JSON.parse(x.doc), yo, `Volvió a la configuración ${b.rev}`); auditar(yo.usuario, 'config-volver', String(b.rev)); ajustarRelay(); return r;
  }

  /* ---------------- envíos: saldos y artículos ---------------- */
  function dar(cuentas, e) {
    const t = Date.now(), p = q('INSERT INTO envios (cuenta,lote,tipo,titulo,grupo,diamantes,oro,dar,quitar,fecha,vence) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    for (const c of cuentas) p.run(c, e.lote, e.tipo ?? 'orden', e.titulo, e.grupo ?? '', e.diamantes ?? 0, e.oro ?? 0, e.dar ?? null, e.quitar ?? null, t, t + (e.dias ?? 3650) * DIA);
  }
  /** Diamantes dados a mano en 24 h: partir un ajuste grande no evita la segunda firma. */
  const dadoHoy = c => q("SELECT coalesce(sum(diamantes),0) n FROM envios WHERE cuenta=? AND diamantes>0 AND fecha>? AND estado<>'retirado' AND lote NOT LIKE 'aprobado:%'").get(c, Date.now() - DIA).n;
  const sinFirma = yo => yo.permisos.includes('admins');   // un superadministrador no necesita que otro lo apruebe
  function saldo(b, yo) {
    const m = motivo(b), d = entero(b.diamantes), o = entero(b.oro), c = cuentaDe(b);
    if ((!d && !o) || Math.abs(d) > MAX_ORO || Math.abs(o) > MAX_ORO) error(400, 'Revisa las cantidades.');
    const pide = !sinFirma(yo) && (Math.abs(d) > MAX_DIAM || (d > 0 && dadoHoy(c.id) + d > MAX_DIAM));
    if (pide) q('INSERT INTO solicitudes (fecha,autor,cuenta,diamantes,oro,motivo) VALUES (?,?,?,?,?,?)').run(Date.now(), yo.usuario, c.id, d, o, m);
    else dar([c.id], { lote: 'ajuste', titulo: 'Ajuste del equipo', diamantes: d, oro: o });
    auditar(yo.usuario, pide ? 'saldo-solicitar' : 'saldo', c.nombre, { cuenta: c.id, cambio: cantidad(d, o), motivo: m }); pide ? alPanel('solicitudes') : avisarJuego(); return { aprobacion: pide };
  }
  function decidir(b, yo) {
    const s = q('SELECT * FROM solicitudes WHERE id=?').get(entero(b.id)) ?? error(404, 'Esa solicitud ya se resolvió.'), si = b.aprobar === true, propia = s.autor === yo.usuario;
    if ((si || !propia) && !yo.permisos.includes('aprobar')) error(403, 'Tu rol no permite esta acción.'); if (si && propia && !sinFirma(yo)) error(403, 'No puedes aprobar tu propia solicitud: debe hacerlo otro administrador.');
    tx(() => { if (!q('DELETE FROM solicitudes WHERE id=?').run(s.id).changes) error(409, 'Esa solicitud ya se resolvió.'); if (si) dar([s.cuenta], { lote: 'aprobado:' + s.id, titulo: 'Ajuste del equipo', diamantes: s.diamantes, oro: s.oro }); });
    auditar(yo.usuario, si ? 'saldo-aprobar' : 'saldo-rechazar', s.cuenta, { cambio: cantidad(s.diamantes, s.oro), pidio: s.autor }); alPanel('solicitudes'); if (si) avisarJuego(); return { ok: true };
  }
  const GRUPOS = { todos: 'Todas las cuentas', linea: 'Conectados ahora', nuevos: 'Cuentas de menos de 7 días', alto: '1.000 puntos de rango o más', inact: 'Sin entrar hace 2 días' };
  function enviar(b, yo) {
    const m = motivo(b), d = entero(b.diamantes), o = entero(b.oro), x = articulo(b.articulo), titulo = limpiar(b.titulo, 60), dias = entre(entero(b.dias) || 7, 1, 90), t = Date.now(); let a, grupo;
    if (!titulo || d < 0 || d > MAX_DIAM || o < 0 || o > MAX_ORO || (!d && !o && !x)) error(400, 'Revisa el asunto y el premio (máximo 5.000 Diamantes por cuenta).');
    if (b.uid) {
      if (!yo.permisos.includes('economia')) error(403, 'Tu rol no permite esta acción.'); const c = cuentaDe(b); a = [c.id]; grupo = c.nombre;
      if (d && !sinFirma(yo) && dadoHoy(c.id) + d > MAX_DIAM) error(400, 'Esa cuenta ya recibió 5.000 Diamantes hoy. Usa el ajuste de saldos: lo aprobará otro administrador.');
    } else {
      grupo = Object.hasOwn(GRUPOS, b.grupo) ? GRUPOS[b.grupo] : error(400, 'Elige los destinatarios.'); const visto = new Map(q('SELECT cuenta,visto FROM jugadores').all().map(f => [f.cuenta, f.visto])), v = c => visto.get(c.id) ?? c.actualizado ?? 0;
      const si = { todos: () => true, linea: c => v(c) > t - EN_LINEA, nuevos: c => c.creada > t - 7 * DIA, alto: c => (c.puntos ?? 0) >= 1000, inact: c => v(c) < t - 2 * DIA }[b.grupo];
      a = j(`SELECT c.id,c.creada,g.puntos,g.actualizado FROM cuentas c LEFT JOIN guardados g ON g.cuenta=c.id WHERE ${filtro}`).all(ids).filter(si).map(c => c.id);
    }
    if (!a.length) error(400, 'Ese grupo no tiene cuentas.'); tx(() => dar(a, { lote: 'envio:' + t + azar(3), tipo: 'buzon', titulo, grupo, diamantes: d, oro: o, dar: x, dias }));
    auditar(yo.usuario, 'enviar', titulo, { para: grupo, cuentas: a.length, premio: [cantidad(d, o), x].filter(Boolean).join(' + '), motivo: m }); avisarJuego(); return { cuentas: a.length };
  }
  function retirarEnvio(b, yo) {
    const m = motivo(b), lote = typeof b.lote === 'string' && b.lote.startsWith('envio:') ? b.lote : null, n = lote ? q("UPDATE envios SET estado='retirado',hecho=? WHERE lote=? AND estado='pendiente'").run(Date.now(), lote).changes : q("UPDATE envios SET estado='retirado',hecho=? WHERE id=? AND estado='pendiente'").run(Date.now(), entero(b.id)).changes;
    if (!n) error(409, 'Ese envío ya se entregó.'); auditar(yo.usuario, 'envio-retirar', String(lote ?? b.id), { cuentas: n, motivo: m }); avisarJuego(); return { cuentas: n };
  }
  const inventario = on => (b, yo) => {
    const m = motivo(b), c = cuentaDe(b), x = articulo(b.articulo) ?? error(400, 'Falta el artículo.'); if (!on && SIEMPRE.has(x)) error(400, 'Ese artículo es el de serie: no se puede retirar.');
    dar([c.id], { lote: on ? 'conceder' : 'retirar', titulo: 'Cambio de inventario', [on ? 'dar' : 'quitar']: x }); auditar(yo.usuario, on ? 'conceder' : 'retirar', c.nombre, { cuenta: c.id, articulo: x, motivo: m }); avisarJuego(); return { ok: true };
  };

  /* ---------------- libro de movimientos ---------------- */
  const anotar = (c, tipo, d, o, objetos, estado) => q('INSERT INTO libro (cuenta,fecha,tipo,diamantes,oro,objetos,estado) VALUES (?,?,?,?,?,?,?)').run(c, Date.now(), tipo, d, o, JSON.stringify(objetos), estado);
  const entregados = (cuenta, doc) => { const l = doc?.profile?.data?.ojo; return Array.isArray(l) && l.length ? q("UPDATE envios SET estado='entregado',hecho=? WHERE cuenta=? AND estado='pendiente' AND id IN (SELECT value FROM json_each(?)) RETURNING diamantes,oro,dar").all(Date.now(), cuenta, JSON.stringify(l.filter(Number.isSafeInteger))) : []; };
  /** Economía estricta: lo que no cuadra se retira con una orden, que el juego aplica una sola vez. */
  function cuadrar(cuenta, d, o, nuevos, antes, despues, t) {
    const dia = Math.floor(t / DIA), hoy = q('SELECT oro,diamantes,articulos FROM ganado WHERE cuenta=? AND dia=?').get(cuenta, dia) ?? { oro: 0, diamantes: 0, articulos: 0 };
    const ts = x => (Array.isArray(x?.matches?.data) ? x.matches.data : []).map(m => m?.ts).filter(Number.isSafeInteger), ult = Math.max(0, ...ts(antes)), partidas = ts(despues).filter(x => x > ult && x <= t + 60_000).length;
    const pagar = mejoras(antes?.profile?.data, despues?.profile?.data, cfg().doc); d += pagar.diamantes; o += pagar.oro;
    const r = revisarEconomia({ d, o, nuevos, partidas, hoy, cfg: cfg().doc }), g = r.gana;
    q('INSERT INTO ganado VALUES (?1,?2,?3,?4,?5) ON CONFLICT(cuenta,dia) DO UPDATE SET oro=oro+?3,diamantes=diamantes+?4,articulos=articulos+?5').run(cuenta, dia, g.oro, g.diamantes, g.articulos); if (!r.sobra) return;
    const lote = 'estricta', titulo = 'Corrección del servidor', s = r.sobra;
    // Si ya tiene correcciones sin aplicar desde hace rato, el juego de esa cuenta no obedece: se bloquea su economía y se avisa.
    const viejas = q("SELECT count(*) n FROM envios WHERE cuenta=? AND lote='estricta' AND estado='pendiente' AND fecha<?").get(cuenta, t - 600_000).n;
    if (s.oro || s.diamantes) dar([cuenta], { lote, titulo, oro: -s.oro, diamantes: -s.diamantes }); for (const x of s.quitar) if (!SIEMPRE.has(x)) dar([cuenta], { lote, titulo, quitar: x });
    if (viejas) ficha(cuenta, 'bloqueada', 1); auditar('sistema', viejas ? 'economia-bloqueada' : 'economia-corregida', cuenta, s); avisarJuego(); alPanel('moderacion');
  }
  /** Compara el guardado anterior con el nuevo y anota lo que cambió: saldos, artículos, partidas y armas usadas. */
  function seguir(cuenta, antes, despues, origen) {
    tx(() => {
      const w = d => d?.profile?.data?.wallet, a = w(antes), z = w(despues), t = Date.now(), env = entregados(cuenta, despues), dado = env.map(e => e.dar).filter(Boolean);
      let ed = env.reduce((n, e) => n + e.diamantes, 0), eo = env.reduce((n, e) => n + e.oro, 0);
      // si la orden quitaba más de lo que tenía, el saldo se queda en cero
      if (ed < 0 && z?.coins === 0) ed = Math.max(ed, -(a?.coins ?? 0)); if (eo < 0 && z?.gold === 0) eo = Math.max(eo, -(a?.gold ?? 0));
      if (ed || eo || dado.length) anotar(cuenta, 'envio', ed, eo, dado, 'completada');
      if (a && z && [a.coins, a.gold, z.coins, z.gold].every(Number.isFinite)) {
        const tenia = propiedad(antes), objetos = [...propiedad(despues)].filter(x => !tenia.has(x) && !dado.includes(x)).sort().slice(0, 60), d = Math.trunc(z.coins - a.coins) - ed, o = Math.trunc(z.gold - a.gold) - eo;
        if (estricta() && origen !== 'restaurar' && (d || o || objetos.length || JSON.stringify([antes?.profile?.data?.armory?.mods, antes?.profile?.data?.evo]) !== JSON.stringify([despues?.profile?.data?.armory?.mods, despues?.profile?.data?.evo]))) cuadrar(cuenta, d, o, objetos, antes, despues, t);
        if (d || o || objetos.length) {
          const tipo = origen === 'restaurar' ? 'restaurado' : d < 0 && o > 0 && !objetos.length ? 'canje' : (d < 0 || o < 0) && objetos.length ? 'compra' : d < 0 || o < 0 ? 'gasto' : d > 0 ? 'diamantes' : 'premio';
          anotar(cuenta, tipo, d, o, objetos, tipo === 'diamantes' ? 'por revisar' : 'completada');   // no hay pasarela: diamantes que suben sin un envío se revisan
        }
      }
      // Primer guardado de una cuenta: sólo puede traer lo que cabe en un día de juego.
      if (!antes && z && estricta() && origen !== 'restaurar') cuadrar(cuenta, Math.trunc(Number(z.coins) || 0) - ed, Math.trunc(Number(z.gold) || 0) - eo, [...propiedad(despues)].filter(x => !SIEMPRE.has(x) && !dado.includes(x)), null, despues, t);
      const lista = d => Array.isArray(d?.matches?.data) ? d.matches.data.filter(m => Number.isSafeInteger(m?.ts)) : [], ultima = Math.max(0, ...lista(antes).map(m => m.ts));
      const nuevas = antes && origen !== 'restaurar' ? lista(despues).filter(m => m.ts > ultima && m.ts <= t + 60_000).slice(0, 30) : [];
      if (nuevas.length) { q('INSERT INTO dias VALUES (?1,?2) ON CONFLICT(dia) DO UPDATE SET partidas=partidas+?2').run(Math.floor(t / DIA), nuevas.length); for (const m of nuevas) if (/^w\d{1,4}$/.test(m.wid ?? '')) q('INSERT INTO armas VALUES (?1,1,?2) ON CONFLICT(arma) DO UPDATE SET usos=usos+1,victorias=victorias+?2').run(m.wid, m.win === true ? 1 : 0); }
    });
  }
  function movimiento(b, yo) {
    const m = motivo(b), x = q('SELECT * FROM libro WHERE id=?').get(entero(b.id)) ?? error(404, 'Ese movimiento ya no existe.'), deshacer = b.deshacer === true;
    if (deshacer && x.tipo === 'envio') error(400, 'Los envíos no se revierten aquí: ajusta el saldo o retira el artículo en la ficha.');
    if (deshacer && !sinFirma(yo) && -x.diamantes > MAX_DIAM) error(400, 'Devuelve más de 5.000 Diamantes: hazlo con el ajuste de saldos, que pide una segunda firma.');
    tx(() => {
      const nuevo = deshacer ? 'revertida' : 'completada'; if (!q("UPDATE libro SET estado=? WHERE id=? AND estado<>'revertida' AND estado<>?").run(nuevo, x.id, nuevo).changes) error(409, 'Ese movimiento ya estaba resuelto.');
      if (deshacer) { const lote = 'revertir:' + x.id, titulo = 'Movimiento revertido'; if (x.diamantes || x.oro) dar([x.cuenta], { lote, titulo, diamantes: -x.diamantes, oro: -x.oro }); for (const o of JSON.parse(x.objetos)) dar([x.cuenta], { lote, titulo, quitar: o }); }
    });
    auditar(yo.usuario, deshacer ? 'movimiento-revertir' : 'movimiento-aceptar', String(x.id), { cuenta: x.cuenta, cambio: cantidad(x.diamantes, x.oro), motivo: m }); if (deshacer) avisarJuego(); return { ok: true };
  }
  const filaLibro = (x, n) => ({ ...x, objetos: JSON.parse(x.objetos), nombre: n.get(x.cuenta)?.nombre ?? 'Cuenta borrada', pid: n.get(x.cuenta)?.pid });
  function movimientos(b) {
    const n = nombres(), term = limpiar(b.buscar, 60).toLowerCase(), antes = entero(b.antes) || Number.MAX_SAFE_INTEGER, uid = typeof b.uid === 'string' ? b.uid : '', cu = term ? [...n.values()].filter(c => (c.nombre + ' ' + c.id + ' ' + c.pid).toLowerCase().includes(term)).map(c => c.id) : [];
    const filas = q(`SELECT * FROM libro WHERE id<?1 AND (?2='' OR cuenta=?2) AND (?3='' OR instr(lower(objetos||' '||tipo||' '||estado||' '||id),?3) OR cuenta IN (SELECT value FROM json_each(?4))) ORDER BY id DESC LIMIT 101`).all(antes, uid, term, JSON.stringify(cu));
    const h = q("SELECT coalesce(-sum(min(diamantes,0)),0) gastado, coalesce(sum(tipo='compra'),0) compras, coalesce(-sum(CASE WHEN tipo='canje' THEN diamantes ELSE 0 END),0) canjeado FROM libro WHERE fecha>? AND estado<>'revertida'").get(Date.now() - DIA);
    return { filas: filas.slice(0, 100).map(x => filaLibro(x, n)), mas: filas.length > 100, hoy: { ...h, revisar: q("SELECT count(*) n FROM libro WHERE estado='por revisar'").get().n } };
  }

  /* ---------------- moderación ---------------- */
  const sancionActiva = c => q("SELECT id,tipo,hasta,motivo FROM sanciones WHERE cuenta=? AND levantada IS NULL AND tipo<>'aviso' AND (hasta IS NULL OR hasta>?) ORDER BY tipo='silencio', hasta IS NOT NULL, hasta DESC LIMIT 1").get(c, Date.now());
  /** Corta el paso a una cuenta suspendida o expulsada, con el motivo. */
  function permitir(cuenta) {
    const s = sancionActiva(cuenta); if (!s || s.tipo === 'silencio') return; const h = s.hasta && Math.ceil((s.hasta - Date.now()) / 3_600_000);
    const ap = q('SELECT estado,respuesta FROM apelaciones WHERE sancion=?').get(s.id);
    error(403, { ok: false, need: 'ban', appeal: ap ? ap.estado : 'posible', answer: ap?.respuesta || undefined, reason: s.hasta ? `Tu cuenta está suspendida (quedan ${h > 48 ? Math.ceil(h / 24) + ' días' : h + ' h'}): ${s.motivo}` : `Tu cuenta está expulsada: ${s.motivo}` });
  }
  const ficha = (c, campo, v) => q(`INSERT INTO jugadores (cuenta,${campo}) VALUES (?1,?2) ON CONFLICT(cuenta) DO UPDATE SET ${campo}=?2`).run(c, v);
  function sancionar(b, yo) {
    const m = motivo(b), c = cuentaDe(b), dias = entre(entero(b.dias) || 1, 1, 365), t = Date.now(); if (!['aviso', 'silencio', 'suspension', 'expulsion'].includes(b.tipo)) error(400, 'Sanción desconocida.');
    const hasta = ['silencio', 'suspension'].includes(b.tipo) ? t + dias * DIA : null; q('INSERT INTO sanciones (cuenta,fecha,tipo,hasta,motivo,por) VALUES (?,?,?,?,?,?)').run(c.id, t, b.tipo, hasta, m, yo.usuario);
    q("UPDATE reportes SET estado='resuelto' WHERE contra=? AND estado='abierto'").run(c.id);
    if (hasta === null ? b.tipo === 'expulsion' : b.tipo === 'suspension') { ficha(c.id, 'visto', 0); for (const [k, p] of partidas) if (p.uid === c.id) cerrarPartida(k); red({ hacer: 'expulsar', uid: c.id }); }
    auditar(yo.usuario, 'sancionar', c.nombre, { cuenta: c.id, tipo: b.tipo, dias: hasta ? dias : undefined, motivo: m }); avisos?.('sancion', `${c.nombre} (${c.pid}): ${b.tipo}${hasta ? ` de ${dias} ${dias === 1 ? 'día' : 'días'}` : ''}. Motivo: ${m}`); avisarJuego(); alPanel('moderacion'); return { hasta };
  }
  function levantar(b, yo) { const m = motivo(b), c = cuentaDe(b); if (!q("UPDATE sanciones SET levantada=? WHERE cuenta=? AND levantada IS NULL AND tipo<>'aviso'").run(Date.now(), c.id).changes) error(400, 'Esa cuenta no tiene sanciones activas.'); auditar(yo.usuario, 'levantar', c.nombre, { cuenta: c.id, motivo: m }); avisarJuego(); alPanel('moderacion'); return { ok: true }; }
  /** El jugador pide que se revise su sanción. Una por sanción. */
  function apelar(c, texto) {
    limitar('apelar|' + c.id, 5); const s = sancionActiva(c.id) ?? error(400, 'Tu cuenta no tiene ninguna sanción activa.'), t = limpiar(texto, 600); if ([...t].length < 15) error(400, 'Cuéntanos qué pasó con al menos 15 letras.');
    if (!q('INSERT INTO apelaciones (sancion,cuenta,fecha,texto) VALUES (?,?,?,?) ON CONFLICT DO NOTHING').run(s.id, c.id, Date.now(), t).changes) error(409, 'Ya enviaste una apelación por esta sanción. Te responderemos aquí mismo.');
    alPanel('moderacion'); avisos?.('apelacion', `${c.nombre} (${c.id_publico}) apela su sanción (${s.tipo}).`); return { ok: true, reason: 'Apelación enviada. Cuando la revisemos verás aquí la respuesta.' };
  }
  function apelaciones() {
    const n = nombres(); return q("SELECT a.*,s.tipo,s.hasta,s.motivo,s.por AS sanciono,s.levantada FROM apelaciones a JOIN sanciones s ON s.id=a.sancion ORDER BY a.estado<>'abierta',a.id DESC LIMIT 200").all().map(a => ({ ...a, uid: a.cuenta, nombre: n.get(a.cuenta)?.nombre ?? 'Cuenta borrada', pid: n.get(a.cuenta)?.pid }));
  }
  function decidirApelacion(b, yo) {
    const m = motivo(b), a = q("SELECT * FROM apelaciones WHERE id=? AND estado='abierta'").get(entero(b.id)) ?? error(409, 'Esa apelación ya se resolvió.'), si = b.aprobar === true, t = Date.now();
    tx(() => { q('UPDATE apelaciones SET estado=?,respuesta=?,por=?,resuelta=? WHERE id=?').run(si ? 'aprobada' : 'rechazada', m, yo.usuario, t, a.id); if (si) q('UPDATE sanciones SET levantada=? WHERE id=? AND levantada IS NULL').run(t, a.sancion); });
    auditar(yo.usuario, si ? 'apelacion-aprobar' : 'apelacion-rechazar', a.cuenta, { motivo: m }); avisos?.('apelacion', `Apelación de ${nombres().get(a.cuenta)?.nombre ?? 'una cuenta borrada'}: ${si ? 'aprobada' : 'rechazada'}.`); avisarJuego(); alPanel('moderacion'); return { ok: true };
  }
  function bloqueo(b, yo) { const m = motivo(b), c = cuentaDe(b); ficha(c.id, 'bloqueada', b.activo === true ? 1 : 0); auditar(yo.usuario, b.activo === true ? 'bloquear-economia' : 'desbloquear-economia', c.nombre, { cuenta: c.id, motivo: m }); avisarJuego(); return { ok: true }; }
  function nota(b, yo) { const c = cuentaDe(b); ficha(c.id, 'nota', limpiar(b.texto, 500)); auditar(yo.usuario, 'nota', c.nombre, { cuenta: c.id }); return { ok: true }; }
  function descartar(b, yo) { if (!q("UPDATE reportes SET estado='descartado' WHERE id=? AND estado='abierto'").run(entero(b.id)).changes) error(409, 'Ese reporte ya se resolvió.'); auditar(yo.usuario, 'reporte-descartar', String(b.id)); alPanel('moderacion'); return { ok: true }; }
  function reportes() { const n = nombres(), de = id => ({ uid: id, nombre: n.get(id)?.nombre ?? 'Cuenta borrada' }); return q("SELECT * FROM reportes WHERE estado='abierto' ORDER BY id DESC LIMIT 200").all().map(r => ({ ...r, contra: de(r.contra), autor: de(r.autor) })); }
  function sospechas() { const n = nombres(); return q('SELECT cuenta,max(riesgo) riesgo,max(fecha) fecha,count(*) partidas FROM senales WHERE fecha>? AND riesgo>=40 GROUP BY cuenta ORDER BY riesgo DESC,fecha DESC LIMIT 30').all(Date.now() - 7 * DIA).map(s => ({ ...s, nombre: n.get(s.cuenta)?.nombre ?? 'Cuenta borrada' })); }
  /** Todo lo que el equipo necesita saber de una cuenta, en una sola lectura. */
  function expediente(b) {
    const c = cuentaDe(b), t = Date.now(), f = q('SELECT visto,bloqueada,nota FROM jugadores WHERE cuenta=?').get(c.id) ?? { visto: 0, bloqueada: 0, nota: '' }, n = nombres();
    const s = q('SELECT count(*) partidas,sum(tiros) tiros,sum(aciertos) aciertos,sum(cabezas) cabezas,avg(reaccion) reaccion,sum(muestras) muestras,max(vmax) vmax,max(riesgo) riesgo FROM senales WHERE cuenta=? AND fecha>?').get(c.id, t - 30 * DIA);
    const g = j('SELECT doc FROM guardados WHERE cuenta=?').get(c.id);
    return { ...c, uid: c.id, articulos: g ? [...propiedad(JSON.parse(g.doc))].slice(0, 2000) : null, visto: f.visto, conectado: f.visto > t - EN_LINEA, bloqueada: !!f.bloqueada, nota: f.nota, sancion: sancionActiva(c.id) ?? null, senales: s.partidas ? { ...s, reaccion: s.reaccion && Math.round(s.reaccion) } : null,
      envios: q('SELECT * FROM envios WHERE cuenta=? ORDER BY id DESC LIMIT 60').all(c.id).map(e => e.estado === 'pendiente' && e.vence < t ? { ...e, estado: 'vencido' } : e), movimientos: q('SELECT * FROM libro WHERE cuenta=? ORDER BY id DESC LIMIT 60').all(c.id).map(x => filaLibro(x, n)),
      sanciones: q('SELECT * FROM sanciones WHERE cuenta=? ORDER BY id DESC LIMIT 60').all(c.id), reportes: q('SELECT * FROM reportes WHERE contra=? ORDER BY id DESC LIMIT 60').all(c.id).map(r => ({ ...r, autor: n.get(r.autor)?.nombre ?? 'Cuenta borrada' })),
      versiones: j('SELECT rev,fecha FROM versiones WHERE cuenta=? ORDER BY rev DESC LIMIT 60').all(c.id) };
  }
  function restaurar(b, yo) { const m = motivo(b), c = cuentaDe(b), r = guardar(c.id, entero(b.rev)) ?? error(404, 'Esa versión no existe.'); auditar(yo.usuario, 'restaurar', c.nombre, { cuenta: c.id, version: b.rev, motivo: m }); return r; }

  /* ---------------- códigos ---------------- */
  function codigo(b, yo) {
    const c = limpiar(b.codigo, 24).toUpperCase(), d = entero(b.diamantes), o = entero(b.oro), max = entero(b.usos), dias = entero(b.dias);
    if (!/^[A-Z0-9-]{4,24}$/.test(c) || d < 0 || d > MAX_DIAM || o < 0 || o > MAX_ORO || !(d + o) || max < 1 || max > 1e6 || dias < 1 || dias > 365) error(400, 'Revisa el código, el premio, los usos y los días.');
    if (!q('INSERT INTO codigos (codigo,diamantes,oro,maximo,vence) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING').run(c, d, o, max, Date.now() + dias * DIA).changes) error(409, 'Ese código ya existe.'); auditar(yo.usuario, 'codigo-crear', c, { premio: cantidad(d, o), usos: max, dias }); return { codigo: c };
  }
  function codigoActivo(b, yo) { if (!q('UPDATE codigos SET activo=? WHERE codigo=?').run(b.activo === true ? 1 : 0, String(b.codigo)).changes) error(404, 'Ese código no existe.'); auditar(yo.usuario, b.activo === true ? 'codigo-activar' : 'codigo-desactivar', String(b.codigo)); return { ok: true }; }
  const lotes = () => q("SELECT lote,min(titulo) titulo,min(grupo) grupo,max(diamantes) diamantes,max(oro) oro,min(dar) dar,min(fecha) fecha,min(vence) vence,count(*) cuentas,sum(estado='entregado') entregados,sum(estado='pendiente') pendientes FROM envios WHERE lote LIKE 'envio:%' GROUP BY lote ORDER BY min(fecha) DESC LIMIT 60").all();
  function canjear(c, b) {
    limitar('codigo|' + c.id, 8); const k = limpiar(b.code, 24).toUpperCase();
    return tx(() => {
      const x = q('SELECT * FROM codigos WHERE codigo=? AND activo=1 AND vence>?').get(k, Date.now()) ?? error(404, 'Ese código no existe o ya venció.'); if (x.usos >= x.maximo) error(409, 'Ese código ya se agotó.');
      if (!q('INSERT OR IGNORE INTO codigos_usos VALUES (?,?)').run(k, c.id).changes) error(409, 'Ya usaste ese código.'); q('UPDATE codigos SET usos=usos+1 WHERE codigo=?').run(k);
      dar([c.id], { lote: 'codigo:' + k, tipo: 'buzon', titulo: 'Código ' + k, diamantes: x.diamantes, oro: x.oro, dias: 30 }); return { ok: true, coins: x.diamantes, gold: x.oro };
    });
  }
  function reportar(c, b) {
    const m = limpiar(b.reason, 160); if (!m) error(400, 'Escribe el motivo.'); limitar('reporte|' + c.id, 5); const x = j('SELECT id FROM cuentas WHERE id_publico=?').get(limpiar(b.pid, 20)), t = Date.now();
    if (!x || x.id === c.id || q('SELECT 1 FROM reportes WHERE contra=? AND autor=? AND fecha>?').get(x.id, c.id, t - DIA)) error(400, 'No se pudo reportar: ese jugador no existe o ya lo reportaste hoy.');
    q('INSERT INTO reportes (fecha,contra,autor,motivo) VALUES (?,?,?,?)').run(t, x.id, c.id, m); alPanel('moderacion'); return { ok: true };
  }

  /* ---------------- jugador conectado ---------------- */
  /** Regalo de bienvenida: uno por cuenta, para siempre. Lo que se configura en «Reglas del juego» manda sobre premios.json. */
  function bienvenida(cuenta, t) {
    const b = { ...PREMIOS.bienvenida, ...(cfg().doc.reglas?.bienvenida ?? {}) }; if (!b.activa || !(b.oro || b.diamantes || b.articulo)) return;
    if (q('SELECT 1 FROM bienvenidas WHERE cuenta=?').get(cuenta)) return;
    tx(() => { if (q('INSERT OR IGNORE INTO bienvenidas VALUES (?,?)').run(cuenta, t).changes) dar([cuenta], { lote: 'bienvenida', tipo: 'buzon', titulo: limpiar(b.titulo, 60) || 'Bienvenido', oro: entero(b.oro), diamantes: entero(b.diamantes), dar: articulo(b.articulo), dias: entre(entero(b.dias) || 30, 1, 90) }); });
  }
  function yoSoy(c) {
    const t = Date.now(); limitar('yo|' + c.id, 40); ficha(c.id, 'visto', t); q('INSERT OR IGNORE INTO actividad VALUES (?,?)').run(Math.floor(t / DIA), c.id); bienvenida(c.id, t);
    const grants = q("SELECT id,tipo,titulo,diamantes,oro,dar,quitar,fecha,vence FROM envios WHERE cuenta=? AND estado='pendiente' AND vence>? ORDER BY id LIMIT 100").all(c.id, t).map(e => ({ id: e.id, kind: e.tipo, title: e.titulo, coins: e.diamantes, gold: e.oro, add: e.dar, del: e.quitar, at: e.fecha, exp: e.vence }));
    return { rev: cfg().rev, grants, blocked: !!q('SELECT bloqueada FROM jugadores WHERE cuenta=?').get(c.id).bloqueada, muted: sancionActiva(c.id)?.tipo === 'silencio' };
  }
  const conectados = () => q('SELECT count(*) n FROM jugadores WHERE visto>?').get(Date.now() - EN_LINEA).n;

  /* ---------------- partidas en curso ---------------- */
  function cerrarPartida(id) {
    const p = partidas.get(id); if (!p) return; partidas.delete(id); const a = p.last?.aim; if (!esObj(a) || corte('antitrampas') || p.meta?.train) return;
    const n = v => Number.isFinite(v) ? entre(Math.trunc(v), 0, 1e6) : 0, r = Array.isArray(a.reac) ? a.reac.filter(Number.isFinite) : [], s = { tiros: n(a.shots), aciertos: n(a.hits), cabezas: n(a.heads), reaccion: r.length ? Math.round(r.reduce((x, y) => x + y, 0) / r.length) : null, muestras: r.length, vmax: Number.isFinite(a.vmax) ? entre(a.vmax, 0, 1000) : 0 };
    if (s.tiros >= 20) q('INSERT INTO senales (cuenta,fecha,tiros,aciertos,cabezas,reaccion,muestras,vmax,riesgo) VALUES (?,?,?,?,?,?,?,?,?)').run(p.uid, Date.now(), s.tiros, s.aciertos, s.cabezas, s.reaccion, s.muestras, s.vmax, riesgoDe(s));
  }
  const vivas = () => { const t = Date.now() - PARTIDA_IDA; for (const [k, p] of partidas) if (p.visto < t) cerrarPartida(k); return partidas; };
  setInterval(vivas, 10_000).unref();
  function telemetria(c, b) {
    limitar('partida|' + c.id, 150); if (typeof b.id !== 'string' || !/^[a-zA-Z0-9]{8,24}$/.test(b.id)) error(400, 'Partida no válida.'); const t = Date.now(); vivas(); let p = partidas.get(b.id);
    if (p && p.uid !== c.id) error(403, 'Esa partida no es tuya.'); if (b.end === true) { cerrarPartida(b.id); return { ok: true }; }
    if (!p) { for (const [k, x] of partidas) if (x.uid === c.id) cerrarPartida(k); if (partidas.size >= 2000) return { watch: false, orders: [] }; partidas.set(b.id, p = { uid: c.id, inicio: t, visto: t, mirada: 0, meta: null, last: null, cuadros: [], bajas: [], ordenes: [], sig: 0, n: 0 }); }
    p.visto = t; if (esObj(b.meta)) p.meta = { ...inocuo(b.meta), name: c.nombre, pid: c.id_publico }; if (esObj(b.last)) p.last = inocuo(b.last);
    const mirando = t - p.mirada < MIRANDO; if (Array.isArray(b.frames)) for (const f of b.frames.slice(0, 60)) if (numeros(f) && f.length === 8) p.cuadros.push([++p.n, f]);
    const max = CUADROS[mirando ? 1 : 0]; if (p.cuadros.length > max) p.cuadros.splice(0, p.cuadros.length - max);
    if (Array.isArray(b.kills) && p.bajas.length < 2000) p.bajas.push(...b.kills.slice(0, 60).filter(esObj).map(k => inocuo(k))); const ack = entero(b.ack); p.ordenes = p.ordenes.filter(o => o.n > ack);
    return { watch: mirando, need: !p.meta, orders: p.ordenes };
  }
  const resumen = (id, p) => ({ id, uid: p.uid, inicio: p.inicio, meta: p.meta, last: p.last, bajas: p.bajas.length });
  /** En una partida en línea informan todos los jugadores: se enseña una vez, con quien empezó antes. */
  function listaPartidas() {
    const l = [...vivas()].filter(([, p]) => p.meta).sort((a, b) => a[1].inicio - b[1].inicio), vistas = new Map(), r = [];
    for (const [id, p] of l) { const o = p.meta.online; if (o && vistas.has(o)) { vistas.get(o).jugadores.push({ uid: p.uid, nombre: p.meta.name, i: p.meta.yo }); continue; } const x = { ...resumen(id, p), jugadores: [{ uid: p.uid, nombre: p.meta.name, i: p.meta.yo ?? 0 }] }; if (o) vistas.set(o, x); r.push(x); } return r;
  }
  function verPartida(b) {
    const p = vivas().get(String(b.id)) ?? error(404, 'Esa partida ya terminó.'); p.mirada = Date.now(); const desde = entero(b.desde), c = p.cuadros.filter(x => x[0] > desde).slice(0, 1500);
    return { ...resumen(b.id, p), bajas: p.bajas, sig: c.at(-1)?.[0] ?? desde, cuadros: c.map(x => x[1]) };
  }
  /** Sala del servidor multijugador en la que está la partida de esa cuenta. */
  const salaDe = uid => presentes().jugadores.find(x => x.uid === uid)?.salas[0];
  function ordenPartida(b, yo) {
    const p = vivas().get(String(b.id)) ?? error(404, 'Esa partida ya terminó.'), h = b.hacer; if (!esObj(h) || !ORDENES.includes(h.k) || JSON.stringify(h).length > 600) error(400, 'Orden desconocida.');
    const o = { ...inocuo(h), ...(h.k === 'anuncio' ? { txt: limpiar(h.txt, 160) || error(400, 'Escribe el anuncio.') } : {}) }, on = p.meta?.online, poner = x => x.ordenes.push({ n: ++x.sig, do: o });
    if (!on) poner(p);
    else if (h.k === 'anuncio') { for (const x of partidas.values()) if (x.meta?.online === on) poner(x); }
    else if (h.k === 'quitar') { const x = [...partidas.values()].find(x => x.meta?.online === on && x.meta.yo === h.i) ?? error(400, 'Ese puesto lo lleva un bot: en una sala en línea entra solo cuando falta alguien.'); poner(x); }
    else if (['fin', 'empate', 'curar', 'congelar', 'congelar-jugador'].includes(h.k)) {      if (h.k === 'fin' && p.meta.swap && [0, 1].includes(o.g)) o.g = 1 - o.g;   // cada jugador ve a su equipo como el primero
const sala = salaDe(p.uid) ?? error(409, 'No se encuentra la sala de esa partida.'); if (!red({ hacer: 'partida', sala, orden: o })) error(503, 'El servidor multijugador no está conectado.'); }
    else error(400, 'Las salas en línea no admiten esa orden: la partida la lleva el equipo del anfitrión.');
    auditar(yo.usuario, 'partida-' + h.k, p.meta?.name ?? p.uid, { orden: o, motivo: limpiar(b.motivo, 240) || undefined }); return { ok: true };
  }
  function ordenSala(b, yo) {
    const s = presentes(), sala = String(b.sala); if (!s.relay) error(503, 'El servidor multijugador no está conectado.'); if (!s.jugadores.some(x => x.salas.includes(sala))) error(404, 'Esa sala ya no existe.');
    const m = { hacer: b.hacer, sala }; if (b.hacer === 'expulsar') { const u = s.jugadores.find(x => x.uid === b.uid && x.salas.includes(sala)) ?? error(404, 'Ese jugador ya no está en la sala.'); Object.assign(m, { uid: u.uid, pid: u.pid }); }
    else if (b.hacer === 'anuncio') m.txt = limpiar(b.texto, 160) || error(400, 'Escribe el anuncio.');
    else if (b.hacer === 'reglas') { if (!esObj(b.reglas)) error(400, 'Faltan las reglas.'); m.reglas = inocuo(b.reglas); } else if (b.hacer !== 'cerrar') error(400, 'Orden desconocida.');
    if (!red(m)) error(503, 'El servidor multijugador no está conectado.'); auditar(yo.usuario, 'sala-' + b.hacer, sala, { uid: m.uid, texto: m.txt, reglas: m.reglas, motivo: limpiar(b.motivo, 240) || undefined }); return { ok: true };
  }

  /* ---------------- resúmenes ---------------- */
  let memoDuenos = { t: 0 };
  function duenos() {
    if (Date.now() - memoDuenos.t < 60_000) return memoDuenos.v; const r = {}, sumar = (pre, ruta) => { for (const x of j(`SELECT e.value k,count(DISTINCT g.cuenta) n FROM guardados g JOIN cuentas c ON c.id=g.cuenta, json_each(g.doc,'${ruta}') e WHERE ${filtro} AND e.type='text' GROUP BY e.value`).all(ids)) r[pre + x.k] = x.n; };
    sumar('w:', '$.profile.data.inventory.weapons'); sumar('t:', '$.profile.data.inventory.themes'); sumar('e:', '$.profile.data.inventory.cosmetics.emotes'); sumar('x:', '$.profile.data.inventory.cosmetics.deathFx'); sumar('m:', '$.profile.data.armory.parts'); sumar('f:', '$.profile.data.armory.paints');
    for (const x of j(`SELECT s.value k,count(DISTINCT g.cuenta) n FROM guardados g JOIN cuentas c ON c.id=g.cuenta, json_each(g.doc,'$.profile.data.armory.skins') w, json_each(w.value) s WHERE ${filtro} AND w.type='array' AND s.type='text' GROUP BY s.value`).all(ids)) r['s:' + x.k] = x.n;
    memoDuenos = { t: Date.now(), v: r }; return r;
  }
  function actividad() {
    const hoy = Math.floor(Date.now() / DIA), de = (l, k) => new Map(l.map(x => [x.dia, x[k]])), u = de(q('SELECT dia,count(*) n FROM actividad WHERE dia>? GROUP BY dia').all(hoy - 30), 'n'), p = de(q('SELECT dia,partidas n FROM dias WHERE dia>?').all(hoy - 30), 'n');
    const g = de(q(`SELECT fecha/${DIA} dia,-sum(min(diamantes,0)) n FROM libro WHERE fecha>=? AND estado<>'revertida' GROUP BY 1`).all((hoy - 29) * DIA), 'n'), altas = j(`SELECT c.id,c.creada/${DIA} dia FROM cuentas c WHERE ${filtro} AND c.creada>=?`).all(ids, (hoy - 42) * DIA);
    const dias = Array.from({ length: 30 }, (_, i) => { const d = hoy - 29 + i; return { dia: d * DIA, jugadores: u.get(d) ?? 0, partidas: p.get(d) ?? 0, gastado: g.get(d) ?? 0, altas: altas.filter(a => a.dia === d).length }; });
    const vino = new Set(q('SELECT dia,cuenta FROM actividad WHERE dia>=?').all(hoy - 42).map(a => a.dia + a.cuenta)), retencion = [5, 4, 3, 2, 1].map(s => { const l = altas.filter(a => hoy - a.dia >= s * 7 && hoy - a.dia <= s * 7 + 6); return { semanas: s, altas: l.length, ...Object.fromEntries([1, 3, 7, 14, 30].map(d => ['d' + d, s * 7 >= d ? l.filter(a => vino.has(a.dia + d + a.id)).length : null])) }; });
    return { dias, retencion, armas: q('SELECT arma,usos,victorias FROM armas ORDER BY usos DESC').all(), pulsos: q('SELECT * FROM (SELECT * FROM pulsos ORDER BY fecha DESC LIMIT 160) ORDER BY fecha').all() };
  }
  const pulso = () => { const t = Math.floor(Date.now() / 600_000) * 600_000; q('INSERT OR IGNORE INTO pulsos VALUES (?,?,?)').run(t, conectados(), listaPartidas().length); q('DELETE FROM pulsos WHERE fecha<?').run(t - 40 * DIA); q('DELETE FROM senales WHERE fecha<?').run(t - 90 * DIA); };
  setInterval(() => { try { pulso(); } catch (e) { console.error('[pulso]', e.message); } }, 60_000).unref();

  const OPS = {
    config: ['lectura', () => ({ rev: cfg().rev, cfg: cfg().doc, siempre: [...SIEMPRE], historial: q('SELECT rev,fecha,por,nota FROM vivo_historial ORDER BY rev DESC LIMIT 60').all() })],
    'config-publicar': ['lectura', publicar], 'config-volver': ['ajustes', volver],   // cada sección comprueba además su propio permiso
    resumen: ['lectura', () => ({ conectados: conectados(), partidas: listaPartidas().length, hoy: movimientos({}).hoy, reportes: q("SELECT count(*) n FROM reportes WHERE estado='abierto'").get().n, solicitudes: q('SELECT count(*) n FROM solicitudes').get().n, sospechas: sospechas().length, pulsos: q('SELECT * FROM (SELECT * FROM pulsos ORDER BY fecha DESC LIMIT 144) ORDER BY fecha').all() })],
    partidas: ['lectura', () => ({ partidas: listaPartidas(), salas: presentes().fichas ?? [], conectados: conectados() })], partida: ['lectura', verPartida], 'partida-orden': ['sala', ordenPartida], 'sala-orden': ['sala', ordenSala],
    expediente: ['lectura', expediente], saldo: ['economia', saldo], conceder: ['economia', inventario(true)], retirar: ['economia', inventario(false)], bloqueo: ['economia', bloqueo], restaurar: ['economia', restaurar],
    movimientos: ['lectura', movimientos], movimiento: ['economia', movimiento], solicitudes: ['lectura', () => { const n = nombres(); return q('SELECT * FROM solicitudes ORDER BY id DESC').all().map(s => ({ ...s, nombre: n.get(s.cuenta)?.nombre ?? 'Cuenta borrada' })); }], 'solicitud-decidir': ['economia', decidir],
    sancionar: ['moderar', sancionar], levantar: ['moderar', levantar], nota: ['moderar', nota], reportes: ['lectura', () => ({ abiertos: reportes(), sospechas: sospechas() })], reporte: ['moderar', descartar], apelaciones: ['lectura', () => ({ lista: apelaciones() })], apelacion: ['moderar', decidirApelacion], premios: ['lectura', () => PREMIOS],
    envios: ['lectura', () => ({ lotes: lotes(), codigos: q('SELECT * FROM codigos ORDER BY vence DESC LIMIT 200').all(), grupos: GRUPOS })], enviar: ['contenido', enviar], 'envio-retirar': ['economia', retirarEnvio], codigo: ['contenido', codigo], 'codigo-activo': ['contenido', codigoActivo],
    duenos: ['lectura', duenos], actividad: ['lectura', actividad], copias: ['lectura', () => copias.lista()], 'copia-crear': ['infra', async (b, yo) => { const r = await copias.crear(db, ctl.dir); auditar(yo.usuario, 'copia-crear', r.nombre); return r; }],
  };
  /** Rutas del juego. Devuelve undefined si no es suya. */
  async function ruta(req, p, ip) {
    if (req.method === 'GET' && p === '/v1/live') { limitar('live|' + ip, 120); const c = cfg(); return { rev: c.rev, now: Date.now(), cfg: c.doc }; }
    const f = { '/v1/appeal': (c, b) => apelar(c, b.text), '/v1/live/me': yoSoy, '/v1/live/match': telemetria, '/v1/codes': canjear, '/v1/report': reportar }[p]; if (!f || req.method !== 'POST') return;
    limitar('juego|' + ip, 900); const c = sesion(req); return f(c, await cuerpo(req, p === '/v1/live/match' ? 256 * 1024 : 8192));
  }
  return { OPS, ruta, permitir, seguir, corte, conectados, apelar, ajustesRelay };
}
