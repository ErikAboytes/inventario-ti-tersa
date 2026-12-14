import { describe, expect, it, vi } from 'vitest'
import { crearGemini } from './gemini.ts'

const PETICION = { instrucciones: 'reglas', entrada: 'pregunta', esquema: { type: 'object' } }

const json =
  (cuerpo: unknown, status = 200) =>
  () =>
    Promise.resolve(Response.json(cuerpo, { status }))
const error = (status: number, code: string) =>
  json({ error: { code, message: 'texto que no debe registrarse' } }, status)

const completa = (text: string) =>
  json({
    status: 'completed',
    steps: [
      { type: 'thought', content: [{ type: 'text', text: 'pienso' }] },
      { type: 'model_output', content: [{ type: 'text', text }] },
    ],
    usage: { total_input_tokens: 900, total_output_tokens: 20, total_thought_tokens: 5 },
  })

function probar(...respuestas: (() => Promise<Response>)[]) {
  const pedir = vi.fn<typeof fetch>()
  for (const r of respuestas) pedir.mockImplementationOnce(r)
  return { pedir, gemini: crearGemini({ llave: 'llave-de-prueba', pedir }) }
}

describe('adaptador de Gemini', () => {
  it('pide JSON con el esquema, sin guardar la interacción, y manda la llave solo en la cabecera', async () => {
    const { pedir, gemini } = probar(completa('{"consulta":"contar_equipos"}'))
    expect(await gemini(PETICION)).toEqual({
      ok: true,
      json: { consulta: 'contar_equipos' },
      tokensEntrada: 900,
      tokensSalida: 25,
    })
    const [url, opciones] = pedir.mock.calls[0]
    expect(JSON.parse(String(opciones?.body))).toMatchObject({
      system_instruction: 'reglas',
      input: 'pregunta',
      store: false,
      response_format: { mime_type: 'application/json', schema: { type: 'object' } },
    })
    expect(new Headers(opciones?.headers).get('x-goog-api-key')).toBe('llave-de-prueba')
    expect(`${String(url)}${String(opciones?.body)}`).not.toContain('llave-de-prueba')
  })

  it.each([
    ['limite_minuto', 429, 'rate_limit_exceeded'],
    ['limite_dia', 429, 'quota_exceeded'],
    ['configuracion', 400, 'invalid_request'],
    ['configuracion', 403, 'permission_denied'],
  ])('%s: HTTP %i %s, sin reintentar', async (fallo, estado, codigo) => {
    const { pedir, gemini } = probar(error(estado, codigo))
    expect(await gemini(PETICION)).toEqual({
      ok: false,
      fallo,
      detalle: `HTTP ${estado} ${codigo}`,
    })
    expect(pedir).toHaveBeenCalledTimes(1)
  })

  it('reintenta una vez si el servicio falla', async () => {
    const { pedir, gemini } = probar(error(503, 'unavailable'), completa('{}'))
    expect(await gemini(PETICION)).toMatchObject({ ok: true })
    expect(pedir).toHaveBeenCalledTimes(2)
  })

  it('no reintenta si se agotó la espera y nunca lanza', async () => {
    const agotada = () => Promise.reject(new DOMException('tarde', 'TimeoutError'))
    const { pedir, gemini } = probar(agotada)
    expect(await gemini(PETICION)).toEqual({ ok: false, fallo: 'caido', detalle: 'TimeoutError' })
    expect(pedir).toHaveBeenCalledTimes(1)

    const sinRed = () => Promise.reject(new TypeError('fetch failed'))
    expect(await probar(sinRed, sinRed).gemini(PETICION)).toMatchObject({ fallo: 'caido' })
  })

  it('una respuesta incompleta o que no es JSON no se usa', async () => {
    expect(await probar(json({ status: 'incomplete' })).gemini(PETICION)).toMatchObject({
      fallo: 'respuesta_invalida',
    })
    expect(await probar(completa('Claro, hay 5')).gemini(PETICION)).toMatchObject({
      fallo: 'respuesta_invalida',
    })
  })
})
