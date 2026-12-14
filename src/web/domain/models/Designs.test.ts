import { aDeck, aMockup, aSnapshot } from '../../test/fixtures';
import {
  designById,
  designsOfTask,
  designsOn,
  exportLanguage,
  linkedScreen,
  mockupDocument,
  pageKey,
  readDesignFile,
  readPages,
  readScreenRequest,
  shownOption,
} from './Designs';

describe('Designs', () => {
  it('finds a floor’s designs, a task’s, and one by id', () => {
    // Arrange
    const snapshot = aSnapshot({
      designs: [aMockup(), aDeck({ floorId: 'floor-2', taskId: 'task-2' })],
    });

    // Act
    const found = {
      floor: designsOn(snapshot, 'floor-1').map((design) => design.id),
      task: designsOfTask(snapshot, 'task-2').map((design) => design.id),
      one: designById(snapshot, 'deck-1')?.title,
      gone: designById(snapshot, undefined),
    };

    // Assert
    expect(found).toEqual({ floor: ['design-1'], task: ['deck-1'], one: 'Plan', gone: undefined });
  });

  it('reads the pages by key, and nothing from an answer that is not pages', () => {
    // Act
    const pages = readPages([{ key: pageKey('b', 's2'), html: '<p>Pay</p>' }]);

    // Assert
    expect({ pages: [...(pages ?? [])], wrong: readPages({ key: 'a' }) }).toEqual({
      pages: [['b/s2', '<p>Pay</p>']],
      wrong: undefined,
    });
  });

  it('shows the option asked for, else the one the user picked, else the first', () => {
    // Arrange
    const picked = aMockup({ vote: { optionId: 'b', at: '' } });

    // Act
    const shown = [
      shownOption(picked, { optionId: 'a' }),
      shownOption(picked, { optionId: 'gone' }),
      shownOption(aMockup(), {}),
    ].map((option) => option?.id);

    // Assert
    expect(shown).toEqual(['a', 'b', 'a']);
  });

  it('reads the file a deck exported to, and nothing else', () => {
    // Act
    const read = [
      readDesignFile({ fileName: 'plan.pdf', mimeType: 'application/pdf', data: 'JVBERg==' }),
      readDesignFile({ fileName: '', mimeType: 'application/pdf', data: '' }),
      readDesignFile(null),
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
    const languages = ['pt', 'pt-PT', 'en', 'fr'].map(exportLanguage);

    // Assert
    expect(languages).toEqual(['pt', 'pt', 'en', 'en']);
  });

  it('shows a mock-up’s screen with its links to other screens working', () => {
    // Act
    const page = mockupDocument('<p>Cart</p>');

    // Assert
    expect({
      policy: page.indexOf('Content-Security-Policy') < page.indexOf('<p>Cart</p>'),
      links: page.endsWith("'*');},true);</script>"),
    }).toEqual({ policy: true, links: true });
  });

  it('reads the screen a page asks for, and nothing else', () => {
    // Act
    const asked = [
      readScreenRequest({ type: 'cubo:screen', screen: ' Pay ' }),
      readScreenRequest({ type: 'cubo:screen', screen: ' ' }),
      readScreenRequest({ type: 'cubo:run', screen: 'Pay' }),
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
    const found = ['S2', '1', 'pay', '3', '0', 'Gone'].map((to) => linkedScreen(screens, to)?.id);

    // Assert
    expect(found).toEqual(['s2', 's1', 's2', undefined, undefined, undefined]);
  });
});
