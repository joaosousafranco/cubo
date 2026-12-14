import { describe, expect, it } from 'vitest';

import { aFloor, aStaffMember, aTask } from '../../../test/builders';
import { TEST_NOW } from '../../../test/TestSystem';
import type { Connector } from '../connector/Connector';
import type { Playbook } from '../playbook/Playbook';
import type { Rule } from '../rule/Rule';
import {
  moveConnector,
  movedId,
  movedIds,
  moveFloor,
  movePlaybook,
  moveRule,
  moveStaff,
  moveTask,
  type TypeMoves,
} from './TypeMoves';

const MOVES: TypeMoves = new Map([
  ['software-engineer', 'software-engineer'],
  ['tester', 'automation-qa'],
]);

const rule = (overrides: Partial<Rule> = {}): Rule => ({
  id: 'rule-1',
  kind: 'instruction',
  title: 'Tests',
  text: 'Write tests.',
  builtIn: false,
  createdAt: TEST_NOW,
  ...overrides,
});

const connector = (overrides: Partial<Connector> = {}): Connector => ({
  id: 'conn-1',
  name: 'Issues',
  kind: 'openapi',
  address: 'https://issues.example/openapi.json',
  signIn: { kind: 'bearer' },
  writes: 'off',
  operations: [],
  createdAt: TEST_NOW,
  ...overrides,
});

const PLAYBOOK_TEXT = `---
name: bug-fix
title: Bug fix
description: Fix it.
---

## Reproduce
Who: tester

Show it.

## Approve
Who: you

Look.
`;

const playbook = (): Playbook => ({
  id: 'bug-fix',
  title: 'Bug fix',
  description: 'Fix it.',
  floors: 'any',
  sendBack: 2,
  steps: [
    { title: 'Reproduce', who: { kind: 'agentType', agentTypeId: 'tester' }, instructions: 'Show it.' },
    { title: 'Approve', who: { kind: 'you' }, instructions: 'Look.' },
  ],
  text: PLAYBOOK_TEXT,
  builtIn: true,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
});

describe('TypeMoves', () => {
  it('gives the id a type goes by now, and leaves an id that did not move', () => {
    // Arrange
    const ids = ['software-engineer', 'software-engineer', 'designer'];

    // Act
    const moved = movedIds(ids, MOVES);
    const kept = movedId('designer', MOVES);

    // Assert
    expect({ moved, kept }).toEqual({ moved: ['software-engineer', 'designer'], kept: 'designer' });
  });

  it('moves a person to the new id', () => {
    // Arrange
    const member = aStaffMember({ agentTypeId: 'software-engineer' });

    // Act
    const moved = moveStaff(member, MOVES);

    // Assert
    expect(moved).toEqual({ ...member, agentTypeId: 'software-engineer' });
  });

  it("moves a floor's departments, removed types and dials, and leaves what names no type", () => {
    // Arrange
    const floor = aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet', defaultAgentTypeId: 'software-engineer' },
        { id: 'dep-2', name: 'Ops', color: 'amber' },
      ],
      hiddenTypes: ['tester', 'designer'],
      typeDials: { 'software-engineer': 'autopilot', designer: 'careful' },
    });

    // Act
    const moved = moveFloor(floor, MOVES);
    const plain = moveFloor(aFloor({ departments: [] }), MOVES);

    // Assert
    expect({ moved, plain }).toEqual({
      moved: {
        ...floor,
        departments: [
          { id: 'dep-1', name: 'Engineering', color: 'violet', defaultAgentTypeId: 'software-engineer' },
          { id: 'dep-2', name: 'Ops', color: 'amber' },
        ],
        hiddenTypes: ['automation-qa', 'designer'],
        typeDials: { 'software-engineer': 'autopilot', designer: 'careful' },
      },
      plain: aFloor({ departments: [] }),
    });
  });

  it("moves a task and its playbook's steps", () => {
    // Arrange
    const steps = playbook().steps;
    const task = aTask({
      agentTypeId: 'software-engineer',
      playbook: {
        playbookId: 'bug-fix',
        title: 'Bug fix',
        steps,
        step: 0,
        sentBack: 0,
        maxSendBacks: 2,
        state: 'running',
        done: [],
        touches: 0,
      },
    });

    // Act
    const moved = moveTask(task, MOVES);
    const plain = moveTask(aTask({ agentTypeId: 'designer' }), MOVES);

    // Assert
    expect({ moved: moved.agentTypeId, who: moved.playbook?.steps.map((step) => step.who), plain }).toEqual({
      moved: 'software-engineer',
      who: [{ kind: 'agentType', agentTypeId: 'automation-qa' }, { kind: 'you' }],
      plain: aTask({ agentTypeId: 'designer' }),
    });
  });

  it("moves a rule's and a connector's types, and leaves those for every type", () => {
    // Arrange
    const forType = rule({ agentTypeId: 'tester' });
    const limited = connector({ agentTypeIds: ['software-engineer', 'software-engineer'] });

    // Act
    const moved = [moveRule(forType, MOVES), moveConnector(limited, MOVES)];
    const kept = [moveRule(rule(), MOVES), moveConnector(connector(), MOVES)];

    // Assert
    expect({ moved, kept }).toEqual({
      moved: [
        { ...forType, agentTypeId: 'automation-qa' },
        { ...limited, agentTypeIds: ['software-engineer'] },
      ],
      kept: [rule(), connector()],
    });
  });

  it("moves a playbook's steps and the Who lines of its PLAYBOOK.md", () => {
    // Arrange
    const book = playbook();

    // Act
    const moved = movePlaybook(book, MOVES);

    // Assert
    expect({ text: moved.text, who: moved.steps.map((step) => step.who) }).toEqual({
      text: PLAYBOOK_TEXT.replace('Who: tester', 'Who: automation-qa'),
      who: [{ kind: 'agentType', agentTypeId: 'automation-qa' }, { kind: 'you' }],
    });
  });
});
