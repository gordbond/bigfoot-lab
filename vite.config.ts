import { defineConfig } from 'vitest/config';
import { shellPlugin } from './vite-plugin-shell.ts';

export default defineConfig({
  base: '/',
  plugins: [shellPlugin()],
  build: {
    target: 'safari15',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
