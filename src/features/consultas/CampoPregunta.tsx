import { LoaderCircle, SendHorizontal } from 'lucide-react'
import { useId, useLayoutEffect, type KeyboardEvent, type RefObject } from 'react'
import { Button } from '@/components/ui/Button'
import { MAX_PREGUNTA } from './datos'
import { escribirBorrador, hayEnCurso, preguntar, ultimaPregunta, type Registro } from './registro'

const CONTADOR_DESDE = 250

/**
 * Campo fijo al pie. Con teclado físico, Enter envía; en pantallas táctiles salta de línea y solo envía el botón,
 * para no gastar cuota con preguntas a medias. Con el campo vacío, ↑ recupera la última pregunta.
 */
export function CampoPregunta({
  registro,
  ref,
  tactil,
  deshabilitado,
}: {
  registro: Registro
  ref: RefObject<HTMLTextAreaElement | null>
  tactil: boolean
  deshabilitado: boolean
}) {
  const id = useId()
  const texto = registro.borrador
  const ocupado = hayEnCurso(registro)

  // Crece con el texto; el tope de tres renglones lo pone `max-h`.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [texto, ref])

  function enviar() {
    if (!texto.trim() || ocupado) return
    preguntar(texto)
    escribirBorrador('')
    // Al enviar con el botón, este se deshabilita y perdería el foco. En el teléfono no se reabre el teclado.
    if (!tactil) ref.current?.focus()
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey && !tactil) {
      e.preventDefault()
      enviar()
    }
    const ultima = ultimaPregunta(registro)
    if (e.key === 'ArrowUp' && !texto && ultima) {
      e.preventDefault()
      escribirBorrador(ultima)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        enviar()
      }}
      className="border-t border-borde bg-superficie px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="sr-only">
          Pregunta
        </label>
        <textarea
          id={id}
          ref={ref}
          rows={1}
          value={texto}
          maxLength={MAX_PREGUNTA}
          disabled={deshabilitado}
          onChange={(e) => escribirBorrador(e.target.value)}
          onKeyDown={alTeclear}
          enterKeyHint={tactil ? 'enter' : 'send'}
          autoComplete="off"
          aria-describedby={tactil ? undefined : `${id}-ayuda`}
          placeholder="Ej.: monitores HP asignados"
          className="max-h-24 min-h-11 min-w-0 flex-1 resize-none rounded-control border border-borde-control bg-superficie px-3 py-2 text-base placeholder:text-texto-secundario disabled:bg-fondo disabled:text-texto-secundario"
        />
        <Button
          type="submit"
          disabled={!texto.trim() || ocupado || deshabilitado}
          aria-label={ocupado ? 'Consultando…' : 'Preguntar'}
          title="Preguntar"
          className="size-11 shrink-0 px-0!"
        >
          {ocupado ? (
            <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
          ) : (
            <SendHorizontal aria-hidden="true" className="size-5" strokeWidth={1.5} />
          )}
        </Button>
      </div>
      <div className="mt-1 flex justify-between gap-4 text-sm text-texto-secundario">
        {tactil ? null : (
          <p id={`${id}-ayuda`}>
            Enter envía ·{' '}
            {ultimaPregunta(registro) ? '↑ recupera la última' : 'Mayús+Enter salta de línea'}
          </p>
        )}
        {texto.length >= CONTADOR_DESDE ? (
          <p className="ml-auto tabular-nums">
            <span className="sr-only">Caracteres: </span>
            {texto.length}/{MAX_PREGUNTA}
          </p>
        ) : null}
      </div>
    </form>
  )
}
