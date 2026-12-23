// Cada jugador ejecuta este programa desde su propio equipo con Node 24+.
import { createInterface } from 'node:readline';
import { conectarSala, nuevaSala, LOCAL, PRODUCCION } from './cliente/hdf.mjs';
const local = process.argv.includes('--local');
const room = process.argv.slice(2).find(arg => arg !== '--local') || nuevaSala();
if (!/^[a-f0-9]{32}$/.test(room)) throw new Error('Copia el código de 32 caracteres que generó tu amigo.');
console.log(local ? 'Repite el comando en otra ventana del mismo VPS.' : 'Pasa este comando en privado a la otra PC.');
console.log('node .\\amigos.mjs ' + room + (local ? ' --local' : ''));
console.log('Escribe una línea y pulsa Intro. Para salir usa /salir.');
const entrada = createInterface({ input:process.stdin, output:process.stdout });
const limpio = s => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,300);
const sala = conectarSala(room, {
  destino:local ? LOCAL : PRODUCCION,
  estado(e) {
    if (e.fase === 'en-sala') console.log('En sala. Otros conectados:', e.peers.length);
    else if (e.fase === 'rechazada') { console.error(limpio(e.motivo)); entrada.close(); process.exitCode = 1; }
    else if (e.fase === 'reconectando') console.log('Corte. Reintento en ' + e.ms + ' ms.');
    else if (e.fase === 'diagnostico') console.log(limpio(e.motivo));
  },
  mensaje(e) {
    if (e.type === 'peer-joined') console.log('Entró un amigo.');
    if (e.type === 'peer-left') console.log('Salió un amigo.');
    if (e.type === 'prueba' && typeof e.texto === 'string') console.log('Amigo:', limpio(e.texto));
  }
});
entrada.on('line', texto => {
  if (texto === '/salir') return entrada.close();
  if (!sala.enviar({type:'prueba', texto:limpio(texto)})) console.log('Aún sin conexión. No se envió.');
});
entrada.on('close', () => {
  sala.cerrar();
  process.stdin.unref?.();
});
