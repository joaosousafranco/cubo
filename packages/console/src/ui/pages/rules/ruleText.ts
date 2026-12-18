import type { RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';

const BUILT_IN_TEXT = {
  'builtin:force-push': { title: 'rules.builtInText.forcePush.title' },
  'builtin:force-push-short': { title: 'rules.builtInText.forcePushShort.title' },
  'builtin:wipe': { title: 'rules.builtInText.wipe.title' },
  'builtin:parallelize': {
    title: 'rules.builtInText.parallelize.title',
    text: 'rules.builtInText.parallelize.text',
  },
  'builtin:integrations': {
    title: 'rules.builtInText.integrations.title',
    text: 'rules.builtInText.integrations.text',
  },
} as const;

const isKnownBuiltIn = (id: string): id is keyof typeof BUILT_IN_TEXT =>
  Object.hasOwn(BUILT_IN_TEXT, id);

/** A rule's title and text as the user reads them: a built-in's in the user's language, the others as written. */
export function useRuleText(): (rule: RuleView) => {
  readonly title: string;
  readonly text: string;
} {
  const { t } = useTranslation();
  return (rule) => {
    if (!rule.builtIn || !isKnownBuiltIn(rule.id)) return { title: rule.title, text: rule.text };
    const keys = BUILT_IN_TEXT[rule.id];
    return { title: t(keys.title), text: 'text' in keys ? t(keys.text) : rule.text };
  };
}
