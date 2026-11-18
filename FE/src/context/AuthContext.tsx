import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import axiosInstance from '../configs/axiosInstance';
import { apiSlice } from '../configs/apiSlice';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, SESSION_EVENT, tokenExpiry, expireSession } from '../utils/authSession';

const AuthContext = createContext({ user: null, token: null, loading: true, login: (user, token) => {}, logout: () => {}, isAuthenticated: false });
const readUser = () => { try { return JSON.parse(localStorage.getItem(AUTH_USER_KEY)) || null; } catch { return null; } };

export const AuthProvider = ({ children }) => {
  const dispatch = useDispatch();
  const [token, setToken] = useState(() => localStorage.getItem(AUTH_TOKEN_KEY));
  const [user, setUser] = useState(readUser);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sync = () => {
      setToken(localStorage.getItem(AUTH_TOKEN_KEY));
      setUser(readUser());
      dispatch(apiSlice.util.resetApiState());
    };
    const storage = event => { if (!event.key || [AUTH_TOKEN_KEY, AUTH_USER_KEY].includes(event.key)) sync(); };
    window.addEventListener(SESSION_EVENT, sync);
    window.addEventListener('storage', storage);
    return () => { window.removeEventListener(SESSION_EVENT, sync); window.removeEventListener('storage', storage); };
  }, [dispatch]);

  useEffect(() => {
    if (!token) { setUser(null); setLoading(false); return; }
    let cancelled = false;
    let timer;
    const checkExpiry = () => {
      clearTimeout(timer);
      const remaining = tokenExpiry(token) - Date.now();
      if (remaining <= 0) expireSession(token);
      else timer = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
    };
    checkExpiry();
    document.addEventListener('visibilitychange', checkExpiry);
    window.addEventListener('focus', checkExpiry);
    const verify = async () => {
      if (tokenExpiry(token) <= Date.now()) { setLoading(false); return; }
      try {
        const { data } = await axiosInstance.get('/user/profile');
        if (cancelled || localStorage.getItem(AUTH_TOKEN_KEY) !== token) return;
        const profile = data?.data ?? data?.user ?? data;
        if (profile?.id || profile?.member_ID) {
          setUser(profile);
          localStorage.setItem(AUTH_USER_KEY, JSON.stringify(profile));
        }
      } catch (error) {
        if (error?.response?.status === 401) expireSession(token);
        // Connectivity errors do not invalidate a session.
      } finally { if (!cancelled) setLoading(false); }
    };
    verify();
    return () => { cancelled = true; clearTimeout(timer); document.removeEventListener('visibilitychange', checkExpiry); window.removeEventListener('focus', checkExpiry); };
  }, [token]);

  const login = (profile, newToken) => {
    sessionStorage.removeItem('moda_session_expired');
    localStorage.setItem(AUTH_TOKEN_KEY, newToken);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(profile));
    dispatch(apiSlice.util.resetApiState());
    setToken(newToken); setUser(profile); setLoading(false);
  };
  const logout = () => {
    localStorage.removeItem(AUTH_TOKEN_KEY); localStorage.removeItem(AUTH_USER_KEY);
    setToken(null); setUser(null); setLoading(false);
    dispatch(apiSlice.util.resetApiState());
  };
  const value = useMemo(() => ({ user, token, loading, login, logout, isAuthenticated: !!token && !loading }), [user, token, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
export const useAuth = () => useContext(AuthContext);
