import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from './ToolFamily';

class EchoTools extends ToolFamily {
  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'echo',
        description: 'Says it back.',
        input: z.object({ text: z.string() }),
        run: async (caller, { text }) =>
          text === 'no'
            ? Fail(new ToolRefusal('Not that.'))
            : text === 'look'
              ? Ok({ text: 'A picture.', image: 'cG5n' })
              : Ok(`${caller.taskId}: ${text}`),
      }),
    ];
  }
}

const [echo] = new EchoTools().tools();

describe('ToolFamily', () => {
  describe('happy path', () => {
    it('answers with what the tool did', async () => {
      // Act
      const reply = await echo?.call({ taskId: 'task-1' }, { text: 'hi' });

      // Assert
      expect(reply).toEqual({ text: 'task-1: hi', isError: false });
    });

    it('answers with a picture when the tool took one', async () => {
      // Act
      const reply = await echo?.call({ taskId: 'task-1' }, { text: 'look' });

      // Assert
      expect(reply).toEqual({ text: 'A picture.', image: 'cG5n', isError: false });
    });
  });

  describe('error handling', () => {
    it('answers a refusal as an error', async () => {
      // Act
      const reply = await echo?.call({ taskId: 'task-1' }, { text: 'no' });

      // Assert
      expect(reply).toEqual({ text: 'Not that.', isError: true });
    });

    it('refuses input that does not fit the schema', async () => {
      // Act
      const reply = await echo?.call({ taskId: 'task-1' }, { text: 3 });

      // Assert
      expect(reply).toEqual({ text: expect.stringContaining('Invalid input'), isError: true });
    });
  });
});
