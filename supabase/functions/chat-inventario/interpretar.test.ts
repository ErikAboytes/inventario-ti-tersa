import { describe, expect, it } from 'vitest'
import { CAMPOS, CONSULTAS, EJEMPLOS } from './catalogo.ts'
import {
  armarEntrada,
  ESQUEMA,
  INSTRUCCIONES,
  interpretar,
  validarInterpretacion,
} from './interpretar.ts'
import { calcularPeriodo, esFecha, hoyTijuana } from './periodos.ts'
import type { Proveedor } from './proveedor.ts'

const filtrosDe = (dato: unknown) => {
  const v = validarInterpretacion(dato)
  return v.ok ? v.interpretacion.filtros : v.motivo
}

describe('catálogo del chatbot', () => {
  it('cada campo lo usa alguna consulta y está en el esquema y las instrucciones', () => {
    const usados = new Set<string>(Object.values(CONSULTAS).flatMap((c) => [...c.campos]))
    const propiedades = Object.keys(ESQUEMA.properties as object)
    for (const campo of Object.keys(CAMPOS)) {
      expect(usados).toContain(campo)
      expect(propiedades).toContain(campo)
      expect(INSTRUCCIONES).toContain(`- ${campo}: `)
    }
  })

  it.each(EJEMPLOS)('el ejemplo «$pregunta» pasa la validación', ({ respuesta }) => {
    expect(validarInterpretacion(respuesta).ok).toBe(true)
  })
})

describe('validación de lo que responde la IA', () => {
  it('quita lo vacío y lo repetido', () => {
    expect(
      filtrosDe({
        consulta: 'contar_equipos',
        categorias: ['laptop', 'laptop'],
        marca: ' HP ',
        lugar: '',
        empresa: null,
        sin_empresa: false,
        estados: [],
      }),
    ).toEqual({ categorias: ['laptop'], marca: 'HP' })
  })

  it.each([
    ['no es un objeto', 'hola'],
    ['no es un objeto', [1]],
    ['consulta desconocida', { consulta: 'borrar_equipos' }],
    ['consulta desconocida', { consulta: 'toString' }],
    ['campo desconocido: color', { consulta: 'contar_equipos', color: 'gris' }],
    ['valor no válido en estados', { consulta: 'contar_equipos', estados: ['stock', 'robado'] }],
    ['valor no válido en ram_min', { consulta: 'contar_equipos', ram_min: '16' }],
    ['valor no válido en marca', { consulta: 'contar_equipos', marca: 'x'.repeat(81) }],
    ['marca no aplica a contratos', { consulta: 'contratos', marca: 'HP' }],
    ['falta tipo_entrega', { consulta: 'entregas_devoluciones', periodo: 'hoy' }],
    ['falta tipo_movimiento', { consulta: 'movimientos', periodo: 'hoy' }],
    [
      'las fechas están invertidas',
      {
        consulta: 'movimientos',
        tipo_movimiento: 'alta',
        desde: '2026-12-02',
        hasta: '2026-12-01',
      },
    ],
    [
      'empresa y sin_empresa se contradicen',
      { consulta: 'contar_equipos', empresa: 'ABC', sin_empresa: true },
    ],
  ])('rechaza: %s', (motivo, dato) => {
    expect(validarInterpretacion(dato)).toEqual({ ok: false, motivo })
  })

  it('las salidas sin consulta no conservan filtros', () => {
    expect(validarInterpretacion({ consulta: 'buscador', marca: 'HP' })).toEqual({
      ok: true,
      interpretacion: { consulta: 'buscador', filtros: {} },
    })
  })

  it('una lista agrupada es un conteo', () => {
    expect(validarInterpretacion({ consulta: 'listar_equipos', agrupar_por: 'marca' })).toEqual({
      ok: true,
      interpretacion: { consulta: 'contar_equipos', filtros: { agrupar_por: 'marca' } },
    })
  })

  it('unifica las formas de decir lo mismo', () => {
    expect(filtrosDe({ consulta: 'contratos', situacion_contrato: 'por_vencer' })).toEqual({
      situacion_contrato: 'por_vencer',
      dias_por_vencer: 90,
    })
    expect(
      filtrosDe({ consulta: 'contar_equipos', subcategoria: 'tablet', categorias: ['otro'] }),
    ).toEqual({ subcategoria: 'tablet' })
    expect(
      filtrosDe({
        consulta: 'movimientos',
        estado_nuevo: 'mantenimiento',
        periodo: 'esta_semana',
        desde: '2026-12-14',
      }),
    ).toEqual({
      tipo_movimiento: 'cambio_estado',
      estado_nuevo: 'mantenimiento',
      periodo: 'esta_semana',
    })
  })

  it('validar dos veces da lo mismo: la página reenvía la consulta anterior', () => {
    const v = validarInterpretacion({ consulta: 'contratos', dias_por_vencer: 30 })
    if (!v.ok) throw new Error(v.motivo)
    const { consulta, filtros } = v.interpretacion
    expect(validarInterpretacion({ consulta, ...filtros })).toEqual(v)
  })
})

describe('interpretar', () => {
  const responde =
    (json: unknown): Proveedor =>
    async () => ({ ok: true, json, tokensEntrada: 10, tokensSalida: 5 })

  it('envía la pregunta como texto y la consulta anterior sin resultados', () => {
    expect(
      armarEntrada(' ¿y las\nHP? ', '2026-12-14', {
        consulta: 'contar_equipos',
        filtros: { marca: 'Dell' },
      }),
    ).toBe(
      'Hoy es 2026-12-14.\nConsulta anterior: {"consulta":"contar_equipos","marca":"Dell"}\nPregunta: "¿y las\\nHP?"',
    )
  })

  it('devuelve la consulta validada, o el motivo si no sirve', async () => {
    expect(
      await interpretar(responde({ consulta: 'contar_equipos', marca: 'HP' }), 'x', '2026-12-14'),
    ).toEqual({
      ok: true,
      interpretacion: { consulta: 'contar_equipos', filtros: { marca: 'HP' } },
      tokensEntrada: 10,
      tokensSalida: 5,
    })
    expect(await interpretar(responde({ consulta: 'otra' }), 'x', '2026-12-14')).toEqual({
      ok: false,
      fallo: 'respuesta_invalida',
      detalle: 'consulta desconocida',
    })
  })
})

describe('periodos', () => {
  const HOY = '2026-12-14' // lunes

  it.each([
    [{ periodo: 'ayer' }, '2026-12-13', '2026-12-13'],
    [{ periodo: 'esta_semana' }, '2026-12-14', '2026-12-20'],
    [{ periodo: 'semana_pasada' }, '2026-12-07', '2026-12-13'],
    [{ periodo: 'este_mes' }, '2026-12-01', '2026-12-31'],
    [{ periodo: 'mes_pasado' }, '2026-11-01', '2026-11-30'],
    [{ periodo: 'anio_pasado' }, '2025-01-01', '2025-12-31'],
    [{ periodo: 'ultimos_dias', periodo_dias: 7 }, '2026-12-08', '2026-12-14'],
    [{ periodo: 'rango', desde: '2026-11-03' }, '2026-11-03', '2026-12-14'],
  ] as const)('%o', (filtros, desde, hasta) => {
    expect(calcularPeriodo(filtros, HOY)).toEqual({ desde, hasta })
  })

  it('cruza el año y trata el domingo como fin de semana', () => {
    expect(calcularPeriodo({ periodo: 'mes_pasado' }, '2027-01-10')).toEqual({
      desde: '2026-12-01',
      hasta: '2026-12-31',
    })
    expect(calcularPeriodo({ periodo: 'esta_semana' }, '2026-12-13')?.desde).toBe('2026-12-07')
    expect(calcularPeriodo({}, HOY)).toBeNull()
  })

  it('usa el día de Tijuana, no el de UTC, y solo acepta días reales', () => {
    expect(hoyTijuana(new Date('2026-12-15T05:00:00Z'))).toBe('2026-12-14')
    expect(esFecha('2026-02-28')).toBe(true)
    expect(esFecha('2026-02-30')).toBe(false)
    expect(esFecha('28/02/2026')).toBe(false)
  })
})
