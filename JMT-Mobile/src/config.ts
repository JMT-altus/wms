/**
 * App configuration, read from EXPO_PUBLIC_* variables at bundle time (put them in
 * JMT-Mobile/.env.local; see .env.example). Both values are public by nature: the
 * WMS web app already ships the same Firebase web API key to every browser.
 *
 * Keep each reference as `process.env.EXPO_PUBLIC_X` (dot notation): Expo only
 * inlines that exact form.
 */

/** Base address of the WMS web app, e.g. https://wms.example.com (no trailing slash). */
export const WMS_BASE_URL = (process.env.EXPO_PUBLIC_WMS_BASE_URL ?? '').replace(/\/+$/, '');

/** The Firebase web API key of the same Firebase project the WMS web app signs in with. */
export const FIREBASE_API_KEY = process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '';

/** What is missing before sign-in can work, or an empty list. */
export function missingConfig(): string[] {
  const missing: string[] = [];
  if (!WMS_BASE_URL) missing.push('EXPO_PUBLIC_WMS_BASE_URL');
  if (!FIREBASE_API_KEY) missing.push('EXPO_PUBLIC_FIREBASE_API_KEY');
  return missing;
}
