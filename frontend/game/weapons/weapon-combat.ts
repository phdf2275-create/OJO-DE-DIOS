/** Comportamiento en partida de cada arma del catálogo: base por categoría, ajustada con sus estadísticas de la Tienda. */
import { ARMORY, ARMORY_BY, ARMORY_STARTERS } from './weapon-catalog.js';
import { modEffects } from './attachments.js';
import { tune } from '../live/live.js';

export interface Combat {
  id: string; cat: string; dmg: number; pellets: number; interval: number; mag: number; reload: number; auto: boolean;
  spread: number; adsSpread: number; range: number; falloff: number; splash: number; zoom: number; melee: boolean; head: number; reserve: number;
  /** Retroceso y velocidad al andar (1 = normal); `quiet`: con supresor. */ kick: number; move: number; quiet: boolean;
}
type Base = Omit<Combat, 'id' | 'cat'>;
const b = (dmg: number, rpm: number, mag: number, reload: number, spread: number, range: number, o: Partial<Base> = {}): Base =>
  ({ dmg, pellets: 1, interval: 60 / rpm, mag, reload, auto: true, spread, adsSpread: spread * .35, range, falloff: .6, splash: 0, zoom: 1.35, melee: false, head: 2, reserve: mag * 4, kick: 1, move: 1, quiet: false, ...o });
const BASE: Record<string, Base> = {
  rifle: b(23, 650, 30, 1.7, .02, 95),
  subfusil: b(17, 900, 32, 1.4, .03, 55, { falloff: .4, zoom: 1.25 }),
  escopeta: b(11, 105, 7, 2, .075, 26, { pellets: 9, falloff: .15, auto: false, adsSpread: .05, zoom: 1.2, head: 1.4 }),
  franco: b(82, 66, 5, 2, .055, 220, { falloff: 1, auto: false, adsSpread: .0008, zoom: 3.6 }),
  explosivo: b(92, 66, 4, 2.3, .016, 90, { falloff: 1, auto: false, splash: 3.4, head: 1 }),
  pistola: b(27, 390, 14, 1.1, .018, 60, { auto: false, reserve: 84 }),
  melee: b(58, 120, 0, 0, 0, 2.3, { melee: true, head: 1.5, zoom: 1 }),
};
/** Lo que distingue a cada arma dentro de su clase. `rpm`, `mag` y `reload` sustituyen al valor de la clase; `dmg` lo multiplica. */
const OWN: Record<string, { rpm?: number; mag?: number; reload?: number; dmg?: number; auto?: boolean }> = {
  w10: { rpm: 260, mag: 6, reload: 1.5, dmg: 1.75 },                                                             // revólver
  w11: { rpm: 95 }, w12: { rpm: 110, mag: 5, reload: 1.7 }, w13: { rpm: 210, dmg: .72 }, w14: { rpm: 190, mag: 8, reload: 1.7, dmg: .76 }, w15: { rpm: 270, mag: 14, reload: 2.2, dmg: .56, auto: true },
  w18: { rpm: 1050, reload: 1.2, dmg: .9 }, w20: { rpm: 780, mag: 50, reload: 1.9, dmg: 1.12 },
  w24: { rpm: 560, mag: 40, reload: 2.1, dmg: 1.18 }, w22: { reload: 1.5 }, w25: { rpm: 720, reload: 1.8, dmg: .94 },
  w31: { rpm: 60 }, w32: { rpm: 170, mag: 10, reload: 1.8, dmg: .62 }, w33: { rpm: 54, reload: 2.4, dmg: 1.2 }, w34: { rpm: 60, reload: 2.2, dmg: 1.1 }, w35: { rpm: 78 }, w36: { rpm: 230, mag: 15, reload: 1.7, dmg: .5 }, w37: { rpm: 84, reload: 1.7, dmg: .92 },
  w39: { rpm: 95, mag: 6, reload: 2.6, dmg: .8 }, w40: { rpm: 60, mag: 1, reload: 1.1, dmg: 1.1 }, w42: { rpm: 60, mag: 1, reload: 1.6, dmg: 1.25 }, w43: { rpm: 54, mag: 1, reload: 1.9, dmg: 1.4 }, w44: { rpm: 80, mag: 3, reload: 1.7, dmg: .8 }, w45: { rpm: 60, mag: 3, dmg: 1.1 },
};
BASE.secreta = BASE.melee;
const mean: Record<string, number[]> = {};
for (const cat of Object.keys(BASE)) {
  const l = ARMORY.filter((w: any) => w.cat === cat);
  mean[cat] = [0, 1, 2, 3].map(i => l.reduce((a: number, w: any) => a + w.st[i], 0) / Math.max(1, l.length));
}

/** Cifras de serie de un arma, antes del Taller: las que se ajustan en caliente desde El Ojo de Dios. */
export interface Stock { dano: number; rpm: number; carg: number; rec: number; caida: number; cab: number }
export function stockOf(id: string): Stock {
  const w: any = ARMORY_BY[id], base = BASE[w.cat], own = OWN[w.id] ?? {}, m = mean[w.cat], k = (i: number, a: number) => 1 + Math.max(-1, Math.min(1, (w.st[i] - m[i]) / 14)) * a;
  return { dano: base.dmg * (own.dmg ?? 1) * k(0, .1), rpm: (own.rpm ?? 60 / base.interval) * k(2, .1), carg: own.mag ?? base.mag, rec: own.reload ?? base.reload, caida: (1 - base.falloff) * 100, cab: base.head };
}
export function combatOf(id: string, mods: any = null): Combat {
  const w: any = ARMORY_BY[id] ?? ARMORY_BY[ARMORY_STARTERS[0]], base = BASE[w.cat], own = OWN[w.id] ?? {}, m = mean[w.cat], s = stockOf(w.id), t = (f: keyof Stock, lo: number, hi: number) => tune(`a.${w.id}.${f}`, s[f], lo, hi);
  const k = (i: number, amount: number) => 1 + Math.max(-1, Math.min(1, (w.st[i] - m[i]) / 14)) * amount;   // ± respecto a la media de su clase
  const e = modEffects(w.id, mods), mag0 = base.melee ? 0 : Math.round(t('carg', 1, 200)), mag = Math.ceil(mag0 * e.mag);
  return { ...base, id: w.id, cat: w.cat, dmg: t('dano', 1, 400) * e.dmg, interval: 60 / t('rpm', 10, 1500) / e.rate, auto: own.auto ?? base.auto, range: base.range * k(3, .12) * e.range, spread: base.spread / k(1, .2) * e.spread, adsSpread: base.adsSpread / k(1, .2) * e.adsSpread,
    falloff: 1 - t('caida', 0, 100) / 100, head: t('cab', 1, 5), mag, reserve: base.melee ? 0 : Math.max(8, Math.round(base.reserve / base.mag * Math.max(mag0, mag))), reload: (base.melee ? 0 : t('rec', .1, 10)) * e.reload, zoom: e.zoom || base.zoom, kick: e.kick, move: base.move * e.move, quiet: e.quiet || !!w.o.sup };
}
/** Arma que llevas en esa ranura si las reglas de la sala la permiten; si no, la primera tuya (o del catálogo) que sí. */
export function allowedWeapon(id: string, owned: string[], cats: string[] | null, slot: 'pri' | 'sec' | 'melee'): string | null {
  const ok = (x: string) => { const w: any = ARMORY_BY[x]; return !!w && w.slot === slot && (!cats || cats.includes(w.cat)); };
  if (ok(id)) return id;
  return owned.find(ok) ?? (ARMORY.find((w: any) => ok(w.id)) as any)?.id ?? null;
}
