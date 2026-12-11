import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Confirmacion } from '@/components/ui/Confirmacion'
import { EncabezadoPagina } from '@/components/ui/EncabezadoPagina'
import { Pasos } from '@/components/ui/Pasos'
import { useAuth } from '@/features/auth/contexto'
import { useOpcionesUnidades } from '@/features/colaboradores/datos'
import { llevarA } from '@/lib/enfoque'
import { mensajeDeError } from '@/lib/errores'
import { ESTADOS_ASIGNABLES } from '@/lib/estados'
import { useDireccion } from '@/lib/movimiento'
import { useTitulo } from '@/lib/useTitulo'
import {
  aDatosEntrega,
  conColaborador,
  conEquipo,
  faltantes,
  pasoMaximo,
  useBorrador,
} from './borrador'
import {
  traerColaboradorEntrega,
  traerEquipoEntrega,
  traerEquiposEntrega,
  useCrearAsignacion,
} from './datos'
import { PasoColaborador } from './entrega/PasoColaborador'
import { PasoConfirmar } from './entrega/PasoConfirmar'
import { PasoDatos } from './entrega/PasoDatos'
import { PasoEquipos } from './entrega/PasoEquipos'

const PASOS = ['Colaborador', 'Equipos', 'Datos de carta', 'Confirmar']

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
