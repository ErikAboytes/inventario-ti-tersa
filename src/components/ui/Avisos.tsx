import clsx from 'clsx'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { reducirMovimiento } from '../../lib/movimiento'
import { AvisosContext, type Aviso } from './avisosContexto'

/** Lo que dura el fundido de salida (`animate-aviso-salir`). */
const SALIDA_MS = 150

/** Avisos breves al guardar (doc 04 §9). Se anuncian a lectores de pantalla con aria-live. */
export function AvisosProvider({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<(Aviso & { id: number; saliendo?: boolean })[]>([])

  // Al cerrar (por tiempo o con la X), el aviso se desvanece y luego se quita. Con «reducir movimiento», al
  // instante.
  const quitar = useCallback((id: number) => {
    const fuera = () => setAvisos((a) => a.filter((x) => x.id !== id))
    if (reducirMovimiento()) return fuera()
    setAvisos((a) => a.map((x) => (x.id === id ? { ...x, saliendo: true } : x)))
    setTimeout(fuera, SALIDA_MS)
  }, [])
  const avisar = useCallback(
    (aviso: Aviso) => {
      const id = Date.now() + Math.random()
      setAvisos((a) => [...a.slice(-2), { ...aviso, id }])
      setTimeout(() => quitar(id), aviso.tipo === 'error' ? 8000 : 4000)
    },
    [quitar],
  )
  const valor = useMemo(() => ({ avisar }), [avisar])

  return (
    <AvisosContext.Provider value={valor}>
      {children}
      <div
        aria-live="polite"
        // El botón y el panel del asistente ocupan la misma esquina: los avisos se apartan.
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-center gap-2 in-data-[asistente=abierto]:bottom-28 in-data-[asistente=boton]:bottom-24 sm:right-4 sm:left-auto sm:items-end lg:in-data-[asistente=abierto]:right-[456px] lg:in-data-[asistente=abierto]:bottom-4"
      >
        {avisos.map((a) => (
          <div
            key={a.id}
            role={a.tipo === 'error' ? 'alert' : 'status'}
            className={clsx(
              'flex w-full max-w-sm items-start gap-3 rounded-control border bg-superficie px-4 py-3 shadow-md',
              a.tipo === 'error' ? 'border-no-localizado' : 'border-borde',
              a.saliendo
                ? 'pointer-events-none motion-safe:animate-aviso-salir'
                : 'pointer-events-auto motion-safe:animate-aviso-entrar',
            )}
          >
            {a.tipo === 'error' ? (
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-no-localizado"
              />
            ) : (
              <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-stock" />
            )}
            <p className="flex-1 text-sm">{a.texto}</p>
            <button
              type="button"
              onClick={() => quitar(a.id)}
              aria-label="Cerrar aviso"
              className="-m-1 inline-flex size-7 items-center justify-center rounded-control text-texto-secundario hover:bg-fondo"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </AvisosContext.Provider>
  )
}
