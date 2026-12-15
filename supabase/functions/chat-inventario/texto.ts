// Comparación de textos del chatbot: sin acentos, mayúsculas ni plural, como los escribe la gente.

/** Minúsculas, sin acentos y con un solo espacio entre palabras. */
export const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** «laptops» → «laptop», «monitores» → «monitor». Basta para comparar, no para escribir. */
export const singular = (palabra: string) =>
  palabra.length > 4 && /[^aeiou]es$/.test(palabra)
    ? palabra.slice(0, -2)
    : palabra.length > 3 && palabra.endsWith('s')
      ? palabra.slice(0, -1)
      : palabra

export const palabras = (s: string) => normalizar(s).split(' ').filter(Boolean).map(singular)

/** Mismo texto, sin contar acentos, mayúsculas ni plural. */
export const igual = (a: string, b: string) => palabras(a).join(' ') === palabras(b).join(' ')

/** Todas las palabras de `buscado` aparecen en `texto`, en cualquier orden. */
export function contiene(texto: string, buscado: string): boolean {
  const disponibles = palabras(texto)
  const buscadas = palabras(buscado)
  return (
    buscadas.length > 0 &&
    buscadas.every((p) => disponibles.some((d) => d === p || d.startsWith(p)))
  )
}

export const formatoNumero = (n: number) => n.toLocaleString('es-MX')

/** AAAA-MM-DD → DD/MM/AAAA */
export const formatoFecha = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')
