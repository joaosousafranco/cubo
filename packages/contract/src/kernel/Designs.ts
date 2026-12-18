/** What agents draw for the user: mock-ups of screens, with options to vote on, and slide decks. */
export const DESIGN_KINDS = ['mockup', 'deck'] as const;

export type DesignKind = (typeof DESIGN_KINDS)[number];

/** The most options a mock-up offers to vote on. */
export const MAX_OPTIONS = 6;

/** The most screens an option of a mock-up has. */
export const MAX_SCREENS = 12;

/** The most slides a deck has. */
export const MAX_SLIDES = 60;

/** The longest page an agent sends: a screen or a slide, as a self-contained HTML document. */
export const MAX_PAGE = 300_000;

/** The longest title, label or note. */
export const MAX_DESIGN_TEXT = 4000;

/** Where a slide points in a mock-up: the mock-up, and the option and screen it shows, by id. */
export type MockupLink = {
  readonly designId: string;
  readonly optionId?: string;
  readonly screenId?: string;
};

/** The option the user picked of a mock-up, when, and what they said with it. */
export type DesignVote = { readonly optionId: string; readonly at: string; readonly note?: string };

/** What a deck exports to: slides for a presentation program, a PDF, or one web page that plays it. */
export const EXPORT_FORMATS = ['pptx', 'pdf', 'html'] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** The languages an exported deck's own words come in. */
export const EXPORT_LANGUAGES = ['en', 'pt'] as const;

export type ExportLanguage = (typeof EXPORT_LANGUAGES)[number];

/** A slide's size, as it is drawn and exported. */
export const SLIDE_WIDTH = 1280;
export const SLIDE_HEIGHT = 720;
