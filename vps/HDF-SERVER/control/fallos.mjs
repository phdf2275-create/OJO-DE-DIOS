// Fallos reales enviados por los juegos, arreglos en curso y cortacircuitos de versiones.
import { sha, tapar } from './base.mjs';

const TIPOS = { cierre: 'P0', arranque: 'P0', excepcion: 'P2', promesa: 'P2', desincronizacion: 'P1', tiempo: 'P2', rendimiento: 'P3', actualizacion: 'P1' };
export const ETAPAS = ['Analizando', 'Parche', 'Canary', 'Hotfix OTA', 'Verificando', 'Resuelto'];
const HORA = 3600e3, hora = () => Math.floor(Date.now() / HORA);
const limpio = (v, n) => tapar(String(v ?? '')).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[correo]').replace(/([A-Z]:\\Users\\)[^\\\s]+/gi, '$1…').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, n);

export function crearFallos(ctl, { error, emitir, ota }) {
  const { q, tx, auditar } = ctl;
  const limites = () => ctl.ajuste('cortacircuitos', { activo: true, jugadores: 5, tasa: 20 });
  /** Porcentaje de equipos con fallos graves en una versión durante las últimas horas. */
  function tasa(version, horas = 2) {
    const desde = hora() - horas, activos = q('SELECT count(DISTINCT equipo) n FROM activos WHERE version=? AND hora>=?').get(version, desde).n;
    const mal = q('SELECT count(DISTINCT equipo) n, count(DISTINCT red) r FROM fallos_vistos WHERE version=? AND hora>=? AND grave=1').get(version, desde);
    return { version, activos, afectados: mal.n, redes: mal.r, pct: activos ? Math.min(100, Math.round(mal.n / Math.max(activos, mal.n) * 1000) / 10) : null };
  }
  function presente(version, equipo) { q('INSERT OR IGNORE INTO activos VALUES (?,?,?)').run(version, equipo, hora()); }
  function recibir(lista, { version, equipo, red }) {
    let grave = false;
    tx(() => { for (const f of lista.slice(0, 20)) {
      const tipo = Object.hasOwn(TIPOS, f?.tipo) ? f.tipo : 'excepcion', mensaje = limpio(f?.mensaje, 400) || 'Sin mensaje', pila = limpio(f?.pila, 6000), lugar = limpio(f?.lugar, 60), veces = Math.min(500, Math.max(1, Math.trunc(Number(f?.veces)) || 1));
      // Misma causa = mismo grupo, aunque cambien números, direcciones o líneas compiladas.
      const huella = sha([tipo, mensaje.replace(/0x[\da-f]+|\d+/gi, '#'), (pila.match(/(?:at |@)[^\n]+/g) ?? []).slice(0, 3).join('|').replace(/https?:\/\/[^/\s]+/g, '').replace(/[?:]\d+/g, '')].join('\n')).slice(0, 16);
      const g = TIPOS[tipo], ahora = Date.now(); if (g <= 'P1') grave = true;
      q(`INSERT INTO fallos VALUES (?,?,?,?,?,?,?,'abierto',?,?,?) ON CONFLICT(huella) DO UPDATE SET veces=veces+excluded.veces,ultima=excluded.ultima,version=excluded.version,pila=CASE WHEN pila='' THEN excluded.pila ELSE pila END,estado=CASE WHEN estado='resuelto' AND version<>excluded.version THEN 'abierto' ELSE estado END`).run(huella, tipo, g, mensaje, pila, version, lugar, veces, ahora, ahora);
      q('INSERT INTO fallos_vistos VALUES (?,?,?,?,?,?,?) ON CONFLICT DO UPDATE SET veces=veces+excluded.veces').run(huella, version, equipo, red, hora(), g <= 'P1' ? 1 : 0, veces);
      // Muchos jugadores a la vez suben la gravedad de un fallo que por sí solo era menor.
      const n = q('SELECT count(DISTINCT equipo) n FROM fallos_vistos WHERE huella=? AND hora>=?').get(huella, hora() - 24).n;
      if (n >= 25 && g === 'P2') q("UPDATE fallos SET gravedad='P1' WHERE huella=? AND gravedad='P2'").run(huella);
    } });
    if (grave) vigilar(version); emitir({ tipo: 'fallos' }, true); return { ok: true };
  }
  /** Cortacircuitos: si una versión recién publicada tumba a demasiados jugadores, se retira sola. */
  function vigilar(version) {
    const l = limites(); if (!l.activo) return;
    const r = q("SELECT seq,version,publicada,manifiesto FROM releases WHERE estado='publicada' AND version=? ORDER BY seq DESC LIMIT 1").get(version);
    if (!r || Date.now() - r.publicada > 7 * 24 * HORA || JSON.parse(r.manifiesto).vuelta) return;
    const t = tasa(version); if (t.redes < l.jugadores || t.afectados < l.jugadores || t.pct < l.tasa) return;   // redes distintas: un solo equipo no puede provocarlo
    const x = ota.revertir({ seq: r.seq, motivo: `Retirada automática: el ${t.pct} % de los jugadores tuvo fallos graves.` }, { usuario: 'cortacircuitos' });
    emitir({ tipo: 'cortacircuitos', version, ...t, vuelve_a: x.vuelve_a }, true);
  }
  function lista({ gravedad = '', version = '', estado = '', buscar = '' } = {}) {
    return q(`SELECT f.*, (SELECT count(DISTINCT equipo) FROM fallos_vistos v WHERE v.huella=f.huella) jugadores, (SELECT count(DISTINCT equipo) FROM fallos_vistos v WHERE v.huella=f.huella AND v.hora>=?) hoy, (SELECT etapa FROM arreglos a WHERE a.huella=f.huella ORDER BY id DESC LIMIT 1) etapa
      FROM fallos f WHERE (?='' OR gravedad=?) AND (?='' OR version=?) AND (CASE WHEN ?='' THEN estado IN ('abierto','reparando') ELSE estado=? END) AND (?='' OR instr(lower(mensaje),lower(?))) ORDER BY gravedad, ultima DESC LIMIT 200`).all(hora() - 24, gravedad, gravedad, version, version, estado, estado, buscar, buscar);
  }
  const ver = a => a && { ...a, version: a.release ? q('SELECT version FROM releases WHERE seq=?').get(a.release)?.version ?? null : null, pct: a.release ? q('SELECT pct FROM releases WHERE seq=?').get(a.release)?.pct ?? null : null };
  const uno = id => q('SELECT * FROM arreglos WHERE id=?').get(Number(id)) ?? error(404, 'Ese arreglo no existe.');
  function proponer(b, yo) {
    const f = b.huella ? q('SELECT * FROM fallos WHERE huella=?').get(b.huella) ?? error(404, 'Ese fallo no existe.') : null;
    const titulo = limpio(b.titulo, 120) || f?.mensaje.slice(0, 120) || error(400, 'Falta el título.'), resumen = limpio(b.resumen, 4000), diff = tapar(String(b.diff ?? '')).slice(0, 200000), ahora = Date.now();
    const antes = f ? tasaFallo(f.huella, f.version) : null, previo = f && q("SELECT * FROM arreglos WHERE huella=? AND etapa<>'Resuelto' ORDER BY id DESC LIMIT 1").get(f.huella);
    let id = previo?.id; const etapa = diff ? 'Parche' : 'Analizando';
    if (previo && ETAPAS.indexOf(previo.etapa) > 1) error(409, 'Ese arreglo ya se está desplegando.');
    if (id) q('UPDATE arreglos SET titulo=?,resumen=?,diff=?,etapa=?,cambiado=? WHERE id=?').run(titulo, resumen || previo.resumen, diff || previo.diff, diff || previo.diff ? 'Parche' : etapa, ahora, id);
    else id = Number(q('INSERT INTO arreglos (huella,titulo,resumen,diff,etapa,antes,creado,cambiado,por) VALUES (?,?,?,?,?,?,?,?,?)').run(f?.huella ?? null, titulo, resumen, diff, etapa, antes, ahora, ahora, yo.usuario).lastInsertRowid);
    if (f) q("UPDATE fallos SET estado='reparando' WHERE huella=?").run(f.huella);
    auditar(yo.usuario, 'arreglo-proponer', '#' + id, { titulo, huella: f?.huella, lineas: diff.split('\n').length }); emitir({ tipo: 'fallos' }, true); return ver(uno(id));
  }
  /** Porcentaje de jugadores activos de una versión que sufren un fallo concreto. */
  function tasaFallo(huella, version) {
    const d = hora() - 24, n = q('SELECT count(DISTINCT equipo) n FROM fallos_vistos WHERE huella=? AND version=? AND hora>=?').get(huella, version, d).n, a = q('SELECT count(DISTINCT equipo) n FROM activos WHERE version=? AND hora>=?').get(version, d).n;
    return a || n ? Math.round(n / Math.max(a, n) * 1000) / 10 : null;
  }
  /** Lleva un arreglo a los jugadores: publica la versión que lo contiene, primero a unos pocos. */
  function aplicar(b, yo) {
    const a = uno(b.arreglo); let r = q('SELECT * FROM releases WHERE seq=?').get(Number(b.release ?? a.release ?? 0)) ?? error(400, 'Compila el arreglo, sube el .exe y prepara la versión. Luego indica su número.');
    const pct = b.pct === undefined ? (r.estado === 'borrador' ? 10 : 100) : b.pct;
    const x = r.estado === 'borrador' ? ota.publicar({ seq: r.seq, pct }, yo) : ota.desplegar({ seq: r.seq, pct }, yo), etapa = x.pct < 100 ? 'Canary' : 'Hotfix OTA';
    q('UPDATE arreglos SET release=?,etapa=?,cambiado=? WHERE id=?').run(x.seq, etapa, Date.now(), a.id); auditar(yo.usuario, 'arreglo-aplicar', '#' + a.id, { version: x.version, pct: x.pct }); emitir({ tipo: 'fallos' }, true); return ver(uno(a.id));
  }
  function comprobar(b, yo) {
    const a = uno(b.arreglo), v = ver(a); if (!v.version) error(409, 'Ese arreglo aún no se ha publicado.');
    const t = tasa(v.version, 24), despues = a.huella ? tasaFallo(a.huella, v.version) : t.pct, bien = t.activos >= 5 && (despues ?? 0) <= (a.antes ?? 100) / 2 && (t.pct ?? 0) < limites().tasa;
    const etapa = bien && v.pct === 100 ? 'Resuelto' : v.pct === 100 ? 'Verificando' : a.etapa;
    q('UPDATE arreglos SET despues=?,etapa=?,cambiado=? WHERE id=?').run(despues, etapa, Date.now(), a.id); if (etapa === 'Resuelto' && a.huella) q("UPDATE fallos SET estado='resuelto' WHERE huella=?").run(a.huella);
    auditar(yo.usuario, 'arreglo-comprobar', '#' + a.id, { antes: a.antes, despues, etapa }); emitir({ tipo: 'fallos' }, true);
    return { ...ver(uno(a.id)), salud: t, veredicto: t.activos < 5 ? 'Aún hay pocos jugadores en esa versión para decidir.' : bien ? 'El fallo bajó.' : 'El fallo no ha bajado lo suficiente.' };
  }
  setInterval(() => { const d = hora() - 24 * 45; q('DELETE FROM fallos_vistos WHERE hora<?').run(d); q('DELETE FROM activos WHERE hora<?').run(d); }, 6 * HORA).unref();
  return { recibir, presente, tasa, lista, proponer, aplicar, comprobar, limites,
    arreglos: () => q("SELECT * FROM arreglos WHERE etapa<>'Resuelto' OR cambiado>? ORDER BY cambiado DESC LIMIT 60").all(Date.now() - 7 * 24 * HORA).map(ver),
    uno(h) { const f = q('SELECT * FROM fallos WHERE huella=?').get(h) ?? error(404, 'Ese fallo no existe.'); return { ...f, por_version: q('SELECT version,count(DISTINCT equipo) jugadores,sum(veces) veces FROM fallos_vistos WHERE huella=? GROUP BY version').all(h) }; },
    cambiar(b, yo) { const e = ['abierto', 'reparando', 'resuelto', 'ignorado']; if (!e.includes(b.estado)) error(400, 'Estado desconocido.'); if (!q('UPDATE fallos SET estado=? WHERE huella=?').run(b.estado, String(b.huella)).changes) error(404, 'Ese fallo no existe.'); auditar(yo.usuario, 'fallo-estado', b.huella, { estado: b.estado }); emitir({ tipo: 'fallos' }, true); return { ok: true }; },
    ajustarLimites(b, yo) { const l = { activo: b.activo !== false, jugadores: Math.min(500, Math.max(3, Math.trunc(b.jugadores) || 5)), tasa: Math.min(90, Math.max(5, Number(b.tasa) || 20)) }; ctl.ajustar('cortacircuitos', l); auditar(yo.usuario, 'cortacircuitos', '', l); return l; },
    resumen: () => ({ versiones: q('SELECT version,count(DISTINCT equipo) n FROM activos WHERE hora>=? GROUP BY version ORDER BY n DESC LIMIT 8').all(hora() - 24).map(v => tasa(v.version, 24)) }) };
}
