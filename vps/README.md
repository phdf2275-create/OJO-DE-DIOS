# Servidor de la VPS (HDF-VPS 0.13.0)

API de cuentas, salas, control del panel y el instalador de Windows. Necesita Node 24 o posterior.

## Lo que no está en el repositorio

| Falta | Motivo |
| --- | --- |
| `firma/ojo-firma.pem` | Clave privada que firma las actualizaciones del juego. **No la subas nunca** |
| `caddy/caddy_windows_amd64.exe` | Binario de 50 MB |
| `HDF-SERVER/node_modules` | Se instala con `npm ci` |
| `ojo-web` | Se compila desde `panel-web` |

Para completar el paquete desde una carpeta `HDF-VPS` anterior, compila el panel y ejecuta en la raíz del repositorio:

    node vps/montar.mjs "C:\ruta\HDF-VPS"
    node vps/comprobar.mjs

Después copia la carpeta `vps` a la VPS y sigue [EMPIEZA-AQUI.txt](EMPIEZA-AQUI.txt).
