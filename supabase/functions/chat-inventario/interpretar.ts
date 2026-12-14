// Interpretación de una pregunta (docs/08-chatbot.md): qué se le dice a la IA y cómo se revisa lo que
// responde. Nada de lo que devuelve la IA se usa sin pasar por validarInterpretacion().
import {
  CAMPOS,
  CONSULTAS,
  DIAS_POR_VENCER,
  EJEMPLOS,
  REGLAS,
  type Campo,
  type Filtros,
  type Interpretacion,
  type NombreCampo,
  type NombreConsulta,
} from './catalogo.ts'
import { esFecha } from './periodos.ts'
import type { FalloProveedor, Proveedor } from './proveedor.ts'

const MAX_TEXTO = 80

const campos = Object.entries(CAMPOS) as [NombreCampo, Campo][]
const consultas = Object.entries(CONSULTAS) as [
  NombreConsulta,
  { descripcion: string; campos: readonly NombreCampo[] },
][]

// ── Lo que se envía ───────────────────────────────────────────────────────────────────────────────

function describirCampo([nombre, c]: [NombreCampo, Campo]): string {
  const base = `- ${nombre}: ${c.descripcion}`
  if (c.tipo !== 'lista' && c.tipo !== 'opcion') return base
  const valores = Object.entries(c.valores).map(([v, d]) => `  - ${v}: ${d}`)
  return [base, ...valores].join('\n')
}

/** Instrucciones fijas. No llevan datos del inventario ni nombres de los catálogos de la empresa. */
export const INSTRUCCIONES = [
  'Conviertes preguntas en español sobre un inventario de equipos de cómputo en una consulta con filtros.',
  'No respondes la pregunta: solo eliges la consulta y llenas sus campos en JSON.',
  '',
  '# Consultas',
  ...consultas.map(
    ([n, c]) =>
      `- ${n}: ${c.descripcion}${c.campos.length ? ` Campos: ${c.campos.join(', ')}.` : ' Sin campos.'}`,
  ),
  '',
  '# Campos',
  ...campos.map(describirCampo),
  '',
  '# Reglas',
  ...REGLAS.map((r) => `- ${r}`),
  '',
  '# Ejemplos',
  ...EJEMPLOS.map((e) => `${JSON.stringify(e.pregunta)} → ${JSON.stringify(e.respuesta)}`),
].join('\n')

function esquemaCampo(c: Campo): Record<string, unknown> {
  switch (c.tipo) {
    case 'lista':
      return { type: 'array', items: { type: 'string', enum: Object.keys(c.valores) } }
    case 'opcion':
      return { type: 'string', enum: Object.keys(c.valores) }
    case 'entero':
      return { type: 'integer', minimum: c.min, maximum: c.max }
    case 'si':
      return { type: 'boolean' }
    case 'fecha':
      return { type: 'string', format: 'date' }
    case 'texto':
      return { type: 'string' }
  }
}

/** Esquema JSON de la respuesta. Plano y con solo `consulta` obligatoria: respuestas cortas. */
export const ESQUEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    consulta: { type: 'string', enum: Object.keys(CONSULTAS) },
    ...Object.fromEntries(campos.map(([n, c]) => [n, esquemaCampo(c)])),
  },
  required: ['consulta'],
  additionalProperties: false,
}

/** Parte que cambia en cada pregunta. `anterior` es la consulta previa ya interpretada, nunca resultados. */
export function armarEntrada(pregunta: string, hoy: string, anterior?: Interpretacion): string {
  return [
    `Hoy es ${hoy}.`,
    `Consulta anterior: ${
      anterior ? JSON.stringify({ consulta: anterior.consulta, ...anterior.filtros }) : 'ninguna'
    }`,
    `Pregunta: ${JSON.stringify(pregunta.trim())}`,
  ].join('\n')
}

// ── Lo que se recibe ──────────────────────────────────────────────────────────────────────────────

export type Validacion =
  { ok: true; interpretacion: Interpretacion } | { ok: false; motivo: string }

const vacio = (v: unknown) =>
  v === undefined ||
  v === null ||
  v === false ||
  (typeof v === 'string' && (v.trim() === '' || v.trim().toLowerCase() === 'null')) ||
  (Array.isArray(v) && v.length === 0)

/** Valor limpio del campo, o undefined si no cumple con el catálogo. */
function leerCampo(c: Campo, v: unknown): unknown {
  switch (c.tipo) {
    case 'lista':
      return Array.isArray(v) &&
        v.every((x) => typeof x === 'string' && Object.hasOwn(c.valores, x))
        ? [...new Set(v)]
        : undefined
    case 'opcion':
      return typeof v === 'string' && Object.hasOwn(c.valores, v) ? v : undefined
    case 'entero':
      return typeof v === 'number' && Number.isInteger(v) && v >= c.min && v <= c.max
        ? v
        : undefined
    case 'si':
      return v === true ? true : undefined
    case 'fecha':
      return typeof v === 'string' && esFecha(v) ? v : undefined
    case 'texto':
      return typeof v === 'string' && v.trim().length <= MAX_TEXTO ? v.trim() : undefined
  }
}

/**
 * Revisa una interpretación, venga de la IA o de la página (consulta anterior, opción elegida). Un valor
 * desconocido o un filtro que no aplica a la consulta la invalida: ignorarlo daría una cifra que no es la que
 * se pidió.
 */
export function validarInterpretacion(dato: unknown): Validacion {
  if (typeof dato !== 'object' || dato === null || Array.isArray(dato))
    return { ok: false, motivo: 'no es un objeto' }
  const entrada = dato as Record<string, unknown>
  if (typeof entrada.consulta !== 'string' || !Object.hasOwn(CONSULTAS, entrada.consulta))
    return { ok: false, motivo: 'consulta desconocida' }

  let consulta = entrada.consulta as NombreConsulta
  // Las salidas sin consulta no llevan filtros; si la IA agregó alguno, sobra.
  if (CONSULTAS[consulta].campos.length === 0)
    return { ok: true, interpretacion: { consulta, filtros: {} } }

  const filtros: Record<string, unknown> = {}
  for (const [nombre, valor] of Object.entries(entrada)) {
    if (nombre === 'consulta' || vacio(valor)) continue
    if (!Object.hasOwn(CAMPOS, nombre)) return { ok: false, motivo: `campo desconocido: ${nombre}` }
    const limpio = leerCampo(CAMPOS[nombre as NombreCampo], valor)
    if (limpio === undefined) return { ok: false, motivo: `valor no válido en ${nombre}` }
    filtros[nombre] = limpio
  }

  // «Lista los equipos por empresa» es un conteo agrupado.
  if (consulta === 'listar_equipos' && filtros.agrupar_por) consulta = 'contar_equipos'

  const normalizados = normalizarFiltros(filtros as Filtros)
  const permitidos: readonly string[] = CONSULTAS[consulta].campos
  const ajeno = Object.keys(normalizados).find((n) => !permitidos.includes(n))
  if (ajeno) return { ok: false, motivo: `${ajeno} no aplica a ${consulta}` }

  const problema = incongruencia(consulta, normalizados)
  if (problema) return { ok: false, motivo: problema }
  return { ok: true, interpretacion: { consulta, filtros: normalizados } }
}

/** Quita redundancias para que una misma pregunta dé siempre los mismos filtros. */
function normalizarFiltros(original: Filtros): Filtros {
  const f = { ...original }
  // La subcategoría solo existe en «otro»: repetir la categoría sobra.
  if (f.subcategoria && f.categorias?.every((c) => c === 'otro')) delete f.categorias
  // Solo un equipo asignado puede estar asignado a una persona dada de baja.
  if (f.asignado_a_baja && f.estados?.every((e) => e === 'asignado')) delete f.estados

  if (f.dias_por_vencer && !f.situacion_contrato) f.situacion_contrato = 'por_vencer'
  if (f.situacion_contrato === 'por_vencer') f.dias_por_vencer ??= DIAS_POR_VENCER

  if (f.estado_nuevo) f.tipo_movimiento ??= 'cambio_estado'

  if (!f.periodo && (f.desde || f.hasta)) f.periodo = 'rango'
  if (!f.periodo && f.periodo_dias) f.periodo = 'ultimos_dias'
  // Un periodo con nombre manda sobre las fechas que la IA haya calculado por su cuenta.
  if (f.periodo !== 'rango') {
    delete f.desde
    delete f.hasta
  }
  if (f.periodo !== 'ultimos_dias') delete f.periodo_dias
  return f
}

/** Filtros válidos por separado que juntos no se pueden responder. */
function incongruencia(consulta: NombreConsulta, f: Filtros): string | null {
  if (consulta === 'entregas_devoluciones' && !f.tipo_entrega) return 'falta tipo_entrega'
  if (consulta === 'movimientos' && !f.tipo_movimiento) return 'falta tipo_movimiento'
  if (f.estado_nuevo && f.tipo_movimiento === 'alta') return 'un alta no cambia de estado'
  if (f.subcategoria && f.categorias) return 'la subcategoría solo existe en «otro»'
  if (f.empresa && f.sin_empresa) return 'empresa y sin_empresa se contradicen'
  if (f.dias_por_vencer && f.situacion_contrato !== 'por_vencer') return 'dias_por_vencer sobra'
  if (f.periodo === 'ultimos_dias' && !f.periodo_dias) return 'falta periodo_dias'
  if (f.periodo === 'rango' && !f.desde) return 'falta la fecha inicial'
  if (f.desde && f.hasta && f.desde > f.hasta) return 'las fechas están invertidas'
  return null
}

// ── Todo junto ────────────────────────────────────────────────────────────────────────────────────

export type Resultado =
  | { ok: true; interpretacion: Interpretacion; tokensEntrada: number; tokensSalida: number }
  | { ok: false; fallo: FalloProveedor; detalle: string }

/** Una pregunta, una llamada a la IA. */
export async function interpretar(
  proveedor: Proveedor,
  pregunta: string,
  hoy: string,
  anterior?: Interpretacion,
): Promise<Resultado> {
  const r = await proveedor({
    instrucciones: INSTRUCCIONES,
    entrada: armarEntrada(pregunta, hoy, anterior),
    esquema: ESQUEMA,
  })
  if (!r.ok) return r
  const v = validarInterpretacion(r.json)
  if (!v.ok) return { ok: false, fallo: 'respuesta_invalida', detalle: v.motivo }
  return {
    ok: true,
    interpretacion: v.interpretacion,
    tokensEntrada: r.tokensEntrada,
    tokensSalida: r.tokensSalida,
  }
}
