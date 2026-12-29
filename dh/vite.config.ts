import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { RUTA_BASE, RUTA_MOTOR } from './src/shared/ruta.ts';
import { aliasVite } from './src/puertos/alias.mjs';
import { motorApi, soloRaton } from './src/puertos/vite-motor.mjs';
import { idiomas } from './tools/idiomas/vite.mjs';
import fontRem from '../scripts/postcss-font-rem.mjs';
import { genera } from './tools/genera.mjs';

genera();

const assetsUrl = process.env.ASSETS_URL ?? 'http://127.0.0.1:3005';

export default defineConfig({
  root: 'src/web',
  base: `${RUTA_BASE}/`,
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  plugins: [motorApi(RUTA_MOTOR), idiomas(), react(), tailwindcss()],
  css: { postcss: { plugins: [soloRaton, fontRem()] } },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: aliasVite(),
  },
  build: {
    outDir: fileURLToPath(new URL('./dist/web', import.meta.url)),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      [`${RUTA_BASE}/api`]: 'http://127.0.0.1:3006',
      '/assets': assetsUrl,
      '/dice-box': assetsUrl,
    },
  },
});
