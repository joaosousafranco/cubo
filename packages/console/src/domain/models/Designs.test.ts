import { PageDocument } from '@cubo/contract/kernel/PageDocument';
import { aDeck, aMockup, aSnapshot } from '../../../test/fixtures';
import { Designs } from './Designs';

const designs = new Designs(new PageDocument());

describe('Designs', () => {
  it('finds a floor’s designs, a task’s, and one by id', () => {
    // Arrange
    const snapshot = aSnapshot({
      designs: [aMockup(), aDeck({ floorId: 'floor-2', taskId: 'task-2' })],
    });

    // Act
    const found = {
      floor: designs.designsOn(snapshot, 'floor-1').map((design) => design.id),
      task: designs.designsOfTask(snapshot, 'task-2').map((design) => design.id),
      one: designs.designById(snapshot, 'deck-1')?.title,
      gone: designs.designById(snapshot, undefined),
    };

    // Assert
    expect(found).toEqual({ floor: ['design-1'], task: ['deck-1'], one: 'Plan', gone: undefined });
  });

  it('reads the pages by key, and nothing from an answer that is not pages', () => {
    // Act
    const pages = designs.readPages([{ key: designs.pageKey('b', 's2'), html: '<p>Pay</p>' }]);

    // Assert
    expect({ pages: [...(pages ?? [])], wrong: designs.readPages({ key: 'a' }) }).toEqual({
      pages: [['b/s2', '<p>Pay</p>']],
      wrong: undefined,
    });
  });

  it('shows the option asked for, else the one the user picked, else the first', () => {
    // Arrange
    const picked = aMockup({ vote: { optionId: 'b', at: '' } });

    // Act
    const shown = [
      designs.shownOption(picked, { optionId: 'a' }),
      designs.shownOption(picked, { optionId: 'gone' }),
      designs.shownOption(aMockup(), {}),
    ].map((option) => option?.id);

    // Assert
    expect(shown).toEqual(['a', 'b', 'a']);
  });

  it('reads the file a deck exported to, and nothing else', () => {
    // Act
    const read = [
      designs.readDesignFile({
        fileName: 'plan.pdf',
        mimeType: 'application/pdf',
        data: 'JVBERg==',
      }),
      designs.readDesignFile({ fileName: '', mimeType: 'application/pdf', data: '' }),
      designs.readDesignFile(null),
    ];

    // Assert
    expect(read).toEqual([
      { fileName: 'plan.pdf', mimeType: 'application/pdf', data: 'JVBERg==' },
      undefined,
      undefined,
    ]);
  });

  it('exports in Portuguese for a user who reads the office in it, else in English', () => {
    // Act
    const languages = ['pt', 'pt-PT', 'en', 'fr'].map((value) => designs.exportLanguage(value));

    // Assert
    expect(languages).toEqual(['pt', 'pt', 'en', 'en']);
  });

  it('shows a mock-up’s screen with its links to other screens working', () => {
    // Act
    const page = designs.mockupDocument('<p>Cart</p>');

    // Assert
    expect({
      policy: page.indexOf('Content-Security-Policy') < page.indexOf('<p>Cart</p>'),
      links: page.endsWith("'*');},true);</script>"),
    }).toEqual({ policy: true, links: true });
  });

  it('reads the screen a page asks for, and nothing else', () => {
    // Act
    const asked = [
      designs.readScreenRequest({ type: 'cubo:screen', screen: ' Pay ' }),
      designs.readScreenRequest({ type: 'cubo:screen', screen: ' ' }),
      designs.readScreenRequest({ type: 'cubo:run', screen: 'Pay' }),
    ];

    // Assert
    expect(asked).toEqual(['Pay', undefined, undefined]);
  });

  it('finds the screen a link names by its id, its number or its title', () => {
    // Arrange
    const screens = [
      { id: 's1', title: 'Cart' },
      { id: 's2', title: ' Pay ' },
    ];

    // Act
    const found = ['S2', '1', 'pay', '3', '0', 'Gone'].map(
      (to) => designs.linkedScreen(screens, to)?.id,
    );

    // Assert
    expect(found).toEqual(['s2', 's1', 's2', undefined, undefined, undefined]);
  });
});
