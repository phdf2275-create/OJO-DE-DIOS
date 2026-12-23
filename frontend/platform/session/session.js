/* BULLET STORM ROYALE · Sesión local, ID público de jugador y espacio de cuenta (ACCOUNT_NS)
   Extraído literalmente de wsr-core.js (líneas 1215–1243).
   No editar la lógica aquí sin actualizar docs/MIGRATION.md. */
/* las reglas del juego también se ejecutan sin navegador (pruebas) */
const loc = globalThis.location ?? { search: '', hash: '' };
const params = new URLSearchParams(loc.search);
/** Espacio de cuenta local. ?p=2 o #p2 simula una segunda cuenta en otra pestaña. */
/* ---- Sesión (login.html) ----
   La guarda el login en sessionStorage o, con "Mantener mi sesión", en localStorage.
   Cada cuenta tiene su propio perfil (inventario, monedas, traje). Invitado = cuenta local '1'. */
export const SESSION_KEY = 'wsr.session';
export function readSession() {
  for (const st of [globalThis.sessionStorage, globalThis.localStorage]) { try { const s = JSON.parse(st.getItem(SESSION_KEY) || 'null'); if (s && s.uid) return s; } catch (e) {} }
  return null;
}
export const SESSION = readSession();
/** Cierra la sesión y vuelve al login. */
export function logout(to = 'login.html?login=1') {
  for (const st of [sessionStorage, localStorage]) { try { st.removeItem(SESSION_KEY); st.removeItem('wsr.cloud.token'); } catch (e) {} }
  try { (window.top || window).location.href = to; } catch (e) { location.href = to; }
}
export const XP_PER_LEVEL = 2000;
/** ID público de jugador (p. ej. WSR-7K4Q-92XD): se asigna al crear la cuenta y nunca cambia.
 *  Se deriva del uid de la cuenta, así que es el mismo en el login, el perfil y el chat. */
const PC_A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function playerCode(key) {
  const fnv = s => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  let a = fnv('wsr|' + key), b = fnv(key + '|id'), s = '';
  for (let i = 0; i < 4; i++) { s += PC_A[a & 31]; a >>>= 5; } for (let i = 0; i < 4; i++) { s += PC_A[b & 31]; b >>>= 5; }
  return 'WSR-' + s.slice(0, 4) + '-' + s.slice(4);
}
/** Normaliza lo que escribe el jugador al buscar un ID ("wsr 7k4q92xd" → "WSR-7K4Q-92XD"). */
export function normalizeCode(q) { const s = String(q).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^WSR/, ''); return s.length === 8 ? `WSR-${s.slice(0, 4)}-${s.slice(4)}` : null; }
export const ACCOUNT_NS = (params.get('p') || (String(loc.hash ?? '').match(/^#p(\w+)/) || [])[1] || SESSION?.uid || '1').replace(/[^\w-]/g, '').slice(0, 16) || '1';
