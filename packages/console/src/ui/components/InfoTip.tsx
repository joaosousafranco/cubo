import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Popover, PopoverContent, PopoverTrigger } from './primitives/popover';

/** An info icon beside a section or an action: clicked, it explains what that is for. */
export function InfoTip({
  topic,
  children,
}: {
  readonly topic: string;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('app.about', { topic })}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:size-9"
        >
          <Info className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3 text-sm leading-relaxed text-pretty">
        {children}
      </PopoverContent>
    </Popover>
  );
}
