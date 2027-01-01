/* Compila El Ojo de Dios como web estática en panel-web/ojo-web. Uso: npm ci && npm run build */
import { build } from 'esbuild';
import { readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync, statSync, cpSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url)), JS = join(AQUI, '../frontend/assets/static/ojo/js'), SAL = join(AQUI, 'ojo-web');
const { version } = JSON.parse(readFileSync(join(AQUI, 'package.json')));
/* Todo el panel forma un único módulo: ni la sesión ni los datos quedan a la vista de otros scripts. */
const ORDEN = ['datos', 'escenario', 'nucleo', 'tierra', 'modelos3d', 'escena3d', 'mapa', 'conexion', 'vivo', 'vistas-operaciones', 'vistas-contenido', 'vistas-sistema', 'vistas-servidor', 'app'];
const entrada = `import * as THREE from 'three';\nimport { conectarPanel } from './Panel/conectar.mjs';\nimport { URL_OJO } from './Panel/ojo.mjs';\nimport CATALOGO from './catalogo.json';\nimport PLANOS from './planos.json';\nconst VERSION=${JSON.stringify(version)};\n` + ORDEN.map(f => readFileSync(join(JS, f + '.js'), 'utf8')).join('\n');
rmSync(SAL, { recursive: true, force: true }); mkdirSync(join(SAL, 'assets'), { recursive: true });
const comun = { bundle: true, minify: true, metafile: true, outdir: join(SAL, 'assets'), entryNames: '[name]-[hash]', assetNames: '[name]-[hash]', legalComments: 'none', logLevel: 'warning', logOverride: { 'import-is-undefined': 'silent' } };
const a = await build({ ...comun, stdin: { contents: entrada, resolveDir: AQUI, sourcefile: 'ojo.js', loader: 'js' }, entryNames: 'ojo-[hash]', format: 'esm', target: 'es2022' });
const b = await build({ ...comun, entryPoints: [join(AQUI, 'estilo.css')], loader: { '.woff2': 'file' },
  plugins: [{ name: 'solo-woff2', setup(x) { x.onLoad({ filter: /@fontsource.*\.css$/ }, p => ({ contents: readFileSync(p.path, 'utf8').replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, ''), loader: 'css', resolveDir: dirname(p.path) })); } }] });
const nombre = (m, ext) => basename(Object.keys(m.metafile.outputs).find(f => f.endsWith(ext)));
writeFileSync(join(SAL, 'assets/icono.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 26" fill="none" stroke="#D6AD55" stroke-width="1.8"><path d="M13 2l9.5 5.5v11L13 24l-9.500-5.500v-11z" fill="#181204"/><path d="M6.500 13S9 9 13 9s6.500 4 6.500 4-2.500 4-6.500 4-6.500-4-6.500-4z"/><circle cx="13" cy="13" r="1.800" fill="#D6AD55"/></svg>');
writeFileSync(join(SAL, 'index.html'), readFileSync(join(AQUI, '../frontend/ui/screens/ojo/view/ojo.html'), 'utf8').replace('{{CSS}}', nombre(b, '.css')).replace('{{JS}}', nombre(a, '.js')));
/* Secciones con permisos (versiones, contenido, terminal, equipo): se publican tal cual y se cargan después del panel. */
cpSync(join(AQUI, 'armas'), join(SAL, 'assets/armas'), { recursive: true });
cpSync(join(AQUI, 'evolutivas'), join(SAL, 'assets/evolutivas'), { recursive: true });
cpSync(join(AQUI, 'mapas'), join(SAL, 'assets/mapas'), { recursive: true });
mkdirSync(join(SAL, 'assets/juego3d')); cpSync(join(AQUI, 'juego3d/juego3d.js'), join(SAL, 'assets/juego3d/juego3d.js')); cpSync(join(AQUI, 'juego3d/img'), join(SAL, 'img'), { recursive: true });
cpSync(join(AQUI, 'control'), join(SAL, 'assets/control'), { recursive: true });
/* La pantalla de actualización es la misma del juego: la vista previa no puede quedarse atrás. */
const PANTALLA = join(AQUI, 'actualizar'); cpSync(PANTALLA, join(SAL, 'assets/control/actualizar'), { recursive: true }); cpSync(join(AQUI, 'vendor'), join(SAL, 'assets/control/vendor'), { recursive: true });
const l = [...readdirSync(SAL).filter(f => f !== 'assets'), ...readdirSync(join(SAL, 'assets'), { recursive: true }).map(f => 'assets/' + f).filter(f => statSync(join(SAL, f)).isFile())];
let t = 0; for (const f of l) { const n = statSync(join(SAL, f)).size; t += n; console.log(String((n / 1024).toFixed(1)).padStart(8) + ' KB  ' + f); }
console.log(`\nListo: ${l.length} archivos, ${(t / 1024).toFixed(0)} KB en ${SAL}`);
