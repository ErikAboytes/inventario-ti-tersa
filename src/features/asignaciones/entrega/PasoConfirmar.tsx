// Paso 4 del asistente de entrega: resumen antes de registrar.
import { Dato } from '@/components/ui/Tarjeta'
import { fechaCorta, oGuion } from '@/lib/formato'
import type { Borrador } from '../borrador'
import { EditarEquipo, FilaEquipo } from './comunes'

export function PasoConfirmar({ b, unidad }: { b: Borrador; unidad?: string }) {
  const c = b.colaborador!
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Dato titulo="Recibe">
          {c.nombre_completo}
          {c.puesto ? <span className="text-texto-secundario"> · {c.puesto}</span> : null}
        </Dato>
        <Dato titulo="Unidad de negocio">{oGuion(c.unidad?.nombre ?? unidad)}</Dato>
        <Dato titulo="Fecha de asignación y lugar">
          {fechaCorta(b.fecha)} · {b.firmas.lugar}
        </Dato>
        <Dato titulo="Firmas">
          Entrega: {b.firmas.entrega_nombre}
          {b.firmas.entrega_puesto ? ` (${b.firmas.entrega_puesto})` : ''}
          <br />
          Recibe: {b.firmas.recibe_nombre}
          {b.firmas.recibe_puesto ? ` (${b.firmas.recibe_puesto})` : ''}
        </Dato>
        {b.observaciones.trim() ? <Dato titulo="Observaciones">{b.observaciones}</Dato> : null}
      </dl>
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Equipos ({b.equipos.length})</h3>
        <ul className="flex flex-col divide-y divide-borde rounded-control border border-borde">
          {b.equipos.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <FilaEquipo e={e} />
              <EditarEquipo e={e} />
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-texto-secundario">
        ¿Un dato del equipo está mal? Usa «Editar» antes de registrar: la carta custodia sale con
        los datos guardados.
      </p>
      <p className="text-sm text-texto-secundario">
        Al registrar se genera el folio de la carta custodia (CC-AA-NNNN), los equipos pasan a
        «Asignado» y se mueven a la ubicación del colaborador.
      </p>
    </div>
  )
}
