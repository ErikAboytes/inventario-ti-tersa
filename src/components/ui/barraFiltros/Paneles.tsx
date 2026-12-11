// Contenedores de los filtros de BarraFiltros: «Más filtros» en escritorio y el panel del teléfono.
import * as Dialog from '@radix-ui/react-dialog'
import clsx from 'clsx'
import { SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useAlCambiar } from '@/lib/movimiento'
import { Button } from '../Button'
import { VarianteFiltro } from './variante'

/** «(N)» de los botones de filtros; se asienta cuando cambia el número (no al abrir la pantalla). */
function Contador({ n }: { n: number }) {
  const cambios = useAlCambiar(n)
  if (!n) return null
  return (
    <>
      {' '}
      <span
        key={cambios}
        className={clsx(cambios > 0 && 'inline-block motion-safe:animate-asentar')}
      >
        ({n})
      </span>
    </>
  )
}

/** Escritorio: panel flotante con los filtros secundarios. Escape o un clic fuera lo cierran. */
export function MasFiltros({ activos, children }: { activos: number; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false)
  const id = useId()
  const contenedor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: PointerEvent) => {
      if (!contenedor.current?.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('pointerdown', fuera)
    panel.current?.querySelector<HTMLElement>('select, input')?.focus()
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierto])

  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' && abierto) {
      e.stopPropagation()
      setAbierto(false)
      boton.current?.focus()
    }
  }

  return (
    <div ref={contenedor} className="relative shrink-0" onKeyDown={teclas}>
      <button
        ref={boton}
        type="button"
        aria-expanded={abierto}
        aria-controls={id}
        onClick={() => setAbierto((a) => !a)}
        className={clsx(
          'inline-flex min-h-10 items-center gap-2 rounded-control border bg-superficie px-3 text-sm font-medium hover:bg-marca-azul-50',
          activos ? 'border-marca-azul text-marca-azul' : 'border-borde-control',
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        <span>
          Más filtros
          <Contador n={activos} />
        </span>
      </button>
      {abierto ? (
        <div
          ref={panel}
          id={id}
          role="group"
          aria-label="Más filtros"
          className="absolute right-0 z-30 mt-1 grid w-[min(36rem,calc(100vw-2rem))] gap-4 rounded-tarjeta border border-borde bg-superficie p-4 shadow-lg motion-safe:origin-top-right motion-safe:animate-desplegar sm:grid-cols-2"
        >
          <VarianteFiltro.Provider value="apilada">{children}</VarianteFiltro.Provider>
          <div className="flex justify-end sm:col-span-2">
            <Button
              variante="secundario"
              onClick={() => {
                setAbierto(false)
                boton.current?.focus()
              }}
            >
              Listo
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Teléfono: todos los filtros en un panel que sube desde abajo (Radix: foco atrapado, Escape cierra). */
export function PanelFiltros({
  activos,
  total,
  alLimpiar,
  children,
}: {
  activos: number
  total?: number
  alLimpiar: () => void
  children: ReactNode
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <Dialog.Root open={abierto} onOpenChange={setAbierto}>
      <Dialog.Trigger
        className={clsx(
          'inline-flex min-h-10 items-center gap-2 rounded-control border bg-superficie px-3 text-sm font-medium',
          activos ? 'border-marca-azul text-marca-azul' : 'border-borde-control',
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4" />
        <span>
          Filtros
          <Contador n={activos} />
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-tinta/40 motion-safe:data-[state=closed]:animate-velo-salir motion-safe:data-[state=open]:animate-velo-entrar" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-tarjeta bg-superficie shadow-lg outline-none motion-safe:data-[state=closed]:animate-hoja-bajar motion-safe:data-[state=open]:animate-hoja-subir"
        >
          <div className="flex items-center justify-between border-b border-borde px-4 py-3">
            <Dialog.Title className="text-base font-semibold">Filtros</Dialog.Title>
            <Dialog.Close
              className="inline-flex size-10 items-center justify-center rounded-control hover:bg-marca-azul-50"
              aria-label="Cerrar filtros"
            >
              <X aria-hidden="true" className="size-5" />
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">
            <VarianteFiltro.Provider value="apilada">{children}</VarianteFiltro.Provider>
          </div>
          <div className="flex gap-3 border-t border-borde px-4 py-3">
            <Button variante="secundario" onClick={alLimpiar} disabled={!activos}>
              Limpiar
            </Button>
            <Dialog.Close asChild>
              <Button className="flex-1">
                {total === undefined
                  ? 'Ver resultados'
                  : `Ver ${new Intl.NumberFormat('es-MX').format(total)} ${total === 1 ? 'resultado' : 'resultados'}`}
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
