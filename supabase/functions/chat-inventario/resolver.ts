// Relaciona los textos que entendió la IA («Tijuana», «HP», «ABC») con los catálogos de la base. Si un texto
// coincide con varios registros se ofrecen opciones; si no coincide con ninguno se dice, en vez de ignorarlo.
//
// La interpretación que sale de aquí lleva los nombres exactos del catálogo. Es la que la página reenvía como
// consulta anterior u opción elegida, y vuelve a resolverse igual sin llamar a la IA.
import type { Filtros, Interpretacion } from './catalogo.ts'
import { contiene, igual } from './texto.ts'

export type Catalogos = {
  marcas: string[]
  ubicaciones: { id: string; nombre: string; ciudad: string | null; estado: string | null }[]
  empresas: { id: string; clave: string; razon_social: string }[]
  contratos: { id: string; operacion: string }[]
  subcategorias: { id: string; nombre: string }[]
}

/** Filtros listos para las funciones chat_* de la base. */
export type FiltrosBase = {
  marca?: string
  ciudad?: string
  estado_republica?: string
  ubicacion_id?: string
  empresa_id?: string
  contrato_id?: string
  subcategoria_id?: string
}

/** Qué se encontró para cada texto, con su nombre para mostrarlo. */
export type Resueltos = {
  lugar?: { tipo: 'ciudad' | 'estado' | 'ubicacion'; nombre: string }
  marca?: string
  empresa?: string
  contrato?: string
  subcategoria?: string
}

export type Opcion = { texto: string; interpretacion: Interpretacion }

export type Resolucion =
  | { tipo: 'resuelta'; interpretacion: Interpretacion; base: FiltrosBase; resueltos: Resueltos }
  | { tipo: 'opciones'; campo: CampoTexto; buscado: string; opciones: Opcion[] }
  | { tipo: 'sin_coincidencia'; campo: CampoTexto; buscado: string; sugerencias: string[] }

export type CampoTexto = 'lugar' | 'marca' | 'empresa' | 'contrato' | 'subcategoria'

const MAX_OPCIONES = 6

type Candidato<T> = { valor: T; nombre: string; otros?: string[] }

/**
 * Coincidencias de un texto, de la más precisa a la menos: primero el nombre exacto, grupo por grupo (en el
 * lugar, la ciudad pesa más que el estado y este más que la sucursal); si no hay, las que contienen todas sus
 * palabras.
 */
function coincidencias<T>(buscado: string, grupos: Candidato<T>[][]): Candidato<T>[] {
  for (const grupo of grupos) {
    const exactos = grupo.filter((c) =>
      [c.nombre, ...(c.otros ?? [])].some((n) => igual(n, buscado)),
    )
    if (exactos.length) return exactos
  }
  const vistos = new Set<string>()
  return grupos
    .flat()
    .filter((c) => [c.nombre, ...(c.otros ?? [])].some((n) => contiene(n, buscado)))
    .filter((c) => !vistos.has(c.nombre) && Boolean(vistos.add(c.nombre)))
}

const distintos = (valores: (string | null)[]) =>
  [...new Set(valores.filter((v): v is string => Boolean(v)))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  )

export function resolver(interpretacion: Interpretacion, cat: Catalogos): Resolucion {
  const f = interpretacion.filtros
  const base: FiltrosBase = {}
  const resueltos: Resueltos = {}
  const canonicos: Filtros = { ...f }

  const lugares = (): Candidato<Resueltos['lugar']>[][] => [
    distintos(cat.ubicaciones.map((u) => u.ciudad)).map((n) => ({
      valor: { tipo: 'ciudad', nombre: n },
      nombre: n,
    })),
    distintos(cat.ubicaciones.map((u) => u.estado)).map((n) => ({
      valor: { tipo: 'estado', nombre: n },
      nombre: n,
    })),
    cat.ubicaciones.map((u) => ({
      valor: { tipo: 'ubicacion', nombre: u.nombre },
      nombre: u.nombre,
    })),
  ]

  const pasos: {
    campo: CampoTexto
    grupos: () => Candidato<unknown>[][]
    aplicar: (v: never) => void
  }[] = [
    {
      campo: 'lugar',
      grupos: lugares,
      aplicar: (l: NonNullable<Resueltos['lugar']>) => {
        resueltos.lugar = l
        canonicos.lugar = l.nombre
        if (l.tipo === 'ciudad') base.ciudad = l.nombre
        else if (l.tipo === 'estado') base.estado_republica = l.nombre
        else base.ubicacion_id = cat.ubicaciones.find((u) => u.nombre === l.nombre)!.id
      },
    },
    {
      campo: 'marca',
      grupos: () => [cat.marcas.map((m) => ({ valor: m, nombre: m }))],
      aplicar: (m: string) => {
        resueltos.marca = canonicos.marca = base.marca = m
      },
    },
    {
      campo: 'empresa',
      grupos: () => [
        cat.empresas.map((e) => ({ valor: e, nombre: e.clave, otros: [e.razon_social] })),
      ],
      aplicar: (e: Catalogos['empresas'][number]) => {
        resueltos.empresa = canonicos.empresa = e.clave
        base.empresa_id = e.id
      },
    },
    {
      campo: 'contrato',
      grupos: () => [cat.contratos.map((c) => ({ valor: c, nombre: c.operacion }))],
      aplicar: (c: Catalogos['contratos'][number]) => {
        resueltos.contrato = canonicos.contrato = c.operacion
        base.contrato_id = c.id
      },
    },
    {
      campo: 'subcategoria',
      grupos: () => [cat.subcategorias.map((s) => ({ valor: s, nombre: s.nombre }))],
      aplicar: (s: Catalogos['subcategorias'][number]) => {
        resueltos.subcategoria = canonicos.subcategoria = s.nombre
        base.subcategoria_id = s.id
      },
    },
  ]

  for (const paso of pasos) {
    const buscado = f[paso.campo]
    if (!buscado) continue
    const grupos = paso.grupos()
    const halladas = coincidencias(buscado, grupos)
    if (halladas.length === 1) {
      paso.aplicar(halladas[0].valor as never)
      continue
    }
    if (halladas.length === 0)
      return {
        tipo: 'sin_coincidencia',
        campo: paso.campo,
        buscado,
        // Las sucursales son demasiadas para listarlas; marcas, empresas y subcategorías no.
        sugerencias:
          paso.campo === 'lugar' || paso.campo === 'contrato'
            ? []
            : grupos
                .flat()
                .map((c) => c.nombre)
                .slice(0, 12),
      }
    return {
      tipo: 'opciones',
      campo: paso.campo,
      buscado,
      opciones: halladas.slice(0, MAX_OPCIONES).map((c) => ({
        texto: etiquetaOpcion(paso.campo, c),
        interpretacion: { ...interpretacion, filtros: { ...f, [paso.campo]: c.nombre } },
      })),
    }
  }

  return {
    tipo: 'resuelta',
    interpretacion: { ...interpretacion, filtros: canonicos },
    base,
    resueltos,
  }
}

function etiquetaOpcion(campo: CampoTexto, c: Candidato<unknown>): string {
  if (campo !== 'lugar') return c.otros?.length ? `${c.nombre} · ${c.otros[0]}` : c.nombre
  const l = c.valor as NonNullable<Resueltos['lugar']>
  return { ciudad: 'Ciudad', estado: 'Estado', ubicacion: 'Sucursal' }[l.tipo] + `: ${l.nombre}`
}
