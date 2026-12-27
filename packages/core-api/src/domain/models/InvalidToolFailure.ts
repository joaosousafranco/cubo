import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a tool, or the package a proposal names for it, is refused. */
export type InvalidToolWhy = 'packageId' | 'toolName' | 'version' | 'digest';

/** A tool name, package id or version the office will not build an install from, or a digest that is not a plan’s. */
export class InvalidToolFailure extends Failure {
  constructor(
    public readonly message: string,
    public readonly why: InvalidToolWhy,
  ) {
    super();
  }
}
