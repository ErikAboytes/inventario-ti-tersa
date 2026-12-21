import { defineConfig, devices } from '@playwright/test'

/**
 * Pruebas e2e (docs/02 Etapa 9). Por defecto levantan `npm run dev` y prueban localhost; con E2E_BASE_URL
 * prueban un deploy preview de Netlify. Las que necesitan sesión leen las credenciales de prueba de
 * variables de entorno (ver e2e/README.md) y se omiten si no están definidas.
 */
const base = process.env.E2E_BASE_URL ?? 'http://localhost:5173'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e/reporte' }]],
  outputDir: 'e2e/resultados',
  // La app consulta Supabase en la nube: picos de red de 3–4 s rebasan los 5 s por omisión.
  expect: { timeout: 10_000 },
  use: {
    baseURL: base,
    locale: 'es-MX',
    timezoneId: 'America/Tijuana',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Sin animaciones (doc 04 §7.4): las pruebas no esperan a que las cifras terminen de contar.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    // Inicia sesión una vez por rol y guarda el estado para las demás pruebas.
    { name: 'sesiones', testMatch: /sesiones\.setup\.ts/ },
    {
      name: 'escritorio',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } },
      dependencies: ['sesiones'],
    },
    {
      name: 'movil',
      use: { ...devices['Pixel 7'] },
      dependencies: ['sesiones'],
      testMatch: /movil\.spec\.ts|publico\.spec\.ts|navegacion\.spec\.ts|consultas\.spec\.ts/,
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: base,
        reuseExistingServer: true,
        timeout: 60_000,
        env: { VITE_CHAT_ACTIVO: 'si' },
      },
})
