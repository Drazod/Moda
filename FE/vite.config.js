import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { release } from 'node:os';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.MODA_API_TARGET || 'https://moda-production.up.railway.app';
  const apiPaths = [
    '/auth', '/clothes', '/cart', '/category', '/cartItem', '/user',
    '/vnpay', '/momo', '/file', '/admin', '/metrics', '/report',
    '/notice', '/log', '/search', '/points', '/refund', '/comments',
    '/shipping', '/coupon', '/order', '/branch', '/friendship', '/chat',
    '/virtual-tryon', '/posts', '/devices', '/c2c', '/inventory',
  ];

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': '/src',
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      // Windows-mounted files under WSL can miss filesystem change events.
      watch: {
        usePolling: /microsoft/i.test(release()) && process.cwd().startsWith('/mnt/'),
        interval: 500,
      },
      proxy: {
        ...Object.fromEntries(apiPaths.map((path) => [
          `^${path}(?:/|\\?|$)`,
          {
            target,
            changeOrigin: true,
            secure: false,
            bypass(req) {
              // Page navigation belongs to Vite, even when a page shares an API path.
              if (
                (req.method === 'GET' || req.method === 'HEAD') &&
                req.headers.accept?.includes('text/html')
              ) return req.url;
            },
          },
        ])),
        '/socket.io': { target, changeOrigin: true, secure: false, ws: true },
      },
    },
  };
});
