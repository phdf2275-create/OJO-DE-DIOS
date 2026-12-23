// Administradores, roles y sesiones con renovación rotatoria.
import * as cripto from 'node:crypto';
import { promisify } from 'node:util';
import { azar, sha } from './base.mjs';

/** Intervenir en el juego: saldos e inventario, sanciones, salas, balance, cortes y mantenimiento. */
const JUEGO = ['economia', 'moderar', 'sala', 'ajustes', 'emergencia', 'infra'];
/** Qué puede hacer cada rol. El servidor lo comprueba siempre; la web sólo oculta botones. */
export const ROLES = {
  super_admin: ['lectura', ...JUEGO, 'contenido', 'ota', 'fallos', 'aprobar', 'terminal', 'admins', 'secretos'],
  // Administrador normal: todo menos crear usuarios o claves MCP ('admins') y tocar los accesos de la VPS ('secretos').
  admin: ['lectura', ...JUEGO, 'contenido', 'ota', 'fallos', 'aprobar', 'terminal'],
  release_manager: ['lectura', 'emergencia', 'infra', 'contenido', 'ota', 'fallos', 'aprobar', 'terminal'],
  content_editor: ['lectura', 'contenido', 'terminal'],
  viewer: ['lectura'],
};
export const DUENO = 'propietario';
const ACCESO = 15 * 60e3, TOPE = 12 * 3600e3;
const scrypt = promisify(cripto.scrypt), SC = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const argon = cripto.argon2 && promisify(cripto.argon2), AR = { parallelism: 1, tagLength: 32, memory: 65536, passes: 3 };

export function claveBuena(t) {
  const v = typeof t === 'string' && t.isWellFormed() && !/\p{Cc}/u.test(t) ? t.normalize('NFC') : '', n = [...v].length;
  return n >= 15 && n <= 128 && v.trim() && !/^(.{1,8})\1+$/iu.test(v) ? v : null;
}
/** Quita los espacios y caracteres invisibles que se cuelan al copiar la contraseña de un mensaje. */
export const sinBordes = t => typeof t === 'string' ? t.replace(/^[\s\u200B-\u200F\u2060\uFEFF]+|[\s\u200B-\u200F\u2060\uFEFF]+$/gu, '') : t;
/** La clave tal como llega y, si trae espacios alrededor, también sin ellos. */
async function probar(t, comprobar) { if (await comprobar(t)) return true; const l = sinBordes(t); return l !== t && comprobar(l); }
async function derivar(tipo, texto, sal) { return tipo === 'argon2id' ? argon('argon2id', { ...AR, message: Buffer.from(texto), nonce: sal }) : scrypt(texto, sal, 32, SC); }
export async function cifrarClave(t) {
  const sal = cripto.randomBytes(16), tipo = argon ? 'argon2id' : 'scrypt';
  return JSON.stringify({ tipo, sal: sal.toString('hex'), h: (await derivar(tipo, t, sal)).toString('hex') });
}
const FALSO = { tipo: argon ? 'argon2id' : 'scrypt', sal: '0'.repeat(32), h: '0'.repeat(64) };
export async function coincide(t, guardado) {
  const c = guardado ? JSON.parse(guardado) : FALSO, v = claveBuena(t) ?? 'x'.repeat(15);
  const ok = cripto.timingSafeEqual(await derivar(c.tipo, v, Buffer.from(c.sal, 'hex')), Buffer.from(c.h, 'hex'));
  return ok && !!guardado && claveBuena(t) !== null;
}

export function crearAdmins(ctl, { verificarDueno, error, cerrada = () => {} }) {
  const { q, tx, auditar } = ctl;
  q('INSERT OR IGNORE INTO admins (usuario,rol,acceso,activo,creado,creado_por) VALUES (?,?,NULL,1,?,?)').run(DUENO, 'super_admin', Date.now(), 'sistema');
  // Las sesiones viven en la base, pero reiniciar el servidor las cierra: igual que hasta ahora.
  q('DELETE FROM sesiones_admin').run();
  const cerrarDe = usuario => { for (const { familia } of q('SELECT DISTINCT familia FROM sesiones_admin WHERE usuario=?').all(usuario)) cerrarFamilia(familia); };
  function cerrarFamilia(f) { q('DELETE FROM sesiones_admin WHERE familia=?').run(f); cerrada(f); }
  function emitir(usuario, familia = azar(12), tope = Date.now() + TOPE) {
    const token = azar(), renovar = azar(), caduca = Math.min(Date.now() + ACCESO, tope);
    const poner = q('INSERT INTO sesiones_admin (hash,familia,usuario,tipo,caduca,tope) VALUES (?,?,?,?,?,?)');
    poner.run(sha(token), familia, usuario, 'acceso', caduca, tope); poner.run(sha(renovar), familia, usuario, 'renovar', tope, tope);
    return { ok: true, token, renovar, caduca, tope, usuario, ...(rol => ({ rol, permisos: ROLES[rol] ?? [] }))(q('SELECT rol FROM admins WHERE usuario=?').get(usuario).rol) };
  }
  const nombre = u => typeof u === 'string' && u.trim() ? u.trim().toLowerCase() : DUENO;
  return {
    async entrar(b) {
      const u = nombre(b.usuario), a = q('SELECT * FROM admins WHERE usuario=? AND activo=1').get(u);
      const ok = await probar(b.clave, t => u === DUENO ? verificarDueno(t) : coincide(t, a?.acceso));
      // El motivo sólo se ve en Auditoría, ya dentro del panel. Un usuario desconocido no se copia: podría ser una contraseña escrita en el campo equivocado.
      if (!ok || !a) { const e = a ? null : q('SELECT usuario FROM admins WHERE usuario=?').get(u); auditar(a || e ? u : 'desconocido', 'acceso-fallido', '', { motivo: a ? 'La contraseña no coincide' : e ? 'El acceso está desactivado' : 'Ese usuario no existe' }); error(401, 'Contraseña incorrecta.'); }
      if (!q('SELECT 1 FROM admins WHERE usuario=? AND activo=1').get(u)) error(401, 'Contraseña incorrecta.');   // lo eliminaron o desactivaron mientras se comprobaba
      cerrarDe(u); q('UPDATE admins SET ultimo=? WHERE usuario=?').run(Date.now(), u); auditar(u, 'entrar');
      return emitir(u);
    },
    /** Cada renovación sirve una vez. Si aparece usada otra vez, alguien la copió: se cierra todo. */
    renovar(b) {
      const s = typeof b.renovar === 'string' && q("SELECT * FROM sesiones_admin WHERE hash=? AND tipo='renovar' AND caduca>?").get(sha(b.renovar), Date.now());
      if (!s) error(401, 'Inicia sesión en Ojo de Dios.');
      if (s.usada) { cerrarFamilia(s.familia); auditar(s.usuario, 'sesion-repetida'); error(401, 'Inicia sesión en Ojo de Dios.'); }
      q('UPDATE sesiones_admin SET usada=1 WHERE hash=?').run(s.hash);
      q("UPDATE sesiones_admin SET caduca=min(caduca,?) WHERE familia=? AND tipo='acceso'").run(Date.now() + 20000, s.familia);
      return emitir(s.usuario, s.familia, s.tope);
    },
    quien(token) {
      const s = token && q("SELECT s.familia,s.usuario,a.rol FROM sesiones_admin s JOIN admins a ON a.usuario=s.usuario AND a.activo=1 WHERE s.hash=? AND s.tipo='acceso' AND s.caduca>?").get(sha(token), Date.now());
      return s ? { ...s, permisos: ROLES[s.rol] ?? [] } : null;
    },
    viva: f => !!q("SELECT 1 FROM sesiones_admin WHERE familia=? AND caduca>?").get(f, Date.now()),
    salir(f, usuario) { cerrarFamilia(f); auditar(usuario, 'salir'); return { ok: true }; },
    /** Comprueba que un usuario y su contraseña sirven, sin abrir sesión. */
    async probar(b, yo) { const u = nombre(b.usuario), a = q('SELECT * FROM admins WHERE usuario=?').get(u); if (!a || u === DUENO) error(404, 'Ese usuario no existe.'); const bien = await probar(b.clave, t => coincide(t, a.acceso)); auditar(yo.usuario, 'admin-probar', u, { coincide: bien }); return { bien, activo: !!a.activo }; },
    lista: () => q('SELECT usuario,rol,activo,creado,creado_por,ultimo FROM admins ORDER BY creado').all().map(a => ({ ...a, dentro: !!q('SELECT 1 FROM sesiones_admin WHERE usuario=? AND caduca>?').get(a.usuario, Date.now()) })),
    async crear(b, yo) {
      const u = nombre(b.usuario);
      if (!/^[a-z0-9._-]{3,24}$/.test(u) || u === DUENO) error(400, 'El usuario debe tener de 3 a 24 letras, números, punto o guion.');
      if (!Object.hasOwn(ROLES, b.rol)) error(400, 'Rol desconocido.');
      const clave = claveBuena(sinBordes(b.clave)); if (!clave) error(400, 'La contraseña debe tener de 15 a 128 caracteres y no ser repetitiva.');
      if (!q('INSERT OR IGNORE INTO admins (usuario,rol,acceso,activo,creado,creado_por) VALUES (?,?,?,1,?,?)').run(u, b.rol, await cifrarClave(clave), Date.now(), yo.usuario).changes) error(409, 'Ese usuario ya existe.');
      auditar(yo.usuario, 'admin-crear', u, { rol: b.rol }); return { usuario: u };
    },
    async cambiar(b, yo) {
      const u = nombre(b.usuario), a = q('SELECT * FROM admins WHERE usuario=?').get(u); if (!a) error(404, 'Ese usuario no existe.');
      if (u === DUENO) error(400, 'El propietario se gestiona en la VPS con la acción CambiarClave.');
      if (b.rol !== undefined && !Object.hasOwn(ROLES, b.rol)) error(400, 'Rol desconocido.');
      const clave = b.clave === undefined ? undefined : claveBuena(sinBordes(b.clave)); if (clave === null) error(400, 'La contraseña debe tener de 15 a 128 caracteres y no ser repetitiva.');
      const h = clave ? await cifrarClave(clave) : a.acceso;
      tx(() => q('UPDATE admins SET rol=?,activo=?,acceso=? WHERE usuario=?').run(b.rol ?? a.rol, b.activo === undefined ? a.activo : b.activo ? 1 : 0, h, u));
      cerrarDe(u);   // cualquier cambio obliga a entrar otra vez
      auditar(yo.usuario, 'admin-cambiar', u, { rol: b.rol, activo: b.activo, clave_cambiada: b.clave !== undefined }); return { usuario: u };
    },
    /** Borra el acceso y todo lo que abría: sesiones, claves MCP que creó y su historial de Terminal. La auditoría se conserva. */
    eliminar(b, yo) {
      if (typeof b.usuario !== 'string' || !b.usuario.trim()) error(400, 'Falta el usuario.');
      const u = nombre(b.usuario), a = q('SELECT rol FROM admins WHERE usuario=?').get(u); if (!a) error(404, 'Ese usuario no existe.');
      if (u === DUENO) error(400, 'El propietario no se puede eliminar.');
      if (u === yo.usuario) error(400, 'No puedes eliminar tu propio usuario.');
      const claves = tx(() => {
        q('DELETE FROM admins WHERE usuario=?').run(u); q('DELETE FROM terminal WHERE usuario=?').run(u);
        return Number(q('UPDATE claves_mcp SET revocada=? WHERE por=? AND revocada IS NULL').run(Date.now(), u).changes);
      });
      cerrarDe(u); auditar(yo.usuario, 'admin-eliminar', u, { rol: a.rol, claves_mcp_revocadas: claves }); return { usuario: u, claves };
    },
  };
}
