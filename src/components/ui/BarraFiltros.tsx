import { Search, X } from 'lucide-react'
import { useEsEscritorio } from '@/lib/useEsEscritorio'
import { ControlFiltro } from './barraFiltros/Controles'
import { MasFiltros, PanelFiltros } from './barraFiltros/Paneles'
import { chipsDeFiltros, type DefFiltro } from './filtros'
import { useTextoBusqueda } from './useTextoBusqueda'

export type { DefFiltro } from './filtros'

type Props = {
  q: string
  alBuscar: (q: string) => void
  placeholder: string
  /** El campo solo se ve en el teléfono: en escritorio busca la barra superior. */
  busquedaSoloMovil?: boolean
  filtros?: DefFiltro[]
  valores?: Record<string, string>
  alCambiar?: (param: string, valor: string | null) => void
  alLimpiar: () => void
  /** Resultados con los filtros actuales, para «Ver N resultados» en el teléfono. */
  total?: number
}

/**
 * FilterBar del doc 04 §8. Escritorio: búsqueda, filtros principales y «Más filtros (N)» en una línea.
 * Teléfono: búsqueda y «Filtros (N)», que abre un panel desde abajo. Los filtros activos se ven como chips
 * que se quitan con ×. Cada filtro se pinta en un solo lugar según el ancho (sin ids duplicados).
 */
export function BarraFiltros({
  q,
  alBuscar,
  placeholder,
  busquedaSoloMovil = false,
  filtros = [],
  valores = {},
  alCambiar = () => {},
  alLimpiar,
  total,
}: Props) {
  const esEscritorio = useEsEscritorio()
  const chips = chipsDeFiltros(filtros, valores)
  const principales = filtros.filter((f) => f.principal)
  const secundarios = filtros.filter((f) => !f.principal)
  const activosSecundarios = chips.filter((c) => secundarios.some((f) => f.param === c.param))
  const controles = (defs: DefFiltro[]) =>
    defs.map((d) => (
      <ControlFiltro
        key={d.param}
        def={d}
        valor={valores[d.param]}
        alCambiar={(v) => alCambiar(d.param, v)}
      />
    ))

  return (
    <div role="search" className="flex flex-col gap-3">
      {/* Desde tablet, una sola fila: la búsqueda y los selects se encogen antes que partirse en dos. */}
      <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
        {!(esEscritorio && busquedaSoloMovil) ? (
          <CampoBusqueda q={q} alBuscar={alBuscar} placeholder={placeholder} />
        ) : null}
        {esEscritorio ? (
          <>
            {controles(principales)}
            {secundarios.length ? (
              <MasFiltros activos={activosSecundarios.length}>{controles(secundarios)}</MasFiltros>
            ) : null}
          </>
        ) : filtros.length ? (
          <PanelFiltros activos={chips.length} total={total} alLimpiar={alLimpiar}>
            {controles(filtros)}
          </PanelFiltros>
        ) : null}
      </div>
      {chips.length ? (
        <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 md:flex-wrap md:overflow-visible">
          <span className="sr-only">Filtros activos:</span>
          {chips.map((c) => (
            <button
              key={c.param}
              type="button"
              onClick={() => alCambiar(c.param, null)}
              aria-label={`Quitar filtro ${c.texto}`}
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-marca-azul bg-marca-azul-50 px-3 text-sm font-medium whitespace-nowrap text-marca-azul transition-colors duration-150 hover:bg-superficie motion-safe:animate-aparecer"
            >
              {c.texto}
              <X aria-hidden="true" className="size-3.5" />
            </button>
          ))}
          <button
            type="button"
            onClick={alLimpiar}
            className="min-h-8 shrink-0 px-2 text-sm font-medium whitespace-nowrap text-marca-azul underline underline-offset-4"
          >
            Limpiar todo
          </button>
        </div>
      ) : null}
    </div>
  )
}

function CampoBusqueda({
  q,
  alBuscar,
  placeholder,
}: Pick<Props, 'q' | 'alBuscar' | 'placeholder'>) {
  const [texto, setTexto] = useTextoBusqueda(q, alBuscar)
  return (
    <div className="relative min-w-40 flex-1 basis-56 md:max-w-sm">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-texto-secundario"
      />
      <input
        type="search"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        aria-label={placeholder}
        placeholder={placeholder}
        className="min-h-10 w-full rounded-control border border-borde-control bg-superficie pr-3 pl-10 placeholder:text-texto-secundario"
      />
    </div>
  )
}
