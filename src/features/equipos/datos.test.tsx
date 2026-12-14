// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { leerEstadoTabla } from '@/lib/paramsTabla'
import { traerTodosLosEquipos, useListaEquipos, useOpcionesCiudades } from './datos'

// Cliente real de Supabase con la red simulada: se revisa la consulta que llegaría a la API.
const m = vi.hoisted(() => ({ urls: [] as URL[], filas: [] as unknown[] }))
vi.mock('@/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('http://bd.test', 'clave', {
      global: {
        fetch: async (entrada: RequestInfo | URL) => {
          m.urls.push(new URL(String(entrada)))
          return new Response(JSON.stringify(m.filas), {
            headers: { 'content-type': 'application/json', 'content-range': '*/0' },
          })
        },
      },
    }),
  }
})

const estadoDe = (url: string) =>
  leerEstadoTabla(new URLSearchParams(url), { campo: 'serie', asc: true })

function envoltura({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
}

/** Filtros que manda la exportación para esa URL de /equipos. */
async function filtrosDe(url: string) {
  m.urls = []
  await traerTodosLosEquipos(estadoDe(url), false)
  const p = m.urls[0].searchParams
  for (const k of ['select', 'order', 'offset', 'limit']) p.delete(k)
  return Object.fromEntries(p)
}

beforeEach(() => {
  m.urls = []
  m.filas = []
})

describe('Filtros de Inventario', () => {
  it('filtra por marca y por ciudad de la ubicación', async () => {
    expect(await filtrosDe('marca=HP&ciudad=San Luis Río Colorado')).toEqual({
      marca: 'eq.HP',
      ubicacion_ciudad: 'eq.San Luis Río Colorado',
    })
  })

  it('admite una o varias categorías', async () => {
    expect(await filtrosDe('categoria=laptop')).toEqual({ categoria: 'in.(laptop)' })
    expect(await filtrosDe('categoria=laptop,desktop&estado=stock,pendiente')).toEqual({
      categoria: 'in.(laptop,desktop)',
      estado: 'in.(stock,pendiente)',
    })
  })

  it('la RAM mínima es mayor o igual', async () => {
    expect(await filtrosDe('ram_min=16')).toEqual({ ram_gb: 'gte.16' })
  })

  it.each(['abc', '0', '-8', '8.5', '16GB', '1e2', '4097', '99999999999'])(
    'ignora la RAM mínima inválida «%s»',
    async (valor) => {
      expect(await filtrosDe(`ram_min=${valor}&marca=HP`)).toEqual({ marca: 'eq.HP' })
    },
  )

  it('la lista y la exportación piden lo mismo, salvo el rango de filas', async () => {
    const estado = estadoDe(
      'q=probook&categoria=laptop,desktop&marca=HP&ciudad=Tijuana&ram_min=8&empresa=sin_empresa',
    )
    const { result } = renderHook(() => useListaEquipos(estado, false), { wrapper: envoltura })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    await traerTodosLosEquipos(estado, false)

    const [lista, exportacion] = m.urls.map((u) => {
      u.searchParams.delete('offset')
      u.searchParams.delete('limit')
      return u.href
    })
    expect(exportacion).toBe(lista)
    expect(new URL(lista).searchParams.get('ubicacion_ciudad')).toBe('eq.Tijuana')
  })
})

describe('useOpcionesCiudades', () => {
  it('lista cada ciudad una vez, en orden alfabético', async () => {
    m.filas = [{ ciudad: 'Tijuana' }, { ciudad: 'Álamos' }, { ciudad: 'Tijuana' }, { ciudad: '' }]
    const { result } = renderHook(() => useOpcionesCiudades(), { wrapper: envoltura })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.map((o) => o.valor)).toEqual(['Álamos', 'Tijuana'])
  })
})
