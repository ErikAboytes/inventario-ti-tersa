import * as Dialog from '@radix-ui/react-dialog'
import clsx from 'clsx'
import { MessageSquareText } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { useMedia } from '@/lib/useMedia'
import { PanelAsistente } from './PanelAsistente'
import { abrirAsistente, cerrarAsistente, useRegistro } from './registro'

/** El chatbot solo existe si el sitio se compiló con `VITE_CHAT_ACTIVO=si` (docs/08-chatbot.md § 6). */
const CHAT_ACTIVO = import.meta.env.VITE_CHAT_ACTIVO === 'si'

/** Pantallas con su propia barra fija al pie en el teléfono. */
const CON_BARRA_AL_PIE = new Set(['/asignaciones/nueva'])

/**
 * P-32: asistente de consultas, desplegable desde cualquier pantalla (docs/04-diseno-ui-ux.md, docs/08-chatbot.md).
 * AppShell lo monta solo para Administradores mientras dure el piloto, igual que la Edge Function.
 */
export function Asistente({ activo = CHAT_ACTIVO }: { activo?: boolean }) {
  return activo ? <BotonYPanel /> : null
}

function BotonYPanel() {
  const { abierto, sinLeer } = useRegistro()
  const { pathname } = useLocation()
  // En computadora convive con la pantalla; en teléfono y tableta la cubre.
  const convive = useMedia('(min-width: 64rem)', true)
  const boton = useRef<HTMLButtonElement>(null)
  const porEnlace = useRef(false)

  // Los avisos salen en la misma esquina: se apartan según lo que haya (Avisos.tsx).
  useEffect(() => {
    document.documentElement.dataset.asistente = abierto ? 'abierto' : 'boton'
    return () => {
      delete document.documentElement.dataset.asistente
    }
  }, [abierto])

  return (
    <Dialog.Root
      open={abierto}
      onOpenChange={(abrir) => (abrir ? abrirAsistente() : cerrarAsistente())}
      modal={!convive}
    >
      {abierto ? null : (
        <button
          ref={boton}
          type="button"
          onClick={abrirAsistente}
          aria-haspopup="dialog"
          aria-label={sinLeer ? 'Abrir asistente, hay una respuesta nueva' : 'Abrir asistente'}
          title="Asistente"
          className={clsx(
            'fixed right-4 bottom-4 z-20 inline-flex size-14 items-center justify-center rounded-full bg-marca-azul text-white shadow-lg transition-[background-color,scale] duration-150 hover:bg-marca-azul-oscuro motion-safe:animate-velo-entrar motion-safe:active:scale-[0.96] sm:right-6 sm:bottom-6 print:hidden',
            CON_BARRA_AL_PIE.has(pathname) && 'max-sm:hidden',
          )}
        >
          <MessageSquareText aria-hidden="true" className="size-6" strokeWidth={1.5} />
          {sinLeer ? (
            <span
              aria-hidden="true"
              className="absolute top-0 right-0 size-4 rounded-full border-2 border-superficie bg-marca-amarillo"
            />
          ) : null}
        </button>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-tinta/40 motion-safe:data-[state=closed]:animate-velo-salir motion-safe:data-[state=open]:animate-velo-entrar" />
        <PanelAsistente
          convive={convive}
          alSeguirEnlace={() => {
            if (convive) return
            porEnlace.current = true
            cerrarAsistente()
          }}
          alSoltarFoco={() => {
            // Tras seguir un enlace, AppShell ya llevó el foco al título de la pantalla nueva.
            if (!porEnlace.current) boton.current?.focus()
            porEnlace.current = false
          }}
        />
      </Dialog.Portal>
    </Dialog.Root>
  )
}
