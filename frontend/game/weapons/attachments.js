/** TALLER DE ARMAS · piezas, módulos, mejoras y reglas. Fuente única: la usan el Taller, el HUD, el modelo 3D y la partida.
 *  Una configuración se guarda en el perfil (profile.armory.mods[id]) como { opt:{pieza:módulo}, lv:{pieza:1..5}, fin:{all:acabado, pieza:acabado} }.
 *    specOf(id)          piezas del arma y módulos de cada una
 *    statsOf(id, b)      [daño, precisión, cadencia, alcance, movilidad, control]
 *    modEffects(id, b)   multiplicadores que aplica la partida (weapon-combat.ts)
 *  El modelo 3D por piezas está en engine/three/models/workshop-model.js. */
import { ARMORY, ARMORY_BY } from './weapon-catalog.js';
import { armoryShape } from './weapon-shapes.js';
import { onLive, priceOf, isHidden } from '../live/live.js';

export const MAX_LV = 5;
export const UP_COST = [0, 40, 80, 140, 220];                 // oro para pasar de nivel n a n+1
export const STATS = ['Daño', 'Precisión', 'Cadencia', 'Alcance', 'Movilidad', 'Control'];
const SK = { da:0, pr:1, ca:2, al:3, mo:4, co:5 };
export const mods = s => { const o = [0,0,0,0,0,0]; for (const m of (s || '').matchAll(/([a-z]{2})([+-]\d+)/g)) o[SK[m[1]]] += +m[2]; return o; };

/* ---------- Primitivas: ['r',x,y,w,h,mat] ['p',puntos,mat] ['c',x,y,largo,radio,mat] ['k',x,y,largo,radio,mat] (muelle) ---------- */
const R = (x,y,w,h,m,dep) => { const q = ['r',x,y,w,h,m]; if (dep) q.dep = dep; return q; };
const P = (p,m,dep) => { const q = ['p',p,m]; if (dep) q.dep = dep; return q; };
const C = (x,y,l,r,m) => ['c',x,y,l,r,m];
const K = (x,y,l,r,m) => ['k',x,y,l,r,m];
export const nums = s => s.split(' ').map(a => a.split(',').map(Number));
export function primBox(q) {
  if (q[0] === 'r') return [q[1],q[2],q[1]+q[3],q[2]+q[4]];
  if (q[0] === 'c' || q[0] === 'k') return [q[1],q[2]-q[4],q[1]+q[3],q[2]+q[4]];
  const p = nums(q[1]), xs = p.map(a => a[0]), ys = p.map(a => a[1]); return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
export const bounds = L => L.map(primBox).reduce((a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])], [1e9,1e9,-1e9,-1e9]);
/** Escala un conjunto de primitivas respecto a un punto. */
export function tf(L, { sx = 1, sy = 1, ox = 0, oy = 0, dx = 0, dy = 0 }) {
  const X = x => ox + (x-ox)*sx + dx, Y = y => oy + (y-oy)*sy + dy;
  return L.map(q => { let n;
    if (q[0] === 'r') n = ['r',X(q[1]),Y(q[2]),q[3]*sx,q[4]*sy,q[5]];
    else if (q[0] === 'p') n = ['p',nums(q[1]).map(a => X(a[0])+','+Y(a[1])).join(' '),q[2]];
    else n = [q[0],X(q[1]),Y(q[2]),q[3]*sx,q[4],q[5]];
    if (q.dep) n.dep = q.dep; return n; });
}

/* ---------- Generadores de forma, reutilizados por todas las familias ---------- */
const stockShape = (t, xr, y) => { const x = xr-46, d = y-36, r = a => tf(a, { dy: d });       // xr: borde derecho · y: borde superior
  return r(({
    tele: [R(x+10,40,36,5,'d'),R(x+6,38,7,26,'s'),R(x+10,57,30,4,'d'),R(x+18,45,4,12,'d'),R(x+12,41,26,1.5,'a')],
    tact: [P(`${x},37 ${xr},36 ${xr},54 ${x+20},56 ${x},68`,'s'),R(x-5,35,8,34,'d'),R(x+8,33,26,5,'b'),R(x+10,46,28,3,'a'),R(x+4,60,10,3,'h')],
    esq: [R(x,37,46,6,'s'),R(x,38,7,30,'s'),R(x,60,30,6,'s'),P(`${x+28},60 ${xr},48 ${xr},55 ${x+28},66`,'s'),R(x-4,36,6,33,'d'),R(x+10,39,28,2,'a')],
    pes: [P(`${x-8},36 ${xr},36 ${xr},56 ${x+18},60 ${x-8},74`,'b'),R(x-14,34,8,42,'d'),R(x,31,30,6,'s'),R(x+2,48,34,3,'a'),R(x+2,64,8,5,'h')],
    sin: [R(xr-5,38,6,16,'d'),R(xr-6,42,3,8,'a')] })[t]); };
const sightShape = (t, xc, y, k = 1) => { const L = 58*k, x = xc-15;                             // y: superficie del raíl
  return ({
    hierro: [R(xc-12,y-6,4,6,'d'),R(xc-13,y-8,1.6,4,'d'),R(xc-8.6,y-8,1.6,4,'d')],
    punto: [R(xc-10,y-9,20,9,'d'),R(xc-7,y-12,14,4,'s'),R(xc-4,y-7,5,4,'a')],
    holo: [R(x,y-4,30,4,'d'),R(x,y-15,5,12,'d'),R(x+25,y-15,5,12,'d'),R(x,y-16,30,3,'s'),R(x+6,y-12,18,7,'a')],
    larga: [R(xc-L*.2,y-4,6,4,'d'),R(xc+L*.15,y-4,6,4,'d'),R(xc-L/2,y-11,L,9,'b'),R(xc-5,y-15,10,4,'s'),R(xc-L/2-6,y-14,12,15,'s'),R(xc+L/2-6,y-16,15,18,'s'),R(xc+L/2+6,y-13,3,13,'a'),R(xc-L/2+8,y-7,L-16,2,'a')],
    termica: [R(xc-16,y-4,34,4,'d'),R(xc-18,y-20,38,17,'s'),R(xc+18,y-22,8,21,'d'),R(xc+24,y-19,3,15,'a'),R(xc-12,y-15,24,6,'a'),R(xc-22,y-16,5,9,'d')] })[t]; };
const muzzleShape = (t, x, yc, h) => { const s = h/12, y = v => yc+(v-6)*s;
  return ({
    sup: [R(x,y(-1),34*s,14*s,'d'),R(x+4*s,y(2),26*s,1.5*s,'h'),R(x+6*s,y(8),22*s,2*s,'a')],
    comp: [R(x,y(-1),16*s,14*s,'s'),R(x+3*s,y(-1),2.5*s,5*s,'a'),R(x+7*s,y(-1),2.5*s,5*s,'a'),R(x+11*s,y(-1),2.5*s,5*s,'a'),R(x+15*s,y(1),3*s,10*s,'d')],
    freno: [R(x,y(0),6*s,12*s,'d'),R(x+6*s,y(-3),5*s,18*s,'s'),R(x+13*s,y(-3),5*s,18*s,'s'),R(x+6*s,y(4),14*s,4*s,'d'),R(x+8*s,y(5),8*s,2*s,'a')],
    apag: [P(`${x},${y(1)} ${x+14*s},${y(-2)} ${x+14*s},${y(2)} ${x+5*s},${y(6)} ${x+14*s},${y(10)} ${x+14*s},${y(14)} ${x},${y(11)}`,'d'),R(x+1*s,y(5),6*s,2*s,'a')] })[t]; };
const underShape = (t, x, y) => ({                                                              // x,y: punto de anclaje, borde superior
    tapa: [R(x,y,20,3,'d'),R(x+3,y+.8,14,1.2,'h')],
    vert: [R(x+2,y,14,4,'d'),P(`${x+4},${y+3} ${x+14},${y+3} ${x+13},${y+25} ${x+5},${y+25}`,'s'),R(x+5,y+10,8,2,'a'),R(x+4,y+24,10,3,'d')],
    ang: [P(`${x-4},${y} ${x+28},${y} ${x+28},${y+4} ${x+8},${y+16} ${x+2},${y+16}`,'s'),R(x+4,y+4,14,2,'a'),R(x-4,y,32,2.5,'d')],
    laser: [R(x,y,24,10,'d'),R(x+3,y+2,12,3,'a'),R(x+24,y+3,4,4,'a'),R(x+4,y+7,10,1.5,'h')],
    bipo: [R(x,y,14,5,'d'),P(`${x+3},${y+4} ${x+8},${y+4} ${x+1},${y+34} ${x-4},${y+34}`,'d',16),P(`${x+7},${y+4} ${x+12},${y+4} ${x+20},${y+33} ${x+15},${y+33}`,'s',16),R(x+3,y+1.5,8,1.5,'a')],
    lanza: [R(x-6,y,58,11,'s'),R(x,y+4,40,3,'a'),R(x+12,y+10,8,10,'d'),R(x+48,y-1,8,13,'d')] })[t];

/* ---------- Módulos por pieza. g(c) recibe { b:caja, L:primitivas de serie, s:spec, w:arma } y devuelve primitivas ---------- */
const O = (id, name, desc, m, price, g, x = {}) => ({ id, name, desc, m, price, g, ...x });
const over = f => c => [...c.L, ...f(c.b, c)];                                                   // de serie + detalles
const yTop = c => c.b[1], yMid = c => (c.b[1]+c.b[3])/2, xMid = c => (c.b[0]+c.b[2])/2;
const strip = (b, k = .5, m = 'a') => R(b[0]+(b[2]-b[0])*.15, b[1]+(b[3]-b[1])*k-1, (b[2]-b[0])*.7, 2, m);
const OPT = {
  culata: [
    O('tele','Telescópica ligera','Se pliega: apuntas antes','mo+6 co-3',70,c=>stockShape('tele',c.s.rs??c.b[2],c.s.sy??c.b[1])),
    O('tact','Táctica ajustable','Apoyo firme al disparar','co+6 pr+2 mo-3',110,c=>stockShape('tact',c.s.rs??c.b[2],c.s.sy??c.b[1])),
    O('esq','Esqueleto','Resistente sin peso de más','mo+3 pr+3 co-1',120,c=>stockShape('esq',c.s.rs??c.b[2],c.s.sy??c.b[1])),
    O('pes','De tirador','Máxima estabilidad','co+9 pr+4 mo-8',160,c=>stockShape('pes',c.s.rs??c.b[2],c.s.sy??c.b[1])),
    O('sin','Sin culata','Muy ágil, difícil de controlar','mo+10 co-9 pr-4',40,c=>stockShape('sin',c.s.rs??c.b[2],c.s.sy??c.b[1]))],
  mira: [
    O('hierro','Alza y punto','Mira abierta, sin estorbos','mo+3 pr-1',30,c=>sightShape('hierro',c.s.mx,c.s.my,c.s.mk)),
    O('punto','Punto rojo','Apunta rápido de cerca','pr+4 mo-1',80,c=>sightShape('punto',c.s.mx,c.s.my,c.s.mk)),
    O('holo','Holográfica','Retícula clara en movimiento','pr+6 mo-2',120,c=>sightShape('holo',c.s.mx,c.s.my,c.s.mk)),
    O('larga','Telescópica 8x','Para tiros muy lejanos','al+8 pr+5 mo-6 ca-1',180,c=>sightShape('larga',c.s.mx,c.s.my,c.s.mk),{zoom:3}),
    O('termica','Térmica','Resalta a los rivales','al+5 pr+7 mo-7',240,c=>sightShape('termica',c.s.mx,c.s.my,c.s.mk),{zoom:2.4})],
  canon: [
    O('corto','Corto','Ideal para interiores','mo+6 ca+3 al-8',70,c=>tf(c.L,{sx:c.s.cs||.72,ox:c.b[0]})),
    O('largo','Largo','La bala llega más lejos','al+8 pr+3 mo-5',110,c=>tf(c.L,{sx:1.24,ox:c.b[0]})),
    O('pesado','Pesado','Aguanta ráfagas largas','pr+4 co+6 mo-6',140,c=>[...tf(c.L,{sy:1.35,oy:c.s.cy??yMid(c)}),R(c.b[2]-14,(c.s.cy??yMid(c))-6,4,12,'s',13)]),
    O('acan','Acanalado','Disipa calor y pesa menos','ca+3 mo+2 al+2 co-2',130,over((b,c)=>[0,1,2,3].map(i=>R(b[2]-(b[2]-b[0])*.42+i*7,(c.s.cy??(b[1]+b[3])/2)-1.2,4,2.4,'a',c.s.cd||11.5))))],
  bocacha: [
    O('sup','Supresor V-01','Los rivales no te oyen de lejos','pr+6 al-3 mo-2',120,c=>muzzleShape('sup',c.b[0],c.s.cy??yMid(c),c.s.bh||12),{silent:1}),
    O('comp','Compensador M-02','El arma sube menos al disparar','pr+3 mo-2 co+9',140,c=>muzzleShape('comp',c.b[0],c.s.cy??yMid(c),c.s.bh||12)),
    O('freno','Freno de boca','Más empuje, más ruido','da+3 co+5 pr-2',130,c=>muzzleShape('freno',c.b[0],c.s.cy??yMid(c),c.s.bh||12)),
    O('apag','Apagallamas','Oculta el fogonazo','pr+2 co+2',50,c=>muzzleShape('apag',c.b[0],c.s.cy??yMid(c),c.s.bh||12))],
  guardamanos: [
    O('lig','Ligero M-LOK','Ranuras abiertas','mo+4 co-2',80,over(b=>[0,1,2].map(i=>R(b[0]+4+i*(b[2]-b[0]-8)/3,b[1]+4,(b[2]-b[0]-8)/3-3,2.4,'h')))),
    O('pes','Pesado con raíl','Peso adelante, menos retroceso','co+5 mo-3',100,over(b=>[R(b[0],b[1]-3,b[2]-b[0],3,'d'),...[0,1,2,3,4].map(i=>R(b[0]+2+i*(b[2]-b[0]-6)/4,b[1]-5,3,2,'d'))])),
    O('refr','Refrigerado','Ráfagas más largas','ca+4 pr-1',120,over(b=>[0,1,2,3].map(i=>R(b[0]+3+i*(b[2]-b[0]-6)/4,b[1]+3,2.5,b[3]-b[1]-6,'a'))))],
  cargador: [
    O('amp','Ampliado','50 % más munición','mo-3 ca+1',90,c=>[...tf(c.L,{sy:1.35,oy:c.b[1]}),R(c.b[0]+1,c.b[1]+(c.b[3]-c.b[1])*1.35-2,c.b[2]-c.b[0],3.5,'d',13)],{mag:1.5}),
    O('rap','De recarga rápida','Cambio en un gesto','mo+3 al-1',80,over(b=>[R(b[0]+2,b[3]-2,b[2]-b[0]-2,5,'d',13),R(b[0]+5,b[3]+2,b[2]-b[0]-8,3,'a',9)]),{reload:.65}),
    O('tam','Tambor','El doble de munición, y su peso','mo-7 co+3',200,c=>{const x=xMid(c)-14,y=c.b[1];return[R(x,y+2,28,26,'s'),R(x+6,y,16,6,'s'),R(x+6,y+8,16,14,'d',13.5),R(x+9,y+11,10,8,'a',15)]},{mag:2.2,reload:1.35}),
    O('perf','Munición perforante','Más daño por bala','da+6 co-4 ca-1',180,over(b=>[R(b[0]+(b[2]-b[0])*.3,b[3]-9,(b[2]-b[0])*.4,2,'a'),R(b[0]+(b[2]-b[0])*.3,b[3]-5,(b[2]-b[0])*.4,2,'a')]))],
  acople: [
    O('tapa','Tapa de raíl','Protege el raíl','mo+1',20,c=>underShape('tapa',c.s.ax,c.s.ay)),
    O('vert','Empuñadura vertical','Sujeta mejor las ráfagas','co+5 mo-1',70,c=>underShape('vert',c.s.ax,c.s.ay)),
    O('ang','Empuñadura angular','Apunta antes sin perder control','co+3 mo+2',90,c=>underShape('ang',c.s.ax,c.s.ay)),
    O('laser','Láser','Precisión al disparar sin apuntar','pr+5 al-1',110,c=>underShape('laser',c.s.ax,c.s.ay)),
    O('bipo','Bípode','Apoyado, casi no se mueve','co+8 mo-6',120,c=>underShape('bipo',c.s.ax,c.s.ay),{only:'gun'}),
    O('lanza','Lanzagranadas','Disparo explosivo secundario','da+7 mo-8',320,c=>underShape('lanza',c.s.ax,c.s.ay),{only:'rifle'})],
  empunadura: [
    O('ergo','Ergonómica','Agarre natural','co+3 pr+2 mo-1',60,over(b=>[R(b[0]-1,b[3]-4,b[2]-b[0]+3,5,'s',12),R(b[0]+(b[2]-b[0])*.35,b[1]+6,(b[2]-b[0])*.3,(b[3]-b[1])*.5,'a',11.5)])),
    O('lig','Aligerada','Hueca por dentro','mo+4 co-2',50,c=>tf(c.L,{sx:.86,ox:xMid(c),sy:.92,oy:yTop(c)})),
    O('rug','Rugosa','No resbala con guantes','pr+3 co+1 mo-1',60,over(b=>[0,1,2,3,4].map(i=>R(b[0]+(b[2]-b[0])*.25,b[1]+5+i*(b[3]-b[1]-9)/5,(b[2]-b[0])*.5,1.4,'h',12))))],
  gatillo: [
    O('lig','Ligero','Dispara con menos presión','ca+5 pr-2',80,over(b=>[R(xx(b),b[1]+3,2,7,'a',4)])),
    O('comp','De competición','Recorrido corto y limpio','pr+4 ca+2 co-2',130,over(b=>[R(xx(b)-1,b[1]+2,3.4,7.5,'h',5),R(b[0],b[3],b[2]-b[0],1.4,'a',9)])),
    O('dos','De dos tiempos','Pensado para tiro preciso','pr+6 ca-3',90,over(b=>[R(xx(b)-2,b[1]+3,1.8,7,'h',4),R(xx(b)+2,b[1]+3,1.8,7,'a',4)]))],
  cerrojo: [
    O('ali','Aligerado','Cicla más rápido','ca+6 co-4',100,over(b=>[0,1,2].map(i=>C(b[0]+6+i*6,(b[1]+b[3])/2,2.4,(b[3]-b[1])/2+.4,'d')))),
    O('ref','Reforzado','Aguanta más presión','da+4 ca-3',130,over(b=>[C(b[0]+2,(b[1]+b[3])/2,(b[2]-b[0])*.35,(b[3]-b[1])/2+.6,'b')])),
    O('cro','Cromado','Se mueve sin fricción','co+3 mo+1',90,c=>c.L.map(q=>{const n=[...q];n[n.length-1]='l';return n}))],
  muelle: [
    O('ref','Reforzado','Absorbe el retroceso','co+4 ca-1',60,over(b=>[C(b[0],(b[1]+b[3])/2,b[2]-b[0],1.3,'l')])),
    O('rap','De retorno rápido','El cerrojo vuelve antes','ca+4 co-2',60,over(b=>[C(b[0]-1,(b[1]+b[3])/2,3,(b[3]-b[1])/2+.3,'a'),C(b[2]-2,(b[1]+b[3])/2,3,(b[3]-b[1])/2+.3,'a')]))],
  cuerpo: [
    O('ali','Aligerado','Fresado: menos peso','mo+5 co-2',120,over(b=>[0,1,2].map(i=>P(slant(b,.2+i*.2),'h')))),
    O('bli','Blindado','Placas extra','co+4 da+2 mo-4',140,over(b=>[R(b[0]+(b[2]-b[0])*.12,b[3]-(b[3]-b[1])*.42,(b[2]-b[0])*.3,(b[3]-b[1])*.3,'s',17),R(b[0]+(b[2]-b[0])*.55,b[3]-(b[3]-b[1])*.42,(b[2]-b[0])*.3,(b[3]-b[1])*.3,'s',17)]))]
};
const xx = b => b[0]+(b[2]-b[0])*.3;
const slant = (b,k) => { const x=b[0]+(b[2]-b[0])*k,h=(b[3]-b[1]),y=b[1]+h*.62,g=h*.2; return `${x+3},${y} ${x+9},${y} ${x+6},${y+g} ${x},${y+g}`; };
/* pieza corredera (pistolas) */
OPT.corredera = [
  O('ven','Ventilada','Ventanas para enfriar el cañón','ca+5 co-2',90,over(b=>[0,1,2].map(i=>R(b[0]+42+i*8,b[1]+2,5,4,'h')))),
  O('pes','Pesada','Amortigua cada disparo','co+6 ca-2 mo-2',100,over(b=>[R(b[0],b[1]-3,b[2]-b[0],3,'s',12),R(b[0]+6,b[3]-4,b[2]-b[0]-12,1.6,'a')])),
  O('com','De competición','Alineada al milímetro','pr+5 mo-1',130,over(b=>[strip(b,.75,'h'),R(b[2]-14,b[1]+2,8,8,'a')]))];
/* cuerpo a cuerpo */
const M_HOJA = [
  O('den','Dentada','Desgarra al salir','da+6 ca-2',110,over((b,c)=>{const n=7,w=(b[2]-b[0])*.62/n;return Array.from({length:n},(_,i)=>{const x=b[0]+6+i*w;return P(`${x},${c.s.ty} ${x+w*.45},${c.s.ty-6} ${x+w*.9},${c.s.ty}`,'l')})})),
  O('lar','Alargada','Golpea desde más lejos','al+8 mo-3',120,c=>tf(c.L,{sx:1.2,ox:c.b[0]})),
  O('vac','Vaciada','Menos metal, más velocidad','ca+7 da-2',90,over(b=>[0,1,2,3].map(i=>R(b[0]+10+i*(b[2]-b[0])*.17,(b[1]+b[3])/2-1.2,(b[2]-b[0])*.11,2.6,'d',5)))),
  O('ene','Filo de energía','Corta sin esfuerzo','da+8 co-3',260,over((b,c)=>[R(b[0]+2,c.s.yb-1.6,(b[2]-b[0])*.78,2.2,'a',4.5)]))];
const M_MANGO = [
  O('cor','Encordado','No se escapa de la mano','co+6',60,over(b=>Array.from({length:7},(_,i)=>R(b[0]+3+i*(b[2]-b[0]-6)/7,b[1]-.8,2.2,b[3]-b[1]+1.6,'s',13)))),
  O('lig','Hueco','Cambias de guardia antes','mo+5 co-2',60,over(b=>[0,1,2].map(i=>R(b[0]+6+i*(b[2]-b[0])/3.4,(b[1]+b[3])/2-1.5,(b[2]-b[0])*.16,3,'h')))),
  O('tac','Táctico','Polímero moldeado','pr+4 ca+1',80,over(b=>[R(b[0]+2,b[3]-1,b[2]-b[0]-4,3.4,'d',12),strip(b,.5,'a')]))];
const M_GUARDA = [
  O('anc','Ancha','Protege la mano al bloquear','co+5 mo-1',60,c=>tf(c.L,{sy:1.35,oy:yMid(c)})),
  O('rec','Recortada','Desenfundas antes','mo+4 co-1',50,c=>tf(c.L,{sy:.72,oy:yMid(c)})),
  O('pin','Con púas','El golpe corto también duele','da+3 co+1 mo-1',110,over(b=>[P(`${b[0]},${b[1]} ${(b[0]+b[2])/2},${b[1]-9} ${b[2]},${b[1]}`,'l'),P(`${b[0]},${b[3]} ${(b[0]+b[2])/2},${b[3]+9} ${b[2]},${b[3]}`,'l')]))];
const M_POMO = [
  O('pes','Pesado','Equilibra la hoja','pr+4 mo-1',50,c=>tf(c.L,{sx:1.5,ox:c.b[2],sy:1.15,oy:yMid(c)})),
  O('rom','Rompecristales','Punta de acero','da+4 mo-1',70,over(b=>[P(`${b[0]},${(b[1]+b[3])/2-4} ${b[0]-11},${(b[1]+b[3])/2} ${b[0]},${(b[1]+b[3])/2+4}`,'l',7)])),
  O('ani','Con anilla','Gira en el dedo','ca+3 mo+2 pr-1',60,over(b=>[R(b[0]-10,(b[1]+b[3])/2-6,2.5,12,'h',4),R(b[0]-10,(b[1]+b[3])/2-6,11,2.5,'h',4),R(b[0]-10,(b[1]+b[3])/2+3.5,11,2.5,'h',4)]))];
const M_ESPIGA = [
  O('com','Completa','Una sola pieza de acero','da+3 co+3 mo-2',90,over(b=>[R(b[0]+1,b[1]-1.4,b[2]-b[0]-2,1.6,'h',5)])),
  O('esq','Fresada','Pesa la mitad','mo+4 da-1',70,over(b=>[0,1,2,3].map(i=>R(b[0]+4+i*(b[2]-b[0]-6)/4,(b[1]+b[3])/2-1,(b[2]-b[0])*.12,2,'a'))))];
const M_PESO = [
  O('ade','Adelantado','Más inercia en el golpe','da+4 ca-2',50,over(b=>[C(b[2]-1,(b[1]+b[3])/2,4,(b[3]-b[1])/2+.5,'b')])),
  O('atr','Atrasado','Más rápido en la mano','ca+4 da-1',50,over(b=>[C(b[0]-3,(b[1]+b[3])/2,4,(b[3]-b[1])/2+.5,'b')]))];
const PAN = [O('tos','Tostada','Cruje al impactar','da+5 mo-1',60,x=>x.L.map(q=>{const n=[...q];n[n.length-1]='d';n.sc=q.sc;return n})),O('dur','De anteayer','Dura como una piedra','da+8 ca-3',110,x=>x.L.map(q=>{const n=[...q];n.sc=(q.sc||1)*1.06;return n}))];

/* ---------- Orden de despiece: explosión (dx,dy hacia arriba) y dependencias (lo que hay que quitar antes) ---------- */
const S = (id, label, ex, up, need, idle) => ({ id, label, ex, up, need: need || [], internal: !!idle });
/* up: [estadística principal, secundaria] que sube al mejorar */
const GUN_SLOTS = bp => [
  S('culata', bp ? 'Cantonera' : 'Culata', [-26,0], 'co mo'), S('cerrojo','Cerrojo',[8,29],'ca da',['mira'],1), S('mira','Mira',[0,50],'pr al'), S('guardamanos','Guardamanos',[26,-2],'co ca',['canon','acople']),
  S('canon','Cañón',[30,24],'al da',['bocacha']), S('bocacha','Bocacha',[50,24],'pr co'),
  S('empunadura','Empuñadura',[-12,-24],'co pr'), S('gatillo','Gatillo',[2,-14],'ca pr'), S('muelle','Muelle',[-8,29],'co ca',['cerrojo'],1), S('cargador','Cargador',[bp?-8:12,-34],'da ca'), S('acople','Acople',[34,-26],'co pr'), S('cuerpo','Cuerpo',[0,0],'mo da')];
const PISTOL_SLOTS = [S('corredera','Corredera',[0,42],'ca pr',['mira','bocacha']), S('mira','Mira',[0,60],'pr al'), S('canon','Cañón',[6,18],'al da',['corredera'],1), S('bocacha','Bocacha',[30,18],'pr co'),
  S('muelle','Muelle',[-4,8],'co ca',['corredera'],1), S('empunadura','Cachas',[-14,-10],'co pr',['cargador']), S('cargador','Cargador',[6,-46],'da ca',[],1), S('gatillo','Gatillo',[10,-14],'ca pr'), S('acople','Acople',[28,-10],'co pr'), S('cuerpo','Armazón',[0,0],'mo da')];
const REV_SLOTS = [S('cerrojo','Martillo',[-10,20],'ca da'), S('cargador','Tambor',[4,32],'da ca'), S('mira','Mira',[24,22],'pr al'), S('canon','Cañón',[26,0],'al da',['bocacha','mira']), S('bocacha','Bocacha',[42,0],'pr co'),
  S('empunadura','Cachas',[-20,-10],'co pr'), S('muelle','Muelle',[4,-34],'co ca',['gatillo'],1), S('gatillo','Gatillo',[16,-16],'ca pr'), S('cuerpo','Armazón',[0,0],'mo da')];
const HEAVY = { culata:S('culata','Culata',[-26,0],'co mo'), cerrojo:S('cerrojo','Cierre',[-2,30],'ca da',['mira'],1), mira:S('mira','Mira',[0,54],'pr al'), guardamanos:S('guardamanos','Palas',[30,0],'al ca',['muelle']), canon:S('canon','Tubo',[34,0],'al da',['bocacha']),
  bocacha:S('bocacha','Boca',[54,0],'pr co'), empunadura:S('empunadura','Empuñadura',[-12,-26],'co pr'), gatillo:S('gatillo','Gatillo',[4,-16],'ca pr'), muelle:S('muelle','Muelle',[2,30],'co ca',['cerrojo'],1), cargador:S('cargador','Recámara',[16,30],'da ca',[],1), acople:S('acople','Acople',[26,-26],'co pr'), cuerpo:S('cuerpo','Cuerpo',[0,0],'mo da') };
const MELEE = { pomo:S('pomo','Pomo',[-22,0],'pr mo'), mango:S('mango','Mango',[0,0],'co mo'), guarda:S('guarda','Guarda',[14,0],'co pr',['hoja']), hoja:S('hoja','Hoja',[34,0],'da al'), espiga:S('espiga','Espiga',[0,26],'da co',['pomo'],1), peso:S('peso','Contrapeso',[0,-26],'ca pr',['pomo'],1), cuerpo:S('cuerpo','Cabeza',[20,0],'da al',['hoja']) };
const MOPT = { hoja:M_HOJA, mango:M_MANGO, guarda:M_GUARDA, pomo:M_POMO, espiga:M_ESPIGA, peso:M_PESO, cuerpo:OPT.cuerpo };

/* ---------- Reparto de cada forma del núcleo por piezas (índices de armoryShape) ---------- */
const seq = (n, a) => Array.from({ length: n }, () => a);
const MAP = {
  pistol: ['corredera','cuerpo','bocacha',...seq(7,'corredera'),...seq(5,'empunadura'),'gatillo','gatillo','cargador','mira','mira','cuerpo'],
  revolver: [...seq(4,'empunadura'),'cuerpo',...seq(6,'cargador'),'canon','canon','canon','mira','cerrojo','gatillo','empunadura','cuerpo'],
  knife: ['pomo',...seq(8,'mango'),'guarda','hoja','hoja','hoja'], machete: [...seq(6,'mango'),'guarda',...seq(4,'hoja')],
  axe: ['mango',...seq(7,'pomo'),'cuerpo','cuerpo','cuerpo','hoja','hoja','hoja','guarda','guarda'],
  katana: [...seq(6,'mango'),'pomo','guarda','guarda','guarda','hoja','hoja','hoja'], dagger: ['pomo',...seq(6,'mango'),'guarda','guarda','guarda','hoja','hoja','hoja'],
  folder: [...seq(4,'mango'),'guarda','guarda','hoja','hoja'], survival: ['pomo','pomo',...seq(7,'mango'),'guarda',...seq(4,'hoja')],
  club: [...seq(7,'mango'),...seq(4,'cuerpo'),...seq(9,'hoja')],
  single: ['culata','culata','cuerpo','cuerpo',...seq(7,'canon'),'bocacha','empunadura','mira','mira','cuerpo'],
  drumgl: ['culata','culata','culata','cuerpo','cuerpo',...seq(7,'cargador'),'canon','canon','bocacha','empunadura','mira','mira'],
  tacgl: ['culata','culata','cuerpo','cuerpo','cuerpo',...seq(6,'canon'),'bocacha','empunadura','acople',...seq(5,'mira')],
  rocket: ['culata','cuerpo','bocacha','bocacha',...seq(4,'cuerpo'),'empunadura','acople','mira','mira','mira','cuerpo','cuerpo'],
  missile: ['culata','cuerpo',...seq(5,'bocacha'),...seq(4,'cuerpo'),'mira','mira','mira','empunadura','acople'],
  crossbow: ['cuerpo','cuerpo','cuerpo','canon','canon','guardamanos','guardamanos','muelle','muelle',...seq(4,'cargador'),'empunadura','mira','mira'],
  cannon: ['culata','culata',...seq(5,'cuerpo'),'canon','canon','canon','bocacha','bocacha','cuerpo','empunadura','mira','mira']
};
const cache = {};
/* nombres propios cuando la pieza no es la habitual */
const SHELL = { amp:['De carga doble','Lleva un proyectil más'], rap:['De carga rápida','Entra en un gesto'], perf:['Perforante','Atraviesa blindaje'] };
const RENAME = { crossbow:{ guardamanos:{ lig:['De carbono','Pesan la mitad'], pes:['Reforzadas','Más tensión, más peso'], refr:['De doble curva','Se tensan antes'] }, muelle:{ ref:['Trenzada','Aguanta más tensión'], rap:['De polímero','Vuelve antes a su sitio'] }, cargador:{ amp:['Carcaj doble','Lleva un virote más'], rap:['De culatín liso','Se carga en un gesto'], perf:['Punta perforante','Atraviesa blindaje'] }, bocacha:{ sup:['Guía silenciosa','Los rivales no te oyen de lejos'], comp:['Guía compensada','El arma sube menos al disparar'], freno:['Guía reforzada','Más empuje, más ruido'] } }, rocket:{ cargador:SHELL }, missile:{ cargador:SHELL }, single:{ cargador:SHELL }, tacgl:{ cargador:SHELL }, cannon:{ cargador:SHELL } };
/** Piezas de serie del arma: { slots:[{id,label,L,opts…}], base, anclajes }. */
export function specOf(id) {
  if (cache[id]) return cache[id];
  const s = buildSpec(id);
  // cada familia puede tener su precio: las opciones se copian para no compartirlas entre armas
  for (const x of s.slots) x.opts = x.opts.map(o => ({ ...o, base: o.price }));
  priceSpec(s); return s;
}
const priceSpec = s => { for (const x of s.slots) for (const o of x.opts) if (o.id !== 'serie') { const k = 'm:' + modKey(s, x.id, o.id); o.price = priceOf(k, o.base); o.hidden = isHidden(k); } };
function buildSpec(id) {
  if (cache[id]) return cache[id];
  const w = ARMORY_BY[id], o = w.o, by = {}, put = (k, ...q) => (by[k] = by[k] || []).push(...q), s = { id, w, fam: w.shape };
  let slots, base = 'cuerpo';
  if (w.shape === 'bread' || w.shape === 'salami') return cache[id] = foodSpec(w, s);
  const prims = armoryShape(w);
  if (w.shape === 'gun') {
    s.fam = w.cat === 'rifle' ? 'rifle' : w.cat;
    const hv = o.hv ? 4 : 0, st = { full:4, fold:4, wood:3, skel:6 }[o.st] || 0; let rs = st ? 56 : 20; if (o.bp) rs = 10;
    const rl = o.rl, re = rs+rl, hg = Math.min(o.bl*.6+10,60), bl = Math.max(o.bl,hg+10), rails = Math.max(0,Math.ceil((rl-20)/6)), slots2 = Math.max(0,Math.floor((hg-8)/14));
    const m = [...seq(st,'culata'),...seq(2+rails+7,'cuerpo'),...seq(4,'empunadura'),...seq(3,'gatillo'),...seq({straight:2,curved:2,box:2,drum:3}[o.mg]||0,'cargador'),...seq(2+slots2,'guardamanos'),...seq(3,'canon'),...seq(o.sup?3:2,'bocacha'),
      ...(o.pump?['cargador',...seq(7,'guardamanos')]:[]),...(o.gl?seq(4,'acople'):[]),...(o.bip?seq(2,'acople'):[]),...seq({dot:3,holo:5,long:8,therm:10}[o.sc]||0,'mira')];
    prims.forEach((q,i) => put(m[i]||'cuerpo',q));
    Object.assign(s, { rs, sy:36, cy:44, cd:11.5, cs:Math.max(.62,(hg+8)/bl), bh:12, mx:rs+rl*.46, my:28-hv, mk:Math.min(1,rl/72), ax:re+Math.min(10,hg*.25), ay:o.pump?58.5:54+hv/2 });
    const gx = o.bp ? rs+rl*.55 : rs+12, mx = o.bp ? rs+12 : rs+rl*.55;
    if (!by.culata) put('culata', R(rs-4,38,5,16,'d'), R(rs-5,43,2,6,'a'));
    if (!by.mira) put('mira', ...sightShape('hierro',s.mx,s.my));
    if (!by.cargador) put('cargador', R(mx-2,54,20,5,'s'), R(mx+2,55.5,12,1.6,'a'));
    if (!by.acople) put('acople', ...underShape('tapa',s.ax,s.ay));
    put('gatillo', R(gx+4,46,18,9,'h',6), C(gx+7,50,2,2.6,'l'));
    put('cerrojo', C(rs+rl*.5,45,rl*.42,4.2,'h'), C(rs+rl*.5+rl*.42,45,4,2.6,'l'), R(rs+rl*.6,40,8,3,'d',9));
    put('muelle', K(rs+6,45,rl*.42,3.2,'l'));
    slots = GUN_SLOTS(o.bp);
  } else if (w.shape === 'pistol') { s.fam = 'pistola';
    prims.forEach((q,i) => put(MAP.pistol[i],q));
    Object.assign(s, { mx:46, my:30, mk:.6, ax:56, ay:52, cy:37, bh:9, cs:.8, cd:7 });
    put('canon', C(44,36,40,3,'l'), R(42,33,12,6,'h',7)); put('muelle', K(24,41.5,54,1.8,'l')); put('cargador', R(18,54,14,27,'h',7), R(19,54,12,3,'l',5)); put('acople', ...underShape('tapa',56,52));
    slots = PISTOL_SLOTS;
  } else if (w.shape === 'revolver') { s.fam = 'pistola';
    prims.forEach((q,i) => put(MAP.revolver[i],q));
    Object.assign(s, { mx:84, my:30, mk:.6, cy:36, bh:10, cd:15, ax:80, ay:46 });
    put('bocacha', R(121,30.5,4,11,'d'), R(122,34,3.4,4,'a',12)); put('muelle', K(28,48,24,2.4,'l')); slots = REV_SLOTS;
  } else if (w.cat === 'melee') { s.fam = 'melee'; base = 'mango';
    prims.forEach((q,i) => put(MAP[w.shape][i]||'hoja',q));
    const mb = bounds(by.mango), y = (mb[1]+mb[3])/2, h = mb[3]-mb[1];
    if (!by.pomo) put('pomo', R(mb[0]-6,mb[1]-1.5,7,h+3,'s'), R(mb[0]-6.5,y-2,3,4,'a'));
    if (!by.guarda) { const b = w.shape === 'club' ? [59,42,5,20] : [mb[2]-2,mb[1]-3,5,h+6]; put('guarda', R(b[0],b[1],b[2],b[3],'s',13), R(b[0]+1.4,b[1]+3,2,b[3]-6,'a')); }
    const L = Math.min(46,mb[2]-mb[0]-6), x0 = w.shape === 'axe' ? 62 : mb[0]+4;
    put('espiga', R(x0,y-2.6,L,5.2,'h',5)); put('peso', C(x0+L*.35,y,12,2.8,'l'), C(x0+L*.35+3,y,6,3,'d'));
    const hb = bounds(by.hoja), top = { axe:34, club:33, katana:43, machete:42 }[w.shape]; s.ty = top ?? (w.shape === 'folder' ? 45 : hb[1]+(w.shape === 'survival' ? 7 : w.shape === 'dagger' ? 2.5 : 0)); s.yb = hb[3];
    slots = ['pomo','espiga','mango','peso','guarda',...(by.cuerpo?['cuerpo']:[]),'hoja'].map(k => MELEE[k]);
    if (w.shape === 'axe') slots = slots.map(x => x.id === 'pomo' ? S('pomo','Agarre',[-8,-24],'pr mo') : x.id === 'hoja' ? { ...x, label:'Filo' } : x.id === 'guarda' ? { ...x, label:'Collarín', ex:[6,24], need:[] } : x);
    if (w.shape === 'club') slots = slots.map(x => x.id === 'hoja' ? { ...x, label:'Púas', ex:[34,34] } : x);
  } else { s.fam = 'pesada';
    prims.forEach((q,i) => put(MAP[w.shape][i]||'cuerpo',q));
    const cb = bounds(by.cuerpo), body = primBox(by.cuerpo.find(q => q[q.length-1] === 'b') || by.cuerpo[0]), ty = (body[1]+body[3])/2, eb = bounds(by.empunadura);
    if (w.shape === 'crossbow') { put('acople', ...underShape('tapa',96,54)); put('bocacha', R(190,40,5,12,'d',12), R(191,44,3,4,'a')); base = 'cuerpo'; }
    put('gatillo', R(eb[2]+2,eb[1]+5,15,3,'d'), R(eb[2]+15,eb[1]-2,3,9,'d'), R(eb[2]+6,eb[1]-1,2,6,'h',4));
    const bw = body[2]-body[0];
    put('cerrojo', C(body[0]+bw*.08,ty,Math.min(26,bw*.36),4.2,'h'), C(body[0]+bw*.08+Math.min(26,bw*.36),ty,3,2.4,'l'));
    if (!by.muelle) put('muelle', K(body[0]+bw*.55,ty,Math.min(26,bw*.36),3.2,'l'));
    if (!by.cargador) { const big = w.shape === 'rocket' || w.shape === 'missile', x = big ? body[0]+bw*.36 : bounds(by.canon)[0]+6, l = big ? bw*.42 : 34, y = big ? ty : bounds(by.canon)[1]+15;
      put('cargador', C(x,y,l,5.4,'b'), C(x+l,y,8,3.6,'a'), C(x+l*.3,y,3,5.6,'a')); }
    if (!by.acople) put('acople', ...underShape('tapa', by.canon ? bounds(by.canon)[0]+16 : 130, by.canon ? bounds(by.canon)[3] : cb[3]));
    if (!by.mira) put('mira', ...sightShape('hierro',body[0]+20,body[1]));
    const mb = bounds(by.mira), zb = bounds(by.bocacha), cn = by.canon && bounds(by.canon), ab = bounds(by.acople);
    Object.assign(s, { mx:(mb[0]+mb[2])/2, my:mb[3], mk:.7, cy:w.shape==='crossbow'?46:(zb[1]+zb[3])/2, bh:w.shape==='crossbow'?11:(zb[3]-zb[1])*.8, ax:ab[0], ay:ab[1], cs:.75, cd:cn?13.6:15.6 });
    if (by.culata) { const b = bounds(by.culata); s.rs = b[2]; s.sy = Math.max(b[1],body[1]); }
    slots = ['culata','cerrojo','mira','guardamanos','canon','bocacha','empunadura','gatillo','muelle','cargador','acople','cuerpo'].filter(k => by[k]).map(k => HEAVY[k]);
    const nm = { crossbow:{ canon:'Riel', muelle:'Cuerda', cargador:'Virote', bocacha:'Guía', cerrojo:'Nuez' }, rocket:{ cargador:'Cohete' }, missile:{ cargador:'Misil' }, drumgl:{ cargador:'Tambor' } }[w.shape] || {};
    const ex = { crossbow:{ muelle:[44,0], cargador:[20,30], canon:[14,-14], bocacha:[62,-6] }, drumgl:{ cargador:[18,0], canon:[40,0], bocacha:[58,0] }, rocket:{ cargador:[14,30], muelle:[-24,48], cerrojo:[-4,30] }, missile:{ cargador:[14,30], muelle:[-24,48], cerrojo:[-4,30] } }[w.shape] || {};
    slots = slots.map(x => { const n = { ...x, label: nm[x.id] || x.label, ex: ex[x.id] || x.ex, need: x.need.filter(k => by[k]) };
      if (w.shape === 'crossbow') { n.need = { guardamanos:['muelle'], muelle:['cargador'], canon:['bocacha','guardamanos','acople'], bocacha:['cargador'] }[x.id] || n.need; n.internal = x.id === 'cerrojo'; }
      if (w.shape === 'drumgl' && x.id === 'cargador') { n.internal = false; n.need = ['canon']; } return n; });
  }
  s.base = base; s.slots = slots.map(x => ({ ...x, L: by[x.id] }));
  for (const x of s.slots) { const b = bounds(x.L);
    const src = w.cat === 'melee' ? MOPT[x.id] : OPT[x.id];
    x.opts = [{ id:'serie', name:'De serie', desc:'La pieza original del arma', m:'', price:0, g:c => c.L }, ...(src || []).filter(q => !sameAsStock(q, x, w))];
    x.b = b; const rn = RENAME[w.shape]?.[x.id]; if (rn) x.opts = x.opts.map(o => rn[o.id] ? { ...o, name:rn[o.id][0], desc:rn[o.id][1] } : o); }
  s.by = Object.fromEntries(s.slots.map(x => [x.id, x])); s.b = bounds(s.slots.flatMap(x => x.L));
  return cache[id] = s;
}
function sameAsStock(q, x, w) { const o = w.o;
  if (q.only === 'gun' && w.shape !== 'gun') return true; if (q.only === 'rifle' && w.cat !== 'rifle') return true;
  if (x.id === 'mira') return q.id === ({ dot:'punto', holo:'holo', long:'larga', therm:'termica' }[o.sc] || (w.shape === 'gun' ? 'hierro' : '')) || (w.shape === 'pistol' && q.id === 'hierro') || (w.cat === 'pistola' && q.id === 'termica');
  if (x.id === 'culata') { if (o.bp) return ['tele','esq','sin'].includes(q.id); return w.shape === 'gun' && q.id === ({ fold:'tele', skel:'esq', none:'sin' }[o.st]); }
  if (x.id === 'bocacha') return !!o.sup && q.id === 'sup' || (w.cat === 'explosivo' && q.id === 'apag');
  if (x.id === 'acople') return q.id === (o.gl ? 'lanza' : o.bip ? 'bipo' : 'tapa') || (w.cat === 'pistola' && q.id !== 'laser');
  if (x.id === 'cargador') return (o.mg === 'drum' && q.id === 'tam') || (w.shape !== 'gun' && q.id === 'tam') || (o.mg === 'none' && q.id === 'tam' && o.pump);
  return false; }
/** Las armas secretas también se desmontan. */
function foodSpec(w, s) { s.fam = 'secreta'; s.base = 'miga'; let sl; const E = (x,y,z,rx,ry,rz,m) => ['e',x,y,z,rx,ry,rz,m];
  if (w.shape === 'bread') sl = [[S('izq','Corteza trasera',[-10,30],'co mo'),[E(113,53,-19,93,28,13,'s')]],[S('miga','Miga',[0,0],'da al'),[E(113,53,0,93,28,15,'b')]],[S('der','Corteza delantera',[10,-30],'co pr'),[E(113,53,19,93,28,13,'s')]],
    [S('hoja','Punta',[34,0],'da al'),[E(186,54,0,26,20,18,'s')]],[S('espiga','Lima escondida',[-30,-12],'da ca',['der'],1),[R(70,50,84,6,'l',5),R(56,48,16,10,'d',8)]]];
  else sl = [[S('izq','Punta trasera',[-22,0],'co mo'),[E(38,56,0,17.6,22,22,'s'),R(1,52,18,4,'d',4)]],[S('miga','Tripa',[0,0],'da al'),[C(38,56,160,22,'b')]],[S('der','Etiqueta',[0,38],'co pr'),[C(92,56,44,22.8,'lb'),C(94,56,4,23.3,'au'),C(130,56,4,23.3,'au')]],
    [S('hoja','Punta delantera',[22,0],'da al'),[E(198,56,0,17.6,22,22,'s'),R(217,52,18,4,'d',4)]],[S('espiga','Varilla secreta',[0,-36],'da ca',['izq'],1),[C(60,56,110,4,'l'),C(56,56,8,6,'d')]]];
  s.slots = sl.map(([x, L]) => ({ ...x, L })); s.b = w.shape === 'bread' ? [20,25,212,81] : [1,34,235,78];
  for (const x of s.slots) { x.b = bounds2(x.L);
    x.opts = [{ id:'serie', name:'Receta original', desc:'Tal como salió del horno', m:'', price:0, g:c => c.L }, ...PAN, O('oro2','Glaseada','Brilla antes de golpear','pr+4 co+3 mo-2',90,c=>c.L.map(q=>{const n=[...q];n[n.length-1]='a';return n}))]; if (w.shape === 'salami') { x.opts[0].desc = 'Curada como siempre'; x.opts[1].name = 'Ahumada'; x.opts[1].desc = 'Golpe con carácter'; x.opts[2].name = 'Extracurada'; } if (x.id === 'espiga') x.opts = x.opts.slice(0,1).concat(M_ESPIGA.map(q => ({ ...q, g: c => c.L.map(a => { const n = [...a]; n[n.length-1] = q.id === 'com' ? 'a' : 'h'; return n; }) }))); }
  s.by = Object.fromEntries(s.slots.map(x => [x.id, x])); return s; }
const bounds2 = L => L.map(q => q[0] === 'e' ? [q[1]-q[4],q[2]-q[5],q[1]+q[4],q[2]+q[5]] : primBox(q)).reduce((a,b) => [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[2],b[2]),Math.max(a[3],b[3])]);

/* ---------- Estado y cálculo ---------- */
export const newBuild = () => ({ opt:{}, lv:{}, fin:{ all:'normal' }, off:[] });
export const optOf = (sl, b) => sl.opts.find(o => o.id === b.opt[sl.id]) || sl.opts[0];
export const lvOf = (b, k) => Math.min(MAX_LV, Math.max(1, b.lv[k] | 0 || 1));
/** Lo que aporta una pieza por estar al nivel n. Cada nivel +1 principal; en 3 y 5, +1 secundaria. */
export function upBonus(sl, n) { const [a, c] = sl.up.split(' ').map(k => SK[k]), o = [0,0,0,0,0,0]; o[a] += n-1; o[c] += (n >= 3) + (n >= 5); return o; }
export const modKey = (s, slot, opt) => `${s.fam}:${slot}:${opt}`;                               // un módulo comprado vale para toda la familia
export const baseStats = w => [...w.st, Math.max(8, Math.min(95, Math.round({ melee:70, pistola:58, escopeta:36, subfusil:52, rifle:54, franco:44, explosivo:32, secreta:60 }[w.cat] + (w.seed%13) - 6)))];
export function statsOf(id, b) { const s = specOf(id), t = baseStats(s.w);
  for (const sl of s.slots) { if (b.off.includes(sl.id)) { const [a, c] = sl.up.split(' ').map(k => SK[k]); t[a] -= 9; t[c] -= 4; continue; } const m = mods(optOf(sl, b).m), u = upBonus(sl, lvOf(b, sl.id)); for (let i = 0; i < 6; i++) t[i] += m[i]+u[i]; }
  return t.map(v => Math.max(1, Math.min(125, v))); }
export const power = st => Math.round(st.reduce((a, v, i) => a + v*[2.2,1.8,1.7,1.4,1.4,1.5][i], 0));
/** Orden real de desmontaje: para quitar `k` antes hay que quitar lo que lo sujeta. */
export function removalOrder(s, k, off = []) { const out = [], go = x => { if (off.includes(x) || out.includes(x)) return; s.by[x].need.forEach(n => s.by[n] && go(n)); out.push(x); }; if (k !== s.base) go(k); return out; }
/** Para volver a poner `k` hay que montar antes las piezas que van debajo. */
export function installOrder(s, k, off) { const out = [], go = x => { if (!off.includes(x) || out.includes(x)) return; for (const y of off) if (y !== x && removalOrder(s, y).includes(x)) { /* y va debajo de x */ go(y); } out.push(x); }; go(k); return out; }

/* ---------- Acabados: los cuatro del juego + tres pinturas del taller ---------- */
export const FINISHES = { normal:['De serie',0,'#8c99ab','#19d3ff'], artico:['Ártico',250,'#eef4fa','#7fb7e6'], desierto:['Desierto',250,'#d0a468','#7a5a34'], obsidiana:['Obsidiana',350,'#2c2440','#b46bff'], oro:['Oro',600,'#e0ae32','#fff1a8'], neon:['Neón',900,'#262b58','#24e6ff'], magma:['Magma',1200,'#3b1c14','#ff5a1a'] };
export const CORE_SKINS = ['normal','oro','neon','magma'];
/** Mapa estable para compartir un plano como código corto. */
export function encodePlan(id, b) { const s = specOf(id); return 'WSR1-' + id.slice(1) + '-' + s.slots.map(sl => { const i = sl.opts.indexOf(optOf(sl, b)); return i.toString(36); }).join('') + '-' + Object.keys(FINISHES).indexOf(b.fin.all || 'normal').toString(36); }
export function decodePlan(code) { const m = /^\s*WSR1-(\d+)-([0-9a-z]+)-([0-9a-z])\s*$/i.exec(code || ''); if (!m || !ARMORY_BY['w'+m[1]]) return null; const id = 'w'+m[1], s = specOf(id); if (m[2].length !== s.slots.length) return null; const opt = {};
  for (let i = 0; i < s.slots.length; i++) { const o = s.slots[i].opts[parseInt(m[2][i],36)]; if (!o) return null; if (o.id !== 'serie') opt[s.slots[i].id] = o.id; } return { id, opt, fin: Object.keys(FINISHES)[parseInt(m[3],36)] || 'normal' }; }

let KEYS = null;
/** Todas las claves de módulo que existen (para validar el perfil). */
export const partKeys = () => KEYS ??= new Set(WORKSHOP.flatMap(w => { const x = specOf(w.id); return x.slots.flatMap(sl => sl.opts.slice(1).map(o => modKey(x, sl.id, o.id))); }));

/* ---------- Lo que se guarda y lo que cambia en partida ---------- */
/** Conejita y Doble Chuleta son de una pieza: no pasan por el Taller. */
export const canMod = id => { const w = ARMORY_BY[id]; return !!w && w.shape !== 'bunny' && w.shape !== 'steak'; };
export const WORKSHOP = ARMORY.filter(w => canMod(w.id));
/* Configuraciones de la 0.11 ({ e:[bocacha, cañón, mira, culata, acople, cargador], f }) → módulos equivalentes. */
const OLD = [['bocacha','sup','comp'],['canon','largo','acan'],['mira','punto','holo'],['culata','tele','tact'],['acople','vert','ang'],['cargador','amp','rap']];
/** Repara cualquier dato externo. null = arma de serie. */
export function cleanMods(id, raw) {
  if (!canMod(id) || !raw || typeof raw !== 'object') return null;
  if (Array.isArray(raw.e)) { const opt = {}; OLD.forEach(([k, a, b], i) => { const v = raw.e[i]; if (v === 1 || v === 2) opt[k] = v === 1 ? a : b; }); raw = { opt, fin: { all: raw.f } }; }
  const s = specOf(id), opt = {}, lv = {}, fin = {}, ok = f => typeof f === 'string' && f !== 'normal' && Object.hasOwn(FINISHES, f);
  for (const x of s.slots) {
    const o = raw.opt?.[x.id], n = Math.floor(Number(raw.lv?.[x.id])); if (o && o !== 'serie' && x.opts.some(q => q.id === o)) opt[x.id] = o;
    if (n > 1) lv[x.id] = Math.min(MAX_LV, n); if (raw.fin?.[x.id] === 'normal' || ok(raw.fin?.[x.id])) fin[x.id] = raw.fin[x.id];
  }
  if (ok(raw.fin?.all)) fin.all = raw.fin.all;
  return Object.keys(opt).length || Object.keys(lv).length || Object.keys(fin).length ? { opt, lv, fin } : null;
}
/** Acabado que se ve: la apariencia elegida en el Inventario manda sobre la pintura del Taller. */
export const finOf = (b, skin = 'normal') => ({ ...b.fin, all: skin !== 'normal' ? skin : CORE_SKINS.includes(b.fin?.all) ? 'normal' : b.fin?.all || 'normal' });
/** Piezas ya montadas, en el dibujo del arma (silueta del HUD). */
export function partsOf(id, b) { const s = specOf(id); return s.slots.filter(x => !x.internal).sort((a, c) => (a.id === s.base ? -1 : 0) - (c.id === s.base ? -1 : 0)).flatMap(x => optOf(x, b).g({ b: x.b, L: x.L, s, w: s.w })); }
const NONE = () => ({ dmg: 1, spread: 1, adsSpread: 1, range: 1, rate: 1, kick: 1, move: 1, mag: 1, reload: 1, zoom: 0, quiet: false });
/** Cada punto que el Taller suma o quita a las barras se nota en la partida; los módulos especiales cambian cargador, recarga, mira y ruido. */
export function modEffects(id, raw) {
  const b = raw?.off ? raw : cleanMods(id, raw), c = NONE(); if (!b) return c;
  const s = specOf(id), base = baseStats(s.w), d = statsOf(id, { off: [], ...b }).map((v, i) => v - base[i]), k = (i, x) => Math.max(.55, 1 + d[i] * x);
  c.dmg = k(0, .006); c.spread = c.adsSpread = 1 / k(1, .014); c.rate = k(2, .008); c.range = k(3, .01); c.move = Math.max(.86, Math.min(1.14, 1 + d[4] * .004)); c.kick = 1 / k(5, .016);
  for (const x of s.slots) { const o = optOf(x, b); if (o.mag) c.mag *= o.mag; if (o.reload) c.reload *= o.reload; if (o.silent) c.quiet = true; if (x.id === 'mira' && o.id !== 'serie') c.zoom = o.zoom || { hierro: 1.3, holo: 1.7 }[o.id] || 1.5; }
  return c;
}

/* ---- El Ojo de Dios: precios de módulos y pinturas ---- */
export const STOCK_PAINTS = Object.fromEntries(Object.entries(FINISHES).map(([k, f]) => [k, f[1]]));
onLive(() => {
  for (const id in cache) priceSpec(cache[id]);
  for (const k in FINISHES) FINISHES[k][1] = CORE_SKINS.includes(k) ? (k === 'normal' ? 0 : priceOf('s:' + k, STOCK_PAINTS[k])) : priceOf('f:' + k, STOCK_PAINTS[k]);
});
