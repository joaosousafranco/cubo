import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { keepPreference, keptPreference } from '../app/Preferences';
import { type Dictionary, en } from './en';
import { pt } from './pt';

export const LANGUAGES = ['en', 'pt-PT'] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: string): value is Language => LANGUAGES.some((language) => language === value);

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: Dictionary };
  }
}

function preferredLanguage(): Language {
  const stored = typeof localStorage === 'undefined' ? null : keptPreference('language');
  if (stored) return currentLanguage(stored);
  return typeof navigator === 'undefined' ? 'en' : currentLanguage(navigator.language);
}

/** The supported language the app shows for a language tag; any Portuguese reads the European Portuguese texts. */
export function currentLanguage(tag: string): Language {
  return tag.toLowerCase().startsWith('pt') ? 'pt-PT' : 'en';
}

export function chooseLanguage(language: Language): void {
  keepPreference('language', language);
  void i18n.changeLanguage(language);
  document.documentElement.lang = language;
}

/** Shows the language this browser keeps, after it was filled in from what the office kept. */
export function restoreLanguage(): void {
  const language = preferredLanguage();
  void i18n.changeLanguage(language);
  document.documentElement.lang = language;
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, 'pt-PT': { translation: pt } },
  lng: preferredLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
