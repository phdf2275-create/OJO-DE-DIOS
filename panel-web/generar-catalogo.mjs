/* Extrae del código del juego los catálogos que muestra el panel (valores de serie). Uso: node generar-catalogo.mjs */
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const AQUI = dirname(fileURLToPath(import.meta.url)), RAIZ = join(AQUI, '..', 'frontend');
const SUST = {
  'themes.js': 'export const T={},THEMES=[],SLOTS=[],RARITY={comun:{price:0,cur:"gold"}};',
  'weapon-shapes.js': 'export const armoryShape=()=>[];',
  'emote-moves': 'export const MOVES={},MOVE_DEFAULT={dur:1,key:0};',
  'live.js': 'export const onLive=()=>{},priceOf=(k,b)=>b,currencyOf=(k,b)=>b,isHidden=()=>false,tune=(k,b)=>b;',
};
const entrada = `
import { ARMORY, ARMORY_CATS, ARMORY_SKINS, HDF_PACKS, STOCK_PRICES } from './game/weapons/weapon-catalog.js';
import { FINISHES, CORE_SKINS, STOCK_PAINTS } from './game/weapons/attachments.js';
import { stockOf } from './game/weapons/weapon-combat';
import { EMOTES, DEATH_FX, STOCK_EXPRESSIONS } from './game/cosmetics/expressions';
import { QUEUES, MAP_POOL } from './game/match/match-rules';
export { ARMORY, ARMORY_CATS, ARMORY_SKINS, HDF_PACKS, STOCK_PRICES, FINISHES, CORE_SKINS, STOCK_PAINTS, stockOf, EMOTES, DEATH_FX, STOCK_EXPRESSIONS, QUEUES, MAP_POOL };`;
const tmp = join(tmpdir(), `hdf-cat-${process.pid}.mjs`);
await build({ stdin: { contents: entrada, resolveDir: RAIZ, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'error',
  plugins: [{ name: 'sustitutos', setup(b) { b.onResolve({ filter: /(themes\.js|weapon-shapes\.js|emote-moves|live\.js)$/ }, a => ({ path: Object.keys(SUST).find(k => a.path.endsWith(k)), namespace: 'sust' })); b.onLoad({ filter: /.*/, namespace: 'sust' }, a => ({ contents: SUST[a.path] })); } }] });
const C = await import(pathToFileURL(tmp).href);
const RAR = { C: 0, R: 1, E: 2, L: 3, S: 4 }, RAR2 = { comun: 0, raro: 1, epico: 2, legendario: 3 }, r = (v, d = 0) => Number(v.toFixed(d));
const cur = p => ({ precio: p.hdf || p.gold || 0, moneda: p.hdf ? 'diam' : 'oro' });
const M3 = { melee: 'Cuerpo a cuerpo', pistola: 'Pistola', escopeta: 'Escopeta', subfusil: 'Subfusil', rifle: 'Rifle', franco: 'Francotirador', explosivo: 'Lanzador', secreta: 'Cuerpo a cuerpo' };
const N3 = { 'Telera de pan': ['Francotirador', 'Telera'], 'Salami Indubeca': ['Pistola', 'Salami'], 'Machete táctico': ['Cuerpo a cuerpo', 'Machete'], 'Lanzagranadas de tambor': ['Lanzador', 'Racimo'] };
const items = [];
for (const w of C.ARMORY) { const s = C.stockOf(w.id), [c3, n3] = N3[w.name] || [M3[w.cat], w.name];
  items.push({ id: 'w:' + w.id, n: w.n, tipo: 'arma', nombre: w.name, cat: C.ARMORY_CATS[w.cat], cat3: c3, nombre3: n3, rareza: RAR[w.rar], moneda: 'diam', precio: C.STOCK_PRICES.weapons[w.id], melee: M3[w.cat] === 'Cuerpo a cuerpo', s: { dano: r(s.dano, 1), rpm: r(s.rpm), carg: s.carg, rec: r(s.rec, 2), caida: r(s.caida), cab: r(s.cab, 1) } }); }
C.ARMORY_SKINS.forEach(([k, n], i) => i && items.push({ id: 's:' + k, n: i, tipo: 'acabado', skin: k, nombre: 'Apariencia ' + n, cat: 'Apariencia de arma', rareza: i === 1 ? 1 : 2, moneda: 'oro', precio: C.STOCK_PRICES.skins[i], desc: 'Se compra para cada arma por separado' }));
Object.keys(C.FINISHES).filter(k => !C.CORE_SKINS.includes(k)).forEach((k, i) => items.push({ id: 'f:' + k, n: i + 1, tipo: 'pintura', color: C.FINISHES[k][2], nombre: 'Pintura ' + C.FINISHES[k][0], cat: 'Pintura del Taller', rareza: 1, moneda: 'oro', precio: C.STOCK_PAINTS[k] }));
C.EMOTES.forEach((e, i) => items.push({ id: 'e:' + e.id, n: i + 1, tipo: 'emote', nombre: 'Emote ' + e.name, cat: 'Emote', desc: e.desc, rareza: RAR2[e.rarity], ...cur(C.STOCK_EXPRESSIONS[e.id]) }));
C.DEATH_FX.forEach((e, i) => items.push({ id: 'x:' + e.id, n: i + 1, tipo: 'efecto', nombre: 'Efecto ' + e.name, cat: 'Efecto de muerte', desc: e.desc, rareza: RAR2[e.rarity], ...cur(C.STOCK_EXPRESSIONS[e.id]) }));
const cat = { items, paquetes: C.HDF_PACKS.map((p, i) => ({ id: p.id, n: i + 1, d: p.hdf + p.bonus, u: C.STOCK_PRICES.packs[i] })), tasa: C.STOCK_PRICES.rate, mapas: [...C.MAP_POOL], colas: Object.values(C.QUEUES).map(q => ({ id: q.queue, formato: q.format, max: q.maxPlayers, clasif: q.ranked, mapas: q.mapPool })) };
writeFileSync(join(AQUI, 'catalogo.json'), JSON.stringify(cat));
console.log(items.length + ' artículos', Object.entries(Object.groupBy(items, x => x.tipo)).map(([k, l]) => k + ' ' + l.length).join(', '));
