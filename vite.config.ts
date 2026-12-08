import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.indexOf('/node_modules/') === -1) return
          if (id.indexOf('/three/') !== -1) return 'three-core'
          if (id.indexOf('/@react-three/') !== -1 || id.indexOf('/three-stdlib/') !== -1) return 'three-tools'
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
})
