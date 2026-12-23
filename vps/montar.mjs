// Completa esta carpeta con lo que no se guarda en el repositorio. Uso: node vps/montar.mjs "C:\ruta\al\HDF-VPS anterior"
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const aqui=path.dirname(fileURLToPath(import.meta.url)), web=path.join(aqui,'..','panel-web','ojo-web');
const CADDY='b85c0afa336d6e9dbcb1f5216f062d14fe6f770e7b9b5b4984dd7d97c983588c'; // la misma huella que exige comprobar.mjs
const previo=process.argv[2];
try {
  if(!previo)throw Error('Indica la carpeta HDF-VPS que contiene firma\\ojo-firma.pem y caddy\\caddy_windows_amd64.exe.');
  if(!fs.existsSync(path.join(web,'assets','control','control.js')))throw Error('Compila antes el panel: npm ci y npm run build en panel-web.');
  for(const rel of ['firma/ojo-firma.pem','caddy/caddy_windows_amd64.exe']){
    const de=path.join(previo,rel),a=path.join(aqui,rel);
    if(!fs.existsSync(de))throw Error('Falta '+de);
    if(rel.endsWith('.exe')&&createHash('sha256').update(fs.readFileSync(de)).digest('hex')!==CADDY)throw Error('El ejecutable de Caddy no es el esperado.');
    if(path.resolve(de)===path.resolve(a))continue;
    fs.mkdirSync(path.dirname(a),{recursive:true});fs.copyFileSync(de,a);
  }
  fs.rmSync(path.join(aqui,'ojo-web'),{recursive:true,force:true});
  fs.cpSync(web,path.join(aqui,'ojo-web'),{recursive:true});
  execSync('npm ci --omit=dev',{cwd:path.join(aqui,'HDF-SERVER'),stdio:'inherit'});
  console.log('Paquete completo. Compruébalo con: node vps/comprobar.mjs');
} catch(e) { console.error('No se ha completado el paquete. '+e.message); process.exitCode=1; }
