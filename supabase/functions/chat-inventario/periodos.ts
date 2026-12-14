// Fechas del chatbot. La IA devuelve periodos con nombre («semana_pasada») y aquí se convierten en días, para
// que el cálculo no dependa de ella. Fechas AAAA-MM-DD, ambas inclusive; la semana va de lunes a domingo.
import type { Filtros } from './catalogo.ts'

export type Rango = { desde: string; hasta: string }

const DIA = 24 * 60 * 60 * 1000
const aUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const aIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const sumar = (iso: string, dias: number) => aIso(aUtc(iso) + dias * DIA)

/** ¿Es un día real en formato AAAA-MM-DD? (rechaza 2026-02-30) */
export function esFecha(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const ms = aUtc(valor)
  return !Number.isNaN(ms) && aIso(ms) === valor
}

/** El día de hoy en Tijuana, la misma zona que usa privado.hoy() en la base. */
export function hoyTijuana(ahora: Date = new Date()): string {
  return ahora.toLocaleDateString('sv-SE', { timeZone: 'America/Tijuana' })
}

/** Días que abarca el periodo de una consulta; null si no se pidió ninguno. */
export function calcularPeriodo(f: Filtros, hoy: string): Rango | null {
  const [anio, mes] = hoy.split('-').map(Number)
  const lunes = sumar(hoy, -((new Date(aUtc(hoy)).getUTCDay() + 6) % 7))
  // Date.UTC acepta meses fuera de 0–11 y recorre el año solo.
  const mesCompleto = (m: number): Rango => ({
    desde: aIso(Date.UTC(anio, m - 1, 1)),
    hasta: aIso(Date.UTC(anio, m, 0)),
  })

  switch (f.periodo) {
    case undefined:
      return null
    case 'hoy':
      return { desde: hoy, hasta: hoy }
    case 'ayer':
      return { desde: sumar(hoy, -1), hasta: sumar(hoy, -1) }
    case 'esta_semana':
      return { desde: lunes, hasta: sumar(lunes, 6) }
    case 'semana_pasada':
      return { desde: sumar(lunes, -7), hasta: sumar(lunes, -1) }
    case 'este_mes':
      return mesCompleto(mes)
    case 'mes_pasado':
      return mesCompleto(mes - 1)
    case 'este_anio':
      return { desde: `${anio}-01-01`, hasta: `${anio}-12-31` }
    case 'anio_pasado':
      return { desde: `${anio - 1}-01-01`, hasta: `${anio - 1}-12-31` }
    case 'ultimos_dias':
      // «Últimos 7 días» incluye hoy.
      return { desde: sumar(hoy, 1 - (f.periodo_dias ?? 1)), hasta: hoy }
    case 'rango':
      // validarInterpretacion() garantiza «desde»; sin «hasta» es «desde tal día a la fecha».
      return { desde: f.desde ?? hoy, hasta: f.hasta ?? hoy }
  }
}
