// Modos y eventos: miniatura, textos, distintivo, horario, orden y apagado de emergencia.
import { O, K, boton, chip, lista, campo, icono, aviso, puede, traer, espera, hacer, confirmar, registrar, invalidar, subirImagen, imagenDe, fecha, etiqueta, area, formulario } from './nucleo.js';
const S = O.H.cms = { tipo: 'modo', mini: undefined };
const ESTADO = { activo: ['verde', 'Activo'], oculto: ['', 'Oculto'], apagado: ['rojo', 'Apagado'] };
const local = t => t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
const todos = () => { const v = traer('contenido').v; return v ? [...(S.tipo === 'modo' ? v.modos : v.eventos)].sort((a, b) => (a.orden ?? 50) - (b.orden ?? 50)) : []; };
const foto = m => m?.length ? `<img src="${imagenDe(m.at(-1).sha)}" alt="">` : `<span>${icono('partidas')}<small>Imagen de serie</small></span>`;

// Bonificaciones con fecha: el juego las aplica solo mientras duran.
const CLASE = { XP: 'Doble experiencia', Tienda: 'Rebaja en la tienda', Torneo: 'Torneo anunciado' }, dela = () => traer('config').v?.cfg.eventos ?? [];
function bonos(f) {
  const x = traer('config'); if (!x.v) return espera(x); const n = Date.now();
  return dela().toSorted((a, b) => b.ini - a.ini).map(e => `<div class="fila"><i class="pto ${!e.on || e.fin < n ? 'g' : e.ini > n ? 'o' : ''}"></i><span class="crece"><b>${K(e.nombre)}</b><small>${CLASE[e.tipo]}${e.tipo === 'Tienda' ? ` del ${Number(e.desc) || 0} %` : ''}${e.premio ? ' · ' + K(e.premio) : ''} · ${fecha(e.ini)} a ${fecha(e.fin)}</small></span>${chip(!e.on ? 'Apagado' : e.fin < n ? 'Terminado' : e.ini > n ? 'Programado' : 'En marcha', !e.on || e.fin < n ? '' : e.ini > n ? 'oro' : 'verde')}${f ? boton(e.on ? 'Apagar' : 'Encender', 'bonOn', { id: e.id, c: 'mini' }) + boton('Editar', 'bonEdita', { id: e.id, c: 'mini azul' }) + boton('Eliminar', 'bonFuera', { id: e.id, c: 'mini rojo' }) : ''}</div>`).join('') || '<p class="vacio">No hay bonificaciones. Crea una para dar doble experiencia, rebajar la tienda o anunciar un torneo.</p>';
}
const ponBonos = (l, nota, bien) => hacer('config-publicar', { cambios: { eventos: l }, nota }, { bien, refrescar: ['config', 'auditoria'] });

registrar('eventos', { t: 'Modos y eventos', s: 'Contenido', i: 'cal', render(r) {
  const x = traer('contenido'), f = puede('contenido');
  r.innerHTML = `<div class="v"><section class="p col12"><header>${O.Qa('cmsTipo', [['modo', 'Modos de juego'], ['evento', 'Eventos'], ['bono', 'Bonificaciones']], S.tipo)}<div class="fin">${S.tipo === 'bono' && f ? boton('Crear', 'bonEdita', { id: 0, c: 'oro mini', i: 'mas' }) : ''}<span class="tenue peq">Los cambios llegan al momento a los juegos abiertos.</span></div></header><div class="cu">${S.tipo === 'bono' ? bonos(f) : x.v ? `<div class="ctl-tarjetas">${todos().map(e => { const [c, n] = ESTADO[e.estado ?? 'activo'], ahora = Date.now(), fuera = (e.desde && ahora < e.desde) || (e.hasta && ahora > e.hasta);
    return `<article class="caja ctl-tarjeta"><div class="ctl-mini">${foto(e.miniatura)}${e.badge ? `<i>${K(e.badge)}</i>` : ''}</div><div class="pila" style="gap:6px;padding:10px 12px"><div class="f s"><b>${K(e.titulo)}</b>${chip(fuera ? 'Fuera de horario' : n, fuera ? 'oro' : c)}</div><p class="peq tenue">${K(e.descripcion || 'Descripción de serie')}</p><p class="peq mono tenue">${e.desde || e.hasta ? `${e.desde ? fecha(e.desde) : 'Ya'} a ${e.hasta ? fecha(e.hasta) : 'sin final'}` : 'Horario de serie'}</p>${f ? `<div class="f w">${boton('Editar', 'cmsEdita', { id: e.id, c: 'mini azul' })}${boton(e.estado === 'apagado' ? 'Encender' : 'Apagado de emergencia', 'cmsCorte', { id: e.id, c: 'mini ' + (e.estado === 'apagado' ? '' : 'rojo') })}</div>` : ''}</div></article>`; }).join('')}</div>` : espera(x)}</div></section></div>`;
} }, 'Contenido', 'recompensas');

const guardar = (id, cambios, bien) => hacer('contenido-guardar', { tipo: S.tipo, id, cambios }, { bien, refrescar: ['contenido', 'auditoria'] });
const una = id => todos().find(e => e.id === id);
Object.assign(O.$t, {
  bonOn(id) { const e = dela().find(b => b.id === +id); ponBonos(dela().map(b => b === e ? { ...e, on: !e.on } : b), `${e.on ? 'Apagó' : 'Encendió'} ${e.nombre}`, e.on ? 'Apagado.' : 'Encendido.'); },
  bonFuera(id) { const e = dela().find(b => b.id === +id); confirmar('Eliminar ' + e.nombre, '<p>Deja de aplicarse al momento.</p>', 'Eliminar', () => ponBonos(dela().filter(b => b.id !== e.id), 'Eliminó ' + e.nombre, 'Eliminado.')); },
  bonEdita(id) {
    const e = dela().find(b => b.id === +id) ?? { tipo: 'XP', ini: Date.now(), fin: Date.now() + 1728e5, on: true };
    formulario(e.id ? 'Editar bonificación' : 'Crear bonificación', `<div class="g2">${etiqueta('b_n', 'Nombre que ven los jugadores', campo('b_n', e.nombre ?? '', { ph: 'Fin de semana doble' }))}${etiqueta('b_t', 'Tipo', lista('b_t', Object.entries(CLASE), e.tipo))}${etiqueta('b_i', 'Empieza', campo('b_i', local(e.ini), { tipo: 'datetime-local' }))}${etiqueta('b_f', 'Termina', campo('b_f', local(e.fin), { tipo: 'datetime-local' }))}${etiqueta('b_d', 'Rebaja en % (solo tienda, de 1 a 90)', campo('b_d', e.desc ?? 20, { tipo: 'number', min: 1, max: 90 }))}${etiqueta('b_p', 'Premio (solo torneo)', campo('b_p', e.premio ?? '', { ph: '500 Diamantes' }))}</div>`, 'Guardar y publicar', () => {
      const g = i => document.getElementById(i).value.trim(), ini = new Date(g('b_i')).getTime(), fin = new Date(g('b_f')).getTime(), tipo = g('b_t'), desc = Number(g('b_d'));
      if (!g('b_n') || !(ini < fin)) { aviso('Revisa el nombre y las fechas.', 'mal'); return false; } if (tipo === 'Tienda' && !(Number.isInteger(desc) && desc >= 1 && desc <= 90)) { aviso('La rebaja va de 1 a 90 %.', 'mal'); return false; }
      const x = { id: e.id ?? Date.now(), on: e.on, ini, fin, tipo, nombre: g('b_n').slice(0, 60), premio: tipo === 'Torneo' ? g('b_p').slice(0, 80) : '', ...(tipo === 'Tienda' ? { desc } : {}) };
      return ponBonos([...dela().filter(b => b.id !== x.id), x], `${e.id ? 'Editó' : 'Creó'} ${x.nombre}`, 'Publicado.');
    }, { ancho: 1 });
  },
  cmsTipo(t) { S.tipo = t; O.We(); },
  cmsEdita(id) {
    const e = una(id); S.mini = undefined;
    formulario('Editar ' + e.serie, `<div class="f" style="align-items:stretch;gap:14px"><div class="ctl-mini" id="cmsFoto" style="width:220px;flex:none;border-radius:6px">${foto(e.miniatura)}</div><div class="pila"><label class="b" tabindex="0">${icono('baja')}Cambiar miniatura<input type="file" accept="image/png,image/jpeg,image/webp,image/avif" data-c="cmsFoto" hidden></label>${boton('Usar la de serie', 'cmsSinFoto', { c: 'lim' })}<span class="peq tenue" id="cmsNota">16:9, mínimo 480 × 270. Se crean las versiones WebP.</span></div></div>
    <div class="g2">${etiqueta('c_tit', 'Título', campo('c_tit', e.titulo === e.serie ? '' : e.titulo, { ph: e.serie }))}${etiqueta('c_bad', 'Distintivo', campo('c_bad', e.badge ?? '', { ph: 'NUEVO' }))}</div>${etiqueta('c_des', 'Descripción', area('c_des', e.descripcion ?? '', { filas: 3, max: 240, ph: 'La de serie' }))}
    <div class="g2">${etiqueta('c_ini', 'Desde', campo('c_ini', local(e.desde), { tipo: 'datetime-local' }))}${etiqueta('c_fin', 'Hasta', campo('c_fin', local(e.hasta), { tipo: 'datetime-local' }))}</div>
    <div class="g2">${etiqueta('c_est', 'Estado', lista('c_est', [['activo', 'Activo'], ['oculto', 'Oculto'], ['apagado', 'Apagado']], e.estado ?? 'activo'))}${etiqueta('c_ord', 'Orden (menor, antes)', campo('c_ord', e.orden ?? '', { tipo: 'number', min: 0, max: 99, ph: 'El de serie' }))}</div>`, 'Guardar y publicar', () => {
      const v = i => document.getElementById(i).value, t = i => v(i) ? new Date(v(i)).getTime() : null;
      return guardar(id, { titulo: v('c_tit'), badge: v('c_bad'), descripcion: v('c_des'), desde: t('c_ini'), hasta: t('c_fin'), estado: v('c_est'), ...(v('c_ord') === '' ? {} : { orden: Number(v('c_ord')) }), ...(S.mini === undefined ? {} : { miniatura: S.mini }) }, 'Publicado. Los juegos abiertos ya lo reciben.');
    }, { ancho: true });
  },
  cmsSinFoto() { S.mini = null; document.getElementById('cmsFoto').innerHTML = foto(null); },
  cmsCorte(id) { const e = una(id), enc = e.estado === 'apagado'; confirmar(`${enc ? 'Encender' : 'Apagar'} ${e.titulo}`, `<p>${enc ? 'Volverá a aparecer en el juego.' : 'Desaparece del juego al momento y nadie podrá empezar una partida nueva. Las que ya están en curso terminan con normalidad.'}</p>`, enc ? 'Encender' : 'Apagar ahora', () => guardar(id, { estado: enc ? 'activo' : 'apagado' }, enc ? 'Encendido.' : 'Apagado en todos los juegos abiertos.'), enc ? 'oro' : 'rojo'); },
});
O.Jr.cmsFoto = async i => { const n = document.getElementById('cmsNota'); n.textContent = 'Preparando y subiendo…'; try { const r = await subirImagen(i.files[0], 'miniatura'); S.mini = r.variantes; document.getElementById('cmsFoto').innerHTML = foto(r.variantes); n.textContent = (r.recortada ? 'Recortada a 16:9 por el centro. ' : '') + 'Lista. Falta guardar.'; } catch (x) { n.textContent = x.message; aviso(x.message, 'mal'); } finally { i.value = ''; } };
addEventListener('ojo:aviso', e => { if (e.detail.tipo === 'contenido') invalidar('contenido'); });
