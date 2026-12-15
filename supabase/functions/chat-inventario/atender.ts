// Flujo de una pregunta (docs/08-chatbot.md §1), sin dependencias de Deno: index.ts le pasa la base, la IA y el
// reloj, y las pruebas pasan unos simulados.
import { CONSULTAS, type Interpretacion } from './catalogo.ts'
import { interpretar, validarInterpretacion } from './interpretar.ts'
import { calcularPeriodo } from './periodos.ts'
import { detectarDatosPersonales, prepararNombres } from './privacidad.ts'
import type { FalloProveedor, Proveedor } from './proveedor.ts'
import { resolver, type Catalogos } from './resolver.ts'
import {
  RESPUESTA_SIN_CONSULTA,
  respuestaContratos,
  respuestaEntregas,
  respuestaEquipos,
  respuestaMovimientos,
  respuestaOpciones,
  respuestaSinCoincidencia,
  type Respuesta,
} from './respuestas.ts'

export const MAX_PREGUNTA = 300
const FILAS = 10

export type ResultadoUso =
  | 'respondida'
  | 'con_opciones'
  | 'sin_consulta'
  | 'no_entendida'
  | 'limite_minuto'
  | 'limite_dia'
  | 'caido'
  | 'configuracion'
  | 'error'

export type Dependencias = {
  proveedor: Proveedor
  hoy: string
  catalogos: () => Promise<Catalogos>
  colaboradores: () => Promise<string[]>
  /** Llama a una función chat_* de la base con la sesión de quien pregunta. */
  consultar: (funcion: string, args: Record<string, unknown>) => Promise<unknown>
  iniciar: () => Promise<{ id: number } | { limite: 'usuario' | 'global' }>
  finalizar: (
    id: number,
    resultado: ResultadoUso,
    datos?: {
      consulta?: string
      tokensEntrada?: number
      tokensSalida?: number
      milisegundos?: number
    },
  ) => Promise<void>
  ahora: () => number
}

export type Solicitud =
  { pregunta: string; anterior?: Interpretacion } | { interpretacion: Interpretacion }

export type Salida = { estado: number; cuerpo: Respuesta | { error: string } }

/** La página guarda `{consulta, filtros}`; la validación recibe los filtros al mismo nivel, como los da la IA. */
function revisar(dato: unknown) {
  const d = (dato ?? {}) as { consulta?: unknown; filtros?: unknown }
  if (typeof d.filtros !== 'object' || d.filtros === null || Array.isArray(d.filtros))
    return validarInterpretacion(null)
  return validarInterpretacion({ ...d.filtros, consulta: d.consulta })
}

/** Valida el cuerpo: una pregunta (con su consulta anterior) o una opción elegida, que no pasa por la IA. */
export function leerSolicitud(cuerpo: unknown): Solicitud | { error: string } {
  const c = (cuerpo ?? {}) as Record<string, unknown>
  if (c.interpretacion !== undefined) {
    const v = revisar(c.interpretacion)
    return v.ok
      ? { interpretacion: v.interpretacion }
      : { error: 'La consulta elegida no es válida.' }
  }
  const pregunta = typeof c.pregunta === 'string' ? c.pregunta.trim() : ''
  if (!pregunta) return { error: 'Escribe una pregunta.' }
  if (pregunta.length > MAX_PREGUNTA)
    return { error: `La pregunta debe tener hasta ${MAX_PREGUNTA} caracteres.` }
  if (c.anterior === undefined || c.anterior === null) return { pregunta }
  const v = revisar(c.anterior)
  // Una consulta anterior dañada no impide preguntar: solo se pierde el seguimiento.
  return v.ok ? { pregunta, anterior: v.interpretacion } : { pregunta }
}

const MENSAJE_FALLO: Record<Exclude<FalloProveedor, 'respuesta_invalida'>, string> = {
  limite_minuto: 'Hay muchas preguntas al mismo tiempo. Espera un minuto y vuelve a intentarlo.',
  limite_dia: 'Se acabaron las preguntas de hoy. El asistente vuelve a estar disponible mañana.',
  caido: 'El servicio de IA no respondió. Inténtalo de nuevo en unos minutos.',
  configuracion: 'El asistente no está bien configurado. Avisa al administrador del sistema.',
}

const aviso = (texto: string, reportable = false): Salida => ({
  estado: 200,
  cuerpo: { tipo: 'aviso', texto, reportable },
})

/** Consulta la base y arma la respuesta. No llama a la IA. */
export async function ejecutar(
  interpretacion: Interpretacion,
  d: Pick<Dependencias, 'catalogos' | 'consultar' | 'hoy'>,
): Promise<{ respuesta: Respuesta; resultado: ResultadoUso }> {
  const { consulta } = interpretacion
  if (CONSULTAS[consulta].campos.length === 0) {
    const r = RESPUESTA_SIN_CONSULTA[consulta as keyof typeof RESPUESTA_SIN_CONSULTA]
    return {
      respuesta: r,
      resultado: consulta === 'no_entendida' ? 'no_entendida' : 'sin_consulta',
    }
  }

  const resolucion = resolver(interpretacion, await d.catalogos())
  if (resolucion.tipo === 'opciones')
    return {
      respuesta: respuestaOpciones(resolucion.campo, resolucion.buscado, resolucion.opciones),
      resultado: 'con_opciones',
    }
  if (resolucion.tipo === 'sin_coincidencia')
    return {
      respuesta: respuestaSinCoincidencia(
        resolucion.campo,
        resolucion.buscado,
        resolucion.sugerencias,
      ),
      resultado: 'respondida',
    }

  const i = resolucion.interpretacion
  const f = i.filtros
  const base: Record<string, string> = { ...resolucion.base }
  const rango = calcularPeriodo(f, d.hoy)
  const comun = { interpretacion: i, resueltos: resolucion.resueltos, base, rango }
  // La base solo recibe lo que tiene valor: un filtro vacío lo rechazaría como desconocido.
  const definidos = (o: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

  switch (i.consulta) {
    case 'contar_equipos':
    case 'listar_equipos': {
      const filtros = definidos({
        ...base,
        categorias: f.categorias,
        estados: f.estados,
        condiciones: f.condiciones,
        sin_empresa: f.sin_empresa,
        situacion_contrato: f.situacion_contrato,
        dias_por_vencer: f.dias_por_vencer,
        ram_min: f.ram_min,
        dias_en_estado: f.dias_en_estado,
        asignado_a_baja: f.asignado_a_baja,
        historico: f.historico,
      })
      const r = await d.consultar('chat_equipos', {
        p_filtros: filtros,
        p_agrupar: f.agrupar_por ?? null,
        p_limite: i.consulta === 'listar_equipos' || f.agrupar_por ? FILAS : 0,
      })
      return { respuesta: respuestaEquipos(comun, r as never), resultado: 'respondida' }
    }
    case 'contratos': {
      const r = await d.consultar('chat_contratos', {
        p_filtros: definidos({
          empresa_id: base.empresa_id,
          contrato_id: base.contrato_id,
          situacion_contrato: f.situacion_contrato,
          dias_por_vencer: f.dias_por_vencer,
        }),
        p_limite: FILAS,
      })
      return { respuesta: respuestaContratos(comun, r as never), resultado: 'respondida' }
    }
    case 'entregas_devoluciones': {
      const r = await d.consultar('chat_entregas', {
        p_tipo: f.tipo_entrega,
        p_desde: rango?.desde ?? null,
        p_hasta: rango?.hasta ?? null,
        p_limite: FILAS,
      })
      return { respuesta: respuestaEntregas(comun, r as never), resultado: 'respondida' }
    }
    case 'movimientos': {
      const r = await d.consultar('chat_movimientos', {
        p_filtros: definidos({
          tipo_movimiento: f.tipo_movimiento,
          estado_nuevo: f.estado_nuevo,
          desde: rango?.desde,
          hasta: rango?.hasta,
        }),
        p_limite: FILAS,
      })
      return { respuesta: respuestaMovimientos(comun, r as never), resultado: 'respondida' }
    }
  }
  throw new Error(`Consulta sin respuesta: ${i.consulta}`)
}

/** Atiende una solicitud ya validada. */
export async function atender(s: Solicitud, d: Dependencias): Promise<Salida> {
  // Una opción elegida ya trae la consulta: no gasta cuota ni sale a la IA.
  if ('interpretacion' in s) {
    const { respuesta } = await ejecutar(s.interpretacion, d)
    return { estado: 200, cuerpo: respuesta }
  }

  // Lo que parece una persona, una serie o un folio va al buscador antes de llegar a la IA.
  const cat = await d.catalogos()
  const nombres = prepararNombres(await d.colaboradores(), [
    ...cat.ubicaciones.flatMap((u) => [u.nombre, u.ciudad ?? '', u.estado ?? '']),
    ...cat.empresas.map((e) => e.razon_social),
    ...cat.marcas,
  ])
  const personal = detectarDatosPersonales(s.pregunta, nombres)
  if (personal)
    return {
      estado: 200,
      cuerpo: {
        tipo: 'buscador',
        texto:
          personal.motivo === 'telefono'
            ? 'No escribas teléfonos en el asistente. Para buscar a una persona usa el buscador del sistema.'
            : 'Parece que buscas una persona, una serie o un folio. Eso lo encuentra el buscador del sistema, sin enviarlo a la IA.',
        buscar: personal.buscar,
      },
    }

  const turno = await d.iniciar()
  if ('limite' in turno)
    return aviso(
      turno.limite === 'usuario'
        ? 'Llegaste al límite de preguntas de hoy. Mañana puedes seguir preguntando.'
        : MENSAJE_FALLO.limite_dia,
    )

  const inicio = d.ahora()
  try {
    const r = await interpretar(d.proveedor, s.pregunta, d.hoy, s.anterior)
    const tiempo = () => d.ahora() - inicio
    if (!r.ok) {
      if (r.fallo === 'respuesta_invalida') {
        await d.finalizar(turno.id, 'no_entendida', { milisegundos: tiempo() })
        return { estado: 200, cuerpo: RESPUESTA_SIN_CONSULTA.no_entendida }
      }
      await d.finalizar(turno.id, r.fallo, { milisegundos: tiempo() })
      return aviso(MENSAJE_FALLO[r.fallo])
    }
    const { respuesta, resultado } = await ejecutar(r.interpretacion, d)
    await d.finalizar(turno.id, resultado, {
      consulta: r.interpretacion.consulta,
      tokensEntrada: r.tokensEntrada,
      tokensSalida: r.tokensSalida,
      milisegundos: tiempo(),
    })
    return { estado: 200, cuerpo: respuesta }
  } catch (e) {
    await d.finalizar(turno.id, 'error', { milisegundos: d.ahora() - inicio }).catch(() => {})
    throw e
  }
}
