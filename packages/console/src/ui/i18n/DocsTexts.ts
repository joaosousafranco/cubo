import { useEffect, useReducer, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n, { currentLanguage, type Language } from './i18n';

/**
 * The Docs page's texts are large and only that page reads them, so they are not in the dictionaries the app starts
 * with: each language's docs text is its own chunk, added to that language's dictionary when it is first asked for.
 */
export async function loadDocsTexts(language: Language): Promise<void> {
  const docs =
    language === 'pt-PT'
      ? (await import('./docs/DocsPt')).docsPt
      : (await import('./docs/DocsEn')).docsEn;
  i18n.addResourceBundle(language, 'translation', { docs }, true, true);
}

/** Whether a language's dictionary holds the docs text yet. */
export function hasDocsTexts(language: Language): boolean {
  return i18n.getResource(language, 'translation', 'docs') !== undefined;
}

/**
 * Where the docs text of the language shown now stands. It loads that text when it is missing and again after a
 * language switch, so a page that reads `docs.*` renders only once it is `ready`.
 */
export function useDocsTexts(): 'loading' | 'ready' | 'failed' {
  const { i18n: current } = useTranslation();
  const language = currentLanguage(current.language);
  const [failedIn, setFailedIn] = useState<Language | null>(null);
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const ready = hasDocsTexts(language);

  useEffect(() => {
    if (ready) return;
    let wanted = true;
    loadDocsTexts(language).then(
      () => wanted && refresh(),
      () => wanted && setFailedIn(language),
    );
    return () => {
      wanted = false;
    };
  }, [language, ready]);

  if (ready) return 'ready';
  return failedIn === language ? 'failed' : 'loading';
}
