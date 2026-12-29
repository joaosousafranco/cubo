import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { BUILT_IN_PLAYBOOKS } from './BuiltInPlaybooks';
import { InvalidPlaybookFailure } from './InvalidPlaybookFailure';
import { OfficeAddressRefusedFailure } from './OfficeAddressRefusedFailure';
import { AUTO_PLAYBOOK, MAX_HANDOVER, MAX_PLAYBOOK_TEXT } from './Playbook';

const models = new TestModels();

const TYPES = BUILT_IN_AGENT_TYPES.map((type) => type.id);
const NOW = '2026-12-12T10:00:00.000Z';

const TEXT = `---
name: bug-fix
title: Bug fix
description: Fixes a bug.
floors: git
send-back: 1
---

Anything before the first step is left out.

## 1. Reproduce
Who: automation-qa

Write a failing test.

## Fix
who: software-engineer
GATE: checks
Make it pass.

## Approve
Who: You
`;

const [MANIFEST] = models.playbookRules.parsePlaybook(TEXT, TYPES);
const STARTED = models.playbookRules.startPlaybook(MANIFEST!);

describe('PlaybookRules', () => {
  describe('parsePlaybook', () => {
    it('reads the frontmatter and a step per section, with who does it, its gate and its instructions', () => {
      // Assert
      expect(MANIFEST).toEqual({
        id: 'bug-fix',
        title: 'Bug fix',
        description: 'Fixes a bug.',
        floors: 'git',
        sendBack: 1,
        steps: [
          {
            title: 'Reproduce',
            who: { kind: 'agentType', agentTypeId: 'automation-qa' },
            instructions: 'Write a failing test.',
          },
          {
            title: 'Fix',
            who: { kind: 'agentType', agentTypeId: 'software-engineer' },
            gate: 'checks',
            instructions: 'Make it pass.',
          },
          { title: 'Approve', who: { kind: 'you' }, instructions: '' },
        ],
      });
    });

    it('takes the name as the title, any floor and two send-backs when left out', () => {
      // Act
      const [read] = models.playbookRules.parsePlaybook(
        '﻿---\r\nname: quick\r\ndescription: Quick.\r\n---\r\n## Do\r\nWho: software-engineer\r\n',
        TYPES,
      );

      // Assert
      expect(read).toMatchObject({ title: 'quick', floors: 'any', sendBack: 2 });
    });

    it('reads every playbook the office comes with', () => {
      // Act
      const read = BUILT_IN_PLAYBOOKS.map(({ id, text }) => [
        id,
        models.playbookRules.parsePlaybook(text, TYPES)[0]?.id,
      ]);

      // Assert
      expect(read).toEqual(BUILT_IN_PLAYBOOKS.map(({ id }) => [id, id]));
    });

    const front = (fields: string) => `---\n${fields}\n---\n`;
    const STEP = '## Do\nWho: software-engineer\n';

    it.each([
      [
        'x'.repeat(MAX_PLAYBOOK_TEXT + 1),
        `A playbook has at most ${MAX_PLAYBOOK_TEXT} characters.`,
      ],
      [
        '## Do',
        'A playbook starts with frontmatter between two "---" lines, with its name, title and description.',
      ],
      [
        front('name: Bad Name\ndescription: x') + STEP,
        "A playbook's name is its id: lower-case letters, digits and single hyphens, at most 64.",
      ],
      [
        front(`name: a\ntitle: ${'x'.repeat(61)}\ndescription: x`) + STEP,
        "A playbook's title has at most 60 characters.",
      ],
      [
        front('description: x') + STEP,
        "A playbook's name is its id: lower-case letters, digits and single hyphens, at most 64.",
      ],
      [
        front('name: a') + STEP,
        'A playbook needs a description of what it is for, at most 300 characters.',
      ],
      [
        front('name: a\ndescription: x\nfloors: cloud') + STEP,
        'Say the floors it is for as "any", "git" or "folder".',
      ],
      [
        front('name: a\ndescription: x\nsend-back: 9') + STEP,
        '"send-back" is a whole number from 0 to 5.',
      ],
      [
        front('name: a\ndescription: x'),
        'A playbook has 1 to 10 steps, each under a "## " heading.',
      ],
      [
        `${front('name: a\ndescription: x')}${'## S\nWho: software-engineer\n'.repeat(11)}`,
        'A playbook has 1 to 10 steps, each under a "## " heading.',
      ],
      [
        `${front('name: a\ndescription: x')}## 1.\nWho: software-engineer`,
        "A step's title has 1 to 60 characters.",
      ],
      [
        `${front('name: a\ndescription: x')}## Do\nJust do it.`,
        'Say who does "Do": an agent type\'s id, or "you".',
      ],
      [
        `${front('name: a\ndescription: x')}## Do\nWho: pilot`,
        '"Do" is for "pilot", which is not an agent type of the office.',
      ],
      [
        `${front('name: a\ndescription: x')}## Do\nWho: software-engineer\nGate:`,
        'A gate names a check of the floor\'s rules in 1 to 80 characters, or "checks".',
      ],
      [
        `${front('name: a\ndescription: x')}## Do\nWho: you`,
        'The first step is for an agent type: someone has to start the work.',
      ],
    ])('refuses %#', (text, message) => {
      // Act
      const [, failure] = models.playbookRules.parsePlaybook(text, TYPES);

      // Assert
      expect(failure).toEqual(new InvalidPlaybookFailure(message));
    });
  });

  it('starts with the first step under way, for its agent type', () => {
    // Act
    const type = [
      models.playbookRules.firstType(MANIFEST!),
      models.playbookRules.firstType({ steps: [] }),
      models.playbookRules.stepType({ ...STARTED, step: 1 }),
      models.playbookRules.stepType({ ...STARTED, step: 2 }),
    ];

    // Assert
    expect({ type, started: STARTED }).toEqual({
      type: ['automation-qa', '', 'software-engineer', ''],
      started: {
        playbookId: 'bug-fix',
        title: 'Bug fix',
        steps: MANIFEST!.steps,
        step: 0,
        sentBack: 0,
        maxSendBacks: 1,
        state: 'running',
        done: [],
        touches: 0,
      },
    });
  });

  it('briefs the person of a step with the playbook, their step, what was handed over and how it moves on', () => {
    // Arrange
    const fixing = models.playbookRules.gatePassed(STARTED, undefined, {
      at: NOW,
      staffId: 'tess',
      handover: ' The test fails. ',
    });

    // Act
    const briefs = [
      models.playbookRules.stepBrief(STARTED),
      models.playbookRules.stepBrief(fixing),
      models.playbookRules.stepBrief({
        ...fixing,
        steps: [fixing.steps[0]!, { ...fixing.steps[1]!, instructions: '' }],
        handover: undefined,
      }),
    ];

    // Assert
    expect(briefs).toEqual([
      'This task follows the playbook “Bug fix”: 1. Reproduce (automation-qa), 2. Fix (software-engineer), 3. Approve (you).\n\nYou do step 1 of 3: Reproduce.\n\nWrite a failing test.\n\nWhen your step is done, end your turn saying what you did: the office then moves the work on.',
      'This task follows the playbook “Bug fix”: 1. Reproduce (automation-qa), 2. Fix (software-engineer), 3. Approve (you).\n\nYou do step 2 of 3: Fix.\n\nMake it pass.\n\nWhoever did “Reproduce” handed the work over with:\nThe test fails.\n\nWhen your step is done, end your turn saying what you did: the office then checks every check of the floor’s rules and moves the work on, or sends it back to you. You need not run those checks first: run the tests that cover your step.',
      'This task follows the playbook “Bug fix”: 1. Reproduce (automation-qa), 2. Fix (software-engineer).\n\nYou do step 2 of 2: Fix.\n\nWhen your step is done, end your turn saying what you did: the office then checks every check of the floor’s rules and moves the work on, or sends it back to you. You need not run those checks first: run the tests that cover your step.',
    ]);
  });

  it('names the check a step’s gate takes', () => {
    // Act
    const brief = models.playbookRules.stepBrief({
      ...STARTED,
      steps: [{ ...STARTED.steps[0]!, gate: 'Unit tests' }],
    });

    // Assert
    expect(brief).toContain(
      'the office then checks “Unit tests” and moves the work on, or sends it back to you. You need not run those checks first: run the tests that cover your step.',
    );
  });

  it('moves on when a gate passes, keeping the last of what was handed over, and comes to you at your seat', () => {
    // Act
    const fixing = models.playbookRules.gatePassed(STARTED, undefined, {
      at: NOW,
      staffId: 'tess',
      handover: 'x'.repeat(MAX_HANDOVER + 5),
    });
    const yours = models.playbookRules.gatePassed(
      fixing,
      { passed: true, output: 'ok' },
      { at: NOW, handover: '  ' },
    );

    // Assert
    expect({
      fixing: [fixing.step, fixing.state, fixing.handover?.length, fixing.done],
      yours: [yours.step, yours.state, yours.handover, yours.done[1]],
    }).toEqual({
      fixing: [1, 'running', MAX_HANDOVER, [{ step: 0, at: NOW, sentBack: 0, staffId: 'tess' }]],
      yours: [
        2,
        'yourStep',
        undefined,
        { step: 1, at: NOW, sentBack: 0, gate: { passed: true, output: 'ok' } },
      ],
    });
  });

  it('sends work back while it may, then comes to you; you send it back again or move it on, and it is done', () => {
    // Arrange
    const fixing = models.playbookRules.gatePassed(STARTED, undefined, { at: NOW });

    // Act
    const once = models.playbookRules.gateFailed(fixing, 'red');
    const blocked = models.playbookRules.gateFailed(once.playbook, 'still red');
    const again = models.playbookRules.sentBackByYou(blocked.playbook);
    const onward = models.playbookRules.movedOnByYou(blocked.playbook, { at: NOW, staffId: 'dev' });
    const done = models.playbookRules.movedOnByYou(onward, { at: NOW });

    // Assert
    expect({
      once: [
        once.sendBack,
        once.playbook.sentBack,
        models.playbookRules.sentBackMessage(once.playbook, 'red'),
      ],
      blocked: [
        blocked.sendBack,
        blocked.playbook.state,
        blocked.playbook.blockedBy,
        blocked.playbook.touches,
      ],
      again: [again.state, again.sentBack, again.blockedBy],
      onward: [onward.state, onward.blockedBy, onward.done.at(-1)],
      done: [done.state, done.step],
    }).toEqual({
      once: [
        true,
        1,
        'The gate of “Fix” did not pass, so the work comes back to you (1 of 1):\nred\n\nFix it, then end your turn again.',
      ],
      blocked: [false, 'blocked', 'still red', 1],
      again: ['running', 0, undefined],
      onward: [
        'yourStep',
        undefined,
        { step: 1, at: NOW, sentBack: 1, staffId: 'dev', byYou: true },
      ],
      done: ['done', 2],
    });
  });

  it('is under way until it is done, and a task without one has none under way', () => {
    // Act
    const under = [
      models.playbookRules.playbookUnderWay({ playbook: STARTED }),
      models.playbookRules.playbookUnderWay({ playbook: { ...STARTED, state: 'done' } }),
      models.playbookRules.playbookUnderWay({}),
    ];

    // Assert
    expect(under).toEqual([true, false, false]);
  });

  it('gets stuck when a step cannot be done, and tells the person you sent it back to what stopped it', () => {
    // Act
    const stuck = models.playbookRules.playbookStuck(STARTED, 'No tester.');
    const message = models.playbookRules.sentBackAgainMessage(STARTED, 'red');

    // Assert
    expect({ stuck: [stuck.state, stuck.blockedBy, stuck.touches], message }).toEqual({
      stuck: ['blocked', 'No tester.', 1],
      message:
        'You sent “Reproduce” back, with 1 more tries at its gate. It stopped at:\nred\n\nFix it, then end your turn again.',
    });
  });

  it('tells the person a refused check is sent back to that the office’s own address stopped it', () => {
    // Act
    const message = models.playbookRules.sentBackAgainMessage(STARTED, '✗ Ping', [
      { check: 'Ping', why: { kind: 'officeAddress' } },
    ]);

    // Assert
    expect(message).toContain(`✗ Ping\n“Ping”: ${new OfficeAddressRefusedFailure().explanation}`);
  });

  it('is for any floor, git repositories only, or plain folders only', () => {
    // Arrange
    const git = { git: { baseBranch: 'main' } };

    // Act
    const fits = [
      models.playbookRules.fitsFloor({ floors: 'any' }, {}),
      models.playbookRules.fitsFloor({ floors: 'git' }, git),
      models.playbookRules.fitsFloor({ floors: 'git' }, {}),
      models.playbookRules.fitsFloor({ floors: 'folder' }, {}),
      models.playbookRules.fitsFloor({ floors: 'folder' }, git),
    ];

    // Assert
    expect(fits).toEqual([true, true, false, true, false]);
  });

  it('asks which playbook fits a task, and reads the one the answer names', () => {
    // Act
    const instruction = models.playbookRules.playbookChoiceInstruction('Fix the login', [
      MANIFEST!,
    ]);
    const choices = [
      models.playbookRules.parsePlaybookChoice('`bug-fix`.', ['bug-fix']),
      models.playbookRules.parsePlaybookChoice('none', ['bug-fix']),
      models.playbookRules.parsePlaybookChoice('**Feature**', ['bug-fix']),
    ];

    // Assert
    expect({ auto: AUTO_PLAYBOOK, instruction, choices }).toEqual({
      auto: 'auto',
      instruction:
        'The user gave the office this task:\n<task>\nFix the login\n</task>\n\nThe office follows a playbook when one fits the work. These are its playbooks:\n- bug-fix: Bug fix. Fixes a bug.\n\nAnswer with the id of the playbook that fits the task best, or "none" when none of them fits it well. Answer with the id alone.',
      choices: ['bug-fix', undefined, undefined],
    });
  });

  it('keeps a record of the tasks that followed it: how many, how many got to the end, alone, and their tokens', () => {
    // Arrange
    const done = { ...STARTED, state: 'done' as const };
    const tasks = [
      { playbook: done, tokens: 100 },
      { playbook: { ...done, touches: 1 }, tokens: 301 },
      { playbook: done },
      { playbook: STARTED, tokens: 9000 },
      { playbook: { ...done, playbookId: 'other' }, tokens: 5 },
      {},
    ];

    // Act
    const records = [
      models.playbookRules.playbookRecord('bug-fix', tasks),
      models.playbookRules.playbookRecord('bug-fix', tasks.slice(0, 2)),
      models.playbookRules.playbookRecord('none', tasks),
    ];

    // Assert
    expect(records).toEqual([
      { runs: 4, done: 3, untouched: 2, medianTokens: 100 },
      { runs: 2, done: 2, untouched: 1, medianTokens: 201 },
      { runs: 0, done: 0, untouched: 0 },
    ]);
  });
});
