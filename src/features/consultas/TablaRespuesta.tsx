import clsx from 'clsx'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { ESTADOS, ETIQUETA_ESTADO } from '@/lib/estados'
import { useEsEscritorio } from '@/lib/useEsEscritorio'
import type { RespuestaConsulta } from './datos'

type Tabla = NonNullable<RespuestaConsulta['tabla']>
type Fila = Tabla['filas'][number]

const MONO = new Set(['Serie', 'Folio', 'Operación'])
const NUMERO = new Set(['Cantidad', 'Equipos', 'Equipos activos'])

/** Hasta 10 filas, sin orden ni paginación: para eso está Inventario. En el teléfono, tarjetas. */
export function TablaRespuesta({ tabla, titulo }: { tabla: Tabla; titulo: string }) {
  const escritorio = useEsEscritorio()
  const { columnas, filas } = tabla
  // La serie o el folio llevan a su ficha, estén o no en la primera columna.
  const conEnlace = Math.max(
    0,
    columnas.findIndex((c) => MONO.has(c)),
  )
  const celda = (f: Fila, i: number) => (
    <Celda columna={columnas[i]} texto={f.celdas[i]} url={i === conEnlace ? f.enlace : undefined} />
  )

  // Con dos columnas (los conteos por grupo) la tabla cabe en el teléfono.
  if (!escritorio && columnas.length > 2)
    return (
      <ul aria-label={titulo} className="flex flex-col divide-y divide-borde border-y border-borde">
        {filas.map((f, n) => (
          <li key={f.enlace ?? n} className="flex flex-col gap-1 py-3 text-sm">
            <p className="text-base">{celda(f, conEnlace)}</p>
            <dl className="flex flex-col gap-1">
              {columnas.map((c, i) =>
                i === conEnlace || f.celdas[i] === '—' ? null : (
                  <div key={c} className="flex flex-wrap gap-x-2">
                    <dt className="text-texto-secundario">{c}</dt>
                    <dd className="min-w-0 break-words">{celda(f, i)}</dd>
                  </div>
                ),
              )}
            </dl>
          </li>
        ))}
      </ul>
    )

  return (
    <div className="overflow-x-auto">
      <table className={clsx('text-left text-sm', columnas.length > 2 ? 'w-full' : 'min-w-72')}>
        <caption className="sr-only">{titulo}</caption>
        <thead className="border-b border-borde text-texto-secundario">
          <tr>
            {columnas.map((c) => (
              <th
                key={c}
                scope="col"
                className={clsx('py-2 pr-4 font-medium last:pr-0', NUMERO.has(c) && 'text-right')}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {filas.map((f, n) => (
            <tr key={f.enlace ?? n}>
              {columnas.map((c, i) => (
                <td
                  key={c}
                  className={clsx(
                    'py-2 pr-4 last:pr-0',
                    NUMERO.has(c) && 'text-right tabular-nums',
                    c === 'Fecha' && 'whitespace-nowrap tabular-nums',
                  )}
                >
                  {celda(f, i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Celda({ columna, texto, url }: { columna: string; texto: string; url?: string }) {
  if (columna === 'Estado') {
    const estado = ESTADOS.find((e) => ETIQUETA_ESTADO[e] === texto)
    if (estado) return <StatusBadge estado={estado} />
  }
  const mono = MONO.has(columna) && 'font-mono'
  return url ? (
    <Link
      to={url}
      viewTransition
      className={clsx('font-medium text-marca-azul hover:underline', mono)}
    >
      {texto}
    </Link>
  ) : (
    <span className={clsx(mono)}>{texto}</span>
  )
}
