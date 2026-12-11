import { createContext } from 'react'

/**
 * La entrada completa del panel (cifras desde 0, cascadas, barras que crecen, línea que se descubre) solo se ve
 * la primera vez por sesión: quien vuelve al panel varias veces al día no espera a que se arme. Al actualizar,
 * las cifras siguen contando del valor anterior al nuevo.
 */
export const EntradaPanel = createContext(true)
