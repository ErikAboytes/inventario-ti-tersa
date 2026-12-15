// Orígenes y CORS de las Edge Functions (docs/07-operacion.md §2.2), compartidos por admin-usuarios y
// chat-inventario. Sin dependencias de Deno para poder probarlas con Vitest.

/** `protocolo://host[:puerto]` de una URL http(s); null para cualquier otra cosa. */
export function origenHttp(valor: string | null): string | null {
  if (!valor) return null
  try {
    const u = new URL(valor)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null
  } catch {
    return null
  }
}

/**
 * Orígenes desde los que se puede usar la función, de la variable ORIGENES_PERMITIDOS
 * («https://inventario.ejemplo.com, https://otro.netlify.app»). Se normalizan a `protocolo://host[:puerto]` y se
 * descarta lo que no sea http(s). Vacía si la variable no está definida.
 */
export function leerOrigenes(valor: string | undefined): string[] {
  return (valor ?? '')
    .split(',')
    .map((o) => origenHttp(o.trim()))
    .filter((o): o is string => o !== null)
}

/**
 * ¿Se atiende una petición con este `Origin`? Sin lista configurada se atiende todo (compatibilidad mientras se
 * define la variable en cada entorno). Con lista, solo esos orígenes; una petición sin `Origin` (no viene de un
 * navegador) se atiende igual, porque de todos modos necesita el JWT de un Administrador.
 */
export function origenAceptado(origen: string | null, permitidos: string[]): boolean {
  if (permitidos.length === 0 || !origen) return true
  return permitidos.includes(origen)
}

/** Cabeceras CORS: el origen exacto si está permitido (o `*` si no hay lista); nunca un comodín con lista. */
export function cabecerasCors(origen: string | null, permitidos: string[]): Record<string, string> {
  const base = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }
  if (permitidos.length === 0) return { ...base, 'Access-Control-Allow-Origin': '*' }
  return origen && permitidos.includes(origen)
    ? { ...base, 'Access-Control-Allow-Origin': origen, Vary: 'Origin' }
    : { ...base, Vary: 'Origin' }
}
