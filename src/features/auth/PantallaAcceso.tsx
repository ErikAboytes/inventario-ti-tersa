import type { ReactNode } from 'react'
import { FranjaMarca } from '@/components/FranjaMarca'
import { Logo } from '@/components/Logo'

/**
 * Marco de las pantallas sin sesión (P-01, P-02): el único «momento de marca» de la app (doc 04 §6). Al abrir,
 * el logo aparece, la tarjeta sube y las franjas del logotipo entran una por una (doc 04 §7.4).
 */
export function PantallaAcceso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-12">
      <main className="relative z-10 flex w-full max-w-sm flex-col items-center gap-8">
        <Logo className="h-auto w-48 motion-safe:animate-aparecer" />
        <section
          aria-labelledby="titulo-acceso"
          style={{ animationDelay: '80ms' }}
          className="flex w-full flex-col gap-6 rounded-tarjeta border border-borde bg-superficie p-6 motion-safe:animate-aparecer sm:p-8"
        >
          <h1 id="titulo-acceso" className="text-xl font-semibold">
            {titulo}
          </h1>
          {children}
        </section>
      </main>
      <FranjaMarca />
    </div>
  )
}
