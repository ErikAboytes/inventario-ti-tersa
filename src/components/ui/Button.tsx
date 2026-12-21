import clsx from 'clsx'
import type { ButtonHTMLAttributes, Ref } from 'react'

type Variante = 'primario' | 'secundario' | 'fantasma' | 'peligro'

const VARIANTE: Record<Variante, string> = {
  primario: 'bg-marca-azul text-white hover:bg-marca-azul-oscuro',
  secundario: 'border border-borde-control bg-superficie text-tinta hover:bg-marca-azul-50',
  fantasma: 'text-marca-azul hover:bg-marca-azul-50',
  peligro: 'bg-no-localizado text-white hover:brightness-90',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variante = 'primario', className, type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      className={clsx(
        'inline-flex min-h-10 items-center justify-center gap-2 rounded-control px-4 text-sm font-medium',
        // Al presionar se hunde un 2 %: responde al toque sin cambiar el diseño.
        'transition-[background-color,border-color,color,filter,scale] duration-150 disabled:cursor-not-allowed disabled:opacity-50 motion-safe:active:not-disabled:scale-[0.98]',
        VARIANTE[variante],
        className,
      )}
      {...props}
    />
  )
}
