import {
  addDesign,
  DEFAULT_DOCK,
  type DockState,
  designIdsOn,
  dockWidth,
  MAX_DESIGN_TABS,
  MAX_PEOPLE_TABS,
  MAX_STORED_DESIGN_TABS,
  MIN_DOCK_WIDTH,
  namesFit,
  readDock,
  withApp,
  withDesign,
  withoutDesign,
  withoutPerson,
  withPerson,
} from './DockState';

describe('DockState', () => {
  it.each([
    ['nothing kept', null, DEFAULT_DOCK],
    ['something that is not JSON', '{', DEFAULT_DOCK],
    ['something that is not an object', '3', DEFAULT_DOCK],
    [
      'an open browser pane',
      '{"open":true,"pane":"browser","width":600}',
      { open: true, pane: 'browser', width: 600, people: [], designs: [] },
    ],
    [
      'the designs open, without repeats, and which is shown',
      '{"pane":"designs","designs":["d-1","d-1",7,"d-2"],"design":"d-1"}',
      { ...DEFAULT_DOCK, pane: 'designs', designs: ['d-1', 'd-2'], design: 'd-1' },
    ],
    [
      'a shown design whose tab is not open',
      '{"designs":["d-1"],"design":"d-9"}',
      { ...DEFAULT_DOCK, designs: ['d-1'] },
    ],
    [
      'the people open, without repeats or anything that is not an id, and who is shown',
      '{"pane":"people","people":["staff-1",3,"staff-2","staff-1"],"person":"staff-2"}',
      { ...DEFAULT_DOCK, pane: 'people', people: ['staff-1', 'staff-2'], person: 'staff-2' },
    ],
    [
      'a shown person whose tab is not open',
      '{"people":["staff-1"],"person":"staff-9"}',
      { ...DEFAULT_DOCK, people: ['staff-1'] },
    ],
    ['people that are not a list', '{"people":"staff-1"}', DEFAULT_DOCK],
    [
      'the app shown in the Apps pane',
      '{"pane":"apps","app":"app-1"}',
      { ...DEFAULT_DOCK, pane: 'apps', app: 'app-1' },
    ],
    ['an app that is not an id', '{"app":7}', DEFAULT_DOCK],
    [
      'an unknown pane and a narrow width',
      '{"pane":"radio","width":10}',
      { ...DEFAULT_DOCK, width: MIN_DOCK_WIDTH },
    ],
    [
      'a width that is not a number',
      '{"open":true,"width":"wide"}',
      { ...DEFAULT_DOCK, open: true },
    ],
  ])('reads %s', (_name, kept, dock) => {
    // Act
    const read = readDock(kept);

    // Assert
    expect(read).toEqual(dock);
  });

  it('reads the dock back as it was kept', () => {
    // Arrange
    const dock: DockState = {
      open: true,
      pane: 'designs',
      width: 500,
      people: ['staff-1'],
      person: 'staff-1',
      designs: ['design-1', 'design-2'],
      design: 'design-1',
    };

    // Act
    const read = readDock(JSON.stringify(dock));

    // Assert
    expect(read).toEqual(dock);
  });

  it.each([
    [100, 1600, MIN_DOCK_WIDTH],
    [500.4, 1600, 500],
    [1500, 1600, 1600 - MIN_DOCK_WIDTH],
  ])('keeps a width of %d within a window of %d', (width, windowWidth, kept) => {
    // Act
    const fitted = dockWidth(width, windowWidth);

    // Assert
    expect(fitted).toBe(kept);
  });

  it.each([
    [500, 0, false],
    [0, 0, false],
    [500, 501, false],
    [500, 500, true],
    [500, 320, true],
  ])(
    'with %dpx for the sections that need %dpx when named, names them: %s',
    (available, needed, named) => {
      // Act
      const fits = namesFit(available, needed);

      // Assert
      expect(fits).toBe(named);
    },
  );

  it('opens the Apps pane on an app', () => {
    // Act
    const opened = withApp({ ...DEFAULT_DOCK, pane: 'chat', app: 'app-1' }, 'app-2');

    // Assert
    expect(opened).toEqual({ ...DEFAULT_DOCK, open: true, pane: 'apps', app: 'app-2' });
  });

  describe('people tabs', () => {
    it('opens the People pane on a new tab for a person, or on theirs when it is open', () => {
      // Arrange
      const dock: DockState = {
        ...DEFAULT_DOCK,
        people: ['staff-1', 'staff-2'],
        person: 'staff-2',
      };

      // Act
      const added = withPerson(DEFAULT_DOCK, 'staff-1');
      const again = withPerson(dock, 'staff-1');

      // Assert
      expect([added, again]).toEqual([
        { ...DEFAULT_DOCK, open: true, pane: 'people', people: ['staff-1'], person: 'staff-1' },
        {
          ...DEFAULT_DOCK,
          open: true,
          pane: 'people',
          people: ['staff-1', 'staff-2'],
          person: 'staff-1',
        },
      ]);
    });

    it('closes the tab opened first when one more would be too many', () => {
      // Arrange
      const people = Array.from({ length: MAX_PEOPLE_TABS }, (_, at) => `staff-${at}`);

      // Act
      const opened = withPerson({ ...DEFAULT_DOCK, people }, 'staff-new');

      // Assert
      expect(opened.people).toEqual([...people.slice(1), 'staff-new']);
    });

    it.each([
      [
        'the shown tab, showing the next one',
        ['a', 'b', 'c'],
        'b',
        'b',
        { people: ['a', 'c'], person: 'c' },
      ],
      [
        'the last shown tab, showing the one before it',
        ['a', 'b'],
        'b',
        'b',
        { people: ['a'], person: 'a' },
      ],
      ['the only tab', ['a'], 'a', 'a', { people: [] }],
      [
        'a tab not shown, keeping the shown one',
        ['a', 'b'],
        'a',
        'b',
        { people: ['a'], person: 'a' },
      ],
      ['a tab with none shown', ['a', 'b'], undefined, 'a', { people: ['b'] }],
    ])('closes %s', (_name, people, person, closed, expected) => {
      // Arrange
      const dock: DockState = { ...DEFAULT_DOCK, people, ...(person ? { person } : {}) };

      // Act
      const left = withoutPerson(dock, closed);

      // Assert
      expect(left).toEqual({ ...DEFAULT_DOCK, ...expected });
    });
  });

  describe('design tabs', () => {
    it('adds an agent’s design as a tab without opening a pane or changing the tabs shown', () => {
      // Arrange
      const dock: DockState = { ...DEFAULT_DOCK, designs: ['a', 'd'], design: 'a', deck: 'd' };

      // Act
      const added = [
        addDesign(dock, 'b', ['a', 'b']),
        addDesign(dock, 'a', ['a']),
        addDesign(DEFAULT_DOCK, 'a', ['a']),
      ];

      // Assert
      expect(added).toEqual([
        { ...DEFAULT_DOCK, designs: ['a', 'd', 'b'], design: 'a', deck: 'd' },
        dock,
        { ...DEFAULT_DOCK, designs: ['a'] },
      ]);
    });

    it('trims only the oldest tab of the same floor when one more would be too many', () => {
      // Arrange
      const floor2 = Array.from({ length: MAX_DESIGN_TABS }, (_, at) => `two-${at}`);
      const dock: DockState = { ...DEFAULT_DOCK, designs: ['one-0', ...floor2] };

      // Act
      const added = addDesign(dock, 'two-new', [...floor2, 'two-new']);
      const other = addDesign(dock, 'one-1', ['one-0', 'one-1']);

      // Assert
      expect(added.designs).toEqual(['one-0', ...floor2.slice(1), 'two-new']);
      expect(other.designs).toEqual([...dock.designs, 'one-1']);
    });

    it('keeps the tabs of other floors when a manual open fills its own floor', () => {
      // Arrange
      const floor = (name: string) =>
        Array.from({ length: MAX_DESIGN_TABS }, (_, at) => `${name}-${at}`);
      const [one, two, three] = [floor('one'), floor('two'), floor('three')];
      const dock: DockState = { ...DEFAULT_DOCK, designs: [...one, ...two, ...three] };
      const designs = [...one, ...two, ...three, 'two-new'].map((id) => ({
        id,
        floorId: id.split('-')[0] as string,
      }));

      // Act
      const opened = withDesign(dock, 'two-new', 'mockup', designIdsOn(designs, 'two'));

      // Assert
      expect(opened.designs).toEqual([...one, ...two.slice(1), ...three, 'two-new']);
    });

    it('reads back the design tabs of every floor, up to the most it keeps', () => {
      // Arrange
      const designs = Array.from({ length: MAX_STORED_DESIGN_TABS + 1 }, (_, at) => `d-${at}`);

      // Act
      const read = readDock(JSON.stringify({ ...DEFAULT_DOCK, designs }));

      // Assert
      expect(read.designs).toEqual(designs.slice(1));
    });

    it('opens the Designs pane on a mock-up, closing the tab opened first when one more would be too many', () => {
      // Arrange
      const designs = Array.from({ length: MAX_DESIGN_TABS }, (_, at) => `design-${at}`);

      // Act
      const opened = withDesign(
        { ...DEFAULT_DOCK, designs, design: 'design-0', deck: 'design-1' },
        'new',
        'mockup',
        [...designs, 'new'],
      );

      // Assert
      expect(opened).toEqual({
        ...DEFAULT_DOCK,
        open: true,
        pane: 'designs',
        designs: [...designs.slice(1), 'new'],
        design: 'new',
        deck: 'design-1',
      });
    });

    it('opens the Presentations pane on a deck, keeping the mock-up shown in Designs', () => {
      // Act
      const opened = withDesign({ ...DEFAULT_DOCK, designs: ['a'], design: 'a' }, 'd', 'deck', [
        'a',
        'd',
      ]);

      // Assert
      expect(opened).toEqual({
        ...DEFAULT_DOCK,
        open: true,
        pane: 'presentations',
        designs: ['a', 'd'],
        design: 'a',
        deck: 'd',
      });
    });

    it('reads which deck the Presentations pane shows, when it is still open', () => {
      // Arrange
      const kept = (deck: string) =>
        JSON.stringify({ ...DEFAULT_DOCK, pane: 'presentations', designs: ['d'], deck });

      // Act
      const read = [readDock(kept('d')), readDock(kept('gone'))];

      // Assert
      expect(read).toEqual([
        { ...DEFAULT_DOCK, pane: 'presentations', designs: ['d'], deck: 'd' },
        { ...DEFAULT_DOCK, pane: 'presentations', designs: ['d'] },
      ]);
    });

    it.each([
      [
        'the shown tab, showing the next one',
        ['a', 'b', 'c'],
        'b',
        'b',
        { designs: ['a', 'c'], design: 'c' },
      ],
      [
        'the last shown tab, showing the one before it',
        ['a', 'b'],
        'b',
        'b',
        { designs: ['a'], design: 'a' },
      ],
      ['the only tab', ['a'], 'a', 'a', { designs: [] }],
      [
        'a tab not shown, keeping the shown one',
        ['a', 'b'],
        'a',
        'b',
        { designs: ['a'], design: 'a' },
      ],
    ])('closes %s', (_name, designs, design, closed, expected) => {
      // Act
      const left = withoutDesign({ ...DEFAULT_DOCK, designs, design }, closed, designs);

      // Assert
      expect(left).toEqual({ ...DEFAULT_DOCK, ...expected });
    });

    it('closes the shown deck, showing the next deck and leaving the mock-up shown', () => {
      // Act
      const left = withoutDesign(
        { ...DEFAULT_DOCK, designs: ['d1', 'm', 'd2'], design: 'm', deck: 'd1' },
        'd1',
        ['d1', 'd2'],
      );

      // Assert
      expect(left).toEqual({ ...DEFAULT_DOCK, designs: ['m', 'd2'], design: 'm', deck: 'd2' });
    });
  });
});
