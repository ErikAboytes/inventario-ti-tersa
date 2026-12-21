import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { CerrarDialogo, Dialogo } from '@/components/ui/Dialogo'
import { useAvisos } from '@/components/ui/avisosContexto'
import { mensajeDeError } from '@/lib/errores'
import { reportar } from './datos'
import { marcarReportada, type Tarjeta } from './registro'

/** D-09: única forma de que el texto de una pregunta se guarde. */
export function DialogoReporte({
  tarjeta: t,
  alCerrar,
  alReportar,
}: {
  tarjeta: Tarjeta
  alCerrar: () => void
  /** Ya se guardó; se llama en lugar de `alCerrar`. */
  alReportar: () => void
}) {
  const { avisar } = useAvisos()
  const envio = useMutation({
    mutationFn: () =>
      reportar(
        t.pregunta,
        t.respuesta?.tipo === 'respuesta' ? t.respuesta.interpretacion : undefined,
      ),
    onSuccess: () => {
      marcarReportada(t.id)
      avisar({ tipo: 'exito', texto: 'Reporte enviado. Gracias.' })
      alReportar()
    },
  })

  return (
    <Dialogo
      abierto
      alCambiar={(abierto) => !abierto && alCerrar()}
      ancho="sm"
      titulo="Reportar pregunta"
      descripcion="Se enviará a Sistemas el texto de la pregunta y lo que entendió el asistente, para mejorarlo. Revisa que no tenga nombres ni datos personales."
      pie={
        <>
          <CerrarDialogo>Cancelar</CerrarDialogo>
          <Button onClick={() => envio.mutate()} disabled={envio.isPending}>
            {envio.isPending ? 'Enviando…' : 'Enviar reporte'}
          </Button>
        </>
      }
    >
      <blockquote className="break-words whitespace-pre-wrap">«{t.pregunta}»</blockquote>
      {envio.error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-no-localizado">
          {mensajeDeError(envio.error)}
        </p>
      ) : null}
    </Dialogo>
  )
}
