// Plantillas de respuesta (opción A, docs/08-chatbot.md §1): el sistema redacta con los resultados de la base;
// la IA nunca los ve. Cada respuesta muestra los filtros que se entendieron, para que un error de interpretación
// se note, y avisa cuántos registros no tienen el dato por el que se preguntó.
import { CAMPOS, CONSULTAS, type Filtros, type Interpretacion } from './catalogo.ts'
import type { Rango } from './periodos.ts'
import type { Resueltos } from './resolver.ts'
import { formatoFecha, formatoNumero } from './texto.ts'

export type Fila = { celdas: string[]; enlace?: string }

export type Respuesta =
  | {
      tipo: 'respuesta'
      texto: string
      filtros: { etiqueta: string; valor: string }[]
      avisos: string[]
      tabla?: { columnas: string[]; filas: Fila[] }
      enlace?: { texto: string; url: string }
      /** Lo que la página reenvía como consulta anterior. */
      interpretacion: Interpretacion
    }
  | {
      tipo: 'opciones'
      texto: string
      opciones: { texto: string; interpretacion: Interpretacion }[]
    }
  /** Va al buscador del sistema; `buscar` vacío si no hay qué buscar. */
  | { tipo: 'buscador'; texto: string; buscar: string }
  | { tipo: 'aviso'; texto: string; reportable: boolean }

// ── Etiquetas (las mismas de src/lib; la función no puede importar la página) ─────────────────────

const ESTADO: Record<string, string> = {
  stock: 'Stock',
  asignado: 'Asignado',
  mantenimiento: 'Mantenimiento',
  apartado: 'Apartado',
  pendiente: 'Pendiente',
  no_localizado: 'No localizado',
  desactivado: 'Desactivado',
}
const CATEGORIA: Record<string, string> = {
  laptop: 'Laptop',
  desktop: 'Desktop',
  monitor: 'Monitor',
  otro: 'Otro',
}
const CONDICION: Record<string, string> = {
  buen_estado: 'Buen estado',
  con_detalles: 'Con detalles',
  danado: 'Dañado',
  sin_revisar: 'Sin revisar',
}
const AGRUPACION: Record<string, [titulo: string, sinDato: string]> = {
  estado: ['Estado', 'Sin estado'],
  categoria: ['Tipo', 'Sin tipo'],
  marca: ['Marca', 'Sin marca'],
  empresa: ['Empresa', 'Sin empresa'],
  ubicacion: ['Ubicación', 'Sin ubicación'],
  ciudad: ['Ciudad', 'Sin ciudad registrada'],
  condicion: ['Condición', 'Sin revisar'],
  contrato: ['Contrato', 'Sin contrato'],
}
const NO_ACTIVOS = ['desactivado']
const ACTIVOS = Object.keys(ESTADO).filter((e) => !NO_ACTIVOS.includes(e))

const lista = (valores: string[], etiquetas: Record<string, string>) =>
  valores.map((v) => etiquetas[v] ?? v).join(', ')
const n = formatoNumero
const plural = (cantidad: number, uno: string, varios: string) => (cantidad === 1 ? uno : varios)

/** «laptops», «monitores», «computadoras» o «equipos», según el filtro de tipo. */
function sustantivo(f: Filtros, cantidad: number): string {
  const c = f.categorias ?? []
  if (c.length === 2 && c.includes('laptop') && c.includes('desktop'))
    return plural(cantidad, 'computadora', 'computadoras')
  if (c.length === 1 && c[0] !== 'otro') {
    const s = CATEGORIA[c[0]].toLowerCase()
    return plural(cantidad, s, c[0] === 'monitor' ? 'monitores' : `${s}s`)
  }
  return plural(cantidad, 'equipo', 'equipos')
}

const lugarTexto = (l: NonNullable<Resueltos['lugar']>) =>
  `${{ ciudad: 'Ciudad', estado: 'Estado', ubicacion: 'Sucursal' }[l.tipo]}: ${l.nombre}`

export function etiquetaPeriodo(f: Filtros, rango: Rango | null): string {
  if (!rango) return 'en total'
  if (f.periodo === 'ultimos_dias') return `en los últimos ${f.periodo_dias} días`
  if (f.periodo && f.periodo !== 'rango') return CAMPOS.periodo.valores[f.periodo]
  return rango.desde === rango.hasta
    ? `el ${formatoFecha(rango.desde)}`
    : `del ${formatoFecha(rango.desde)} al ${formatoFecha(rango.hasta)}`
}

/** Los filtros como los verá la persona, en el orden en que se leen. */
export function filtrosEntendidos(
  i: Interpretacion,
  r: Resueltos,
  rango: Rango | null,
): { etiqueta: string; valor: string }[] {
  const f = i.filtros
  const sobreEquipos = i.consulta === 'contar_equipos' || i.consulta === 'listar_equipos'
  const fs: [string, string | undefined][] = [
    ['Tipo', f.categorias && lista(f.categorias, CATEGORIA)],
    ['Subcategoría', r.subcategoria],
    ['Marca', r.marca],
    [
      'Estado',
      f.estados ? lista(f.estados, ESTADO) : sobreEquipos ? 'Todos menos Desactivado' : undefined,
    ],
    ['Condición', f.condiciones && lista(f.condiciones, CONDICION)],
    ['Lugar', r.lugar && lugarTexto(r.lugar)],
    ['Empresa', f.sin_empresa ? 'Sin empresa' : r.empresa],
    ['Contrato', r.contrato],
    [
      'Vencimiento',
      f.situacion_contrato === 'por_vencer'
        ? `En los próximos ${f.dias_por_vencer} días`
        : f.situacion_contrato && CAMPOS.situacion_contrato.valores[f.situacion_contrato],
    ],
    ['RAM mínima', f.ram_min ? `${f.ram_min} GB` : undefined],
    ['Tiempo en el estado', f.dias_en_estado ? `Más de ${f.dias_en_estado} días` : undefined],
    ['Asignados a personas dadas de baja', f.asignado_a_baja ? 'Sí' : undefined],
    ['Estado del Excel sin confirmar', f.historico ? 'Sí' : undefined],
    ['Tipo de documento', f.tipo_entrega && CAMPOS.tipo_entrega.valores[f.tipo_entrega]],
    [
      'Movimiento',
      f.tipo_movimiento && (f.tipo_movimiento === 'alta' ? 'Alta' : 'Cambio de estado'),
    ],
    ['Nuevo estado', f.estado_nuevo && ESTADO[f.estado_nuevo]],
    [
      'Periodo',
      rango
        ? rango.desde === rango.hasta
          ? formatoFecha(rango.desde)
          : `${formatoFecha(rango.desde)} a ${formatoFecha(rango.hasta)}`
        : undefined,
    ],
    ['Agrupado por', f.agrupar_por && AGRUPACION[f.agrupar_por][0]],
  ]
  return fs.flatMap(([etiqueta, valor]) => (valor ? [{ etiqueta, valor }] : []))
}

// ── Avisos de datos faltantes ─────────────────────────────────────────────────────────────────────

type SinDato = Partial<
  Record<
    'ram' | 'condicion' | 'ubicacion' | 'antiguedad' | 'vencimiento' | 'fecha' | 'importados',
    number
  >
>

export function avisos(s: SinDato = {}): string[] {
  const textos: [number | undefined, (k: number) => string][] = [
    [
      s.ram,
      (k) =>
        `${n(k)} ${plural(k, 'computadora no tiene', 'computadoras no tienen')} la RAM registrada y podría${k === 1 ? '' : 'n'} cumplir.`,
    ],
    [
      s.condicion,
      (k) =>
        `${n(k)} ${plural(k, 'equipo no tiene', 'equipos no tienen')} la condición registrada.`,
    ],
    [
      s.ubicacion,
      (k) =>
        `${n(k)} ${plural(k, 'equipo no tiene', 'equipos no tienen')} ubicación registrada y no se ${plural(k, 'cuenta', 'cuentan')} en ningún lugar.`,
    ],
    [
      s.antiguedad,
      (k) =>
        `${n(k)} ${plural(k, 'equipo conserva', 'equipos conservan')} el estado del Excel: no se sabe desde cuándo ${plural(k, 'está', 'están')} así.`,
    ],
    [
      s.vencimiento,
      (k) =>
        `${n(k)} ${plural(k, 'contrato no tiene', 'contratos no tienen')} fecha de vencimiento.`,
    ],
    [
      s.fecha,
      (k) =>
        `${n(k)} ${plural(k, 'entrega importada', 'entregas importadas')} del Excel no ${plural(k, 'tiene', 'tienen')} fecha real y no se ${plural(k, 'cuenta', 'cuentan')}.`,
    ],
    [
      s.importados,
      (k) =>
        `${n(k)} ${plural(k, 'equipo se cargó', 'equipos se cargaron')} del Excel en ese periodo; no ${plural(k, 'cuenta', 'cuentan')} como alta.`,
    ],
  ]
  return textos.flatMap(([k, texto]) => (k ? [texto(k)] : []))
}

// ── Enlace a Inventario ───────────────────────────────────────────────────────────────────────────

/**
 * La lista de Inventario con exactamente los mismos filtros, o null si Inventario no puede mostrar lo mismo
 * (varias condiciones, estado de la República, o dos filtros de «Requiere atención» a la vez).
 */
export function enlaceInventario(i: Interpretacion, base: Record<string, string>): string | null {
  const f = i.filtros
  if (i.consulta !== 'contar_equipos' && i.consulta !== 'listar_equipos') return null
  if (f.agrupar_por || base.estado_republica || (f.condiciones?.length ?? 0) > 1) return null

  const atencion: string[] = []
  if (f.asignado_a_baja) atencion.push('colaborador_baja')
  if (f.situacion_contrato === 'vencido') atencion.push('contrato_vencido')
  else if (f.situacion_contrato === 'por_vencer' && f.dias_por_vencer === 90)
    atencion.push('contrato_90')
  else if (f.situacion_contrato) return null
  if (f.dias_en_estado) {
    const unico = f.estados?.length === 1 ? f.estados[0] : null
    if (unico === 'mantenimiento' && f.dias_en_estado === 30) atencion.push('mantenimiento_30')
    else if (unico === 'apartado' && f.dias_en_estado === 15) atencion.push('apartado_15')
    else return null
  }
  if (atencion.length > 1) return null
  // Los filtros de atención de contratos ya quitan los desactivados.
  if (atencion.some((a) => a.startsWith('contrato')) && f.estados?.includes('desactivado'))
    return null

  const p = new URLSearchParams()
  p.set('estado', (f.estados ?? ACTIVOS).join(','))
  if (f.categorias) p.set('categoria', f.categorias.join(','))
  if (base.marca) p.set('marca', base.marca)
  if (base.ciudad) p.set('ciudad', base.ciudad)
  if (base.ubicacion_id) p.set('ubicacion', base.ubicacion_id)
  if (base.subcategoria_id) p.set('subcategoria', base.subcategoria_id)
  if (f.sin_empresa) p.set('empresa', 'sin_empresa')
  else if (base.empresa_id) p.set('empresa', base.empresa_id)
  if (base.contrato_id) p.set('contrato', base.contrato_id)
  if (f.condiciones) p.set('condicion', f.condiciones[0])
  if (f.ram_min) p.set('ram_min', String(f.ram_min))
  if (f.historico) p.set('historico', 'si')
  if (atencion[0]) p.set('atencion', atencion[0])
  return `/equipos?${p}`
}

// ── Respuestas por consulta ───────────────────────────────────────────────────────────────────────

type Comun = {
  interpretacion: Interpretacion
  resueltos: Resueltos
  base: Record<string, string>
  rango: Rango | null
}

type EquipoFila = {
  id: string
  serie: string
  categoria: string
  marca: string
  modelo: string | null
  estado: string
  ubicacion: string | null
  colaborador_nombre: string | null
  apartado_para: string | null
}

const responder = (
  c: Comun,
  texto: string,
  extra: Partial<Extract<Respuesta, { tipo: 'respuesta' }>> = {},
): Respuesta => ({
  tipo: 'respuesta',
  texto,
  filtros: filtrosEntendidos(c.interpretacion, c.resueltos, c.rango),
  avisos: [],
  interpretacion: c.interpretacion,
  ...extra,
})

export function respuestaEquipos(
  c: Comun,
  r: {
    total: number
    sin_dato?: SinDato
    grupos?: { valor: string | null; nombre: string | null; total: number }[]
    grupos_total?: number
    equipos?: EquipoFila[]
  },
): Respuesta {
  const f = c.interpretacion.filtros
  const quien = sustantivo(f, r.total)
  const lista = avisos(r.sin_dato)
  const url = enlaceInventario(c.interpretacion, c.base)
  const enlace = url ? { texto: 'Ver en Inventario', url } : undefined

  if (f.agrupar_por && r.grupos) {
    const [titulo, sinDato] = AGRUPACION[f.agrupar_por]
    const etiquetas =
      f.agrupar_por === 'estado'
        ? ESTADO
        : f.agrupar_por === 'categoria'
          ? CATEGORIA
          : f.agrupar_por === 'condicion'
            ? CONDICION
            : {}
    if ((r.grupos_total ?? 0) > r.grupos.length)
      lista.push(`Se muestran los ${r.grupos.length} grupos más grandes de ${n(r.grupos_total!)}.`)
    return responder(
      c,
      r.total === 0
        ? `No hay ${sustantivo(f, 2)} con esos filtros.`
        : `Hay ${n(r.total)} ${quien}. Por ${titulo.toLowerCase()}:`,
      {
        avisos: lista,
        tabla: {
          columnas: [titulo, 'Cantidad'],
          filas: r.grupos.map((g) => ({
            celdas: [
              g.valor === null ? sinDato : (etiquetas[g.nombre ?? ''] ?? g.nombre ?? ''),
              n(g.total),
            ],
          })),
        },
      },
    )
  }

  if (r.total === 0)
    return responder(c, `No hay ${sustantivo(f, 2)} con esos filtros.`, { avisos: lista })

  if (c.interpretacion.consulta === 'contar_equipos' || !r.equipos?.length)
    return responder(c, `Hay ${n(r.total)} ${quien}.`, { avisos: lista, enlace })

  const mostrados = r.equipos.length
  return responder(
    c,
    mostrados < r.total
      ? `Hay ${n(r.total)} ${quien}. Se muestran los primeros ${mostrados}:`
      : `Hay ${n(r.total)} ${quien}:`,
    {
      avisos: lista,
      enlace,
      tabla: {
        columnas: ['Serie', 'Equipo', 'Estado', 'Ubicación', 'Asignado o apartado para'],
        filas: r.equipos.map((e) => ({
          enlace: `/equipos/${e.id}`,
          celdas: [
            e.serie,
            [CATEGORIA[e.categoria], e.marca, e.modelo].filter(Boolean).join(' · '),
            ESTADO[e.estado] ?? e.estado,
            e.ubicacion ?? '—',
            e.colaborador_nombre ?? e.apartado_para ?? '—',
          ],
        })),
      },
    },
  )
}

export function respuestaContratos(
  c: Comun,
  r: {
    total: number
    sin_dato?: SinDato
    contratos: {
      operacion: string
      empresa_clave: string
      fecha_vencimiento: string | null
      equipos: number
    }[]
  },
): Respuesta {
  const f = c.interpretacion.filtros
  const que = plural(r.total, 'contrato', 'contratos')
  const condicion =
    f.situacion_contrato === 'por_vencer'
      ? `${plural(r.total, 'vence', 'vencen')} en los próximos ${f.dias_por_vencer} días`
      : f.situacion_contrato === 'vencido'
        ? `${plural(r.total, 'está vencido', 'están vencidos')}`
        : f.situacion_contrato === 'sin_fecha'
          ? `no ${plural(r.total, 'tiene', 'tienen')} fecha de vencimiento`
          : `${plural(r.total, 'registrado', 'registrados')}`
  return responder(
    c,
    r.total === 0 ? `No hay contratos que cumplan.` : `Hay ${n(r.total)} ${que} que ${condicion}.`,
    {
      avisos: avisos(r.sin_dato),
      tabla: r.contratos.length
        ? {
            columnas: ['Operación', 'Empresa', 'Vence', 'Equipos activos'],
            filas: r.contratos.map((k) => ({
              celdas: [
                k.operacion,
                k.empresa_clave,
                k.fecha_vencimiento ? formatoFecha(k.fecha_vencimiento) : 'Sin fecha',
                n(k.equipos),
              ],
            })),
          }
        : undefined,
    },
  )
}

export function respuestaEntregas(
  c: Comun,
  r: {
    total: number
    equipos: number
    sin_dato?: SinDato
    documentos: {
      id: string
      folio: string
      fecha: string
      colaborador_nombre: string
      equipos: number
    }[]
  },
): Respuesta {
  const f = c.interpretacion.filtros
  const devoluciones = f.tipo_entrega === 'devoluciones'
  const que = devoluciones
    ? plural(r.total, 'devolución', 'devoluciones')
    : plural(r.total, 'entrega', 'entregas')
  const cuando = etiquetaPeriodo(f, c.rango)
  return responder(
    c,
    r.total === 0
      ? `No hay ${devoluciones ? 'devoluciones' : 'entregas'} registradas ${cuando}.`
      : `${n(r.total)} ${que} ${cuando}, con ${n(r.equipos)} ${plural(r.equipos, 'equipo', 'equipos')}.`,
    {
      avisos: avisos(r.sin_dato),
      tabla: r.documentos.length
        ? {
            columnas: ['Folio', 'Fecha', 'Colaborador', 'Equipos'],
            filas: r.documentos.map((d) => ({
              enlace: `/${devoluciones ? 'devoluciones' : 'asignaciones'}/${d.id}`,
              celdas: [d.folio, formatoFecha(d.fecha), d.colaborador_nombre, n(d.equipos)],
            })),
          }
        : undefined,
    },
  )
}

export function respuestaMovimientos(
  c: Comun,
  r: {
    total: number
    equipos: number
    sin_dato?: SinDato
    movimientos: {
      equipo_id: string
      creado_en: string
      serie: string
      categoria: string
      marca: string
      modelo: string | null
      estado_anterior: string | null
      estado_nuevo: string | null
    }[]
  },
): Respuesta {
  const f = c.interpretacion.filtros
  const cuando = etiquetaPeriodo(f, c.rango)
  const alta = f.tipo_movimiento === 'alta'
  const accion = alta
    ? plural(r.equipos, 'se dio de alta', 'se dieron de alta')
    : f.estado_nuevo
      ? `${plural(r.equipos, 'pasó', 'pasaron')} a ${ESTADO[f.estado_nuevo]}`
      : plural(r.equipos, 'cambió de estado', 'cambiaron de estado')
  return responder(
    c,
    r.equipos === 0
      ? `Ningún equipo ${alta ? 'se dio de alta' : f.estado_nuevo ? `pasó a ${ESTADO[f.estado_nuevo]}` : 'cambió de estado'} ${cuando}.`
      : `${n(r.equipos)} ${plural(r.equipos, 'equipo', 'equipos')} ${accion} ${cuando}.`,
    {
      avisos: avisos(r.sin_dato),
      tabla: r.movimientos.length
        ? {
            columnas: ['Fecha', 'Serie', 'Equipo', alta ? 'Estado' : 'Cambio'],
            filas: r.movimientos.map((m) => ({
              enlace: `/equipos/${m.equipo_id}`,
              celdas: [
                formatoFecha(m.creado_en),
                m.serie,
                [CATEGORIA[m.categoria], m.marca, m.modelo].filter(Boolean).join(' · '),
                alta
                  ? (ESTADO[m.estado_nuevo ?? ''] ?? '—')
                  : `${ESTADO[m.estado_anterior ?? ''] ?? '—'} → ${ESTADO[m.estado_nuevo ?? ''] ?? '—'}`,
              ],
            })),
          }
        : undefined,
    },
  )
}

// ── Lo que no es una consulta ─────────────────────────────────────────────────────────────────────

const NOMBRE_CAMPO = {
  lugar: 'el lugar',
  marca: 'la marca',
  empresa: 'la empresa',
  contrato: 'el contrato',
  subcategoria: 'la subcategoría',
} as const

export function respuestaOpciones(
  campo: keyof typeof NOMBRE_CAMPO,
  buscado: string,
  opciones: { texto: string; interpretacion: Interpretacion }[],
): Respuesta {
  return {
    tipo: 'opciones',
    texto: `«${buscado}» coincide con varias opciones. ¿Cuál es ${NOMBRE_CAMPO[campo]}?`,
    opciones,
  }
}

export function respuestaSinCoincidencia(
  campo: keyof typeof NOMBRE_CAMPO,
  buscado: string,
  sugerencias: string[],
): Respuesta {
  const disponibles = sugerencias.length ? ` Las registradas son: ${sugerencias.join(', ')}.` : ''
  return {
    tipo: 'aviso',
    texto: `No encontré ${NOMBRE_CAMPO[campo]} «${buscado}» en el sistema.${disponibles}`,
    reportable: true,
  }
}

export const RESPUESTA_SIN_CONSULTA: Record<
  Exclude<
    keyof typeof CONSULTAS,
    'contar_equipos' | 'listar_equipos' | 'contratos' | 'entregas_devoluciones' | 'movimientos'
  >,
  Respuesta
> = {
  buscador: {
    tipo: 'buscador',
    texto: 'Para buscar una persona, una serie o un folio usa el buscador del sistema.',
    buscar: '',
  },
  solo_consulta: {
    tipo: 'aviso',
    texto:
      'Solo puedo consultar el inventario; no hago cambios. Hazlo desde la pantalla correspondiente.',
    reportable: false,
  },
  dato_inexistente: {
    tipo: 'aviso',
    texto:
      'El sistema no guarda ese dato (costos, garantías, proveedores, programas o contraseñas).',
    reportable: true,
  },
  fuera_de_tema: {
    tipo: 'aviso',
    texto: 'Solo respondo preguntas sobre el inventario de equipos.',
    reportable: false,
  },
  no_entendida: {
    tipo: 'aviso',
    texto:
      'No entendí la pregunta. Prueba con algo como «¿Cuántas laptops hay en stock en Tijuana?». Si crees que debería entenderla, repórtala.',
    reportable: true,
  },
}
