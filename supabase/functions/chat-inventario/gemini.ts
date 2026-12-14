// Adaptador de la API de Gemini (Interactions API). Documentación: https://ai.google.dev/gemini-api/docs
import type { FalloProveedor, Proveedor, RespuestaProveedor } from './proveedor.ts'

const URL_API = 'https://generativelanguage.googleapis.com/v1beta/interactions'
export const MODELO = 'gemini-3.5-flash-lite'

type Opciones = {
  llave: string
  modelo?: string
  /** Espera máxima de cada intento, en milisegundos. */
  espera?: number
  /** Para las pruebas. */
  pedir?: typeof fetch
}

type Cuerpo = {
  status?: string
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[]
  usage?: {
    total_input_tokens?: number
    total_output_tokens?: number
    total_thought_tokens?: number
  }
  error?: { code?: string | number; message?: string }
}

const fallar = (fallo: FalloProveedor, detalle: string): RespuestaProveedor => ({
  ok: false,
  fallo,
  detalle,
})

/** El nivel más bajo que acepta cada modelo: elegir una consulta no necesita razonamiento largo. */
const nivelPensamiento = (modelo: string) => (/^gemini-(3\.8|4)/.test(modelo) ? 'low' : 'minimal')

function clasificarError(estado: number, cuerpo: Cuerpo | null): RespuestaProveedor {
  const codigo = String(cuerpo?.error?.code ?? '')
  // Solo el código: el mensaje podría repetir parte de la petición y esto termina en un registro.
  const detalle = `HTTP ${estado}${codigo ? ` ${codigo}` : ''}`
  if (estado === 429)
    return fallar(codigo === 'quota_exceeded' ? 'limite_dia' : 'limite_minuto', detalle)
  return fallar(estado >= 500 ? 'caido' : 'configuracion', detalle)
}

function leerRespuesta(cuerpo: Cuerpo | null): RespuestaProveedor {
  if (cuerpo?.status !== 'completed')
    return fallar('respuesta_invalida', `estado ${cuerpo?.status ?? 'desconocido'}`)
  const texto = (cuerpo.steps ?? [])
    .filter((s) => s.type === 'model_output')
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('')
  try {
    return {
      ok: true,
      json: JSON.parse(texto),
      tokensEntrada: cuerpo.usage?.total_input_tokens ?? 0,
      tokensSalida:
        (cuerpo.usage?.total_output_tokens ?? 0) + (cuerpo.usage?.total_thought_tokens ?? 0),
    }
  } catch {
    return fallar('respuesta_invalida', 'no es JSON')
  }
}

export function crearGemini({
  llave,
  modelo = MODELO,
  espera = 10_000,
  pedir = fetch,
}: Opciones): Proveedor {
  return async (p) => {
    const cuerpo = JSON.stringify({
      model: modelo,
      system_instruction: p.instrucciones,
      input: p.entrada,
      // Google no guarda la interacción para consultarla después.
      store: false,
      generation_config: { thinking_level: nivelPensamiento(modelo) },
      response_format: { type: 'text', mime_type: 'application/json', schema: p.esquema },
    })

    const intentar = async (): Promise<RespuestaProveedor> => {
      try {
        const r = await pedir(URL_API, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': llave,
            // La misma revisión que usan los ejemplos de la documentación.
            'Api-Revision': '2026-05-20',
          },
          body: cuerpo,
          signal: AbortSignal.timeout(espera),
        })
        const json = (await r.json().catch(() => null)) as Cuerpo | null
        return r.ok ? leerRespuesta(json) : clasificarError(r.status, json)
      } catch (e) {
        return fallar('caido', e instanceof Error ? e.name : 'sin respuesta')
      }
    }

    const primero = await intentar()
    // Un solo reintento y solo si el servicio falló rápido: repetir un límite gastaría más cuota y repetir
    // una espera agotada duplicaría lo que aguarda el usuario.
    if (primero.ok || primero.fallo !== 'caido' || primero.detalle === 'TimeoutError')
      return primero
    return intentar()
  }
}
