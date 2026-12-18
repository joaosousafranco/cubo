import { aDeck, aDesign } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

const MOCKUP = aDesign();

const sections = (document: string) =>
  [...document.matchAll(/<section class="page (\w+)" id="([^"]+)" aria-label="([^"]*)"/g)].map(
    (match) => [match[1], match[2], match[3]],
  );

describe('DeckExport', () => {
  it('names the file after the deck’s title in plain letters', () => {
    // Act
    const names = [
      models.deckExport.exportFileName({ title: 'Plano de lançamento: Q1!' }, 'pptx'),
      models.deckExport.exportFileName({ title: '¿¡' }, 'pdf'),
      models.deckExport.exportFileName({ title: 'Plan' }, 'html'),
    ];

    // Assert
    expect(names).toEqual(['plano-de-lancamento-q1.pptx', 'deck.pdf', 'plan.html']);
  });

  it('carries the screens of the options the slides point to, once each', () => {
    // Act
    const screens = models.deckExport.linkedScreens(aDeck(), [MOCKUP]);

    // Assert
    expect(screens.map((screen) => [screen.anchor, screen.title])).toEqual([
      ['mockup-design-1-b-s1', 'Checkout · B · Cart'],
      ['mockup-design-1-b-s2', 'Checkout · B · Pay'],
      ['mockup-design-1-a-s1', 'Checkout · A · Cart'],
    ]);
  });

  it('points a link that names no option to the one the user picked', () => {
    // Arrange
    const voted = aDesign({ vote: { optionId: 'b', at: MOCKUP.createdAt } });
    const deck = aDeck({ slides: [aDeck().slides[1]!] });

    // Act
    const screens = models.deckExport.linkedScreens(deck, [voted]);

    // Assert
    expect(screens.map((screen) => screen.anchor)).toEqual([
      'mockup-design-1-b-s1',
      'mockup-design-1-b-s2',
    ]);
  });

  it('plays the slides as one page, linking each to its mock-up screen and back', () => {
    // Act
    const document = models.deckExport.deckDocument(aDeck(), [MOCKUP], 'en');

    // Assert
    expect({
      sections: sections(document),
      links: [...document.matchAll(/<a class="link( back)?" href="#([^"]+)">([^<]+)</g)].map(
        (match) => [match[2], match[3]],
      ),
      notes: document.includes('<aside class="notes">Say why.</aside>'),
      sandboxed: document.match(/sandbox="allow-scripts"/g)?.length,
      policy: document.includes('Content-Security-Policy'),
      colours: document.match(/-webkit-print-color-adjust:exact!important/g)?.length,
      title: document.includes('<title>Plan</title>'),
      language: document.includes('<html lang="en">'),
    }).toEqual({
      sections: [
        ['slide', 'slide-1', 'Checkout'],
        ['slide', 'slide-2', 'Rollout'],
        ['slide', 'slide-3', 'Risks &amp; &quot;gaps&quot;'],
        ['mockup', 'mockup-design-1-b-s1', 'Checkout · B · Cart'],
        ['mockup', 'mockup-design-1-b-s2', 'Checkout · B · Pay'],
        ['mockup', 'mockup-design-1-a-s1', 'Checkout · A · Cart'],
      ],
      links: [
        ['mockup-design-1-b-s2', 'Mock-up: Checkout · B · Pay'],
        ['mockup-design-1-a-s1', 'Mock-up: Checkout · A · Cart'],
        ['slide-1', 'Back to the slides'],
        ['slide-1', 'Back to the slides'],
        ['slide-2', 'Back to the slides'],
      ],
      notes: true,
      sandboxed: 6,
      policy: true,
      colours: 6,
      title: true,
      language: true,
    });
  });

  it('says its own words in Portuguese, and leaves out links to a mock-up that is gone', () => {
    // Act
    const document = models.deckExport.deckDocument(aDeck(), [], 'pt');

    // Assert
    expect({
      language: document.includes('<html lang="pt-PT">'),
      words: document.includes('aria-label="Diapositivo seguinte"'),
      links: document.includes('class="link'),
      screens: sections(document).length,
    }).toEqual({ language: true, words: true, links: false, screens: 3 });
  });

  it('goes back to the first slide from a screen no slide points to first, and skips a mock-up with no options', () => {
    // Arrange
    const empty = aDesign({ id: 'empty', options: [] });
    const deck = aDeck({
      slides: [{ id: 'slide-9', title: 'Empty', html: '', mockup: { designId: 'empty' } }],
    });

    // Act
    const document = models.deckExport.deckDocument(deck, [empty], 'en');

    // Assert
    expect(sections(document)).toEqual([['slide', 'slide-9', 'Empty']]);
  });
});
