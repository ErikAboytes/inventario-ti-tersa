# Análisis del Excel actual y plan de migración

> Estado: **borrador v0.2** (2026-10-19). Cifras obtenidas al perfilar los archivos fuente. Incluye las
> decisiones D2, D8 y D9 del [diseño](01-diseno-del-sistema.md#12-decisiones).

## 1. Fuentes

| Archivo | Uso |
|---|---|
| `Inventario_consolidado_HP_TERSA_v4.xlsx` → hoja **Consolidado** | **Fuente principal** de equipos (1,463; ver §1.1). La v2 (1,449) sigue funcionando sin las columnas nuevas |
| `INVENTARIO TERSA ACTUALIZADO 20-07-26.xlsx` → hoja **CONTRATOS** | Empresa, número de contrato, vencimiento y estatus de cada operación |
| `INVENTARIO TERSA ACTUALIZADO 20-07-26.xlsx` → hojas TERSA, RENAULT, CONTROL | Columna **PUESTO** del colaborador (el consolidado la mezcló con Comentarios). REVOR y ROVAL no tienen esa columna |
| `INVENTARIO TERSA ACTUALIZADO 20-07-26.xlsx` → hoja **OTROS EQUIPOS SERIES NO ESTAN EN CONTRATO** | Equipos fuera de contrato (D9: se incluyen) |

El consolidado no trae empresa ni número de contrato, pero **todas sus operaciones (110) existen en la hoja
CONTRATOS** del archivo original, así que se recuperan cruzando por `Operación`.

**No se cargan** (D9): servidores, storage, switches, UPS y licencias. Ninguno está en el consolidado; solo
aparecen en la hoja TERSA del original.

> Los Excel y los CSV derivados contienen datos personales y credenciales: **no se suben al repositorio**
> (`.gitignore`) y se procesan solo en el equipo local.

### 1.1 Consolidado v4 (2026-11-12)

La v4 conserva las 12 columnas de la v2 sin cambios y agrega a la derecha lo que guarda el sistema. `extraer.py`
lee de ahí solo lo que no puede deducir por sí mismo:

| Columnas de la v4 | Se cargan en | Origen |
|---|---|---|
| Procesador, Tarjeta gráfica, Memoria RAM (GB), Almacenamiento, Sistema operativo | `equipos.cpu`, `gpu`, `ram_gb`, `almacenamiento`, `sistema_operativo` | Reporte de inventario de hardware de **LogMeIn Central** (327 equipos, dato medido); si el equipo no aparece, lo escrito en la Descripción |
| Modelo exacto (LogMeIn) | `equipos.modelo` (manda sobre `mapeos/modelos.csv`) | Modelo del BIOS normalizado con las reglas de `sugerir_modelo()` («HP ProDesk 400 G5 Desktop Mini» → «ProDesk 400 G5») |
| Ciudad (sistema), Estado de la República | Solo se comparan con el catálogo (§1.2) | Columna Ciudad normalizada; la ciudad de cada ubicación la decide `catalogo_ubicaciones.csv` |

El resto de las columnas nuevas (estado, ubicación, colaborador, folio…) son la vista previa de lo que calcula
`extraer.py` y no se vuelven a leer. Además, la v4 agrega al final 14 filas que faltaban: la operación
**CONTROL027** completa (8 laptops y 1 monitor de la hoja CONTROL del original) y 5 equipos HP que solo aparecen
en LogMeIn, sin contrato ni estatus (se cargan como Pendiente).

**Credenciales fuera de la columna LogMeIn.** 29 celdas de Usuario, Puesto, Comentarios y Ubicación traen
«u:admin p:…» o «admin, tersa…». `extraer.py` las quita al leer cada celda y `conciliar.py` verifica que no
quede ninguna en `carga.sql`.

### 1.2 Catálogos oficiales (2026-11-30)

Antes de la carga final se fijaron los catálogos en archivos versionados de `scripts/migracion/mapeos/`. La carga
crea exactamente esos valores y reporta como incidencia lo que no esté en ellos.

| Catálogo | Archivo | Resultado |
|---|---|---|
| Ubicaciones | `catalogo_ubicaciones.csv` (+ `ubicaciones.csv` para el texto del Excel) | 81 (antes 94), todas con tipo y unidad; ciudad y estado en 79 |
| Unidades de negocio | `catalogo_unidades.csv` | Tersa Llantas, Tersa Autos y Corporativo; 442 de 503 colaboradores con unidad |
| Puestos | `puestos.csv` | 144 puestos (antes ≈ 230 textos) |
| Modelos | `catalogo_modelos.csv` (+ `modelos.csv`) | 58 modelos; 0 «Por identificar» |

**Cómo se decidió cada ubicación.** Se cruzó cada ubicación con el grupo de LogMeIn de sus equipos (reporte del
2026-11-12), que numera las tiendas. Con eso se unificaron, entre otras:
- «Tersa Cabo», «Tersa Cabos», «Tersa Los Cabos» y «Tersa SJC» → **Tersa San José del Cabo** (tienda 24);
- «Tersa Plaza» → Tersa Ensenada Plaza (02); «Tersa San Pedro» → Tersa Monterrey San Pedro (83);
- «Tersa López Mexicali» → Tersa López Mateos (21); «Tersa Volumen Tijuana» → Tersa Otay Volumen (36);
- «Tersa La Paz Mayoreo» → Tersa La Paz Volumen (39); «Tersa Tepic Mayoreo» → Tersa Tepic Volumen (44).

Se usa la ciudad real (San José del Cabo, Cabo San Lucas, San Pedro Garza García), no el municipio.

**Unidad de negocio.** Se deriva de la ubicación:
- sucursales Tersa → Tersa Llantas;
- Renault, Peugeot, JAC y DFAC → Tersa Autos;
- Corporativo Vía Rápida, Tersa Otay Oficinas y Almacén Sistemas → Corporativo;
- las externas (Fundación Valle Bibb, Minatitlán) quedan sin unidad.

**Puestos.** Se unificaron con estas reglas:
- mayúsculas y acentos consistentes;
- errores corregidos (TIENRDA, ADMINSTRADOR);
- abreviaturas expandidas (Aux., Coord., Gnt., CyC);
- sin la ciudad pegada («Contador Monterrey» → «Contador»).

Se conserva el género como viene. Los textos que no son puestos (etiquetas de LogMeIn, nombres de sucursal,
SERVIDOR) quedan vacíos.

**Modelos.** El catálogo valida cada marca y modelo. Los números de parte se resolvieron con el archivo de pedidos
de HP (2F3X8LT = ProBook 440 G8, 3Y0Q4AA = P24v). Las «HP 250» dejaron de llamarse ProBook, como reporta el BIOS.
Dos ProBook 440 G2 marcadas Desktop pasan a Laptop por su modelo de LogMeIn.

Empresas (razón social y RFC) quedan pendientes: hay que pedírselas a Tersa.

### 1.3 Colaboradores: unificación y lista de personal (2026-12-03)

Dos fuentes nuevas, con nombres de personas, viven junto a los Excel en `Recursos/` y **no en el repositorio**:

| Archivo | Qué decide |
|---|---|
| `colaboradores_unificar.csv` | Nombres del Excel que son la misma persona → nombre oficial y puesto. `nombre_oficial` vacío = no se une (homónimo que es otra persona) |
| `PERSONAL *.xlsx` | Listas de personal de RH (una por empresa; hoy solo **PERSONAL CONTROL**, 39 personas de Control RVH): número de empleado, nombre completo, departamento y correo |

**Unificación.** Se revisaron los 24 pares que la carga marcaba como «Posible mismo colaborador»: 22 personas se
unen (un caso junta tres escrituras del mismo director) y un par queda aparte porque son dos personas distintas. Los registros «Prestada a…» se cargan a nombre de la persona. Resultado: 480 colaboradores (antes 503)
y 520 asignaciones (antes 528), sin perder equipos.

**Lista de personal.** Un colaborador coincide con un empleado cuando todas las palabras de su nombre están en el de
RH, incluido el apellido paterno y algún nombre de pila («Juan Perez» ↔ «PEREZ LOPEZ JUAN CARLOS»). Si hay más de
una opción no se completa nada y sale como incidencia. Al coincidir se cargan número de empleado, área y correo (los
de Gmail u otros personales no), y el nombre pasa a ser el completo de RH en orden nombre + apellidos, con los acentos
que ya tuviera. 23 de los 39 coinciden; los otros 16 no tienen equipos en el Excel y no se cargan.

La empresa del colaborador **no** se corrige con la lista: en la carga sale del contrato del equipo, no de la nómina.

El detector de posibles duplicados ahora también encuentra nombres con los apellidos primero («Perez Lopez
Juan») y no compara a dos colaboradores que ya tienen números de empleado distintos.

#### Lista de nómina de RH (2026-12-04)

`Recursos/Personal.csv` trae 482 empleados de Tecnicentro Royal y Control RVH con estatus Alta, Cambio o Baja.
Manda sobre PERSONAL CONTROL cuando un número de empleado está en las dos. Se leen solo número, nombre, correo,
puesto, tienda y estatus; la copia ya no trae CURP, RFC, fecha de nacimiento ni correo personal, y `Validacion_portal`
(fecha de nacimiento codificada) y Sexo se ignoran.

| Dato | Regla |
|---|---|
| Puesto | El de nómina sin nivel («GERENTE DE TIENDA B» → «Gerente de Tienda»), normalizado con `puestos.csv` |
| Ubicación | `mapeos/tiendas_rh.csv` relaciona las 73 tiendas y áreas de RH con el catálogo. Manda sobre la ubicación de sus equipos; si difieren sale «Ubicación de RH distinta a la de sus equipos». Los equipos no se mueven |
| Área | Departamento de PERSONAL CONTROL o el área de `tiendas_rh.csv` (Auditoría, Fiscal, IT…) |
| Correo | Solo dominios de la empresa; «gurpotersa» se corrige a «grupotersa» |
| Baja | El colaborador se carga inactivo y sus equipos siguen asignados: el panel los cuenta como «colaborador de baja» para recuperarlos |

Resultado: 183 colaboradores completados; 22 dados de baja, todos con equipo asignado. Los casos dudosos (dos
empleados con el mismo nombre corto, o dos registros que son una misma persona) se resolvieron en
`colaboradores_unificar.csv` con su columna `numero_empleado`. Quedan 477 colaboradores y 517 asignaciones.

## 2. Perfil de la hoja Consolidado

1,450 filas: **1,449 equipos** + 1 fila vacía. Columnas: Operación, Serie, Descripción, Tipo, Estatus,
Ubicación, Ciudad, Usuario, LogMeIn, C. Responsiva, Comentarios, Coincidencia Tersa.

| Columna | Hallazgo | Tratamiento |
|---|---|---|
| **Serie** | 1,449 valores, **sin duplicados**. 5 empiezan con `ICR` (probablemente `1CR`, prefijo de monitores HP). Algunos con espacios al inicio/fin | Clave natural; `trim` + mayúsculas; las 5 `ICR` van a revisión |
| **Tipo** | Laptop 579 · Desktop 437 · Monitor 424 · Otro 9 (iPads) | Mapeo directo a `categoria`; Otro → subcategoría «iPad/Tablet» |
| **Operación** | 110 códigos (`TERSA002`, `RENAULT015`, `CONTROL032`…) | → `contratos.operacion`; empresa y número de contrato desde CONTRATOS |
| **Empresa** (vía CONTRATOS) | TRO 802 · TAU 294 · CRVH 249 · REVOR 76 · ROVAL 28 | → `empresas`; razón social provisional = clave (D3) |
| **Descripción** | 125 textos distintos para los mismos modelos (`HP ProBook 440 G8` aparece de 5+ formas). 7 filas con `2F3X8LT` (parece número de parte) | Tabla de mapeo **descripción → marca, modelo**, revisada a mano; texto original se conserva en `descripcion` |
| **Estatus** | 10 valores, con errores de captura (`ASIGANADA`, `STOCK CABOS`) | Tabla de mapeo de estados (§3) |
| **Ubicación** | 186 valores distintos; «NO LOCALIZADO» usado como ubicación (455); 267 del tipo «STOCK SISTEMAS CAJA10/CAJON/MUEBLE»; 26 vacíos | Catálogo normalizado + `ubicacion_detalle` (§4) |
| **Ciudad** | 30 valores que mezclan ciudades y estados (TIJUANA, SINALOA, NAYARIT…); 496 vacíos | Se usa para completar `ciudad`/`estado_republica` de la ubicación |
| **Usuario** | 559 nombres (542 al normalizar mayúsculas y acentos). 57 valores genéricos en 152 equipos (SERVIDOR, VACANTE, ASESOR DE VENTAS, CONTABILIDAD…) | → `colaboradores` (§5) |
| **C. Responsiva** | 154 folios, todos con formato `SIS0001`–`SIS0755`; `SIS0044` cubre 2 equipos | Folio de la asignación histórica. Los nuevos usan `CC-AA-NNNN` (D4) |
| **Comentarios** | Mezcla de puestos («ASESOR DE VENTAS») y notas («Venta 03-09-26», «Detalle en teclado») | Los que describen daño físico («Detalle en teclado») van a `equipos.condicion = con_detalles` + `observaciones_estado`; el resto a `equipos.notas`. Sin comentario de daño, la condición queda «Sin revisar» (nulo). El puesto se toma del archivo original |
| **LogMeIn** | 45 valores; **16 contienen usuario y contraseña en texto plano** | **No se migra.** Recomendación: cambiar esas contraseñas |
| **Coincidencia Tersa** | Única 1,435 · Sin coincidencia 7 · Múltiple corregida 7 | No se migra; las 14 no únicas van a revisión |

Puesto: de 786 equipos con usuario, **660** tienen PUESTO recuperable del archivo original (cruce por serie;
1,445 de 1,450 series se encuentran ahí).

**Campos de la carta que el Excel no tiene:** *Número de producto* (solo existe en la hoja de fuera de
contrato) y *Unidad de Negocios*. Se cargan vacíos y se completan después; el asistente de entrega pide la
unidad de negocio si el colaborador no la tiene.

## 3. Mapeo de estados

| Estatus en Excel | Equipos | Estado nuevo | Notas |
|---|---|---|---|
| ASIGNADA, ASIGANADA | 566 | `asignado` | 548 con usuario → asignación histórica activa. **18 sin usuario → `pendiente`** con incidencia |
| NO LOCALIZADO | 503 | `no_localizado` | 153 tienen «último usuario» → se conserva en el historial. 2 dicen DONATIVO → revisión |
| STOCK, STOCK CABOS, STOCK SISTEMAS MUEBLE | 289 | `stock` | 37 con usuario anotado → historial |
| CGE | 63 | `desactivado` | **Vendidos a la compañía CGE** (D2). Motivo: «Vendido a CGE»; sin ubicación |
| VENDIDA | 12 | `desactivado` | Motivo: «Vendida» + comentario (p. ej. «Venta 03-09-26») |
| APARTADA | 5 | `apartado` | `apartado_para` desde usuario/comentario («Rossy Insunza», «Para venta»…) |
| (vacío) con DONATIVO | 3 | `desactivado` | Motivo: «Donativo 28-11-25» |
| (vacío) resto | 8 | `pendiente` | Incidencia para revisar |
| **Total consolidado** | **1,449** | | 78 quedan desactivados (CGE + vendidas + donativos) |

## 4. Normalización de ubicaciones

Reglas iniciales (el resultado se revisa en una tabla editable antes de cargar):

| Patrón | Ubicación normalizada | Detalle |
|---|---|---|
| `STOCK SISTEMAS CAJA10`, `… CAJON`, `… MUEBLE`, `… PRACTICANTE`, `… SITE` | Almacén Sistemas (tipo `almacen`) | `CAJA10`, `CAJON`, `SITE`… |
| `INV. CABOS RENAULT CAJA0020` | Almacén Renault Los Cabos | `CAJA0020` |
| `TERSA <sucursal>`, `RENAULT <ciudad>`, `CORPORATIVO VIA RAPIDA` | Sucursal/corporativo correspondiente | |
| `AGENCIA CGE…` | sin ubicación | los equipos están vendidos (`desactivado`) |
| `NO LOCALIZADO`, vacío, `DONATIVO …` | sin ubicación | el estado ya lo indica |

## 5. Colaboradores y asignaciones históricas

- Se crea un colaborador por nombre normalizado (mayúsculas, sin acentos ni espacios dobles), con puesto del
  archivo original y empresa de la operación del equipo. El riesgo de homónimos se revisa en el reporte.
- Valores genéricos (SERVIDOR, VACANTE, ASESOR DE VENTAS 2…) → colaborador tipo `generico` ligado a la
  sucursal (D8), para depurarlos después sin perder la información.
- **Equipos ASIGNADA con usuario** → asignación histórica **activa** (`es_historica = true`):
  - con C. Responsiva: una asignación por folio (SIS0044 queda con 2 equipos);
  - sin folio: una asignación por colaborador con folio `HIST-0001`, `HIST-0002`…
- **NO LOCALIZADO / STOCK / CGE con usuario:** no hay asignación activa. Si tienen folio SIS, se crea la
  asignación histórica **cerrada**; si no, el último usuario queda en la nota del movimiento de importación.
- Las asignaciones históricas no tienen datos de firma; si se reimprime su carta, se capturan en ese momento.
- Cada equipo recibe un movimiento `importacion` con los datos originales que no tienen columna propia
  (usuario, comentario, ciudad, coincidencia).

## 6. Equipos fuera de contrato (D9)

La hoja tiene **22 filas** (no 40: el rango del Excel incluye filas vacías), todas de **monitores**:

| Grupo | Filas | Tratamiento |
|---|---|---|
| Ya están en el consolidado (`CNC55306DM` ×2, `CNC5360G3N`, `CNC322142Y`, `CNC55306D4`, `CNC322142B`, `CNC322142H`, `CNC55306LT`) | 8 | Gana el registro del consolidado; el comentario de esta hoja (p. ej. «recolección Renault Hermosillo 05/04/26») se agrega a sus notas |
| **Nuevos** | **14** | Se cargan **sin contrato y sin empresa** (aparecen como «Sin empresa» hasta que se asigne una) |

De los 14 nuevos:

| Estado inicial | Equipos | Origen |
|---|---|---|
| `asignado` | 1 | LG 24MR400-B con usuario (Ma. Rosio Calderon, DFAC TJ Vía Rápida) → asignación histórica `HIST-…` |
| `stock` | 4 | HP LV2011, Acer, BenQ y Pixo en «STOCK SISTEMAS SITE / CAJA008» |
| `pendiente` | 9 | 8 HP LV1911 sin ubicación (uno con nota de recolección) y el HP 24V G5 «en resguardo Tersa Llantas San José del Cabo» |

Incidencias de esta hoja: el monitor **Pixo no tiene serie** (`N/A`) → se le asigna `SINSERIE-0001`; la serie
`CN3221427` tiene 9 caracteres y parece incompleta (las demás son `CNC322142x`) → revisión. La columna PROD.
llena `numero_producto` en los 3 que la tienen.

**Total a migrar: 1,449 + 14 = 1,463 equipos.**

## 7. Proceso

```mermaid
flowchart LR
  X1[Consolidado v2] --> E
  X2[Original: CONTRATOS,<br/>PUESTO, fuera de contrato] --> E
  E["extraer.py<br/>(lee y normaliza)"] --> M["mapeos/*.csv<br/>(estados, ubicaciones,<br/>modelos, genéricos)"]
  M -- revisión del usuario --> E
  E --> S["salida/*.csv<br/>+ incidencias.csv<br/>+ resumen.md"]
  S --> ST[("schema staging<br/>en Supabase")]
  ST --> T["cargar.sql<br/>(transacción)"] --> P[("tablas finales")]
  P --> V["conciliación<br/>(conteos y muestreo)"]
```

1. `scripts/migracion/extraer.py` lee los Excel (solo lectura), aplica los mapeos y genera CSV limpios,
   `incidencias.csv` (cada fila que requiere decisión humana, con motivo) y `resumen.md` (conteos).
2. Los archivos `mapeos/*.csv` se pueden abrir en Excel; se revisan contigo y se vuelve a ejecutar.
3. Los CSV se cargan a un esquema `staging` y `cargar.sql` los transforma a las tablas finales en una sola
   transacción. En desarrollo se puede repetir desde cero las veces necesarias.
4. **Conciliación:** 1,463 equipos; conteos por estado, categoría y empresa iguales a las tablas de §3 y §6;
   muestreo manual de 20 series contra el Excel; cero valores de LogMeIn en la base.
5. **Carga final a producción** (Etapa 9): con el Excel congelado en su última versión, mismo proceso.

## 8. Lista de incidencias a revisar contigo (Etapa 4)

- 5 series `ICR…` (¿`1CR…`?) y la serie `CN3221427`.
- 18 equipos ASIGNADA sin usuario.
- 2 equipos NO LOCALIZADO con comentario de DONATIVO.
- 8 equipos con estatus vacío sin otra pista.
- 14 filas con coincidencia Tersa no única.
- 7 filas con descripción `2F3X8LT`.
- 14 equipos fuera de contrato sin empresa.
- Posibles homónimos al unificar colaboradores.

## 9. Resultado de la carga en desarrollo (2026-10-19)

Ejecutada con `scripts/migracion/` (ver su README) sobre «Tersa» (dev). `conciliar.py` devuelve **CONCILIADO**.

| Concepto | Resultado |
|---|---|
| Equipos | **1,463** (1,449 del consolidado + 14 fuera de contrato) |
| Por estado | asignado 547 · no localizado 503 · stock 293 · desactivado 78 · pendiente 37 · apartado 5 |
| Por categoría | laptop 579 · monitor 438 · desktop 437 · otro 9 |
| Por empresa | TRO 802 · TAU 294 · CRVH 249 · REVOR 76 · ROVAL 28 · sin empresa 14 |
| Estado físico | 1,446 sin revisar · 11 con detalles · 4 buen estado · 2 dañado (de los comentarios) |
| Colaboradores | 498: 383 personas y 115 genéricos ligados a su sucursal; 350 con puesto |
| Asignaciones históricas | 521: 437 activas y 84 cerradas (con su devolución histórica `DEV-<folio>`) |
| Catálogos | 5 empresas · 109 contratos usados · 93 ubicaciones (de 186 textos distintos) · subcategoría iPad/Tablet |
| LogMeIn | 0 valores en la base. 7 celdas de esa columna traían por error un comentario o un puesto que sí se cargan desde su propia columna |

Diferencias con §3:

- **Pendientes: 37 en vez de 35.** Dos equipos ASIGNADA tienen como usuario el texto «NO ASIGNADA». Por eso
  ASIGNADA sin usuario suma 20 y no 18.
- **Ningún comentario de puesto en las notas.** Cuando el comentario es el puesto del colaborador, se usa como
  puesto y no se copia a las notas.

### Incidencias para la sesión de revisión

Están en `scripts/migracion/salida/incidencias.csv`, con serie y fila del Excel. Ese archivo no se versiona.

| Incidencia | Casos | Decisión pendiente |
|---|---|---|
| Posible mismo colaborador | 23 | ¿Fusionar? Nombres contenidos uno en otro o casi iguales (un apellido de más, una letra distinta) |
| Asignada sin usuario | 20 | ¿A quién están asignadas? Hoy quedan como Pendiente |
| Modelo por identificar | 19 | Descripciones que son números de parte (2F3X8LT, 476T2LT, 3Y0Q4AA) |
| Coincidencia no única | 14 | Revisar contra el inventario físico |
| Fuera de contrato sin ubicación | 9 | Ubicación real de los monitores LV1911 y el 24V G5 |
| Estatus vacío | 8 | Estado real; hoy quedan como Pendiente |
| Serie dudosa | 6 | Las 5 `ICR…` (¿`1CR…`?) y `CN3221427` |
| Colaborador con nombre incompleto | 4 | Solo traen el nombre de pila: completar |
| Colaborador unificado | 3 | Variantes de escritura que ya se unieron; confirmar |
| No localizado con donativo | 2 | ¿Desactivar como donativo? |
| Sin serie | 1 | Monitor Pixo → `SINSERIE-0001` |

Las decisiones se aplican en `mapeos/*.csv` (o como reglas en `extraer.py`) y la carga se repite:
`reiniciar.sql` → `carga.sql` → `conciliar.py`.
