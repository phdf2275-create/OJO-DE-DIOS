/* WEB STRIKE RIVALS · Catálogo de armas de la armería, monedas, paquetes y ranuras
   Extraído literalmente de wsr-core.js (líneas 610–660).
   No editar la lógica aquí sin actualizar docs/MIGRATION.md. */
import { RARITY, T } from '../cosmetics/themes.js';
import { onLive, priceOf, currencyOf } from '../live/live.js';

/* =====================================================================
   2 · ARMAS (catálogo + modelos, movidos desde el lobby)
   ===================================================================== */
const WEAPON_SLOTS_RAW = [['p','1','Principal'],['s','2','Pistola'],['m','3','Blanca'],['g','4','Granada']];
const WEAPON_LABELS = {p:['Daño','Cadencia','Alcance','Control'],s:['Daño','Cadencia','Alcance','Control'],m:['Daño','Velocidad','Alcance','Control'],g:['Daño','Radio','Duración','Control']};
/* ---- Catálogo de la ARMERÍA: fuente única para lobby, armería y partida ----
   IDs estables w1…w49 (guárdalos tal cual en la BD). Ranuras: pri→p, sec→s, melee→m. */
export const ARMORY_CATS={melee:"Cuerpo a cuerpo",pistola:"Pistola",escopeta:"Escopeta",subfusil:"Subfusil",rifle:"Fusil de asalto",franco:"Francotirador",explosivo:"Explosivo",secreta:"Arma secreta"};
export const ARMORY_RAR={C:["Común","#7d8a9c",400],R:["Raro","#2f86ff",900],E:["Épico","#b04cff",1600],L:["Legendario","#ffa516",2400],S:["Secreto","#ffcf3a",5000]};
export const ARMORY_SKINS=[["normal","Normal",0],["oro","Oro",600],["neon","Neón",900],["magma","Magma",1200]];   // precios en ORO
/* ---- Monedas ----
   HDF (diamante): moneda premium, sólo se obtiene comprándola con dinero real. Compra armas y trajes Épicos/Legendarios/Premium.
   Oro: se gana jugando (misiones, pase, buzón) o cambiando HDF. Compra skins sencillas: apariencias de arma y trajes Raros. */
export const CURRENCY={hdf:{name:'HDF',label:'diamantes HDF'},gold:{name:'Oro',label:'oro'}};
export let GOLD_PER_HDF=10;   // lo puede cambiar el panel (game/live/live.js)
/** Paquetes de diamantes. El cobro lo hace la pasarela de pago en el servidor; el cliente sólo acredita tras confirmarse. */
export const HDF_PACKS=[
  {id:'hdf_500',hdf:500,bonus:0,usd:4.99},
  {id:'hdf_1100',hdf:1000,bonus:100,usd:9.99,tag:'Popular'},
  {id:'hdf_2400',hdf:2000,bonus:400,usd:19.99},
  {id:'hdf_4200',hdf:3400,bonus:800,usd:34.99},
  {id:'hdf_6500',hdf:5000,bonus:1500,usd:49.99,tag:'Mejor valor'},
  {id:'hdf_14000',hdf:10000,bonus:4000,usd:99.99,tag:'Élite'}];
export const themeCost=id=>{const r=RARITY[T[id]?.rarity]||RARITY.comun;return{price:priceOf('t:'+id,r.price),cur:currencyOf('t:'+id,r.cur)}};
const ARMORY_BASE={melee:[55,90,60,10,95],pistola:[40,70,60,40,88],escopeta:[88,40,35,25,65],subfusil:[45,60,90,45,82],rifle:[62,72,72,65,68],franco:[95,92,20,98,40],explosivo:[98,45,15,75,30],secreta:[70,85,65,12,92]};
const ARMORY_RAW=[
["Cuchillo de combate","melee","knife",{},"C"],["Machete táctico","melee","machete",{},"C"],["Hacha táctica","melee","axe",{},"R"],["Katana","melee","katana",{},"E"],["Puñal militar","melee","dagger",{},"C"],["Navaja","melee","folder",{},"C"],["Cuchillo de supervivencia","melee","survival",{},"R"],["Garrote con púas","melee","club",{},"R"],
["Pistola compacta","pistola","pistol",{},"C"],["Revólver táctico","pistola","revolver",{},"R"],
["Escopeta de corredera","escopeta","gun",{rl:60,bl:95,st:"full",mg:"none",pump:1},"C"],["Escopeta recortada","escopeta","gun",{rl:55,bl:50,st:"none",mg:"none",pump:1},"C"],["Escopeta semiautomática","escopeta","gun",{rl:65,bl:85,st:"full",mg:"none",sc:"dot"},"R"],["Escopeta de combate","escopeta","gun",{rl:65,bl:75,st:"fold",mg:"box",sc:"dot"},"R"],["Escopeta de asalto","escopeta","gun",{rl:70,bl:70,st:"full",mg:"drum",sc:"holo"},"E"],
["Subfusil compacto","subfusil","gun",{rl:55,bl:28,st:"fold",mg:"straight"},"C"],["Subfusil silenciado","subfusil","gun",{rl:55,bl:24,st:"fold",mg:"straight",sup:1},"R"],["Micro-SMG","subfusil","gun",{rl:45,bl:16,st:"none",mg:"straight"},"C"],["PDW táctico","subfusil","gun",{rl:65,bl:28,st:"fold",mg:"straight",sc:"dot"},"R"],["Subfusil pesado","subfusil","gun",{rl:70,bl:36,st:"full",mg:"drum"},"E"],
["Fusil de asalto estándar","rifle","gun",{rl:80,bl:55,st:"full",mg:"curved"},"C"],["Carabina táctica","rifle","gun",{rl:75,bl:42,st:"fold",mg:"straight",sc:"dot"},"R"],["Fusil mira holográfica","rifle","gun",{rl:80,bl:50,st:"full",mg:"straight",sc:"holo"},"R"],["Fusil pesado","rifle","gun",{rl:90,bl:60,st:"full",mg:"box",hv:1},"E"],["Fusil bullpup","rifle","gun",{rl:100,bl:36,st:"none",mg:"curved",bp:1,sc:"holo"},"E"],["Fusil con silenciador","rifle","gun",{rl:80,bl:46,st:"full",mg:"straight",sup:1,sc:"dot"},"R"],["Fusil lanzagranadas","rifle","gun",{rl:80,bl:52,st:"full",mg:"curved",gl:1},"E"],["Fusil lanzagranadas MK2","rifle","gun",{rl:85,bl:52,st:"skel",mg:"straight",gl:1,sc:"holo"},"L"],["Rifle de jungla","rifle","gun",{rl:75,bl:52,st:"wood",mg:"curved"},"R"],["Rifle táctico avanzado","rifle","gun",{rl:85,bl:56,st:"skel",mg:"straight",sc:"holo"},"L"],
["Rifle de cerrojo","franco","gun",{rl:70,bl:100,st:"wood",mg:"none",sc:"long"},"R"],["Rifle semiautomático","franco","gun",{rl:75,bl:90,st:"full",mg:"box",sc:"long"},"R"],["Rifle antimaterial","franco","gun",{rl:90,bl:112,st:"skel",mg:"box",sc:"long",hv:1,bip:1},"L"],["Rifle pesado","franco","gun",{rl:85,bl:100,st:"full",mg:"box",sc:"long",hv:1,bip:1},"E"],["Rifle silenciado","franco","gun",{rl:75,bl:72,st:"full",mg:"box",sc:"long",sup:1},"E"],["Rifle tirador DMR","franco","gun",{rl:80,bl:80,st:"full",mg:"straight",sc:"long"},"R"],["Rifle scout","franco","gun",{rl:65,bl:86,st:"skel",mg:"box",sc:"long"},"R"],["Rifle térmico avanzado","franco","gun",{rl:85,bl:92,st:"skel",mg:"box",sc:"therm",bip:1},"L"],
["Lanzagranadas de tambor","explosivo","drumgl",{},"E"],["Lanzagranadas monotiro","explosivo","single",{},"R"],["Lanzagranadas táctico","explosivo","tacgl",{},"E"],["Lanzacohetes moderno","explosivo","rocket",{},"E"],["Lanzamisiles pesado","explosivo","missile",{},"L"],["Ballesta explosiva","explosivo","crossbow",{},"E"],["Cañón pesado","explosivo","cannon",{},"L"],
["Telera de pan","secreta","bread",{},"S"],["Salami Indubeca","secreta","salami",{},"S"],["Rifle Conejita","franco","bunny",{},"S"],["Doble Chuleta-Katana","secreta","steak",{},"S"]];
export const ARMORY=ARMORY_RAW.map((w,i)=>{const h=[...w[0]].reduce((a,c)=>a*31+c.charCodeAt(0)|0,7);
  const st=ARMORY_BASE[w[1]].map((v,k)=>Math.max(5,Math.min(99,v+((h>>(k*3))&15)-7+(w[4]==="L"?4:w[4]==="E"?2:0))));
  return{id:"w"+(i+1),n:i+1,name:w[0],cat:w[1],shape:w[2],o:w[3],rar:w[4],price:ARMORY_RAR[w[4]][2],st,seed:Math.abs(h),slot:w[1]==="pistola"?"sec":(w[1]==="melee"||w[1]==="secreta")?"melee":"pri"}});
export const ARMORY_BY=Object.fromEntries(ARMORY.map(w=>[w.id,w]));
export const ARMORY_STARTERS=['w21','w9','w1'];
export const ARMORY_SLOT={pri:'p',sec:'s',melee:'m'};
/** Modelo 3D del lobby/partida para cada arma de la armería. */
const armoryKind=w=>({escopeta:'shotgun',subfusil:'smg',franco:'sniper',explosivo:'lmg',pistola:'pistol'})[w.cat]||(w.cat==='rifle'?(w.o.hv?'lmg':'rifle'):({axe:'axe',club:'axe',katana:'blade',steak:'blade',bread:'blade',salami:'axe'})[w.shape]||'dagger');
// [id, tipo, modelo, stats(Daño,Cadencia,Alcance,Control), bloqueada, nombre]
const WEAPONS = {p:[],s:[],m:[],
g:[['Frag','Explosiva','nade',[90,70,10,40]],['Humo','Ocultación','nade',[0,90,80,70]],['Fuego','Incendiaria','nade',[60,60,70,50]],['Flash','Cegadora','nade',[0,70,30,80]],['Plasma','Energía','nade',[80,50,40,60]],['Racimo','Múltiple','nade',[96,88,20,30]]]};
for (const w of ARMORY) WEAPONS[ARMORY_SLOT[w.slot]].push([w.id, ARMORY_CATS[w.cat], armoryKind(w), [w.st[0],w.st[2],w.st[3],w.st[1]], !ARMORY_STARTERS.includes(w.id), w.name]);
/* [split] export {…} original movido al barril src/compat/wsr-core.js */
const WEAPON_INDEX = {};
for (const slot in WEAPONS) for (const w of WEAPONS[slot]) WEAPON_INDEX[w[0]] = { slot, kind: w[2], locked: !!w[4], name: w[5] || w[0] };
export const weaponInfo = id => WEAPON_INDEX[id] || null;
export const weaponKind = id => WEAPON_INDEX[id]?.kind;
export const weaponName = id => WEAPON_INDEX[id]?.name || id || '—';


export { WEAPONS, WEAPON_INDEX, WEAPON_LABELS, WEAPON_SLOTS_RAW };

/* ---- El Ojo de Dios: precios, tasa de canje y paquetes que publica el panel. Se parte siempre del valor original. ---- */
const BASE_PRICE = Object.fromEntries(ARMORY.map(w => [w.id, w.price])), BASE_SKIN = ARMORY_SKINS.map(s => s[2]), BASE_RATE = GOLD_PER_HDF, BASE_USD = HDF_PACKS.map(p => p.usd);
/** Valores de fábrica, para que el panel sepa contra qué compara. */
export const STOCK_PRICES = { weapons: BASE_PRICE, skins: BASE_SKIN, rate: BASE_RATE, packs: BASE_USD, theme: id => { const r = RARITY[T[id]?.rarity] || RARITY.comun; return { price: r.price, cur: r.cur }; } };
onLive(c => {
  for (const w of ARMORY) w.price = priceOf('w:' + w.id, BASE_PRICE[w.id]);
  ARMORY_SKINS.forEach((s, i) => { if (i) s[2] = priceOf('s:' + s[0], BASE_SKIN[i]); });
  const rate = c.eco?.tasa; GOLD_PER_HDF = Number.isInteger(rate) && rate >= 1 && rate <= 100 ? rate : BASE_RATE;
  HDF_PACKS.forEach((p, i) => { const o = c.eco?.paq?.[p.id]; p.usd = o?.u > 0 ? o.u : BASE_USD[i]; p.hidden = o?.visible === false; });
});
