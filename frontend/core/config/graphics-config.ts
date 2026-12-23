/** Configuración gráfica unificada.
 *  FUENTE: el mismo registro que ya usa el Centro de ajustes ('wsr-ajustes-v1' → .a.gfx), sin duplicar datos.
 *  Añade sólo lo que el navegador no puede (V-Sync, ventana/resolución nativa), guardado en 'wsr.desktop.v1'. */
import { bus } from '../events/event-bus';
import { cut } from '../../game/live/live.js';

export type Quality = 'bajo' | 'medio' | 'alto' | 'ultra';
export interface GraphicsConfig {
  quality: Quality;
  /** Escala de render en % (Ajustes › "Escala de resolución"). */
  renderScale: number;
  /** Límite de FPS en partida (0 = sin límite) y en menús. */
  fpsCap: number;
  menuFpsCap: number;
  /** Escritorio: V-Sync. En web el navegador siempre sincroniza rAF con la pantalla. */
  vsync: boolean;
  /** Escritorio: resolución de ventana / pantalla completa. */
  resolution: { width: number; height: number };
  fullscreen: boolean;
  competitiveFx: boolean;
  fov: number;
  filter: string;
  /** Motor de las partidas: Bevy (WebGPU) o el clásico (three.js). */
  engine: 'bevy' | 'clasico';
}
const AJUSTES_KEY = 'wsr-ajustes-v1';
export const DESKTOP_KEY = 'wsr.desktop.v1';
/** Valores por defecto = los mismos que AJ_DEF del lobby y DEF de ajustes (no cambian la estética). */
const DEF: GraphicsConfig = {
  quality: 'alto', renderScale: 100, fpsCap: 120, menuFpsCap: 60, vsync: true,
  resolution: { width: 1920, height: 1080 }, fullscreen: false, competitiveFx: true, fov: 95, filter: 'normal', engine: 'bevy',
};
/** Preset → parámetros de render. Copia de QL del lobby (index.html) para escenas nuevas. */
export const QUALITY_PRESETS: Record<Quality, { pixelRatio: number; shadows: boolean; shadowMap: number; particles: boolean; bloom: boolean }> = {
  bajo:  { pixelRatio: .6,  shadows: false, shadowMap: 512,  particles: false, bloom: false },
  medio: { pixelRatio: .85, shadows: true,  shadowMap: 1024, particles: true,  bloom: true },
  alto:  { pixelRatio: 1,   shadows: true,  shadowMap: 2048, particles: true,  bloom: true },
  ultra: { pixelRatio: Math.min(devicePixelRatio || 1, 2), shadows: true, shadowMap: 4096, particles: true, bloom: true },
};
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

export function getGraphicsConfig(): GraphicsConfig {
  const g = read(AJUSTES_KEY)?.a?.gfx ?? {};
  const d = read(DESKTOP_KEY) ?? {};
  const [rw, rh] = String(g.res ?? '1920x1080').split('x').map(Number);
  return {
    quality: (['bajo', 'medio', 'alto', 'ultra'].includes(g.quality) ? g.quality : DEF.quality) as Quality,
    renderScale: Number(g.scale) || DEF.renderScale,
    fpsCap: Number(g.fps) || 0,
    menuFpsCap: Number(g.menuFps) || 0,
    vsync: d.vsync ?? DEF.vsync,
    resolution: { width: rw || DEF.resolution.width, height: rh || DEF.resolution.height },
    fullscreen: d.fullscreen ?? DEF.fullscreen,
    competitiveFx: g.compFx ?? DEF.competitiveFx,
    fov: Number(g.fov) || DEF.fov,
    filter: g.filter ?? DEF.filter,
    engine: g.engine === 'clasico' || cut('three') ? 'clasico' : 'bevy',   // el panel puede forzar el clásico
  };
}
/** Pixel ratio efectivo = preset × escala (misma fórmula que quality() del lobby). */
export const effectivePixelRatio = (c = getGraphicsConfig()) => QUALITY_PRESETS[c.quality].pixelRatio * c.renderScale / 100;

export function setDesktopOptions(p: Partial<Pick<GraphicsConfig, 'vsync' | 'fullscreen'>>) {
  const cur = read(DESKTOP_KEY) ?? {};
  try { localStorage.setItem(DESKTOP_KEY, JSON.stringify({ ...cur, ...p })); } catch { /* cuota */ }
  (window as any).wsrNative?.desktop?.apply?.({ ...cur, ...p });
  bus.emit('graphics:changed', getGraphicsConfig());
}

/** Notifica cambios: el Centro de ajustes avisa al lobby con 'wsr:ajustes-applied'; otras pestañas con 'storage'. */
export function watchGraphicsConfig() {
  const fire = () => bus.emit('graphics:changed', getGraphicsConfig());
  addEventListener('storage', e => { if (e.key === AJUSTES_KEY || e.key === DESKTOP_KEY) fire(); });
  addEventListener('message', e => { if ((e.data as any)?.type === 'wsr:ajustes-applied') queueMicrotask(fire); });
}
