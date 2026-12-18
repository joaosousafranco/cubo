import type { StaffingCheckView } from '@cubo/contract/contract/OfficeSnapshot';

import { describeCheck } from './StaffingCheck';

const base = {
  agentTypeId: 'software-engineer',
  ofType: 0,
  ofTypeWorking: 0,
  peopleWorking: 1,
  limit: 3,
};
const assign = { kind: 'assign', staffId: 'staff-1', staffName: 'Ada' } as const;
const hire = {
  kind: 'hire',
  name: 'Zeno',
  departmentName: 'Engineering',
  newDepartment: false,
} as const;

describe('describeCheck', () => {
  it.each<[string, StaffingCheckView, unknown]>([
    [
      'someone free',
      { ...base, ofType: 1, decision: assign },
      {
        tone: 'assign',
        title: { key: 'check.assign', params: { name: 'Ada' } },
        submit: { key: 'check.submitAssign', params: { name: 'Ada' } },
      },
    ],
    [
      'one free among several',
      { ...base, ofType: 3, ofTypeWorking: 2, decision: assign },
      {
        tone: 'assign',
        title: { key: 'check.assign', params: { name: 'Ada' } },
        detail: {
          key: 'check.typeCount',
          params: { working: 2, total: 3, type: 'Software Engineer' },
        },
        submit: { key: 'check.submitAssign', params: { name: 'Ada' } },
      },
    ],
    [
      'the only one, already working',
      { ...base, ofType: 1, ofTypeWorking: 1, decision: assign },
      {
        tone: 'assign',
        title: { key: 'check.assignAlongside', params: { name: 'Ada' } },
        submit: { key: 'check.submitAssign', params: { name: 'Ada' } },
      },
    ],
    [
      'a chosen person with nobody else of the type',
      { ...base, decision: assign },
      {
        tone: 'assign',
        title: { key: 'check.assign', params: { name: 'Ada' } },
        submit: { key: 'check.submitAssign', params: { name: 'Ada' } },
      },
    ],
    [
      'a first hire',
      { ...base, decision: hire },
      {
        tone: 'hire',
        title: { key: 'check.hireNoneYet', params: { type: 'Software Engineer' } },
        detail: {
          key: 'check.hireWho',
          params: { name: 'Zeno', type: 'Software Engineer', department: 'Engineering' },
        },
        submit: { key: 'check.submitHire', params: { name: 'Zeno' } },
      },
    ],
    [
      'a hire next to the only one',
      { ...base, ofType: 1, ofTypeWorking: 1, decision: { ...hire, newDepartment: true } },
      {
        tone: 'hire',
        title: {
          key: 'check.hireOneWorking',
          params: { working: 1, total: 1, type: 'Software Engineer' },
        },
        detail: {
          key: 'check.hireWhoNewDepartment',
          params: { name: 'Zeno', type: 'Software Engineer', department: 'Engineering' },
        },
        submit: { key: 'check.submitHire', params: { name: 'Zeno' } },
      },
    ],
    [
      'a hire when all are working',
      { ...base, ofType: 2, ofTypeWorking: 2, decision: hire },
      {
        tone: 'hire',
        title: {
          key: 'check.hireAllWorking',
          params: { working: 2, total: 2, type: 'Software Engineer' },
        },
        detail: {
          key: 'check.hireWho',
          params: { name: 'Zeno', type: 'Software Engineer', department: 'Engineering' },
        },
        submit: { key: 'check.submitHire', params: { name: 'Zeno' } },
      },
    ],
    [
      'the queue, for a person',
      {
        ...base,
        peopleWorking: 3,
        decision: { kind: 'queue', staffId: 'staff-1', staffName: 'Ada' },
      },
      {
        tone: 'queue',
        title: { key: 'check.queueLimit', params: { working: 3, limit: 3 } },
        detail: { key: 'check.queueWaitsFor', params: { name: 'Ada' } },
        submit: { key: 'check.submitQueue', params: {} },
      },
    ],
    [
      'the queue, for the first free one',
      { ...base, peopleWorking: 3, decision: { kind: 'queue' } },
      {
        tone: 'queue',
        title: { key: 'check.queueLimit', params: { working: 3, limit: 3 } },
        detail: { key: 'check.queueWaitsForType', params: { type: 'Software Engineer' } },
        submit: { key: 'check.submitQueue', params: {} },
      },
    ],
  ])('describes %s', (_, check, expected) => {
    // Act
    const text = describeCheck(check, 'Software Engineer');

    // Assert
    expect(text).toEqual(expected);
  });
});
