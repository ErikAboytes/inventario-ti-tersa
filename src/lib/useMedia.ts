import { useCallback, useSyncExternalStore } from 'react'

const hay = () => typeof window.matchMedia === 'function'

/** Sigue una media query. Sin matchMedia (pruebas en jsdom) devuelve `sinSoporte`. */
export function useMedia(consulta: string, sinSoporte: boolean): boolean {
  const suscribir = useCallback(
    (avisar: () => void) => {
      if (!hay()) return () => {}
      const mq = window.matchMedia(consulta)
      mq.addEventListener('change', avisar)
      return () => mq.removeEventListener('change', avisar)
    },
    [consulta],
  )
  return useSyncExternalStore(
    suscribir,
    () => (hay() ? window.matchMedia(consulta).matches : sinSoporte),
    () => sinSoporte,
  )
}
