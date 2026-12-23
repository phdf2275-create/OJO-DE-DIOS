# El Ojo de Dios: web administrativa

Web estática que se conecta a `https://ojo-de-dios-hdf.zap.cloud`. No contiene contraseñas ni necesita Node en la VPS.

## Publicar en Netlify

El repositorio incluye `netlify.toml`: al conectarlo en Netlify, se compila `panel-web` con Node 22 y se publica
`panel-web/ojo-web`. Esto publica únicamente el panel de administración, no el juego ni su API.

Después del primer despliegue, copia el origen asignado por Netlify (por ejemplo, `https://nombre-del-sitio.netlify.app`)
a `ALLOWED_ORIGINS` en la configuración del servidor. Si el servidor usa `servidor/docker-compose.yml`, define esa variable
en su archivo `.env` y vuelve a crear el servicio `api` para aplicar CORS. No incluyas barras finales ni rutas.

## Publicar en la VPS

1. Haz una copia de lo que haya en `C:\HDF-SERVER\ojo-web`.
2. Copia el contenido de `ojo-web` en esa carpeta. Tiene que quedar `C:\HDF-SERVER\ojo-web\index.html` junto a la carpeta `assets`.
3. Abre `https://ojo-de-dios-hdf.zap.cloud` y pulsa Ctrl+F5.
4. Si cargan los textos pero no el diseño, Caddy no está sirviendo `/assets/`. Debe entregar con `file_server` los archivos de esa carpeta.

Para comprobarlo desde tu PC: `node .\verificar-panel.mjs --acceso`, del paquete HDF-Cliente-Clave.

## Volver a compilar

Con Node 22 o posterior, en `panel-web`:

    npm ci
    npm run catalogo   (solo si cambian las armas, emotes, precios o mapas del juego)
    npm run build

El resultado queda en `panel-web/ojo-web`. El código del panel está en `frontend/assets/static/ojo` y la página en `frontend/ui/screens/ojo/view/ojo.html`.
`Panel/` contiene el conector original de solo consulta. `control/` añade usuarios con roles, versiones, contenido, terminal y equipo;
se copia tal cual a `ojo-web/assets/control` al compilar y usa las piezas que `app.js` expone en `globalThis.Ojo`.
`frontend/assets/static/ojo/js/vivo.js` reúne lo que las vistas leen y cambian en la configuración en vivo del juego.
