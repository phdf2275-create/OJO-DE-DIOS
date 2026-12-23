/** Tipos mínimos del catálogo heredado (weapon-catalog.js). */
export interface ArmoryWeapon { id: string; n: number; name: string; cat: string; rar: string; slot: 'pri' | 'sec' | 'melee'; st: number[]; price: number; shape: string }
export const ARMORY: ArmoryWeapon[];
export const ARMORY_BY: Record<string, ArmoryWeapon>;
export const ARMORY_STARTERS: string[];
export const ARMORY_CATS: Record<string, string>;
export function weaponName(id: string): string;
export function weaponKind(id: string): string | undefined;
export const ARMORY_SKINS: [string, string, number][];
export const HDF_PACKS: { id: string; hdf: number; bonus: number; usd: number; tag?: string; hidden?: boolean }[];
/** Valores de fábrica, sin lo que publica el panel. */
export const STOCK_PRICES: { weapons: Record<string, number>; skins: number[]; rate: number; packs: number[]; theme(id: string): { price: number; cur: string } };
