import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppCheckCommands } from './AppCheckCommands';

const node = (script: string) => `"${process.execPath}" -e "${script}"`;

const PRINT_INPUT = node(
  "process.stdout.write(process.env.CUBO_INPUT === undefined ? '<none>' : process.env.CUBO_INPUT)",
);

const PRINT_INPUT_JSON = node(
  'process.stdout.write(JSON.stringify(process.env.CUBO_INPUT ?? null))',
);

describe('AppCheckCommands', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('happy path', () => {
    it('gives the input to the command as CUBO_INPUT', async () => {
      // Arrange
      const commands = new AppCheckCommands();

      // Act
      const [output] = await commands.run(PRINT_INPUT, tmpdir(), 10_000, 'a1b2c3');

      // Assert
      expect(output).toBe('a1b2c3');
    });

    it('gives no CUBO_INPUT without an input, even when the office has one', async () => {
      // Arrange
      vi.stubEnv('CUBO_INPUT', 'from the office');
      const commands = new AppCheckCommands();

      // Act
      const [output] = await commands.run(PRINT_INPUT, tmpdir(), 10_000);

      // Assert
      expect(output).toBe('<none>');
    });

    it('keeps the rest of the office environment', async () => {
      // Arrange
      vi.stubEnv('CUBO_APP_TEST_KEPT', 'kept');
      const commands = new AppCheckCommands();

      // Act
      const [output] = await commands.run(
        node('process.stdout.write(process.env.CUBO_APP_TEST_KEPT)'),
        tmpdir(),
        10_000,
        'x',
      );

      // Assert
      expect(output).toBe('kept');
    });

    it.each([
      ['empty', ''],
      ['unicode', 'Olá ção — 漢字 🃏'],
      ['a newline', 'a\ntouch pwned\nb'],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the input is shell variable syntax the command must get as it is
      ['variables', '$HOME ${PATH} %PATH%'],
      ['200 characters', '; touch pwned; $(touch pwned) `touch pwned`'.padEnd(200, 'x')],
    ])(
      'gives an input that is %s to the command exactly, and the shell never runs it',
      async (_, input) => {
        // Arrange
        const folder = mkdtempSync(join(tmpdir(), 'app-input-'));
        const commands = new AppCheckCommands();

        // Act
        const [output] = await commands.run(PRINT_INPUT_JSON, folder, 10_000, input);

        // Assert
        expect({ output, pwned: existsSync(join(folder, 'pwned')) }).toEqual({
          output: JSON.stringify(input),
          pwned: false,
        });
      },
    );
  });

  describe('error handling', () => {
    it.each([
      '1; rm -rf ~',
      '$(touch pwned)',
      '`touch pwned`',
      '" & touch pwned & "',
      "'; touch pwned; '",
    ])('passes %j as it is, and the shell never runs it', async (input) => {
      // Arrange
      const folder = mkdtempSync(join(tmpdir(), 'app-input-'));
      const commands = new AppCheckCommands();

      // Act
      const [output] = await commands.run(PRINT_INPUT, folder, 10_000, input);

      // Assert
      expect({ output, pwned: existsSync(join(folder, 'pwned')) }).toEqual({
        output: input,
        pwned: false,
      });
    });
  });
});
