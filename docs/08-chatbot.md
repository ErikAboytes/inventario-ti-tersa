# 08 — Chatbot de consultas

Un chat que responde preguntas sobre el inventario en español («¿cuántas laptops HP hay en Tijuana?»). Solo
consulta: no modifica nada.

**Estado:** en desarrollo. Están el intérprete de preguntas, los filtros de Inventario, las consultas en la base y la
Edge Function y el panel desplegable, que solo aparece donde se activa. No está en producción.

| Etapa | Qué entrega | Estado |
| --- | --- | --- |
| 1 | Intérprete de preguntas y medición de la IA | Listo |
| 2 | Filtros de marca, ciudad y RAM en Inventario | Listo |
| 3 | Consultas en la base, registro de uso y límites | Código listo; la migración se aplica por entorno |
| 4 | Edge Function `chat-inventario` | Instalada en desarrollo el 15/12/2026; producción pendiente ([§ 6](#6-edge-function)) |
| 5 | Asistente desplegable desde cualquier pantalla ([doc 04](04-diseno-ui-ux.md#p-32--asistente-de-consultas-chatbot), P-32) | Código listo; se enciende con `VITE_CHAT_ACTIVO=si` ([§ 6](#panel-del-asistente)) |
| 6 | Piloto en desarrollo con Administradores | Pendiente |

## 1. Cómo funciona

La IA **interpreta la pregunta y nada más**. Devuelve qué consulta hacer y con qué filtros; el sistema consulta la
base y redacta la respuesta con plantillas.

```text
«¿cuántas laptops HP hay en tj?»
   → IA:      {"consulta":"contar_equipos","categorias":["laptop"],"marca":"HP","lugar":"Tijuana"}
   → Sistema: valida, consulta con los permisos del usuario y responde con la cifra y los filtros que entendió
```

- La IA no tiene acceso a la base y nunca recibe los resultados.
- Lo que responde se valida contra el catálogo. Un valor desconocido o un filtro que no aplica invalida la
  respuesta: es mejor decir «no entendí» que dar una cifra equivocada.
- Las fechas relativas las calcula el sistema con el día de Tijuana.

Si después se decide que la IA también redacte la respuesta (opción B), los resultados sí saldrían al proveedor y
habría que revisar la sección 4.

## 2. Qué se puede preguntar

| Grupo | Ejemplos |
| --- | --- |
| Conteos | Cuántos equipos hay, por estado, marca, empresa, ubicación o ciudad |
| Disponibilidad | Equipos en stock por ciudad, tipo, RAM o condición; apartados |
| Atención | Mucho tiempo en mantenimiento, no localizados, dañados, asignados a personas dadas de baja, sin empresa |
| Contratos | Por vencer, vencidos, sin fecha; equipos por contrato |
| Entregas y movimientos | Entregas, devoluciones, altas y cambios de estado por periodo |
| Seguimiento | «¿y las HP?» después de otra pregunta |

Las 36 preguntas aprobadas, con sus variantes, están en
[`scripts/chatbot/casos.ts`](../scripts/chatbot/casos.ts).

Lo que no se responde con una consulta tiene su propia salida: personas, series y folios van al **buscador** del
sistema; pedir un cambio, un dato que no se guarda (costo, garantía) u otro tema recibe una explicación.

## 3. Reglas de interpretación

1. «Compus» o «computadoras» son laptops y desktops, sin monitores.
2. «En Tijuana» es dónde está el equipo, no dónde trabaja la persona.
3. Las entregas por fecha no cuentan las importadas del Excel sin fecha real.
4. Si faltan datos para responder completo (equipos sin RAM, condición o ubicación), la respuesta lo avisa.
5. «Disponible» es solo el estado En stock.
6. Los totales no incluyen los desactivados, salvo que se pidan.
7. «Por vencer» sin plazo son 90 días, como en el panel.

Las reglas 2, 3, 4 y 6 las aplican las consultas en la base; las demás, el intérprete.

## 4. Privacidad

En el plan gratuito de Gemini, Google puede usar las preguntas para mejorar sus productos y pueden leerlas personas.
Sus términos piden no enviar información personal ni confidencial.

| Sale a Google | No sale |
| --- | --- |
| El texto de la pregunta | Resultados y datos del inventario |
| La consulta anterior ya interpretada, si la hay | Nombre, correo o sesión de quien pregunta |
| Las instrucciones fijas del catálogo | Listas de empresas, ubicaciones o colaboradores |

Para reducir el riesgo, la Edge Function revisa la pregunta antes de llamar a la IA. Si trae un correo, un teléfono,
un folio (`CC-26-0001`), algo con forma de serie (letras y números juntos, 6 o más) o dos palabras seguidas del nombre
de un colaborador registrado, no la envía: responde que eso lo encuentra el **buscador** del sistema. Los pares que
también forman el nombre de una ubicación, empresa o marca no cuentan («Plaza López Mateos» no es una persona).

No atrapa todo: un nombre o un apellido sueltos no se distinguen de cualquier otra palabra y pueden pasar. Por eso
el panel lleva un aviso fijo que lo dice.

**Antes del piloto** hace falta el visto bueno de la empresa para usar el plan gratuito.

## 5. Dónde está cada cosa

| Archivo | Para qué |
| --- | --- |
| `supabase/functions/chat-inventario/catalogo.ts` | **Fuente única:** consultas, filtros, sinónimos, reglas y ejemplos |
| `…/interpretar.ts` | Arma lo que se envía a la IA y valida lo que responde |
| `…/periodos.ts` | Convierte «la semana pasada» en fechas |
| `…/proveedor.ts` | Contrato con la IA. Para cambiar de proveedor se escribe otro adaptador |
| `…/gemini.ts` | Adaptador de Gemini |
| `…/index.ts` | La Edge Function: sesión, rol, configuración y conexión con la base |
| `…/atender.ts` | El flujo de una pregunta, de principio a fin |
| `…/privacidad.ts` | Lo que no se envía a la IA |
| `…/resolver.ts` | Relaciona «Tijuana» o «HP» con los catálogos; ofrece opciones si hay varias |
| `…/respuestas.ts` | Plantillas: texto, filtros entendidos, tabla, avisos y enlace a Inventario |
| `src/features/consultas/` | El panel: `Asistente.tsx` es el botón flotante, `PanelAsistente.tsx` la conversación y `registro.ts` lo que se conserva al cambiar de pantalla |
| `e2e/consultas.spec.ts` | Pruebas del panel con la función simulada; no gastan cuota |
| `supabase/functions/_shared/origenes.ts` | Orígenes y CORS, compartidos con `admin-usuarios` |
| `supabase/migrations/20261215120000_chatbot_consultas.sql` | Consultas, límite diario, uso y reportes |
| `supabase/tests/chatbot.sql` | Pruebas de lo anterior |
| `scripts/chatbot/casos.ts` | Preguntas de prueba y lo que se debe entender |
| `scripts/chatbot/evaluar.ts` | Mide los aciertos contra la IA real |

### Consultas en la base

Reciben los filtros en un `jsonb` con los catálogos ya resueltos (id, no texto) y **rechazan** una clave que no
conocen. Corren con los permisos de quien pregunta.

| Función | Responde |
| --- | --- |
| `chat_equipos(filtros, agrupar, limite)` | Conteos, grupos y listas de equipos |
| `chat_contratos(filtros, limite)` | Contratos por vencer, vencidos o sin fecha |
| `chat_entregas(tipo, desde, hasta, limite)` | Entregas o devoluciones de un periodo |
| `chat_movimientos(filtros, limite)` | Altas y cambios de estado de un periodo |

Todas devuelven `total` y `sin_dato`: cuántos registros quedaron fuera porque les falta el dato por el que se
preguntó. Con eso se arma el aviso de la regla 4.

| `sin_dato` | Significa |
| --- | --- |
| `ram`, `condicion`, `ubicacion` | Equipos que cumplen lo demás, pero no tienen ese dato |
| `antiguedad` | Equipos con el estado importado del Excel: no se sabe desde cuándo lo tienen |
| `vencimiento` | Contratos sin fecha de vencimiento |
| `fecha` | Entregas importadas sin fecha real, de todo el sistema |
| `importados` | Equipos cargados del Excel en ese periodo, que no cuentan como altas |

### Uso y reportes

- `chat_uso` guarda una fila por pregunta enviada a la IA: quién, cuándo, qué consulta eligió, cómo terminó, tokens y
  tiempo. **No guarda el texto.** La leen los Administradores.
- `chat_iniciar` aparta la pregunta de la cuota del día (por usuario y global) y `chat_finalizar` la cierra. Solo las
  llama la Edge Function.
- `chat_reportes` guarda el texto de una pregunta **solo si el usuario la reporta**. La leen y borran los
  Administradores.

## 6. Edge Function

`POST /functions/v1/chat-inventario` con la sesión del usuario. Recibe una de dos cosas:

| Cuerpo | Qué hace |
| --- | --- |
| `{"pregunta": "…", "anterior": {consulta, filtros}}` | Interpreta con la IA. `anterior` es opcional: la consulta de la respuesta previa, para el seguimiento |
| `{"interpretacion": {consulta, filtros}}` | Una opción elegida. **No llama a la IA ni gasta cuota** |

Las dos se validan contra el catálogo: la página no puede pedir una consulta que la IA no podría devolver.

Responde un objeto con `tipo`:

| `tipo` | Lleva |
| --- | --- |
| `respuesta` | `texto`, `filtros` entendidos, `avisos`, `tabla` opcional, `enlace` opcional a Inventario e `interpretacion` para la siguiente pregunta |
| `opciones` | `texto` y `opciones` (`texto` + `interpretacion`) cuando un lugar, marca o empresa coincide con varios |
| `buscador` | `texto` y `buscar`: la pregunta trae datos personales y se resuelve en el buscador |
| `aviso` | `texto` y `reportable`: fuera de tema, pedir un cambio, no entendida, límite o falla de la IA |

Los errores (sin sesión, sin permiso, pregunta vacía o de más de 300 caracteres, asistente apagado) llegan como
`{"error": "…"}` con su código HTTP, igual que en `admin-usuarios`.

El enlace **Ver en Inventario** solo aparece si la lista de Inventario muestra exactamente lo mismo; por ejemplo, no
con varias condiciones, por estado de la República o con plazos de contrato distintos a 90 días.

**Permisos.** Las consultas usan la sesión de quien pregunta, así que el RLS aplica igual que en la página. La llave
de servicio solo se usa para comprobar el perfil y para `chat_iniciar` / `chat_finalizar`. Durante el piloto solo
responde a Administradores.

### Configuración

| Variable | Para qué | Si no está |
| --- | --- | --- |
| `GEMINI_API_KEY` | Llave de Gemini (secreto) | El asistente queda apagado |
| `CHAT_ACTIVO` | Interruptor: `si` lo enciende | **Apagado** |
| `CHAT_SOLO_ADMIN` | `no` lo abre a los Lectores | Solo Administradores |
| `CHAT_MODELO` | Modelo de Gemini | `gemini-3.5-flash-lite` |
| `CHAT_LIMITE_USUARIO` | Preguntas por persona al día | 50 |
| `CHAT_LIMITE_GLOBAL` | Preguntas de todos al día | 400 (el plan gratuito permite 500) |
| `ORIGENES_PERMITIDOS` | Sitios que pueden usarla, como en `admin-usuarios` | Cualquiera |

El día se cuenta con la hora de Tijuana. Las preguntas que van al buscador y las opciones elegidas no cuentan.

### Panel del asistente

Botón flotante y panel lateral en todas las pantallas con menú (código en `src/features/consultas/`). Tiene su propio
interruptor, que se lee **al construir el sitio**:

| Variable | Dónde | Efecto |
| --- | --- | --- |
| `VITE_CHAT_ACTIVO=si` | Netlify (desarrollo) o `.env.local` | Muestra el botón del asistente a los Administradores |
| `PUBLICAR_CHAT_ACTIVO=si` | Al ejecutar `despliegue/publicar.sh` (producción) | Lo mismo en producción. Sin ella se publica apagado, aunque `.env.local` diga otra cosa |

Sin la variable, el asistente no aparece. En Netlify hay que volver a desplegar después de cambiarla. Es
independiente de `CHAT_ACTIVO`: si el panel está encendido y la función apagada, el panel lo avisa y deshabilita
el campo.

Las preguntas y respuestas viven en la memoria del navegador: se borran al recargar o cerrar sesión.

### Instalar en desarrollo (Supabase «Tersa»)

La llave la guarda Erik como secreto del proyecto; nunca se pega en el chat ni en el repositorio:

```powershell
npx supabase secrets set --project-ref xjjadzzjhbiezvjjgsst GEMINI_API_KEY=<llave> CHAT_ACTIVO=si
npx supabase functions deploy chat-inventario --project-ref xjjadzzjhbiezvjjgsst
```

Para apagarlo sin borrar nada: `npx supabase secrets set --project-ref xjjadzzjhbiezvjjgsst CHAT_ACTIVO=no`.

En producción todavía no se instala; cuando se decida, los pasos están en el
[doc 07 § 2.2](07-operacion.md#22-edge-functions).

### Probar en local

Con Docker y una copia desechable del proyecto (no con el `supabase/` del repositorio, para no mezclar datos):
`npx supabase start`, datos inventados y
`npx supabase functions serve chat-inventario --env-file <archivo con GEMINI_API_KEY y CHAT_ACTIVO=si>`.

## 7. Medir si entiende

Necesita una llave de Gemini, creada en [AI Studio](https://aistudio.google.com/api-keys) en un proyecto **sin
facturación**. Copia `supabase/functions/.env.example` como `supabase/functions/.env` y pégala ahí; git ignora ese
archivo.

```powershell
npm run chatbot:evaluar -- --base
npm run chatbot:evaluar
npm run chatbot:evaluar -- --grupo contratos
npm run chatbot:evaluar -- --caso 9
```

Cada pregunta gasta una solicitud: 36 con `--base` y 108 la evaluación completa. Los límites del proyecto se ven en
[AI Studio](https://aistudio.google.com/rate-limit). Con `--por-minuto` se ajusta el ritmo (10 si no se indica) y con
`--modelo` se compara otro modelo.

**Meta:** las 36 aprobadas y al menos 95 % de las variantes.

**Última medición** (14 dic 2026, `gemini-3.5-flash-lite`): 36 de 36 aprobadas y 71 de 72 variantes (98.6 %), con 1.4 s
de mediana y 9.3 s de máximo. El plan gratuito del proyecto permite 15 solicitudes por minuto y 500 por día.

Las pruebas de `npm run check` no llaman a la IA ni necesitan llave.

## 8. Agregar una pregunta

1. Agrega el caso en `scripts/chatbot/casos.ts`, con dos variantes y lo que se debe entender, y cambia el total en
   `casos.test.ts`. Usa nombres y series inventados: el repositorio es público.
2. Corre `npm run chatbot:evaluar -- --caso N`. Si acierta, ya terminaste: no hay que cambiar nada más.
3. Si falla, depende de qué falte:

| Falta | Qué se cambia |
| --- | --- |
| Una palabra o forma de decirlo | La descripción del valor en `catalogo.ts` |
| Un filtro nuevo | El campo en `catalogo.ts` y su filtro en la consulta de la base, con una migración |
| Un tipo de consulta nuevo | La consulta en `catalogo.ts`, una función en la base y su plantilla de respuesta |

4. Corre la evaluación completa: un cambio en las instrucciones puede afectar a las demás preguntas.
