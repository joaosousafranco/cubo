import { OfficeTools } from './OfficeTools';

describe('OfficeTools', () => {
  const officeTools = new OfficeTools();

  describe('officeToolsOf', () => {
    it('gives every type the floor’s terminal and browser, and the built-in QAs a test browser too', () => {
      // Act
      const tools = [
        officeTools.officeToolsOf({ id: 'software-engineer', builtIn: true }),
        officeTools.officeToolsOf({ id: 'automation-qa', builtIn: true }),
        officeTools.officeToolsOf({ id: 'functional-qa', builtIn: true }),
        officeTools.officeToolsOf({ id: 'automation-qa', builtIn: false }),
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
        officeTools.officeToolsOf({ id: 'automation-qa', builtIn: true, tools: [] }),
        officeTools.officeToolsOf({ id: 'x', builtIn: false, tools: ['browser'] }),
      ];

      // Assert
      expect(tools).toEqual([[], ['browser']]);
    });
  });

  describe('chosenTools', () => {
    it('keeps each tool once, in the usual order', () => {
      // Act
      const tools = officeTools.chosenTools(['web', 'browser', 'web']);

      // Assert
      expect(tools).toEqual(['browser', 'web']);
    });
  });

  describe('testBrowserTabId', () => {
    it('names a task’s test browser pictures after the task', () => {
      // Act
      const name = officeTools.testBrowserTabId('task-9');

      // Assert
      expect(name).toBe('task:task-9');
    });
  });

  describe('taskOfTestBrowserTabId', () => {
    it('gives back the task a test browser’s name belongs to', () => {
      // Act
      const task = officeTools.taskOfTestBrowserTabId(officeTools.testBrowserTabId('task-9'));

      // Assert
      expect(task).toBe('task-9');
    });

    it.each(['web-1', 'task:', ''])('knows %j is not a test browser’s name', (tabId) => {
      // Act
      const task = officeTools.taskOfTestBrowserTabId(tabId);

      // Assert
      expect(task).toBeUndefined();
    });
  });
});
