import {
  ClipboardCheck,
  History,
  LayoutDashboard,
  Library,
  MessageSquareText,
  Monitor,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { Rol } from '@/lib/supabase'

/** El chatbot solo existe si el sitio se compiló con `VITE_CHAT_ACTIVO=si` (docs/08-chatbot.md § 6). */
export const CHAT_ACTIVO = import.meta.env.VITE_CHAT_ACTIVO === 'si'

export type ElementoMenu = {
  texto: string
  ruta: string
  icono: LucideIcon
  /** Solo visible para este rol; sin valor, lo ven todos. */
  soloRol?: Rol
  /** Solo con el chatbot activo. */
  soloChat?: boolean
}

// Menú principal en el orden del doc 04 §3.
export const MENU: ElementoMenu[] = [
  { texto: 'Panel', ruta: '/', icono: LayoutDashboard },
  { texto: 'Inventario', ruta: '/equipos', icono: Monitor },
  { texto: 'Entregas y devoluciones', ruta: '/asignaciones', icono: ClipboardCheck },
  { texto: 'Historial', ruta: '/historial', icono: History },
  // Piloto: solo Administradores, igual que la Edge Function (CHAT_SOLO_ADMIN).
  {
    texto: 'Consultas',
    ruta: '/consultas',
    icono: MessageSquareText,
    soloRol: 'admin',
    soloChat: true,
  },
  { texto: 'Colaboradores', ruta: '/colaboradores', icono: Users },
  { texto: 'Catálogos', ruta: '/catalogos', icono: Library },
  { texto: 'Usuarios', ruta: '/admin/usuarios', icono: ShieldCheck, soloRol: 'admin' },
]

export function menuPara(rol: Rol | undefined, chatActivo = CHAT_ACTIVO): ElementoMenu[] {
  return MENU.filter((m) => (!m.soloRol || m.soloRol === rol) && (!m.soloChat || chatActivo))
}
