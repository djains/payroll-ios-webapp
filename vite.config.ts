import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'https://payroll.coreal.in',
        changeOrigin: true,
        secure: true,
        headers: {
          Origin: 'https://payroll.coreal.in',
        },
      },
      '/media': {
        target: 'https://payroll.coreal.in',
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
