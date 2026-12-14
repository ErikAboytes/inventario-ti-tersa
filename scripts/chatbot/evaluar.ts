// Mide cuántas preguntas entiende la IA (docs/08-chatbot.md §6). Gasta cuota: una solicitud por pregunta.
//
//   npm run chatbot:evaluar                        las 36 preguntas con sus variantes
//   npm run chatbot:evaluar -- --base              solo las 36 aprobadas
//   npm run chatbot:evaluar -- --grupo contratos   un grupo
//   npm run chatbot:evaluar -- --caso 9            una pregunta con sus variantes
//   npm run chatbot:evaluar -- --modelo gemini-3.6-flash --por-minuto 5
//
// La llave se lee de GEMINI_API_KEY en supabase/functions/.env, que git ignora.
import { existsSync } from 'node:fs'
import { setTimeout as esperar } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { crearGemini, MODELO } from '../../supabase/functions/chat-inventario/gemini.ts'
import { interpretar } from '../../supabase/functions/chat-inventario/interpretar.ts'
import { CASOS, HOY } from './casos.ts'
import { aInterpretacion, coincide, resumir } from './comparar.ts'

const ENV = 'supabase/functions/.env'
const META_VARIANTES = 0.95

const { values: opciones } = parseArgs({
  options: {
    base: { type: 'boolean', default: false },
    grupo: { type: 'string' },
    caso: { type: 'string' },
    modelo: { type: 'string', default: MODELO },
    'por-minuto': { type: 'string', default: '10' },
  },
})

if (existsSync(ENV)) process.loadEnvFile(ENV)
const llave = process.env.GEMINI_API_KEY
if (!llave) {
  console.error(`Falta GEMINI_API_KEY. Agrégala en ${ENV}.`)
  process.exit(1)
}
const porMinuto = Number(opciones['por-minuto'])
if (!(porMinuto > 0)) {
  console.error('--por-minuto debe ser un número mayor que 0.')
  process.exit(1)
}

const pendientes = CASOS.filter(
  (c) =>
    (!opciones.grupo || c.grupo === opciones.grupo) &&
    (!opciones.caso || c.n === Number(opciones.caso)),
).flatMap((c) =>
  (opciones.base ? c.preguntas.slice(0, 1) : c.preguntas).map((pregunta, i) => ({
    caso: c,
    pregunta,
    esBase: i === 0,
  })),
)
if (pendientes.length === 0) {
  console.error('Ningún caso coincide con --grupo o --caso.')
  process.exit(1)
}

const proveedor = crearGemini({ llave, modelo: opciones.modelo })
const pausa = 60_000 / porMinuto
const cuenta = { base: 0, baseBien: 0, variantes: 0, variantesBien: 0 }
const tiempos: number[] = []
let tokensEntrada = 0
let tokensSalida = 0
let interrumpida = false

console.log(`${opciones.modelo} · ${pendientes.length} preguntas · ${porMinuto} por minuto\n`)

for (const [i, { caso, pregunta, esBase }] of pendientes.entries()) {
  if (i > 0) await esperar(pausa)
  const anterior = caso.anterior && aInterpretacion(caso.anterior)
  let inicio = Date.now()
  let r = await interpretar(proveedor, pregunta, HOY, anterior)
  if (!r.ok && r.fallo === 'limite_minuto') {
    console.log('… límite por minuto, espero 60 s')
    await esperar(60_000)
    inicio = Date.now()
    r = await interpretar(proveedor, pregunta, HOY, anterior)
  }
  // Un servicio caído o sin cuota no dice nada de si la IA entiende: se detiene en vez de contarlo como error.
  if (!r.ok && r.fallo !== 'respuesta_invalida') {
    console.error(`\nSe detuvo en la pregunta ${caso.n}: ${r.fallo} (${r.detalle}).`)
    interrumpida = true
    break
  }

  const bien = r.ok && coincide(r.interpretacion, caso.esperado)
  if (esBase) {
    cuenta.base++
    if (bien) cuenta.baseBien++
  } else {
    cuenta.variantes++
    if (bien) cuenta.variantesBien++
  }
  if (r.ok) {
    tiempos.push(Date.now() - inicio)
    tokensEntrada += r.tokensEntrada
    tokensSalida += r.tokensSalida
  }

  console.log(`${bien ? '✓' : '✗'} ${caso.n}${esBase ? '' : ' (variante)'} ${pregunta}`)
  if (!bien) {
    console.log(
      `    esperaba: ${caso.esperado.map((e) => resumir(aInterpretacion(e))).join('  o  ')}`,
    )
    console.log(`    entendió: ${r.ok ? resumir(r.interpretacion) : `nada (${r.detalle})`}`)
  }
}

const porcentaje = (n: number, de: number) => (de ? `${((n / de) * 100).toFixed(1)} %` : '—')
tiempos.sort((a, b) => a - b)
console.log(
  [
    '',
    `Aprobadas:  ${cuenta.baseBien}/${cuenta.base} (${porcentaje(cuenta.baseBien, cuenta.base)})`,
    `Variantes:  ${cuenta.variantesBien}/${cuenta.variantes} (${porcentaje(cuenta.variantesBien, cuenta.variantes)})`,
    ...(tiempos.length
      ? [
          `Tiempo:     ${tiempos[Math.floor(tiempos.length / 2)]} ms (mediana), ${tiempos.at(-1)} ms (máximo)`,
          `Tokens:     ${Math.round(tokensEntrada / tiempos.length)} de entrada y ${Math.round(tokensSalida / tiempos.length)} de salida por pregunta`,
        ]
      : []),
  ].join('\n'),
)

const cumple =
  !interrumpida &&
  cuenta.baseBien === cuenta.base &&
  cuenta.variantesBien >= cuenta.variantes * META_VARIANTES
console.log(
  interrumpida ? 'Evaluación incompleta.' : cumple ? 'Cumple la meta.' : 'No cumple la meta.',
)
process.exitCode = cumple ? 0 : 1
