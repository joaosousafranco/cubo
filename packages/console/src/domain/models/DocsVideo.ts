/** The languages a docs video is recorded in; `en` is the one every video has and the one a missing version falls back to. */
export const DOCS_VIDEO_LANGUAGES = ['en', 'pt'] as const;
export type DocsVideoLanguage = (typeof DOCS_VIDEO_LANGUAGES)[number];

/** One recording of a docs video: the file, its still image and how long it runs. */
export type DocsVideoVersion = {
  readonly src: string;
  readonly poster: string;
  readonly minutes: number;
};

/** A docs video and its recording in each language. */
export type DocsVideo = {
  readonly id: string;
  readonly versions: Readonly<Record<DocsVideoLanguage, DocsVideoVersion>>;
};
