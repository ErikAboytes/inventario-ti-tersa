import * as Dialog from '@radix-ui/react-dialog'
import clsx from 'clsx'
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { reducirMovimiento } from '../../lib/movimiento'
import { Button } from './Button'

type Props = {
  abierto: boolean
  alCambiar: (abierto: boolean) => void
  titulo: string
  descripcion?: string
  children: ReactNode
  /** Botones al pie (alineados a la derecha). */
  pie?: ReactNode
  ancho?: 'sm' | 'md' | 'lg'
}

/** Lo que dura `animate-dialogo-salir`. */
const SALIDA_MS = 140

const puedeAnimarSalida = () => typeof window.matchMedia === 'function' && !reducirMovimiento()

/** «Cancelar» del pie de un diálogo: lo cierra con su animación de salida y luego llama a `alCambiar(false)`. */
export function CerrarDialogo(props: ComponentProps<typeof Button>) {
  return (
    <Dialog.Close asChild>
      <Button variante="secundario" {...props} />
    </Dialog.Close>
  )
}

/** Diálogo base (Radix): Escape y botón visible lo cierran, atrapa el foco y lo devuelve al cerrar. */
export function Dialogo({
  abierto,
  alCambiar,
  titulo,
  descripcion,
  children,
  pie,
  ancho = 'md',
}: Props) {
  // Los diálogos se abren por estado (sin Dialog.Trigger), así que Radix no sabe a quién devolver el foco:
  // se guarda el elemento que lo abrió y se restaura al cerrar (doc 04 §10).
  const origen = useRef<HTMLElement | null>(null)

  // Casi todas las pantallas desmontan su diálogo en cuanto se cierra, lo que cortaría la animación de salida.
  // Por eso, al cerrarlo desde dentro (X, Escape, clic fuera o `CerrarDialogo`), primero se anima y después se
  // avisa. Sin animación posible (pruebas, «reducir movimiento») se avisa al instante.
  const [cerrando, setCerrando] = useState(false)
  const pausa = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(pausa.current), [])
  const cambiar = (abrir: boolean) => {
    if (abrir || !puedeAnimarSalida()) return alCambiar(abrir)
    setCerrando(true)
    pausa.current = setTimeout(() => {
      setCerrando(false)
      alCambiar(false)
    }, SALIDA_MS)
  }

  return (
    <Dialog.Root open={abierto && !cerrando} onOpenChange={cambiar}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-tinta/40 motion-safe:data-[state=closed]:animate-velo-salir motion-safe:data-[state=open]:animate-velo-entrar" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            origen.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null
            const campo = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
              '[data-cuerpo] :is(input, select, textarea):not([disabled], [data-sin-autofoco])',
            )
            if (campo) {
              e.preventDefault()
              campo.focus()
            }
          }}
          onCloseAutoFocus={(e) => {
            if (origen.current?.isConnected) {
              e.preventDefault()
              origen.current.focus()
            }
          }}
          className={clsx(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-tarjeta bg-superficie shadow-lg outline-none motion-safe:data-[state=closed]:animate-dialogo-salir motion-safe:data-[state=open]:animate-dialogo-entrar',
            { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' }[ancho],
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-borde px-6 py-4">
            <div className="flex flex-col gap-1">
              <Dialog.Title className="text-lg font-semibold">{titulo}</Dialog.Title>
              {descripcion ? (
                <Dialog.Description className="text-sm text-texto-secundario">
                  {descripcion}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{titulo}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Cerrar"
              className="-mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-control hover:bg-marca-azul-50"
            >
              <X aria-hidden="true" className="size-5" strokeWidth={1.5} />
            </Dialog.Close>
          </div>
          <div data-cuerpo className="overflow-y-auto px-6 py-5">
            {children}
          </div>
          {pie ? (
            <div className="flex flex-wrap justify-end gap-3 border-t border-borde px-6 py-4">
              {pie}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
