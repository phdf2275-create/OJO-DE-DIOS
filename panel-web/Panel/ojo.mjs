// Stream autenticado con fetch. Ninguna credencial aparece en la URL.
function escuchar(url, token, recibir, estado=()=>{}) {
  let parado=false, cancelador, reintento, intentos=0;
  function detener(){parado=true;clearTimeout(reintento);cancelador?.abort();}
  async function conectar(){
    if(parado)return;
    const controller=cancelador=new AbortController();
    let reloj;
    function latido(){clearTimeout(reloj);reloj=setTimeout(()=>controller.abort(),40000);}
    latido();
    try{
      const r=await fetch(url,{headers:{Accept:'text/event-stream',Authorization:'Bearer '+token},credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal});
      if([401,403].includes(r.status)){detener();estado('sesion-finalizada');return;}
      if(!r.ok||!r.headers.get('content-type')?.startsWith('text/event-stream'))throw new Error('No se recibió el flujo de eventos.');
      const reader=r.body.getReader(), dec=new TextDecoder();
      let pendiente='';
      while(!parado){
        const {value,done}=await reader.read();
        if(done)break;
        latido();
        pendiente+=dec.decode(value,{stream:true});
        if(pendiente.length>256*1024)throw Error('Evento demasiado grande');
        let fin;
        while(!parado&&(fin=pendiente.indexOf('\n\n'))>=0){
          const linea=pendiente.slice(0,fin);
          pendiente=pendiente.slice(fin+2);
          if(linea.startsWith('data: ')){
            const obj=JSON.parse(linea.slice(6));
            if(obj.tipo==='inicio'){intentos=0;estado('conectado');}
            if(obj.tipo==='sesion-finalizada'){detener();estado('sesion-finalizada');return;}
            try{recibir(obj);}catch(e){console.error('Error del controlador de eventos',e.name);}
          }
        }
      }
    }catch{}finally{
      clearTimeout(reloj);
      controller.abort();
      if(!parado){
        const espera=Math.round(Math.min(30000,1000*2**Math.min(intentos++,6))*(0.75+Math.random()*0.25));
        reintento=setTimeout(conectar,espera);
        estado('reconectando');
      }
    }
  }
  conectar();
  return detener;
}

export const URL_OJO='https://ojo-de-dios-hdf.zap.cloud';
export function crearOjo(url=URL_OJO) {
  const u=new URL(url);
  if(!((u.origin===URL_OJO || (typeof window==='undefined'&&u.hostname==='127.0.0.1'&&u.protocol==='http:')) &&
       u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password))throw Error('Dirección de Ojo de Dios incorrecta.');
  let token=null, stop, avisar;
  const cerrar=()=>{stop?.();stop=null;token=null;avisar=null;};
  function caducada(){
    const informar=avisar;
    cerrar();
    informar?.('sesion-finalizada');
  }
  async function enviar(b){
    const vigente=token, acceso=b.op==='entrar', headers={'Content-Type':'application/json'};
    if(!acceso){
      if(!token)throw Error('Inicia sesión.');
      headers.Authorization='Bearer '+token;
    }
    const r=await fetch(u,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers,
      body:JSON.stringify(b),signal:AbortSignal.timeout(15000)});
    if(!acceso && b.op!=='salir' && vigente!==token){await r.body?.cancel();throw Error('La sesión ha cambiado.');}
    if(r.status===401&&!acceso&&vigente===token)caducada();
    if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Revisa Caddy. Se esperaba una respuesta JSON.');
    const v=await r.json();
    if(!r.ok||!v.ok)throw Object.assign(Error(v.reason||'HTTP '+r.status),{status:r.status});
    return v;
  }
  return {
    async entrar(clave){
      if(typeof clave!=='string'||!clave)throw Error('Introduce tu contraseña.');
      const v=await enviar({op:'entrar',clave});
      if(!/^[\w-]{43}$/.test(v.token)||!Number.isSafeInteger(v.caduca))throw Error('Respuesta de acceso incorrecta.');
      cerrar();token=v.token;
      return {caduca:v.caduca};
    },
    async consultar(op,datos={}){
      if(!['estado','salas','jugadores','jugador'].includes(op))throw Error('Consulta no admitida.');
      return (await enviar({...datos,op})).datos;
    },
    escuchar(eventos,estado=()=>{}){
      if(!token)throw Error('Inicia sesión.');
      stop?.();
      avisar=estado;
      const vigente=token;
      stop=escuchar(u,token,eventos,e=>{
        if(vigente!==token)return;
        if(e==='sesion-finalizada')caducada();
        else estado(e);
      });
      return stop;
    },
    async salir(){
      const vigente=token;
      stop?.();
      avisar=null;
      try {if(vigente)await enviar({op:'salir'});}
      finally {if(token===vigente)cerrar();}
    }
  };
}
