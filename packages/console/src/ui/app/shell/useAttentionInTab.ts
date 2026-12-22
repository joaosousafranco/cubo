import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect } from 'react';

import { Attention } from '../../../domain/models/Attention';
import { useOfficeSelector } from '../OfficeHooks';

/** The tab's title and icon while nobody needs you: the same as index.html's. */
export const TAB_TITLE = 'Cubo';
export const TAB_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23161A2B'/%3E%3Cg transform='translate(10.24 10.24) scale(.68)'%3E%3Cpath d='M32 6 54.5 19 32 32 9.5 19Z' fill='%23C7D2FE'/%3E%3Cpath d='M9.5 19 32 32V58L9.5 45Z' fill='%23818CF8'/%3E%3Cpath d='M32 32 54.5 19V45L32 58Z' fill='%234F46E5'/%3E%3Cpath d='M32 32V58M32 32 9.5 19M32 32 54.5 19' fill='none' stroke='%23161A2B' stroke-width='3.6' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='32' r='8.6' fill='%23161A2B'/%3E%3Ccircle cx='32' cy='32' r='5.6' fill='%23F6F7FB'/%3E%3C/g%3E%3C/svg%3E";

/** The cube with a warning-coloured dot, for while someone needs you. */
export const TAB_ICON_ATTENTION =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23161A2B'/%3E%3Cg transform='translate(10.24 10.24) scale(.68)'%3E%3Cpath d='M32 6 54.5 19 32 32 9.5 19Z' fill='%23C7D2FE'/%3E%3Cpath d='M9.5 19 32 32V58L9.5 45Z' fill='%23818CF8'/%3E%3Cpath d='M32 32 54.5 19V45L32 58Z' fill='%234F46E5'/%3E%3Cpath d='M32 32V58M32 32 9.5 19M32 32 54.5 19' fill='none' stroke='%23161A2B' stroke-width='3.6' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='32' r='8.6' fill='%23161A2B'/%3E%3Ccircle cx='32' cy='32' r='5.6' fill='%23F6F7FB'/%3E%3C/g%3E%3Ccircle cx='50' cy='14' r='11' fill='%23F59E0B' stroke='%23161A2B' stroke-width='3'/%3E%3C/svg%3E";

/** The tab's title for a count of people needing you: "Cubo (3)", or plain "Cubo" for none. */
const titleFor = (count: number) => (count > 0 ? `${TAB_TITLE} (${count})` : TAB_TITLE);

/** Shows in the browser tab how many people need you: its title ("Cubo (3)") and a favicon with a dot; restored on leaving. */
export function useAttentionInTab(): void {
  const attention = useInjection(Attention);
  const count = useOfficeSelector((state) =>
    state.snapshot ? attention.peopleNeedingYou(state.snapshot) : 0,
  );
  useEffect(() => {
    document.title = titleFor(count);
    document
      .getElementById('favicon')
      ?.setAttribute('href', count > 0 ? TAB_ICON_ATTENTION : TAB_ICON);
  }, [count]);
  useEffect(
    () => () => {
      document.title = TAB_TITLE;
      document.getElementById('favicon')?.setAttribute('href', TAB_ICON);
    },
    [],
  );
}
