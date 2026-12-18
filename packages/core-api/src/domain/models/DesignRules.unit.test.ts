import {
  MAX_DESIGN_TEXT,
  MAX_OPTIONS,
  MAX_PAGE,
  MAX_SCREENS,
  MAX_SLIDES,
} from '@cubo/contract/kernel/Designs';
import { aDesign } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { TEST_NOW } from '../../../test/TestSystem';
import { InvalidDesignFailure } from './InvalidDesignFailure';

const models = new TestModels();

const PAGE = { title: 'Cart', html: '<p>Cart</p>' };
const LONG = 'x'.repeat(MAX_DESIGN_TEXT + 1);
const DECK = aDesign({
  id: 'deck-1',
  kind: 'deck',
  title: 'Plan',
  options: [],
  slides: [
    {
      id: 'slide-1',
      title: 'Why',
      html: '<h1>Why</h1>',
      notes: 'Say why.',
      mockup: { designId: 'design-1', optionId: 'b' },
    },
    { id: 'slide-2', title: 'How', html: '<h1>How</h1>', mockup: { designId: 'design-1' } },
    { id: 'slide-3', title: 'When', html: '<h1>When</h1>' },
  ],
});

const message = (result: { 1?: { message?: string } | undefined }) => result[1]?.message;

describe('DesignRules', () => {
  describe('mockupOptions', () => {
    it('letters the options and numbers each one’s screens', () => {
      // Act
      const [options] = models.designRules.mockupOptions({
        title: 'Checkout',
        options: [
          { screens: [{ title: ' ', html: '<p>1</p>' }] },
          {
            label: ' Steps ',
            summary: ' A step per page. ',
            screens: [PAGE, { title: 'Pay', html: '<p>Pay</p>' }],
          },
        ],
      });

      // Assert
      expect(options).toEqual([
        { id: 'a', label: 'A', screens: [{ id: 's1', title: 'Screen 1', html: '<p>1</p>' }] },
        {
          id: 'b',
          label: 'Steps',
          summary: 'A step per page.',
          screens: [
            { id: 's1', title: 'Cart', html: '<p>Cart</p>' },
            { id: 's2', title: 'Pay', html: '<p>Pay</p>' },
          ],
        },
      ]);
    });

    it.each([
      ['no option', [], 'A mock-up needs at least one option.'],
      [
        'too many options',
        Array.from({ length: MAX_OPTIONS + 1 }, () => ({ screens: [PAGE] })),
        `A mock-up offers at most ${MAX_OPTIONS} options.`,
      ],
      ['an option without a screen', [{ screens: [] }], 'Option A needs a screen.'],
      [
        'too many screens',
        [{ screens: Array.from({ length: MAX_SCREENS + 1 }, () => PAGE) }],
        `An option has at most ${MAX_SCREENS} screens.`,
      ],
      [
        'a screen without HTML',
        [{ screens: [{ title: 'Cart', html: ' ' }] }],
        'Every screen needs its HTML.',
      ],
      [
        'a screen too long',
        [{ screens: [{ title: 'Cart', html: 'x'.repeat(MAX_PAGE + 1) }] }],
        `A screen is at most ${MAX_PAGE} characters of HTML.`,
      ],
      [
        'a screen title too long',
        [{ screens: [{ title: LONG, html: '<p/>' }] }],
        "A screen's title is too long.",
      ],
      [
        'a label too long',
        [{ label: LONG, screens: [PAGE] }],
        "Option A's label or summary is too long.",
      ],
      [
        'a summary too long',
        [{ summary: LONG, screens: [PAGE] }],
        "Option A's label or summary is too long.",
      ],
    ])('refuses %s', (_, options, why) => {
      // Act
      const result = models.designRules.mockupOptions({ title: 'Checkout', options });

      // Assert
      expect(message(result)).toBe(why);
    });
  });

  describe('deckSlides', () => {
    it('numbers the slides, keeps their notes, and points each link at an option and screen the mock-up has', () => {
      // Act
      const [slides] = models.designRules.deckSlides(
        {
          title: 'Plan',
          slides: [
            {
              ...PAGE,
              title: '',
              notes: ' Say it. ',
              mockup: { designId: 'design-1', option: 2, screen: 2 },
            },
            { ...PAGE, notes: ' ', mockup: { designId: 'design-1', screen: 1 } },
            { ...PAGE, mockup: { designId: 'design-1', option: 9, screen: 9 } },
            PAGE,
          ],
        },
        [aDesign(), DECK],
      );

      // Assert
      expect(slides).toEqual([
        {
          id: 'slide-1',
          title: 'Slide 1',
          html: PAGE.html,
          notes: 'Say it.',
          mockup: { designId: 'design-1', optionId: 'b', screenId: 's2' },
        },
        {
          id: 'slide-2',
          title: 'Cart',
          html: PAGE.html,
          mockup: { designId: 'design-1', screenId: 's1' },
        },
        { id: 'slide-3', title: 'Cart', html: PAGE.html, mockup: { designId: 'design-1' } },
        { id: 'slide-4', title: 'Cart', html: PAGE.html },
      ]);
    });

    it.each([
      ['no slide', [], 'A deck needs at least one slide.'],
      [
        'too many slides',
        Array.from({ length: MAX_SLIDES + 1 }, () => PAGE),
        `A deck has at most ${MAX_SLIDES} slides.`,
      ],
      ['a slide without HTML', [{ title: 'Why', html: '' }], 'Every slide needs its HTML.'],
      ['notes too long', [{ ...PAGE, notes: LONG }], "Slide 1's notes are too long."],
      [
        'a link to no mock-up',
        [{ ...PAGE, mockup: { designId: 'gone' } }],
        'No mock-up gone on this floor to point to.',
      ],
      [
        'a link to a deck',
        [{ ...PAGE, mockup: { designId: 'deck-1' } }],
        'No mock-up deck-1 on this floor to point to.',
      ],
    ])('refuses %s', (_, slides, why) => {
      // Act
      const result = models.designRules.deckSlides({ title: 'Plan', slides }, [aDesign(), DECK]);

      // Assert
      expect(message(result)).toBe(why);
    });
  });

  describe('drawDesign', () => {
    const input = {
      id: 'design-1',
      floorId: 'floor-1',
      kind: 'mockup' as const,
      taskId: 'task-2',
      by: 'Ana',
      now: 'later',
    };

    it('draws a design anew, and again over an earlier one, owned by the task that drew it last', () => {
      // Act
      const [first] = models.designRules.drawDesign({ ...input, title: ' Checkout ' });
      const [again] = models.designRules.drawDesign(
        { ...input, title: 'Checkout', options: aDesign().options },
        aDesign({ vote: { optionId: 'a', at: TEST_NOW } }),
      );

      // Assert
      const { now: _now, ...kept } = input;
      expect({ first, again, vote: again?.vote }).toEqual({
        first: {
          ...kept,
          title: 'Checkout',
          options: [],
          slides: [],
          version: 1,
          createdAt: 'later',
          updatedAt: 'later',
        },
        again: expect.objectContaining({
          taskId: 'task-2',
          version: 2,
          createdAt: TEST_NOW,
          updatedAt: 'later',
        }),
        vote: undefined,
      });
    });

    it.each([
      ['no title', { title: ' ' }, undefined, 'It needs a title.'],
      ['a title too long', { title: LONG }, undefined, 'Its title is too long.'],
      [
        'a deck drawn over a mock-up',
        { title: 'Plan', kind: 'deck' as const },
        aDesign(),
        'design-1 is a mockup, not a deck.',
      ],
    ])('refuses %s', (_, changes, earlier, why) => {
      // Act
      const result = models.designRules.drawDesign({ ...input, ...changes }, earlier);

      // Assert
      expect(message(result)).toBe(why);
    });
  });

  describe('votes and feedback', () => {
    it('keeps the user’s pick and what they said, and tells it to the agent', () => {
      // Act
      const [voted] = models.designRules.voteOn(aDesign(), 'b', ' Fewer steps. ', 'later');
      const [plain] = models.designRules.voteOn(aDesign(), 'a', ' ', 'later');

      // Assert
      expect({
        vote: voted?.vote,
        plain: plain?.vote,
        said: models.designRules.voteMessage(voted!),
        bare: models.designRules.voteMessage(plain!),
      }).toEqual({
        vote: { optionId: 'b', at: 'later', note: 'Fewer steps.' },
        plain: { optionId: 'a', at: 'later' },
        said: '[Design] The user picked option B ("Steps") of the mock-up "Checkout" (design-1). They said: Fewer steps. Go on from that option.',
        bare: '[Design] The user picked option A ("One page") of the mock-up "Checkout" (design-1). Go on from that option.',
      });
    });

    it('refuses a vote on a deck or for an option the mock-up does not have', () => {
      // Act
      const failures = [
        models.designRules.voteOn(DECK, 'a', undefined, 'later'),
        models.designRules.voteOn(aDesign(), 'z', undefined, 'later'),
      ].map(([, failure]) => failure);

      // Assert
      expect(failures).toEqual([
        new InvalidDesignFailure('Only a mock-up has options to pick.'),
        new InvalidDesignFailure('Checkout has no option z.'),
      ]);
    });

    it('tells the agent the user’s feedback and where on the design it is', () => {
      // Act
      const said = [
        models.designRules.feedbackMessage(aDesign(), ' Bigger buttons. ', {
          optionId: 'b',
          screenId: 's2',
        }),
        models.designRules.feedbackMessage(aDesign(), 'Calmer.', {
          optionId: 'a',
          screenId: 'gone',
        }),
        models.designRules.feedbackMessage(DECK, 'Shorter.', { slideId: 'slide-2' }),
        models.designRules.feedbackMessage(DECK, 'Shorter.'),
      ];

      // Assert
      const again = '\nDraw it again with the same id when you change it.';
      expect(said).toEqual([
        `[Design] Feedback on the mock-up "Checkout" (design-1), on option B ("Steps"), screen "Pay": Bigger buttons.${again}`,
        `[Design] Feedback on the mock-up "Checkout" (design-1), on option A ("One page"): Calmer.${again}`,
        `[Design] Feedback on the deck "Plan" (deck-1), on slide 2 ("How"): Shorter.${again}`,
        `[Design] Feedback on the deck "Plan" (deck-1): Shorter.${again}`,
      ]);
    });
  });

  describe('what agents and the pane read', () => {
    it('lists the floor’s designs for an agent', () => {
      // Act
      const listed = [
        models.designRules.describeDesigns([]),
        models.designRules.describeDesigns([
          aDesign({ vote: { optionId: 'b', at: TEST_NOW } }),
          aDesign({ id: 'one', options: [aDesign().options[0]!] }),
          DECK,
          { ...DECK, id: 'deck-2', slides: [DECK.slides[2]!] },
        ]),
      ];

      // Assert
      expect(listed).toEqual([
        'Nobody drew a mock-up or a deck on this floor yet.',
        [
          'Mock-ups and decks on this floor:',
          '- design-1: mockup "Checkout" by Rita, version 1; 2 options (A: One page, 1 screen; B: Steps, 2 screens); the user picked B',
          '- one: mockup "Checkout" by Rita, version 1; 1 option (A: One page, 1 screen)',
          '- deck-1: deck "Plan" by Rita, version 1; 3 slides',
          '- deck-2: deck "Plan" by Rita, version 1; 1 slide',
        ].join('\n'),
      ]);
    });

    it('reads a deck with its links and notes, and a mock-up with its pick, for an agent', () => {
      // Act
      const deck = models.designRules.describeDesign(DECK);
      const mockup = models.designRules.describeDesign(
        aDesign({ vote: { optionId: 'a', at: TEST_NOW } }),
      );
      const unpicked = models.designRules.describeDesign(
        aDesign({ options: [aDesign().options[0]!] }),
      );

      // Assert
      expect({ deck, mockup, unpicked }).toEqual({
        deck: [
          'deck "Plan" (deck-1) by Rita, version 1',
          '## Slide 1: Why\nPoints to mock-up design-1 option B\nNotes: Say why.\n<h1>Why</h1>',
          '## Slide 2: How\nPoints to mock-up design-1\n<h1>How</h1>',
          '## Slide 3: When\n<h1>When</h1>',
        ].join('\n\n'),
        mockup: [
          'mockup "Checkout" (design-1) by Rita, version 1\nThe user picked option A.',
          '## Option A: One page\n\n### Screen 1: Cart\n<p>Cart</p>',
          '## Option B: Steps — A step per page.\n\n### Screen 1: Cart\n<p>Cart B</p>\n\n### Screen 2: Pay\n<p>Pay B</p>',
        ].join('\n\n'),
        unpicked:
          'mockup "Checkout" (design-1) by Rita, version 1\n\n## Option A: One page\n\n### Screen 1: Cart\n<p>Cart</p>',
      });
    });

    it('gives the pane a design without its pages, and the pages by their key', () => {
      // Act
      const view = models.designRules.withoutPages(DECK);
      const pages = [
        ...models.designRules.pagesOf(aDesign()),
        ...models.designRules.pagesOf(DECK),
      ].map((page) => page.key);

      // Assert
      expect({ slide: view.slides[0], pages, letter: models.designRules.optionLetter(2) }).toEqual({
        slide: {
          id: 'slide-1',
          title: 'Why',
          notes: 'Say why.',
          mockup: { designId: 'design-1', optionId: 'b' },
        },
        pages: ['a/s1', 'b/s1', 'b/s2', 'slide-1', 'slide-2', 'slide-3'],
        letter: 'C',
      });
    });
  });
});
