import { LOOK_RANGES, type Look } from '@cubo/contract/kernel/Look';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '../primitives/button';

const PARTS = [
  'skin',
  'hair',
  'hairStyle',
  'shirt',
  'accessory',
] as const satisfies readonly (keyof Look)[];

/** Steps through each part of a person's look (skin, hair colour, hairstyle, clothes, accessory), one at a time. */
export function LookEditor({
  look,
  onChange,
}: {
  readonly look: Look;
  readonly onChange: (look: Look) => void;
}) {
  const { t } = useTranslation();
  const step = (part: (typeof PARTS)[number], by: number) => {
    const range = LOOK_RANGES[part];
    onChange({ ...look, [part]: (look[part] + by + range) % range });
  };
  return (
    <ul aria-label={t('look.label')} className="grid gap-1">
      {PARTS.map((part) => {
        const name = t(`look.${part}`);
        return (
          <li key={part} className="flex items-center gap-1 text-sm">
            <span className="flex-1">{name}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('look.previous', { part: name })}
              onClick={() => step(part, -1)}
            >
              <ChevronLeft />
            </Button>
            <span className="w-12 text-center text-xs tabular-nums text-muted-foreground">
              {t('look.of', { n: look[part] + 1, total: LOOK_RANGES[part] })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('look.next', { part: name })}
              onClick={() => step(part, 1)}
            >
              <ChevronRight />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
