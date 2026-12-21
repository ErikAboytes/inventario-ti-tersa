import { describe, expect, it } from 'vitest'
import { menuPara } from './navegacion'

describe('menuPara', () => {
  it('muestra Usuarios solo al Administrador', () => {
    expect(menuPara('admin').map((m) => m.texto)).toContain('Usuarios')
    expect(menuPara('lector').map((m) => m.texto)).not.toContain('Usuarios')
  })

  it('muestra Consultas después de Historial solo al Administrador y con el chatbot activo', () => {
    const textos = menuPara('admin', true).map((m) => m.texto)
    expect(textos[textos.indexOf('Historial') + 1]).toBe('Consultas')
    expect(menuPara('lector', true).map((m) => m.texto)).not.toContain('Consultas')
    expect(menuPara('admin', false).map((m) => m.texto)).not.toContain('Consultas')
  })

  it('conserva el orden del doc 04', () => {
    expect(menuPara('lector').map((m) => m.texto)).toEqual([
      'Panel',
      'Inventario',
      'Entregas y devoluciones',
      'Historial',
      'Colaboradores',
      'Catálogos',
    ])
  })
})
