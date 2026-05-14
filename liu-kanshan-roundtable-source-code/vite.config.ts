import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiOrigin = env.VITE_API_ORIGIN || 'http://127.0.0.1:3000';
  const clientPort = Number(env.VITE_PORT || 5173);
  const base = env.VITE_BASE_PATH || '/';

  return {
    base,
    plugins: [react(), tailwindcss()],
    server: {
      host: '0.0.0.0',
      port: clientPort,
      watch: {
        ignored: ['**/.cache/**'],
      },
      proxy: {
        '/api': {
          target: apiOrigin,
          changeOrigin: true,
        },
        '/health': {
          target: apiOrigin,
          changeOrigin: true,
        },
      },
    },
  };
});
