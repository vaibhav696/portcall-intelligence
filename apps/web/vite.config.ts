import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// In development the API runs on :8090; in Docker nginx proxies /api instead.
export default defineConfig({
  plugins: [react()],
  // Carbon's stylesheet points at IBM Plex fonts with the webpack-style '~@ibm/' prefix.
  resolve: {
    alias: [{ find: /^~@ibm\//, replacement: fileURLToPath(new URL('./node_modules/@ibm/', import.meta.url)) }],
  },
  server: {
    port: 5173,
    proxy: { '/api': process.env.VITE_API_PROXY ?? 'http://localhost:8090' },
  },
  css: { preprocessorOptions: { scss: { quietDeps: true } } },
  build: {
    rollupOptions: {
      output: { manualChunks: { carbon: ['@carbon/react', '@carbon/icons-react'], map: ['maplibre-gl'] } },
    },
    chunkSizeWarningLimit: 1200,
  },
})
