/** El Ojo de Dios en la ventana principal: trae la configuración del panel, entrega los envíos y enseña los avisos.
 *   · GET  /v1/live      cada minuto (también para invitados): precios, balance, interruptores, eventos, avisos
 *   · POST /v1/live/me   cada 45 s con cuenta: señal de vida; devuelve envíos, bloqueo de cartera y sanciones */
import { ACCOUNT_NS, SESSION, logout } from '../session/session.js';
import { apiUrl, call, readToken } from '../cloud/cloud-api';
import { ME_KEY, liveRev, maintenance, onLive, setLive, cfg, type LiveGrant } from '../../game/live/live.js';

interface Me { rev: number; grants: LiveGrant[]; blocked: boolean; muted: boolean }
const BAN = 'wsr.live.ban', SEEN = 'wsr.live.seen';
const say = (m: string) => dispatchEvent(new CustomEvent('wsr:cloud', { detail: m }));

export async function pullLive() {
  const r = await call<{ rev: number; cfg: unknown }>('GET', '/v1/live', { timeout: 12000 });
  if (r.status === 200 && r.body) setLive(r.body.rev, r.body.cfg);
  return r.status === 200;
}

export class LiveClient {
  private token = readToken(ACCOUNT_NS); private bar: HTMLElement | null = null; private busy = false;
  constructor(private flush: () => Promise<unknown>) {}
  start() {
    onLive(() => this.notice()); setInterval(() => this.notice(), 1000);
    const cfgTick = () => void pullLive(), meTick = () => void this.me();
    cfgTick(); setInterval(cfgTick, 60000);
    if (this.token && SESSION?.cloud) { setTimeout(meTick, 1500); setInterval(meTick, 45000); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { cfgTick(); if (this.token && SESSION?.cloud) meTick(); } });
  }
  async me() {
    if (this.busy || !this.token) return; this.busy = true;
    try {
      const r = await call<Me>('POST', '/v1/live/me', { token: this.token, body: {}, timeout: 12000 });
      if (r.status === 403 && (r.body as any)?.need === 'ban') { this.banned((r.body as any).reason); return; }
      if (r.status !== 200 || !r.body) return;
      if (r.body.rev !== liveRev()) void pullLive();
      const { LoadoutManager: LM } = await import('../../game/loadout/loadout-manager.js') as any;
      const fresh = r.body.grants.filter(g => !LM.hasGrant(g.id)), orders = fresh.filter(g => g.kind === 'orden'), mail = fresh.filter(g => g.kind === 'buzon');
      const before = this.read()?.grants?.length ?? 0;
      try { localStorage.setItem(ME_KEY, JSON.stringify({ blocked: r.body.blocked, muted: r.body.muted, grants: mail })); } catch { /* sin espacio */ }
      dispatchEvent(new CustomEvent('wsr:live-me'));
      const done: LiveGrant[] = LM.applyGrants(orders);
      if (done.length) {
        const c = done.reduce((a, g) => a + g.coins, 0), o = done.reduce((a, g) => a + g.gold, 0), n = (v: number, u: string) => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('es')} ${u}` : '');
        say('El equipo del juego actualizó tu cuenta: ' + ([n(c, 'Diamantes'), n(o, 'Oro'), done.some(g => g.add) && 'artículo nuevo', done.some(g => g.del) && 'artículo retirado'].filter(Boolean).join(', ') || 'cambios aplicados'));
        await this.flush();
      } else if (mail.length > before) say(mail.length - before === 1 ? 'Tienes un envío nuevo en el buzón' : `Tienes ${mail.length - before} envíos nuevos en el buzón`);
    } finally { this.busy = false; }
  }
  private read(): any { try { return JSON.parse(localStorage.getItem(ME_KEY) || 'null'); } catch { return null; } }
  private banned(reason: string) { try { sessionStorage.setItem(BAN, reason); } catch { /* */ } logout(); }
  /** Avisos del equipo y mantenimiento, por encima de cualquier pantalla (también en partida). */
  private notice() {
    const m = maintenance(), a = cfg().aviso; let id = '', text = '';
    if (m) { const s = Math.max(0, Math.ceil((m.t - Date.now()) / 1000)); id = 'm' + m.t; text = m.on ? 'Servidor en mantenimiento. Puedes seguir en este equipo; las partidas en línea vuelven en breve.' : `Mantenimiento en ${s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min` : s >= 60 ? `${Math.floor(s / 60)} min` : `${s} s`}. Durará unos ${m.min} min.`; }
    else if (a?.txt) { id = 'a' + a.t; text = String(a.txt).slice(0, 200); }
    let seen = ''; try { seen = sessionStorage.getItem(SEEN) || ''; } catch { /* */ }
    if (!id || seen === id) { this.bar?.remove(); this.bar = null; return; }
    if (!this.bar) {
      const b = this.bar = document.createElement('div'); b.id = 'ojo-aviso'; b.setAttribute('role', 'status');
      b.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:12px;align-items:center;max-width:min(720px,calc(100vw - 24px));padding:10px 10px 10px 16px;border-radius:10px;border:1px solid #d6ad55;background:rgba(14,18,28,.95);color:#f4f6fa;font:600 14px/20px Barlow,system-ui,sans-serif;box-shadow:0 10px 34px rgba(0,0,0,.5)';
      const s = document.createElement('span'), x = document.createElement('button'); x.textContent = 'Cerrar'; x.type = 'button';
      x.style.cssText = 'flex:none;border:0;border-radius:7px;padding:7px 12px;background:#2a3346;color:#fff;font:inherit;font-size:13px;cursor:pointer';
      x.onclick = () => { try { sessionStorage.setItem(SEEN, this.bar?.dataset.id || ''); } catch { /* */ } this.notice(); };
      b.append(s, x); document.body.append(b);
    }
    this.bar.dataset.id = id; const s = this.bar.firstElementChild!; if (s.textContent !== text) s.textContent = text;
  }
}
/** En el login: por qué se cerró la sesión. */
export function showBan() {
  let r = ''; try { r = sessionStorage.getItem(BAN) || ''; sessionStorage.removeItem(BAN); } catch { /* */ }
  if (!r) return; const f = () => { const b = document.createElement('div'); b.setAttribute('role', 'alert'); b.textContent = r; b.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:99999;max-width:min(560px,92vw);padding:13px 18px;border-radius:10px;border:1px solid #ff3b45;background:#1b1016;color:#ffd9db;font:600 15px/21px Barlow,system-ui,sans-serif'; document.body.append(b); };
  if (document.body) f(); else addEventListener('DOMContentLoaded', f);
}
/** Motivos que puede elegir un jugador al reportar a otro; llegan a Jugadores → Moderación en el panel. */
export const REPORT_REASONS = ['Hace trampas', 'Insultos o acoso', 'Nombre ofensivo', 'Molesta a su equipo'];
export const canReport = () => !!apiUrl() && !!SESSION?.cloud;
export async function reportPlayer(pid: string, reason: string): Promise<string> {
  const r = await call<{ reason?: string }>('POST', '/v1/report', { token: readToken(ACCOUNT_NS), body: { pid, reason }, timeout: 12000 });
  return r.status === 200 ? 'Reporte enviado. Gracias por avisar.' : r.body?.reason || 'No se pudo enviar el reporte. Inténtalo más tarde.';
}
/** Canjea un código de regalo; el premio llega al buzón. */
export async function redeemCode(code: string): Promise<{ ok: boolean; text: string }> {
  const r = await call<{ reason?: string }>('POST', '/v1/codes', { token: readToken(ACCOUNT_NS), body: { code }, timeout: 12000 });
  return r.status === 200 ? { ok: true, text: 'Código canjeado: reclama tu premio en el buzón' } : { ok: false, text: r.body?.reason || 'Sin conexión. Inténtalo más tarde.' };
}
export const hasServer = () => !!apiUrl();
