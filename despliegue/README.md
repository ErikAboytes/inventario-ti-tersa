# Despliegue en el servidor de Grupo Tersa

Archivos de configuración, sin secretos, del sistema en su servidor EC2 (`t3.small`, Ubuntu 26.04). Las
contraseñas y llaves viven solo en `~/supabase-project/.env` del servidor (permisos 600). El avance y los
resultados de cada fase se registran en la bitácora de despliegue (Claude Docs).

| Archivo | Uso |
| --- | --- |
| `preparar-servidor.sh` | Fase 1: actualizaciones, zona horaria, swap de 2 GiB y Docker. `sudo bash preparar-servidor.sh` |
| `docker-compose.recorte.yml` | Fase 2: deja solo base de datos, Auth, PostgREST, funciones, gateway y plantillas de correo |
| `Caddyfile` | Fase 4: HTTPS, la página y solo `/auth/v1`, `/rest/v1` y `/functions/v1` en un mismo nombre |
| `respaldar.sh` | Fase 6: respaldo diario de la base con rotación |
| `publicar.sh` | Compila la página para producción y la copia a `~/caddy/dist` (ver [docs/07-operacion.md](../docs/07-operacion.md)) |

La operación del día a día (publicar, respaldos, actualizaciones, llaves y fallas) está en
[docs/07-operacion.md](../docs/07-operacion.md).

## Caddy y la página

```sh
mkdir -p ~/caddy/dist   # aquí va el contenido de dist/
docker run -d --name caddy --restart unless-stopped --network host -e DOMINIO=<dominio> \
  -v ~/caddy/Caddyfile:/etc/caddy/Caddyfile:ro -v ~/caddy/dist:/srv:ro \
  -v caddy_data:/data -v caddy_config:/config caddy:2.11.9-alpine
```

La página se compila y se copia a `~/caddy/dist/` con `publicar.sh` (`VITE_SUPABASE_URL` y `VITE_URL_PUBLICA` =
`https://<dominio>`, `VITE_SUPABASE_PUBLISHABLE_KEY` = la del `.env` del servidor; todo por variables de entorno,
sin archivos con claves). Al cambiar de dominio: `-e DOMINIO`, las URL del
`.env` de Supabase (`sh run.sh recreate auth`) y una compilación nueva. Las etiquetas QR llevan el dominio, así que
se imprimen solo con el definitivo.

## Supabase recortado

```sh
git clone --depth 1 --branch self-hosted/v0.8.3 https://github.com/supabase/supabase
mkdir supabase-project && cp -rf supabase/docker/. supabase-project && cd supabase-project
cp .env.example .env
sh utils/generate-keys.sh --update-env > /dev/null
sh utils/add-new-auth-keys.sh --update-env > /dev/null
# Copiar aquí docker-compose.recorte.yml y la plantilla en volumes/templates/invite.html
sh run.sh config add recorte
sh run.sh start
```

En `.env` se ajustan `SUPABASE_PUBLIC_URL`, `API_EXTERNAL_URL` (con `/auth/v1`), `SITE_URL`,
`ADDITIONAL_REDIRECT_URLS`, `DISABLE_SIGNUP=true`, `ENABLE_PHONE_SIGNUP=false` y los datos SMTP.

- El gateway (puerto 8000) y la base (5432) escuchan solo en `127.0.0.1`. Hacia internet solo sale Caddy.
- Sin el pooler, la base se usa por túnel SSH con el usuario `postgres`:
  `ssh -N -L 54322:localhost:5432 ubuntu@<IP>` y `--db-url postgresql://postgres:<clave>@127.0.0.1:54322/postgres`.
- Las pruebas SQL se corren dentro del contenedor:
  `docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < prueba.sql`.
