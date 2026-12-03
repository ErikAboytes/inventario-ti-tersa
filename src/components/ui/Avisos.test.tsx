// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AvisosProvider } from './Avisos'
import { useAvisos } from './avisosContexto'

function Disparador() {
  const { avisar } = useAvisos()
  return (
    <button type="button" onClick={() => avisar({ tipo: 'exito', texto: 'Equipo guardado' })}>
      Guardar
    </button>
  )
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Avisos', () => {
  it('al cerrarlo se desvanece y se quita poco después', () => {
    vi.useFakeTimers()
    render(
      <AvisosProvider>
        <Disparador />
      </AvisosProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByRole('status')).toHaveTextContent('Equipo guardado')

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    // Sigue en pantalla mientras dura el fundido de salida, ya sin recibir clics.
    expect(screen.getByRole('status')).toHaveClass('pointer-events-none')
    act(() => vi.advanceTimersByTime(150))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('se quita solo a los 4 s; con «reducir movimiento», sin esperar el fundido', () => {
    vi.useFakeTimers()
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }))
    render(
      <AvisosProvider>
        <Disparador />
      </AvisosProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    act(() => vi.advanceTimersByTime(3999))
    expect(screen.getByRole('status')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
