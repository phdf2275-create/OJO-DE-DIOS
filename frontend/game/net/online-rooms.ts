/** Salas en línea: lista, entrada y sala de espera contra el servidor (backend/src/rooms.rs).
 *  El servidor reúne a los jugadores y da la salida; cada uno juega después la partida en su equipo. */
import { apiUrl, call, readToken } from '../../platform/cloud/cloud-api';
import type { PrivateRoom } from '../match/match-rules';

export interface NetPlayer { pid: string; name: string }
export interface NetRoom {
  id: string; name: string; format: string; map: string; max: number; privacy: string; locked: boolean; count: number; host: string; players: NetPlayer[]; rules: Partial<PrivateRoom>;
  /** Partidas lanzadas: al subir, todos abren la partida. */ round: number;
  /** Aviso del equipo: [número, texto]. */ notice?: [number, string] | null;
  /** Sólo desde dentro. */ code?: string; me?: string; isHost?: boolean;
}
export type Reply = { ok: true; room: NetRoom } | { ok: false; reason: string; need?: 'code' | 'pass' };
export interface Host { /** Aviso del equipo del juego en la sala. */ notice?(text: string): void; uid(): string; changed(): void; started(r: NetRoom): void; left(reason: string): void }
const KEY = 'wsr-sala-en-linea';

export class OnlineRooms {
  rooms: NetRoom[] = []; ping = 0; at = 0; /** ¿Respondió el servidor la última vez? */ up = false; current: NetRoom | null = null;
  private timer = 0; private busy = false; private lost = 0;
  constructor(private host: Host) {}
  get configured() { return !!apiUrl(); }
  private get token() { return readToken(this.host.uid()); }
  get signedIn() { return !!this.token; }

  async refresh() {
    if (!this.configured || this.busy) return; this.busy = true; const t = performance.now(), r = await call<{ rooms: NetRoom[] }>('GET', '/v1/rooms', { timeout: 8000 }); this.busy = false;
    this.up = r.status === 200; this.at = Date.now(); if (this.up) { this.ping = Math.max(1, Math.round(performance.now() - t)); this.rooms = r.body?.rooms ?? []; } else this.rooms = [];
    this.host.changed();
  }
  private async send(path: string, body: unknown = {}): Promise<Reply> {
    if (!this.configured) return { ok: false, reason: 'El juego no está conectado a ningún servidor.' };
    if (!this.token) return { ok: false, reason: 'Entra con una cuenta para jugar en salas en línea.' };
    const r = await call('POST', path, { token: this.token, body, timeout: 10000 });
    if (r.status === 200) return { ok: true, room: r.body };
    return { ok: false, need: r.body?.need, reason: r.status === 0 ? 'Sin conexión con el servidor.' : r.status === 401 ? 'Tu sesión ha caducado: vuelve a entrar.' : r.body?.reason ?? 'El servidor no ha podido hacerlo. Inténtalo otra vez.' };
  }
  private enter(r: Reply): Reply {
    if (r.ok) { this.current = r.room; this.lost = 0; this.remember(); clearInterval(this.timer); this.timer = window.setInterval(() => void this.poll(), 3000); this.host.changed(); } return r;
  }
  async create(r: PrivateRoom, allow: string[]) { return this.enter(await this.send('/v1/rooms', { code: r.code, name: r.name, format: r.format, map: r.map, max: r.maxPlayers, privacy: r.privacy, pass: r.pass, allow, bans: r.bans, rules: r })); }
  async join(o: { id?: string; code?: string; pass?: string }) { return this.enter(await this.send('/v1/rooms/join', o)); }
  /** Tras recargar la página, vuelve a la sala en la que estabas. */
  async resume() {
    let id = ''; try { id = sessionStorage.getItem(KEY) || ''; } catch { /* sin almacenamiento */ }
    if (id && this.token && !this.current) { const r = await this.send(`/v1/rooms/${id}/state`); if (r.ok) this.enter(r); else this.forget(); }
  }
  private remember() { try { if (this.current) sessionStorage.setItem(KEY, this.current.id); else sessionStorage.removeItem(KEY); } catch { /* sin almacenamiento */ } }
  private forget() { clearInterval(this.timer); this.current = null; this.remember(); }
  private take(r: Reply, id: string) {
    if (this.current?.id !== id) return;
    if (!r.ok) { if (r.reason === 'Sin conexión con el servidor.' && ++this.lost < 20) return; this.forget(); this.host.left(r.reason); this.host.changed(); return; }
    this.lost = 0; const n = r.room.notice; if (n && n[0] !== (this.current.notice?.[0] ?? 0)) this.host.notice?.(n[1]); const before = this.current.round; if (r.room.round < before) return; this.current = r.room; this.host.changed(); if (r.room.round > before) this.host.started(r.room);
  }
  private async poll() { const c = this.current; if (c) this.take(await this.send(`/v1/rooms/${c.id}/state`), c.id); }
  async leave() { const c = this.current; if (!c) return; this.forget(); this.host.changed(); await this.send(`/v1/rooms/${c.id}/leave`); }
  async start(): Promise<Reply | null> { const c = this.current; if (!c) return null; const r = await this.send(`/v1/rooms/${c.id}/start`); if (r.ok) this.take(r, c.id); return r; }
  async kick(pid: string, ban: boolean): Promise<Reply | null> { const c = this.current; if (!c) return null; const r = await this.send(`/v1/rooms/${c.id}/kick`, { pid, ban }); if (r.ok) this.take(r, c.id); return r; }
}
