// Lo que comparten las secciones nuevas: datos con memoria, permisos, imágenes y formatos.
import { pedir, API } from './conector.js';
export { pedir, API };
export const O = globalThis.Ojo;   // piezas del panel original (botones, tablas, ventanas…)
export const { K, Ke: panel, dt: boton, lt: chip, Un: tabla, Xr: lista, er: campo, Ye: icono, ko: aviso, a0: ventana, Yr: cerrarVentana } = O;
export const yo = () => globalThis.OjoYo ?? { usuario: '', rol: '', permisos: [] };
export const puede = p => yo().permisos.includes(p);
export const NOMBRE_ROL = { super_admin: 'Superadministrador', admin: 'Administrador', release_manager: 'Gestor de versiones', content_editor: 'Editor de contenido', viewer: 'Solo consulta' };
export const fecha = t => t ? new Date(t).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const mb = n => n == null ? '—' : n >= 1048576 ? (n / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MB' : Math.ceil(n / 1024) + ' KB';
export const imagenDe = sha => `${API}/v1/contenido/imagen/${sha}`;
/** Los parches (0.0.N) comparten lista con las versiones del juego, pero tienen su propia sección. */
export const deParche = v => v.canal === 'hotfix' && /^0\.0\.\d+$/.test(v.version), deJuego = l => l.filter(v => !deParche(v));
export const vacio = t => `<p class="vacio">${t}</p>`;
export const etiqueta = (id, t, html) => `<div class="campo"><span><label for="${id}">${t}</label></span>${html}</div>`;
export const area = (id, v, { filas = 4, ph = '', e = '', max = 4000, et = '' } = {}) => `<textarea class="c" id="${id}" rows="${filas}" maxlength="${max}" placeholder="${K(ph)}" ${et ? `aria-label="${K(et)}"` : ''} ${e ? `data-e="${e}"` : ''}>${K(v)}</textarea>`;

/** Redibuja cuando no hay una ventana abierta: hacerlo antes perdería lo que se está escribiendo. */
let cola; const redibujar = () => { clearTimeout(cola); if (document.getElementById('velo').classList.contains('on')) cola = setTimeout(redibujar, 400); else O.un(); };
const memoria = new Map();
/** Devuelve lo último que se sabe y, si hace falta, lo pide y redibuja al llegar. */
export function traer(op, datos = {}) {
  const k = op + JSON.stringify(datos); let x = memoria.get(k); if (!x) memoria.set(k, x = { op, datos, viejo: true }); x.uso = performance.now();
  if (x.viejo && !x.pidiendo) { x.pidiendo = true; x.viejo = false; pedir(op, datos).then(v => { x.v = v; x.mal = null; }, e => { x.mal = e.message; }).finally(() => { x.pidiendo = false; if (memoria.get(k) === x) redibujar(); }); }
  return x;
}
export function invalidar(...ops) { for (const x of memoria.values()) if (ops.includes(x.op)) x.viejo = true; redibujar(); }
/** Vuelve a leer lo que está a la vista sin avisar; solo repinta si llegó algo distinto. */
export function repasar(...ops) {
  for (const op of ops) {
    let x = null; for (const y of memoria.values()) if (y.op === op && !(x?.uso > y.uso)) x = y;
    if (!x || x.pidiendo) continue; x.pidiendo = true; const firma = v => v == null ? '' : (O.firma[op] ?? JSON.stringify)(v);
    pedir(op, x.datos).then(v => { const cambia = x.mal || firma(v) !== firma(x.v); x.v = v; x.mal = null; if (cambia && [...memoria.values()].includes(x)) redibujar(); }, () => {}).finally(() => { x.pidiendo = false; if (x.viejo) redibujar(); });
  }
}
export const espera = x => x.mal ? `<div class="vacio">${K(x.mal)}<br><br>${boton('Reintentar', 'ctlRe', { id: x.op, c: 'mini' })}</div>` : vacio('Cargando…');
O.$t.ctlRe = op => invalidar(op);
addEventListener('ojo:dentro', () => memoria.clear());

/** Ejecuta una acción, avisa del resultado y refresca lo que cambió. */
export async function hacer(op, datos, { bien, refrescar = [], plazo } = {}) {
  try { const r = await pedir(op, datos, { plazo: plazo ?? 30000 }); if (bien) aviso(typeof bien === 'function' ? bien(r) : bien); invalidar(...refrescar); return r ?? true; }
  catch (e) { aviso(e.name === 'TimeoutError' ? 'El servidor tardó demasiado. Comprueba si el cambio se aplicó antes de repetirlo.' : e.message, 'mal'); return null; }
}
/** Confirmación para todo lo que llega a los jugadores. */
export const confirmar = (titulo, html, si, f, c = 'rojo') => ventana(titulo, html, { si, c, al: () => { f(); } });
/** Ventana con formulario: se queda abierta si la acción falla. */
export function formulario(titulo, html, si, enviarla, o = {}) {
  ventana(titulo, html, { si, ...o, al: () => { const f = document.querySelector('#velo form'), b = f.querySelector('footer button:last-child'); b.disabled = true; Promise.resolve(enviarla(f)).then(ok => { if (ok) { if (f.isConnected) cerrarVentana(); O.We(); } else b.disabled = false; }); return false; } });
}
export const base64 = async blob => { const u = new Uint8Array(await blob.arrayBuffer()); if (u.toBase64) return u.toBase64(); let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t); };
/** Convierte una imagen en variantes WebP 16:9 recortando por el centro. No amplía imágenes pequeñas. */
export async function subirImagen(archivo, uso) {
  const O_ = uso === 'splash' ? { anchos: [1920], min: 960, peso: 1800 * 1024 } : { anchos: [960, 480], min: 480, peso: 600 * 1024 };
  if (!/^image\/(png|jpeg|webp|avif)$/.test(archivo.type)) throw Error('Usa una imagen PNG, JPG, WebP o AVIF.'); if (archivo.size > 40 * 1048576) throw Error('La imagen pesa más de 40 MB.');
  const b = await createImageBitmap(archivo).catch(() => { throw Error('No se pudo leer la imagen.'); }), w0 = Math.min(b.width, Math.floor(b.height * 16 / 9)), h0 = Math.round(w0 * 9 / 16);
  if (w0 < O_.min) throw Error(`La imagen es pequeña: hacen falta al menos ${O_.min} × ${O_.min * 9 / 16} píxeles.`);
  const variantes = [];
  for (const w of new Set(O_.anchos.map(a => Math.floor(Math.min(a, w0) / 16) * 16))) {
    const c = new OffscreenCanvas(w, w * 9 / 16), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, (b.width - w0) / 2, (b.height - h0) / 2, w0, h0, 0, 0, c.width, c.height);
    let d; for (const q of [.86, .74, .6, .45]) { d = await c.convertToBlob({ type: 'image/webp', quality: q }); if (d.size <= O_.peso) break; } if (d.type !== 'image/webp') throw Error('Este navegador no crea WebP. Usa Chrome, Edge o Firefox.'); variantes.push(await base64(d));
  }
  const r = await pedir('imagen', { uso, variantes }, { plazo: 90000 }); return { ...r, recortada: Math.abs(b.width / b.height - 16 / 9) > .02 };
}
export function registrar(id, vista, grupo, despues) { O.Ze[id] = vista; const g = O.eg.find(x => x[0] === grupo)[1]; if (!g.includes(id)) { const i = despues ? g.indexOf(despues) + 1 : 0; g.splice(i, 0, id); } }
// Las secciones de siempre leen y escriben con las mismas funciones.
Object.assign(O, { traer, hacer, invalidar, repasar, puede, formulario, espera, pedir });
