import { useTranslation } from 'react-i18next';

import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../components/primitives/accordion';
import { CopyLinkButton } from './CopyLinkButton';
import type { DocsCopy, DocsTopicCopy } from './DocsCopy';
import { DocsText } from './DocsText';

/** One question: its answer, its numbered steps and its tips, opening and closing like the others of its section. */
export function DocsTopic({
  anchor,
  copy,
  topic,
}: {
  anchor: string;
  copy: DocsCopy;
  topic: DocsTopicCopy;
}) {
  const { t } = useTranslation();
  return (
    <AccordionItem value={anchor} id={anchor}>
      <AccordionTrigger>
        <DocsText copy={copy} text={topic.question} />
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-3">
        <p className="text-muted-foreground">
          <DocsText copy={copy} text={topic.answer} />
        </p>
        {topic.steps.length > 0 && (
          <ol className="flex list-decimal flex-col gap-1.5 pl-5">
            {topic.steps.map((step) => (
              <li key={step}>
                <DocsText copy={copy} text={step} />
              </li>
            ))}
          </ol>
        )}
        {topic.tips.length > 0 && (
          <div className="rounded-md bg-muted/60 p-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('docs.tipsTitle')}
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {topic.tips.map((tip) => (
                <li key={tip}>
                  <DocsText copy={copy} text={tip} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <CopyLinkButton anchor={anchor} title={copy.plain(topic.question)} />
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}
