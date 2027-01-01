// Pantalla de actualización (31 Update): interruptor general, bloqueo y diapositivas con imagen o GIF. Se ve antes del inicio de sesión.
import { O, K, boton, chip, campo, icono, aviso, pedir, puede, traer, espera, hacer, registrar, invalidar, imagenDe, etiqueta, area, base64, confirmar, deJuego } from './nucleo.js';
const S = O.H.pan = { l: null, rev: -1, sucio: false, sube: false };
const nueva = () => ({ activa: true, etiqueta: 'Novedad', titulo: '', texto: '', destacada: false, ms: 6000, sha: null });
const mia = () => { const v = traer('pantalla').v; if (v && (!S.sucio || !S.l) && S.rev !== v.rev) { S.l = structuredClone(v.laminas); S.rev = v.rev; S.sucio = false; } return v; };
const interruptor = (on, id, t, d, off) => `<div class="caja f s"><span class="crece"><b>${t}</b><p class="peq tenue">${d}</p></span><button type="button" class="sw" role="switch" aria-checked="${on}" aria-label="${t}" data-a="panOn" data-id="${id}" ${off ? 'disabled' : ''}></button></div>`;

registrar('actualizacion', { t: 'Pantalla de actualización', s: 'Contenido', i: 'amplia', render(r) {
  const x = traer('pantalla'), v = mia(), f = puede('ota'); if (!v) { r.innerHTML = `<div class="v"><section class="p col12"><div class="cu">${espera(x)}</div></section></div>`; return; }
  const n = S.l.length, V = traer('versiones').v && deJuego(traer('versiones').v.lista), pub = V?.find(z => z.estado === 'publicada');
  const falta = V && !pub ? `<section class="p col12"><div class="nota mal"><span class="crece"><b>Todavía no hay ninguna versión publicada, así que a los jugadores no les sale nada.</b> Las diapositivas sólo acompañan a una versión: sube el .exe nuevo en Actualizaciones y publícalo.</span>${boton('Ir a Actualizaciones', 'ir', { id: 'versiones', c: 'oro' })}</div></section>` : pub ? `<section class="p col12"><div class="nota"><span class="crece">Versión publicada: <b>${K(pub.version)}</b>. La ven quienes tengan una anterior.</span>${boton('Ver versiones', 'ir', { id: 'versiones', c: 'mini' })}</div></section>` : '';
  r.innerHTML = `<div class="v" style="grid-template-rows:auto">${falta}<section class="p col12"><header><h2>${icono('mega')}Módulo de actualización</h2></header><div class="cu g2">${interruptor(v.activa, 'activa', 'Módulo encendido', 'Apagado, nadie ve la pantalla y todos entran directo al juego, aunque haya una versión publicada.', !f)}${interruptor(v.bloqueo, 'bloqueo', 'Obligar a actualizar', 'Encendido, nadie puede omitir la versión publicada. Cada versión también puede obligar por su cuenta.', !f)}</div></section>
  <section class="p col7"><header><h2>${icono('capas')}Diapositivas</h2><div class="fin">${S.sucio ? chip('Sin publicar', 'oro') : ''}${boton('Añadir', 'panMas', { i: 'mas', off: !f || n >= 20 })}${boton('Publicar', 'panGuarda', { c: 'oro', off: !f || !S.sucio })}</div></header><div class="cu pila" data-s="pan">
  ${S.l.map((s, i) => `<div class="caja pila" ${s.activa ? '' : 'style="opacity:.6"'}><div class="f s"><span class="f"><button type="button" class="sw" role="switch" aria-checked="${s.activa}" aria-label="Mostrar la diapositiva ${i + 1}" data-a="panVe" data-id="${i}"></button><b>${i + 1}. ${K(s.titulo || 'Sin título')}</b></span><span class="f">${boton('↑', 'panSube', { id: i, c: 'mini', off: !i, t: 'Subir' })}${boton('↓', 'panBaja', { id: i, c: 'mini', off: i === n - 1, t: 'Bajar' })}${boton('Quitar', 'panQuita', { id: i, c: 'mini rojo' })}</span></div>
    <div class="f" style="align-items:flex-start;gap:12px"><label class="ctl-mini" style="width:190px;flex:none;border-radius:8px;cursor:pointer" tabindex="0">${s.sha ? `<img src="${imagenDe(s.sha)}" alt="">` : `<span>${icono('mas')}<small>Imagen o GIF</small></span>`}<input type="file" accept="image/gif,image/webp,image/png,image/jpeg,image/avif" data-c="panImg" data-id="${i}" hidden ${f && !S.sube ? '' : 'disabled'}></label>
    <div class="crece pila"><div class="g2">${etiqueta('pa_t' + i, 'Título', campo('pa_t' + i, s.titulo, { e: 'pan' }))}${etiqueta('pa_e' + i, 'Etiqueta', campo('pa_e' + i, s.etiqueta, { e: 'pan' }))}</div>${etiqueta('pa_x' + i, 'Descripción o notas', area('pa_x' + i, s.texto, { e: 'pan', filas: 2, max: 400 }))}<div class="f w">${etiqueta('pa_m' + i, 'Segundos', campo('pa_m' + i, s.ms / 1000, { tipo: 'number', min: 2, max: 30, step: .5, e: 'pan', c: 'corto' }))}${boton(s.destacada ? 'Destacada en dorado' : 'Destacar en dorado', 'panOro', { id: i, c: s.destacada ? 'mini oro' : 'mini' })}</div></div></div></div>`).join('') || '<p class="vacio">Sin diapositivas propias. El juego enseña las siete de serie en 3D.</p>'}</div></section>
  <section class="p col5"><header><h2>${icono('ojo')}Vista previa</h2><div class="fin">${boton('Actualizar vista', 'panVista', { c: 'mini' })}</div></header><div class="cu pila"><iframe id="panPrevia" class="ctl-previa" title="Vista previa de la pantalla de actualización" loading="lazy"></iframe><p class="peq tenue">Es la pantalla del juego con una descarga simulada. Las notas y el texto del botón salen de cada versión, en Actualizaciones.</p></div></section></div>`;
  ver();
} }, 'Contenido', 'versiones');

/* La página pide sus datos a la ventana que la contiene, igual que en el juego. */
globalThis.bsrPuente = w => {
  const m = document.getElementById('panPrevia'); if (!m || w !== m.contentWindow) return null;
  let fn = () => {}, mb = 0, t = 0; const total = 48, para = () => clearInterval(t), anda = () => { para(); t = setInterval(() => { mb = Math.min(total, mb + 1.4); fn({ type: 'progress', mb, speed: 14 }); if (mb >= total) { para(); fn({ type: 'verify', pct: 60 }); setTimeout(() => fn({ type: 'done' }), 900); } }, 100); };
  w.addEventListener('pagehide', para);
  const v = deJuego(traer('versiones').v?.lista ?? []).find(x => x.estado === 'publicada' || x.estado === 'borrador');
  return { laminas: (S.l ?? []).filter(s => s.activa && s.titulo).map(s => ({ ...s, img: s.sha ? imagenDe(s.sha) : null })), updater: { info: { version: v?.version ?? '0.0.0', totalMB: total, region: 'Vista previa', ping: '—', obligatoria: traer('pantalla').v?.bloqueo || v?.doc.obligatoria || false, titulo: v?.doc.titulo, notas: v?.doc.notas, cta: v?.doc.cta }, on: f => { fn = f; }, start() { mb = 0; anda(); }, pause: para, resume: anda, retry: anda } };
};
const ver = () => { const m = document.getElementById('panPrevia'); if (m) m.src = new URL('./actualizar/index.html', import.meta.url).href; };
const toca = () => { S.sucio = true; O.We(); };
Object.assign(O.$t, {
  panVista: ver, panMas() { S.l.push(nueva()); toca(); }, panVe(i) { S.l[i].activa = !S.l[i].activa; toca(); }, panOro(i) { S.l[i].destacada = !S.l[i].destacada; toca(); }, panQuita(i) { S.l.splice(i, 1); toca(); },
  panSube(i) { i = +i; [S.l[i - 1], S.l[i]] = [S.l[i], S.l[i - 1]]; toca(); }, panBaja(i) { O.$t.panSube(+i + 1); },
  async panGuarda() { const r = await hacer('pantalla-guardar', { laminas: S.l }, { bien: deJuego(traer('versiones').v?.lista ?? []).some(z => z.estado === 'publicada') ? 'Diapositivas publicadas.' : 'Diapositivas guardadas. Se verán cuando publiques una versión en Actualizaciones.' }); if (r) { S.sucio = false; S.rev = -1; invalidar('pantalla', 'auditoria'); } },
  panOn(k) { const v = traer('pantalla').v, on = !v[k], f = () => hacer('pantalla-guardar', { [k]: on }, { bien: 'Cambio publicado.', refrescar: ['pantalla', 'auditoria'] });
    if (k === 'activa' && !on) return confirmar('Apagar el módulo de actualización', '<p>Nadie verá la pantalla ni recibirá versiones nuevas hasta que lo enciendas. Quien la tenga abierta entra al juego.</p>', 'Apagar', f);
    if (k === 'bloqueo' && on) return confirmar('Obligar a actualizar', '<p>Quien no tenga la versión publicada no podrá entrar sin instalarla.</p>', 'Obligar', f, 'oro'); f(); },
});
let demora; O.Qr.pan = e => { const s = S.l[+e.id.slice(4)], k = e.id[3]; if (k === 'm') s.ms = Math.min(30000, Math.max(2000, Number(e.value) * 1000 || 6000)); else s[{ t: 'titulo', e: 'etiqueta', x: 'texto' }[k]] = e.value; S.sucio = true; const g = document.querySelector('[data-a=panGuarda]'); if (g) g.disabled = false; clearTimeout(demora); demora = setTimeout(ver, 1200); };
/* GIF y WebP se suben tal cual, para no perder la animación. Lo demás se convierte a WebP. */
O.Jr.panImg = async e => {
  const f = e.files[0], s = S.l[+e.dataset.id]; if (!f) return; S.sube = true;
  try {
    let d = f; if (!/^image\/(gif|webp)$/.test(f.type)) { const b = await createImageBitmap(f).catch(() => { throw Error('No se pudo leer la imagen.'); }), k = Math.min(1, 1600 / b.width), c = new OffscreenCanvas(Math.round(b.width * k), Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); d = await c.convertToBlob({ type: 'image/webp', quality: .84 }); }
    if (d.size > 4 * 1048576) throw Error('La imagen pesa más de 4 MB. Reduce su tamaño o su duración.');
    s.sha = (await pedir('pantalla-imagen', { datos: await base64(d) }, { plazo: 90000 })).sha; S.sucio = true;
  } catch (x) { aviso(x.message, 'mal'); } finally { S.sube = false; O.We(); }
};
addEventListener('ojo:aviso', e => { if (e.detail.tipo === 'ota') invalidar('pantalla'); });
addEventListener('ojo:dentro', () => Object.assign(S, { l: null, rev: -1, sucio: false }));
