// Economía estricta: el servidor revisa cada guardado y retira las monedas y artículos que no salen de un premio, una compra o un envío.
// No sustituye a una partida llevada por el servidor: comprueba que las cuentas cuadren (precios del catálogo, topes de premios.json y partidas jugadas).
import fs from 'node:fs';
const leer = n => JSON.parse(fs.readFileSync(new URL(n, import.meta.url), 'utf8'));
export const PREMIOS = leer('./premios.json');
/** Artículo → [moneda, precio de serie]. Lo genera panel-web/generar-catalogo.mjs a partir del juego. */
export const PRECIOS = leer('./precios.json');
const HORA = 3_600_000;

/** Precio de un artículo del inventario ('w:w4', 's:w4:oro', 'm:…') con la configuración viva. */
export function precioDe(id, cfg = {}) {
  const k = id.startsWith('s:') ? 's:' + id.split(':').at(-1) : id, b = PRECIOS.items[k], v = cfg.items?.[k]; if (!b) return null;
  const desc = Math.max(0, ...(Array.isArray(cfg.eventos) ? cfg.eventos : []).filter(e => e?.on && e.tipo === 'Tienda' && e.ini <= Date.now() && e.fin > Date.now() - HORA).map(e => Number(e.desc) || 0));
  return { moneda: { oro: 'oro', diam: 'diamantes' }[v?.moneda] ?? b[0], precio: Math.floor((Number.isFinite(v?.precio) ? v.precio : b[1]) * (1 - Math.min(90, desc) / 100)) };
}
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {}, nivel = v => Math.min(5, Math.max(1, Math.trunc(Number(v)) || 1));
/** Lo que cuestan las mejoras que aparecen entre dos perfiles: niveles de pieza del Taller (oro), evolutivas nuevas y sus niveles (diamantes). */
export function mejoras(antes, despues, cfg = {}) {
  const a = obj(antes), z = obj(despues), suyo = (k, b) => { const p = cfg.items?.[k]?.precio; return Number.isFinite(p) ? p : b; }; let oro = 0, diamantes = 0;
  for (const [w, m] of Object.entries(obj(obj(z.armory).mods))) for (const [k, n] of Object.entries(obj(obj(m).lv))) for (let i = nivel(obj(obj(obj(obj(a.armory).mods)[w]).lv)[k]); i < nivel(n); i++) oro += suyo('c:taller' + (i + 1), PRECIOS.piezas[i]);
  for (const [id, e] of Object.entries(obj(obj(z.evo).own))) { const v = obj(obj(a.evo).own)[id]; if (!v) diamantes += precioDe('v:' + id, cfg)?.precio ?? 0; for (let i = nivel(v?.lv) + 1; i <= nivel(obj(e).lv); i++) diamantes += suyo('c:evonivel' + i, PRECIOS.evolutivas[i]); }
  return { oro, diamantes };
}
/**
 * Revisa un cambio ya descontado de envíos.
 *  d, o: variación de diamantes y oro · nuevos: artículos que aparecen · partidas: partidas nuevas
 *  hoy: { oro, diamantes, articulos } ya ganado hoy · cfg: configuración viva
 *  → { gana: { oro, diamantes, articulos }, sobra: null | { oro, diamantes, quitar: [] } }
 */
export function revisar({ d, o, nuevos, partidas, hoy, cfg = {} }) {
  const tasa = Number(cfg.eco?.tasa) > 0 ? Number(cfg.eco.tasa) : PREMIOS.tasa, D = PREMIOS.porDia, P = PREMIOS.porPartida, n = Math.min(partidas, PREMIOS.partidasPorHora);
  // Los artículos que el catálogo no conoce no tienen precio: cuentan como regalo.
  let gratis = Math.max(0, D.articulos - hoy.articulos) + n * P.armas, go = o, gd = d; const quitar = [], pagados = [];
  const lista = nuevos.map(id => ({ id, ...(precioDe(id, cfg) ?? { moneda: null, precio: 0 }) }));
  for (const x of lista) { if (x.moneda === 'oro') go += x.precio; else if (x.moneda === 'diamantes') gd += x.precio; if (x.precio) pagados.push(x); }
  const topeO = Math.max(0, D.oro - hoy.oro) + n * P.oro, topeD = Math.max(0, D.diamantes - hoy.diamantes);
  // canje de diamantes por oro
  if (gd < 0 && go > 0) go -= Math.min(go, -gd * tasa);
  // Lo que falta por pagar puede ser un artículo regalado (cofres, pase, misiones): se perdonan los que quepan en el cupo, de más caro a más barato.
  let regalos = lista.length - pagados.length;
  for (const x of pagados.sort((a, b) => b.precio - a.precio)) { const sobra = x.moneda === 'oro' ? go - topeO : gd - topeD; if (sobra <= 0) continue; if (regalos < gratis) { regalos++; if (x.moneda === 'oro') go -= x.precio; else gd -= x.precio; } else { quitar.push(x.id); if (x.moneda === 'oro') go -= x.precio; else gd -= x.precio; } }
  const gana = { oro: Math.max(0, go), diamantes: Math.max(0, gd), articulos: regalos }, so = Math.max(0, Math.ceil(go - topeO)), sd = Math.max(0, Math.ceil(gd - topeD));
  return { gana: { oro: Math.min(gana.oro, topeO), diamantes: Math.min(gana.diamantes, topeD), articulos: regalos }, sobra: so || sd || quitar.length ? { oro: so, diamantes: sd, quitar } : null };
}
