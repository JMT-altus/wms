import { FIREBASE_API_KEY, WMS_BASE_URL } from '@/config';

/**
 * Sign-in for the JMT mobile app — the same process as the WMS web login:
 *   1. Sign in to Firebase with email and password (the web app's Firebase project).
 *   2. Send the Firebase ID token to the WMS server, which checks that the account
 *      is an active, enrolled employee. The web app does this with
 *      POST /api/auth/session; the mobile app uses the server's existing mobile
 *      endpoint, GET /api/mobile/me, with the token as a Bearer header.
 *
 * Firebase is called through its public REST API, so the app needs no Firebase SDK.
 */

export type Employee = {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  avatarUrl: string | null;
  department: string | null;
};

export type Tokens = {
  idToken: string;
  refreshToken: string;
  /** Epoch milliseconds when the ID token expires. */
  expiresAt: number;
};

/** A sign-in failure with a message ready to show to the person. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

const NETWORK = new AuthError('Network hiccup. Check your connection and try once more.', 'network');

/** The web login's wording, mapped from Firebase REST error codes. */
function firebaseMessage(code: string): AuthError {
  const c = code.split(':')[0]!.trim();
  switch (c) {
    case 'USER_DISABLED':
      return new AuthError('This account has been deactivated. Reach out to your admin to reinstate access.', c);
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return new AuthError('Too many attempts in a row — give it a minute, then try again.', c);
    case 'INVALID_PASSWORD':
    case 'INVALID_LOGIN_CREDENTIALS':
      return new AuthError('Wrong password. Try again, or reset it below.', c);
    case 'EMAIL_NOT_FOUND':
    case 'INVALID_EMAIL':
      return new AuthError("We couldn't find that email. Double-check the address your admin sent.", c);
    default:
      return new AuthError("Email or password didn't match. Try again.", c || 'unknown');
  }
}

async function postJson(url: string, body: string, contentType: string): Promise<{ ok: boolean; status: number; data: any }> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': contentType }, body });
  } catch {
    throw NETWORK;
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // An empty or non-JSON body: handled by the caller from the status.
  }
  return { ok: res.ok, status: res.status, data };
}

/** Step 1: Firebase email and password sign-in. */
export async function signInWithPassword(email: string, password: string): Promise<Tokens> {
  const r = await postJson(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
    'application/json',
  );
  if (!r.ok) throw firebaseMessage(String(r.data?.error?.message ?? ''));
  return { idToken: r.data.idToken, refreshToken: r.data.refreshToken, expiresAt: Date.now() + Number(r.data.expiresIn ?? 3600) * 1000 };
}

/** A fresh ID token from the refresh token (Firebase ID tokens last one hour). */
export async function refreshTokens(refreshToken: string): Promise<Tokens> {
  const r = await postJson(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
    `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
    'application/x-www-form-urlencoded',
  );
  if (!r.ok) throw new AuthError('Your session has ended. Please sign in again.', 'refresh-failed');
  return { idToken: r.data.id_token, refreshToken: r.data.refresh_token, expiresAt: Date.now() + Number(r.data.expires_in ?? 3600) * 1000 };
}

/** Step 2: the WMS server confirms the account is an active, enrolled employee. */
export async function fetchMe(idToken: string): Promise<Employee> {
  let res: Response;
  try {
    res = await fetch(`${WMS_BASE_URL}/api/mobile/me`, { headers: { Authorization: `Bearer ${idToken}` } });
  } catch {
    throw NETWORK;
  }
  if (res.ok) return (await res.json()) as Employee;
  let error = '';
  try {
    error = String((await res.json())?.error ?? '');
  } catch {
    // No JSON body.
  }
  if (res.status === 403 && error === 'not-enrolled')
    throw new AuthError(
      "This account isn't enrolled in JMT Drive Solutions yet. If you have never signed in to WMS on the web, sign in there once, then try again. Otherwise ask your admin to invite you.",
      error,
    );
  if (res.status === 403 && error === 'deactivated')
    throw new AuthError('This account has been deactivated. Reach out to your admin to reinstate access.', error);
  if (res.status === 401) throw new AuthError('Your session has ended. Please sign in again.', error || 'unauthorised');
  throw new AuthError('WMS could not be reached just now. Please try again in a moment.', `http-${res.status}`);
}
