# Plan de pruebas

## Automáticas

En `HDF-VPS`, sin tocar datos reales:

```powershell
node .\comprobar.mjs
```

En la carpeta del juego:

```powershell
npx vitest run --testTimeout 90000
```

```powershell
cargo test --offline ota
```

## En producción, después de actualizar la VPS

| Prueba | Cómo | Debe pasar |
| --- | --- | --- |
| Primera versión | Instala a mano el .exe 0.13.0 y súbelo en Actualizaciones | «0.13.0 publicada»; el juego entra directo al login |
| Navidad | Compila una 0.13.1, súbela con 3 imágenes, obligatoria, al 100 % | Al abrir el juego sale el carrusel, el botón abajo a la derecha y, tras actualizar, el login en 0.13.1 |
| Sin servidor | Desconecta internet y abre el juego | Entra al login sin quedarse esperando más de 6 segundos |
| Evento en vivo | Cambia título y miniatura de un modo con el lobby abierto | Cambia sin reiniciar |
| Apagado | Apagado de emergencia en Escaramuza | El lobby muestra «En mantenimiento» y no deja buscar partida |
| Vuelta atrás | Retira la 0.13.1 | El juego ofrece volver a la 0.13.0 |
| Fallo visible | Provoca o espera un error y abre Terminal y fallos | Aparece en Fallando; «Analizar con Claude» lo pasa a Reparando |
| Roles | Entra con un `viewer` | No puede publicar ni guardar |

Empieza siempre por el canal `beta` o un 10 % antes de subir al 100 %.

## Sacar una versión nueva

1. Cambia el número en `src-tauri/tauri.conf.json` y en la marca `HDF-VERSION` de `src-tauri/src/platform/ota.rs`. Una prueba avisa si no coinciden.
2. `npm run build` y `cargo build --release`.
3. Sube `target/release/bullet-storm-royale.exe` en Actualizaciones.
