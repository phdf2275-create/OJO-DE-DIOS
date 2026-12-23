/** EL OJO DE DIOS dentro del juego: la configuración que publica el panel de administración.
 *  Se guarda en este equipo y se lee al cargar cada página, así los catálogos nacen ya con sus precios y su balance.
 *  Cuando llega una versión nueva (platform/live/live-client.ts) se vuelve a aplicar en todas las pantallas abiertas.
 *
 *  { items:{'w:w4':{precio,visible,moneda}}, arma:{w4:{dano,rpm,carg,rec,caida,cab}}, f:{…}, o:{…}, corte:{tienda,clasif,item,lectura,three},
 *    itemCrash, eco:{tasa,bono,paq:{hdf_500:{u,visible}},cofre:{prob,r}}, colas:{ranked:{on}}, eventos:[…], aviso:{t,txt}, mant:{t,min}, prueba:{c:{'a.w4.dano':50}} } */
import { ACCOUNT_NS } from '../../platform/session/session.js';

export const LIVE_KEY = 'wsr.live.cfg';
export const ME_KEY = 'wsr.live.me:' + ACCOUNT_NS;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let doc = read(LIVE_KEY, { rev: 0, cfg: {} }), subs = new Set();
if (!doc?.cfg || typeof doc.cfg !== 'object') doc = { rev: 0, cfg: {} };

export const cfg = () => doc.cfg;
export const liveRev = () => doc.rev;
/** f(cfg) ahora y cada vez que cambie. */
export function onLive(f) { subs.add(f); try { f(doc.cfg); } catch (e) { console.warn('[ojo]', e); } return () => subs.delete(f); }
const fire = () => subs.forEach(f => { try { f(doc.cfg); } catch (e) { console.warn('[ojo]', e); } });
export function setLive(rev, next) {
  if (rev === doc.rev && liveSame(next)) return false;
  doc = { rev, cfg: next && typeof next === 'object' ? next : {} };
  try { localStorage.setItem(LIVE_KEY, JSON.stringify(doc)); } catch { /* sin espacio: vale para esta página */ }
  fire(); return true;
}
const liveSame = next => JSON.stringify(next) === JSON.stringify(doc.cfg);
if (typeof addEventListener === 'function') addEventListener('storage', e => { if (e.key === LIVE_KEY) { const d = read(LIVE_KEY, null); if (d?.cfg) { doc = d; fire(); } } });

/* ---------------- consultas ---------------- */
/** Interruptores de emergencia. */
export const cut = k => doc.cfg.corte?.[k] === true;
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined);
/** Una de cada diez cuentas, siempre las mismas, recibe las pruebas A/B. */
export const inTest = (() => { let h = 2166136261; for (const c of ACCOUNT_NS) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 10 === 0; })();
/** Valor de un ajuste («a.w4.dano», «f.andar», «o.zona») entre sus límites, o `base` si el panel no lo ha tocado. */
export function tune(key, base, lo, hi) {
  const c = doc.cfg, p = inTest ? c.prueba?.c?.[key] : undefined, [g, a, b] = key.split('.');
  return num(p ?? (g === 'a' ? c.arma?.[a]?.[b] : c[g]?.[a]), lo, hi) ?? base;
}
const it = key => doc.cfg.items?.[key];
/** Descuento de los eventos de tienda que están en marcha, en %. */
export const sale = (now = Date.now()) => Math.max(0, ...events(now).filter(e => e.tipo === 'Tienda').map(e => num(e.desc, 0, 90) ?? 0));
/** Precio de un artículo: el del panel o el del catálogo, con el descuento del evento. */
export const priceOf = (key, base) => { const p = num(it(key)?.precio, 0, 1e6) ?? base, s = sale(); return s ? Math.max(p ? 1 : 0, Math.round(p * (1 - s / 100))) : p; };
/** Moneda de un artículo: 'gold' | 'hdf'. */
export const currencyOf = (key, base) => ({ oro: 'gold', diam: 'hdf' })[it(key)?.moneda] ?? base;
export const isHidden = key => it(key)?.visible === false || (cut('item') && doc.cfg.itemCrash === key);
/** Motivo por el que ahora no se puede comprar (o null). Con `key`, también si el artículo está retirado. */
export function shopOff(key) {
  if (cut('tienda')) return 'paused';
  if (read(ME_KEY, {})?.blocked) return 'frozen';
  return key && isHidden(key) ? 'hidden' : null;
}
export const SHOP_TEXT = { paused: 'La tienda está en pausa. Vuelve en un rato', frozen: 'Tu cartera está bloqueada. Escribe a soporte', hidden: 'Este artículo no está disponible ahora' };
/** ¿Está cerrada la cola? ranked | casual | duel4v4 | event */
export const queueOff = q => (q === 'ranked' && cut('clasif')) || doc.cfg.colas?.[q]?.on === false;
export const events = (now = Date.now()) => (Array.isArray(doc.cfg.eventos) ? doc.cfg.eventos : []).filter(e => e?.on && e.ini <= now && e.fin > now);
export const xpEvent = () => events().some(e => e.tipo === 'XP');
/** Mantenimiento: { t, min, on } mientras esté anunciado o en marcha. */
export function maintenance(now = Date.now()) { const m = doc.cfg.mant; return m && now < m.t + m.min * 6e4 ? { ...m, on: now >= m.t } : null; }
export const muted = () => !!read(ME_KEY, {})?.muted;

/* ---------------- envíos del panel que esperan en el buzón ---------------- */
export const grantsInBox = () => (read(ME_KEY, {})?.grants ?? []).filter(g => g.kind === 'buzon');
