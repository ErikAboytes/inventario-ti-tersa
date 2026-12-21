import { useMedia } from './useMedia'

/**
 * true desde `md` de Tailwind (48rem): decide dónde se pintan componentes que no deben duplicarse (p. ej. los
 * filtros). Sin matchMedia (pruebas en jsdom) se asume escritorio.
 */
export const useEsEscritorio = () => useMedia('(min-width: 48rem)', true)
