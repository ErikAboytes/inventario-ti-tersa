import clsx from 'clsx'
import { ArrowRight, Check, Search, TriangleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import type { RespuestaConsulta } from './datos'
import { sinResultados, type Tarjeta } from './registro'
import { TablaRespuesta } from './TablaRespuesta'

type Acciones = {
  ocupado: boolean
  alElegir: (indice: number) => void
  alReintentar: () => void
  alEditar: () => void
  alReportar: () => void
}

const hora = new Intl.DateTimeFormat('es-MX', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'America/Tijuana',
})

/** Una pregunta y su respuesta. */
export function TarjetaConsulta({ tarjeta: t, ...a }: { tarjeta: Tarjeta } & Acciones) {
  const id = useId()
  return (
    <article
      aria-labelledby={id}
      aria-busy={t.estado === 'cargando'}
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-superficie p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-4 text-texto-secundario">
        <h2 id={id} tabIndex={-1} className="min-w-0 break-words whitespace-pre-wrap outline-none">
          {t.titulo}
        </h2>
        <time dateTime={t.hora.toISOString()} className="shrink-0 text-sm tabular-nums">
          {hora.format(t.hora)}
        </time>
      </div>
      {t.estado === 'cargando' ? (
        <Esqueleto lenta={t.lenta} />
      ) : (
        <div className="flex flex-col gap-3 motion-safe:animate-velo-entrar">
          <Contenido t={t} {...a} />
        </div>
      )}
    </article>
  )
}

function Esqueleto({ lenta }: { lenta?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <span className="sr-only">Consultando…</span>
      <div aria-hidden="true" className="flex flex-col gap-3 motion-safe:animate-pulse">
        <div className="h-6 w-1/3 rounded-control bg-borde/60" />
        <div className="h-4 w-2/3 rounded-control bg-borde/60" />
      </div>
      {lenta ? (
        <p className="text-sm text-texto-secundario">Está tardando más de lo normal…</p>
      ) : null}
    </div>
  )
}

function Contenido({ t, ...a }: { t: Tarjeta } & Acciones) {
  if (t.estado === 'error' || !t.respuesta)
    return (
      <>
        <p className="text-no-localizado">{t.error}</p>
        <Pie>
          <Button
            variante="secundario"
            className="pointer-coarse:min-h-11"
            onClick={a.alReintentar}
            disabled={a.ocupado}
          >
            Reintentar
          </Button>
        </Pie>
      </>
    )

  const r = t.respuesta
  const reportar = (texto: string) => (
    <Button
      variante="fantasma"
      onClick={a.alReportar}
      disabled={t.reportada}
      className="-mx-4 text-texto-secundario sm:ml-auto pointer-coarse:min-h-11"
    >
      {t.reportada ? 'Reportada' : texto}
    </Button>
  )

  switch (r.tipo) {
    case 'respuesta':
      return <Respondida r={r} alEditar={a.alEditar} reportar={reportar('Reportar respuesta')} />
    case 'opciones':
      return (
        <>
          <p>{r.texto}</p>
          <ul className="flex flex-col items-start gap-2">
            {r.opciones.map((o, i) => (
              <li key={o.texto}>
                <Button
                  variante="secundario"
                  className="min-h-11 py-2 text-left"
                  disabled={t.elegida !== undefined || a.ocupado}
                  onClick={() => a.alElegir(i)}
                >
                  {t.elegida === i ? (
                    <>
                      <Check aria-hidden="true" className="size-4 shrink-0" />
                      <span className="sr-only">Elegida: </span>
                    </>
                  ) : null}
                  {o.texto}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )
    case 'buscador':
      return (
        <>
          <p className="flex gap-2">
            <Search aria-hidden="true" className="mt-0.5 size-5 shrink-0" strokeWidth={1.5} />
            {r.texto}
          </p>
          <Pie>
            <Enlace
              url={r.buscar ? `/buscar?${new URLSearchParams({ q: r.buscar })}` : '/buscar'}
              texto="Abrir en el buscador"
            />
          </Pie>
        </>
      )
    case 'aviso':
      return (
        <>
          <p>{r.texto}</p>
          {r.reportable ? <Pie>{reportar('Reportar esta pregunta')}</Pie> : null}
        </>
      )
  }
}

function Respondida({
  r,
  alEditar,
  reportar,
}: {
  r: RespuestaConsulta
  alEditar: () => void
  reportar: ReactNode
}) {
  const vacia = sinResultados(r)
  return (
    <>
      <p className={clsx('text-xl', vacia && 'font-semibold')}>
        {/* La cifra es lo que se busca: resalta sobre el resto de la frase. */}
        {r.texto.split(/(\d[\d,]*)/).map((parte, i) =>
          i % 2 ? (
            <strong key={i} className="font-semibold tabular-nums">
              {parte}
            </strong>
          ) : (
            parte
          ),
        )}
      </p>
      {r.filtros.length ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-texto-secundario">Entendí</span>
          <ul className="contents" aria-label="Filtros entendidos">
            {r.filtros.map((f) => (
              <li
                key={f.etiqueta}
                className="rounded-full bg-marca-azul-50 px-2.5 py-0.5 text-marca-azul"
              >
                {f.etiqueta}: <span className="font-medium">{f.valor}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {r.avisos.length ? (
        <ul className="flex flex-col gap-1 text-sm text-mantenimiento">
          {r.avisos.map((texto) => (
            <li key={texto} className="flex gap-2">
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
                strokeWidth={1.5}
              />
              {texto}
            </li>
          ))}
        </ul>
      ) : null}
      {r.tabla?.filas.length ? <TablaRespuesta tabla={r.tabla} titulo={r.texto} /> : null}
      {vacia ? (
        <p className="text-sm text-texto-secundario">
          Si no es lo que buscabas, cambia un dato y vuelve a preguntar.
        </p>
      ) : null}
      <Pie>
        {vacia ? (
          <Button variante="secundario" className="pointer-coarse:min-h-11" onClick={alEditar}>
            Editar pregunta
          </Button>
        ) : null}
        {r.enlace ? <Enlace url={r.enlace.url} texto={r.enlace.texto} /> : null}
        {reportar}
      </Pie>
    </>
  )
}

const Pie = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-1">{children}</div>
)

const Enlace = ({ url, texto }: { url: string; texto: string }) => (
  <Link
    to={url}
    viewTransition
    className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-marca-azul hover:underline"
  >
    {texto}
    <ArrowRight aria-hidden="true" className="size-4" strokeWidth={1.5} />
  </Link>
)
