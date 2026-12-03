// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DialogoEscaner, PAUSA_LECTURA_MS } from './DialogoEscaner'

// Lector simulado: guarda la función que el escáner le pasa para «leer» un código desde la prueba.
const m = vi.hoisted(() => ({ leer: null as null | ((texto: string) => void), detener: vi.fn() }))
vi.mock('@/lib/escaner', async (original) => ({
  ...(await original<typeof import('@/lib/escaner')>()),
  iniciarLector: async (_video: HTMLVideoElement, alLeer: (texto: string) => void) => {
    m.leer = alLeer
    return { detener: m.detener }
  },
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('D-03 · Escáner con cámara', () => {
  it('al leer confirma («Código leído», vibración) y entrega la lectura tras la pausa', async () => {
    const vibrar = vi.fn()
    vi.stubGlobal('navigator', { ...navigator, vibrate: vibrar })
    const alLeer = vi.fn()
    const alCerrar = vi.fn()
    render(<DialogoEscaner abierto alCerrar={alCerrar} alLeer={alLeer} />)
    expect(await screen.findByText('Apunta al código QR')).toBeInTheDocument()

    vi.useFakeTimers()
    act(() => m.leer!('CC-26-0001'))
    expect(screen.getByText('Código leído')).toBeInTheDocument()
    expect(m.detener).toHaveBeenCalled()
    expect(vibrar).toHaveBeenCalledWith(35)
    expect(alLeer).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(PAUSA_LECTURA_MS))
    expect(alCerrar).toHaveBeenCalled()
    expect(alLeer).toHaveBeenCalledWith('CC-26-0001')
  })
})
