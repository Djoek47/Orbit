/**
 * Sign in with Google (Android). Google's own account picker gives an ID token, which Supabase
 * turns into a session (signInWithIdToken). Same accounts as email sign-in: a Google account with
 * the same email as an existing Choremaxx account signs into that account.
 *
 * Shown only on Android, and only when EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is set (the "Web
 * application" OAuth client from Google Cloud, also entered in Supabase › Auth › Google).
 */
import { GoogleSignin, isCancelledResponse, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';

import { allowAuthStorageWrites } from '@/lib/auth/auth-storage';
import { throwAuthIssue, throwMappedAuthError } from '@/lib/auth/auth-errors';
import { isProfileNameComplete } from '@/lib/auth/display-name';
import { reportSignIn } from '@/lib/auth/login-alert';
import { mapProfileToUser } from '@/lib/mappers/orbit-mappers';
import { getSupabaseClient } from '@/lib/supabase/client';
import type { AuthSession } from '@/types/orbit';

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';

let configured = false;
function configure() {
  if (configured) return;
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID, scopes: ['email', 'profile'] });
  configured = true;
}

export function isGoogleAuthAvailable() {
  return Platform.OS === 'android' && WEB_CLIENT_ID.length > 0;
}

/** Thrown when the person closes Google's account picker; screens ignore it like Apple's cancel. */
function canceled(): never {
  throwAuthIssue('apple_canceled');
}

export async function signInWithGoogle(): Promise<AuthSession> {
  if (!isGoogleAuthAvailable()) throwAuthIssue('google_unavailable');
  configure();

  let idToken: string | null = null;
  let googleName = '';
  let googleEmail = '';
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) canceled();
    idToken = response.data.idToken;
    googleName = (response.data.user.name ?? [response.data.user.givenName, response.data.user.familyName].filter(Boolean).join(' ')).trim();
    googleEmail = response.data.user.email ?? '';
  } catch (err) {
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED || err.code === statusCodes.IN_PROGRESS) canceled();
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throwAuthIssue('google_unavailable');
    }
    throw err;
  }
  if (!idToken) {
    throwAuthIssue('generic', { message: 'Google Sign-In did not finish. Try email and password instead.' });
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      user: {
        id: googleEmail || 'google-user',
        email: googleEmail || 'google@orbit.app',
        name: googleName || 'Google User',
        avatar: (googleName || 'G').charAt(0).toUpperCase(),
        profileComplete: isProfileNameComplete(googleName || 'Google User', googleEmail),
      },
    };
  }

  allowAuthStorageWrites();
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
  if (error || !data.user) {
    const msg = (error?.message ?? '').toLowerCase();
    if (msg.includes('not enabled') || msg.includes('provider') || msg.includes('audience') || msg.includes('accounts.google.com')) {
      throwAuthIssue('google_unavailable');
    }
    throwMappedAuthError(error ?? { message: 'Google Sign-In failed.' });
  }

  const email = data.user.email ?? googleEmail;
  reportSignIn();

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  const existingName = profile?.display_name?.trim() ?? '';
  // Fill the name from Google only when the account has no real one yet.
  if (googleName && !isProfileNameComplete(existingName, email)) {
    const { error: upsertError } = await supabase
      .from('profiles')
      .upsert({ id: data.user.id, email, display_name: googleName });
    if (upsertError) console.warn('google-auth: display_name upsert failed', upsertError.message);
  }
  const resolvedName = isProfileNameComplete(existingName, email) ? existingName : googleName || existingName;

  return {
    user: mapProfileToUser({
      id: data.user.id,
      email: profile?.email ?? email,
      display_name: resolvedName || null,
      avatar_url: profile?.avatar_url ?? null,
    }),
  };
}

/** Lets the next sign-in pick a different Google account. Safe to call when not signed in. */
export async function signOutOfGoogle() {
  if (!isGoogleAuthAvailable()) return;
  try {
    configure();
    await GoogleSignin.signOut();
  } catch {}
}
