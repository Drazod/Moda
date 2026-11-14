import { API_BASE_URL, API_HEADERS } from './apiBaseUrl';
import axios, { InternalAxiosRequestConfig, AxiosResponse, AxiosError } from 'axios';

const AUTH_TOKEN_KEY = 'auth_token';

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
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

export default axiosInstance;
