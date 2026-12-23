#!/usr/bin/env bash
# Instala o actualiza el servidor del juego en un VPS con Ubuntu o Debian. Se puede repetir sin perder datos.
# Uso: bash instalar.sh juego.midominio.com
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
CASA=/opt/bullet-storm
AQUI=$(cd "$(dirname "$0")/.." && pwd)
di() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
fallo() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || fallo "Entra como root (o usa sudo)."
command -v apt-get >/dev/null || fallo "Este VPS no tiene Ubuntu ni Debian. En el panel de ZAP reinstálalo con Ubuntu 24.04."

touch "$CASA/.env" 2>/dev/null || { mkdir -p "$CASA"; touch "$CASA/.env"; }
chmod 600 "$CASA/.env"
valor() { sed -n "s/^$1=//p" "$CASA/.env" | tail -n1; }
pon() { local t; t=$(mktemp); grep -v "^$1=" "$CASA/.env" > "$t" || true; printf '%s=%s\n' "$1" "$2" >> "$t"; cat "$t" > "$CASA/.env"; rm -f "$t"; }

DOMINIO=${1:-$(valor DOMINIO)}
[[ "$DOMINIO" =~ ^[a-zA-Z0-9]([a-zA-Z0-9.-]*)\.[a-zA-Z]{2,}$ ]] || fallo "Falta el dominio. Ejemplo: bash instalar.sh juego.midominio.com"

if [ "$AQUI" != "$CASA" ]; then
  di "Copiando la versión nueva"
  [ -f "$AQUI/dist/index.html" ] || fallo "Falta la carpeta dist: ejecuta antes npm run build."
  mkdir -p "$CASA/web"
  rm -rf "$CASA/web/antes"
  [ -d "$CASA/web/dist" ] && mv "$CASA/web/dist" "$CASA/web/antes"
  mv "$AQUI/dist" "$CASA/web/dist"
  for d in backend servidor; do rm -rf "${CASA:?}/$d"; mv "$AQUI/$d" "$CASA/$d"; done
  rm -rf "$CASA/web/antes"
  chmod -R a+rX "$CASA/web"
fi
cd "$CASA/servidor"

di "Preparando el sistema"
apt-get update -qq
apt-get install -yqq ca-certificates curl openssl ufw cron >/dev/null
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com -o /tmp/docker.sh
  sh /tmp/docker.sh >/dev/null
fi
systemctl enable --now docker cron >/dev/null 2>&1 || true

# compilar el servidor pide memoria: con menos de 3 GB se añade un archivo de intercambio
if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 3000000 ] && [ -z "$(swapon --show --noheadings)" ]; then
  if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
    grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  else
    rm -f /swapfile; echo "Aviso: este VPS no admite memoria de intercambio."
  fi
fi

# cortafuegos: el puerto por el que has entrado, la web y nada más
SSH=$(echo "${SSH_CONNECTION:-}" | awk '{print $4}')
for p in "${SSH:-22}/tcp" 80/tcp 443/tcp 443/udp; do ufw allow "$p" >/dev/null; done
ufw --force enable >/dev/null || echo "Aviso: no se pudo activar el cortafuegos."

if ! grep -qx web <<<"$(docker compose --env-file "$CASA/.env" ps --status running --services 2>/dev/null || true)"; then
  OTRO=$(ss -ltnpH '( sport = :80 or sport = :443 )' | awk '{print $NF}' | head -n1)
  [ -z "$OTRO" ] || fallo "Los puertos 80/443 ya los usa otro programa: $OTRO. Páralo (por ejemplo: systemctl disable --now apache2 nginx) y repite."
fi

[ -n "$(valor DB_CLAVE)" ] || pon DB_CLAVE "$(openssl rand -hex 24)"
# clave de propietario de El Ojo de Dios: sólo hace falta la primera vez que entras en el panel
[ -n "$(valor ADMIN_CLAVE)" ] || pon ADMIN_CLAVE "$(openssl rand -hex 16)"
pon DOMINIO "$DOMINIO"

IP=$(curl -4fsS --max-time 8 https://api.ipify.org || hostname -I | awk '{print $1}')
APUNTA=$(getent ahostsv4 "$DOMINIO" | awk 'NR==1{print $1}' || true)
[ "$APUNTA" = "$IP" ] || echo "Aviso: $DOMINIO apunta a «${APUNTA:-nada}» y este VPS es $IP. Sin eso no habrá HTTPS: revisa el DNS."

di "Arrancando (la primera vez compila el servidor: suele tardar entre 5 y 15 minutos)"
docker compose --env-file "$CASA/.env" up -d --build --remove-orphans
docker compose --env-file "$CASA/.env" restart web >/dev/null
docker image prune -f >/dev/null

chmod +x copia.sh google.sh
echo "17 4 * * * root $CASA/servidor/copia.sh >/dev/null 2>&1" > /etc/cron.d/bullet-storm

di "Comprobando https://$DOMINIO"
for _ in $(seq 1 40); do
  if grep -q '"ok":true' <<<"$(curl -fsS --max-time 5 "https://$DOMINIO/health" 2>/dev/null || true)"; then
    printf '\n\033[1;32mLISTO. Juega en https://%s\033[0m\n' "$DOMINIO"
    printf 'Panel El Ojo de Dios: https://%s/ojo.html\nClave de propietario (no la compartas): %s\n' "$DOMINIO" "$(valor ADMIN_CLAVE)"
    exit 0
  fi
  sleep 3
done
docker compose --env-file "$CASA/.env" ps
docker compose --env-file "$CASA/.env" logs --tail 15 api web
fallo "El servidor está instalado, pero https://$DOMINIO todavía no responde. Lo normal es que el dominio aún no apunte a $IP: corrígelo, espera unos minutos y repite."
