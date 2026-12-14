import type { Failure } from '@jsfsi-core/ts-crossplatform';

import type { FailureView } from '#shared/contract/Commands';

export function failureView(failure: Failure): FailureView {
  const view: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(failure)) {
    if (key === 'error') view.message = describe(value);
    else view[key] = value;
  }
  return { ...view, name: failure.name };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
