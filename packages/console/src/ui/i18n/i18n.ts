import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { docsEn } from './docs/DocsEn';
import { type Dictionary, en } from './en';
import { pt } from './pt';

export const LANGUAGES = ['en', 'pt-PT'] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: string): value is Language =>
  LANGUAGES.some((language) => language === value);

declare module 'i18next' {
  interface CustomTypeOptions {
    // The docs text is not in `Dictionary`: it loads on its own (DocsTexts.ts), once the Docs page asks for it.
    resources: { translation: Dictionary & { docs: typeof docsEn } };
  }
}

/** The language kept for this browser, else the browser's own. */
function preferredLanguage(kept: string | null): Language {
  if (kept) return currentLanguage(kept);
  return typeof navigator === 'undefined' ? 'en' : currentLanguage(navigator.language);
}

/** The supported language the app shows for a language tag; any Portuguese reads the European Portuguese texts. */
export function currentLanguage(tag: string): Language {
  return tag.toLowerCase().startsWith('pt') ? 'pt-PT' : 'en';
}

/** Shows the page in a language; whoever chose it keeps the choice. */
export function chooseLanguage(language: Language): void {
  void i18n.changeLanguage(language);
  document.documentElement.lang = language;
}

/** Shows the language this browser keeps (none kept: the browser's own). */
export function restoreLanguage(kept: string | null): void {
  chooseLanguage(preferredLanguage(kept));
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, 'pt-PT': { translation: pt } },
  lng: preferredLanguage(null),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
