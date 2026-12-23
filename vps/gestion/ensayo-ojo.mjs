import assert from 'node:assert/strict';
import {setTimeout as pausa} from 'node:timers/promises';
import {esAcceso,configurar,WEB_NETLIFY} from '../HDF-SERVER/ojo.mjs';
import {crearOjo} from './panel.mjs';
import {probarOrigen} from '../verificar-netlify.mjs';
import {crearConexion} from '../cliente/juego.mjs';
import {conectarSala,cuentas,nuevaSala} from '../cliente/hdf.mjs';

async function esperar(f,motivo){
  const fin=Date.now()+12000;
  while(!await f()){
    if(Date.now()>fin)throw Error('Tiempo agotado: '+motivo);
    await pausa(80);
  }
}
export async function ensayarOjo(url,cred,destino) {
  if(![url,destino.api,destino.ws].every(x=>new URL(x).hostname==='127.0.0.1'))throw Error('Solo se admiten ensayos locales.');
  const admin=crearOjo(url), recibidos=[];
  const juego=crearConexion({destino}), otro=crearConexion({destino});
  const codigo=nuevaSala(),password=nuevaSala(),correo=nuevaSala()+'@prueba.local';
  const anon=conectarSala(codigo,{destino});
  const peticion=async (b,cab={})=>fetch(url,{method:'POST',body:JSON.stringify(b),headers:{'Content-Type':'application/json',...cab},signal:AbortSignal.timeout(4000)});
  let boton;
  try {
    await probarOrigen(url);
    const previa=async(Origin,metodo,cabeceras)=>fetch(url,{method:'OPTIONS',headers:{
      Origin,'Access-Control-Request-Method':metodo,'Access-Control-Request-Headers':cabeceras
    },signal:AbortSignal.timeout(5000)});
    for(const ajeno of ['null','https://otro.netlify.app',WEB_NETLIFY+'.example.invalid','http://ojo-de-dios.netlify.app']){
      const denegada=await previa(ajeno,'POST','content-type');
      assert.equal(denegada.status,403);
      assert.equal(denegada.headers.get('access-control-allow-origin'),null);
      assert.equal((await peticion({op:'estado'},{Origin:ajeno})).status,403);
    }
    assert.equal((await previa(WEB_NETLIFY,'DELETE','content-type')).status,403);
    assert.equal((await previa(WEB_NETLIFY,'POST','x-personalizado')).status,403);
    assert.ok(esAcceso(cred.config));
    assert.ok(!JSON.stringify(cred.config).includes(cred.clave));
    await assert.rejects(configurar('corta'));
    await assert.rejects(configurar(' '.repeat(20)));
    assert.equal((await peticion({op:'estado'})).status,401);
    assert.equal((await peticion({op:'estado'},{Origin:'https://example.invalid'})).status,403);
    assert.equal((await fetch(url,{headers:{Accept:'text/event-stream'}})).status,401);
    assert.equal((await peticion({op:'entrar'})).status,401);
    assert.equal((await peticion({op:'entrar',clave:cred.clave+'x'})).status,401);
    const anterior=crearOjo(url);
    await anterior.entrar(cred.clave);
    await admin.entrar(cred.clave);
    await assert.rejects(anterior.consultar('estado'),e=>e.status===401);
    admin.escuchar(e=>recibidos.push(e));
    await esperar(()=>recibidos.find(e=>e.tipo==='inicio'),'evento inicial del panel');
    await esperar(async()=> (await admin.consultar('estado')).relay,'estado del relay');
    assert.equal((await admin.consultar('estado')).cuentas,0);
    assert.equal((await admin.consultar('salas')).enLinea,0);
    console.log('OK  Una URL y solo contraseña. Acceso incorrecto rechazado, sesión anterior invalidada.');
    const s=await juego.registrar(correo,'EnPrueba',password);
    assert.ok(s.ok);
    const doc=juego.documento;
    doc.profile.data.wallet={coins:73};
    assert.ok((await juego.guardar(doc)).ok);
    assert.ok((await otro.entrar(correo,password)).ok);
    assert.ok(juego.unir(codigo).ok && otro.unir(codigo).ok);
    await esperar(()=>juego.listo&&otro.listo&&anon.listo,'dos conexiones verificadas y un invitado');
    const api=cuentas(destino);
    const bot=await api.registrar(nuevaSala()+'@example.invalid','BotDePrueba',password);
    boton=conectarSala(codigo,{destino,obtenerTicket:()=>api.ticket(bot)});
    await esperar(()=>boton.listo,'cuenta de prueba excluida');
    await esperar(()=>recibidos.some(e=>e.tipo==='salas'&&e.enLinea===1),'presencia identificada');
    const estado=await admin.consultar('estado');
    assert.equal(estado.cuentas,1);assert.equal(estado.enLinea,1);assert.equal(estado.salas,1);
    assert.equal(estado.jugadores[0].uid,s.uid);
    const lista=await admin.consultar('jugadores',{buscar:'EnPrueba'});
    assert.equal(lista.jugadores.length,1);
    const c=await admin.consultar('jugador',{uid:s.uid});
    assert.equal(c.wallet.coins,73);assert.equal(c.rev,1);
    assert.ok(!JSON.stringify([lista,estado,c,recibidos]).includes(correo));
    assert.ok(!JSON.stringify([lista,estado,c,recibidos]).includes(codigo));
    assert.ok(recibidos.some(e=>e.tipo==='guardado'&&e.uid===s.uid));
    console.log('OK  Cuenta y guardado reales de la base temporal. Dos sesiones = un jugador. Invitados y pruebas excluidos.');
    juego.salirDeSala();otro.salirDeSala();
    await esperar(()=>recibidos.at(-1)?.tipo==='salas'&&recibidos.at(-1)?.enLinea===0,'salida de sala');
    await juego.salir();await otro.salir();
    console.log('OK  La salida se refleja en directo.');
    await admin.salir();
    const r=await peticion({op:'entrar',clave:cred.clave},{Origin:WEB_NETLIFY});
    assert.equal(r.headers.get('access-control-allow-origin'),WEB_NETLIFY);
    assert.equal(r.status,200);
    const token=(await r.json()).token;
    const cab={Authorization:'Bearer '+token,Origin:WEB_NETLIFY};
    const estadoWeb=await peticion({op:'estado'},cab);
    assert.equal(estadoWeb.status,200);
    assert.equal(estadoWeb.headers.get('access-control-allow-origin'),WEB_NETLIFY);
    assert.equal((await estadoWeb.json()).datos.cuentas,1);
    const directo=await fetch(url,{headers:{...cab,Accept:'text/event-stream'},signal:AbortSignal.timeout(6000)});
    assert.equal(directo.status,200);
    assert.equal(directo.headers.get('access-control-allow-origin'),WEB_NETLIFY);
    assert.match(directo.headers.get('content-type'),/^text\/event-stream/);
    const reader=directo.body.getReader();
    let primerEvento='';
    try {
      while(!primerEvento.includes('\n\n')){
        const x=await reader.read();if(x.done)break;
        primerEvento+=new TextDecoder().decode(x.value);
      }
      assert.match(primerEvento,/"tipo":"inicio"/);
    }finally{await reader.cancel();}
    console.log('OK  Origen Netlify autorizado para acceso, datos y eventos. Se rechazan los demás sitios externos.');
    assert.equal((await peticion({op:'salir'},cab)).status,200);
    assert.equal((await peticion({op:'estado'},cab)).status,401);
    for(let i=0;i<3;i++)assert.equal((await peticion({op:'entrar',clave:'x'})).status,401);
    assert.equal((await peticion({op:'entrar',clave:'x'})).status,429);
    console.log('OK  Cierre de sesión y límite de intentos del panel.');
  }finally{
    anon.cerrar();boton?.cerrar();juego.salirDeSala();otro.salirDeSala();
    await admin.salir().catch(()=>{});
  }
}
