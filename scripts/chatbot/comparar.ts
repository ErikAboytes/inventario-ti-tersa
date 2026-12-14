// ¿La IA entendió lo mismo que se esperaba? Separado de evaluar.ts para poder probarlo sin red.
import {
  CONSULTAS,
  type Interpretacion,
} from '../../supabase/functions/chat-inventario/catalogo.ts'
import { validarInterpretacion } from '../../supabase/functions/chat-inventario/interpretar.ts'
import type { Esperado } from './casos.ts'

/** Pasa el caso por la misma validación que la respuesta de la IA, para comparar filtros ya normalizados. */
export function aInterpretacion(e: Esperado): Interpretacion {
  const v = validarInterpretacion(e)
  if (!v.ok) throw new Error(`Caso mal escrito (${v.motivo}): ${JSON.stringify(e)}`)
  return v.interpretacion
}

// Los textos se relacionan después con el catálogo, sin distinguir acentos, mayúsculas ni plural.
const texto = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/s$/, '')

const clave = (i: Interpretacion) =>
  JSON.stringify([
    i.consulta,
    Object.entries(i.filtros)
      .map(([n, v]) => [n, Array.isArray(v) ? [...v].sort() : typeof v === 'string' ? texto(v) : v])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  ])

export const coincide = (obtenida: Interpretacion, esperados: Esperado[]) =>
  esperados.some((e) => clave(aInterpretacion(e)) === clave(obtenida))

export const resumir = (i: Interpretacion) =>
  CONSULTAS[i.consulta].campos.length ? `${i.consulta} ${JSON.stringify(i.filtros)}` : i.consulta
