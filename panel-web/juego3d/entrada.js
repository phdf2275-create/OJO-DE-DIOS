/* EL OJO DE DIOS · Los modelos del propio juego: trajes, emotes, efectos de muerte, armas y evolutivas.
   Lo empaqueta generar-catalogo.mjs con el código del juego completo; el resultado es juego3d/juego3d.js.
   visor(tipo, clave) → { pinta(ctx, w, h, dt, cam), soltar() }. Un único renderizador para todos. */
import * as THREE from 'three';
import { CharacterVisualApplier } from '@juego/game/characters/character-visual.js';
import { fullSet } from '@juego/game/characters/character-parts.js';
import { EmotePlayer } from '@juego/game/cosmetics/emote-player';
import { EMOTE_BY, DEATH_FX_BY, emoteKey } from '@juego/game/cosmetics/expressions';
import { DeathFx, DEATH_KEY } from '@juego/engine/three/fx/death-fx';
import { arsenalReady, buildArmoryModel, tickArmorySkins } from '@juego/engine/three/models/weapon-models.js';
import '@juego/engine/three/models/evolutivas/en-mano.js';
import { fichaEvo, modeloCrudo } from '@juego/engine/three/models/evolutivas/pieza.js';
import { EvoFx } from '@juego/ui/screens/evolutivas/scene/evo-fx.js';
import { ARMORY, ARMORY_BY } from '@juego/game/weapons/weapon-catalog.js';
import { recomendados, partesEvo } from '@juego/game/weapons/evolutions.js';

let R = null, entorno = null;
function render() {
  if (R) return R; R = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); R.setPixelRatio(1); R.setClearColor(0, 0); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.2; R.setScissorTest(true);
  const s = new THREE.Scene(), luz = (w, h, d, x, y, z, c, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); s.add(m); };
  s.add(new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: '#232936', side: THREE.BackSide }))); luz(9, .2, 3, 0, 5.8, 0, '#fff', 8); luz(.2, 5, 7, -9.7, 1.5, 2, '#bcd2ff', 4); luz(.2, 4, 5, 9.7, 1, -3, '#ffd79a', 5); luz(6, 1.2, .2, -2, 3, 9.7, '#fff', 4);
  const p = new THREE.PMREMGenerator(R); entorno = p.fromScene(s, .035).texture; p.dispose(); return R;
}
function escena() {
  render(); const e = new THREE.Scene(), g = new THREE.Group(); e.add(g, new THREE.HemisphereLight(16772829, 2759700, 1.7)); const k = new THREE.DirectionalLight(16774372, 2.6); k.position.set(3, 6, 5); const r = new THREE.DirectionalLight(5111744, 1.7); r.position.set(-5, 3, -3); e.add(k, r);
  return { e, g, cam: new THREE.PerspectiveCamera(30, 1, .05, 80), cy: 1.3, dist: 6.2, yaw: .45, pit: .1, t: 0, upd() {}, fin() {} };
}
const disco = (V, y, r) => { const d = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, .1, 64), new THREE.MeshStandardMaterial({ color: '#161c28', metalness: .7, roughness: .35 })), a = new THREE.Mesh(new THREE.TorusGeometry(r, .014, 8, 90), new THREE.MeshBasicMaterial({ color: '#D6AD55' })); d.position.y = y - .05; a.rotation.x = Math.PI / 2; a.position.y = y; V.e.add(d, a); };
/* El operador del juego mide 2,6 unidades. */
const ALTO = 2.6;
function heroe(tema, arma, skin) { const h = new CharacterVisualApplier(); h.autoAnim = false; h.apply(fullSet(tema || 'tactico')); if (arma) h.setWeapon(arma, skin || 'normal'); h.update(0); return h; }
const PORDEF = {}; for (const w of ARMORY) for (const d of recomendados(w.id)) if (partesEvo(w.id + ':' + d)) PORDEF[d] ??= w.id + ':' + d;
const centra = (V, o, ancho) => { const q = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); if (q.z > q.x) o.rotation.y = Math.PI / 2; o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), k = ancho / Math.max(s.x, s.y * 1.7, s.z); o.scale.multiplyScalar(k); o.position.sub(c.multiplyScalar(k)); V.g.add(o); V.cy = 0; };

const CREA = {
  traje(id) { const V = escena(), h = heroe(id); V.g.add(h.root); V.cy = 1.32; V.dist = 6.3; disco(V, 0, 1.05); V.upd = (t, dt) => h.update(dt); V.posar = () => { V.dist = 5.9; }; return V; },
  emote(id) { const V = escena(), h = heroe('tactico', 'w21'), em = new EmotePlayer(h), d = EMOTE_BY[id]; if (!d) throw Error('emote ' + id); V.g.add(h.root); V.cy = 1.45; V.dist = 7.6; disco(V, 0, 1.15); em.start(d); let pausa = 0;
    V.upd = (t, dt) => { if (!em.playing && (pausa -= dt) <= 0) em.start(d); if (em.playing && !em.update(dt)) pausa = .5; h.update(dt); }; V.posar = () => { em.start(d); em.update(emoteKey(d)); h.update(0); V.dist = 7; }; return V; },
  efecto(id) { const d = DEATH_FX_BY[id]; if (!d) throw Error('efecto ' + id); if (d.evo) return CREA.monstruo(d.evo); const V = escena(), h = heroe('tactico'); V.g.add(h.root); V.cy = 1.45; V.dist = 9; disco(V, 0, 1.15); let f = null, espera = .8;
    V.upd = (t, dt) => { h.update(dt); if (f) { if (!f.update(dt)) { f.dispose(); f = null; h.root.visible = true; espera = .9; } } else if ((espera -= dt) <= 0) { f = new DeathFx(d, new THREE.Vector3(), ALTO); V.g.add(f.group); h.root.visible = false; } };
    V.posar = () => { h.root.visible = false; f?.dispose(); f = new DeathFx(d, new THREE.Vector3(), ALTO); V.g.add(f.group); f.update(DEATH_KEY[d.style]); V.dist = 8.2; }; V.fin = () => f?.dispose(); return V; },
  monstruo(dis) { const V = escena(), id = PORDEF[dis] ?? 'w21:' + dis, ficha = fichaEvo(partesEvo(id).wid, dis), m = new EvoFx({ dis, modo: 'emote', altura: 1.86 * 1.35, modelo: modeloCrudo(ficha, 5), ficha, cam: V.cam }); V.g.add(m.group); m.reinicia('emote'); V.cy = 1.5; V.dist = 8.4; disco(V, 0, 1.15);
    V.upd = (t, dt) => { if (!m.update(dt)) m.reinicia('emote'); }; V.fin = () => m.destruir(); return V; },
  arma(k) { const [id, skin] = k.split('|'); if (!ARMORY_BY[id]) throw Error('arma ' + id); const V = escena(), o = new THREE.Group(); V.e.environment = entorno; o.add(buildArmoryModel(id, skin || 'normal', /^evo:/.test(skin || '') ? { hand: true } : {})); centra(V, o, 3.5); V.dist = 6.4; V.pit = .12; V.yaw = -.35; V.upd = t => { tickArmorySkins(t * 1000); V.g.position.y = Math.sin(t * .9) * .03; }; return V; },
};
export const listo = () => arsenalReady().catch(() => {});
export function visor(tipo, clave) {
  const V = CREA[tipo](clave);
  V.pinta = (ctx, w, h, dt, yaw, pit, zoom = 1) => {
    V.t += dt; V.upd(V.t, dt); const el = R.domElement, W = Math.max(el.width, w), H = Math.max(el.height, h); if (W !== el.width || H !== el.height) R.setSize(W, H, false);
    R.setViewport(0, 0, w, h); R.setScissor(0, 0, w, h); const a = w / h, d = V.dist * zoom / (a < 1 ? Math.max(.6, a) : 1); V.cam.aspect = a; V.cam.position.set(Math.sin(yaw) * Math.cos(pit) * d, V.cy + Math.sin(pit) * d, Math.cos(yaw) * Math.cos(pit) * d); V.cam.lookAt(0, V.cy, 0); V.cam.updateProjectionMatrix();
    R.render(V.e, V.cam); ctx.clearRect(0, 0, w, h); ctx.drawImage(el, 0, H - h, w, h, 0, 0, w, h);
  };
  V.soltar = () => { V.fin(); V.e.clear(); }; return V;
}
/** Foto fija, para las miniaturas de la galería. */
export function foto(tipo, clave, w, h) { const V = visor(tipo, clave), c = document.createElement('canvas'); c.width = w; c.height = h; V.posar?.(); const u = V.upd; V.upd = V.posar ? () => {} : u; V.pinta(c.getContext('2d'), w, h, 0, V.yaw, V.pit); V.soltar(); return c.toDataURL('image/webp', .88); }
