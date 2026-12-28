import { aHarness } from '../../../test/builders';
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import { UncheckedRequests } from './UncheckedRequests';

const unchecked = new UncheckedRequests(new Browser());
const act = (tool: string): ReviewInput => ({ title: 'Act', tool, onceOnly: true });

describe('UncheckedRequests', () => {
  describe('happy path, the harness', () => {
    it.each<[string, Harness | undefined]>([
      ['that sends only titles, as Gemini CLI does', aHarness({ id: 'gemini-cli' })],
      ['with no mode in which it asks', aHarness({ id: 'opencode', modeMap: {} })],
      ['the office does not know', undefined],
    ])('does not check a request of a task on one %s', (_case, harness) => {
      // Act
      const cause = unchecked.causeFor(harness, undefined);

      // Assert
      expect(cause).toBe('harness');
    });

    it.each<[string, Harness]>([
      ['a manual mode', aHarness({ modeMap: { manual: 'default' } })],
      ['only a plan mode', aHarness({ modeMap: { plan: 'read-only' } })],
    ])('checks a request of one with %s', (_case, harness) => {
      // Act
      const cause = unchecked.causeFor(harness, { title: 'List' });

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, web actions', () => {
    it.each(['web_click', 'web_type', 'web_press', 'web_select', 'web_eval'])(
      'does not check %s yet',
      (tool) => {
        // Act
        const cause = unchecked.causeFor(aHarness(), act(tool));

        // Assert
        expect(cause).toBe('web-action');
      },
    );

    it.each<[string, ReviewInput]>([
      ['another of the office’s tools', act('terminal_run')],
      ['a harness’s own tool of the same name', { title: 'Act', tool: 'web_click' }],
      ['a request that names no tool', { title: 'Act', onceOnly: true }],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('error handling, an address that acts on a page', () => {
    const go = (tool: 'web_open' | 'web_go', input: unknown): ReviewInput => ({
      title: 'Go',
      tool,
      input,
      onceOnly: true,
    });

    it.each<[string, ReviewInput]>([
      ['a script address', go('web_go', { to: 'javascript:document.forms[0].submit()' })],
      ['one in capitals', go('web_go', { to: '  JavaScript:alert(1)' })],
      ['one opened in a new tab', go('web_open', { address: 'javascript:alert(1)' })],
      ['one viewed as source', go('web_go', { to: 'view-source:javascript:alert(1)' })],
      ['a data address', go('web_open', { address: 'data:text/html,<script></script>' })],
      ['no address to read', go('web_go', {})],
      ['an input that is no object', go('web_open', 'x')],
    ])('does not check %s yet', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('web-action');
    });

    it.each<[string, ReviewInput]>([
      ['a web address', go('web_go', { to: 'https://example.com' })],
      ['a bare host', go('web_open', { address: 'localhost:3000/pay' })],
      ['a step back', go('web_go', { to: 'back' })],
      ['a blank tab', go('web_open', { address: 'A blank page' })],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });
});
