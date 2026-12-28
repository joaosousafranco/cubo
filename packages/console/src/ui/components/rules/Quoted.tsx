import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';

import { oneLine } from '../drawer/cutText';

/**
 * Words someone else wrote (a rule, a reviewer's reason), as text alone, on one line inside Cubo's quotes and set apart
 * from Cubo's own words.
 */
export function Quoted({ text }: { text: string }) {
  const texts = useInjection(WrittenOutTexts);
  return (
    <span className="[overflow-wrap:anywhere]">
      “<bdi className="italic">{oneLine(texts.writtenOut(text))}</bdi>”
    </span>
  );
}
