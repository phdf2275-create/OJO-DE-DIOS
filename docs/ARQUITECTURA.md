# El Ojo de Dios: arquitectura y contratos

```
Panel (ojo-web) ── POST / {op} + SSE ──►  API en la VPS (HDF-SERVER) ◄── /v1/mcp ── Claude Code
                                          │  datos/ojo/ojo.sqlite3 + archivos
Juego (.exe)  ◄── /v1/ota /v1/contenido /v1/vivo ┘  ▲
      └──────────── /v1/fallos ─────────────────────┘
```

La base del juego (`hdf.sqlite3`) no cambia. Todo lo nuevo vive en `datos/ojo`, con su propia base. Si ese módulo fallara al arrancar, el panel responde 503 y el juego sigue funcionando.

## Quién puede hacer qué

| Rol | Puede |
| --- | --- |
| `super_admin` | Todo, incluidos administradores, claves MCP y bóveda |
| `admin` | Todo menos crear usuarios o claves MCP y tocar los accesos de la VPS |
| `release_manager` | Versiones, contenido, fallos, terminal y aprobaciones |
| `content_editor` | Modos, eventos, imágenes y terminal |
| `viewer` | Consultar |

- El propietario entra con la contraseña de siempre (usuario vacío). Los demás, con usuario y contraseña (Argon2id; scrypt si el Node de la VPS no lo trae).
- Acceso de 15 minutos renovable con un token de un solo uso; si alguien reutiliza uno viejo se cierra la sesión entera. Máximo 12 horas; no se cierra por inactividad.
- El panel no usa cookies, así que otra web no puede actuar en su nombre (CSRF). CORS sólo admite los orígenes exactos.
- La auditoría va encadenada por huellas; la base rechaza cambios y borrados.

## Tablas de `ojo.sqlite3`

`admins`, `sesiones_admin`, `auditoria`, `secretos` (AES-256-GCM), `claves_mcp` (sólo su huella), `releases`, `contenido`, `fallos`, `fallos_vistos`, `activos`, `arreglos`, `aprobaciones`, `terminal`, `ajustes`. La definición exacta está en `HDF-SERVER/control/base.mjs`.

La parte del juego añade `vivo`, `vivo_historial`, `jugadores`, `sanciones`, `envios`, `libro`, `reportes`, `solicitudes`, `codigos`, `codigos_usos`, `actividad`, `dias`, `armas`, `pulsos` y `senales` (`HDF-SERVER/control/juego.mjs`).

## Rutas del juego

| Ruta | Respuesta |
| --- | --- |
| `GET /v1/ota/manifiesto?version=&canal=&equipo=` | `{hay:false}` o `{hay:true, obligatoria, manifiesto, firma}` |
| `GET /v1/ota/trozo/{sha256}` | Bytes de un trozo |
| `GET /v1/contenido` | `{version, modos, eventos}` con ETag |
| `GET /v1/contenido/imagen/{sha256}` | WebP; la dirección cambia con la imagen |
| `GET /v1/vivo` | SSE: `inicio`, `ota`, `contenido` |
| `GET /v1/live` | `{rev, now, cfg}`: artículos activados, precios, balance, eventos, avisos y cierres |
| `POST /v1/live/me` | Señal de vida de la cuenta; devuelve envíos pendientes y sanciones |
| `POST /v1/live/match` | Resumen de la partida en curso; devuelve las órdenes del Observatorio |
| `POST /v1/codes` | Canjea un código |
| `POST /v1/report` | Reporta a un jugador |
| `POST /v1/fallos` | `{version, equipo, fallos:[{tipo, mensaje, pila, lugar, veces}]}` |

`equipo` es un número aleatorio por instalación, sin relación con la cuenta.

### Manifiesto (texto firmado con Ed25519)

```json
{"v":1,"seq":7,"version":"0.14.0","canal":"stable","desde":"0.13.0","minima":"0.13.0",
 "obligatoria":true,"cta":"Actualizar","titulo":"Navidad","notas":"…",
 "splash":[{"sha":"…","ms":5000,"texto":"…"}],
 "exe":{"sha":"…","tam":33655808,"trozos":[["…",65536]]},"publicada":1766500000000}
```

| En el encargo | Aquí |
| --- | --- |
| `target_version` / `current_version` | `version` / `desde` |
| `min_supported_version`, `mandatory`, `cta_text` | `minima`, `obligatoria`, `cta` |
| `splash_images` | `splash` |

El juego sólo acepta un `seq` mayor que el último que aplicó. Una restauración lleva `vuelta:true` y `solo:["versión retirada"]`.

## Cómo se actualiza el .exe

1. Antes del login se consulta el manifiesto. Sin conexión o con el servidor caído se entra igual.
2. Si hay versión, aparece la puerta con el carrusel y el botón abajo a la derecha. Si es obligatoria no hay otra salida.
3. Rust comprueba la firma, calcula qué trozos ya tiene y sólo se bajan los demás. Cada trozo y el archivo final se verifican con SHA-256.
4. El .exe instalado pasa a `*.anterior.exe`, el nuevo ocupa su sitio y el anterior vigila.
5. Si la versión nueva llega al login se da por buena. Si se cierra antes o tarda más de 2 minutos, vuelve la anterior y el fallo se comunica al panel.

## Qué hace el juego con la configuración en vivo

- El panel guarda un documento con número de revisión. El juego lo lee al arrancar y cada minuto, y lo aplica sobre su propio catálogo.
- Un artículo desactivado deja de verse y de poder equiparse en tienda, inventario, taller, expresiones y partida; el jugador lo conserva y lo recupera al activarlo. Lo que se lleva de serie no se puede desactivar.
- Los saldos y artículos que se dan o se retiran viajan como envíos. El juego de cada jugador los aplica una sola vez y quedan entregados cuando su guardado lo confirma.
- Todo esto lo hace cumplir el programa del juego, así que sólo afecta a quien tenga una versión con la conexión. No hay pasarela de pago: el panel gestiona paquetes y precios, pero no cobra.
- El catálogo del panel (`panel-web/catalogo.json`) y los planos (`panel-web/planos.json`) salen del código del juego: `node panel-web/generar-catalogo.mjs <carpeta frontend del juego>`.

## Vida de un fallo

`Fallando` agrupa por huella (tipo, mensaje normalizado y primera línea de la pila) con gravedad P0–P3 y jugadores afectados.
`Reparando` sigue cada arreglo: Analizando → Parche → Canary → Hotfix OTA → Verificando.

- Claude analiza y propone un diff. **No compila el juego ni publica solo**: alguien aplica el diff, compila el .exe y lo sube; el panel lo despliega al 10 % y mide si el fallo baja.
- Cortacircuitos: si una versión supera el porcentaje de jugadores con fallos graves, se retira sola.
- «Apagado de emergencia» desactiva un modo o evento al momento.

## MCP

`POST /v1/mcp`, JSON-RPC 2.0, `Authorization: Bearer ojo_…`. Doce herramientas; las que cambian algo quedan pendientes hasta que una persona las aprueba en el panel. `/mcp` en la Terminal las lista.
