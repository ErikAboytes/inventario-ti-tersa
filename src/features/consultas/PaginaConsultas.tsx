import clsx from 'clsx'
import { Info } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { FranjaMarca } from '@/components/FranjaMarca'
import { Button } from '@/components/ui/Button'
import { EncabezadoPagina } from '@/components/ui/EncabezadoPagina'
import { SinPermiso } from '@/features/errores/SinPermiso'
import { reducirMovimiento } from '@/lib/movimiento'
import { useTitulo } from '@/lib/useTitulo'
import { CampoPregunta } from './CampoPregunta'
import { DialogoReporte } from './DialogoReporte'
import {
  elegirOpcion,
  escribirBorrador,
  hayEnCurso,
  olvidarBloqueo,
  preguntar,
  reintentar,
  useRegistro,
  vaciarConsultas,
  type Tarjeta,
} from './registro'
import { TarjetaConsulta } from './TarjetaConsulta'

const EJEMPLOS = [
  {
    grupo: 'Localizar y entregar',
    preguntas: [
      'Equipos no localizados por ubicación',
      '¿Qué equipos no localizados hay en Tijuana?',
      '¿Cuántas laptops hay en stock en Tijuana?',
    ],
  },
  {
    grupo: 'Dar seguimiento',
    preguntas: [
      '¿Qué contratos vencen en los próximos 90 días?',
      'Equipos en mantenimiento por más de 30 días',
      '¿Cuántas entregas hubo la semana pasada?',
    ],
  },
]

const idTarjeta = (id: number) => `consulta-${id}`

/** P-32: preguntas al inventario en español (docs/04-diseno-ui-ux.md y docs/08-chatbot.md). Solo consulta. */
export function PaginaConsultas() {
  useTitulo('Consultas')
  const registro = useRegistro()
  const { tarjetas } = registro
  const campo = useRef<HTMLTextAreaElement>(null)
  const [ejemplos, setEjemplos] = useState(false)
  const botonEjemplos = useRef<HTMLButtonElement>(null)
  const [porReportar, setPorReportar] = useState<Tarjeta | null>(null)
  const ocupado = hayEnCurso(registro)
  const ultima = tarjetas.at(-1)

  useEffect(olvidarBloqueo, [])

  // La tarjeta nueva queda a la vista al enviarla y otra vez al llegar su respuesta, que la hace crecer.
  const vista = ultima ? `${ultima.id}-${ultima.estado}` : ''
  const primera = useRef(true)
  useEffect(() => {
    const alMontar = primera.current
    primera.current = false
    if (!vista) return
    const ir = () =>
      document.getElementById(idTarjeta(Number(vista.split('-')[0])))?.scrollIntoView?.({
        block: 'start',
        behavior: alMontar || reducirMovimiento() ? 'auto' : 'smooth',
      })
    if (!alMontar) {
      ir()
      return
    }
    // Al volver a la pantalla, después de que AppShell lleve el foco al título.
    const cuadro = requestAnimationFrame(ir)
    return () => cancelAnimationFrame(cuadro)
  }, [vista])

  if (registro.sinPermiso) return <SinPermiso />

  // El botón que se tocó desaparece: el foco pasa a la tarjeta nueva en lugar de perderse.
  const enfocarTarjeta = (id?: number) =>
    requestAnimationFrame(() => {
      const el = id
        ? document.getElementById(idTarjeta(id))
        : document.querySelector('[data-consulta]:last-of-type')
      el?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    })
  const enfocarCampo = () => requestAnimationFrame(() => campo.current?.focus())

  const usarEjemplo = (pregunta: string) => {
    setEjemplos(false)
    preguntar(pregunta)
    enfocarTarjeta()
  }

  return (
    // Ocupa el alto de la ventana (menos barra y márgenes de AppShell) para que el campo quede siempre abajo.
    <div
      className="-mb-24 flex min-h-[calc(100dvh-5.5rem)] max-w-[880px] flex-col gap-6"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !ejemplos) return
        setEjemplos(false)
        botonEjemplos.current?.focus()
      }}
    >
      <EncabezadoPagina
        titulo="Consultas"
        descripcion="Pregunta por el inventario en español. Solo consulta: no cambia nada."
        acciones={
          tarjetas.length ? (
            <>
              <Button
                ref={botonEjemplos}
                variante="fantasma"
                className="pointer-coarse:min-h-11"
                aria-expanded={ejemplos}
                aria-controls="ejemplos"
                onClick={() => setEjemplos(!ejemplos)}
              >
                Ver ejemplos
              </Button>
              <Button
                variante="secundario"
                className="pointer-coarse:min-h-11"
                onClick={() => {
                  setEjemplos(false)
                  vaciarConsultas()
                  enfocarCampo()
                }}
              >
                Nueva consulta
              </Button>
            </>
          ) : null
        }
      />

      {registro.apagado ? (
        <p className="rounded-control bg-pendiente-fondo px-4 py-3 text-sm text-pendiente">
          El asistente está apagado por ahora. Puedes consultar en{' '}
          <Link to="/equipos" className="font-medium underline underline-offset-4">
            Inventario
          </Link>
          .
        </p>
      ) : (
        <AvisoPrivacidad />
      )}

      {tarjetas.length && ejemplos ? (
        <div
          id="ejemplos"
          className="rounded-tarjeta border border-borde bg-superficie p-5 motion-safe:animate-desplegar"
        >
          <Ejemplos alElegir={usarEjemplo} deshabilitado={ocupado || registro.apagado} />
        </div>
      ) : null}

      <section aria-label="Registro de consultas" className="flex flex-1 flex-col">
        {tarjetas.length ? (
          <ol className="flex flex-col gap-4">
            {tarjetas.map((t) => (
              <li
                key={t.id}
                id={idTarjeta(t.id)}
                data-consulta
                className="scroll-mt-20 motion-safe:animate-aparecer"
              >
                <TarjetaConsulta
                  tarjeta={t}
                  ocupado={ocupado}
                  alElegir={(i) => {
                    elegirOpcion(t.id, i)
                    enfocarTarjeta()
                  }}
                  alReintentar={() => {
                    reintentar(t.id)
                    enfocarTarjeta(t.id)
                  }}
                  alEditar={() => {
                    escribirBorrador(t.pregunta)
                    enfocarCampo()
                  }}
                  alReportar={() => setPorReportar(t)}
                />
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex flex-col gap-5 py-2">
            <FranjaMarca tamano="compacta" className="self-start" />
            <h2 className="text-xl font-semibold">Prueba con una de estas</h2>
            <Ejemplos alElegir={usarEjemplo} deshabilitado={registro.apagado} />
            <p className="text-sm text-texto-secundario">
              También entiende seguimientos como «¿y en Mexicali?».
            </p>
          </div>
        )}
      </section>

      <p role="status" className="sr-only">
        {registro.anuncio}
      </p>

      <CampoPregunta ref={campo} registro={registro} />

      {porReportar ? (
        <DialogoReporte
          tarjeta={porReportar}
          alCerrar={() => setPorReportar(null)}
          // El botón que abrió el diálogo queda deshabilitado: el foco pasa a su tarjeta.
          alReportar={() => {
            setPorReportar(null)
            enfocarTarjeta(porReportar.id)
          }}
        />
      ) : null}
    </div>
  )
}

/** Regla de privacidad (doc 08 § 4): siempre visible. En el teléfono se resume en una línea. */
function AvisoPrivacidad() {
  const [completo, setCompleto] = useState(false)
  return (
    <div className="flex gap-3 rounded-control bg-pendiente-fondo px-4 py-3 text-sm text-pendiente">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      <div className="flex flex-wrap items-baseline gap-x-3">
        <p>
          No escribas nombres, correos ni series.
          <span className={clsx(!completo && 'hidden md:inline')}>
            {' '}
            Las preguntas se envían a Google (Gemini) y pueden leerlas personas. Para buscar a
            alguien o un equipo concreto usa el{' '}
            <Link to="/buscar" className="font-medium underline underline-offset-4">
              buscador
            </Link>
            .
          </span>
        </p>
        <button
          type="button"
          aria-expanded={completo}
          onClick={() => setCompleto(!completo)}
          className="-my-3 min-h-11 font-medium underline underline-offset-4 md:hidden"
        >
          {completo ? 'Ver menos' : 'Más información'}
        </button>
      </div>
    </div>
  )
}

function Ejemplos({
  alElegir,
  deshabilitado,
}: {
  alElegir: (pregunta: string) => void
  deshabilitado: boolean
}) {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {EJEMPLOS.map((g) => (
        <div key={g.grupo} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-texto-secundario">{g.grupo}</h3>
          <ul className="flex flex-col gap-2">
            {g.preguntas.map((p) => (
              <li key={p}>
                <Button
                  variante="secundario"
                  disabled={deshabilitado}
                  onClick={() => alElegir(p)}
                  className="min-h-11 w-full justify-start py-2 text-left"
                >
                  {p}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
