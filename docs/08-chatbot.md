# 08 — Chatbot de consultas

Un chat que responde preguntas sobre el inventario en español («¿cuántas laptops HP hay en Tijuana?»). Solo
consulta: no modifica nada.

**Estado:** en desarrollo. Está listo el intérprete de preguntas (etapa 1). Todavía no hay consultas a la base,
Edge Function ni pantalla, y no está en producción.

| Etapa | Qué entrega | Estado |
| --- | --- | --- |
| 1 | Intérprete de preguntas y medición de la IA | Código listo; falta medir con la llave de Gemini |
| 2 | Filtros de marca, ciudad y RAM en Inventario | Pendiente |
| 3 | Consultas en la base, registro de uso y límites | Pendiente |
| 4 | Edge Function `chat-inventario` | Pendiente |
| 5 | Pantalla, diseñada antes en el [doc 04](04-diseno-ui-ux.md) | Pendiente |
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

Las reglas 2, 3, 4 y 6 las aplican las consultas de la etapa 3; las demás ya están en el intérprete.

## 4. Privacidad

En el plan gratuito de Gemini, Google puede usar las preguntas para mejorar sus productos y pueden leerlas personas.
Sus términos piden no enviar información personal ni confidencial.

| Sale a Google | No sale |
| --- | --- |
| El texto de la pregunta | Resultados y datos del inventario |
| La consulta anterior ya interpretada, si la hay | Nombre, correo o sesión de quien pregunta |
| Las instrucciones fijas del catálogo | Listas de empresas, ubicaciones o colaboradores |

Para reducir el riesgo, la Edge Function (etapa 4) detectará nombres de colaboradores, correos, series y folios antes
de llamar a la IA y los mandará al buscador. No atrapa todo: un nombre suelto puede pasar, y por eso la pantalla
llevará un aviso.

**Antes del piloto** hace falta el visto bueno de la empresa para usar el plan gratuito.

## 5. Dónde está cada cosa

| Archivo | Para qué |
| --- | --- |
| `supabase/functions/chat-inventario/catalogo.ts` | **Fuente única:** consultas, filtros, sinónimos, reglas y ejemplos |
| `…/interpretar.ts` | Arma lo que se envía a la IA y valida lo que responde |
| `…/periodos.ts` | Convierte «la semana pasada» en fechas |
| `…/proveedor.ts` | Contrato con la IA. Para cambiar de proveedor se escribe otro adaptador |
| `…/gemini.ts` | Adaptador de Gemini |
| `scripts/chatbot/casos.ts` | Preguntas de prueba y lo que se debe entender |
| `scripts/chatbot/evaluar.ts` | Mide los aciertos contra la IA real |

## 6. Medir si entiende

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

**Meta para continuar a la siguiente etapa:** las 36 aprobadas y al menos 95 % de las variantes.

Las pruebas de `npm run check` no llaman a la IA ni necesitan llave.

## 7. Agregar una pregunta

1. Agrega el caso en `scripts/chatbot/casos.ts`, con dos variantes y lo que se debe entender, y cambia el total en
   `casos.test.ts`. Usa nombres y series inventados: el repositorio es público.
2. Corre `npm run chatbot:evaluar -- --caso N`. Si acierta, ya terminaste: no hay que cambiar nada más.
3. Si falla, depende de qué falte:

| Falta | Qué se cambia |
| --- | --- |
| Una palabra o forma de decirlo | La descripción del valor en `catalogo.ts` |
| Un filtro nuevo | El campo en `catalogo.ts` y su filtro en la base (etapa 3) |
| Un tipo de consulta nuevo | La consulta en `catalogo.ts`, una función en la base y su plantilla de respuesta |

4. Corre la evaluación completa: un cambio en las instrucciones puede afectar a las demás preguntas.
