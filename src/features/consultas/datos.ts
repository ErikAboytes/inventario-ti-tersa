import { mensajeDeError, mensajeDeFuncion } from '@/lib/errores'
import { supabase } from '@/lib/supabase'
import type { Json } from '@/types/database'
// Solo tipos: el contrato vive en la Edge Function y así la página no puede desfasarse de él.
import type { Interpretacion } from '../../../supabase/functions/chat-inventario/catalogo.ts'
import type { Respuesta } from '../../../supabase/functions/chat-inventario/respuestas.ts'

export type { Interpretacion, Respuesta }
export type RespuestaConsulta = Extract<Respuesta, { tipo: 'respuesta' }>

/** Lo que acepta la función chat-inventario (docs/08-chatbot.md § 6). */
export type Solicitud =
  { pregunta: string; anterior?: Interpretacion } | { interpretacion: Interpretacion }

export const MAX_PREGUNTA = 300

/** Falla al preguntar. `sinRespuesta`: no hubo respuesta del servidor (red o espera agotada). */
export class ErrorConsulta extends Error {
  estado?: number
  sinRespuesta: boolean
  constructor(mensaje: string, d: { estado?: number; sinRespuesta?: boolean } = {}) {
    super(mensaje)
    this.name = 'ErrorConsulta'
    this.estado = d.estado
    this.sinRespuesta = d.sinRespuesta ?? false
  }
}

export async function consultar(solicitud: Solicitud, signal: AbortSignal): Promise<Respuesta> {
  const { data, error } = await supabase.functions.invoke<Respuesta>('chat-inventario', {
    body: solicitud,
    signal,
  })
  if (error) {
    const estado = (error as { context?: { status?: unknown } }).context?.status
    if (typeof estado === 'number')
      throw new ErrorConsulta(await mensajeDeFuncion(error), { estado })
    throw new ErrorConsulta('No se pudo conectar. Revisa tu conexión.', { sinRespuesta: true })
  }
  if (!data || typeof data !== 'object' || !('tipo' in data))
    throw new ErrorConsulta(mensajeDeError(null))
  return data
}

/** Guarda la pregunta reportada. Es el único momento en que su texto se guarda. */
export async function reportar(pregunta: string, interpretacion?: Interpretacion) {
  const { error } = await supabase
    .from('chat_reportes')
    .insert({ pregunta, interpretacion: (interpretacion as Json | undefined) ?? null })
  if (error) throw error
}
