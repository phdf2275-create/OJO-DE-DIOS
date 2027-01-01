// Actualizaciones: preparar, previsualizar, publicar, desplegar poco a poco y volver atrás.
import { O, K, panel, boton, chip, tabla, lista, campo, icono, aviso, pedir, puede, traer, espera, hacer, confirmar, registrar, invalidar, subirImagen, imagenDe, fecha, mb, vacio, etiqueta, area, base64, yo, deJuego } from './nucleo.js';
import { pintarPuerta } from './puerta-ota.js';

const S = O.H.ota = { d: null, sube: null, ocupado: false };
const ESTADO = { borrador: ['', 'Borrador'], publicada: ['verde', 'Publicada'], pausada: ['oro', 'Pausada'], retirada: ['rojo', 'Retirada'] };
const nuevo = v => ({ seq: null, version: '', desde: v ?? '', minima: '', obligatoria: false, canal: 'stable', pct: 100, cta: 'Actualizar', titulo: '', notas: '', splash: [], exe: null, info: null, sucio: true });
const deServidor = r => ({ seq: r.seq, version: r.version, desde: r.doc.desde, minima: r.doc.minima === '0.0.0' ? '' : r.doc.minima, obligatoria: r.doc.obligatoria, canal: r.canal, pct: r.pct, cta: r.doc.cta, titulo: r.doc.titulo, notas: r.doc.notas, splash: r.doc.splash, exe: r.exe?.sha ?? null, info: r.exe, sucio: false });
let previa = null;

function editor() {
  const d = S.d, p = S.sube, campoTexto = (k, t, o) => etiqueta('o_' + k, t, campo('o_' + k, d[k], { e: 'ota', et: t, ...o }));
  return `<section class="p col7"><header><h2>${icono('mega')}${d.seq ? 'Borrador ' + K(d.version) : 'Versión nueva'}</h2><div class="fin">${boton('Cerrar', 'otaCerrar', { c: 'lim' })}${boton('Guardar borrador', 'otaGuardar', { off: S.ocupado || !d.sucio })}${boton('Publicar', 'otaPublicar', { c: 'oro', off: S.ocupado || !d.exe })}</div></header><div class="cu pila" data-s="oed">
  <div class="caja f w s"><div><small>Programa del juego (.exe)</small><b>${p ? `Subiendo… ${p.pct} %` : d.info ? `${mb(d.info.tam)} · ${d.info.descarga != null ? `quien ya juega descarga unos ${mb(d.info.descarga)}` : `${d.info.trozos} trozos`}` : 'Sin subir'}</b></div><label class="b azul" tabindex="0">${icono('baja')}${d.info ? 'Cambiar .exe' : 'Elegir .exe'}<input type="file" accept=".exe" data-c="otaExe" hidden ${p ? 'disabled' : ''}></label>${p ? `<div style="width:100%">${O.Yl(p.pct, 'var(--oro)')}</div>` : ''}</div>
  <div class="g3">${campoTexto('version', 'Versión nueva', { ph: 'La del .exe' })}${campoTexto('desde', 'Versión actual', { ph: '0.12.0' })}${campoTexto('minima', 'Versión mínima que puede jugar', { ph: 'Cualquiera' })}</div>
  <div class="g3">${etiqueta('o_canal', 'Canal', lista('o_canal', [['stable', 'Estable'], ['beta', 'Beta'], ['hotfix', 'Hotfix']], d.canal, { a: 'otaCanal' }))}${etiqueta('o_pct', 'Despliegue: % de jugadores', campo('o_pct', d.pct, { tipo: 'number', min: 1, max: 100, e: 'ota' }))}${campoTexto('cta', 'Texto del botón')}</div>
  <div class="f"><button type="button" class="sw" role="switch" aria-checked="${d.obligatoria}" aria-label="Actualización obligatoria" data-a="otaObl"></button><span><b>Obligatoria</b> <span class="tenue peq">Sin actualizar no se llega al inicio de sesión. La versión mínima también obliga.</span></span></div>
  ${campoTexto('titulo', 'Título', { ph: 'Navidad en Bullet Storm Royale' })}${etiqueta('o_notas', 'Notas del parche', area('o_notas', d.notas, { e: 'ota', filas: 5 }))}
  <div><div class="f s" style="margin-bottom:8px"><span class="eti">Imágenes, en este orden (${d.splash.length} de 12)</span><label class="b mini" tabindex="0">${icono('mas')}Añadir imágenes<input type="file" accept="image/png,image/jpeg,image/webp,image/avif" multiple data-c="otaImg" hidden></label></div>
  ${d.splash.map((s, i) => `<div class="fila ctl-foto"><img src="${imagenDe(s.sha)}" alt=""><span class="crece">${campo('os_t' + i, s.texto, { ph: 'Descripción de la imagen', e: 'otaFoto' })}</span><span class="f">${campo('os_m' + i, s.ms / 1000, { tipo: 'number', min: 1.5, max: 30, step: .5, e: 'otaFoto', c: 'corto', et: 'Segundos' })}<span class="peq tenue">s</span>${boton('↑', 'otaSube', { id: i, c: 'mini', off: !i, t: 'Subir' })}${boton('↓', 'otaBaja', { id: i, c: 'mini', off: i === d.splash.length - 1, t: 'Bajar' })}${boton('Quitar', 'otaQuita', { id: i, c: 'mini rojo' })}</span></div>`).join('') || vacio('Sin imágenes. Añade una o varias, por ejemplo las de Navidad.')}</div></div></section>
  <section class="p col5"><header><h2>${icono('ojo')}Vista previa</h2><div class="fin">${boton('Ampliar', 'otaAmplia', { c: 'mini', i: 'amplia' })}</div></header><div class="cu pila"><div id="otaPrevia" class="ctl-previa"></div><p class="peq tenue">Es la misma pantalla que dibuja el juego, con las imágenes, los tiempos y los textos de este borrador.</p></div></section>`;
}
const manifiesto = () => { const d = S.d; return { version: d.version || d.info?.version || '0.0.0', titulo: d.titulo || 'Nueva actualización', notas: d.notas, cta: d.cta || 'Actualizar', obligatoria: d.obligatoria, splash: d.splash }; };
function previsualizar(caja = document.getElementById('otaPrevia')) { previa?.destruir(); previa = caja && S.d ? pintarPuerta(caja, manifiesto(), { imagen: imagenDe }) : null; }

registrar('versiones', { t: 'Actualizaciones', s: 'Contenido', i: 'mega', render(r) {
  const x = traer('versiones'), f = puede('ota');
  r.innerHTML = `<div class="v" style="grid-template-rows:auto">${S.d ? editor() : ''}
  <section class="p col12"><header><h2>${icono('nodo')}Versiones del juego</h2><div class="fin">${f && !S.d ? boton('Versión nueva', 'otaNueva', { c: 'oro', i: 'mas' }) : ''}</div></header>${x.v ? tabla(['Versión', 'Canal', 'Estado', 'Despliegue', 'Pantalla', 'Publicada', 'Por', '>Acciones'], deJuego(x.v.lista).map(v => `<tr><td><b class="mono">${K(v.version)}</b> <span class="peq tenue">n.º ${v.seq}</span></td><td>${chip(K(v.canal))}</td><td>${chip(ESTADO[v.estado][1], ESTADO[v.estado][0])}${v.motivo ? `<br><span class="peq tenue">${K(v.motivo)}</span>` : ''}</td><td style="min-width:120px">${v.estado === 'publicada' || v.estado === 'pausada' ? `<span class="mono peq">${v.pct} %</span>${O.Yl(v.pct, v.estado === 'pausada' ? 'var(--oro)' : 'var(--verde)')}` : '—'}</td><td class="peq">${v.doc.splash.length} ${v.doc.splash.length === 1 ? 'imagen' : 'imágenes'}${v.doc.obligatoria ? ' · obligatoria' : ''}</td><td class="mono peq">${fecha(v.publicada)}</td><td class="peq">${K(v.por)}</td><td class="d"><span class="f">${!f ? '' : v.estado === 'borrador' ? boton('Editar', 'otaEditar', { id: v.seq, c: 'mini' }) : v.estado === 'retirada' ? '' : `${boton('Despliegue', 'otaPct', { id: v.seq, c: 'mini' })}${boton(v.estado === 'pausada' ? 'Reanudar' : 'Pausar', 'otaPausa', { id: v.seq, c: 'mini' })}${boton('Volver atrás', 'otaVuelta', { id: v.seq, c: 'mini rojo' })}`}</span></td></tr>`), 'ov').replace('No hay resultados con este filtro.', 'Todavía no hay versiones. Sube el .exe actual para empezar.') : espera(x)}</section></div>`;
  if (S.d) previsualizar(); else { previa?.destruir(); previa = null; }
} }, 'Contenido');

const versionDe = id => traer('versiones').v.lista.find(v => v.seq === Number(id));
async function guardar() {
  const d = S.d; S.ocupado = true; O.We();
  const r = await hacer('version-preparar', { seq: d.seq ?? undefined, version: d.version, desde: d.desde, minima: d.minima, obligatoria: d.obligatoria, canal: d.canal, pct: Number(d.pct), cta: d.cta, titulo: d.titulo, notas: d.notas, splash: d.splash, exe: d.exe ?? undefined }, { refrescar: ['versiones', 'auditoria'] });
  S.ocupado = false; if (r && S.d === d) S.d = { ...deServidor(r), info: d.info ?? r.exe }; O.We(); return r;
}
Object.assign(O.$t, {
  otaNueva() { S.d = nuevo(deJuego(traer('versiones').v?.lista ?? []).find(v => v.estado === 'publicada')?.version); O.We(); }, otaCerrar() { S.d = null; O.We(); }, otaEditar(id) { S.d = deServidor(versionDe(id)); O.We(); },
  otaObl() { S.d.obligatoria = !S.d.obligatoria; S.d.sucio = true; O.We(); }, otaQuita(i) { S.d.splash.splice(i, 1); S.d.sucio = true; O.We(); },
  otaSube(i) { const l = S.d.splash; i = +i; [l[i - 1], l[i]] = [l[i], l[i - 1]]; S.d.sucio = true; O.We(); }, otaBaja(i) { O.$t.otaSube(+i + 1); },
  async otaGuardar() { if (await guardar()) aviso('Borrador guardado. Nadie lo ve todavía.'); },
  async otaPublicar() {
    const r = S.d.sucio || !S.d.seq ? await guardar() : { seq: S.d.seq, version: S.d.version, pct: S.d.pct, canal: S.d.canal }; if (!r) return;
    confirmar(`Publicar la ${r.version}`, `<p>La recibirá el <b>${S.d.pct} %</b> de los jugadores del canal <b>${K(S.d.canal)}</b> al abrir el juego.${S.d.obligatoria ? ' No podrán iniciar sesión hasta actualizar.' : ''}</p><p class="tenue">Si algo falla puedes pausarla o volver atrás desde esta misma pantalla.</p>`, 'Publicar', async () => { if (await hacer('version-publicar', { seq: r.seq }, { bien: `Versión ${r.version} publicada.`, refrescar: ['versiones', 'auditoria', 'fallos'] })) { S.d = null; O.We(); } }, 'oro');
  },
  otaPct(id) { const v = versionDe(id); confirmar(`Despliegue de la ${v.version}`, etiqueta('o_np', 'Porcentaje de jugadores que la reciben', campo('o_np', v.pct, { tipo: 'number', min: 1, max: 100 })), 'Aplicar', () => hacer('version-desplegar', { seq: v.seq, pct: Number(document.getElementById('o_np').value) }, { bien: 'Despliegue cambiado.', refrescar: ['versiones', 'auditoria'] }), 'oro'); },
  otaPausa(id) { const v = versionDe(id), p = v.estado !== 'pausada'; confirmar(`${p ? 'Pausar' : 'Reanudar'} la ${v.version}`, `<p>${p ? 'Dejará de ofrecerse. Quien ya la tiene la conserva.' : 'Volverá a ofrecerse a los jugadores.'}</p>`, p ? 'Pausar' : 'Reanudar', () => hacer('version-desplegar', { seq: v.seq, pausar: p }, { bien: p ? 'Versión pausada.' : 'Versión reanudada.', refrescar: ['versiones', 'auditoria'] }), 'oro'); },
  otaVuelta(id) { const v = versionDe(id); confirmar(`Volver atrás desde la ${v.version}`, `<p>Se retira la ${K(v.version)} y quien la tenga volverá a la anterior al abrir el juego.</p>${etiqueta('o_mot', 'Motivo (lo verán los jugadores)', campo('o_mot', 'Retiramos la última versión por un problema.'))}`, 'Volver atrás', () => hacer('version-revertir', { seq: v.seq, motivo: document.getElementById('o_mot').value }, { bien: r => r.vuelve_a ? `Los jugadores vuelven a la ${r.vuelve_a}.` : r.nota, refrescar: ['versiones', 'auditoria', 'fallos'] })); },
  otaAmplia() { const d = document.createElement('dialog'); d.className = 'ctl-amplia'; d.innerHTML = `<div class="ctl-previa"></div><button class="b" type="button">Cerrar</button>`; document.body.append(d); d.showModal(); const p = pintarPuerta(d.firstChild, manifiesto(), { imagen: imagenDe }); d.lastChild.onclick = () => d.close(); d.onclose = () => { p.destruir(); d.remove(); }; },
});
let demora; const luego = () => { clearTimeout(demora); demora = setTimeout(() => { previsualizar(); const g = document.querySelector('[data-a=otaGuardar]'); if (g) g.disabled = false; }, 350); };
O.Qr.ota = e => { S.d[e.id.slice(2)] = e.value; S.d.sucio = true; luego(); };
O.Qr.otaFoto = e => { const s = S.d.splash[+e.id.slice(4)]; if (e.id[3] === 't') s.texto = e.value; else s.ms = Math.min(30000, Math.max(1500, Number(e.value) * 1000 || 5000)); S.d.sucio = true; luego(); };
O.Jr.otaCanal = e => { S.d.canal = e.value; S.d.sucio = true; O.We(); };
O.Jr.otaImg = async e => { const d = S.d; for (const f of e.files) { if (d.splash.length >= 12) { aviso('El carrusel admite hasta 12 imágenes.', 'mal'); break; } try { const r = await subirImagen(f, 'splash'); d.splash.push({ sha: r.variantes.at(-1).sha, ms: 5000, texto: '' }); d.sucio = true; if (r.recortada) aviso(`${f.name}: recortada a 16:9 por el centro.`, 'oro'); if (S.d === d) O.We(); } catch (x) { aviso(`${f.name}: ${x.message}`, 'mal'); } } };
O.Jr.otaExe = async e => {
  const f = e.files[0], d = S.d; if (!f) return; S.sube = { pct: 0 }; O.We();
  try { const { id, pieza } = await pedir('version-subir', { tam: f.size }); let r;
    for (let n = 0; n < f.size; n += pieza) { r = await pedir('version-subir', { id, desde: n, datos: await base64(f.slice(n, n + pieza)) }, { plazo: 180000 }); S.sube.pct = Math.min(99, Math.round((n + pieza) / f.size * 100)); if (O.Gn() === 'versiones') O.un(); }
    d.exe = r.sha; d.info = r; d.version = r.version; d.sucio = true; aviso(`Subida la ${r.version}.`); }
  catch (x) { aviso(x.message, 'mal'); } finally { S.sube = null; O.We(); }
};
addEventListener('ojo:aviso', e => { if (e.detail.tipo === 'ota') invalidar('versiones'); });
addEventListener('ojo:dentro', () => { S.d = null; S.sube = null; });
