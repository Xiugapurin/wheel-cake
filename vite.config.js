import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  preview: { allowedHosts: ['.trycloudflare.com', '.lhr.life', '.localhost.run'] },
});
