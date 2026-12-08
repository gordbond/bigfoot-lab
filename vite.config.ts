import { defineConfig } from 'vitest/config';
import { shellPlugin } from './vite-plugin-shell.ts';

export default defineConfig({
  base: '/',
  plugins: [shellPlugin()],
  build: {
    target: 'safari15',
    sourcemap: false,
    // One bundle and no preload links, so Vite's preload helper (which contains a fetch call) is not needed.
    modulePreload: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
