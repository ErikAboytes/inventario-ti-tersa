/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Playwright escribe trazas .html en e2e/resultados y e2e/reporte; si Vite las vigila, recarga la
    // página a mitad de cada prueba y las e2e fallan en cascada.
    watch: { ignored: ['**/e2e/resultados/**', '**/e2e/reporte/**', '**/e2e/.sesiones/**'] },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // Las pruebas e2e (e2e/*.spec.ts) son de Playwright: npm run e2e. En .claude/ quedan copias del proyecto
    // de otras sesiones de Claude Code (git worktrees), que no son parte de este checkout.
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**', '.claude/**'],
    // Las pruebas de pantalla (jsdom + user-event) rebasan 5 s cuando el equipo está ocupado.
    testTimeout: 15_000,
  },
})
