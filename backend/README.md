# Servidor de cuentas

Guarda en PostgreSQL las cuentas de Bullet Storm Royale: correo, contraseña cifrada (Argon2id) y todo el progreso
(monedas, inventario, misiones, pase, estadísticas, amigos y ajustes). Rust, axum y sqlx.

## Ponerlo en marcha

**Con un VPS (ZAP-Hosting), sigue [servidor/GUIA.md](../servidor/GUIA.md): publica también la web del juego.**
Con Supabase y Render, sigue [DESPLIEGUE.md](DESPLIEGUE.md). En general:

1. **Base de datos.** Crea un proyecto PostgreSQL gratuito en Neon o Supabase y copia su cadena de conexión.
   Las tablas se crean solas al arrancar el servidor.
2. **Servidor.** Publica esta carpeta en un hosting que acepte Docker (Render, Railway, Fly.io…) con las variables de
   [.env.example](.env.example). La única obligatoria es `DATABASE_URL`: ponla tú en el panel del hosting.
   Comprueba que `https://TU-SERVIDOR/health` responde `{"ok":true}`.
3. **Juego.** Escribe esa dirección en `frontend/assets/static/cloud-config.js`, y después `npm run build` y
   `cargo build --release`.

Para probarlo en este equipo (PowerShell):

```powershell
$env:DATABASE_URL = "postgres://…"; cargo run
```

Con `npm run dev`, en la consola del navegador: `localStorage['wsr.api'] = 'http://localhost:8080'` y recarga.

## Cómo se comporta

- Se juega siempre con la copia local; se sube cada 20 s si hay cambios, al ocultar la ventana, al cerrar y al salir de la cuenta.
- Sin conexión se puede seguir jugando si la sesión estaba iniciada; se sube al volver.
- Si dos equipos cambian datos a la vez, gana la sección más reciente (perfil, misiones, amigos…).
- Las cuentas que ya existían en un equipo se registran y suben solas la primera vez que se entra con ellas.
- Los invitados no se guardan en la nube.

## API

| Ruta | Uso |
| --- | --- |
| `POST /v1/auth/register` | `{name,email,password}` → cuenta, token y código de recuperación |
| `POST /v1/auth/login` | `{email,password}` → token y documento |
| `POST /v1/auth/recover` | `{email,code,password}` → cambia la contraseña, renueva el código y cierra las demás sesiones |
| `POST /v1/auth/logout` | cierra la sesión del token |
| `GET /v1/auth/providers`, `/v1/auth/google/start`, `/callback`, `POST /finish` | acceso con Google (sólo con sus variables definidas) |
| `GET/POST /v1/rooms`, `POST /v1/rooms/join` | salas abiertas, crear sala y entrar con código, clave, amistad o lista blanca |
| `POST /v1/rooms/{id}/state\|leave\|start\|kick` | sala de espera: señal de vida, salir, empezar y expulsar o banear (anfitrión) |
| `GET/PUT /v1/accounts/{id}` | documento de la cuenta; `If-Match` = revisión leída, `409` = documento más reciente |
| `GET /v1/leaderboard?by=points\|wins\|kills\|damage` | clasificación (nombre e ID público, nunca el correo) |
| `GET /health` | comprobación de estado |

Límites: 20 intentos de acceso y 240 peticiones por minuto e IP, bloqueo progresivo tras 5 contraseñas erróneas, 2 MB por cuenta.
El límite por IP y las salas viven en memoria: valen para una instancia y se vacían al reiniciar.
Un correo que ya tiene cuenta con contraseña no se enlaza solo a Google: aquí el correo no se verifica al registrarse.

### El Ojo de Dios

El panel (`ojo.html`) usa `src/admin.rs`; el juego, `src/live.rs`. Las tablas se crean con `migrations/0003_ojo_de_dios.sql`.

| Ruta | Uso |
| --- | --- |
| `GET /v1/live` | configuración publicada (precios, balance, eventos, avisos); pública |
| `POST /v1/live/me` | señal de vida; devuelve envíos y órdenes pendientes |
| `POST /v1/live/match` | telemetría de la partida; devuelve órdenes del observatorio |
| `POST /v1/codes`, `POST /v1/report` | canjear un código, reportar a un jugador |
| `POST /v1/admin/claim` | `{key}`: la cuenta pasa a ser propietaria (`ADMIN_CLAVE`, 16 caracteres o más; vacía, desactivado) |
| `GET /v1/admin/state`, `/pulse`, `/accounts`, `/match/{id}` | lectura para administradores |
| `GET /v1/admin/online`, `/v1/admin/db`, `/v1/admin/db/{tabla}?q=&page=` | conectados ahora y explorador de la base de datos, solo lectura (`src/tables.rs`) |
| `POST /v1/admin/do` | todas las acciones: `{op,reason,text,arg}`; permisos por rol y registro de auditoría |

## Lo que todavía no hace

Las salas reúnen a los jugadores y dan la salida a la vez, pero cada uno juega la partida en su equipo contra bots: no hay
servidor de combate.

El juego calcula en el equipo del jugador las monedas, los premios y los resultados, y el servidor sólo comprueba que el
documento sea razonable. Alguien con conocimientos puede alterar **su propia** cuenta. Antes de vender diamantes con dinero
real o de dar premios por la clasificación, esas operaciones deben calcularse en el servidor.

## Pruebas

```powershell
$env:TEST_DATABASE_URL = "postgres://…una base vacía y desechable…"; cargo test
```

Sin esa variable, la prueba contra la base de datos se omite. **La prueba borra las cuentas de esa base.**
