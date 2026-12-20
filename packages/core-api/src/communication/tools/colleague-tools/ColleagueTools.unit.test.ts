import { MAX_SCENARIOS } from '@cubo/contract/kernel/Spec';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { DelegationRefusedFailure } from '../../../domain/models/DelegationRefusedFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import type {
  Colleague,
  TeamworkService,
} from '../../../domain/services/teamwork-service/TeamworkService';
import { ColleagueTools } from './ColleagueTools';

const rita: Colleague = {
  name: 'Rita',
  agentTypeId: 'software-engineer',
  agentTypeTitle: 'Software Engineer',
  department: 'Engineering',
  isYou: true,
  status: 'working',
  openTasks: 1,
};

const describeColleagues = (colleagues: readonly Colleague[]) =>
  new ColleagueTools(mock<TeamworkService>()).describeColleagues(colleagues);

describe('describeColleagues', () => {
  it('says how to hire when nobody works on the floor', () => {
    // Act
    const text = describeColleagues([]);

    // Assert
    expect(text).toBe('Nobody works on this floor yet. Delegate with to "new" to hire someone.');
  });

  it('lists each person with their type, department and work', () => {
    // Act
    const text = describeColleagues([
      rita,
      {
        ...rita,
        name: 'Bruno',
        department: undefined,
        isYou: false,
        status: 'has work',
        openTasks: 2,
      },
      { ...rita, name: 'Carla', isYou: false, status: 'free', openTasks: 0 },
    ]);

    // Assert
    expect(text).toBe(
      [
        'People on this floor:',
        '- Rita (you): software-engineer (Software Engineer), Engineering; working, 1 open task',
        '- Bruno: software-engineer (Software Engineer); has work, 2 open tasks',
        '- Carla: software-engineer (Software Engineer), Engineering; free',
      ].join('\n'),
    );
  });
});

type Teamwork = TeamworkService;

function tools(overrides: Partial<Teamwork> = {}) {
  const teamwork = mock<Teamwork>({
    colleagues: async () => Ok([rita]),
    delegate: async () => Ok('Delegated to Bruno.'),
    dismiss: async () => Ok('Dismissed Bruno.'),
    startTask: async () => Ok('Started "Fix it".'),
    ...overrides,
  });
  const [list, delegate, dismiss, startTask] = new ColleagueTools(teamwork).tools();
  return { list: list!, delegate: delegate!, dismiss: dismiss!, startTask: startTask! };
}

describe('ColleagueTools', () => {
  it('dismisses the colleague the lead names from the task', async () => {
    // Arrange
    const dismiss = vi.fn<Teamwork['dismiss']>().mockResolvedValue(Ok('Dismissed Bruno.'));
    const own = tools({ dismiss });

    // Act
    const reply = await own.dismiss.call({ taskId: 'task-1' }, { name: 'Bruno' });

    // Assert
    expect({ reply, calls: dismiss.mock.calls }).toEqual({
      reply: { text: 'Dismissed Bruno.', isError: false },
      calls: [['task-1', 'Bruno']],
    });
  });

  it('tells the lead the colleague still works on the task when the office refuses', async () => {
    // Arrange
    const { dismiss } = tools({
      dismiss: async () =>
        Fail(new DelegationRefusedFailure('Nobody called "Zé" helps on this task.')),
    });

    // Act
    const reply = await dismiss.call({ taskId: 'task-1' }, { name: 'Zé' });

    // Assert
    expect(reply).toEqual({
      text: 'Not dismissed: Nobody called "Zé" helps on this task. They still work on your task.',
      isError: true,
    });
  });

  it('lists the caller’s colleagues', async () => {
    // Arrange
    const { list } = tools();

    // Act
    const reply = await list.call({ taskId: 'task-1' }, {});

    // Assert
    expect(reply).toEqual({ text: describeColleagues([rita]), isError: false });
  });

  it('says when it cannot list them', async () => {
    // Arrange
    const { list } = tools({ colleagues: async () => Fail(new TaskNotFoundFailure('task-1')) });

    // Act
    const reply = await list.call({ taskId: 'task-1' }, {});

    // Assert
    expect(reply).toEqual({ text: 'The office could not list your colleagues.', isError: true });
  });

  it('gives work to a colleague with what the agent asked', async () => {
    // Arrange
    const delegate = vi.fn<Teamwork['delegate']>().mockResolvedValue(Ok('Delegated to Bruno.'));
    const own = tools({ delegate });

    // Act
    const reply = await own.delegate.call(
      { taskId: 'task-1' },
      { agentType: 'tester', brief: 'Test it', to: 'Bruno' },
    );

    // Assert
    expect({ reply, calls: delegate.mock.calls }).toEqual({
      reply: { text: 'Delegated to Bruno.', isError: false },
      calls: [['task-1', { agentType: 'tester', brief: 'Test it', to: 'Bruno' }]],
    });
  });

  describe('happy path', () => {
    it('gives the scenarios the colleague owns with the work', async () => {
      // Arrange
      const delegate = vi.fn<Teamwork['delegate']>().mockResolvedValue(Ok('Delegated to Bruno.'));
      const own = tools({ delegate });

      // Act
      await own.delegate.call(
        { taskId: 'task-1' },
        { agentType: 'tester', brief: 'Test it', scenarios: ['scn-1', 'scn-2'] },
      );

      // Assert
      expect(delegate.mock.calls).toEqual([
        ['task-1', { agentType: 'tester', brief: 'Test it', scenarios: ['scn-1', 'scn-2'] }],
      ]);
    });
  });

  describe('error handling', () => {
    it('refuses more scenarios than a change can have', async () => {
      // Arrange
      const delegate = vi.fn<Teamwork['delegate']>();
      const own = tools({ delegate });

      // Act
      const reply = await own.delegate.call(
        { taskId: 'task-1' },
        {
          agentType: 'tester',
          brief: 'Test it',
          scenarios: Array.from({ length: MAX_SCENARIOS * 2 + 1 }, (_, i) => `scn-${i}`),
        },
      );

      // Assert
      expect({ isError: reply.isError, calls: delegate.mock.calls.length }).toEqual({
        isError: true,
        calls: 0,
      });
    });
  });

  it('tells the agent nobody took the work when the office refuses', async () => {
    // Arrange
    const { delegate } = tools({
      delegate: async () => Fail(new DelegationRefusedFailure('Nobody called "Zé" works here.')),
    });

    // Act
    const reply = await delegate.call(
      { taskId: 'task-1' },
      { agentType: 'tester', brief: 'Test it' },
    );

    // Assert
    expect(reply).toEqual({
      text:
        'Not delegated: Nobody called "Zé" works here. Nobody else is working on it: do not tell the user it was ' +
        'delegated.',
      isError: true,
    });
  });

  it('says the office could not save it when storage fails', async () => {
    // Arrange
    const { delegate } = tools({ delegate: async () => Fail(new StorageFailure('disk')) });

    // Act
    const reply = await delegate.call(
      { taskId: 'task-1' },
      { agentType: 'tester', brief: 'Test it' },
    );

    // Assert
    expect(reply.text).toBe(
      'Not delegated: The office could not save it. Try again later. Nobody else is working on it: do not tell the ' +
        'user it was delegated.',
    );
  });

  it('starts a separate task', async () => {
    // Arrange
    const startTask = vi.fn<Teamwork['startTask']>().mockResolvedValue(Ok('Started "Fix it".'));
    const own = tools({ startTask });

    // Act
    const reply = await own.startTask.call({ taskId: 'task-1' }, { prompt: 'Fix it' });

    // Assert
    expect({ reply, calls: startTask.mock.calls }).toEqual({
      reply: { text: 'Started "Fix it".', isError: false },
      calls: [['task-1', { prompt: 'Fix it' }]],
    });
  });

  it('tells the agent the task was not started when the office refuses', async () => {
    // Arrange
    const { startTask } = tools({
      startTask: async () => Fail(new DelegationRefusedFailure('A sub-task cannot.')),
    });

    // Act
    const reply = await startTask.call({ taskId: 'task-1' }, { prompt: 'Fix it' });

    // Assert
    expect(reply).toEqual({
      text: 'Not started: A sub-task cannot. Do not tell the user it was started.',
      isError: true,
    });
  });
});
