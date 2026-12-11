import { createContext } from 'react'

// «compacta»: en línea, con la etiqueta dentro del control. «apilada»: etiqueta arriba y control a lo ancho
// (panel «Más filtros» y panel del teléfono).
export type Variante = 'compacta' | 'apilada'
export const VarianteFiltro = createContext<Variante>('compacta')
