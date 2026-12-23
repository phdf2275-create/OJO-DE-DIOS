/** Enlace de la partida con El Ojo de Dios: envía lo que pasa (posiciones, bajas, puntería) y cumple las órdenes del observatorio.
 *  Dos muestras por segundo en lotes de 5 s; diez por segundo, cada segundo, mientras alguien la mira. Sólo con cuenta en la nube. */
import { ACCOUNT_NS, SESSION } from '../../../../platform/session/session.js';
import { apiUrl, call, readToken } from '../../../../platform/cloud/cloud-api';
import type { Actor, MatchSim, SimEvent } from '../../../../game/match/match-sim';
import { combatOf } from '../../../../game/weapons/weapon-combat';
import { onLive } from '../../../../game/live/live.js';

export interface Hooks { info: Record<string, unknown>; mods(id: string): any; toast(m: string): void; radar(on: boolean): void; radarOn(): boolean; restart(): void; leave(): void; bot(a: Actor): void; removed(id: number): void; fps(): number }
interface Order { n: number; do: { k: string; [x: string]: any } }
const r2 = (v: number) => Math.round(v * 100) / 100;

export class OjoTele {
  /** Reloj congelado desde el panel. */ frozen = false;
  private id = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  private token = SESSION?.cloud && apiUrl() ? readToken(ACCOUNT_NS) : null;
  private frames: unknown[] = []; private kills: unknown[] = []; private watch = false; private sent = 0; private busy = false; private ack = 0; private meta = true; private closed = false;
  private at = 0; private look = 0; private shots = new Map<number, number>(); private since = new Map<number, number>(); private met = new Set<number>(); private lastShot = -9; private reacs: number[] = []; private vmax = 0; private heads = 0; private last = new Map<number, { dmg: number; react: number | null }>();
  constructor(private sim: MatchSim, private h: Hooks) {
    // un balance nuevo entra también en la partida en curso
    let first = true; onLive(() => { if (first) { first = false; return; } for (const a of sim.actors) for (const g of a.guns) { const n = combatOf(g.c.id, a.human ? h.mods(g.c.id) : null); Object.assign(g.c, { dmg: n.dmg, interval: n.interval, mag: n.mag, reload: n.reload, falloff: n.falloff, head: n.head }); g.ammo = Math.min(g.ammo, n.mag); } });
    addEventListener('pagehide', () => this.end());
  }
  get on() { return !!this.token && !this.closed; }
  event(e: SimEvent) {
    if (!this.on) return; const { sim } = this, me = sim.me.id;
    if (e.t === 'shot') { if (!this.shots.has(e.id)) this.shots.set(e.id, -1); if (e.id === me) this.lastShot = sim.now; }
    else if (e.t === 'damage' && e.by !== e.id) {
      this.shots.set(e.by, e.id); let react: number | null = null;
      if (e.by === me) { if (e.head) this.heads++; const s = this.since.get(e.id); if (s !== undefined && !this.met.has(e.id)) { this.met.add(e.id); react = sim.now - s; if (react < 1.5) { this.reacs.push(react); if (this.reacs.length > 60) this.reacs.shift(); } else react = null; } }
      const l = this.last.get(e.id); this.last.set(e.id, { dmg: e.dmg, react: react ?? l?.react ?? null });
    } else if (e.t === 'kill') {
      const a = sim.actors[e.by], v = sim.actors[e.id], l = this.last.get(e.id); this.last.delete(e.id);
      this.kills.push({ t: r2(sim.now), a: e.by, v: e.id, w: a === v ? null : sim.gun(a)?.c.id ?? null, how: e.how, head: e.head, dist: r2(Math.hypot(a.x - v.x, a.y - v.y, a.z - v.z)), dmg: l?.dmg ?? 0, react: e.by === me && l?.react != null ? Math.round(l.react * 1000) : null });
    }
  }
  /** Una vez por paso de la simulación (o de la espera, con el reloj congelado). */
  tick() {
    if (!this.on) return; const { sim } = this, now = performance.now(), me = sim.me;
    if (now - this.look > 50) { this.look = now; this.vmax = Math.max(this.vmax, Math.hypot(me.vx, me.vz)); this.eyes(); }
    if (now - this.at >= (this.watch ? 100 : 500)) { this.at = now; this.frames.push(this.frame()); this.shots.clear(); }
    if (now - this.sent >= (this.watch ? 1000 : 5000)) void this.post();
  }
  /** Cuándo empezó a verse cada rival: de ahí sale el tiempo de reacción. */
  private eyes() {
    const { sim } = this, me = sim.me, t = sim.now; if (!me.alive) { this.since.clear(); this.met.clear(); return; }
    const e = sim.eye(me), fx = Math.sin(me.yaw), fz = Math.cos(me.yaw);
    for (const b of sim.actors) {
      if (b === me || !sim.enemies(me, b)) continue; const dx = b.x - e.x, dz = b.z - e.z, d = Math.hypot(dx, dz) || 1;
      const seen = b.alive && (dx * fx + dz * fz) / d > .6 && sim.phys.sees(e.x, e.y, e.z, b.x, b.y + 1.5, b.z);
      if (!seen) { this.since.delete(b.id); this.met.delete(b.id); }
      else if (!this.since.has(b.id)) { this.since.set(b.id, t); if (t - this.lastShot < .35) this.met.add(b.id); }   // ya venía disparando: no mide reacción
    }
  }
  private frame() {
    const { sim } = this, z = sim.zone, c = sim.charge;
    return [r2(sim.now), sim.score[0], sim.score[1], z.owner, z.contested ? 1 : 0, ['idle', 'planting', 'armed', 'wait'].indexOf(c.state), r2(c.t),
      sim.actors.map(a => [r2(a.x), r2(a.z), r2(a.y), r2(Math.PI / 2 - a.yaw), Math.round(a.hp), Math.round(a.armor), a.out ? 2 : a.alive ? 1 : 0, this.shots.get(a.id) ?? -2])];
  }
  private describe() {
    const { sim } = this; return { ...this.h.info, ffa: sim.ffa, limit: sim.limit, target: sim.target, zone: [r2(sim.zone.x), r2(sim.zone.z)], charge: [r2(sim.charge.x), r2(sim.charge.z)], actors: sim.actors.map(a => ({ n: a.name, s: a.side, h: a.human, w: sim.gun(a)?.c.id })) };
  }
  private summary() {
    const { sim } = this, s = sim.st;
    return { t: r2(sim.now), score: sim.score, over: sim.over, frozen: this.frozen, rules: { ...sim.live, radar: this.h.radarOn() }, cong: sim.actors.filter(a => a.frozen).map(a => a.id), fps: Math.round(this.h.fps()), kd: sim.actors.map(a => [a.kills, a.deaths]), guns: sim.actors.map(a => sim.gun(a)?.c.id),
      aim: { shots: s.shots, hits: s.hits, heads: this.heads, reac: this.reacs.map(x => Math.round(x * 1000)), vmax: r2(this.vmax) } };
  }
  private async post() {
    if (this.busy || !this.on) return; this.busy = true; this.sent = performance.now();
    const frames = this.frames.splice(0, 60), kills = this.kills.splice(0, 60), meta = this.meta ? this.describe() : undefined; this.meta = false; this.frames.length = 0;
    const r = await call('POST', '/v1/live/match', { token: this.token, body: { id: this.id, meta, frames, kills, last: this.summary(), ack: this.ack }, timeout: 8000 }); this.busy = false;
    if (r.status === 401 || r.status === 403) { this.token = null; this.frozen = false; return; }
    if (r.status !== 200) { this.kills.unshift(...kills); if (meta) this.meta = true; this.frozen = false; return; }   // sin servidor no se queda nadie congelado
    this.watch = !!r.body.watch; if (r.body.need) this.meta = true;
    for (const o of (r.body.orders ?? []) as Order[]) if (o.n > this.ack) { this.ack = o.n; try { this.obey(o.do); } catch (e) { console.warn('[ojo]', e); } }
  }
  private obey(o: Order['do']) {
    const { sim, h } = this, a = sim.actors[o.i];
    switch (o.k) {
      case 'congelar': this.frozen = !!o.on; h.toast(o.on ? 'Partida detenida por el equipo del juego' : 'La partida continúa'); break;
      case 'congelar-jugador': if (a) { a.frozen = !!o.on; if (a === sim.me) h.toast(o.on ? 'Un administrador te ha inmovilizado' : 'Ya puedes moverte'); } break;
      case 'curar': sim.healFull(o.i); break;
      case 'quitar': if (a?.human) { h.toast('Has salido de la partida por decisión del equipo'); setTimeout(h.leave, 1600); } else if (sim.remove(o.i)) { h.removed(o.i); this.meta = true; } break;
      case 'fin': sim.stop(Number(o.g)); break;
      case 'empate': sim.stop(-1); break;
      case 'reiniciar': h.toast('La partida se reinicia'); setTimeout(h.restart, 900); break;
      case 'anuncio': h.toast(String(o.txt ?? '').slice(0, 160)); break;
      case 'regla': if (o.r === 'radar') h.radar(!!o.v); else sim.setRule(o.r, o.v); break;
      case 'bot': { const b = sim.addBot(Number(o.s), Number(o.p), Number(o.q), o.n ? String(o.n).slice(0, 16) : undefined); if (b) { h.bot(b); this.meta = true; } break; }
    }
  }
  end() { if (!this.on) return; this.closed = true; void call('POST', '/v1/live/match', { token: this.token, body: { id: this.id, end: true }, keepalive: true, timeout: 3000 }); }
}
