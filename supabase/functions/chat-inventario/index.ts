// Edge Function chat-inventario (docs/08-chatbot.md): responde preguntas sobre el inventario. Solo consulta.
//
// Las consultas corren con la sesión de quien pregunta, así que el RLS aplica igual que en la página. La llave de
// servicio solo se usa para el límite diario y el registro de uso (chat_iniciar y chat_finalizar).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { cabecerasCors, leerOrigenes, origenAceptado } from '../_shared/origenes.ts'
import { atender, leerSolicitud, type Dependencias } from './atender.ts'
import type { Catalogos } from './resolver.ts'
import { crearGemini, MODELO } from './gemini.ts'
import { hoyTijuana } from './periodos.ts'

const ORIGENES = leerOrigenes(Deno.env.get('ORIGENES_PERMITIDOS'))
const LLAVE = Deno.env.get('GEMINI_API_KEY') ?? ''
// Apagado salvo que se encienda: sin la variable, nadie gasta la cuota.
const ACTIVO = Deno.env.get('CHAT_ACTIVO') === 'si'
// Piloto: solo Administradores, salvo CHAT_SOLO_ADMIN=no.
const SOLO_ADMIN = Deno.env.get('CHAT_SOLO_ADMIN') !== 'no'
const entero = (nombre: string, omision: number) => {
  const v = Number(Deno.env.get(nombre))
  return Number.isInteger(v) && v > 0 ? v : omision
}
// El plan gratuito de Gemini permite 500 por día; se deja margen para las evaluaciones.
const LIMITE_USUARIO = entero('CHAT_LIMITE_USUARIO', 50)
const LIMITE_GLOBAL = entero('CHAT_LIMITE_GLOBAL', 400)
const proveedor = crearGemini({ llave: LLAVE, modelo: Deno.env.get('CHAT_MODELO') || MODELO })

Deno.serve(async (req) => {
  const origen = req.headers.get('Origin')
  const cors = cabecerasCors(origen, ORIGENES)
  const responder = (estado: number, cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), {
      status: estado,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })

  if (!origenAceptado(origen, ORIGENES))
    return responder(403, { error: 'Este sitio no puede usar el asistente.' })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return responder(405, { error: 'Método no permitido.' })
  if (!ACTIVO || !LLAVE) return responder(503, { error: 'El asistente está apagado por ahora.' })

  const url = Deno.env.get('SUPABASE_URL')!
  const opciones = { auth: { autoRefreshToken: false, persistSession: false } }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, opciones)

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const { data: sesion } = token ? await admin.auth.getUser(token) : { data: { user: null } }
  if (!sesion.user) return responder(401, { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' })
  const usuario = sesion.user.id

  const { data: perfil } = await admin
    .from('perfiles')
    .select('rol, activo')
    .eq('id', usuario)
    .maybeSingle()
  if (!perfil?.activo) return responder(403, { error: 'Tu cuenta no tiene acceso.' })
  if (SOLO_ADMIN && perfil.rol !== 'admin')
    return responder(403, {
      error: 'Por ahora el asistente solo está disponible para Administradores.',
    })

  const solicitud = leerSolicitud(await req.json().catch(() => null))
  if ('error' in solicitud) return responder(400, solicitud)

  const comoUsuario = createClient(
    url,
    (Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY'))!,
    { ...opciones, global: { headers: { Authorization: `Bearer ${token}` } } },
  )
  const datos = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
    const { data, error } = await p
    if (error) throw error
    return data as T
  }

  let catalogos: Promise<Catalogos> | undefined
  const dependencias: Dependencias = {
    proveedor,
    hoy: hoyTijuana(),
    ahora: () => Date.now(),
    // Una sola lectura por petición, aunque se pida dos veces.
    catalogos: () =>
      (catalogos ??= Promise.all([
        datos<{ nombre: string }[]>(comoUsuario.from('marcas').select('nombre')),
        datos<
          { id: string; nombre: string; ciudad: string | null; estado_republica: string | null }[]
        >(comoUsuario.from('ubicaciones').select('id, nombre, ciudad, estado_republica')),
        datos<Catalogos['empresas']>(
          comoUsuario.from('empresas').select('id, clave, razon_social'),
        ),
        datos<Catalogos['contratos']>(comoUsuario.from('contratos').select('id, operacion')),
        datos<Catalogos['subcategorias']>(comoUsuario.from('subcategorias').select('id, nombre')),
      ]).then(([marcas, ubicaciones, empresas, contratos, subcategorias]) => ({
        marcas: marcas.map((m) => m.nombre),
        ubicaciones: ubicaciones.map((u) => ({ ...u, estado: u.estado_republica })),
        empresas,
        contratos,
        subcategorias,
      }))),
    colaboradores: async () =>
      (
        await datos<{ nombre_completo: string }[]>(
          comoUsuario.from('colaboradores').select('nombre_completo'),
        )
      ).map((c) => c.nombre_completo),
    consultar: (funcion, args) => datos(comoUsuario.rpc(funcion, args)),
    iniciar: () =>
      datos<{ id: number } | { limite: 'usuario' | 'global' }>(
        admin.rpc('chat_iniciar', {
          p_usuario: usuario,
          p_limite_usuario: LIMITE_USUARIO,
          p_limite_global: LIMITE_GLOBAL,
        }),
      ),
    finalizar: async (id, resultado, d = {}) => {
      await datos(
        admin.rpc('chat_finalizar', {
          p_id: id,
          p_resultado: resultado,
          p_consulta: d.consulta ?? null,
          p_tokens_entrada: d.tokensEntrada ?? null,
          p_tokens_salida: d.tokensSalida ?? null,
          p_milisegundos: d.milisegundos ?? null,
        }),
      )
    },
  }

  try {
    const { estado, cuerpo } = await atender(solicitud, dependencias)
    return responder(estado, cuerpo)
  } catch (e) {
    // Solo el tipo de error: el mensaje podría contener datos de la consulta.
    console.error(
      'chat-inventario:',
      e instanceof Error ? e.name : 'error',
      (e as { code?: string })?.code ?? '',
    )
    return responder(500, { error: 'No se pudo responder la pregunta. Inténtalo de nuevo.' })
  }
})
