#!/usr/bin/env bash
# Compila la página con las variables de producción y la publica en el servidor (~/caddy/dist).
# Se corre desde cualquier computadora con Node.js 24, npm, git, ssh y tar (Linux, macOS o Git Bash en Windows).
# No guarda claves: todo llega por variables de entorno. Ver docs/07-operacion.md, «Publicar una nueva versión».
#
# Uso:
#   PUBLICAR_HOST=ubuntu@<servidor> \
#   PUBLICAR_DOMINIO=<dominio> \
#   PUBLICAR_CLAVE_PUBLICA=<clave pública de Supabase del servidor> \
#   PUBLICAR_LLAVE_SSH=~/.ssh/<llave>.pem \
#   bash despliegue/publicar.sh
#
# Variables:
#   PUBLICAR_HOST           obligatoria. Destino de SSH, por ejemplo ubuntu@inventario.ejemplo.com.
#   PUBLICAR_DOMINIO        obligatoria. Dominio de la página, sin https:// (va en la API y en los QR).
#   PUBLICAR_CLAVE_PUBLICA  obligatoria. Clave pública (anon/publishable) del .env de Supabase del servidor.
#                           Nunca la service_role: esa no debe salir del servidor.
#   PUBLICAR_LLAVE_SSH      opcional. Archivo de la llave privada de SSH.
#   PUBLICAR_FORZAR=1       opcional. Publica aunque haya cambios sin commit o no se esté en main.
set -euo pipefail

falla() {
  echo "ERROR: $*" >&2
  exit 1
}

: "${PUBLICAR_HOST:?Falta PUBLICAR_HOST (por ejemplo ubuntu@<servidor>)}"
: "${PUBLICAR_DOMINIO:?Falta PUBLICAR_DOMINIO (por ejemplo inventario.ejemplo.com, sin https://)}"
: "${PUBLICAR_CLAVE_PUBLICA:?Falta PUBLICAR_CLAVE_PUBLICA (clave pública del .env de Supabase del servidor)}"

dominio="${PUBLICAR_DOMINIO#https://}"
dominio="${dominio%/}"
url="https://$dominio"

case "$PUBLICAR_CLAVE_PUBLICA" in
  sb_secret_*) falla "PUBLICAR_CLAVE_PUBLICA es una clave secreta (sb_secret_…). Usa la pública." ;;
esac
# Las claves antiguas son JWT; la parte central dice el rol. Una service_role no debe ir a la página.
if [[ "$PUBLICAR_CLAVE_PUBLICA" == *.*.* ]]; then
  carga="$(printf '%s' "$PUBLICAR_CLAVE_PUBLICA" | cut -d. -f2 | tr '_-' '/+')"
  while [ $(( ${#carga} % 4 )) -ne 0 ]; do carga="$carga="; done
  if printf '%s' "$carga" | base64 -d 2>/dev/null | grep -q '"service_role"'; then
    falla "PUBLICAR_CLAVE_PUBLICA es la service_role. Usa la clave anon/pública."
  fi
fi

ssh_opciones=(-o BatchMode=yes -o ConnectTimeout=15)
if [ -n "${PUBLICAR_LLAVE_SSH:-}" ]; then
  ssh_opciones+=(-i "${PUBLICAR_LLAVE_SSH/#\~/$HOME}")
fi

cd "$(dirname "$0")/.."

echo "== Revisar el repositorio"
rama="$(git rev-parse --abbrev-ref HEAD)"
version="$(git rev-parse --short HEAD)"
if [ "${PUBLICAR_FORZAR:-}" != "1" ]; then
  [ -z "$(git status --porcelain)" ] || falla "hay cambios sin commit. Publica solo lo que está en git (o usa PUBLICAR_FORZAR=1)."
  [ "$rama" = "main" ] || falla "estás en la rama «$rama». Producción se publica desde main (o usa PUBLICAR_FORZAR=1)."
fi
echo "Rama $rama, commit $version"

echo "== Comprobar el acceso al servidor"
ssh "${ssh_opciones[@]}" "$PUBLICAR_HOST" 'test -d ~/caddy/dist' \
  || falla "no hay acceso por SSH a $PUBLICAR_HOST o falta ~/caddy/dist en el servidor."

echo "== Compilar para $url"
[ -d node_modules ] || npm ci
# Las variables del proceso tienen prioridad sobre los .env* de la carpeta, así que un .env.local
# de desarrollo no se cuela en la compilación. No se escribe ningún archivo con claves.
rm -rf dist
VITE_SUPABASE_URL="$url" \
VITE_SUPABASE_PUBLISHABLE_KEY="$PUBLICAR_CLAVE_PUBLICA" \
VITE_URL_PUBLICA="$url" \
VITE_CHAT_ACTIVO="${PUBLICAR_CHAT_ACTIVO:-no}" \
  npm run build

[ -f dist/index.html ] || falla "la compilación no generó dist/index.html."
grep -rqF "$url" dist/assets || falla "la compilación no contiene $url; revisa las variables."
if grep -rqE 'https://[a-z0-9-]+\.supabase\.co([^a-z]|$)' dist/assets; then
  falla "la compilación apunta a un proyecto de supabase.co (desarrollo), no a $url."
fi
echo "$version $(date '+%F %T')" > dist/version.txt

echo "== Subir a $PUBLICAR_HOST"
# Se sube a una carpeta aparte y se cambia en el servidor: así una subida a medias no deja la página rota.
tar -C dist -czf - . | ssh "${ssh_opciones[@]}" "$PUBLICAR_HOST" \
  'rm -rf ~/caddy/dist.nuevo && mkdir -p ~/caddy/dist.nuevo && tar -xzf - -C ~/caddy/dist.nuevo'

# Caddy monta ~/caddy/dist, así que se actualiza su contenido en lugar de reemplazar la carpeta.
# Primero los archivos nuevos y al final index.html, para que nunca apunte a archivos que aún no existen.
# La versión anterior queda en ~/caddy/dist.anterior para regresar a ella (ver docs/07-operacion.md).
ssh "${ssh_opciones[@]}" "$PUBLICAR_HOST" 'bash -s' <<'REMOTO'
set -euo pipefail
cd ~/caddy
rm -rf dist.anterior
cp -a dist dist.anterior
if command -v rsync >/dev/null; then
  rsync -a --exclude index.html dist.nuevo/ dist/
  rsync -a --delete dist.nuevo/ dist/
else
  # Sin rsync no se borran los archivos viejos; no estorban porque llevan un hash en el nombre.
  (cd dist.nuevo && find . -type d -exec mkdir -p ../dist/{} \; \
    && find . -type f ! -path ./index.html -exec cp -p {} ../dist/{} \;)
  cp -p dist.nuevo/index.html dist/index.html
fi
rm -rf dist.nuevo
REMOTO

echo "== Comprobar la página publicada"
if command -v curl >/dev/null; then
  publicado="$(curl -fsS "$url/version.txt" || true)"
  case "$publicado" in
    "$version "*) echo "Publicado: $publicado" ;;
    *) falla "la página no responde con la versión $version (responde: «$publicado»)." ;;
  esac
else
  echo "Sin curl: abre $url/version.txt y confirma que dice $version."
fi

rm -rf dist
echo "== Listo: $url (commit $version)"
