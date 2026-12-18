import type {
  DesignFile,
  DesignView,
  OfficeSnapshot,
} from '@cubo/contract/contract/OfficeSnapshot';
import { type ExportLanguage, SLIDE_HEIGHT, SLIDE_WIDTH } from '@cubo/contract/kernel/Designs';
import type { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { z } from 'zod';

/** The widths a mock-up's screen is shown at: a desktop, a tablet, a phone. */
export const VIEWPORTS = { desktop: 1280, tablet: 820, phone: 390 } as const;

export type Viewport = keyof typeof VIEWPORTS;

/** The widths, widest first. */
export const VIEWPORT_NAMES: readonly Viewport[] = ['desktop', 'tablet', 'phone'];

/** The size a slide is drawn at. */
export const SLIDE_SIZE = { width: SLIDE_WIDTH, height: SLIDE_HEIGHT } as const;

const PAGES = z.array(z.object({ key: z.string(), html: z.string() }));

const FILE = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().min(1),
  data: z.string(),
});

/** Where the user is in a design: the option and screen of a mock-up, the slide of a deck. */
export type DesignFocus = {
  readonly optionId?: string;
  readonly screenId?: string;
  readonly slide?: number;
};

/** The message a mock-up's screen sends when the user clicks a link to another screen. */
export const SCREEN_MESSAGE = 'cubo:screen';

/** Catches clicks on `data-screen` elements and `#screen-…` links, and asks the pane to open that screen. */
const SCREEN_LINKS =
  "<script>document.addEventListener('click',function(e){var t=e.target&&e.target.closest&&e.target.closest(" +
  "'[data-screen],a[href^=\"#screen-\"]');if(!t)return;e.preventDefault();var to=t.getAttribute('data-screen')||" +
  `t.getAttribute('href').slice(8);parent.postMessage({type:'${SCREEN_MESSAGE}',screen:to},'*');},true);</script>`;

type ScreenView = DesignView['options'][number]['screens'][number];

/** The floor's mock-ups and decks: which to show, and how their pages and files read. */
export class Designs {
  constructor(private readonly pageDocument: PageDocument) {}

  /** A floor's mock-ups and decks, the oldest first. */
  designsOn(snapshot: Pick<OfficeSnapshot, 'designs'>, floorId: string): readonly DesignView[] {
    return snapshot.designs.filter((design) => design.floorId === floorId);
  }

  designById(snapshot: Pick<OfficeSnapshot, 'designs'>, designId: string | undefined) {
    return snapshot.designs.find((design) => design.id === designId);
  }

  /** The designs a task drew last. */
  designsOfTask(snapshot: Pick<OfficeSnapshot, 'designs'>, taskId: string): readonly DesignView[] {
    return snapshot.designs.filter((design) => design.taskId === taskId);
  }

  /** A design's pages by key, as `designs.pages` answers; none when the answer is not that. */
  readPages(value: unknown): ReadonlyMap<string, string> | undefined {
    const parsed = PAGES.safeParse(value);
    return parsed.success ? new Map(parsed.data.map((page) => [page.key, page.html])) : undefined;
  }

  /** The file `designs.export` answers; none when the answer is not one. */
  readDesignFile(value: unknown): DesignFile | undefined {
    const parsed = FILE.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  }

  /** The option a mock-up shows: the one asked for, else the one the user picked, else the first. */
  shownOption(design: DesignView, focus: DesignFocus) {
    return (
      design.options.find((option) => option.id === focus.optionId) ??
      design.options.find((option) => option.id === design.vote?.optionId) ??
      design.options[0]
    );
  }

  /** A mock-up's screen as the pane shows it: in the page policy, with its links to other screens working. */
  mockupDocument(html: string): string {
    return `${this.pageDocument.of(html)}${SCREEN_LINKS}`;
  }

  /** The screen a mock-up's page asks to open, when its message is that. */
  readScreenRequest(value: unknown): string | undefined {
    const parsed = z
      .object({ type: z.literal(SCREEN_MESSAGE), screen: z.string().trim().min(1) })
      .safeParse(value);
    return parsed.success ? parsed.data.screen : undefined;
  }

  /** The screen of an option a link names: by its id, its number from 1, or its title. */
  linkedScreen(screens: readonly ScreenView[], to: string): ScreenView | undefined {
    const name = to.trim().toLowerCase();
    const number = /^\d+$/.test(name) ? Number(name) : undefined;
    return (
      screens.find((screen) => screen.id.toLowerCase() === name) ??
      (number ? screens[number - 1] : undefined) ??
      screens.find((screen) => screen.title.trim().toLowerCase() === name)
    );
  }

  isViewport(value: string): value is Viewport {
    return VIEWPORT_NAMES.some((name) => name === value);
  }

  /** The key of a mock-up's screen among its pages. */
  pageKey(optionId: string, screenId: string): string {
    return `${optionId}/${screenId}`;
  }

  /** The language an exported deck says its own words in: the one the user reads the office in. */
  exportLanguage(language: string): ExportLanguage {
    return language.startsWith('pt') ? 'pt' : 'en';
  }
}
