/* Extrae del código del juego los catálogos que muestra el panel (valores de serie) y los planos de los mapas.
   Uso: node generar-catalogo.mjs <carpeta «frontend» del juego completo>   →  catalogo.json y planos.json */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { exportar } from './mapas3d.mjs';
const AQUI = dirname(fileURLToPath(import.meta.url)), RAIZ = resolve(process.argv[2] ?? join(AQUI, '..', 'frontend'));
if (!existsSync(join(RAIZ, 'game/cosmetics/themes.js'))) throw Error('Indica la carpeta «frontend» del juego completo: este repositorio sólo guarda una parte.');
const SUST = {
  'emote-moves': 'export const MOVES={},MOVE_DEFAULT={dur:1,key:0},DUR_EVO=6.6;',
  'live.js': 'export const onLive=()=>{},priceOf=(k,b)=>b,fixedPrice=(k,b)=>b,currencyOf=(k,b)=>b,isHidden=()=>false,isOff=()=>false,skinOff=()=>false,cut=()=>false,tune=(k,b)=>b,rule=(k,b)=>b,mapsOn=l=>[...l],mapOff=()=>false,shopOff=()=>null,cfg=()=>({}),roomCap=()=>32,section=()=>true;',
};
const entrada = `
import { ARMORY, ARMORY_CATS, ARMORY_SKINS, HDF_PACKS, STOCK_PRICES, WEAPONS } from './game/weapons/weapon-catalog.js';
import { FINISHES, CORE_SKINS, STOCK_PAINTS, WORKSHOP, specOf, modKey } from './game/weapons/attachments.js';
import { stockOf } from './game/weapons/weapon-combat';
import { EMOTES, DEATH_FX, STOCK_EXPRESSIONS } from './game/cosmetics/expressions';
import { QUEUES, MAP_POOL, STOCK_CHEST, STOCK_CHANCE } from './game/match/match-rules';
import { GAME_MAPS, TRAINING_MAP, MAP_VARIANT, mapFile } from './game/maps/map-catalog';
import { THEMES, RARITY, TINTS, TINT_NAMES, TINT_PRICE, tintId } from './game/cosmetics/themes.js';
import { SECCIONES, MAPAS } from './game/live/secciones.js';
import * as EVO from './game/weapons/evolutions.js';
import { UP_COST } from './game/weapons/attachments.js';
export { TINTS, TINT_NAMES, TINT_PRICE, tintId, UP_COST, SECCIONES, MAPAS, EVO };
export { WEAPONS, WORKSHOP, specOf, modKey, STOCK_CHEST, STOCK_CHANCE, GAME_MAPS, TRAINING_MAP, MAP_VARIANT, mapFile, THEMES, RARITY, ARMORY, ARMORY_CATS, ARMORY_SKINS, HDF_PACKS, STOCK_PRICES, FINISHES, CORE_SKINS, STOCK_PAINTS, stockOf, EMOTES, DEATH_FX, STOCK_EXPRESSIONS, QUEUES, MAP_POOL };`;
const tmp = join(tmpdir(), `hdf-cat-${process.pid}.mjs`);
await build({ stdin: { contents: entrada, resolveDir: RAIZ, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'error',
  plugins: [{ name: 'sustitutos', setup(b) { b.onResolve({ filter: /(emote-moves|live\/live\.js)$/ }, a => ({ path: Object.keys(SUST).find(k => a.path.endsWith(k)), namespace: 'sust' })); b.onLoad({ filter: /.*/, namespace: 'sust' }, a => ({ contents: SUST[a.path] })); } }] });
const C = await import(pathToFileURL(tmp).href);
const RAR = { C: 0, R: 1, E: 2, L: 3, S: 4 }, RAR2 = { comun: 0, raro: 1, epico: 2, legendario: 3, premium: 4 }, r = (v, d = 0) => Number(v.toFixed(d));
const cur = p => ({ precio: p.hdf || p.gold || 0, moneda: p.hdf ? 'diam' : 'oro' });
const M3 = { melee: 'Cuerpo a cuerpo', pistola: 'Pistola', escopeta: 'Escopeta', subfusil: 'Subfusil', rifle: 'Rifle', franco: 'Francotirador', explosivo: 'Lanzador', secreta: 'Cuerpo a cuerpo' };
const N3 = { 'Telera de pan': ['Francotirador', 'Telera'], 'Salami Indubeca': ['Pistola', 'Salami'], 'Machete táctico': ['Cuerpo a cuerpo', 'Machete'], 'Lanzagranadas de tambor': ['Lanzador', 'Racimo'] };
const items = [], CORE = C.CORE_SKINS ?? Object.keys(C.FINISHES), PINTURAS = C.STOCK_PAINTS ?? {};   // desde la 0.13 el Taller sólo usa los acabados del juego
for (const w of C.ARMORY) { const s = C.stockOf(w.id), [c3, n3] = N3[w.name] || [M3[w.cat], w.name];
  items.push({ id: 'w:' + w.id, n: w.n, tipo: 'arma', nombre: w.name, cat: C.ARMORY_CATS[w.cat], cat3: c3, nombre3: n3, rareza: RAR[w.rar], moneda: 'diam', precio: C.STOCK_PRICES.weapons[w.id], melee: M3[w.cat] === 'Cuerpo a cuerpo', s: { dano: r(s.dano, 1), rpm: r(s.rpm), carg: s.carg, rec: r(s.rec, 2), caida: r(s.caida), cab: r(s.cab, 1), prec: r(s.prec, 1), alc: r(s.alc, 1), mov: r(s.mov), ret: r(s.ret) } }); }
C.ARMORY_SKINS.forEach(([k, n], i) => i && items.push({ id: 's:' + k, n: i, tipo: 'acabado', skin: k, nombre: 'Apariencia ' + n, cat: 'Apariencia de arma', rareza: i === 1 ? 1 : 2, moneda: 'diam', precio: C.STOCK_PRICES.skins[i], desc: 'Se compra para cada arma por separado' }));
Object.keys(C.FINISHES).filter(k => !CORE.includes(k)).forEach((k, i) => items.push({ id: 'f:' + k, n: i + 1, tipo: 'pintura', color: C.FINISHES[k][2], nombre: 'Pintura ' + C.FINISHES[k][0], cat: 'Pintura del Taller', rareza: 1, moneda: 'oro', precio: PINTURAS[k] }));
C.EMOTES.forEach((e, i) => items.push({ id: 'e:' + e.id, n: i + 1, tipo: 'emote', nombre: 'Emote ' + e.name, cat: 'Emote', desc: e.desc, rareza: RAR2[e.rarity], ...cur(C.STOCK_EXPRESSIONS[e.id]) }));
C.DEATH_FX.forEach((e, i) => items.push({ id: 'x:' + e.id, n: i + 1, tipo: 'efecto', nombre: 'Efecto ' + e.name, cat: 'Efecto de muerte', desc: e.desc, rareza: RAR2[e.rarity], ...cur(C.STOCK_EXPRESSIONS[e.id]) }));
for (const [i, t] of C.THEMES.entries()) { const p = C.RARITY[t.rarity]; items.push({ id: 't:' + t.id, n: i + 1, tipo: 'traje', nombre: 'Traje ' + t.name, cat: 'Traje', rareza: RAR2[t.rarity], precio: p.price, moneda: p.cur === 'hdf' ? 'diam' : 'oro', col: [t.c.base, t.c.dark, t.c.glow ?? t.c.accent] }); }
C.WEAPONS.g.forEach(([id, d], i) => items.push({ id: 'w:' + id, n: i + 1, tipo: 'granada', nombre: 'Granada ' + (id === 'Frag' ? 'de fragmentación' : id), cat: 'Granada', desc: d, rareza: 0, moneda: 'oro', precio: 0, gratis: true }));
const FAM = { ...C.ARMORY_CATS, gun: 'Armas de fuego' }, piezas = new Map();
for (const w of C.WORKSHOP) { const s = C.specOf(w.id); for (const x of s.slots) for (const o of x.opts) if (o.id !== 'serie') { const id = 'm:' + C.modKey(s, x.id, o.id), p = piezas.get(id); if (p) p.armas.push(w.name); else piezas.set(id, { id, tipo: 'pieza', nombre: o.name ?? o.n ?? o.label ?? o.id, cat: x.label, fam: FAM[s.fam] ?? w.name, rareza: 0, moneda: 'oro', precio: o.base, armas: [w.name] }); } }
items.push(...[...piezas.values()].map(({ armas, ...p }, i) => ({ ...p, n: i + 1, desc: `Pieza del Taller para ${armas.length > 3 ? p.fam.toLowerCase() + ` (${armas.length} armas)` : armas.join(', ')}` })));
const cat = { items, cats: C.ARMORY_CATS, cofre: { prob: Math.round(C.STOCK_CHANCE * 100), r: ['C', 'R', 'E', 'L'].map(k => Math.round(C.STOCK_CHEST[k] * 100)) }, paquetes: C.HDF_PACKS.map((p, i) => ({ id: p.id, n: i + 1, d: p.hdf + p.bonus, u: C.STOCK_PRICES.packs[i] })), tasa: C.STOCK_PRICES.rate, mapas: [...C.MAP_POOL], colas: Object.values(C.QUEUES).map(q => ({ id: q.queue, formato: q.format, max: q.maxPlayers, clasif: q.ranked, mapas: q.mapPool })) };
/* Pantallas, pestañas y botones que se pueden apagar, y los mapas. */
cat.secciones = C.SECCIONES.map(s => ({ id: s.id, nombre: s.nombre, ...(s.fija ? { fija: true } : {}), hijas: s.hijas.map(h => ({ id: h.id, nombre: h.nombre })) })); cat.lugares = C.MAPAS; cat.zonas = Object.fromEntries(Object.entries(C.MAPAS).map(([k, n]) => [k, Math.round((C.GAME_MAPS.find(m => m.name === n)?.zoneR ?? 1) * 100)]));
/* Evolutivas y cofre: no son artículos del inventario, se venden aparte. */
cat.evolutivas = C.ARMORY.flatMap(w => C.EVO.disenosDe(w.id).map(d => ({ id: `v:${w.id}:${d}`, nombre: `${w.name} · ${C.EVO.DISENOS[d].nombre ?? C.EVO.DISENOS[d].name ?? d}`, precio: C.EVO.precioEvo(w.id, d) }))); cat.cofreEvo = C.EVO.COFRE.base;
/* Lo demás que se paga en el juego y no es un artículo: [clave, nombre, precio de serie, moneda]. */
cat.especiales = [['c:cofre5', '5 cofres de fragmentos', cat.cofreEvo * 5, 'Oro'], ['c:cofre10', '10 cofres de fragmentos', cat.cofreEvo * 10, 'Oro'], ['c:cofreplaca', 'Cofre de placas', 200, 'Oro'], ['c:cofreplaca5', '5 cofres de placas', 1000, 'Oro'], ['c:cofreplaca10', '10 cofres de placas', 2000, 'Oro'], ['c:pasepremium', 'Pase premium', Number(/export let PRICE=(\d+)/.exec(readFileSync(join(RAIZ, 'game/season/pass-engine.js'), 'utf8'))[1]), 'Diamantes'], ...[2, 3, 4, 5].map(n => ['c:evonivel' + n, `Subir una evolutiva al nivel ${n}`, C.EVO.DIAMANTES[n], 'Diamantes']), ...[2, 3, 4, 5].map(n => ['c:taller' + n, `Subir una pieza del Taller al nivel ${n}`, C.UP_COST[n - 1], 'Oro'])];
cat.disenos = Object.fromEntries(Object.values(C.EVO.DISENOS).map(d => [d.id, { n: d.nombre, c: d.colores, disparo: d.disparo, muerte: d.muerte, emote: d.emote, arma: C.EVO.armaDe(d.id) }]));
/* Emotes de muerte de las evolutivas (no se venden) y tintes del Vestuario. */
const extra = Object.values(C.EVO.DISENOS).map((d, i) => ({ id: 'x:' + C.EVO.fxDeEvo(d.id), n: i + 1, tipo: 'evoemote', dis: d.id, nombre: 'Emote ' + d.emote[0], cat: 'Emote de evolutiva', desc: `${d.nombre}: ${d.emote[1]}`, rareza: 3, moneda: 'diam', precio: 0, noVenta: true }));
C.TINTS.forEach((c, i) => extra.push({ id: 'c:' + C.tintId(c), n: i + 1, tipo: 'tinte', color: c, nombre: `Tinte ${(C.TINT_NAMES[i] ?? c).toLowerCase()}`, cat: 'Tinte del Vestuario', desc: 'Sirve para todas las prendas', rareza: 0, moneda: 'diam', precio: C.TINT_PRICE.color }));
extra.push({ id: 'c:libre', n: C.TINTS.length + 1, tipo: 'tinte', color: '', nombre: 'Tinte libre', cat: 'Tinte del Vestuario', desc: 'Cualquier color a medida, para todas las prendas', rareza: 2, moneda: 'diam', precio: C.TINT_PRICE.libre });
/* Fotos de armas y granadas: las hojas de la selección de armas del juego. */
const ARMAS = join(AQUI, 'armas'), IMG = join(RAIZ, 'assets/static/img');
if (existsSync(join(IMG, 'seleccion'))) { mkdirSync(ARMAS, { recursive: true }); for (const s of ['normal', 'oro', 'neon', 'magma']) cpSync(join(IMG, `seleccion/armas-${s}.webp`), join(ARMAS, `armas-${s}.webp`)); for (const w of ['w49', 'w50']) cpSync(join(IMG, `siluetas/${w}.webp`), join(ARMAS, `${w}.webp`)); }
/* Fotos de las evolutivas: una hoja por clase de arma, las mismas del juego. */
const FOTOS = join(RAIZ, 'assets/static/img/evolutivas'), SALE = join(AQUI, 'evolutivas'); cat.evoHoja = {};
if (existsSync(FOTOS)) { mkdirSync(SALE, { recursive: true }); for (let i = 0; i < 8; i++) { cpSync(join(FOTOS, `m-${i}.json`), join(SALE, `m-${i}.json`)); for (const k of Object.keys(JSON.parse(readFileSync(join(SALE, `m-${i}.json`))))) cat.evoHoja[k.split(':')[0]] = i; } }
writeFileSync(join(AQUI, 'catalogo.json'), JSON.stringify({ ...cat, items: [...items, ...extra] }));
/* Precios de serie para la economía estricta del servidor. */
const servidor = join(AQUI, '..', 'vps/HDF-SERVER/control'); if (existsSync(servidor)) writeFileSync(join(servidor, 'precios.json'), JSON.stringify({ items: Object.fromEntries(items.filter(x => x.precio > 0).map(x => [x.id, [x.moneda === 'diam' ? 'diamantes' : 'oro', x.precio]]).concat(cat.evolutivas.map(x => [x.id, ['diamantes', x.precio]]))), piezas: C.UP_COST, evolutivas: C.EVO.DIAMANTES }));
console.log(items.length + ' artículos', Object.entries(Object.groupBy(items, x => x.tipo)).map(([k, l]) => k + ' ' + l.length).join(', '));
/* Planos: cada caja de colisión como [x, z, ancho, fondo, base, altura] en decímetros, con la esquina del mapa en 0,0. */
const planos = {};
for (const m of [...C.GAME_MAPS, C.TRAINING_MAP]) {
  const d = JSON.parse(readFileSync(join(RAIZ, 'assets/static', C.mapFile(m, C.MAP_VARIANT, 'json')))), [W, H] = d.size_xz, dm = v => Math.round(v * 10);
  planos[m.name] = { W, H, r: d.colliders.filter(c => c.max[1] > .3 && (c.max[0] - c.min[0]) * (c.max[2] - c.min[2]) > .12).map(({ min: a, max: b }) => [dm(a[0] + W / 2), dm(a[2] + H / 2), Math.max(1, dm(b[0] - a[0])), Math.max(1, dm(b[2] - a[2])), dm(a[1]), dm(b[1])]) };
}
writeFileSync(join(AQUI, 'planos.json'), JSON.stringify(planos));
/* Los mapas tal como son en el juego, para el Observatorio. */
const MAPAS3D = join(AQUI, 'mapas'); mkdirSync(MAPAS3D, { recursive: true });
for (const [i, m] of [...C.GAME_MAPS, C.TRAINING_MAP].entries()) { const f = `mapa-${i}.bin`, r = exportar(join(RAIZ, 'assets/static', C.mapFile(m, C.MAP_VARIANT, 'glb')), join(MAPAS3D, f)); planos[m.name].f = f; console.log(`${m.name}: ${r[1]} triángulos, ${(r[2] / 1e6).toFixed(1)} MB`); }
writeFileSync(join(AQUI, 'planos.json'), JSON.stringify(planos));
/* Trajes, emotes, efectos y armas: el código 3D del juego en un módulo aparte que el panel carga al necesitarlo. */
const J3D = join(AQUI, 'juego3d');
await build({ entryPoints: [join(J3D, 'entrada.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: join(J3D, 'juego3d.js'), legalComments: 'none', logLevel: 'error', nodePaths: [join(RAIZ, '..', 'node_modules')],
  plugins: [{ name: 'juego', setup(b) {
    b.onResolve({ filter: /live\/live\.js$/ }, () => ({ path: 'live.js', namespace: 'sust' })); b.onLoad({ filter: /.*/, namespace: 'sust' }, a => ({ contents: SUST[a.path] }));
    b.onResolve({ filter: /^@juego\// }, a => b.resolve('./' + a.path.slice(7), { resolveDir: RAIZ, kind: a.kind })); b.onResolve({ filter: /^three$/ }, () => ({ path: join(RAIZ, '..', 'node_modules/three/build/three.module.js') }));
  } }] });
for (const d of ['armas']) cpSync(join(IMG, d), join(J3D, 'img', d), { recursive: true });
console.log(Object.entries(planos).map(([n, p]) => `${n}: ${p.r.length} cajas`).join(', '));
