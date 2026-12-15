// Filtro previo a la IA (docs/08-chatbot.md §4). Las preguntas por una persona, una serie o un folio se mandan
// al buscador del sistema y nunca salen a Google. Reduce el riesgo, no lo elimina: un nombre o un apellido
// sueltos no se distinguen de una palabra cualquiera y pueden pasar.
import { normalizar } from './texto.ts'

export type Motivo = 'correo' | 'telefono' | 'folio' | 'serie' | 'nombre'
export type Detectado = { motivo: Motivo; buscar: string }

const CORREO = /[^\s@]+@[^\s@]+\.[^\s@]+/
// 10 dígitos o más, con espacios o guiones entre ellos.
const TELEFONO = /(?:\+?\d[\s-]?){10,}/
// CC-26-0001, CD-26-0001 y los que trajo el Excel (SIS0123, HIST-0001).
const FOLIO = /\b(?:C[CD]-\d{2}-\d{3,}|SIS\d{3,}|HIST-\d{3,})\b/i
// Letras y números juntos, de 6 caracteres o más: 5CG1234XYZ. Deja pasar «16gb» o «i7».
const SERIE = /\b(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9-]{6,}\b/i

/**
 * Pares de palabras seguidas, sin las cortas: «Ana Ruiz Pérez» → «ana ruiz», «ruiz perez»; «María de la Luz»
 * → «maria luz».
 */
function pares(texto: string): string[] {
  const p = normalizar(texto)
    .split(' ')
    .filter((x) => x.length >= 3)
  return p.slice(1).map((b, i) => `${p[i]} ${b}`)
}

/**
 * Prepara la búsqueda de nombres: los pares de palabras de los colaboradores, menos los que también forman un
 * nombre del catálogo («López Mateos» es una sucursal y una persona puede apellidarse así).
 */
export function prepararNombres(colaboradores: string[], catalogo: string[]): Set<string> {
  const delCatalogo = new Set(catalogo.flatMap(pares))
  return new Set(colaboradores.flatMap(pares).filter((p) => !delCatalogo.has(p)))
}

export function detectarDatosPersonales(pregunta: string, nombres: Set<string>): Detectado | null {
  const correo = pregunta.match(CORREO)
  if (correo) return { motivo: 'correo', buscar: correo[0] }
  const folio = pregunta.match(FOLIO)
  if (folio) return { motivo: 'folio', buscar: folio[0].toUpperCase() }
  // Sin fechas, que también son dígitos seguidos.
  const telefono = pregunta.replace(/\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/g, ' ').match(TELEFONO)
  if (telefono) return { motivo: 'telefono', buscar: '' }
  const serie = pregunta.match(SERIE)
  if (serie) return { motivo: 'serie', buscar: serie[0].toUpperCase() }
  const nombre = pares(pregunta).find((p) => nombres.has(p))
  if (nombre) return { motivo: 'nombre', buscar: nombre }
  return null
}
