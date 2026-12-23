# Integración para el panel existente

El único campo de dirección para Ojo de Dios es `https://ojo-de-dios-hdf.zap.cloud`. La página, las consultas y los eventos usan exactamente la raíz del dominio. El panel debe ejecutarse en ese origen HTTPS. Copia `Panel` a tu proyecto de Claude, separado del cliente del juego. El formulario de acceso pide únicamente la contraseña que elegiste en la VPS. No añadas usuario, correo ni código de verificación. La dirección ya viene configurada en el conector. No guardes la contraseña en el proyecto, ni siquiera en las variables de compilación.

Si ya habías integrado el paquete anterior, actualiza los dos módulos de Panel y sustituye el formulario de acceso. El cliente de juego que venía con HDF-Cliente-Ojo sigue siendo compatible.

## Formulario de acceso

Adapta tu formulario existente o usa este ejemplo.

```html
<form id="entrada">
  <label for="clave">Contraseña del panel</label>
  <input id="clave" type="password" autocomplete="current-password" required>
  <button type="submit">Entrar</button>
  <p id="aviso" role="alert"></p>
</form>
```

Conecta el envío a la función `abrirPanel` que aparece más abajo. Usa tu propio objeto `vista`. En este ejemplo la entrada queda oculta mientras consultas los datos. Vuelve a mostrarla al cerrar sesión o recibir `sesion-finalizada`.

```js
const form = document.querySelector('#entrada');
const campo = form.querySelector('#clave');
const aviso = form.querySelector('#aviso');
const boton = form.querySelector('button');
form.addEventListener('submit', async e => {
  e.preventDefault();
  if (boton.disabled) return;
  boton.disabled = true;
  aviso.textContent = '';
  try {
    const acceso = abrirPanel(campo.value, vista);
    campo.value = '';
    await acceso;
    form.hidden = true;
  } catch (error) {
    aviso.textContent = error.status === 401 ? 'Contraseña incorrecta.'
      : error.status === 429 ? 'Espera un minuto e inténtalo otra vez.'
      : 'No se pudo conectar al panel.';
    await cerrar().catch(() => {});
  } finally {
    boton.disabled = false;
  }
});
```

## Qué conectar a la interfaz

```js
import { conectarPanel } from './Panel/conectar.mjs';

let sesion;
export async function abrirPanel(clave, vista) {
  sesion = await conectarPanel({
    url: 'https://ojo-de-dios-hdf.zap.cloud',
    clave,
    alEstado: e => vista.totalCuentas(e.cuentas),
    alDirecto: e => {
      if (e.disponible) vista.actualizarSalas(e.total, e.salas, e.jugadores);
      else vista.sinDatosEnDirecto();
    },
    alCambiarCuenta: e => {
      vista.totalCuentas(e.cuentas);
      vista.actualizarFichaSiAbierta(e.uid);
    },
    alConexion: estado => {
      if (estado === 'sesion-finalizada') {
        form.hidden = false;
        vista.limpiarDatosPrivados();
      }
      vista.conexion(estado);
    }
  });
  const datos = await sesion.cuentas();
  vista.listarCuentas(datos.jugadores, datos.siguiente);
}
export const buscar = (texto, desde = 0) => sesion.cuentas(texto, desde);
export const ficha = uid => sesion.ficha(uid);
export async function cerrar() {
  try { await sesion?.cerrar(); }
  finally {
    sesion = undefined;
    form.hidden = false;
    vista.limpiarDatosPrivados();
  }
}
```

`vista` representa los métodos que ya use tu web. Sustituye esos nombres por tus funciones de interfaz. No se ha modificado el proyecto de Claude porque su código no estaba en los dos ZIP. Maneja las excepciones de acceso y borra los campos del formulario tras iniciar sesión. Al recibir `sesion-finalizada` limpia la información privada y vuelve a pedir acceso. La sesión dura 30 minutos y un nuevo inicio sustituye al anterior. Los eventos se recuperan al reconectar mediante un estado completo. Conviene releer la ficha abierta al reconectar.

| Método del conector | Datos reales que devuelve |
|---|---|
| `resumen()` | cuentas visibles, relay, enLinea, salas, jugadores |
| `cuentas(buscar, desde)` | hasta 100 cuentas con uid, pid, nombre, revisión, nivel, rango, puntos y estadísticas. Usa siguiente para paginar hasta null |
| `ficha(uid)` | datos de la cuenta, saldo en wallet e inventario en inventory |
| `enSala()` | jugadores con cuenta y conexión de sala verificadas. Cada entrada tiene uid, pid, nombre, desde y salas |
| `cerrar()` | cierra el flujo y revoca la sesión de consulta |

Para una cuenta sin guardado, la revisión es 0 y algunos campos están vacíos. Los campos del perfil proceden del guardado que admite tu API. El panel solo los consulta. La API actual sigue aceptando valores enviados por el jugador y no garantiza la validez competitiva de esos datos.

## Recuento

- Una cuenta conectada varias veces figura una sola vez. Estar registrado, tener una sesión iniciada o estar en el menú no implica estar jugando en una sala.
- La API valida un pase de un solo uso ligado a la sesión de jugador y a la conexión real. Los códigos privados de las salas se sustituyen por identificadores aleatorios.
- No se cuentan bots locales, invitados, clientes antiguos sin pase ni cuentas de prueba con dirección terminada en @example.invalid. Si un bot posee una cuenta normal, excluye su uid o PID en el servidor. Esto no detecta automáticamente a una persona frente a un programa que use credenciales válidas.
- `disponible: false` o `relay: false` indica que falta la señal del servidor. Presenta «Sin conexión» en lugar de mostrar cero jugadores. Un cero con conexión significa que no hay cuentas válidas en salas.
- Usa texto plano al mostrar datos del juego. No insertes HTML de los jugadores. No guardes claves ni tokens en URLs o almacenamiento persistente del navegador.

## Contrato de red

El acceso envía solo `{op: "entrar", clave}`. El módulo usa POST con JSON en la raíz para `entrar`, `estado`, `jugadores`, `jugador`, `salas` y `salir`. El GET de la misma URL con `Accept: text/event-stream` entrega los eventos inicio, cuentas, guardado, salas y sesion-finalizada. Las consultas y el flujo requieren la sesión administrativa en Authorization. Las visitas normales del navegador cargan el index.html de la web. No hace falta crear otro subdominio, ruta de administración ni socket público.

## Texto que puedes dar a Claude junto con la carpeta Panel

Integra Panel/conectar.mjs en Ojo de Dios. Conserva el diseño existente. Usa un solo campo de dirección con https://ojo-de-dios-hdf.zap.cloud y un formulario privado con un único campo de contraseña. Elimina el antiguo campo de verificación y cualquier llamada que espere un código de móvil. Usa conectarPanel como se muestra arriba. Sustituye los datos simulados por cuentas(), ficha(uid), resumen() y alDirecto. Separa las cuentas registradas de los jugadores en sala. No inventes números si falla la conexión. No guardes secretos en el proyecto. Implementa la paginación, búsqueda, cierre de sesión y la caducidad. Limita esta integración a consultas. Entrega la compilación web estática con index.html en la raíz.
