// Eventos y modos del juego: textos, miniaturas, horarios, orden y apagado de emergencia.
import { sha } from './base.mjs';

/** Lo que el juego trae de serie. El panel sólo guarda diferencias; borrar un cambio devuelve el original. */
export const SERIE = {
  modo: [['duelo-tactico', 'Duelo táctico', '4v4'], ['escaramuza', 'Escaramuza', '2v2'], ['batalla-total', 'Batalla total', '6v6'], ['todos-contra-todos', 'Todos contra todos', 'Libre'], ['operacion-eclipse', 'Operación Eclipse', 'Evento'], ['duelo-4v4', 'Duelo 4v4', '4v4']],
  evento: [['operacion-eclipse', 'Operación Eclipse', 'Temporada'], ['zona-cero', 'Zona cero', 'Escuadrón'], ['fiebre-xp', 'Fiebre de XP', 'Bonificación'], ['torneo-2v2', 'Torneo 2v2', 'Competitivo'], ['fin-de-semana-x2', 'Fin de semana ×2', 'Bonificación'], ['desafio-precision', 'Desafío de Precisión', 'Individual'], ['asalto-medianoche', 'Asalto de medianoche', 'Próximamente'], ['incursion-solar', 'Incursión Solar', 'Próximamente'], ['protocolo-alba', 'Protocolo Alba', 'Pasado'], ['asedio-orbital', 'Asedio Orbital', 'Pasado']],
};
/** Medidas de un WebP leyendo sólo su cabecera (VP8, VP8L y VP8X). */
export function medirWebp(b) {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP' || b.readUInt32LE(4) + 8 > b.length + 1) return null;
  const t = b.toString('latin1', 12, 16);
  if (t === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (t === 'VP8L' && b[20] === 0x2f) { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: (n >>> 14 & 0x3fff) + 1 }; }
  if (t === 'VP8 ' && b[23] === 0x9d && b[24] === 1 && b[25] === 0x2a) return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  return null;
}
/** Medidas de un GIF y cuántos cuadros tiene. */
export function medirGif(b) {
  if (b.length < 14 || !/^GIF8[79]a$/.test(b.toString('latin1', 0, 6)) || b.at(-1) !== 0x3b) return null;
  const r = { w: b.readUInt16LE(6), h: b.readUInt16LE(8), cuadros: 0 }; let i = 13 + (b[10] & 128 ? 3 * 2 ** ((b[10] & 7) + 1) : 0);
  const bloques = () => { while (i < b.length && b[i]) i += b[i] + 1; i++; };
  while (i < b.length && b[i] !== 0x3b) { if (b[i] === 0x21) { i += 2; bloques(); } else if (b[i] === 0x2c) { r.cuadros++; const f = b[i + 9]; i += 10 + (f & 128 ? 3 * 2 ** ((f & 7) + 1) : 0) + 1; bloques(); } else return null; }
  return i < b.length && r.cuadros ? r : null;
}
const USOS = { miniatura: { razon: 16 / 9, min: 320, max: 1600, peso: 600 * 1024 }, splash: { razon: 16 / 9, min: 960, max: 2560, peso: 1800 * 1024 } };

export function crearContenido(ctl, { error, emitir }) {
  const { q, auditar, almacen } = ctl;
  let memo = null; const limpiar = () => { memo = null; };
  /** El navegador del panel prepara las variantes WebP; aquí se comprueba cada una antes de aceptarla. */
  function imagen(b, yo) {
    const u = USOS[b.uso] ?? error(400, 'Uso de imagen desconocido.');
    if (!Array.isArray(b.variantes) || !b.variantes.length || b.variantes.length > 3) error(400, 'Faltan las variantes de la imagen.');
    const r = b.variantes.map(t => { const d = Buffer.from(String(t), 'base64'), m = medirWebp(d);
      if (!m) error(400, 'La imagen no es un WebP correcto.'); if (d.length > u.peso) error(413, `La imagen pesa ${Math.ceil(d.length / 1024)} KB y el máximo es ${u.peso / 1024} KB.`);
      if (Math.abs(m.w / m.h / u.razon - 1) > .02) error(400, 'La imagen debe ser 16:9.'); if (m.w < u.min || m.w > u.max) error(400, `El ancho debe estar entre ${u.min} y ${u.max} píxeles.`);
      return { d, ...m }; }).sort((a, z) => a.w - z.w).map(x => ({ sha: almacen.poner(x.d), w: x.w, h: x.h, bytes: x.d.length }));
    auditar(yo.usuario, 'imagen-subir', b.uso, { variantes: r.map(x => x.sha.slice(0, 12) + ' ' + x.w + 'x' + x.h) }); return { variantes: r };
  }
  /** Diapositiva de la pantalla de actualización: GIF o WebP (también animado), tal como se sube. */
  function animada(b, yo) {
    const d = Buffer.from(String(b.datos ?? ''), 'base64'), gif = medirGif(d), m = gif ?? medirWebp(d); if (!m) error(400, 'Usa una imagen GIF o WebP correcta.');
    if (d.length > 4 * 1024 * 1024) error(413, 'La imagen pesa más de 4 MB. Reduce su tamaño o su duración.'); if (m.w < 320 || m.w > 2560 || m.h < 180 || m.h > 1440) error(400, 'La imagen debe medir entre 320×180 y 2560×1440 píxeles.');
    const h = almacen.poner(d); auditar(yo.usuario, 'imagen-subir', 'actualizacion', { sha: h.slice(0, 12), tipo: gif ? 'gif' : 'webp', medidas: m.w + 'x' + m.h }); return { sha: h, tipo: gif ? 'gif' : 'webp', w: m.w, h: m.h, bytes: d.length };
  }
  function guardar(b, yo) {
    if (!Object.hasOwn(SERIE, b.tipo) || typeof b.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(b.id)) error(400, 'Elemento desconocido.');
    if (!SERIE[b.tipo].some(m => m[0] === b.id)) error(400, 'Ese modo o evento no existe en el juego.');
    const antes = q('SELECT * FROM contenido WHERE tipo=? AND id=?').get(b.tipo, b.id), d = antes ? JSON.parse(antes.doc) : {}, c = b.cambios;
    if (!c || typeof c !== 'object') error(400, 'Faltan los cambios.');
    for (const [k, max] of [['titulo', 40], ['descripcion', 240], ['badge', 18]]) if (c[k] !== undefined) { if (typeof c[k] !== 'string' || [...c[k]].length > max) error(400, `El campo ${k} admite ${max} caracteres.`); d[k] = c[k].trim(); }
    if (c.estado !== undefined) { if (!['activo', 'oculto', 'apagado'].includes(c.estado)) error(400, 'Estado desconocido.'); d.estado = c.estado; }
    if (c.orden !== undefined) { if (!Number.isInteger(c.orden) || c.orden < 0 || c.orden > 99) error(400, 'Orden incorrecto.'); d.orden = c.orden; }
    for (const k of ['desde', 'hasta']) if (c[k] !== undefined) { if (c[k] !== null && !Number.isSafeInteger(c[k])) error(400, 'Fecha incorrecta.'); d[k] = c[k]; }
    if (d.desde && d.hasta && d.desde >= d.hasta) error(400, 'El final debe ser posterior al inicio.');
    if (c.miniatura !== undefined) { if (c.miniatura !== null && !(Array.isArray(c.miniatura) && c.miniatura.length && c.miniatura.length <= 3 && c.miniatura.every(x => almacen.tiene(x?.sha) && Number.isInteger(x.w)))) error(400, 'Sube primero la miniatura.'); d.miniatura = c.miniatura && c.miniatura.map(x => ({ sha: x.sha, w: x.w })); }
    for (const k of Object.keys(d)) if (d[k] === '' || d[k] === null) delete d[k];
    const version = (antes?.version ?? 0) + 1;
    q('INSERT INTO contenido VALUES (?,?,?,?,?,?) ON CONFLICT(tipo,id) DO UPDATE SET doc=excluded.doc,version=excluded.version,fecha=excluded.fecha,por=excluded.por').run(b.tipo, b.id, JSON.stringify(d), version, Date.now(), yo.usuario);
    limpiar(); auditar(yo.usuario, c.estado === 'apagado' ? 'apagado-emergencia' : 'contenido', b.tipo + ':' + b.id, c);
    emitir({ tipo: 'contenido', version: publico().version }); return { tipo: b.tipo, id: b.id, version, ...d };
  }
  function publico() {
    if (memo) return memo;
    const r = { modo: {}, evento: {} };
    for (const x of q('SELECT * FROM contenido ORDER BY tipo,id').all()) r[x.tipo][x.id] = { ...JSON.parse(x.doc), v: x.version };
    const cuerpo = { modos: r.modo, eventos: r.evento }; return memo = { version: sha(JSON.stringify(cuerpo)).slice(0, 16), ...cuerpo };
  }
  return { imagen, animada, guardar, publico,
    lista() { const p = publico(), unir = (tipo, cambios) => SERIE[tipo].map(([id, serie, etiqueta]) => ({ id, serie, etiqueta, titulo: serie, ...cambios[id], tipo }));
      return { version: p.version, modos: unir('modo', p.modos), eventos: unir('evento', p.eventos) }; } };
}
