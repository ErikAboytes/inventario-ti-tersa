// Piezas que comparten los pasos del asistente de entrega (P-21).
import { Pencil } from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import { Link, useLocation } from 'react-router'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { detalleEstado, ETIQUETA_CATEGORIA } from '@/features/equipos/esquema'
import type { Borrador } from '../borrador'
import type { EquipoEntrega } from '../datos'
import { rutaEditarDesdeEntrega } from '../edicionEquipo'

/** Cambia el borrador de la entrega. */
export type Cambiar = Dispatch<SetStateAction<Borrador>>

/**
 * Un equipo en una línea desde sm. En el teléfono, dos líneas compactas: modelo y serie arriba, categoría y
 * estado abajo, para que el botón quepa a la derecha.
 */
export function FilaEquipo({ e }: { e: EquipoEntrega }) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="order-3 text-sm text-texto-secundario sm:order-none">
        {e.categoria ? ETIQUETA_CATEGORIA[e.categoria] : ''}
      </span>
      <span className="order-1 min-w-0 truncate sm:order-none">
        {[e.marca, e.modelo].filter(Boolean).join(' ')}
      </span>
      <span className="order-1 font-mono text-sm sm:order-none">{e.serie}</span>
      <span aria-hidden="true" className="order-2 basis-full sm:hidden" />
      {e.estado ? (
        <span className="order-3 sm:order-none">
          <StatusBadge estado={e.estado} detalle={detalleEstado(e)} />
        </span>
      ) : null}
    </div>
  )
}

/** Abre la edición del equipo y, al guardar o cancelar, regresa a este mismo paso de la entrega. */
export function EditarEquipo({ e }: { e: EquipoEntrega }) {
  const { pathname, search } = useLocation()
  return (
    <Link
      to={rutaEditarDesdeEntrega(e.id!, pathname + search)}
      aria-label={`Editar datos de ${e.serie}`}
      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-control px-3 text-sm font-medium text-marca-azul transition-colors duration-150 hover:bg-marca-azul-50"
    >
      <Pencil aria-hidden="true" className="size-4" />
      <span className="hidden sm:inline">Editar</span>
    </Link>
  )
}
