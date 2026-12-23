// Sin acceso a Netlify ni credenciales. Comprueba únicamente el servicio administrativo de la VPS.
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const API='https://ojo-de-dios-hdf.zap.cloud';
const WEB='https://ojo-de-dios.netlify.app';
const lista=h=>String(h??'').split(',').map(x=>x.trim().toLowerCase());
function verificar(v,m){if(!v)throw Error(m);}
export async function probarOrigen(destino=API,usarHost=false){
  const u=new URL(destino);
  const local=u.protocol==='http:'&&u.hostname==='127.0.0.1';
  if((!local&&u.origin!==API)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)
    throw Error('Destino de comprobación no reconocido.');
  const transporte=local?http:https;
  async function pedir(method,extra={},texto){
    const headers={Origin:WEB,...extra};
    if(usarHost&&local)headers.Host=new URL(API).host;
    return await new Promise((resolve,reject)=>{
      const req=transporte.request(u,{method,headers,agent:false,signal:AbortSignal.timeout(9000)},res=>{
        res.on('error',reject);
        const resultado={status:res.statusCode,h:res.headers};
        if(res.statusCode!==401){res.destroy();resolve(resultado);return;}
        let datos='';
        res.setEncoding('utf8');
        res.on('data',d=>{datos+=d;if(datos.length>4096)res.destroy(Error('Respuesta inesperada.'));});
        res.on('end',()=>resolve({...resultado,datos}));
      });
      req.on('error',reject);req.end(texto);
    });
  }
  function cors(res,op,esperado){
    verificar(res.status===esperado,op+' ha dado HTTP '+res.status+' (se esperaba '+esperado+').');
    verificar(res.h['access-control-allow-origin']===WEB,op+' no autoriza el origen exacto del panel.');
  }
  for(const [op,cab] of [['POST','authorization, content-type'],['GET','authorization']]){
    const res=await pedir('OPTIONS',{'Access-Control-Request-Method':op,'Access-Control-Request-Headers':cab});
    cors(res,'OPTIONS '+op,204);
    verificar(lista(res.h['access-control-allow-methods']).includes(op.toLowerCase()),'Falta permitir '+op+'.');
    for(const k of lista(cab))verificar(lista(res.h['access-control-allow-headers']).includes(k),'Falta permitir '+k+'.');
  }
  for(const [op,cab,datos] of [['POST',{'Content-Type':'application/json'},'{"op":"estado"}'],['GET',{Accept:'text/event-stream'}]]){
    const res=await pedir(op,cab,datos);
    cors(res,op,401);
    let doc;
    try{doc=JSON.parse(res.datos);}catch{}
    verificar(doc?.ok===false&&doc.reason?.includes('Ojo de Dios'),'El destino no devolvió la respuesta de Ojo de Dios.');
  }
  console.log('OK  Solicitudes previas admitidas (204) y consultas y eventos protegidos (401).');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    console.log('Comprobando '+API+' con origen '+WEB);
    await probarOrigen();
    console.log('HTTPS Y CORS CORRECTOS. Prueba el inicio de sesión en tu web de Netlify.');
  }catch(e){
    console.error('COMPROBACIÓN HTTPS PENDIENTE | '+(e.code?e.code+' | ':'')+e.message);
    process.exitCode=1;
  }
}
