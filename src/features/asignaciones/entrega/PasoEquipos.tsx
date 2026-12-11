// Paso 2 del asistente de entrega: agregar equipos (búsqueda, escaneo o lista de disponibles).
import clsx from 'clsx'
import { Check, ScanLine, X } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { CampoCasilla, CampoSelect, CampoTexto } from '@/components/ui/Campos'
import { DialogoEscaner } from '@/features/busqueda/DialogoEscaner'
import { destinoBusqueda } from '@/features/busqueda/destino'
import { OPCIONES_CATEGORIA } from '@/features/equipos/esquema'
import { mensajeDeError } from '@/lib/errores'
import { hayCamara } from '@/lib/escaner'
import { ESTADOS_ASIGNABLES, ETIQUETA_ESTADO } from '@/lib/estados'
import { useRecienLlegados } from '@/lib/movimiento'
import { conEquipo, sinEquipo, type Borrador } from '../borrador'
import {
  traerEquipoEntrega,
  useBuscarEquiposEntrega,
  useEquiposEntregables,
  POR_TANDA_ENTREGABLES,
  type EquipoEntrega,
} from '../datos'
import { EditarEquipo, FilaEquipo, type Cambiar } from './comunes'

/** Por qué no se puede entregar un equipo encontrado por serie (doc 04 P-21). */
function motivoNoAsignable(e: EquipoEntrega): string {
  if (e.estado === 'asignado')
    return `Ya está asignado a ${e.colaborador_nombre ?? 'otro colaborador'}${e.asignacion_folio ? `, folio ${e.asignacion_folio}` : ''}. Registra primero su devolución.`
  if (e.estado === 'desactivado')
    return `Está desactivado${e.motivo_desactivacion ? `: ${e.motivo_desactivacion}` : ''}.`
  return `Está en «${ETIQUETA_ESTADO[e.estado!]}».`
}

export function PasoEquipos({ b, setB }: { b: Borrador; setB: Cambiar }) {
  // Lo que se agrega mientras se está en el paso llega resaltado; lo del borrador no.
  const recienAgregados = useRecienLlegados(b.equipos.map((e) => e.id))
  const [texto, setTexto] = useState('')
  const buscado = useDeferredValue(texto)
  const resultados = useBuscarEquiposEntrega(buscado)
  const agregados = new Set(b.equipos.map((e) => e.id))
  const buscando = buscado.trim().length >= 3
  const asignables = buscando ? (resultados.data?.asignables ?? []) : []
  const noAsignables = buscando ? (resultados.data?.noAsignables ?? []) : []
  const [escaneando, setEscaneando] = useState(false)
  // Resultado de un QR escaneado que no se pudo agregar (el de serie lo da la búsqueda).
  const [avisoQr, setAvisoQr] = useState<string | null>(null)

  function agregar(e: EquipoEntrega) {
    setB((x) => conEquipo(x, e))
    setTexto('')
    setAvisoQr(null)
  }

  /** El QR de la etiqueta trae el id: se agrega directo. Un código de barras de serie se busca como texto. */
  async function alEscanear(valor: string) {
    setAvisoQr(null)
    const destino = destinoBusqueda(valor)
    if (!destino) return
    if (destino.tipo === 'texto') {
      setTexto(destino.texto)
      return
    }
    try {
      const e = await traerEquipoEntrega(destino.id)
      if (!e) setAvisoQr('El QR no corresponde a ningún equipo del inventario.')
      else if (!ESTADOS_ASIGNABLES.includes(e.estado!))
        setAvisoQr(`${e.serie} no se puede entregar. ${motivoNoAsignable(e)}`)
      else agregar(e)
    } catch (err) {
      setAvisoQr(mensajeDeError(err))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <CampoTexto
          etiqueta="Agregar equipo"
          type="search"
          value={texto}
          mono
          autoComplete="off"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Con lector de código o serie exacta, Enter agrega el único resultado.
            if (e.key === 'Enter') {
              e.preventDefault()
              const libres = asignables.filter((a) => !agregados.has(a.id))
              if (libres.length === 1) agregar(libres[0])
            }
          }}
          ayuda="Escribe la serie, el modelo o el número de producto. Abajo aparecen los equipos disponibles."
        />
        {hayCamara() ? (
          <Button variante="secundario" className="self-start" onClick={() => setEscaneando(true)}>
            <ScanLine aria-hidden="true" className="size-4" /> Escanear QR
          </Button>
        ) : null}
        <DialogoEscaner
          abierto={escaneando}
          alCerrar={() => setEscaneando(false)}
          alLeer={(t) => void alEscanear(t)}
          ayuda="Apunta al QR de la etiqueta o al código de barras de la serie."
        />
        {avisoQr ? (
          <p
            role="status"
            className="rounded-control border border-mantenimiento bg-mantenimiento-fondo px-3 py-2 text-sm text-mantenimiento"
          >
            {avisoQr}
          </p>
        ) : null}
        {buscando ? (
          asignables.length || noAsignables.length ? (
            <ul aria-label="Equipos encontrados" className="flex flex-col divide-y divide-borde">
              {asignables.map((e) => (
                <FilaAgregar key={e.id} e={e} agregado={agregados.has(e.id)} alAgregar={agregar} />
              ))}
              {noAsignables.map((e) => (
                <li key={e.id} className="flex flex-col gap-1 py-2">
                  <FilaEquipo e={e} />
                  <p className="text-sm text-texto-secundario">
                    No se puede entregar. {motivoNoAsignable(e)}
                  </p>
                </li>
              ))}
            </ul>
          ) : !resultados.isFetching ? (
            <p className="text-sm text-texto-secundario">No hay equipos con ese texto.</p>
          ) : null
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="font-semibold">Equipos a entregar ({b.equipos.length})</h3>
        {b.equipos.length ? (
          <ul className="flex flex-col divide-y divide-borde rounded-control border border-borde">
            {b.equipos.map((e) => (
              <li
                key={e.id}
                className={clsx(
                  'flex flex-col gap-3 px-4 py-3',
                  recienAgregados.has(e.id) && 'motion-safe:animate-llegar',
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <FilaEquipo e={e} />
                  <div className="flex shrink-0 gap-1">
                    <EditarEquipo e={e} />
                    <Button
                      variante="fantasma"
                      onClick={() => setB((x) => sinEquipo(x, e.id!))}
                      aria-label={`Quitar ${e.serie}`}
                    >
                      <X aria-hidden="true" className="size-4" />
                      <span className="hidden sm:inline">Quitar</span>
                    </Button>
                  </div>
                </div>
                {e.estado === 'apartado' ? (
                  <CampoCasilla
                    etiqueta={`Confirmo que se entrega a la persona o destino del apartado («${e.apartado_para ?? 'sin etiqueta'}»)`}
                    checked={b.apartadosConfirmados.includes(e.id!)}
                    onChange={(ev) =>
                      setB((x) => ({
                        ...x,
                        apartadosConfirmados: ev.target.checked
                          ? [...x.apartadosConfirmados, e.id!]
                          : x.apartadosConfirmados.filter((id) => id !== e.id),
                      }))
                    }
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-texto-secundario">Aún no agregas equipos.</p>
        )}
      </div>

      {!buscando ? <Disponibles agregados={agregados} alAgregar={agregar} /> : null}
    </div>
  )
}

const OPCIONES_DISPONIBLES = ESTADOS_ASIGNABLES.map((e) => ({
  valor: e,
  texto: ETIQUETA_ESTADO[e],
}))

/** Equipos que se pueden entregar sin escribir nada: Stock por omisión, de 10 en 10. */
function Disponibles({
  agregados,
  alAgregar,
}: {
  agregados: Set<string | null>
  alAgregar: (e: EquipoEntrega) => void
}) {
  const [estado, setEstado] = useState('stock')
  const [categoria, setCategoria] = useState('')
  const [limite, setLimite] = useState(POR_TANDA_ENTREGABLES)
  const lista = useEquiposEntregables({ estado, categoria, limite })
  const filas = lista.data?.filas ?? []
  const total = lista.data?.total ?? 0

  return (
    <section aria-labelledby="titulo-disponibles" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="titulo-disponibles" className="font-semibold">
            Disponibles para entregar
          </h3>
          <p className="text-sm text-texto-secundario" aria-live="polite">
            {lista.isPending
              ? 'Cargando…'
              : `${new Intl.NumberFormat('es-MX').format(total)} ${total === 1 ? 'equipo' : 'equipos'}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <CampoSelect
            etiqueta="Estado"
            textoVacio="Todos los entregables"
            opciones={OPCIONES_DISPONIBLES}
            value={estado}
            onChange={(e) => {
              setEstado(e.target.value)
              setLimite(POR_TANDA_ENTREGABLES)
            }}
          />
          <CampoSelect
            etiqueta="Categoría"
            textoVacio="Todas"
            opciones={OPCIONES_CATEGORIA}
            value={categoria}
            onChange={(e) => {
              setCategoria(e.target.value)
              setLimite(POR_TANDA_ENTREGABLES)
            }}
          />
        </div>
      </div>
      {lista.error ? (
        <p role="alert" className="text-sm text-no-localizado">
          {mensajeDeError(lista.error)}
        </p>
      ) : filas.length ? (
        <ul aria-label="Disponibles para entregar" className="flex flex-col divide-y divide-borde">
          {filas.map((e) => (
            <FilaAgregar key={e.id} e={e} agregado={agregados.has(e.id)} alAgregar={alAgregar} />
          ))}
        </ul>
      ) : !lista.isPending ? (
        <p className="text-sm text-texto-secundario">
          No hay equipos disponibles con estos filtros.
        </p>
      ) : null}
      {filas.length < total ? (
        <Button
          variante="secundario"
          className="self-start"
          disabled={lista.isFetching}
          onClick={() => setLimite((l) => l + POR_TANDA_ENTREGABLES)}
        >
          {lista.isFetching ? 'Cargando…' : `Ver más (${total - filas.length} restantes)`}
        </Button>
      ) : null}
    </section>
  )
}

function FilaAgregar({
  e,
  agregado,
  alAgregar,
}: {
  e: EquipoEntrega
  agregado: boolean
  alAgregar: (e: EquipoEntrega) => void
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <FilaEquipo e={e} />
      <Button
        variante="secundario"
        className="shrink-0"
        disabled={agregado}
        onClick={() => alAgregar(e)}
        aria-label={`Agregar ${e.serie}`}
      >
        {agregado ? (
          <>
            <Check aria-hidden="true" className="size-4 motion-safe:animate-asentar" /> Agregado
          </>
        ) : (
          'Agregar'
        )}
      </Button>
    </li>
  )
}
