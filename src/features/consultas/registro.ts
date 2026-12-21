import { useSyncExternalStore } from 'react'
import {
  consultar,
  ErrorConsulta,
  type Interpretacion,
  type Respuesta,
  type Solicitud,
} from './datos'

// Conversación con el asistente (P-32). Vive en memoria, fuera de React, para que se conserve al cambiar de pantalla
// (incluso con una pregunta en curso) y se borre al recargar o cerrar sesión. No se guarda en el navegador.

export type Tarjeta = {
  id: number
  /** Título de la tarjeta: la pregunta, o el nombre de la opción elegida. */
  titulo: string
  /** La pregunta que se escribió; en una opción elegida, la que la originó. */
  pregunta: string
  esOpcion: boolean
  hora: Date
  solicitud: Solicitud
  estado: 'cargando' | 'lista' | 'error'
  /** Ya pasaron 8 s sin respuesta. */
  lenta?: boolean
  respuesta?: Respuesta
  error?: string
  /** Índice de la opción elegida en una tarjeta de opciones. */
  elegida?: number
  reportada?: boolean
}

export type Registro = {
  /** El panel está desplegado. */
  abierto: boolean
  /** Llegó una respuesta con el panel cerrado. */
  sinLeer: boolean
  tarjetas: Tarjeta[]
  /** Texto del campo; aquí para que una falla de red pueda devolver la pregunta. */
  borrador: string
  /** La función respondió que el asistente está apagado (503). */
  apagado: boolean
  /** La función respondió que la cuenta no puede usarlo (403). */
  sinPermiso: boolean
  /** Lo que se anuncia a lectores de pantalla. */
  anuncio: string
}

export const MAX_TARJETAS = 20
export const LENTA_MS = 8_000
export const ESPERA_MS = 25_000

const VACIO: Registro = {
  abierto: false,
  sinLeer: false,
  tarjetas: [],
  borrador: '',
  apagado: false,
  sinPermiso: false,
  anuncio: '',
}

let registro = VACIO
let siguiente = 1
let enCurso: AbortController | null = null
const oyentes = new Set<() => void>()

function cambiar(parcial: Partial<Registro>) {
  registro = { ...registro, ...parcial }
  oyentes.forEach((avisar) => avisar())
}

const cambiarTarjeta = (id: number, parcial: Partial<Tarjeta>) =>
  cambiar({ tarjetas: registro.tarjetas.map((t) => (t.id === id ? { ...t, ...parcial } : t)) })

export const leerRegistro = () => registro

export function useRegistro(): Registro {
  return useSyncExternalStore((avisar) => {
    oyentes.add(avisar)
    return () => oyentes.delete(avisar)
  }, leerRegistro)
}

export const escribirBorrador = (borrador: string) => cambiar({ borrador })

/** «Nueva conversación»: olvida todo, también la pregunta en curso. */
export function vaciarConsultas() {
  enCurso?.abort()
  enCurso = null
  cambiar({ ...VACIO, abierto: registro.abierto })
}

/** Cierre de sesión: además cierra el panel. */
export function reiniciarAsistente() {
  vaciarConsultas()
  cerrarAsistente()
}

/** Al abrirlo se puede intentar de nuevo aunque estuviera apagado: quizá ya lo encendieron. */
export const abrirAsistente = () =>
  cambiar({ abierto: true, sinLeer: false, apagado: false, sinPermiso: false })

export const cerrarAsistente = () => cambiar({ abierto: false })

export const hayEnCurso = (r: Registro) => r.tarjetas.some((t) => t.estado === 'cargando')

/** La consulta de la última respuesta, para entender «¿y en Mexicali?». */
function anterior(): Interpretacion | undefined {
  const t = registro.tarjetas.findLast((t) => t.respuesta?.tipo === 'respuesta')
  return t?.respuesta?.tipo === 'respuesta' ? t.respuesta.interpretacion : undefined
}

/** Última pregunta escrita, para recuperarla con ↑. */
export const ultimaPregunta = (r: Registro) => r.tarjetas.findLast((t) => !t.esOpcion)?.pregunta

export function preguntar(texto: string) {
  const pregunta = texto.trim()
  if (!pregunta || hayEnCurso(registro)) return
  const previa = anterior()
  agregar({
    titulo: pregunta,
    pregunta,
    esOpcion: false,
    solicitud: previa ? { pregunta, anterior: previa } : { pregunta },
  })
}

export function elegirOpcion(id: number, indice: number) {
  const t = registro.tarjetas.find((t) => t.id === id)
  if (t?.respuesta?.tipo !== 'opciones' || t.elegida !== undefined || hayEnCurso(registro)) return
  const opcion = t.respuesta.opciones[indice]
  if (!opcion) return
  cambiarTarjeta(id, { elegida: indice })
  agregar({
    titulo: opcion.texto,
    pregunta: t.pregunta,
    esOpcion: true,
    solicitud: { interpretacion: opcion.interpretacion },
  })
}

function agregar(d: Pick<Tarjeta, 'titulo' | 'pregunta' | 'esOpcion' | 'solicitud'>) {
  const t: Tarjeta = { ...d, id: siguiente++, hora: new Date(), estado: 'cargando' }
  cambiar({ tarjetas: [...registro.tarjetas, t].slice(-MAX_TARJETAS), anuncio: '' })
  void enviar(t.id, t.solicitud)
}

/** Repite lo mismo en la misma tarjeta. */
export function reintentar(id: number) {
  const t = registro.tarjetas.find((t) => t.id === id)
  if (t?.estado !== 'error' || hayEnCurso(registro)) return
  cambiarTarjeta(id, { estado: 'cargando', error: undefined, lenta: false, hora: new Date() })
  // La falla devolvió la pregunta al campo; si nadie la cambió, ya no hace falta ahí.
  cambiar({ anuncio: '', ...(registro.borrador === t.pregunta ? { borrador: '' } : {}) })
  void enviar(id, t.solicitud)
}

export const marcarReportada = (id: number) => cambiarTarjeta(id, { reportada: true })

async function enviar(id: number, solicitud: Solicitud) {
  const control = new AbortController()
  enCurso = control
  let agotada = false
  const lenta = setTimeout(() => {
    cambiarTarjeta(id, { lenta: true })
    cambiar({ anuncio: 'Está tardando más de lo normal.' })
  }, LENTA_MS)
  const espera = setTimeout(() => {
    agotada = true
    control.abort()
  }, ESPERA_MS)

  try {
    const respuesta = await consultar(solicitud, control.signal)
    if (enCurso !== control) return
    cambiarTarjeta(id, { estado: 'lista', respuesta })
    cambiar({
      anuncio: anuncioDe(respuesta),
      apagado: false,
      sinPermiso: false,
      sinLeer: !registro.abierto,
    })
  } catch (e) {
    // Se vació el registro mientras respondía.
    if (enCurso !== control) return
    const falla = e instanceof ErrorConsulta ? e : new ErrorConsulta('Ocurrió un error inesperado.')
    const error = agotada ? 'La consulta tardó demasiado.' : falla.message
    cambiarTarjeta(id, { estado: 'error', error })
    const t = registro.tarjetas.find((t) => t.id === id)
    const devolver = (agotada || falla.sinRespuesta) && t && !t.esOpcion && !registro.borrador
    cambiar({
      anuncio: error,
      apagado: falla.estado === 503,
      sinPermiso: falla.estado === 403,
      sinLeer: !registro.abierto,
      ...(devolver ? { borrador: t.pregunta } : {}),
    })
  } finally {
    clearTimeout(lenta)
    clearTimeout(espera)
    if (enCurso === control) enCurso = null
  }
}

/** Texto principal, filtros entendidos y avisos; de la tabla solo cuántas filas tiene (doc 04, P-32). */
export function anuncioDe(r: Respuesta): string {
  if (r.tipo === 'opciones') return `${r.texto} ${r.opciones.length} opciones.`
  if (r.tipo !== 'respuesta') return r.texto
  const filas = r.tabla?.filas.length ?? 0
  return [
    r.texto,
    r.filtros.length ? `Entendí: ${r.filtros.map((f) => f.valor).join(', ')}.` : '',
    ...r.avisos.map((a) => `Aviso: ${a}`),
    filas ? `Tabla de ${filas} ${filas === 1 ? 'fila' : 'filas'}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** «No hay laptops…» y «Ningún equipo pasó a…»: las plantillas de la función cuando el total es cero. */
export const sinResultados = (r: Respuesta) =>
  r.tipo === 'respuesta' && /^(No hay|Ningún) /.test(r.texto)
