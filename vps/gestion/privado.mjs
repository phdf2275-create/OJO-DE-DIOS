// El texto introducido se queda en memoria. La consola no recibe ni un eco ni el historial.
import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';
export async function conEntradaOculta(usar){
  const {stdin,stdout}=process;
  if(!stdin.isTTY||!stdout.isTTY||typeof stdin.setRawMode!=='function')
    throw Error('Abre PowerShell en una terminal privada. No redirijas la entrada ni la salida.');
  const oculto=new Writable({write(_datos,_tipo,hecho){hecho();}});
  const rl=createInterface({input:stdin,output:oculto,terminal:true,historySize:0});
  let cancelado=false;
  rl.once('SIGINT',()=>{cancelado=true;rl.close();});
  const lineas=rl[Symbol.asyncIterator]();
  async function leer(etiqueta) {
    if(cancelado) throw Error('Entrada cancelada.');
    stdout.write(etiqueta+' ');
    const linea=await lineas.next();
    stdout.write('\n');
    if(cancelado||linea.done) throw Error('Entrada cancelada.');
    return linea.value;
  }
  try {return await usar(leer);}
  finally {rl.close();oculto.end();}
}
