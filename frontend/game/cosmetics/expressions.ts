/** Catálogo de EXPRESIONES: emotes y efectos de muerte.
 *  Fuente única para el apartado Expresiones, el lobby, la red (RoomSync) y la partida.
 *  Cada emote tiene su propio movimiento (emote-moves.ts) y cada efecto su propia simulación (engine/three/fx/death-fx.ts). */
import { MOVES, MOVE_DEFAULT } from './emote-moves';
import { onLive, priceOf, currencyOf } from '../live/live.js';
export type Rarity = 'comun' | 'raro' | 'epico' | 'legendario';
export interface EmoteDef { id: string; name: string; desc: string; rarity: Rarity; price: { gold?: number; hdf?: number }; loop?: boolean }
export type DeathStyle = 'voxel' | 'cenizas' | 'chispas' | 'glitch' | 'nova' | 'hielo' | 'fuego' | 'toxico' | 'arcano' | 'tormenta' | 'reactor' | 'prisma' | 'sombra' | 'neon' | 'sol';
export interface DeathFxDef { id: string; name: string; desc: string; rarity: Rarity; price: { gold?: number; hdf?: number }; style: DeathStyle; colors: string[]; count: number }

export const EMOTES: EmoteDef[] = [
  { id: 'em_saludo', name: 'Saludo militar', desc: 'Se cuadra y lleva la mano a la frente.', rarity: 'comun', price: {} },
  { id: 'em_vigilante', name: 'Vigía', desc: 'Mano en la visera y barrido del horizonte.', rarity: 'comun', price: {} },
  { id: 'em_inspeccion', name: 'Inspección', desc: 'Hace girar el arma entre las manos y la revisa entera.', rarity: 'comun', price: {} },
  { id: 'em_victoria', name: 'Victoria', desc: 'Saltos con los dos brazos en alto.', rarity: 'raro', price: { gold: 600 } },
  { id: 'em_giro', name: 'Molinete', desc: 'Voltea el arma con una mano, la lanza y la recoge al vuelo.', rarity: 'raro', price: { gold: 900 } },
  { id: 'em_reto', name: 'Ven aquí', desc: 'Arma al hombro y te llama con la mano.', rarity: 'epico', price: { gold: 1400 } },
  { id: 'em_eclipse', name: 'Eclipse', desc: 'Levita con los brazos abiertos y cae clavando la rodilla. Exclusivo de temporada.', rarity: 'legendario', price: { hdf: 400 } },
  { id: 'em_barrido', name: 'Molino de suelo', desc: 'Gira sobre la espalda como en el breakdance.', rarity: 'comun', price: { gold: 320 } },
  { id: 'em_cruzado', name: 'Brazos cruzados', desc: 'Se planta de brazos cruzados y asiente.', rarity: 'comun', price: { gold: 380 } },
  { id: 'em_carga', name: '¡A la carga!', desc: 'Corre con el arma en alto.', rarity: 'raro', price: { gold: 720 } },
  { id: 'em_aguante', name: 'Flexiones', desc: 'Al suelo: tres flexiones para calentar.', rarity: 'comun', price: { gold: 340 } },
  { id: 'em_leyenda', name: 'Leyenda', desc: 'Rodilla en tierra ante su arma y la alza al cielo.', rarity: 'legendario', price: { hdf: 520 } },
  { id: 'em_salto', name: 'Salto mortal', desc: 'Voltereta completa hacia atrás.', rarity: 'raro', price: { gold: 820 } },
  { id: 'em_agachado', name: 'Paso cosaco', desc: 'Baila agachado lanzando patadas.', rarity: 'comun', price: { gold: 300 } },
  { id: 'em_apuntar', name: 'Tres disparos', desc: 'Izquierda, centro y derecha, con retroceso.', rarity: 'comun', price: { gold: 360 } },
  { id: 'em_despedida', name: 'Adiós', desc: 'Saluda con la mano a todo el equipo.', rarity: 'comun', price: { gold: 280 } },
  { id: 'em_baila', name: 'Floss', desc: 'El baile de brazos y cadera que todos conocen.', rarity: 'raro', price: { gold: 760 } },
  { id: 'em_doble_giro', name: 'Pirueta', desc: 'Cuatro vueltas de ballet con la pierna estirada.', rarity: 'epico', price: { gold: 1350 } },
  { id: 'em_espalda', name: 'De espaldas', desc: 'Se da la vuelta y te mira por encima del hombro.', rarity: 'raro', price: { gold: 680 } },
  { id: 'em_cuadrado', name: 'Robot', desc: 'Baile a golpes secos, ángulo a ángulo.', rarity: 'raro', price: { gold: 790 } },
  { id: 'em_corre', name: 'Paso lunar', desc: 'Se desliza hacia atrás como si no hubiera suelo.', rarity: 'raro', price: { gold: 850 } },
  { id: 'em_pulso', name: 'Golpe de pecho', desc: 'Se golpea el pecho y señala al cielo.', rarity: 'epico', price: { gold: 1250 } },
  { id: 'em_guardia', name: 'Desfile', desc: 'Marcha con el arma presentada y media vuelta.', rarity: 'raro', price: { gold: 700 } },
  { id: 'em_rey', name: 'El trono', desc: 'Se sienta en su trono invisible con el arma como cetro.', rarity: 'legendario', price: { hdf: 480 } },
  { id: 'em_sombras', name: 'Boxeo de sombra', desc: 'Directos rápidos sin dejar de moverse.', rarity: 'epico', price: { gold: 1450 } },
  { id: 'em_mirada', name: 'Decepción', desc: 'Mano a la cara y negación con la cabeza.', rarity: 'raro', price: { gold: 650 } },
  { id: 'em_centro', name: 'Aplauso', desc: 'Aplaude con mucha ironía.', rarity: 'epico', price: { gold: 1500 } },
];
export const DEATH_FX: DeathFxDef[] = [
  { id: 'dx_voxel', name: 'Desmontaje', desc: 'El operador se desarma en bloques que rebotan por el suelo.', rarity: 'comun', price: {}, style: 'voxel', colors: ['#9aa8bd', '#5e6b80', '#c9d3e2'], count: 70 },
  { id: 'dx_cenizas', name: 'Cenizas', desc: 'Se deshace desde los pies y el viento se lleva las brasas.', rarity: 'raro', price: { gold: 700 }, style: 'cenizas', colors: ['#ff8a1f', '#ffcf5a', '#3a2a22'], count: 90 },
  { id: 'dx_chispas', name: 'Lluvia de oro', desc: 'Revienta en monedas que saltan y ruedan.', rarity: 'epico', price: { gold: 1500 }, style: 'chispas', colors: ['#ffd76a', '#f5c542', '#fff3c4'], count: 110 },
  { id: 'dx_glitch', name: 'Fallo de red', desc: 'La silueta se corta en franjas, tiembla y se apaga.', rarity: 'epico', price: { gold: 1500 }, style: 'glitch', colors: ['#35d6ff', '#ff3ec9', '#e9f7ff'], count: 80 },
  { id: 'dx_nova', name: 'Supernova', desc: 'Implosiona en un punto y estalla en una onda violeta.', rarity: 'legendario', price: { hdf: 450 }, style: 'nova', colors: ['#b77cff', '#35d6ff', '#ffffff'], count: 120 },
  { id: 'dx_hielo', name: 'Cristal de hielo', desc: 'Queda congelado y se rompe en esquirlas.', rarity: 'raro', price: { gold: 820 }, style: 'hielo', colors: ['#d8f7ff', '#79dfff', '#2d82c8'], count: 96 },
  { id: 'dx_fuego', name: 'Tornado de fuego', desc: 'Un remolino de llamas lo envuelve hacia arriba.', rarity: 'epico', price: { gold: 1580 }, style: 'fuego', colors: ['#ff4027', '#ff9a32', '#5a1609'], count: 125 },
  { id: 'dx_toxico', name: 'Toxina verde', desc: 'Se derrite en un charco que burbujea.', rarity: 'raro', price: { gold: 900 }, style: 'toxico', colors: ['#65ff70', '#1ecb55', '#123e22'], count: 100 },
  { id: 'dx_arcano', name: 'Círculo arcano', desc: 'Tres anillos de runas giran, suben y se cierran.', rarity: 'epico', price: { gold: 1700 }, style: 'arcano', colors: ['#d4b5ff', '#8b5cff', '#4b20a8'], count: 130 },
  { id: 'dx_tormenta', name: 'Tormenta eléctrica', desc: 'Tres rayos caen del cielo sobre el objetivo.', rarity: 'epico', price: { gold: 1650 }, style: 'tormenta', colors: ['#8ff7ff', '#35d6ff', '#2351d8'], count: 115 },
  { id: 'dx_reactor', name: 'Reactor', desc: 'Columna de luz y hongo nuclear.', rarity: 'legendario', price: { hdf: 520 }, style: 'reactor', colors: ['#fff58a', '#ffb52b', '#d94d00'], count: 140 },
  { id: 'dx_prisma', name: 'Prisma', desc: 'Se ordena en un cubo de colores que se abre en ocho.', rarity: 'legendario', price: { hdf: 560 }, style: 'prisma', colors: ['#ff4f8b', '#55dfff', '#f7ff66'], count: 135 },
  { id: 'dx_sombra', name: 'Agujero negro', desc: 'Un vórtice en el suelo se lo traga en espiral.', rarity: 'raro', price: { gold: 940 }, style: 'sombra', colors: ['#606579', '#252936', '#090b12'], count: 92 },
  { id: 'dx_neon', name: 'Teletransporte neón', desc: 'Aros de luz lo borran de abajo arriba.', rarity: 'epico', price: { gold: 1720 }, style: 'neon', colors: ['#ff38c7', '#35d6ff', '#f8ffff'], count: 118 },
  { id: 'dx_sol', name: 'Sol', desc: 'Sus restos forman un sol que lanza rayos.', rarity: 'legendario', price: { hdf: 580 }, style: 'sol', colors: ['#fff1a1', '#ffc13d', '#ff6b1a'], count: 145 },
];
export const EMOTE_BY = Object.fromEntries(EMOTES.map(e => [e.id, e]));
export const DEATH_FX_BY = Object.fromEntries(DEATH_FX.map(e => [e.id, e]));
export type ExpressionKind = 'emote' | 'deathFx';
export const catalogOf = (k: ExpressionKind) => (k === 'emote' ? EMOTE_BY : DEATH_FX_BY) as Record<string, EmoteDef | DeathFxDef>;
/** Los gratuitos se poseen siempre (no hace falta guardarlos). */
export const isFree = (d: { price: { gold?: number; hdf?: number } }) => !d.price.gold && !d.price.hdf;
export const STARTER_EMOTES = EMOTES.filter(isFree).map(e => e.id);
export const STARTER_DEATH_FX = DEATH_FX.filter(isFree).map(e => e.id);
export const DEFAULT_EMOTE = 'em_saludo', DEFAULT_DEATH_FX = 'dx_voxel';
export const RARITY_COLOR: Record<Rarity, string> = { comun: '#9aa3b5', raro: '#35a8ff', epico: '#b77cff', legendario: '#f5c542' };
export const RARITY_NAME: Record<Rarity, string> = { comun: 'Común', raro: 'Raro', epico: 'Épico', legendario: 'Legendario' };
export const emoteDuration = (e: EmoteDef) => (MOVES[e.id] ?? MOVE_DEFAULT).dur;
/** Segundo más representativo del emote (miniaturas). */
export const emoteKey = (e: EmoteDef) => (MOVES[e.id] ?? MOVE_DEFAULT).key;

/* ---- El Ojo de Dios: precio y moneda de cada expresión. Las gratuitas de inicio se quedan como están. ---- */
export const STOCK_EXPRESSIONS: Record<string, { gold?: number; hdf?: number }> = Object.fromEntries([...EMOTES, ...DEATH_FX].map(d => [d.id, { ...d.price }]));
onLive(() => {
  for (const [pre, list] of [['e:', EMOTES], ['x:', DEATH_FX]] as const) for (const d of list) {
    const b = STOCK_EXPRESSIONS[d.id]; if (isFree({ price: b })) continue;
    const cur = currencyOf(pre + d.id, b.hdf ? 'hdf' : 'gold') as 'gold' | 'hdf'; d.price = { [cur]: priceOf(pre + d.id, b.hdf || b.gold || 0) };
  }
});
