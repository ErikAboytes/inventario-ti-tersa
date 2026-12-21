/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  readonly VITE_URL_PUBLICA?: string
  /** `si` muestra la pantalla Consultas (chatbot, docs/08-chatbot.md). */
  readonly VITE_CHAT_ACTIVO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
