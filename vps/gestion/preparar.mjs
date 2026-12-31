// Despliegue únicamente desde el instalador de Windows. No copia datos del ZIP.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
import {DatabaseSync, backup} from 'node:sqlite';

const kit=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const hash=b=>createHash('sha256').update(b).digest('hex');
const normal=b=>b.toString('utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').trim();
const conocidas = new Set([
  '7327d1a156c4fdf1b9753ab7b7a3a607cf610bdaac864bb3b8f7b4a5a4a1574a',
  'b29dae8cc3f9e16bb2333944bde73dcae01d1ff993b2afd67004271b0ddba3d2',
  '6359c49614cc6493cd5a301cb0e3cbdbb9aef36833aba1ad4ddca6362a8deffc', // api.mjs del panel 1.1
  'be9c229867fddb06cd12d36d514f1ef50ad78124f7b37021c43f5d8d84dbb39d', // multiplayer.mjs del panel 1.1
  '04d2f475a42e65b05b471caab63b654028b794c2325704c7c4bb2787e9734171', '4092923a467adbdab5d1891c75555e4c00cd0d12fbb3d994b8c1b0acceedae5a', // api.mjs y multiplayer.mjs con la conexión del juego
  '37461741eafb9469187d62762ea44b59e9146e7cac6478d98781008566f798f4',

  '0ad4c9c43d92fbc7c8350c0e03570a147af5ead439367d67bf4d19a152cb60e4', // package.json entregado
  '174b5e91b764035d5a980b01b589dcfa906fe3f707a89e1519a71f5854153a84', // copia con delimitadores
  '69e5171089ca9ef91a2488375ba509a86eadfbc7e0c9560d1935fcfc0458f073', // esquema equivalente del primer kit
  'e077394db3e398cb1dbc752b902a73ab51fbac17361b6c7cbf02e26feca047f5'
]);
/** Un Caddyfile que sólo publica los tres dominios de HDF se puede sustituir. Si lleva otros sitios u opciones globales, no se toca. */
export function soloHdf(b) {
  const s=normal(b).split('\n').filter(l=>/^\S.*\{\s*$/.test(l)).map(l=>l.replace(/\{\s*$/,'').trim());
  return s.length>0&&s.every(x=>['apidatabase.zap.cloud','bulletstromroyalemultiplayer.zap.cloud','ojo-de-dios-hdf.zap.cloud'].includes(x));
}
function revisarRuta(p) {
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  if(st?.isSymbolicLink())throw Error('Ruta redirigida. Revisa '+p);
  return st;
}
async function baseDeDatos(base,nueva) {
  const dir=path.join(base,'datos');
  const dbPath=path.join(dir,'juego.sqlite3');
  revisarRuta(dir);
  if (!revisarRuta(dbPath)) {
    if (fs.existsSync(dir) && fs.readdirSync(dir).length)throw Error('Hay datos auxiliares pero falta juego.sqlite3. Localiza primero la base en '+dir);
    if(!nueva)throw Error('No existe '+dbPath+'. Para una instalación realmente vacía indica -BaseNueva. No se han copiado archivos.');
    console.log('Se creará una base vacía al iniciar la API.');
    return;
  }
  if(fs.statSync(dbPath).size===0) throw Error('La base está vacía (0 bytes). Revisa las copias antes de continuar.');
  const db=new DatabaseSync(dbPath,{readOnly:true});
  try {
    if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('La base existente no pasó la comprobación. No se modifica.');
    for(const n of ['cuentas','sesiones','guardados','versiones','partidas','movimientos','objetos'])db.prepare('SELECT 1 FROM '+n+' LIMIT 1').get();
    const dirBack=path.join(dir,'copias');
    revisarRuta(dirBack);
    fs.mkdirSync(dirBack,{recursive:true});
    const file=path.join(dirBack,'antes-de-instalar-'+Date.now()+'-'+randomUUID().slice(0,8)+'.sqlite3');
    await backup(db,file);
    const prueba=new DatabaseSync(file,{readOnly:true});
    try {
      if(prueba.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Copia SQLite incorrecta. No se continúa.');
    } finally { prueba.close(); }
    console.log('Base existente conservada. Copia SQLite verificada en '+file);
  } finally { db.close(); }
}
function listar(dir,prefix='') {
  const lista=[];
  for(const e of fs.readdirSync(path.join(dir,prefix),{withFileTypes:true})){
    const rel=path.join(prefix,e.name);
    if(e.isDirectory())lista.push(...listar(dir,rel));
    else if(e.isFile())lista.push(rel);
    else throw Error('Archivo inesperado en el paquete: '+rel);
  }
  return lista;
}
/** El módulo ws 8 que ya funciona en la VPS se conserva. */
function wsInstalado(base) { try { return JSON.parse(fs.readFileSync(path.join(base,'node_modules','ws','package.json'),'utf8')).version.startsWith('8.'); } catch { return false; } }
export async function preparar(base,caddy,{nueva=false,actualizar=false}={}) {
  const plan=[];
  const partes = [
    [path.join(kit,'HDF-SERVER'),base,['api.mjs','ojo.mjs','esquema.sql','multiplayer.mjs','package.json','package-lock.json',
       ...listar(path.join(kit,'HDF-SERVER'),'control'),...(wsInstalado(base)?[]:listar(path.join(kit,'HDF-SERVER'),'node_modules'))]],
    [path.join(kit,'caddy'),caddy,['Caddyfile',...(fs.existsSync(path.join(kit,'caddy','caddy_windows_amd64.exe'))&&!fs.existsSync(path.join(caddy,'caddy_windows_amd64.exe'))?['caddy_windows_amd64.exe']:[])]]   // si la VPS ya tiene el suyo se conserva
  ];
  for(const [src,dst,files] of partes){
    if(path.resolve(src).toLowerCase()===path.resolve(dst).toLowerCase())throw Error('Extrae el kit en C:\\HDF-Reparado, separado de la instalación.');
    revisarRuta(dst);
    for (const name of files) {
      const from=path.join(src,name),to=path.join(dst,name);
      for(let p=path.dirname(to);p!==dst;p=path.dirname(p))revisarRuta(p);
      const content=fs.readFileSync(from);
      const old=revisarRuta(to);
      if (old) {
        if (!old.isFile())throw Error('Se esperaba un archivo: '+to);
        const data=fs.readFileSync(to);
        if (data.equals(content)) continue;
        const permiso = (name==='ojo.mjs' && hash(data)==='f7bb40b58dad37e6e1e7e458fd4082076783191324612f7d9bf1b8e523866506') ||
            (name==='ojo.mjs' && hash(data)==='3b309f04a4d461c90446c13c221f6fde031fc991588eb3f09f62c799a2808d27') ||
            (name==='ojo.mjs' && (hash(data)==='d7b2acb73be93d2cc0d33a819e08dc5f13db35fcf47da6b84001cb088dad686c' || data.includes("from './control/index.mjs'"))) ||
            name.startsWith('control'+path.sep) ||
            (name==='Caddyfile' && normal(data).replace(/\s+/g,' ')==='apidatabase.zap.cloud { reverse_proxy 127.0.0.1:8080 } bulletstromroyalemultiplayer.zap.cloud { reverse_proxy 127.0.0.1:7777 }') || (name==='Caddyfile' && soloHdf(data)) || (name==='multiplayer.mjs' && actualizar) || conocidas.has(hash(data)) ||
            (!name.endsWith('.exe') && normal(content)===normal(data));
        if (!permiso)throw Error('Tu copia es diferente. Se conserva '+to+'. Revisa la diferencia antes de instalar.');
      }
      plan.push({from,to,old,sha:hash(content)});
    }
  }
  await baseDeDatos(base,nueva);
  const sufijo='.antes-hdf-'+Date.now()+'.bak';
  const aplicados=[];
  try {
    for (const x of plan) {
      fs.mkdirSync(path.dirname(x.to),{recursive:true});
      const tmp=x.to+'.hdf-'+randomUUID()+'.tmp';
      try{
        fs.copyFileSync(x.from,tmp,fs.constants.COPYFILE_EXCL);
        if(hash(fs.readFileSync(tmp))!==x.sha)throw Error('Copia incompleta: '+x.to);
        if(x.old) {
          fs.copyFileSync(x.to,x.to+sufijo,fs.constants.COPYFILE_EXCL);
          console.log('Copia anterior: '+x.to+sufijo);
        }
        if(!x.old && fs.existsSync(x.to)) throw Error('Apareció otro archivo en '+x.to);
        fs.renameSync(tmp,x.to);
        aplicados.push(x);
      } finally {fs.rmSync(tmp,{force:true});}
    }
  } catch (e) {
    for (const x of aplicados.reverse()) {
      try {
        if (hash(fs.readFileSync(x.to))!==x.sha)continue;
        if(x.old) fs.copyFileSync(x.to+sufijo,x.to);
        else fs.unlinkSync(x.to);
      } catch { console.error('Revisa la copia de '+x.to); }
    }
    throw e;
  }
  if(fs.existsSync(path.join(base,'multiplayer,mjs')))console.log('Se conserva el archivo antiguo con coma. Node usará solo multiplayer.mjs, con punto.');
  console.log('Archivos instalados o actualizados: '+plan.length+'.');
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    if(process.platform!=='win32')throw Error('Utiliza VPS.ps1 en Windows Server.');
    await preparar('C:\\HDF-SERVER','C:\\caddy',{nueva:process.argv.includes('--nueva'),actualizar:process.argv.includes('--actualizar')});
  }catch(e){console.error('INSTALACIÓN DETENIDA | '+e.message);process.exitCode=1;}
}
