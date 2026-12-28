import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { host: true, allowedHosts: true, port: 5173, strictPort: true },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 }
});
