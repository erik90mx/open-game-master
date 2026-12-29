import { defineConfig } from 'vitest/config';
import { aliasVite } from './src/puertos/alias.mjs';
import { motorApi } from './src/puertos/vite-motor.mjs';
import { idiomas } from './tools/idiomas/vite.mjs';
import { RUTA_MOTOR } from './src/shared/ruta.ts';
import { genera } from './tools/genera.mjs';

genera();

export default defineConfig({
  plugins: [motorApi(RUTA_MOTOR), idiomas()],
  resolve: {
    alias: aliasVite(),
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
    testTimeout: 10000,
  },
});
