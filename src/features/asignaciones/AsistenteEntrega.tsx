import clsx from 'clsx'
import { Check, ChevronDown, Pencil, Plus, ScanLine, X } from 'lucide-react'
import {
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/Button'
import { CampoArea, CampoCasilla, CampoSelect, CampoTexto } from '@/components/ui/Campos'
import { Confirmacion } from '@/components/ui/Confirmacion'
import { EncabezadoPagina } from '@/components/ui/EncabezadoPagina'
import { Pasos } from '@/components/ui/Pasos'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useAuth } from '@/features/auth/contexto'
import { useOpcionesUnidades } from '@/features/colaboradores/datos'
import { FormularioColaborador } from '@/features/colaboradores/FormularioColaborador'
import { DialogoEscaner } from '@/features/busqueda/DialogoEscaner'
import { destinoBusqueda } from '@/features/busqueda/destino'
import { detalleEstado, ETIQUETA_CATEGORIA, OPCIONES_CATEGORIA } from '@/features/equipos/esquema'
import { llevarA } from '@/lib/enfoque'
import { mensajeDeError } from '@/lib/errores'
import { hayCamara } from '@/lib/escaner'
import { ESTADOS_ASIGNABLES, ETIQUETA_ESTADO } from '@/lib/estados'
import { fechaCorta, oGuion } from '@/lib/formato'
import { useDireccion, useRecienLlegados } from '@/lib/movimiento'
import { normalizar } from '@/lib/texto'
import { useTitulo } from '@/lib/useTitulo'
import {
  aDatosEntrega,
  conColaborador,
  conEquipo,
  faltantes,
  pasoMaximo,
  sinEquipo,
  useBorrador,
  type Borrador,
} from './borrador'
import { CamposFirma } from './CamposFirma'
import { rutaEditarDesdeEntrega } from './edicionEquipo'
import {
  traerColaboradorEntrega,
  traerEquipoEntrega,
  traerEquiposEntrega,
  useBuscarColaboradores,
  useColaboradoresActivos,
  useBuscarEquiposEntrega,
  useCrearAsignacion,
  useEquiposDeColaborador,
  useEquiposEntregables,
  POR_TANDA_ENTREGABLES,
  type ColaboradorEntrega,
  type EquipoEntrega,
} from './datos'
import {
  avisoFechaAsignacion,
  maximoFechaAsignacion,
  minimoFechaAsignacion,
} from './fechaAsignacion'

const PASOS = ['Colaborador', 'Equipos', 'Datos de carta', 'Confirmar']
type Cambiar = Dispatch<SetStateAction<Borrador>>

/**
 * P-21: asistente de entrega. El paso va en la URL (?paso=2) y lo capturado en sessionStorage, así que
 * recargar no pierde nada. Se puede abrir con ?equipo=<id> o ?colaborador=<id> desde las fichas.
 */
export function AsistenteEntrega() {
  useTitulo('Nueva entrega')
  const { perfil } = useAuth()
  const navigate = useNavigate()
  const crear = useCrearAsignacion()
  const [params, setParams] = useSearchParams()
  const [b, setB, descartar] = useBorrador({
    nombre: perfil?.nombre || '',
    puesto: perfil?.puesto ?? '',
  })
  const [intentado, setIntentado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cancelando, setCancelando] = useState(false)
  const unidades = useOpcionesUnidades()

  // Un ?paso= adelantado (o un borrador incompleto) vuelve al primer paso que falta.
  const pedido = Number.parseInt(params.get('paso') ?? '1', 10) || 1
  const paso = Math.min(Math.max(1, pedido), pasoMaximo(b))

  const irA = (p: number) => {
    setIntentado(false)
    setError(null)
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      n.set('paso', String(p))
      return n
    })
  }

  // Precarga desde la ficha del equipo (?equipo=) o del colaborador (?colaborador=).
  const equipoParam = params.get('equipo')
  const colaboradorParam = params.get('colaborador')
  useEffect(() => {
    if (!equipoParam && !colaboradorParam) return
    let vigente = true
    Promise.all([
      equipoParam ? traerEquipoEntrega(equipoParam).catch(() => null) : null,
      colaboradorParam ? traerColaboradorEntrega(colaboradorParam).catch(() => null) : null,
    ]).then(([equipo, colaborador]) => {
      if (!vigente) return
      setB((prev) => {
        let n = prev
        if (colaborador && n.colaborador?.id !== colaborador.id) n = conColaborador(n, colaborador)
        if (equipo && ESTADOS_ASIGNABLES.includes(equipo.estado!)) n = conEquipo(n, equipo)
        return n
      })
      setParams(
        (prev) => {
          const n = new URLSearchParams(prev)
          n.delete('equipo')
          n.delete('colaborador')
          return n
        },
        { replace: true },
      )
    })
    return () => {
      vigente = false
    }
  }, [equipoParam, colaboradorParam, setB, setParams])

  // Al volver de editar un equipo (o al recargar) se traen sus datos actuales; la carta sale de la BD.
  const refrescado = useRef(false)
  useEffect(() => {
    if (refrescado.current || !b.equipos.length) return
    refrescado.current = true
    traerEquiposEntrega(b.equipos.map((e) => e.id!))
      .then((frescos) =>
        setB((prev) => ({
          ...prev,
          equipos: prev.equipos.map((e) => frescos.find((f) => f.id === e.id) ?? e),
        })),
      )
      .catch(() => {})
  }, [b.equipos, setB])

  const pendientes = intentado ? faltantes(b, paso) : []
  // El contenido del paso entra por la derecha al avanzar y por la izquierda al regresar (doc 04 §7.4).
  const direccion = useDireccion(paso)

  // Los botones están al pie del paso: al cambiar de paso la vista sube a su título, y con faltantes
  // (o error al registrar) va al aviso. No se mueve en la primera carga.
  const titulo = useRef<HTMLHeadingElement>(null)
  const aviso = useRef<HTMLDivElement>(null)
  const pasoPrevio = useRef(paso)
  useEffect(() => {
    if (pasoPrevio.current === paso) return
    pasoPrevio.current = paso
    llevarA(titulo.current)
  }, [paso])
  const [intentos, setIntentos] = useState(0)
  useEffect(() => {
    if (intentos) llevarA(aviso.current)
  }, [intentos])

  function continuar() {
    setIntentado(true)
    if (faltantes(b, paso).length) {
      setIntentos((n) => n + 1)
      return
    }
    irA(paso + 1)
  }

  async function registrar() {
    setError(null)
    try {
      const r = await crear.mutateAsync(aDatosEntrega(b))
      descartar()
      // El aviso de éxito con el folio lo muestra P-23 (Documentos).
      navigate(`/asignaciones/${r.id}/documentos?nueva=1`, { replace: true })
    } catch (err) {
      setError(mensajeDeError(err))
      setIntentos((n) => n + 1)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <EncabezadoPagina
        titulo="Nueva entrega"
        migas={[
          { texto: 'Entregas y devoluciones', ruta: '/asignaciones' },
          { texto: 'Nueva entrega' },
        ]}
      />
      <Pasos etiqueta="Pasos de la entrega" pasos={PASOS} actual={paso} alElegir={irA} />

      <section
        aria-labelledby="titulo-paso"
        className="flex max-w-4xl flex-col gap-6 rounded-tarjeta border border-borde bg-superficie p-6"
      >
        <h2
          ref={titulo}
          id="titulo-paso"
          className="scroll-mt-20 text-lg font-semibold outline-none"
        >
          {paso}. {PASOS[paso - 1]}
        </h2>

        {pendientes.length || error ? (
          <div
            key={`aviso-${intentos}`}
            ref={aviso}
            role="alert"
            className="flex scroll-mt-20 flex-col gap-1 rounded-control border border-no-localizado bg-no-localizado-fondo px-4 py-3 text-sm text-no-localizado outline-none motion-safe:animate-sacudir"
          >
            {error ? <p>{error}</p> : null}
            {pendientes.length ? (
              <ul className="list-disc pl-5">
                {pendientes.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <div
          key={`paso-${paso}`}
          className={clsx(
            direccion === 'adelante' && 'motion-safe:animate-entrar-derecha',
            direccion === 'atras' && 'motion-safe:animate-entrar-izquierda',
          )}
        >
          {paso === 1 ? <PasoColaborador b={b} setB={setB} unidades={unidades.data ?? []} /> : null}
          {paso === 2 ? <PasoEquipos b={b} setB={setB} /> : null}
          {paso === 3 ? <PasoDatos b={b} setB={setB} /> : null}
          {paso === 4 ? (
            <PasoConfirmar
              b={b}
              unidad={unidades.data?.find((u) => u.valor === b.unidadNegocioId)?.texto}
            />
          ) : null}
        </div>

        {/* Teléfono: «Descartar» al final del contenido y la barra Atrás / Continuar fija abajo, para no
            tener que bajar hasta el final de cada paso. Desde sm, una sola fila al pie como antes. */}
        <div className="flex justify-center sm:hidden">
          <Button variante="fantasma" onClick={() => setCancelando(true)}>
            Descartar entrega
          </Button>
        </div>
        <div className="sticky bottom-0 z-10 -mx-6 -mb-6 flex items-center justify-between gap-3 rounded-b-tarjeta border-t border-borde bg-superficie px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:static sm:m-0 sm:flex-wrap sm:rounded-none sm:bg-transparent sm:px-0 sm:pt-5 sm:pb-0">
          <div className="hidden sm:block">
            <Button variante="fantasma" onClick={() => setCancelando(true)}>
              Descartar entrega
            </Button>
          </div>
          <div className="grid flex-1 auto-cols-fr grid-flow-col gap-3 sm:flex sm:flex-none sm:flex-wrap">
            {paso > 1 ? (
              <Button variante="secundario" onClick={() => irA(paso - 1)}>
                Atrás
              </Button>
            ) : null}
            {paso < 4 ? (
              <Button onClick={continuar}>Continuar</Button>
            ) : (
              <Button onClick={registrar} disabled={crear.isPending}>
                {crear.isPending ? 'Registrando…' : 'Registrar entrega'}
              </Button>
            )}
          </div>
        </div>
      </section>

      <Confirmacion
        abierto={cancelando}
        alCambiar={setCancelando}
        titulo="¿Descartar la entrega?"
        textoConfirmar="Descartar entrega"
        peligro
        alConfirmar={() => {
          descartar()
          navigate('/asignaciones')
        }}
      >
        Se borra lo capturado en el asistente. No se registra nada.
      </Confirmacion>
    </div>
  )
}

// ── Paso 1 ──────────────────────────────────────────────────────────────────────────────────────

function PasoColaborador({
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

// ── Paso 2 ──────────────────────────────────────────────────────────────────────────────────────

/** Por qué no se puede entregar un equipo encontrado por serie (doc 04 P-21). */
function motivoNoAsignable(e: EquipoEntrega): string {
  if (e.estado === 'asignado')
    return `Ya está asignado a ${e.colaborador_nombre ?? 'otro colaborador'}${e.asignacion_folio ? `, folio ${e.asignacion_folio}` : ''}. Registra primero su devolución.`
  if (e.estado === 'desactivado')
    return `Está desactivado${e.motivo_desactivacion ? `: ${e.motivo_desactivacion}` : ''}.`
  return `Está en «${ETIQUETA_ESTADO[e.estado!]}».`
}

function PasoEquipos({ b, setB }: { b: Borrador; setB: Cambiar }) {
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

/**
 * Un equipo en una línea desde sm. En el teléfono, dos líneas compactas: modelo y serie arriba, categoría y
 * estado abajo, para que el botón quepa a la derecha.
 */
function FilaEquipo({ e }: { e: EquipoEntrega }) {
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

// ── Paso 3 ──────────────────────────────────────────────────────────────────────────────────────

function PasoDatos({ b, setB }: { b: Borrador; setB: Cambiar }) {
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

// ── Paso 4 ──────────────────────────────────────────────────────────────────────────────────────

function PasoConfirmar({ b, unidad }: { b: Borrador; unidad?: string }) {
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

/** Abre la edición del equipo y, al guardar o cancelar, regresa a este mismo paso de la entrega. */
function EditarEquipo({ e }: { e: EquipoEntrega }) {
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

function Dato({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm text-texto-secundario">{titulo}</dt>
      <dd>{children}</dd>
    </div>
  )
}
