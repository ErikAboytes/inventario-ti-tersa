# Migración del Excel (Etapa 4)

Proceso descrito en [docs/03](../../docs/03-analisis-y-migracion-de-datos.md). Carga los equipos, colaboradores
y asignaciones históricas del inventario en Excel a Supabase.

> Los Excel y todo lo que hay en `salida/` contienen datos personales: **no se suben a git** (`.gitignore`).
> La columna LogMeIn (usuarios y contraseñas en texto plano) nunca se carga, y las credenciales que se colaron
> en otras columnas se quitan al leer.

La fuente principal es `Inventario_consolidado_HP_TERSA_v4.xlsx` (docs/03 §1.1). Cierra el archivo en Excel antes
de correr los scripts: si está abierto, Windows lo bloquea y `openpyxl` falla con `PermissionError`.

## Requisitos

- Python 3.12+ con `openpyxl` (`pip install openpyxl`).
- Supabase CLI enlazado al proyecto (`supabase link`).
- Los dos Excel fuente. Por omisión se buscan en las rutas de `extraer.py` (`CONSOLIDADO`, `ORIGINAL`); se
  pueden indicar con `--consolidado` y `--original`.
- Opcionales, en la misma carpeta `Recursos/` (docs/03 §1.3): `colaboradores_unificar.csv` (`--unificar`) y las
  listas de personal de RH `Personal.csv` y `PERSONAL *.xlsx` (`--personal`). Si faltan, la carga funciona sin ellas.
  Tienen nombres, correos y números de empleado: **nunca se copian al repo**. De las listas solo se leen número,
  nombre, correo, departamento, puesto, tienda y estatus; CURP, RFC, fechas, sexo y `Validacion_portal` (fecha de
  nacimiento codificada) se ignoran aunque vengan en el archivo.

## Pasos

```bash
# 1. Extraer: genera salida/*.csv, incidencias.csv, resumen.md y carga.sql
python scripts/migracion/extraer.py

# 2. Revisar salida/resumen.md e incidencias.csv; corregir mapeos/*.csv si hace falta y repetir el paso 1

# 3. Cargar (una sola transacción; aborta si la BD ya tiene equipos o si un conteo no cuadra)
supabase db query --linked -f scripts/migracion/salida/carga.sql

# 4. Conciliar contra el Excel: conteos, integridad, muestreo de 20 series, especificaciones y ausencia de
#    LogMeIn y de credenciales
python scripts/migracion/conciliar.py
```

En un servidor propio (sin `supabase link`), `supabase db query --db-url` no acepta archivos con varias
instrucciones. Copia `carga.sql` al servidor y ejecútalo con `psql` dentro del contenedor:
`docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < carga.sql`. Bórralo del servidor al
terminar, porque contiene datos personales. La conciliación usa `python scripts/migracion/conciliar.py --db-url <conexión>`.

`conciliar.py` compara contra el Excel: sirve justo después de cargar. En cuanto alguien cambia un equipo
en el sistema (p. ej. desactivar un no localizado por donativo), los conteos por estado dejan de coincidir; eso
es esperado y no indica un error de la carga.

Para repetir la carga **en desarrollo**, primero `supabase db query --linked -f scripts/migracion/reiniciar.sql`.
Se niega a borrar si ya hay entregas registradas en el sistema (no históricas).

## Mapeos (`mapeos/`)

Tablas revisadas a mano y versionadas (no contienen datos personales). Se abren en Excel.

| Archivo | Qué decide |
|---|---|
| `estados.csv` | Estatus del Excel → estado del sistema (y motivo de desactivación) |
| `modelos.csv` | Descripción libre → marca, modelo y número de producto |
| `ubicaciones.csv` | Texto de ubicación → ubicación oficial, tipo y detalle (caja, cajón, mueble…). Vacío = sin ubicación |
| `puestos.csv` | Texto de puesto → puesto oficial («GERENTE DE TIENRDA» → «Gerente de Tienda»). Vacío = no es un puesto. Incluye los puestos de nómina sin nivel |
| `tiendas_rh.csv` | Tienda o área de la lista de RH → ubicación oficial y área («MEXICALI LOPEZ MATEOS» → Tersa López Mateos). Ubicación vacía = no se sabe con certeza; se conserva la de los equipos |
| `catalogo_ubicaciones.csv` | **Catálogo oficial** de ubicaciones: tipo, ciudad, estado y unidad de negocio de cada una |
| `catalogo_unidades.csv` | **Catálogo oficial** de unidades de negocio |
| `catalogo_modelos.csv` | **Catálogo oficial** de modelos (marca, modelo, categoría) |

Los `catalogo_*.csv` son la lista oficial que se carga (docs/03 §1.2). Para agregar o corregir un valor, edita el
catálogo y, si el Excel lo escribe distinto, su mapeo. `python scripts/migracion/extraer.py --generar-mapeos` crea
con las reglas iniciales `modelos.csv` y `ubicaciones.csv` si faltan; no sobrescribe los existentes. Lo que no esté
en un mapeo o catálogo aparece en `incidencias.csv` («Descripción sin mapeo», «Ubicación fuera de catálogo»,
«Modelo fuera de catálogo», «Puesto sin mapeo»…).

Tres puestos del Excel llevan el usuario de Windows de una persona («… SORTIZ»). Para no versionar esos nombres, no
están en `puestos.csv`: los resuelve la regla `sugerir_puesto()` y aparecen como «Puesto sin mapeo» con el puesto
que se cargó.

## Reglas que aplica `extraer.py`

- **Estados:** docs/03 §3. Asignada sin usuario → Pendiente; vacío con DONATIVO → Desactivado.
- **Colaboradores:** uno por nombre normalizado (sin acentos ni mayúsculas). Los valores que son puestos o equipos
  (SERVIDOR, VACANTE, ASESOR DE VENTAS…) se cargan como colaboradores **genéricos** ligados a su sucursal (D8).
  Los posibles homónimos no se fusionan: se reportan en `incidencias.csv` para decidir a mano.
- **Puesto:** de la columna PUESTO del archivo original (cruce por serie); si no hay, del comentario cuando parece un puesto.
- **Estado físico:** los comentarios de daño («Detalle en teclado», «Dañada…») llenan condición y observaciones.
- **Especificaciones (v4):** procesador, gráfica, RAM, almacenamiento y sistema operativo de sus columnas, solo en
  desktops y laptops. RAM fuera de 1–4096 GB no se carga; textos de más de 100 caracteres se recortan (con incidencia).
- **Modelo (v4):** si la fila trae «Modelo exacto (LogMeIn)», ese modelo manda sobre `modelos.csv`; el cambio queda
  en la nota de importación.
- **Ubicaciones y unidades:** se cargan todas las de `catalogo_ubicaciones.csv` y `catalogo_unidades.csv`, con la
  ciudad y el estado del catálogo. Si la columna Ciudad del Excel dice otra cosa, aparece «Ciudad del Excel distinta
  al catálogo». «Almacén Sistemas» no se renombra: las devoluciones lo buscan por nombre.
- **Ubicación y unidad del colaborador:** la de RH (`tiendas_rh.csv`) si la hay; si no, la más frecuente de sus
  equipos. Sin ubicación (o en una externa) la unidad queda vacía y el asistente de entrega la pide.
- **Puesto:** el de nómina sin nivel («GERENTE DE TIENDA B» → «Gerente de Tienda»); si no está en RH, el de
  `colaboradores_unificar.csv` y luego el del Excel, todos normalizados con `puestos.csv`.
- **Mismo colaborador:** los nombres de `colaboradores_unificar.csv` se cargan como una sola persona. Su columna
  opcional `numero_empleado` fija el empleado de RH cuando el cruce es dudoso.
- **Lista de personal:** si un colaborador coincide con un solo empleado, se cargan su número, nombre completo, correo
  laboral (solo dominios de la empresa), área, puesto y ubicación (docs/03 §1.3). Si RH lo tiene en «Baja» se carga
  inactivo y sus equipos siguen asignados: el panel los cuenta como «colaborador de baja». Las dudas salen en
  `incidencias.csv`.
- **Categoría:** si el modelo de LogMeIn es de otra categoría que el Tipo del Excel (una ProBook marcada Desktop),
  manda el modelo; si la diferencia viene solo de la descripción, aparece «Tipo distinto al modelo».
- **Credenciales:** «u:admin p:…» y «admin, tersa…» se quitan de cualquier celda; el resumen dice cuántas.
- **Asignaciones históricas:** una por carta (SIS…) o, sin carta, una por colaborador (HIST-0001…). Las cartas de
  equipos que ya no están asignados quedan cerradas con una devolución histórica `DEV-<folio>`.
- **Historial:** cada equipo recibe un movimiento «Importación» cuya nota guarda los datos originales del Excel.
