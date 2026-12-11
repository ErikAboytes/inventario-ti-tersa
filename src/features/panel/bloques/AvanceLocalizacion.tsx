// 4. Avance de localización.
import clsx from 'clsx'
import { useContext } from 'react'
import { Link } from 'react-router'
import { fechaCorta } from '@/lib/formato'
import type { MetricasPanel } from '../datos'
import { formatoNumero, rutaInventario, trazoSerie } from '../logica'
import { Bloque, Numero } from './comunes'
import { EntradaPanel } from './entrada'

const ANCHO = 300
const ALTO = 80

export function AvanceLocalizacion({ m }: { m: MetricasPanel }) {
  const conEntrada = useContext(EntradaPanel)
  const serie = m.serie_no_localizados
  const puntos = trazoSerie(serie, ANCHO, ALTO)
  const primero = serie[0]
  const ultimo = serie[serie.length - 1]

  return (
    <Bloque
      titulo="Avance de localización"
      pregunta="¿Estamos bajando los equipos No localizados?"
      accion={
        <Link
          viewTransition
          to={rutaInventario({ estado: 'no_localizado' })}
          className="text-sm text-marca-azul underline underline-offset-4"
        >
          Ver equipos
        </Link>
      }
    >
      {!puntos || !primero || !ultimo ? (
        <div className="flex flex-col gap-1">
          <p className="text-3xl font-semibold tabular-nums">
            <Numero valor={m.cifras.no_localizados} />
          </p>
          <p className="text-sm text-texto-secundario">
            Aún no hay historial suficiente para la tendencia
            {m.primer_movimiento
              ? `: el registro empezó el ${fechaCorta(m.primer_movimiento.slice(0, 10))}`
              : ''}
            . La línea semanal aparece a partir de la segunda semana.
          </p>
        </div>
      ) : (
        <figure className="flex flex-col gap-2">
          <div className="flex items-end justify-between text-sm">
            <span>
              <span className="text-lg font-semibold tabular-nums">
                <Numero valor={primero.valor} />
              </span>{' '}
              <span className="text-texto-secundario">sem. del {fechaCorta(primero.semana)}</span>
            </span>
            <span className="text-right">
              <span className="text-lg font-semibold tabular-nums">
                <Numero valor={ultimo.valor} />
              </span>{' '}
              <span className="text-texto-secundario">esta semana</span>
            </span>
          </div>
          <svg
            viewBox={`0 0 ${ANCHO} ${ALTO}`}
            preserveAspectRatio="none"
            className={clsx(
              'h-24 w-full overflow-visible',
              conEntrada && 'motion-safe:animate-revelar',
            )}
            role="img"
            aria-label={`No localizados por semana: de ${formatoNumero(primero.valor)} a ${formatoNumero(ultimo.valor)} en ${serie.length} semanas.`}
          >
            <polyline
              points={puntos.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="var(--color-no-localizado)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
            />
          </svg>
          <figcaption className="sr-only">
            {serie.map((p) => `${fechaCorta(p.semana)}: ${p.valor}`).join('; ')}
          </figcaption>
        </figure>
      )}
    </Bloque>
  )
}
