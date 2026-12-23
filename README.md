# Bullet Storm Royale 0.12.0

Proyecto de escritorio en Rust y Tauri 2 con las 18 pantallas del juego y el panel de administración (web aparte que no se incluye en el juego, ver [panel-web/LEEME.md](panel-web/LEEME.md)). El ejecutable
incorpora los archivos de `dist/` al compilar. La interfaz usa HTML y CSS. Las partidas se dibujan con
**Bevy 0.20** (Rust compilado a WebAssembly sobre WebGPU); Three.js dibuja el lobby y los menús, y es el
motor de reserva en equipos sin WebGPU. La lógica del juego combina Rust y JavaScript/TypeScript.

## Panel y servidor 1.1

- **Panel ampliado** (`panel-web/control`): administradores con roles, actualizaciones del juego, modos y eventos en vivo, terminal y fallos.
- **Servidor de la VPS** (`vps/`): API, salas, control del panel e instalador. Ver [vps/README.md](vps/README.md).
- **Documentación**: [arquitectura](docs/ARQUITECTURA.md), [conexión con Claude por MCP](docs/CLAUDE-MCP.md) y [plan de pruebas](docs/PLAN-DE-PRUEBAS.md).

## Iniciar el juego

Descomprime el proyecto. Instala [Rust estable](https://rustup.rs/) y los
[requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites/) para tu sistema.
En Windows se necesitan las herramientas de C++ de Microsoft y WebView2.
En Linux se necesitan WebKitGTK 4.1, GTK 3 y las bibliotecas de desarrollo correspondientes.

Abre una terminal en la carpeta que contiene `Cargo.toml` y ejecuta

```bash
cargo run --release
```

También puedes usar `scripts/iniciar-windows.cmd` o `bash scripts/iniciar-linux.sh`.
La primera compilación descarga dependencias de Cargo. Para este arranque basta con el
frontend incluido. El ejecutable de Windows se genera en `target/release/bullet-storm-royale.exe`.

## Novedades de la 0.12.0

- **Login nuevo** con escena en vídeo, «Entrar con Google», enlace al Discord y estado real del servidor. El anterior, en 3D,
  se conserva sin usar en `frontend/ui/screens/login-3d`.
- **Crear sala privada**: presets, acceso (pública, amigos, código y clave, lista blanca) y reglas que se aplican en la partida:
  armas, fuego amigo, radar, reaparición, vida, tiempo, accesorios y cofres. Código en `lobby/logic/crear-sala.ts`.
- **Salas en vivo**: lista del servidor, cola, código y sala de espera con expulsión y baneo (`lobby/logic/salas-vivo.ts`).
  El combate sigue siendo contra bots en el equipo de cada jugador.
- **Servidor en tu VPS**: carpeta `servidor/`, con instalación y actualización en un clic. Ver [servidor/GUIA.md](servidor/GUIA.md).
- **Guardado en la nube**: recargar la página ya no puede provocar recargas en bucle.

## Parche 3.3

- **Efectos de muerte**: tu efecto sale en los enemigos que eliminas. Cuando caes tú o un aliado, el operador se desploma sin efecto.
- **Armas**: más cadencia y recargas más cortas en todas las clases, y los clics hechos entre disparo y disparo ya no se pierden.
  Las cifras están en `frontend/game/weapons/weapon-combat.ts` (tabla por clase y ajustes por arma).
- **Elige modo de juego**: una escena 3D animada por modo (`frontend/ui/screens/lobby/scene/mode-stage.js`), con un solo contexto WebGL.
- **Taller, Eventos, Rankings y Buzón** nuevos, con los datos de la cuenta. Rankings y Buzón son pantallas propias.
  Sin servidor, los rivales de la tabla son de muestra; tus cifras salen de tus partidas.
- **Pase**: las imágenes de los premios se ven enteras.

## Novedades de la 0.11.0

- **Motor gráfico Bevy** en las partidas y en Campo Dunas: sombras en cascada, cielo con nubes, luz ambiente del cielo,
  relieve y desgaste en suelos y paredes, brillo, niebla y partículas. Se cambia en Ajustes → Gráficos → Motor gráfico. Ver [docs/MOTOR_BEVY.md](docs/MOTOR_BEVY.md).
- **Temporadas de 2 meses** con fechas reales: número, nombre, premios y cuenta atrás salen de `frontend/game/season/season.ts`.
  Al terminar, el juego entrega lo ganado sin reclamar y empieza la siguiente desde el nivel 0. Cada partida real suma XP y oro al pase.
- **Campo Dunas**: campo de tiro con 17 dianas, blancos móviles, reto de 60 s con récord y armería con todas las armas.
- **Movimiento** con aceleración continua, giro suave y salto más permisivo. Se ha quitado lanzarse hacia delante.
- **Mando** en la partida, con botones, sensibilidad, zona muerta, vibración y ayuda de apuntado en Ajustes → Controles.
- **Círculo de recarga** junto a la mira, que se activa en Ajustes → Mira e interfaz → Interfaz.
- **Sonido** del lobby (música y menús), disparos, recarga por fases, botiquín, granadas y pasos con audio espacial.
- **Expresiones y Tienda**: ya se puede comprar desde Expresiones, y la Tienda lleva cada compra al sitio correcto.

## Cambios de la 0.10.0

- **Partidas jugables contra bots** en Estación 07, Fortaleza del Cañón, Metrópolis en Ruinas y Mina de Cristal
  (pantalla `partida`). Todos los modos usan la versión 8v8 del mapa. El resultado actualiza estadísticas, misiones y rango.
- **Primera persona** por defecto. En Ajustes, «Cámara en partida» permite cambiar a tercera persona.
- **Taller** (pantalla `taller`): accesorios para las armas, con efecto en sus estadísticas y en su modelo.
- **Armas secretas** en la Tienda: Rifle Conejita y Doble Chuleta-Katana.
- **Cuentas en la nube**: la carpeta `backend/` guarda las cuentas en PostgreSQL. Se activa escribiendo la dirección del
  servidor en `frontend/assets/static/cloud-config.js`; mientras esté vacía, las cuentas son locales.
  Pasos en [backend/README.md](backend/README.md).
- En el menú del lobby, Expresiones ocupa el lugar de «Armería · Skins».
- En el lobby, la cabecera, el menú, el chat, Operación Eclipse y los controles de partida
  se adaptan juntos a la ventana. La escala del HUD se regula en Ajustes entre 70 y 130 %.
  La densidad del monitor se utiliza para el dibujo 3D.
- El chat mide entre 306 y 428 unidades de diseño abierto y 50 minimizado.
  A 1920 × 1080 y 100 % de HUD equivale a unos 473 y 55 píxeles CSS respectivamente.
  Las conversaciones se desplazan por dentro. La rueda de ajustes funciona también al minimizar.
- El hangar incorpora paneles, marcas en la plataforma, luz de recorte y sombras de contacto.
  El campo de pruebas tiene una pista señalizada, nuevas superficies, perímetro, focos,
  fondo de ciudad y una cámara limitada por el muro. La vitrina expone las armas en ocho pedestales
  en anillo: la ranura elegida pasa al centro, bajo su foco.
- En partida se puede rodar (C) y deslizarse (X, en la dirección de W A S D); con mando,
  B y cruceta abajo. Las teclas se cambian en Ajustes → Controles → Movimiento y combate.
- «Elige modo de juego» y «Crear sala privada» son pantallas completas; sus ilustraciones son capturas de
  los mapas y operadores reales del juego (`frontend/assets/static/img/modos`).
- Las pestañas comparten una base de contraste, foco de teclado y movimiento reducido.
  Cada una conserva su propio estilo y sus componentes hijos.
- En escritorio, Rust aplica el tamaño inicial según el monitor, calcula el HUD, define
  los perfiles de calidad y genera las piezas de los tres escenarios. En Chrome se usan
  las funciones equivalentes del frontend.

## Dónde editar

```text
crates/presentation/src/
  lobby.rs                    escala y posición de los controles
  window.rs                   dimensiones al abrir la ventana
  graphics.rs                 calidad, exposición y límites de renderizado
  world.rs                    geometría del hangar, campo y vitrina
src-tauri/src/
  presentation/mod.rs         comandos de presentación
  platform/                   ventana, guardado y Steam
  game/match_rules/           reglas de sala y rotación de mapas
frontend/
  routes.json                 mapa de las 18 entradas
  ui/shared/                  acabado común y ajuste de paneles embebidos
  ui/screens/
    lobby/
      view/   logic/   style/
      hud/logic/              controles del chat y geometría de la interfaz
      hud/style/              aspecto y distribución
      scene/                  iluminación y renderizador
    campo/
      view/   logic/   style/
      scene/                  pista, entorno y materiales
    eventos/events-panel/     panel hijo de Eventos
    misiones/missions-panel/  panel e indicadores de Misiones
    ...                       una carpeta por pestaña
  game/match/                 simulación de la partida, bots y reglas
  game/maps/                  catálogo, colisiones y navegación de los mapas
  platform/cloud/             acceso y sincronización con el servidor de cuentas
  core/config/                perfiles y alternativa para navegador
  engine/three/               materiales, modelos y dibujo por instancias
  engine/bevy/                puente con el motor Bevy y luz de cada mapa
  game/season/                temporadas y reglas del pase
  game/training/              ejercicios de Campo Dunas
  platform/audio/             sonidos sintetizados y mezcla
motor/                        motor gráfico en Rust con Bevy (se compila aparte)
  assets/static/              imágenes, bibliotecas y puente nativo
dist/                         distribución web ya generada
tests/                        pruebas del juego y de presentación
backend/                      servidor de cuentas y salas (Rust, axum, PostgreSQL); se compila aparte
servidor/                     publicación en un VPS: Docker, HTTPS, copias y guía
maps/                         mapas originales; el juego usa frontend/assets/static/maps/
```

## Editar y regenerar la interfaz

Con Node.js 24 y npm, desde la carpeta raíz

```bash
npm ci
npm run dev
```

El servidor de desarrollo utiliza Vite en el puerto 5173. Abre
`http://localhost:5173/index.html?p=medidas` para entrar con una cuenta de prueba local.
Los datos del navegador y del ejecutable se almacenan por separado.

Después de cambiar la interfaz o los recursos, regenera la distribución y comprueba sus rutas

```bash
npm run typecheck
npm run test:fallback
npm run test:ui
npm run build
npm run check:dist
cargo test --workspace
cargo run --release
```

El comando de construcción usa TypeScript y módulos ES locales. También se conserva
`npm run build:vite` como alternativa. La comprobación `check:dist` está pensada para
la distribución de `npm run build`. Edita las fuentes de `frontend/`, ya que
`frontend/.pages-generated/` y `dist/` se crean de nuevo en cada construcción.

## Guardado e instaladores

El perfil nativo se almacena en `<app_data_dir>/saves/profile.json` y se conserva una
copia en `profile.json.bak`. El formato sigue siendo `{version,savedAt,keys}`.
Para migrar un perfil anterior de Electron, cierra el juego, conserva una copia del
perfil de destino e importa el archivo anterior en esa ubicación.

Para crear un instalador con la CLI de Tauri

```bash
cargo install tauri-cli --version "^2" --locked
cargo tauri build
```

La integración opcional se activa mediante `cargo tauri build --features steam`.
El AppID 480 es de prueba. Consulta [Steam](build/steam/README.md) antes de publicar.

Revisa el [alcance de la migración](docs/MIGRACION_RUST.md) y las
[pruebas realizadas y pendientes](docs/VALIDACION_RUST.md). Se incluye el código fuente
y el frontend generado. El ejecutable de Windows se ha compilado; falta probarlo jugando fuera del navegador.
