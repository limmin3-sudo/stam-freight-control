import type {Locale} from './navigation';

export const openingHiddenKey = 'stam:first-departure:hidden:v1';

export function openingReplayHash(locale: Locale) {
  return `#/service?lang=${locale}&opening=replay`;
}

export function isOpeningReplay(hash: string) {
  const [screen, query] = hash.replace(/^#\/?/, '').split('?');
  return screen === 'service' && new URLSearchParams(query).get('opening') === 'replay';
}

export function openingEligible(hash: string, hidden: string | null = null) {
  if (hidden === '1') return false;
  const [screen, query] = hash.replace(/^#\/?/, '').split('?');
  if (screen !== '') return false;

  return Array.from(new URLSearchParams(query).keys()).every(key => key === 'lang');
}
