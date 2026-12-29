import { SENTENCE_OUTCOMES, type SentenceOutcome } from '@cubo/contract/kernel/Rules';
import { useTranslation } from 'react-i18next';

import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { OUTCOME_LABELS } from '../../components/rules/outcomeLabels';

/** Asking first, as the safer place to start. */
const ORDER: readonly SentenceOutcome[] = ['ask', 'block'];

/** What a rule written as a sentence does: ask you, or block. */
export function OutcomePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SentenceOutcome;
  onChange: (outcome: SentenceOutcome) => void;
}) {
  const { t } = useTranslation();
  return (
    <Segmented
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(chosen) => {
        const outcome = SENTENCE_OUTCOMES.find((each) => each === chosen);
        if (outcome) onChange(outcome);
      }}
    >
      {ORDER.map((outcome) => (
        <SegmentedItem key={outcome} value={outcome}>
          {t(OUTCOME_LABELS[outcome])}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}
