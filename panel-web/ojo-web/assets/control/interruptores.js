// Interruptores del juego: cada pantalla y cada pestaña, los mapas, las reglas generales y los artículos que se venden aparte.
import { O, K, panel, boton, chip, lista, campo, aviso, puede, traer, espera, registrar, etiqueta, formulario, confirmar } from './nucleo.js';
const S = O.H.int = { ver: 'pantallas', q: '', abierta: 'lobby', evo: '' };
const C = () => O.CAT, cfg = () => traer('config').v?.cfg ?? {}, nor = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const llave = (on, accion, id, nombre, permiso, fija) => `<button type="button" class="sw" role="switch" aria-checked="${on}" aria-label="${K(nombre)}" data-a="${accion}" data-id="${K(id)}" ${puede(permiso) && !fija ? '' : `disabled title="${fija ? 'Sin esta pantalla no se puede jugar. Apaga sus partes.' : 'Tu rol no permite esta acción'}"`}></button>`;
const encendida = id => cfg().secciones?.[id] !== false;
const nombreDe = id => { for (const s of C().secciones) { if (s.id === id) return s.nombre; const h = s.hijas.find(x => x.id === id); if (h) return `${s.nombre}: ${h.nombre}`; } return id; };

function pantallas() {
  const q = nor(S.q), l = C().secciones.map(s => ({ ...s, ve: s.hijas.filter(h => !q || nor(s.nombre + ' ' + h.nombre).includes(q)) })).filter(s => !q || s.ve.length || nor(s.nombre).includes(q)), n = Object.values(cfg().secciones ?? {}).filter(v => v === false).length;
  return `<div class="f w s" style="margin-bottom:12px">${campo('int_q', S.q, { ph: 'Buscar pantalla o pestaña', e: 'intQ' })}<span class="f">${chip(n ? `${n} ${n === 1 ? 'apagada' : 'apagadas'}` : 'Todo encendido', n ? 'rojo' : 'verde')}${n ? boton('Encender todo', 'intTodo', { c: 'mini', off: !puede('emergencia') }) : ''}</span></div>
  ${l.map(s => { const on = encendida(s.id), ab = q || S.abierta === s.id, off = s.hijas.filter(h => !encendida(h.id)).length; return `<div class="caja" style="margin-bottom:8px"><div class="f s"><button type="button" class="ctl-abre" data-a="intAbre" data-id="${K(s.id)}" aria-expanded="${!!ab}" style="width:auto;flex:1"><b>${K(s.nombre)}</b><span class="tenue peq">${s.hijas.length ? `${s.hijas.length} ${s.hijas.length === 1 ? 'parte' : 'partes'}${off ? `, ${off} ${off === 1 ? 'apagada' : 'apagadas'}` : ''}` : 'Sin partes'}</span></button>${on ? '' : chip('Apagada', 'rojo')}${llave(on, 'intSec', s.id, s.nombre, 'emergencia', s.fija)}</div>
    ${ab && s.ve.length ? `<div class="g3" style="margin-top:10px">${s.ve.map(h => { const o = encendida(h.id); return `<div class="caja f s" ${on ? '' : 'style="opacity:.5"'}><span class="crece">${K(h.nombre)}</span>${llave(o, 'intSec', h.id, `${s.nombre}: ${h.nombre}`, 'emergencia')}</div>`; }).join('')}</div>` : ''}</div>`; }).join('') || '<p class="vacio">Ninguna pantalla coincide.</p>'}`;
}
/* Mapas. Los que el servidor ya conocía se apagan en `mapas`; los nuevos, y el último de los antiguos, con `o.mapa_<id>: 0`, que aceptan todos los servidores. */
const ANTIGUOS = ['estacion-07', 'fortaleza-del-canon', 'metropolis-en-ruinas', 'mina-de-cristal', 'arena-palacio'], ENTRENO = 'campo-dunas';
const ajusteO = k => cfg().o?.[k], mapaOn = k => cfg().mapas?.[k] !== false && ajusteO('mapa_' + k) !== 0;
function mapas() {
  const l = Object.entries(C().lugares), p = puede('ajustes'), off = p ? '' : 'disabled', n = l.filter(([k]) => k !== ENTRENO && mapaOn(k)).length;
  const num = (id, k, v, min, max) => campo(id, v, { tipo: 'number', min, max }).replace('<input', `<input ${off}`);
  return `<div class="f w s" style="margin-bottom:12px"><p class="peq tenue crece">«Cada» es cada cuántas partidas de 2v2, 4v4 y 5v5 sale ese mapa: con 5 sale en la quinta, la décima… y nunca antes. Con 0 sale al azar, como los demás. La zona es el tamaño del círculo que se conquista. La duración se ve en el juego y vale para las partidas que empiecen después (versión 0.13.9); en una sala privada la elige su dueño.</p><span class="f">${chip(`${n} de ${l.length - 1} en juego`, n === l.length - 1 ? 'verde' : 'oro')}${boton('Guardar mapas', 'intMapas', { c: 'oro', off: !p })}</span></div>
  <div class="g3">${l.map(([k, nom]) => { const on = mapaOn(k), e = k === ENTRENO, c = ajusteO('cada_' + k) || 0; return `<div class="caja pila" ${on ? '' : 'style="opacity:.7"'}><div class="f s"><span class="crece"><b>${K(nom)}</b><br><small class="tenue">${e ? 'Entrenamiento' : !on ? 'Nadie puede elegirlo' : c ? `Sale cada ${c} ${c === 1 ? 'partida' : 'partidas'}` : 'Sale al azar'}${e || !on ? '' : ` · dura ${ajusteO('dur_' + k) ?? 10} min`}</small></span>${llave(on, 'intMapa', k, nom, ANTIGUOS.includes(k) || e ? 'emergencia' : 'ajustes')}</div>${e ? '' : `<div class="g2">${etiqueta('mp_d_' + k, 'Duración (1 a 60 minutos)', num('mp_d_' + k, k, ajusteO('dur_' + k) ?? 10, 1, 60))}${etiqueta('mp_c_' + k, 'Cada (0 a 50 partidas)', num('mp_c_' + k, k, c, 0, 50, 1))}${etiqueta('mp_z_' + k, 'Zona (50 a 300 %)', num('mp_z_' + k, k, ajusteO('zona_' + k) ?? C().zonas?.[k] ?? 100, 50, 300, 5))}</div>`}</div>`; }).join('')}</div>`;
}

function reglas() {
  const r = cfg().reglas ?? {}, base = traer('premios').v, b = { ...(base?.bienvenida ?? {}), ...(r.bienvenida ?? {}) }, p = puede('ajustes'), off = p ? '' : 'disabled';
  return `<div class="caja pila"><div class="f s"><span class="crece"><b>Sólo el servidor suma monedas y artículos</b><p class="peq tenue">Encendido, el servidor revisa cada guardado: retira monedas, artículos y mejoras que no salgan de una compra, un envío o un premio dentro de los topes (${base ? `${base.porDia.oro.toLocaleString('es')} de Oro y ${base.porDia.diamantes} Diamantes al día` : '…'}). Enciéndelo cuando todos tengan ya la versión nueva.</p></span>${llave(r.estricta === true, 'intEstricta', '', 'Sólo el servidor suma monedas y artículos', 'ajustes')}</div></div>
  <div class="g2" style="margin-top:12px"><div class="caja pila"><b>Salas en línea</b>${etiqueta('rg_sala', 'Conexiones por sala (de 16 a 32)', campo('rg_sala', r.sala ?? 32, { tipo: 'number', min: 16, max: 32 }).replace('<input', `<input ${off}`))}${etiqueta('rg_acc', 'Accesorios de armas', lista('rg_acc', [['todos', 'Todos'], ['hierro', 'Sin miras'], ['ninguno', 'Ninguno, armas de serie']], r.accesorios ?? 'todos').replace('<select', `<select ${off}`))}${boton('Guardar reglas', 'intReglas', { c: 'oro', off: !p })}</div>
  <div class="caja pila"><b>Regalo de bienvenida</b><p class="peq tenue">Uno por cuenta, en el buzón. Las cuentas que ya existen también lo reciben una vez.</p><div class="g2">${etiqueta('rg_bo', 'Oro', campo('rg_bo', b.activa === false ? 0 : b.oro ?? 0, { tipo: 'number', min: 0, max: 100000 }).replace('<input', `<input ${off}`))}${etiqueta('rg_bd', 'Diamantes', campo('rg_bd', b.activa === false ? 0 : b.diamantes ?? 0, { tipo: 'number', min: 0, max: 5000 }).replace('<input', `<input ${off}`))}</div>${boton('Guardar regalo', 'intBien', { off: !p })}</div></div>`;
}
/* Puntos de rango. Las mismas cuentas que hace el juego (game/live/live.js, rankPoints). */
const RANGO = [['rk_kill', 'Puntos por cada baja', 1, 500], ['rk_dano', 'Puntos por cada 100 de daño', 1, 500], ['rk_resis', 'Puntos por resistencia (cada 100 de daño aguantado por vida)', 1, 500], ['rk_gana', 'Puntos por ganar', 18, 2000], ['rk_max', 'Máximo por partida', 40, 2000], ['rk_pierde', 'Se restan al perder', 12, 2000]];
/* Ejemplos de la tabla: bajas, daño hecho y daño aguantado por vida. */
const EJEMPLOS = [[0, 0, 0], [3, 400, 100], [6, 800, 200], [10, 1300, 300], [18, 2200, 400]];
const puntosR = (r, gana, [k, d, v]) => { const x = k * r.rk_kill + Math.floor(d / 100) * r.rk_dano + Math.min(10, Math.floor(v / 100)) * r.rk_resis; return gana ? Math.min(r.rk_max, r.rk_gana + x) : -Math.max(Math.ceil(r.rk_pierde / 4), r.rk_pierde - Math.floor(x / 2)); };
const valoresR = () => { const r = {}; for (const [k, , b] of RANGO) { const e = document.getElementById(k), v = e && e.value !== '' ? Number(e.value) : NaN; r[k] = Number.isFinite(v) ? v : ajusteO(k) ?? b; } return r; };
const tablaR = r => `<table><thead><tr><th>Bajas · daño · aguante</th>${EJEMPLOS.map(e => `<th class="d">${e.join(' · ')}</th>`).join('')}</tr></thead><tbody>${[['Si gana', 1], ['Si pierde', 0]].map(([t, g]) => `<tr><td>${t}</td>${EJEMPLOS.map(e => { const p = puntosR(r, g, e); return `<td class="d mono ${p < 0 ? 'c-rojo' : 'c-verde'}">${p > 0 ? '+' : ''}${p}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
function rango() {
  const p = puede('ajustes'), off = p ? '' : 'disabled', r = Object.fromEntries(RANGO.map(([k, , b]) => [k, ajusteO(k) ?? b])), suyo = RANGO.some(([k]) => ajusteO(k) !== undefined);
  return `<p class="peq tenue" style="margin-bottom:12px">Sólo cuentan las partidas clasificatorias. Cada 2.000 puntos se sube una división. Ganar suma los puntos de la victoria más los de bajas, daño y resistencia, sin pasar del máximo. Perder siempre resta: quien jugó bien pierde menos, pero al menos una cuarta parte. Abandonar resta todo. Vale desde la versión 1.15.0.</p>
  <div class="g4">${RANGO.map(([k, n, , max]) => `<div class="caja">${etiqueta(k, n, campo(k, r[k], { tipo: 'number', min: 0, max, e: 'intRango' }).replace('<input', `<input ${off}`))}</div>`).join('')}</div>
  <div class="caja" style="margin-top:12px"><b>Así quedaría</b><div id="rk_tabla" class="tw" style="margin-top:6px">${tablaR(r)}</div></div>
  <div class="f w" style="margin-top:12px">${boton('Guardar puntos', 'intRango', { c: 'oro', off: !p })}${boton('Volver a los de serie', 'intRangoSerie', { c: 'mini', off: !p || !suyo })}</div>`;
}
/* Paquetes de diamantes, evolutivas y cofre: no son artículos del inventario. */
/* Sin precio propio, 5 y 10 cofres siguen al suelto. */
const serieDe = ([k, , b]) => { const m = /^c:cofre(placa)?(5|10)$/.exec(k), it = cfg().items ?? {}; return m ? (m[1] ? it['c:cofreplaca']?.precio ?? 200 : it.cofre?.precio ?? C().cofreEvo) * +m[2] : b; };
function aparte() {
  const it = cfg().items ?? {}, q = nor(S.evo), fila = (id, n, precio, mon) => { const o = it[id] ?? {}, on = o.activo !== false; return `<div class="fila"><span class="crece"><b>${K(n)}</b><small>${mon ? `${(o.precio ?? precio).toLocaleString('es')} ${mon}${o.precio != null ? ` (de serie ${precio.toLocaleString('es')})` : ''}` : 'Paquete de la tienda de diamantes'}</small></span>${mon ? boton('Precio', 'intPrecio', { id, c: 'mini', off: !puede('economia') }) : ''}${/^c:(pase|evonivel|taller)/.test(id) ? '' : llave(on, 'intItem', id, n, 'contenido')}</div>`; };
  const esp = C().especiales.map(x => [x[0], x[1], serieDe(x), x[3]]);   // sin precio propio, 5 y 10 cofres siguen al suelto
  const evo = q.length > 1 ? C().evolutivas.filter(x => nor(x.nombre).includes(q)).slice(0, 40) : C().evolutivas.filter(x => it[x.id]).slice(0, 40);
  return `<div class="g2"><div class="pila">${panel('', 'Paquetes de diamantes y cofres', C().paquetes.map(p => fila('c:' + p.id, `${p.d.toLocaleString('es')} Diamantes · US$ ${p.u}`)).join('') + fila('cofre', 'Cofre de fragmentos', C().cofreEvo, 'Oro') + esp.slice(0, 5).map(x => fila(...x)).join(''), { i: 'caja' })}${panel('', 'Pase y mejoras', esp.slice(5).map(x => fila(...x)).join('') + '<p class="peq tenue">Los precios de esta pestaña, salvo el cofre suelto y las evolutivas, necesitan el parche 1.14.1 del 2 de enero o una versión posterior. Los demás artículos se cambian en Inventario.</p>', { i: 'rayo' })}</div>
  ${panel('', 'Armas evolutivas', `${campo('int_evo', S.evo, { ph: 'Buscar arma o diseño, por ejemplo Rifle', e: 'intEvo' })}${evo.map(x => fila(x.id, x.nombre, x.precio, 'Diamantes')).join('') || '<p class="vacio">Escribe para buscar. Aquí salen también las que ya cambiaste.</p>'}`, { i: 'inventario' })}</div>`;
}
const VISTAS = { pantallas, mapas, rango, reglas, aparte };
registrar('interruptores', { t: 'Pestañas y reglas', s: 'Operaciones', i: 'capas', render(r) {
  const x = traer('config');
  r.innerHTML = `<div class="v"><section class="p col12"><header><div class="f w" style="gap:4px">${O.Qa('intVer', [['pantallas', 'Pantallas y pestañas'], ['mapas', 'Mapas'], ['rango', 'Puntos de rango'], ['reglas', 'Reglas del juego'], ['aparte', 'Evolutivas, cofres, pase y mejoras']], S.ver)}</div><div class="fin"><span class="tenue peq">Llega al momento a los juegos abiertos.</span></div></header><div class="cu" data-s="int">${x.v ? VISTAS[S.ver]() : espera(x)}</div></section></div>`;
} }, 'Operaciones', 'colas');

const pone = (grupo, id, on, nota, bien) => O.publicar({ [grupo]: { [id]: on ? null : false } }, nota, bien);
Object.assign(O.$t, {
  intVer(k) { S.ver = k; O.We(); }, intAbre(id) { S.abierta = S.abierta === id ? '' : id; O.We(); },
  intSec(id) { const on = !encendida(id), n = nombreDe(id); if (on) return pone('secciones', id, true, `Encendió ${n}`, `${n}: encendida.`); if (!id.includes('.')) return confirmar(`Apagar ${n}`, '<p>Los jugadores dejan de ver esta pantalla y todo lo que tiene dentro. Si alguien la tiene abierta, se le cierra.</p>', 'Apagar', () => pone('secciones', id, false, `Apagó ${n}`, `${n}: apagada.`)); return pone('secciones', id, false, `Apagó ${n}`, `${n}: apagada.`); },
  intTodo() { confirmar('Encender todas las pantallas', '<p>Vuelven a verse todas las pantallas y pestañas del juego.</p>', 'Encender todo', () => O.publicar({ secciones: null }, 'Encendió todas las pantallas', 'Todo encendido.'), 'oro'); },
  intMapa(id) {
    const on = !mapaOn(id), n = C().lugares[id], porO = (!ANTIGUOS.includes(id) && id !== ENTRENO) || (ANTIGUOS.includes(id) && ANTIGUOS.every(k => k === id || cfg().mapas?.[k] === false)), nota = `${on ? 'Encendió' : 'Apagó'} el mapa ${n}`, bien = `${n}: ${on ? 'encendido' : 'apagado'}.`;
    if (!on && id !== ENTRENO && Object.keys(C().lugares).every(k => k === id || k === ENTRENO || !mapaOn(k))) return aviso('Deja al menos un mapa de partida encendido.', 'mal');
    const cambios = {}; if (on ? cfg().mapas?.[id] === false : !porO) cambios.mapas = { [id]: on ? null : false }; if (on ? ajusteO('mapa_' + id) === 0 : porO) cambios.o = { ['mapa_' + id]: on ? null : 0 };
    return O.publicar(cambios, nota, bien);
  },
  intMapas() {
    const o = {}, t = [];
    for (const [k, n] of Object.entries(C().lugares)) {
      const c = document.getElementById('mp_c_' + k), z = document.getElementById('mp_z_' + k), d = document.getElementById('mp_d_' + k); if (!c || !z || !d) continue; const vd = Number(d.value);
      if (!(d.value !== '' && Number.isInteger(vd) && vd >= 1 && vd <= 60)) { d.focus(); return aviso(`${n}: la duración va de 1 a 60 minutos enteros.`, 'mal'); } if (vd !== (ajusteO('dur_' + k) ?? 10)) { o['dur_' + k] = vd === 10 ? null : vd; t.push(`${n} dura ${vd} min`); }
      const vc = Number(c.value), vz = Number(z.value), serie = C().zonas?.[k] ?? 100;
      if (!(c.value !== '' && Number.isInteger(vc) && vc >= 0 && vc <= 50)) { c.focus(); return aviso(`${n}: «Cada» va de 0 a 50 partidas.`, 'mal'); } if (!(z.value !== '' && vz >= 50 && vz <= 300)) { z.focus(); return aviso(`${n}: la zona va de 50 a 300 %.`, 'mal'); }
      if (vc !== (ajusteO('cada_' + k) || 0)) { o['cada_' + k] = vc || null; t.push(vc ? `${n} cada ${vc}` : `${n} al azar`); } if (vz !== (ajusteO('zona_' + k) ?? serie)) { o['zona_' + k] = vz === serie ? null : vz; t.push(`zona de ${n} al ${vz} %`); }
    }
    return t.length ? O.publicar({ o }, t.join(', '), 'Mapas guardados.') : aviso('No has cambiado nada.');
  },
  intRango() {
    const r = valoresR(), o = {}, t = [];
    for (const [k, n, b, max] of RANGO) { const e = document.getElementById(k); if (!(e.value !== '' && Number.isInteger(r[k]) && r[k] >= 0 && r[k] <= max)) { e.focus(); return aviso(`${n}: un número entero de 0 a ${max}.`, 'mal'); } if (r[k] !== (ajusteO(k) ?? b)) { o[k] = r[k] === b ? null : r[k]; t.push(`${n.toLowerCase()} ${r[k]}`); } }
    if (r.rk_gana > r.rk_max) { document.getElementById('rk_max').focus(); return aviso('El máximo no puede ser menor que los puntos por ganar.', 'mal'); }
    return t.length ? O.publicar({ o }, 'Puntos de rango: ' + t.join(', '), 'Puntos de rango guardados.') : aviso('No has cambiado nada.');
  },
  intRangoSerie() { O.publicar({ o: Object.fromEntries(RANGO.map(([k]) => [k, null])) }, 'Volvió a los puntos de rango de serie', 'Puntos de serie.').then(r => { if (r) for (const [k, , b] of RANGO) { const e = document.getElementById(k); if (e) e.value = b; } O.We(); }); },
  intEstricta() { const on = cfg().reglas?.estricta !== true; confirmar(on ? 'Encender la economía estricta' : 'Apagar la economía estricta', on ? '<p>El servidor retirará las monedas y artículos que no cuadren. Cada corrección queda en la auditoría.</p><p class="tenue">Antes, comprueba que la versión nueva ya llegó al 100 %.</p>' : '<p>El servidor volverá a aceptar lo que diga el juego. Seguirá anotándolo en el libro.</p>', on ? 'Encender' : 'Apagar', () => O.publicar({ reglas: { estricta: on ? true : null } }, on ? 'Encendió la economía estricta' : 'Apagó la economía estricta', on ? 'Economía estricta encendida.' : 'Economía estricta apagada.'), on ? 'oro' : 'rojo'); },
  intReglas() { const n = Number(document.getElementById('rg_sala').value), a = document.getElementById('rg_acc').value; if (!(Number.isInteger(n) && n >= 16 && n <= 32)) return aviso('Las salas admiten de 16 a 32 conexiones.', 'mal'); O.publicar({ reglas: { sala: n === 32 ? null : n, accesorios: a === 'todos' ? null : a } }, `Salas de ${n} y accesorios: ${a}`, 'Reglas guardadas.'); },
  intBien() { const o = Number(document.getElementById('rg_bo').value), d = Number(document.getElementById('rg_bd').value); if (![o, d].every(x => Number.isInteger(x) && x >= 0)) return aviso('Escribe cantidades enteras.', 'mal'); O.publicar({ reglas: { bienvenida: { activa: o + d > 0, oro: o, diamantes: d } } }, `Regalo de bienvenida: ${o} de Oro y ${d} Diamantes`, 'Regalo guardado.'); },
  intItem(id) { const on = cfg().items?.[id]?.activo === false; O.publicar({ items: { [id]: on ? { activo: null, visible: null } : { activo: false } } }, `${on ? 'Activó' : 'Desactivó'} ${id}`, on ? 'Activado.' : 'Desactivado.'); },
  intPrecio(id) { const e = C().evolutivas.find(x => x.id === id), z = C().especiales.find(x => x[0] === id), b = e?.precio ?? (z ? serieDe(z) : C().cofreEvo); formulario(e?.nombre ?? z?.[1] ?? 'Cofre de fragmentos', etiqueta('ip_p', `Precio en ${e ? 'Diamantes' : z?.[3] ?? 'Oro'} (de serie ${b})`, campo('ip_p', cfg().items?.[id]?.precio ?? b, { tipo: 'number', min: 0, max: 1000000 })), 'Publicar', () => { const n = Number(document.getElementById('ip_p').value); if (!(Number.isInteger(n) && n >= 0 && n <= 1e6)) { aviso('El precio va de 0 a 1.000.000.', 'mal'); return false; } return O.publicar({ items: { [id]: { precio: n === b ? null : n } } }, `Precio de ${id}: ${n}`, 'Precio publicado.'); }, { c: 'oro' }); },
});
O.Qr.intRango = () => { document.getElementById('rk_tabla').innerHTML = tablaR(valoresR()); };
O.Qr.intQ = e => { S.q = e.value; O.We(); }; O.Qr.intEvo = e => { S.evo = e.value; O.We(); };
