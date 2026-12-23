export interface LiveGrant { id: number; kind: 'buzon' | 'orden'; title: string; coins: number; gold: number; add: string | null; del: string | null; at: number; exp: number }
export interface LiveEvent { id: string; nombre: string; tipo: string; ini: number; fin: number; on: boolean; premio: string; desc?: number }
export const LIVE_KEY: string, ME_KEY: string, inTest: boolean, SHOP_TEXT: Record<string, string>;
export function cfg(): any;
export function liveRev(): number;
export function onLive(f: (cfg: any) => void): () => void;
export function setLive(rev: number, cfg: unknown): boolean;
export function cut(k: string): boolean;
export function tune(key: string, base: number, lo: number, hi: number): number;
export function sale(now?: number): number;
export function priceOf(key: string, base: number): number;
export function currencyOf(key: string, base: string): string;
export function isHidden(key: string): boolean;
export function shopOff(key?: string): string | null;
export function queueOff(q: string): boolean;
export function events(now?: number): LiveEvent[];
export function xpEvent(): boolean;
export function maintenance(now?: number): { t: number; min: number; on: boolean } | null;
export function muted(): boolean;
export function grantsInBox(): LiveGrant[];
