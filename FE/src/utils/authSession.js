export const AUTH_TOKEN_KEY = 'auth_token';
export const AUTH_USER_KEY = 'auth_user';
export const SESSION_EVENT = 'moda:session-ended';

export function tokenExpiry(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part));
    return Number.isFinite(payload.exp) ? payload.exp * 1000 : 0;
  } catch { return 0; }
}

// Ignore delayed failures belonging to an earlier login.
export function expireSession(requestToken) {
  if (!requestToken || localStorage.getItem(AUTH_TOKEN_KEY) !== requestToken) return;
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.setItem('moda_session_expired', '1');
  window.dispatchEvent(new Event(SESSION_EVENT));
}
