import { useLayoutEffect, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react'
import { Button } from '@/components/ui/Button'
import { MAX_PREGUNTA } from './datos'
import { escribirBorrador, hayEnCurso, preguntar, ultimaPregunta, type Registro } from './registro'

const CONTADOR_DESDE = 250
const TACTIL = '(pointer: coarse)'

function suscribir(avisar: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(TACTIL)
  mq.addEventListener('change', avisar)
  return () => mq.removeEventListener('change', avisar)
}
const leerTactil = () =>
  typeof window.matchMedia === 'function' && window.matchMedia(TACTIL).matches

/**
 * Campo fijo al pie. Con teclado físico, Enter envía; en pantallas táctiles salta de línea y solo envía el botón,
 * para no gastar cuota con preguntas a medias. Con el campo vacío, ↑ recupera la última pregunta.
 */
export function CampoPregunta({
  registro,
  ref,
}: {
  registro: Registro
  ref: RefObject<HTMLTextAreaElement | null>
}) {
  const tactil = useSyncExternalStore(suscribir, leerTactil, () => false)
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
      className="sticky bottom-0 z-10 -mx-4 border-t border-borde bg-fondo px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:px-0"
    >
      <div className="flex items-end gap-2">
        <label htmlFor="pregunta" className="sr-only">
          Pregunta
        </label>
        <textarea
          id="pregunta"
          ref={ref}
          rows={1}
          value={texto}
          maxLength={MAX_PREGUNTA}
          disabled={registro.apagado}
          onChange={(e) => escribirBorrador(e.target.value)}
          onKeyDown={alTeclear}
          enterKeyHint={tactil ? 'enter' : 'send'}
          autoComplete="off"
          aria-describedby={tactil ? undefined : 'ayuda-pregunta'}
          placeholder={
            tactil ? 'Ej.: monitores HP asignados' : 'Ej.: ¿cuántos monitores HP hay asignados?'
          }
          className="max-h-24 min-h-11 min-w-0 flex-1 resize-none rounded-control border border-borde-control bg-superficie px-3 py-2 text-base placeholder:text-texto-secundario disabled:bg-fondo disabled:text-texto-secundario"
        />
        <Button
          type="submit"
          disabled={!texto.trim() || ocupado || registro.apagado}
          className="min-h-11 shrink-0"
        >
          {ocupado ? 'Consultando…' : 'Preguntar'}
        </Button>
      </div>
      <div className="mt-1 flex justify-between gap-4 text-sm text-texto-secundario">
        {tactil ? null : (
          <p id="ayuda-pregunta">
            Enter envía · Mayús+Enter salta de línea
            {ultimaPregunta(registro) ? ' · ↑ recupera la última' : ''}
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
