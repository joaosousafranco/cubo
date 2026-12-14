import { describeExit, type ProcessExit } from './AgentProcess';

const AUTH_REQUIRED = -32000;
const EXIT_GRACE_MS = 500;

export function isAuthRequired(error: unknown): boolean {
  return isProtocolError(error) && error.code === AUTH_REQUIRED;
}

export function isProtocolError(error: unknown): error is { code: number } {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'number';
}

export function messageOf(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

export async function explainFailure(
  error: unknown,
  exited: Promise<ProcessExit>,
  graceMs = EXIT_GRACE_MS,
): Promise<unknown> {
  if (isProtocolError(error)) return error;
  const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), graceMs));
  const exit = await Promise.race([exited, timeout]);
  return exit ? new Error(describeExit(exit)) : error;
}
