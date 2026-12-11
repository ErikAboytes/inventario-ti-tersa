// Paso 3 del asistente de entrega: fecha, firmas y observaciones de la carta custodia.
import { CampoArea, CampoTexto } from '@/components/ui/Campos'
import type { Borrador } from '../borrador'
import { CamposFirma } from '../CamposFirma'
import {
  avisoFechaAsignacion,
  maximoFechaAsignacion,
  minimoFechaAsignacion,
} from '../fechaAsignacion'
import type { Cambiar } from './comunes'

export function PasoDatos({ b, setB }: { b: Borrador; setB: Cambiar }) {
  return (
    <div className="flex flex-col gap-5">
      <CamposFirma
        valores={b.firmas}
        alCambiar={(c) => setB((x) => ({ ...x, firmas: { ...x.firmas, ...c } }))}
        lugarJuntoAFecha
        antes={
          <CampoTexto
            etiqueta="Fecha de asignación"
            type="date"
            required
            min={minimoFechaAsignacion()}
            max={maximoFechaAsignacion()}
            value={b.fecha}
            onChange={(e) => setB((x) => ({ ...x, fecha: e.target.value }))}
            ayuda={
              avisoFechaAsignacion(b.fecha) ??
              'Es la fecha de la carta custodia. Puede ser anterior o posterior a hoy (hasta un año).'
            }
          />
        }
      />
      <CampoArea
        etiqueta="Observaciones"
        value={b.observaciones}
        maxLength={1000}
        onChange={(e) => setB((x) => ({ ...x, observaciones: e.target.value }))}
        ayuda="Opcional. Se imprimen en la carta."
      />
    </div>
  )
}
