// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AvisosProvider } from '@/components/ui/Avisos'
import {
  respuestaContratos,
  respuestaEntregas,
  respuestaEquipos,
  respuestaMovimientos,
} from '../../../supabase/functions/chat-inventario/respuestas.ts'
import type { Interpretacion, Respuesta } from './datos'
import { Asistente } from './Asistente'
import {
  abrirAsistente,
  anuncioDe,
  cerrarAsistente,
  ESPERA_MS,
  leerRegistro,
  LENTA_MS,
  MAX_TARJETAS,
  preguntar,
  reiniciarAsistente,
  sinResultados,
  vaciarConsultas,
} from './registro'

const m = vi.hoisted(() => ({ invoke: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: m.invoke }, from: () => ({ insert: m.insert }) },
}))

const STOCK_TJ: Interpretacion = {
  consulta: 'contar_equipos',
  filtros: { categorias: ['laptop'], estados: ['stock'], lugar: 'Tijuana' },
}
const RESPUESTA: Respuesta = {
  tipo: 'respuesta',
  texto: 'Hay 24 laptops.',
  filtros: [
    { etiqueta: 'Tipo', valor: 'Laptop' },
    { etiqueta: 'Ciudad', valor: 'Tijuana' },
  ],
  avisos: ['6 equipos no tienen ubicación.'],
  enlace: { texto: 'Ver en Inventario', url: '/equipos?categoria=laptop&ciudad=Tijuana' },
  interpretacion: STOCK_TJ,
}
const AVISO: Respuesta = { tipo: 'aviso', texto: 'No entendí la pregunta.', reportable: true }

const responde = (r: Respuesta) => m.invoke.mockResolvedValueOnce({ data: r, error: null })
const fallaHttp = (status: number, error: string) =>
  m.invoke.mockResolvedValueOnce({
    data: null,
    error: { context: new Response(JSON.stringify({ error }), { status }) },
  })
const cuerpo = (n: number) => m.invoke.mock.calls[n][1].body

function montar({ abierto = true, activo = true } = {}) {
  if (abierto) abrirAsistente()
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AvisosProvider>
        <MemoryRouter>
          <button>Botón de la pantalla</button>
          <Routes>
            <Route path="/" element={<h1>Panel</h1>} />
            <Route path="/equipos" element={<h1>Inventario</h1>} />
          </Routes>
          <Asistente activo={activo} />
        </MemoryRouter>
      </AvisosProvider>
    </QueryClientProvider>,
  )
}
const campo = () => screen.getByRole('textbox', { name: 'Pregunta' })

beforeEach(() => {
  vi.resetAllMocks()
  reiniciarAsistente()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Asistente', () => {
  const boton = () => screen.queryByRole('button', { name: /^Abrir asistente/ })

  it('no existe si el sitio se compiló sin el chatbot', () => {
    montar({ abierto: false, activo: false })
    expect(boton()).not.toBeInTheDocument()
  })

  it('se despliega con el foco en el campo y Escape lo cierra y devuelve el foco', async () => {
    const u = userEvent.setup()
    montar({ abierto: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await u.click(boton()!)
    expect(screen.getByRole('dialog', { name: 'Asistente' })).toBeInTheDocument()
    expect(campo()).toHaveFocus()
    expect(boton()).not.toBeInTheDocument()
    await u.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(boton()).toHaveFocus()
  })

  it('en computadora deja usar la pantalla: ni el clic ni Escape afuera lo cierran', async () => {
    const u = userEvent.setup()
    montar()
    const afuera = screen.getByRole('button', { name: 'Botón de la pantalla' })
    await u.click(afuera)
    expect(afuera).toHaveFocus()
    await u.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Asistente' })).toBeInTheDocument()
  })

  it('conserva la conversación y el borrador al cerrarlo, y avisa si la respuesta llega cerrado', async () => {
    const u = userEvent.setup()
    let responder: (v: unknown) => void = () => {}
    m.invoke.mockReturnValueOnce(new Promise((ok) => (responder = ok)))
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await u.type(campo(), 'otra')
    await u.click(screen.getByRole('button', { name: 'Cerrar asistente' }))
    expect(boton()).toHaveAccessibleName('Abrir asistente')
    await act(async () => responder({ data: RESPUESTA, error: null }))
    expect(boton()).toHaveAccessibleName('Abrir asistente, hay una respuesta nueva')
    await u.click(boton()!)
    expect(screen.getByText('24')).toBeInTheDocument()
    expect(campo()).toHaveValue('otra')
    act(cerrarAsistente)
    expect(boton()).toHaveAccessibleName('Abrir asistente')
  })

  it.each([
    ['en computadora un enlace navega y el panel sigue abierto', true],
    ['en el teléfono un enlace navega y cierra el panel', false],
  ])('%s', async (_, computadora) => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({
      matches: consulta === '(min-width: 64rem)' && computadora,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const u = userEvent.setup()
    responde(RESPUESTA)
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await u.click(await screen.findByRole('link', { name: 'Ver en Inventario' }))
    expect(await screen.findByRole('heading', { name: 'Inventario' })).toBeInTheDocument()
    expect(!!screen.queryByRole('dialog')).toBe(computadora)
  })

  it('Enter envía y muestra cifra, filtros entendidos, aviso y enlace', async () => {
    const u = userEvent.setup()
    responde(RESPUESTA)
    montar()
    await u.type(campo(), '¿cuántas laptops hay en tj?{Enter}')
    const tarjeta = await screen.findByRole('article', { name: '¿cuántas laptops hay en tj?' })
    expect(await within(tarjeta).findByText('24')).toBeInTheDocument()
    expect(within(tarjeta).getByText('Tijuana')).toBeInTheDocument()
    expect(within(tarjeta).getByText('6 equipos no tienen ubicación.')).toBeInTheDocument()
    expect(within(tarjeta).getByRole('link', { name: 'Ver en Inventario' })).toHaveAttribute(
      'href',
      '/equipos?categoria=laptop&ciudad=Tijuana',
    )
    expect(cuerpo(0)).toEqual({ pregunta: '¿cuántas laptops hay en tj?' })
    expect(campo()).toHaveValue('')
    expect(campo()).toHaveFocus()
    expect(screen.getByText(/Aviso: 6 equipos no tienen ubicación/)).toHaveAttribute(
      'role',
      'status',
    )
  })

  it('el seguimiento lleva la última respuesta, aunque haya un aviso en medio', async () => {
    const u = userEvent.setup()
    responde(RESPUESTA)
    responde(AVISO)
    responde(RESPUESTA)
    montar()
    for (const p of ['laptops en tj', 'asdf', '¿y en Mexicali?']) {
      await u.type(campo(), `${p}{Enter}`)
      await waitFor(() => expect(leerRegistro().tarjetas.at(-1)?.estado).toBe('lista'))
    }
    expect(cuerpo(2)).toEqual({ pregunta: '¿y en Mexicali?', anterior: STOCK_TJ })
  })

  it('Mayús+Enter salta de línea y ↑ recupera la última pregunta solo con el campo vacío', async () => {
    const u = userEvent.setup()
    responde(AVISO)
    montar()
    await u.type(campo(), 'uno{Shift>}{Enter}{/Shift}dos')
    expect(campo()).toHaveValue('uno\ndos')
    expect(m.invoke).not.toHaveBeenCalled()
    await u.type(campo(), '{Enter}')
    await screen.findByText('No entendí la pregunta.', { selector: 'article p' })
    await u.type(campo(), 'x{ArrowUp}')
    expect(campo()).toHaveValue('x')
    await u.type(campo(), '{Backspace}{ArrowUp}')
    expect(campo()).toHaveValue('uno\ndos')
  })

  it('en pantalla táctil Enter no envía; el botón sí', async () => {
    vi.stubGlobal('matchMedia', (consulta: string) => ({
      matches: consulta === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const u = userEvent.setup()
    responde(AVISO)
    montar()
    await u.type(campo(), 'laptops{Enter}en tj')
    expect(campo()).toHaveValue('laptops\nen tj')
    expect(m.invoke).not.toHaveBeenCalled()
    expect(screen.queryByText(/Enter envía/)).not.toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Preguntar' }))
    expect(m.invoke).toHaveBeenCalledOnce()
  })

  it('elegir una opción envía su interpretación, marca la elegida y pasa el foco', async () => {
    const u = userEvent.setup()
    responde({
      tipo: 'opciones',
      texto: '«Corporativo» coincide con varias opciones.',
      opciones: [
        { texto: 'Corporativo Norte', interpretacion: STOCK_TJ },
        { texto: 'Corporativo Sur', interpretacion: STOCK_TJ },
      ],
    })
    responde(RESPUESTA)
    montar()
    await u.type(campo(), 'laptops en corporativo{Enter}')
    await u.click(await screen.findByRole('button', { name: 'Corporativo Sur' }))
    expect(cuerpo(1)).toEqual({ interpretacion: STOCK_TJ })
    expect(screen.getByRole('button', { name: /^Elegida: ?Corporativo Sur$/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Corporativo Norte' })).toBeDisabled()
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Corporativo Sur' })).toHaveFocus(),
    )
  })

  it('manda al buscador codificando el texto', async () => {
    const u = userEvent.setup()
    responde({ tipo: 'buscador', texto: 'Usa el buscador.', buscar: 'Ana & Luis' })
    montar()
    await u.type(campo(), 'algo{Enter}')
    expect(await screen.findByRole('link', { name: 'Abrir en el buscador' })).toHaveAttribute(
      'href',
      '/buscar?q=Ana+%26+Luis',
    )
  })

  it('sin red devuelve la pregunta al campo y Reintentar reemplaza la tarjeta', async () => {
    const u = userEvent.setup()
    m.invoke.mockResolvedValueOnce({ data: null, error: { context: new TypeError('fetch') } })
    responde(RESPUESTA)
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await screen.findByText('No se pudo conectar. Revisa tu conexión.', { selector: 'article p' })
    expect(campo()).toHaveValue('laptops')
    await u.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('24')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(campo()).toHaveValue('')
  })

  it('un error del servidor muestra su mensaje y no devuelve la pregunta', async () => {
    const u = userEvent.setup()
    fallaHttp(500, 'No se pudo responder la pregunta.')
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await screen.findByText('No se pudo responder la pregunta.', { selector: 'article p' })
    expect(campo()).toHaveValue('')
  })

  it('apagado (503) o sin permiso (403) deshabilitan el campo; al reabrir se puede reintentar', async () => {
    const u = userEvent.setup()
    fallaHttp(503, 'El asistente está apagado por ahora.')
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await waitFor(() => expect(campo()).toBeDisabled())
    expect(screen.getByText(/apagado por ahora\. Puedes consultar en/)).toBeInTheDocument()

    act(cerrarAsistente)
    act(abrirAsistente)
    expect(campo()).toBeEnabled()
    fallaHttp(403, 'Solo Administradores.')
    await u.type(campo(), 'laptops{Enter}')
    expect(await screen.findByText(/Tu cuenta no puede usar el asistente/)).toBeInTheDocument()
    expect(campo()).toBeDisabled()
  })

  it('sin resultados conserva los filtros y permite editar la pregunta', async () => {
    const u = userEvent.setup()
    responde({ ...RESPUESTA, texto: 'No hay laptops con esos filtros.', enlace: undefined })
    montar()
    await u.type(campo(), 'laptops en marte{Enter}')
    await u.click(await screen.findByRole('button', { name: 'Editar pregunta' }))
    expect(campo()).toHaveValue('laptops en marte')
    expect(screen.getByText('Laptop')).toBeInTheDocument()
  })

  it('reporta la pregunta con lo que se entendió y no deja repetirlo', async () => {
    const u = userEvent.setup()
    responde(RESPUESTA)
    m.insert.mockResolvedValueOnce({ error: null })
    montar()
    await u.type(campo(), 'laptops{Enter}')
    await u.click(await screen.findByRole('button', { name: 'Reportar respuesta' }))
    await u.click(await screen.findByRole('button', { name: 'Enviar reporte' }))
    expect(await screen.findByRole('button', { name: 'Reportada' })).toBeDisabled()
    expect(m.insert).toHaveBeenCalledWith({ pregunta: 'laptops', interpretacion: STOCK_TJ })
  })

  it('los ejemplos siguen disponibles y Escape los cierra; Nueva conversación empieza de cero', async () => {
    const u = userEvent.setup()
    responde(RESPUESTA)
    responde(RESPUESTA)
    montar()
    await u.click(screen.getByRole('button', { name: 'Equipos no localizados por ubicación' }))
    await screen.findByText('24')
    await u.click(screen.getByRole('button', { name: 'Ejemplos' }))
    await u.tab()
    await u.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Ejemplos' })).toHaveFocus()
    await u.click(screen.getByRole('button', { name: 'Nueva conversación' }))
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    await u.type(campo(), 'otra{Enter}')
    expect(cuerpo(1)).toEqual({ pregunta: 'otra' })
  })
})

describe('registro', () => {
  it('avisa a los 8 s y corta a los 25 s', async () => {
    vi.useFakeTimers()
    m.invoke.mockImplementation(
      (_: string, { signal }: { signal: AbortSignal }) =>
        new Promise((ok) =>
          signal.addEventListener('abort', () => ok({ data: null, error: { context: 'abort' } })),
        ),
    )
    preguntar('laptops')
    await vi.advanceTimersByTimeAsync(LENTA_MS)
    expect(leerRegistro().tarjetas[0].lenta).toBe(true)
    await vi.advanceTimersByTimeAsync(ESPERA_MS - LENTA_MS)
    expect(leerRegistro().tarjetas[0]).toMatchObject({
      estado: 'error',
      error: 'La consulta tardó demasiado.',
    })
    expect(leerRegistro().borrador).toBe('laptops')
  })

  it('no admite otra pregunta en curso y, al vaciar, ignora la respuesta que llegue tarde', async () => {
    let responder: (v: unknown) => void = () => {}
    m.invoke.mockReturnValueOnce(new Promise((ok) => (responder = ok)))
    preguntar('una')
    preguntar('dos')
    expect(m.invoke).toHaveBeenCalledOnce()
    vaciarConsultas()
    await act(async () => responder({ data: RESPUESTA, error: null }))
    expect(leerRegistro()).toMatchObject({ tarjetas: [], anuncio: '' })
  })

  it(`conserva las últimas ${MAX_TARJETAS}`, async () => {
    m.invoke.mockResolvedValue({ data: AVISO, error: null })
    for (let i = 0; i <= MAX_TARJETAS; i++) {
      preguntar(`p${i}`)
      await vi.waitFor(() => expect(leerRegistro().tarjetas.at(-1)?.estado).toBe('lista'), {
        interval: 1,
      })
    }
    expect(leerRegistro().tarjetas).toHaveLength(MAX_TARJETAS)
    expect(leerRegistro().tarjetas[0].pregunta).toBe('p1')
  })

  it('anuncia texto, filtros, avisos y filas de la tabla', () => {
    expect(
      anuncioDe({
        ...RESPUESTA,
        tabla: { columnas: ['Marca', 'Cantidad'], filas: [{ celdas: ['HP', '24'] }] },
      } as Respuesta),
    ).toBe(
      'Hay 24 laptops. Entendí: Laptop, Tijuana. Aviso: 6 equipos no tienen ubicación. Tabla de 1 fila.',
    )
  })

  // La página reconoce el cero por el texto de las plantillas: si cambian, esta prueba lo dice.
  it('reconoce las respuestas en cero de todas las plantillas de la función', () => {
    const c = (consulta: Interpretacion['consulta'], filtros: Interpretacion['filtros']) =>
      ({
        interpretacion: { consulta, filtros },
        resueltos: {},
        base: {},
        rango: { desde: '2026-12-01', hasta: '2026-12-07' },
      }) as never
    const cero = { total: 0, equipos: 0 } as const
    const respuestas = [
      respuestaEquipos(c('contar_equipos', {}), cero as never),
      respuestaEquipos(c('contar_equipos', { agrupar_por: 'marca' }), {
        ...cero,
        grupos: [],
      } as never),
      respuestaContratos(c('contratos', {}), { ...cero, contratos: [] } as never),
      respuestaEntregas(c('entregas_devoluciones', { tipo_entrega: 'entregas' }), {
        ...cero,
        documentos: [],
      } as never),
      respuestaMovimientos(c('movimientos', { tipo_movimiento: 'alta' }), {
        ...cero,
        movimientos: [],
      } as never),
    ]
    expect(
      respuestas.map((r) => sinResultados(r)),
      JSON.stringify(respuestas),
    ).toEqual(respuestas.map(() => true))
    expect(sinResultados(RESPUESTA)).toBe(false)
  })
})
