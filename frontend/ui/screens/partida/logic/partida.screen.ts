/** PARTIDA — juega en los mapas reales. La simulación (game/match/match-sim) decide todo; aquí se lee la entrada,
 *  se dibuja y, al terminar, se envía el resultado al lobby ('wsr:partida-end'), que lo guarda en misiones, perfil y rankings.
 *  Parámetros (los pone el lobby): f_map, f_fmt, f_mode, f_max, f_ranked, f_event, f_cats, f_team, f_rules (JSON, sala privada). */
import * as THREE from 'three';
import { warmScene } from '../../../../engine/three/warm';
import { LoadoutManager as LM, weaponName, weaponOutline } from '../../../../compat/wsr-core.js';
import { RenderContext } from '../../../../engine/three/render-context';
import { DeathFx } from '../../../../engine/three/fx/death-fx';
import { GameLoop } from '../../../../core/loop/game-loop';
import { onPauseChange } from '../../../../core/loop/raf-gate';
import { getControlsConfig } from '../../../../core/config/controls-config';
import { getGraphicsConfig } from '../../../../core/config/graphics-config';
import { loadMapData, mapDef, MAP_VARIANT, type MapData } from '../../../../game/maps/map-catalog';
import { createMatch, roomMods } from '../../../../game/match/match-setup';
import { allowedWeapon } from '../../../../game/weapons/weapon-combat';
import { DodgeInput, movePose, DEFAULT_PARAMS, type PState } from '../../../../game/player/player-controller';
import { IS_DESKTOP } from '../../../../core/config/env';
import { DEATH_FX_BY } from '../../../../game/cosmetics/expressions';
import { BODY } from '../../../../game/maps/map-physics';
import { SIDE_DROP, ARMOR_MAX, MEDKIT_CD, ZONE_R, noInput, type Actor, type MatchSim, type SimEvent } from '../../../../game/match/match-sim';
import { FORMAT_MAX, combatRules, type TeamFormat } from '../../../../game/match/match-rules';
import { PlayerOperator, BotOperator } from '../scene/operator';
import { ViewModel } from '../scene/viewmodel';
import { buildGrenade, GRENADE_GLOW } from '../../../../engine/three/models/grenades.js';
import { HUD_DEFS, ICON, NADE_NAME, arrow, flatIcon, grenadeIcon, killFrame, mapLayer, pin, radarGlass, weaponIcon } from '../logic/hud-art';
import { buildWorld, Effects, BevyEffects } from '../scene/world';
import { BevyRenderer, canUseBevy } from '../../../../engine/bevy/bevy-renderer';
import { PadReader } from '../../../../platform/input/gamepad';
import { TrainingSim } from '../../../../game/training/training-sim';
import { TrainingUi } from './training-ui';
import { MatchSfx } from './match-sfx';
import { OjoTele } from './ojo-tele';
import { onLive } from '../../../../game/live/live.js';

const $ = (id: string) => document.getElementById(id)!;
const q = new URLSearchParams(location.search), f = (k: string) => q.get('f_' + k) ?? '';
const def = mapDef(f('map')), format = (f('fmt') in FORMAT_MAX ? f('fmt') : '4v4') as TeamFormat, ranked = !!f('ranked'), event = f('event') === 'eclipse';
const rules = (() => { try { return f('rules') ? combatRules(JSON.parse(f('rules'))) : null; } catch { return null; } })(), modsOf = (id: string) => roomMods(LM.modsOf(id), rules?.attachments);
const cats = f('cats') ? f('cats').split(',') : null, maxPlayers = Math.max(2, Math.min(FORMAT_MAX[format], Number(f('max')) || FORMAT_MAX[format]));
const cfg = getControlsConfig(), gfx = getGraphicsConfig(), sfx = new MatchSfx(!!def.cave, def.slug === 'duna' || def.slug === 'fortaleza');
const BOTS = ['Nova', 'Ghost', 'Vortex', 'Kairo', 'Blitz', 'Phantom', 'Reaper', 'Onyx', 'Zephyr', 'Rook', 'Viper', 'Echo', 'Rift', 'Hex', 'Pulse', 'Ash'];
const SUITS = ['tactico', 'urbano', 'desierto', 'artico', 'jungla', 'sigilo', 'neon'], SLOTS = ['casco', 'visor', 'torso', 'guantes', 'piernas', 'rodilleras', 'botas', 'mochila', 'cinturon'];
const CY = new THREE.Color(0x3fc8ff), RED = new THREE.Color(0xff5a48);

/* ---------------- escena ---------------- */
const progress = (p: number, t: string) => { ($('pBar').firstElementChild as HTMLElement).style.width = p + '%'; $('pInfo').textContent = t; };
const panel = $('panel'); panel.classList.add('load'); $('pTitle').textContent = def.name.toUpperCase();
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, .05, 420);
let world: Awaited<ReturnType<typeof buildWorld>> | null = null, vm: ViewModel | null = null, baseFov = 60;
/* Motor gráfico: Bevy (WebGPU) si Ajustes y el equipo lo permiten; si no, el clásico. `?motor=` lo fuerza en las pruebas. */
const forced = q.get('motor'), useBevy = forced ? forced === 'bevy' : gfx.engine === 'bevy'; let bevy: BevyRenderer | null = null;
if (useBevy) {
  progress(4, 'Arrancando el motor gráfico…'); const cv = $('cv') as HTMLCanvasElement; if (await canUseBevy(forced === 'bevy')) bevy = await BevyRenderer.create(cv, Math.max(2, innerWidth), Math.max(2, innerHeight));
  if (!bevy) { const c = cv.cloneNode() as HTMLCanvasElement; delete c.dataset.rawHandle; cv.replaceWith(c); }   // un lienzo ya usado por WebGPU no admite WebGL
}
document.documentElement.dataset.motor = bevy ? 'bevy' : 'clasico';
const ctx = new RenderContext({ canvas: $('cv') as HTMLCanvasElement, external: !!bevy, onResize(w, h) {
  // Ajustes guarda el campo de visión horizontal
  cam.aspect = w / h; baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(Math.min(110, gfx.fov)) / 2) / Math.max(1.2, w / h))); cam.fov = baseFov; cam.updateProjectionMatrix(); vm?.resize(w / h); world?.refresh();
}, onContextRestored: () => world?.refresh() });
// si la gráfica se reinicia a mitad de partida se rehacen los reflejos del arma; la partida sigue
addEventListener('wsr:bevy-lost', () => { pause(); $('pInfo').textContent = 'El motor gráfico se ha detenido. Sal y vuelve a entrar; si se repite, elige el motor clásico en Ajustes › Gráficos.'; });
addEventListener('wsr:gl-restored', e => { e.preventDefault(); vm?.relight(); });
let tele: OjoTele | null = null, radarOff = rules?.radar === false; let sim: MatchSim, data: MapData, fx: Effects | BevyEffects, me: PlayerOperator, playing = false, finished = false, sent = false;
const bots = new Map<number, BotOperator>(), deaths: DeathFx[] = [], labels = new Map<number, HTMLElement>();
const breathe = () => new Promise(r => setTimeout(r, 0));   // deja pintar la barra de carga entre pasos pesados

function makeBot(a: Actor) {
  const theme = SUITS[a.id % SUITS.length], b = new BotOperator(Object.fromEntries(SLOTS.map(s => [s, { theme, color: null }])), a.guns[0].c.id, sim.enemies(sim.me, a) ? RED : CY); scene.add(b.root); return b;
}
async function load() {
  $('pTag').textContent = `${f('mode') || 'Partida rápida'} · ${format}${ranked ? ' · CLASIFICATORIA' : ''}`.toUpperCase(); if (def.training) $('pTag').textContent = 'ENTRENAMIENTO';
  if (!ctx.renderer && !bevy) { progress(0, 'Este equipo no puede dibujar gráficos 3D (WebGL no está disponible).'); return; }
  progress(10, 'Cargando el mapa…'); data = await loadMapData(def, MAP_VARIANT);
  void sfx.prepare(); world = await buildWorld(scene, ctx, def, data.size_xz, event, bevy); progress(45, 'Preparando rutas y colisiones…'); await breathe();
  const lo = LM.getLoadout(), own = LM.ownedWeapons as string[], guns = (['pri', 'sec', 'melee'] as const).map((s, i) => allowedWeapon(lo.weapons['psm'[i]], own, cats, s)).filter((x): x is string => !!x);
  sim = createMatch({ def, data, format, maxPlayers, event, cats, name: LM.name, guns, grenade: lo.weapons.g, magma: LM.skinSel(guns[0]) === 'magma', allies: f('team').split(',').filter(Boolean).slice(0, 7), names: BOTS, mods: Object.fromEntries(guns.map(g => [g, LM.modsOf(g)])), rules }); sim.view = cfg.view; if (sim instanceof TrainingSim) range(sim);
  progress(65, 'Equipando a los operadores…'); await breathe();
  fx = bevy ? new BevyEffects(bevy) : new Effects(scene, ctx); const mine = [...new Set([...guns, ...own])], skins = Object.fromEntries(mine.map(g => [g, LM.skinSel(g)])), mods = Object.fromEntries(mine.map(g => [g, modsOf(g)]));
  me = new PlayerOperator(lo.suit, guns[0], skins, mods); scene.add(me.root); if (cfg.view === 'fp') { vm = new ViewModel(ctx, lo.suit, skins, mods, lo.weapons.g, def.cave ? 'cueva' : event ? 'noche' : 'dia'); vm.resize(cam.aspect); }
  for (const a of sim.actors) if (a !== sim.me) {
    bots.set(a.id, makeBot(a)); progress(65 + 30 * a.id / sim.actors.length, 'Equipando a los operadores…'); await breathe();
  }
  tele = new OjoTele(sim, { info: { map: def.name, slug: def.slug, file: `${def.slug}`, fmt: format, mode: f('mode') || 'Partida rápida', ranked, event, train: !!def.training, size: data.size_xz }, mods: modsOf, toast, radar(on) { radarOff = !on; $('radar').hidden = !on; }, radarOn: () => !radarOff, restart: () => location.reload(), leave: () => send(true),
    bot(a) { bots.set(a.id, makeBot(a)); }, removed(id) { const b = bots.get(id); if (b) { bots.delete(id); b.root.removeFromParent(); b.dispose(); } }, fps: () => loop.fps });
  objectives(); minimap(); await Promise.all(['600 20px Oxanium', '700 20px Oxanium', '600 20px Barlow'].map(x => document.fonts.load(x))).catch(() => {}); hudStatic(); look.yaw = sim.me.yaw; progress(96, 'Preparando la gráfica. Sólo tarda la primera vez…'); await breathe();
  if (bevy) { warming = true; bots.forEach(b => { b.root.visible = true; }); nadeMeshes.forEach(o => { o.visible = true; o.position.set(0, -40, 0); }); // un ejemplar de cada efecto delante de la cámara: así el primer disparo, la primera baja y la primera granada no dan tirón
    const kills = [DEATH_FX_BY.dx_voxel, DEATH_FX_BY[LM.getLoadout().deathFx]].filter(Boolean).map(d => new DeathFx(d, new THREE.Vector3(), 1.8)); kills.forEach(x => { x.group.children.filter(o => (o as THREE.Light).isLight).forEach(o => o.removeFromParent()); scene.add(x.group); }); let k = 0;
    await bevy.warm(() => { if (k++ < 40 && k % 5 === 1) { bevy!.prime(cam); vm?.shot(false, false); } kills.forEach(x => { x.update(1 / 60); x.group.position.set(0, -.6, -4).applyMatrix4(cam.matrixWorld); }); frame(1 / 60); }, n => { if (n) $('pInfo').textContent = `Preparando la gráfica (${n} programas). Sólo tarda la primera vez…`; }); kills.forEach(x => x.dispose()); bevy.fx(10, ZERO, ZERO, 0); warming = false; frame(0); }
  else { await warmScene(ctx.renderer!, scene, cam); await vm?.warm(); frame(0); }
  progress(100, train ? 'Elige un ejercicio y una posición, o pulsa JUGAR para practicar libremente con todas las armas.' : sim.ffa ? `Todos contra todos: gana quien llegue a ${sim.target} eliminaciones.` : `Consigue ${sim.target} puntos con eliminaciones y controlando la zona central.${event ? ' Recoge los 3 núcleos sin usar el botiquín.' : ''}`);
  panel.classList.remove('load'); $('pBar').hidden = true; const play = $('play'); play.hidden = false; play.focus(); loop.start();
}
const ZERO = { x: 0, y: 0, z: 0 };

/* ---------------- Campo Dunas ---------------- */
let train: TrainingSim | null = null, trainUi: TrainingUi | null = null; const boards: { o: THREE.Object3D; t: TrainingSim['targets'][number] }[] = []; let halo: THREE.Mesh | null = null;
function range(s: TrainingSim) {
  train = s; document.body.classList.add('training'); $('quit').textContent = 'SALIR AL LOBBY';
  trainUi = new TrainingUi(s, { equip(id) { want = s.equip(id, LM.modsOf(id)); hudStatic(); }, resume, pause, sound: id => sfx.ui(id), keyName: k => (k === 'armory' ? 'B' : 'N') }, $('hud'), panel);
  for (const t of s.targets) { const o = world!.map.getObjectByName(t.node); if (o) boards.push({ o, t }); }
  halo = new THREE.Mesh(new THREE.RingGeometry(.98, 1.08, 56), new THREE.MeshBasicMaterial({ color: 0xffa53a, transparent: true, opacity: .95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); (halo.material as THREE.Material).userData.hdr = 7; halo.visible = false; scene.add(ctx.resources.track(halo));
}
const TA = new THREE.Matrix4(), TB = new THREE.Matrix4();
/** Mueve las dianas: el desplazamiento del ejercicio y el balanceo al recibir un impacto. */
function moveTargets() {
  for (const { o, t } of boards) { const k = t.since < 1.2 ? Math.exp(-t.since * 5) * Math.sin(t.since * 26) * .2 - (t.since < .1 ? .12 * (1 - t.since / .1) : 0) : 0; o.matrix.makeTranslation(t.x, .1, t.z).multiply(TA.makeRotationX(k)).multiply(TB.makeTranslation(-t.x0, -.1, -t.z)); o.matrixWorldNeedsUpdate = true; }
  if (halo && train) { const t = train.targets[train.active]; halo.visible = train.drill === 'reto' && !train.done; halo.position.set(t.x, t.y, t.z + .06); halo.scale.setScalar(1 + Math.sin(performance.now() / 130) * .05); }
}

/* ---------------- objetivos en el mundo ---------------- */
let ring: THREE.Mesh, beam: THREE.Mesh, bomb: THREE.Mesh; const coreMeshes: THREE.Mesh[] = [], nadeMeshes: THREE.Group[] = [];
function objectives() {
  const glow = (c: number, o = .5) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, p: { x: number; y: number; z: number }, dy: number) => { const o = new THREE.Mesh(g, m); o.position.set(p.x, p.y + dy, p.z); scene.add(ctx.resources.track(o)); return o; };
  ring = add(new THREE.RingGeometry(ZONE_R - .18, ZONE_R, 64).rotateX(-Math.PI / 2), glow(0xffffff, .85), sim.zone, .04);
  { const r0 = ZONE_R; onLive(() => { ring?.scale.setScalar(ZONE_R / r0); beam?.scale.set(ZONE_R / r0, 1, ZONE_R / r0); }); }
  beam = add(new THREE.CylinderGeometry(ZONE_R, ZONE_R, 1.1, 48, 1, true), glow(0xffffff, .13), sim.zone, .55);
  bomb = add(new THREE.BoxGeometry(.7, .35, .45), new THREE.MeshStandardMaterial({ color: 0xc23b2e, emissive: 0xff5a2a, emissiveIntensity: .5 }), sim.charge, .18);
  ring.visible = beam.visible = bomb.visible = !sim.ffa;
  for (const c of sim.cores) coreMeshes.push(add(new THREE.OctahedronGeometry(.35), new THREE.MeshStandardMaterial({ color: 0xb18bff, emissive: 0x9a5cff, emissiveIntensity: 2 }), c, 1));
  for (let i = 0; i < 6; i++) { const m = buildGrenade(LM.weapons.g); m.scale.setScalar(1.15); m.visible = false; m.traverse((o: any) => { if (o.geometry) ctx.resources.track(o.geometry); }); scene.add(m); nadeMeshes.push(m); }
}

/* ---------------- entrada ---------------- */
const C = cfg.codes; if (C.crouch === 'ControlLeft' && !IS_DESKTOP) C.crouch = 'KeyC';   // en un navegador Ctrl+W cierra la pestaña
const NICE: Record<string, string> = { Space: 'ESPACIO', ShiftLeft: 'MAYÚS', ShiftRight: 'MAYÚS DER.', ControlLeft: 'CTRL', ControlRight: 'CTRL DER.', AltLeft: 'ALT', Mouse1: 'RUEDA', Mouse3: 'RATÓN 4', Mouse4: 'RATÓN 5', Tab: 'TAB', Enter: 'INTRO', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const nice = (c: string) => NICE[c] ?? c.replace(/^(Key|Digit|Numpad)/, '').toUpperCase();
document.querySelectorAll<HTMLElement>('[data-k]').forEach(e => { e.textContent = e.dataset.k!.split(' ').map(k => nice(C[k])).join(e.dataset.k!.includes('forward') ? '' : ' '); });
const keys = new Set<string>(), once = new Set<string>(), look = { yaw: 0, pitch: 0 }, dodge = new DodgeInput(cfg.dodge, 260, C.crouch); let fire = false, ads = false, sprintOn = false, fovK = 1, recoil = 0; const pads = new PadReader(cfg.pad); let padOn = false, padSprint = false, padTurn = { x: 0, y: 0 };
const held = () => document.pointerLockElement === $('cv');
let free = false;   // sin bloqueo de puntero (navegador que lo deniega): se apunta arrastrando
function turn(dx: number, dy: number, k = 1) { const s = cfg.sens * .00075 * k * (ads ? cfg.ads / fovK : 1); look.yaw = Math.atan2(Math.sin(look.yaw - dx * s), Math.cos(look.yaw - dx * s)); look.pitch = Math.max(-1.35, Math.min(1.35, look.pitch - dy * s * (cfg.invertY ? -1 : 1))); }
addEventListener('mousemove', e => { if (playing && (held() || free)) turn(e.movementX, e.movementY); });
addEventListener('mousedown', e => { if (!playing) return; if (e.button === 1 || e.button > 2) { e.preventDefault(); const c = 'Mouse' + e.button; keys.add(c); once.add(c); dodge.keyDown(c, performance.now()); } if (e.button === 0) { fire = true; once.add('fire'); } if (e.button === 2) ads = cfg.aimToggle ? !ads : true; });
addEventListener('mouseup', e => { keys.delete('Mouse' + e.button); if (e.button === 0) fire = false; if (e.button === 2 && !cfg.aimToggle) ads = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { if (playing) swap(e.deltaY > 0 ? 1 : -1); }, { passive: true });
addEventListener('keydown', e => {
  if (e.code === C.score && !panel.classList.contains('on')) { e.preventDefault(); $('board').hidden = false; }
  if (e.code === 'Escape' && !e.repeat) { if (playing) pause(); return; }
  if (!playing) return; if (e.ctrlKey || e.altKey || ['Space', 'Tab', 'AltLeft', 'ControlLeft', 'ControlRight'].includes(e.code)) e.preventDefault(); if (e.repeat) return;
  keys.add(e.code); once.add(e.code); dodge.keyDown(e.code, performance.now()); device(false); if (train) { if (e.code === 'KeyB') { trainUi!.show(); return; } if (e.code === 'KeyN') { trainUi!.next(); toast(`Ejercicio: ${$('trName').textContent}`); } }
  if (e.code === 'KeyQ') swap(1); if (e.code === C.walk) sprintOn = !sprintOn; if (e.code === C.inspect) vm?.inspect();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === C.score) $('board').hidden = true; });
const release = () => { keys.clear(); once.clear(); fire = false; ads = false; $('board').hidden = true; };
addEventListener('blur', () => { release(); if (playing) pause(); });
document.addEventListener('pointerlockchange', () => { if (!held() && playing && !free) pause(); });
onPauseChange(p => { if (p && playing) pause(); });
let want = -1; const swap = (d: number) => { const n = sim.me.guns.length; want = ((want < 0 ? sim.me.cur : want) + d + n) % n; };
const lobbyPad = () => { try { return (parent as any).__wsrPlatform?.input; } catch { return null; } };
/** Cambia las teclas que se enseñan según lo último que has tocado. */
function device(gamepad: boolean) { if (padOn === gamepad) return; padOn = gamepad; memo.clear(); document.documentElement.dataset.input = gamepad ? 'gamepad' : 'keyboard'; hudKeys(); }
/** Mando: sticks con zona muerta y curva, botones de Ajustes, y ayuda que frena el giro al pasar la mira sobre un rival. */
function gamepad(inp: ReturnType<typeof noInput>, dt: number) {
  const g = pads.read(); if (!g.active && !padOn) return; if (g.active) device(true); const P = cfg.pad;
  if (g.move.x || g.move.y) { inp.mx = g.move.x; inp.mz = g.move.y; } else padSprint = false;
  if (g.hit('sprint')) padSprint = cfg.sprint === 'Alternar' ? !padSprint : true; if (g.move.y < .35) padSprint = false; inp.sprint ||= padSprint;
  // el giro acelera un poco al mantener el stick a fondo y frena en seco al soltarlo
  const full = Math.hypot(g.look.x, g.look.y) > .93, k = (r: number) => 1 - Math.exp(-dt * r); padTurn.x += ((full ? 1.45 : 1) - padTurn.x) * k(full ? 3 : 20); const slow = (P.assist && $('cross').classList.contains('foe') ? .52 : 1) * (ads ? P.ads / Math.max(1, fovK * .8) : 1);
  look.yaw = Math.atan2(Math.sin(look.yaw - g.look.x * 3.5 * P.sensX * padTurn.x * slow * dt), Math.cos(look.yaw - g.look.x * 3.5 * P.sensX * padTurn.x * slow * dt)); look.pitch = Math.max(-1.35, Math.min(1.35, look.pitch - g.look.y * 2.9 * P.sensY * slow * dt * (P.invertY ? -1 : 1)));
  inp.fire ||= g.held('fire'); inp.firePressed ||= g.hit('fire'); if (padOn) { if (cfg.aimToggle) { if (g.hit('ads')) ads = !ads; } else if (g.active || ads) ads = g.held('ads'); } inp.ads = ads; inp.jump ||= g.hit('jump'); if (g.hit('crouch')) dodge.pad(); inp.slide ||= g.hit('slide'); inp.reload ||= g.hit('reload'); inp.heal ||= g.hit('heal'); inp.grenade ||= g.hit('grenade'); inp.mark ||= g.hit('ping'); inp.use ||= g.held('use');
  if (g.hit('swap')) swap(1); if (g.hit('melee') && slotGun[2] >= 0) want = sim.me.cur === slotGun[2] ? Math.max(0, slotGun[0]) : slotGun[2]; if (g.hit('inspect')) vm?.inspect(); if (g.hit('score')) { if (trainUi) { trainUi.show(); return; } $('board').hidden = !$('board').hidden; } if (g.hit('pause')) pause();
}
function read(dt: number) {
  const i = noInput(), k = (c: string) => (keys.has(c) ? 1 : 0); i.mx = k(C.right) - k(C.left); i.mz = k(C.forward) - k(C.back); i.sprint = cfg.sprint === 'Alternar' ? sprintOn : keys.has(C.walk); i.jump = once.has(C.jump); i.slide = once.has(C.slide);
  i.fire = fire; i.firePressed = once.has('fire'); i.ads = ads; i.reload = once.has(C.reload); i.grenade = once.has(C.grenade) || once.has('Digit4'); i.heal = once.has('KeyH') || once.has('Digit5'); i.mark = once.has(C.ping); i.use = keys.has(C.use);
  [C.primary, C.secondary, C.melee].forEach((c, n) => { if (once.has(c) && slotGun[n] >= 0) want = slotGun[n]; }); gamepad(i, dt); i.slot = want; want = -1; once.clear();
  const d = dodge.consume(); i.dodge = d.dodge; if (d.local) { const s = Math.sin(look.yaw), c = Math.cos(look.yaw); i.dodgeDir = { x: -d.local.x * c + d.local.z * s, z: d.local.x * s + d.local.z * c }; }
  i.yaw = look.yaw; i.pitch = Math.max(-1.35, Math.min(1.35, look.pitch + recoil)); return i;
}

/* ---------------- eventos de la simulación ---------------- */
let healT = -1; const lastShot = new Map<number, number>();
/** Cara de la caja en la que ha dado la bala: la que está más cerca siguiendo cada eje. */
function normalAt(p: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }) {
  const o = { x: p.x - d.x * .06, y: p.y - d.y * .06, z: p.z - d.z * .06 }, t = [sim.phys.ray(o.x, o.y, o.z, Math.sign(d.x) || 1, 0, 0, .3), sim.phys.ray(o.x, o.y, o.z, 0, Math.sign(d.y) || -1, 0, .3), sim.phys.ray(o.x, o.y, o.z, 0, 0, Math.sign(d.z) || 1, .3)], k = t.indexOf(Math.min(...t));
  return k === 0 ? { x: -Math.sign(d.x) || 1, y: 0, z: 0 } : k === 1 ? { x: 0, y: -Math.sign(d.y) || 1, z: 0 } : { x: 0, y: 0, z: -Math.sign(d.z) || 1 };
}
const onTarget = (p: { x: number; z: number }) => !!train?.targets.some(t => Math.abs(p.z - t.z) < .06 && Math.abs(p.x - t.x) < t.w);
/** Distancia de la trayectoria a tu cabeza. */
function passes(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) { const c = cam.position, x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, l = x * x + y * y + z * z || 1, k = Math.max(0, Math.min(1, ((c.x - a.x) * x + (c.y - a.y) * y + (c.z - a.z) * z) / l)); return Math.hypot(a.x + x * k - c.x, a.y + y * k - c.y, a.z + z * k - c.z); }
/** Expulsa el casquillo hacia la derecha. */
function eject(delay: number) { if (sim.gun(sim.me).c.cat === 'explosivo') return; sfx.casing(delay + .36); if (!(fx instanceof BevyEffects) || !vm) return; const f = fx, go = () => { if (!vm?.shown) return; const s = Math.sin(look.yaw), c = Math.cos(look.yaw), r = 1.7 + Math.random() * .9; f.casing(vm.portAt(cam), { x: -c * r + sim.me.vx + s * -.3, y: 1.7 + Math.random(), z: s * r + sim.me.vz + c * -.3 }, sim.me.y); }; if (delay) setTimeout(go, delay * 1000); else go(); }
/** Sacudida de cámara: explosiones cercanas y golpes recibidos. */
let shake = 0, shakeT = 0, hitLean = 0; function jolt(k: number, by = -1) { shake = Math.min(1.6, shake + k * calm); const b = sim.actors[by]; if (b && b !== sim.me) hitLean += Math.sin(look.yaw - Math.atan2(b.x - sim.me.x, b.z - sim.me.z)) * .035 * calm; }
let shotT = -1; const slotGun = [-1, -1, -1];
const css = (a: Actor) => (a === sim.me || !sim.enemies(sim.me, a) ? 'al' : 'en'), HOW: Record<string, string> = { rifle: 'fusil', subfusil: 'subfusil', escopeta: 'escopeta', franco: 'francotirador', pistola: 'pistola', melee: 'cuerpo a cuerpo', secreta: 'cuerpo a cuerpo', explosivo: 'explosivo' };
function on(e: SimEvent) {
  const A = 'id' in e ? sim.actors[e.id] : null, far = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - cam.position.x, p.y - cam.position.y, p.z - cam.position.z);
  switch (e.t) {
    case 'shot': {
      const mine = A === sim.me, a = { x: e.from.x - Math.cos(A!.yaw) * .22 + Math.sin(A!.yaw) * .55, y: e.from.y - .16, z: e.from.z + Math.sin(A!.yaw) * .22 + Math.cos(A!.yaw) * .55 }, d = far(e.from), gc = sim.gun(A!).c; if (mine && vm) Object.assign(a, vm.muzzleAt(cam));
      fx.tracer(a, e.to, mine ? 0xfff0b0 : sim.enemies(sim.me, A!) ? 0xff9a7a : 0x9fe4ff); const first = mine ? shotT !== sim.time : lastShot.get(e.id) !== sim.time; lastShot.set(e.id, sim.time);
      const L = Math.hypot(e.to.x - a.x, e.to.y - a.y, e.to.z - a.z) || 1, dir = { x: (e.to.x - a.x) / L, y: (e.to.y - a.y) / L, z: (e.to.z - a.z) / L };
      if (fx instanceof BevyEffects) { if (L < 120) fx.impact(e.to, e.hit ? { x: -dir.x, y: -dir.y, z: -dir.z } : normalAt(e.to, dir), e.hit, !e.hit && !onTarget(e.to)); if (first) fx.muzzle(a, dir, e.cat === 'escopeta' || e.cat === 'franco' || e.cat === 'explosivo' ? 1.5 : gc.quiet ? .3 : 1, mine && !!vm); }
      else { if (!mine || !vm) fx.sparks(a, 0xffd27a, 2, 1.2, .05); fx.sparks(e.to, e.hit ? 0xff5050 : 0xffd9a0, e.hit ? 5 : 3, 2); }
      if (first) sfx.shot(e.cat, e.from, mine, gc.quiet); if (!e.hit && far(e.to) < 26) sfx.impact(e.to); if (!mine && sim.enemies(sim.me, A!) && passes(e.from, e.to) < 1.6 && d > 4) sfx.whiz({ x: cam.position.x - dir.x, y: cam.position.y, z: cam.position.z - dir.z });
      if (mine) { const heavy = e.cat === 'franco' || e.cat === 'escopeta' || e.cat === 'explosivo'; me.shot(false); if (heavy ? shotT !== sim.time : true) { vm?.shot(false, heavy); const manual = e.cat === 'escopeta' || e.cat === 'franco'; if (manual) { vm?.action(gc.interval * .92); sfx.action(e.cat, gc.interval * .3); } eject(manual ? gc.interval * .42 : 0); pads.rumble(heavy ? .9 : .32, heavy ? .7 : .45, heavy ? 170 : 55); } shotT = sim.time; recoil = Math.min(.08, recoil + (heavy ? (e.cat === 'escopeta' ? .012 : .04) : .009) * gc.kick); } else bots.get(e.id)?.shot(); break;
    }
    case 'melee': if (A === sim.me) { me.shot(true); vm?.shot(true, false); sfx.swing(); } else bots.get(e.id)?.shot(); break;
    case 'damage': if (e.by === sim.me.id && A !== sim.me) { mark(false); sfx.hit(e.head); if (sim.gun(sim.me).c.melee) sfx.stab(); damage(A!, e.dmg, e.head); } if (A === sim.me) { sfx.hurt(); pads.rumble(.6, .3, 130); jolt(.35, e.by); hurtK = Math.min(.9, hurtK + .25); const b = sim.actors[e.by]; if (b !== A) direction(b); } break;
    case 'kill': {
      const K0 = sim.actors[e.by]; feed(K0, A!, e.head, HOW[e.how] ?? e.how); if (e.by === sim.me.id && A !== sim.me) { mark(true); sfx.kill(); }
      // el efecto de muerte es de quien elimina: sale el tuyo en los enemigos que derribas; tú y los tuyos caéis sin efecto
      const foe = sim.enemies(sim.me, A!) && A !== sim.me, d = foe ? (K0 === sim.me && DEATH_FX_BY[LM.getLoadout().deathFx]) || DEATH_FX_BY.dx_voxel : null; if (!d) { if (A === sim.me) me.fall(); else bots.get(e.id)?.fall(); }
      else { if (deaths.length > 3) deaths.shift()!.dispose(); const x = new DeathFx(d, new THREE.Vector3(A!.x, A!.y, A!.z), 1.8); x.group.children.filter(o => (o as THREE.Light).isLight).forEach(o => o.removeFromParent()); scene.add(x.group); deaths.push(x); }
      if (A === sim.me) { $('dBy').textContent = K0 === A ? 'ti mismo' : `${K0.name} · ${HOW[e.how] ?? e.how}`; $('dead').hidden = false; ads = false; } break;
    }
    case 'boom': if (e.kind === 'Humo') fx.ball(e.at, 4, 0xaeb7c2, 10, true); else { fx.ball(e.at, bevy ? Math.min(4.4, e.r * .7) : e.r * .7, e.kind === 'Flash' ? 0xffffff : GRENADE_GLOW[e.kind] ?? 0xff8a30, .45); if (!bevy) fx.sparks(e.at, e.kind === 'Plasma' || e.kind === 'Flash' ? GRENADE_GLOW[e.kind] : 0xffb060, 22, 5, .09); } { sfx.boom(e.kind, e.at); const d = far(e.at); if (e.kind !== 'Humo' && d < 28) { jolt((1 - d / 28) * 1.6); pads.rumble(1 - d / 28, .6, 260); } } break;
    case 'throw': if (A === sim.me) { vm?.throwing(); sfx.pin(); } break;
    case 'roll': case 'slide': if (A === sim.me) { sfx.move(e.t); if (e.t !== 'slide') ads = false; } break;
    case 'land': if (A === sim.me) { dipV -= Math.min(2.6, e.v * .3); sfx.land(e.v); pads.rumble(Math.min(.7, e.v * .06), 0, 90); } break;
    case 'spawn': if (A === sim.me) { look.yaw = A.yaw; look.pitch = 0; $('dead').hidden = true; } break;
    case 'zone': { const good = e.side === sim.me.side; toast(good ? 'Tu equipo controla la zona' : 'El enemigo controla la zona'); sfx.chime(good); break; }
    case 'reload': break;   // suena por fases en frame()
    case 'heal': if (A !== sim.me) { toast(`+${e.amount} de salud a ${A!.name}`); sfx.healOther(); } if (healT !== sim.time) { healT = sim.time; vm?.healing(); sfx.heal(); } break;
    case 'target': { sfx.target(e.points === 10); mark(e.points === 10); v.set(e.at.x, e.at.y + .35, e.at.z).project(cam); if (v.z < 1) trainUi?.hit(e.points, e.dist, (v.x * .5 + .5) * 100 + 1.4, (-v.y * .5 + .5) * 100 - 3); break; }
    case 'drill': if (e.done && trainUi) { const r = trainUi.finish(); toast(`Reto terminado: ${r.points} puntos${r.record ? ' · ¡nuevo récord!' : ''}`); sfx.end(true); } break;
    case 'info': toast(e.msg); if (e.msg.startsWith('Sin munición')) sfx.dry(); break;
    case 'core': toast(`Núcleo recogido ${e.n}/3`); sfx.chime(true); break;
    case 'planted': toast('Carga colocada: aléjate'); sfx.chime(true); break;
    case 'end': finish(); break;
  }
}

/* ---------------- HUD ---------------- */
let hurtK = 0, hitK = 0, tt = 0;
function toast(m: string) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = window.setTimeout(() => t.classList.remove('on'), 1900); }
function mark(kill: boolean) { if (!cfg.hitmarker) return; hitK = kill ? 1.5 : 1; $('hitm').classList.toggle('kill', kill); }
/** Número de daño sobre el enemigo. Los perdigones del mismo disparo se suman. */
const dmgEl = new Map<number, { el: HTMLElement; n: number; at: number }>();
function damage(b: Actor, n: number, head: boolean) {
  if (!cfg.dmgNumbers) return; const old = dmgEl.get(b.id), now = performance.now(); if (old && now - old.at < 90) { old.n += n; old.el.textContent = String(old.n); return; }
  v.set(b.x, b.y + 1.75, b.z).project(cam); if (v.z > 1) return; const el = document.createElement('b'); el.className = 'dmg' + (head ? ' h' : ''); el.textContent = String(n); el.style.left = (v.x * .5 + .5) * 100 + (Math.random() * 3 - .5) + '%'; el.style.top = (-v.y * .5 + .5) * 100 + '%'; $('labels').append(el); dmgEl.set(b.id, { el, n, at: now }); setTimeout(() => el.remove(), 800);
}
function direction(b: Actor) { const i = document.createElement('i'), a = Math.atan2(b.x - sim.me.x, b.z - sim.me.z); i.style.setProperty('--a', (look.yaw - a) * 180 / Math.PI + 'deg'); $('dirs').append(i); setTimeout(() => i.remove(), 1100); }
/** Aviso de baja: quién, con qué y a quién. En «Libre» cada rival es un escuadrón de uno. */
function feed(a: Actor, b: Actor, head: boolean, how: string) {
  const li = document.createElement('li'), s = (x: Actor) => { const n = document.createElement('span'); n.className = css(x); n.textContent = x.name; return n; }, c = sim.gun(a).c, box = document.createElement('div'), top = document.createElement('b'), sub = document.createElement('small'), pic = document.createElement('template'), gun = HOW[c.cat] === how;
  pic.innerHTML = flatIcon(gun ? weaponOutline(c.id, a === sim.me ? modsOf(c.id) : null) : grenadeIcon(a === sim.me ? LM.weapons.g : 'Frag')); if (!gun) pic.content.firstElementChild!.classList.add('nd'); top.append(...(a === b ? [pic.content, s(b)] : [s(a), pic.content, s(b)]));
  const wiped = sim.ffa || !sim.actors.some(x => x.side === b.side && x.alive); sub.textContent = (a === b ? 'SELF ELIMINATED' : wiped ? 'SQUAD ELIMINATED' : 'ELIMINATED') + (head ? ' · HEADSHOT' : '');
  if (a === sim.me || b === sim.me) li.className = 'me'; box.append(top, sub); li.innerHTML = ICON.skull; li.append(box); $('feed').prepend(li); li.insertAdjacentHTML('afterbegin', killFrame(Math.round(253 * li.offsetWidth / Math.max(1, li.offsetHeight))));
  while ($('feed').children.length > 6) $('feed').lastElementChild!.remove(); setTimeout(() => li.remove(), 6000);
}
/* radar: el plano se dibuja por plantas, según la altura a la que pisas */
const RW = 560, floors = new Map<number, HTMLCanvasElement>(); let mapS = 1, floor = 0, glass: HTMLCanvasElement, coneG: CanvasGradient | null = null;
const plan = (n: number) => { let c = floors.get(n); if (!c) floors.set(n, c = mapLayer(data.colliders, mapS, n * 1.5)); return c; };
function minimap() { mapS = 1500 / Math.max(...data.size_xz); glass = radarGlass(RW); floor = Math.round(sim.me.y / 1.5); plan(floor); }
function drawMap() {
  if (radarOff) { $('radar').hidden = true; return; }   // sala sin radar
  // centrado en ti; con «minimapa rotativo» lo que tienes delante queda arriba y giran las letras
  const m = sim.me, g = ($('map') as HTMLCanvasElement).getContext('2d')!, H = RW / 2, s = H * .85 / (62 - cfg.mapZoom * .44), rot = cfg.mapRotate, sn = rot ? Math.sin(look.yaw) : 0, cs = rot ? -Math.cos(look.yaw) : 1, k = s / mapS;
  if (m.grounded && Math.abs(m.y / 1.5 - floor) > .65) floor = Math.round(m.y / 1.5);
  type Dot = [number, number, boolean];
  /** Metros del mundo → punto del radar y si cae fuera; `edge`: margen al que se queda pegado en ese caso. */
  const at = (x: number, z: number, edge = 0): Dot => { const dx = (x - m.x) * s, dz = (z - m.z) * s; let X = dx * cs + dz * sn, Y = -dx * sn + dz * cs; const q = Math.max(Math.abs(X), Math.abs(Y)); if (edge && q > H - edge) { X *= (H - edge) / q; Y *= (H - edge) / q; } return [X, Y, q > H - 12]; };
  const put = (p: Dot, f: () => void) => { g.save(); g.translate(p[0], p[1]); f(); g.restore(); }, ringAt = (r: number) => { g.strokeStyle = 'rgba(178,240,250,.9)'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, r, 0, 7); g.moveTo(r * .82, 0); g.arc(0, 0, r * .82, 0, 7); g.stroke(); };
  const dot = (p: Dot, c: string, r: number) => put(p, () => { g.fillStyle = c; g.globalAlpha = .3; g.beginPath(); g.arc(0, 0, r * 1.9, 0, 7); g.fill(); g.globalAlpha = 1; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); });
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, RW, RW); g.drawImage(glass, 0, 0); g.translate(H, H);
  const face = rot ? 0 : Math.PI - look.yaw; if (!coneG) { coneG = g.createRadialGradient(0, 0, 10, 0, 0, H * .66); coneG.addColorStop(0, 'rgba(110,232,250,.72)'); coneG.addColorStop(1, 'rgba(60,170,190,.3)'); }
  g.save(); g.rotate(face); g.fillStyle = coneG; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, H * .64, -Math.PI / 2 - .75, -Math.PI / 2 + .75); g.fill(); g.restore();
  g.save(); g.transform(cs, -sn, sn, cs, 0, 0); g.translate(-m.x * s, -m.z * s); g.scale(k, k); g.drawImage(plan(floor), -768, -768); g.restore();
  for (const c of sim.cores) if (!c.got) dot(at(c.x, c.z, 14), '#c39bff', 7);
  let near: Actor | null = null, nd = 1e9;
  for (const a of sim.actors) {
    if (!a.alive || a === m) continue;
    if (!sim.enemies(m, a)) { put(at(a.x, a.z, 16), () => { g.rotate((rot ? look.yaw : Math.PI) - a.yaw); arrow(g, '#62dcf6', .62); }); continue; }
    if (a.marked <= 0 && !seen.has(a.id)) continue; const d = Math.hypot(a.x - m.x, a.z - m.z);
    if (sim.ffa && d < nd) { if (near) dot(at(near.x, near.z), '#ff9d45', 7); nd = d; near = a; } else dot(at(a.x, a.z), '#ff9d45', 7);
  }
  if (!sim.ffa) {
    const p = at(sim.zone.x, sim.zone.z, 40); if (!p[2]) put(p, () => ringAt(ZONE_R * s)); if (sim.charge.state !== 'wait') dot(at(sim.charge.x, sim.charge.z, 14), '#ffd35c', 7);
    put([p[0], p[1] + 16, false], () => pin(g, sim.zone.contested ? '#ffd35c' : sim.zone.owner === m.side ? '#5fe6ff' : '#ff9d45', .92));
  } else if (near) { const p = at(near.x, near.z); put(p, () => ringAt(46)); put([p[0], p[1] + 16, false], () => pin(g, '#ff9d45', .92)); }
  g.save(); g.rotate(face); arrow(g, '#f4feff', 1); g.restore();
  g.save(); g.font = '600 25px Barlow'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e8fbff'; g.shadowColor = '#04141d'; g.shadowBlur = 7;
  for (const [t, x, y] of [['N', 0, -1], ['S', 0, 1], ['E', 1, 0], ['W', -1, 0]] as const) g.fillText(t, (x * cs + y * sn) * H * .905, (-x * sn + y * cs) * H * .905 + 1); g.restore();
}
/** Si un texto no cabe en su hueco del SVG, se reduce hasta entrar. */
const ruler = document.createElement('canvas').getContext('2d')!;
function fit(id: string, weight: number, size: number, max: number) { const e = $(id); ruler.font = `${weight} ${size}px Oxanium`; e.style.fontSize = Math.min(size, size * max / Math.max(1, ruler.measureText(e.textContent ?? '').width)).toFixed(1) + 'px'; }
/** Mezcla del azul al verde de la fila de salud. */
const tint = (i: number) => { const a = [70, 165, 238], b = [66, 214, 222], c = [125, 240, 188], k = i / 13 * 2, p = k < 1 ? a : b, q = k < 1 ? b : c; return `rgb(${p.map((v, j) => Math.round(v + (q[j] - v) * (k < 1 ? k : k - 1)))})`; };
let slotName: string[] = [];
function hudStatic() {
  $('defs').innerHTML = HUD_DEFS; $('tA').textContent = (sim.ffa ? String(LM.name) : 'ALFA').toUpperCase(); $('tB').textContent = sim.ffa ? 'MEJOR RIVAL' : 'BRAVO'; fit('tA', 600, 35, 335); $('goal').textContent = `META: ${sim.target}`; $('zone').hidden = sim.ffa; sim.me.guns.forEach((g, i) => { slotGun[g.c.cat === 'pistola' ? 1 : g.c.melee ? 2 : 0] = i; });
  const keyOf = [C.primary, C.secondary, C.melee, 'Digit4', 'Digit5'], gunAt = (i: number) => (slotGun[i] < 0 ? '' : sim.me.guns[slotGun[i]].c.id), draw = (id: string) => weaponIcon(weaponOutline(id, modsOf(id)));
  slotName = keyOf.map((_, i) => (i === 3 ? NADE_NAME[LM.weapons.g] ?? LM.weapons.g : i === 4 ? 'Medkit' : gunAt(i) ? weaponName(gunAt(i)) : '—'));
  $('slots').innerHTML = keyOf.map((k, i) => `<div class="slot">${ICON.slot}<div class="pic">${i === 3 ? grenadeIcon(LM.weapons.g) : i === 4 ? ICON.med : gunAt(i) ? draw(gunAt(i)) : ''}</div><kbd>${nice(k)}</kbd><em></em></div>`).join(''); if (gunAt(2)) $('blade').innerHTML = draw(gunAt(2));
  const row = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join(''), round = (x: number, y: number, k = '') => `<use href="#round" transform="translate(${x} ${y})${k}"/>`;
  $('bA').innerHTML = row(9, i => `<path d="M${710 - i * 42} 198h32l14 30h-32z"/>`); $('bB').innerHTML = row(9, i => `<path d="M${1078 + i * 42} 198h32l-14 30h-32z"/>`);
  $('mags').innerHTML = row(3, i => round(647 + i * 72, 262)); $('belts').innerHTML = row(4, i => round(1034 + i * 70, 262)); $('ticks').innerHTML = row(18, i => round(259 + i * 34.2, 592, ' scale(.53 .66)'));
  for (const [id, y, k] of [['hpB', 262, 1], ['shB', 387, .42]] as const) $(id).innerHTML = row(14, i => { const x = (260 + i * 74.6).toFixed(1); return `<g transform="translate(${x} ${y})"><rect class="t" width="63" height="67" rx="3" style="fill:${tint(i * k)}"/><path class="d" d="M2 36h59v29H2z"/><path class="h" d="M3 3h57v4H3z"/></g>`; });
  const x = cfg.cross, cr = $('cross'), set = (k: string, v: string) => cr.style.setProperty(k, v); set('--cross', x.color); set('--l', x.length + 4 + 'px'); set('--t', x.thick + 'px'); set('--o', String(x.opacity)); cr.className = 'st-' + x.style + (x.outline ? ' ol' : '') + (x.dot || x.style === 'punto' ? ' dt' : '');
  $('hud').style.setProperty('--ho', String(cfg.hudOpacity)); $('hud').style.setProperty('--hs', String(cfg.hudScale));
}
/** Enciende las primeras `k`·n piezas de una fila. */
const blocks = (id: string, k: number) => { const l = $(id).children, n = Math.ceil(Math.max(0, Math.min(1, k)) * l.length - 1e-6), key = String(n); if (memo.get(id) === key) return; memo.set(id, key); [...l].forEach((e, i) => e.classList.toggle('x', i >= n)); };
/** Fuerza de un bando: la salud que le queda respecto a tener a todos en pie. En «Libre», la tuya y la del rival que va primero. */
const vigor = (foe: boolean) => { const l = sim.ffa ? (foe ? sim.ranking().filter(a => a !== sim.me).slice(0, 1) : [sim.me]) : sim.actors.filter(a => sim.enemies(sim.me, a) === foe); return l.reduce((t, a) => t + (a.alive ? a.hp : 0), 0) / Math.max(1, l.length * 100); };
const memo = new Map<string, string>(); const set = (id: string, v: string) => { if (memo.get(id) !== v) { memo.set(id, v); $(id).textContent = v; } };
const attr = (id: string, k: string, v: string) => { if (memo.get(id + k) !== v) { memo.set(id + k, v); $(id).setAttribute(k, v); } };
const scale = (id: string, v: number) => { ($(id) as HTMLElement).style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`; };
function hud(dt: number) {
  trainUi?.update();
  const m = sim.me, g = sim.gun(m), z = sim.zone, t = Math.max(0, Math.ceil(sim.time)); set('sA', String(sim.score[0])); set('sB', String(sim.score[1])); for (const [i, id] of ['sA', 'sB'].entries()) $(id).classList.toggle('w3', sim.score[i] > 99); blocks('bA', vigor(false)); blocks('bB', vigor(true)); attr('aimB', 'stroke-dasharray', `${Math.min(1, sim.score[0] / sim.target)} 2`); set('clock', `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
  const c = ['#66e1ff', '#ff6b62']; $('zone').style.setProperty('--z', z.contested ? '#f5c542' : c[z.owner] ?? '#c9d6ea'); $('zone').style.setProperty('--p', c[z.by] ?? '#fff'); set('zTxt', z.contested ? 'EN DISPUTA' : z.owner < 0 ? 'NEUTRAL' : z.owner === m.side ? 'ES TUYA' : 'ENEMIGA'); ($('zArc') as unknown as SVGElement).style.strokeDashoffset = String(125.7 * (1 - z.prog));
  set('hp', String(Math.ceil(m.hp))); blocks('hpB', m.hp / 100); $('hpB').classList.toggle('low', m.hp < 35); set('sh', String(Math.round(m.armor))); blocks('shB', m.armor / ARMOR_MAX); attr('enB', 'transform', `translate(${Math.round(1048 * (m.energy / 100 - 1)) + 250} 0)`); $('enB').classList.toggle('low', m.tired);
  const rel = m.reloading > 0 ? 1 - m.reloading / g.c.reload : -1, c0 = g.c.mag || 1, full = g.reserve / Math.max(1, g.c.reserve), title = rel >= 0 ? 'RECARGANDO' : weaponName(g.c.id).toUpperCase(); if (memo.get('wName') !== title) { set('wName', title); fit('wName', 600, 56, 480); }
  $('arm').classList.toggle('rel', rel >= 0); $('arm').classList.toggle('melee', !g.c.mag); $('arm').classList.toggle('dry', g.c.mag > 0 && g.ammo <= g.c.mag * .2);
  set('ammo', String(g.ammo)); set('mag', '/ ' + g.c.mag); set('tot', String(g.reserve)); set('resM', '/' + g.c.reserve); $('tot').parentElement!.classList.toggle('w3', g.reserve > 99); $('ammo').classList.toggle('w3', g.ammo > 99);
  // cargadores de repuesto (hasta 3), reserva en cuartos y en batería, y cargador puesto (o avance de la recarga)
  blocks('mags', Math.min(3, g.reserve / c0) / 3); blocks('belts', full); attr('resB', 'width', String(Math.round(258 * Math.min(1, full)))); $('resB').classList.toggle('low', full <= .25); blocks('ticks', rel >= 0 ? rel : g.ammo / c0); $('heat').classList.toggle('hot', recoil > .004);
  [...$('slots').children].forEach((s, i) => { const gi = i < 3 ? slotGun[i] : -1, n = i === 3 && m.grenades ? `${slotName[3]} x${m.grenades}` : i === 4 && sim.medkit > 0 ? Math.ceil(Math.min(MEDKIT_CD, sim.medkit)) + ' s' : slotName[i]; s.classList.toggle('on', gi >= 0 && gi === m.cur); s.classList.toggle('off', i < 3 ? gi < 0 : i === 3 ? !m.grenades : sim.medkit > 0); const e = s.lastElementChild!; if (e.textContent !== n) { e.textContent = n; ruler.font = '600 11.2px Barlow'; e.classList.toggle('two', ruler.measureText(n).width > 80); } });
  const mv = (id: string, name: string, key: string, cd = 0) => { const t = !key ? '' : `<kbd>${cd > 0 ? cd.toFixed(1) : key === 'CTRL' ? 'L-CTRL' : key}</kbd>${name}`; if (memo.get(id) !== t) { memo.set(id, t); $(id).innerHTML = t; } $(id).classList.toggle('off', cd > 0); };
  mv('kRoll', 'RODAR', cfg.dodge === 'off' ? '' : cfg.dodge === 'double' && !padOn ? 'DOBLE TOQUE' : keyFor('crouch'), m.p?.cooldown); mv('kSlide', 'DESLIZAR', keyFor('slide'), m.p?.cdSlide);
  ring2(rel);
  hurtK = Math.max(0, hurtK - dt * 1.4); $('hurt').style.opacity = String(Math.max(hurtK, m.alive && m.hp < 30 ? .35 : 0)); hitK = Math.max(0, hitK - dt * 5); $('hitm').style.opacity = String(Math.min(1, hitK));
  if (!m.alive) set('dT', `Vuelves en ${Math.max(1, Math.ceil(m.respawn))}…`);
  const ch = sim.charge, near = !sim.ffa && m.alive && Math.hypot(m.x - ch.x, m.z - ch.z) < 2 && Math.abs(m.y - ch.y) < 1.5 && (ch.state === 'idle' || ch.state === 'planting'); $('use').hidden = !near; if (near) { set('useT', ch.state === 'planting' ? 'Colocando la carga…' : 'Mantén para colocar la carga'); scale('useB', ch.t / 3); }
  $('brk').toggleAttribute('hidden', ads || !m.alive || g.c.melee); const scoped = ads && m.alive && g.c.zoom > 3; $('scope').hidden = !scoped; $('cross').hidden = scoped || !m.alive; const sp = ads ? g.c.adsSpread : g.c.spread * (1 + Math.min(1, Math.hypot(m.vx, m.vz) / 6) * .5); $('cross').style.setProperty('--g', cfg.cross.gap + Math.min(60, Math.tan(sp) / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * innerHeight / 2) + 'px');
  if (!$('board').hidden) board();
}
/** Círculo pequeño alrededor de la mira que se llena al recargar (Ajustes › Mira e interfaz). */
let relOn = false; function ring2(u: number) { if (!cfg.reloadRing) return; const on = u >= 0 && sim.me.alive, r = $('reload'); if (on) attr('reloadA', 'stroke-dasharray', `${Math.min(1, u).toFixed(3)} 2`); if (on === relOn) return; r.classList.toggle('on', on); if (!on && sim.me.alive && sim.gun(sim.me).ammo > 0) { attr('reloadA', 'stroke-dasharray', '1 2'); r.classList.add('ok'); setTimeout(() => r.classList.remove('ok'), 300); } relOn = on; }
const keyFor = (k: 'crouch' | 'slide') => (padOn ? pads.name(k) : nice(C[k]));
/** Rótulos de las ranuras: teclas o botones del mando. */
function hudKeys() { const l = [...document.querySelectorAll<HTMLElement>('.slot kbd')], t = padOn ? [pads.name('swap'), pads.name('swap'), pads.name('melee'), pads.name('grenade'), pads.name('heal')] : [C.primary, C.secondary, C.melee, C.grenade, 'KeyH'].map(nice); l.forEach((e, i) => { e.textContent = t[i]; }); const u = document.querySelector('#use kbd'); if (u) u.textContent = padOn ? pads.name('use') : nice(C.use); }
function board() {
  const table = (l: Actor[], title: string) => { const t = document.createElement('table'); t.createCaption().textContent = title; const row = (v: (string | number)[], tag: 'th' | 'td', cls = '') => { const r = t.insertRow(); r.className = cls; for (const x of v) { const c = document.createElement(tag); c.textContent = String(x); r.append(c); } }; row(['JUGADOR', 'BAJAS', 'MUERTES', 'DAÑO', 'ZONA'], 'th'); for (const a of l) row([a.name, a.kills, a.deaths, Math.round(a.dmg), Math.round(a.zone) + ' s'], 'td', (a === sim.me ? 'me' : '') + (a.alive ? '' : ' dead')); return t; };
  $('board').replaceChildren(...(sim.ffa ? [table(sim.ranking(), 'TODOS CONTRA TODOS')] : [table(sim.ranking(0), `ALFA · ${sim.score[0]}`), table(sim.ranking(1), `BRAVO · ${sim.score[1]}`)]));
}
/* nombres de aliados (siempre) y de enemigos (sólo a la vista o marcados), y puntos de interés */
const v = new THREE.Vector3(), seen = new Set<number>(); let seenT = 0;
function label(id: number, cls: string, x: number, y: number, z: number, text: string, hp = -1) {
  let e = labels.get(id); if (!e) { e = document.createElement('div'); e.append(document.createElement('span')); if (hp >= 0) { const b = document.createElement('i'); b.className = 'hpb'; b.append(document.createElement('u')); e.append(b); } labels.set(id, e); $('labels').append(e); }
  v.set(x, y, z).project(cam); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { e.style.display = 'none'; return; }
  e.style.display = ''; e.className = cls; e.style.opacity = id < 0 && Math.abs(v.x) < .09 && Math.abs(v.y) < .12 ? '.25' : '';   // los puntos de interés no tapan la mira
  e.style.transform = `translate(${(v.x * .5 + .5) * innerWidth}px,${(-v.y * .5 + .5) * innerHeight}px) translate(-50%,-100%)`; const s = e.firstElementChild!; if (s.textContent !== text) s.textContent = text; if (hp >= 0) (e.lastElementChild!.firstElementChild as HTMLElement).style.transform = `scaleX(${hp / 100})`;
}
function tags(dt: number) {
  if ((seenT -= dt) <= 0) { seenT = .15; seen.clear(); const p = cam.position; for (const a of sim.actors) if (a.alive && a !== sim.me && sim.enemies(sim.me, a) && Math.hypot(a.x - p.x, a.z - p.z) < 60 && sim.phys.sees(p.x, p.y, p.z, a.x, a.y + 1.5, a.z)) seen.add(a.id); }
  let foe = false;
  for (const a of sim.actors) { if (a === sim.me) continue; const en = sim.enemies(sim.me, a), show = a.alive && (!en || a.marked > 0 || seen.has(a.id)); if (!show) { const e = labels.get(a.id); if (e) e.style.display = 'none'; continue; } label(a.id, (en ? 'en' : 'al') + (a.marked > 0 ? ' mk' : ''), a.x, a.y + 2.05, a.z, (a.marked > 0 ? '◆ ' : '') + a.name, a.hp); if (en && seen.has(a.id)) { v.set(a.x, a.y + 1, a.z).project(cam); if (v.z < 1 && Math.abs(v.x) < .02 && Math.abs(v.y) < .09) foe = true; } }
  $('cross').classList.toggle('foe', foe); if (sim.ffa) return;
  const m = sim.me, d = (p: { x: number; z: number }) => Math.round(Math.hypot(p.x - m.x, p.z - m.z)) + ' m', ch = sim.charge; label(-1, 'pt', sim.zone.x, sim.zone.y + 2.6, sim.zone.z, `ZONA · ${d(sim.zone)}`);
  if (ch.state === 'wait') { const e = labels.get(-2); if (e) e.style.display = 'none'; } else label(-2, 'pt mk', ch.x, ch.y + 1.2, ch.z, ch.state === 'armed' ? `¡EXPLOTA EN ${Math.ceil(ch.t)}!` : `CARGA · ${d(ch)}`);
}

/* ---------------- fotograma ---------------- */
/* La simulación va a 60 pasos por segundo y la pantalla a su ritmo: se dibuja entre el paso anterior y el actual.
   Sin esto, a cualquier otra tasa de cuadros todo avanza a tirones. */
interface Past { x: number; y: number; z: number; yaw: number; pitch: number; mode: string; rollT: number; alive: boolean }
const past: Past[] = [], shown: Actor[] = []; let alpha = 1;
function remember() { for (const a of sim.actors) { const o = (past[a.id] ??= {} as Past); o.x = a.x; o.y = a.y; o.z = a.z; o.yaw = a.yaw; o.pitch = a.pitch; o.mode = a.p?.mode ?? ''; o.rollT = a.p?.rollT ?? 0; o.alive = a.alive; } }
function smooth(a: Actor): Actor {
  const o = past[a.id], s = (shown[a.id] = Object.assign(shown[a.id] ?? {}, a)); if (!o || !o.alive || Math.hypot(a.x - o.x, a.z - o.z) > 2) return s;
  const k = alpha, L = (p: number, q: number) => p + (q - p) * k; s.x = L(o.x, a.x); s.z = L(o.z, a.z); if (!a.grounded || Math.abs(a.y - o.y) > .5) s.y = L(o.y, a.y);
  s.yaw = o.yaw + Math.atan2(Math.sin(a.yaw - o.yaw), Math.cos(a.yaw - o.yaw)) * k; s.pitch = L(o.pitch, a.pitch);
  if (a.p && a.p.mode === o.mode && a.p.rollT >= o.rollT) s.p = { ...a.p, rollT: L(o.rollT, a.p.rollT) }; return s;
}
/* cámara con cuerpo: altura, inclinación y campo de visión siguen al movimiento con muelles, nunca a saltos */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? .25 : 1;
let eyeH: number = BODY.eye, stairs = 0, lastY = NaN, lean = 0, nod = 0, dip = 0, dipV = 0, wide = 0, walk = 0, bobA = 0;
type Act = { mode: 'roll' | 'slide'; k: number; u: number; x: number; z: number } | null;
function feel(m: Actor, dt: number): Act {
  const k = (r: number) => (dt > 0 ? 1 - Math.exp(-dt * r) : 1), p: PState | null = m.p && m.p.mode !== 'ground' ? m.p : null, sn = Math.sin(look.yaw), cs = Math.cos(look.yaw);
  let act: Act = null, eye = m.low ? .75 : BODY.eye, tilt = 0, tip = 0, w = 0;
  if (p) {
    const o = movePose(p), x = -p.rollDx * cs + p.rollDz * sn, z = p.rollDx * sn + p.rollDz * cs, u = p.rollT / DEFAULT_PARAMS[p.mode as 'roll'].duration, arc = Math.sin(Math.PI * u); act = { mode: p.mode as 'roll', k: o.k, u, x, z };
    if (p.mode === 'roll') { eye -= .8 * o.k; tilt = x * .5 * arc; tip = -z * (.62 * Math.sin(Math.PI * Math.min(1, u * 1.35)) - .16 * Math.sin(Math.PI * Math.max(0, (u - .6) / .4))); w = .05 * o.k; }
    else { eye -= (BODY.eye - .75) * o.k; tilt = (.05 + x * .07) * o.k + Math.sin(u * 40) * .003 * o.k; w = .09 * o.k; }
  }
  const v = Math.hypot(m.vx, m.vz), side = -m.vx * cs + m.vz * sn, on = m.grounded && !p;
  if (!Number.isNaN(lastY) && m.grounded) { const d = m.y - lastY; if (Math.abs(d) > .02 && Math.abs(d) < .45) stairs -= d; } lastY = m.y; stairs *= dt > 0 ? Math.exp(-dt * 13) : 0;
  const h = Math.min(dt, 1 / 30); dipV += (-150 * dip - 17 * dipV) * h; dip = Math.max(-.4, dip + dipV * h);
  bobA += ((on ? Math.min(1, v / 6) : 0) * (ads ? .15 : 1) - bobA) * k(8); walk += v * dt * 1.36;
  eyeH += (eye - eyeH) * k(26); lean += ((tilt + (on ? Math.max(-.022, Math.min(.022, side * .0042)) : 0)) * calm - lean) * k(p ? 22 : 9); nod += (tip * calm - nod) * k(24);
  wide += ((w + (on && v > 5 ? .035 : 0)) * calm - wide) * k(9); return act;
}

let orbit = 0, slow = 0, warming = false; const tmp = new THREE.Vector3();
function frame(dt: number) {
  const m = smooth(sim.me), act = feel(m, dt), inFocus = ads && m.alive && m.p?.mode !== 'roll', zoom = inFocus ? sim.gun(m).c.zoom : 1; recoil = Math.max(0, recoil - dt * (.1 + recoil * 5.5));
  const pitch = Math.max(-1.35, Math.min(1.35, look.pitch + recoil));
  if (m.alive) {
    const { pos, dir } = sim.rig({ ...m, p: null, low: false }, look.yaw, pitch, inFocus), low = eyeH - BODY.eye, step = Math.sin(walk * 2) * .017 * bobA * calm, sway = Math.cos(walk) * .012 * bobA * calm;
    cam.position.set(pos.x, pos.y, pos.z); cam.lookAt(tmp.set(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z));
    if (vm) { cam.position.y += low + stairs + dip * .55 + step; cam.translateX(sway); cam.rotateX(nod + dip * .12); cam.rotateZ(-lean); }
    else { cam.position.y += low * SIDE_DROP + stairs + dip * .3; cam.rotateZ(-lean * .35); }
  }
  else { orbit += dt * .5; const r = sim.phys.ray(m.x, m.y + 1.4, m.z, Math.sin(orbit) * .94, .34, Math.cos(orbit) * .94, 5) - .25; cam.position.set(m.x + Math.sin(orbit) * .94 * r, m.y + 1.4 + .34 * r, m.z + Math.cos(orbit) * .94 * r); cam.lookAt(m.x, m.y + 1, m.z); }
  // sacudidas: ruido suave que se apaga solo
  shake *= Math.exp(-dt * 6.5); hitLean *= Math.exp(-dt * 9); shakeT += dt * 31; if (m.alive && (shake > .002 || Math.abs(hitLean) > 1e-4)) { const N = (o: number) => Math.sin(shakeT * 1.13 + o) * .6 + Math.sin(shakeT * 2.31 + o * 2.7) * .4; cam.rotateX(N(1) * shake * .016); cam.rotateY(N(4) * shake * .013); cam.rotateZ(N(7) * shake * .02 + hitLean); }
  fovK += (zoom - fovK) * Math.min(1, dt * 14 || 1); const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) * (1 + wide * (inFocus ? .3 : 1)) / fovK)); if (Math.abs(fov - cam.fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); }
  me.root.visible = warming || !m.alive || !vm && !(inFocus && zoom > 3) && cam.position.distanceTo(tmp.set(m.x, m.y + 1.6, m.z)) > .55; me.update({ ...m, pitch }, sim.gun(m).c.id, dt);
  for (const [id, b] of bots) { const a = smooth(sim.actors[id]); b.root.visible = a.alive || b.falling; if (a.alive) b.update(a, dt); else if (b.falling) b.drop(dt); }
  for (let i = deaths.length; i--;) if (!deaths[i].update(dt)) { deaths[i].dispose(); deaths.splice(i, 1); }
  fx.update(dt); for (const a of sim.areas) if (a.kind === 'fuego' && Math.random() < dt * (bevy ? 60 : 26)) { const w = Math.random() * 6.28, r = Math.sqrt(Math.random()) * a.r * .8, p = { x: a.x + Math.cos(w) * r, y: a.y + .12, z: a.z + Math.sin(w) * r }; if (fx instanceof BevyEffects) fx.flame(p); else fx.sparks(p, 0xff7a20, 2, 1.6, .12); }
  if (train) moveTargets(); hear(m, dt);
  nadeMeshes.forEach((o, i) => { const n = sim.nades[i]; o.visible = !!n; if (n) { o.position.set(n.x, n.y, n.z); const w = Math.min(1, Math.hypot(n.vx, n.vz) / 6) * dt; o.rotation.x += w * 9; o.rotation.z += w * 5; } }); coreMeshes.forEach((o, i) => { o.visible = !sim.cores[i].got; o.rotation.y += dt * 2; });
  const zc = sim.zone.contested ? 0xf5c542 : sim.zone.owner < 0 ? 0xffffff : sim.zone.owner === m.side ? 0x4fd8ff : 0xff5a48; (ring.material as THREE.MeshBasicMaterial).color.set(zc); (beam.material as THREE.MeshBasicMaterial).color.set(zc);
  const ch = sim.charge; bomb.visible = !sim.ffa && ch.state !== 'wait'; (bomb.material as THREE.MeshStandardMaterial).emissiveIntensity = ch.state === 'armed' ? (Math.sin(ch.t * 12) > 0 ? 3 : .2) : .5;
  if (vm) { const g = sim.gun(m).c; vm.update({ ads: inFocus, scoped: !m.alive || (inFocus && zoom > 3 && fovK > 1.6), vx: m.vx, vz: m.vz, yaw: look.yaw, pitch, grounded: m.grounded, vy: m.vy, reload: m.reloading > 0 ? 1 - m.reloading / g.reload : 0, cat: g.cat, act, dip }, g.id, dt); }
  world?.follow(cam.position.x, cam.position.z); cam.updateMatrixWorld(); hud(dt); tags(dt); drawMap(); if (bevy) bevy.render(scene, cam, dt, vm?.shown ? vm : null); else { ctx.render(scene, cam); vm?.draw(); }
}
/** Lo que se oye sin que haya un suceso: pasos, fases de la recarga, latidos con poca vida y la cuenta atrás de la carga. */
const strides = new Map<number, number>(); let gunWas = '', heartT = 0, tick = 99, airWas = false;
function hear(m: Actor, dt: number) {
  if (dt <= 0) return; sfx.listen({ x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: look.yaw }); if (!playing) return; const g = sim.gun(m).c, sp = Math.hypot(m.vx, m.vz);
  sfx.steps(sp * dt, m.alive && m.grounded && (!m.p || m.p.mode === 'ground') && sp > .8, sp > 5); sfx.reload(m.alive && m.reloading > 0 ? 1 - m.reloading / g.reload : -1, g.cat); if (gunWas && gunWas !== g.id && m.alive) sfx.swap(); gunWas = g.id; if (airWas && !m.grounded && m.vy > 4) sfx.jump(); airWas = m.grounded;
  if (m.alive && m.hp < 30 && (heartT -= dt) <= 0) { heartT = .85; sfx.heart(); }
  for (const a of sim.actors) if (a !== sim.me && a.alive && a.grounded) { const d = Math.hypot(a.x - m.x, a.z - m.z); if (d > 22) continue; const s = (strides.get(a.id) ?? 0) + Math.hypot(a.vx, a.vz) * dt; if (s > 1.75) { sfx.step(a, sim.enemies(sim.me, a)); strides.set(a.id, 0); } else strides.set(a.id, s); }
  if (!sim.ffa && sim.charge.state === 'armed') { const t = Math.ceil(sim.charge.t); if (t !== tick) { tick = t; if (t <= 5) sfx.beep(t <= 2); } } else tick = 99;
}
const loop = new GameLoop({ update(dt) { if (!playing) return; tele?.tick(); if (tele?.frozen) { read(dt); return; } remember(); sim.step(dt, read(dt)); const l = sim.events; sim.events = []; for (const e of l) { tele?.event(e); on(e); } }, render(a, dt) { if (!playing && !finished) return; alpha = a; frame(finished ? dt * .3 : dt); slow = playing && loop.fps < 45 ? slow + dt : 0; if (slow > 3) { slow = 0; world?.lower(); } } });
loop.setFpsCap(gfx.fpsCap);

/* ---------------- flujo ---------------- */
function resume() {
  if (finished || !sim) return; sfx.unlock(); const lp = lobbyPad(); if (lp) lp.suspended = true; release(); panel.classList.remove('on'); $('hud').hidden = false; playing = true; ($('cv') as HTMLElement).focus(); $('quit').classList.remove('warn'); $('quit').textContent = 'SALIR AL LOBBY';
  const deny = () => { free = true; }; try { const p = ($('cv') as HTMLCanvasElement).requestPointerLock() as unknown as Promise<void> | undefined; p?.then?.(() => { free = false; }, deny); } catch { deny(); }
}
function pause() {
  if (!playing || finished) return; playing = false; release(); const lp = lobbyPad(); if (lp) lp.suspended = false; if (held()) document.exitPointerLock(); $('pTag').textContent = 'PAUSA'; $('pInfo').textContent = train ? 'Elige otro ejercicio o posición, o continúa donde estabas.' : ranked ? 'Si sales ahora, la partida clasificatoria cuenta como derrota.' : 'Si sales ahora, la partida no se guarda.'; $('play').textContent = 'CONTINUAR'; panel.classList.add('on'); $('play').focus();
}
function send(abandoned: boolean) {
  if (sent) return; if (train) { sent = true; if (parent !== window) parent.postMessage({ type: 'wsr:partida-nav', to: 'jugar' }, '*'); else location.href = 'index.html'; return; } sent = true; const m = sim?.me, wid = m?.guns[0].c.id;
  if (parent !== window) parent.postMessage(sim ? { type: 'wsr:partida-end', result: { ...sim.result(abandoned), weapon: wid, skin: wid ? LM.skinSel(wid) : 'normal' } } : { type: 'wsr:partida-nav', to: 'jugar' }, location.origin === 'null' ? '*' : location.origin); else location.href = 'index.html';
}
function finish() {
  tele?.end();
  finished = true; playing = false; release(); if (held()) document.exitPointerLock(); const r = sim.result(); sfx.end(r.win); const lp = lobbyPad(); if (lp) lp.suspended = false; $('board').hidden = false; board(); $('dead').hidden = true; toast(r.draw ? 'EMPATE' : r.win ? '¡VICTORIA!' : 'DERROTA'); setTimeout(() => send(false), 4500);
}
$('play').addEventListener('click', resume);
$('quit').addEventListener('click', e => { const b = e.currentTarget as HTMLElement; if (sim && ranked && $('pTag').textContent === 'PAUSA' && !b.classList.contains('warn')) { b.classList.add('warn'); b.textContent = 'CONFIRMAR DERROTA'; return; } if (sim && sim.time < 599) send(true); else { sent = true; if (parent !== window) parent.postMessage({ type: 'wsr:partida-nav', to: 'jugar' }, '*'); else location.href = 'index.html'; } });
$('cv').addEventListener('click', () => { if (playing && !held() && !free) resume(); });
addEventListener('pagehide', () => { loop.stop(); const lp = lobbyPad(); if (lp) lp.suspended = false; bevy?.dispose(); bots.forEach(b => b.dispose()); vm?.dispose(); world?.dispose(); sfx.close(); ctx.dispose(); });
load().catch(e => { console.error('[partida]', e); $('pBar').hidden = true; $('pInfo').textContent = 'No se pudo cargar la partida: ' + (e instanceof Error ? e.message : e); });
/** Depuración y pruebas automáticas. */
(window as any).__partida = { get sim() { return sim; }, look, keys, resume, pause, frame, get vm() { return vm; }, get playing() { return playing; }, get fps() { return loop.fps; }, info: () => ctx.renderer?.info.render, get bevy() { return bevy; }, get train() { return train; }, get trainUi() { return trainUi; }, loop, press(k: string) { once.add(k); }, set fire(x: boolean) { fire = x; if (x) once.add('fire'); }, set ads(x: boolean) { ads = x; }, get cam() { return cam; }, scene, ctx, bots, get me() { return me; }, on };
