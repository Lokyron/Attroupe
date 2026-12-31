import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
const version = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }).format(new Date())
export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) }, // jointe aux problèmes signalés
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/media': 'http://localhost:3000', '/ical': 'http://localhost:3000' } },
})
