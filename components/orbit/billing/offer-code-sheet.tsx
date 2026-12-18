/**
 * "Have a code?" sheet on the paywall. A promoter's code (e.g. HSQ) is checked and saved right
 * here: the free trial keeps running and the offer price shows on the paywall, to use now or
 * when the trial ends. Codes we don't know may be App Store codes: hand off to Apple's sheet.
 */
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText as Text } from '@/components/orbit/app-text';
import { applyTypedCode, type PromoOffer } from '@/lib/promo/promo-offer';
import { useOrbit } from '@/store/orbit-store';

export function OfferCodeSheet({
  visible,
  onClose,
  onSaved,
  onStoreCode,
  subscribed = false,
}: {
  visible: boolean;
  onClose: () => void;
  /** A promoter's code was accepted. */
  onSaved: (offer: PromoOffer) => void;
  /** Not one of ours: open the App Store / Google Play code sheet. */
  onStoreCode: () => void;
  /** Already paying: the code is for the next renewal. */
  subscribed?: boolean;
}) {
  const { household, accentTheme, orbitPalette } = useOrbit();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [unknown, setUnknown] = useState(false);

  const close = () => {
    setCode('');
    setNote(null);
    setUnknown(false);
    onClose();
  };

  const apply = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    setNote(null);
    const result = await applyTypedCode(household.id, code);
    setBusy(false);
    if (result.kind === 'offer') {
      onSaved(result.offer);
      close();
    } else if (result.kind === 'error') {
      setNote('Couldn’t check the code. Try again in a moment.');
    } else {
      setUnknown(true);
      setNote(`We don’t recognise “${code.trim()}” here. If it’s ${Platform.OS === 'ios' ? 'an App Store' : 'a Google Play'} code, enter it on the store’s own page.`);
    }
  };

  const text = orbitPalette.text;
  const muted = orbitPalette.textMuted;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close" />
        <View style={[styles.card, { backgroundColor: orbitPalette.card, borderColor: orbitPalette.border }]}>
          <Text style={[styles.title, { color: text }]}>Have a code?</Text>
          <Text style={[styles.sub, { color: muted }]}>
            {subscribed
              ? 'Enter it here. Your current plan stays as it is; the code’s price applies from your next renewal.'
              : 'Enter it here. Your free trial keeps going, and the code’s price is used when you subscribe.'}
          </Text>
          <TextInput
            value={code}
            onChangeText={(v) => {
              setCode(v.toUpperCase());
              setNote(null);
              setUnknown(false);
            }}
            placeholder="e.g. HSQ"
            placeholderTextColor={muted}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => void apply()}
            style={[styles.input, { color: text, borderColor: orbitPalette.border }]}
            accessibilityLabel="Code"
          />
          {note ? <Text style={[styles.note, { color: muted }]}>{note}</Text> : null}
          <Pressable
            onPress={() => void apply()}
            disabled={busy || !code.trim()}
            style={[styles.button, { backgroundColor: accentTheme.primary, opacity: busy || !code.trim() ? 0.55 : 1 }]}
            accessibilityRole="button">
            <Text style={styles.buttonText}>{busy ? 'Checking…' : 'Apply code'}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              close();
              onStoreCode();
            }}
            hitSlop={8}
            accessibilityRole="button">
            <Text style={[styles.link, { color: unknown ? accentTheme.primary : muted }]}>
              {Platform.OS === 'ios' ? 'Enter an App Store code instead' : 'Enter a Google Play code instead'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.55)', flex: 1, justifyContent: 'center', padding: 24 },
  card: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, gap: 12, maxWidth: 420, padding: 22, width: '100%' },
  title: { fontSize: 22, fontWeight: '800' },
  sub: { fontSize: 15, lineHeight: 21 },
  input: { borderRadius: 14, borderWidth: 1.5, fontSize: 20, fontWeight: '700', letterSpacing: 2, paddingHorizontal: 14, paddingVertical: 12 },
  note: { fontSize: 14, lineHeight: 19 },
  button: { alignItems: 'center', borderRadius: 16, paddingVertical: 14 },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  link: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
