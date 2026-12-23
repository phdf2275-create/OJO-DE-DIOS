// Cimientos de El Ojo de Dios: base propia (ojo.sqlite3), auditoría encadenada, bóveda cifrada y archivos por huella.
// No toca juego.sqlite3: las cuentas de los jugadores siguen en su base de siempre.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, createCipheriv, createDecipheriv, randomBytes, generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

export const sha = v => createHash('sha256').update(v).digest('hex');
export const azar = (n = 32) => randomBytes(n).toString('base64url');
export const HUELLA = /^[0-9a-f]{64}$/;

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS admins (usuario TEXT PRIMARY KEY, rol TEXT NOT NULL, acceso TEXT, activo INTEGER NOT NULL DEFAULT 1, creado INTEGER NOT NULL, creado_por TEXT NOT NULL, ultimo INTEGER) STRICT;
CREATE TABLE IF NOT EXISTS sesiones_admin (hash TEXT PRIMARY KEY, familia TEXT NOT NULL, usuario TEXT NOT NULL, tipo TEXT NOT NULL, caduca INTEGER NOT NULL, tope INTEGER NOT NULL, usada INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY, fecha INTEGER NOT NULL, quien TEXT NOT NULL, accion TEXT NOT NULL, objeto TEXT NOT NULL, detalle TEXT NOT NULL, previa TEXT NOT NULL, huella TEXT NOT NULL) STRICT;
CREATE TRIGGER IF NOT EXISTS auditoria_sin_cambios BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT,'La auditoria no se modifica'); END;
CREATE TRIGGER IF NOT EXISTS auditoria_sin_borrados BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT,'La auditoria no se borra'); END;
CREATE TABLE IF NOT EXISTS secretos (clave TEXT PRIMARY KEY, dato TEXT NOT NULL, info TEXT NOT NULL, fecha INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS claves_mcp (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, permisos TEXT NOT NULL, creada INTEGER NOT NULL, por TEXT NOT NULL, revocada INTEGER, uso INTEGER) STRICT;
CREATE TABLE IF NOT EXISTS releases (seq INTEGER PRIMARY KEY AUTOINCREMENT, version TEXT NOT NULL, canal TEXT NOT NULL, estado TEXT NOT NULL, pct INTEGER NOT NULL, doc TEXT NOT NULL, exe TEXT, manifiesto TEXT, firma TEXT, creada INTEGER NOT NULL, publicada INTEGER, por TEXT NOT NULL, motivo TEXT) STRICT;
CREATE TABLE IF NOT EXISTS contenido (tipo TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL, fecha INTEGER NOT NULL, por TEXT NOT NULL, PRIMARY KEY (tipo,id)) STRICT;
CREATE TABLE IF NOT EXISTS fallos (huella TEXT PRIMARY KEY, tipo TEXT NOT NULL, gravedad TEXT NOT NULL, mensaje TEXT NOT NULL, pila TEXT NOT NULL, version TEXT NOT NULL, lugar TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'abierto', veces INTEGER NOT NULL, primera INTEGER NOT NULL, ultima INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS fallos_vistos (huella TEXT NOT NULL, version TEXT NOT NULL, equipo TEXT NOT NULL, red TEXT NOT NULL, hora INTEGER NOT NULL, grave INTEGER NOT NULL, veces INTEGER NOT NULL, PRIMARY KEY (huella,version,equipo,hora)) STRICT;
CREATE INDEX IF NOT EXISTS fallos_vistos_hora ON fallos_vistos (version,hora);
CREATE TABLE IF NOT EXISTS activos (version TEXT NOT NULL, equipo TEXT NOT NULL, hora INTEGER NOT NULL, PRIMARY KEY (version,equipo,hora)) STRICT;
CREATE TABLE IF NOT EXISTS arreglos (id INTEGER PRIMARY KEY, huella TEXT, titulo TEXT NOT NULL, resumen TEXT NOT NULL, diff TEXT NOT NULL, etapa TEXT NOT NULL, release INTEGER, antes REAL, despues REAL, creado INTEGER NOT NULL, cambiado INTEGER NOT NULL, por TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS aprobaciones (id TEXT PRIMARY KEY, herramienta TEXT NOT NULL, datos TEXT NOT NULL, por TEXT NOT NULL, permisos TEXT NOT NULL, fecha INTEGER NOT NULL, estado TEXT NOT NULL, decidida INTEGER, quien TEXT, resultado TEXT) STRICT;
CREATE TABLE IF NOT EXISTS terminal (id INTEGER PRIMARY KEY, usuario TEXT NOT NULL, fecha INTEGER NOT NULL, quien TEXT NOT NULL, texto TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL) STRICT;`;

const NOMBRE_SECRETO = /clave|contrase|password|secret|token|authorization|api[_-]?key|privad/i;
const SECRETO = /(sk-ant-[\w-]{6,}|ojo_[\w-]{20,}|Bearer\s+[\w.~+/-]{12,}=*|-----BEGIN[^-]+PRIVATE KEY-----[\s\S]*?(?:-----END[^-]+-----|$))/g;
/** Quita secretos de cualquier dato antes de registrarlo, enseñarlo o exportarlo. */
export function tapar(v, nombre = '') {
  if (typeof v === 'string') return nombre && NOMBRE_SECRETO.test(nombre) ? '••••' : v.replace(SECRETO, '••••');
  if (Array.isArray(v)) return v.map(x => tapar(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tapar(x, k)]));
  return v;
}

/** Lee un archivo privado; si no existe lo crea. `lugares` va de más a menos protegido. */
function privado(lugares, nombre, crear) {
  for (const d of lugares) { const f = path.join(d, nombre); if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim(); }
  const dato = crear();
  for (const d of lugares) try { fs.writeFileSync(path.join(d, nombre), dato, { flag: 'wx', mode: 0o600 }); return dato.trim(); } catch { /* carpeta de solo lectura: se prueba la siguiente */ }
  throw Error('No se pudo guardar ' + nombre);
}

export function abrirControl({ datos, reservado }) {
  const dir = path.join(datos, 'ojo'), blobs = path.join(dir, 'archivos'), subidas = path.join(dir, 'subidas');
  for (const d of [blobs, subidas]) fs.mkdirSync(d, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'ojo.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;'); db.exec(ESQUEMA);
  const cache = new Map(), q = s => cache.get(s) ?? cache.set(s, db.prepare(s)).get(s);
  const lugares = [...new Set([reservado, dir].filter(Boolean))];
  const maestra = Buffer.from(privado(lugares, 'ojo-maestra.key', () => randomBytes(32).toString('hex')), 'hex');
  if (maestra.length !== 32) throw Error('Clave maestra incorrecta.');
  const firma = createPrivateKey(privado(lugares, 'ojo-firma.pem', () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' })));
  const publica = createPublicKey(firma).export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const tx = f => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  function auditar(quien, accion, objeto = '', detalle = {}) {
    const previa = q('SELECT huella FROM auditoria ORDER BY id DESC LIMIT 1').get()?.huella ?? '', fecha = Date.now(), d = JSON.stringify(tapar(detalle)).slice(0, 4000);
    q('INSERT INTO auditoria (fecha,quien,accion,objeto,detalle,previa,huella) VALUES (?,?,?,?,?,?,?)').run(fecha, quien, accion, String(objeto).slice(0, 200), d, previa, sha([previa, fecha, quien, accion, String(objeto).slice(0, 200), d].join('\n')));
  }
  /** Recalcula la cadena entera: si alguien tocó una línea con otra herramienta, se nota. */
  function auditoriaIntacta() {
    let previa = '';
    for (const x of q('SELECT * FROM auditoria ORDER BY id').iterate()) {
      if (x.previa !== previa || x.huella !== sha([previa, x.fecha, x.quien, x.accion, x.objeto, x.detalle].join('\n'))) return false;
      previa = x.huella;
    }
    return true;
  }
  const boveda = {
    guardar(clave, valor, info = {}) {
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', maestra, iv); c.setAAD(Buffer.from(clave));
      const cuerpo = Buffer.concat([c.update(JSON.stringify(valor), 'utf8'), c.final()]);
      q('INSERT INTO secretos VALUES (?,?,?,?) ON CONFLICT(clave) DO UPDATE SET dato=excluded.dato,info=excluded.info,fecha=excluded.fecha').run(clave, Buffer.concat([iv, c.getAuthTag(), cuerpo]).toString('base64'), JSON.stringify(info), Date.now());
    },
    leer(clave) {
      const x = q('SELECT dato FROM secretos WHERE clave=?').get(clave); if (!x) return null;
      const b = Buffer.from(x.dato, 'base64'), d = createDecipheriv('aes-256-gcm', maestra, b.subarray(0, 12)); d.setAAD(Buffer.from(clave)); d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    },
    /** Sólo la ficha pública (servidor, usuario, fecha). El secreto nunca sale por aquí. */
    ficha(clave) { const x = q('SELECT info,fecha FROM secretos WHERE clave=?').get(clave); return x ? { ...JSON.parse(x.info), fecha: x.fecha } : null; },
    fichas: prefijo => q('SELECT clave,info,fecha FROM secretos WHERE substr(clave,1,?)=?').all(prefijo.length, prefijo).map(x => ({ clave: x.clave, ...JSON.parse(x.info), fecha: x.fecha })),
    anotar(clave, info) { q('UPDATE secretos SET info=? WHERE clave=?').run(JSON.stringify(info), clave); },
    borrar: clave => q('DELETE FROM secretos WHERE clave=?').run(clave).changes > 0,
  };
  const archivo = h => { if (!HUELLA.test(h)) throw Error('Huella incorrecta'); return path.join(blobs, h.slice(0, 2), h); };
  const almacen = {
    ruta: archivo, tiene: h => HUELLA.test(h) && fs.existsSync(archivo(h)),
    poner(b) { const h = sha(b), f = archivo(h); if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.' + azar(6); fs.writeFileSync(t, b, { flush: true }); fs.renameSync(t, f); } return h; },
    leer: h => fs.readFileSync(archivo(h)),
  };
  const ajuste = (clave, defecto) => { const x = q('SELECT valor FROM ajustes WHERE clave=?').get(clave); return x ? JSON.parse(x.valor) : defecto; };
  return { db, q, tx, auditar, auditoriaIntacta, boveda, almacen, subidas, dir, publica, ajuste,
    ajustar: (clave, v) => q('INSERT INTO ajustes VALUES (?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(clave, JSON.stringify(v)),
    firmar: t => sign(null, Buffer.from(t), firma).toString('hex'), comprobarFirma: (t, f) => verify(null, Buffer.from(t), createPublicKey(firma), Buffer.from(f, 'hex')) };
}
