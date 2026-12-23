// Integración para proyectos JS/WebView. No se guarda la sesión en disco.
import { cuentas, documentoNuevo, conectarSala, nuevaSala, PRODUCCION } from './hdf.mjs';

export function crearConexion({estado=()=>{}, evento=()=>{}, destino=PRODUCCION}={}) {
  const api=cuentas(destino);
  let sesion, doc, canal, ocupado=false, pendiente;
  function manejar(error) {
    const http=error.status || 0;
    const tipo=error.remoto ? 'conflicto' : http===401 ? 'autenticacion' :
      error.temporal ? 'temporal' : 'error';
    return {ok:false,tipo,http,mensaje:error.message,remoto:error.remoto,espera:error.retryAfter};
  }
  async function ejecutar(fn) {
    if(ocupado)return {ok:false,tipo:'ocupado',mensaje:'Espera a que termine la operación en curso.'};
    ocupado=true;
    try {return await fn();} catch(e) {return manejar(e);} finally {ocupado=false;}
  }
  const falta=()=>({ok:false,tipo:'autenticacion',mensaje:'Inicia sesión.'});
  function acceso(fn) {
    return ejecutar(async()=>{
      if(sesion)return {ok:false,tipo:'sesion-activa',mensaje:'Cierra la sesión anterior primero.'};
      const s=await fn();
      sesion={uid:s.uid,token:s.token,pid:s.pid};
      doc=s.doc ?? documentoNuevo(sesion);
      return {ok:true,uid:s.uid,pid:s.pid,nombre:s.name,codigoRecuperacion:s.code,documento:structuredClone(doc)};
    });
  }
  function salirDeSala() {canal?.cerrar(); canal=undefined;}
  return {
    registrar:(email,nombre,clave)=>acceso(()=>api.registrar(email,nombre,clave)),
    entrar:(email,clave)=>acceso(()=>api.entrar(email,clave)),
    recuperar:(email,codigo,clave)=>acceso(()=>api.recuperar(email,codigo,clave)),
    get documento(){return doc && structuredClone(doc);},
    get pendiente(){return pendiente && structuredClone(pendiente);},
    async guardar(borrador) {
      return ejecutar(async()=>{
        if(!sesion)return falta();
        if(!borrador || borrador.accountId!==sesion.uid || borrador.rev!==doc.rev)
          return {ok:false,tipo:'revision',mensaje:'Revisa el documento original antes de guardar.'};
        pendiente=structuredClone(borrador);
        try {
          doc=await api.guardar(sesion,pendiente);
          pendiente=undefined;
          return {ok:true,documento:structuredClone(doc)};
        } catch(e) {
          return {...manejar(e),local:structuredClone(pendiente)};
        }
      });
    },
    // Mantiene el borrador para conciliarlo con la revisión recién leída.
    recargar:()=>ejecutar(async()=>{
      if(!sesion)return falta();
      try {doc=await api.cargar(sesion);}catch(e){
        if(e.status!==404 || doc.rev!==0)throw e;
        doc=documentoNuevo(sesion);
      }
      return {ok:true,documento:structuredClone(doc),local:pendiente && structuredClone(pendiente)};
    }),
    descartarPendiente(){if(!ocupado)pendiente=undefined;},
    crearCodigo:nuevaSala,
    unir(codigo) {
      if(!sesion)return falta();
      if(typeof codigo!=='string' || !/^[a-zA-Z0-9_-]{1,40}$/.test(codigo))return {ok:false,tipo:'codigo',mensaje:'Código de sala no válido.'};
      salirDeSala();
      canal=conectarSala(codigo,{destino,estado,mensaje:evento,obtenerTicket:()=>api.ticket(sesion)});
      return {ok:true,codigo}; // La confirmación real es el estado en-sala.
    },
    get listo(){return canal?.listo===true;},
    enviar(evento) {
      if(!canal?.listo || !evento || typeof evento.type!=='string' ||
        !/^[a-zA-Z0-9_.:-]{1,48}$/.test(evento.type) ||
        ['token','authorization','password','code'].some(k=>Object.hasOwn(evento,k)))return false;
      try {return canal.enviar(evento);}catch{return false;}
    },
    salirDeSala,
    salir:()=>ejecutar(async()=>{
      if(pendiente)return {ok:false,tipo:'pendiente',mensaje:'Guarda o descarta el borrador pendiente antes de salir.'};
      salirDeSala();
      if(sesion) {
        try {await api.salir(sesion);}
        catch(e){if(e.status!==401)throw e;}
      }
      sesion=doc=undefined;
      return {ok:true};
    })
  };
}
