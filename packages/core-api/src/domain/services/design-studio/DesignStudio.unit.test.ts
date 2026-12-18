import { Ok } from '@jsfsi-core/ts-crossplatform';

import { aDesign, aFloor, aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { DesignNotFoundFailure } from '../../models/DesignNotFoundFailure';
import { InvalidDesignFailure } from '../../models/InvalidDesignFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';

const SCREENS = [{ title: 'Cart', html: '<p>Cart</p>' }];

async function studio(designs = [aDesign()]) {
  const built = testOffice({
    floors: [aFloor(), aFloor({ id: 'floor-2', name: 'Other', path: '/work/other' })],
    tasks: [
      aTask({ status: 'idle' }),
      aTask({ id: 'task-2', staffId: undefined, status: 'idle' }),
      aTask({ id: 'task-3', floorId: 'floor-2' }),
      aTask({ id: 'done', status: 'closed' }),
    ],
    designs,
  });
  await built.journal.load();
  await built.designs.load();
  const send = vi.spyOn(built.tasksService, 'send').mockResolvedValue(Ok(undefined));
  return {
    built,
    send,
    events: () => built.events.events.filter((event) => event.type === 'office.changed').length,
  };
}

describe('DesignStudio', () => {
  describe('drawing', () => {
    it('draws a new mock-up as the task’s person, and draws it again as another task, asking for a new vote', async () => {
      // Arrange
      const { built, events } = await studio([]);

      // Act
      const [first] = await built.designs.drawMockup('task-1', {
        title: 'Checkout',
        options: [{ screens: SCREENS }],
      });
      const [again] = await built.designs.drawMockup('task-2', {
        designId: first!.id,
        title: 'Checkout',
        options: [{ screens: SCREENS }, { screens: SCREENS }],
      });

      // Assert
      expect({
        first: [first?.id, first?.by, first?.version],
        again: [again?.id, again?.by, again?.taskId, again?.version, again?.options.length],
        kept: (await built.designRecords.get('drawing-1'))[0]?.version,
        events: events(),
      }).toEqual({
        first: ['drawing-1', 'Rita', 1],
        again: ['drawing-1', 'software-engineer', 'task-2', 2, 2],
        kept: 2,
        events: 2,
      });
    });

    it('draws a deck whose slides point to the floor’s mock-ups', async () => {
      // Arrange
      const { built } = await studio();

      // Act
      const [deck] = await built.designs.drawDeck('task-1', {
        title: 'Plan',
        slides: [
          {
            title: 'Checkout',
            html: '<h1>Checkout</h1>',
            mockup: { designId: 'design-1', option: 2 },
          },
        ],
      });

      // Assert
      expect(deck?.slides[0]?.mockup).toEqual({ designId: 'design-1', optionId: 'b' });
    });

    it.each([
      [
        'a task that is gone',
        'gone',
        { title: 'X', options: [{ screens: SCREENS }] },
        new TaskNotFoundFailure('gone'),
      ],
      [
        'options it cannot keep',
        'task-1',
        { title: 'X', options: [] },
        new InvalidDesignFailure('A mock-up needs at least one option.'),
      ],
      [
        'a design of another floor',
        'task-3',
        { designId: 'design-1', title: 'X', options: [{ screens: SCREENS }] },
        new InvalidDesignFailure(
          'No design design-1 on this floor: leave the id out to draw a new one.',
        ),
      ],
      [
        'a design that is gone',
        'task-1',
        { designId: 'gone', title: 'X', options: [{ screens: SCREENS }] },
        new InvalidDesignFailure(
          'No design gone on this floor: leave the id out to draw a new one.',
        ),
      ],
      [
        'no title',
        'task-1',
        { title: ' ', options: [{ screens: SCREENS }] },
        new InvalidDesignFailure('It needs a title.'),
      ],
    ])('refuses to draw a mock-up for %s', async (_, taskId, input, failure) => {
      // Arrange
      const { built } = await studio();

      // Act
      const [, refused] = await built.designs.drawMockup(taskId, input);

      // Assert
      expect(refused).toEqual(failure);
    });

    it('refuses a deck for a task that is gone, slides it cannot keep, or over a mock-up', async () => {
      // Arrange
      const { built } = await studio();
      const slides = [{ title: 'Why', html: '<h1>Why</h1>' }];

      // Act
      const failures = [
        await built.designs.drawDeck('gone', { title: 'Plan', slides }),
        await built.designs.drawDeck('task-1', { title: 'Plan', slides: [] }),
        await built.designs.drawDeck('task-1', { designId: 'design-1', title: 'Plan', slides }),
      ].map(([, failure]) => failure);

      // Assert
      expect(failures).toEqual([
        new TaskNotFoundFailure('gone'),
        new InvalidDesignFailure('A deck needs at least one slide.'),
        new InvalidDesignFailure('design-1 is a mockup, not a deck.'),
      ]);
    });

    it('keeps nothing when the design cannot be saved', async () => {
      // Arrange
      const { built } = await studio([]);
      built.designRecords.failOn('save', new StorageFailure('Disk full.'));

      // Act
      const [, failure] = await built.designs.drawMockup('task-1', {
        title: 'X',
        options: [{ screens: SCREENS }],
      });

      // Assert
      expect({ failure, kept: built.designs.list() }).toEqual({
        failure: new StorageFailure('Disk full.'),
        kept: [],
      });
    });
  });

  describe('what the user sees', () => {
    it('lists the designs, the oldest first, of every floor or one, and finds one', async () => {
      // Arrange
      const { built } = await studio([
        aDesign({ id: 'new', createdAt: '2026-12-12T00:00:00.000Z' }),
        aDesign({ id: 'old', floorId: 'floor-2', createdAt: '2026-12-01T00:00:00.000Z' }),
      ]);

      // Act
      const all = built.designs.list().map((design) => design.id);
      const one = built.designs.list('floor-2').map((design) => design.id);

      // Assert
      expect({ all, one, gone: built.designs.get('gone')[1] }).toEqual({
        all: ['old', 'new'],
        one: ['old'],
        gone: new DesignNotFoundFailure('gone'),
      });
    });

    it('fails to load when the designs cannot be read', async () => {
      // Arrange
      const built = testOffice();
      built.designRecords.failOn('list', new StorageFailure('Unreadable.'));

      // Act
      const [, failure] = await built.designs.load();

      // Assert
      expect(failure).toEqual(new StorageFailure('Unreadable.'));
    });
  });

  describe('votes and feedback', () => {
    it('keeps the user’s pick and tells it to the task that drew it', async () => {
      // Arrange
      const { built, send } = await studio();

      // Act
      const [, failure] = await built.designs.vote('design-1', 'b', 'Fewer steps.');

      // Assert
      expect({
        failure,
        vote: built.designs.get('design-1')[0]?.vote,
        sent: send.mock.calls,
      }).toEqual({
        failure: undefined,
        vote: { optionId: 'b', at: expect.any(String), note: 'Fewer steps.' },
        sent: [['task-1', expect.stringContaining('The user picked option B ("Steps")')]],
      });
    });

    it('keeps a pick for a task that is over without telling it', async () => {
      // Arrange
      const { built, send } = await studio([aDesign({ taskId: 'done' })]);

      // Act
      await built.designs.vote('design-1', 'a');

      // Assert
      expect({
        vote: built.designs.get('design-1')[0]?.vote?.optionId,
        sent: send.mock.calls,
      }).toEqual({
        vote: 'a',
        sent: [],
      });
    });

    it('refuses a pick of a design that is gone or an option it lacks, and one that cannot be saved', async () => {
      // Arrange
      const { built } = await studio();

      // Act
      const gone = (await built.designs.vote('gone', 'a'))[1];
      const lacking = (await built.designs.vote('design-1', 'z'))[1];
      built.designRecords.failOn('save', new StorageFailure('Disk full.'));
      const unsaved = (await built.designs.vote('design-1', 'a'))[1];

      // Assert
      expect([gone, lacking, unsaved]).toEqual([
        new DesignNotFoundFailure('gone'),
        new InvalidDesignFailure('Checkout has no option z.'),
        new StorageFailure('Disk full.'),
      ]);
    });

    it('sends the user’s feedback, and where on the design it is, to the task that drew it', async () => {
      // Arrange
      const { built, send } = await studio();

      // Act
      await built.designs.feedback('design-1', 'Bigger buttons.', {
        optionId: 'b',
        screenId: 's2',
      });

      // Assert
      expect(send.mock.calls).toEqual([
        ['task-1', expect.stringContaining('on option B ("Steps"), screen "Pay": Bigger buttons.')],
      ]);
    });

    it('refuses feedback on a design that is gone, with nothing said, or whose task is over or gone', async () => {
      // Arrange
      const { built } = await studio([
        aDesign(),
        aDesign({ id: 'over', taskId: 'done' }),
        aDesign({ id: 'lost', taskId: 'gone' }),
      ]);

      // Act
      const failures = [
        await built.designs.feedback('gone', 'Hi.'),
        await built.designs.feedback('design-1', ' '),
        await built.designs.feedback('over', 'Hi.'),
        await built.designs.feedback('lost', 'Hi.'),
      ].map(([, failure]) => failure);

      // Assert
      const over = new InvalidDesignFailure(
        'The task that drew Checkout is over: start a new task to change it.',
      );
      expect(failures).toEqual([
        new DesignNotFoundFailure('gone'),
        new InvalidDesignFailure('Say what to change.'),
        over,
        over,
      ]);
    });
  });

  describe('removing', () => {
    it('lets a design go, and refuses one that is gone or cannot be removed', async () => {
      // Arrange
      const { built, events } = await studio([aDesign(), aDesign({ id: 'stuck' })]);

      // Act
      const removed = (await built.designs.remove('design-1'))[1];
      const gone = (await built.designs.remove('design-1'))[1];
      built.designRecords.failOn('remove', new StorageFailure('Locked.'));
      const stuck = (await built.designs.remove('stuck'))[1];

      // Assert
      expect({
        removed,
        gone,
        stuck,
        left: built.designs.list().map((design) => design.id),
        events: events(),
      }).toEqual({
        removed: undefined,
        gone: new DesignNotFoundFailure('design-1'),
        stuck: new StorageFailure('Locked.'),
        left: ['stuck'],
        events: 1,
      });
    });
  });
});
