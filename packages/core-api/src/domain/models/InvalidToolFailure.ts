import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a tool, or the package a proposal names for it, is refused. */
export type InvalidToolWhy = 'packageId' | 'toolName' | 'version';

/** A tool name, package id or version the office will not build an install from; the message says why to the agent. */
export class InvalidToolFailure extends Failure {
  constructor(
    public readonly message: string,
    public readonly why: InvalidToolWhy,
  ) {
    super();
  }
}
