import * as Dialog from '@radix-ui/react-dialog'
import clsx from 'clsx'
import { Info, SquarePen, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import { reducirMovimiento } from '@/lib/movimiento'
import { useMedia } from '@/lib/useMedia'
import { CampoPregunta } from './CampoPregunta'
import { DialogoReporte } from './DialogoReporte'
import { Mensaje } from './Mensaje'
import {
  elegirOpcion,
  escribirBorrador,
  hayEnCurso,
  preguntar,
  reintentar,
  useRegistro,
  vaciarConsultas,
  type Registro,
  type Tarjeta,
} from './registro'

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

const idMensaje = (id: number) => `consulta-${id}`
const ICONO =
  'inline-flex size-10 shrink-0 items-center justify-center rounded-control hover:bg-marca-azul-50 pointer-coarse:size-11'

type Props = {
  /** Computadora: la pantalla de atrás se sigue usando. */
  convive: boolean
  alSeguirEnlace: () => void
  /** Al cerrarse: decide a dónde vuelve el foco. */
  alSoltarFoco: () => void
}

/** Panel lateral del asistente. La conversación vive en `registro.ts`: cerrar el panel no la borra. */
export function PanelAsistente({ convive, alSeguirEnlace, alSoltarFoco }: Props) {
  const registro = useRegistro()
  const { tarjetas } = registro
  const panel = useRef<HTMLDivElement>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  const tactil = useMedia('(pointer: coarse)', false)
  const [verEjemplos, setVerEjemplos] = useState(false)
  const botonEjemplos = useRef<HTMLButtonElement>(null)
  const [porReportar, setPorReportar] = useState<Tarjeta | null>(null)
  const bloqueado = registro.apagado || registro.sinPermiso
  const ejemplosAbiertos = verEjemplos && tarjetas.length > 0

  // El botón que se tocó desaparece: el foco pasa al mensaje nuevo en lugar de perderse.
  const enfocarMensaje = (id?: number) =>
    requestAnimationFrame(() => {
      const el = id
        ? document.getElementById(idMensaje(id))
        : panel.current?.querySelector('[data-consulta]:last-of-type')
      el?.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
    })
  const enfocarCampo = () => requestAnimationFrame(() => campo.current?.focus())
  const usarEjemplo = (pregunta: string) => {
    setVerEjemplos(false)
    preguntar(pregunta)
    enfocarMensaje()
  }

  return (
    <Dialog.Content
      ref={panel}
      tabIndex={-1}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        // En pantallas táctiles el teclado taparía los ejemplos: se abre solo al tocar el campo.
        if (tactil || bloqueado) panel.current?.focus()
        else campo.current?.focus()
      }}
      onCloseAutoFocus={(e) => {
        e.preventDefault()
        alSoltarFoco()
      }}
      onInteractOutside={(e) => convive && e.preventDefault()}
      onEscapeKeyDown={(e) => {
        // Con el panel al lado, Escape puede ser para un menú de la pantalla.
        if (!panel.current?.contains(document.activeElement)) return e.preventDefault()
        if (!ejemplosAbiertos) return
        e.preventDefault()
        setVerEjemplos(false)
        botonEjemplos.current?.focus()
      }}
      onClick={(e) => {
        const enlace = (e.target as HTMLElement).closest('a')
        if (enlace && !e.ctrlKey && !e.metaKey && !e.shiftKey) alSeguirEnlace()
      }}
      className={clsx(
        'fixed inset-y-0 right-0 flex w-full flex-col bg-fondo shadow-lg outline-none motion-safe:data-[state=closed]:animate-panel-derecha-salir motion-safe:data-[state=open]:animate-panel-derecha-entrar sm:w-[440px] sm:border-l sm:border-borde print:hidden',
        // Al lado de la pantalla queda sobre la barra superior (z-30) y debajo del velo de los diálogos (z-40).
        convive ? 'z-[35] [view-transition-name:asistente]' : 'z-50',
      )}
    >
      <header className="flex items-center gap-1 border-b border-borde bg-superficie py-3 pr-2 pl-4">
        <Dialog.Title className="mr-auto text-lg font-semibold">Asistente</Dialog.Title>
        <Dialog.Description className="sr-only">
          Pregunta por el inventario en español. Solo consulta: no cambia nada.
        </Dialog.Description>
        {tarjetas.length ? (
          <>
            <Button
              ref={botonEjemplos}
              variante="fantasma"
              className="px-3 pointer-coarse:min-h-11"
              aria-expanded={ejemplosAbiertos}
              aria-controls="ejemplos-asistente"
              onClick={() => setVerEjemplos(!verEjemplos)}
            >
              Ejemplos
            </Button>
            <button
              type="button"
              aria-label="Nueva conversación"
              title="Nueva conversación"
              className={ICONO}
              onClick={() => {
                setVerEjemplos(false)
                vaciarConsultas()
                enfocarCampo()
              }}
            >
              <SquarePen aria-hidden="true" className="size-5" strokeWidth={1.5} />
            </button>
          </>
        ) : null}
        <Dialog.Close aria-label="Cerrar asistente" title="Cerrar" className={ICONO}>
          <X aria-hidden="true" className="size-5" strokeWidth={1.5} />
        </Dialog.Close>
      </header>

      <Franja registro={registro} />

      {ejemplosAbiertos ? (
        <div
          id="ejemplos-asistente"
          className="max-h-[60%] shrink-0 overflow-y-auto border-b border-borde bg-superficie p-4 motion-safe:animate-desplegar"
        >
          <Ejemplos alElegir={usarEjemplo} deshabilitado={hayEnCurso(registro) || bloqueado} />
        </div>
      ) : null}

      <Conversacion
        tarjetas={tarjetas}
        vacia={
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h3 className="text-lg font-semibold">¿Qué quieres saber del inventario?</h3>
              <p className="text-sm text-texto-secundario">
                Escribe tu pregunta o prueba con una de estas. Después puedes seguir con «¿y en
                Mexicali?».
              </p>
            </div>
            <Ejemplos alElegir={usarEjemplo} deshabilitado={bloqueado} />
          </div>
        }
      >
        {(t) => (
          <Mensaje
            tarjeta={t}
            ocupado={hayEnCurso(registro)}
            alElegir={(i) => {
              elegirOpcion(t.id, i)
              enfocarMensaje()
            }}
            alReintentar={() => {
              reintentar(t.id)
              enfocarMensaje(t.id)
            }}
            alEditar={() => {
              escribirBorrador(t.pregunta)
              enfocarCampo()
            }}
            alReportar={() => setPorReportar(t)}
          />
        )}
      </Conversacion>

      <p role="status" className="sr-only">
        {registro.anuncio}
      </p>

      <CampoPregunta ref={campo} registro={registro} tactil={tactil} deshabilitado={bloqueado} />

      {porReportar ? (
        <DialogoReporte
          tarjeta={porReportar}
          alCerrar={() => setPorReportar(null)}
          // El botón que abrió el diálogo queda deshabilitado: el foco pasa a su mensaje.
          alReportar={() => {
            setPorReportar(null)
            enfocarMensaje(porReportar.id)
          }}
        />
      ) : null}
    </Dialog.Content>
  )
}

/** La conversación, con su propio desplazamiento. */
function Conversacion({
  tarjetas,
  vacia,
  children,
}: {
  tarjetas: Tarjeta[]
  vacia: ReactNode
  children: (t: Tarjeta) => ReactNode
}) {
  const zona = useRef<HTMLDivElement>(null)
  const ultima = tarjetas.at(-1)

  // El mensaje nuevo queda a la vista al enviarlo y otra vez al llegar su respuesta, que lo hace crecer.
  const vista = ultima ? `${ultima.id}-${ultima.estado}` : ''
  const primera = useRef(true)
  useEffect(() => {
    const alAbrir = primera.current
    primera.current = false
    const el = vista && document.getElementById(idMensaje(Number(vista.split('-')[0])))
    if (!el) return
    zona.current?.scrollTo?.({
      top: el.offsetTop - 16,
      behavior: alAbrir || reducirMovimiento() ? 'auto' : 'smooth',
    })
  }, [vista])

  return (
    <section
      ref={zona}
      aria-label="Conversación"
      // Con respuestas largas y sin nada enfocable dentro, el teclado también debe poder desplazarla.
      tabIndex={0}
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 -outline-offset-2"
    >
      {tarjetas.length ? (
        <ol className="flex flex-col gap-6">
          {tarjetas.map((t) => (
            <li
              key={t.id}
              id={idMensaje(t.id)}
              data-consulta
              className="motion-safe:animate-aparecer"
            >
              {children(t)}
            </li>
          ))}
        </ol>
      ) : (
        vacia
      )}
    </section>
  )
}

/** Regla de privacidad (doc 08 § 4), siempre visible, o el motivo por el que no se puede preguntar. */
function Franja({ registro }: { registro: Registro }) {
  const [completa, setCompleta] = useState(false)
  const inventario = (
    <Link to="/equipos" className="font-medium underline underline-offset-4">
      Inventario
    </Link>
  )
  return (
    <div className="flex gap-2 bg-pendiente-fondo px-4 py-2.5 text-sm text-pendiente">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
      {registro.sinPermiso ? (
        <p>Tu cuenta no puede usar el asistente. Puedes consultar en {inventario}.</p>
      ) : registro.apagado ? (
        <p>El asistente está apagado por ahora. Puedes consultar en {inventario}.</p>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-3">
          <p>
            No escribas nombres, correos ni series.
            {completa ? (
              <>
                {' '}
                Las preguntas se envían a Google (Gemini) y pueden leerlas personas. Para buscar a
                alguien o un equipo concreto usa el{' '}
                <Link to="/buscar" className="font-medium underline underline-offset-4">
                  buscador
                </Link>
                .
              </>
            ) : null}
          </p>
          <button
            type="button"
            aria-expanded={completa}
            onClick={() => setCompleta(!completa)}
            className="-my-3 min-h-11 font-medium underline underline-offset-4"
          >
            {completa ? 'Ver menos' : 'Más información'}
          </button>
        </div>
      )}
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
    <div className="flex flex-col gap-5">
      {EJEMPLOS.map(({ grupo, preguntas }) => (
        <div key={grupo} className="flex flex-col gap-2">
          <p className="text-sm font-medium text-texto-secundario">{grupo}</p>
          <ul className="flex flex-col gap-2">
            {preguntas.map((p) => (
              <li key={p}>
                <Button
                  variante="secundario"
                  className="w-full justify-start py-2 text-left pointer-coarse:min-h-11"
                  disabled={deshabilitado}
                  onClick={() => alElegir(p)}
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
