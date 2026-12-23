# Conexión del cliente de Windows

Antes de recompilar, desde la PC de un jugador con Node 24 o posterior, ejecuta `node .\probar.mjs` en la carpeta extraída. Si falla una prueba de red, resuélvela primero. Para probar la comunicación con otro equipo ejecuta `node .\amigos.mjs` y pasa el comando mostrado a tu amigo. Los dos deben usar el mismo código. Los jugadores finales no necesitan instalar Node si tu juego ya incorpora el cliente de red.

## Valores de conexión

| Campo | Valor |
|---|---|
| Servidor HTTP de cuentas | `https://apidatabase.zap.cloud` |
| WebSocket de salas | `wss://bulletstromroyalemultiplayer.zap.cloud/` |
| Estado del servicio de salas | `https://bulletstromroyalemultiplayer.zap.cloud/health` |

Conserva la grafía `strom` del dominio. No añadas `:7777` o `:8080` a las URL públicas. No pongas `/health` en la URL del WebSocket.

## Si el proyecto usa JavaScript o una WebView compatible

Copia la carpeta `cliente` al proyecto y ajusta la ruta de importación. Incorpora el código a los controladores del juego y recompila. Copiar archivos junto al ejecutable solo funciona si este ya está programado para cargarlos. En un motor nativo implementa el contrato descrito en CLIENTE.md.

```js
import { crearConexion } from './cliente/juego.mjs';

export const red = crearConexion({
  estado(e) {
    if (e.fase === 'en-sala') {
      // Aquí ya se puede enviar. Solicita el estado actual tras reconectar.
      console.log('En sala, conexiones adicionales', e.peers.length);
    } else if (e.fase === 'reconectando') {
      console.log('Reintentando en', e.ms, 'ms');
    } else if (e.fase === 'rechazada' || e.fase === 'diagnostico') {
      console.warn(e.motivo);
    }
  },
  evento(e) {
    // Valida e.type, e.from y los límites de cada número antes de aplicar el evento.
    if (e.type === 'posicion' && Number.isFinite(e.x) && Number.isFinite(e.y)) {
      // Actualiza al jugador remoto identificado por e.from en tu motor.
    }
  }
});

export async function entrarYUnirse(email, clave, codigoRecibido) {
  const acceso = await red.entrar(email, clave);
  if (!acceso.ok) return acceso;
  const codigo = codigoRecibido || red.crearCodigo();
  return red.unir(codigo);
}
```

El anfitrión comparte en privado `resultado.codigo` con los demás jugadores. El resultado inicial de `unir` indica que empezó la conexión. Habilita la partida solo al recibir `en-sala`. En un corte de red conserva la pantalla, pausa el envío y espera una nueva confirmación antes de volver a sincronizar.

- Para registrar una cuenta llama a `await red.registrar(email, nombre, clave)`. El registro ya abre la sesión. Muestra `codigoRecuperacion` una sola vez al propietario y llama a `red.unir(codigo)`. No imprimas el resultado completo en el registro.
- Para enviar una muestra de movimiento usa `red.enviar({type:'posicion',x,y})`. Un retorno `false` indica que no se envió. Elige una frecuencia inferior a 60 mensajes por segundo, por ejemplo 15 o 20. Evita reenviar movimientos antiguos después de un corte.
- Para guardar usa una copia de `red.documento`, modifica la sección adecuada y actualiza su marca de tiempo. Pasa la revisión recibida sin incrementarla a mano.

```js
export async function guardarVolumen(volumen) {
  const d = red.documento;
  if (!d) return {ok:false, tipo:'autenticacion'};
  d.settings.data.volumen = volumen;
  d.settings.updatedAt = Date.now();
  return red.guardar(d);
}
```

- Si el resultado trae `tipo: 'conflicto'`, conserva `local` y `remoto`. Con `await red.recargar()` obtienes el documento actual y el borrador pendiente. Revisa ambos antes de fusionar o descartar. Si se interrumpe un PUT, vuelve a leer la cuenta antes de repetirlo. Solo llama a `red.descartarPendiente()` si el jugador ha elegido descartar su copia o ya has confirmado el guardado.
- Si aparece `temporal` o un HTTP 502, comunica la interrupción y conserva el progreso. Las escrituras y el registro no se duplican automáticamente. `ocupado` indica que otra operación sigue en curso. El borrador vive en memoria. Para tolerar el cierre de la aplicación debes guardarlo localmente de forma privada.
- Usa `red.salirDeSala()` para desconectar y `await red.salir()` para cerrar sesión. El cierre de sesión avisa si hay un borrador pendiente.

## Alcance

Se incluye el transporte de mensajes. El juego define movimiento, mapa, disparos, daño, autoridad y sincronización. Las salas funcionan por código y en memoria. El cliente actualizado solicita un pase ligado a la sesión antes de entrar en sala. Las conexiones sin pase son invitados y no aparecen en el panel. Para competición debes exigir pases a todos y validar las acciones en el servidor. El archivo original no contenía el .exe del juego ni sus fuentes. No se puede confirmar qué protocolo espera esa compilación.
