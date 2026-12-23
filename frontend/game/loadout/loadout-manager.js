/* WEB STRIKE RIVALS · LoadoutManager: perfil persistente, monedas, inventario y sincronización entre contextos
   Extraído literalmente de wsr-core.js (líneas 1187–1214, 1244–1480).
   No editar la lógica aquí sin actualizar docs/MIGRATION.md. */
import { SLOTS, T } from '../cosmetics/themes.js';
import { hash } from '../../engine/three/procedural/materials.js';
import { fullSet } from '../characters/character-parts.js';
import { ARMORY_BY, ARMORY_SKINS, ARMORY_SLOT, GOLD_PER_HDF, HDF_PACKS, WEAPON_INDEX, WEAPON_SLOTS_RAW, themeCost } from '../weapons/weapon-catalog.js';
import { FINISHES, cleanMods, modKey, partKeys, specOf } from '../weapons/attachments.js';
import { ACCOUNT_NS, SESSION, XP_PER_LEVEL, playerCode } from '../../platform/session/session.js';
import { shopOff, ME_KEY } from '../live/live.js';
import { EMOTE_BY, DEATH_FX_BY, STARTER_EMOTES, STARTER_DEATH_FX, DEFAULT_EMOTE, DEFAULT_DEATH_FX, catalogOf, isFree } from '../cosmetics/expressions';

/* =====================================================================
   4 · LoadoutManager — fuente única de verdad
   ---------------------------------------------------------------------
   Modelo PlayerProfile (schema 2) — JSON serializable, listo para una
   tabla/documento en Supabase, Firebase o PlayFab:

   {
     schema: 2,
     playerId: "local-1",            // en BD: uid de auth
     name: "Rival-798",
     rank: { tier:"PLATA", div:2, level:24 },
     wallet: { coins: 2405, gold: 1500 },   // coins = diamantes HDF · gold = oro
     inventory: { themes:[…ids], weapons:[…ids] },
     loadout: {
       suit:    { casco:{theme,color}, visor:…, torso:…, … },   // 10 slots
       weapons: { p:"w21", s:"w9", m:"w1", g:"Frag" },   // IDs de la armería
     armory: { skins:{ w21:["oro"] }, sel:{ w21:"oro" } }, // apariencias compradas / en uso
       emote: null, deathFx: null                                // reservados
     },
     wardrobeSaves: [ {loadout,label} | null ×3 ],
     rev: 17,                        // contador monotónico (last-write-wins)
     updatedAt: 1765843200000
   }

   Flujo:  UI → LoadoutManager.equip*() → valida → rev++ → adapter.save()
           → BroadcastChannel (otros contextos: lobby ↔ iframe vestuario ↔ pestañas)
           → evento 'OnLoadoutUpdated' → applier.apply() + RoomSync.setPlayerProps()
   ===================================================================== */
const PROFILE_KEY = `wsr.profile.v2:${ACCOUNT_NS}`;
const LEGACY_KEY = 'wsr.vestuario.v1';
const STARTER_THEMES = ['tactico','urbano','desierto','artico','jungla','sigilo','neon'];
const DEFAULT_WEAPONS = { p:'w21', s:'w9', m:'w1', g:'Frag' };
const EMOTE_SLOT_COUNT = 6;

function defaultProfile() {
  const n = SESSION?.uid === ACCOUNT_NS && SESSION.name ? String(SESSION.name).slice(0, 16)
          : ACCOUNT_NS === '1' ? 'Rival-798' : `Rival-${(hash(ACCOUNT_NS) % 900) + 100}`;
  return {
    schema: 2, playerId: 'local-' + ACCOUNT_NS, name: n,
    rank: { tier: 'PLATA', div: 2, level: 24 }, xp: 1240, wallet: { coins: 2405, gold: 1500 },
    inventory: { themes: [...STARTER_THEMES], weapons: Object.keys(WEAPON_INDEX).filter(id => !WEAPON_INDEX[id].locked),
                 cosmetics: { emotes: [...STARTER_EMOTES], deathFx: [...STARTER_DEATH_FX] } },
    loadout: { suit: fullSet(ACCOUNT_NS === '1' ? 'tactico' : 'urbano'), weapons: { ...DEFAULT_WEAPONS },
               emote: DEFAULT_EMOTE, emoteSlots: [DEFAULT_EMOTE, null, null, null, null, null], deathFx: DEFAULT_DEATH_FX },
    armory: { skins: {}, sel: {}, mods: {} },
    wardrobeSaves: [null, null, null], rev: 0, updatedAt: Date.now(),
  };
}
/** Valida y repara cualquier dato externo (storage, red o BD). */
export function sanitizeSuit(suit) {
  const out = {};
  for (const sl of SLOTS) {
    const e = suit?.[sl.id], id = e?.theme;
    const ok = id && T[id] && id !== '_maniqui';
    const color = typeof e?.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : null;
    out[sl.id] = ok ? { theme: id, color } : sl.optional ? { theme: null, color: null } : { theme: 'tactico', color: null };
  }
  return out;
}
function sanitizeWeapons(w) {
  const out = {};
  for (const [slot] of WEAPON_SLOTS_RAW) out[slot] = WEAPON_INDEX[w?.[slot]]?.slot === slot ? w[slot] : DEFAULT_WEAPONS[slot];
  return out;
}
export function deserializeProfile(raw) {
  const d = defaultProfile(); if (!raw || typeof raw !== 'object') return d;
  const p = { ...d, ...raw, schema: 2 };
  p.wallet = { coins: Math.max(0, Number(raw.wallet?.coins ?? d.wallet.coins) | 0), gold: Math.max(0, Number(raw.wallet?.gold ?? d.wallet.gold) | 0) };
  p.inventory = { themes: [...new Set([...(raw.inventory?.themes || d.inventory.themes)].filter(id => T[id]))],
                  weapons: [...new Set([...(raw.inventory?.weapons || []), ...d.inventory.weapons].filter(id => WEAPON_INDEX[id]))],
                  /* [expresiones] emotes y efectos de muerte comprados (los gratuitos se poseen siempre) */
                  cosmetics: { emotes: [...new Set([...STARTER_EMOTES, ...(raw.inventory?.cosmetics?.emotes || [])].filter(id => EMOTE_BY[id]))],
                               deathFx: [...new Set([...STARTER_DEATH_FX, ...(raw.inventory?.cosmetics?.deathFx || [])].filter(id => DEATH_FX_BY[id]))] } };
  p.armory = sanitizeArmory(raw.armory, p.inventory.weapons);
  const rawSlots = Array.isArray(raw.loadout?.emoteSlots) ? raw.loadout.emoteSlots : null;
  const legacyEmote = p.inventory.cosmetics.emotes.includes(raw.loadout?.emote) ? raw.loadout.emote : null;
  const usedEmotes = new Set();
  const emoteSlots = Array.from({ length: EMOTE_SLOT_COUNT }, (_, i) => {
    const id = rawSlots?.[i];
    if (!p.inventory.cosmetics.emotes.includes(id) || usedEmotes.has(id)) return null;
    usedEmotes.add(id); return id;
  });
  if (!rawSlots && legacyEmote) emoteSlots[0] = legacyEmote;
  if (legacyEmote && !emoteSlots.includes(legacyEmote)) {
    const slot = emoteSlots.indexOf(null);
    emoteSlots[slot >= 0 ? slot : 0] = legacyEmote;
  }
  if (!emoteSlots.some(Boolean)) emoteSlots[0] = DEFAULT_EMOTE;
  p.loadout = { suit: sanitizeSuit(raw.loadout?.suit), weapons: sanitizeWeapons(raw.loadout?.weapons),
                emote: legacyEmote || emoteSlots.find(Boolean) || DEFAULT_EMOTE, emoteSlots,
                deathFx: p.inventory.cosmetics.deathFx.includes(raw.loadout?.deathFx) ? raw.loadout.deathFx : DEFAULT_DEATH_FX };
  p.wardrobeSaves = [0,1,2].map(i => { const s = raw.wardrobeSaves?.[i]; return s ? { label: String(s.label || '').slice(0, 60), loadout: sanitizeSuit(s.loadout) } : null; });
  p.xp = Math.max(0, Number(raw.xp ?? d.xp) | 0);
  p.rank = { ...d.rank, ...(raw.rank || {}) }; p.rank.level = Math.max(1, p.rank.level | 0);
  p.rev = Number(raw.rev) || 0;
  /* envíos del panel ya aplicados: viajan con el saldo, así no se cobran dos veces */
  p.ojo = [...new Set((Array.isArray(raw.ojo) ? raw.ojo : []).filter(Number.isInteger))].slice(-200);
  return p;
}
export const serializeProfile = p => JSON.stringify(p);
const SKIN_IDS = ARMORY_SKINS.map(s => s[0]).filter(k => k !== 'normal');
function sanitizeArmory(a, owned) {
  const skins = {}, sel = {};
  for (const id in (a?.skins || {})) if (ARMORY_BY[id] && owned.includes(id)) { const l = [...new Set(a.skins[id])].filter(k => SKIN_IDS.includes(k)); if (l.length) skins[id] = l; }
  for (const id in (a?.sel || {})) if (skins[id]?.includes(a.sel[id])) sel[id] = a.sel[id];
  const mods = {}; for (const id in (a?.mods || {})) { const m = owned.includes(id) ? cleanMods(id, a.mods[id]) : null; if (m) mods[id] = m; }
  /* módulos y pinturas del Taller que ya son tuyos; los que traía montados una cuenta de la 0.11 se conservan */
  const parts = new Set((Array.isArray(a?.parts) ? a.parts : []).filter(k => partKeys().has(k))), paints = [...new Set(Array.isArray(a?.paints) ? a.paints : [])].filter(k => Object.hasOwn(FINISHES, k) && !SKIN_IDS.includes(k) && k !== 'normal');
  for (const id in mods) if (Array.isArray(a.mods[id].e)) { for (const k in mods[id].opt) parts.add(modKey(specOf(id), k, mods[id].opt[k])); const f = mods[id].fin.all; if (f && !paints.includes(f)) paints.push(f); }
  return { skins, sel, mods, parts: [...parts], paints };
}

/** Adaptador de persistencia. Para conectar BD crea otro con la misma forma
 *  (p. ej. SupabaseAdapter: load = select by uid, save = upsert … where rev < new.rev). */
export class LocalStorageAdapter {
  constructor(key) { this.key = key; }
  loadSync() {
    try {
      const s = localStorage.getItem(this.key); if (s) return deserializeProfile(JSON.parse(s));
      if (ACCOUNT_NS === '1') {                       // migración desde el vestuario antiguo (v1)
        const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
        if (old?.equipped) { const d = defaultProfile();
          return deserializeProfile({ ...d, wallet: { coins: old.coins ?? d.wallet.coins },
            inventory: { ...d.inventory, themes: old.owned || d.inventory.themes },
            loadout: { ...d.loadout, suit: old.equipped }, wardrobeSaves: old.saves || d.wardrobeSaves }); }
      }
    } catch (e) {}
    return null;
  }
  async load() { return this.loadSync(); }
  async save(p) { try { localStorage.setItem(this.key, serializeProfile(p)); } catch (e) {} }
}

const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

class LoadoutManagerImpl extends EventTarget {
  constructor(adapter) {
    super();
    this.adapter = adapter;
    this.contextId = Math.random().toString(36).slice(2, 10);
    this.profile = adapter.loadSync() || defaultProfile();
    if (!this.profile.rev) { this.profile.rev = 1; adapter.save(this.profile); }
    if ('BroadcastChannel' in self) {
      this.bc = new BroadcastChannel('wsr:' + ACCOUNT_NS);
      this.bc.onmessage = e => { if (e.data?.type === 'profile' && e.data.origin !== this.contextId) this._pull(e.data.origin); };
    } else addEventListener('storage', e => { if (e.key === adapter.key) this._pull('storage'); });
  }
  /* ---------- lectura (siempre copias, nadie muta el estado a mano) ---------- */
  getLoadout() { return clone(this.profile.loadout); }
  get suit() { return clone(this.profile.loadout.suit); }
  get weapons() { return { ...this.profile.loadout.weapons }; }
  get coins() { return this.profile.wallet.coins; }   // diamantes HDF
  get hdf() { return this.profile.wallet.coins; }
  get gold() { return this.profile.wallet.gold; }
  balance(cur) { return cur === 'gold' ? this.gold : this.hdf; }
  get saves() { return clone(this.profile.wardrobeSaves); }
  get name() { return this.profile.name; }
  get rank() { return { ...this.profile.rank }; }
  /** ID público de esta cuenta (para que te busquen y te escriban). */
  get publicId() { return playerCode(ACCOUNT_NS); }
  /** Experiencia dentro del nivel actual (XP_PER_LEVEL por nivel). */
  get xp() { return this.profile.xp | 0; }
  get level() { return this.profile.rank.level | 0; }
  /** Suma XP y sube de nivel. Devuelve { ok, levels } (niveles ganados). */
  grantXp(n) { n = Math.max(0, n | 0); let levels = 0;
    const r = this._mutate(p => { p.xp = (p.xp | 0) + n; while (p.xp >= XP_PER_LEVEL) { p.xp -= XP_PER_LEVEL; p.rank.level++; levels++; } });
    return { ...r, levels }; }
  get ownedThemes() { return [...this.profile.inventory.themes]; }
  get ownedWeapons() { return [...this.profile.inventory.weapons]; }
  /** Apariencias de arma desbloqueadas ('normal' siempre) y la que está en uso. */
  skinsOf(id) { return ['normal', ...(this.profile.armory.skins[id] || [])]; }
  skinSel(id) { return this.profile.armory.sel[id] || 'normal'; }
  /** Módulos y pinturas comprados en el Taller. */
  get workshop() { const a = this.profile.armory; return { parts: [...(a.parts || [])], paints: [...(a.paints || [])] }; }
  /** Compra módulos (claves de modKey) y pinturas por su precio total en oro. */
  purchaseParts({ parts = [], paints = [], gold = 0 } = {}) {
    const off = shopOff() || [...parts.map(k => 'm:' + k), ...paints.map(k => 'f:' + k)].map(shopOff).find(Boolean); if (off) return { ok: false, reason: off };
    if (gold > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: gold - this.gold };
    return this._mutate(p => { p.wallet.gold -= Math.max(0, gold | 0); p.armory.parts = [...(p.armory.parts || []), ...parts]; p.armory.paints = [...(p.armory.paints || []), ...paints]; });
  }
  /** Compra un arma con oro en el Taller (mismo número que su precio de catálogo). */
  purchaseWeaponGold(id) {
    const w = ARMORY_BY[id]; if (!w || this.ownsWeapon(id)) return { ok: false, reason: w ? 'owned' : 'invalid' };
    const off = shopOff('w:' + id); if (off) return { ok: false, reason: off };
    if (w.price > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: w.price - this.gold };
    return this._mutate(p => { p.wallet.gold -= w.price; p.inventory.weapons.push(id); });
  }
  /** Configuración del Taller ({ opt, lv, fin }) o null si el arma va de serie. */
  modsOf(id) { const m = this.profile.armory.mods?.[id]; return m ? clone(m) : null; }
  setMods(id, mods, gold = 0) {   // gold: coste de la mejora, en la misma operación
    if (gold > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: gold - this.gold };
    if (!this.ownsWeapon(id)) return { ok: false, reason: 'locked' };
    const m = cleanMods(id, mods); return this._mutate(p => { p.wallet.gold -= Math.max(0, gold | 0); p.armory.mods ??= {}; if (m) p.armory.mods[id] = m; else delete p.armory.mods[id]; });
  }
  owns(themeId) { return this.profile.inventory.themes.includes(themeId); }
  ownsWeapon(id) { return this.profile.inventory.weapons.includes(id); }
  /** Coste de varios temas separado por moneda: { gold, hdf }. */
  costOf(themeIds) { return themeIds.reduce((a, id) => { const c = themeCost(id); a[c.cur] += c.price; return a; }, { gold: 0, hdf: 0 }); }
  priceOf(themeIds) { return this.costOf(themeIds).hdf; }   // compatibilidad: sólo la parte en HDF
  canAfford(cost) { return (cost.gold || 0) <= this.gold && (cost.hdf || 0) <= this.hdf; }
  lockedIn(suit) { return [...new Set(Object.values(suit).map(e => e?.theme).filter(id => id && !this.owns(id)))]; }
  on(type, fn) { const h = e => fn(e.detail); this.addEventListener(type, h); return () => this.removeEventListener(type, h); }

  /* ---------- escritura ---------- */
  /** Equipa un traje completo. Rechaza piezas no compradas. */
  equipSuit(suit) {
    const s = sanitizeSuit(suit), locked = this.lockedIn(s);
    if (locked.length) return { ok: false, reason: 'locked', locked };
    return this._mutate(p => { p.loadout.suit = s; });
  }
  /** Compra lo que falte y equipa en una sola transacción. */
  purchaseAndEquipSuit(suit) {
    const s = sanitizeSuit(suit), locked = this.lockedIn(s), cost = this.costOf(locked), off = locked.map(id => shopOff('t:' + id)).find(Boolean);
    if (off) return { ok: false, reason: off, cost };
    if (cost.hdf > this.hdf) return { ok: false, reason: 'coins', cur: 'hdf', missing: cost.hdf - this.hdf, cost };
    if (cost.gold > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: cost.gold - this.gold, cost };
    return { ...this._mutate(p => { p.wallet.coins -= cost.hdf; p.wallet.gold -= cost.gold; p.inventory.themes.push(...locked); p.loadout.suit = s; }), cost, bought: locked };
  }
  /** Compra un traje (tema completo) y lo deja en el inventario SIN equiparlo. Usado por la Tienda. */
  purchaseTheme(id) {
    if (!T[id] || id === '_maniqui') return { ok: false, reason: 'invalid' };
    if (this.owns(id)) return { ok: false, reason: 'owned' };
    const off = shopOff('t:' + id); if (off) return { ok: false, reason: off };
    const c = themeCost(id);
    if (c.price > this.balance(c.cur)) return { ok: false, reason: 'coins', cur: c.cur, missing: c.price - this.balance(c.cur) };
    return { ...this._mutate(p => { if (c.cur === 'gold') p.wallet.gold -= c.price; else p.wallet.coins -= c.price; p.inventory.themes.push(id); }), cost: c };
  }
  equipWeapon(slot, id) {
    if (WEAPON_INDEX[id]?.slot !== slot) return { ok: false, reason: 'invalid' };
    if (!this.ownsWeapon(id)) return { ok: false, reason: 'locked' };
    return this._mutate(p => { p.loadout.weapons[slot] = id; });
  }
  /** Compra un arma de la armería (y la equipa en su ranura si equip=true). */
  purchaseWeapon(id, { equip = true } = {}) {
    const w = ARMORY_BY[id]; if (!w) return { ok: false, reason: 'invalid' };
    if (this.ownsWeapon(id)) return { ok: false, reason: 'owned' };
    const off = shopOff('w:' + id); if (off) return { ok: false, reason: off };
    if (w.price > this.hdf) return { ok: false, reason: 'coins', cur: 'hdf', missing: w.price - this.hdf };
    return { ...this._mutate(p => { p.wallet.coins -= w.price; p.inventory.weapons.push(id); if (equip) p.loadout.weapons[ARMORY_SLOT[w.slot]] = id; }), cost: w.price };
  }
  /** Compra una apariencia (Oro, Neón, Magma). equip=false sólo la añade al inventario (Tienda). */
  purchaseWeaponSkin(id, skin, { equip = true } = {}) {
    const sk = ARMORY_SKINS.find(s => s[0] === skin);
    if (!sk || skin === 'normal' || !this.ownsWeapon(id)) return { ok: false, reason: 'invalid' };
    if (this.skinsOf(id).includes(skin)) return { ok: false, reason: 'owned' };
    const off = shopOff('s:' + skin); if (off) return { ok: false, reason: off };
    if (sk[2] > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: sk[2] - this.gold };
    return { ...this._mutate(p => { p.wallet.gold -= sk[2]; (p.armory.skins[id] = p.armory.skins[id] || []).push(skin); if (equip) p.armory.sel[id] = skin; }), cost: sk[2] };
  }
  setWeaponSkin(id, skin) {
    if (!this.skinsOf(id).includes(skin)) return { ok: false, reason: 'locked' };
    return this._mutate(p => { if (skin === 'normal') delete p.armory.sel[id]; else p.armory.sel[id] = skin; });
  }
  /* ---------- expresiones (emotes y efectos de muerte) ---------- */
  get cosmetics() { return this.profile.inventory.cosmetics; }
  ownsCosmetic(kind, id) { const l = kind === 'emote' ? this.cosmetics.emotes : kind === 'deathFx' ? this.cosmetics.deathFx : null; return !!l && l.includes(id); }
  getEmoteSlots() { return [...this.profile.loadout.emoteSlots]; }
  /** Sustituye una de las seis ranuras de la rueda. */
  equipEmoteSlot(slot, id) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= EMOTE_SLOT_COUNT) return { ok: false, reason: 'invalid' };
    if (!this.ownsCosmetic('emote', id)) return { ok: false, reason: 'locked' };
    return this._mutate(p => {
      p.loadout.emoteSlots.forEach((x, i) => { if (i !== slot && x === id) p.loadout.emoteSlots[i] = null; });
      p.loadout.emoteSlots[slot] = id; p.loadout.emote = id;
    });
  }
  /** Equipa un emote o efecto de muerte. Sólo si existe en el catálogo y lo posees. Dispara OnLoadoutUpdated('cosmetics'). */
  equipCosmetic(kind, id) {
    if (!['emote','deathFx'].includes(kind)) return { ok: false, reason: 'invalid' };
    if (!catalogOf(kind)[id]) return { ok: false, reason: 'invalid' };
    if (!this.ownsCosmetic(kind, id)) return { ok: false, reason: 'locked' };
    return this._mutate(p => {
      if (kind === 'emote') {
        let slot = p.loadout.emoteSlots.indexOf(id);
        if (slot < 0) slot = p.loadout.emoteSlots.indexOf(null);
        if (slot < 0) slot = 0;
        p.loadout.emoteSlots[slot] = id;
      }
      p.loadout[kind] = id;
    });
  }
  /** Compra (y equipa) una expresión: cobro y propiedad en un único cambio atómico (no hay compras a medias). */
  purchaseCosmetic(kind, id, { equip = true } = {}) {
    const def = catalogOf(kind)?.[id]; if (!def) return { ok: false, reason: 'invalid' };
    if (this.ownsCosmetic(kind, id)) return equip ? this.equipCosmetic(kind, id) : { ok: true, already: true };
    const off = shopOff((kind === 'emote' ? 'e:' : 'x:') + id); if (off) return { ok: false, reason: off };
    const gold = def.price.gold | 0, hdf = def.price.hdf | 0;
    if (hdf > this.hdf) return { ok: false, reason: 'coins', cur: 'hdf', missing: hdf - this.hdf };
    if (gold > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: gold - this.gold };
    return this._mutate(p => { p.wallet.coins -= hdf; p.wallet.gold -= gold;
      const l = kind === 'emote' ? p.inventory.cosmetics.emotes : p.inventory.cosmetics.deathFx; if (!l.includes(id)) l.push(id);
      if (equip) {
        if (kind === 'emote') {
          let slot = p.loadout.emoteSlots.indexOf(id);
          if (slot < 0) slot = p.loadout.emoteSlots.indexOf(null);
          if (slot < 0) slot = 0;
          p.loadout.emoteSlots[slot] = id;
        }
        p.loadout[kind] = id;
      } });
  }
  /** Regala una expresión (pase, eventos). */
  grantCosmetic(kind, id) { if (!catalogOf(kind)?.[id] || isFree(catalogOf(kind)[id])) return { ok: false, reason: 'invalid' };
    return this._mutate(p => { const l = kind === 'emote' ? p.inventory.cosmetics.emotes : p.inventory.cosmetics.deathFx; if (!l.includes(id)) l.push(id); }); }
  /** Recompensas (pase de temporada, eventos…). */
  grant({ themes = [], weapons = [], coins = 0, gold = 0 } = {}) {
    return this._mutate(p => { p.inventory.themes = [...new Set([...p.inventory.themes, ...themes.filter(id => T[id])])];
      p.inventory.weapons = [...new Set([...p.inventory.weapons, ...weapons.filter(id => WEAPON_INDEX[id])])]; p.wallet.coins += coins | 0; p.wallet.gold += gold | 0; });
  }
  /** Gasta saldo (pase de batalla, saltar niveles…). Devuelve ok:false si no alcanza. */
  spend({ hdf = 0, gold = 0 } = {}) {
    hdf |= 0; gold |= 0; if (hdf < 0 || gold < 0) return { ok: false, reason: 'invalid' };
    if (hdf > this.hdf) return { ok: false, reason: 'coins', cur: 'hdf', missing: hdf - this.hdf };
    if (gold > this.gold) return { ok: false, reason: 'coins', cur: 'gold', missing: gold - this.gold };
    return this._mutate(p => { p.wallet.coins -= hdf; p.wallet.gold -= gold; });
  }
  /** Regala una apariencia de arma (y el arma si aún no la tenía). Usado por el pase de batalla. */
  grantWeaponSkin(id, skin) {
    if (!ARMORY_BY[id] || !ARMORY_SKINS.some(s => s[0] === skin && skin !== 'normal')) return { ok: false, reason: 'invalid' };
    return this._mutate(p => { if (!p.inventory.weapons.includes(id)) p.inventory.weapons.push(id);
      const l = p.armory.skins[id] = p.armory.skins[id] || []; if (!l.includes(skin)) l.push(skin); });
  }
  /** Cambia diamantes HDF por oro (1 HDF = GOLD_PER_HDF de oro). */
  exchangeHdf(hdf) {
    hdf = Math.floor(hdf); if (!(hdf > 0)) return { ok: false, reason: 'invalid' };
    const off = shopOff(); if (off) return { ok: false, reason: off };
    if (hdf > this.hdf) return { ok: false, reason: 'coins', cur: 'hdf', missing: hdf - this.hdf };
    return { ...this._mutate(p => { p.wallet.coins -= hdf; p.wallet.gold += hdf * GOLD_PER_HDF; }), gold: hdf * GOLD_PER_HDF };
  }
  /** Acredita un paquete de diamantes YA COBRADO. En producción lo llama el cliente tras recibir del servidor
   *  el recibo verificado de la pasarela (Stripe, PayPal, tienda de apps); nunca antes del cobro. */
  creditHdfPack(packId, receipt) {
    const pk = HDF_PACKS.find(x => x.id === packId); if (!pk || !receipt) return { ok: false, reason: 'invalid' };
    const off = shopOff() || (pk.hidden ? 'hidden' : null); if (off) return { ok: false, reason: off };
    return { ...this._mutate(p => { p.wallet.coins += pk.hdf + pk.bonus; }), hdf: pk.hdf + pk.bonus, receipt };
  }
  /** Aplica envíos del panel (saldo y artículos). Cada uno, una sola vez. Devuelve los que eran nuevos. */
  applyGrants(list) {
    this._pull('self', true); const fresh = list.filter(g => g && Number.isInteger(g.id) && !this.profile.ojo?.includes(g.id)); if (!fresh.length) return [];
    this._mutate(p => {
      const inv = p.inventory, arm = p.armory, cos = inv.cosmetics, put = (l, id) => { if (!l.includes(id)) l.push(id); };
      const at = key => { const [k, a, b] = String(key ?? '').split(':'); return { k, a, b, rest: String(key ?? '').slice(2) }; };
      for (const g of fresh) {
        p.wallet.coins = Math.max(0, p.wallet.coins + (g.coins | 0)); p.wallet.gold = Math.max(0, p.wallet.gold + (g.gold | 0)); p.ojo = [...(p.ojo || []), g.id];
        const x = at(g.add);
        if (x.k === 'w' && WEAPON_INDEX[x.a]) put(inv.weapons, x.a); else if (x.k === 't' && T[x.a] && x.a !== '_maniqui') put(inv.themes, x.a);
        else if (x.k === 'e' && EMOTE_BY[x.a]) put(cos.emotes, x.a); else if (x.k === 'x' && DEATH_FX_BY[x.a]) put(cos.deathFx, x.a);
        else if (x.k === 's' && ARMORY_BY[x.a] && SKIN_IDS.includes(x.b)) { put(inv.weapons, x.a); put(arm.skins[x.a] ??= [], x.b); }
        else if (x.k === 'm') put(arm.parts ??= [], x.rest); else if (x.k === 'f') put(arm.paints ??= [], x.a);
        const d = at(g.del), not = (l, id) => (l || []).filter(y => y !== id);
        if (d.k === 'w') { inv.weapons = not(inv.weapons, d.a); delete arm.skins[d.a]; delete arm.sel[d.a]; if (arm.mods) delete arm.mods[d.a]; for (const s in DEFAULT_WEAPONS) if (p.loadout.weapons[s] === d.a) p.loadout.weapons[s] = DEFAULT_WEAPONS[s]; }
        else if (d.k === 't') { inv.themes = not(inv.themes, d.a); for (const s in p.loadout.suit) if (p.loadout.suit[s]?.theme === d.a) p.loadout.suit[s] = { theme: 'tactico', color: null }; }
        else if (d.k === 'e') cos.emotes = not(cos.emotes, d.a); else if (d.k === 'x') cos.deathFx = not(cos.deathFx, d.a);
        else if (d.k === 's' && arm.skins[d.a]) { arm.skins[d.a] = not(arm.skins[d.a], d.b); if (arm.sel[d.a] === d.b) delete arm.sel[d.a]; }
        else if (d.k === 'm') arm.parts = not(arm.parts, d.rest); else if (d.k === 'f') arm.paints = not(arm.paints, d.a);
      }
    });
    /* ya no están pendientes en este equipo; el servidor lo sabrá al recibir el perfil */
    try { const me = JSON.parse(localStorage.getItem(ME_KEY) || 'null'); if (me?.grants) { me.grants = me.grants.filter(g => !this.profile.ojo.includes(g.id)); localStorage.setItem(ME_KEY, JSON.stringify(me)); } } catch (e) {}
    return fresh;
  }
  /** ¿Ya se aplicó este envío? */
  hasGrant(id) { return !!this.profile.ojo?.includes(id); }
  setWardrobeSaves(saves) { return this._mutate(p => { p.wardrobeSaves = deserializeProfile({ wardrobeSaves: saves }).wardrobeSaves; }); }

  _mutate(fn) {
    this._pull('self', true);                          // partir siempre de lo último guardado
    const prev = this.profile, next = clone(prev);
    fn(next);
    next.rev = prev.rev + 1; next.updatedAt = Date.now();
    this.profile = deserializeProfile(next);
    this.adapter.save(this.profile);
    this.bc?.postMessage({ type: 'profile', rev: this.profile.rev, origin: this.contextId });
    this._emit(prev, this.contextId);
    return { ok: true };
  }
  _pull(origin, quiet) {
    const fresh = this.adapter.loadSync();
    if (!fresh || fresh.rev <= this.profile.rev) return;
    const prev = this.profile; this.profile = fresh;
    if (!quiet || !same(prev, fresh)) this._emit(prev, origin);
  }
  _emit(prev, origin) {
    const a = prev.loadout, b = this.profile.loadout, changed = [];
    if (!same(a.suit, b.suit)) changed.push('suit');
    if (!same(a.weapons, b.weapons)) changed.push('weapons');
    if (a.emote !== b.emote || !same(a.emoteSlots, b.emoteSlots) || a.deathFx !== b.deathFx) changed.push('cosmetics');
    if (!same(prev.armory?.sel, this.profile.armory?.sel)) changed.push('weaponSkins');
    const detail = { loadout: clone(b), previous: clone(a), changed, origin, local: origin === this.contextId };
    if (changed.length) this.dispatchEvent(new CustomEvent('OnLoadoutUpdated', { detail }));
    this.dispatchEvent(new CustomEvent('OnProfileUpdated', { detail: { profile: clone(this.profile), origin } }));
  }
}
/** Singleton por contexto. Todos los contextos de la misma cuenta se sincronizan. */
export const LoadoutManager = new LoadoutManagerImpl(new LocalStorageAdapter(PROFILE_KEY));


export { same, sanitizeWeapons };
