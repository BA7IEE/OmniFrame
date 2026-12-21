import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  base: './',
  build: { outDir: '../../dist/ui', emptyOutDir: true, target: 'chrome140', assetsInlineLimit: 2048 },
})
