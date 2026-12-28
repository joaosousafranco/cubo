import { InvalidRuleFailure } from './InvalidRuleFailure';

/** The floor holds as many rules in your own words as it may. The console words it from the limit. */
export class FloorRuleLimitFailure extends InvalidRuleFailure {
  constructor(public readonly limit: number) {
    super(`A floor has at most ${limit} rules in your own words.`);
  }
}
