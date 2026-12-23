# Referencia de protocolo y cliente de bajo nivel

Empieza por JUEGO.md si usas el adaptador de alto nivel. Este documento describe la implementación interna y los mensajes para otros motores. Utiliza una sola instancia de conexión por jugador.

`cliente/hdf.mjs` es un módulo ES para JavaScript moderno con fetch, WebSocket, structuredClone y Web Crypto. Se puede importar desde una interfaz web o una WebView compatible. El ejecutable debe incorporar ese código mediante el proyecto original y volver a compilarse. El Caddyfile solo determina a qué servicio se envía cada conexión.

En la API adjunta hay referencias a `frontend/platform/session/session.js` y a orígenes Tauri. Son pistas para localizar el código. Los adjuntos no identifican con certeza el motor ni el protocolo actual del ejecutable. Si usa C#, C++, Godot u otro motor, implementa los mismos intercambios en su biblioteca de red. Un cliente Socket.IO, UDP o con protocolo binario necesita un adaptador específico.

## 1. Cuenta

Importa el módulo desde el código que gestiona la sesión. Usa credenciales introducidas en la interfaz. Con el objeto que devuelven `registrar`, `entrar` o `recuperar` ya tienes una sesión.

```js
import { cuentas, documentoNuevo, conectarSala, nuevaSala } from './cliente/hdf.mjs';

const api = cuentas();
let sesion, guardado;

async function iniciarSesion(email, password) {
  sesion = await api.entrar(email, password);
  guardado = sesion.doc ?? documentoNuevo(sesion);
  return guardado;
}

async function registrarCuenta(email, nombre, password) {
  sesion = await api.registrar(email, nombre, password);
  guardado = sesion.doc ?? documentoNuevo(sesion);
  // Muestra este código una sola vez al propietario por la interfaz privada.
  return { codigoRecuperacion: sesion.code, guardado };
}
```

La API devuelve `uid`, `pid`, `name`, `token`, `doc` y `code`. En rutas y en `accountId` usa el `uid` interno. El `pid` del tipo WSR es público. El módulo añade el encabezado Bearer de la cuenta. No pongas contraseñas, códigos ni tokens en el WebSocket, en URLs, en telemetría ni en capturas de depuración. Usa almacenamiento seguro del sistema si necesitas recordar la sesión.

## 2. Guardado

El borrador de trabajo conserva la última revisión confirmada. Un documento nuevo tiene revisión local 0 y ocho secciones con `updatedAt` y `data`. La primera escritura transmite 1 sin If-Match. Las siguientes envían la revisión anterior en If-Match y la nueva en el JSON. Actualiza solo los datos que cambien. Evita dos escrituras simultáneas desde el mismo cliente.

```js
async function cambiarAjustes(cambios) {
  const borrador = structuredClone(guardado);
  Object.assign(borrador.settings.data, cambios);
  borrador.settings.updatedAt = Date.now();
  try {
    guardado = await api.guardar(sesion, borrador);
    return { estado: 'guardado', guardado };
  } catch (e) {
    if (e.status === 409 && e.remoto) {
      return { estado: 'conflicto', local: borrador, remoto: e.remoto };
    }
    if (e.status === 401) return { estado: 'iniciar-sesion', local: borrador };
    if (e.temporal) return { estado: 'sin-confirmar', local: borrador, aviso: e.message };
    throw e;
  }
}
```

En un conflicto conserva ambas versiones y deja elegir o fusionar cambios compatibles. Al fusionar, parte de la versión remota completa, aplica solo los cambios elegidos y guarda sobre su revisión. Si un PUT se interrumpe, pide `await api.cargar(sesion)` antes de repetirlo. Es posible que el servidor ya haya confirmado la operación. Guarda el borrador pendiente en un sitio privado si necesitas cerrar la aplicación. Evita reintentos automáticos de registro, compras y cambios de saldo. En HTTP 429 respeta la espera.

## 3. Salas con amigos

Crea un código una sola vez con `nuevaSala()` y compártelo en privado. Ambos jugadores deben usar exactamente el mismo valor. Copia el siguiente ejemplo al módulo del juego y conecta las funciones de interfaz y simulación de tu proyecto.

```js
let sala;
function entrarEnSala(codigo, mostrarEstado, recibirEvento, sincronizar) {
  sala?.cerrar();
  sala = conectarSala(codigo, {
    obtenerTicket: () => api.ticket(sesion),
    estado(e) {
      mostrarEstado(e);
      if (e.fase === 'en-sala') sincronizar(e.id, e.peers);
    },
    mensaje(e) {
      if (e.type === 'peer-joined' || e.type === 'peer-left') {
        recibirEvento(e);
        return;
      }
      if (e.type === 'posicion' && Number.isFinite(e.x) && Number.isFinite(e.y)) {
        recibirEvento({ type: 'posicion', from: e.from, x: e.x, y: e.y });
      }
    }
  });
}
function enviarPosicion(x, y) {
  return sala?.enviar({ type: 'posicion', x, y }) ?? false;
}
async function cerrarSesion() {
  sala?.cerrar();
  if (sesion) await api.salir(sesion);
  sesion = undefined;
  guardado = undefined;
}
```

`posicion` ilustra un evento. Debes definir con tu motor los ejes, el reloj, la frecuencia, los límites del mapa, quién controla la simulación y cómo enviar un estado completo a quienes se reconectan. Solo llama a `enviarPosicion` cuando el estado de la sala esté confirmado. El retorno `false` significa que no se envió.

| Momento | Mensaje o resultado |
|---|---|
| Se abre WebSocket en `wss://bulletstromroyalemultiplayer.zap.cloud/` | Cliente envía `{"type":"join","room":"codigoCompartido","ticket":"paseDeUnUso"}`. |
| El servidor acepta | Devuelve `{"type":"joined","room":"codigoCompartido","id":"...","peers":[]}`. |
| Entra o sale alguien | El resto recibe `peer-joined` o `peer-left` con un identificador de conexión. |
| Se envía un evento | Se retransmite al resto de la sala con `from` asignado por el relay. No vuelve al emisor. |
| Se pierde la conexión | El módulo emite `reconectando`, espera progresivamente hasta 30 s y vuelve a hacer join. El identificador puede cambiar. |
| El usuario sale | Llama a `sala.cerrar()`. Se cancelan los reintentos. |

El módulo espera hasta 10 s para entrar y comprueba periódicamente la conexión. Las interrupciones transitorias no provocan el reenvío de movimientos antiguos. El navegador suele ocultar el código HTTP del intento de conexión WebSocket. El módulo puede consultar `https://bulletstromroyalemultiplayer.zap.cloud/health` y emitir `diagnostico`. Si CORS bloquea esa lectura, informa de la desconexión sin atribuirle un 502 concreto. Una respuesta HTTP 502 visible se reconoce aunque contenga HTML. La fase `rechazada` requiere corregir la solicitud o escoger otra sala.

Para un cliente web, revisa el origen real enviado por la WebView y la directiva `connect-src` de la política de contenido si existe. Conserva los destinos que ya necesite tu aplicación y permite los tres destinos HTTPS de API, HTTPS de salud del relay y WSS de la tabla de la guía. Si el origen real no está entre los admitidos, durante la instalación puedes añadir por ejemplo `-OrigenExtra 'http://localhost:5173'` para desarrollo. No uses comodines. Las pruebas Node se hacen como cliente nativo y no demuestran por sí solas que CORS o la política de contenido de la WebView sean correctos.

## 4. Límites de esta implementación

- El relay admite hasta 16 conexiones por sala y 512 en total. Cada mensaje es JSON de texto de hasta 16 KiB. Hay un límite medio de 60 mensajes por segundo con una ráfaga breve. Son parámetros iniciales, no una medida de capacidad del VPS.
- Los códigos admiten entre 1 y 40 letras ASCII, dígitos, guiones y guiones bajos. Usa los 32 caracteres aleatorios que genera `nuevaSala()`. Quien conoce el código puede entrar. La entrada con pase vincula la conexión con la sesión. La pertenencia a la lista de amigos no se valida. Los invitados sin pase no aparecen en Ojo.
- El estado de las salas vive en memoria. Tras un reinicio cada cliente debe volver a entrar y solicitar una copia actual del estado a quien dirija la partida. En este kit el relay entrega mensajes. Tu juego aún debe implementar movimiento, disparos, daño, aparición y victoria.
- Para competición o economía real, el servidor debe autenticar a los jugadores y validar acciones, recompensas y resultados. La API compartida recibe datos de progreso del cliente y el relay no verifica las reglas del juego. Usa esta versión para pruebas entre personas de confianza.

