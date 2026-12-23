/** Arranque de plataforma: se carga en TODAS las páginas antes del script de pantalla.
 *  No cambia nada visual ni de jugabilidad. Instala, según el contexto:
 *   · siempre: compuerta de pausa (rAF/audio) para que los bucles se detengan en pausa;
 *   · sólo en la ventana principal: ciclo de vida, mando, guardado a disco, Steam, config gráfica. */
import { IS_TOP, RUNTIME, DEBUG } from '../core/config/env';
import { installRafGate } from '../core/loop/raf-gate';
import { installContextGuard } from '../engine/three/context-guard';
import { watchGraphicsConfig } from '../core/config/graphics-config';
import { bus } from '../core/events/event-bus';
import { Lifecycle } from './lifecycle/lifecycle';
import { InputService } from './input/input-service';
import { SaveService } from './saves/save-service';
import { steam } from './steam/steam-service';
import { ACCOUNT_NS, SESSION, logout } from './session/session.js';
import { apiUrl } from './cloud/cloud-api';
import { installCloudLogin } from './cloud/cloud-login';
import { CloudSync } from './cloud/cloud-sync';
import { LiveClient, pullLive, showBan } from './live/live-client';
import { installChangeTracker } from './persistence/change-tracker';
import { exportAccount, importAccount, syncAccount } from './persistence/account-repository';
import { LocalAccountStore, RestAccountStore, MemoryAccountStore } from './persistence/account-store';

import { UiAudio, installUiSounds } from './audio/ui-audio';

installRafGate();
installContextGuard();
installChangeTracker(ACCOUNT_NS);
const w = window as any;
if (IS_TOP && !w.__wsrPlatform) {
  const lifecycle = new Lifecycle(); lifecycle.start();
  const input = new InputService(); input.start();
  const saves = new SaveService(); saves.start();
  watchGraphicsConfig();
  w.__wsrPlatform = {
    runtime: RUNTIME, lifecycle, input, saves, steam, bus,
    /** Cuenta: documento listo para la nube. Ej.: __wsrPlatform.account.export() */
    account: { ns: ACCOUNT_NS, export: () => exportAccount(ACCOUNT_NS), import: (d: unknown) => importAccount(d, ACCOUNT_NS),
      sync: (store = new LocalAccountStore()) => syncAccount(ACCOUNT_NS, store), stores: { LocalAccountStore, RestAccountStore, MemoryAccountStore } },
  };
  /* Cuentas en la nube (cloud-config.js). Las cuentas locales, de invitado y de prueba (?p=) no se suben. */
  const cloudPage = location.pathname.split('/').pop() || 'index.html';
  if (cloudPage === 'login.html') { installCloudLogin(); showBan(); if (apiUrl()) void pullLive(); }
  else if (apiUrl() && SESSION?.cloud && SESSION.uid === ACCOUNT_NS) {
    const cloud = new CloudSync(ACCOUNT_NS, {
      idle: () => (document.getElementById('wardrobe')?.hidden ?? false),
      reload: () => { sessionStorage.setItem('wsr.cloud.notice', '1'); location.reload(); },
      notify: message => dispatchEvent(new CustomEvent('wsr:cloud', { detail: message })),
    });
    w.__wsrPlatform.cloud = { sync: cloud, flush: (timeout = 1500) => cloud.push({ timeout }), signOut: async () => { await cloud.signOut(); logout(); } };
    cloud.start();
  }
  /* El Ojo de Dios: configuración en vivo, envíos y avisos (game/live/live.js) */
  if (apiUrl() && cloudPage !== 'login.html') { const live = new LiveClient(() => w.__wsrPlatform.cloud?.flush(8000) ?? Promise.resolve()); live.start(); w.__wsrPlatform.live = live; }
  document.documentElement.dataset.runtime = RUNTIME;
  if (DEBUG) { bus.on('steam:ready', s => console.info('[wsr] steam', s)); console.info('[wsr] plataforma', RUNTIME); }
}
/* Sonido del menú: un solo reproductor en la ventana principal; el lobby y sus pantallas le envían sus gestos.
 * El login conserva el suyo y la partida tiene su propio motor de audio (match-sfx). */
const sndPage = location.pathname.split('/').pop() || 'index.html';
if (sndPage !== 'login.html') {
  if (IS_TOP) w.__wsrAudio ??= new UiAudio(() => sndPage === 'index.html');
  if (sndPage !== 'partida.html') installUiSounds(document, () => { try { return (window.top as any).__wsrAudio; } catch { return undefined; } });
}
export {};

/* ---- UI fija sin scroll ----
   · En el lobby: las pantallas embebidas se escalan desde la resolución de diseño (ui/shared/screen-fit).
   · Una pantalla abierta directamente (tienda.html, pase.html…) se redirige al lobby con #pantalla, porque
     sólo dentro del lobby se puede escalar sin romper 100vh ni los renderers. Para depurar: ?standalone=1. */
import { installScreenFit } from '../ui/shared/screen-fit';
const SCREENS = ['tienda', 'inventario', 'pase', 'perfil', 'misiones', 'eventos', 'ajustes', 'vitrina', 'expresiones', 'taller', 'campo', 'partida'];
if (IS_TOP) {
  const page = location.pathname.split('/').pop()!.replace('.html', '');
  const q = new URLSearchParams(location.search);
  if (SCREENS.includes(page) && !q.has('standalone') && q.get('embed') !== '1') {
    q.delete('embed'); location.replace(`index.html${q.toString() ? '?' + q : ''}#${page}`);
  }
  const host = document.getElementById('wardrobe');
  if (host) installScreenFit(host);
  else if (page === 'index') document.addEventListener('DOMContentLoaded', () => { const h = document.getElementById('wardrobe'); if (h) installScreenFit(h); });
}
