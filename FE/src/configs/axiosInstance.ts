import { API_BASE_URL, API_HEADERS } from './apiBaseUrl';
import axios, { InternalAxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';

import { AUTH_TOKEN_KEY, expireSession } from '../utils/authSession';

const axiosInstance = axios.create({
  // Previous Railway configuration (retained for reference):
  // baseURL: import.meta.env.DEV ? '' : 'https://moda-production.up.railway.app',
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    ...API_HEADERS,
    'Content-Type': 'application/json',
  },
});

axiosInstance.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token && !config.headers?.Authorization) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

axiosInstance.interceptors.response.use(response => response, (error: AxiosError) => {
  if (error.response?.status === 401) {
    const authorization = String(error.config?.headers?.Authorization || '');
    if (authorization.startsWith('Bearer ')) expireSession(authorization.slice(7));
  }
  return Promise.reject(error);
});

export default axiosInstance;
