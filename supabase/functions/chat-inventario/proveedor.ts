// Contrato con el proveedor de IA. El resto del chatbot solo conoce estos tipos: para cambiar de IA se escribe
// otro archivo como gemini.ts que los cumpla.

export type Peticion = {
  instrucciones: string
  entrada: string
  /** JSON Schema que debe cumplir la respuesta. */
  esquema: Record<string, unknown>
}

/**
 * - `limite_minuto`: demasiadas preguntas seguidas; se puede reintentar en un momento.
 * - `limite_dia`: se acabó la cuota de hoy.
 * - `caido`: sin red, sin respuesta a tiempo o error del servicio.
 * - `configuracion`: llave, modelo o petición rechazados; reintentar no sirve.
 * - `respuesta_invalida`: respondió algo que no se puede usar.
 */
export type FalloProveedor =
  'limite_minuto' | 'limite_dia' | 'caido' | 'configuracion' | 'respuesta_invalida'

export type RespuestaProveedor =
  | { ok: true; json: unknown; tokensEntrada: number; tokensSalida: number }
  | { ok: false; fallo: FalloProveedor; detalle: string }

/** Nunca lanza: cualquier problema llega como `ok: false`. `detalle` es para el registro, no para el usuario. */
export type Proveedor = (p: Peticion) => Promise<RespuestaProveedor>
