import { aDesign, aFloor, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { DesignTools } from './DesignTools';

const models = new TestModels();

const SCREEN = { title: 'Cart', html: '<button onclick="pay()">Pay</button>' };

async function setup() {
  const built = testOffice({
    floors: [aFloor(), aFloor({ id: 'floor-2', name: 'Other', path: '/work/other' })],
    tasks: [aTask(), aTask({ id: 'task-2', floorId: 'floor-2' })],
    designs: [aDesign()],
  });
  await built.journal.load();
  await built.designs.load();
  const [mockup, deck, list, read] = new DesignTools(
    built.designs,
    built.journal,
    models.designRules,
    models.stillScreens,
  ).tools();
  return { built, mockup: mockup!, deck: deck!, list: list!, read: read! };
}

describe('DesignTools', () => {
  it('draws a mock-up, asking for a vote when it offers options, and a deck', async () => {
    // Arrange
    const { mockup, deck } = await setup();

    // Act
    const replies = [
      await mockup.call({ taskId: 'task-1' }, { title: 'Home', options: [{ screens: [SCREEN] }] }),
      await mockup.call(
        { taskId: 'task-1' },
        {
          designId: 'design-1',
          title: 'Checkout',
          options: [{ screens: [SCREEN] }, { label: 'Steps', screens: [SCREEN] }],
        },
      ),
      await deck.call(
        { taskId: 'task-1' },
        {
          title: 'Plan',
          slides: [
            { title: 'Why', html: '<h1>Why</h1>', mockup: { designId: 'design-1', option: 2 } },
          ],
        },
      ),
    ];

    // Assert
    const again = (id: string) => `Draw it again with designId "${id}" to change it.`;
    expect(replies.map((reply) => reply.text)).toEqual([
      `Mock-up "Home" drawn as drawing-1, version 1. The user sees it in the side pane under your name. ${again('drawing-1')}`,
      `Mock-up "Checkout" drawn as design-1, version 2. The user sees it in the side pane under your name. ${again('design-1')} The user can vote for one option; wait for their pick.`,
      `Deck "Plan" drawn as drawing-2, version 1. The user sees it in the side pane under your name. ${again('drawing-2')}`,
    ]);
  });

  it('asks for the screens of a mock-up that are still pictures to be drawn again, working', async () => {
    // Arrange
    const { mockup } = await setup();
    const picture = { title: 'List', html: '<div class="item hover">Buy milk</div>' };

    // Act
    const reply = await mockup.call(
      { taskId: 'task-1' },
      {
        title: 'Todos',
        options: [{ screens: [SCREEN, picture] }, { screens: [{ ...picture, title: 'Board' }] }],
      },
    );

    // Assert
    expect(reply.text).toContain(
      "These screens are still pictures, with no script, handler or screen link, so nothing answers the user's clicks: " +
        'A "List", B "Board". Draw it again with designId "drawing-1" with them working',
    );
  });

  it('refuses what it cannot draw, saying why, or that the office could not keep it', async () => {
    // Arrange
    const { built, mockup, deck } = await setup();

    // Act
    const invalid = await mockup.call({ taskId: 'task-1' }, { title: 'Home', options: [] });
    const badDeck = await deck.call({ taskId: 'task-1' }, { title: 'Plan', slides: [] });
    built.designRecords.failOn('save', new StorageFailure('Disk full.'));
    const unsaved = await mockup.call(
      { taskId: 'task-1' },
      { title: 'Home', options: [{ screens: [SCREEN] }] },
    );

    // Assert
    expect([invalid, badDeck, unsaved]).toEqual([
      { text: 'Not drawn: A mock-up needs at least one option.', isError: true },
      { text: 'Not drawn: A deck needs at least one slide.', isError: true },
      { text: 'Not drawn: the office could not keep it.', isError: true },
    ]);
  });

  it('lists the floor’s designs and reads one of them, not another floor’s', async () => {
    // Arrange
    const { list, read } = await setup();

    // Act
    const replies = [
      await list.call({ taskId: 'task-1' }, {}),
      await list.call({ taskId: 'task-2' }, {}),
      await list.call({ taskId: 'gone' }, {}),
      await read.call({ taskId: 'task-1' }, { designId: 'design-1' }),
      await read.call({ taskId: 'task-2' }, { designId: 'design-1' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: expect.stringContaining('- design-1: mockup "Checkout" by Rita'), isError: false },
      { text: 'Nobody drew a mock-up or a deck on this floor yet.', isError: false },
      { text: 'This task is gone.', isError: true },
      { text: expect.stringContaining('## Option B: Steps'), isError: false },
      { text: 'No design design-1 on this floor.', isError: true },
    ]);
  });
});
