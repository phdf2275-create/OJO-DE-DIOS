// Versiones del juego: subida, troceado, firma, publicación gradual y vuelta atrás.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { sha, azar, HUELLA } from './base.mjs';

export const CANALES = ['stable', 'beta', 'hotfix'];
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, MAX_EXE = 400 * 1024 * 1024, PIEZA = 2 * 1024 * 1024;
export const comparar = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

/* Trozos por contenido (Gear): cambiar una parte del .exe no mueve los cortes del resto, así el jugador sólo baja lo distinto.
 * El mismo cálculo está en src-tauri/src/platform/ota.rs: si se cambia uno, se cambia el otro. */
const GEAR = Uint32Array.from({ length: 256 }, (_, i) => createHash('sha256').update('hdf-gear-' + i).digest().readUInt32LE(0));
const MIN = 16 * 1024, MAX = 256 * 1024;
export function trocear(b) {
  const r = [];
  for (let ini = 0; ini < b.length;) {
    const tope = Math.min(b.length, ini + MAX); let i = Math.min(b.length, ini + MIN), h = 0;
    for (; i < tope; i++) { h = ((h << 1) + GEAR[b[i]]) >>> 0; if (h >>> 16 === 0) { i++; break; } }
    r.push(b.subarray(ini, i)); ini = i;
  }
  return r;
}
const texto = (v, max, def = '') => typeof v === 'string' ? v.trim().slice(0, max) : def;

export function crearOta(ctl, { error, emitir }) {
  const { q, tx, auditar, almacen, subidas, firmar, publica } = ctl;
  const abiertas = new Map();
  const ver = x => x && { ...x, doc: JSON.parse(x.doc), exe: x.exe ? (({ sha, tam, trozos }) => ({ sha, tam, trozos: trozos.length }))(JSON.parse(x.exe)) : null, manifiesto: undefined, firma: x.firma ? x.firma.slice(0, 16) : null };
  const una = seq => q('SELECT * FROM releases WHERE seq=?').get(Number(seq)) ?? error(404, 'Esa versión no existe.');

  /* ---- subida del .exe por piezas ---- */
  function subir(b, yo) {
    if (b.id === undefined) {
      if (!Number.isSafeInteger(b.tam) || b.tam < 1024 || b.tam > MAX_EXE) error(400, 'El archivo debe ser el .exe del juego (máximo 400 MB).');
      if (abiertas.size >= 3) error(429, 'Hay otras subidas en curso.');
      const id = azar(12), f = path.join(subidas, id); fs.writeFileSync(f, '');
      abiertas.set(id, { f, tam: b.tam, n: 0, quien: yo.usuario, t: Date.now() }); return { id, pieza: PIEZA };
    }
    const s = abiertas.get(b.id); if (!s || s.quien !== yo.usuario) error(404, 'La subida caducó. Empieza de nuevo.');
    if (b.desde !== s.n) error(409, 'Pieza fuera de orden.');
    const d = Buffer.from(texto(b.datos, 4 * PIEZA), 'base64'); if (!d.length || d.length > PIEZA || s.n + d.length > s.tam) error(400, 'Pieza incorrecta.');
    fs.appendFileSync(s.f, d); s.n += d.length; s.t = Date.now();
    if (s.n < s.tam) return { recibido: s.n };
    abiertas.delete(b.id);
    try {
      const exe = fs.readFileSync(s.f);
      if (exe.readUInt16LE(0) !== 0x5a4d) error(400, 'No es un programa de Windows.');
      const marca = (n, re) => { const i = exe.indexOf(n); return i < 0 ? null : re.exec(exe.subarray(i, i + 120).toString('latin1'))?.[1] ?? null; };
      const version = marca('HDF-VERSION:', /^HDF-VERSION:(\d+\.\d+\.\d+);/), clave = marca('HDF-FIRMA:', /^HDF-FIRMA:([0-9a-f]{64});/);
      if (!version) error(400, 'Este .exe no lleva el actualizador. Compila el juego actual y sube ese archivo.');
      if (clave !== publica) error(400, 'Este .exe confía en otra firma: los jugadores no podrían volver a actualizarse. No se acepta.');
      const trozos = trocear(exe).map(t => [almacen.poner(t), t.length]), huella = sha(exe);
      const doc = { sha: huella, tam: exe.length, version, trozos };
      ctl.ajustar('exe:' + huella, doc); auditar(yo.usuario, 'exe-subir', version, { huella, bytes: exe.length, trozos: trozos.length });
      const previo = q("SELECT exe FROM releases WHERE exe IS NOT NULL AND estado='publicada' ORDER BY seq DESC LIMIT 1").get(), tenia = new Set(previo ? JSON.parse(previo.exe).trozos.map(t => t[0]) : []);
      return { listo: true, sha: huella, version, tam: exe.length, descarga: trozos.reduce((n, t) => n + (tenia.has(t[0]) ? 0 : t[1]), 0) };
    } finally { fs.rmSync(s.f, { force: true }); }
  }
  setInterval(() => { for (const [id, s] of abiertas) if (Date.now() - s.t > 15 * 60e3) { fs.rmSync(s.f, { force: true }); abiertas.delete(id); } }, 60e3).unref();

  /* ---- pantalla de actualización (antes del inicio de sesión) ---- */
  const PANTALLA = { activa: true, bloqueo: false, rev: 0, laminas: [] };
  const pantalla = () => ({ ...PANTALLA, ...ctl.ajuste('pantalla-ota', {}) });
  /** Interruptor general, bloqueo obligatorio y diapositivas (imagen o GIF, etiqueta, título, texto, orden y encendido de cada una). */
  function guardarPantalla(b, yo) {
    const a = pantalla(), n = { ...a, rev: a.rev + 1 }; for (const k of ['activa', 'bloqueo']) if (b[k] !== undefined) { if (typeof b[k] !== 'boolean') error(400, 'Valor no válido.'); n[k] = b[k]; }
    if (b.laminas !== undefined) {
      if (!Array.isArray(b.laminas) || b.laminas.length > 20) error(400, 'Se admiten hasta 20 diapositivas.');
      n.laminas = b.laminas.map((s, i) => {
        const x = { id: /^[\w-]{4,24}$/.test(s?.id ?? '') ? s.id : azar(6), activa: s?.activa !== false, etiqueta: texto(s?.etiqueta, 24), titulo: texto(s?.titulo, 60), texto: texto(s?.texto, 400), destacada: s?.destacada === true, ms: Math.min(30000, Math.max(2000, Math.trunc(Number(s?.ms)) || 6000)), sha: s?.sha || null };
        if (!x.titulo) error(400, `La diapositiva ${i + 1} necesita un título.`); if (x.sha && !almacen.tiene(x.sha)) error(400, `Falta la imagen de la diapositiva ${i + 1}. Súbela otra vez.`); return x; });
    }
    ctl.ajustar('pantalla-ota', n); auditar(yo.usuario, 'pantalla-actualizacion', n.activa ? 'encendida' : 'apagada', { bloqueo: n.bloqueo, laminas: n.laminas.length }); emitir({ tipo: 'ota', seq: 0 }); return n;
  }
  /** Lo que recibe el juego: sólo las diapositivas encendidas, en su orden. */
  const pantallaPublica = () => { const p = pantalla(); return { activa: p.activa, bloqueo: p.bloqueo, rev: p.rev, laminas: p.laminas.filter(s => s.activa).map(({ activa, ...s }) => s) }; };

  function carrusel(v) {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > 12) error(400, 'El carrusel admite hasta 12 imágenes.');
    return v.map(s => { if (!almacen.tiene(s?.sha)) error(400, 'Falta una imagen del carrusel. Súbela otra vez.');
      return { sha: s.sha, ms: Math.min(30000, Math.max(1500, Math.trunc(Number(s.ms)) || 5000)), texto: texto(s.texto, 140) }; });
  }
  /** Crea o corrige un borrador. */
  function preparar(b, yo) {
    const antes = b.seq ? una(b.seq) : null; if (antes && antes.estado !== 'borrador') error(409, 'Sólo se editan borradores. Crea una versión nueva.');
    const d = antes ? JSON.parse(antes.doc) : {}, exeId = b.exe ?? (antes?.exe ? JSON.parse(antes.exe).sha : null);
    const exe = exeId ? ctl.ajuste('exe:' + exeId, null) ?? error(400, 'Sube primero el .exe.') : null;
    const version = texto(b.version, 16) || exe?.version || antes?.version || ''; if (!VERSION.test(version)) error(400, 'La versión debe ser como 0.13.0.');
    if (exe && exe.version !== version) error(400, `El .exe subido es la ${exe.version}, no la ${version}.`);
    const canal = b.canal ?? antes?.canal ?? 'stable'; if (!CANALES.includes(canal)) error(400, 'Canal desconocido.');
    const minima = texto(b.minima, 16, d.minima ?? '') || '0.0.0', desde = texto(b.desde, 16, d.desde ?? '');
    if (!VERSION.test(minima) || (desde && !VERSION.test(desde))) error(400, 'Versión mínima o actual incorrecta.');
    if (comparar(minima, version) > 0) error(400, 'La versión mínima no puede ser mayor que la nueva.');
    const doc = { desde, minima, obligatoria: b.obligatoria ?? d.obligatoria ?? false, cta: texto(b.cta, 28, d.cta ?? '') || 'Actualizar', titulo: texto(b.titulo, 60, d.titulo ?? '') || 'Nueva actualización',
      notas: texto(b.notas, 4000, d.notas ?? ''), splash: b.splash === undefined ? d.splash ?? [] : carrusel(b.splash) };
    const pct = b.pct === undefined ? antes?.pct ?? 100 : porcentaje(b.pct);
    let seq = antes?.seq;
    if (seq) q('UPDATE releases SET version=?,canal=?,pct=?,doc=?,exe=? WHERE seq=?').run(version, canal, pct, JSON.stringify(doc), exe && JSON.stringify(exe), seq);
    else seq = Number(q('INSERT INTO releases (version,canal,estado,pct,doc,exe,creada,por) VALUES (?,?,?,?,?,?,?,?)').run(version, canal, 'borrador', pct, JSON.stringify(doc), exe && JSON.stringify(exe), Date.now(), yo.usuario).lastInsertRowid);
    auditar(yo.usuario, 'ota-preparar', version, { seq, canal, pct, ...doc }); return ver(una(seq));
  }
  const porcentaje = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 100) error(400, 'El despliegue va de 1 a 100 %.'); return n; };
  function sellar(r, extra = {}) {
    const d = JSON.parse(r.doc), e = JSON.parse(r.exe);
    const m = JSON.stringify({ v: 1, seq: r.seq, version: r.version, canal: r.canal, ...d, exe: { sha: e.sha, tam: e.tam, trozos: e.trozos }, publicada: Date.now(), ...extra });
    q("UPDATE releases SET estado='publicada',manifiesto=?,firma=?,publicada=? WHERE seq=?").run(m, firmar(m), Date.now(), r.seq);
  }
  function publicar(b, yo) {
    const r = una(b.seq); if (r.estado !== 'borrador') error(409, 'Esa versión ya no es un borrador.');
    if (!r.exe) error(400, 'Falta subir el .exe de esta versión.');
    // Cuentan también las retiradas: quien ya instaló una 0.13.0 mala no bajaría otra 0.13.0.
    const mayor = q("SELECT version FROM releases WHERE estado<>'borrador' AND canal=?").all(r.canal).map(x => x.version).sort(comparar).at(-1);
    if (mayor && comparar(r.version, mayor) <= 0) error(409, `La ${mayor} ya se publicó. La nueva debe tener un número mayor.`);
    for (const [h] of JSON.parse(r.exe).trozos) if (!almacen.tiene(h)) error(409, 'Faltan trozos del .exe. Súbelo otra vez.');
    // El número de orden siempre crece al publicar: el juego rechaza un manifiesto más viejo que el último que aplicó.
    const seq = tx(() => { const n = Number(q('INSERT INTO releases (version,canal,estado,pct,doc,exe,creada,por) SELECT version,canal,estado,pct,doc,exe,creada,por FROM releases WHERE seq=?').run(r.seq).lastInsertRowid); q('UPDATE arreglos SET release=? WHERE release=?').run(n, r.seq); q('DELETE FROM releases WHERE seq=?').run(r.seq); if (b.pct !== undefined) q('UPDATE releases SET pct=? WHERE seq=?').run(porcentaje(b.pct), n); sellar(una(n)); return n; });
    auditar(yo.usuario, 'ota-publicar', r.version, { seq, canal: r.canal, pct: una(seq).pct }); emitir({ tipo: 'ota', seq }); return ver(una(seq));
  }
  function desplegar(b, yo) {
    const r = una(b.seq); if (!['publicada', 'pausada'].includes(r.estado)) error(409, 'Esa versión no está publicada.');
    const estado = b.pausar === true ? 'pausada' : b.pausar === false ? 'publicada' : r.estado, pct = b.pct === undefined ? r.pct : porcentaje(b.pct);
    q('UPDATE releases SET estado=?,pct=? WHERE seq=?').run(estado, pct, r.seq); auditar(yo.usuario, estado === r.estado ? 'ota-porcentaje' : estado === 'pausada' ? 'ota-pausar' : 'ota-reanudar', r.version, { seq: r.seq, pct });
    emitir({ tipo: 'ota', seq: r.seq }); return ver(una(r.seq));
  }
  /** Retira una versión y ofrece la anterior a quien ya la tenía. */
  function revertir(b, yo) {
    const r = una(b.seq); if (!['publicada', 'pausada'].includes(r.estado)) error(409, 'Esa versión no está publicada.');
    const motivo = texto(b.motivo, 300), previa = q("SELECT * FROM releases WHERE seq<? AND canal=? AND estado='publicada' AND version<>? ORDER BY seq DESC LIMIT 1").get(r.seq, r.canal, r.version);
    const vuelta = tx(() => {
      // La misma versión puede estar publicada dos veces (la original y una restauración): se retiran todas.
      q("UPDATE releases SET estado='retirada',motivo=? WHERE canal=? AND version=? AND estado IN ('publicada','pausada')").run(motivo, r.canal, r.version); if (!previa) return null;
      const doc = { ...JSON.parse(previa.doc), obligatoria: true, titulo: 'Restaurando la versión anterior', notas: motivo || 'Retiramos la última versión por un problema.', minima: '0.0.0' };
      const n = Number(q('INSERT INTO releases (version,canal,estado,pct,doc,exe,creada,por) VALUES (?,?,?,?,?,?,?,?)').run(previa.version, r.canal, 'borrador', 100, JSON.stringify(doc), previa.exe, Date.now(), yo.usuario).lastInsertRowid);
      sellar(una(n), { vuelta: true, solo: [r.version] }); return n;
    });
    auditar(yo.usuario, 'ota-revertir', r.version, { seq: r.seq, vuelta: previa?.version ?? null, motivo }); emitir({ tipo: 'ota', seq: vuelta ?? r.seq });
    return { retirada: r.version, vuelve_a: previa?.version ?? null, nota: previa ? undefined : 'No hay una versión anterior subida: se dejó de ofrecer, pero quien ya la instaló la conserva.' };
  }
  /** Lo que ve cada juego al arrancar. */
  function paraCliente(x) {
    const p = pantallaPublica(); if (!p.activa) return { hay: false, pantalla: p };
    const r = buscar(x); return { ...r, ...(r.hay && p.bloqueo ? { obligatoria: true } : {}), pantalla: p };
  }
  function buscar({ version, canal, equipo }) {
    const v = VERSION.test(version) ? version : '0.0.0', canales = canal === 'beta' ? CANALES : ['stable', 'hotfix'];
    for (const r of q("SELECT * FROM releases WHERE estado='publicada' ORDER BY seq DESC").iterate()) {
      if (!canales.includes(r.canal)) continue;
      const m = JSON.parse(r.manifiesto), forzada = comparar(v, m.minima) < 0;
      if (m.solo ? !m.solo.includes(v) : comparar(r.version, v) <= 0) continue;
      if (!m.solo && !forzada && parseInt(sha(equipo + '|' + r.version).slice(0, 8), 16) % 100 >= r.pct) continue;
      return { hay: true, obligatoria: m.obligatoria || forzada, manifiesto: r.manifiesto, firma: r.firma };
    }
    return { hay: false };
  }
  return { pantalla, guardarPantalla, subir, preparar, publicar, desplegar, revertir, paraCliente, una: s => ver(una(s)),
    lista: () => q('SELECT * FROM releases ORDER BY seq DESC LIMIT 60').all().map(ver), esTrozo: h => HUELLA.test(h) };
}
