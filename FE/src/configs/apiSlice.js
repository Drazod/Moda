import { API_BASE_URL, API_HEADERS } from './apiBaseUrl';
import { fetchBaseQuery, createApi } from '@reduxjs/toolkit/query/react';
import Cookies from "js-cookie";

// Create the API slice using the re-authentication enabled base query
export const apiSlice = createApi({
    baseQuery: fetchBaseQuery({
      // Previous Railway configuration (retained for reference):
      // baseUrl: import.meta.env.DEV ? '' : 'https://moda-production.up.railway.app',
      baseUrl: API_BASE_URL,
      prepareHeaders: (headers) => {
        Object.entries(API_HEADERS).forEach(([key, value]) => headers.set(key, value));
        const token = Cookies.get("_auth");
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
        return headers;
      },
    }),
    // Define the API endpoints (to be implemented based on application needs)
    endpoints: builder => ({
      // Define your endpoints here (e.g., GET, POST requests to different routes)
    }),
  });
