import clsx from 'clsx'
import { Plus, RotateCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/features/auth/contexto'
import { fechaHora } from '@/features/equipos/historial'
import { mensajeDeError } from '@/lib/errores'
import { useTitulo } from '@/lib/useTitulo'
import { ActividadReciente } from './bloques/ActividadReciente'
import { AvanceLocalizacion } from './bloques/AvanceLocalizacion'
import { CifrasClave } from './bloques/CifrasClave'
import { Distribucion } from './bloques/Distribucion'
import { EntradaPanel } from './bloques/entrada'
import { EsqueletoPanel } from './bloques/EsqueletoPanel'
import { RequiereAtencion } from './bloques/RequiereAtencion'
import { useMetricasPanel } from './datos'

/** La entrada animada del panel solo se ve la primera vez por sesión (ver bloques/entrada.ts). */
let panelYaVisto = false

/**
 * P-03: panel operativo (doc 04 §6). Cada bloque responde una pregunta y cada cifra abre el inventario o el
 * historial con el filtro equivalente. El Administrador ve primero lo que tiene que resolver; el Lector, la
 * situación general.
 */
export function Panel() {
  useTitulo('Panel')
  const { perfil } = useAuth()
  const esAdmin = perfil?.rol === 'admin'
  const consulta = useMetricasPanel()
  const m = consulta.data
  const [conEntrada] = useState(() => !panelYaVisto)
  useEffect(() => {
    panelYaVisto = true
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col">
          <h1 className="text-2xl font-semibold outline-none">Panel</h1>
          <div className="-ml-2 flex flex-wrap items-center text-sm text-texto-secundario">
            <span aria-live="polite" className="pl-2">
              {consulta.isFetching && m
                ? 'Actualizando…'
                : m
                  ? `Actualizado ${fechaHora(m.calculado_en)}`
                  : 'Inventario de equipos de cómputo'}
            </span>
            <button
              type="button"
              onClick={() => consulta.refetch()}
              disabled={consulta.isFetching}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-control px-2 font-medium text-marca-azul hover:bg-marca-azul-50 disabled:opacity-50"
            >
              <RotateCw
                aria-hidden="true"
                className={clsx('size-4', consulta.isFetching && 'motion-safe:animate-spin')}
              />
              Actualizar
            </button>
          </div>
        </div>
        {esAdmin ? (
          <div className="flex flex-wrap gap-2">
            <AccesosRapidos />
          </div>
        ) : null}
      </div>

      {consulta.error ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-3 rounded-tarjeta border border-borde bg-superficie p-6"
        >
          <p className="font-medium">No se pudo cargar el panel.</p>
          <p className="text-sm text-texto-secundario">{mensajeDeError(consulta.error)}</p>
          <Button variante="secundario" onClick={() => consulta.refetch()}>
            Reintentar
          </Button>
        </div>
      ) : !m ? (
        <EsqueletoPanel />
      ) : (
        <EntradaPanel.Provider value={conEntrada}>
          <CifrasClave m={m} />
          {/* En el celular el orden es el del DOM (lo urgente primero); en escritorio se emparejan bloques de
              alto parecido para que ninguno se estire: Distribución con Actividad, Avance con Atención. */}
          <div className="grid gap-6 lg:grid-cols-2">
            {esAdmin ? (
              <>
                <div className="lg:order-4">
                  <RequiereAtencion m={m} />
                </div>
                <div className="lg:order-2">
                  <Distribucion m={m} />
                </div>
                <div className="lg:order-3">
                  <AvanceLocalizacion m={m} />
                </div>
                <div className="lg:order-1">
                  <ActividadReciente m={m} />
                </div>
              </>
            ) : (
              <>
                <div className="lg:order-1">
                  <Distribucion m={m} />
                </div>
                <div className="lg:order-3">
                  <AvanceLocalizacion m={m} />
                </div>
                <div className="lg:order-4">
                  <RequiereAtencion m={m} />
                </div>
                <div className="lg:order-2">
                  <ActividadReciente m={m} />
                </div>
              </>
            )}
          </div>
        </EntradaPanel.Provider>
      )}
    </div>
  )
}

function AccesosRapidos() {
  const navigate = useNavigate()
  // «Escanear QR» vive solo en la barra superior, en todos los tamaños.
  return (
    <Button onClick={() => navigate('/asignaciones/nueva')}>
      <Plus aria-hidden="true" className="size-4" /> Nueva entrega
    </Button>
  )
}
