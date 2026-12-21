# 07 — Operación

Runbook del sistema en producción: cómo publicar una versión, cómo funcionan los respaldos y cómo restaurar uno,
cómo actualizar Supabase, cómo rotar llaves, dónde vive cada secreto y qué hacer si algo falla. Está escrito para
quien herede el sistema sin haberlo desplegado. La configuración del servidor (sin secretos) está en
[`despliegue/`](../despliegue/README.md) y el registro de cómo se montó, fase por fase, en la bitácora de
despliegue.

> **Regla de oro:** antes de cualquier cambio en el servidor, corre un respaldo a mano
> (`/usr/local/bin/respaldar-inventario`) y guarda una copia del `.env` que vas a tocar.

---

## 1. Cómo está montado

| Pieza | Dónde | Notas |
| --- | --- | --- |
| Servidor | EC2 `t3.small` (2 vCPU, 2 GiB + 2 GiB de swap), Ubuntu 26.04, región `us-west-1`, cuenta AWS de Grupo Tersa | IP elástica. Usuario `ubuntu` con `sudo`. Zona horaria `America/Tijuana`. |
| Dominio | `inventario.grupotersa.com.mx`, registro A hacia la IP elástica | Lo administra TI. Va impreso en los QR de las etiquetas: **no se cambia a la ligera**. |
| Página | `~/caddy/dist`, servida por el contenedor `caddy` (`caddy:2.11.9-alpine`, `--network host`) | Caddy obtiene y renueva solo el certificado de Let's Encrypt (volumen `caddy_data`). |
| Caddy | `~/caddy/Caddyfile` (copia de [`despliegue/Caddyfile`](../despliegue/Caddyfile)) | Publica la página y solo `/auth/v1`, `/rest/v1` y `/functions/v1`. |
| Supabase | `~/supabase-project`, versión `self-hosted/v0.8.3`, con [`docker-compose.recorte.yml`](../despliegue/docker-compose.recorte.yml) | Encendidos: `db`, `auth`, `rest`, `functions`, `api-gw` y `templates-server`. Apagados: panel, Realtime, Storage, pooler. |
| Secretos de Supabase | `~/supabase-project/.env` (permisos 600) | Ver [Inventario de secretos](#inventario-de-secretos). |
| Edge Functions | `~/supabase-project/volumes/functions/admin-usuarios/` y `_shared/` | Copias de las carpetas de `supabase/functions/`. `chat-inventario` aún no se instala. |
| Plantillas de correo | `~/supabase-project/volumes/templates/` (`invite.html`, `recovery.html`) | Copias de `supabase/templates/invitacion.html` y `recuperacion.html`. |
| Respaldos | `~/respaldos/` (7 copias) y `~/respaldos/registro.log` | Cron diario 02:30. **Solo en el mismo servidor** (ver [Pendientes](#pendientes)). |
| Puertos abiertos | 80 y 443 (Caddy), 22 (SSH) | Gateway `127.0.0.1:8000` y base `127.0.0.1:5432` no salen del servidor. |

Para entrar al servidor:

```sh
ssh -i <llave .pem> ubuntu@inventario.grupotersa.com.mx
```

Estado general en un vistazo:

```sh
docker ps --format 'table {{.Names}}\t{{.Status}}'   # 7 contenedores "Up" (6 de Supabase + caddy)
free -m                                              # memoria disponible; el swap debe estar casi sin uso
df -h /                                              # disco
tail -n 3 ~/respaldos/registro.log                   # último respaldo
```

---

## 2. Publicar una nueva versión

Un cambio puede tocar tres cosas; publica solo las que cambiaron y **en este orden**: base de datos → Edge
Function → página. Así la página nueva nunca llama a algo que aún no existe.

Antes de empezar:

1. El cambio está fusionado en `main` y pasó `npm run check` (y, si toca la base, las pruebas SQL).
2. Se probó en el entorno de desarrollo (Netlify + Supabase «Tersa»).
3. Respaldo a mano en el servidor: `/usr/local/bin/respaldar-inventario`.

### 2.1 Migraciones de la base

Solo si el cambio agrega archivos en `supabase/migrations/`. La base no se publica a internet: se usa un túnel SSH.

```sh
# Terminal 1: túnel (déjalo abierto)
ssh -i <llave .pem> -N -L 54322:localhost:5432 ubuntu@inventario.grupotersa.com.mx
```

```sh
# Terminal 2, desde la carpeta del repositorio en main
supabase migration list --db-url "postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:54322/postgres"
supabase db push --db-url "postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:54322/postgres"
```

`POSTGRES_PASSWORD` está en `~/supabase-project/.env`; escríbela en la terminal, nunca en un archivo del
repositorio. `migration list` muestra qué falta antes de aplicarlo. Si una prueba SQL cubre el cambio, córrela
dentro del contenedor:

```sh
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < prueba.sql
```

### 2.2 Edge Functions

Solo si cambió algo en `supabase/functions/`. En el autoalojado no hay `supabase functions deploy`: se
copian los archivos y se reinicia el servicio. `_shared/` la usan todas: **cópiala siempre primero**; sin ella,
`admin-usuarios` deja de arrancar.

```sh
# Desde la carpeta del repositorio
ssh -i <llave .pem> ubuntu@inventario.grupotersa.com.mx mkdir -p supabase-project/volumes/functions/_shared
scp -i <llave .pem> supabase/functions/_shared/origenes.ts \
  ubuntu@inventario.grupotersa.com.mx:supabase-project/volumes/functions/_shared/
scp -i <llave .pem> supabase/functions/admin-usuarios/index.ts supabase/functions/admin-usuarios/reglas.ts \
  ubuntu@inventario.grupotersa.com.mx:supabase-project/volumes/functions/admin-usuarios/
```

```sh
# En el servidor
cd ~/supabase-project && docker compose restart functions
docker logs --tail 20 supabase-edge-functions
```

Comprobación: en la app, la pantalla **Usuarios** carga la lista (la función responde «Tu sesión expiró» si se
llama sin sesión, lo cual también es correcto).

**Orígenes permitidos.** La función solo atiende al navegador desde los sitios de la variable
`ORIGENES_PERMITIDOS` (separados por comas, sin ruta). En producción va en `~/supabase-project/.env` y la pasa
[`docker-compose.recorte.yml`](../despliegue/docker-compose.recorte.yml) al servicio `functions`:

```sh
# En el servidor, una sola vez (o al cambiar de dominio)
echo 'ORIGENES_PERMITIDOS=https://inventario.grupotersa.com.mx' >> ~/supabase-project/.env
cd ~/supabase-project && docker compose up -d functions
```

Si falta la variable, la función acepta cualquier origen (y lo avisa en su log con
`ORIGENES_PERMITIDOS no está definida`). Si **Usuarios** muestra «Este sitio no puede administrar usuarios», el
dominio de la página no está en la lista. En el proyecto de desarrollo (Supabase hosted) se deja sin definir: los
*deploy previews* de Netlify cambian de dominio en cada PR.

**Chatbot (`chat-inventario`).** Todavía **no** se instala en producción: falta el visto bueno de la empresa para el
plan gratuito de Gemini y el piloto en desarrollo ([doc 08](08-chatbot.md)). Cuando se decida, después de aplicar las
migraciones del chatbot:

```sh
# Desde la carpeta del repositorio (sin los *.test.ts)
ssh -i <llave .pem> ubuntu@inventario.grupotersa.com.mx mkdir -p supabase-project/volumes/functions/chat-inventario
scp -i <llave .pem> $(ls supabase/functions/chat-inventario/*.ts | grep -v '\.test\.ts$') \
  ubuntu@inventario.grupotersa.com.mx:supabase-project/volumes/functions/chat-inventario/
```

```sh
# En el servidor: la llave se escribe a mano, nunca se copia de un chat
nano ~/supabase-project/.env        # agregar GEMINI_API_KEY=… y CHAT_ACTIVO=si
cd ~/supabase-project && docker compose up -d functions
```

El panel se enciende aparte, publicando con `PUBLICAR_CHAT_ACTIVO=si` ([doc 08 § 6](08-chatbot.md#panel-del-asistente)).

Para apagarlo: `CHAT_ACTIVO=no` en el `.env` y `docker compose up -d functions`. Las demás variables
(`CHAT_MODELO`, límites) están en el [doc 08 § 6](08-chatbot.md#configuración).

### 2.3 Página

Con [`despliegue/publicar.sh`](../despliegue/publicar.sh), desde cualquier computadora con Node.js 24, npm, git,
ssh y tar (Linux, macOS o Git Bash en Windows). El script:

- se niega a publicar si hay cambios sin commit o si no estás en `main` (`PUBLICAR_FORZAR=1` para saltarlo);
- rechaza la clave si es la `service_role` o una `sb_secret_…`;
- compila con las variables de producción **en memoria** (no escribe ningún `.env`; un `.env.local` de
  desarrollo no se cuela porque las variables del proceso tienen prioridad);
- comprueba que la compilación apunte al dominio de producción y no a `supabase.co`;
- sube a `~/caddy/dist.nuevo`, guarda la versión en uso en `~/caddy/dist.anterior` y actualiza `~/caddy/dist`
  dejando `index.html` al final;
- deja `version.txt` con el commit y comprueba que el dominio ya lo sirva.

La clave pública se lee del servidor (no es secreta: va dentro de la página, pero no se versiona):

```sh
ssh -i <llave .pem> ubuntu@inventario.grupotersa.com.mx "grep -E '^(ANON_KEY|SUPABASE_PUBLISHABLE_KEY|PUBLISHABLE_KEY)=' ~/supabase-project/.env"
```

Usa la que hoy usa la página en producción (si dudas, la `ANON_KEY`). Luego:

```sh
git switch main && git pull
PUBLICAR_HOST=ubuntu@inventario.grupotersa.com.mx \
PUBLICAR_DOMINIO=inventario.grupotersa.com.mx \
PUBLICAR_CLAVE_PUBLICA='<clave pública>' \
PUBLICAR_LLAVE_SSH=~/.ssh/<llave>.pem \
  bash despliegue/publicar.sh
```

Después: abre la página, recarga con Ctrl+F5, inicia sesión y revisa una ficha de equipo. Caddy no se reinicia.

**Regresar a la versión anterior** (en el servidor):

```sh
cd ~/caddy && rsync -a --delete dist.anterior/ dist/ && cat dist/version.txt
```

### 2.4 Plantillas de correo

Si cambió `supabase/templates/`, copia `invitacion.html` como `invite.html` y `recuperacion.html` como
`recovery.html` en `~/supabase-project/volumes/templates/`. No hace falta reiniciar: Auth las lee por HTTP en cada
envío. Pruébalo con **¿Olvidaste tu contraseña?**.

---

## 3. Respaldos

### Cómo funcionan

[`despliegue/respaldar.sh`](../despliegue/respaldar.sh) está instalado como `/usr/local/bin/respaldar-inventario`
y corre cada día a las **02:30** (hora de Tijuana) desde `/etc/cron.d/respaldo-inventario`:

1. `pg_dump -Fc` de la base `postgres` completa dentro del contenedor `supabase-db`: datos, esquema y usuarios
   de Auth (con sus contraseñas cifradas).
2. Lo escribe primero como `.parcial` y lo renombra al terminar; permisos 600 en una carpeta 700.
3. Comprueba que `pg_restore --list` pueda leerlo; si no, el script falla y no rota.
4. Si `RESPALDOS_S3` tiene valor, lo copia a S3 (hoy está vacío).
5. Conserva los 7 más recientes (`RESPALDOS_CONSERVAR`) en `~/respaldos/` y borra los demás.

Cada corrida deja una línea en `~/respaldos/registro.log`: `… respaldo correcto: inventario-AAAAMMDD-HHMM.dump (tamaño)`.
**Revísalo cada semana**; si la última línea no es de hoy o de ayer, algo falló (mira las líneas de error de arriba).

Respaldo a mano (antes de cualquier cambio): `/usr/local/bin/respaldar-inventario`.

Mientras no exista copia fuera del servidor, baja de vez en cuando el más reciente a un lugar seguro de la empresa
(contiene datos personales: no a una carpeta compartida ni a un correo):

```sh
scp -i <llave .pem> "ubuntu@inventario.grupotersa.com.mx:respaldos/inventario-*.dump" <carpeta segura>/
```

### Revisar un respaldo sin tocar producción (probado)

Restaura en una base temporal dentro del mismo contenedor y compara:

```sh
docker exec supabase-db createdb -U supabase_admin revision
docker exec -i supabase-db pg_restore -U supabase_admin -d revision --no-owner < ~/respaldos/inventario-AAAAMMDD-HHMM.dump
docker exec supabase-db psql -U supabase_admin -d revision -c "select count(*) from public.equipos;"
docker exec supabase-db dropdb -U supabase_admin revision      # al terminar
```

Así se validó el respaldo el 3 dic 2026 (usuarios, perfiles, 21 migraciones, 16 tablas, RLS 14/14).

### Recuperar datos puntuales

Si se borró o dañó algo concreto (una tabla, unos registros), no restaures toda la base: restaura en `revision`
como arriba y copia solo lo necesario. Por ejemplo, los datos de una tabla:

```sh
docker exec supabase-db pg_dump -U supabase_admin -d revision --data-only -t public.<tabla> > tabla.sql
# Revisa tabla.sql; vacía o ajusta la tabla en producción según el caso, y luego:
docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < tabla.sql
```

Las tablas tienen triggers de historial y restricciones: hazlo dentro de una transacción y con respaldo previo.

### Restaurar la base completa (no ensayado)

Solo si la base de producción se perdió o quedó inservible. **Este procedimiento no se ha ensayado en el servidor
de producción**: ensáyalo primero en un servidor de prueba con la misma versión de Supabase.

1. Respaldo de lo que haya, aunque esté dañado: `/usr/local/bin/respaldar-inventario` (si falla, sigue).
2. Detén lo que escribe en la base: `cd ~/supabase-project && docker compose stop auth rest functions api-gw`.
3. Opción A (base viva pero dañada): restaura encima.
   ```sh
   docker exec -i supabase-db pg_restore -U supabase_admin -d postgres --clean --if-exists --no-owner \
     < ~/respaldos/inventario-AAAAMMDD-HHMM.dump
   ```
   Opción B (base perdida): instala Supabase de nuevo como en [`despliegue/README.md`](../despliegue/README.md) pero
   **con el mismo `.env`** (mismas contraseñas y llaves), arráncalo una vez para que cree sus esquemas y aplica el
   mismo `pg_restore` de la opción A.
4. Arranca de nuevo: `docker compose up -d` y revisa `docker ps`.
5. Comprueba: iniciar sesión, conteo de equipos, historial del último día y `supabase migration list` por túnel.

Lo capturado después del respaldo usado se pierde: avisa a los usuarios para que lo recapturen.

---

## 4. Actualizar el servidor y Supabase

### Ubuntu y Docker

Una vez al mes, en horario sin uso:

```sh
/usr/local/bin/respaldar-inventario
sudo apt-get update && sudo apt-get upgrade -y
[ -f /var/run/reboot-required ] && sudo reboot
```

Tras reiniciar, los 7 contenedores regresan solos (`restart unless-stopped`); compruébalo con `docker ps`.
[`preparar-servidor.sh`](../despliegue/preparar-servidor.sh) se puede volver a correr sin riesgo.

### Caddy

La versión está fija (`caddy:2.11.9-alpine`, la que corría en el servidor el 11 dic 2026) para que no cambie sola
al recrear el contenedor. Para actualizar, elige la versión nueva en las
[versiones de Caddy](https://github.com/caddyserver/caddy/releases), cámbiala en `despliegue/README.md`,
`despliegue/docker-compose.recorte.yml` (servidor de plantillas) y aquí, y en el servidor:

```sh
docker pull caddy:<versión>-alpine && docker rm -f caddy
# y vuelve a crearlo con el mismo docker run de despliegue/README.md (los certificados viven en el volumen caddy_data)
```

### Supabase autoalojado

Supabase publica versiones del autoalojado como etiquetas `self-hosted/vX.Y.Z` del repositorio
`supabase/supabase`. No hay que estar siempre en la última; sí conviene subir cuando haya correcciones de
seguridad de Auth, PostgREST o Postgres. Cambiar de versión **mayor de Postgres** es una migración aparte: no la
hagas con estos pasos.

1. Lee las notas de la versión nueva y compara su `docker/docker-compose.yml` y `docker/.env.example` con los
   del servidor. Fíjate en: servicios renombrados (el recorte los nombra uno por uno), variables nuevas en
   `.env.example` y cambios de la imagen de `db`.
2. Respaldo a mano y copia de la carpeta:
   ```sh
   /usr/local/bin/respaldar-inventario
   cp -a ~/supabase-project ~/supabase-project.vANTERIOR      # sin volumes/db si falta espacio: el respaldo ya la cubre
   ```
3. Baja la versión nueva aparte y copia solo los archivos de la plantilla, **sin pisar** `.env` ni `volumes/`:
   ```sh
   git clone --depth 1 --branch self-hosted/vNUEVA https://github.com/supabase/supabase /tmp/supabase-nueva
   cp /tmp/supabase-nueva/docker/docker-compose.yml ~/supabase-project/
   # Revisa y copia a mano otros archivos que cambien (utils/, volumes/api, volumes/db/*.sql de inicialización)
   ```
4. Agrega a `.env` las variables nuevas que traiga `.env.example`, con valores propios.
5. Comprueba que el recorte siga aplicando: `docker compose config --services` debe mostrar solo los servicios
   encendidos. Si un servicio cambió de nombre, ajusta `docker-compose.recorte.yml` en el repositorio (PR) y cópialo.
6. `docker compose pull && docker compose up -d`, luego `docker ps` y los logs de `auth`, `rest` y `functions`.
7. Prueba: iniciar sesión, invitar un usuario de prueba, capturar y deshacer un cambio, recuperar contraseña.
8. Si algo falla: `docker compose down`, regresa a `~/supabase-project.vANTERIOR` y `docker compose up -d`; si la
   base quedó mal, restaura el respaldo del paso 2.
9. Actualiza en `despliegue/` (README y recorte) la versión nueva por PR.

---

## 5. Rotar llaves

Cuándo: si alguien que tuvo acceso deja de tenerlo, si una llave pudo filtrarse o como higiene una vez al año.
Antes de cualquier rotación: respaldo a mano y `cp ~/supabase-project/.env ~/supabase-project/.env.AAAAMMDD`
(permisos 600; bórralo cuando la rotación esté comprobada).

### JWT, `service_role` y clave pública

Todas salen de `JWT_SECRET` (y, en esta versión, de las llaves nuevas que agregó `add-new-auth-keys.sh`).
Cambiarlas **cierra la sesión de todos** y obliga a publicar la página de nuevo (la clave pública va dentro).

1. Genera llaves nuevas **en una copia aparte**, no sobre el `.env` en uso: los scripts de Supabase también
   regeneran contraseñas como `POSTGRES_PASSWORD`, y cambiarla en `.env` sin cambiarla en la base deja todo caído.
   ```sh
   rm -rf /tmp/llaves && mkdir /tmp/llaves && cd /tmp/llaves
   cp -r ~/supabase-project/utils . && cp ~/supabase-project/.env.example .env
   sh utils/generate-keys.sh --update-env > /dev/null
   sh utils/add-new-auth-keys.sh --update-env > /dev/null
   ```
2. Copia de `/tmp/llaves/.env` a `~/supabase-project/.env` **solo** las variables de llaves de API:
   `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY` y las de llaves nuevas (publicable/secreta y las de firma
   asimétrica, según los nombres de esta versión). No copies contraseñas.
3. `rm -rf /tmp/llaves`.
4. Recrea los servicios para que lean el `.env`: `cd ~/supabase-project && docker compose up -d --force-recreate`.
5. Publica la página con la clave pública nueva ([2.3](#23-página)).
6. Comprueba: iniciar sesión y abrir **Usuarios** (usa la `service_role` dentro de la función).

### Contraseña de la base (`POSTGRES_PASSWORD`)

Se usa para varios roles internos. Cámbiala en la base **y** en `.env` en la misma ventana de mantenimiento:

```sh
nueva='<contraseña nueva, sin comillas simples>'
for rol in postgres supabase_admin authenticator supabase_auth_admin supabase_functions_admin supabase_storage_admin pgbouncer; do
  docker exec supabase-db psql -U supabase_admin -d postgres -c "alter role $rol with password '$nueva';" || true
done
```

Luego cambia `POSTGRES_PASSWORD` en `.env`, `docker compose up -d --force-recreate` y revisa los logs de `auth`
y `rest`. Algunos roles pueden no existir en esta versión (el `|| true` los salta); revisa la lista contra
`volumes/db/` de la versión instalada.

### SMTP

Si TI cambia la contraseña del buzón (o el buzón):

1. Actualiza `SMTP_PASS` (y, si cambió, `SMTP_USER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_ADMIN_EMAIL`,
   `SMTP_SENDER_NAME`) en `~/supabase-project/.env`.
2. `cd ~/supabase-project && sh run.sh recreate auth` (o `docker compose up -d --force-recreate auth`).
3. Prueba con **¿Olvidaste tu contraseña?** y revisa que llegue a la bandeja de entrada, no a spam.

### Llave SSH

La emite TI desde AWS. Para dar o quitar acceso, TI agrega o retira la llave pública en
`/home/ubuntu/.ssh/authorized_keys` (o crea un par nuevo y retira el anterior). Quien deje el proyecto debe
quedar fuera de ese archivo.

---

## Inventario de secretos

Aquí se dice **dónde vive** cada secreto y **quién puede cambiarlo**. Ningún valor va en este documento ni en el
repositorio.

| Secreto | Dónde vive | Quién lo puede cambiar | Cómo rotarlo |
| --- | --- | --- | --- |
| Llave SSH del servidor (`.pem`) | Con TI y con quien opera el servidor; en el servidor solo la parte pública (`authorized_keys`) | TI (AWS) | [Llave SSH](#llave-ssh) |
| Consola de AWS (EC2, IP elástica, grupo de seguridad, futuras S3/instantáneas) | Cuenta AWS de Grupo Tersa | TI | Política de TI |
| DNS de `grupotersa.com.mx` (registro A) | Proveedor de dominio de la empresa | TI | — |
| `POSTGRES_PASSWORD` | `~/supabase-project/.env` | Quien tenga SSH | [Contraseña de la base](#contraseña-de-la-base-postgres_password) |
| `JWT_SECRET`, `SERVICE_ROLE_KEY` y llaves secretas nuevas | `~/supabase-project/.env`; los contenedores las reciben al arrancar | Quien tenga SSH | [JWT](#jwt-service_role-y-clave-pública) |
| `ANON_KEY` / clave publicable | `~/supabase-project/.env`; **va compilada dentro de la página** (no es secreta, pero no se versiona) | Quien tenga SSH | Se rota junto con el JWT |
| `GEMINI_API_KEY` (chatbot) | Desarrollo: secretos del proyecto Supabase «Tersa». Producción (cuando se instale): `~/supabase-project/.env` | Dueño del proyecto de Google AI Studio | Crear otra en AI Studio, reemplazarla y borrar la anterior |
| `SMTP_PASS` (buzón soporte@) | `~/supabase-project/.env`; la contraseña original la administra el área de correo | TI / correo | [SMTP](#smtp) |
| `DASHBOARD_PASSWORD`, `SECRET_KEY_BASE`, `VAULT_ENC_KEY`, `PG_META_CRYPTO_KEY` y demás del `.env` | `~/supabase-project/.env` | Quien tenga SSH | Con los servicios que los usan apagados no hay urgencia; si se rotan, `--force-recreate` |
| Certificado HTTPS | Volumen `caddy_data` | Caddy, automático | No se toca; Caddy lo renueva |
| Contraseñas de los usuarios del sistema | Auth (cifradas en la base) | Cada usuario; el Administrador puede desactivar y reenviar invitación | **¿Olvidaste tu contraseña?** |
| Respaldos (`~/respaldos/*.dump`) | Servidor, permisos 600 | Quien tenga SSH | Contienen datos personales y contraseñas cifradas: trátalos como secreto |
| Repositorio de GitHub | Cuenta personal `ErikAboytes` (privado) | Su dueño | Pendiente transferir a la empresa |
| Desarrollo: Supabase «Tersa» y Netlify `tersa-it-dev` | Cuentas personales de Erik Aboytes | Su dueño | Si la empresa sigue usándolos, transferirlos o recrearlos en cuentas suyas |

---

## 6. Qué hacer si algo falla

Primero: `docker ps`, `free -m`, `df -h /`. La mayoría de las fallas se ven ahí.

| Síntoma | Revisa | Arreglo habitual |
| --- | --- | --- |
| La página no abre o da error de certificado | `docker ps` (¿`caddy` arriba?), `docker logs --tail 50 caddy`, que el DNS siga apuntando a la IP elástica y que 80/443 sigan abiertos | `docker start caddy`; si el DNS o el grupo de seguridad cambiaron, con TI |
| La página abre en blanco | Consola del navegador; `cat ~/caddy/dist/version.txt` | Regresar a `dist.anterior` ([2.3](#23-página)) y volver a publicar |
| No deja iniciar sesión / errores 5xx en `/auth/v1` o `/rest/v1` | `cd ~/supabase-project && docker compose ps`; `docker compose logs --tail 100 auth rest api-gw` | `docker compose up -d`; si un contenedor se reinicia en bucle, el log dice qué variable o servicio falta |
| **Usuarios** no carga o no invita | `docker compose logs --tail 100 functions` | Reiniciar `functions`; revisar que la función esté copiada ([2.2](#22-edge-functions)) |
| No llegan invitaciones ni recuperaciones | `docker compose logs auth \| grep -i smtp`; carpeta de spam | Contraseña del buzón vencida o cambiada ([SMTP](#smtp)) |
| Lentitud, reinicios, «out of memory» | `free -m`, `docker stats --no-stream`, `dmesg \| grep -i oom` | En reposo debe haber más de 300 MiB disponibles; si no, pedir a TI el `t3.medium` |
| CPU al máximo de forma sostenida | Consola de AWS: créditos de CPU del `t3` | Pedir a TI créditos ilimitados (pendiente) |
| Disco lleno | `df -h`, `du -sh ~/respaldos /var/lib/docker` | `docker image prune` (no `docker system prune --volumes`: borraría la base); reducir `RESPALDOS_CONSERVAR` |
| No hubo respaldo | `tail ~/respaldos/registro.log`, `cat /etc/cron.d/respaldo-inventario` | Correrlo a mano y leer el error |
| Datos borrados o dañados por error | Historial del equipo en la app | [Recuperar datos puntuales](#recuperar-datos-puntuales) |
| El servidor no responde por SSH | Consola de AWS: estado de la instancia | TI: reiniciar la instancia; al volver, los contenedores arrancan solos |

Si un cambio reciente causó la falla, lo más rápido casi siempre es regresar: página a `dist.anterior`,
Supabase a la copia de su carpeta, base al último respaldo.

---

## Pendientes

Lo que falta para que la operación no dependa de una sola persona ni de un solo disco:

- [ ] **Respaldos fuera del servidor.** Hoy los 7 respaldos se quedan en el mismo EC2: si se pierde el disco, se
  pierden con él. TI debe crear un bucket de S3 y un rol de la instancia con permiso de escritura; después se
  instala la AWS CLI en el servidor y se agrega `RESPALDOS_S3=s3://<bucket>/<carpeta>` a la línea de
  `/etc/cron.d/respaldo-inventario`. Como complemento, instantánea diaria del disco con Data Lifecycle Manager.
- [ ] **Repositorio en una organización de GitHub de la empresa.** Hoy es `ErikAboytes/inventario-ti-tersa`
  (cuenta personal, privado). Transferirlo con *Settings → Transfer ownership*, proteger `main` y dar acceso
  al equipo de Sistemas. Actualizar el enlace de `git clone` del README.
- [ ] **Política de contraseñas de Auth en producción.** La app pide al menos 8 caracteres, pero GoTrue
  autoalojado acepta 6 por omisión: quien llame a la API directo podría poner una más corta. Revisar y fijar en
  el bloque `auth` del recorte, por ejemplo `GOTRUE_PASSWORD_MIN_LENGTH: '8'` y, si se quiere,
  `GOTRUE_PASSWORD_REQUIRED_CHARACTERS`; luego recrear `auth`.
- [ ] Con TI: puerto 22 solo desde las IP de Sistemas, créditos de CPU ilimitados y alarmas de CloudWatch (CPU,
  estado de la instancia, disco).
- [ ] Cuentas de desarrollo (Supabase «Tersa», Netlify): decidir si la empresa las conserva y en qué cuentas.
