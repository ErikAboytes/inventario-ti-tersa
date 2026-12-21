import * as Dialog from '@radix-ui/react-dialog'
import clsx from 'clsx'
import { LogOut, Menu, ScanLine, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { Logo } from '@/components/Logo'
import { useAuth } from '@/features/auth/contexto'
import { BuscadorGlobal } from '@/features/busqueda/BuscadorGlobal'
import { DialogoEscaner } from '@/features/busqueda/DialogoEscaner'
import { useIrABusqueda } from '@/features/busqueda/useIrABusqueda'
import { Asistente } from '@/features/consultas/Asistente'
import { hayCamara } from '@/lib/escaner'
import { menuPara, type ElementoMenu } from './navegacion'

/** Estructura de las pantallas con sesión (doc 04 §4): barra superior, menú lateral y menú móvil. */
export function AppShell() {
  const { perfil } = useAuth()
  const menu = menuPara(perfil?.rol)
  useFocoAlNavegar()

  return (
    <div className="min-h-dvh">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-control bg-marca-azul px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <BarraSuperior menu={menu} />
      <div className="mx-auto flex max-w-[1440px]">
        <nav
          aria-label="Principal"
          className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-60 shrink-0 overflow-y-auto border-r border-borde px-3 py-6 [view-transition-name:menu] lg:block"
        >
          <ListaMenu menu={menu} indicador />
        </nav>
        <main
          id="contenido"
          tabIndex={-1}
          // pb-24: espacio para que el botón del asistente, o una insignia flotante del hosting (Netlify), no tape
          // la paginación.
          className="min-w-0 flex-1 px-4 pt-6 pb-24 outline-none sm:px-6 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
      {/* Piloto: solo Administradores, igual que la Edge Function (CHAT_SOLO_ADMIN). */}
      {perfil?.rol === 'admin' ? <Asistente /> : null}
    </div>
  )
}

function BarraSuperior({ menu }: { menu: ElementoMenu[] }) {
  const { perfil, cerrarSesion } = useAuth()

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-borde bg-superficie [view-transition-name:barra]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center gap-3 px-4">
        <MenuMovil menu={menu} />
        <NavLink
          to="/"
          viewTransition
          aria-label="Grupo Tersa · ir al panel"
          // En escritorio, el logo se alinea con la columna de iconos del menú lateral (12 + 3 + 12 px).
          className="shrink-0 rounded-control lg:ml-[11px]"
        >
          <Logo variante="sin-lema" className="h-8 w-auto" />
        </NavLink>
        <div className="mx-2 hidden flex-1 justify-center md:flex">
          <BuscadorGlobal />
        </div>
        <div className="ml-auto flex items-center gap-3">
          <BotonEscaner />
          <NavLink
            to="/buscar"
            aria-label="Buscar"
            className="inline-flex size-10 items-center justify-center rounded-control text-tinta hover:bg-marca-azul-50 md:hidden"
          >
            <Search aria-hidden="true" className="size-5" strokeWidth={1.5} />
          </NavLink>
          {/* Entre md y lg el buscador necesita el espacio: nombre oculto y botones solo con ícono. */}
          <div className="hidden text-right leading-tight sm:block md:hidden lg:block">
            <p className="text-sm font-medium">{perfil?.nombre || perfil?.email}</p>
            <p className="text-sm text-texto-secundario">
              {perfil?.rol === 'admin' ? 'Administrador' : 'Lector'}
            </p>
          </div>
          <button
            type="button"
            onClick={cerrarSesion}
            aria-label="Cerrar sesión"
            className="inline-flex min-h-10 items-center gap-2 rounded-control px-3 text-sm font-medium text-tinta transition-colors duration-150 hover:bg-marca-azul-50"
          >
            <LogOut aria-hidden="true" className="size-5" strokeWidth={1.5} />
            <span aria-hidden="true" className="hidden sm:inline md:hidden lg:inline">
              Cerrar sesión
            </span>
          </button>
        </div>
      </div>
    </header>
  )
}

/** D-03 en la barra superior. Sin cámara (o fuera de https) no se ofrece: queda la búsqueda por texto. */
function BotonEscaner() {
  const [abierto, setAbierto] = useState(false)
  const ir = useIrABusqueda()
  if (!hayCamara()) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Escanear QR"
        className="inline-flex min-h-10 items-center gap-2 rounded-control px-3 text-sm font-medium text-tinta transition-colors duration-150 hover:bg-marca-azul-50"
      >
        <ScanLine aria-hidden="true" className="size-5" strokeWidth={1.5} />
        <span aria-hidden="true" className="hidden sm:inline md:hidden lg:inline">
          Escanear QR
        </span>
      </button>
      <DialogoEscaner
        abierto={abierto}
        alCerrar={() => setAbierto(false)}
        alLeer={(t) => void ir(t)}
      />
    </>
  )
}

/**
 * Elementos del menú. Con `indicador` (solo el menú lateral de escritorio, para no repetir el nombre de la
 * transición), el fondo y la barra amarilla del elemento activo van en una pieza aparte con
 * `view-transition-name: menu-activo`: al cambiar de sección, el navegador la desliza al elemento nuevo.
 */
function ListaMenu({
  menu,
  alElegir,
  indicador = false,
}: {
  menu: ElementoMenu[]
  alElegir?: () => void
  indicador?: boolean
}) {
  return (
    <ul className="flex flex-col gap-1">
      {menu.map(({ texto, ruta, icono: Icono }) => (
        <li key={ruta}>
          <NavLink
            to={ruta}
            end={ruta === '/'}
            viewTransition
            onClick={alElegir}
            className={({ isActive }) =>
              clsx(
                'relative flex min-h-11 items-center gap-3 rounded-control border-l-[3px] px-3 py-2 transition-colors duration-150',
                isActive && indicador && 'border-transparent font-medium text-marca-azul',
                isActive &&
                  !indicador &&
                  'border-marca-amarillo bg-marca-azul-50 font-medium text-marca-azul',
                !isActive &&
                  'border-transparent text-tinta hover:bg-marca-azul-50/60 hover:text-marca-azul',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && indicador ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 right-0 -left-[3px] rounded-control border-l-[3px] border-marca-amarillo bg-marca-azul-50 [view-transition-name:menu-activo]"
                  />
                ) : null}
                <Icono aria-hidden="true" className="relative size-5 shrink-0" strokeWidth={1.5} />
                <span className="relative">{texto}</span>
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

/** D-06: panel lateral accesible. Radix se encarga de Escape, foco atrapado y devolver el foco al botón. */
function MenuMovil({ menu }: { menu: ElementoMenu[] }) {
  const [abierto, setAbierto] = useState(false)

  return (
    <Dialog.Root open={abierto} onOpenChange={setAbierto}>
      <Dialog.Trigger
        className="inline-flex size-10 items-center justify-center rounded-control text-tinta hover:bg-marca-azul-50 lg:hidden"
        aria-label="Abrir menú"
      >
        <Menu aria-hidden="true" className="size-6" strokeWidth={1.5} />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-tinta/40 motion-safe:data-[state=closed]:animate-velo-salir motion-safe:data-[state=open]:animate-velo-entrar lg:hidden" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-6 bg-superficie p-4 shadow-lg outline-none motion-safe:data-[state=closed]:animate-panel-izquierda-salir motion-safe:data-[state=open]:animate-panel-izquierda-entrar lg:hidden">
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">Menú</Dialog.Title>
            <Dialog.Close
              className="inline-flex size-10 items-center justify-center rounded-control hover:bg-marca-azul-50"
              aria-label="Cerrar menú"
            >
              <X aria-hidden="true" className="size-6" strokeWidth={1.5} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Navegación principal del inventario
          </Dialog.Description>
          <nav aria-label="Principal (móvil)">
            <ListaMenu menu={menu} alElegir={() => setAbierto(false)} />
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** Al cambiar de ruta, el foco pasa al contenido para que el lector de pantalla anuncie la nueva página. */
function useFocoAlNavegar() {
  const { pathname } = useLocation()
  const primera = useRef(true)

  useEffect(() => {
    if (primera.current) {
      primera.current = false
      return
    }
    const encabezado = document.querySelector<HTMLElement>('#contenido h1')
    const destino = encabezado ?? document.getElementById('contenido')
    if (encabezado && !encabezado.hasAttribute('tabindex'))
      encabezado.setAttribute('tabindex', '-1')
    destino?.focus({ preventScroll: false })
  }, [pathname])
}
