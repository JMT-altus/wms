import * as WebBrowser from 'expo-web-browser';
import { WMS_BASE_URL } from '@/config';
import { AuthError } from '@/lib/auth-api';

/**
 * The module tiles the signed-in person may open — the same list the WMS web hub
 * shows (app/(app)/hub/page.tsx), computed on the server from their module access.
 * The phone never decides access itself; it only draws what the server returns.
 */
export type HubTile = {
  key: string;
  label: string;
  tagline: string;
  /** Path on the WMS web app, e.g. "/incentive". */
  href: string;
};

export type HubResponse = {
  firstName: string;
  tiles: HubTile[];
};

/** Fetches the hub tiles for the signed-in person. Throws AuthError with a message to show. */
export async function fetchHub(idToken: string): Promise<HubResponse> {
  let res: Response;
  try {
    res = await fetch(`${WMS_BASE_URL}/api/mobile/hub`, { headers: { Authorization: `Bearer ${idToken}` } });
  } catch {
    throw new AuthError('Network hiccup. Pull down to try again.', 'network');
  }
  if (res.ok) return (await res.json()) as HubResponse;
  if (res.status === 401) throw new AuthError('Your session has ended. Please sign in again.', 'unauthorised');
  throw new AuthError('WMS could not be reached just now. Pull down to try again.', `http-${res.status}`);
}

/** Time-of-day greeting in India time, the same wording as the web hub. */
export function greeting(now: Date = new Date()): { hello: string; line: string } {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(now));
  if (hour >= 5 && hour < 12) return { hello: 'Good Morning', line: "A fresh start. Let's make today count." };
  if (hour >= 12 && hour < 17) return { hello: 'Good Afternoon', line: "You're doing great. Keep the momentum going." };
  if (hour >= 17 && hour < 21) return { hello: 'Good Evening', line: 'Strong finish to the day. You\'ve got this.' };
  return { hello: 'Good Evening', line: 'Wrapping up late? Thank you for your dedication.' };
}

/** Each module's colours, copied from the web hub so the cards look the same. */
export const TILE_COLORS: Record<string, { card: string; chip: string; accent: string; border: string }> = {
  wms: { card: '#F2F7FE', chip: '#DCE9FC', accent: '#1D5FD1', border: 'rgba(29,95,209,0.14)' },
  employees: { card: '#F1FBF5', chip: '#D7F3E3', accent: '#1F8A55', border: 'rgba(31,138,85,0.14)' },
  sales: { card: '#F5F3FE', chip: '#E4DEFB', accent: '#6143CE', border: 'rgba(97,67,206,0.14)' },
  training: { card: '#F0FAFB', chip: '#D6F0F4', accent: '#0E7C8C', border: 'rgba(14,124,140,0.14)' },
  masters: { card: '#F3F6FA', chip: '#DFE7F1', accent: '#2F5A8C', border: 'rgba(47,90,140,0.14)' },
  targets: { card: '#F2F6FB', chip: '#DCE6F3', accent: '#2C5E9E', border: 'rgba(44,94,158,0.14)' },
  project: { card: '#F1F6FD', chip: '#DAE7F9', accent: '#2457A6', border: 'rgba(36,87,166,0.14)' },
  collection: { card: '#F0F9FA', chip: '#D5EEF1', accent: '#0B6B8A', border: 'rgba(11,107,138,0.14)' },
  hr: { card: '#F3F5FD', chip: '#E0E5FA', accent: '#4A56B8', border: 'rgba(74,86,184,0.14)' },
  admin: { card: '#FBF7EE', chip: '#F3E8CF', accent: '#9A6A12', border: 'rgba(154,106,18,0.16)' },
  forms: { card: '#FDF2F6', chip: '#F8DCE7', accent: '#B8325F', border: 'rgba(184,50,95,0.14)' },
};

export const FALLBACK_COLORS = { card: '#F2F6FB', chip: '#DCE6F3', accent: '#2C5E9E', border: 'rgba(44,94,158,0.14)' };

/**
 * Opens a WMS page in the browser, already signed in as this person. WMS issues a
 * one-time link (POST /api/mobile/web-handoff); the browser opens it and becomes
 * signed in, then goes to the page. The browser can't share the app's sign-in.
 */
export async function openWms(idToken: string, href: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${WMS_BASE_URL}/api/mobile/web-handoff`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ next: href }),
    });
  } catch {
    throw new AuthError('Network hiccup. Check your connection and try again.', 'network');
  }
  if (res.status === 401) throw new AuthError('Your session has ended. Please sign in again.', 'unauthorised');
  if (!res.ok) throw new AuthError('WMS could not be opened just now. Try again.', `http-${res.status}`);
  const { token, next } = (await res.json()) as { token: string; next: string };
  // The server signs the browser in (no Firebase in the browser), then sends it on to `next`.
  const url = `${WMS_BASE_URL}/api/auth/handoff?t=${encodeURIComponent(token)}&next=${encodeURIComponent(next)}`;
  await WebBrowser.openBrowserAsync(url);
}
