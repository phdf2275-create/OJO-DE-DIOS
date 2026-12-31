// Revisa el servicio real después del arranque en la VPS. No solicita datos privados.
import http from 'node:http';
import {probarOrigen} from '../verificar-netlify.mjs';
import {ORIGEN} from '../HDF-SERVER/ojo.mjs';
const Host=new URL(ORIGEN).host;
function comprobar(eventos){
  return new Promise((ok,fallo)=>{
    const headers={Host,Origin:ORIGEN,...(eventos?{Accept:'text/event-stream'}:{'Content-Type':'application/json'})};
    const req=http.request({host:'127.0.0.1',port:8080,path:'/',method:eventos?'GET':'POST',headers,
      signal:AbortSignal.timeout(5000),agent:false},res=>{
        res.on('error',fallo);
        if(res.statusCode!==401){res.destroy();fallo(Error('Revisa la protección del panel. HTTP '+res.statusCode));return;}
        let json='';
        res.setEncoding('utf8').on('data',d=>json+=d);
        res.on('end',()=>{
          try{
            const r=JSON.parse(json);
            if(r.ok===false&&r.reason?.includes('Ojo de Dios')){ok();return;}
          }catch{}
          fallo(Error('No se reconoció el servicio del panel.'));
        });
      });
    req.on('error',fallo);
    req.end(eventos?undefined:'{"op":"estado"}');
  });
}
try{
  await comprobar(false);
  await comprobar(true);
  await new Promise((ok,no)=>http.get({host:'127.0.0.1',port:8080,path:'/health',headers:{Host},agent:false,signal:AbortSignal.timeout(5000)},r=>{r.resume();r.statusCode===200?ok():no(Error('La salud del panel responde HTTP '+r.statusCode));}).on('error',no));
  await probarOrigen('http://127.0.0.1:8080/',true);
  console.log('OK  Ojo de Dios en la VPS. Las consultas y los eventos exigen sesión.');
}catch(e){console.error('No se pudo comprobar Ojo de Dios en la VPS. '+e.message);process.exitCode=1;}
