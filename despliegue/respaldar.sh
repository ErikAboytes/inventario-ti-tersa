#!/usr/bin/env bash
# Fase 6: respaldo de la base de datos completa (incluye usuarios de Auth), con rotación.
# Instalación en el servidor (corre a diario a las 02:30, hora de Tijuana):
#   sudo install -m 755 respaldar.sh /usr/local/bin/respaldar-inventario
#   echo '30 2 * * * ubuntu /usr/local/bin/respaldar-inventario >> /home/ubuntu/respaldos/registro.log 2>&1' \
#     | sudo tee /etc/cron.d/respaldo-inventario
# Restaurar en una base temporal para revisar un respaldo:
#   docker exec supabase-db createdb -U supabase_admin revision
#   docker exec -i supabase-db pg_restore -U supabase_admin -d revision --no-owner < archivo.dump
set -euo pipefail

DESTINO="${RESPALDOS_DIR:-$HOME/respaldos}"
CONSERVAR="${RESPALDOS_CONSERVAR:-7}"
BUCKET="${RESPALDOS_S3:-}"   # Opcional: s3://bucket/carpeta, cuando la instancia tenga rol con acceso.

mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
archivo="$DESTINO/inventario-$(date +%Y%m%d-%H%M).dump"

# pg_dump corre dentro del contenedor; el archivo sale por la salida estándar.
docker exec supabase-db pg_dump -U supabase_admin -d postgres -Fc > "$archivo.parcial"
mv "$archivo.parcial" "$archivo"
chmod 600 "$archivo"

# Un respaldo que pg_restore no puede leer no sirve: se comprueba su índice.
docker exec -i supabase-db pg_restore --list > /dev/null < "$archivo"

if [ -n "$BUCKET" ]; then
  aws s3 cp --only-show-errors "$archivo" "$BUCKET/"
fi

# Rotación: se quedan los más recientes.
ls -1t "$DESTINO"/inventario-*.dump | tail -n +"$((CONSERVAR + 1))" | xargs -r rm -f

echo "$(date '+%F %T') respaldo correcto: $(basename "$archivo") ($(du -h "$archivo" | cut -f1))"
