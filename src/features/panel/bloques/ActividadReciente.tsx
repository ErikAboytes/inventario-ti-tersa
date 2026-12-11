// 5. Actividad reciente.
import clsx from 'clsx'
import { useContext } from 'react'
import { Link } from 'react-router'
import { ETIQUETA_MOVIMIENTO, fechaHora } from '@/features/equipos/historial'
import { ETIQUETA_ESTADO } from '@/lib/estados'
import { retraso, useRecienLlegados } from '@/lib/movimiento'
import type { MetricasPanel } from '../datos'
import { Bloque } from './comunes'
import { EntradaPanel } from './entrada'

export function ActividadReciente({ m }: { m: MetricasPanel }) {
  // Al actualizar, lo que llegó desde la última vista se resalta un momento.
  const nuevos = useRecienLlegados(m.actividad.map((a) => a.id))
  const conEntrada = useContext(EntradaPanel)
  return (
    <Bloque
      titulo="Actividad reciente"
      pregunta="¿Qué se movió?"
      accion={
        <Link
          viewTransition
          to="/historial"
          className="text-sm text-marca-azul underline underline-offset-4"
        >
          Ver historial
        </Link>
      }
    >
      {m.actividad.length ? (
        <ol className="flex flex-col divide-y divide-borde">
          {m.actividad.map((a, i) => (
            <li
              key={a.id}
              style={retraso(i)}
              className={clsx(
                'flex flex-col gap-0.5 py-2 text-sm',
                nuevos.has(a.id)
                  ? 'motion-safe:animate-llegar'
                  : conEntrada && 'motion-safe:animate-aparecer',
              )}
            >
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{ETIQUETA_MOVIMIENTO[a.tipo]}</span>
                {a.folio ? <span className="font-mono">{a.folio}</span> : null}
                <Link
                  viewTransition
                  to={`/equipos/${a.equipo_id}`}
                  className="font-mono text-marca-azul hover:underline"
                >
                  {a.serie}
                </Link>
                {a.tipo === 'cambio_estado' && a.estado_anterior && a.estado_nuevo ? (
                  <span>
                    {ETIQUETA_ESTADO[a.estado_anterior]} → {ETIQUETA_ESTADO[a.estado_nuevo]}
                  </span>
                ) : null}
              </p>
              <p className="text-texto-secundario">
                <time dateTime={a.creado_en}>{fechaHora(a.creado_en)}</time>
                {a.colaborador_nombre ? ` · ${a.colaborador_nombre}` : ''}
                {a.autor ? ` · por ${a.autor}` : ''}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-texto-secundario">
          Aún no hay movimientos hechos en el sistema. Los de la migración están en el historial.
        </p>
      )}
    </Bloque>
  )
}
