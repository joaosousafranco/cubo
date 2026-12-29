import { useId } from 'react';

import { Quoted } from './Quoted';

/** The rules that block which a request was not fully checked against, under what says so. */
export function UncheckedBlocks({ heading, rules }: { heading: string; rules: readonly string[] }) {
  const said = useId();
  return (
    <div>
      <p id={said}>{heading}</p>
      <ul aria-labelledby={said} className="list-disc pl-5">
        {[...new Set(rules)].map((sentence) => (
          <li key={sentence}>
            <Quoted text={sentence} />
          </li>
        ))}
      </ul>
    </div>
  );
}
