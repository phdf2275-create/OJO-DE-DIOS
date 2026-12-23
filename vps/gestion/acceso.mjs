// Este asistente se ejecuta en el VPS y no necesita conexión de red.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {configurar,esAcceso,verificar} from '../HDF-SERVER/ojo.mjs';
import {conEntradaOculta} from './privado.mjs';

function regular(f) {
  const st=fs.lstatSync(f,{throwIfNoEntry:false});
  if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1))throw Error('Se esperaba un archivo normal en '+f);
  return !!st;
}
function leerConfig(f){
  if(!regular(f))return;
  try {return JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));}
  catch {throw Error('No se puede leer la configuración de acceso. Revisa '+f);}
}
function guardar(f,datos){
  const tmp=f+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(datos,null,2),{flag:'wx',mode:0o600,flush:true});
    if(!esAcceso(leerConfig(tmp)))throw Error('No se pudo verificar la configuración.');
    fs.renameSync(tmp,f);
  }finally{fs.rmSync(tmp,{force:true});}
}
export async function gestionar(dir,op=''){
  if(!['','--renovar','--retirar-anterior'].includes(op))throw Error('Operación de acceso desconocida.');
  const st=fs.lstatSync(dir);
  if(!st.isDirectory()||st.isSymbolicLink()||!regular(path.join(dir,'hdf-v1.txt')))
    throw Error('No se encontró el directorio privado de HDF.');
  const f=path.join(dir,'ojo-acceso.json'), viejo=path.join(dir,'ojo-config.json');
  const lista=path.join(dir,'ojo-excluir.txt');
  const previa=leerConfig(f), antigua=leerConfig(viejo);
  if(previa!==undefined&&!esAcceso(previa))throw Error('Revisa el archivo privado ojo-acceso.json.');
  if(antigua!==undefined&&(!antigua||!/^[a-f0-9]{64}$/.test(antigua.huella)||
    !/^[a-f0-9]{40}$/.test(antigua.semilla)||Object.keys(antigua).some(k=>!['huella','semilla','excluir'].includes(k))||
    (antigua.excluir!==undefined&&(!Array.isArray(antigua.excluir)||antigua.excluir.some(x=>typeof x!=='string')))))
    throw Error('Configuración anterior desconocida. Se conserva ojo-config.json.');
  if(op==='--retirar-anterior'){
    if(!previa)throw Error('Falta la contraseña nueva.');
    if(antigua){
      fs.unlinkSync(viejo);
      console.log('Se ha retirado el acceso antiguo de Ojo de Dios.');
    }
    return;
  }
  const hayLista=regular(lista);
  if(!previa||op==='--renovar'){
    const excluir=[...new Set([...(previa?.excluir??[]),...(antigua?.excluir??[])])];
    console.log('Ojo de Dios | Crea una contraseña única de 15 a 128 caracteres.');
    console.log('La escritura estará oculta. Pulsa Enter después de cada entrada. No compartas tu contraseña.');
    const datos=await conEntradaOculta(async leer=>{
      for(let intento=0;intento<4;intento++){
        const una=await leer('Nueva contraseña del panel:');
        const dos=await leer('Repite la contraseña:');
        if(una!==dos){console.log('Las contraseñas no coinciden. Inténtalo de nuevo.');continue;}
        if((antigua&&createHash('sha256').update(una).digest('hex')===antigua.huella)||
          (previa&&await verificar(una,previa))){
          console.log('Elige una contraseña diferente a la anterior.');continue;
        }
        try {return await configurar(una,excluir);}
        catch(e){if(e.code)throw Error('Error de cálculo de la contraseña. Revisa Node y la memoria del VPS.');console.log(e.message);}
      }
      throw Error('No se ha cambiado la contraseña. Vuelve a ejecutar la orden.');
    });
    guardar(f,datos);
    console.log('Contraseña guardada. Tu acceso al panel estará listo al arrancar la versión nueva.');
  }else console.log('Se conserva la contraseña privada de Ojo de Dios.');
  if(!hayLista)fs.writeFileSync(lista,'# Una cuenta automatizada por línea. Usa uid o PID completo. Reinicia la tarea después de cambiar este archivo.\r\n',{flag:'wx',mode:0o600});
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.platform!=='win32'||!process.env.ProgramData)throw Error('Configura el acceso en tu VPS de Windows.');
    if(process.argv.length>3)throw Error('No pases la contraseña como argumento.');
    await gestionar(path.join(process.env.ProgramData,'HDF-Online-v1'),process.argv[2]);
  }catch(e){console.error(e.message);process.exitCode=1;}
}
