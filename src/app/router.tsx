import { createBrowserRouter, Navigate } from 'react-router'
import { AsistenteEntrega } from '@/features/asignaciones/AsistenteEntrega'
import { DetalleAsignacion } from '@/features/asignaciones/DetalleAsignacion'
import { DetalleDevolucion } from '@/features/asignaciones/DetalleDevolucion'
import { ListaAsignaciones } from '@/features/asignaciones/ListaAsignaciones'
import { PaginaRegistrarDevolucion } from '@/features/asignaciones/RegistrarDevolucion'
import { RequiereRol, RequiereSesion } from '@/features/auth/Guardas'
import { Login } from '@/features/auth/Login'
import { Recuperar } from '@/features/auth/Recuperar'
import { Restablecer } from '@/features/auth/Restablecer'
import { PaginaCatalogo } from '@/features/catalogos/PaginaCatalogo'
import { PaginaBusqueda } from '@/features/busqueda/PaginaBusqueda'
import { FichaColaborador } from '@/features/colaboradores/FichaColaborador'
import { ListaColaboradores } from '@/features/colaboradores/ListaColaboradores'
import { DocumentosAsignacion } from '@/features/documentos/DocumentosAsignacion'
import { EtiquetasLote } from '@/features/documentos/EtiquetasLote'
import { PaginaCartaDevolucion } from '@/features/documentos/PaginaCartaDevolucion'
import { FichaEquipo, RedirigirQr } from '@/features/equipos/FichaEquipo'
import { PaginaFormularioEquipo } from '@/features/equipos/FormularioEquipo'
import { ListaEquipos } from '@/features/equipos/ListaEquipos'
import { NoEncontrada } from '@/features/errores/NoEncontrada'
import { PaginaConsultas } from '@/features/consultas/PaginaConsultas'
import { PaginaHistorial } from '@/features/historial/PaginaHistorial'
import { Panel } from '@/features/panel/Panel'
import { PaginaUsuarios } from '@/features/usuarios/PaginaUsuarios'
import { AppShell } from './AppShell'
import { CHAT_ACTIVO } from './navegacion'

// Rutas del doc 04 §5.
export const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/recuperar', element: <Recuperar /> },
  { path: '/restablecer', element: <Restablecer /> },
  {
    element: <RequiereSesion />,
    children: [
      // Documentos imprimibles, sin la estructura de la app (P-23, P-24, carta de devolución, P-70).
      { path: 'asignaciones/:id/documentos', element: <DocumentosAsignacion /> },
      { path: 'devoluciones/:id/carta', element: <PaginaCartaDevolucion /> },
      { path: 'etiquetas', element: <EtiquetasLote /> },
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Panel /> },
          { path: 'equipos', element: <ListaEquipos /> },
          { path: 'equipos/:id', element: <FichaEquipo /> },
          { path: 'e/:id', element: <RedirigirQr /> },
          { path: 'asignaciones', element: <ListaAsignaciones /> },
          { path: 'asignaciones/:id', element: <DetalleAsignacion /> },
          { path: 'devoluciones/:id', element: <DetalleDevolucion /> },
          { path: 'buscar', element: <PaginaBusqueda /> },
          { path: 'historial', element: <PaginaHistorial /> },
          { path: 'colaboradores', element: <ListaColaboradores /> },
          { path: 'colaboradores/:id', element: <FichaColaborador /> },
          { path: 'catalogos', element: <Navigate to="/catalogos/empresas" replace /> },
          { path: 'catalogos/:catalogo', element: <PaginaCatalogo /> },
          {
            element: <RequiereRol rol="admin" />,
            children: [
              { path: 'equipos/nuevo', element: <PaginaFormularioEquipo /> },
              { path: 'equipos/:id/editar', element: <PaginaFormularioEquipo /> },
              { path: 'asignaciones/nueva', element: <AsistenteEntrega /> },
              { path: 'asignaciones/:id/devolucion', element: <PaginaRegistrarDevolucion /> },
              { path: 'admin/usuarios', element: <PaginaUsuarios /> },
              // Sin el chatbot activo, la ruta no existe (P-90).
              ...(CHAT_ACTIVO ? [{ path: 'consultas', element: <PaginaConsultas /> }] : []),
            ],
          },
          { path: '*', element: <NoEncontrada dentroDeLaApp /> },
        ],
      },
    ],
  },
])
