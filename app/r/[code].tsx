import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { stashPromoCode } from '@/lib/promo/promo-code';
import { useOrbit } from '@/store/orbit-store';

/**
 * Promoter link opened on a phone that has the app: choremaxx.app/r/<code> (universal link) or
 * choremaxx://r/<code>. The code is kept and credited to the household once there is one.
 */
export default function PromoLinkScreen() {
  const { code, k } = useLocalSearchParams<{ code: string; k?: string }>();
  const { isLoading, isSignedIn, hasHousehold } = useOrbit();

  useEffect(() => {
    if (code) void stashPromoCode(String(code), k ? String(k) : null);
  }, [code, k]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  return <Redirect href={(isSignedIn && hasHousehold ? '/' : '/welcome') as never} />;
}
