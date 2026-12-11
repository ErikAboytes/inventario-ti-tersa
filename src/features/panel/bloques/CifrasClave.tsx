// 1. Cifras clave del panel.
import clsx from 'clsx'
import { useContext } from 'react'
import { Link } from 'react-router'
import { retraso } from '@/lib/movimiento'
import type { MetricasPanel } from '../datos'
import { ESTADOS_ACTIVOS, porcentaje, rutaInventario, tendenciaNoLocalizados } from '../logica'
import { Numero } from './comunes'
import { EntradaPanel } from './entrada'

export function CifrasClave({ m }: { m: MetricasPanel }) {
  const c = m.cifras
  const tendencia = tendenciaNoLocalizados(
    c.no_localizados,
    c.no_localizados_mes_anterior,
    m.calculado_en,
  )
  return (
    <section aria-label="Cifras clave">
      {/* 2 × 2 desde el celular: «Requiere atención» queda a la vista sin tanto desplazamiento. */}
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Cifra
          orden={0}
          etiqueta="Equipos activos"
          valor={c.activos}
          contexto="sin desactivados"
          ruta={rutaInventario({ estado: ESTADOS_ACTIVOS.join(',') })}
        />
        <Cifra
          orden={1}
          etiqueta="Asignados"
          valor={c.asignados}
          contexto={`${porcentaje(c.asignados, c.activos)} del activo`}
          ruta={rutaInventario({ estado: 'asignado' })}
        />
        <Cifra
          orden={2}
          etiqueta="Disponibles para entregar"
          valor={c.stock}
          contexto="en Stock"
          ruta={rutaInventario({ estado: 'stock' })}
        />
        <Cifra
          orden={3}
          etiqueta="No localizados"
          valor={c.no_localizados}
          contexto={tendencia.texto}
          tono={tendencia.mejora === null ? undefined : tendencia.mejora ? 'bien' : 'mal'}
          ruta={rutaInventario({ estado: 'no_localizado' })}
        />
      </ul>
    </section>
  )
}

function Cifra({
  orden,
  etiqueta,
  valor,
  contexto,
  ruta,
  tono,
}: {
  orden: number
  etiqueta: string
  valor: number
  contexto: string
  ruta: string
  tono?: 'bien' | 'mal'
}) {
  return (
    <li
      className={clsx(useContext(EntradaPanel) && 'motion-safe:animate-aparecer')}
      style={retraso(orden)}
    >
      <Link
        viewTransition
        to={ruta}
        className="flex h-full flex-col gap-1 rounded-tarjeta border border-borde bg-superficie p-4 transition-[border-color,translate] duration-150 ease-entrada hover:border-marca-azul motion-safe:hover:-translate-y-0.5 sm:p-5"
      >
        <span className="text-sm text-texto-secundario">{etiqueta}</span>
        <span className="text-2xl font-semibold text-tinta tabular-nums sm:text-3xl">
          <Numero valor={valor} />
        </span>
        <span
          className={clsx(
            'text-sm',
            tono === 'bien' && 'font-medium text-stock',
            tono === 'mal' && 'font-medium text-no-localizado',
            !tono && 'text-texto-secundario',
          )}
        >
          {contexto}
        </span>
      </Link>
    </li>
  )
}
