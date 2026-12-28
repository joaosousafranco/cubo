import { describe, expect, it } from 'vitest';

import { RequestKinds } from './RequestKinds';

describe('RequestKinds', () => {
  it.each([
    ['its own kind', { toolKind: 'edit' as const, reportedKind: 'read' as const }, 'edit'],
    ['the reported one where it names none', { reportedKind: 'execute' as const }, 'execute'],
    ['none where neither says', {}, undefined],
  ])('takes %s', (_case, request, expected) => {
    // Act
    const kind = new RequestKinds().of(request);

    // Assert
    expect(kind).toBe(expected);
  });
});
