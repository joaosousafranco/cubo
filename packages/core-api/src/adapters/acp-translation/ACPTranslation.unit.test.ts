import type * as acp from '@agentclientprotocol/sdk';
import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_RULES, type Rule } from '../../domain/models/Rule';
import type { AgentPermissionRequest } from '../../domain/models/Task';

import { MAX_NAMED_VALUES } from '../acp-nested-input/NestedInput';
import { ACPTranslation } from './ACPTranslation';

const models = new TestModels();

const translation = new (class extends ACPTranslation {
  protected override readonly platform = 'linux';
})();

const MODEL_OPTION: acp.SessionConfigOption = {
  id: 'model',
  name: 'Model',
  type: 'select',
  category: 'model',
  currentValue: 'opus',
  options: [
    { value: 'opus', name: 'Opus', description: 'Most capable' },
    { value: 'sonnet', name: 'Sonnet' },
  ],
};

const MODE_OPTION: acp.SessionConfigOption = {
  id: 'approval',
  name: 'Approval',
  type: 'select',
  category: 'mode',
  currentValue: 'ask',
  options: [
    {
      group: 'all',
      name: 'All',
      options: [
        { value: 'ask', name: 'Ask' },
        { value: 'auto', name: 'Auto' },
      ],
    },
  ],
};

const EFFORT_OPTION: acp.SessionConfigOption = {
  id: 'effort',
  name: 'Effort',
  type: 'select',
  category: 'thought_level',
  currentValue: 'medium',
  options: [
    { value: 'low', name: 'Low' },
    { value: 'medium', name: 'Medium' },
    { value: 'high', name: 'High' },
  ],
};

const EFFORTS = [
  { id: 'low', name: 'Low' },
  { id: 'medium', name: 'Medium' },
  { id: 'high', name: 'High' },
];

const MODELS = [
  { id: 'opus', name: 'Opus', description: 'Most capable' },
  { id: 'sonnet', name: 'Sonnet' },
];

describe('ACPTranslation', () => {
  describe('activitiesFromUpdate', () => {
    it.each([
      ['user_message_chunk', 'user'],
      ['agent_message_chunk', 'agent'],
      ['agent_thought_chunk', 'thought'],
    ] as const)('turns a %s into a %s message', (sessionUpdate, role) => {
      const activities = translation.activitiesFromUpdate({
        sessionUpdate,
        content: { type: 'text', text: 'Hi' },
        messageId: 'm1',
      });

      expect(activities).toEqual([{ type: 'message', role, text: 'Hi', messageId: 'm1' }]);
    });

    it('writes resource links as markdown links and skips other content', () => {
      const link = translation.activitiesFromUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'resource_link', name: 'a.ts', uri: 'file:///a.ts' },
      });
      const image = translation.activitiesFromUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'image', data: 'x', mimeType: 'image/png' },
      });

      expect(link).toEqual([{ type: 'message', role: 'agent', text: '[a.ts](file:///a.ts)' }]);
      expect(image).toEqual([]);
    });

    it('turns a tool call with output, diffs and locations into a tool activity', () => {
      const activities = translation.activitiesFromUpdate({
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'Edit a.ts',
        kind: 'edit',
        status: 'in_progress',
        content: [
          { type: 'content', content: { type: 'text', text: 'line 1' } },
          { type: 'diff', path: '/a.ts', oldText: 'a', newText: 'b' },
          { type: 'diff', path: '/b.ts', newText: 'new' },
          { type: 'terminal', terminalId: 'term-1' },
        ],
        locations: [{ path: '/a.ts', line: 3 }],
      });

      expect(activities).toEqual([
        {
          type: 'tool',
          toolCallId: 't1',
          title: 'Edit a.ts',
          kind: 'edit',
          status: 'in_progress',
          output: 'line 1',
          diffs: [
            { path: '/a.ts', oldText: 'a', newText: 'b' },
            { path: '/b.ts', newText: 'new' },
          ],
          locations: ['/a.ts'],
        },
      ]);
    });

    it('keeps only the fields a tool call update carries', () => {
      const update = translation.activitiesFromUpdate({
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        status: 'completed',
      });
      const call = translation.activitiesFromUpdate({
        sessionUpdate: 'tool_call',
        toolCallId: 't2',
        title: 'Think',
      });

      expect(update).toEqual([{ type: 'tool', toolCallId: 't1', status: 'completed' }]);
      expect(call).toEqual([{ type: 'tool', toolCallId: 't2', title: 'Think' }]);
    });

    it('turns a plan into plan items', () => {
      const activities = translation.activitiesFromUpdate({
        sessionUpdate: 'plan',
        entries: [{ content: 'Read', status: 'completed', priority: 'high', _meta: { x: 1 } }],
      });

      expect(activities).toEqual([
        { type: 'plan', items: [{ content: 'Read', status: 'completed', priority: 'high' }] },
      ]);
    });

    it('turns mode and config changes into control updates', () => {
      const mode = translation.activitiesFromUpdate({
        sessionUpdate: 'current_mode_update',
        currentModeId: 'plan',
      });
      const config = translation.activitiesFromUpdate({
        sessionUpdate: 'config_option_update',
        configOptions: [MODEL_OPTION],
      });
      const withEffort = translation.activitiesFromUpdate({
        sessionUpdate: 'config_option_update',
        configOptions: [MODEL_OPTION, EFFORT_OPTION],
      });
      const modeOnly = translation.activitiesFromUpdate({
        sessionUpdate: 'config_option_update',
        configOptions: [MODE_OPTION],
      });

      expect(mode).toEqual([{ type: 'controls', controls: { currentModeId: 'plan' } }]);
      expect(config).toEqual([
        { type: 'controls', controls: { models: MODELS, currentModelId: 'opus', efforts: [] } },
      ]);
      expect(withEffort).toEqual([
        {
          type: 'controls',
          controls: {
            models: MODELS,
            currentModelId: 'opus',
            efforts: EFFORTS,
            currentEffortId: 'medium',
          },
        },
      ]);
      expect(modeOnly).toEqual([
        {
          type: 'controls',
          controls: {
            modes: [
              { id: 'ask', name: 'Ask' },
              { id: 'auto', name: 'Auto' },
            ],
            currentModeId: 'ask',
          },
        },
      ]);
    });

    it('turns a session title into a title and ignores info without one', () => {
      expect(
        translation.activitiesFromUpdate({
          sessionUpdate: 'session_info_update',
          title: 'VAT fix',
        }),
      ).toEqual([{ type: 'title', title: 'VAT fix' }]);
      expect(
        translation.activitiesFromUpdate({
          sessionUpdate: 'session_info_update',
          updatedAt: 'now',
        }),
      ).toEqual([]);
    });

    it('turns usage into usage with and without cost', () => {
      const withCost = translation.activitiesFromUpdate({
        sessionUpdate: 'usage_update',
        used: 10,
        size: 100,
        cost: { amount: 1, currency: 'USD' },
      });
      const without = translation.activitiesFromUpdate({
        sessionUpdate: 'usage_update',
        used: 10,
        size: 100,
      });

      expect(withCost).toEqual([
        { type: 'usage', usage: { used: 10, size: 100, cost: { amount: 1, currency: 'USD' } } },
      ]);
      expect(without).toEqual([{ type: 'usage', usage: { used: 10, size: 100 } }]);
    });

    it('turns the commands a session offers into commands', () => {
      const activities = translation.activitiesFromUpdate({
        sessionUpdate: 'available_commands_update',
        availableCommands: [
          { name: 'compact', description: 'Compact the conversation' },
          { name: 'review', description: '' },
        ],
      });

      expect(activities).toEqual([
        {
          type: 'commands',
          commands: [
            { name: 'compact', description: 'Compact the conversation' },
            { name: 'review' },
          ],
        },
      ]);
    });

    it.each([
      ['warning', 'warning'],
      ['error', 'error'],
      ['debug', 'info'],
    ])('turns a %s notice into a %s notice', (severity, expected) => {
      const activities = translation.activitiesFromUpdate({
        sessionUpdate: 'notice',
        severity,
        title: 'Slow',
        description: 'Rate limited',
      });

      expect(activities).toEqual([
        { type: 'notice', severity: expected, text: 'Slow\nRate limited' },
      ]);
    });

    it('ignores updates the office does not show', () => {
      expect(
        translation.activitiesFromUpdate({ sessionUpdate: 'plan_removed', planId: 'plan-1' }),
      ).toEqual([]);
    });
  });

  describe('tokensOf', () => {
    it('reads what a turn cost from its response, counting the cache', () => {
      // Arrange
      const response = {
        stopReason: 'end_turn',
        usage: {
          totalTokens: 1,
          inputTokens: 10,
          outputTokens: 5,
          cachedReadTokens: 100,
          cachedWriteTokens: 20,
        },
      };

      // Act
      const tokens = translation.tokensOf(response);

      // Assert
      expect(tokens).toEqual({
        input: 10,
        output: 5,
        cachedRead: 100,
        cachedWrite: 20,
        total: 135,
      });
    });

    it('reads a turn without cache counts, and nothing from a response without usage', () => {
      // Arrange
      const responses = [
        {
          stopReason: 'end_turn',
          usage: { inputTokens: 10, outputTokens: -5, cachedReadTokens: null },
        },
        { stopReason: 'end_turn' },
      ];

      // Act
      const tokens = responses.map((each) => translation.tokensOf(each));

      // Assert
      expect(tokens).toEqual([
        { input: 10, output: 0, cachedRead: 0, cachedWrite: 0, total: 10 },
        undefined,
      ]);
    });
  });

  describe('controlsFrom and controlTargets', () => {
    it('takes modes from the session modes and models from the model option', () => {
      const controls = translation.controlsFrom(
        {
          currentModeId: 'default',
          availableModes: [{ id: 'default', name: 'Default', description: 'Asks' }],
        },
        [MODEL_OPTION],
      );

      expect(controls).toEqual({
        modes: [{ id: 'default', name: 'Default', description: 'Asks' }],
        currentModeId: 'default',
        models: MODELS,
        currentModelId: 'opus',
      });
    });

    it('takes modes from a mode option when the agent has no session modes', () => {
      const controls = translation.controlsFrom(null, [MODE_OPTION]);

      expect(controls).toEqual({
        modes: [
          { id: 'ask', name: 'Ask' },
          { id: 'auto', name: 'Auto' },
        ],
        currentModeId: 'ask',
        models: [],
      });
    });

    it('takes efforts from the thought level option', () => {
      // Act
      const controls = translation.controlsFrom(null, [MODEL_OPTION, EFFORT_OPTION]);

      // Assert
      expect(controls).toEqual({
        modes: [],
        models: MODELS,
        currentModelId: 'opus',
        efforts: EFFORTS,
        currentEffortId: 'medium',
      });
    });

    it('has empty controls when the agent has none', () => {
      expect(translation.controlsFrom(undefined, undefined)).toEqual({ modes: [], models: [] });
    });

    it('knows which config options set the mode and the model', () => {
      expect(translation.controlTargets([MODE_OPTION, MODEL_OPTION])).toEqual({
        modeConfigId: 'approval',
        modelConfigId: 'model',
      });
      expect(translation.controlTargets([EFFORT_OPTION])).toEqual({ effortConfigId: 'effort' });
      expect(translation.controlTargets(null)).toEqual({});
    });
  });

  describe('permissions', () => {
    it('turns a permission request into a raised hand with the tool content as detail', () => {
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          title: 'Run npm test',
          kind: 'execute',
          content: [{ type: 'content', content: { type: 'text', text: 'npm test' } }],
        },
        options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' }],
      });

      expect(request).toEqual({
        id: 't1',
        title: 'Run npm test',
        toolKind: 'execute',
        detail: 'npm test',
        options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
      });
    });

    it('falls back to the tool name and its raw input, shortened', () => {
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          name: 'Bash',
          content: [{ type: 'diff', path: '/a', newText: 'b' }],
          rawInput: { command: 'x'.repeat(3000) },
        },
        options: [],
      });

      expect(request.title).toBe('Bash');
      expect(request.detail!.length).toBe(2000);
      expect(request.detail!.endsWith('…')).toBe(true);
    });

    it('gives the whole request for the rule reviewer, nothing cut and each part named', () => {
      // Arrange
      const content = [
        { type: 'diff' as const, path: '/a', oldText: 'old', newText: 'n'.repeat(5_000) },
      ];
      const toolCall = {
        toolCallId: 't1',
        title: 't'.repeat(500),
        rawInput: { command: 'x'.repeat(3_000), description: 'lists files' },
        content,
        locations: [{ path: '/a', line: 3 }],
        _meta: { claudeCode: { toolName: 'Bash' } },
      };

      // Act
      const reviewInput = translation.reviewInputFrom({ sessionId: 's1', toolCall, options: [] });

      // Assert
      expect(reviewInput).toEqual({
        title: toolCall.title,
        tool: 'Bash',
        input: toolCall.rawInput,
        content,
        locations: toolCall.locations,
      });
    });

    it.each([
      ['the tool’s name', { name: 'shell' }, { title: 'shell', tool: 'shell' }],
      ['nothing', { rawInput: null, content: [] }, { title: 'Permission requested' }],
    ])('gives the reviewer no more than came, with %s', (_case, toolCall, expected) => {
      // Act
      const reviewInput = translation.reviewInputFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', ...toolCall },
        options: [],
      });

      // Assert
      expect(reviewInput).toEqual(expected);
    });

    it('keeps the paths a request touches', () => {
      // Arrange
      const params = {
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          kind: 'edit' as const,
          locations: [{ path: '/a/.env' }, { path: '/a/b.ts', line: 3 }],
        },
        options: [],
      };

      // Act
      const request = translation.permissionRequestFrom(params);

      // Assert
      expect(request.paths).toEqual(['/a/.env', '/a/b.ts']);
    });

    const change = (path: string) => ({ type: 'diff' as const, path, oldText: 'a', newText: 'b' });

    it.each<[string, Record<string, unknown>, readonly string[]]>([
      ['its changes', { content: [change('/w/a'), change('/w/b')] }, ['/w/a', '/w/b']],
      ['a path its input names', { rawInput: { file_path: '/w/a' } }, ['/w/a']],
      ['a list of paths its input names', { rawInput: { paths: ['a', 'b'] } }, ['a', 'b']],
      [
        'its locations, changes and input, each once',
        {
          locations: [{ path: '/w/a' }],
          content: [change('/w/a'), change('/w/b')],
          rawInput: { path: '/w/c', filename: '/w/b' },
        },
        ['/w/a', '/w/b', '/w/c'],
      ],
    ])('takes the paths a request touches from %s', (_case, toolCall, paths) => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', kind: 'edit', ...toolCall },
        options: [],
      });

      // Assert
      expect(request.paths).toEqual(paths);
    });

    it.each([
      ['no location', {}, true],
      ['an empty list of locations', { locations: [] }, true],
      ['a location', { locations: [{ path: '/w/a' }] }, undefined],
    ])('marks a request that names a file with %s', (_case, located, unlocated) => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', kind: 'edit', rawInput: { path: '/w/a' }, ...located },
        options: [],
      });

      // Assert
      expect(request.unlocated).toBe(unlocated);
    });

    it.each([
      'new_path',
      'newPath',
      'new_file_path',
      'newFilePath',
      'destination',
      'destination_path',
      'destinationPath',
      'target_path',
      'targetPath',
      'move_path',
      'movePath',
      'dest',
      'dst',
      'to',
      'target',
    ])('takes where a move sends a file from %s, apart from its paths', (key) => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          kind: 'move',
          rawInput: { path: '/w/a', [key]: '/w/b' },
        },
        options: [],
      });

      // Assert
      expect({ paths: request.paths, destinations: request.destinations }).toEqual({
        paths: ['/w/a'],
        destinations: ['/w/b'],
      });
    });

    it.each(['to', 'target'])('reads %s as a destination for a move alone', (key) => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          kind: 'edit',
          rawInput: { path: '/w/a', [key]: 'the new text' },
        },
        options: [],
      });

      // Assert
      expect(request.destinations).toBeUndefined();
    });

    it.each(['to', 'target'])(
      'reads %s as a destination where only an earlier report said it is a move',
      (key) => {
        // Arrange
        const toolCall = { toolCallId: 't1', rawInput: { path: '/w/a', [key]: '/w/b' } };

        // Act
        const request = translation.permissionRequestFrom(
          { sessionId: 's1', toolCall, options: [] },
          { toolCall: { ...toolCall }, reportedKind: 'move' },
        );

        // Assert
        expect(request.destinations).toEqual(['/w/b']);
      },
    );

    // Digests taken from main's code: a rule saved there still covers the very same request.
    it.each([
      [
        'a file only its input names',
        undefined,
        '94c7238ec6c4760301fd1574d181b9c0cd34cb87a1218f1f152b59e5a0c490c4',
      ],
      [
        'a location given twice',
        [{ path: '/work/a.ts' }, { path: '/work/a.ts' }],
        'e4333c1d40c70005fa0d733b382294552422a9006f1c97220efc0de62b13ff83',
      ],
    ])('keeps the digest of a request with %s', (_case, locations, digest) => {
      // Arrange
      const rawInput = { file_path: '/work/a.ts', old_string: 'a', new_string: 'b' };
      const params = {
        sessionId: 's',
        toolCall: {
          toolCallId: 't1',
          title: 'Edit a.ts',
          kind: 'edit' as const,
          rawInput,
          content: [
            {
              type: 'content' as const,
              content: { type: 'text' as const, text: JSON.stringify(rawInput, null, 2) },
            },
          ],
          ...(locations ? { locations } : {}),
        },
        options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' as const }],
      };

      // Act
      const kept = models.exactRequests.ofRequest(
        translation.permissionRequestFrom(params),
        translation.reviewInputFrom(params),
        "floor's folder",
      );

      // Assert
      expect(kept).toBe(digest);
    });

    it.each<[string, unknown, readonly string[], readonly string[] | undefined]>([
      [
        'a list of edits',
        { edits: [{ path: '/w/a' }, { file_path: '/w/b' }] },
        ['/w/a', '/w/b'],
        undefined,
      ],
      ['an input that is a list', [{ path: '/w/a' }], ['/w/a'], undefined],
      ['a group', { change: { target: { paths: ['/w/a', '/w/b'] } } }, ['/w/a', '/w/b'], undefined],
      ['a nested move', { moves: [{ path: '/w/a', new_path: '/w/b' }] }, ['/w/a'], ['/w/b']],
    ])('takes the paths named inside %s', (_case, rawInput, paths, destinations) => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', kind: 'edit', rawInput },
        options: [],
      });

      // Assert
      expect({ paths: request.paths, destinations: request.destinations }).toEqual({
        paths,
        destinations,
      });
    });

    it('reads no path inside a text', () => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          kind: 'edit',
          rawInput: { edits: '[{"path":"/w/a"}]', changes: ['path: /w/b'] },
        },
        options: [],
      });

      // Assert
      expect(request.paths).toBeUndefined();
    });

    it.each([
      ['edit', MAX_NAMED_VALUES, true],
      ['delete', MAX_NAMED_VALUES, true],
      ['move', MAX_NAMED_VALUES, true],
      ['edit', MAX_NAMED_VALUES - 3, undefined],
      ['execute', MAX_NAMED_VALUES, undefined],
      ['other', MAX_NAMED_VALUES, true],
    ] as const)(
      'marks an %s request whose input holds %i more values than the paths it names: %s',
      (kind, more, partlyUnread) => {
        // Act: the input, its path, its list and the list's values.
        const request = translation.permissionRequestFrom({
          sessionId: 's1',
          toolCall: {
            toolCallId: 't1',
            kind,
            rawInput: { path: '/w/a', lines: Array.from({ length: more }, () => 1) },
          },
          options: [],
        });

        // Assert
        expect({ paths: request.paths, partlyUnread: request.partlyUnread }).toEqual({
          paths: ['/w/a'],
          partlyUnread,
        });
      },
    );

    it('takes no path from an input key that names none', () => {
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          kind: 'edit',
          content: [{ type: 'content', content: { type: 'text', text: 'x' } }],
          rawInput: { path: '', file: 7, paths: [null], text: '/w/a' },
        },
        options: [],
      });

      // Assert
      expect(request.paths).toBeUndefined();
    });

    const asked = (toolCall: Record<string, unknown>) =>
      translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', ...toolCall },
        options: [],
      });

    const words = (request: AgentPermissionRequest) => ({
      command: request.command,
      context: request.commandContext,
      otherShell: request.otherShell,
    });

    it('takes the command apart from its description, never cut', () => {
      // Arrange
      const command = `echo ${'x'.repeat(3000)}`;

      // Act
      const request = asked({
        title: command,
        content: [{ type: 'content', content: { type: 'text', text: 'Say it' } }],
        rawInput: { command, description: 'Say it', command_description: 'Say it again' },
      });

      // Assert
      expect(words(request)).toEqual({ command, context: undefined, otherShell: undefined });
    });

    it('keeps every other value of the input, and a title that says something else', () => {
      // Act
      const request = asked({
        title: 'Read file',
        rawInput: {
          command: 'ls',
          script: 'make all',
          extra: { write: ['/tmp'] },
          empty: '',
          description: 'List',
        },
      });

      // Assert
      expect(words(request)).toEqual({
        command: 'ls',
        context: ['Read file', 'make all', '{"write":["/tmp"]}'],
        otherShell: undefined,
      });
    });

    it.each([
      [{ title: 'List', rawInput: { cmd: 'ls', description: 'List' } }, 'ls', undefined],
      [{ rawInput: { command: '', cmd: 'ls' } }, 'ls', undefined],
      [{ rawInput: { command: ['ls', 1] } }, undefined, ['["ls",1]']],
      [{ rawInput: { command: [] } }, undefined, ['[]']],
      [{ rawInput: 'ls -l' }, undefined, ['ls -l']],
      [{ rawInput: null, title: 'List' }, undefined, undefined],
      [{ title: 'ls' }, undefined, undefined],
    ])('reads the command of %o', (toolCall, command, context) => {
      // Act
      const request = asked(toolCall);

      // Assert
      expect(words(request)).toEqual({ command, context, otherShell: undefined });
    });

    it.each([
      { name: 'PowerShell', rawInput: { command: 'ls' } },
      { _meta: { claudeCode: { toolName: 'PowerShell' } }, rawInput: { command: 'ls' } },
    ])('marks a tool that quotes otherwise than a POSIX shell: %o', (toolCall) => {
      // Act
      const request = asked(toolCall);

      // Assert
      expect(request.otherShell).toBe(true);
    });

    it('joins a command sent as a list, to be matched whole', () => {
      // Act
      const request = asked({ title: 'Run', rawInput: { command: ['ls', '-l'] } });

      // Assert
      expect(words(request)).toEqual({ command: 'ls -l', context: ['Run'], otherShell: true });
    });

    it('marks every request on Windows, whose shells quote otherwise', () => {
      // Arrange
      const windows = new (class extends ACPTranslation {
        protected override readonly platform = 'win32';
      })();

      // Act
      const request = windows.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', rawInput: { command: 'ls' } },
        options: [],
      });

      // Assert
      expect(request.otherShell).toBe(true);
    });

    it.each([
      ['a line', { command: 'git pu^sh --for^ce' }, 'git push --force'],
      ['a program and its arguments', { command: 'git', args: ['pu^sh'] }, 'git push'],
    ])('also reads %s without carets on Windows', (_name, rawInput, line) => {
      // Arrange
      const windows = new (class extends ACPTranslation {
        protected override readonly platform = 'win32';
      })();
      const params = { sessionId: 's1', toolCall: { toolCallId: 't1', rawInput }, options: [] };

      // Act
      const onWindows = windows.permissionRequestFrom(params);
      const elsewhere = translation.permissionRequestFrom(params);

      // Assert
      expect({
        context: onWindows.commandContext,
        caretless: onWindows.caretless,
        elsewhere: elsewhere.caretless,
      }).toEqual({
        context: expect.arrayContaining([line]),
        caretless: [line],
        elsewhere: undefined,
      });
    });

    it('ignores an action kind a harness sends, so only the office can mark a request as acting outside', () => {
      // Arrange
      const params = {
        sessionId: 's1',
        _meta: { actionKind: 'outside' },
        actionKind: 'outside',
        toolCall: {
          toolCallId: 't1',
          kind: 'fetch' as const,
          actionKind: 'outside',
          _meta: { actionKind: 'outside' },
        },
        options: [],
      };

      // Act
      const request = translation.permissionRequestFrom(params);

      // Assert
      expect(request).toEqual({
        id: 't1',
        title: 'Permission requested',
        toolKind: 'fetch',
        options: [],
      });
    });

    it('has a generic title and no detail when the agent sends neither', () => {
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1' },
        options: [],
      });

      expect(request).toEqual({ id: 't1', title: 'Permission requested', options: [] });
    });

    const answers = [
      { optionId: 'ok', name: 'Allow', kind: 'allow_once' as const },
      { optionId: 'no', name: 'Reject', kind: 'reject_once' as const },
    ];

    it('turns decisions into permission responses', () => {
      expect(
        translation.permissionResponseFrom({ outcome: 'selected', optionId: 'ok' }, answers),
      ).toEqual({ outcome: { outcome: 'selected', optionId: 'ok' } });
      expect(translation.permissionResponseFrom({ outcome: 'cancelled' }, answers)).toEqual({
        outcome: { outcome: 'cancelled' },
      });
    });

    it('sends no answer id that two options share, and still one that is an option’s own', () => {
      // Arrange
      const shared = [
        { optionId: 'same', name: 'Allow', kind: 'allow_once' as const },
        { optionId: 'same', name: 'Reject', kind: 'reject_once' as const },
        { optionId: 'own', name: 'Skip', kind: 'reject_once' as const },
      ];

      // Act
      const sent = ['same', 'own'].map((optionId) =>
        translation.permissionResponseFrom({ outcome: 'selected', optionId }, shared),
      );

      // Assert
      expect(sent).toEqual([
        { outcome: { outcome: 'cancelled' } },
        { outcome: { outcome: 'selected', optionId: 'own' } },
      ]);
    });
  });

  describe('what command limits find in a permission request', () => {
    const matching = new TestModels().ruleMatching;
    const BUILT_IN = BUILT_IN_RULES.filter((rule) => !rule.off);

    const asked = (toolCall: Record<string, unknown>) =>
      translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', ...toolCall },
        options: [],
      });

    const found = (toolCall: Record<string, unknown>) =>
      matching.brokenLimit(BUILT_IN, asked(toolCall), '/work/app')?.id;

    it.each([
      [
        'a subcommand sent apart',
        { command: 'git', args: ['push', '--force'] },
        'builtin:force-push',
      ],
      ['flags sent apart', { command: 'rm', args: ['-rf', 'x'] }, 'builtin:wipe'],
      ['arguments sent as one text', { command: 'rm', args: '-rf x' }, 'builtin:wipe'],
      ['arguments that are not text', { command: 'sudo', args: [7] }, 'builtin:no-sudo'],
      ['a list', { command: ['rm', '-rf', 'x'] }, 'builtin:wipe'],
      ['a list under cmd', { cmd: ['git', 'push', '-f'] }, 'builtin:force-push-short'],
      [
        'a list and its arguments',
        { command: ['git', 'push'], args: ['--force'] },
        'builtin:force-push',
      ],
      ['a list that only searches', { command: ['grep', 'sudo', 'f'] }, 'builtin:no-sudo'],
    ])('refuses %s, whatever the mark', (_name, rawInput, limit) => {
      // Act
      const results = (['execute', 'other', 'edit'] as const).map((kind) =>
        found({ kind, rawInput }),
      );

      // Assert
      expect(results).toEqual(Array(3).fill(limit));
    });

    it.each(['arguments', 'argv', 'flags', 'options'])(
      'reads what is sent under %s as it reads args',
      (name) => {
        // Arrange
        const toolCalls = [
          { kind: 'execute', rawInput: { command: 'git push', [name]: ['--force'] } },
          {
            kind: 'edit',
            rawInput: {
              command: 'create',
              path: 'a',
              [name]: ['x'],
              file_text: 'git push --force',
            },
          },
          {
            kind: 'execute',
            title: "Search for 'git push --force'",
            rawInput: { command: 'ls', [name]: ['x'] },
          },
        ];

        // Act
        const results = toolCalls.map(found);

        // Assert
        expect(results).toEqual(Array(3).fill('builtin:force-push'));
      },
    );

    const limitOf = (text: string, builtIn = false) => ({
      id: 'made-up',
      kind: 'limit' as const,
      limitOn: 'command' as const,
      title: 'Made up',
      text,
      builtIn,
      createdAt: '2026-12-12T10:00:00.000Z',
    });

    it.each([
      [
        'arguments and flags',
        { command: 'terraform', args: ['apply'], flags: ['-auto-approve'] },
        'terraform*apply*-auto-approve',
      ],
      [
        'a subcommand and flags',
        { command: 'terraform', subcommand: 'apply', flags: ['-auto-approve'] },
        'terraform*apply*-auto-approve',
      ],
      ['a subcommand alone', { command: 'terraform', subcommand: 'apply' }, 'terraform*apply'],
      [
        'two texts of arguments',
        { command: 'tool', args: '-q setup x', flags: '--all' },
        'tool* setup*--all',
      ],
      ['an option that is on', { command: 'deploy', options: { now: true } }, 'deploy*now'],
      ['an option that is a text', { command: 'deploy', options: { when: 'now' } }, 'deploy*now'],
      [
        'a list inside arguments',
        { command: 'deploy', arguments: { list: ['now'] } },
        'deploy*now',
      ],
      ['a number as options', { command: 'deploy', options: 42 }, 'deploy*42'],
      ['a number under another key', { command: 'deploy', options: { level: 42 } }, 'deploy*42'],
      [
        'a text under a timeout',
        { command: 'deploy', options: { timeout: 'now' } },
        'deploy*timeout now',
      ],
      [
        'a word of a field that holds no arguments',
        { command: 'deploy', args: ['a'], target: 'now' },
        'deploy a now',
      ],
      [
        'a word under cmd beside the command',
        { command: 'deploy', args: ['a'], cmd: 'now' },
        'deploy a now',
      ],
    ])('refuses a command with %s', (_name, rawInput, pattern) => {
      // Arrange
      const toolCall = { kind: 'execute', title: 'Run a command', rawInput };

      // Act
      const result = matching.brokenLimit([limitOf(pattern)], asked(toolCall), '/work/app');

      // Assert
      expect(result?.id).toBe('made-up');
    });

    it.each([
      ['a timeout', { options: { timeout: 5 } }],
      ['a timeout in milliseconds', { options: { timeoutMs: 5, timeout_ms: 5 } }],
      ['null options', { options: null }],
      ['empty options', { options: {} }],
      ['empty flags', { flags: [] }],
      ['empty arguments', { args: [] }],
      ['null arguments', { args: null }],
      ['arguments of empty values', { argv: ['', null, [], { quiet: null }] }],
    ])('passes text that only mentions a limited command, beside %s', (_name, extra) => {
      // Arrange
      const limit = limitOf('frobnicate', true);
      const toolCalls = [
        { kind: 'execute', rawInput: { command: 'grep frobnicate notes', ...extra } },
        { kind: 'execute', rawInput: { command: 'git commit -m "frobnicate"', ...extra } },
        {
          kind: 'edit',
          rawInput: { command: 'create', path: 'a', file_text: 'frobnicate', ...extra },
        },
      ];

      // Act
      const results = toolCalls.map((toolCall) =>
        matching.brokenLimit([limit], asked(toolCall), '/work/app'),
      );

      // Assert
      expect(results).toEqual(Array(3).fill(undefined));
    });

    it('matches the command with each field of arguments, and with every field as sent', () => {
      // Arrange
      const rawInput = {
        command: 'tool',
        flags: ['-a'],
        description: 'Run it',
        target: 'x',
        args: { n: 1, skip: null, timeout: 9 },
      };

      // Act
      const request = asked({ rawInput });

      // Assert
      expect(request.commandContext?.slice(0, 3)).toEqual(['tool n 1', 'tool -a', 'tool -a x n 1']);
    });

    it('reads arguments nested however deeply, each word once', () => {
      // Arrange
      const depth = 100_000;
      const options: unknown = JSON.parse(`${'{"a":['.repeat(depth)}"now"${']}'.repeat(depth)}`);
      // Act
      const request = translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: {
          toolCallId: 't1',
          content: [{ type: 'content', content: { type: 'text', text: 'Deploy' } }],
          rawInput: { command: 'deploy', options },
        },
        options: [],
      });

      // Assert
      expect(request.commandContext?.[0]).toBe(`deploy ${'a '.repeat(depth)}now`);
    });

    it.each(['view', 'create', 'write', 'str_replace', 'insert', 'undo_edit'])(
      'does not read the file text an editor’s %s carries',
      (command) => {
        // Arrange
        const rawInput = {
          command,
          path: '/work/app/a.md',
          file_text: 'sudo ls',
          content: 'sudo ls',
          old_str: 'sudo ls',
          new_str: 'sudo ls',
          insert_text: 'sudo ls',
        };

        // Act
        const results = (['edit', 'other', undefined] as const).map((kind) =>
          found({ ...(kind ? { kind } : {}), rawInput }),
        );

        // Assert
        expect(results).toEqual(Array(3).fill(undefined));
      },
    );

    it.each([
      ['a real command marked edit', { command: 'sudo ls', path: 'a', file_text: 'x' }],
      ['another command with file text', { command: 'ls', path: 'a', file_text: 'sudo ls' }],
      ['a verb with more words', { command: 'create ', path: 'a', file_text: 'sudo ls' }],
      ['an editor verb without a path', { command: 'create', file_text: 'sudo ls' }],
      ['a path that is not text', { command: 'create', path: ['a'], file_text: 'sudo ls' }],
      [
        'an editor verb with arguments',
        { command: 'create', path: 'a', args: ['x'], file_text: 'sudo ls' },
      ],
      ['an editor verb under cmd', { cmd: 'create', path: 'a', file_text: 'sudo ls' }],
      ['another field of an editor call', { command: 'create', path: 'a', script: 'sudo ls' }],
    ])('reads every value of %s', (_name, rawInput) => {
      // Act
      const result = found({ kind: 'edit', rawInput });

      // Assert
      expect(result).toBe('builtin:no-sudo');
    });

    it.each([
      "Search for 'sudo' in src",
      "Search for 'sudo'",
      "Search in '/work/sudo'",
      "Read file '/work/sudo.md'",
      "List files in '/work/sudo'",
    ])('does not read the label a harness titles a command with: %s', (title) => {
      // Act
      const result = found({ kind: 'search', title, rawInput: { command: 'ls' } });

      // Assert
      expect(result).toBeUndefined();
    });

    it.each([
      ['a label without a command', { title: "Search for 'sudo'", rawInput: { query: 'x' } }],
      [
        'a label beside arguments',
        { title: "Search for 'sudo'", rawInput: { command: 'ls', args: ['x'] } },
      ],
      ['a label beside a list', { title: "Search for 'sudo'", rawInput: { command: ['ls'] } }],
      ['a title that is no label', { title: "search for 'sudo'", rawInput: { command: 'ls' } }],
    ])('reads %s', (_name, toolCall) => {
      // Act
      const result = found({ kind: 'execute', ...toolCall });

      // Assert
      expect(result).toBe('builtin:no-sudo');
    });

    it('lets a limit you wrote read a label', () => {
      // Arrange
      const request = asked({ title: "Search for 'x' in vault", rawInput: { command: 'ls' } });
      const own = {
        id: 'own',
        kind: 'limit' as const,
        limitOn: 'command' as const,
        title: 'Own',
        text: 'vault',
        builtIn: false,
        createdAt: '2026-12-12T10:00:00.000Z',
      };

      // Act
      const result = matching.brokenLimit([own], request, '/work/app');

      // Assert
      expect(result?.id).toBe('own');
    });

    it.each(['pwsh', 'PowerShell', 'powershell'])('reads a line run by %s whole', (name) => {
      // Act
      const result = found({ name, rawInput: { command: 'grep sudo f' } });

      // Assert
      expect(result).toBe('builtin:no-sudo');
    });
  });

  describe('the words of a command the dial reads', () => {
    const partsOf = (rawInput: unknown) =>
      translation.permissionRequestFrom({
        sessionId: 's1',
        toolCall: { toolCallId: 't1', rawInput },
        options: [],
      }).commandParts;

    it.each<[string, unknown, readonly (readonly string[])[] | undefined]>([
      ['a command and its arguments', { command: 'git', args: ['push'] }, [['git', 'push']]],
      ['a line', { command: 'git push' }, [['git push']]],
      ['a list', { command: ['git', '-C', 'my dir', 'clean'] }, [['git', '-C', 'my dir', 'clean']]],
      ['arguments under another name', { cmd: 'git', argv: ['push'] }, [['git', 'push']]],
      ['no command', { path: 'a.ts' }, undefined],
      ['no input', undefined, undefined],
    ])('keeps apart the words of %s', (_case, rawInput, expected) => {
      // Arrange
      const input = rawInput;

      // Act
      const parts = partsOf(input);

      // Assert
      expect(parts).toEqual(expected);
    });
  });

  describe('elicitedQuestionFrom', () => {
    const form = (properties: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
      sessionId: 's-1',
      mode: 'form' as const,
      message: 'Pick one',
      requestedSchema: { type: 'object' as const, properties },
      ...extra,
    });

    it('asks a yes or no question and answers with true or false, or declines', () => {
      // Arrange
      const question = translation.elicitedQuestionFrom(
        form({ go: { type: 'boolean', description: 'Ship it now' } }, { toolCallId: 'tool-7' }),
      )!;

      // Act
      const answers = [
        question.answer({ outcome: 'selected', optionId: 'choice:0' }),
        question.answer({ outcome: 'selected', optionId: 'choice:1' }),
        question.answer({ outcome: 'selected', optionId: 'office:decline' }),
        question.answer({ outcome: 'cancelled' }),
      ];

      // Assert
      expect({ request: question.request, answers }).toEqual({
        request: {
          id: 'tool-7',
          title: 'Pick one',
          detail: 'Ship it now',
          question: true,
          options: [
            { id: 'choice:0', name: 'Yes', kind: 'allow_once' },
            { id: 'choice:1', name: 'No', kind: 'allow_once' },
            { id: 'office:decline', name: 'Decline', kind: 'reject_once' },
          ],
        },
        answers: [
          { action: 'accept', content: { go: true } },
          { action: 'accept', content: { go: false } },
          { action: 'decline' },
          { action: 'cancel' },
        ],
      });
    });

    it('names each titled choice and answers with its value', () => {
      // Arrange
      const question = translation.elicitedQuestionFrom(
        form({
          plan: {
            type: 'string',
            title: 'Plan',
            description: 'How to go on',
            oneOf: [
              { const: 'a', title: 'Small steps' },
              { const: 'b', title: 'One go' },
            ],
          },
        }),
      )!;

      // Act
      const answer = question.answer({ outcome: 'selected', optionId: 'choice:1' });

      // Assert
      expect({
        names: question.request.options.map((option) => option.name),
        detail: question.request.detail,
        answer,
      }).toEqual({
        names: ['Small steps', 'One go', 'Decline'],
        detail: 'Plan: How to go on',
        answer: { action: 'accept', content: { plan: 'b' } },
      });
    });

    it.each([
      ['a listed value', { type: 'string', enum: ['A', 'B', 'C'], default: 'B' }, 'B'],
      [
        'a titled value',
        {
          type: 'string',
          oneOf: [
            { const: 'a', title: 'Small steps' },
            { const: 'b', title: 'One go' },
          ],
          default: 'b',
        },
        'One go',
      ],
      ['yes', { type: 'boolean', default: true }, 'Yes'],
      ['no', { type: 'boolean', default: false }, 'No'],
    ])('recommends the choice the form picks by default: %s', (_, field, name) => {
      // Act
      const question = translation.elicitedQuestionFrom(form({ pick: field }))!;

      // Assert
      expect(
        question.request.options
          .filter((option) => option.recommended)
          .map((option) => option.name),
      ).toEqual([name]);
    });

    it.each([
      ['no default', { type: 'string', enum: ['A', 'B'] }],
      ['a default that is no choice', { type: 'string', enum: ['A', 'B'], default: 'Z' }],
      ['a default of another type', { type: 'boolean', default: 'yes' }],
      [
        'a default that is a title but no value',
        {
          type: 'string',
          oneOf: [
            { const: 'a', title: 'Small steps' },
            { const: 'b', title: 'One go' },
          ],
          default: 'One go',
        },
      ],
      [
        'a numeric default that is no listed value',
        { type: 'string', enum: ['1', '2'], default: 1 },
      ],
    ])('recommends no choice with %s', (_, field) => {
      // Act
      const question = translation.elicitedQuestionFrom(form({ pick: field }))!;

      // Assert
      expect(question.request.options.some((option) => 'recommended' in option)).toBe(false);
    });

    it('recommends only the first of listed values that repeat the default', () => {
      // Act
      const question = translation.elicitedQuestionFrom(
        form({ pick: { type: 'string', enum: ['A', 'B', 'B'], default: 'B' } }),
      )!;

      // Assert
      expect(
        question.request.options.filter((option) => option.recommended).map((option) => option.id),
      ).toEqual(['choice:1']);
    });

    it('leaves out the detail of a choice with neither title nor description', () => {
      // Act
      const question = translation.elicitedQuestionFrom(form({ ok: { type: 'boolean' } }));

      // Assert
      expect(question?.request).not.toHaveProperty('detail');
    });

    it.each([
      [
        'a page to open',
        { sessionId: 's-1', mode: 'url', message: 'Sign in', elicitationId: 'e', url: 'https://x' },
      ],
      ['two fields', form({ a: { type: 'boolean' }, b: { type: 'boolean' } })],
      ['free text', form({ name: { type: 'string' } })],
    ])('shows no question for %s', (_, params) => {
      // Act
      const question = translation.elicitedQuestionFrom(params);

      // Assert
      expect(question).toBeUndefined();
    });
  });

  describe('the command a permission request would start', () => {
    const startsOf = (rawInput: unknown) =>
      translation.permissionRequestFrom({
        sessionId: 's',
        toolCall: { toolCallId: 't', title: 'Run', kind: 'execute', rawInput },
        options: [],
      }).starts;

    it.each([
      ['a line', { command: 'npm test', description: 'Tests' }, { command: 'npm test', args: [] }],
      [
        'a command and its arguments',
        { command: 'npm', args: ['test'] },
        { command: 'npm', args: ['test'] },
      ],
      [
        'a list of words',
        { command: ['bash', '-lc', 'ls'] },
        { command: 'bash', args: ['-lc', 'ls'] },
      ],
      [
        'a folder and an environment',
        { command: 'ls', cwd: '/tmp', env: { CI: '1' } },
        { command: 'ls', args: [], cwd: '/tmp', env: { CI: '1' } },
      ],
      [
        'an environment as a list',
        { command: 'ls', env: [{ name: 'CI', value: '1' }] },
        { command: 'ls', args: [], env: { CI: '1' } },
      ],
    ])('reads it from %s', (_, rawInput, starts) => {
      // Act
      const read = startsOf(rawInput);

      // Assert
      expect(read).toEqual(starts);
    });

    it.each([
      ['no input', undefined],
      ['no command', { path: '/tmp/a' }],
      ['an empty list of words', { command: [] }],
      ['arguments that are not a list of words', { command: 'npm', args: 'test' }],
      ['arguments under another name', { command: 'npm', flags: ['--force'] }],
      ['arguments beside a list of words', { command: ['npm'], args: ['test'] }],
      ['a folder that is not text', { command: 'ls', cwd: 3 }],
      ['an environment that is not names and values', { command: 'ls', env: 'CI=1' }],
    ])('reads none from %s', (_, rawInput) => {
      // Act
      const read = startsOf(rawInput);

      // Assert
      expect(read).toBeUndefined();
    });

    const shownAs = (title: string, rawInput: unknown, said = 'Runs the tests') =>
      translation.permissionRequestFrom({
        sessionId: 's',
        toolCall: {
          toolCallId: 't',
          title,
          kind: 'execute',
          rawInput,
          content: [{ type: 'content', content: { type: 'text', text: said } }],
        },
        options: [],
      }).starts;

    it('reads it where the card’s title, or its whole text, is the line', () => {
      // Act
      const read = [
        shownAs('npm run test', { command: 'npm', args: ['run', 'test'] }),
        shownAs('`npm test`', { command: 'npm test' }),
        shownAs('Run', { command: 'npm test' }, 'npm test'),
      ].map((starts) => starts?.command);

      // Assert
      expect(read).toEqual(['npm', 'npm test', 'npm test']);
    });

    it('reads none where the line is only one of several in the card’s text', () => {
      // Act
      const read = shownAs('Run', { command: 'npm test' }, 'Do not run:\nnpm test');

      // Assert
      expect(read).toBeUndefined();
    });

    it.each([
      ['the card shows more than the command', 'git push --dry-run', { command: 'git push' }],
      ['the command is not on the card', 'Run tests', { command: 'npm test' }],
      ['an argument is not on the card', 'npm', { command: 'npm', args: ['publish'] }],
      ['the folder is not on the card', 'ls', { command: 'ls', cwd: '/tmp' }],
      ['the environment is not on the card', 'ls', { command: 'ls', env: { CI: '1' } }],
    ])('reads none where %s', (_, title, rawInput) => {
      // Act
      const read = shownAs(title, rawInput);

      // Assert
      expect(read).toBeUndefined();
    });

    it('reads none from an input the card cuts short', () => {
      // Act
      const read = startsOf({ command: `echo ${'x'.repeat(100_000)}` });

      // Assert
      expect(read).toBeUndefined();
    });
  });

  describe('terminals', () => {
    it('takes a command with its environment, folder and limit, or without them', () => {
      // Act
      const full = translation.terminalRunFrom({
        sessionId: 's',
        command: 'npm',
        args: ['test'],
        env: [{ name: 'CI', value: '1' }],
        cwd: '/work',
        outputByteLimit: 100,
      });
      const bare = translation.terminalRunFrom({ sessionId: 's', command: 'ls' });

      // Assert
      expect({ full, bare }).toEqual({
        full: {
          command: 'npm',
          args: ['test'],
          env: { CI: '1' },
          words: { command: 'npm', commandContext: ['npm test', '["test"]'] },
          cwd: '/work',
          outputByteLimit: 100,
        },
        bare: { command: 'ls', args: [], env: {}, words: { command: 'ls' } },
      });
    });

    const windows = new (class extends ACPTranslation {
      protected override readonly platform = 'win32';
    })();
    const carets = { sessionId: 's', command: 'git', args: ['pu^sh', '--for^ce'] };

    it('also reads a command without its carets on Windows, where cmd.exe takes them off', () => {
      // Act
      const split = windows.terminalRunFrom(carets).words;
      const whole = windows.terminalRunFrom({ sessionId: 's', command: 'r^m -rf x' }).words;

      // Assert
      expect({
        split: split.commandContext,
        whole: whole.commandContext,
        caretless: whole.caretless,
      }).toEqual({
        split: expect.arrayContaining(['git pu^sh --for^ce', 'git push --force']),
        whole: ['rm -rf x'],
        caretless: ['rm -rf x'],
      });
    });

    it('reads a command as written elsewhere, and adds nothing on Windows without a caret', () => {
      // Act
      const elsewhere = translation.terminalRunFrom(carets).words.commandContext;
      const plain = windows.terminalRunFrom({ sessionId: 's', command: 'ls' }).words;

      // Assert
      expect({ elsewhere, plain }).toEqual({
        elsewhere: ['git pu^sh --for^ce', '["pu^sh","--for^ce"]'],
        plain: { command: 'ls', otherShell: true },
      });
    });

    it('tells the exit status only once the command has ended', () => {
      // Act
      const outputs = [
        translation.terminalOutputFrom({ output: 'a', truncated: false, exited: false }),
        translation.terminalOutputFrom({ output: 'a', truncated: true, exited: true, exitCode: 1 }),
        translation.terminalOutputFrom({ output: 'a', truncated: false, exited: true }),
      ];

      // Assert
      expect(outputs).toEqual([
        { output: 'a', truncated: false },
        { output: 'a', truncated: true, exitStatus: { exitCode: 1 } },
        { output: 'a', truncated: false, exitStatus: { exitCode: null } },
      ]);
    });
  });

  describe('what command limits find in a terminal request', () => {
    const matching = new TestModels().ruleMatching;
    const own = {
      id: 'made-up',
      kind: 'limit' as const,
      limitOn: 'command' as const,
      title: 'Made up',
      text: 'frobnicate',
      builtIn: false,
      createdAt: '2026-12-12T10:00:00.000Z',
    };
    const RULES = [...BUILT_IN_RULES.filter((rule) => !rule.off), own];

    const found = (command: string, args?: string[]) =>
      matching.brokenLimit(
        RULES,
        {
          toolKind: 'execute',
          title: 'Run a command',
          ...translation.terminalRunFrom({ sessionId: 's', command, ...(args ? { args } : {}) })
            .words,
        },
        '/work/app',
      )?.id;

    it.each([
      ['a whole line', 'git push --force', undefined, 'builtin:force-push'],
      ['a quoted flag', "rm '-rf' x", undefined, 'builtin:wipe'],
      ['a program and its arguments', 'git', ['push', '--force'], 'builtin:force-push'],
      ['a program with its path', '/bin/rm', ['-rf', 'x'], 'builtin:wipe'],
      ['a line given to sh -c', 'sh', ['-c', 'git push --force'], 'builtin:force-push'],
      ['a line given to bash -lc', 'bash', ['-lc', 'cd a && rm -rf b'], 'builtin:wipe'],
      ['quotes inside bash -lc', 'bash', ['-lc', "git push '--force'"], 'builtin:force-push'],
      ['an empty list of arguments', 'sudo ls', [], 'builtin:no-sudo'],
      ['a limit you wrote, on a search pattern', 'grep frobnicate a.txt', undefined, 'made-up'],
      [
        'a commit message sent apart, as in a permission request',
        'git',
        ['commit', '-m', 'why rm -rf is refused'],
        'builtin:wipe',
      ],
    ])('refuses %s', (_name, command, args, rule) => {
      // Act
      const result = found(command, args);

      // Assert
      expect(result).toBe(rule);
    });

    it.each([
      ['a command no limit forbids', 'npm', ['test']],
      ['a search pattern', "grep -rn 'rm -rf' src", undefined],
      ['a commit message', "git commit -m 'docs: why rm -rf is refused'", undefined],
    ])('lets %s through', (_name, command, args) => {
      // Act
      const result = found(command, args);

      // Assert
      expect(result).toBeUndefined();
    });

    it('lets an everyday command with a caret through on Windows', () => {
      // Arrange
      const windows = new (class extends ACPTranslation {
        protected override readonly platform = 'win32';
      })();
      const rawInput = { command: 'git diff HEAD^' };
      const request = windows.permissionRequestFrom({
        sessionId: 's',
        toolCall: { toolCallId: 't', kind: 'execute', title: rawInput.command, rawInput },
        options: [],
      });

      // Act
      const result = matching.brokenLimit(RULES, request, '/work/app');

      // Assert
      expect({ caretless: request.caretless, result: result?.id }).toEqual({
        caretless: ['git diff HEAD'],
        result: undefined,
      });
    });
  });

  describe('probeFrom', () => {
    it('describes the agent, its controls, sign-in methods and resume support', () => {
      const probe = translation.probeFrom(
        {
          protocolVersion: 1,
          agentInfo: { name: 'claude-agent-acp', title: 'Claude Code', version: '0.117.1' },
          agentCapabilities: { loadSession: true },
          authMethods: [
            {
              id: 'claude-ai-login',
              name: 'Claude Subscription',
              description: 'Use Claude subscription',
              type: 'terminal',
            },
            { id: 'key', name: 'API key' },
          ],
        },
        { sessionId: 's1', configOptions: [MODEL_OPTION, EFFORT_OPTION] },
        false,
      );

      expect(probe).toEqual({
        agentName: 'Claude Code',
        agentVersion: '0.117.1',
        models: MODELS,
        efforts: EFFORTS,
        modes: [],
        authMethods: [
          {
            id: 'claude-ai-login',
            name: 'Claude Subscription',
            description: 'Use Claude subscription',
          },
          { id: 'key', name: 'API key' },
        ],
        supportsResume: true,
        needsSignIn: false,
      });
    });

    it('keeps the commands the agent offered', () => {
      const probe = translation.probeFrom({ protocolVersion: 1 }, undefined, false, [
        { name: 'compact' },
      ]);

      expect(probe.commands).toEqual([{ name: 'compact' }]);
    });

    it('describes an agent that says little about itself', () => {
      const probe = translation.probeFrom(
        { protocolVersion: 1, agentInfo: { name: 'gemini', version: '' } },
        undefined,
        true,
      );
      const anonymous = translation.probeFrom(
        { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } },
        undefined,
        false,
      );

      expect(probe).toEqual({
        agentName: 'gemini',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: false,
        needsSignIn: true,
      });
      expect(anonymous).toEqual({
        agentName: 'ACP agent',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
      });
    });
  });
});

/** A limit of the person's own, on a word no other limit names. */
const NO_SHIPPING: Rule = {
  id: 'no-shipping',
  kind: 'limit',
  limitOn: 'command',
  title: 'No shipping',
  text: 'shipit *',
  builtIn: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('ACPTranslation, a request filled in from the call’s earlier reports', () => {
  const matching = new TestModels().ruleMatching;
  const BARE = { sessionId: 's1', toolCall: { toolCallId: 't1' }, options: [] };
  const said = (text: string) => [
    { type: 'content' as const, content: { type: 'text' as const, text } },
  ];

  it('gives the card what the request left out, and the limits the command it lacked', () => {
    // Arrange
    const filled = {
      toolCallId: 't1',
      title: 'mcp.shop.publish',
      rawInput: { command: 'publish' },
      locations: [{ path: '/work/a.ts' }],
    };

    // Act
    const request = translation.permissionRequestFrom(BARE, { toolCall: filled });

    // Assert
    expect(request).toMatchObject({
      title: 'mcp.shop.publish',
      detail: '{\n  "command": "publish"\n}',
      paths: ['/work/a.ts'],
      command: 'publish',
      commandContext: ['mcp.shop.publish', 'Permission requested\n'],
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['its text', { content: said('shipit now') }],
    ['its title', { title: 'shipit now' }],
    ['the tool’s name', { name: 'shipit now' }],
  ])('keeps a limit on what %s says once a command is filled in', (_case, asked) => {
    // Arrange
    const toolCall = { toolCallId: 't1', kind: 'execute' as const, ...asked };
    const filled = { title: 'Run', ...toolCall, rawInput: { command: 'ls' } };

    // Act
    const request = translation.permissionRequestFrom({ ...BARE, toolCall }, { toolCall: filled });

    // Assert
    expect(matching.brokenLimit([NO_SHIPPING], request, '/work')?.id).toBe('no-shipping');
  });

  it('adds nothing to a request that named its command itself', () => {
    // Arrange
    const toolCall = { toolCallId: 't1', title: 'Run', rawInput: { command: 'ls' } };

    // Act
    const request = translation.permissionRequestFrom(
      { ...BARE, toolCall },
      { toolCall: { ...toolCall, locations: [{ path: '/a' }] } },
    );

    // Assert
    expect(request.commandContext).toEqual(['Run']);
  });

  it('adds nothing when the reports filled in nothing the limits read', () => {
    // Act
    const request = translation.permissionRequestFrom(BARE, { toolCall: { toolCallId: 't1' } });

    // Assert
    expect(request).toEqual(translation.permissionRequestFrom(BARE));
  });
});

describe('ACPTranslation, what a request says as asked and as filled in', () => {
  const policy = new TestModels().permissionPolicy;
  const asked = (toolCall: Partial<acp.ToolCallUpdate>) => ({
    sessionId: 's1',
    toolCall: { toolCallId: 't1', ...toolCall },
    options: [],
  });

  it.each<[string, string, 'shape' | 'schedule']>([
    ['rules_add', 'Add a limit', 'shape'],
    ['schedule_repeat', 'Every morning', 'schedule'],
  ])('keeps the words of a bare %s beside a title its reports give', (name, title, kind) => {
    // Arrange
    const params = asked({ name });

    // Act
    const request = translation.permissionRequestFrom(params, {
      toolCall: { ...params.toolCall, title },
    });

    // Assert
    expect(request).toMatchObject({ title, asAsked: { title: name } });
    expect(policy.actionKindOf({ ...request, ...request.asAsked }, false)).toBe(kind);
  });

  it('keeps the text it was asked with beside input its reports give', () => {
    // Arrange
    const params = asked({ title: 'Run' });

    // Act
    const request = translation.permissionRequestFrom(params, {
      toolCall: { ...params.toolCall, rawInput: { command: 'ls' } },
    });

    // Assert
    expect(request.asAsked).toEqual({ title: 'Run' });
  });

  it('says nothing of it when the reports change no words', () => {
    // Arrange
    const params = asked({
      title: 'Edit',
      content: [{ type: 'content', content: { type: 'text', text: 'why' } }],
    });

    // Act
    const request = translation.permissionRequestFrom(params, {
      toolCall: { ...params.toolCall, locations: [{ path: '/a' }] },
    });

    // Assert
    expect(request).not.toHaveProperty('asAsked');
  });

  it.each<['edit' | 'execute']>([['edit'], ['execute']])(
    'names the %s kind of a bare request as reported, not as its own',
    (reportedKind) => {
      // Arrange
      const params = asked({});

      // Act
      const request = translation.permissionRequestFrom(params, {
        toolCall: { ...params.toolCall, locations: [{ path: '/work/.env' }] },
        reportedKind,
      });

      // Assert
      expect(request).toMatchObject({ reportedKind, paths: ['/work/.env'] });
      expect(request).not.toHaveProperty('toolKind');
    },
  );

  it('is marked partly unread when a report was too long to keep', () => {
    // Arrange
    const params = asked({ title: 'Run' });

    // Act
    const request = translation.permissionRequestFrom(params, {
      toolCall: params.toolCall,
      tooLong: true,
    });

    // Assert
    expect(request.partlyUnread).toBe(true);
  });

  it('is not marked so otherwise', () => {
    // Act
    const request = translation.permissionRequestFrom(asked({ rawInput: { command: 'ls' } }));

    // Assert
    expect(request).not.toHaveProperty('partlyUnread');
  });
});

describe('ACPTranslation, how a tool’s input is written on the card', () => {
  const matching = new TestModels().ruleMatching;
  const requestFor = (rawInput: unknown) =>
    translation.permissionRequestFrom({
      sessionId: 's1',
      toolCall: { toolCallId: 't1', title: 'Send', rawInput },
      options: [],
    });
  /** An input whose compact writing has this many characters. */
  const ofCompactLength = (length: number) => ({
    a: 'x'.repeat(length - JSON.stringify({ a: '', b: 1 }).length),
    b: 1,
  });

  it('indents it, so that it can be read', () => {
    // Act
    const request = requestFor({ to: 'ada', body: 'hi' });

    // Assert
    expect(request.detail).toBe('{\n  "to": "ada",\n  "body": "hi"\n}');
  });

  it('lets a limit read as much of a long input as one line holds', () => {
    // Arrange
    const limit: Rule = { ...NO_SHIPPING, text: '*"zz": "shipit"*' };
    // Indented, the last field falls past what the card holds; on one line it does not.
    const rawInput = {
      ...Object.fromEntries(Array.from({ length: 150 }, (_, at) => [`k${1000 + at}`, 1])),
      zz: 'shipit',
    };

    // Act
    const request = requestFor(rawInput);

    // Assert
    expect(request.detail).not.toContain('shipit');
    expect(matching.brokenLimit([limit], { ...request, toolKind: 'execute' }, '/work')?.id).toBe(
      'no-shipping',
    );
  });

  it('gives the limits the line of a long input that names no title and no value', () => {
    // Arrange
    const rawInput = Object.fromEntries(Array.from({ length: 300 }, (_, at) => [`k${at}`, '']));

    // Act
    const request = translation.permissionRequestFrom({
      sessionId: 's1',
      toolCall: { toolCallId: 't1', rawInput },
      options: [],
    });

    // Assert
    expect(request.commandContext).toEqual([expect.stringMatching(/^\n\{ "k0": ""/)]);
  });

  it.each<[string, Partial<acp.ToolCallUpdate>]>([
    ['there is no input', {}],
    [
      'its input is nested too deeply to write',
      { rawInput: JSON.parse(`${'['.repeat(100)}${']'.repeat(100)}`) },
    ],
  ])('gives the limits no line of a long text when %s', (_case, more) => {
    // Arrange
    const content = [
      { type: 'content' as const, content: { type: 'text' as const, text: 'x'.repeat(5000) } },
    ];

    // Act
    const request = translation.permissionRequestFrom({
      sessionId: 's1',
      toolCall: { toolCallId: 't1', title: 'Send', content, ...more },
      options: [],
    });

    // Assert
    expect(request.commandContext?.filter((text) => text.startsWith('Send\n')) ?? []).toEqual([]);
  });

  it.each<[string, number, string]>([
    ['indents input just under 20,000 compact characters', 19_999, '{\n  "a": "x'],
    ['writes input of 20,000 compact characters on one line', 20_000, '{ "a": "x'],
  ])('%s', (_case, length, start) => {
    // Act
    const request = requestFor(ofCompactLength(length));

    // Assert
    expect(request.detail?.startsWith(start)).toBe(true);
  });

  it('says how much of a long text the card leaves out', () => {
    // Arrange
    const rawInput = { body: 'x'.repeat(5000) };

    // Act
    const request = requestFor(rawInput);

    // Assert
    expect([request.detail?.length, request.detail?.endsWith('…'), request.detailCut]).toEqual([
      2000,
      true,
      JSON.stringify(rawInput, null, 2).length - 1999,
    ]);
    expect(request.wholeDetail).toBe(JSON.stringify(rawInput, null, 2));
  });

  it('says nothing of a cut for a text shown whole', () => {
    // Act
    const request = requestFor({ body: 'x' });

    // Assert
    expect(request).not.toHaveProperty('detailCut');
    expect(request).not.toHaveProperty('wholeDetail');
  });
});

describe('ACPTranslation, input nested deeply', () => {
  const matching = new TestModels().ruleMatching;
  const nested = (levels: number, value: unknown) => {
    let held = value;
    for (let level = 0; level < levels; level += 1) held = [held];
    return held;
  };
  const params = (rawInput: unknown) => ({
    sessionId: 's1',
    toolCall: { toolCallId: 't1', title: 'Run', kind: 'execute' as const, rawInput },
    options: [],
  });
  const DEEP = { script: nested(100_000, ['shipit', 'now']) };

  it('shows its words on the card, not written out level by level', () => {
    // Act
    const request = translation.permissionRequestFrom(params(DEEP));

    // Assert
    expect([request.detail, request.partlyUnread]).toEqual(['script shipit now', true]);
  });

  it('still shows the limits the command it holds', () => {
    // Arrange
    const rawInput = { command: 'ls', extra: nested(100, ['shipit', 'now']) };

    // Act
    const request = translation.permissionRequestFrom(params(rawInput));

    // Assert
    expect(matching.brokenLimit([NO_SHIPPING], request, '/work')?.id).toBe('no-shipping');
  });

  it('leaves out no key or value of it, however empty', () => {
    // Act
    const request = translation.permissionRequestFrom(
      params({ 'shipit now': null, timeout: 9, rest: nested(100, '') }),
    );

    // Assert
    expect(request.detail).toBe('shipit now null timeout 9 rest ');
  });

  it('never takes it for a command already asked about', () => {
    // Act
    const request = translation.permissionRequestFrom(
      params({ command: 'ls', extra: nested(100, 1) }),
    );

    // Assert
    expect(request).not.toHaveProperty('starts');
  });

  it('gives the reviewer none of it, and says so, so that the person is asked', () => {
    // Act
    const reviewInput = translation.reviewInputFrom(params(DEEP));

    // Assert
    expect(reviewInput).toEqual({ title: 'Run', unread: true });
  });

  it('indents input within the limit, its words apart', () => {
    // Act
    const request = translation.permissionRequestFrom(
      params({ script: 'say hi', all: [true, 'a\nb'], none: {} }),
    );

    // Assert
    expect(request.detail).toBe(
      '{\n  "script": "say hi",\n  "all": [\n    true,\n    "a\\nb"\n  ],\n  "none": {}\n}',
    );
  });
});

describe('ACPTranslation, a card asked by its id alone', () => {
  const models = new TestModels();
  const asked = (rawInput: Record<string, unknown>) => {
    const params = {
      sessionId: 's1',
      toolCall: { toolCallId: 't1' },
      options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' as const }],
    };
    const toolCall = { ...params.toolCall, title: 'Run', rawInput };
    const request = translation.permissionRequestFrom(params, {
      toolCall,
      reportedKind: 'execute',
    });
    const input = translation.reviewInputFrom({ ...params, toolCall });
    return { request, digest: models.exactRequests.ofRequest(request, input, "floor's folder") };
  };

  it('shows what runs and offers “Always” on it', () => {
    // Act
    const { request, digest } = asked({ command: 'npm test' });

    // Assert
    expect([request.detail, typeof digest]).toEqual([
      JSON.stringify({ command: 'npm test' }, null, 2),
      'string',
    ]);
  });

  it('offers none where the card cannot show it whole', () => {
    // Act
    const { request, digest } = asked({ command: `echo ${'x'.repeat(3_000)}` });

    // Assert
    expect([request.detailCut === undefined, digest]).toEqual([false, undefined]);
  });

  it('keeps one digest for a plain request however its card lays out the text', () => {
    // Arrange
    const toolCall = {
      toolCallId: 't1',
      title: 'Run',
      kind: 'execute' as const,
      rawInput: { command: 'npm test', timeout: 5 },
    };
    const params = {
      sessionId: 's1',
      toolCall,
      options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' as const }],
    };
    const request = translation.permissionRequestFrom(params);
    const input = translation.reviewInputFrom(params);

    // Act
    const digests = [request.detail, JSON.stringify(toolCall.rawInput)].map((detail) =>
      models.exactRequests.ofRequest({ ...request, detail: detail! }, input, "floor's folder"),
    );

    // Assert
    expect([typeof digests[0], digests[1]]).toEqual(['string', digests[0]]);
  });
});

describe('ACPTranslation, a request that says no kind, under a path limit', () => {
  const matching = new TestModels().ruleMatching;
  const limit: Rule = {
    id: 'secrets',
    kind: 'limit',
    title: 'Secrets',
    text: '**/.env',
    limitOn: 'path',
    builtIn: false,
    createdAt: '2026-12-12T10:00:00.000Z',
  };
  const withInput = { rawInput: { path: '/work/.env', content: 'x' } };
  const withDiff = {
    content: [{ type: 'diff' as const, path: '/work/.env', oldText: 'a', newText: 'b' }],
  };

  it.each<[string, Partial<acp.ToolCallUpdate>]>([
    ['no kind and an input', withInput],
    ['no kind and a diff', withDiff],
    ['a null kind and an input', { kind: null, ...withInput }],
    ['a null kind and a diff', { kind: null, ...withDiff }],
  ])('is refused with %s', (_, toolCall) => {
    // Arrange
    const params = {
      sessionId: 's1',
      toolCall: { toolCallId: 't1', locations: [{ path: '/work/.env' }], ...toolCall },
      options: [],
    };
    const request = translation.permissionRequestFrom(params);
    const reviewInput = translation.reviewInputFrom(params);

    // Act
    const broken = matching.brokenLimit([limit], { ...request, reviewInput }, '/work');

    // Assert
    expect(broken?.id).toBe('secrets');
  });
});
