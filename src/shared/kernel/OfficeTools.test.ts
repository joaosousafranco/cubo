import { chosenTools, officeToolsOf, testBrowserTabId } from './OfficeTools';

describe('officeToolsOf', () => {
  it('gives every type the floor’s terminal and browser, and the built-in QAs a test browser too', () => {
    // Act
    const tools = [
      officeToolsOf({ id: 'software-engineer', builtIn: true }),
      officeToolsOf({ id: 'automation-qa', builtIn: true }),
      officeToolsOf({ id: 'functional-qa', builtIn: true }),
      officeToolsOf({ id: 'automation-qa', builtIn: false }),
    ];

    // Assert
    expect(tools).toEqual([
      ['terminal', 'web'],
      ['browser', 'terminal', 'web'],
      ['browser', 'terminal', 'web'],
      ['terminal', 'web'],
    ]);
  });

  it('gives a type the tools it was given, even none', () => {
    // Act
    const tools = [
      officeToolsOf({ id: 'automation-qa', builtIn: true, tools: [] }),
      officeToolsOf({ id: 'x', builtIn: false, tools: ['browser'] }),
    ];

    // Assert
    expect(tools).toEqual([[], ['browser']]);
  });
});

describe('chosenTools', () => {
  it('keeps each tool once, in the usual order', () => {
    // Act
    const tools = chosenTools(['web', 'browser', 'web']);

    // Assert
    expect(tools).toEqual(['browser', 'web']);
  });
});

describe('testBrowserTabId', () => {
  it('names a task’s test browser pictures after the task', () => {
    // Act
    const name = testBrowserTabId('task-9');

    // Assert
    expect(name).toBe('task:task-9');
  });
});
