// 3. Distribución por empresa.
import clsx from 'clsx'
import { useContext } from 'react'
import { Link } from 'react-router'
import { SIN_EMPRESA } from '@/features/equipos/datos'
import { ETIQUETA_ESTADO, type EstadoEquipo } from '@/lib/estados'
import { retraso } from '@/lib/movimiento'
import type { MetricasPanel } from '../datos'
import { ESTADOS_ACTIVOS, formatoNumero, rutaInventario, segmentos } from '../logica'
import { Bloque } from './comunes'
import { EntradaPanel } from './entrada'

// Color sólido de cada estado en las barras (los mismos tonos de los badges, doc 04 §7.3).
const RELLENO: Record<EstadoEquipo, string> = {
  stock: 'bg-stock',
  asignado: 'bg-asignado',
  mantenimiento: 'bg-mantenimiento',
  apartado: 'bg-apartado',
  pendiente: 'bg-pendiente',
  no_localizado: 'bg-no-localizado',
  desactivado: 'bg-desactivado',
}

export function Distribucion({ m }: { m: MetricasPanel }) {
  const conEntrada = useContext(EntradaPanel)
  const max = Math.max(1, ...m.por_empresa.map((e) => e.total))

  return (
    <Bloque
      titulo="Distribución por empresa"
      pregunta="¿Dónde están los equipos activos de cada razón social?"
    >
      {!m.por_empresa.length ? (
        <p className="text-texto-secundario">Aún no hay equipos activos.</p>
      ) : (
        <>
          {/*
            Una sola vista para todos los anchos. La barra es la gráfica (atajo con el ratón, fuera del
            orden del teclado); los enlaces de texto de abajo son el control equivalente con área de toque
            suficiente (WCAG 2.2 · 2.5.8) y llevan las etiquetas directas sobre los datos.
          */}
          <ul className="flex flex-col divide-y divide-borde">
            {m.por_empresa.map((e, i) => {
              const nombre = e.clave ?? 'Sin empresa'
              const empresa = e.empresa_id ?? SIN_EMPRESA
              const partes = segmentos(e.estados)
              return (
                <li key={empresa} className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0">
                  <Link
                    viewTransition
                    to={rutaInventario({ empresa, estado: ESTADOS_ACTIVOS.join(',') })}
                    title={e.razon_social ?? undefined}
                    className="flex min-h-6 items-center justify-between gap-3 font-medium hover:text-marca-azul"
                  >
                    <span className="truncate">{nombre}</span>
                    <span className="tabular-nums">{formatoNumero(e.total)}</span>
                  </Link>
                  <div aria-hidden="true" className="hidden h-3 sm:block">
                    {/* Crece desde la izquierda al cargar; al actualizar, el ancho cambia con transición. */}
                    <div
                      className={clsx(
                        'flex h-full origin-left overflow-hidden rounded-sm transition-[width] duration-500 ease-entrada',
                        conEntrada && 'motion-safe:animate-crecer-x',
                      )}
                      style={{ ...retraso(i, 60), width: `${(e.total / max) * 100}%` }}
                    >
                      {partes.map((s) => (
                        <Link
                          viewTransition
                          key={s.estado}
                          to={rutaInventario({ empresa, estado: s.estado })}
                          tabIndex={-1}
                          title={`${ETIQUETA_ESTADO[s.estado]}: ${formatoNumero(s.n)}`}
                          className={clsx(
                            'h-full border-r border-superficie transition-[width,opacity] duration-500 ease-entrada last:border-r-0 hover:opacity-80',
                            RELLENO[s.estado],
                          )}
                          style={{ width: `${(s.n / e.total) * 100}%` }}
                        />
                      ))}
                    </div>
                  </div>
                  <ul className="flex flex-wrap gap-x-3 text-sm text-texto-secundario">
                    {partes.map((s) => (
                      <li key={s.estado}>
                        <Link
                          viewTransition
                          to={rutaInventario({ empresa, estado: s.estado })}
                          aria-label={`${nombre}: ${formatoNumero(s.n)} en ${ETIQUETA_ESTADO[s.estado]}`}
                          className="inline-flex min-h-6 items-center gap-1.5 whitespace-nowrap hover:text-marca-azul hover:underline"
                        >
                          <span
                            aria-hidden="true"
                            className={clsx('size-2 rounded-sm', RELLENO[s.estado])}
                          />
                          {ETIQUETA_ESTADO[s.estado]} {formatoNumero(s.n)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Bloque>
  )
}
