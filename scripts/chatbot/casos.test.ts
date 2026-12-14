import { describe, expect, it } from 'vitest'
import { EJEMPLOS } from '../../supabase/functions/chat-inventario/catalogo.ts'
import { CASOS } from './casos.ts'
import { aInterpretacion, coincide } from './comparar.ts'

describe('casos de evaluación del chatbot', () => {
  it('son las 36 preguntas aprobadas, con al menos dos variantes y sin repetir', () => {
    expect(CASOS.map((c) => c.n)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1))
    expect(CASOS.filter((c) => c.preguntas.length < 3)).toEqual([])
    const todas = CASOS.flatMap((c) => c.preguntas)
    expect(new Set(todas).size).toBe(todas.length)
  })

  it.each(CASOS)('el caso $n espera algo que el catálogo acepta', (c) => {
    for (const e of [...c.esperado, ...(c.anterior ? [c.anterior] : [])])
      expect(() => aInterpretacion(e)).not.toThrow()
  })

  it('no aparecen entre los ejemplos que ve la IA', () => {
    const ejemplos = new Set(EJEMPLOS.map((e) => e.pregunta))
    expect(CASOS.flatMap((c) => c.preguntas).filter((p) => ejemplos.has(p))).toEqual([])
  })
})

describe('comparación', () => {
  const entendio = { consulta: 'contar_equipos', filtros: { lugar: 'TIJUANA' } } as const

  it('ignora mayúsculas, acentos, plural y el orden de las listas', () => {
    expect(coincide(entendio, [{ consulta: 'contar_equipos', lugar: 'Tijuana' }])).toBe(true)
    expect(
      coincide(
        {
          consulta: 'listar_equipos',
          filtros: { categorias: ['desktop', 'laptop'], lugar: 'La Paz' },
        },
        [{ consulta: 'listar_equipos', categorias: ['laptop', 'desktop'], lugar: 'la paz' }],
      ),
    ).toBe(true)
  })

  it('rechaza un filtro de más, uno de menos o uno distinto', () => {
    expect(coincide(entendio, [{ consulta: 'contar_equipos' }])).toBe(false)
    expect(coincide(entendio, [{ consulta: 'contar_equipos', lugar: 'Mexicali' }])).toBe(false)
    expect(
      coincide(entendio, [{ consulta: 'contar_equipos', lugar: 'Tijuana', marca: 'HP' }]),
    ).toBe(false)
    expect(coincide(entendio, [{ consulta: 'listar_equipos', lugar: 'Tijuana' }])).toBe(false)
  })
})
