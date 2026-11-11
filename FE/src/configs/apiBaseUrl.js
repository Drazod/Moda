// Shared API address. Set VITE_API_BASE_URL before building the Vercel frontend.
// Leave it empty during local Vite development to keep using the existing proxy.
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const SOCKET_URL = API_BASE_URL || window.location.origin;
