import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [
    basicSsl({
      name: 'slay-the-sheet',
      domains: ['localhost', '127.0.0.1', '192.168.0.5'],
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
