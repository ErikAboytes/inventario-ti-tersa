import clsx from 'clsx'

const barra = 'block rounded bg-borde/60 motion-safe:animate-pulse'

/**
 * Lo que se ve mientras carga una ficha o un detalle: la forma de la pantalla (migas, título, insignia y dos
 * tarjetas), para que el contenido llegue a su lugar en vez de aparecer de golpe tras un «Cargando…». Para
 * lectores de pantalla (y las pruebas e2e) sigue anunciando «Cargando…».
 */
export function EsqueletoDetalle() {
  return (
    <div role="status" className="flex flex-col gap-6">
      <span className="sr-only">Cargando…</span>
      <div aria-hidden="true" className="flex flex-col gap-4">
        <span className={clsx(barra, 'h-3.5 w-48')} />
        <span className={clsx(barra, 'h-7 w-72 max-w-full')} />
        <span className={clsx(barra, 'h-6 w-24 rounded-full')} />
      </div>
      <div aria-hidden="true" className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="flex flex-col gap-4 rounded-tarjeta border border-borde bg-superficie p-5"
          >
            <span className={clsx(barra, 'h-4 w-32')} />
            {[0, 1, 2, 3].map((j) => (
              <span key={j} className={clsx(barra, 'h-3.5', j % 2 ? 'w-1/2' : 'w-3/4')} />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
