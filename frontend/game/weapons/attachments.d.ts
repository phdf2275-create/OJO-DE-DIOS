/** Tipos del Taller (attachments.js). */
export interface Mods { opt: Record<string, string>; lv: Record<string, number>; fin: Record<string, string> }
export interface PartOption { id: string; name: string; desc: string; m: string; price: number; /** Precio de fábrica. */ base: number; hidden?: boolean; mag?: number; reload?: number; silent?: number; zoom?: number }
export interface Part { id: string; label: string; ex: number[]; up: string; need: string[]; internal: boolean; opts: PartOption[] }
export interface Spec { id: string; fam: string; base: string; slots: Part[]; by: Record<string, Part> }
export const STATS: string[];
export const FINISHES: Record<string, [string, number, string, string]>;
export const WORKSHOP: { id: string; name: string }[];
export function canMod(id: string): boolean;
export function specOf(id: string): Spec;
export function statsOf(id: string, build: Mods & { off: string[] }): number[];
export function cleanMods(id: string, raw: unknown): Mods | null;
export function modEffects(id: string, mods: unknown): { dmg: number; spread: number; adsSpread: number; range: number; rate: number; kick: number; move: number; mag: number; reload: number; zoom: number; quiet: boolean };
export const CORE_SKINS: string[];
export const STOCK_PAINTS: Record<string, number>;
export function mods(m: string): number[];
export function modKey(s: Spec, slot: string, opt: string): string;
