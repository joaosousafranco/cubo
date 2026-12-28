import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import type { RefusedCheck } from '@cubo/contract/kernel/Playbooks';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

import { useSnapshot } from '../../app/OfficeHooks';
import { useRuleText } from './ruleText';

/** Why the office did not start a command, as the user reads it; a built-in limit by its name in their language. */
export function useRefusalText(): (refusal: CommandRefusal) => string {
  const { t } = useTranslation();
  const ruleText = useRuleText();
  const texts = useInjection(WrittenOutTexts);
  const { rules } = useSnapshot();
  return (refusal) => {
    if (refusal.kind === 'officeAddress') return t('apps.refusal.officeAddress');
    const rule = rules.find((each) => each.kind === 'limit' && each.title === refusal.limit);
    return t('apps.refusal.limit', {
      limit: texts.quotable(rule ? ruleText(rule).title : refusal.limit),
    });
  };
}

/** A check the office would not start, named beside why: the rest of its gate may well have run. */
export function useRefusedCheckText(): (refused: RefusedCheck) => string {
  const { t } = useTranslation();
  const ruleText = useRuleText();
  const texts = useInjection(WrittenOutTexts);
  const { rules } = useSnapshot();
  return ({ check: name, why }) => {
    const check = texts.quotable(name);
    if (why.kind === 'officeAddress') return t('playbookRoom.refusedByAddress', { check });
    const rule = rules.find((each) => each.kind === 'limit' && each.title === why.limit);
    return t('playbookRoom.refusedByLimit', {
      check,
      limit: texts.quotable(rule ? ruleText(rule).title : why.limit),
    });
  };
}
