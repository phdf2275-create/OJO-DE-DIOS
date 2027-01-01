// Parches: cambios pequeños que el juego descarga y aplica solo, sin cerrarse. Las versiones enteras (.exe) siguen en Actualizaciones.
// Viajan por el mismo canal firmado con el número 0.0.N, que las versiones normales del juego ignoran.
import { O, K, boton, chip, tabla, campo, icono, aviso, pedir, puede, traer, espera, hacer, confirmar, registrar, invalidar, fecha, mb, etiqueta, area, base64, deParche, deJuego } from './nucleo.js';
const S = O.H.par = { f: null, pct: null, notas: '' }, MARCA = 'HDF-PARCHE:';
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
/** Lee la ficha de un archivo .parche hecho con `npm run parche`. */
async function leer(f) {
  const n = MARCA.length, c = new Uint8Array(await f.slice(0, n + 4).arrayBuffer());
  if (new TextDecoder().decode(c.subarray(0, n)) !== MARCA) throw Error('Ese archivo no es un parche del juego. Elige uno que termine en .parche.');
  const largo = new DataView(c.buffer).getUint32(n, true); if (largo > 4e6 || n + 4 + largo > f.size) throw Error('El parche está incompleto.');
  const j = JSON.parse(await f.slice(n + 4, n + 4 + largo).text()); if (!/^\d+\.\d+\.\d+$/.test(j.base) || !/^[0-9a-f]{64}$/.test(j.clave) || !Array.isArray(j.archivos)) throw Error('El parche está dañado.');
  if (n + 4 + largo + j.archivos.reduce((t, a) => t + a.tam, 0) !== f.size) throw Error('El parche está incompleto.'); return j;
}
const lista = () => (traer('versiones').v?.lista ?? []).filter(deParche), siguiente = () => '0.0.' + (Math.max(0, ...lista().filter(v => v.estado !== 'borrador').map(v => +v.version.split('.')[2])) + 1);
async function enviar(cuerpo, clave, base, notas, titulo) {
  const version = siguiente(), f = new Blob([`MZHDF-VERSION:${version};HDF-FIRMA:${clave};`.padEnd(160), cuerpo, new Uint8Array(1024)]); S.pct = 0; O.We();
  try {
    const { id, pieza } = await pedir('version-subir', { tam: f.size }); let r;
    for (let n = 0; n < f.size; n += pieza) { r = await pedir('version-subir', { id, desde: n, datos: await base64(f.slice(n, n + pieza)) }, { plazo: 180000 }); S.pct = Math.min(99, Math.round((n + pieza) / f.size * 100)); if (O.Gn() === 'parches') O.un(); }
    const b = lista().find(v => v.estado === 'borrador'), d = await pedir('version-preparar', { seq: b?.seq, version, desde: base, minima: '', obligatoria: false, canal: 'hotfix', pct: 100, cta: 'Aplicar', titulo, notas, splash: [], exe: r.sha });
    await pedir('version-publicar', { seq: d.seq }, { plazo: 60000 }); return version;
  } finally { S.pct = null; invalidar('versiones', 'auditoria'); O.We(); }
}
registrar('parches', { t: 'Parches', s: 'Contenido', i: 'rayo', render(r) {
  const x = traer('versiones'), p = traer('pantalla').v, f = puede('ota'), L = lista().filter(v => v.estado !== 'borrador'), ult = L.find(v => v.estado === 'publicada'), j = S.f?.j, sube = S.pct != null;
  r.innerHTML = `<div class="v" style="grid-template-rows:auto">${p && !p.activa ? `<section class="p col12"><div class="nota mal"><span class="crece"><b>El módulo de actualización está apagado: los parches tampoco llegan.</b></span>${boton('Ir a encenderlo', 'ir', { id: 'actualizacion', c: 'oro' })}</div></section>` : ''}
  <section class="p col7"><header><h2>${icono('rayo')}Subir un parche</h2></header><div class="cu pila">
  <div class="caja f w s"><div><small>Archivo del parche (.parche)</small><b>${sube ? `Publicando… ${S.pct} %` : j ? K(S.f.archivo.name) : 'Sin elegir'}</b>${j ? `<p class="peq tenue">Para la versión ${K(j.base)} · ${j.archivos.length} ${j.archivos.length === 1 ? 'archivo' : 'archivos'} · ${mb(S.f.archivo.size)}</p>` : ''}</div><label class="b azul" tabindex="0">${icono('baja')}${j ? 'Cambiar archivo' : 'Elegir archivo'}<input type="file" accept=".parche" data-c="parArchivo" hidden ${!f || sube ? 'disabled' : ''}></label>${sube ? `<div style="width:100%">${O.Yl(S.pct, 'var(--oro)')}</div>` : ''}</div>
  ${etiqueta('pr_notas', 'Qué arregla', area('pr_notas', S.notas, { e: 'par', filas: 4, max: 1000 }))}
  <div class="f">${boton('Publicar parche', 'parPublica', { c: 'oro', off: !f || !j || sube })}</div></div></section>
  <section class="p col5"><header><h2>${icono('nodo')}Ahora mismo</h2></header><div class="cu pila">${!x.v ? espera(x) : ult ? `<div class="g2"><div class="caja"><small>Parche activo</small><b>N.º ${ult.version.split('.')[2]}</b></div><div class="caja"><small>Para la versión</small><b>${K(ult.doc.desde)}</b></div></div><div class="f">${boton('Retirar parche', 'parRetira', { c: 'rojo', off: !f || sube || ult.doc.titulo === 'Retirada' })}</div>` : '<p class="tenue">No hay ningún parche publicado.</p>'}
  <p class="peq tenue">El juego lo descarga solo y lo aplica en el inicio de sesión o en el lobby, cuando el jugador no está en cola, en equipo ni en partida. No se cierra. Sólo llega a quien tiene la misma versión; para cambiar el programa entero usa Actualizaciones.</p></div></section>
  <section class="p col12"><header><h2>${icono('capas')}Historial</h2></header>${x.v ? tabla(['Parche', 'Para la versión', 'Estado', 'Qué arregla', 'Tamaño', 'Publicado', 'Por', '>Acciones'], L.map(v => `<tr><td><b class="mono">N.º ${v.version.split('.')[2]}</b></td><td class="mono">${K(v.doc.desde)}</td><td>${v === ult ? chip(v.doc.titulo === 'Retirada' ? 'Retirada' : 'Activo', v.doc.titulo === 'Retirada' ? 'rojo' : 'verde') : v.estado === 'pausada' ? chip('Pausado', 'oro') : chip('Sustituido')}</td><td class="peq">${K(v.doc.notas || '—')}</td><td class="mono peq">${mb(v.exe?.tam)}</td><td class="mono peq">${fecha(v.publicada)}</td><td class="peq">${K(v.por)}</td><td class="d">${f && (v === ult || v.estado === 'pausada') ? boton(v.estado === 'pausada' ? 'Reanudar' : 'Pausar', 'parPausa', { id: v.seq, c: 'mini' }) : ''}</td></tr>`), 'par').replace('No hay resultados con este filtro.', 'Todavía no has publicado parches.') : espera(x)}</section></div>`;
} }, 'Contenido', 'versiones');
Object.assign(O.$t, {
  parPublica() {
    const { archivo, j } = S.f, pub = deJuego(traer('versiones').v?.lista ?? []).find(v => v.estado === 'publicada');
    confirmar('Publicar el parche', `<p>Lo recibirán ahora los jugadores con la versión <b>${K(j.base)}</b>, sin cerrar el juego.</p>${pub && pub.version !== j.base ? `<p class="c-oro">La versión publicada es la ${K(pub.version)}: quien la tenga no recibirá este parche.</p>` : ''}`, 'Publicar', async () => {
      try { const v = await enviar(archivo, j.clave, j.base, S.notas.trim() || j.notas || '', 'Parche'); S.f = null; S.notas = ''; aviso(`Parche n.º ${v.split('.')[2]} publicado.`); } catch (e) { aviso(e.message, 'mal'); } O.We(); }, 'oro');
  },
  parRetira() {
    const v = lista().find(x => x.estado === 'publicada'); confirmar('Retirar el parche', `<p>El juego vuelve solo a como venía en la versión ${K(v.doc.desde)}, sin cerrarse.</p>`, 'Retirar', async () => {
      const j = new TextEncoder().encode(JSON.stringify({ base: v.doc.desde, notas: '', creado: Date.now(), archivos: [] }));
      try { await enviar(new Blob([MARCA, u32(j.length), j]), traer('versiones').v.firma, v.doc.desde, 'Se retiran los cambios del parche anterior.', 'Retirada'); aviso('Parche retirado.'); } catch (e) { aviso(e.message, 'mal'); } });
  },
  parPausa(id) { const v = lista().find(x => x.seq === Number(id)), p = v.estado !== 'pausada'; hacer('version-desplegar', { seq: v.seq, pausar: p }, { bien: p ? 'Parche pausado: no llega a nadie más.' : 'Parche reanudado.', refrescar: ['versiones', 'auditoria'] }); },
});
O.Qr.par = e => { S.notas = e.value; };
O.Jr.parArchivo = async e => { const a = e.files[0]; if (!a) return; try { const j = await leer(a); if (j.clave !== traer('versiones').v?.firma) throw Error('Ese parche se hizo para otra firma y el juego no lo aceptaría.'); S.f = { archivo: a, j }; S.notas ||= j.notas || ''; } catch (x) { S.f = null; aviso(x.message, 'mal'); } O.We(); };
addEventListener('ojo:dentro', () => { S.f = null; S.pct = null; S.notas = ''; });
