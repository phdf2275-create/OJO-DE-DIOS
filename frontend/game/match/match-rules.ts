/** Reglas de partida: colas (Casual, Clasificación, Duelos 4v4), rotación de mapas de clasificación,
 *  cofres con armas por probabilidad y salas privadas configurables.
 *  Lógica pura y determinista (rng inyectable): la misma en cliente, servidor y tests. */

import { onLive } from '../live/live.js';

/** Los mapas que existen de verdad (ver game/maps/map-catalog.ts). */
export const MAP_POOL = ['Estación 07', 'Fortaleza del Cañón', 'Metrópolis en Ruinas', 'Mina de Cristal'] as const;
export type MapName = typeof MAP_POOL[number] | string;
export type Queue = 'casual' | 'ranked' | 'duel4v4' | 'event' | 'private';
export type TeamFormat = '2v2' | '4v4' | '6v6' | '8v8' | 'Libre';
export type Rarity = 'C' | 'R' | 'E' | 'L' | 'S';            // S = Secreto (armas especiales / míticas)
export const FORMAT_MAX: Record<TeamFormat, number> = { '2v2': 4, '4v4': 8, '6v6': 12, '8v8': 16, Libre: 8 };
export const WEAPON_CATS = ['melee', 'pistola', 'escopeta', 'subfusil', 'rifle', 'franco', 'explosivo', 'secreta'] as const;
export type WeaponCat = typeof WEAPON_CATS[number];

export interface ChestRules { enabled: boolean; perMatch: number; spawnChance: number; table: Partial<Record<Rarity, number>>; mythic: boolean }
export interface MatchRules { queue: Queue; format: TeamFormat; maxPlayers: number; mapPool: MapName[]; rotation: 'full' | 'fixed' | 'vote'; ranked: boolean; allowedCats: WeaponCat[]; chests: ChestRules }

/** Clasificación: probabilidades de rareza de los cofres (suman 1). Nunca míticos. */
export const RANKED_CHEST_TABLE: Record<Rarity, number> = { C: .50, R: .32, E: .14, L: .04, S: 0 };
export const QUEUES: Record<Exclude<Queue, 'private'>, MatchRules> = {
  casual:  { queue: 'casual', format: '4v4', maxPlayers: 8, mapPool: [...MAP_POOL], rotation: 'vote', ranked: false, allowedCats: [...WEAPON_CATS].filter(c => c !== 'secreta') as WeaponCat[], chests: { enabled: false, perMatch: 0, spawnChance: 0, table: {}, mythic: false } },
  ranked:  { queue: 'ranked', format: '4v4', maxPlayers: 8, mapPool: [...MAP_POOL], rotation: 'full', ranked: true, allowedCats: [...WEAPON_CATS].filter(c => c !== 'secreta') as WeaponCat[], chests: { enabled: true, perMatch: 3, spawnChance: .7, table: RANKED_CHEST_TABLE, mythic: false } },
  duel4v4: { queue: 'duel4v4', format: '4v4', maxPlayers: 8, mapPool: [...MAP_POOL], rotation: 'vote', ranked: false, allowedCats: [...WEAPON_CATS].filter(c => c !== 'secreta') as WeaponCat[], chests: { enabled: false, perMatch: 0, spawnChance: 0, table: {}, mythic: false } },
  event:   { queue: 'event', format: '4v4', maxPlayers: 8, mapPool: ['Fortaleza del Cañón'], rotation: 'fixed', ranked: false, allowedCats: [...WEAPON_CATS].filter(c => c !== 'secreta') as WeaponCat[], chests: { enabled: true, perMatch: 2, spawnChance: .5, table: { C: .4, R: .35, E: .2, L: .05 }, mythic: false } },
};

/** RNG determinista (mulberry32) para rotaciones/cofres reproducibles (servidor = cliente). */
export function rng(seed: number) { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Rotación COMPLETA: cada ciclo recorre todos los mapas una vez, en orden barajado por ciclo, sin repetir
 *  el mismo mapa entre el final de un ciclo y el principio del siguiente. */
export function rankedMap(matchIndex: number, seasonSeed = 3, pool: readonly MapName[] = MAP_POOL): MapName {
  const n = pool.length, cycle = Math.floor(matchIndex / n), pos = ((matchIndex % n) + n) % n;
  const order = (c: number) => { const a = [...pool], r = rng(seasonSeed * 1000 + c); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  if (n === 2) return order(0)[pos];   // con dos mapas, la única rotación sin repetir es alternarlos
  const cur = order(cycle);
  if (cycle > 0) { const prevLast = order(cycle - 1)[n - 1]; if (cur[0] === prevLast && n > 1) [cur[0], cur[1]] = [cur[1], cur[0]]; }
  return cur[pos];
}

export interface WeaponLite { id: string; cat: string; rar: Rarity | string }
/** Tira la rareza de un cofre según la tabla y elige un arma de esa rareza dentro de las categorías permitidas. */
export function rollChest(weapons: WeaponLite[], rules: Pick<MatchRules, 'allowedCats' | 'chests'>, r: () => number = Math.random): { rarity: Rarity; weapon: string } | null {
  if (!rules.chests.enabled) return null;
  const table = { ...rules.chests.table }; if (!rules.chests.mythic) delete table.S;
  const tot = Object.values(table).reduce((a, b) => a + (b || 0), 0); if (tot <= 0) return null;
  let x = r() * tot, rar: Rarity = 'C';
  for (const k of ['C', 'R', 'E', 'L', 'S'] as Rarity[]) { const p = table[k] || 0; if (x < p) { rar = k; break; } x -= p; }
  const pool = weapons.filter(w => w.rar === rar && (rules.allowedCats as string[]).includes(w.cat) && (rules.chests.mythic || (w.rar !== 'S' && w.cat !== 'secreta')));
  if (!pool.length) return null;
  return { rarity: rar, weapon: pool[Math.floor(r() * pool.length)].id };
}
/** Cofres de una partida: hasta `perMatch`, cada uno aparece con `spawnChance`. */
export function rollMatchChests(weapons: WeaponLite[], rules: MatchRules, r: () => number = Math.random) {
  const out: { rarity: Rarity; weapon: string }[] = [];
  for (let i = 0; i < rules.chests.perMatch; i++) if (r() < rules.chests.spawnChance) { const c = rollChest(weapons, rules, r); if (c) out.push(c); }
  return out;
}

/* ---------------- Salas privadas ---------------- */
export interface PrivateRoom {
  code: string; host: string; format: TeamFormat; map: MapName; maxPlayers: number; allowedCats: WeaponCat[];
  chests: boolean;          // cofres normales (sin míticos)
  mythicChests: false;      // SIEMPRE bloqueados en salas privadas
  inviteOnly: boolean; bans: string[];
  name: string; privacy: Privacy; /** Clave de entrada (privacidad «codigo»). */ pass: string; /** IDs autorizados (privacidad «lista»). */ allow: string[];
  chestRarity: 'epica' | 'comun' | 'rara'; chestRate: 'normal' | 'baja' | 'alta';
  friendlyFire: boolean; radar: boolean; fastRespawn: boolean; /** Vida en %. */ health: number; /** Duración en segundos. */ roundTime: number; attachments: Attachments;
}
export type Privacy = 'publica' | 'amigos' | 'codigo' | 'lista';
export type Attachments = 'todos' | 'hierro' | 'ninguno';
export const HEALTHS = [100, 150, 200, 50] as const, ROUND_TIMES = [180, 90, 120, 300, 600] as const;
const oneOf = <T,>(v: unknown, l: readonly T[], d: T = l[0]): T => (l.includes(v as T) ? v as T : d);
/** Reglas de combate de una sala: lo único que necesita la simulación. Sin valor válido, las de una partida normal. */
export type CombatRules = Pick<PrivateRoom, 'friendlyFire' | 'radar' | 'fastRespawn' | 'health' | 'roundTime' | 'attachments'>;
export function combatRules(r: Partial<CombatRules> | null | undefined): CombatRules {
  return { friendlyFire: r?.friendlyFire === true, radar: r?.radar !== false, fastRespawn: r?.fastRespawn === true, health: oneOf(Number(r?.health), HEALTHS as readonly number[]), roundTime: oneOf(Number(r?.roundTime), ROUND_TIMES as readonly number[], 600), attachments: oneOf(r?.attachments, ['todos', 'hierro', 'ninguno'] as const) };
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Código de invitación: siempre 4 caracteres (el proceso Rust rechaza cualquier otra longitud). */
export const roomCode = () => 'WSR-' + Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
export function sanitizeRoom(r: Partial<PrivateRoom> & { host: string; code?: string }): PrivateRoom {
  const format = (Object.keys(FORMAT_MAX) as TeamFormat[]).includes(r.format as TeamFormat) ? r.format as TeamFormat : '4v4';
  const cats = (r.allowedCats || []).filter(c => (WEAPON_CATS as readonly string[]).includes(c)) as WeaponCat[];
  return {
    code: r.code || roomCode(), host: r.host, format,
    map: (MAP_POOL as readonly string[]).includes(String(r.map)) ? r.map! : MAP_POOL[0],
    maxPlayers: Math.max(2, Math.min(FORMAT_MAX[format], Math.round(Number(r.maxPlayers) || FORMAT_MAX[format]))),
    allowedCats: cats.length ? [...new Set(cats)] : [...WEAPON_CATS].filter(c => c !== 'secreta') as WeaponCat[],
    chests: !!r.chests, mythicChests: false, inviteOnly: r.inviteOnly !== false, bans: [...new Set((r.bans || []).map(String))],
    name: String(r.name ?? '').trim().slice(0, 32), privacy: oneOf(r.privacy, ['publica', 'amigos', 'codigo', 'lista'] as const, r.inviteOnly === false ? 'publica' : 'codigo'), pass: String(r.pass ?? '').trim().slice(0, 32),
    allow: [...new Set((r.allow || []).map(x => String(x).trim().toUpperCase()).filter(Boolean))].slice(0, 64),
    chestRarity: oneOf(r.chestRarity, ['comun', 'epica', 'rara'] as const), chestRate: oneOf(r.chestRate, ['normal', 'baja', 'alta'] as const), ...combatRules(r),
  };
}
export const roomRules = (room: PrivateRoom): MatchRules => ({
  queue: 'private', format: room.format, maxPlayers: room.maxPlayers, mapPool: [room.map], rotation: 'fixed', ranked: false, allowedCats: room.allowedCats,
  chests: { enabled: room.chests, perMatch: 2, spawnChance: { baja: .3, normal: .6, alta: .9 }[room.chestRate], table: ({ comun: { C: .55, R: .3, E: .12, L: .03 }, rara: { R: .62, E: .3, L: .08 }, epica: { E: .75, L: .25 } } as Record<string, Partial<Record<Rarity, number>>>)[room.chestRarity], mythic: false },
});
/** Permisos del anfitrión. Devuelve la sala nueva (inmutable) o un error. */
export function kickFromRoom(room: PrivateRoom, by: string, target: string, ban = false): { ok: true; room: PrivateRoom } | { ok: false; reason: 'not-host' | 'self' } {
  if (by !== room.host) return { ok: false, reason: 'not-host' };
  if (target === room.host) return { ok: false, reason: 'self' };
  return { ok: true, room: ban ? { ...room, bans: [...new Set([...room.bans, target])] } : room };
}
export function canJoin(room: PrivateRoom, playerId: string, players: number, code?: string): { ok: true } | { ok: false; reason: 'banned' | 'full' | 'code' } {
  if (room.bans.includes(playerId)) return { ok: false, reason: 'banned' };
  if (players >= room.maxPlayers) return { ok: false, reason: 'full' };
  if (room.inviteOnly && code !== room.code) return { ok: false, reason: 'code' };
  return { ok: true };
}
export const unbanFromRoom = (room: PrivateRoom, by: string, target: string) => (by === room.host ? { ...room, bans: room.bans.filter(b => b !== target) } : room);

/* ---- El Ojo de Dios: probabilidad de los cofres de armas (partidas clasificatorias) ---- */
export const STOCK_CHEST = { ...RANKED_CHEST_TABLE }, STOCK_CHANCE = QUEUES.ranked.chests.spawnChance;
onLive(c => {
  const k = c.eco?.cofre, r = Array.isArray(k?.r) && k.r.length === 4 && k.r.every((x: unknown) => typeof x === 'number' && x >= 0) ? k.r as number[] : null, sum = r ? r.reduce((a, b) => a + b, 0) : 0;
  Object.assign(RANKED_CHEST_TABLE, STOCK_CHEST, sum > 0 ? { C: r![0] / sum, R: r![1] / sum, E: r![2] / sum, L: r![3] / sum } : {});
  QUEUES.ranked.chests.spawnChance = typeof k?.prob === 'number' ? Math.max(0, Math.min(1, k.prob / 100)) : STOCK_CHANCE;
});
