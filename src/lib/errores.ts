type ErrorBD = { code?: string; message?: string; details?: string | null }

/** Mensajes para restricciones con nombre propio (docs/04 §9: errores del servidor en lenguaje humano). */
const POR_RESTRICCION: Record<string, string> = {
  empresas_clave_key: 'Ya existe una empresa con esa clave.',
  contratos_operacion_key: 'Ya existe un contrato con esa operación.',
  ubicaciones_nombre_uidx: 'Ya existe una ubicación con ese nombre.',
  unidades_negocio_nombre_uidx: 'Ya existe una unidad de negocio con ese nombre.',
  subcategorias_nombre_uidx: 'Ya existe una subcategoría con ese nombre.',
  marcas_nombre_uidx: 'Ya existe una marca con ese nombre.',
  marcas_nombre_key: 'Ya existe una marca con ese nombre.',
  equipos_marca_fkey: 'Elige una marca del catálogo o agrégala como marca nueva.',
  colaboradores_telefono_check: 'El teléfono admite hasta 40 caracteres.',
  colaboradores_numero_empleado_key: 'Ya existe un colaborador con ese número de empleado.',
  equipos_serie_uidx: 'Ya existe un equipo con esa serie.',
  equipos_apartado_requiere_etiqueta: 'Indica para quién o para qué está apartado.',
  equipos_desactivado_requiere_motivo: 'Indica el motivo de la desactivación.',
  equipos_subcategoria_solo_otro: 'La subcategoría solo aplica a equipos de categoría «Otro».',
  equipos_empresa_del_contrato: 'La empresa no coincide con la del contrato.',
  equipos_asignado_solo_por_flujo:
    'El estado «Asignado» solo cambia al registrar una entrega o devolución.',
  equipos_detalle_requiere_observaciones:
    'Faltan las observaciones del estado físico: con «Con detalles» o «Dañado» hay que describir qué tiene el equipo.',
  asignacion_equipos_detalle_requiere_observaciones:
    'Faltan las observaciones de la devolución: con «Con detalles» o «Dañado» hay que describir en qué condición regresa el equipo.',
  equipos_ram_gb_rango: 'La memoria RAM debe estar entre 1 y 4096 GB.',
  equipos_especificaciones_solo_computo:
    'Las especificaciones solo aplican a equipos Desktop y Laptop.',
  perfiles_ultimo_admin: 'Debe quedar al menos un Administrador activo.',
  asignacion_equipos_activa_uidx:
    'Uno de los equipos acaba de entregarse en otra asignación. Recarga la página y revisa la lista.',
}

/** Campo del formulario al que apunta cada restricción, para mostrar el error junto a él. */
const CAMPO_POR_RESTRICCION: Record<string, string> = {
  equipos_serie_uidx: 'serie',
  equipos_marca_fkey: 'marca',
  equipos_apartado_requiere_etiqueta: 'apartado_para',
  equipos_desactivado_requiere_motivo: 'motivo_desactivacion',
  equipos_subcategoria_solo_otro: 'subcategoria_id',
  equipos_detalle_requiere_observaciones: 'observaciones_estado',
  equipos_ram_gb_rango: 'ram_gb',
  asignacion_equipos_detalle_requiere_observaciones: 'observaciones_devolucion',
}

const textoDe = (error: unknown) => {
  const e = (error ?? {}) as ErrorBD
  return `${e.message ?? ''} ${e.details ?? ''}`
}

// El nombre más largo primero: «asignacion_equipos_detalle…» contiene a «equipos_detalle…».
const restriccionDe = (texto: string, nombres: string[]) =>
  [...nombres].sort((a, b) => b.length - a.length).find((n) => texto.includes(n))

/** Nombre del campo que causó el error, o undefined si no se sabe (el error va arriba del formulario). */
export function campoDeError(error: unknown): string | undefined {
  const r = restriccionDe(textoDe(error), Object.keys(CAMPO_POR_RESTRICCION))
  return r ? CAMPO_POR_RESTRICCION[r] : undefined
}

// Mensajes técnicos de Postgres: nunca se muestran tal cual.
const TECNICO =
  /violates|permission denied|row-level security|duplicate key|null value|syntax|relation|function/i

/**
 * Las funciones de la BD (crear_asignacion, registrar_devolucion…) lanzan sus reglas con un mensaje ya
 * redactado para el usuario («El equipo 5CD… no se puede entregar: está «desactivado»»); la API no expone el
 * nombre de la restricción en ese caso, así que se usa el mensaje.
 */
const mensajePropio = (e: ErrorBD) =>
  ['23514', '42501', 'P0002', '22023'].includes(e.code ?? '') &&
  e.message &&
  // Los mensajes redactados terminan en punto; los de Postgres no.
  e.message.endsWith('.') &&
  !TECNICO.test(e.message)
    ? e.message
    : null

export function mensajeDeError(error: unknown): string {
  const e = (error ?? {}) as ErrorBD
  const texto = textoDe(error)

  const r = restriccionDe(texto, Object.keys(POR_RESTRICCION))
  if (r) return POR_RESTRICCION[r]
  const propio = mensajePropio(e)
  if (propio) return propio

  switch (e.code) {
    case '23505':
      return 'Ya existe un registro con esos datos.'
    case '23503':
      return 'No se puede eliminar porque está en uso. Desactívalo en su lugar.'
    case '23514':
    case '23502':
      return 'Hay datos que no cumplen las reglas. Revisa el formulario.'
    case '42501':
      return 'No tienes permiso para hacer este cambio.'
    case 'PGRST116':
      return 'No se encontró el registro.'
  }

  if (/fetch|network/i.test(texto)) return 'No hay conexión con el servidor. Inténtalo de nuevo.'
  return 'Ocurrió un error inesperado. Inténtalo de nuevo.'
}

/**
 * Mensaje de un error de Edge Function: responde { error } ya redactado y supabase-js lo deja dentro de la
 * respuesta.
 * Si no hay cuerpo legible (sin red, función caída), se usa el mensaje general.
 */
export async function mensajeDeFuncion(error: unknown): Promise<string> {
  const respuesta = (error as { context?: Response } | null)?.context
  if (respuesta && typeof respuesta.json === 'function') {
    const cuerpo = await respuesta
      .clone()
      .json()
      .catch(() => null)
    if (typeof cuerpo?.error === 'string') return cuerpo.error
  }
  return mensajeDeError(error)
}
