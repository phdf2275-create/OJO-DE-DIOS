# Publicar el juego en tu VPS de ZAP-Hosting

Al terminar tendrás el juego en `https://tu-dominio`, con cuentas en la nube, salas en línea, HTTPS automático y copias diarias.

## 1. Prepara el VPS (una vez)

1. En el panel de ZAP-Hosting, abre tu VPS y comprueba el sistema: **Ubuntu 24.04** (también valen 22.04 y Debian 12). Si
   tiene otro o Windows, reinstálalo desde el panel. **Reinstalar borra lo que haya dentro.**
2. Anota la **IP** y ten a mano la contraseña de `root`. No la envíes por chat ni la guardes en el proyecto.
3. Mínimo recomendado: 2 GB de memoria y 15 GB libres.

Tiene que ser un VPS o un servidor dedicado: un «servidor de juego» o un hosting web de ZAP no permiten instalarlo.

## 2. Elige la dirección

- **Tu dominio (recomendado):** crea un registro **A**, por ejemplo `juego.midominio.com`, con la IP del VPS.
- **Subdominio gratuito de ZAP:** en el apartado DNS del panel de tu VPS.
- **Sin nada:** deja el dominio vacío y se usará `1-2-3-4.sslip.io` (tu IP). Sirve para probar.

## 3. Súbelo

Abre **`servidor\SUBIR-AL-VPS.cmd`** con doble clic. Pide la IP y el dominio, compila el juego, lo sube y lo instala.
La contraseña del VPS la escribes tú en esa ventana cuando la pida (no se ve al escribir). La primera vez puede preguntar si
confías en el servidor: escribe `yes`.

La primera instalación suele tardar entre 5 y 15 minutos. Al final se abre tu juego en el navegador.

**Para publicar una versión nueva**, abre el mismo archivo otra vez. Las cuentas se conservan.

## 4. Entrar con Google (opcional)

El botón ya está en el login; falta autorizarlo con tu cuenta de Google:

1. En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto.
2. Configura la **pantalla de consentimiento** (Google Auth Platform): tipo **Externo**, nombre del juego y tu correo.
   Cuando funcione, publícala para que entre cualquiera; mientras tanto sólo entran los usuarios de prueba que añadas.
3. Crea un **cliente OAuth** de tipo **Aplicación web** con esta URI de redireccionamiento, sin cambiar nada más que el dominio:
   `https://TU-DOMINIO/v1/auth/google/callback`
4. Abre **`servidor\ACTIVAR-GOOGLE.cmd`** y pega ahí el ID y el secreto. Se guardan sólo en tu VPS.

En el ejecutable de Windows, Google no está disponible: se entra con correo y contraseña.

## 5. El ejecutable (.exe)

El script deja tu dirección escrita en `frontend/assets/static/cloud-config.js`. Para que el .exe use el servidor:
`npm run build` y después `cargo build --release`.

## 6. El Ojo de Dios (panel de administración)

Al terminar, el paso 3 enseña la dirección del panel, `https://TU-DOMINIO/ojo.html`, y tu **clave de propietario**.

1. Crea tu cuenta en el juego, si no la tienes.
2. Abre el panel y entra con ese mismo correo y contraseña.
3. La primera vez pide la clave de propietario: escríbela y esa cuenta queda al mando. No hará falta más.

Para añadir a alguien: debe tener cuenta en el juego; en **Administradores → Añadir administrador** elige su cuenta y su rol.
La clave se puede volver a ver en el VPS con `grep ADMIN_CLAVE /opt/bullet-storm/.env`. Quien la tenga puede tomar el panel: no la compartas.

En **Servidor en vivo** escribes el dominio del juego y ves quién está conectado y la base de datos real (solo lectura, sin
contraseñas; hace falta rol de Propietario o Superadmin). Cada servidor solo admite su propio panel: para otro dominio, el botón te
lleva a `https://ESE-DOMINIO/ojo.html`.

Los precios, el balance, los eventos y los avisos llegan a los jugadores en menos de un minuto. Los ajustes de saldo e
inventario se aplican cuando el jugador tiene el juego abierto; si no está, esperan a que vuelva.

## Mantenimiento

Entra con `ssh root@TU-IP` y ve a `cd /opt/bullet-storm/servidor`. Para no repetirlo: `alias dc='docker compose --env-file ../.env'`

| Quiero… | Orden |
| --- | --- |
| Ver si todo está encendido | `dc ps` |
| Ver errores | `dc logs --tail 50 api web` |
| Reiniciar | `dc restart` |
| Hacer una copia ahora | `./copia.sh` |

Las copias (las 14 últimas) están en `/opt/bullet-storm/copias`, **en el mismo VPS**: descarga alguna de vez en cuando con
`scp root@TU-IP:/opt/bullet-storm/copias/*.gz .`

`/opt/bullet-storm/.env` contiene la clave de la base de datos y la de propietario del panel. No lo borres ni lo compartas.

## Si algo falla

- **«Todavía no responde»:** casi siempre el dominio aún no apunta a la IP. Espera unos minutos y repite el paso 3.
- **«Los puertos 80/443 ya los usa otro programa»:** el VPS trae Apache o Nginx. El mensaje dice cómo pararlo.
- **«Permission denied»:** contraseña o usuario incorrectos. ZAP permite cambiar la de `root` en su panel.
- **`REMOTE HOST IDENTIFICATION HAS CHANGED`:** normal si has reinstalado el VPS. Ejecuta `ssh-keygen -R TU-IP` y repite.

## Qué hace y qué no

Las cuentas, el progreso, la clasificación y las salas (código, clave, lista blanca, expulsiones y salida a la vez) funcionan
entre jugadores. **El combate todavía no:** al empezar, cada jugador juega en su equipo contra bots con las mismas reglas.

**El Ojo de Dios** gobierna lo que hace el juego de cada jugador, pero la partida y la cartera se calculan en su equipo: alguien
que modifique el juego podría ignorar el balance o un bloqueo de tienda. Las suspensiones sí las aplica el servidor. Las partidas de
invitados no aparecen. La tienda de Diamantes sigue en modo de prueba y los entrega sin cobrar; el panel los marca «sin cobro».
