// Canal administrativo en la raíz del dominio web. Identidad separada de las cuentas.
import { randomBytes, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {crearControl} from './control/index.mjs';
export const WEB_NETLIFY='https://ojo-de-dios.netlify.app';
const metodosPanel=['GET','POST'];
const cabecerasPanel=['Authorization','Content-Type','Accept','Cache-Control','Pragma'];
const validas=new Set(cabecerasPanel.map(h=>h.toLowerCase()));
export const ORIGEN='https://ojo-de-dios-hdf.zap.cloud';
const sha=v=>createHash('sha256').update(v).digest('hex');
const azar=()=>randomBytes(32).toString('base64url');
const derivar=promisify(scrypt);
const parametros={N:32768,r:8,p:3,maxmem:64*1024*1024};
const formato='hdf-scrypt-v2';
export function esAcceso(c) {
  return c?.formato===formato && typeof c.sal==='string' && /^[0-9a-f]{32}$/.test(c.sal) &&
    typeof c.verificador==='string' && /^[0-9a-f]{64}$/.test(c.verificador) &&
    Array.isArray(c.excluir) && c.excluir.every(x=>typeof x==='string');
}
function normalizar(clave) {
  if(typeof clave!=='string'||clave.length>512||!clave.isWellFormed()||/\p{Cc}/u.test(clave))return null;
  const texto=clave.normalize('NFC');
  const n=[...texto].length;
  return n>=15&&n<=128&&texto.trim()?texto:null;
}
export async function configurar(clave,excluir=[]) {
  const texto=normalizar(clave);
  if(!texto)throw Error('Elige una contraseña de 15 a 128 caracteres, sin saltos de línea.');
  if(/^(.{1,8})\1+$/iu.test(texto)||/^(1234567890|0123456789)\d+$/u.test(texto)||
     /^(contraseña|password|administrador|ojo[ ._-]*de[ ._-]*dios|bullet[ ._-]*storm[ ._-]*royale)[\W\d_]*$/iu.test(texto))
    throw Error('Esa contraseña es demasiado predecible. Elige una frase larga y única.');
  const sal=randomBytes(16);
  const resultado=await derivar(texto,sal,32,parametros);
  try {return {formato,sal:sal.toString('hex'),verificador:resultado.toString('hex'),excluir};}
  finally {resultado.fill(0);}
}
export async function verificar(clave,cfg) {
  const texto=normalizar(clave);
  if(!texto||!esAcceso(cfg))return false;
  const calculado=await derivar(texto,Buffer.from(cfg.sal,'hex'),32,parametros);
  try {return timingSafeEqual(calculado,Buffer.from(cfg.verificador,'hex'));}
  finally {calculado.fill(0);}
}

export function crearOjo({q,Fallo,sesion,cuerpo,limitar,cabeceraIp,permitidos,restaurar,copias}) {
  const cfg=process.env.OJO_CONFIG ? JSON.parse(fs.readFileSync(process.env.OJO_CONFIG,'utf8').replace(/^\uFEFF/,'')) : null;
  if(process.env.OJO_CONFIG&&!esAcceso(cfg))throw Error('Revisa la configuración de la contraseña de Ojo de Dios.');
  const origin=cfg?.ensayo===true && /^http:\/\/127\.0\.0\.1:\d+$/.test(cfg.local) ? cfg.local : ORIGEN;
  const host=new URL(origin).host;
  const tickets=new Map(), streams=new Set();
  const ignorar=new Set(Array.isArray(cfg?.excluir)?cfg.excluir:[]);
  if (process.env.OJO_CONFIG && !cfg?.ensayo) {
    const txt=process.env.OJO_CONFIG.replace(/ojo-acceso\.json$/i,'ojo-excluir.txt');
    if(txt!==process.env.OJO_CONFIG && fs.existsSync(txt)) {
      for(const linea of fs.readFileSync(txt,'utf8').split(/\r?\n/)) {
        const id=linea.trim();
        if(id && !id.startsWith('#'))ignorar.add(id);
      }
    }
  }
  let verificaciones=0, ultimaSeñal=0, lista=[], anuncios=[];
  const error=(status,reason)=>{throw new Fallo(status,reason);};
  const esValida=c=>c&&!ignorar.has(c.uid)&&!ignorar.has(c.pid)&&!c.prueba;
  const ver=hash=>q(`SELECT c.id AS uid,c.id_publico AS pid,c.nombre AS nombre,
    (lower(c.correo) LIKE '%@example.invalid') AS prueba FROM sesiones s JOIN cuentas c ON s.cuenta=c.id
    WHERE s.token_hash=? AND s.caduca>?`).get(hash,Date.now());
  const filtro=`lower(c.correo) NOT LIKE '%@example.invalid' AND NOT EXISTS
    (SELECT 1 FROM json_each(?) WHERE value=c.id OR value=c.id_publico)`;
  const ids=JSON.stringify([...ignorar]);
  const campos=`c.id AS uid,c.id_publico AS pid,c.nombre AS nombre,c.creada AS creada,
    coalesce(g.rev,0) AS rev,g.nivel,g.rango,g.puntos,g.partidas,g.victorias,g.kills,g.actualizado`;
  const origen=` FROM cuentas c LEFT JOIN guardados g ON g.cuenta=c.id WHERE `+filtro;
  const total=()=>q('SELECT COUNT(*) AS n FROM cuentas c WHERE '+filtro).get(ids).n;
  const sano=()=>Date.now()-ultimaSeñal<10000;
  function presentes() {
    if(!sano())return {relay:false,enLinea:null,salas:null,jugadores:[],fichas:[]};
    const usuarios=new Map(),salas=new Set();
    for(const item of lista){
      const c=ver(item.ref);
      if(!esValida(c)||c.uid!==item.uid)continue;
      let jugador=usuarios.get(c.uid);
      if(!jugador){
        jugador={uid:c.uid,pid:c.pid,nombre:c.nombre,desde:item.desde,salas:[]};
        usuarios.set(c.uid,jugador);
      }
      jugador.desde=Math.min(jugador.desde,item.desde);
      if(!jugador.salas.includes(item.sala))jugador.salas.push(item.sala);
      salas.add(item.sala);
    }
    const jugadores=[...usuarios.values()];
    // La ficha la anuncia el anfitrión: sólo vale si una cuenta verificada de esa sala aparece como su anfitrión.
    const fichas=[];
    for(const f of anuncios){
      const anfitrion=jugadores.find(j=>j.pid===f.players?.[0]?.pid&&j.salas.includes(f.sala));
      if(anfitrion&&!fichas.some(x=>x.sala===f.sala))fichas.push({...f,anfitrion:anfitrion.uid});
    }
    return {relay:true,enLinea:usuarios.size,salas:salas.size,jugadores,fichas};
  }
  function estado(){return {cuentas:total(),...presentes()};}
  function consulta(b) {
    if(b.op==='estado')return estado();
    if(b.op==='salas')return presentes();
    if(b.op==='jugadores'){
      const term=typeof b.buscar==='string'?b.buscar.trim().slice(0,64):'';
      const desde=Number.isSafeInteger(b.desde)&&b.desde>=0?b.desde:0;
      const datos=q('SELECT '+campos+origen+` AND (instr(lower(c.nombre),lower(?)) OR instr(lower(c.id),lower(?)) OR instr(lower(c.id_publico),lower(?)))
        ORDER BY c.creada DESC,c.id LIMIT 101 OFFSET ?`).all(ids,term,term,term,desde);
      return {jugadores:datos.slice(0,100),siguiente:datos.length===101?desde+100:null};
    }
    if(b.op==='jugador'){
      if(typeof b.uid!=='string'||b.uid.length>32)error(400,'Usa el uid de la cuenta.');
      const c=q('SELECT '+campos+',g.doc'+origen+' AND c.id=?').get(ids,b.uid);
      if(!c)error(404,'Cuenta no disponible.');
      const {doc,...datos}=c;
      const p=doc?JSON.parse(doc)?.profile?.data:null;
      const pares=v=>v&&typeof v==='object'&&!Array.isArray(v)?Object.entries(v).filter(([k])=>/^[\w-]{1,48}$/.test(k)&&!['__proto__','constructor','prototype'].includes(k)):[];
      const wallet=Object.fromEntries(pares(p?.wallet).filter(([,v])=>Number.isFinite(v)));
      const inventory=Object.fromEntries(pares(p?.inventory).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.filter(x=>typeof x==='string'&&x.length<=120)]));
      return {...datos,wallet,inventory};
    }
    error(400,'Operación desconocida.');
  }
  // Si el panel no puede abrir su base, el juego sigue funcionando: sólo el panel responde 503.
  const abrir=opciones=>{try{return crearControl(opciones);}catch(e){console.error('[control] No disponible.',e);return null;}};
  const control=!cfg?null:abrir({
    datos:process.env.DATOS||path.join(path.dirname(fileURLToPath(import.meta.url)),'datos'),
    reservado:path.dirname(process.env.OJO_CONFIG),Fallo,limitar,cuerpo,permitidos,
    verificarDueno:clave=>verificar(clave,cfg),avisarPanel:(tipo,datos)=>notificar(tipo,datos),
    puente:{q,sesion,filtro,ids,presentes,guardar:restaurar,copias,red:m=>{if(!process.connected||!sano())return false;puente({ojo:'orden',...m});return true;}},
    cerrada:familia=>{for(const x of streams)if(x.familia===familia){enviar(x.res,{tipo:'sesion-finalizada'});x.res.end();streams.delete(x);}}
  });
  const valida=x=>control.admins.viva(x.familia);
  function enviar(r,v){
    if(r.destroyed||r.writableEnded)return;
    if(r.writableLength>512*1024){r.destroy();return;}
    r.write('data: '+JSON.stringify(v)+'\n\n');
  }
  function notificar(tipo,datos={}) {
    for(const x of streams){
      if(!valida(x)){enviar(x.res,{tipo:'sesion-finalizada'});x.res.end();streams.delete(x);}
      else enviar(x.res,{...datos,tipo,fecha:Date.now()});
    }
  }
  function cambio(uid,tipo='cuentas'){
    if(!streams.size)return;
    const c=q("SELECT id AS uid,id_publico AS pid,(lower(correo) LIKE '%@example.invalid') AS prueba FROM cuentas WHERE id=?").get(uid);
    if(esValida(c))notificar(tipo,{uid,cuentas:total()});
  }
  const puente=m=>{if(process.connected)process.send(m,()=>{});};
  function atenderIPC(m){
    if(m.ojo==='solicitud'){
      const k=sha(m.ticket),t=tickets.get(k);tickets.delete(k);
      const autorizado=t&&t.fin>Date.now()&&ver(t.hash)?.uid===t.uid;
      puente({ojo:'respuesta',id:m.id,uid:autorizado?t.uid:null,ref:autorizado?t.hash:null,pid:autorizado?ver(t.hash).pid:null});
    }
    if(m.ojo==='presencia'&&Array.isArray(m.lista)){
      const nueva=[];
      for(const item of m.lista.slice(0,20000)){
        if(!item.uid)continue;
        const c=ver(item.ref);
        if(c?.uid!==item.uid){puente({ojo:'expulsar',id:item.id});continue;}
        if(esValida(c))nueva.push(item);
      }
      const fichas=Array.isArray(m.fichas)?m.fichas.slice(0,512):[];
      const cambio=!sano()||JSON.stringify(nueva)!==JSON.stringify(lista)||JSON.stringify(fichas)!==JSON.stringify(anuncios);
      ultimaSeñal=Date.now();lista=nueva;anuncios=fichas;
      // El relay dice con qué ajustes trabaja: si se reinició o cambiaron, se le mandan otra vez.
      const a=control?.juego.ajustesRelay();if(a&&m.ajustes!==a.sala+'|'+a.mant)puente({ojo:'orden',hacer:'ajustes',...a});
      if(cambio&&streams.size)notificar('salas',presentes());
    }
  }
  if(process.send)process.on('message',m=>{
    try{atenderIPC(m);}catch{console.error('No se pudo verificar la presencia.');}
  });
  setInterval(()=>{
    for(const [key,t] of tickets)if(t.fin<Date.now())tickets.delete(key);
    if(ultimaSeñal&&!sano()){lista=[];anuncios=[];ultimaSeñal=0;notificar('salas',presentes());}
    for(const x of streams){
      if(!valida(x)){enviar(x.res,{tipo:'sesion-finalizada'});x.res.end();streams.delete(x);}
      else if(x.res.writableLength<1024)x.res.write(': pulso\n\n');
      else if(x.res.writableLength>512*1024)x.res.destroy();
    }
  },5000).unref();
  async function login(b){
    if(verificaciones>=2)error(429,'Espera unos segundos antes de volver a entrar.');
    verificaciones++;
    try {
      return await control.admins.entrar(b);
    } finally {verificaciones--;}
  }
  const identidad=req=>{
    if(!control)error(503,'El panel no está disponible. Revisa el registro de la API.');
    const yo=control.admins.quien(/^Bearer ([\w-]{43})$/.exec(req.headers.authorization||'')?.[1]);
    if(!yo)error(401,'Inicia sesión en Ojo de Dios.');
    return yo;
  };
  async function atender(req,res){
    // Salud del panel: https://ojo-de-dios-hdf.zap.cloud/health
    if(cfg&&req.method==='GET'&&req.headers.host?.toLowerCase()===host&&!cfg.ensayo&&req.url==='/health'){
      let base=true;try{q('SELECT 1').get();}catch{base=false;}
      const sana=base&&!!control;
      res.writeHead(sana?200:503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify({ok:sana,service:'Ojo de Dios',relay:sano()}));return true;
    }
    const panel=req.headers.host?.toLowerCase()===host&&(!cfg?.ensayo||req.url==='/');
    if(!panel&&control&&await control.publico(req,res,(cabeceraIp&&req.headers[cabeceraIp]?.split(',').at(-1).trim())||req.socket.remoteAddress))return true;
    const match=/^\/v1\/accounts\/([a-z0-9]{1,16})\/ticket$/.exec(req.url);
    if(!panel&&(!match||req.method==='OPTIONS'))return false;
    const o=req.headers.origin;
    const h={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
    const json=(status,v)=>{res.writeHead(status,h).end(JSON.stringify(v));return true;};
    try{
      const ip=(cabeceraIp&&req.headers[cabeceraIp]?.split(',').at(-1).trim())||req.socket.remoteAddress;
      if(panel){
        if(!cfg||req.url!=='/')error(404,'No disponible.');
        // CORS solo para esta web concreta y el propio host del panel. El token sigue siendo obligatorio.
        if(o!==undefined&&o!==origin&&o!==WEB_NETLIFY)error(403,'Origen no permitido.');
        if(o)h['Access-Control-Allow-Origin']=o;
        if(req.method==='OPTIONS'){
          const metodo=req.headers['access-control-request-method'];
          const nombres=(req.headers['access-control-request-headers']||'').toLowerCase()
            .split(',').map(v=>v.trim()).filter(Boolean);
          h.Vary='Origin, Access-Control-Request-Method, Access-Control-Request-Headers';
          if(!o||!metodosPanel.includes(metodo)||nombres.some(v=>!validas.has(v)))
            error(403,'Solicitud previa no permitida.');
          h['Access-Control-Allow-Methods']=metodosPanel.join(', ');
          h['Access-Control-Allow-Headers']=cabecerasPanel.join(', ');
          h['Access-Control-Max-Age']='300';
          res.writeHead(204,h).end();
          return true;
        }
        limitar('ojo|'+ip,240);
        if(req.method==='GET'&&req.headers.accept?.includes('text/event-stream')){
          const {familia}=identidad(req);
          if(streams.size>=25)error(429,'Límite de conexiones.');
          const initial=estado();
          const x={res,familia};streams.add(x);
          res.on('close',()=>streams.delete(x));res.on('error',()=>streams.delete(x));
          res.writeHead(200,{...h,'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
          enviar(res,{tipo:'inicio',...initial});return true;
        }
        if(req.method!=='POST')error(405,'Método incorrecto.');
        if(!/^application\/json(\s*;|$)/i.test(req.headers['content-type']||''))error(415,'Solo JSON.');
        // Sólo quien ya ha entrado puede mandar cuerpos grandes (subidas de versiones e imágenes).
        const previa=req.headers.authorization?identidad(req):null;
        const b=await cuerpo(req,previa?6.5*1024*1024:8192);
        if(!control)error(503,'El panel no está disponible. Revisa el registro de la API.');
        if(b.op==='entrar'){
          limitar('ojo-login|'+ip,8);
          limitar('ojo-login-total',24);
          return json(200,await login(b));
        }
        if(b.op==='renovar'){limitar('ojo-renovar|'+ip,30);return json(200,control.admins.renovar(b));}
        const yo=previa??identidad(req);
        if(b.op==='salir')return json(200,control.admins.salir(yo.familia,yo.usuario));
        if(b.op==='terminal'){
          if(!yo.permisos.includes('terminal'))error(403,'Tu rol no permite esta acción.');
          await control.terminal.conversar(b,yo,res,h);return true;
        }
        if(control.conoce(b.op))return json(200,{ok:true,datos:await control.operar(b,yo)});
        return json(200,{ok:true,datos:consulta(b)});
      }
      if(o&&permitidos.has(o))h['Access-Control-Allow-Origin']=o;
      if(req.method!=='POST')error(405,'Método incorrecto.');
      limitar('ticket|'+ip,180);
      const c=sesion(req);
      if(c.id!==match[1])error(403,'Otra cuenta.');
      if(tickets.size>=4096)error(429,'Vuelve a intentarlo.');
      const ticket=azar();tickets.set(sha(ticket),{uid:c.id,hash:c.token_hash,fin:Date.now()+30000});
      return json(200,{ok:true,ticket});
    }catch(e){
      if(res.headersSent){res.destroy();return true;}
      if(e instanceof Fallo)return json(e.estado,e.cuerpo);
      console.error('[ojo]',e);
      return json(503,{ok:false,reason:'No se pueden consultar los datos ahora.'});
    }
  }
  return {atender,permitir:c=>control?.juego.permitir(c),apelar:(c,t)=>control?control.juego.apelar(c,t):error(503,'Las apelaciones no están disponibles ahora.'),corte:k=>control?.juego.corte(k)===true,
    seguir(...args){try{control?.juego.seguir(...args);}catch(e){console.error('[seguir]',e.message);}},
    cambio(...args){try{cambio(...args);}catch{console.error('No se pudo avisar al panel.');}}};
}
