import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { release } from 'node:os';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // A callback URL here would turn /auth/login into /vnpay/ipn/auth/login.
  // Fail before deploying a bundle with an unusable API address.
  const apiBase = (env.VITE_API_BASE_URL || '').trim();
  if (apiBase) {
    let url;
    try { url = new URL(apiBase); } catch {
      throw new Error('VITE_API_BASE_URL must be a valid API origin, e.g. https://api.example.com');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) {
      throw new Error('VITE_API_BASE_URL must contain only the API origin. Remove /vnpay/ipn, /auth/login and other paths.');
    }
  }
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
