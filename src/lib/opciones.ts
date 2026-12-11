import { useQuery } from '@tanstack/react-query'
import type { Opcion } from '@/components/ui/Campos'
import { supabase } from './supabase'

/**
 * Cuánto tiempo se reutilizan sin volver a pedirse las listas que cambian poco (catálogos, opciones de
 * formularios y filtros). Guardar en un catálogo las invalida de inmediato.
 */
export const VIGENCIA_OPCIONES = 5 * 60_000

/** Catálogos con la forma id / nombre / activa que se ofrecen en selects y filtros. */
export type CatalogoSimple = 'subcategorias' | 'ubicaciones' | 'unidades_negocio'

/** Registros activos de un catálogo simple, en orden alfabético, como opciones de un select. */
export function useOpcionesActivas(tabla: CatalogoSimple) {
  return useQuery({
    queryKey: ['opciones', tabla],
    staleTime: VIGENCIA_OPCIONES,
    queryFn: async (): Promise<Opcion[]> => {
      const { data, error } = await supabase
        .from(tabla)
        .select('id, nombre')
        .eq('activa', true)
        .order('nombre')
      if (error) throw error
      return data.map((f) => ({ valor: f.id, texto: f.nombre }))
    },
  })
}
