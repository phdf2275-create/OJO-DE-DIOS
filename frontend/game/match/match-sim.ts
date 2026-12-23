/** Simulación de una partida: equipos, armas, zona de control, granadas, cargas y bots.
 *  No dibuja nada ni usa el DOM: la pantalla `partida` lee los actores y consume `events`; los tests la ejecutan sin navegador. */
import { BODY, type MapPhysics } from '../maps/map-physics';
import type { NavGraph } from '../maps/nav-graph';
import type { MapData } from '../maps/map-catalog';
import { DEFAULT_PARAMS, step, initialState, invulnerable, linkable, release, type PState, type CtrlEvent } from '../player/player-controller';
import type { CombatRules } from './match-rules';
import type { Combat } from '../weapons/weapon-combat';
import { onLive, tune } from '../live/live.js';

export type Team = 'alfa' | 'bravo';
/** `reserve`: munición fuera del cargador (los bots no la gastan). */
export interface Gun { c: Combat; ammo: number; reserve: number }
export type View = 'fp' | 'tp';
export interface P3 { x: number; y: number; z: number }
interface Brain {
  think: number; target: number; react: number; path: number[]; repath: number; strafe: number; strafeT: number;
  ex: number; ey: number; errT: number; burst: number; stuck: number; lx: number; lz: number; skill: number;
  seenAt: number; sx: number; sy: number; sz: number;
}
export interface Actor {
  id: number; name: string; team: Team; side: number; human: boolean;
  x: number; y: number; z: number; vy: number; vx: number; vz: number; grounded: boolean; yaw: number; pitch: number;
  hp: number; alive: boolean; respawn: number; /** Segundos de protección al aparecer. */ shield: number; /** Blindaje: absorbe el daño antes que la salud. */ armor: number; energy: number; tired: boolean; hurtAt: number; hurtBy: number;
  guns: Gun[]; cur: number; /** Segundos hasta poder disparar; el sobrante negativo se descuenta del siguiente, así la cadencia no depende de los fotogramas. */ cool: number; /** Un clic dado un poco antes de tiempo se recuerda y sale en cuanto el arma está lista. */ trig: number; reloading: number; grenades: number;
  kills: number; deaths: number; dmg: number; zone: number; marked: number; blind: number;
  p: PState | null; ai: Brain | null;
  /** Sigue agachado: ha acabado una acción donde no cabe de pie. */ low?: boolean;
  /** Segundos en el aire y salto pedido (margen de salto). */ air?: number; want?: number;
  /** El Ojo de Dios: congelado, fuera de la partida, y puntería o reacción propias de un bot añadido. */ frozen?: boolean; out?: boolean; aim?: number; quick?: number;
}
export interface HumanInput {
  mx: number; mz: number; sprint: boolean; jump: boolean; dodge: boolean; slide: boolean; dodgeDir?: { x: number; z: number }; yaw: number; pitch: number;
  fire: boolean; firePressed: boolean; ads: boolean; reload: boolean; slot: number; grenade: boolean; mark: boolean; heal: boolean; use: boolean;
}
export const noInput = (): HumanInput => ({ mx: 0, mz: 0, sprint: false, jump: false, dodge: false, slide: false, yaw: 0, pitch: 0, fire: false, firePressed: false, ads: false, reload: false, slot: -1, grenade: false, mark: false, heal: false, use: false });
export type SimEvent =
  | { t: 'shot'; id: number; from: P3; to: P3; hit: boolean; cat: string } | { t: 'melee'; id: number }
  | { t: 'damage'; id: number; by: number; dmg: number; head: boolean } | { t: 'kill'; id: number; by: number; head: boolean; how: string }
  | { t: 'boom'; at: P3; r: number; kind: string } | { t: 'throw'; id: number } | { t: 'spawn'; id: number } | { t: 'zone'; side: number }
  | { t: 'roll' | 'slide'; id: number } | { t: 'land'; id: number; v: number } | { t: 'reload'; id: number } | { t: 'heal'; id: number; amount: number } | { t: 'info'; msg: string }
  | { t: 'target'; i: number; points: number; dmg: number; dist: number; at: P3 } | { t: 'drill'; done: boolean } | { t: 'core'; n: number } | { t: 'planted' } | { t: 'end' };
export interface Nade extends P3 { vx: number; vy: number; vz: number; fuse: number; by: number; kind: string }
export interface Area extends P3 { r: number; left: number; kind: 'humo' | 'fuego'; by: number; tick: number }
export interface SimOptions {
  map: MapData; phys: MapPhysics; nav: NavGraph; zone: P3; format: string; perSide: number; event?: boolean; magma?: boolean;
  human: { name: string; guns: Combat[]; grenade: string }; allies: string[]; names: string[]; botGun: (r: () => number) => Combat[]; /** Entrenamiento: sin rivales y sin límite de tiempo. */ solo?: boolean; /** Reglas de una sala privada. */ rules?: CombatRules; rnd?: () => number;
}

export const KILL_POINTS: Record<string, number> = { '2v2': 6, '4v4': 3, '6v6': 2, '8v8': 2 };
export const FFA_TARGET = 25, TIME_LIMIT = 600, ARMOR_MAX = 100;
/** Reglas de la partida que se ajustan en caliente desde El Ojo de Dios: [valor de serie, mínimo, máximo]. */
export const TUNING = {
  'f.andar': [4.4, 2, 8], 'f.sprint': [45, 0, 120], 'f.rodada': [.42, .2, 1.5], 'f.invul': [.26, 0, 1], 'f.reap': [4, .5, 20], 'f.botRec': [15, 5, 60], 'f.botHp': [55, 10, 100], 'f.blindaje': [50, 0, 100], 'f.vision': [60, 15, 120], 'f.visionEc': [30, 10, 60], 'f.bot': [62, 10, 150],
  'o.p2': [6, 1, 20], 'o.p4': [3, 1, 20], 'o.p6': [2, 1, 20], 'o.meta': [150, 20, 400], 'o.zona': [4.6, 2, 12], 'o.detona': [15, 3, 45], 'o.cd': [45, 10, 120], 'o.radioCarga': [7, 2, 12], 'o.danoCarga': [130, 10, 300], 'o.granada': [105, 10, 200], 'o.humo': [10, 3, 30],
} as const;
type Tune = keyof typeof TUNING;
export const TU = Object.fromEntries(Object.entries(TUNING).map(([k, v]) => [k, v[0]])) as Record<Tune, number>;
export let TARGET = 150, ZONE_R = 4.6, RESPAWN = 4, MEDKIT_CD = 15, ARMOR = 50;
/** En tercera persona la cámara baja sólo esta parte de lo que se agacha el operador. */
export const SIDE_DROP = .55;
let WALK = DEFAULT_PARAMS.walkSpeed, BOT_DMG = .62; const HIT_R2 = .15;
onLive(() => {
  for (const k in TUNING) { const [d, lo, hi] = TUNING[k as Tune]; TU[k as Tune] = tune(k, d, lo, hi); }
  TARGET = TU['o.meta']; ZONE_R = TU['o.zona']; RESPAWN = TU['f.reap']; MEDKIT_CD = TU['f.botRec']; ARMOR = TU['f.blindaje']; WALK = TU['f.andar']; BOT_DMG = TU['f.bot'] / 100;
  KILL_POINTS['2v2'] = TU['o.p2']; KILL_POINTS['4v4'] = TU['o.p4']; KILL_POINTS['6v6'] = KILL_POINTS['8v8'] = TU['o.p6'];
  DEFAULT_PARAMS.walkSpeed = WALK; DEFAULT_PARAMS.sprintMul = 1 + TU['f.sprint'] / 100; DEFAULT_PARAMS.roll.duration = TU['f.rodada']; DEFAULT_PARAMS.roll.iframeEnd = Math.min(TU['f.rodada'], DEFAULT_PARAMS.roll.iframeStart + TU['f.invul']);
});
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const forward = (yaw: number, pitch: number): P3 => ({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) });

export class MatchSim {
  readonly actors: Actor[] = []; readonly me: Actor; readonly ffa: boolean; readonly target: number;
  events: SimEvent[] = []; score = [0, 0]; time = TIME_LIMIT; over = false; winner = -1;
  zone: P3 & { owner: number; by: number; prog: number; contested: boolean; acc: number };
  nades: Nade[] = []; areas: Area[] = []; cores: (P3 & { got: boolean })[] = [];
  charge: P3 & { state: 'idle' | 'planting' | 'armed' | 'wait'; t: number };
  medkit = 0;
  /** Cámara del jugador: primera persona (ojos) o tercera (al hombro). Es también desde donde se apunta. */
  view: View = 'fp';
  st = { closeKills: 0, longKills: 0, smgKills: 0, magmaKills: 0, headshots: 0, support: 0, zoneSecs: 0, plants: 0, marks: 0, heal: 0, noReload: 0, beacons: 0, cores: 0, healed: false, shots: 0, hits: 0 };
  readonly phys: MapPhysics;
  /** Duración, reaparición y daño por punto de vida según la sala. */
  readonly limit: number; private wait: number; private frail: number;
  /** El Ojo de Dios: categoría de arma vetada y alcance de visión reducido. */ ban = ''; night: boolean;
  protected noRel = 0; protected rnd: () => number; protected spots: number[] = [];

  constructor(protected o: SimOptions) {
    this.limit = this.time = o.rules?.roundTime ?? TIME_LIMIT; this.wait = o.rules?.fastRespawn ? 1.5 : RESPAWN; this.frail = 100 / (o.rules?.health ?? 100);
    this.phys = o.phys; this.rnd = o.rnd ?? Math.random; this.night = !!o.event; this.ffa = o.format === 'Libre'; this.target = this.ffa ? FFA_TARGET : TARGET;
    const names = o.names.filter(n => !o.allies.includes(n) && n !== o.human.name);
    const take = () => (names.length ? names.splice(Math.floor(this.rnd() * names.length), 1)[0] : 'Bot-' + (100 + Math.floor(this.rnd() * 900)));
    const add = (name: string, team: Team, human: boolean, guns: Combat[]) => {
      const id = this.actors.length;
      this.actors.push({
        id, name, team, side: this.ffa ? id : team === 'alfa' ? 0 : 1, human, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, yaw: 0, pitch: 0,
        hp: 100, alive: false, respawn: 0, shield: 0, armor: ARMOR, energy: 100, tired: false, hurtAt: -99, hurtBy: -1, guns: guns.map(c => ({ c, ammo: c.mag, reserve: c.reserve })), cur: 0, cool: 0, trig: 0, reloading: 0, grenades: 2,
        kills: 0, deaths: 0, dmg: 0, zone: 0, marked: 0, blind: 0, p: human ? initialState() : null,
        ai: human ? null : { think: this.rnd() * .2, target: -1, react: 0, path: [], repath: 0, strafe: 1, strafeT: 0, ex: 0, ey: 0, errT: 0, burst: 0, stuck: 0, lx: 0, lz: 0, skill: .75 + this.rnd() * .5, seenAt: -99, sx: 0, sy: 0, sz: 0 },
      });
    };
    add(o.human.name, 'alfa', true, o.human.guns);
    for (let i = 1; i < o.perSide; i++) add(o.allies[i - 1] ?? take(), 'alfa', false, o.botGun(this.rnd));
    if (!o.solo) for (let i = 0; i < o.perSide; i++) add(take(), 'bravo', false, o.botGun(this.rnd));
    this.me = this.actors[0];
    this.zone = { ...o.zone, owner: -1, by: -1, prog: 0, contested: false, acc: 0 };
    const { nav } = o, ok = nav.reachable(nav.nearest(...o.map.spawns[0].feet));
    for (let i = 0; i < nav.size; i++) if (ok[i]) this.spots.push(i);
    const bravo = o.map.landmarks.find(l => l.name === 'bravo')?.position ?? o.map.spawns.find(s => s.team === 'bravo')?.feet ?? [o.zone.x, 0, o.zone.z];
    this.charge = { ...this.nodeAt(o.zone.x + (bravo[0] - o.zone.x) * .55, 0, o.zone.z + (bravo[2] - o.zone.z) * .55), state: 'idle', t: 0 };
    if (o.event) for (let i = 0; i < 3; i++) this.cores.push({ ...this.farSpot(this.cores), got: false });
    this.actors.forEach(a => this.spawn(a));
  }
  protected at(n: number): P3 { const { x, y, z } = this.o.nav; return { x: x[n], y: y[n], z: z[n] }; }
  protected nodeAt(x: number, y: number, z: number): P3 { const n = this.o.nav.nearest(x, y, z, 6); return n < 0 ? { x, y, z } : this.at(n); }
  protected farSpot(from: P3[]): P3 {
    let best: P3 = this.o.zone, bd = -1;
    for (let k = 0; k < 24; k++) {
      const p = this.at(this.spots[Math.floor(this.rnd() * this.spots.length)]);
      const d = Math.min(14, ...[...from, this.o.zone].map(q => Math.hypot(q.x - p.x, q.z - p.z)));
      if (d > bd) { bd = d; best = p; }
    }
    return best;
  }
  get now() { return this.limit - this.time; }
  enemies(a: Actor, b: Actor) { return a.side !== b.side; }
  /** ¿Puede `a` herir a `b`? Con fuego amigo, también tus disparos a compañeros (los bots nunca disparan a los suyos). */
  protected hits(a: Actor, b: Actor) { return this.enemies(a, b) || (!!this.o.rules?.friendlyFire && a.human && a !== b); }
  height(a: Actor) { const m = a.p?.mode ?? 'ground'; return m !== 'ground' ? BODY.height * DEFAULT_PARAMS[m].hitboxScale : a.low ? BODY.height * DEFAULT_PARAMS.slide.hitboxScale : BODY.height; }
  eye(a: Actor): P3 { return { x: a.x, y: a.y + Math.min(BODY.eye, this.height(a) - .15), z: a.z }; }
  gun(a: Actor) { return a.guns[a.cur]; }
  inZone(a: Actor) { return Math.hypot(a.x - this.zone.x, a.z - this.zone.z) < ZONE_R && Math.abs(a.y - this.zone.y) < 1.5; }

  protected spawn(a: Actor) {
    const foes = this.actors.filter(e => e.alive && this.enemies(a, e)), mine = this.o.map.spawns.filter(s => this.ffa || s.team === a.team);
    let best = mine[a.id % mine.length], bs = -Infinity;
    for (const s of mine) {
      const [x, , z] = s.feet, near = Math.min(40, ...foes.map(e => Math.hypot(e.x - x, e.z - z)));
      const taken = this.actors.some(e => e.alive && Math.hypot(e.x - x, e.z - z) < .9), v = near + this.rnd() * 3 - (taken ? 60 : 0);
      if (v > bs) { bs = v; best = s; }
    }
    let [x, y, z] = best.feet;
    if (this.ffa && bs < 9) ({ x, y, z } = this.farSpot(foes));
    Object.assign(a, { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, yaw: Math.atan2(best.forward[0], best.forward[2]), pitch: 0, hp: 100, alive: true, shield: 2, armor: ARMOR, energy: 100, tired: false, cool: .3, trig: 0, reloading: 0, grenades: 2, cur: 0, marked: 0, blind: 0, low: false });
    a.guns.forEach(g => { g.ammo = g.c.mag; g.reserve = g.c.reserve; });
    if (a.p) a.p = { ...initialState(x, z, a.yaw), tick: a.p.tick };
    if (a.ai) Object.assign(a.ai, { target: -1, path: [], repath: 0, stuck: 0 });
    this.events.push({ t: 'spawn', id: a.id });
  }

  step(dt: number, inp: HumanInput) {
    if (this.over) return;
    this.time -= dt; this.medkit = Math.max(0, this.medkit - dt);
    for (const a of this.actors) {
      if (a.out) continue;
      if (!a.alive) { a.respawn -= dt; if (a.respawn <= 0) this.spawn(a); continue; }
      a.shield = Math.max(0, a.shield - dt); a.cool = Math.max(-dt, a.cool - dt); a.trig = Math.max(0, a.trig - dt); a.marked = Math.max(0, a.marked - dt); a.blind = Math.max(0, a.blind - dt);
      if (this.now - a.hurtAt > 6 && a.hp < 100) a.hp = Math.min(100, a.hp + 10 * dt);
      if (a.reloading > 0 && (a.reloading -= dt) <= 0) {
        const g = this.gun(a), n = a.human ? Math.min(g.c.mag - g.ammo, g.reserve) : g.c.mag - g.ammo; a.reloading = 0; g.ammo += n; if (a.human) { g.reserve -= n; this.noRel = 0; }
      }
      if (a.frozen) { a.vx = a.vz = 0; if (a.human) { a.yaw = inp.yaw; a.pitch = inp.pitch; } } else if (a.human) this.human(a, inp, dt); else this.bot(a, dt);
      if (!a.alive) continue;
      const fell = a.vy, f = this.phys.fall(a, a.vy, a.grounded, dt, this.height(a)); if (a.human && f.grounded && !a.grounded && fell < -2) this.events.push({ t: 'land', id: a.id, v: -fell }); a.vy = f.vy; a.grounded = f.grounded;
      if (a.y < -30) this.kill(a, a.id, false, 'caída');
    }
    this.separate(); this.grenades(dt); this.objectives(dt, inp);
    if (!this.o.solo && (this.score.some(s => s >= this.target) || this.time <= 0)) this.finish();
  }
  protected separate() {
    const l = this.actors;
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = l[i], b = l[j]; if (!a.alive || !b.alive || Math.abs(a.y - b.y) > 1.6) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d > .66) continue;
      const k = (.66 - d) * .25, ux = d > .01 ? dx / d : 1, uz = d > .01 ? dz / d : 0;
      this.phys.move(a, -ux * k, -uz * k, this.height(a)); this.phys.move(b, ux * k, uz * k, this.height(b));
    }
  }

  /* ---------------- jugador ---------------- */
  /** Cámara: en los ojos o al hombro. La misma para dibujar y para disparar. */
  rig(a: Actor, yaw: number, pitch: number, ads: boolean): { pos: P3; dir: P3 } {
    const dir = forward(yaw, pitch); if (this.view === 'fp') return { pos: this.eye(a), dir };
    const rx = -Math.cos(yaw), rz = Math.sin(yaw), side = ads ? .6 : .8, back = ads ? 2 : 3.6;
    const low = this.height(a) - .15 - BODY.eye, hy = a.y + BODY.eye + (low < 0 ? low * SIDE_DROP : 0), tx = rx * side - dir.x * back, ty = .34 - dir.y * back, tz = rz * side - dir.z * back, l = Math.hypot(tx, ty, tz);
    const k = Math.max(.12, (this.phys.ray(a.x, hy, a.z, tx / l, ty / l, tz / l, l + .22) - .22) / l);
    return { pos: { x: a.x + tx * k, y: hy + ty * k, z: a.z + tz * k }, dir };
  }
  protected human(a: Actor, i: HumanInput, dt: number) {
    a.yaw = i.yaw; a.pitch = i.pitch;
    if (i.slot >= 0 && i.slot < a.guns.length && i.slot !== a.cur) { a.cur = i.slot; a.reloading = 0; a.cool = .22; a.trig = 0; }
    // correr gasta energía; al agotarla hay que recuperar un poco antes de volver a correr
    const run = i.sprint && !i.ads && !i.fire && i.mz > 0 && !a.tired; a.energy = clamp(a.energy + (run ? -13 : 20) * dt, 0, 100); if (a.energy <= 0) a.tired = true; else if (a.energy > 25) a.tired = false;
    const params = { ...DEFAULT_PARAMS, walkSpeed: WALK * (i.ads ? .6 : 1) * this.gun(a).c.move * (a.low ? .5 : 1) }, busy = a.p!.mode !== 'ground', h = this.height(a);
    // margen de salto: vale pulsar un instante antes de caer o justo después de salir de un borde
    a.air = a.grounded ? 0 : (a.air ?? 1) + dt; a.want = i.jump ? .12 : Math.max(0, (a.want ?? 0) - dt);
    // salto en pleno deslizamiento: se levanta conservando el impulso
    if (a.want > 0 && a.grounded && !a.low && linkable(a.p!) && this.phys.free(a.x, a.y, a.z)) { a.p = release(a.p!); a.vy = 5.6; a.grounded = false; a.want = 0; a.air = 1; }
    const r = step({ ...a.p!, x: a.x, z: a.z }, { mx: i.mx, mz: i.mz, sprint: run, dodge: i.dodge && a.grounded, dodgeDir: i.dodgeDir, slide: i.slide && a.grounded, air: !a.grounded, camYaw: i.yaw }, dt, params, (f, t) => {
      const b = { x: f.x, y: a.y, z: f.z }; this.phys.move(b, t.x - f.x, t.z - f.z, h); a.y = b.y; return b;
    });
    a.vx = (r.s.x - a.x) / dt; a.vz = (r.s.z - a.z) / dt; a.p = r.s; a.x = r.s.x; a.z = r.s.z;
    // acaba bajo un techo bajo: sigue agachado hasta que quepa de pie
    if (busy || a.low) a.low = a.p.mode === 'ground' && !this.phys.free(a.x, a.y, a.z);
    for (const e of r.ev as CtrlEvent[]) if (e.type.endsWith(':start')) { const t = e.type.slice(0, -6) as 'roll' | 'slide'; this.events.push({ t, id: a.id }); }
    if (a.want > 0 && (a.grounded || a.air < .1) && a.p.mode === 'ground' && !a.low) { a.vy = 6; a.grounded = false; a.want = 0; a.air = 1; }
    const g = this.gun(a);
    if (i.reload && g.c.mag && g.ammo < g.c.mag && g.reserve > 0 && !a.reloading) this.reload(a);
    if (i.firePressed && g.c.mag && !g.ammo && !g.reserve) this.events.push({ t: 'info', msg: 'Sin munición: cambia de arma o toma la zona' });
    if (i.firePressed) a.trig = .24;
    if ((a.trig > 0 || (i.fire && g.c.auto)) && a.p.mode !== 'roll' && a.cool <= 0) {
      // la cámara va detrás: el rayo de puntería empieza a la altura del jugador para no apuntar a algo a su espalda
      const { pos, dir } = this.rig(a, i.yaw, i.pitch, i.ads), eye = this.eye(a);
      const skip = Math.max(0, (eye.x - pos.x) * dir.x + (eye.y - pos.y) * dir.y + (eye.z - pos.z) * dir.z);
      const s = { x: pos.x + dir.x * skip, y: pos.y + dir.y * skip, z: pos.z + dir.z * skip }, d = Math.max(1.5, this.trace(a, s, dir, 250).dist);
      const x = s.x + dir.x * d - eye.x, y = s.y + dir.y * d - eye.y, z = s.z + dir.z * d - eye.z, l = Math.hypot(x, y, z) || 1;
      this.fire(a, { x: x / l, y: y / l, z: z / l }, i.ads ? g.c.adsSpread : g.c.spread * (1 + Math.min(1, Math.hypot(a.vx, a.vz) / 6) * .5 + (a.grounded ? 0 : .8)), i.ads);
    }
    if (i.grenade && a.grenades > 0 && a.cool <= .2 && a.p.mode !== 'roll') {
      a.grenades--; a.cool = .5; const d = forward(i.yaw, Math.min(1.2, i.pitch + .22)), kind = this.o.human.grenade;
      this.nades.push({ ...this.eye(a), vx: d.x * 15 + a.vx * .4, vy: d.y * 15, vz: d.z * 15 + a.vz * .4, fuse: kind === 'Humo' ? 1.4 : 2.2, by: a.id, kind });
      this.events.push({ t: 'throw', id: a.id });
    }
    if (i.mark) this.mark(a);
    if (i.heal) this.useMedkit(a);
  }
  protected mark(a: Actor) {
    const e = this.eye(a), d = forward(a.yaw, a.pitch); let best: Actor | null = null, ba = .13;
    for (const b of this.actors) {
      if (!b.alive || !this.enemies(a, b)) continue;
      const c = this.eye(b), x = c.x - e.x, y = c.y - .4 - e.y, z = c.z - e.z, l = Math.hypot(x, y, z), an = Math.acos(clamp((x * d.x + y * d.y + z * d.z) / l, -1, 1));
      if (an < ba && this.phys.sees(e.x, e.y, e.z, c.x, c.y, c.z)) { ba = an; best = b; }
    }
    if (best) best.marked = 12;
    this.events.push({ t: 'info', msg: best ? `${best.name} marcado` : 'Ningún enemigo a la vista para marcar' });
  }
  protected useMedkit(a: Actor) {
    if (this.medkit > 0) return; let done = false;
    for (const b of this.actors) if (b.alive && !this.enemies(a, b) && b.hp < 100 && Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 7) {
      const v = Math.min(TU['f.botHp'], 100 - b.hp); b.hp += v; done = true; this.events.push({ t: 'heal', id: b.id, amount: Math.round(v) });
      if (b === a) this.st.healed = true; else { this.st.heal += Math.round(v); this.st.support++; }
    }
    if (done) this.medkit = MEDKIT_CD; else this.events.push({ t: 'info', msg: 'Nadie cerca necesita el botiquín' });
  }

  /* ---------------- armas ---------------- */
  protected reload(a: Actor) { a.reloading = this.gun(a).c.reload; this.events.push({ t: 'reload', id: a.id }); }
  /** Primer impacto de un rayo contra el mapa o un enemigo. */
  protected trace(a: Actor, o: P3, d: P3, max: number): { dist: number; actor: Actor | null; head: boolean } {
    let dist = this.phys.ray(o.x, o.y, o.z, d.x, d.y, d.z, max), actor: Actor | null = null, head = false; const A = d.x * d.x + d.z * d.z;
    for (const b of this.actors) {
      if (!b.alive || !this.hits(a, b)) continue;
      const h = this.height(b), fx = o.x - b.x, fz = o.z - b.z, C = fx * fx + fz * fz - HIT_R2; let t0 = 0, t1 = max;
      if (A < 1e-9) { if (C > 0) continue; }
      else { const B = fx * d.x + fz * d.z, D = B * B - A * C; if (D < 0) continue; const s = Math.sqrt(D); t0 = (-B - s) / A; t1 = (-B + s) / A; }
      if (Math.abs(d.y) > 1e-9) { const y0 = (b.y - o.y) / d.y, y1 = (b.y + h - o.y) / d.y; t0 = Math.max(t0, Math.min(y0, y1)); t1 = Math.min(t1, Math.max(y0, y1)); }
      else if (o.y < b.y || o.y > b.y + h) continue;
      const t = Math.max(0, t0); if (t1 >= t && t < dist) { dist = t; actor = b; head = o.y + d.y * t > b.y + h * .82; }
    }
    return { dist, actor, head };
  }
  /** Para el campo de entrenamiento: cada rayo que no da en un operador, y el final de cada disparo. */
  protected rayHit(_a: Actor, _h: { dist: number }, _c: Combat): boolean { return false; }
  protected shotDone(_a: Actor) { /* nada en las partidas */ }
  protected fire(a: Actor, dir: P3, spread: number, ads = false) {
    const g = this.gun(a), c = g.c; if (a.cool > 0 || a.reloading > 0) return;
    if (this.ban && c.cat === this.ban) { a.cool = .4; if (a.human) this.events.push({ t: 'info', msg: 'Esa clase de arma está vetada ahora: cambia de arma' }); return; }
    if (c.mag && g.ammo <= 0) { if (!a.human || g.reserve > 0) this.reload(a); return; }
    a.cool += c.interval; a.trig = 0; a.shield = 0; const e = this.eye(a); if (a.human) this.st.shots++;
    if (c.melee) {
      this.events.push({ t: 'melee', id: a.id }); let best: Actor | null = null, bd = c.range;
      for (const b of this.actors) {
        if (!b.alive || !this.hits(a, b)) continue; const x = b.x - a.x, z = b.z - a.z, l = Math.hypot(x, z);
        if (l < bd && Math.abs(b.y - a.y) < 1.4 && (l < .5 || (x * dir.x + z * dir.z) / l > .5) && this.phys.sees(e.x, e.y - .3, e.z, b.x, b.y + 1.2, b.z)) { bd = l; best = b; }
      }
      if (best) { if (a.human) this.st.hits++; this.hurt(best, a, c.dmg, false, c, bd, false); }
      return;
    }
    g.ammo--; let any = false;
    const hl = Math.hypot(dir.x, dir.z) || 1, rx = -dir.z / hl, rz = dir.x / hl, ux = -rz * dir.y, uy = hl, uz = rx * dir.y;   // ejes derecha y arriba del disparo
    for (let k = 0; k < c.pellets; k++) {
      const r = Math.sqrt(this.rnd()) * spread, w = this.rnd() * Math.PI * 2, cs = Math.cos(w) * r, sn = Math.sin(w) * r;
      const d = { x: dir.x + rx * cs + ux * sn, y: dir.y + uy * sn, z: dir.z + rz * cs + uz * sn }, l = Math.hypot(d.x, d.y, d.z); d.x /= l; d.y /= l; d.z /= l;
      const h = this.trace(a, e, d, c.range * 1.5), to = { x: e.x + d.x * h.dist, y: e.y + d.y * h.dist, z: e.z + d.z * h.dist };
      if (k < 4) this.events.push({ t: 'shot', id: a.id, from: e, to, hit: !!h.actor, cat: c.cat });
      if (h.actor || this.rayHit(a, h, c)) any = true;
      if (c.splash) this.boom({ x: to.x - d.x * .1, y: to.y - d.y * .1, z: to.z - d.z * .1 }, c.splash, c.dmg, a, 'explosivo', c);
      else if (h.actor) {
        const far = clamp((h.dist / c.range - .45) / .55, 0, 1);
        this.hurt(h.actor, a, c.dmg * (1 - far * (1 - c.falloff)) * (h.head ? c.head : 1), h.head, c, h.dist, ads);
      }
    }
    if (any && a.human) this.st.hits++; this.shotDone(a);
    if (g.ammo <= 0 && a.alive && (!a.human || g.reserve > 0)) this.reload(a);
  }
  protected hurt(b: Actor, a: Actor, dmg: number, head: boolean, c: Combat | null, dist: number, ads: boolean) {
    if (!b.alive || b.shield > 0 || (b.p && invulnerable(b.p))) return;
    dmg = Math.min(b.hp + b.armor, (a.human ? dmg : dmg * BOT_DMG) * this.frail); const foe = this.enemies(a, b); const soak = Math.min(b.armor, dmg); b.armor -= soak;
    b.hp -= dmg - soak; b.hurtAt = this.now; b.hurtBy = a.id; if (foe) a.dmg += dmg;
    this.events.push({ t: 'damage', id: b.id, by: a.id, dmg: Math.round(dmg), head });
    if (b.ai && b.ai.target < 0 && foe) { b.ai.sx = a.x; b.ai.sy = a.y; b.ai.sz = a.z; b.ai.seenAt = this.now; b.ai.repath = 0; b.ai.think = Math.min(b.ai.think, .1); }
    if (b.hp > .5) return;
    if (a.human && foe) {
      const s = this.st, gun = !!c && !c.melee && !c.splash;
      if (dist < 10 || (gun && !ads)) s.closeKills++; if (dist > 40) s.longKills++; if (head) s.headshots++; if (b.marked > 0) s.marks++;
      if (c?.cat === 'subfusil') s.smgKills++; if (this.o.magma && c && c === a.guns[0].c) s.magmaKills++;
      s.noReload = Math.max(s.noReload, ++this.noRel);
    }
    this.kill(b, a.id, head, c ? c.cat : 'granada');
  }
  protected kill(b: Actor, by: number, head: boolean, how: string) {
    const a = this.actors[by]; b.alive = false; b.hp = 0; b.deaths++; b.respawn = this.wait; b.reloading = 0;
    if (this.enemies(a, b)) {   // derribar a un compañero no suma
      a.kills++; a.armor = Math.min(ARMOR_MAX, a.armor + 25); this.resupply(a);
      if (this.ffa) this.score = [this.me.kills, Math.max(...this.actors.filter(x => x !== this.me).map(x => x.kills))]; else this.score[a.side] += KILL_POINTS[this.o.format] ?? 3;
    }
    if (b.human) this.noRel = 0;
    this.events.push({ t: 'kill', id: b.id, by, head, how });
  }
  /** Un cargador más de reserva para el arma en uso. */
  protected resupply(a: Actor) { const g = this.gun(a); g.reserve = Math.min(g.c.reserve, g.reserve + g.c.mag); }
  protected boom(p: P3, r: number, dmg: number, a: Actor, kind: string, c: Combat | null = null) {
    this.events.push({ t: 'boom', at: { x: p.x, y: p.y, z: p.z }, r, kind });
    for (const b of this.actors) {
      if (!b.alive || (b !== a && !this.hits(a, b))) continue;
      const d = Math.hypot(b.x - p.x, b.y + .9 - p.y, b.z - p.z); if (d >= r || !this.phys.sees(p.x, p.y + .15, p.z, b.x, b.y + 1, b.z)) continue;
      this.hurt(b, a, dmg * (1 - (d / r) * .65) * (b === a ? .5 : 1), false, c, Math.hypot(b.x - a.x, b.z - a.z), true);
    }
  }
  protected grenades(dt: number) {
    const ph = this.phys;
    this.nades = this.nades.filter(n => {
      n.vy -= 16 * dt; const sp = Math.hypot(n.vx, n.vy, n.vz) || 1e-6, d = ph.ray(n.x, n.y, n.z, n.vx / sp, n.vy / sp, n.vz / sp, sp * dt + .1);
      if (d < sp * dt + .1) {   // rebota en el eje que choca
        const t = [ph.ray(n.x, n.y, n.z, Math.sign(n.vx) || 1, 0, 0, 1), ph.ray(n.x, n.y, n.z, 0, Math.sign(n.vy) || -1, 0, 1), ph.ray(n.x, n.y, n.z, 0, 0, Math.sign(n.vz) || 1, 1)], k = t.indexOf(Math.min(...t));
        if (k === 1) { n.vy *= -.35; n.vx *= .7; n.vz *= .7; } else if (k === 0) n.vx *= -.45; else n.vz *= -.45;
      } else { n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt; }
      if ((n.fuse -= dt) > 0) return true;
      const a = this.actors[n.by], K = n.kind, area = (kind: Area['kind'], r: number, left: number) => this.areas.push({ x: n.x, y: n.y, z: n.z, r, left, kind, by: n.by, tick: 0 });
      if (K === 'Humo') { area('humo', 4, TU['o.humo']); this.events.push({ t: 'boom', at: { x: n.x, y: n.y, z: n.z }, r: 4, kind: K }); }
      else if (K === 'Flash') {
        this.events.push({ t: 'boom', at: { x: n.x, y: n.y, z: n.z }, r: 9, kind: K });
        for (const b of this.actors) if (b.alive && b.ai && this.enemies(a, b) && Math.hypot(b.x - n.x, b.z - n.z) < 12 && ph.sees(n.x, n.y + .2, n.z, b.x, b.y + 1.5, b.z)) b.blind = 3.5;
      } else { this.boom(n, K === 'Racimo' ? 6.5 : 5.2, K === 'Fuego' ? 40 : TU['o.granada'], a, K); if (K === 'Fuego') area('fuego', 3.2, 6); }
      return false;
    });
    this.areas = this.areas.filter(f => {
      if (f.kind === 'fuego' && (f.tick += dt) >= .5) {
        f.tick = 0; const a = this.actors[f.by];
        for (const b of this.actors) if (b.alive && (b === a || this.hits(a, b)) && Math.hypot(b.x - f.x, b.z - f.z) < f.r && Math.abs(b.y - f.y) < 1.6) this.hurt(b, a, b === a ? 6 : 12, false, null, Math.hypot(b.x - a.x, b.z - a.z), true);
      }
      return (f.left -= dt) > 0;
    });
  }

  /* ---------------- objetivos ---------------- */
  protected objectives(dt: number, inp: HumanInput) {
    const z = this.zone, me = this.me, c = this.charge;
    for (const k of this.cores) if (!k.got && me.alive && Math.hypot(k.x - me.x, k.y - me.y, k.z - me.z) < 1.3) { k.got = true; this.st.cores++; this.events.push({ t: 'core', n: this.st.cores }); }
    if (this.ffa) return;
    const n = [0, 0]; for (const a of this.actors) if (a.alive && this.inZone(a)) { n[a.side]++; a.zone += dt; }
    z.contested = n[0] > 0 && n[1] > 0; const s = z.contested ? -1 : n[0] ? 0 : n[1] ? 1 : -1;
    if (s >= 0 && s !== z.owner) {
      if (z.by !== s) { z.by = s; z.prog = 0; }
      if ((z.prog += dt / 4) >= 1) { z.owner = s; z.prog = 0; z.by = -1; this.events.push({ t: 'zone', side: s }); if (s === me.side && me.alive && this.inZone(me)) this.st.beacons++; }
    } else if (!z.contested) z.prog = Math.max(0, z.prog - dt / 6);
    if (z.owner >= 0 && !z.contested && (z.acc += dt) >= 4) { z.acc = 0; this.score[z.owner]++; if (me.alive && z.owner === me.side && this.inZone(me)) me.guns.forEach(g => { g.reserve = Math.min(g.c.reserve, g.reserve + g.c.mag); }); }
    if (z.owner >= 0 && !z.contested) for (const a of this.actors) if (a.alive && a.side === z.owner && this.inZone(a)) a.armor = Math.min(ARMOR_MAX, a.armor + 8 * dt);   // controlar la zona repone el blindaje
    if (me.alive && this.inZone(me)) this.st.zoneSecs += dt;
    // carga explosiva en territorio enemigo: mantener E tres segundos
    if (c.state === 'idle' || c.state === 'planting') {
      const on = me.alive && inp.use && Math.hypot(me.x - c.x, me.z - c.z) < 2 && Math.abs(me.y - c.y) < 1.5;
      if (!on) { c.state = 'idle'; c.t = 0; } else { c.state = 'planting'; if ((c.t += dt) >= 3) { c.state = 'armed'; c.t = TU['o.detona']; this.st.plants++; this.events.push({ t: 'planted' }); } }
    } else if ((c.t -= dt) <= 0) {
      if (c.state === 'armed') { this.boom({ x: c.x, y: c.y + .4, z: c.z }, TU['o.radioCarga'], TU['o.danoCarga'], me, 'carga'); this.score[me.side] += 8; c.state = 'wait'; c.t = TU['o.cd']; } else { c.state = 'idle'; c.t = 0; }
    }
  }
  protected finish() {
    this.over = true; this.time = Math.max(0, this.time); const [a, b] = this.score; this.winner = a === b ? -1 : a > b ? 0 : 1; this.events.push({ t: 'end' });
  }

  /* ---------------- bots ---------------- */
  protected canSee(a: Actor, b: Actor): boolean {
    if (a.blind > 0) return false; const e = this.eye(a), t = this.eye(b), dx = t.x - e.x, dz = t.z - e.z, d = Math.hypot(dx, dz);
    if (d > (this.night ? TU['f.visionEc'] : TU['f.vision'])) return false;
    if (d > 6 && b.id !== a.hurtBy && Math.cos(Math.atan2(dx, dz) - a.yaw) < -.1) return false;
    for (const f of this.areas) if (f.kind === 'humo') {
      const k = clamp(((f.x - e.x) * dx + (f.z - e.z) * dz) / (d * d || 1), 0, 1);
      if (Math.hypot(e.x + dx * k - f.x, e.z + dz * k - f.z) < f.r * .9 && Math.abs(e.y - f.y) < 5) return false;
    }
    return this.phys.sees(e.x, e.y, e.z, t.x, t.y, t.z) || this.phys.sees(e.x, e.y, e.z, t.x, b.y + .9, t.z);
  }
  protected goal(a: Actor, ai: Brain) {
    const { nav } = this.o, r = this.rnd(); let i = -1;
    if (this.now - ai.seenAt < 6) { i = nav.nearest(ai.sx, ai.sy, ai.sz); ai.seenAt = -99; }
    else if (!this.ffa && r < .62) { const w = this.rnd() * 6.28, q = Math.sqrt(this.rnd()) * ZONE_R * .85; i = nav.nearest(this.zone.x + Math.cos(w) * q, this.zone.y, this.zone.z + Math.sin(w) * q); }
    else if (r < .82) { const foes = this.actors.filter(e => e.alive && this.enemies(a, e)), f = foes[Math.floor(this.rnd() * foes.length)]; if (f) i = nav.nearest(f.x, f.y, f.z); }
    if (i < 0) i = this.spots[Math.floor(this.rnd() * this.spots.length)];
    ai.path = nav.path(nav.nearest(a.x, a.y, a.z), i) ?? []; ai.repath = 9 + this.rnd() * 8;
  }
  protected bot(a: Actor, dt: number) {
    const ai = a.ai!, g = this.gun(a), cat = g.c.cat; ai.think -= dt; ai.repath -= dt; ai.strafeT -= dt; ai.errT -= dt;
    if (ai.think <= 0) {
      ai.think = .18 + this.rnd() * .08; let best = -1, bd = Infinity;
      for (const b of this.actors) {
        if (!b.alive || !this.enemies(a, b)) continue;
        const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) - (b.id === ai.target ? 6 : 0); if (d < bd && this.canSee(a, b)) { bd = d; best = b.id; }
      }
      if (best !== ai.target) { if (best >= 0) ai.react = a.quick ? a.quick * (.85 + this.rnd() * .3) : .3 + this.rnd() * .35; else ai.repath = 0; ai.target = best; }
      if (best >= 0) { const b = this.actors[best]; ai.seenAt = this.now; ai.sx = b.x; ai.sy = b.y; ai.sz = b.z; }
      else if (g.c.mag && g.ammo < g.c.mag * .4 && !a.reloading) this.reload(a);
    }
    let mx = 0, mz = 0, speed = WALK * 1.12; const T = ai.target >= 0 ? this.actors[ai.target] : null;
    if (T?.alive) {
      const dx = T.x - a.x, dz = T.z - a.z, d = Math.hypot(dx, dz) || 1, want = g.c.melee ? 1.2 : cat === 'escopeta' ? 7 : cat === 'subfusil' ? 12 : cat === 'franco' ? 34 : 20;
      if (ai.errT <= 0) {
        ai.errT = .16 + this.rnd() * .2; const s = (.026 + Math.min(.03, Math.hypot(T.vx, T.vz) * .0045)) / (a.aim ?? ai.skill) * (this.rnd() < .3 ? .4 : 1.5);
        ai.ex = (this.rnd() - .5) * 2 * s; ai.ey = (this.rnd() - .5) * 2 * s;
      }
      const yaw = Math.atan2(dx, dz), pitch = Math.atan2(T.y + this.height(T) * .64 - this.eye(a).y, d), dy = wrap(yaw - a.yaw);
      a.yaw = wrap(a.yaw + clamp(dy, -7 * dt, 7 * dt)); a.pitch += (pitch - a.pitch) * Math.min(1, dt * 10); ai.react -= dt;
      if (ai.react <= 0 && Math.abs(dy) < .12 && a.blind <= 0 && (!g.c.melee || d < 2)) {
        if (ai.burst <= 0) ai.burst = .35 + this.rnd() * .7;
        if ((ai.burst -= dt) <= 0) ai.react = .2 + this.rnd() * .4;
        this.fire(a, forward(yaw + ai.ex, pitch + ai.ey), g.c.pellets > 1 ? g.c.spread : g.c.adsSpread);
      }
      if (ai.strafeT <= 0) { ai.strafeT = .5 + this.rnd() * .9; const r = this.rnd(); ai.strafe = r < .25 ? 0 : r < .62 ? 1 : -1; }
      const f = d > want ? .8 : d < want * .45 ? -.6 : 0, s = g.c.melee ? 0 : ai.strafe * .8; mx = dx / d * f - dz / d * s; mz = dz / d * f + dx / d * s; speed = WALK * .8;
      if (this.phys.ground(a.x + mx * .5, a.y + .1, a.z + mz * .5) < a.y - .8) { mx = 0; mz = 0; }   // no caer de una pasarela al esquivar
      ai.path = [];
    } else {
      const { nav } = this.o;
      if (!ai.path.length && !this.ffa && this.inZone(a) && this.zone.owner !== a.side && ai.repath > 0) a.yaw = wrap(a.yaw + dt * .9);   // aguanta y vigila mientras captura
      else if (!ai.path.length || ai.repath <= 0) this.goal(a, ai);
      while (ai.path.length && Math.hypot(nav.x[ai.path[0]] - a.x, nav.z[ai.path[0]] - a.z) < .28) ai.path.shift();
      if (ai.path.length) {
        const n = ai.path[0], dx = nav.x[n] - a.x, dz = nav.z[n] - a.z, l = Math.hypot(dx, dz) || 1; mx = dx / l; mz = dz / l;
        const k = ai.path[Math.min(5, ai.path.length - 1)], yaw = Math.atan2(nav.x[k] - a.x, nav.z[k] - a.z);
        a.yaw = wrap(a.yaw + clamp(wrap(yaw - a.yaw), -5 * dt, 5 * dt)); a.pitch *= 1 - Math.min(1, dt * 5);
        if ((ai.stuck += dt) > .8) { if (Math.hypot(a.x - ai.lx, a.z - ai.lz) < .35) { ai.path = []; ai.repath = 0; } ai.stuck = 0; ai.lx = a.x; ai.lz = a.z; }
      }
    }
    // aceleración constante, como el jugador; al chocar pierde la velocidad que va contra la pared
    const dvx = mx * speed - a.vx, dvz = mz * speed - a.vz, gap = Math.hypot(dvx, dvz), q = gap > 34 * dt ? 34 * dt / gap : 1; a.vx += dvx * q; a.vz += dvz * q;
    const x0 = a.x, z0 = a.z; if (this.phys.move(a, a.vx * dt, a.vz * dt)) { a.vx = (a.x - x0) / dt; a.vz = (a.z - z0) / dt; }
  }

  /* ---------------- El Ojo de Dios (partida/logic/ojo-tele.ts) ---------------- */
  /** Cambia una regla en marcha: 'vida' (%), 'resp' (s), 'ff', 'veto' (categoría), 'noche'. El radar lo lleva la pantalla. */
  setRule(k: string, v: unknown) {
    if (k === 'vida') this.frail = 100 / clamp(Number(v) || 100, 25, 400);
    else if (k === 'resp') { this.wait = clamp(Number(v) || RESPAWN, .5, 20); for (const a of this.actors) if (!a.alive) a.respawn = Math.min(a.respawn, this.wait); }
    else if (k === 'ff') this.o.rules = { ...(this.o.rules ?? { radar: true, fastRespawn: false, health: 100, roundTime: 600, attachments: 'todos' }), friendlyFire: !!v };
    else if (k === 'veto') this.ban = String(v ?? ''); else if (k === 'noche') this.night = !!v;
  }
  /** Reglas actuales, para el panel. */
  get live() { return { vida: Math.round(100 / this.frail), resp: this.wait, ff: !!this.o.rules?.friendlyFire, veto: this.ban, noche: this.night }; }
  healFull(i: number) { const a = this.actors[i]; if (a?.alive) { a.hp = 100; a.armor = Math.max(a.armor, ARMOR); this.events.push({ t: 'heal', id: a.id, amount: 100 }); } }
  /** Saca a un bot de la partida. */
  remove(i: number) { const a = this.actors[i]; if (!a || a.human) return false; a.alive = false; a.out = true; return true; }
  /** Añade un bot con su puntería (0–1) y su tiempo de reacción (s). */
  addBot(side: number, aim: number, quick: number, name = 'Bot-' + (100 + Math.floor(this.rnd() * 900))): Actor | null {
    if (this.actors.length >= 24) return null; const id = this.actors.length, mate = this.actors[1] ?? this.me, t = this.ffa ? id : side ? 1 : 0;
    const guns = this.o.botGun(this.rnd).map(c => ({ c, ammo: c.mag, reserve: c.reserve }));
    const a: Actor = { ...mate, id, name, team: t === 0 ? 'alfa' : 'bravo', side: t, human: false, p: null, guns, cur: 0, kills: 0, deaths: 0, dmg: 0, zone: 0, frozen: false, out: false, aim: .3 + clamp(aim, .05, 1) * 1.7, quick: clamp(quick, .05, 2),
      ai: { think: 0, target: -1, react: 0, path: [], repath: 0, strafe: 1, strafeT: 0, ex: 0, ey: 0, errT: 0, burst: 0, stuck: 0, lx: 0, lz: 0, skill: 1, seenAt: -99, sx: 0, sy: 0, sz: 0 } };
    this.actors.push(a); this.spawn(a); return a;
  }
  /** Termina ya: gana `side`, o empate sin puntos con −1. */
  stop(side: number) { if (this.over) return; this.over = true; this.winner = this.ffa && side >= 0 ? 0 : side; this.events.push({ t: 'end' }); }

  /** Clasificación de un equipo (o de todos en «Libre»), de mejor a peor. */
  ranking(side = this.me.side) {
    const v = (a: Actor) => (this.ffa ? a.kills * 1000 - a.deaths : a.kills * 100 + a.zone * 3 + a.dmg * .2);
    return this.actors.filter(a => !a.out && (this.ffa || a.side === side)).sort((a, b) => v(b) - v(a));
  }
  /** Resultado con la forma que esperan misiones, eventos, perfil y rankings. */
  result(abandoned = false) {
    const s = this.st, me = this.me, place = this.ranking().indexOf(me) + 1, cores = this.o.event ? s.cores : 0;
    const win = !abandoned && (this.ffa ? place === 1 : this.winner === me.side), draw = !abandoned && !this.ffa && this.over && this.winner < 0;
    return {
      ...s, win, draw, abandoned, kills: me.kills, deaths: me.deaths, dmg: Math.round(me.dmg), acc: s.shots ? Math.round(s.hits / s.shots * 100) : 0, dur: Math.max(1, Math.round(this.now / 60)),
      score: this.score[0], enemyScore: this.score[1], place, top3: place <= 3, zoneSecs: Math.floor(s.zoneSecs), beacons: this.o.event ? s.beacons : 0, cores, cleanCores: s.healed ? 0 : cores, wins: win ? 1 : 0,
    };
  }
}
