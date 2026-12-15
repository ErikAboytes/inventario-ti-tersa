import { describe, expect, it, vi } from 'vitest'
import type { Interpretacion } from './catalogo.ts'
import { atender, leerSolicitud, MAX_PREGUNTA, type Dependencias } from './atender.ts'
import { detectarDatosPersonales, prepararNombres } from './privacidad.ts'
import type { Proveedor, RespuestaProveedor } from './proveedor.ts'
import { resolver, type Catalogos } from './resolver.ts'
import { avisos, enlaceInventario, respuestaEquipos, type Respuesta } from './respuestas.ts'
import { contiene, igual } from './texto.ts'

// Catálogo ficticio, con las trampas de los datos reales: una ciudad que también es sucursal, dos sucursales
// con la misma palabra y una calle que se llama como una persona.
const CATALOGOS: Catalogos = {
  marcas: ['HP', 'Lenovo', 'Apple'],
  ubicaciones: [
    { id: 'u1', nombre: 'Corporativo Tijuana', ciudad: 'Tijuana', estado: 'Baja California' },
    { id: 'u2', nombre: 'Almacén Tijuana', ciudad: 'Tijuana', estado: 'Baja California' },
    { id: 'u3', nombre: 'Sucursal Mexicali', ciudad: 'Mexicali', estado: 'Baja California' },
    { id: 'u4', nombre: 'Plaza López Mateos', ciudad: 'Guadalajara', estado: 'Jalisco' },
    { id: 'u5', nombre: 'Bodega Norte', ciudad: null, estado: null },
  ],
  empresas: [
    { id: 'e1', clave: 'ALFA', razon_social: 'Comercial Alfa SA de CV' },
    { id: 'e2', clave: 'BETA', razon_social: 'Servicios Beta SA de CV' },
  ],
  contratos: [
    { id: 'k1', operacion: 'OP-100' },
    { id: 'k2', operacion: 'OP-200' },
  ],
  subcategorias: [{ id: 's1', nombre: 'iPad/Tablet' }],
}
const COLABORADORES = ['Ana Ruiz Pérez', 'Luis López Mateos', 'Persona De Prueba']

const consulta = (c: Interpretacion['consulta'], filtros: Interpretacion['filtros'] = {}) => ({
  consulta: c,
  filtros,
})

describe('textos', () => {
  it('compara sin acentos, mayúsculas ni plural', () => {
    expect(igual('LAPTOPS', 'laptop')).toBe(true)
    expect(igual('almacén  tijuana', 'Almacen Tijuana')).toBe(true)
    expect(contiene('Corporativo Tijuana', 'tijuana')).toBe(true)
    expect(contiene('Corporativo Tijuana', 'mexicali')).toBe(false)
  })
})

describe('resolver contra los catálogos', () => {
  it('prefiere la ciudad sobre las sucursales que la mencionan', () => {
    const r = resolver(consulta('contar_equipos', { lugar: 'tijuana' }), CATALOGOS)
    expect(r).toMatchObject({ tipo: 'resuelta', base: { ciudad: 'Tijuana' } })
  })

  it('reconoce un estado de la República y una sucursal', () => {
    expect(
      resolver(consulta('contar_equipos', { lugar: 'baja california' }), CATALOGOS),
    ).toMatchObject({ base: { estado_republica: 'Baja California' } })
    expect(
      resolver(consulta('contar_equipos', { lugar: 'bodega norte' }), CATALOGOS),
    ).toMatchObject({
      base: { ubicacion_id: 'u5' },
    })
  })

  it('con varias coincidencias ofrece opciones que ya no pasan por la IA', () => {
    const r = resolver(consulta('contar_equipos', { lugar: 'corporativo' }), {
      ...CATALOGOS,
      ubicaciones: [
        ...CATALOGOS.ubicaciones,
        { id: 'u6', nombre: 'Corporativo Mexicali', ciudad: 'Mexicali', estado: 'Baja California' },
      ],
    })
    expect(r.tipo).toBe('opciones')
    if (r.tipo !== 'opciones') return
    expect(r.opciones.map((o) => o.texto)).toEqual([
      'Sucursal: Corporativo Tijuana',
      'Sucursal: Corporativo Mexicali',
    ])
    // Elegir una opción la resuelve sin ambigüedad.
    expect(resolver(r.opciones[1].interpretacion, CATALOGOS).tipo).toBe('sin_coincidencia')
  })

  it('una marca que no existe se dice y se listan las registradas', () => {
    expect(resolver(consulta('contar_equipos', { marca: 'Dell' }), CATALOGOS)).toEqual({
      tipo: 'sin_coincidencia',
      campo: 'marca',
      buscado: 'Dell',
      sugerencias: ['HP', 'Lenovo', 'Apple'],
    })
  })

  it('reconoce la empresa por clave o razón social y deja el nombre exacto', () => {
    const r = resolver(consulta('contratos', { empresa: 'servicios beta' }), CATALOGOS)
    expect(r).toMatchObject({
      tipo: 'resuelta',
      base: { empresa_id: 'e2' },
      interpretacion: { filtros: { empresa: 'BETA' } },
    })
  })
})

describe('filtro de datos personales', () => {
  const nombres = prepararNombres(COLABORADORES, ['Plaza López Mateos', 'Tijuana'])
  const detectar = (p: string) => detectarDatosPersonales(p, nombres)?.motivo ?? null

  it.each([
    ['¿Qué equipos tiene ana.ruiz@ejemplo.test?', 'correo'],
    ['¿Qué tiene el folio CC-26-0012?', 'folio'],
    ['¿De quién es la serie 5CG1234XYZ?', 'serie'],
    ['El que tiene el 664 123 4567', 'telefono'],
    ['¿Qué equipos tiene Ana Ruiz?', 'nombre'],
    ['laptops de persona de prueba', 'nombre'],
  ])('«%s» va al buscador por %s', (pregunta, motivo) => {
    expect(detectar(pregunta)).toBe(motivo)
  })

  it.each([
    '¿Cuántas laptops hay en stock en Tijuana?',
    '¿Cuántos equipos hay en Plaza López Mateos?',
    'computadoras con 16GB de RAM',
    'entregas del 2026-12-01 al 2026-12-14',
    'equipos i7 en mantenimiento',
  ])('«%s» sí puede ir a la IA', (pregunta) => {
    expect(detectar(pregunta)).toBeNull()
  })
})

describe('respuestas', () => {
  const comun = (i: Interpretacion, base: Record<string, string> = {}) => ({
    interpretacion: i,
    resueltos: {},
    base,
    rango: null,
  })

  it('un conteo dice cuántos, qué se entendió y enlaza a Inventario', () => {
    const i = consulta('contar_equipos', { categorias: ['laptop'], estados: ['stock'] })
    const r = respuestaEquipos(comun(i, { ciudad: 'Tijuana' }), {
      total: 12,
      sin_dato: { ubicacion: 3 },
    })
    expect(r).toMatchObject({
      tipo: 'respuesta',
      texto: 'Hay 12 laptops.',
      filtros: [
        { etiqueta: 'Tipo', valor: 'Laptop' },
        { etiqueta: 'Estado', valor: 'Stock' },
      ],
      avisos: ['3 equipos no tienen ubicación registrada y no se cuentan en ningún lugar.'],
      enlace: { url: '/equipos?estado=stock&categoria=laptop&ciudad=Tijuana' },
    })
  })

  it('sin estado aclara que no cuenta los desactivados', () => {
    const r = respuestaEquipos(comun(consulta('contar_equipos')), { total: 1 })
    expect(r).toMatchObject({
      texto: 'Hay 1 equipo.',
      filtros: [{ etiqueta: 'Estado', valor: 'Todos menos Desactivado' }],
    })
  })

  it('no enlaza cuando Inventario no puede mostrar lo mismo', () => {
    expect(
      enlaceInventario(consulta('contar_equipos', { condiciones: ['danado', 'con_detalles'] }), {}),
    ).toBeNull()
    expect(enlaceInventario(consulta('contar_equipos'), { estado_republica: 'Jalisco' })).toBeNull()
    expect(
      enlaceInventario(consulta('contar_equipos', { estados: ['stock'], dias_en_estado: 30 }), {}),
    ).toBeNull()
    expect(
      enlaceInventario(
        consulta('contar_equipos', { estados: ['mantenimiento'], dias_en_estado: 30 }),
        {},
      ),
    ).toBe('/equipos?estado=mantenimiento&atencion=mantenimiento_30')
  })

  it('lista todos o avisa que son los primeros', () => {
    const fila = {
      id: 'x',
      serie: 'S1',
      categoria: 'laptop',
      marca: 'HP',
      modelo: null,
      estado: 'stock',
      ubicacion: null,
      colaborador_nombre: null,
      apartado_para: null,
    }
    const lista = (categorias: ('laptop' | 'monitor')[], total: number) =>
      respuestaEquipos(comun(consulta('listar_equipos', { categorias })), {
        total,
        equipos: Array(total).fill(fila),
      })
    expect(lista(['laptop'], 2)).toMatchObject({ texto: 'Hay 2 laptops:' })
    expect(lista(['monitor'], 1)).toMatchObject({ texto: 'Hay 1 monitor:' })
  })

  it('el aviso de RAM habla de las que podrían cumplir', () => {
    expect(avisos({ ram: 1 })).toEqual([
      '1 computadora no tiene la RAM registrada y podría cumplir.',
    ])
  })
})

describe('solicitud', () => {
  it('rechaza preguntas vacías o largas', () => {
    expect(leerSolicitud({ pregunta: '  ' })).toEqual({ error: 'Escribe una pregunta.' })
    expect(leerSolicitud({ pregunta: 'a'.repeat(MAX_PREGUNTA + 1) })).toHaveProperty('error')
  })

  it('acepta la consulta anterior y descarta una dañada', () => {
    const anterior = consulta('contar_equipos', { categorias: ['laptop'] })
    expect(leerSolicitud({ pregunta: '¿y en Mexicali?', anterior })).toEqual({
      pregunta: '¿y en Mexicali?',
      anterior,
    })
    expect(
      leerSolicitud({ pregunta: '¿y en Mexicali?', anterior: { consulta: 'borrar_todo' } }),
    ).toEqual({ pregunta: '¿y en Mexicali?' })
  })

  it('rechaza una opción elegida que no es válida', () => {
    expect(
      leerSolicitud({ interpretacion: { consulta: 'contar_equipos', filtros: { color: 'rojo' } } }),
    ).toEqual({ error: 'La consulta elegida no es válida.' })
  })
})

describe('flujo completo', () => {
  function preparar(respuestaIa: RespuestaProveedor) {
    const proveedor = vi.fn<Proveedor>(async () => respuestaIa)
    const consultar = vi.fn(async (funcion: string) =>
      funcion === 'chat_equipos' ? { total: 5 } : { total: 0, contratos: [] },
    )
    const iniciar = vi.fn<Dependencias['iniciar']>(async () => ({ id: 7 }))
    const finalizar = vi.fn<Dependencias['finalizar']>(async () => {})
    let t = 0
    const d: Dependencias = {
      proveedor,
      hoy: '2026-12-14',
      catalogos: async () => CATALOGOS,
      colaboradores: async () => COLABORADORES,
      consultar,
      iniciar,
      finalizar,
      ahora: () => (t += 100),
    }
    return { d, proveedor, consultar, iniciar, finalizar }
  }
  const ia = (json: unknown): RespuestaProveedor => ({
    ok: true,
    json,
    tokensEntrada: 2000,
    tokensSalida: 30,
  })
  const texto = (r: { cuerpo: Respuesta | { error: string } }) =>
    'texto' in r.cuerpo ? r.cuerpo.texto : r.cuerpo.error

  it('pregunta → IA → base → respuesta, y registra el uso sin la pregunta', async () => {
    const { d, consultar, finalizar } = preparar(
      ia({ consulta: 'contar_equipos', categorias: ['laptop'], lugar: 'Tijuana' }),
    )
    const r = await atender({ pregunta: '¿Cuántas laptops hay en Tijuana?' }, d)
    expect(texto(r)).toBe('Hay 5 laptops.')
    expect(consultar).toHaveBeenCalledWith('chat_equipos', {
      p_filtros: { ciudad: 'Tijuana', categorias: ['laptop'] },
      p_agrupar: null,
      p_limite: 0,
    })
    expect(finalizar).toHaveBeenCalledWith(7, 'respondida', {
      consulta: 'contar_equipos',
      tokensEntrada: 2000,
      tokensSalida: 30,
      milisegundos: 100,
    })
    expect(JSON.stringify(finalizar.mock.calls)).not.toContain('Tijuana')
  })

  it('el nombre de un colaborador nunca llega a la IA ni gasta cuota', async () => {
    const { d, proveedor, iniciar } = preparar(ia({ consulta: 'buscador' }))
    const r = await atender({ pregunta: '¿Qué laptop tiene Ana Ruiz?' }, d)
    expect(r.cuerpo).toMatchObject({ tipo: 'buscador', buscar: 'ana ruiz' })
    expect(proveedor).not.toHaveBeenCalled()
    expect(iniciar).not.toHaveBeenCalled()
  })

  it('una opción elegida no llama a la IA ni gasta cuota', async () => {
    const { d, proveedor, iniciar, consultar } = preparar(ia({}))
    await atender({ interpretacion: consulta('contar_equipos', { lugar: 'Almacén Tijuana' }) }, d)
    expect(proveedor).not.toHaveBeenCalled()
    expect(iniciar).not.toHaveBeenCalled()
    expect(consultar).toHaveBeenCalledWith(
      'chat_equipos',
      expect.objectContaining({ p_filtros: { ubicacion_id: 'u2' } }),
    )
  })

  it('con el límite del usuario alcanzado no llama a la IA', async () => {
    const { d, proveedor, iniciar } = preparar(ia({}))
    iniciar.mockResolvedValueOnce({ limite: 'usuario' })
    const r = await atender({ pregunta: '¿Cuántos monitores hay?' }, d)
    expect(texto(r)).toMatch(/límite de preguntas de hoy/)
    expect(proveedor).not.toHaveBeenCalled()
  })

  it.each([
    ['limite_dia', /Se acabaron las preguntas de hoy/],
    ['limite_minuto', /Espera un minuto/],
    ['caido', /no respondió/],
    ['configuracion', /no está bien configurado/],
  ] as const)('un fallo %s se explica y se registra', async (fallo, mensaje) => {
    const { d, finalizar } = preparar({ ok: false, fallo, detalle: 'x' })
    const r = await atender({ pregunta: '¿Cuántos monitores hay?' }, d)
    expect(texto(r)).toMatch(mensaje)
    expect(finalizar).toHaveBeenCalledWith(7, fallo, { milisegundos: 100 })
  })

  it('un JSON que no cumple se toma como no entendida', async () => {
    const { d, finalizar, consultar } = preparar(ia({ consulta: 'contar_equipos', color: 'rojo' }))
    const r = await atender({ pregunta: '¿Cuántos equipos rojos hay?' }, d)
    expect(r.cuerpo).toMatchObject({ tipo: 'aviso', reportable: true })
    expect(consultar).not.toHaveBeenCalled()
    expect(finalizar).toHaveBeenCalledWith(7, 'no_entendida', { milisegundos: 100 })
  })

  it('si la base falla se registra como error y se propaga', async () => {
    const { d, consultar, finalizar } = preparar(ia({ consulta: 'contar_equipos' }))
    consultar.mockRejectedValueOnce(new Error('timeout'))
    await expect(atender({ pregunta: '¿Cuántos equipos hay?' }, d)).rejects.toThrow('timeout')
    expect(finalizar).toHaveBeenCalledWith(7, 'error', { milisegundos: 100 })
  })
})
