/**
 * Settings → You → Change password, for an Admin or Owner who is signed in.
 *
 * Current password first (checked against the account), then the new one twice, with the
 * same rules as sign-up and reset. Accounts that only use Sign in with Apple have no
 * password, so they get a short note instead of the form.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText as Text } from '@/components/orbit/app-text';
import { AuthErrorBanner } from '@/components/orbit/auth-error-banner';
import { AuthShell } from '@/components/orbit/auth-shell';
import { OrbitButton } from '@/components/orbit/orbit-button';
import { OrbitInput } from '@/components/orbit/orbit-input';
import { authIssue, resolveAuthIssue, type AuthIssue } from '@/lib/auth/auth-errors';
import { checkNewPassword, MIN_PASSWORD_LENGTH } from '@/lib/auth/password-reset';
import { useOrbitColors } from '@/lib/theme/use-orbit-colors';
import { useOrbit } from '@/store/orbit-store';

type Account = { email: string | null; hasPassword: boolean };

export default function ChangePasswordScreen() {
  const { accentTheme, changePassword, passwordAccount, forgotPassword, orbitPalette } = useOrbit();
  const { c } = useOrbitColors();

  const [account, setAccount] = useState<Account | null>(null);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<AuthIssue | null>(null);
  const [done, setDone] = useState(false);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    passwordAccount()
      .then((a) => alive && setAccount(a))
      .catch(() => alive && setAccount({ email: null, hasPassword: false }));
    return () => {
      alive = false;
    };
    // Once per visit: the store hands out a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearIssue = () => {
    if (issue) setIssue(null);
  };

  const submit = async () => {
    if (!current) {
      setIssue(authIssue('missing_fields', { message: 'Enter your current password.' }));
      return;
    }
    const check = checkNewPassword(password, confirm);
    if (!check.ok) {
      setIssue(authIssue('missing_fields', { message: check.message }));
      return;
    }
    if (password === current) {
      setIssue(authIssue('missing_fields', { message: 'Choose a password you haven’t used here before.' }));
      return;
    }
    setBusy(true);
    setIssue(null);
    try {
      await changePassword(current, password);
      setDone(true);
    } catch (error) {
      setIssue(resolveAuthIssue(error));
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    if (!account?.email) return;
    setBusy(true);
    setIssue(null);
    try {
      await forgotPassword(account.email);
      setResetSentTo(account.email);
    } catch (error) {
      setIssue(resolveAuthIssue(error));
    } finally {
      setBusy(false);
    }
  };

  if (!account) {
    return (
      <AuthShell showBack kicker="Your account" title="Change password">
        <ActivityIndicator color={accentTheme.primary} />
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell
        kicker="Your account"
        title="Password changed"
        subtitle="Use your new password the next time you sign in, on this phone or any other.">
        <View style={[styles.doneIcon, { backgroundColor: `${c.success}22`, borderColor: `${c.success}44` }]}>
          <MaterialIcons name="check" size={30} color={c.success} />
        </View>
        <OrbitButton onPress={() => router.back()}>Done</OrbitButton>
      </AuthShell>
    );
  }

  if (!account.hasPassword) {
    return (
      <AuthShell
        showBack
        kicker="Your account"
        title="No password to change"
        subtitle="You sign in with Apple, so your Apple ID keeps you signed in. There’s no Choremaxx password on this account.">
        <OrbitButton onPress={() => router.back()}>Back to settings</OrbitButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      showBack
      kicker="Your account"
      title="Change password"
      subtitle={account.email ? `For ${account.email}` : undefined}>
      <OrbitInput
        label="Current password"
        value={current}
        onChangeText={(value) => {
          setCurrent(value);
          clearIssue();
        }}
        secureTextEntry
        autoCapitalize="none"
        textContentType="password"
        autoComplete="current-password"
        placeholder="••••••••"
      />
      <OrbitInput
        label="New password"
        value={password}
        onChangeText={(value) => {
          setPassword(value);
          clearIssue();
        }}
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        autoComplete="new-password"
        placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
      />
      <OrbitInput
        label="Repeat new password"
        value={confirm}
        onChangeText={(value) => {
          setConfirm(value);
          clearIssue();
        }}
        secureTextEntry
        autoCapitalize="none"
        textContentType="newPassword"
        autoComplete="new-password"
        placeholder="••••••••"
      />
      <AuthErrorBanner issue={issue} onDismiss={() => setIssue(null)} />
      <OrbitButton disabled={busy || !current || !password || !confirm} onPress={() => void submit()}>
        {busy ? 'Saving…' : 'Change password'}
      </OrbitButton>
      {resetSentTo ? (
        <Text style={[styles.note, { color: orbitPalette.textMuted }]}>
          We sent a reset link to {resetSentTo}. Open it on this phone to choose a new password.
        </Text>
      ) : (
        <Pressable onPress={() => void sendReset()} hitSlop={10} disabled={busy}>
          <Text style={[styles.link, { color: accentTheme.primary }]}>Forgot your current password?</Text>
        </Pressable>
      )}
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  link: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  note: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  doneIcon: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    height: 60,
    justifyContent: 'center',
    width: 60,
  },
});
