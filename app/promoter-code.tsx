/**
 * Settings → Promoter code. Credits the creator who brought this household to Choremaxx.
 * One promoter per household, the first one entered (or linked) stays.
 */
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText as Text } from '@/components/orbit/app-text';
import { AuthShell } from '@/components/orbit/auth-shell';
import { OrbitButton } from '@/components/orbit/orbit-button';
import { OrbitInput } from '@/components/orbit/orbit-input';
import { claimPromoCode, normalizePromoCode } from '@/lib/promo/promo-code';
import { useOrbitColors } from '@/lib/theme/use-orbit-colors';
import { useOrbit } from '@/store/orbit-store';

export default function PromoterCodeScreen() {
  const { household, orbitPalette } = useOrbit();
  const { c } = useOrbitColors();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async () => {
    const normalized = normalizePromoCode(code);
    if (!normalized) {
      setMessage('Codes are letters, numbers and dashes, like the end of the link you got.');
      return;
    }
    if (!household.id) {
      setMessage('Set up your household first, then enter the code.');
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await claimPromoCode(household.id, normalized, 'code');
      if (result.ok) setDone(result.name ?? normalized);
      else if (result.reason === 'already_set')
        setMessage(result.name ? `Your household is already linked to ${result.name}.` : 'Your household is already linked to a promoter.');
      else if (result.reason === 'unknown_code') setMessage('That code isn’t active. Check the spelling.');
      else setMessage('Couldn’t check the code. Try again in a moment.');
    } catch {
      setMessage('Couldn’t check the code. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthShell kicker="Promoter code" title="Thanks!" subtitle={`Your household is linked to ${done}.`}>
        <View style={[styles.doneIcon, { backgroundColor: `${c.success}22`, borderColor: `${c.success}44` }]}>
          <MaterialIcons name="check" size={30} color={c.success} />
        </View>
        <OrbitButton onPress={() => router.back()}>Done</OrbitButton>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      showBack
      kicker="Settings"
      title="Promoter code"
      subtitle="Got Choremaxx from a creator? Enter their code so they get credit. It changes nothing in your plan.">
      <OrbitInput
        label="Code"
        value={code}
        onChangeText={(v) => {
          setCode(v);
          if (message) setMessage(null);
        }}
        autoCapitalize="none"
        placeholder="e.g. crazyfamcrew"
      />
      {message ? <Text style={[styles.note, { color: orbitPalette.textMuted }]}>{message}</Text> : null}
      <OrbitButton disabled={busy || !code.trim()} onPress={() => void submit()}>
        {busy ? 'Checking…' : 'Apply code'}
      </OrbitButton>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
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
