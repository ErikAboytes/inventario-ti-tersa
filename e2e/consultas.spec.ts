import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// P-32 con la sesión y la Edge Function simuladas: no necesita credenciales, no toca la base ni gasta cuota de
// la IA. Todos los datos son inventados.

const USUARIO = '00000000-0000-4000-8000-000000000001'
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const EXPIRA = Math.floor(Date.now() / 1000) + 3600
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}

const interpretacion = { consulta: 'contar_equipos', filtros: { categorias: ['laptop'] } }
const cifra = {
  tipo: 'respuesta',
  texto: 'Hay 24 laptops.',
  filtros: [
    { etiqueta: 'Tipo', valor: 'Laptop' },
    { etiqueta: 'Estado', valor: 'Stock' },
    { etiqueta: 'Ciudad', valor: 'Tijuana' },
  ],
  avisos: ['6 equipos que cumplen lo demás no tienen ubicación y no se cuentan.'],
  enlace: { texto: 'Ver en Inventario', url: '/equipos?categoria=laptop&estado=stock&ciudad=Tijuana' },
  interpretacion,
}
const lista = {
  ...cifra,
  texto: 'Hay 12 equipos. Se muestran los primeros 10:',
  avisos: [],
  tabla: {
    columnas: ['Serie', 'Equipo', 'Estado', 'Ubicación', 'Asignado o apartado para'],
    filas: Array.from({ length: 10 }, (_, i) => ({
      enlace: `/equipos/e${i}`,
      celdas: [`PRB000000${i}`, 'Laptop · HP · ProBook 440 G8', 'No localizado', 'Sucursal de Prueba Tijuana', '—'],
    })),
  },
}
const opciones = {
  tipo: 'opciones',
  texto: '«Corporativo» coincide con varias opciones. ¿Cuál es el lugar?',
  opciones: [
    { texto: 'Corporativo Norte', interpretacion },
    { texto: 'Corporativo Sur', interpretacion },
  ],
}

/** Entra con una sesión inventada y responde las preguntas en el orden dado. */
async function entrar(page: Page, respuestas: (object | 'sin red' | { http: number; error: string })[], rol = 'admin') {
  const cuerpos: unknown[] = []
  const usuario = { id: USUARIO, email: 'admin@ejemplo.test', aud: 'authenticated', role: 'authenticated' }
  await page.route(/\/(auth|rest|functions)\/v1\//, async (ruta) => {
    const url = ruta.request().url()
    const json = (cuerpo: unknown, status = 200) => ruta.fulfill({ status, json: cuerpo, headers: CORS })
    if (ruta.request().method() === 'OPTIONS') return ruta.fulfill({ status: 204, headers: CORS })
    if (url.includes('/auth/v1/token'))
      return json({
        access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USUARIO, exp: EXPIRA })}.prueba`,
        refresh_token: 'prueba',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: EXPIRA,
        user: usuario,
      })
    if (url.includes('/rest/v1/perfiles'))
      return json({ ...usuario, nombre: 'Administrador de Prueba', rol, activo: true })
    if (url.includes('/functions/v1/chat-inventario')) {
      cuerpos.push(ruta.request().postDataJSON())
      const r = respuestas.shift()
      if (r === 'sin red' || !r) return ruta.abort('internetdisconnected')
      return 'http' in r ? json({ error: r.error }, r.http) : json(r)
    }
    if (url.includes('/rest/v1/chat_reportes')) return ruta.fulfill({ status: 201, headers: CORS })
    return json([])
  })
  await page.goto('/login?siguiente=/equipos')
  await page.getByLabel('Correo').fill('admin@ejemplo.test')
  await page.getByLabel('Contraseña', { exact: true }).fill('contrasena-inventada')
  await page.getByRole('button', { name: /iniciar sesión|entrar/i }).click()
  await expect(page.getByRole('heading', { name: 'Inventario', level: 1 })).toBeVisible()
  return cuerpos
}
/** Además, despliega el asistente. */
async function abrir(...datos: Parameters<typeof entrar>) {
  const cuerpos = await entrar(...datos)
  await boton(datos[0]).click()
  await expect(panel(datos[0])).toBeVisible()
  return cuerpos
}
const boton = (page: Page) => page.getByRole('button', { name: /^Abrir asistente/ })
const panel = (page: Page) => page.getByRole('dialog', { name: 'Asistente' })

const campo = (page: Page) => page.getByRole('textbox', { name: 'Pregunta' })
async function preguntar(page: Page, texto: string) {
  await campo(page).fill(texto)
  await page.getByRole('button', { name: 'Preguntar' }).click()
}
async function sinFallasDeAccesibilidad(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
}
const sinDesborde = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

test('ejemplo, seguimiento y enlace a Inventario', async ({ page, isMobile }) => {
  const cuerpos = await abrir(page, [cifra, lista])
  await sinFallasDeAccesibilidad(page)
  await expect(campo(page)).toBeInViewport()
  await page.getByRole('button', { name: '¿Cuántas laptops hay en stock en Tijuana?' }).click()
  await expect(page.getByRole('article')).toContainText('Hay 24 laptops.')
  await preguntar(page, '¿cuáles son?')
  const mensaje = page.getByRole('article', { name: '¿cuáles son?' })
  await expect(mensaje.getByRole('link', { name: 'PRB0000000' })).toBeInViewport()
  expect(cuerpos[1]).toEqual({ pregunta: '¿cuáles son?', anterior: interpretacion })
  await sinFallasDeAccesibilidad(page)
  await sinDesborde(page)
  // Un enlace navega: en computadora el panel sigue al lado; en el teléfono se cierra para ver la pantalla.
  await mensaje.getByRole('link', { name: 'Ver en Inventario' }).click()
  await expect(page).toHaveURL(/\/equipos\?categoria=laptop/)
  if (isMobile) {
    await expect(panel(page)).toBeHidden()
    await boton(page).click()
  } else await expect(panel(page)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(2)
  // Se borra al recargar.
  await page.reload()
  await boton(page).click()
  await expect(page.getByRole('heading', { name: '¿Qué quieres saber del inventario?' })).toBeVisible()
})

test('se despliega sobre cualquier pantalla y convive con ella en computadora', async ({ page, isMobile }) => {
  await entrar(page, [cifra])
  await sinFallasDeAccesibilidad(page)
  await sinDesborde(page)
  await boton(page).click()
  if (isMobile) {
    // Sin abrir el teclado, que taparía los ejemplos.
    await expect(campo(page)).not.toBeFocused()
  } else {
    await expect(campo(page)).toBeFocused()
    await page.getByRole('link', { name: 'Historial' }).click()
    await expect(page.getByRole('heading', { name: 'Historial', level: 1 })).toBeVisible()
    await expect(panel(page)).toBeVisible()
    await campo(page).focus()
  }
  await page.keyboard.press('Escape')
  await expect(panel(page)).toBeHidden()
  await expect(boton(page)).toBeFocused()
})

test('opciones, falla de red con reintento y reporte', async ({ page }) => {
  await abrir(page, [opciones, cifra, 'sin red', cifra])
  await preguntar(page, 'laptops en corporativo')
  await page.getByRole('button', { name: 'Corporativo Sur' }).click()
  await expect(page.getByRole('article', { name: 'Corporativo Sur' })).toContainText('Hay 24')
  await preguntar(page, 'laptops en stock')
  await expect(page.getByRole('article').last()).toContainText('No se pudo conectar')
  await expect(campo(page)).toHaveValue('laptops en stock')
  await sinFallasDeAccesibilidad(page)
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('article').last()).toContainText('Hay 24')
  await expect(page.getByRole('article')).toHaveCount(3)
  await page.getByRole('article').last().getByRole('button', { name: 'Reportar respuesta' }).click()
  await expect(page.getByRole('dialog')).toContainText('«laptops en stock»')
  await sinFallasDeAccesibilidad(page)
  await page.getByRole('button', { name: 'Enviar reporte' }).click()
  await expect(page.getByRole('button', { name: 'Reportada' })).toBeDisabled()
})

test('Enter envía con teclado y salta de línea en el teléfono', async ({ page, isMobile }) => {
  const cuerpos = await abrir(page, [cifra])
  await campo(page).fill('laptops')
  await campo(page).press('Enter')
  if (isMobile) {
    await expect(campo(page)).toHaveValue('laptops\n')
    expect(cuerpos).toHaveLength(0)
  } else await expect(page.getByRole('article')).toContainText('Hay 24')
})

test('apagado', async ({ page }) => {
  await abrir(page, [{ http: 503, error: 'El asistente está apagado por ahora.' }])
  await preguntar(page, 'laptops')
  await expect(campo(page)).toBeDisabled()
  await sinFallasDeAccesibilidad(page)
})

test('un Lector no ve el asistente', async ({ page }) => {
  await entrar(page, [], 'lector')
  await expect(boton(page)).toHaveCount(0)
})

test('en el teléfono, el botón no tapa la barra del paso a paso de entrega', async ({ page, isMobile }) => {
  test.skip(!isMobile)
  await entrar(page, [])
  await expect(boton(page)).toBeVisible()
  // Navegación interna, para conservar la sesión simulada.
  await page.evaluate(() => {
    history.pushState({}, '', '/asignaciones/nueva')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Inventario')
  await expect(boton(page)).toBeHidden()
})
