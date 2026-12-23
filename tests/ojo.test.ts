import { beforeEach, describe, expect, it } from 'vitest';
// @ts-ignore módulo JS
import { setLive, priceOf, isHidden, shopOff, queueOff, maintenance, tune } from '../frontend/game/live/live.js';
import { MemStorage } from './mem-storage';

// el inventario espera un navegador
Object.assign(globalThis, { self: globalThis, localStorage: new MemStorage(), sessionStorage: new MemStorage(), dispatchEvent: () => true, addEventListener: () => {} });
// @ts-ignore módulo JS
const { LoadoutManager: LM } = await import('../frontend/game/loadout/loadout-manager.js');

describe('El Ojo de Dios en el juego', () => {
  beforeEach(() => setLive(1, {}));
  it('sin configuración manda el valor de fábrica', () => {
    expect(priceOf('w:w4', 900)).toBe(900); expect(isHidden('w:w4')).toBe(false); expect(queueOff('ranked')).toBe(false);
  });
  it('precios, descuentos, artículos ocultos y modos cerrados', () => {
    const now = Date.now();
    setLive(2, { items: { 'w:w4': { precio: 500 }, 't:neon': { visible: false } }, corte: { clasif: true }, eventos: [{ id: 1, nombre: 'Rebajas', tipo: 'Tienda', desc: 20, ini: now - 1, fin: now + 1e6, on: true }] });
    expect(priceOf('w:w4', 900)).toBe(400); expect(isHidden('t:neon')).toBe(true); expect(queueOff('ranked')).toBe(true); expect(queueOff('casual')).toBe(false);
  });
  it('valores absurdos no llegan a la partida', () => {
    setLive(3, { f: { sprint: 'x' }, items: { 'w:w4': { precio: -5 } } });
    expect(tune('f.sprint', 45, 0, 100)).toBe(45); expect(priceOf('w:w4', 900)).toBeGreaterThanOrEqual(0);
  });
  it('mantenimiento y pausa de la tienda', () => {
    setLive(4, { corte: { tienda: true }, mant: { t: Date.now() - 1000, min: 5 } });
    expect(shopOff()).toBeTruthy(); expect(maintenance()?.on).toBe(true);
  });
  it('un envío se aplica una sola vez y un saldo nunca baja de cero', () => {
    const g = { id: 71, kind: 'orden', title: '', coins: 30, gold: 40, add: 't:neon', del: null }, c = LM.hdf, o = LM.gold;
    expect(LM.applyGrants([g])).toHaveLength(1); expect(LM.applyGrants([g])).toHaveLength(0);
    expect([LM.hdf, LM.gold]).toEqual([c + 30, o + 40]);
    LM.applyGrants([{ ...g, id: 72, coins: -1e6, gold: 0, add: null }]); expect(LM.hdf).toBe(0);
  });
});
