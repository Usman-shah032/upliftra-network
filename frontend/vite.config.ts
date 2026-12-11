import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

/**
 * The backend listens on 127.0.0.1:5000 (backend/.env.example). During
 * development the dev server forwards `/api` there so the browser only ever
 * talks to one origin: the session cookie is first-party and the `Origin`
 * header the backend checks stays `http://localhost:5173`. `changeOrigin`
 * is deliberately off so the forwarded `Host`/`Origin` are not rewritten.
 */
const API_PROXY_TARGET = 'http://127.0.0.1:5000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: API_PROXY_TARGET,
        changeOrigin: false,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: API_PROXY_TARGET,
        changeOrigin: false,
      },
    },
  },
})
