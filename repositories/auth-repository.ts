import { dataMode } from '@/config/data-mode';
import { reportSignIn } from '@/lib/auth/login-alert';
import { checkEmail, checkPassword } from '@/lib/auth/credential-input';
import {
  AuthRateLimitError,
  EmailNotConfirmedError,
  isAuthRateLimitMessage,
  throwAuthIssue,
  throwMappedAuthError,
} from '@/lib/auth/auth-errors';
import { isProfileNameComplete } from '@/lib/auth/display-name';
import { allowAuthStorageWrites } from '@/lib/auth/auth-storage';
import {
  clearPendingSignup,
  getEmailConfirmRedirectUrl,
  setPendingSignup,
} from '@/lib/auth/email-confirmation';
import { signOutEverywhere, wipeLocalAuthAndResetClient } from '@/lib/auth/local-sign-out';
import {
  clearMockSession,
  loadMockSession,
  saveMockSession,
  toAuthSession,
} from '@/lib/auth/mock-session';
import { mapProfileToUser } from '@/lib/mappers/orbit-mappers';
import { createLocalId, getConfiguredSupabase, isMockMode, mapDbError } from '@/repositories/repository-utils';
import type { AuthSession, CreateProfileInput, OrbitUser, SignInInput, SignUpInput } from '@/types/orbit';
import type { ProfileRow } from '@/types/database';

export type SignUpOutcome =
  | { status: 'ready'; session: AuthSession }
  | { status: 'needs_confirmation'; email: string };

const mockSarah: OrbitUser = {
  id: 'user-sarah',
  email: 'sarah@orbit.test',
  name: 'Sarah',
  avatar: 'S',
  profileComplete: true,
};

async function loadProfileUser(
  supabase: ReturnType<typeof getConfiguredSupabase>,
  userId: string,
  emailFallback: string
): Promise<OrbitUser> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  mapDbError('authRepository.loadProfile', error);

  if (data) {
    return mapProfileToUser({
      id: data.id,
      email: data.email || emailFallback,
      display_name: data.display_name,
      avatar_url: data.avatar_url,
      trial_used_at: (data as { trial_used_at?: string | null }).trial_used_at ?? null,
    });
  }

  return mapProfileToUser({
    id: userId,
    email: emailFallback,
    display_name: null,
    avatar_url: null,
  });
}

export const authRepository = {
  async getCurrentSession(): Promise<AuthSession | null> {
    if (isMockMode()) {
      const stored = await loadMockSession();
      return stored ? toAuthSession(stored.user) : null;
    }

    try {
      const supabase = getConfiguredSupabase('authRepository.getCurrentSession');
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        console.warn('authRepository.getCurrentSession', sessionError.message);
        return null;
      }

      const session = sessionData.session;
      if (!session?.user) {
        return null;
      }

      const user = await loadProfileUser(supabase, session.user.id, session.user.email ?? '');
      return { user };
    } catch (error) {
      console.warn('authRepository.getCurrentSession', error);
      return null;
    }
  },

  async signIn(input: SignInInput): Promise<AuthSession> {
    allowAuthStorageWrites();

    if (isMockMode()) {
      const user: OrbitUser = {
        ...mockSarah,
        email: input.email.trim() || mockSarah.email,
      };
      await saveMockSession(user, 'm1');
      return { user };
    }

    // Defence in depth (Supabase already binds these as parameters): refuse input no real
    // email or password contains before it leaves the phone.
    const emailCheck = checkEmail(input.email);
    if (!emailCheck.ok) throwAuthIssue('generic', { message: emailCheck.message });
    const passwordCheck = checkPassword(input.password);
    if (!passwordCheck.ok) throwAuthIssue('generic', { message: passwordCheck.message });

    const supabase = getConfiguredSupabase('authRepository.signIn');
    const { data, error } = await supabase.auth.signInWithPassword({
      email: emailCheck.ok ? emailCheck.email : input.email.trim(),
      password: input.password,
    });
    if (error) {
      const msg = (error.message ?? '').toLowerCase();
      if (msg.includes('email not confirmed') || msg.includes('email_not_confirmed')) {
        setPendingSignup(input.email.trim(), input.password);
        throw new EmailNotConfirmedError(input.email.trim());
      }
      if (isAuthRateLimitMessage(error.message) || error.status === 429) {
        throw new AuthRateLimitError();
      }
      if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
        throwAuthIssue('invalid_credentials');
      }
      throwMappedAuthError(error);
    }

    if (!data.user || !data.session) {
      throwAuthIssue('generic', { message: 'Sign in didn’t complete. Please try again.' });
    }

    const user = await loadProfileUser(supabase, data.user.id, data.user.email ?? input.email.trim());
    // New device? The server emails the person (and their household admins).
    reportSignIn();
    return { user };
  },

  async signUp(input: SignUpInput): Promise<SignUpOutcome> {
    allowAuthStorageWrites();
    const email = input.email.trim();

    if (isMockMode()) {
      const user: OrbitUser = {
        id: createLocalId('user'),
        email,
        name: '',
        avatar: 'O',
        profileComplete: false,
      };
      await saveMockSession(user, null);
      clearPendingSignup();
      return { status: 'ready', session: { user } };
    }

    const emailCheck = checkEmail(email);
    if (!emailCheck.ok) throwAuthIssue('generic', { message: emailCheck.message });
    const passwordCheck = checkPassword(input.password);
    if (!passwordCheck.ok) throwAuthIssue('generic', { message: passwordCheck.message });

    const supabase = getConfiguredSupabase('authRepository.signUp');
    const { data, error } = await supabase.auth.signUp({
      email,
      password: input.password,
      options: {
        emailRedirectTo: getEmailConfirmRedirectUrl(),
      },
    });
    if (error) {
      const msg = (error.message ?? '').toLowerCase();
      if (isAuthRateLimitMessage(error.message) || error.status === 429) {
        // Account may already exist from an earlier attempt — keep credentials for confirm flow.
        setPendingSignup(email, input.password);
        throw new AuthRateLimitError();
      }
      if (msg.includes('already registered') || msg.includes('already been registered')) {
        throwAuthIssue('email_taken');
      }
      if (msg.includes('password')) {
        throwAuthIssue('weak_password');
      }
      throwMappedAuthError(error);
    }

    // Confirm email on: user row exists but session is null until the inbox link is used.
    if (!data.session) {
      if (data.user && (!data.user.identities || data.user.identities.length === 0)) {
        throwAuthIssue('email_taken');
      }
      setPendingSignup(email, input.password);
      return { status: 'needs_confirmation', email };
    }

    if (!data.user) {
      throwAuthIssue('generic', { message: 'We couldn’t create your account. Please try again.' });
    }

    clearPendingSignup();
    const user = await loadProfileUser(supabase, data.user.id, data.user.email ?? email);
    return { status: 'ready', session: { user } };
  },

  async forgotPassword(email: string): Promise<void> {
    const { markResetEmailSent, sendMockResetEmail } = await import('@/lib/auth/password-reset');

    if (isMockMode()) {
      // No mail server in mock mode — the email lands in the in-app inbox instead.
      sendMockResetEmail(email);
      markResetEmailSent();
      return;
    }

    const supabase = getConfiguredSupabase('authRepository.forgotPassword');
    const { getEmailConfirmRedirectUrl } = await import('@/lib/auth/email-confirmation');
    // Without a redirect the link lands on Supabase's site, not back in the app.
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: getEmailConfirmRedirectUrl(),
    });
    markResetEmailSent();
    if (error) {
      throwMappedAuthError(error);
    }
  },

  /** The 6-digit code from the reset email — the fallback when the link won't open. */
  async verifyPasswordResetCode(email: string, code: string): Promise<void> {
    const { mockCodeMatches, normalizeResetCode } = await import('@/lib/auth/password-reset');
    const cleaned = normalizeResetCode(code);

    if (isMockMode()) {
      if (!mockCodeMatches(email, cleaned)) {
        throwAuthIssue('generic', { message: 'That code does not match the one we sent.' });
      }
      return;
    }

    const supabase = getConfiguredSupabase('authRepository.verifyPasswordResetCode');
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: cleaned,
      type: 'recovery',
    });
    if (error) {
      throwMappedAuthError(error);
    }
  },

  /** Save the new password. Needs the recovery session the link or code just created. */
  async setNewPassword(password: string): Promise<void> {
    if (isMockMode()) {
      return;
    }

    const supabase = getConfiguredSupabase('authRepository.setNewPassword');
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      throwMappedAuthError(error);
    }
  },

  /**
   * How this account signs in, for Settings → Password. `hasPassword` is false for accounts
   * that only ever used Sign in with Apple: they have no password to change.
   */
  async passwordAccount(): Promise<{ email: string | null; hasPassword: boolean }> {
    if (isMockMode()) {
      return { email: mockSarah.email ?? null, hasPassword: true };
    }
    const supabase = getConfiguredSupabase('authRepository.passwordAccount');
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return { email: null, hasPassword: false };
    const providers = new Set(
      (data.user.identities ?? []).map((identity) => identity.provider)
    );
    const appProviders = (data.user.app_metadata?.providers as string[] | undefined) ?? [];
    appProviders.forEach((p) => providers.add(p));
    return { email: data.user.email ?? null, hasPassword: providers.has('email') };
  },

  /**
   * Change the password while signed in. The current password is checked first (a fresh
   * sign-in as the same account), so a phone left unlocked can't be used to take the account
   * over, and so Supabase's "recent sign-in" rule for password changes is met.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    if (isMockMode()) {
      if (currentPassword === newPassword) {
        throwAuthIssue('generic', { message: 'Choose a password you haven’t used here before.' });
      }
      return;
    }
    const supabase = getConfiguredSupabase('authRepository.changePassword');
    const { data: userData } = await supabase.auth.getUser();
    const email = userData.user?.email;
    if (!email) {
      throwAuthIssue('generic', { message: 'This account has no email address to sign in with.' });
    }

    allowAuthStorageWrites();
    const { error: checkError } = await supabase.auth.signInWithPassword({
      email: email as string,
      password: currentPassword,
    });
    if (checkError) {
      if (isAuthRateLimitMessage(checkError.message) || checkError.status === 429) {
        throw new AuthRateLimitError();
      }
      const msg = (checkError.message ?? '').toLowerCase();
      if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
        throwAuthIssue('generic', { message: 'Your current password isn’t right.' });
      }
      throwMappedAuthError(checkError);
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'same_password' || /different from the old/i.test(error.message ?? '')) {
        throwAuthIssue('generic', { message: 'Choose a password you haven’t used here before.' });
      }
      if (code === 'weak_password') {
        throwAuthIssue('generic', {
          message: 'That password is too easy to guess. Try a longer one with a mix of words.',
        });
      }
      throwMappedAuthError(error);
    }
  },

  async createProfile(user: OrbitUser, input: CreateProfileInput): Promise<OrbitUser> {
    const trimmedName = input.name.trim();
    const avatar =
      input.avatar?.trim() ||
      trimmedName.charAt(0).toUpperCase() ||
      'O';
    const nextUser: OrbitUser = {
      ...user,
      name: trimmedName,
      avatar,
      profileComplete: isProfileNameComplete(trimmedName, user.email),
    };

    if (isMockMode()) {
      await saveMockSession(nextUser);
      return nextUser;
    }

    const supabase = getConfiguredSupabase('authRepository.createProfile');
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: trimmedName } satisfies Partial<ProfileRow>)
      .eq('id', user.id);
    mapDbError('authRepository.createProfile', error);

    // Whether this name also shows in Supabase's Users list is a switch there, not the app's
    // call: a trigger on profiles follows public.auth_name_display
    // (supabase/migrations/20261028060000_auth_name_display_switch.sql).

    // Keep the owner's household_members.display_name in sync with the profile.
    // Local Playground/Photos URIs are not durable — only write avatar_symbol when
    // it is already emoji/initials/https; cloud upload happens in updateMemberAvatar.
    const { needsAvatarUpload } = await import('@/lib/profile/avatar-uri');
    const memberPatch: { display_name: string; avatar_symbol?: string } = {
      display_name: trimmedName,
    };
    if (!needsAvatarUpload(avatar)) {
      memberPatch.avatar_symbol = avatar;
    }
    const { error: memberError } = await supabase
      .from('household_members')
      .update(memberPatch)
      .eq('user_id', user.id);
    if (memberError) {
      console.warn('authRepository.createProfile: member name sync skipped', memberError.message);
    }

    return nextUser;
  },

  /** Persist an in-memory user (kid/tablet invite, persona switch) for mock reloads. */
  async persistLocalSession(user: OrbitUser, activeMemberId?: string | null): Promise<void> {
    if (!isMockMode()) return;
    await saveMockSession(user, activeMemberId);
  },

  async signOut(): Promise<void> {
    // So the next Google sign-in shows the account picker again (no-op off Android).
    void import('@/lib/auth/google-auth').then((m) => m.signOutOfGoogle()).catch(() => undefined);
    if (isMockMode()) {
      try {
        const { teardownAllPoppinsVoice } = await import('@/lib/voice/poppins-voice-session');
        teardownAllPoppinsVoice();
      } catch {
        /* expo go */
      }
      await clearMockSession();
      return;
    }

    await signOutEverywhere();
  },

  async deleteAccount(feedback?: { reason: string; detail?: string }): Promise<void> {
    if (isMockMode()) {
      await clearMockSession();
      return;
    }

    const supabase = getConfiguredSupabase('authRepository.deleteAccount');

    if (feedback?.reason?.trim()) {
      const { error: feedbackError } = await supabase.rpc('submit_account_deletion_feedback', {
        p_reason: feedback.reason.trim(),
        p_detail: feedback.detail?.trim() || null,
      });
      // Feedback is best-effort — never block account deletion on analytics insert.
      if (feedbackError) {
        console.warn('authRepository.deleteAccount.feedback', feedbackError.message);
      }
    }

    const { error } = await supabase.rpc('delete_own_account');
    mapDbError('authRepository.deleteAccount', error);
    // RPC removes the user row; the JWT can still sit in storage and hydrate
    // the old household under a stacked Get Started screen. Always sign out.
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) {
        console.warn('authRepository.deleteAccount.signOut', signOutError.message);
      }
    } catch (signOutError) {
      console.warn('authRepository.deleteAccount.signOut', signOutError);
    }
    await wipeLocalAuthAndResetClient();
  },

  async exportUserData(): Promise<string> {
    if (isMockMode()) {
      const stored = await loadMockSession();
      return JSON.stringify(
        {
          profile: stored?.user ?? mockSarah,
          memberships: [],
          exportedAt: new Date().toISOString(),
          mode: dataMode,
        },
        null,
        2
      );
    }

    const supabase = getConfiguredSupabase('authRepository.exportUserData');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    mapDbError('authRepository.exportUserData.auth', authError);

    const userId = authData.user?.id;
    if (!userId) {
      throw new Error('authRepository.exportUserData: No authenticated user.');
    }

    const [{ data: profile, error: profileError }, { data: memberships, error: membershipError }] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('household_members').select('*').eq('user_id', userId),
      ]);

    mapDbError('authRepository.exportUserData.profile', profileError);
    mapDbError('authRepository.exportUserData.memberships', membershipError);

    return JSON.stringify(
      {
        profile,
        memberships: memberships ?? [],
        exportedAt: new Date().toISOString(),
      },
      null,
      2
    );
  },
};
