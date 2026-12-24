import {
  DOCS_VIDEO_LANGUAGES,
  type DocsVideo,
  type DocsVideoLanguage,
  type DocsVideoVersion,
} from '../../models/DocsVideo';

/** What the docs page decides: whether a text answers a search, and which recording of a video to show. */
export class DocsService {
  /** Whether a text holds every word of the search, ignoring accents and capitals; an empty search matches all. */
  matches(query: string, text: string): boolean {
    const words = this.words(query);
    const haystack = this.normalise(text);
    return words.every((word) => haystack.includes(word));
  }

  /** The recording in the console's language (its base code: `pt-PT` reads `pt`), else the English one. */
  pickVersion(video: DocsVideo, language: string): DocsVideoVersion {
    const base = language.toLowerCase().replace(/-.*/, '');
    const chosen: DocsVideoLanguage = this.isRecorded(base) ? base : 'en';
    return video.versions[chosen];
  }

  private isRecorded(code: string): code is DocsVideoLanguage {
    return DOCS_VIDEO_LANGUAGES.some((language) => language === code);
  }

  private words(query: string): string[] {
    return this.normalise(query).split(/\s+/).filter(Boolean);
  }

  private normalise(text: string): string {
    return text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  }
}
