export { APP_NAME } from '@sketchmind/shared';

/** Base URL of the API. Empty means same origin (Vite proxies /api in development). */
export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
