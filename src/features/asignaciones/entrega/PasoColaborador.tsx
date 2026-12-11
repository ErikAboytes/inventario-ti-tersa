// Paso 1 del asistente de entrega: elegir al colaborador que recibe.
import clsx from 'clsx'
import { ChevronDown, Plus } from 'lucide-react'
import { useDeferredValue, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { CampoSelect, CampoTexto } from '@/components/ui/Campos'
import { FormularioColaborador } from '@/features/colaboradores/FormularioColaborador'
import { mensajeDeError } from '@/lib/errores'
import { normalizar } from '@/lib/texto'
import { conColaborador, type Borrador } from '../borrador'
import {
  traerColaboradorEntrega,
  useBuscarColaboradores,
  useColaboradoresActivos,
  useEquiposDeColaborador,
  type ColaboradorEntrega,
} from '../datos'
import type { Cambiar } from './comunes'

export function PasoColaborador({
  b,
  setB,
  unidades,
}: {
  b: Borrador
  setB: Cambiar
  unidades: { valor: string; texto: string }[]
}) {
  const [texto, setTexto] = useState('')
  const buscado = useDeferredValue(texto)
  const resultados = useBuscarColaboradores(buscado)
  // Lista desplegable con todos los activos, para elegir sin escribir. Se pide al abrirla por primera vez.
  const [abierta, setAbierta] = useState(false)
  const todos = useColaboradoresActivos(abierta)
  const listaId = useId()
  const lista = useRef<HTMLDivElement>(null)
  const [nuevo, setNuevo] = useState(false)
  const actuales = useEquiposDeColaborador(b.colaborador?.id)
  const c = b.colaborador

  if (c) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-control bg-fondo p-4">
          <div className="flex flex-col gap-1">
            <p className="text-lg font-semibold">{c.nombre_completo}</p>
            <p className="text-sm text-texto-secundario">
              {[c.puesto, c.unidad?.nombre, c.ubicacion?.nombre].filter(Boolean).join(' · ') ||
                'Sin puesto ni ubicación registrados'}
            </p>
            {actuales.data?.length ? (
              <p className="text-sm">
                Ya tiene {actuales.data.length}{' '}
                {actuales.data.length === 1 ? 'equipo asignado' : 'equipos asignados'}:{' '}
                {actuales.data.map((e) => e.serie).join(', ')}
              </p>
            ) : (
              <p className="text-sm text-texto-secundario">No tiene equipos asignados.</p>
            )}
          </div>
          <Button variante="secundario" onClick={() => setB((x) => conColaborador(x, null))}>
            Cambiar
          </Button>
        </div>
        {!c.unidad_negocio_id ? (
          <CampoSelect
            etiqueta="Unidad de negocio"
            required
            opciones={unidades}
            value={b.unidadNegocioId}
            onChange={(e) => setB((x) => ({ ...x, unidadNegocioId: e.target.value }))}
            ayuda="El colaborador no la tiene registrada. Se imprime en la carta y se guardará en su ficha."
            className="max-w-md"
          />
        ) : null}
      </div>
    )
  }

  const elegir = (r: ColaboradorEntrega) => setB((x) => conColaborador(x, r))
  const conTexto = buscado.trim().length >= 2
  // Con menos de 2 letras, la lista completa (si se desplegó) se filtra aquí mismo con lo escrito.
  const filtro = normalizar(texto.trim())
  const listaFiltrada = (todos.data ?? []).filter(
    (r) =>
      !filtro ||
      normalizar(
        [r.nombre_completo, r.puesto, r.numero_empleado].filter(Boolean).join(' '),
      ).includes(filtro),
  )
  const verLista = abierta && !conTexto

  function teclasCampo(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!verLista && !conTexto) setAbierta(true)
      else enfocarOpcion(lista.current, 0)
    } else if (e.key === 'Escape' && abierta) {
      e.preventDefault()
      setAbierta(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <CampoTexto
        etiqueta="Buscar colaborador"
        type="search"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onClick={() => setAbierta(true)}
        onKeyDown={teclasCampo}
        ayuda="Nombre, puesto o número de empleado, o despliega la lista para elegir. Solo aparecen colaboradores activos."
        autoComplete="off"
        role="combobox"
        aria-expanded={verLista || conTexto}
        aria-controls={listaId}
        accesorio={
          <button
            type="button"
            aria-label={
              verLista ? 'Ocultar la lista de colaboradores' : 'Ver todos los colaboradores'
            }
            aria-expanded={verLista}
            aria-controls={listaId}
            onClick={() => setAbierta((a) => !a)}
            className="inline-flex size-9 items-center justify-center rounded-control text-texto-secundario hover:bg-marca-azul-50 hover:text-tinta"
          >
            <ChevronDown
              aria-hidden="true"
              className={clsx('size-5 transition-transform duration-150', verLista && 'rotate-180')}
            />
          </button>
        }
      />
      <div id={listaId} ref={lista} onKeyDown={teclasLista}>
        {conTexto ? (
          resultados.data?.length ? (
            <ul
              aria-label="Colaboradores encontrados"
              className="flex flex-col divide-y divide-borde"
            >
              {resultados.data.map((r) => (
                <li key={r.id}>
                  <OpcionColaborador colaborador={r} alElegir={elegir} />
                </li>
              ))}
            </ul>
          ) : resultados.isFetching ? (
            <p className="text-sm text-texto-secundario">Buscando…</p>
          ) : (
            <p className="text-sm text-texto-secundario">
              No hay colaboradores activos con ese texto.
            </p>
          )
        ) : verLista ? (
          todos.isPending ? (
            <p role="status" className="text-sm text-texto-secundario">
              Cargando colaboradores…
            </p>
          ) : todos.error ? (
            <p role="alert" className="text-sm text-no-localizado">
              {mensajeDeError(todos.error)}
            </p>
          ) : (
            <div className="flex flex-col gap-2 motion-safe:animate-desplegar">
              <p className="text-sm text-texto-secundario" aria-live="polite">
                {listaFiltrada.length === 1
                  ? '1 colaborador activo'
                  : `${formatoNumero.format(listaFiltrada.length)} colaboradores activos`}
                , en orden alfabético.
              </p>
              {listaFiltrada.length ? (
                <ul
                  aria-label="Todos los colaboradores activos"
                  className="flex max-h-80 flex-col divide-y divide-borde overflow-y-auto overscroll-contain rounded-control border border-borde"
                >
                  {listaFiltrada.map((r) => (
                    <li key={r.id}>
                      <OpcionColaborador colaborador={r} alElegir={elegir} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )
        ) : null}
      </div>
      <Button variante="secundario" className="self-start" onClick={() => setNuevo(true)}>
        <Plus aria-hidden="true" className="size-4" /> Nuevo colaborador
      </Button>
      {nuevo ? (
        <FormularioColaborador
          alCerrar={() => setNuevo(false)}
          alGuardar={(id) => {
            traerColaboradorEntrega(id).then((r) => r && setB((x) => conColaborador(x, r)))
          }}
        />
      ) : null}
    </div>
  )
}

const formatoNumero = new Intl.NumberFormat('es-MX')

/** Lleva el foco a la opción `i` de la lista de colaboradores (las opciones son botones). */
function enfocarOpcion(contenedor: HTMLElement | null, i: number) {
  const opciones = [...(contenedor?.querySelectorAll<HTMLElement>('button[data-opcion]') ?? [])]
  opciones[(i + opciones.length) % opciones.length]?.focus()
}

/** Flechas para moverse entre colaboradores; Escape regresa al campo de búsqueda. */
function teclasLista(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Escape') return
  e.preventDefault()
  const contenedor = e.currentTarget
  if (e.key === 'Escape') {
    contenedor.parentElement?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus()
    return
  }
  const opciones = [...contenedor.querySelectorAll<HTMLElement>('button[data-opcion]')]
  const i = opciones.indexOf(document.activeElement as HTMLElement)
  enfocarOpcion(contenedor, e.key === 'ArrowDown' ? i + 1 : i - 1)
}

function OpcionColaborador({
  colaborador: r,
  alElegir,
}: {
  colaborador: ColaboradorEntrega
  alElegir: (r: ColaboradorEntrega) => void
}) {
  return (
    <button
      type="button"
      data-opcion
      onClick={() => alElegir(r)}
      className="flex w-full flex-col items-start gap-0.5 rounded-control px-3 py-2.5 text-left transition-colors duration-150 hover:bg-marca-azul-50 focus-visible:bg-marca-azul-50"
    >
      <span className="font-medium">{r.nombre_completo}</span>
      <span className="text-sm text-texto-secundario">
        {[r.puesto, r.ubicacion?.nombre, r.numero_empleado].filter(Boolean).join(' · ') ||
          'Sin datos adicionales'}
      </span>
    </button>
  )
}
