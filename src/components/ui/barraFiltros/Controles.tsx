// Controles de cada tipo de filtro de BarraFiltros (select, múltiple, fecha y casilla).
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useContext } from 'react'
import type { Opcion } from '../Campos'
import type { DefFiltro } from '../filtros'
import { VarianteFiltro } from './variante'

export function ControlFiltro({
  def,
  valor,
  alCambiar,
}: {
  def: DefFiltro
  valor: string | undefined
  alCambiar: (valor: string | null) => void
}) {
  const props = { etiqueta: def.etiqueta, valor, alCambiar }
  switch (def.tipo ?? 'select') {
    case 'multiple':
      return <FiltroMultiple {...props} opciones={def.opciones ?? []} />
    case 'fecha':
      return <FiltroFecha {...props} min={def.min} max={def.max} />
    case 'casilla':
      return <FiltroCasilla {...props} valorCasilla={def.valorCasilla ?? '1'} />
    default:
      return <FiltroSelect {...props} opciones={def.opciones ?? []} />
  }
}

type PropsFiltro = {
  etiqueta: string
  valor: string | undefined
  alCambiar: (valor: string | null) => void
}

const CONTROL = 'min-h-10 rounded-control border bg-superficie text-sm'
const borde = (activo: boolean) => (activo ? 'border-marca-azul' : 'border-borde-control')
// El <select>/<input> invisible recibe el foco: el anillo se dibuja en su contenedor.
const ANILLO =
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marca-azul'

/** Select nativo. Compacto: «Categoría: Laptop ▾» con el select transparente encima. */
function FiltroSelect({
  etiqueta,
  valor,
  opciones,
  alCambiar,
}: PropsFiltro & { opciones: Opcion[] }) {
  const variante = useContext(VarianteFiltro)
  const seleccion = opciones.find((o) => o.valor === valor)?.texto
  const select = (clase: string) => (
    <select
      aria-label={etiqueta}
      value={valor ?? ''}
      onChange={(e) => alCambiar(e.target.value || null)}
      className={clase}
    >
      <option value="">Todos</option>
      {opciones.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.texto}
        </option>
      ))}
    </select>
  )

  if (variante === 'apilada') {
    return (
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{etiqueta}</span>
        {select(clsx(CONTROL, borde(Boolean(valor)), 'w-full px-3'))}
      </label>
    )
  }
  return (
    <span
      className={clsx(
        CONTROL,
        borde(Boolean(valor)),
        ANILLO,
        'relative inline-flex max-w-64 min-w-0 items-center gap-1.5 px-3',
      )}
    >
      <span aria-hidden="true" className="whitespace-nowrap text-texto-secundario">
        {etiqueta}:
      </span>
      <span aria-hidden="true" className={clsx('truncate', valor && 'font-medium text-marca-azul')}>
        {seleccion ?? 'Todos'}
      </span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-texto-secundario" />
      {select('absolute inset-0 w-full cursor-pointer opacity-0')}
    </span>
  )
}

/**
 * Varios valores (p. ej. Estado), separados por coma en la URL. Compacto: casillas dentro de un <details>
 * (Enter o Espacio lo abren, Escape lo cierra). Apilado: las casillas a la vista.
 */
function FiltroMultiple({
  etiqueta,
  valor,
  opciones,
  alCambiar,
}: PropsFiltro & { opciones: Opcion[] }) {
  const variante = useContext(VarianteFiltro)
  const elegidos = new Set(valor ? valor.split(',') : [])
  const resumen =
    elegidos.size === 0
      ? 'Todos'
      : elegidos.size === 1
        ? (opciones.find((o) => elegidos.has(o.valor))?.texto ?? '1 elegido')
        : `${elegidos.size} elegidos`

  function alternar(v: string) {
    const nuevos = new Set(elegidos)
    if (nuevos.has(v)) nuevos.delete(v)
    else nuevos.add(v)
    // Se conserva el orden de las opciones para que la URL sea estable.
    alCambiar(
      opciones
        .filter((o) => nuevos.has(o.valor))
        .map((o) => o.valor)
        .join(',') || null,
    )
  }

  const casillas = (clase: string) => (
    <fieldset className={clase}>
      <legend className={variante === 'apilada' ? 'mb-1 text-sm font-medium' : 'sr-only'}>
        {etiqueta}
      </legend>
      {opciones.map((o) => (
        <label
          key={o.valor}
          className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-fondo"
        >
          <input
            type="checkbox"
            checked={elegidos.has(o.valor)}
            onChange={() => alternar(o.valor)}
            className="size-4 accent-marca-azul"
          />
          {o.texto}
        </label>
      ))}
    </fieldset>
  )

  if (variante === 'apilada') return casillas('flex flex-col sm:col-span-2')

  return (
    // Mismo «name»: abrir uno cierra el otro, para que dos listas vecinas no se encimen.
    <details
      name="filtro-multiple"
      className="group relative shrink-0"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
      }}
    >
      <summary
        aria-label={`${etiqueta}: ${resumen}`}
        className={clsx(
          CONTROL,
          borde(elegidos.size > 0),
          'flex cursor-pointer list-none items-center gap-1.5 px-3 whitespace-nowrap [&::-webkit-details-marker]:hidden',
        )}
      >
        <span className="text-texto-secundario">{etiqueta}:</span>
        <span className={clsx(elegidos.size && 'font-medium text-marca-azul')}>{resumen}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 text-texto-secundario transition-transform group-open:rotate-180"
        />
      </summary>
      {casillas(
        'absolute z-20 mt-1 flex min-w-48 flex-col gap-1 rounded-control border border-borde bg-superficie p-2 shadow-lg',
      )}
    </details>
  )
}

/** Fecha ISO. Compacto: «Desde [dd/mm/aaaa]» en un solo control. */
function FiltroFecha({
  etiqueta,
  valor,
  alCambiar,
  min,
  max,
}: PropsFiltro & { min?: string; max?: string }) {
  const variante = useContext(VarianteFiltro)
  const input = (clase: string) => (
    <input
      type="date"
      value={valor ?? ''}
      min={min}
      max={max}
      onChange={(e) => alCambiar(e.target.value || null)}
      className={clase}
    />
  )
  if (variante === 'apilada') {
    return (
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{etiqueta}</span>
        {input(clsx(CONTROL, borde(Boolean(valor)), 'w-full px-3'))}
      </label>
    )
  }
  return (
    <label
      className={clsx(
        CONTROL,
        borde(Boolean(valor)),
        ANILLO,
        'inline-flex shrink-0 items-center gap-1.5 pl-3',
      )}
    >
      <span className="whitespace-nowrap text-texto-secundario">{etiqueta}</span>
      {input('min-h-9 bg-transparent pr-2 outline-none')}
    </label>
  )
}

/** Casilla de vista (p. ej. «Agrupar por empresa»). */
function FiltroCasilla({
  etiqueta,
  valor,
  alCambiar,
  valorCasilla,
}: PropsFiltro & { valorCasilla: string }) {
  const variante = useContext(VarianteFiltro)
  return (
    <label
      className={clsx(
        'flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium',
        variante === 'apilada' && 'sm:col-span-2',
      )}
    >
      <input
        type="checkbox"
        checked={valor === valorCasilla}
        onChange={(e) => alCambiar(e.target.checked ? valorCasilla : null)}
        className="size-5 accent-marca-azul"
      />
      {etiqueta}
    </label>
  )
}
