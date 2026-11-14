// Shared API address. Set VITE_API_BASE_URL before building the Vercel frontend.
// Leave it empty during local Vite development to keep using the existing proxy.
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const SOCKET_URL = API_BASE_URL || window.location.origin;
// ngrok Free shows a warning for browser HTML traffic; API requests explicitly
// opt out using the documented header (no secret involved).
export const API_HEADERS = /^https:\/\/[^/]+\.ngrok(?:-free)?\.(?:dev|app)(?::\d+)?$/i.test(API_BASE_URL)
  ? { 'ngrok-skip-browser-warning': '1' } : {};
