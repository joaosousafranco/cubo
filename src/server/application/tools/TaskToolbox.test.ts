import { Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { AgentType } from '../../domain/models/agent-type/AgentType';
import { anAgentType, aTask } from '../../test/builders';
import { InMemoryRepository } from '../../test/InMemoryRepository';
import { defineTool } from './OfficeTool';
import { TaskToolbox } from './TaskToolbox';

const TOOLS = ['delegate', 'terminal_run', 'web_click', 'browser_run_tests'].map((name) =>
  defineTool({ name, description: name, input: z.object({}), run: async () => Ok(name) }),
);

function toolbox(types: AgentType[]) {
  const tasks = [aTask({ id: 'task-1', agentTypeId: 'own' }), aTask({ id: 'task-2', agentTypeId: 'gone' })];
  return new TaskToolbox({ get: (id) => tasks.find((task) => task.id === id) }, new InMemoryRepository(types), TOOLS);
}

const names = async (box: TaskToolbox, taskId = 'task-1') => (await box.toolsFor(taskId)).map((tool) => tool.name);

describe('TaskToolbox', () => {
  it('gives a type the floor tools it uses by default, and colleague tools to everyone', async () => {
    // Act
    const tools = await names(toolbox([anAgentType({ id: 'own', builtIn: false })]));

    // Assert
    expect(tools).toEqual(['delegate', 'terminal_run', 'web_click']);
  });

  it('leaves out the floor tools a type was not given', async () => {
    // Act
    const tools = [
      await names(toolbox([anAgentType({ id: 'own', tools: ['web'] })])),
      await names(toolbox([anAgentType({ id: 'own', tools: ['browser'] })])),
    ];

    // Assert
    expect(tools).toEqual([
      ['delegate', 'web_click'],
      ['delegate', 'browser_run_tests'],
    ]);
  });

  it('gives only colleague tools to a task it cannot place', async () => {
    // Arrange
    const box = toolbox([]);

    // Act
    const tools = [await names(box, 'task-2'), await names(box, 'unknown')];

    // Assert
    expect(tools).toEqual([['delegate'], ['delegate']]);
  });
});
