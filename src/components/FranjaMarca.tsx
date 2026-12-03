import clsx from 'clsx'
import type { CSSProperties } from 'react'

// Las franjas entran una tras otra, 60 ms de separación, después de `inicio`.
const entrada = (inicio: number, i: number): CSSProperties => ({
  animationDelay: `${inicio + i * 60}ms`,
})

/**
 * Franjas diagonales del logotipo (doc 04 §7.4). `pie`: detalle discreto al pie de las pantallas sin sesión.
 * `compacta`: cinco franjas pequeñas para los estados vacíos. Entran una por una desde la izquierda.
 */
export function FranjaMarca({
  tamano = 'pie',
  inicio = 250,
  className,
}: {
  tamano?: 'pie' | 'compacta'
  inicio?: number
  className?: string
}) {
  const compacta = tamano === 'compacta'
  return (
    <svg
      aria-hidden="true"
      className={clsx(
        'pointer-events-none text-marca-azul',
        compacta
          ? 'h-3 w-auto opacity-80'
          : 'absolute bottom-0 left-0 h-6 w-full max-w-xl opacity-90',
        className,
      )}
      viewBox={compacta ? '0 0 238 24' : '0 0 480 24'}
      preserveAspectRatio="xMinYMax meet"
    >
      {[0, 1, 2, 3, 4].map((i) => (
        <polygon
          key={i}
          points={`${i * 46 + 8},24 ${i * 46 + 44},24 ${i * 46 + 52},0 ${i * 46 + 16},0`}
          fill="currentColor"
          style={entrada(inicio, i)}
          className="motion-safe:animate-entrar-izquierda"
        />
      ))}
      {compacta ? null : (
        <polygon
          points="238,24 480,24 480,0 246,0"
          fill="currentColor"
          style={entrada(inicio, 5)}
          className="motion-safe:animate-entrar-izquierda"
        />
      )}
    </svg>
  )
}
