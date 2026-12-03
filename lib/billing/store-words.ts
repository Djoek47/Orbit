/**
 * The words for the store this phone buys through. Apple and Google name the same things
 * differently, and Android users must never be told to look in "Settings › Apple ID".
 */
import { Platform } from 'react-native';

export type StoreWords = {
  /** "Apple ID" / "Google account" */
  account: string;
  /** "App Store" / "Google Play" */
  store: string;
  /** Where a subscription is cancelled. */
  manageWhere: string;
  /** Where receipts are. */
  receiptsWhere: string;
  /** "iPhone" / "phone" */
  device: string;
};

const APPLE: StoreWords = {
  account: 'Apple ID',
  store: 'App Store',
  manageWhere: 'Settings › Apple ID › Subscriptions',
  receiptsWhere: 'the iPhone Settings app, under your name › Media & Purchases › Purchase History',
  device: 'iPhone',
};

const GOOGLE: StoreWords = {
  account: 'Google account',
  store: 'Google Play',
  manageWhere: 'Google Play › Payments & subscriptions › Subscriptions',
  receiptsWhere: 'Google Play › Payments & subscriptions › Budget & history',
  device: 'phone',
};

export function storeWords(os: string = Platform.OS): StoreWords {
  return os === 'android' ? GOOGLE : APPLE;
}

export const PLAY_SUBSCRIPTIONS_URL =
  'https://play.google.com/store/account/subscriptions?package=app.choremaxx.household';
