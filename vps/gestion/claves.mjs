// Coloca en el directorio privado la clave de firma de las versiones y la clave maestra de la bóveda.
// La clave de firma viaja en firma\ojo-firma.pem porque el juego ya lleva dentro su mitad pública.
// Nunca se sobrescribe una clave existente: cambiarla dejaría a los jugadores sin actualizaciones.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createPublicKey,createPrivateKey} from 'node:crypto';

const publica=pem=>createPublicKey(createPrivateKey(pem)).export({type:'spki',format:'der'}).subarray(-32).toString('hex');
export function colocar(dir,origen){
  const maestra=path.join(dir,'ojo-maestra.key'),firma=path.join(dir,'ojo-firma.pem');
  if(!fs.existsSync(maestra))fs.writeFileSync(maestra,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600,flush:true});
  if(fs.existsSync(origen)){
    const pem=fs.readFileSync(origen,'utf8');
    if(!fs.existsSync(firma))fs.writeFileSync(firma,pem,{flag:'wx',mode:0o600,flush:true});
    else if(publica(fs.readFileSync(firma,'utf8'))!==publica(pem))
      throw Error('La VPS ya firma con otra clave. Se conserva la suya. Revisa '+firma);
  }
  if(!fs.existsSync(firma))throw Error('Esta VPS no tiene todavía la clave de firma. Copia tu ojo-firma.pem en la carpeta firma de este paquete y repite. Sin ella no se pueden publicar versiones.');
  return publica(fs.readFileSync(firma,'utf8'));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const dir=process.argv[2];
    if(!dir||!fs.existsSync(path.join(dir,'hdf-v1.txt')))throw Error('No se encontró el directorio privado de HDF.');
    const huella=colocar(dir,path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))),'firma','ojo-firma.pem'));
    console.log('Claves privadas en su sitio. Firma pública: '+huella);
  }catch(e){console.error('CLAVES | '+e.message);process.exitCode=1;}
}
