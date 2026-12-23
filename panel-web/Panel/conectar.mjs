import {crearOjo,URL_OJO} from './ojo.mjs';

// Conecta el apartado de tu proyecto web. El cliente del juego no importa este archivo.
export async function conectarPanel({
  url=URL_OJO, clave, alEstado=()=>{}, alDirecto=()=>{},
  alCambiarCuenta=()=>{}, alConexion=()=>{}
}){
  const api=(globalThis.OjoConector||crearOjo)(url); // control/conector.js añade usuarios, roles y renovación
  const {caduca}=await api.entrar(clave);
  const parar=api.escuchar(e=>{
    if(e.tipo==='inicio')alEstado(e);
    if(e.tipo==='salas'||e.tipo==='inicio')alDirecto({
      disponible:e.relay, total:e.enLinea, salas:e.salas, jugadores:e.jugadores
    });
    if(e.tipo==='guardado'||e.tipo==='cuentas')alCambiarCuenta({uid:e.uid,cuentas:e.cuentas});
  },alConexion);
  return {
    caduca,
    resumen:()=>api.consultar('estado'),
    cuentas:(buscar='',desde=0)=>api.consultar('jugadores',{buscar,desde}),
    ficha:uid=>api.consultar('jugador',{uid}),
    enSala:()=>api.consultar('salas'),
    cerrar:async()=>{parar();await api.salir();}
  };
}
