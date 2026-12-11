import clsx from 'clsx'

/** Mientras llegan las cifras: la misma forma del panel, para que nada salte al cargar. */
export function EsqueletoPanel() {
  const barra = 'block rounded bg-borde/60 motion-safe:animate-pulse'
  return (
    <div role="status" className="flex flex-col gap-6">
      <span className="sr-only">Calculando cifras…</span>
      <ul aria-hidden="true" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <li
            key={i}
            className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-superficie p-4 sm:p-5"
          >
            <span className={clsx(barra, 'h-3.5 w-2/3')} />
            <span className={clsx(barra, 'h-8 w-1/2')} />
            <span className={clsx(barra, 'h-3.5 w-1/3')} />
          </li>
        ))}
      </ul>
      <div aria-hidden="true" className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="flex h-56 flex-col gap-3 rounded-tarjeta border border-borde bg-superficie p-6"
          >
            <span className={clsx(barra, 'h-4 w-1/3')} />
            <span className={clsx(barra, 'h-3.5 w-1/2')} />
            <span className={clsx(barra, 'mt-2 h-3 w-full')} />
            <span className={clsx(barra, 'h-3 w-5/6')} />
            <span className={clsx(barra, 'h-3 w-2/3')} />
          </div>
        ))}
      </div>
    </div>
  )
}
