/** Panel «Salas en vivo»: salas del servidor, salas contra bots, entrada por código y sala de espera. */
import { REPORT_REASONS, canReport, reportPlayer } from '../../../../platform/live/live-client';
import { OnlineRooms, type NetRoom } from '../../../../game/net/online-rooms';
import { WEAPON_CATS, type PrivateRoom } from '../../../../game/match/match-rules';
import { ACCOUNT_NS } from '../../../../platform/session/session.js';
import { MAP_ART } from './salas-arte';
import { esc, banFromRoom, friendPids } from './lobby.features';

type Row = { id: string; name: string; fmt: string; map: string; max: number; n: number; bot: boolean; locked: boolean; rules: Partial<PrivateRoom> | null; friend: string; net?: NetRoom };
type LocalRoom = PrivateRoom;
const ART: Record<string, [string, string, string?]> = {
  'Metrópolis en Ruinas': ['city', 'linear-gradient(180deg,#0f86b5,#8fe6f5 62%,#2b8fb4)'], 'Estación 07': ['station', '#ffb552'], 'Mina de Cristal': ['mine', 'linear-gradient(180deg,#3b1c7a,#8a4df0)'],
  'Fortaleza del Cañón': ['fort', 'linear-gradient(180deg,#1c9a86,#c8f3d4)', '--f1:#3fae8c;--f2:#1f7a63;--f3:#0f4a3e'],
};
const DUSK: [string, string, string] = ['fort', 'linear-gradient(180deg,#d9781f,#ffe39a)', '--f1:#d99a3a;--f2:#9a5d1c;--f3:#5b330f'];
const NAMES: Record<string, string> = { melee: 'Cuerpo a cuerpo', pistola: 'Pistolas', escopeta: 'Escopetas', subfusil: 'Subfusiles', rifle: 'Rifles', franco: 'Precisión', explosivo: 'Explosivos' };
const ALL = WEAPON_CATS.filter(c => c !== 'secreta');
export const gunsText = (r: Partial<PrivateRoom> | null) => { const l = r?.allowedCats ?? ALL, out = ALL.filter(c => !(l as string[]).includes(c)); return !out.length ? 'Todas' : out.length <= 2 ? 'Todas, sin ' + out.map(c => NAMES[c].toLowerCase()).join(' ni ') : ALL.filter(c => (l as string[]).includes(c)).map(c => NAMES[c]).join(' + '); };
const tag = (r: Partial<PrivateRoom> | null) => (!r ? 'Estándar' : r.allowedCats && !(r.allowedCats as string[]).includes('explosivo') && r.allowedCats.length > 4 ? 'Sin explosivos' : r.allowedCats && r.allowedCats.length < 4 ? 'Armas limitadas' : r.health && r.health !== 100 ? `Vida ${r.health}%` : 'Estándar');
/** Lo que cambia respecto a una partida normal, en una línea. */
export function rulesText(r: Partial<PrivateRoom> | null): string {
  if (!r) return ''; const t = r.roundTime ?? 600, o = [`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} min`];
  if (r.health && r.health !== 100) o.push(`vida ${r.health}%`); if (r.friendlyFire) o.push('fuego amigo'); if (r.radar === false) o.push('sin radar'); if (r.fastRespawn) o.push('respawn rápido');
  if (r.attachments === 'hierro') o.push('sin miras de aumento'); if (r.attachments === 'ninguno') o.push('sin accesorios'); if (r.chests) o.push('cofres'); return o.join(' · ');
}
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const LOCK = '<svg class="lk" viewBox="0 0 24 24" fill="none" stroke="#dbe8f6" stroke-width="2.4" role="img" aria-label="Con código"><rect x="4" y="11" width="16" height="10" rx="2" fill="#dbe8f6"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

export class LiveRooms {
  readonly net: OnlineRooms; private local: LocalRoom | null = null;
  private q = ''; private full = false; private low = false; private fr = false; private open = ''; private queue = new Set<string>(); private joining = ''; private sig = ''; private visible = false; private tick = 0; private kickAsk = ''; private repAsk = '';
  private el: HTMLElement;
  constructor(private api: any, el: HTMLElement, private create: () => void) {
    this.el = el; el.classList.add('lv');
    this.net = new OnlineRooms({
      uid: () => ACCOUNT_NS, changed: () => this.render(),
      started: r => this.play(r), notice: m => api.toast('Aviso del equipo: ' + m), left: m => { api.toast(m); this.render(); },
    });
    el.innerHTML = `<div class="lv-hd"><div><h2>Salas en vivo</h2><span data-n></span></div><button type="button" class="g age" data-a="refresh" aria-label="Actualizar salas"><svg viewBox="0 0 24 24" fill="none" stroke="#2cd4ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg><span data-age></span></button><button type="button" class="g ix" data-a="close" aria-label="Cerrar">${X}</button></div>
<div class="lv-list"><div class="lv-tools"><label><svg viewBox="0 0 24 24" fill="none" stroke="#8fa6c2" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg><input data-q aria-label="Buscar salas" placeholder="Busca por sala o mapa" autocomplete="off"></label>
<div class="lv-chips">${[['all', 'Todos'], ['full', 'Ocultar llenas'], ['low', 'Ping &lt; 60'], ['fr', 'Solo amigos']].map(([k, t]) => `<button type="button" data-chip="${k}">${t}</button>`).join('')}</div><p class="lv-net" data-net></p></div><div class="rooms" data-rooms></div></div>
<div class="lv-wait" data-wait hidden></div>
<div class="lv-ft"><button type="button" class="g" data-a="code">Unirse por código</button><button type="button" class="k" data-a="new">Crear sala privada</button></div>
<div class="lv-sheet" hidden><button type="button" class="out" data-a="shut" aria-label="Volver a las salas"></button><form role="dialog" aria-label="Unirse por código"><div class="r"><h3>Unirse por código</h3><button type="button" class="g" data-a="shut">Volver</button></div><label for="lvCode">Escribe los 4 caracteres que te pasó el anfitrión</label><input id="lvCode" placeholder="A4K9" maxlength="8" autocomplete="off" spellcheck="false"><input id="lvPass" type="password" placeholder="Contraseña de la sala" maxlength="32" autocomplete="off" aria-label="Contraseña de la sala" hidden><p class="err" role="alert"></p><button class="k">Unirse a la sala</button></form></div>`;
    el.addEventListener('click', e => this.click(e));
    this.$<HTMLInputElement>('[data-q]').addEventListener('input', e => { this.q = (e.target as HTMLInputElement).value; this.render(); });
    const code = this.$<HTMLInputElement>('#lvCode'); code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/^WSR-?/, '').replace(/[^A-Z0-9]/g, '').slice(0, 4); this.err(''); });
    this.$('form').addEventListener('submit', e => { e.preventDefault(); void this.joinCode(code.value, this.$<HTMLInputElement>('#lvPass').value); });
    el.addEventListener('pointermove', e => { const c = (e.target as HTMLElement).closest<HTMLElement>('.lv-room.open'), a = c?.querySelector<HTMLElement>('.art>svg'); if (!c || !a || matchMedia('(prefers-reduced-motion:reduce)').matches) return; const b = c.getBoundingClientRect(); a.style.transform = `perspective(500px) scale(1.07) rotateY(${((e.clientX - b.left) / b.width - .5) * 7}deg) rotateX(${(.5 - (e.clientY - b.top) / b.height) * 5}deg)`; });

    void this.net.resume();
  }
  private $<T extends HTMLElement = HTMLElement>(s: string) { return this.el.querySelector<T>(s)!; }
  /** Abre el panel (desde los menús o al crear una sala). */
  show() { if (!this.visible) this.api.setView('salas'); else this.render(); }
  /** El lobby avisa cuando el panel se abre o se cierra. */
  shown(on: boolean) {
    this.visible = on; this.el.toggleAttribute('inert', !on); clearInterval(this.tick); if (!on) return;
    this.sig = ''; this.render(); void this.net.refresh();
    this.tick = window.setInterval(() => { this.age(); if (Date.now() - this.net.at > 5000 && !document.hidden && !this.net.current) void this.net.refresh(); }, 1000);
  }
  openLocal(r: LocalRoom) { this.local = r; this.sig = ''; this.render(); }

  private rows(): Row[] {
    const friends = new Set(friendPids(this.api));
    const net = this.net.rooms.map(r => ({ id: r.id, name: r.name, fmt: r.format, map: r.map, max: r.max, n: r.count, bot: false, locked: r.locked, rules: r.rules, friend: r.players.find(p => friends.has(p.pid))?.name ?? '', net: r }));
    return [...net, ...this.api.ROOMS.map((r: any[], i: number) => ({ id: 'bot' + i, name: r[0], fmt: r[1], map: r[2], max: r[3], n: r[3] - 1, bot: true, locked: false, rules: r[4] ?? null, friend: '' }))];
  }
  private age() { const s = Math.round((Date.now() - (this.net.at || Date.now())) / 1000); this.$('[data-age]').textContent = s < 1 ? 'Ahora' : `Hace ${s} s`; }
  render() {
    if (!this.visible) return; this.age(); const c = this.net.current, wait = !!c || !!this.local; this.$('.lv-list').hidden = wait; this.$('.lv-ft').hidden = wait; this.$('[data-wait]').hidden = !wait; this.$('h2').textContent = wait ? 'Tu sala' : 'Salas en vivo'; this.$('.age').hidden = wait || !this.net.configured;
    if (wait) { this.$('[data-n]').textContent = c ? `${c.count}/${c.max} jugadores` : 'En este equipo'; this.waiting(c); return; }
    const q = this.q.trim().toLowerCase(), any = this.full || this.low || this.fr || !!q, n = this.net;
    // el ping se mide contra el servidor; las salas contra bots se juegan en este equipo
    const l = this.rows().filter(r => (!q || (r.name + ' ' + r.map + ' ' + r.fmt).toLowerCase().includes(q)) && (!this.full || r.n < r.max) && (!this.low || r.bot || n.ping < 60) && (!this.fr || !!r.friend));
    this.$('[data-n]').textContent = l.length === 1 ? '1 sala' : `${l.length} salas`; for (const b of this.el.querySelectorAll<HTMLElement>('[data-chip]')) b.setAttribute('aria-pressed', String({ all: !any, full: this.full, low: this.low, fr: this.fr }[b.dataset.chip!]));
    const msg = !n.configured ? 'Sin servidor en línea: solo salas contra bots' : !n.at ? '' : !n.up ? 'El servidor no responde. Reintentando…' : !n.rooms.length ? 'Nadie ha abierto sala todavía. Crea la primera.' : ''; const ne = this.$('[data-net]'); ne.textContent = msg; ne.hidden = !msg;
    for (const id of [...this.queue]) { const r = l.find(x => x.id === id) ?? this.rows().find(x => x.id === id); if (!r) this.queue.delete(id); else if (r.n < r.max && !this.joining) { this.queue.delete(id); void this.enter(r); } }
    if (!l.some(r => r.id === this.open)) this.open = l[0]?.id ?? '';
    const pc = n.ping < 60 ? '#56e39a' : n.ping < 100 ? '#ffc04d' : '#ff8a8a', sig = JSON.stringify([l.map(r => [r.id, r.name, r.n, r.max, r.friend, r.locked]), Math.round(n.ping / 10), [...this.queue], this.joining]); if (sig === this.sig) return; this.sig = sig;
    this.$('[data-rooms]').innerHTML = l.length ? l.map(r => this.card(r, pc)).join('') : `<div class="lv-none"><b>Ninguna sala coincide</b><p>Quita algún filtro o crea tu propia sala privada.</p><button type="button" class="g" data-a="clear">Quitar filtros</button></div>`;
  }
  private card(r: Row, pc: string) {
    const a = r.fmt === '6v6' && r.map === 'Fortaleza del Cañón' ? DUSK : ART[r.map] ?? ART['Estación 07'], free = r.max - r.n, isFull = free <= 0, open = r.id === this.open, queued = this.queue.has(r.id), join = this.joining === r.id;
    const bar = (n: number, k: number) => `<div>${Array.from({ length: n }, (_, i) => `<i${i < k ? ' class="y"' : ''}></i>`).join('')}</div>`, half = Math.ceil(r.n / 2), pips = r.fmt === 'Libre' ? bar(r.max, r.n) : bar(Math.ceil(r.max / 2), half) + bar(Math.floor(r.max / 2), r.n - half);
    const ping = r.bot ? '<span class="bot">Con bots</span>' : `<span class="ping" style="color:${pc}"><svg viewBox="0 0 14 12" fill="currentColor" aria-hidden="true"><path d="M0 8h3v4H0zM5 4h3v8H5zM10 0h3v12h-3z"/></svg>${this.net.ping} ms</span>`, title = `<b class="nm"><span>${esc(r.name)}</span>${r.locked ? LOCK : ''}</b>`, count = `<strong>${r.n}/${r.max}</strong>`;
    const cap = queued ? 'Entras al liberarse' : isFull ? 'Sala llena' : r.locked ? 'Pide código' : free === 1 ? '1 plaza libre' : `${free} plazas libres`;
    return `<section class="lv-room${open ? ' open' : ''}" data-id="${esc(r.id)}"><div class="art" style="background:${a[1]};${a[2] ?? ''}"><svg viewBox="0 0 460 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${MAP_ART[a[0]]}</svg></div><button type="button" class="hit" data-a="pick" aria-expanded="${open}" aria-label="Ver detalles de ${esc(r.name)}"></button>
<div class="big"><p class="tags"><em>${esc(r.fmt)}</em>${r.friend ? `<span><svg viewBox="0 0 24 24" fill="#2cd4ff" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M1 20q0-7 8-7t8 7z"/><circle cx="17.5" cy="9" r="3"/></svg>${esc(r.friend)} está dentro</span>` : ''}</p>${title}<p class="mt"><span>${esc(r.map)}</span><span>${esc(tag(r.rules))}</span>${ping}</p><div class="pips">${pips}${count}</div><div class="inf"><p><small>${r.bot ? 'Rivales' : 'Anfitrión'}</small>${r.bot ? 'Bots, en tu equipo' : esc(r.net!.host)}</p><p><small>Armas activas</small>${esc(gunsText(r.rules))}</p></div></div>
<div class="sml"><em>${esc(r.fmt)}</em><div>${title}<p>${esc(r.map)}</p><p class="mt">${ping}<span>${esc(tag(r.rules))}</span></p><div class="pips">${pips}${count}</div></div></div>
<div class="act">${queued ? `<div class="cola"><span>En cola</span><button type="button" data-a="unqueue" aria-label="Salir de la cola de ${esc(r.name)}">${X}</button></div>` : `<button type="button" class="k${isFull ? ' alt' : ''}" data-a="join">${join ? 'Entrando…' : isFull ? 'Hacer cola' : 'Jugar'}</button>`}<small${queued ? ' class="w"' : ''}>${cap}</small></div></section>`;
  }
  private waiting(c: NetRoom | null) {
    const L = this.local, code = c?.code ?? L!.code, rules = c ? c.rules : L!, fmt = c?.format ?? L!.format, map = c?.map ?? L!.map, a = ART[map] ?? ART['Estación 07'], me = this.api.LM.name, host = c ? !!c.isHost : true, max = c?.max ?? L!.maxPlayers, players = c?.players ?? [{ pid: '', name: me }];
    const sig = JSON.stringify([c, L, this.kickAsk, this.repAsk]); if (sig === this.sig) return; this.sig = sig;
    this.$('[data-wait]').innerHTML = `<div class="hero" style="background:${a[1]};${a[2] ?? ''}"><svg viewBox="0 0 460 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${MAP_ART[a[0]]}</svg><div><em>${esc(fmt)}</em><b>${esc(c?.name ?? (L!.name || `Sala de ${me}`))}</b><span>${esc(map)}</span></div></div>
<div class="rcode"><div><small>Código de la sala</small><b>${this.api.streamer ? '••••' : esc(code)}</b></div><button type="button" class="g" data-a="copy">Copiar código</button></div>
<p class="rl">${esc(rulesText(rules))}<br>Armas: ${esc(gunsText(rules))}</p>
<ul>${players.map((p, i) => `<li><i>${esc(p.name[0]?.toUpperCase() ?? '?')}</i><b>${esc(p.name)}</b>${i === 0 ? '<span>Anfitrión</span>' : c && host ? (this.kickAsk === p.pid ? `<button type="button" class="g" data-a="kick" data-pid="${esc(p.pid)}">Expulsar</button><button type="button" class="g red" data-a="ban" data-pid="${esc(p.pid)}">Banear</button>` : `<button type="button" class="g ix" data-a="ask" data-pid="${esc(p.pid)}" aria-label="Expulsar a ${esc(p.name)}">${X}</button>`) : ''}${c && canReport() && p.pid && p.pid !== this.api.LM.publicId && this.kickAsk !== p.pid ? `<button type="button" class="g" data-a="rep" data-pid="${esc(p.pid)}">Reportar</button>` : ''}</li>${this.repAsk === p.pid && p.pid ? `<li class="rep"><b>Motivo</b>${REPORT_REASONS.map((x, k) => `<button type="button" class="g" data-a="repgo" data-pid="${esc(p.pid)}" data-r="${k}">${x}</button>`).join('')}</li>` : ''}`).join('')}${players.length < max ? `<li class="free"><i>+</i>${max - players.length} ${max - players.length === 1 ? 'plaza libre' : 'plazas libres'}</li>` : ''}</ul>
<p class="nota">${c ? 'Al empezar, cada jugador juega la partida en su equipo contra bots, con estas reglas. El combate entre jugadores todavía no está disponible.' : 'Sala solo en este equipo: juegas contra bots con estas reglas.'}</p>
<div class="go"><button type="button" class="g" data-a="leave">Salir de la sala</button>${host ? '<button type="button" class="k" data-a="start">Iniciar partida</button>' : '<button type="button" class="k alt" disabled>Esperando al anfitrión</button>'}</div>`;
  }
  private err(m: string) { this.$('.err').textContent = m; }
  sheet(code = '', needPass = false) { const s = this.$('.lv-sheet'); s.hidden = false; const c = this.$<HTMLInputElement>('#lvCode'), p = this.$<HTMLInputElement>('#lvPass'); c.value = code; p.hidden = !needPass; p.value = ''; this.err(''); (needPass ? p : c).focus(); }
  /** Entra con un código (WSR-XXXX o sus cuatro últimos caracteres). */
  async joinCode(code: string, pass = '') {
    const c = code.toUpperCase().replace(/^WSR-?/, ''); if (c.length < 4) return this.err('El código tiene 4 caracteres.');
    const r = await this.net.join({ code: c, pass }); if (r.ok) { this.local = null; this.$('.lv-sheet').hidden = true; this.sig = ''; this.render(); return; }
    if (this.$('.lv-sheet').hidden) this.sheet(c); if (r.need === 'pass') { const p = this.$<HTMLInputElement>('#lvPass'); p.hidden = false; p.focus(); } this.err(r.reason);
  }
  private async enter(r: Row) {
    if (r.bot) { this.api.playRoom({ name: r.name, format: r.fmt, map: r.map, max: r.max, rules: r.rules }); return; }
    if (this.joining) return; this.joining = r.id; this.render(); const x = await this.net.join({ id: r.id }); this.joining = ''; this.sig = '';
    if (!x.ok) { if (x.need) this.sheet(); else this.api.toast(x.reason); void this.net.refresh(); } this.render();
  }
  private play(r: NetRoom) { if (!this.api.playRoom({ name: r.name, format: r.format, map: r.map, max: r.max, rules: r.rules, online: true })) this.api.toast('El anfitrión ha empezado otra partida: entra desde Tu sala cuando termines'); }
  private async click(e: Event) {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!t) return; const chip = t.dataset.chip, row = () => this.rows().find(r => r.id === t.closest<HTMLElement>('.lv-room')?.dataset.id), pid = t.dataset.pid ?? '';
    if (chip) { if (chip === 'all') this.clear(); else if (chip === 'full') this.full = !this.full; else if (chip === 'low') this.low = !this.low; else this.fr = !this.fr; return this.render(); }
    switch (t.dataset.a) {
      case 'close': return this.api.setView('jugar');
      case 'refresh': t.classList.add('spin'); setTimeout(() => t.classList.remove('spin'), 700); return void this.net.refresh();
      case 'clear': this.clear(); return this.render();
      case 'code': return this.sheet();
      case 'shut': this.$('.lv-sheet').hidden = true; return;
      case 'new': return this.create();
      case 'pick': { this.open = row()?.id ?? ''; this.el.querySelectorAll<HTMLElement>('.lv-room').forEach(c => { const on = c.dataset.id === this.open; c.classList.toggle('open', on); c.querySelector('.hit')!.setAttribute('aria-expanded', String(on)); }); return; }
      case 'join': { const r = row(); if (!r) return; if (r.n >= r.max) { this.queue.add(r.id); return this.render(); } return void this.enter(r); }
      case 'unqueue': this.queue.delete(row()?.id ?? ''); return this.render();
      case 'copy': { const c = this.net.current?.code ?? this.local?.code; if (c) navigator.clipboard?.writeText(c).then(() => { t.textContent = 'Copiado'; setTimeout(() => { t.textContent = 'Copiar código'; }, 2000); }, () => this.api.toast('No se pudo copiar el código')); return; }
      case 'leave': this.local = null; this.sig = ''; if (this.net.current) await this.net.leave(); this.render(); return void this.net.refresh();
      case 'start': { const l = this.local; if (this.net.current) { (t as HTMLButtonElement).disabled = true; const r = await this.net.start(); (t as HTMLButtonElement).disabled = false; if (r && !r.ok) this.api.toast(r.reason); } else if (l) this.api.playRoom({ name: l.name, format: l.format, map: l.map, max: l.maxPlayers, rules: l }); return; }
      case 'rep': this.repAsk = this.repAsk === pid ? '' : pid; return this.render();
      case 'repgo': this.repAsk = ''; this.render(); return this.api.toast(await reportPlayer(pid, REPORT_REASONS[Number(t.dataset.r)]));
      case 'ask': this.kickAsk = pid; return this.render();
      case 'kick': case 'ban': { const ban = t.dataset.a === 'ban', who = this.net.current?.players.find(p => p.pid === pid)?.name ?? 'Jugador'; this.kickAsk = ''; const r = await this.net.kick(pid, ban); if (r && !r.ok) return this.api.toast(r.reason); if (ban) banFromRoom(pid, who); return this.api.toast(ban ? `${who} baneado: no podrá volver a tu sala` : `${who} expulsado de la sala`); }
    }
  }
  private clear() { this.full = this.low = this.fr = false; this.q = ''; this.$<HTMLInputElement>('[data-q]').value = ''; }
}
