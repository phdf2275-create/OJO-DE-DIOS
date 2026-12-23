/** BUZÓN · mensajes y su estado (leído, reclamado, eliminado) por cuenta. Lo comparten la pantalla del buzón y el aviso del lobby.
 *  Para mensajes del servidor basta con sustituir MAIL por lo que devuelva tu API, con la misma forma. */
import { events, grantsInBox } from '../live/live.js';

const DAY = 864e5, at = (d, h = 12) => +new Date(`${d}T${String(h).padStart(2, '0')}:00:00`);
/** reward: { k:'oro'|'gem', n } · act: [texto, destino, foco] · exp: caducidad */
export const MAIL = [
  { id: 'p33', cat: 'noticias', title: 'Notas del parche 3.3', from: 'Equipo de Bullet Storm Royale', sent: at('2026-12-22'), text: ['Armas más rápidas y un taller nuevo.'],
    facts: [['Armas', 'Suben la cadencia y bajan los tiempos de recarga de todas las clases.'], ['Taller', '47 armas desmontables, módulos, mejoras hasta nivel 5 y polígono de tiro.'], ['Efectos', 'Tu efecto de muerte sale en los enemigos que eliminas.']], act: ['Abrir el Taller', 'taller'] },
  { id: 's3', cat: 'recompensas', title: 'Bienvenido a la Temporada 3', from: 'Equipo de Bullet Storm Royale', sent: at('2026-12-19'), exp: at('2027-02-01', 0), reward: { k: 'oro', n: 500 }, text: ['¡La Temporada 3 ya está aquí, rival!', 'Gracias por jugar. Aquí tienes oro para estrenar apariencias en la Tienda. ¡Nos vemos en combate!'] },
  { id: 'cur', cat: 'noticias', title: 'Nuevas monedas: Oro y Diamantes', from: 'Equipo de Bullet Storm Royale', sent: at('2026-12-18'), text: ['Así funciona la economía del juego.'],
    facts: [['Oro', 'Se gana jugando. Compra apariencias, gestos y todo lo del Taller.'], ['Diamantes', 'Moneda prémium. Compra armas y trajes épicos y legendarios.']], act: ['Ver diamantes', 'hdf'] },
  { id: 'p32', cat: 'noticias', title: 'Notas del parche 3.2', from: 'Equipo de Bullet Storm Royale', sent: at('2026-12-17'), text: ['Esto es lo que cambió en la versión 3.2.'],
    facts: [['Entrenamiento', 'Nuevo mapa: Campo Dunas.'], ['Mando', 'Ya puedes jugar con mando y configurar sus botones.'], ['Tienda', 'Armas, apariencias y trajes en un solo lugar.']] },
  { id: 'ecl', cat: 'eventos', title: 'Operación Eclipse ya está disponible', from: 'Operaciones Eclipse', sent: at('2026-12-16'), text: ['Reúne a tu escuadra y entra en la zona de eclipse.', 'Completa las 5 misiones de la semana y llévate 1.000 de oro, 500 XP y el efecto Agujero negro.'],
    facts: [['Mapa', 'Fortaleza del Cañón, de noche'], ['Termina', 'Cada domingo a las 23:59']], act: ['Ver evento', 'eventos', { open: 'eclipseInfo' }] },
];
const KEY = ns => 'wsr-inbox:' + ns, list = x => (Array.isArray(x) ? x : []);
export function readBox(ns) { let s = null; try { s = JSON.parse(localStorage.getItem(KEY(ns)) || 'null'); } catch { /* */ } return { read: list(s?.read), got: list(s?.got), deleted: list(s?.deleted), at: s?.at && typeof s.at === 'object' ? s.at : {} }; }
export function writeBox(ns, s) { try { localStorage.setItem(KEY(ns), JSON.stringify(s)); } catch { /* */ } }
const TEAM = 'Equipo de Bullet Storm Royale', nf = n => Number(n).toLocaleString('es');
const ITEM_KIND = { w: 'un arma', t: 'un traje', e: 'un emote', x: 'un efecto de muerte', s: 'una apariencia de arma', m: 'un módulo del Taller', f: 'una pintura del Taller' };
/** Envíos y eventos que publica el panel de administración, con la misma forma que MAIL. */
function fromServer() {
  const day = t => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short' });
  return [...grantsInBox().map(g => {
    const parts = [g.gold > 0 && `${nf(g.gold)} Oro`, g.coins > 0 && `${nf(g.coins)} Diamantes`, g.add && ITEM_KIND[g.add[0]]].filter(Boolean);
    return { id: 'g' + g.id, cat: 'recompensas', title: g.title, from: TEAM, sent: g.at, exp: g.exp, text: [`Tienes ${parts.join(' y ')} esperando.`, 'Reclámalo antes de que venza.'],
      reward: { k: g.coins > 0 ? 'gem' : g.gold > 0 ? 'oro' : 'item', n: g.coins || g.gold || 1, txt: parts.length > 1 || g.add ? parts.join(' + ') : undefined, grant: g } };
  }), ...events().map(e => ({ id: 'ev' + e.id, cat: 'eventos', title: e.nombre, from: 'Operaciones', sent: e.ini, exp: e.fin, text: [e.tipo === 'XP' ? 'La XP del pase vale el doble en todas las partidas mientras dure.' : e.tipo === 'Tienda' && e.desc ? `Todo en la Tienda con un ${e.desc} % de descuento.` : 'Evento por tiempo limitado.'],
    facts: [['Premio', e.premio || 'Sin premio'], ['Termina', day(e.fin)]], act: e.tipo === 'Tienda' ? ['Abrir la Tienda', 'tienda'] : ['Jugar', 'jugar'] }))];
}
export const allMail = () => [...fromServer(), ...MAIL];
/** Mensajes que se ven ahora, con su estado. Los reclamados desaparecen a los 30 días. */
export function messages(ns, now = Date.now()) {
  const s = readBox(ns); return allMail().filter(m => m.sent <= now && !s.deleted.includes(m.id)).map(m => ({ ...m, read: s.read.includes(m.id), claimed: s.got.includes(m.id) ? s.at[m.id] || now : 0 })).filter(m => !m.claimed || now - m.claimed < 30 * DAY);
}
export const unread = ns => messages(ns).filter(m => !m.read).length;
