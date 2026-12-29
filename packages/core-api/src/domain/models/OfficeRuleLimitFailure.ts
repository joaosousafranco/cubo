import { InvalidRuleFailure } from './InvalidRuleFailure';

/** The office holds as many rules of your own as it may. The console words it from the limit. */
export class OfficeRuleLimitFailure extends InvalidRuleFailure {
  constructor(public readonly limit: number) {
    super(`The office keeps at most ${limit} rules of its own.`);
  }
}
