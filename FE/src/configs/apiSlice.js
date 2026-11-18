import { API_BASE_URL, API_HEADERS } from './apiBaseUrl';
import { fetchBaseQuery, createApi } from '@reduxjs/toolkit/query/react';
import { AUTH_TOKEN_KEY, expireSession } from '../utils/authSession';

// Create the API slice using the re-authentication enabled base query
const rawBaseQuery = fetchBaseQuery({
      // Previous Railway configuration (retained for reference):
      // baseUrl: import.meta.env.DEV ? '' : 'https://moda-production.up.railway.app',
      baseUrl: API_BASE_URL,
      prepareHeaders: (headers) => {
        Object.entries(API_HEADERS).forEach(([key, value]) => headers.set(key, value));
        const token = localStorage.getItem(AUTH_TOKEN_KEY);
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
        return headers;
      },
    });
export const apiSlice = createApi({
    baseQuery: async (args, api, extraOptions) => {
      const requestToken = localStorage.getItem(AUTH_TOKEN_KEY);
      const result = await rawBaseQuery(args, api, extraOptions);
      if (result.error?.status === 401) expireSession(requestToken);
      return result;
    },
    // Define the API endpoints (to be implemented based on application needs)
    endpoints: builder => ({
      // Define your endpoints here (e.g., GET, POST requests to different routes)
    }),
  });
