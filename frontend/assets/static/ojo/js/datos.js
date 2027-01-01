/* Constantes del panel y estado vacío. Aquí no hay datos de ejemplo: todo lo que describe actividad llega del servidor.
   CATALOGO sale del código del juego (panel-web/generar-catalogo.mjs) y contiene solo valores de serie. */
/* Azar con semilla fija: lo usan únicamente las texturas y los modelos 3D decorativos. */
function azar(semilla){let s=semilla>>>0;return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const RAREZAS=['Común','Rara','Épica','Legendaria','Secreta'];
const MODOS={'2v2':'2 vs 2','4v4':'4 vs 4','6v6':'6 vs 6','8v8':'8 vs 8'};
const MAPAS=[...CATALOGO.mapas];
/* Valores de serie de game/match/match-sim.ts (TUNING): nombre, unidad, valor, mínimo, máximo */
const FISICA={andar:['Velocidad al andar','m/s',5,2,8],sprint:['Extra al correr','%',52,0,120],salto:['Impulso del salto','m/s',6.4,3,12],desliz:['Distancia del deslizamiento','m',5.6,2,12],deslizT:['Duración del deslizamiento','s',.78,.3,1.5],deslizCd:['Espera entre deslizamientos','s',.2,0,3],impulso:['Impulso al saltar deslizando','%',12,0,60],aire:['Control en el aire','m/s²',34,5,80],cambio:['Cambio de arma','s',.16,.05,1],rodada:['Duración de la rodada','s',.42,.2,1.5],invul:['Invulnerable al rodar','s',.26,0,1],reap:['Reaparición','s',4,.5,20],botRec:['Recarga del botiquín','s',15,5,60],botHp:['Curación del botiquín','PV',55,10,100],blindaje:['Blindaje inicial','pts',50,0,100],blindBaja:['Blindaje por cada baja','pts',25,0,100],escBala:['Escudo: balas que para','%',90,0,100],escGolpe:['Escudo: golpes que para','%',70,0,100],escExp:['Escudo: explosiones que para','%',50,0,100],escMov:['Escudo: velocidad al cubrirse','%',90,40,120],estDano:['Estocada: daño','%',130,50,300],estLargo:['Estocada: alcance extra','m',.7,0,3],vision:['Alcance de visión de los bots','m',60,15,120],visionEc:['Visión de los bots de noche','m',30,10,60],bot:['Daño de los bots','%',62,10,150]};
const OBJETIVOS={p2:['Puntos por baja en 2 vs 2','pts',6,1,20],p4:['Puntos por baja en 4 vs 4','pts',3,1,20],p6:['Puntos por baja en 6 vs 6 o más','pts',2,1,20],meta:['Puntos para ganar','pts',150,20,400],zona:['Radio de la zona de control','m',4.6,2,12],detona:['Detonación de la carga','s',15,3,45],cd:['Espera entre cargas','s',45,10,120],radioCarga:['Radio de la carga','m',7,2,12],danoCarga:['Daño de la carga','PV',130,10,300],granada:['Daño de las granadas','PV',105,10,200],granN:['Granadas por vida','uds.',2,0,6],granV:['Fuerza del lanzamiento','m/s',15,8,30],granT:['Tiempo hasta soltar la granada','s',.36,0,1.2],fuego:['Duración del fuego','s',12,1,60],cegar:['Duración de la ceguera','s',3.5,.5,8],humo:['Duración del humo','s',10,3,30]};

/* Estado en blanco. `null` significa «no se sabe» y nunca se enseña como cero. */
const crearEstado=()=>({
 ses:null,                                             // {ini,fin} de la sesión administrativa
 total:null,totalT:0,                                  // cuentas registradas visibles
 cta:{l:[],q:'',desde:0,sig:null,pila:[],est:'nd',t:0,err:''}, // página de cuentas
 ficha:null,                                           // {uid,est,d,t,err}
 sala:{ok:null,total:null,salas:null,jug:[],t:0,visto:false,cortado:false}, // multijugador en directo
 act:[],                                               // sucesos reales recibidos en esta sesión
 serie:[],                                             // muestras reales {t,n,s}
 anal:null,leidas:[]});
