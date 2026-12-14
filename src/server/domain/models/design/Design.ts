import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  type DesignKind,
  type DesignVote,
  MAX_DESIGN_TEXT,
  MAX_OPTIONS,
  MAX_PAGE,
  MAX_SCREENS,
  MAX_SLIDES,
  type MockupLink,
} from '#shared/kernel/Designs';

import { InvalidDesignFailure } from './failures/InvalidDesignFailure';

/** One screen of a mock-up option: a page drawn in HTML. */
export type DesignScreen = { readonly id: string; readonly title: string; readonly html: string };

/** One way a mock-up could go, lettered A, B, C… for the user to vote on. */
export type DesignOption = {
  readonly id: string;
  readonly label: string;
  readonly summary?: string;
  readonly screens: readonly DesignScreen[];
};

/** One slide of a deck: a page drawn in HTML at 16:9, its speaker notes, and the mock-up it points to. */
export type Slide = {
  readonly id: string;
  readonly title: string;
  readonly html: string;
  readonly notes?: string;
  readonly mockup?: MockupLink;
};

/**
 * What an agent drew for the user on a floor: a mock-up with one or more options, or a slide deck. It belongs to the task
 * that drew it last, whose person the user answers: a vote or feedback goes there.
 */
export type Design = {
  readonly id: string;
  readonly floorId: string;
  readonly kind: DesignKind;
  readonly title: string;
  readonly taskId: string;
  /** Who drew it last, as the user knows them. */
  readonly by: string;
  readonly options: readonly DesignOption[];
  readonly slides: readonly Slide[];
  readonly vote?: DesignVote;
  /** How many times it was drawn: the first time is 1. */
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A screen or slide as an agent sends it. */
export type PageInput = { readonly title: string; readonly html: string };

export type MockupInput = {
  readonly title: string;
  readonly options: readonly {
    readonly label?: string;
    readonly summary?: string;
    readonly screens: readonly PageInput[];
  }[];
};

/** A slide's link to a mock-up, by the mock-up's id and the option and screen numbers, from 1. */
export type SlideLinkInput = { readonly designId: string; readonly option?: number; readonly screen?: number };

export type DeckInput = {
  readonly title: string;
  readonly slides: readonly (PageInput & { readonly notes?: string; readonly mockup?: SlideLinkInput })[];
};

/** The letter an option goes by: A for the first. */
export const optionLetter = (index: number): string => String.fromCharCode(65 + index);

const tooLong = (text: string | undefined, max = MAX_DESIGN_TEXT) => (text ?? '').length > max;

function checkPages(pages: readonly PageInput[], what: string): Result<void, InvalidDesignFailure> {
  for (const page of pages) {
    if (page.html.trim().length === 0) return Fail(new InvalidDesignFailure(`Every ${what} needs its HTML.`));
    if (page.html.length > MAX_PAGE) {
      return Fail(new InvalidDesignFailure(`A ${what} is at most ${MAX_PAGE} characters of HTML.`));
    }
    if (tooLong(page.title)) return Fail(new InvalidDesignFailure(`A ${what}'s title is too long.`));
  }
  return Ok(undefined);
}

function checkTitle(title: string): Result<string, InvalidDesignFailure> {
  const trimmed = title.trim();
  if (trimmed.length === 0) return Fail(new InvalidDesignFailure('It needs a title.'));
  if (tooLong(trimmed)) return Fail(new InvalidDesignFailure('Its title is too long.'));
  return Ok(trimmed);
}

/** The options of a mock-up as kept: lettered, each screen numbered within its option. */
export function mockupOptions(input: MockupInput): Result<readonly DesignOption[], InvalidDesignFailure> {
  if (input.options.length === 0) return Fail(new InvalidDesignFailure('A mock-up needs at least one option.'));
  if (input.options.length > MAX_OPTIONS) {
    return Fail(new InvalidDesignFailure(`A mock-up offers at most ${MAX_OPTIONS} options.`));
  }
  const options: DesignOption[] = [];
  for (const [index, option] of input.options.entries()) {
    const letter = optionLetter(index);
    if (option.screens.length === 0) return Fail(new InvalidDesignFailure(`Option ${letter} needs a screen.`));
    if (option.screens.length > MAX_SCREENS) {
      return Fail(new InvalidDesignFailure(`An option has at most ${MAX_SCREENS} screens.`));
    }
    const [, invalid] = checkPages(option.screens, 'screen');
    if (invalid) return Fail(invalid);
    if (tooLong(option.label) || tooLong(option.summary)) {
      return Fail(new InvalidDesignFailure(`Option ${letter}'s label or summary is too long.`));
    }
    const summary = option.summary?.trim();
    options.push({
      id: letter.toLowerCase(),
      label: option.label?.trim() || letter,
      ...(summary ? { summary } : {}),
      screens: option.screens.map((screen, at) => ({
        id: `s${at + 1}`,
        title: screen.title.trim() || `Screen ${at + 1}`,
        html: screen.html,
      })),
    });
  }
  return Ok(options);
}

/** A slide's link as kept: the option and screen it names, by id, when the mock-up has them. */
function slideLink(link: SlideLinkInput, mockups: readonly Design[]): Result<MockupLink, InvalidDesignFailure> {
  const mockup = mockups.find((design) => design.id === link.designId && design.kind === 'mockup');
  if (!mockup) return Fail(new InvalidDesignFailure(`No mock-up ${link.designId} on this floor to point to.`));
  const option = link.option === undefined ? undefined : mockup.options[link.option - 1];
  const screen = link.screen === undefined ? undefined : (option ?? mockup.options[0])?.screens[link.screen - 1];
  return Ok({
    designId: mockup.id,
    ...(option ? { optionId: option.id } : {}),
    ...(screen ? { screenId: screen.id } : {}),
  });
}

/** The slides of a deck as kept, each numbered, its link checked against the floor's mock-ups. */
export function deckSlides(
  input: DeckInput,
  mockups: readonly Design[],
): Result<readonly Slide[], InvalidDesignFailure> {
  if (input.slides.length === 0) return Fail(new InvalidDesignFailure('A deck needs at least one slide.'));
  if (input.slides.length > MAX_SLIDES) {
    return Fail(new InvalidDesignFailure(`A deck has at most ${MAX_SLIDES} slides.`));
  }
  const [, invalid] = checkPages(input.slides, 'slide');
  if (invalid) return Fail(invalid);
  const slides: Slide[] = [];
  for (const [index, slide] of input.slides.entries()) {
    if (tooLong(slide.notes)) return Fail(new InvalidDesignFailure(`Slide ${index + 1}'s notes are too long.`));
    const [mockup, linkFailure] = slide.mockup ? slideLink(slide.mockup, mockups) : Ok(undefined);
    if (linkFailure) return Fail(linkFailure);
    const notes = slide.notes?.trim();
    slides.push({
      id: `slide-${index + 1}`,
      title: slide.title.trim() || `Slide ${index + 1}`,
      html: slide.html,
      ...(notes ? { notes } : {}),
      ...(mockup ? { mockup } : {}),
    });
  }
  return Ok(slides);
}

/**
 * A mock-up or deck drawn anew, or drawn again over an earlier one: the task that drew it last owns it, and a mock-up
 * drawn again asks for a new vote.
 */
export function drawDesign(
  input: {
    readonly id: string;
    readonly floorId: string;
    readonly kind: DesignKind;
    readonly title: string;
    readonly taskId: string;
    readonly by: string;
    readonly options?: readonly DesignOption[];
    readonly slides?: readonly Slide[];
    readonly now: string;
  },
  earlier?: Design,
): Result<Design, InvalidDesignFailure> {
  const [title, invalid] = checkTitle(input.title);
  if (invalid) return Fail(invalid);
  if (earlier && earlier.kind !== input.kind) {
    return Fail(new InvalidDesignFailure(`${earlier.id} is a ${earlier.kind}, not a ${input.kind}.`));
  }
  return Ok({
    id: input.id,
    floorId: input.floorId,
    kind: input.kind,
    title,
    taskId: input.taskId,
    by: input.by,
    options: input.options ?? [],
    slides: input.slides ?? [],
    version: (earlier?.version ?? 0) + 1,
    createdAt: earlier?.createdAt ?? input.now,
    updatedAt: input.now,
  });
}

/** A design without its pages, as the snapshot carries it. */
export function withoutPages(design: Design) {
  return {
    ...design,
    options: design.options.map(({ screens, ...option }) => ({
      ...option,
      screens: screens.map(({ html: _html, ...screen }) => screen),
    })),
    slides: design.slides.map(({ html: _html, ...slide }) => slide),
  };
}

/** Every page of a design, by its key: "option/screen" for a mock-up's, the slide's id for a deck's. */
export function pagesOf(design: Design): readonly { readonly key: string; readonly html: string }[] {
  return [
    ...design.options.flatMap((option) =>
      option.screens.map((screen) => ({ key: `${option.id}/${screen.id}`, html: screen.html })),
    ),
    ...design.slides.map((slide) => ({ key: slide.id, html: slide.html })),
  ];
}

/** The user's pick of a mock-up's options. */
export function voteOn(
  design: Design,
  optionId: string,
  note: string | undefined,
  now: string,
): Result<Design, InvalidDesignFailure> {
  if (design.kind !== 'mockup') return Fail(new InvalidDesignFailure('Only a mock-up has options to pick.'));
  if (!design.options.some((option) => option.id === optionId)) {
    return Fail(new InvalidDesignFailure(`${design.title} has no option ${optionId}.`));
  }
  const said = note?.trim();
  return Ok({ ...design, vote: { optionId, at: now, ...(said ? { note: said } : {}) }, updatedAt: now });
}

/** How the agent hears of the user's pick. */
export function voteMessage(design: Design): string {
  const option = design.options.find((each) => each.id === design.vote?.optionId)!;
  const note = design.vote?.note ? ` They said: ${design.vote.note}` : '';
  return `[Design] The user picked option ${option.id.toUpperCase()} ("${option.label}") of the mock-up "${design.title}" (${design.id}).${note} Go on from that option.`;
}

/** Where on a design the user's feedback is about: an option, a screen, a slide. */
export type FeedbackPlace = { readonly optionId?: string; readonly screenId?: string; readonly slideId?: string };

/** How the agent hears the user's feedback on a design, and where on it. */
export function feedbackMessage(design: Design, text: string, place: FeedbackPlace = {}): string {
  const option = design.options.find((each) => each.id === place.optionId);
  const screen = option?.screens.find((each) => each.id === place.screenId);
  const slideAt = design.slides.findIndex((each) => each.id === place.slideId);
  const where = [
    option ? `option ${option.id.toUpperCase()} ("${option.label}")` : undefined,
    screen ? `screen "${screen.title}"` : undefined,
    slideAt >= 0 ? `slide ${slideAt + 1} ("${design.slides[slideAt]!.title}")` : undefined,
  ].filter(Boolean);
  const on = where.length > 0 ? `, on ${where.join(', ')}` : '';
  return `[Design] Feedback on the ${design.kind === 'mockup' ? 'mock-up' : 'deck'} "${design.title}" (${design.id})${on}: ${text.trim()}\nDraw it again with the same id when you change it.`;
}

/** What `designs_list` tells an agent of a floor's designs. */
export function describeDesigns(designs: readonly Design[]): string {
  if (designs.length === 0) return 'Nobody drew a mock-up or a deck on this floor yet.';
  const lines = designs.map((design) => {
    const parts =
      design.kind === 'mockup'
        ? `${design.options.length} option${design.options.length === 1 ? '' : 's'} (${design.options
            .map(
              (option) =>
                `${option.id.toUpperCase()}: ${option.label}, ${option.screens.length} screen${option.screens.length === 1 ? '' : 's'}`,
            )
            .join('; ')})`
        : `${design.slides.length} slide${design.slides.length === 1 ? '' : 's'}`;
    const vote = design.vote ? `; the user picked ${design.vote.optionId.toUpperCase()}` : '';
    return `- ${design.id}: ${design.kind} "${design.title}" by ${design.by}, version ${design.version}; ${parts}${vote}`;
  });
  return `Mock-ups and decks on this floor:\n${lines.join('\n')}`;
}

/** What `design_read` tells an agent of one design: every page's HTML, to change it or build on it. */
export function describeDesign(design: Design): string {
  const head = `${design.kind} "${design.title}" (${design.id}) by ${design.by}, version ${design.version}`;
  if (design.kind === 'deck') {
    const slides = design.slides.map((slide, index) => {
      const link = slide.mockup
        ? `\nPoints to mock-up ${slide.mockup.designId}${slide.mockup.optionId ? ` option ${slide.mockup.optionId.toUpperCase()}` : ''}`
        : '';
      const notes = slide.notes ? `\nNotes: ${slide.notes}` : '';
      return `## Slide ${index + 1}: ${slide.title}${link}${notes}\n${slide.html}`;
    });
    return [head, ...slides].join('\n\n');
  }
  const vote = design.vote ? `\nThe user picked option ${design.vote.optionId.toUpperCase()}.` : '';
  const options = design.options.map((option) => {
    const screens = option.screens.map((screen) => `### Screen ${screen.id.slice(1)}: ${screen.title}\n${screen.html}`);
    return [
      `## Option ${option.id.toUpperCase()}: ${option.label}${option.summary ? ` — ${option.summary}` : ''}`,
      ...screens,
    ].join('\n\n');
  });
  return [`${head}${vote}`, ...options].join('\n\n');
}
