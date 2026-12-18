import type { DesignKind, DesignVote, MockupLink } from '@cubo/contract/kernel/Designs';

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
export type SlideLinkInput = {
  readonly designId: string;
  readonly option?: number;
  readonly screen?: number;
};

export type DeckInput = {
  readonly title: string;
  readonly slides: readonly (PageInput & {
    readonly notes?: string;
    readonly mockup?: SlideLinkInput;
  })[];
};
/** Where on a design the user's feedback is about: an option, a screen, a slide. */
export type FeedbackPlace = {
  readonly optionId?: string;
  readonly screenId?: string;
  readonly slideId?: string;
};
