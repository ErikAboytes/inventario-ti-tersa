// 2. Requiere atención.
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import type { MetricasPanel } from '../datos'
import { elementosAtencion } from '../logica'
import { Bloque, Numero } from './comunes'

export function RequiereAtencion({ m }: { m: MetricasPanel }) {
  const elementos = elementosAtencion(m.atencion)
  return (
    <Bloque titulo="Requiere atención" pregunta="¿Qué hay que resolver?">
      {elementos.length ? (
        <ul className="flex flex-col divide-y divide-borde">
          {elementos.map((e) => (
            <li key={e.clave}>
              <Link
                viewTransition
                to={e.ruta}
                className="group flex items-center gap-4 py-2.5 hover:text-marca-azul"
              >
                <span className="w-14 text-right text-xl font-semibold tabular-nums">
                  <Numero valor={e.cantidad} />
                </span>
                <span className="flex-1">{e.texto}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 text-texto-secundario transition-[color,translate] duration-150 ease-entrada group-hover:text-marca-azul motion-safe:group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-texto-secundario">Nada pendiente.</p>
      )}
    </Bloque>
  )
}
