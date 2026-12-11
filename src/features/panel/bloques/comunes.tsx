// Piezas que comparten los bloques del panel (P-03).
import { useContext, type ReactNode } from 'react'
import { useConteo } from '@/lib/movimiento'
import { formatoNumero } from '../logica'
import { EntradaPanel } from './entrada'

/**
 * Cifra que cuenta hasta su valor al cargar y al actualizar (doc 04 §7.4). El conteo es decorativo: los
 * lectores de pantalla (y las pruebas) leen siempre el valor final.
 */
export function Numero({ valor }: { valor: number }) {
  const mostrado = useConteo(valor, useContext(EntradaPanel))
  return (
    <>
      <span aria-hidden="true">{formatoNumero(mostrado)}</span>
      <span className="sr-only">{formatoNumero(valor)}</span>
    </>
  )
}

export function Bloque({
  titulo,
  pregunta,
  accion,
  children,
}: {
  titulo: string
  pregunta: string
  accion?: ReactNode
  children: ReactNode
}) {
  const id = `bloque-${titulo.toLowerCase().replace(/\s+/g, '-')}`
  return (
    <section
      aria-labelledby={id}
      className="flex h-full flex-col gap-4 rounded-tarjeta border border-borde bg-superficie p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id={id} className="text-base font-semibold">
            {titulo}
          </h2>
          <p className="text-sm text-texto-secundario">{pregunta}</p>
        </div>
        {accion}
      </div>
      {children}
    </section>
  )
}
